import { totalmem, freemem, uptime } from 'node:os';
import { readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';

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

export function createHealth(probe: Probe, version: string, startedAt = new Date().toISOString(), codeDir?: string) {
  let cache: { at: number; ok: boolean } | null = null;
  return async () => {
    if (!cache || Date.now() - cache.at > 30_000) cache = { at: Date.now(), ok: await probe().catch(() => false) };
    const fs = await statfs('/');
    return {
      studio: {
        memUsed: totalmem() - freemem(), memTotal: totalmem(),
        diskUsed: (fs.blocks - fs.bfree) * fs.bsize, diskTotal: fs.blocks * fs.bsize,
        uptime: uptime(), chipTempC: null,
      },
      internet: cache.ok, brainStartedAt: startedAt, version,
      restartNeeded: codeDir ? await codeChanged(codeDir, Date.parse(startedAt)).catch(() => false) : false,
    };
  };
}
