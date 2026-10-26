import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, symlink } from 'node:fs/promises';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

let cookie = '', session = '';
const setup = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'srv-'));
  const vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout();
  const log = new EventLog(vault);
  const index = new Index(join(dir, 'index.db'));
  const appDir = join(dir, 'dist');
  await (await import('node:fs/promises')).mkdir(appDir);
  await writeFile(join(appDir, 'index.html'), '<html>hi</html>');
  const config = { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [] };
  const srv = await startServer({ config, vault, log, index, policy: createPolicy(log), appDir, probe: async () => true, version: '1.2.3' });
  // R3: every /api route needs a session; sign in once with a software passkey.
  const mac = new Client(srv.url, `localhost:${new URL(srv.url).port}`);
  const passkey = new Authenticator();
  await mac.register(passkey);
  cookie = mac.cookie; session = mac.session;
  log.on((e) => index.apply(e)); // as main.ts wires it
  return { srv, log, index, dir, appDir, passkey };
};

const get = (url: string, path: string, host?: string) => new Promise<{ status: number; body: string }>((ok, bad) => {
  const u = new URL(url);
  request({ host: u.hostname, port: u.port, path, headers: { cookie, 'x-helios-session': session, ...(host ? { host } : {}) } }, (r) => {
    let body = ''; r.on('data', (c) => (body += c)); r.on('end', () => ok({ status: r.statusCode!, body }));
  }).on('error', bad).end();
});

test('people empty then populated', async () => {
  const { srv, index } = await setup();
  try {
    assert.deepEqual(JSON.parse((await get(srv.url, '/api/people')).body), []);
    index.upsert('people', { id: 'p1', name: 'Ann' });
    assert.deepEqual(JSON.parse((await get(srv.url, '/api/people')).body), [{ id: 'p1', name: 'Ann' }]);
  } finally { await srv.close(); }
});

test('bad Host is 421 everywhere', async () => {
  const { srv } = await setup();
  try {
    for (const p of ['/', '/api/people', '/api/stream', '/api/health']) assert.equal((await get(srv.url, p, 'evil.example')).status, 421);
  } finally { await srv.close(); }
});

test('unknown collection 404, traversal 404, health shape', async () => {
  const { srv } = await setup();
  try {
    const r = await get(srv.url, '/api/nope');
    assert.equal(r.status, 404); assert.deepEqual(JSON.parse(r.body), { error: 'Unknown collection' });
    assert.equal((await get(srv.url, '/..%2f..%2fetc%2fpasswd')).status, 404);
    assert.equal((await get(srv.url, '/%E0%A4%A')).status, 404);
    const h = JSON.parse((await get(srv.url, '/api/health')).body);
    assert.equal(h.internet, true); assert.equal(h.version, '1.2.3'); assert.equal(h.studio.chipTempC, null);
    assert.ok(h.studio.memTotal > 0 && h.studio.diskTotal > 0);
  } finally { await srv.close(); }
});

test('GET / serves index with CSP', async () => {
  const { srv } = await setup();
  try {
    const r = await fetch(srv.url + '/');
    assert.equal(await r.text(), '<html>hi</html>');
    const csp = r.headers.get('content-security-policy')!;
    assert.ok(csp.startsWith("default-src 'self';") && csp.includes('https://fonts.googleapis.com') && csp.includes('https://fonts.gstatic.com'));
  } finally { await srv.close(); }
});

test('SSE delivers notifications on notify and collection on upsert', async () => {
  const { srv, log, index } = await setup();
  const ac = new AbortController();
  try {
    const r = await fetch(srv.url + '/api/stream', { signal: ac.signal, headers: { cookie } });
    const reader = r.body!.getReader();
    let buf = '';
    const until = (needle: string) => Promise.race([
      (async () => {
        while (!buf.includes(needle)) {
          const { done, value } = await reader.read();
          if (done) throw new Error('stream ended');
          buf += new TextDecoder().decode(value);
        }
      })(),
      new Promise<never>((_, b) => setTimeout(() => b(new Error('timeout waiting for ' + needle)), 1000).unref()),
    ]);
    await until(': ok');
    await log.append({ type: 'notify', title: 'x' });
    await until('{"type":"notifications"}');
    index.upsert('people', { id: 'p2' });
    await until('{"type":"people"}');
    assert.ok(buf.includes('event: data\ndata: '));
  } finally { ac.abort(); await srv.close(); }
});

const raw = (url: string, text: string) => new Promise<string>((ok, bad) => {
  const s = connect(Number(new URL(url).port), '127.0.0.1', () => s.write(text));
  let out = ''; s.on('data', (c) => (out += c)); s.on('end', () => ok(out)); s.on('error', bad);
  setTimeout(() => { s.destroy(); ok(out); }, 500).unref();
});

test('missing Host is 421; absolute-form target is 400', async () => {
  const { srv } = await setup();
  try {
    assert.match(await raw(srv.url, 'GET / HTTP/1.0\r\n\r\n'), /^HTTP\/1\.1 421/);
    const port = new URL(srv.url).port;
    assert.match(await raw(srv.url, `GET http://evil/x HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`), /^HTTP\/1\.1 400/);
  } finally { await srv.close(); }
});

test('symlink escaping appDir is 404', async () => {
  const { srv, dir, appDir } = await setup();
  try {
    await writeFile(join(dir, 'secret.txt'), 'secret');
    await symlink(join(dir, 'secret.txt'), join(appDir, 'leak.txt'));
    assert.equal((await get(srv.url, '/leak.txt')).status, 404);
    assert.equal((await get(srv.url, '/index.html')).status, 200);
  } finally { await srv.close(); }
});

test('HEAD /api/stream answers 200 and ends without registering an SSE client', async () => {
  const { srv, index } = await setup();
  try {
    const r = await new Promise<{ status: number; ended: boolean }>((ok, bad) => {
      const u = new URL(srv.url);
      const q = request({ host: u.hostname, port: u.port, path: '/api/stream', method: 'HEAD', headers: { cookie } }, (res) => {
        res.resume(); res.on('end', () => ok({ status: res.statusCode!, ended: true }));
      }).on('error', bad);
      setTimeout(() => { q.destroy(); bad(new Error('HEAD /api/stream did not end')); }, 1000).unref();
      q.end();
    });
    assert.deepEqual(r, { status: 200, ended: true });
    index.upsert('people', { id: 'p3' }); // would write to a leaked client; must not throw
  } finally { await srv.close(); }
});

test('session needs cookie AND matching X-Helios-Session; /api/stream is cookie-only', async () => {
  const { srv, passkey } = await setup();
  const mine = { cookie, session };
  try {
    const port = new URL(srv.url).port;
    const other = new Client(srv.url, `localhost:${port}`); // a second, independent session (another browser)
    assert.equal((await other.login(passkey)).status, 200);
    assert.ok(other.session && other.session !== mine.session);
    const h = (c: string, s?: string) => ({ cookie: c, ...(s === undefined ? {} : { 'x-helios-session': s }) });
    const st = (headers: Record<string, string>, path = '/api/people', method = 'GET') => new Promise<number>((ok, bad) => {
      const q = request({ host: '127.0.0.1', port, path, method, headers }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', bad);
      q.end();
    });
    assert.equal(await st(h(mine.cookie)), 401, 'cookie without header');
    assert.equal(await st({ 'x-helios-session': mine.session }), 401, 'header without cookie');
    assert.equal(await st(h(mine.cookie, 'x'.repeat(43))), 401, 'wrong header');
    assert.equal(await st(h(mine.cookie, other.session)), 401, 'header from another session');
    assert.equal(await st(h(mine.cookie, mine.session)), 200, 'cookie + header');
    assert.equal(await st(h(mine.cookie), '/api/stream', 'HEAD'), 200, 'stream with cookie only');
  } finally { await srv.close(); }
});
