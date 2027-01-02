import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DAY } from './dates.ts';
import { writeAtomic } from './write-atomic.ts';

// launchd restarts a crashed brain silently. This keeps a small record in the data folder (a start with no clean stop
// before it is a crash) so Studio health can show the last restart and how many crashes the last day held.
export interface Restart { kind: 'first' | 'restart' | 'crash'; at: string; detail?: string }
interface Saved { startedAt: string; clean: boolean; crashes: { at: string; detail?: string }[] }

// Never persist arbitrary stderr. Even a stack frame can include a personal path.
function category(line?: string): string | undefined {
  if (!line) return;
  if (/^TypeError: [A-Za-z_$][\w$]* is not a function$/.test(line)) return 'TypeError: x is not a function';
  return line.match(/^(TypeError|ReferenceError|SyntaxError|RangeError|Error|AbortError|AggregateError)\b/)?.[1] ?? 'Unexpected shutdown';
}

export async function startLifecycle(o: { dir: string; errLog?: string; now?: () => string }) {
  const file = join(o.dir, 'lifecycle.json'), at = (o.now ?? (() => new Date().toISOString()))();
  const prior = await readFile(file, 'utf8').then(t => JSON.parse(t) as Saved).catch(() => null);   // missing or damaged: start fresh
  const crashes = Array.isArray(prior?.crashes) ? prior.crashes.filter(c => c && typeof c.at === 'string' && Number.isFinite(Date.parse(c.at)))
    .map(c => ({at:new Date(c.at).toISOString(),detail:typeof c.detail === 'string' ? category(c.detail) : undefined})) : [];
  let lastRestart: Restart = { kind: 'first', at };
  if (prior && typeof prior.startedAt === 'string') {
    if (prior.clean) lastRestart = { kind: 'restart', at };
    else {
      // The last line of the error log counts only if it was written since the run that crashed began.
      const detail = await (async () => {
        if (!o.errLog || (await stat(o.errLog)).mtimeMs < Date.parse(prior.startedAt)) return undefined;
        return category((await readFile(o.errLog, 'utf8')).split('\n').map(l => l.trim()).filter(Boolean).at(-1));
      })().catch(() => undefined);
      lastRestart = { kind: 'crash', at, detail };
      crashes.push({ at, detail });
    }
  }
  const save = (clean: boolean) => writeAtomic(file, JSON.stringify({ startedAt: at, clean, crashes: crashes.slice(-20) } satisfies Saved), 0o600);
  await save(false).catch(() => {});   // health detail only: never stops the brain
  return {
    lastRestart,
    crashes24h: crashes.filter(c => Date.parse(at) - Date.parse(c.at) < DAY).length,
    markClean: () => save(true),
  };
}
export type Lifecycle = Awaited<ReturnType<typeof startLifecycle>>;
