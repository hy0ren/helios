import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, symlink, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer, type Deps } from '../src/server.ts';
import { createComms } from '../src/comms.ts';
import type { ChatRequest } from '../src/chat.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

let cookie = '', session = '';
const setup = async (connectors?: Deps['connectors'], extra: Partial<Deps> = {}, withSocket = false) => {
  const dir = await mkdtemp(join(tmpdir(), 'srv-'));
  const vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout();
  const log = new EventLog(vault);
  const index = new Index(join(dir, 'index.db'));
  const appDir = join(dir, 'dist');
  await (await import('node:fs/promises')).mkdir(appDir);
  await writeFile(join(appDir, 'index.html'), '<html>hi</html>');
  const config = { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [],
    ...(withSocket ? { socket: join(dir, 'brain.sock') } : {}) };
  const srv = await startServer({ config, vault, log, index, policy: createPolicy(log), appDir, probe: async () => true, version: '1.2.3', connectors, ...extra });
  // R3: every /api route needs a session; sign in once with a software passkey.
  const mac = new Client(srv.url, `localhost:${new URL(srv.url).port}`);
  const passkey = new Authenticator();
  await mac.register(passkey);
  cookie = mac.cookie; session = mac.session;
  log.on((e) => index.apply(e)); // as main.ts wires it
  return { srv, log, index, dir, appDir, passkey, mac };
};

const get = (url: string, path: string, host?: string) => new Promise<{ status: number; body: string }>((ok, bad) => {
  const u = new URL(url);
  request({ host: u.hostname, port: u.port, path, headers: { cookie, 'x-helios-session': session, ...(host ? { host } : {}) } }, (r) => {
    let body = ''; r.on('data', (c) => (body += c)); r.on('end', () => ok({ status: r.statusCode!, body }));
  }).on('error', bad).end();
});

test('a signed-in voice turn uses the chat model override', async t => {
  const seen: ChatRequest[] = [];
  const voice = { close() {}, async *stream(_audio:Buffer,_mime:string,input:ChatRequest) {
    seen.push(input);
    yield {event:'done',data:{}};
  } } as Deps['voice'];
  const {srv,mac,dir} = await setup(undefined,{voice});
  t.after(async()=>{ await srv.close(); await rm(dir,{recursive:true,force:true}); });
  const headers = {host:mac.host,origin:mac.origin,cookie:mac.cookie,'x-helios-session':mac.session,'content-type':'audio/wav'};
  const turn = (choice:string) => new Promise<{status:number,body:string}>((ok,bad)=>{
    const url=new URL('/api/voice/turn',srv.url);
    url.search=new URLSearchParams({choice,model:'gpt-fixture',effort:'High'}).toString();
    request(url,{method:'POST',headers},res=>{
      let body='';
      res.on('data',chunk=>{body+=chunk;});
      res.on('end',()=>ok({status:res.statusCode!,body}));
      res.on('error',bad);
    }).on('error',bad).end('voice fixture');
  });
  const auto = await turn('Auto');
  assert.equal(auto.status,400,auto.body);
  const codex = await turn('Codex');
  assert.equal(codex.status,200,codex.body);
  assert.match(codex.body,/event: done/);
  assert.deepEqual(seen.map(({choice,model,effort})=>({choice,model,effort})),
    [{choice:'Codex',model:'gpt-fixture',effort:'High'}]);
});

test('people empty then populated', async () => {
  const { srv, index } = await setup();
  try {
    assert.deepEqual(JSON.parse((await get(srv.url, '/api/people')).body), []);
    index.upsert('people', { id: 'p1', name: 'Ann' });
    assert.deepEqual(JSON.parse((await get(srv.url, '/api/people')).body), [{ id: 'p1', name: 'Ann' }]);
  } finally { await srv.close(); }
});

test('large collection GETs use gzip only for authenticated TCP clients that accept it', async t => {
  const { srv, index, dir, mac } = await setup(undefined, {}, true);
  t.after(async () => { await srv.close(); await rm(dir, { recursive: true, force: true }); });
  index.upsert('chats', { id: 'recent', updatedAt: '2026-12-18', messages: ['Recent'] });
  index.upsert('chats', { id: 'older', updatedAt: '2026-12-01', messages: ['안녕하세요 '.repeat(600)] });
  const expected = Buffer.from(JSON.stringify(index.list('chats')));
  const raw = (encoding?: string, options: { path?: string; method?: string; local?: boolean; authenticated?: boolean } = {}) =>
    new Promise<{ status: number; headers: import('node:http').IncomingHttpHeaders; body: Buffer }>((ok, bad) => {
      const url = new URL(srv.url);
      const target = options.local ? { socketPath: join(dir, 'brain.sock') } : { host: url.hostname, port: url.port };
      const headers = { ...(options.authenticated === false ? {} : { host: mac.host, cookie: mac.cookie, 'x-helios-session': mac.session }),
        ...(encoding === undefined ? {} : { 'accept-encoding': encoding }) };
      request({ ...target, path: options.path ?? '/api/chats', method: options.method, headers }, res => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(chunk)).on('error', bad).on('end', () => {
          ok({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) });
        });
      }).on('error', bad).end();
    });
  const zipped = await raw('br, GZIP; q=0.4');
  assert.equal(zipped.status, 200);
  assert.equal(zipped.headers['content-encoding'], 'gzip');
  assert.equal(zipped.headers.vary, 'Accept-Encoding');
  assert.equal(zipped.headers['cache-control'], 'private, no-store');
  assert.deepEqual(gunzipSync(zipped.body), expected);
  assert.ok(zipped.body.length < expected.length);
  for (const encoding of [undefined, 'br', 'gzip; q=0, *;q=1', 'gzip;q=0, gzip;q=1', '*', 'x-gzip']) {
    const plain = await raw(encoding);
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.equal(plain.headers.vary, 'Accept-Encoding');
    assert.equal(plain.headers['cache-control'], 'private, no-store');
    assert.deepEqual(plain.body, expected);
  }
  const local = await raw('gzip', { local: true });
  assert.equal(local.headers['content-encoding'], undefined);
  assert.deepEqual(local.body, expected);
  const small = await raw('gzip', { path: '/api/people' });
  assert.equal(small.headers['content-encoding'], undefined);
  assert.equal(small.body.toString(), '[]');
  const head = await raw('gzip', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers['content-encoding'], undefined);
  assert.equal(head.body.length, 0);
  const denied = await raw('gzip', { authenticated: false });
  assert.equal(denied.status, 401);
  assert.equal(denied.headers['content-encoding'], undefined);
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
      new Promise<never>((_, b) => setTimeout(() => b(new Error('timeout waiting for ' + needle)), 10000).unref()),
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

test('the app page is gzipped for browsers that accept it and answers 304 when unchanged', async () => {
  const { srv, appDir } = await setup();
  try {
    const page = '<html>' + 'flight deck '.repeat(500) + '</html>';
    await writeFile(join(appDir, 'index.html'), page);
    const raw = (headers: Record<string, string>) => new Promise<{ status: number; headers: Record<string, unknown>; body: Buffer }>((ok, bad) => {
      const u = new URL(srv.url);
      request({ host: u.hostname, port: u.port, path: '/', headers }, (r) => {
        const chunks: Buffer[] = []; r.on('data', (c) => chunks.push(c)); r.on('end', () => ok({ status: r.statusCode!, headers: r.headers, body: Buffer.concat(chunks) }));
      }).on('error', bad).end();
    });
    const zipped = await raw({ 'accept-encoding': 'gzip, br' });
    assert.equal(zipped.headers['content-encoding'], 'gzip');
    assert.equal(zipped.headers['vary'], 'accept-encoding');
    assert.equal((await import('node:zlib')).gunzipSync(zipped.body).toString(), page);
    assert.match(String(zipped.headers['content-security-policy']), /default-src 'self'/);
    assert.equal((await raw({ 'accept-encoding': 'gzip;q=0' })).headers['content-encoding'], undefined);
    const plain = await raw({});
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.equal(plain.body.toString(), page);
    const etag = String(plain.headers.etag);
    assert.ok(etag && etag === zipped.headers.etag);
    assert.equal(plain.headers['cache-control'], 'no-cache');
    const again = await raw({ 'if-none-match': etag, 'accept-encoding': 'gzip' });
    assert.equal(again.status, 304);
    assert.equal(again.body.length, 0);
    await writeFile(join(appDir, 'index.html'), page + ' ');
    assert.equal((await raw({ 'if-none-match': etag })).status, 200, 'a rebuilt app is sent again');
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
      setTimeout(() => { q.destroy(); bad(new Error('HEAD /api/stream did not end')); }, 10000).unref();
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

test('Kiwix navigation accepts session cookie alone and confines upstream content', async t => {
  const { createServer } = await import('node:http');
  let seen: any;
  const upstream = createServer((req, res) => {
    seen = req;
    if (req.url === '/script') return res.writeHead(200, { 'content-type': 'text/javascript' }).end('parent.hacked=true');
    if (req.url === '/css') return res.writeHead(200, { 'content-type': 'text/css' }).end('@import "/skin/base.css"; a{background:url(/skin/icon.png)}');
    if (req.url === '/foreign') return res.writeHead(302, { location: 'https://evil.example/' }).end();
    if (req.url === '/redirect') return res.writeHead(302, { location: '/content/book/Next' }).end();
    res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'bad=1' }).end('<script>parent.hacked=true</script><a href="/content/book/Next?x=1&amp;y=2">Next</a><img src="/skin/icon.png"><a href="/api/chats">Bad</a>');
  });
  await new Promise<void>(r => upstream.listen(0, '127.0.0.1', r));
  t.after(() => new Promise<void>(r => { upstream.close(() => r()); upstream.closeAllConnections(); }));
  const f = await setup(); t.after(() => f.srv.close());
  // Reuse the temp fixture but create a second brain with a fixed-target fetch transport seam.
  const srv = await startServer({ config: { vault: f.dir, root: join(f.dir, 'Helios'), port: 0, dataDir: f.dir, owner: '', hosts: [] }, vault: new Vault(join(f.dir, 'Helios')), log: f.log, index: f.index, policy: createPolicy(f.log), appDir: f.appDir,
    kiwixFetch: (url, opts) => { const u = new URL(String(url)); assert.equal(u.origin, 'http://127.0.0.1:4110'); return fetch(`http://127.0.0.1:${(upstream.address() as any).port}${u.pathname}${u.search}`, opts); } });
  t.after(() => srv.close());
  const client = new Client(srv.url, `localhost:${new URL(srv.url).port}`);
  assert.equal((await client.get('/kiwix/content/book/Article')).status, 401);
  await client.login(f.passkey); client.session = '';
  assert.equal((await client.get('/api/chats')).status, 401);
  const result = await client.get('/kiwix/content/book/Article');
  assert.equal(result.status, 200); assert.match(result.body, /href="\/kiwix\/content\/book\/Next\?x=1&amp;y=2"/); assert.match(result.body, /src="\/kiwix\/skin\/icon.png"/);
  assert.match(result.body, /href="\/kiwix\/api\/chats"/); assert.equal(seen.headers.cookie, undefined); assert.equal(seen.headers['x-helios-session'], undefined); assert.equal(result.setCookie.length, 0);
  const response = await fetch(srv.url + '/kiwix/content/book/Article', { headers: { cookie: client.cookie } });
  assert.match(response.headers.get('content-security-policy')!, /sandbox allow-same-origin;.*script-src 'none'/);
  assert.equal((await client.get('/kiwix/foreign')).status, 502);
  assert.equal((await client.get('/kiwix/script')).status, 502);
  const css = await client.get('/kiwix/css'); assert.match(css.body, /@import "\/kiwix\/skin\/base.css"/); assert.match(css.body, /url\("\/kiwix\/skin\/icon.png"\)/);
  assert.equal((await client.post('/kiwix/content/book/Article')).status, 405);
  assert.equal((await client.get('/kiwix/content/book/Article', { host: 'evil.example' })).status, 421);
  const redirect = await fetch(srv.url + '/kiwix/redirect', { headers: { cookie: client.cookie }, redirect: 'manual' });
  assert.equal(redirect.headers.get('location'), '/kiwix/content/book/Next');
  assert.equal((await client.req('HEAD', '/kiwix/content/book/Article')).body, '');
});


test('connector routes retain session/header/origin guards and safe methods/statuses', async () => {
  let syncs = 0, closed = 0, fail = false;
  const connectors = { records: () => [{ id: 'one', name: 'One' }] as any, sync: async () => { syncs++; if (fail) throw Error('RAW TOKEN'); }, close: async () => { closed++; } };
  const { srv } = await setup(connectors);
  const headers = { cookie, 'x-helios-session': session, origin: srv.url };
  try {
    assert.equal((await fetch(srv.url + '/api/connectors')).status, 401);
    assert.equal((await fetch(srv.url + '/api/connectors', { headers: { cookie } })).status, 401);
    assert.deepEqual(await (await fetch(srv.url + '/api/connectors', { headers })).json(), [{ id: 'one', name: 'One' }]);
    for (const route of ['/api/connectors', '/api/connectors/one/sync']) {
      assert.equal((await fetch(srv.url + route, { method: 'POST', headers: { ...headers, origin: 'http://evil.example' } })).status, 403);
      assert.equal((await fetch(srv.url + route, { method: 'POST', headers: { origin: srv.url } })).status, 401);
    }
    assert.equal(syncs, 0);
    assert.equal((await fetch(srv.url + '/api/connectors/one/sync', { headers })).status, 405);
    assert.equal((await fetch(srv.url + '/api/connectors', { method: 'POST', headers })).status, 405);
    assert.equal((await fetch(srv.url + '/api/connectors/missing/sync', { method: 'POST', headers })).status, 404);
    assert.equal((await fetch(srv.url + '/api/connectors/one/sync', { method: 'POST', headers })).status, 200);
    fail = true;
    const failed = await fetch(srv.url + '/api/connectors/one/sync', { method: 'POST', headers });
    assert.equal(failed.status, 409); assert.deepEqual(await failed.json(), { error: 'Connector sync failed' });
    assert.equal(syncs, 2);
  } finally { await srv.close(); }
  assert.equal(closed, 1);
});

test('connector routes return unavailable without an optional registry', async () => {
  const { srv } = await setup();
  try {
    const headers = { cookie, 'x-helios-session': session, origin: srv.url };
    assert.equal((await fetch(srv.url + '/api/connectors', { headers })).status, 503);
    assert.equal((await fetch(srv.url + '/api/connectors/one/sync', { method: 'POST', headers })).status, 503);
  } finally { await srv.close(); }
});

test('schedule route lists jobs behind the session', async () => {
  const jobs = [{ id: 'markets', when: 'every 6h', next: null, running: false, last: null }];
  const { srv, mac } = await setup(undefined, { schedule: () => jobs });
  try {
    assert.equal((await get(srv.url, '/api/schedule')).status, 200);
    assert.deepEqual(JSON.parse((await get(srv.url, '/api/schedule')).body), { jobs });
    assert.equal((await mac.post('/api/schedule', {})).status, 405);
  } finally { await srv.close(); }
});

test('Comms routes: overview, channels, posting, bad ids; 503 when Comms is off', async () => {
  const off = await setup();
  try { assert.equal((await get(off.srv.url, '/api/comms')).status, 503); } finally { await off.srv.close(); }
  const dir = await mkdtemp(join(tmpdir(), 'srv-comms-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const scout = { id: 'scout', n: 'Scout', role: 'Scout', tool: 'claude', paused: false, realm: { workspace: '/w', folders: [], tools: [] }, brief: '' };
  const runner = { startDef: async () => { throw new Error('no agents in tests'); }, waitEnd: () => new Promise(() => {}), cancelJob: async () => false };
  const comms = createComms({ vault, agents: { list: () => [scout], get: (id: string) => id === 'scout' ? scout : undefined, load: async () => {} } as never, runner: runner as never });
  const { srv, mac } = await setup(undefined, { comms });
  try {
    const o = JSON.parse((await get(srv.url, '/api/comms')).body);
    assert.deepEqual(o.channels.map((c: { id: string }) => c.id), ['general', 'dm-scout']);
    assert.equal((await mac.post('/api/comms/channels', { name: 'Drops' })).status, 201);
    const posted = await mac.post('/api/comms/drops/messages', { text: 'hello' });
    assert.equal(posted.status, 201);
    assert.equal(JSON.parse((await get(srv.url, '/api/comms/drops/messages')).body)[0].text, 'hello');
    assert.equal((await mac.post('/api/comms/nope/messages', { text: 'x' })).status, 404);
    assert.equal((await get(srv.url, '/api/comms/..%2Fetc/messages')).status, 404);
    assert.equal((await mac.post('/api/comms/general/messages', { text: '' })).status, 400);
    assert.equal((await mac.post('/api/comms/jobs/job-00000000-0000-0000-0000-000000000000/stop')).status, 409);
    const og = { origin: (mac as any).origin };
    const patched = await mac.req('PATCH', '/api/comms/channels/drops', { topic: 'Capsule two' }, og); assert.equal(patched.body.topic, 'Capsule two', JSON.stringify(patched));
    assert.equal(JSON.parse((await get(srv.url, '/api/comms/search?q=hello')).body)[0].text, 'hello');
    const msg = posted.body.id;
    assert.equal((await mac.req('PATCH', `/api/comms/drops/messages/${msg}`, { text: 'hello again' }, og)).body.text, 'hello again');
    assert.equal((await mac.req('PATCH', `/api/comms/drops/messages/${msg}`, { pinned: true }, og)).body.pinned, true);
    assert.equal((await mac.req('PATCH', `/api/comms/drops/messages/${msg}`, { pinned: 'yes' }, og)).status, 400);
    assert.equal((await mac.req('PATCH', '/api/comms/drops/messages/m-00000000-0000-0000-0000-000000000000', { text: 'x' }, og)).status, 404);
    assert.equal((await mac.post(`/api/comms/drops/messages/${msg}/reactions`, { emoji: '👍' })).body.reactions['👍'][0], 'daniel');
    assert.equal((await mac.post(`/api/comms/drops/messages/${msg}/reactions`, { emoji: '🔥' })).status, 400);
    assert.equal((await mac.req('DELETE', `/api/comms/drops/messages/${posted.body.id}`, undefined, og)).status, 200);
    assert.equal((await mac.req('DELETE', '/api/comms/channels/general', undefined, og)).status, 400);
    assert.equal((await mac.req('DELETE', '/api/comms/channels/drops', undefined, og)).status, 200);
    assert.equal((await mac.req('DELETE', '/api/comms/channels/nope', undefined, og)).status, 404);
  } finally { await srv.close(); }
});

test('saved chat model selections are authenticated, validated and independent of transcripts', async t => {
  const { srv, mac, dir, passkey, index } = await setup();
  t.after(async () => { await srv.close(); await rm(dir, { recursive: true, force: true }); });
  const vault = new Vault(join(dir, 'Helios'));
  const fm = { id: 'chat-saved', type: 'chat', sensitivity: 'cloud' as const, source: { kind: 'user' as const, ref: 'chat-saved' } };
  await vault.write('Chats/saved.md', fm, 'Original transcript');
  await vault.write('Chats/window.md', { ...fm, id: 'chat-window', type: 'harness' }, 'Window transcript');
  const path = '/api/chats/chat-saved/model-selection';
  const patch = (value: unknown, origin = mac.origin) => mac.req('PATCH', path, value, { origin });
  const stranger = new Client(srv.url, mac.host);
  assert.equal((await stranger.get(path)).status, 401);
  assert.equal((await stranger.req('PATCH', path, { selection: null }, { origin: mac.origin })).status, 401);
  assert.equal((await patch({ selection: null }, 'http://evil.example')).status, 403);
  assert.equal((await mac.get('/api/chats/chat-missing/model-selection')).status, 404);
  assert.equal((await mac.get('/api/chats/chat-window/model-selection')).status, 404);
  assert.equal((await mac.req('PATCH', '/api/chats/chat-window/model-selection', { selection: null }, { origin: mac.origin })).status, 404);
  assert.deepEqual((await mac.get(path)).body, { configured: false, selection: null });
  index.upsert('chats', { id: fm.id, provenance: { ref: 'Chats/window.md' } });
  assert.deepEqual((await mac.get(path)).body, { configured: false, selection: null });
  index.upsert('chats', { id: fm.id, provenance: { ref: 'Chats/saved.md' } });
  const selection = { provider: 'Codex', version: '', effort: 'Extra high' };
  assert.deepEqual((await patch({ selection })).body, { configured: true, selection });
  assert.deepEqual((await mac.get(path)).body, { configured: true, selection });
  const otherDevice = new Client(srv.url, mac.host);
  assert.equal((await otherDevice.login(passkey)).status, 200);
  assert.deepEqual((await otherDevice.get(path)).body, { configured: true, selection });
  for (const invalid of [ {}, { selection, extra: 1 }, { selection: { ...selection, extra: 1 } },
    { selection: { ...selection, provider: 'Auto' } }, { selection: { ...selection, version: '../bad' } },
    { selection: { ...selection, effort: 'Ultra' } }, { selection: [] } ]) {
    assert.equal((await patch(invalid)).status, 400);
  }
  assert.deepEqual((await patch({ selection: null })).body, { configured: true, selection: null });
  assert.deepEqual((await mac.get(path)).body, { configured: true, selection: null });
  const transcript = await vault.read('Chats/saved.md');
  assert.equal(transcript.body, 'Original transcript');
  assert.equal(transcript.fm.selection, undefined);
});

test('an update may restart Helios only when nothing is working, and only the desktop app may ask', async t => {
  const counts = { active: 0, queued: 0, blocked: 0, completed: 3, failed: 1, cancelled: 0 }, windows = [{ state: 'idle' }, { state: 'done' }];
  let chatting = false;
  const { srv, dir, mac } = await setup(undefined, { agentControl: { report: async () => ({ counts }) },
    harness: { list: () => windows, close: async () => {} }, chat: { busy: () => chatting, close: async () => {} } } as never, true);
  t.after(async () => { await srv.close(); await rm(dir, { recursive: true, force: true }); });
  const ready = () => new Promise((ok, bad) => request({ socketPath: join(dir, 'brain.sock'), path: '/api/update-readiness' }, res => {
    let body = ''; res.on('data', c => (body += c)).on('end', () => ok(JSON.parse(body).ready));
  }).on('error', bad).end());
  assert.equal(await ready(), true, 'finished and failed work is no reason to wait');
  counts.active = 1; assert.equal(await ready(), false, 'an agent is working'); counts.active = 0;
  counts.blocked = 1; assert.equal(await ready(), false, 'an agent is waiting on others'); counts.blocked = 0;
  for (const state of ['thinking', 'waiting', 'starting']) { windows[0].state = state; assert.equal(await ready(), false, `a project window is ${state}`); }
  windows[0].state = 'idle';
  chatting = true; assert.equal(await ready(), false, 'a chat is answering'); chatting = false;
  assert.equal(await ready(), true);
  assert.equal((await fetch(srv.url + '/api/update-readiness', { headers: { cookie: mac.cookie, 'x-helios-session': mac.session } })).status, 403);
});

test('meeting audio needs a session and consent and only reaches local speech', async t => {
  const calls: string[] = [];
  const speech = { async stt(bytes: Buffer) { calls.push(bytes.toString()); return 'Take notes'; } } as Deps['speech'];
  const {srv,mac,dir} = await setup(undefined,{speech});
  t.after(async()=>{ await srv.close(); await rm(dir,{recursive:true,force:true}); });
  const send = (consent: string, token = mac.session, mime = 'audio/wav') => new Promise<[number,string]>((resolve,reject) => {
    request(new URL('/api/meetings/transcribe',srv.url),{method:'POST',headers:{
      host:mac.host,origin:mac.origin,cookie:mac.cookie,'x-helios-session':token,'content-type':mime,'recording-consent':consent
    }},res=>{
      let text = '';
      res.on('data',d=>{ text += d; });
      res.on('end',()=>resolve([res.statusCode!,text]));
    }).on('error',reject).end('fixture');
  });
  assert.ok([401,403].includes((await send('participants','invalid'))[0]));
  assert.equal((await send(''))[0],403);
  assert.equal((await send('participants',mac.session,'text/plain'))[0],415);
  const [status, body] = await send('participants');
  assert.equal(status,200);
  assert.deepEqual(JSON.parse(body),{text:'Take notes'});
  assert.deepEqual(calls,['fixture']);
});

test('update reservation drains writes and rechecks work before accepting a native restart', async t=>{
  let restarts=0, active=0, holding=false;
  const agentControl = { report:async()=>({counts:{active,blocked:0}}) } as unknown as Deps['agentControl'];
  const {srv,dir,mac}=await setup(undefined,{agentControl,restart:()=>{restarts++;},holdSchedules:on=>{holding=on;}},true);
  t.after(async()=>{await srv.close();await rm(dir,{recursive:true,force:true});});
  const send=(marker:string,path='/api/update-readiness',method='POST')=>new Promise<number>((ok,bad)=>{
    request({socketPath:join(dir,'brain.sock'),path,method,headers:{host:'localhost','x-helios-control':marker}},res=>{
      res.resume();res.on('end',()=>ok(res.statusCode!));
    }).on('error',bad).end();
  });
  assert.equal(await send('update-restart','/api/restart'),409);
  assert.equal(await send(''),403);
  assert.equal(await send('reserve-update'),200);
  assert.ok(holding);
  assert.equal(await send('reserve-update'),409);
  assert.equal(await send('','/api/missions'),503);
  assert.equal(await send('','/','GET'),503);
  assert.equal(await send('','/api/health','GET'),200);
  assert.equal((await fetch(srv.url+'/api/update-readiness',{method:'POST',headers:{
    origin:srv.url,cookie:mac.cookie,'x-helios-session':mac.session,'x-helios-control':'release-update'}})).status,403);
  active=1;
  assert.equal(await send('update-restart','/api/restart'),409);
  assert.equal(restarts,0);
  assert.equal(await send('release-update'),200);
  assert.ok(!holding);
  assert.equal(await send('','/','GET'),200);
  assert.equal(await send('reserve-update'),409);
  assert.ok(!holding);
  active=0;
  assert.equal(await send('reserve-update'),200);
  assert.equal(await send('update-restart','/api/restart'),202);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(restarts,1);
});
