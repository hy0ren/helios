import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

export interface Secrets { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; del(key: string): Promise<void>; names?(): Promise<string[]> }
// Daniel's call Nov 19: every Helios secret lives in the repo's gitignored .env (mode 0600), not the Keychain. Item `plaid-abc`
// is the line PLAID_ABC=…. Helios writes a base64 envelope so any bytes survive the file; a value Daniel pasted by hand is read
// as is. Parsed on each use and never loaded into process.env, which every agent the brain starts would inherit.
const identifier = (value: string) => { if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value)) throw new Error('Invalid secret identifier'); return value; };
// ponytail: case and punctuation fold together (a-b, a.b and A_B are one line); Helios's item names never collide that way.
export const envName = (key: string) => identifier(key).toUpperCase().replace(/[^A-Z0-9]/g, '_');
const envelope = 'helios-secret:v1:';
const failed = () => new Error('Secret store operation failed');

export function createSecrets(o: { file: string }): Secrets {
  let queue: Promise<unknown> = Promise.resolve();
  const read = () => readFile(o.file, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw failed(); });
  // Writes are serialized and atomic: the other lines are kept, the item's line is replaced or dropped, then tmp + rename.
  const write = (name: string, value: string | null) => {
    const run = queue.then(async () => {
      const lines = (await read()).split('\n').filter(l => !new RegExp(`^\\s*(export\\s+)?${name}\\s*=`).test(l));
      while (lines.length && !lines.at(-1)!.trim()) lines.pop();
      if (value !== null) lines.push(`${name}=${envelope}${Buffer.from(value, 'utf8').toString('base64')}`);
      const tmp = `${o.file}.${randomUUID()}.tmp`;
      try { await writeFile(tmp, lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 }); await rename(tmp, o.file); }
      catch { await unlink(tmp).catch(() => {}); throw failed(); }
    });
    queue = run.catch(() => {});
    return run;
  };
  return {
    async get(key) {
      const name = envName(key); await queue;
      const stored = parseEnv(await read())[name];
      if (stored === undefined || stored === '') return null;
      if (!stored.startsWith(envelope)) return stored.trim();
      const encoded = stored.slice(envelope.length), bytes = Buffer.from(encoded, 'base64');
      if (bytes.toString('base64') !== encoded || !Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes)) throw failed();
      return bytes.toString('utf8');
    },
    // Settings shows which keys exist: line names with a value, never the values.
    async names() { await queue; return Object.entries(parseEnv(await read())).filter(([, v]) => v !== '').map(([k]) => k); },
    async set(key, value) { await write(envName(key), value); },
    async del(key) { await write(envName(key), null); },
  };
}
