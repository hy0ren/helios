import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

const viaSocket = (socket: string, method: string, path: string, headers: Record<string, string> = {}) => new Promise<{ status: number; body: any }>((ok, bad) =>
  request({ socketPath: socket, path, method, headers: { host: 'localhost', ...headers } },
    r => { let s = ''; r.on('data', c => { s += c; }); r.on('end', () => ok({ status: r.statusCode!, body: JSON.parse(s) })); }).on('error', bad).end());

test('passkeys: listed without keys, renamed, removed with a step-up, never the last one on this Mac', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'passkeys-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(':memory:');
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const socket = join(dir, 'b.sock');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket } as never, vault, log, index, policy: createPolicy(log), appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, a = new Authenticator(), b = new Authenticator();
  const mac = new Client(srv.url, host, undefined, { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36' });
  const other = new Client(srv.url, host, undefined, { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15' });
  assert.equal((await mac.get('/api/passkeys')).status, 401);
  await mac.register(a);
  let list = (await mac.get('/api/passkeys')).body;
  assert.equal(list.length, 1); assert.equal(list[0].name, 'Mac, Chrome'); assert.equal(list[0].current, true); assert.equal(list[0].phone, false);
  assert.match(list[0].id, /^[0-9a-f]{32}$/);
  const stored = await readFile(join(dir, 'passkeys.json'), 'utf8');
  assert.ok(!stored.includes(list[0].id), 'the id is not the credential id');
  assert.ok(!('publicKey' in list[0]) && !('counter' in list[0]));
  // The last passkey on this Mac can't go: an empty store would reopen first-time setup.
  const up = async (c: Client, k: Authenticator) => ({ 'x-helios-stepup': (await c.stepUp(k)).body.stepUpToken, origin: c.origin });
  assert.equal((await mac.req('DELETE', `/api/passkeys/${list[0].id}`, undefined, await up(mac, a))).status, 409);
  // Add a second passkey (signed in, with a step-up); another browser signs in with it.
  assert.equal((await mac.register(b, { 'x-helios-stepup': (await mac.stepUp(a)).body.stepUpToken })).status, 200);
  await other.login(b);
  list = (await mac.get('/api/passkeys')).body;
  assert.equal(list.length, 2);
  const keyA = list.find((k: any) => k.current), keyB = list.find((k: any) => !k.current);
  assert.ok(keyB.used, 'signing in records when it was last used');
  // Rename: Origin-checked, trimmed, 1–60 characters.
  assert.equal((await mac.req('PATCH', `/api/passkeys/${keyA.id}`, { name: 'Work Mac' }, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await mac.req('PATCH', `/api/passkeys/${keyA.id}`, { name: '  ' }, { origin: mac.origin })).status, 400);
  assert.equal((await mac.req('PATCH', `/api/passkeys/${keyA.id}`, { name: 'x'.repeat(61) }, { origin: mac.origin })).status, 400);
  assert.equal((await mac.req('PATCH', `/api/passkeys/${keyA.id}`, { name: '  Work Mac ' }, { origin: mac.origin })).status, 200);
  assert.equal((await mac.get('/api/passkeys')).body.find((k: any) => k.id === keyA.id).name, 'Work Mac');
  // Remove: needs a fresh step-up; it signs out what signed in with that passkey.
  assert.equal((await mac.req('DELETE', `/api/passkeys/${keyB.id}`, undefined, { origin: mac.origin })).status, 403);
  const gone = await mac.req('DELETE', `/api/passkeys/${keyB.id}`, undefined, await up(mac, a));
  assert.equal(gone.status, 200); assert.equal(gone.body.signedOut, 1);
  assert.equal((await other.get('/api/passkeys')).status, 401, 'the browser that used it is signed out');
  assert.equal((await other.login(b)).status, 400, 'the removed passkey no longer signs in');
  assert.equal((await mac.req('DELETE', `/api/passkeys/${keyB.id}`, undefined, await up(mac, a))).status, 404);
  // The desktop app: lists and renames; removing needs its native dialog's marker.
  assert.equal((await viaSocket(socket, 'GET', '/api/passkeys')).body.length, 1);
  assert.equal((await viaSocket(socket, 'DELETE', `/api/passkeys/${keyA.id}`)).status, 403);
  assert.equal((await viaSocket(socket, 'DELETE', `/api/passkeys/${keyA.id}`, { 'x-helios-approver': 'desktop' })).status, 409);
});
