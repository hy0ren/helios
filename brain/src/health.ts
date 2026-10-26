import { totalmem, freemem, uptime } from 'node:os';
import { statfs } from 'node:fs/promises';

export type Probe = () => Promise<boolean>;

export const realProbe: Probe = async () => {
  try {
    const r = await fetch('https://www.apple.com/library/test/success.html', { method: 'HEAD', signal: AbortSignal.timeout(3000) });
    return r.ok;
  } catch { return false; }
};

export function createHealth(probe: Probe, version: string, startedAt = new Date().toISOString()) {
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
    };
  };
}
