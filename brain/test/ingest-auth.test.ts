import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { createIngestAuth } from '../src/ingest-auth.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

async function setup(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'ingest-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const got: unknown[] = [], socket = join(dir, 'b.sock');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket } as never,
    vault, log, index, policy: createPolicy(log), appDir, probe: async () => true,
    ingestAuth: createIngestAuth({ dataDir: dir }), ingest: { health: async (body: unknown) => { got.push(body); return { ok: true }; } } });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host), key = new Authenticator();
  await mac.register(key);
  // The phone: a bare request with only the bearer token (no cookie, no Origin, no session header).
  const phone = (method: string, path: string, token: string, body?: unknown, sock = false) => new Promise<number>((ok, bad) => {
    const u = new URL(srv.url);
    request({ ...(sock ? { socketPath: socket } : { host: u.hostname, port: u.port }), path, method, headers: { host, authorization: `Bearer ${token}`, 'content-type': 'application/json' } },
      r => { r.resume(); ok(r.statusCode!); }).on('error', bad).end(body === undefined ? undefined : JSON.stringify(body));
  });
  const mint = async (scope = 'health') => mac.post('/api/ingest-tokens', { scope }, { 'x-helios-stepup': (await mac.stepUp(key)).body.stepUpToken });
  return { dir, mac, phone, mint, got, host };
}

test('a health token is minted only with a step-up, shown once and stored hashed', async t => {
  const f = await setup(t);
  assert.equal((await f.mac.post('/api/ingest-tokens', { scope: 'health' })).status, 403);
  assert.equal((await f.mint('mail')).status, 400);
  const r = await f.mint();
  assert.equal(r.status, 201);
  assert.match(r.body.token, /^[A-Za-z0-9_-]{40,}$/);
  const file = await readFile(join(f.dir, 'ingest.json'), 'utf8');
  assert.ok(!file.includes(r.body.token), 'only a hash is stored');
  assert.equal((await stat(join(f.dir, 'ingest.json'))).mode & 0o777, 0o600);
  const list = await f.mac.get('/api/ingest-tokens');
  assert.deepEqual(list.body.map((x: any) => [x.id, x.scope]), [[r.body.id, 'health']]);
  assert.ok(!JSON.stringify(list.body).includes(r.body.token));
});

test('the token works on /api/ingest/health and nowhere else', async t => {
  const f = await setup(t);
  const { token } = (await f.mint()).body;
  assert.equal(await f.phone('POST', '/api/ingest/health', token, { data: { metrics: [] } }), 200);
  assert.deepEqual(f.got, [{ data: { metrics: [] } }]);
  assert.equal(await f.phone('GET', '/api/people', token), 401);
  assert.equal(await f.phone('POST', '/api/approvals/0b6c6f8a-0000-4000-8000-000000000000', token, { decision: 'approve' }), 401);
  assert.equal(await f.phone('GET', '/api/stream', token), 401);
  assert.equal(await f.phone('POST', '/api/ingest/mail', token, {}), 401);
  assert.equal(await f.phone('POST', '/api/ingest-tokens', token, { scope: 'health' }), 401);
  assert.equal(await f.phone('POST', '/api/ingest/health', 'not-a-token', {}), 401);
  assert.equal(await f.phone('POST', '/api/ingest/health', token, {}, true), 404, 'never over the socket');
  assert.equal(f.got.length, 1);
});

test('a revoked token gets 401', async t => {
  const f = await setup(t);
  const { id, token } = (await f.mint()).body;
  assert.equal((await f.mac.req('DELETE', `/api/ingest-tokens/${id}`, undefined, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await f.mac.req('DELETE', `/api/ingest-tokens/${id}`, undefined, { origin: `http://${f.host}` })).status, 200);
  assert.equal(await f.phone('POST', '/api/ingest/health', token, {}), 401);
  assert.deepEqual((await f.mac.get('/api/ingest-tokens')).body, []);
});

test('a payload the ingest handler refuses is a 400, not a 500', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ingest-bad-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const ingestAuth = createIngestAuth({ dataDir: dir });
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault, log, index, policy: createPolicy(log), appDir, probe: async () => true, ingestAuth, ingest: { health: async () => { throw new Error('Not a Health Auto Export payload'); } } });
  t.after(() => srv.close());
  const { token } = await ingestAuth.mint('health');
  const u = new URL(srv.url);
  const status = await new Promise<number>((ok, bad) => request({ host: u.hostname, port: u.port, path: '/api/ingest/health', method: 'POST', headers: { host: `localhost:${u.port}`, authorization: `Bearer ${token}`, 'content-type': 'application/json' } },
    r => { r.resume(); ok(r.statusCode!); }).on('error', bad).end('{"nope":1}'));
  assert.equal(status, 400);
});

test('the desktop app mints a token over the socket only after its native confirm (x-helios-approver)', async t => {
  const f = await setup(t);
  const sock = (headers: Record<string, string>) => new Promise<{ status: number; body: any }>((ok, bad) => {
    request({ socketPath: join(f.dir, 'b.sock'), path: '/api/ingest-tokens', method: 'POST', headers: { host: 'localhost', 'content-type': 'application/json', ...headers } },
      r => { let s = ''; r.on('data', c => { s += c; }); r.on('end', () => ok({ status: r.statusCode!, body: s ? JSON.parse(s) : {} })); }).on('error', bad).end(JSON.stringify({ scope: 'health' }));
  });
  assert.equal((await sock({})).status, 403, 'the renderer alone cannot mint');
  const made = await sock({ 'x-helios-approver': 'desktop' });
  assert.equal(made.status, 201); assert.equal(made.body.scope, 'health'); assert.match(made.body.token, /^[A-Za-z0-9_-]{20,}$/);
});
