import { route, type Target } from '../../router.ts';
import { CLAUDE_LOGIN_REQUIRED, runClaude } from '../../cli/claude.ts';
import { runCodex } from '../../cli/codex.ts';
import type { Caps } from '../../caps.ts';
import { DEFAULT_CHOICES, type ModelChoices } from '../../models.ts';
import { teamLines, teamPrompt, type Teams } from '../teams.ts';
import type { Delta, Usage } from '../../cli/stream.ts';
import type { Skills } from '../skills.ts';
import type { Tool } from '../tools/index.ts';
import { LINKED_PROJECT_HISTORY_TOOL, PROJECT_HISTORY_TOOL } from '../tools/history.ts';
import type { Backend, HarnessConfig, HarnessContext, HarnessEvent } from '../session.ts';
import { completion, fitTools, localEffort, localHistory, localTurn, messageTokens, type Complete, type LocalMessage } from './local.ts';
import { ask, cloudTurn, protocol, CapHit, SensitivityRaised, type Provider } from './cloud.ts';
import { historyLine, historyNotice, portableHistory } from './history.ts';
import { baseTokens, checkedSummary, CompactError, contextLimit, contextModel, historyBudget, summaryPrompt, tokensOf, type ContextBase, type ContextItem, type ContextModel } from '../context-usage.ts';
import { streamLocal } from '../../local-llm.ts';
import { localEndpoint, LLAMA_REQUIRED, type LocalModels } from '../../omlx.ts';
import { randomUUID } from 'node:crypto';
import { FREE_NONE, type Free } from '../../free.ts';
import { isExternal } from './external.ts';
import { clamp, CLAUDE_FALLBACK, CODEX_FALLBACK, FREE_CAPS, type createCapabilities } from '../../capabilities.ts';

export interface BackendOptions {
  models: LocalModels & { ctx?(role: 'general' | 'coder', id?: string, options?: { llamaOnly?: boolean }): number | null; choices?(): Promise<ModelChoices> };
  caps: Pick<Caps, 'capped' | 'hit'>;
  tools: Tool[];
  internet: () => Promise<boolean>;
  claude?: Provider; codex?: Provider;
  // Task 7 hook: classified project memory and @context, never tool authority.
  context?: (config: Readonly<HarnessConfig>, ctx: Pick<HarnessContext, 'updateSensitivity'>, text: string, files?: { name: string; text: string }[]) => Promise<string>;
  teams?: Pick<Teams, 'get'>;
  skills?: Pick<Skills, 'list'> & Partial<Pick<Skills, 'bodyTokens'>>;
  free?: Pick<Free, 'stream'>;
  capabilities?: Pick<ReturnType<typeof createCapabilities>, 'claude' | 'codex'> & Partial<Pick<ReturnType<typeof createCapabilities>, 'codexWindow'>>;   // absent → fallbacks
  external?: (config: Readonly<HarnessConfig>) => Backend;   // Cursor, OpenCode, Hermes, Antigravity (external.ts)
}
const LOCAL = { reason: 'stays on the Studio' };
const CONTINUE = 'Continue this turn from the tool results above; don’t redo steps that already ran.';
const MODES = {
  review: 'Request Review: every edit and command requires Daniel’s approval before running.',
  default: 'Edits and commands ask Daniel first; a refused step is final for this turn.',
  acceptEdits: 'File edits are allowed without asking; commands still ask Daniel first.',
  auto: 'Auto: file edits and safe read-only/test commands run automatically; sensitive or destructive commands ask Daniel first.',
  turbo: 'Turbo: file edits and commands run automatically within the project sandbox.',
  plan: 'Read-only: you can read and search, but every edit and command is refused. Investigate, then give Daniel a concrete plan instead of changing anything.',
};
// How Helios works in a project, for every model. Kept short: models follow a few clear rules better than many.
export function instructions(config: Readonly<HarnessConfig>): string {
  return `You are Helios, Daniel's coding agent, working in ${config.cwd} on macOS${config.dirs.length ? ` (also allowed: ${config.dirs.join(', ')})` : ''}. Today is ${new Date().toISOString().slice(0, 10)}.
Mode: ${MODES[config.mode]}
How to work:
- Look before you change: read the relevant files and search the project before editing. Prefer relative paths.
- Make the smallest change that does the job, matching the surrounding code. Use edit_file with exact existing text; use write_file only for new files or full rewrites.
- After changing code, run the project's tests or a quick check with bash when one exists, and fix what you broke.
- Commands run in a sandbox: the project folder only, no network (so no installs), and Daniel approves them.
- If a step is refused, do not try another way around it; say what you needed and why.
- Never claim a change you did not make or a result you did not see.
- Finish with a short answer: what you changed (files), what you checked, and anything left for Daniel.`;
}

// Free isn't a dispatcher harness: it can't open or ask windows.
const NO_DISPATCH = "A turn on Free can't open or ask windows.", FREE_BAN = ['open_session', 'ask_session'];

export function createBackendFactory(o: BackendOptions) {
  const claudeWindows = new Map<string, number>();   // what Claude reported, by model, until the brain restarts
  const providers: Record<'claude' | 'codex', Provider> = {
    claude: o.claude ?? runClaude,
    codex: o.codex ?? runCodex,
  };
  return (config: Readonly<HarnessConfig>): Backend => {
    const choice = config.backend;
    if (isExternal(choice)) {
      if (!o.external) throw new Error('Harness backend unavailable');
      const backend = o.external(config);
      return { ...backend, async *turn(history, text, ctx) {
        if (ctx.images?.length) throw new Error('Images require explicitly selecting Claude or Codex');
        yield* backend.turn(history, text, ctx);
      } };
    }
    const controller = new AbortController();
    // The switches the menu shows for this window's choice; a value kept from an earlier choice (say Fast, then Auto) does nothing.
    const fast = (config.backend === 'Claude' || config.backend === 'Codex') && !!config.fast, ultra = config.backend === 'Codex' && !!config.ultra;
    const thinking = !(config.backend === 'Local general' || config.backend === 'Local coder') || config.thinking !== false;
    const pace = localEffort(config.effort);   // a local reply's prompt and token budget follow the saved effort
    const localReady = () => !!(localEndpoint(o.models, 'coder') || localEndpoint(o.models, 'general'));
    const cloudName = async (target: 'claude' | 'codex') => (config.backend.toLowerCase() === target ? config.model : undefined) ?? (await o.models.choices?.() ?? DEFAULT_CHOICES)[target];
    // The chosen model's provider, with the levels it lacks clamped or dropped, same as chat (never ultra on Claude).
    async function cloudProvider(target: 'claude' | 'codex', credits = true) {
      const model = await cloudName(target), cloud = providers[target];
      const caps = (target === 'claude' ? await o.capabilities?.claude(model) : await o.capabilities?.codex(model)) ?? (target === 'claude' ? CLAUDE_FALLBACK : CODEX_FALLBACK), effort = clamp(caps.levels, config.effort ?? 'medium');
      const extra = { ...(effort ? { effort } : {}), ...(credits && caps.fast && fast ? { fast: true } : {}), ...(credits && target === 'codex' && caps.ultra && ultra ? { ultra: true } : {}) };
      return { model, provider: (opts => cloud({ ...opts, ...(model ? { model } : {}), ...extra })) as Provider };
    }
    async function modelOf(target: Target, llamaOnly = false): Promise<ContextModel> {
      if (target === 'free') return contextModel('free');
      if (target === 'claude') return contextModel('claude', claudeWindows.get(await cloudName('claude')));
      if (target === 'codex') return contextModel('codex', await o.capabilities?.codexWindow?.(await cloudName('codex')));
      const role = target === 'local-general' ? 'general' : 'coder';
      const active = localEndpoint(o.models, role, llamaOnly) ? role : role === 'coder' ? 'general' : 'coder';
      return contextModel('local', o.models.ctx?.(active, undefined, { llamaOnly }));
    }
    // Everything a prompt holds besides the conversation and the tools. With no text there are no mentions, so nothing here can raise sensitivity.
    async function assemble(ctx: Pick<HarnessContext, 'updateSensitivity'>, text: string) {
      const files: { name: string; text: string }[] = [];
      // A team session's orchestrator sees its members (Task 10).
      const team = config.team && o.teams ? await o.teams.get(config.team) : undefined;
      // Skills: names and descriptions only; a body comes in through load_skill.
      const skills = (o.skills ? await o.skills.list().catch(() => []) : []).map(k => ({ name: k.name, line: `- ${k.name}: ${k.description}` }));
      const context = o.context ? await o.context(config, ctx, text, files) : '';
      const system = instructions(config) + (team ? '\n\n' + teamPrompt(team) : '')
        + (skills.length ? `\n\nSkills (load one with load_skill when it fits the task):\n${skills.map(k => k.line).join('\n')}` : '') + (o.context ? '\n\n' + context : '');
      const item = (name: string, line: string): ContextItem => ({ name, tokens: tokensOf(line) });
      const memory = files.map(f => item(f.name, f.text));
      const mentioned = tokensOf(context.slice(files.map(f => f.text).join('\n\n').length));   // @notes belong to the message that named them
      const lists = { skills: skills.map(k => item(k.name, k.line)), memory_files: memory, custom_agents: team ? teamLines(team).map(([role, line]) => item(role, line)) : [] };
      // The tools as this kind of model gets them: Claude and Codex in the prompt's protocol, the rest as tool schemas.
      const base = (tools: Tool[], cloud: boolean): ContextBase => {
        const sized = tools.map(t => item(t.name, cloud ? `- ${t.name}: ${JSON.stringify(t.schema)}` : JSON.stringify({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })));
        const listed = Object.values(lists).flat().reduce((n, i) => n + i.tokens, 0);
        return { system_prompt: Math.max(0, tokensOf(system) + (cloud ? tokensOf(protocol([])) : 0) - listed - mentioned),
          lists: { ...lists, mcp_tools: sized.filter(t => t.name.startsWith('mcp__')), system_tools: sized.filter(t => !t.name.startsWith('mcp__')) } };
      };
      return { system, base, mentioned };
    }
    return {
      steering:true,
      // What the next call would send before any conversation, on the model it would go to. Connectivity isn't probed: the panel asks often.
      async measure() {
        const level = config.sensitivity === 'cloud' ? 'cloud' : 'local', r = route({ kind: 'code', choice, sensitivity: level, internet: true, caps: o.caps, localReady: localReady() });
        const target: Target = 'wait' in r ? config.backend.toLowerCase() as Target : r.target, cloud = target === 'claude' || target === 'codex';
        const { base } = await assemble({ updateSensitivity: async () => { throw new Error('Measuring cannot change sensitivity'); } }, '');
        const tools = o.tools.filter(t => t.name !== LINKED_PROJECT_HISTORY_TOOL && (t.name !== PROJECT_HISTORY_TOOL || !config.noninteractive) && (target !== 'free' || !FREE_BAN.includes(t.name)));
        return { model: await modelOf(target, level !== 'cloud'), base: base(tools, cloud), skillBodies: await o.skills?.bodyTokens?.().catch(() => 0) ?? 0 };
      },
      // Routed like a turn at the window's level when it runs, and checked again right before anything leaves the Mac.
      async summarize(history, { signal: stop, getSensitivity }) {
        let llamaOnly = getSensitivity() !== 'cloud';
        const sensitivity = () => { const level = getSensitivity(); llamaOnly ||= level !== 'cloud'; return level; };
        const signal = AbortSignal.any([stop, controller.signal]), raised = () => { if (sensitivity() !== 'cloud') throw new SensitivityRaised(); };
        const r = route({ kind: 'code', choice, sensitivity: llamaOnly ? 'local' : 'cloud', internet: await o.internet().catch(() => false), caps: o.caps, localReady: localReady() });
        if ('wait' in r) throw new CompactError(`${config.backend} is at its limit, so it can't write the summary yet.`);
        let target: Target = r.target;
        // Three bytes a token, not four: this prompt has no later call to correct the estimate.
        const prompt = async () => {
          const kept = portableHistory(history, Math.max(4_000, (contextLimit(await modelOf(target, llamaOnly), config.autoCompact).limit - 1_000) * 3));
          return summaryPrompt([...(kept.shortened ? [historyNotice(false)] : []), ...kept.lines.map(historyLine)].join('\n\n'), `transcript-${randomUUID()}`);
        };
        const collect = async (run: AsyncIterable<Delta>) => {
          let text = '', done = false;
          for await (const d of run) {
            if (d.kind === 'text') { text += d.text; if (text.length > 200_000) throw new Error('Summary too large'); }
            else if (d.kind === 'error') throw new Error('Model request failed');
            else if (d.kind === 'done') done = true;
          }
          if (!done) throw new Error('Model request failed');
          return text;
        };
        if (target === 'claude' || target === 'codex') {
          try {
            const { system, user } = await prompt(), { provider } = await cloudProvider(target, false);
            const run = ask(provider, `${system}\n\n${user}`, { signal, getSensitivity: sensitivity });
            let next; while (!(next = await run.next()).done);
            return checkedSummary(next.value.text);
          } catch (e) {
            if (e instanceof SensitivityRaised) target = 'local-coder';
            else if (e instanceof CapHit) {
              o.caps.hit(target, e.resetsAt);
              if (config.backend !== 'Auto') throw new CompactError(`${config.backend} is at its limit, so it can't write the summary yet.`);
              target = localReady() ? 'local-coder' : 'free';
            } else if ((e as Error).message === CLAUDE_LOGIN_REQUIRED) throw new CompactError(CLAUDE_LOGIN_REQUIRED);
            else throw e;
          }
        }
        const messages = async () => { const { system, user } = await prompt(); return [{ role: 'system' as const, content: system }, { role: 'user' as const, content: user }]; };
        if (target === 'free') {
          try {
            if (!o.free) throw new CompactError(FREE_NONE);
            const m = await messages();
            const text = await collect(o.free.stream(e => { raised(); return streamLocal(e.base, m, AbortSignal.any([signal, e.signal]), { maxTokens: 4096, auth: { model: e.model, key: e.key } }); }));
            return checkedSummary(text);
          } catch (e) {
            if (!(e instanceof SensitivityRaised)) throw e;
            target = 'local-coder';
          }
        }
        const input = await messages();
        if (o.models.endpoint) sensitivity();
        const url = localEndpoint(o.models, target === 'local-general' ? 'general' : 'coder', llamaOnly) ?? localEndpoint(o.models, 'general', llamaOnly) ?? localEndpoint(o.models, 'coder', llamaOnly);
        if (!url) throw new CompactError(llamaOnly && o.models.endpoint ? LLAMA_REQUIRED : 'No local model is running, so the summary can’t be written yet.');
        return checkedSummary(await collect(streamLocal(url, input, signal, { maxTokens: 4096, extra: { chat_template_kwargs: { enable_thinking: false } } })));
      },
      async *turn(_history, text, ctx): AsyncIterable<HarnessEvent> {
        const hasImages = !!(ctx.images?.length);
        if (hasImages && !['Claude', 'Codex'].includes(config.backend)) throw new Error('Images require explicitly selecting Claude or Codex');
        if (hasImages && ctx.getSensitivity() !== 'cloud') throw new Error('Images require cloud sensitivity');
        const signal = AbortSignal.any([ctx.signal, controller.signal]);
        const tools = o.tools.filter(t=>(t.name!==PROJECT_HISTORY_TOOL||ctx.readProjectHistory)&&(t.name!==LINKED_PROJECT_HISTORY_TOOL||ctx.readLinkedProjectHistory));
        const scoped = { ...ctx, signal,
          readProjectHistory: tools.some(t=>t.name===PROJECT_HISTORY_TOOL) ? ctx.readProjectHistory : undefined,
          readLinkedProjectHistory: tools.some(t=>t.name===LINKED_PROJECT_HISTORY_TOOL) ? ctx.readLinkedProjectHistory : undefined };
        const { system, base: baseOf, mentioned } = await assemble(scoped, text);
        // Subagents use their own model’s budget without reporting usage to the parent window.
        async function limits(target: Target, offered = tools, llamaOnly = false) {
          const model = await modelOf(target, llamaOnly), base = baseOf(offered, target === 'claude' || target === 'codex'), taken = baseTokens(base) + mentioned, { limit } = contextLimit(model, config.autoCompact);
          return { model, base, historyBytes: historyBudget(limit, taken + tokensOf(text)), room: Math.floor(model.cap * 0.9) - taken };   // room: what the model itself can still hold
        }
        // A local or Free call, with older tool output fitted to the model and the prompt counted.
        function counted(l: Awaited<ReturnType<typeof limits>>, run: (m: LocalMessage[], t: Parameters<Complete>[1], s: AbortSignal, tokens: (n: number) => void, output: (n: number) => void) => ReturnType<Complete>): Complete {
          return async function* (m, t, s) {
            const sent = fitTools(m, l.room);
            let tokens: number | undefined, output: number | undefined, reply = '', next;
            const it = run(sent, t, s, n => { tokens = n; }, n => { output = n; });
            try {
              while (!(next = await it.next()).done) { if ('text' in next.value) reply += next.value.text; yield next.value; }
            } finally { if (!next?.done) await it.return([]); }
            await ctx.onModelCall?.({ model: l.model, base: l.base, messages: messageTokens(sent) + mentioned, reply: output ?? tokensOf(reply + (next.value.length ? JSON.stringify(next.value) : '')), tokens });
            return next.value;
          };
        }
        // done: this turn's cloud tool calls and results, so a local fallback continues from them instead of redoing them.
        const steps = { used: 0 }, done: LocalMessage[] = [];
        async function* local(role: 'general' | 'coder', extra: string[] = [], messages?: LocalMessage[]): AsyncIterable<HarnessEvent> {
          const restricted = () => ctx.getSensitivity() !== 'cloud';
          const other = role === 'coder' ? 'general' : 'coder';
          if (!localEndpoint(o.models, role, restricted()) && localEndpoint(o.models, other, restricted())) {
            yield { t: 'backend', target: other === 'coder' ? 'local-coder' : 'local-general', reason: `Local ${role} isn't loaded; using Local ${other}` };
            role = other;
          }
          const selected = (llamaOnly: boolean) => localEndpoint(o.models, role, llamaOnly) ?? localEndpoint(o.models, role === 'coder' ? 'general' : 'coder', llamaOnly);
          const initial = selected(restricted()), preserveReasoning = !!initial && typeof initial !== 'string';
          const target = role === 'general' ? 'local-general' : 'local-coder';
          const l = await limits(target, tools, restricted());
          const complete: Complete = async function* (m, t, s) {
            const llamaOnly = restricted();
            const u = selected(llamaOnly);
            if (!u) throw new Error(llamaOnly && o.models.endpoint ? LLAMA_REQUIRED : 'Local model unavailable');
            const callLimits = llamaOnly && preserveReasoning ? await limits(target, tools, true) : l;
            const input = typeof u === 'string' && preserveReasoning ? m.map(message => {
              if (message.role !== 'assistant' || !message.reasoning_content) return message;
              const { reasoning_content: _reasoning, ...plain } = message; return plain;
            }) : m;
            return yield* counted(callLimits, (m, t, s, tokens, output) => completion(u, m, t, s, undefined, { chat_template_kwargs: { enable_thinking: thinking } }, tokens, pace.maxTokens, usage => { if (usage?.output !== undefined) output(usage.output); }))(input, t, s);
          };
          yield* localTurn(complete, tools, messages ?? [...localHistory(scoped, system + pace.step, text, l.historyBytes), ...done, ...(done.length ? extra : []).map(content => ({ role: 'user' as const, content }))], scoped, steps, undefined, preserveReasoning);
        }
        async function* handoff(messages?: LocalMessage[]) {
          const role = !localEndpoint(o.models, 'general', true) && localEndpoint(o.models, 'coder', true) ? 'coder' : 'general';
          yield { t: 'backend', target: role === 'coder' ? 'local-coder' : 'local-general', ...LOCAL } as const;
          yield* local(role, [CONTINUE], messages);
        }
        // Summary-level context never goes to a cloud harness turn; it stays local.
        const level = ctx.getSensitivity() === 'cloud' ? 'cloud' : 'local';
        const r = route({ kind: 'code', choice, sensitivity: level, internet: await o.internet().catch(() => false), caps: o.caps, localReady: localReady() });
        if ('wait' in r) throw new Error(r.reason);
        if (hasImages && r.target !== config.backend.toLowerCase()) throw new Error('Image model unavailable. Select Claude or Codex and retry.');
        let target: Target = r.target;
        yield { t: 'backend', target, reason: r.reason };
        if (target === 'claude' || target === 'codex') {
          const { model, provider } = await cloudProvider(target), l = await limits(target), claude = target === 'claude';
          const called = async ({ messages, reply, usage }: { messages: number; reply: number; usage?: Usage }) => {
            if (claude && usage?.window) claudeWindows.set(model, usage.window);
            await ctx.onModelCall?.({ model: claude ? contextModel('claude', claudeWindows.get(model)) : l.model, base: l.base, messages: messages + mentioned, reply, tokens: usage?.input });
          };
          try { yield* cloudTurn(provider, tools, system, scoped, text, steps, done, { historyBytes: l.historyBytes, room: l.room, called }); return; }
          catch (e) {
            if (e instanceof SensitivityRaised) {
              if (hasImages) throw new Error('Image turn stopped because sensitivity increased');
              yield* handoff(); return;
            }
            if (e instanceof CapHit) {
              o.caps.hit(target, e.resetsAt);
              if (config.backend !== 'Auto') throw new Error('Waiting on limit');
              target = ctx.getSensitivity() !== 'cloud' || localReady() ? 'local-coder' : 'free';
              yield { t: 'backend', target, reason: `${r.target === 'claude' ? 'Claude' : 'Codex'} is at its limit` };
            } else throw e;
          }
        }
        if (target === 'free') {
          if (!o.free) throw new Error(FREE_NONE);
          const free = o.free;
          const guard = () => { if (ctx.getSensitivity() !== 'cloud') throw new SensitivityRaised(); };
          const freeTools = tools.filter(t => !FREE_BAN.includes(t.name)), l = await limits('free', freeTools);
          const msgs: LocalMessage[] = [...localHistory(scoped, system, text, l.historyBytes), ...done, ...(done.length ? [CONTINUE] : []).map(content => ({ role: 'user' as const, content }))];
          const freeCtx = { ...scoped, runTool: (n: string, i: unknown) => FREE_BAN.includes(n) ? Promise.resolve({ ok: false, output: NO_DISPATCH }) : scoped.runTool(n, i) } as HarnessContext;
          let shown = '';
          try {
            let via = '';
            yield* localTurn(counted(l, (m, t, s, tokens) => free.stream(e => completion(e.base, m, t, AbortSignal.any([s, e.signal]), { model: e.model, key: e.key, via: v => { via = v; } }, { reasoning_effort: clamp(FREE_CAPS.levels, config.effort ?? 'medium') as 'low' | 'medium' | 'high' | undefined }, tokens), n => { const label = via ? `${n} · ${via}` : n; if (label !== shown) { shown = label; return scoped.emit({ t: 'backend', target: 'free', reason: `Free · ${label}` }); } })), freeTools, msgs, freeCtx, steps, guard); return;
          } catch (e) {
            if (!(e instanceof SensitivityRaised)) throw e;
            yield* handoff([...msgs, { role: 'user', content: CONTINUE }]); return;
          }
        }
        yield* local(target === 'local-general' ? 'general' : 'coder', [CONTINUE]);
      },
      close() { controller.abort(); },
    };
  };
}
