import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';

export type Track = <T extends ChildProcess>(child: T) => T;

// CLI probes that must not outlive the brain: close() aborts `signal` and waits up to 3 s for the tracked children to exit.
export function createProbes() {
  const closing = new AbortController(), live = new Set<ChildProcess>();
  const track: Track = child => {
    live.add(child);
    child.once('exit', () => live.delete(child)).once('error', () => { if (child.pid === undefined) live.delete(child); });
    return child;
  };
  return { track, signal: closing.signal, close: async () => {
    closing.abort();
    const exited = Promise.all([...live].map(child => new Promise(ok => child.once('exit', ok))));
    await Promise.race([exited, new Promise(ok => setTimeout(ok, 3000).unref())]);
  } };
}
export const agyBins = (home: string) => ['agy', join(home, '.local/bin/agy'), join(home, '.antigravity/bin/agy'), '/opt/homebrew/bin/agy', '/usr/local/bin/agy'];
