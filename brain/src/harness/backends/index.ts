import { route, type Target } from '../../router.ts';
import { runClaude } from '../../cli/claude.ts';
import { runCodex } from '../../cli/codex.ts';
import type { Caps } from '../../caps.ts';
import { DEFAULT_CHOICES, type ModelChoices } from '../../models.ts';
import { teamPrompt, type Teams } from '../teams.ts';
import type { Skills } from '../skills.ts';
import type { Tool } from '../tools/index.ts';
import { LINKED_PROJECT_HISTORY_TOOL, PROJECT_HISTORY_TOOL } from '../tools/history.ts';
import type { Backend, HarnessConfig, HarnessContext, HarnessEvent } from '../session.ts';
import { completion, localHistory, localTurn, type LocalMessage } from './local.ts';
import { cloudTurn, CapHit, SensitivityRaised, type Provider } from './cloud.ts';
import { FREE_NONE, type Free } from '../../free.ts';
import { isExternal } from './external.ts';
import { clamp, CLAUDE_FALLBACK, CODEX_FALLBACK, FREE_CAPS, type createCapabilities } from '../../capabilities.ts';

export interface BackendOptions {
  models: { url(role: 'general' | 'coder'): string | null; choices?(): Promise<ModelChoices> };
  caps: Pick<Caps, 'capped' | 'hit'>;
  tools: Tool[];
  internet: () => Promise<boolean>;
  claude?: Provider; codex?: Provider;
  // Task 7 hook: classified project memory and @context, never tool authority.
  context?: (config: Readonly<HarnessConfig>, ctx: HarnessContext, text: string) => Promise<string>;
  teams?: Pick<Teams, 'get'>;
  skills?: Pick<Skills, 'list'>;
  free?: Pick<Free, 'stream'>;
  capabilities?: Pick<ReturnType<typeof createCapabilities>, 'claude' | 'codex'>;   // absent → fallbacks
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

export function createBackendFactory(o: BackendOptions) {
  const providers: Record<'claude' | 'codex', Provider> = {
    claude: o.claude ?? runClaude,
    codex: o.codex ?? runCodex,
  };
  return (config: Readonly<HarnessConfig>): Backend => {
    if (isExternal(config.backend)) {
      if (!o.external) throw new Error('Harness backend unavailable');
      const backend = o.external(config);
      return { ...backend, async *turn(history, text, ctx) {
        if (ctx.image || ctx.images?.length) throw new Error('Images require explicitly selecting Claude or Codex');
        yield* backend.turn(history, text, ctx);
      } };
    }
    const controller = new AbortController();
    // The switches the menu shows for this window's choice; a value kept from an earlier choice (say Fast, then Auto) does nothing.
    const fast = (config.backend === 'Claude' || config.backend === 'Codex') && !!config.fast, ultra = config.backend === 'Codex' && !!config.ultra;
    const thinking = !(config.backend === 'Local general' || config.backend === 'Local coder') || config.thinking !== false;
    return {
      steering:true,
      async *turn(_history, text, ctx): AsyncIterable<HarnessEvent> {
        const hasImages = !!(ctx.image || ctx.images?.length);
        if (hasImages && !['Claude', 'Codex'].includes(config.backend)) throw new Error('Images require explicitly selecting Claude or Codex');
        if (hasImages && ctx.getSensitivity() !== 'cloud') throw new Error('Images require cloud sensitivity');
        const signal = AbortSignal.any([ctx.signal, controller.signal]);
        const tools = o.tools.filter(t=>(t.name!==PROJECT_HISTORY_TOOL||ctx.readProjectHistory)&&(t.name!==LINKED_PROJECT_HISTORY_TOOL||ctx.readLinkedProjectHistory));
        const scoped = { ...ctx, signal,
          readProjectHistory: tools.some(t=>t.name===PROJECT_HISTORY_TOOL) ? ctx.readProjectHistory : undefined,
          readLinkedProjectHistory: tools.some(t=>t.name===LINKED_PROJECT_HISTORY_TOOL) ? ctx.readLinkedProjectHistory : undefined };
        // A team session's orchestrator sees its members (Task 10).
        const team = config.team && o.teams ? '\n\n' + teamPrompt(await o.teams.get(config.team)) : '';
        // Skills: names and descriptions only; a body comes in through load_skill.
        const listed = o.skills ? await o.skills.list().catch(() => []) : [];
        const skills = listed.length ? `\n\nSkills (load one with load_skill when it fits the task):\n${listed.map(k => `- ${k.name}: ${k.description}`).join('\n')}` : '';
        const system = instructions(config) + team + skills + (o.context ? '\n\n' + await o.context(config, scoped, text) : '');
        // done: this turn's cloud tool calls and results, so a local fallback continues from them instead of redoing them.
        const steps = { used: 0 }, done: LocalMessage[] = [];
        async function* local(role: 'general' | 'coder', extra: string[] = [], messages?: LocalMessage[]): AsyncIterable<HarnessEvent> {
          // An unloaded coder falls back to the general model; say so rather than switch silently.
          if (role === 'coder' && !o.models.url('coder') && o.models.url('general')) yield { t: 'backend', target: 'local-general', reason: "Local coder isn't loaded; using Local general" };
          yield* localTurn((m, t, s) => { const u = o.models.url(role) ?? o.models.url('general'); if (!u) throw new Error('Local model unavailable'); return completion(u, m, t, s, undefined, { chat_template_kwargs: { enable_thinking: thinking } }); }, tools, messages ?? [...localHistory(scoped, system, text), ...done, ...(done.length ? extra : []).map(content => ({ role: 'user' as const, content }))], scoped, steps);
        }
        // Summary-level context never goes to a cloud harness turn; it stays local.
        const level = ctx.getSensitivity() === 'cloud' ? 'cloud' : 'local';
        const r = route({ kind: 'code', choice: config.backend, sensitivity: level, internet: await o.internet().catch(() => false), caps: o.caps, localReady: !!(o.models.url('coder') || o.models.url('general')) });
        if ('wait' in r) throw new Error(r.reason);
        if (hasImages && r.target !== config.backend.toLowerCase()) throw new Error('Image model unavailable. Select Claude or Codex and retry.');
        let target: Target = r.target;
        yield { t: 'backend', target, reason: r.reason };
        if (target === 'claude' || target === 'codex') {
          const override = config.backend.toLowerCase() === target ? config.model : undefined;
          const model = override ?? (await o.models.choices?.() ?? DEFAULT_CHOICES)[target], cloud = providers[target];
          // Same clamp-and-drop as chat: an effort the model lacks drops to its nearest level, fast and ultra only where it has them (never ultra on Claude).
          const caps = (target === 'claude' ? await o.capabilities?.claude(model) : await o.capabilities?.codex(model)) ?? (target === 'claude' ? CLAUDE_FALLBACK : CODEX_FALLBACK), effort = clamp(caps.levels, config.effort ?? 'medium');
          const extra = { ...(effort ? { effort } : {}), ...(caps.fast && fast ? { fast: true } : {}), ...(target === 'codex' && caps.ultra && ultra ? { ultra: true } : {}) };
          const provider: Provider = opts => cloud({ ...opts, ...(model ? { model } : {}), ...extra });
          try { yield* cloudTurn(provider, tools, system, scoped, text, steps, done); return; }
          catch (e) {
            if (e instanceof SensitivityRaised) {
              if (hasImages) throw new Error('Image turn stopped because sensitivity increased');
              yield { t: 'backend', target: 'local-general', ...LOCAL };
              yield* local('general', [CONTINUE]); return;
            }
            if (e instanceof CapHit) {
              o.caps.hit(target, e.resetsAt);
              if (config.backend !== 'Auto') throw new Error('Waiting on limit');
              target = o.models.url('coder') || o.models.url('general') ? 'local-coder' : 'free';
              yield { t: 'backend', target, reason: `${r.target === 'claude' ? 'Claude' : 'Codex'} is at its limit` };
            } else throw e;
          }
        }
        if (target === 'free') {
          if (!o.free) throw new Error(FREE_NONE);
          const free = o.free;
          const guard = () => { if (ctx.getSensitivity() !== 'cloud') throw new SensitivityRaised(); };
          const msgs: LocalMessage[] = [...localHistory(scoped, system, text), ...done, ...(done.length ? [CONTINUE] : []).map(content => ({ role: 'user' as const, content }))];
          // Free isn't a dispatcher harness: it can't open or ask windows.
          const NO_DISPATCH = "A turn on Free can't open or ask windows.", ban = ['open_session', 'ask_session'];
          const freeTools = tools.filter(t => !ban.includes(t.name));
          const freeCtx = { ...scoped, runTool: (n: string, i: unknown) => ban.includes(n) ? Promise.resolve({ ok: false, output: NO_DISPATCH }) : scoped.runTool(n, i) } as HarnessContext;
          let shown = '';
          try {
            let via = '';
            yield* localTurn((m, t, s) => free.stream(e => completion(e.base, m, t, AbortSignal.any([s, e.signal]), { model: e.model, key: e.key, via: v => { via = v; } }, { reasoning_effort: clamp(FREE_CAPS.levels, config.effort ?? 'medium') as 'low' | 'medium' | 'high' | undefined }), n => { const label = via ? `${n} · ${via}` : n; if (label !== shown) { shown = label; return scoped.emit({ t: 'backend', target: 'free', reason: `Free · ${label}` }); } }), freeTools, msgs, freeCtx, steps, guard); return;
          } catch (e) {
            if (!(e instanceof SensitivityRaised)) throw e;
            yield { t: 'backend', target: 'local-general', ...LOCAL };
            yield* local('general', [], [...msgs, { role: 'user', content: CONTINUE }]); return;
          }
        }
        yield* local(target === 'local-general' ? 'general' : 'coder', [CONTINUE]);
      },
      close() { controller.abort(); },
    };
  };
}
