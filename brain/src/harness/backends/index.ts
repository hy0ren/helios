import { route, type Target } from '../../router.ts';
import { runClaude } from '../../cli/claude.ts';
import { runCodex } from '../../cli/codex.ts';
import type { Caps } from '../../caps.ts';
import { DEFAULT_CHOICES, type ModelChoices } from '../../models.ts';
import { teamPrompt, type Teams } from '../teams.ts';
import type { Skills } from '../skills.ts';
import type { Tool } from '../tools/index.ts';
import type { Backend, HarnessConfig, HarnessContext, HarnessEvent } from '../session.ts';
import { localHistory, localTurn, type LocalMessage } from './local.ts';
import { cloudTurn, CapHit, SensitivityRaised, type Provider } from './cloud.ts';
import { isExternal } from './external.ts';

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
  external?: (config: Readonly<HarnessConfig>) => Backend;   // Cursor, OpenCode, Hermes, Antigravity (external.ts)
}
const LOCAL = { reason: 'stays on the Studio' };
const CONTINUE = 'Continue this turn from the tool results above; don’t redo steps that already ran.';
const MODES = {
  default: 'Edits and commands ask Daniel first; a refused step is final for this turn.',
  acceptEdits: 'File edits are allowed without asking; commands still ask Daniel first.',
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
    if (isExternal(config.backend)) { if (!o.external) throw new Error('Harness backend unavailable'); return o.external(config); }
    const controller = new AbortController();
    return {
      async *turn(_history, text, ctx): AsyncIterable<HarnessEvent> {
        const signal = AbortSignal.any([ctx.signal, controller.signal]);
        const scoped = { ...ctx, signal } as HarnessContext;
        // A team session's orchestrator sees its members (Task 10).
        const team = config.team && o.teams ? '\n\n' + teamPrompt(await o.teams.get(config.team)) : '';
        // Skills: names and descriptions only; a body comes in through load_skill.
        const listed = o.skills ? await o.skills.list().catch(() => []) : [];
        const skills = listed.length ? `\n\nSkills (load one with load_skill when it fits the task):\n${listed.map(k => `- ${k.name}: ${k.description}`).join('\n')}` : '';
        const system = instructions(config) + team + skills + (o.context ? '\n\n' + await o.context(config, scoped, text) : '');
        // done: this turn's cloud tool calls and results, so a local fallback continues from them instead of redoing them.
        const steps = { used: 0 }, done: LocalMessage[] = [];
        async function* local(role: 'general' | 'coder', extra: string[] = []): AsyncIterable<HarnessEvent> {
          // An unloaded coder falls back to the general model; say so rather than switch silently.
          if (role === 'coder' && !o.models.url('coder') && o.models.url('general')) yield { t: 'backend', target: 'local-general', reason: "Local coder isn't loaded; using Local general" };
          yield* localTurn(() => o.models.url(role) ?? o.models.url('general'), o.tools, [...localHistory(scoped, system, text), ...done, ...(done.length ? extra : []).map(content => ({ role: 'user' as const, content }))], scoped, steps);
        }
        // Summary-level context never goes to a cloud harness turn; it stays local.
        const level = ctx.getSensitivity() === 'cloud' ? 'cloud' : 'local';
        const r = route({ kind: 'code', choice: config.backend, sensitivity: level, internet: await o.internet().catch(() => false), caps: o.caps });
        if ('wait' in r) throw new Error(r.reason);
        let target: Target = r.target;
        yield { t: 'backend', target, reason: r.reason };
        if (target === 'claude' || target === 'codex') {
          // Daniel's saved model for this provider and the session's effort, read at the start of each turn.
          const chosen = await o.models.choices?.() ?? DEFAULT_CHOICES, model = target === 'claude' ? chosen.claude : chosen.codex || undefined, cloud = providers[target];
          const provider: Provider = opts => cloud({ ...opts, ...(model ? { model } : {}), effort: config.effort ?? 'medium' });
          try { yield* cloudTurn(provider, o.tools, system, scoped, text, steps, done); return; }
          catch (e) {
            if (e instanceof SensitivityRaised) {
              yield { t: 'backend', target: 'local-general', ...LOCAL };
              yield* local('general', [CONTINUE]); return;
            }
            if (e instanceof CapHit) {
              o.caps.hit(target, e.resetsAt);
              if (config.backend !== 'Auto') throw new Error('Waiting on limit');
              target = 'local-coder';
              yield { t: 'backend', target, reason: `${r.target === 'claude' ? 'Claude' : 'Codex'} is at its limit` };
            } else throw e;
          }
        }
        yield* local(target === 'local-general' ? 'general' : 'coder', [CONTINUE]);
      },
      close() { controller.abort(); },
    };
  };
}
