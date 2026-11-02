import type { Tool } from './types.ts';
import type { Backend, HarnessConfig, HarnessContext } from '../session.ts';
import type { Teams } from '../teams.ts';

// Subagents: a child turn in the parent's folder, under the parent's rules. Tools and mode only narrow, sensitivity
// only rises (and rises the parent too: the child's answer lands in the parent's context). Permission prompts go to
// the parent, so Daniel answers them where he is. Up to 4 children at once per session and level, two levels deep.
const MODES = ['plan', 'default', 'acceptEdits'];   // strictest first
const CHOICES = ['Auto', 'Claude', 'Codex', 'Local general', 'Local coder'];
const LEVELS = ['cloud', 'summary', 'local'];
const MAX_DEPTH = 2, PARALLEL = 4;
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
}): Tool {
  const names = () => o.tools().map(t => t.name);
  const strictest = (...modes: (string | undefined)[]) => MODES[Math.min(...modes.filter((m): m is string => !!m).map(m => MODES.indexOf(m)))] as HarnessConfig['mode'];

  // One child turn. Returns its answer, the files it wrote and any model fallback it hit.
  async function child(parent: TaskContext, spec: { role: string; prompt: string; model?: string; tools?: string[]; mode?: string }) {
    const depth = (parent.depth ?? 0) + 1;
    if (depth > MAX_DEPTH) throw new Error("Subagents can't go deeper than two levels");
    const level = parent.getSensitivity(), backend = spec.model ?? parent.session.backend;
    if (level === 'local' && (backend === 'Claude' || backend === 'Codex')) throw new Error('This session has read local data, so its subagents stay on local models');
    const mine = parent.allowed ?? names(), allowed = (spec.tools ?? mine).filter(n => mine.includes(n));
    const config: HarnessConfig = { ...parent.session, backend: backend as HarnessConfig['backend'], mode: strictest(parent.session.mode, spec.mode), sensitivity: level };
    // Four slots per level: a child waiting on its own grandchild never holds the slot that grandchild needs.
    const release = await slot(`${parent.session.id}:${depth}`);
    try {
      let childLevel = level, text = '';
      const touched = new Set<string>(), notes: string[] = [];
      const ctx: TaskContext = { ...parent, depth, allowed, session: config, history: [],
        getSensitivity: () => childLevel as HarnessConfig['sensitivity'],
        updateSensitivity: async l => { if (LEVELS.indexOf(l) > LEVELS.indexOf(childLevel)) childLevel = l; await parent.updateSensitivity(l); },
        emit: e => parent.emit({ ...e, sub: spec.role } as never),
        runTool: async (name, args) => {
          if (!allowed.includes(name)) return { ok: false, output: `${name} is not available to this subagent` };
          const r = await o.runTool(name, args, ctx) as { ok?: boolean };
          const path = (args as { path?: unknown })?.path;
          if (r?.ok && o.tools().find(t => t.name === name)?.risk === 'write' && typeof path === 'string') touched.add(path);
          return r;
        } };
      const b = await o.backendFactory()(config);
      try {
        for await (const e of b.turn([], spec.prompt, ctx)) {
          if (e.t === 'text') text += e.v;
          else if (e.t === 'error') throw new Error(e.message);
          else if (e.t === 'backend' && /isn't loaded|limit/.test(e.reason)) notes.push(e.reason);
        }
      } finally { await b.close(); }
      return { text: text.trim() || '(no answer)', touched: [...touched], notes };
    } finally { release(); }
  }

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
  };
}
