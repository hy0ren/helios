import type { Tool } from './types.ts';
import type { Backend, HarnessConfig, HarnessContext, HistoryMessage, Subs } from '../session.ts';
import type { Teams } from '../teams.ts';
import { strictest as strictestLevel } from '../../router.ts';
import type { Sensitivity } from '../../vault.ts';
import { LINKED_PROJECT_HISTORY_TOOL, PROJECT_HISTORY_TOOL } from './history.ts';

// Subagents: a child turn in the parent's folder, under the parent's rules. Tools and mode only narrow, sensitivity
// only rises (and rises the parent too: the child's answer lands in the parent's context). Permission prompts go to
// the parent, so Daniel answers them where he is. Up to 4 children at once per session and level, two levels deep.
// Daniel can talk to a subagent (Nov 17): its conversation is kept, by role, with its top session, and saved with that
// session's records so it survives a restart (Nov 18). A message queued to it is delivered or reported undelivered, never dropped.
const MODES = ['plan', 'review', 'default', 'acceptEdits', 'auto', 'turbo'];   // strictest first
const CHOICES = ['Auto', 'Claude', 'Codex', 'Local general', 'Local coder', 'Free'];
const LEVELS = ['cloud', 'summary', 'local'];
const MAX_DEPTH = 2, PARALLEL = 4;
const PARENT_ONLY = ['list_sessions', 'ask_session', 'open_session', 'wait_session', 'read_session', 'stop_session', PROJECT_HISTORY_TOOL, LINKED_PROJECT_HISTORY_TOOL];   // a subagent has only its own conversation
export const GONE = "That subagent isn't running any more.";
type Queued = { text: string; report: (why: 'stopped' | 'error') => void };
interface Conv { role: string; backend: HarnessConfig['backend']; mode: HarnessConfig['mode']; allowed: string[]; depth: number; level: string; history: HistoryMessage[]; generation?: string; busy: boolean; inbox: Queued[] }
const SAVED = ['role', 'backend', 'mode', 'allowed', 'depth', 'level', 'history', 'generation'];
// A saved conversation as it was written, or nothing: never wider than saved, and never a window tool.
function restored(c: any): Conv | undefined {
  if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).some(k => !SAVED.includes(k))) return;
  if (typeof c.role !== 'string' || !c.role.trim() || c.role.length > 200 || !CHOICES.includes(c.backend) || !MODES.includes(c.mode) || !LEVELS.includes(c.level) || (c.depth !== 1 && c.depth !== MAX_DEPTH)) return;
  if (!Array.isArray(c.allowed) || c.allowed.length > 64 || c.allowed.some((n: unknown) => typeof n !== 'string')) return;
  if (!Array.isArray(c.history) || c.history.some((h: any) => !h || (h.role !== 'user' && h.role !== 'assistant') || typeof h.text !== 'string')) return;
  if (c.generation !== undefined && (typeof c.generation !== 'string' || !/^[0-9a-f-]{36}$/.test(c.generation))) return;
  return { role: c.role, backend: c.backend, mode: c.mode, allowed: c.allowed.filter((n: string) => !PARENT_ONLY.includes(n)), depth: c.depth, level: c.level,
    history: c.history.map((h: HistoryMessage) => ({ role: h.role, text: h.text })), ...(c.generation ? {generation:c.generation} : {}), busy: false, inbox: [] };
}
const guard = (level: string, backend: string) => { if (level === 'local' && (backend === 'Claude' || backend === 'Codex' || backend === 'Free')) throw new Error('This session has read local data, so its subagents stay on local models'); };
export type TaskContext = HarnessContext & { depth?: number; allowed?: readonly string[] };
interface Input { role: string; prompt: string; model?: string; tools?: string[]; mode?: string }

// A slot is handed straight to the next waiter, so a newcomer can't slip in between.
const slots = new Map<string, { active: number; waiting: (() => void)[] }>();
async function slot(key: string): Promise<() => void> {
  const s = slots.get(key) ?? slots.set(key, { active: 0, waiting: [] }).get(key)!;
  if (s.active < PARALLEL) s.active++; else await new Promise<void>(ok => s.waiting.push(ok));
  return () => { const next = s.waiting.shift(); if (next) next(); else if (--s.active === 0) slots.delete(key); };
}

function check(input: any, names: string[]): asserts input is Input {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !['role', 'prompt', 'model', 'tools', 'mode'].includes(k))) throw new Error('Invalid tool input');
  if (typeof input.role !== 'string' || !input.role.trim() || input.role.length > 60) throw new Error('Give the subagent a short role');
  if (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 100_000) throw new Error('Give the subagent a prompt');
  if (input.model !== undefined && !CHOICES.includes(input.model)) throw new Error(`model is one of ${CHOICES.join(', ')}`);
  if (input.mode !== undefined && !MODES.includes(input.mode)) throw new Error(`mode is one of ${MODES.join(', ')}`);
  if (input.tools !== undefined && (!Array.isArray(input.tools) || input.tools.length > 32 || input.tools.some((t: unknown) => typeof t !== 'string' || !names.includes(t))))
    throw new Error(`tools are names from: ${names.join(', ')}`);
}

export function createTaskTool(o: {
  backendFactory: () => (config: Readonly<HarnessConfig>) => Backend | Promise<Backend>;
  runTool: (name: string, input: unknown, ctx: HarnessContext) => Promise<unknown>;
  tools: () => Tool[];
  teams?: Pick<Teams, 'get'>;
}): Tool & { subs: Subs } {
  const names = () => o.tools().map(t => t.name);
  const strictest = (...modes: (string | undefined)[]) => MODES[Math.min(...modes.filter((m): m is string => !!m).map(m => MODES.indexOf(m)))] as HarnessConfig['mode'];

  const convs = new Map<string, Map<string, Conv>>();   // top session id → role → conversation

  function open(parent: TaskContext, spec: { role: string; model?: string; tools?: string[]; mode?: string }): Conv {
    const depth = (parent.depth ?? 0) + 1;
    if (depth > MAX_DEPTH) throw new Error("Subagents can't go deeper than two levels");
    const level = parent.getSensitivity(), backend = (spec.model ?? parent.session.backend) as HarnessConfig['backend'];
    guard(level, backend);
    const mine = parent.allowed ?? names().filter(n => !PARENT_ONLY.includes(n));
    const conv: Conv = { role: spec.role, backend, mode: strictest(parent.session.mode, spec.mode), allowed: (spec.tools ?? mine).filter(n => mine.includes(n)),
      depth, level, history: [], generation:parent.contextGeneration, busy: false, inbox: [] };
    (convs.get(parent.session.id) ?? convs.set(parent.session.id, new Map()).get(parent.session.id)!).set(spec.role, conv);
    return conv;
  }

  // One answer, then one more per message Daniel queued meanwhile. Returns its answers, the files it wrote and any model fallback it hit.
  // Each call has its own inbox: a call still unwinding after Stop never reports or clears messages meant for a newer one.
  async function talk(parent: TaskContext, conv: Conv, prompt: string) {
    const inbox: Queued[] = []; conv.inbox = inbox; conv.busy = true;
    // Four slots per level: a child waiting on its own grandchild never holds the slot that grandchild needs.
    const release = await slot(`${parent.session.id}:${conv.depth}`);
    try {
      const answers: string[] = [], touched = new Set<string>(), notes: string[] = [];
      for (;;) {
        // Each answer starts at the higher of its own level and the parent's now; mode and folders are the parent's, only narrowed.
        const level = strictestLevel(conv.level as Sensitivity, parent.getSensitivity());
        guard(level, conv.backend); conv.level = level;
        // Fast and Ultra spend extra credits: Daniel turns them on per window, never for its subagents.
        const { fast: _f, ultra: _u, autoCompact: _a, ...own } = parent.session;
        const config: HarnessConfig = { ...own, backend: conv.backend, mode: strictest(parent.session.mode, conv.mode), sensitivity: level as HarnessConfig['sensitivity'] };
        const ctx: TaskContext = { ...parent, depth: conv.depth, allowed: conv.allowed, session: config, history: [...conv.history], takeSteering: undefined, readProjectHistory: undefined, readLinkedProjectHistory: undefined, onModelCall: undefined, prepareProjectUploads: undefined, images: undefined,
          getSensitivity: () => conv.level as HarnessConfig['sensitivity'],
          updateSensitivity: async l => { if (LEVELS.indexOf(l) > LEVELS.indexOf(conv.level)) conv.level = l; await parent.updateSensitivity(l); },
          emit: e => parent.emit({ ...e, sub: (e as { sub?: string }).sub ?? conv.role } as never),
          waitPermission: call => parent.waitPermission({ ...call, sub: call.sub ?? conv.role }),
          runTool: async (name, args) => {
            if (!conv.allowed.includes(name)) return { ok: false, output: `${name} is not available to this subagent` };
            const r = await o.runTool(name, args, ctx) as { ok?: boolean };
            const path = (args as { path?: unknown })?.path;
            if (r?.ok && o.tools().find(t => t.name === name)?.risk === 'write' && typeof path === 'string') touched.add(path);
            return r;
          } };
        let answer = '';
        const b = await o.backendFactory()(config);
        try {
          for await (const e of b.turn([], prompt, ctx)) {
            if (e.t === 'text') { answer += e.v; await ctx.emit(e); }
            else if (e.t === 'thinking') await ctx.emit(e);   // live only; the parent tags it with this subagent's role
            else if (e.t === 'error') throw new Error(e.message);
            else if (e.t === 'backend' && /isn't loaded|limit/.test(e.reason)) notes.push(e.reason);
          }
        } finally { await b.close(); }
        answers.push(answer.trim() || '(no answer)');
        conv.history.push({ role: 'user', text: prompt }, { role: 'assistant', text: answers.at(-1)! });
        // No await between this check and busy=false (finally): a message that arrives as the answer ends is read once, here or as a follow-up.
        if (!inbox.length || parent.signal.aborted) return { text: answers.join('\n\n'), touched: [...touched], notes };
        prompt = inbox.shift()!.text;
        await ctx.emit({ t: 'user', v: prompt } as never);
      }
    } finally {
      // Whatever it didn't read is reported, once each, in the same step that stops new messages queueing here.
      if (conv.inbox === inbox) conv.busy = false;
      for (const q of inbox.splice(0)) q.report(parent.signal.aborted ? 'stopped' : 'error');
      release();
    }
  }
  const child = (parent: TaskContext, spec: { role: string; prompt: string; model?: string; tools?: string[]; mode?: string }) => talk(parent, open(parent, spec), spec.prompt);

  const subs: Subs = {
    roles: (id,generation) => [...(convs.get(id)?.values() ?? [])].filter(conv=>conv.generation===generation).map(conv=>conv.role),
    tell(id, role, text, canQueue, report, generation) {
      const conv = convs.get(id)?.get(role);
      if (!conv || conv.generation!==generation) return undefined;
      if (!conv.busy || !canQueue) return 'idle';
      conv.inbox.push({ text, report }); return 'queued';
    },
    saved: id => [...(convs.get(id)?.values() ?? [])].map(({ busy: _b, inbox: _i, ...c }) => c),
    restore(id, list) {
      for (const c of list.map(restored)) if (c) (convs.get(id) ?? convs.set(id, new Map()).get(id)!).set(c.role, c);
    },
    async followUp(ctx, role, text) {
      const conv = convs.get(ctx.session.id)?.get(role);
      if (!conv || conv.generation!==ctx.contextGeneration) throw new Error(GONE);
      await talk(ctx, conv, text);
    },
  };

  return {
    name: 'task', risk: 'read',
    description: 'Hand a self-contained piece of work to a subagent. It works in this folder under the same rules and returns its answer and the files it touched.',
    schema: { type: 'object', additionalProperties: false, required: ['role', 'prompt'], properties: {
      role: { type: 'string', description: 'A short name for the subagent, like "test writer", or a team member\'s role' },
      prompt: { type: 'string', description: 'Everything it needs: it does not see this conversation' },
      model: { type: 'string', enum: CHOICES }, mode: { type: 'string', enum: MODES },
      tools: { type: 'array', items: { type: 'string' }, description: 'Only these tools (default: the same as yours)' } } },
    preflight: async input => check(input, names()),
    async run(input, ctx) {
      try {
        check(input, names());
        const parent = ctx.harness as TaskContext | undefined;
        if (!parent) throw new Error('Subagents run only inside a Helios session');
        const role = input.role.trim(), teamName = (parent.session as { team?: string }).team;
        // In a team session, a member's role brings its model, tools and mode (the input can only narrow them).
        const member = teamName && o.teams ? (await o.teams.get(teamName)).members.find(m => m.role === role) : undefined;
        const r = await child(parent, { role, prompt: input.prompt, model: input.model ?? member?.model,
          tools: member ? (input.tools ?? member.tools).filter(t => member.tools.includes(t)) : input.tools, mode: strictest(member?.mode, input.mode) });
        let output = r.text + (r.notes.length ? `\n\n(${[...new Set(r.notes)].join('; ')})` : '') + (r.touched.length ? `\n\nFiles touched: ${r.touched.join(', ')}` : '');
        if (member?.review === 'full') {
          const review = await child(parent, { role: `${role} reviewer`, mode: 'plan', tools: ['read_file', 'glob', 'grep'],
            prompt: `Review this work by the ${role} for mistakes and anything missed. Read the files it touched. Answer with the problems, or "Looks right".\n\nIts task:\n${input.prompt}\n\nIts answer:\n${output}` });
          output += `\n\nReview: ${review.text}`;
        }
        return { ok: true, output, touched: r.touched };
      } catch (e) { return { ok: false, output: (e as Error).message }; }
    },
    subs,
  };
}
