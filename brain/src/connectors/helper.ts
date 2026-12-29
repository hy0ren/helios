import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NeedsSignIn } from './base.ts';

export interface HelperOptions { run?: (bin: string) => Promise<string>; binPath?: string }
// export.swift exits with this code when macOS denies access.
const DENIED = 3;

// The Swift exporter for `name` (Contacts, Reminders), run for its output.
export function createHelper(name: string, o: HelperOptions): () => Promise<string> {
  const id = name.toLowerCase(), bin = o.binPath ?? join(process.env.HELIOS_BIN_DIR ?? join(homedir(), 'Helios', 'bin'), `helios-${id}`);
  const run = o.run ?? (async (file: string) => (await promisify(execFile)(file, [], { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 })).stdout);
  return async () => {
    try { return await run(bin); }
    catch (e) {
      const code = (e as { code?: unknown }).code;
      if (code === 'ENOENT') throw new Error(`${name} helper missing: run bash tools/${id}/build.sh`);
      if (code === DENIED) throw new NeedsSignIn({ need: `Needs ${name} access: System Settings › Privacy & Security › ${name} › allow helios-${id}` });
      throw new Error(`${name} export failed`);
    }
  };
}
