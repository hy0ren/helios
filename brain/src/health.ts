import { totalmem, uptime } from 'node:os';
import { availableMemory } from './memory-free.ts';
import { readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { Lifecycle } from './restarts.ts';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';

// Node gives each address 250 ms by default, so a slow first connection reads as "no internet" long before the probe's 3 s.
setDefaultAutoSelectFamilyAttemptTimeout(1000);

export type Probe = () => Promise<boolean>;

export const realProbe: Probe = async () => {
  try {
    const r = await fetch('https://www.apple.com/library/test/success.html', { method: 'HEAD', signal: AbortSignal.timeout(3000) });
    return r.ok;
  } catch { return false; }
};

// True when the brain's code on disk is newer than the running process: new app, old routes.
async function codeChanged(dir: string, since: number): Promise<boolean> {
  const files = (await readdir(dir, { recursive: true })).filter(f => f.endsWith('.ts'));
  const times = await Promise.all(files.map(f => stat(join(dir, f)).then(s => s.mtimeMs, () => 0)));
  return times.some(t => t > since);
}

export function createHealth(probe: Probe, version: string, startedAt = new Date().toISOString(), codeDir?: string, lifecycle?: Lifecycle, free: () => Promise<number> = availableMemory) {
  let internet: boolean | undefined, checkedAt = 0, checking: Promise<void> | undefined;
  const check = () => checking ??= probe().catch(() => false).then(ok => { internet = ok; checkedAt = Date.now(); checking = undefined; });
  return async () => {
    // The check can take 3 s and the app gives up on health after 4, so it runs beside the answer, not in front of it.
    if (Date.now() - checkedAt > 30_000) {
      const running = check();
      if (internet === undefined) await Promise.race([running, new Promise(ok => setTimeout(ok, 250))]);
    }
    const [fs, available] = await Promise.all([statfs('/'), free()]);
    return {
      studio: {
        memUsed: totalmem() - available, memTotal: totalmem(),
        diskUsed: (fs.blocks - fs.bfree) * fs.bsize, diskTotal: fs.blocks * fs.bsize,
        uptime: uptime(), chipTempC: null,
      },
      internet: internet ?? true, brainStartedAt: startedAt, version,
      ...(lifecycle ? { restarts: { ...lifecycle.lastRestart, crashes24h: lifecycle.crashes24h } } : {}),
      restartNeeded: codeDir ? await codeChanged(codeDir, Date.parse(startedAt)).catch(() => false) : false,
    };
  };
}
