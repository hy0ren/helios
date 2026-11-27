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
import { deviceLabel } from '../src/auth.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

test('device labels come from the user agent', () => {
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'), 'iPhone, Safari');
  assert.equal(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'), 'Mac, Chrome');
  assert.equal(deviceLabel(undefined), 'Unknown device');
});

test('signed-in devices: listed without tokens, this device marked, any one signed out, all others signed out', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'devices-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(':memory:');
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const socket = join(dir, 'b.sock');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket } as never, vault, log, index, policy: createPolicy(log), appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, key = new Authenticator();
  const mac = new Client(srv.url, host, undefined, { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36' });
  const other = new Client(srv.url, host, undefined, { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1' });
  const third = new Client(srv.url, host);
  assert.equal((await mac.get('/api/devices')).status, 401);
  await mac.register(key); await other.login(key); await third.login(key);
  const list = await mac.get('/api/devices');
  assert.equal(list.status, 200); assert.equal(list.body.length, 3);
  const me = list.body.find((d: any) => d.current);
  assert.equal(me.label, 'Mac, Chrome'); assert.ok(Date.parse(me.created) > 0 && Date.parse(me.expires) > Date.parse(me.created));
  assert.equal(list.body.filter((d: any) => d.current).length, 1);
  const sessions = await readFile(join(dir, 'sessions.json'), 'utf8');
  for (const d of list.body) { assert.match(d.id, /^[0-9a-f]{32}$/); assert.ok(!sessions.includes(d.id), 'the id is not the stored session key'); }
  assert.ok(!mac.cookie.includes(me.id));
  // Sign out the phone: from another site it's refused; from Helios it works and the phone is out.
  const phone = list.body.find((d: any) => d.label === 'iPhone, Safari');
  assert.equal((await mac.req('DELETE', `/api/devices/${phone.id}`, undefined, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await mac.req('DELETE', `/api/devices/${phone.id}`, undefined, { origin: mac.origin })).status, 200);
  assert.equal((await other.get('/api/devices')).status, 401, 'the phone is signed out');
  assert.equal((await mac.req('DELETE', `/api/devices/${phone.id}`, undefined, { origin: mac.origin })).status, 404);
  // Sign out every other device; this one stays.
  assert.deepEqual((await mac.post('/api/devices/others', {})).body, { signedOut: 1 });
  assert.equal((await third.get('/api/devices')).status, 401);
  assert.equal((await mac.get('/api/devices')).body.length, 1);
  // The desktop app (socket) sees the list too, with no current session.
  const viaSocket = await new Promise<any>((ok, bad) => request({ socketPath: socket, path: '/api/devices', method: 'GET', headers: { host: 'localhost' } },
    r => { let s = ''; r.on('data', c => { s += c; }); r.on('end', () => ok(JSON.parse(s))); }).on('error', bad).end());
  assert.equal(viaSocket.length, 1); assert.equal(viaSocket[0].current, false);
});
