import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IncomingMessage } from 'node:http';
import { HttpError } from './auth.ts';

// Push-only tokens for devices that can't do passkeys (Health Auto Export on the phone). A token opens exactly one
// route, POST /api/ingest/<scope>; it is shown once and only its hash is kept.
export const SCOPES = ['health'] as const;
export type Scope = typeof SCOPES[number];
interface Row { id: string; scope: Scope; hash: string; created: string }

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function createIngestAuth(d: { dataDir: string; now?: () => number }) {
  const file = join(d.dataDir, 'ingest.json');
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  const load = async (): Promise<Row[]> => JSON.parse(await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return '[]'; throw e; }));
  async function save(rows: Row[]) {
    const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
    try { await writeFile(tmp, JSON.stringify(rows, null, 2), { flag: 'wx', mode: 0o600 }); await rename(tmp, file); } catch (e) { await unlink(tmp).catch(() => {}); throw e; }
  }

  // Called only after the server verified a passkey step-up.
  const mint = (scope: Scope) => serial(async () => {
    const token = randomBytes(32).toString('base64url'), id = randomUUID();
    await save([...await load(), { id, scope, hash: sha(token), created: new Date(d.now?.() ?? Date.now()).toISOString() }]);
    return { id, scope, token };
  });
  const list = async () => (await load()).map(({ hash, ...r }) => r);
  const revoke = (id: string) => serial(async () => { const rows = await load(), next = rows.filter(r => r.id !== id); if (next.length === rows.length) return false; await save(next); return true; });

  // Bearer token for this scope, or 401. Never accepts a session, and never opens any other route.
  async function requireIngest(req: IncomingMessage, scope: string): Promise<void> {
    const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(String(req.headers.authorization ?? ''));
    const hash = m && sha(m[1]);
    if (!hash || !(await load()).some(r => r.scope === scope && r.hash === hash)) throw new HttpError(401, 'A valid ingest token is required');
  }
  return { mint, list, revoke, requireIngest };
}
export type IngestAuth = ReturnType<typeof createIngestAuth>;
