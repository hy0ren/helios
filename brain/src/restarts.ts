import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// launchd restarts a crashed brain silently. This keeps a small record in the data folder (a start with no clean stop
// before it is a crash) so Studio health can show the last restart and how many crashes the last day held.
export interface Restart { kind: 'first' | 'restart' | 'crash'; at: string; detail?: string }
interface Saved { startedAt: string; clean: boolean; crashes: { at: string; detail?: string }[] }
const DAY = 86_400_000;

export async function startLifecycle(o: { dir: string; errLog?: string; now?: () => string }) {
  const file = join(o.dir, 'lifecycle.json'), at = (o.now ?? (() => new Date().toISOString()))();
  const prior = await readFile(file, 'utf8').then(t => JSON.parse(t) as Saved).catch(() => null);   // missing or damaged: start fresh
  const crashes = Array.isArray(prior?.crashes) ? prior.crashes : [];
  let lastRestart: Restart = { kind: 'first', at };
  if (prior && typeof prior.startedAt === 'string') {
    if (prior.clean) lastRestart = { kind: 'restart', at };
    else {
      // The last line of the error log counts only if it was written since the run that crashed began.
      const detail = await (async () => {
        if (!o.errLog || (await stat(o.errLog)).mtimeMs < Date.parse(prior.startedAt)) return undefined;
        return (await readFile(o.errLog, 'utf8')).split('\n').map(l => l.trim()).filter(Boolean).at(-1)?.slice(0, 300);
      })().catch(() => undefined);
      lastRestart = { kind: 'crash', at, detail };
      crashes.push({ at, detail });
    }
  }
  const save = async (clean: boolean) => {
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify({ startedAt: at, clean, crashes: crashes.slice(-20) } satisfies Saved), { mode: 0o600 });
    await rename(tmp, file);
  };
  await save(false).catch(() => {});   // health detail only: never stops the brain
  return {
    lastRestart,
    crashes24h: crashes.filter(c => Date.parse(at) - Date.parse(c.at) < DAY).length,
    markClean: () => save(true),
  };
}
export type Lifecycle = Awaited<ReturnType<typeof startLifecycle>>;
