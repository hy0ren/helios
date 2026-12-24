import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { freemem } from 'node:os';

// macOS counts reclaimable cache as used, so os.freemem() alone reads as nearly full and refuses loads that would fit.
export function parseVmStat(text: string): number | null {
  const size = Number(/page size of (\d+) bytes/.exec(text)?.[1]);
  const pages = (name: string) => Number(new RegExp(`^Pages ${name}:\\s+(\\d+)`, 'm').exec(text)?.[1] ?? 0);
  return size ? size * (pages('free') + pages('inactive') + pages('speculative')) : null;
}
export async function availableMemory(): Promise<number> {
  if (process.platform !== 'darwin') return freemem();
  return promisify(execFile)('/usr/bin/vm_stat').then(r => parseVmStat(r.stdout) ?? freemem(), () => freemem());
}
