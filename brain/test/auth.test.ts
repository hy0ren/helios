import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, stat, chmod, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

const TS = 'studio.tail1.ts.net';
const OWNER = 'me@example.com';
const DAY = 86_400_000;

async function boot(dir?: string, clock = { t: Date.parse('2026-10-25T12:00:00Z') }, owner = OWNER, extra: Record<string, unknown> = {}) {
  dir ??= await mkdtemp(join(tmpdir(), 'auth-'));
  const vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout();
  const log = new EventLog(vault);
  const index = new Index(join(dir, 'index.db'));
  const appDir = join(dir, 'dist');
  await mkdir(appDir, { recursive: true });
  await writeFile(join(appDir, 'index.html'), '<html>hi</html>');
  const config = { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: join(dir, 'data'), owner, hosts: [TS] };
  const srv = await startServer({ config, vault, log, index, policy: createPolicy(log), appDir, probe: async () => true, now: () => clock.t, ...extra });
  const port = new URL(srv.url).port;
  const mac = () => new Client(srv.url, `localhost:${port}`);
  const phone = (login = OWNER) => new Client(srv.url, TS, `https://${TS}`, { 'tailscale-user-login': login });
  return { srv, dir, clock, port, mac, phone, config };
}

test('every /api route except auth needs a session; POST included', async () => {
  const { srv, mac } = await boot();
  try {
    const c = mac();
    for (const p of ['/api/people', '/api/health', '/api/stream', '/api/nope']) assert.equal((await c.get(p)).status, 401, p);
    for (const p of ['/api/people', '/api/health', '/api/approvals', '/api/x/y']) assert.equal((await c.post(p)).status, 401, p);
    assert.equal((await c.get('/')).status, 200);
    assert.deepEqual((await c.get('/api/auth/session')), { status: 401, body: { signedIn: false, registered: false }, setCookie: [] });
    const a = new Authenticator();
    assert.equal((await c.register(a)).status, 200);
    assert.deepEqual((await c.get('/api/auth/session')).body, { signedIn: true });
    assert.equal((await c.get('/api/people')).status, 200);
    assert.equal((await c.post('/api/people')).status, 400, 'signed in, an empty add is refused');
  } finally { await srv.close(); }
});

test('POST needs a same-origin Origin header (CSRF)', async () => {
  const { srv, mac, port } = await boot();
  try {
    const c = mac();
    assert.equal((await c.post('/api/auth/login/options', {}, { origin: 'http://evil.example' })).status, 403);
    assert.equal((await c.post('/api/auth/register/options', {}, { origin: `http://127.0.0.1:${port}` })).status, 403);
    const noOrigin = await c.req('POST', '/api/auth/register/options', {}, { origin: '' });
    assert.equal(noOrigin.status, 403);
    assert.equal((await c.post('/api/auth/register/options')).status, 200);
  } finally { await srv.close(); }
});

test('first passkey: Mac only, once; cookie attributes; files are 0600 and hash-only', async () => {
  const { srv, mac, phone, dir } = await boot();
  try {
    assert.equal((await phone().register(new Authenticator())).status, 403, 'tailscale request cannot bootstrap');
    const tsNoHeader = new Client(srv.url, TS, `https://${TS}`);
    assert.equal((await tsNoHeader.register(new Authenticator())).status, 403, 'only the localhost RP bootstraps');
    const c = mac();
    const r = await c.register(new Authenticator());
    assert.equal(r.status, 200);
    const ck = r.setCookie.join(';');
    for (const attr of ['HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=2592000']) assert.ok(ck.includes(attr), attr);
    assert.ok(!ck.includes('Secure'));
    assert.equal((await mac().register(new Authenticator())).status, 403, 'second passkey without a session');
    assert.equal((await mac().get('/api/auth/session')).body.registered, true);
    for (const f of ['sessions.json', 'passkeys.json']) assert.equal((await stat(join(dir, 'data', f))).mode & 0o777, 0o600, f);
    const raw = await readFile(join(dir, 'data', 'sessions.json'), 'utf8');
    assert.ok(!raw.includes(c.cookie.split('=')[1]), 'raw session id never stored');
  } finally { await srv.close(); }
});

test('second passkey needs session + step-up; phone signs in with Secure cookie', async () => {
  const { srv, mac, phone } = await boot();
  try {
    const c = mac(), a = new Authenticator();
    await c.register(a);
    const p = new Authenticator();
    assert.equal((await c.register(p)).status, 403, 'no step-up');
    const s = await c.stepUp(a);
    assert.equal(s.status, 200);
    // Register the phone's passkey on the tailscale RP, carrying the Mac session + step-up.
    const viaTs = new Client(srv.url, TS, `https://${TS}`, { 'tailscale-user-login': OWNER });
    viaTs.cookie = c.cookie; viaTs.session = c.session;
    assert.equal((await viaTs.register(p, { 'x-helios-stepup': s.body.stepUpToken })).status, 200);
    const ph = phone();
    const r = await ph.login(p);
    assert.equal(r.status, 200);
    assert.ok(r.setCookie.join(';').includes('Secure'));
    assert.equal((await ph.get('/api/people')).status, 200);
    assert.equal((await mac().login(p)).status, 400, 'phone passkey is not valid for the localhost RP');
  } finally { await srv.close(); }
});

test('Tailscale-User-Login other than owner is 403 everywhere', async () => {
  const { srv, phone } = await boot();
  try {
    const c = phone('someone@else');
    for (const p of ['/', '/api/health', '/api/auth/session', '/api/people']) assert.equal((await c.get(p)).status, 403, p);
    for (const p of ['/api/auth/login/options', '/api/auth/register/options']) assert.equal((await c.post(p)).status, 403, p);
  } finally { await srv.close(); }
});

test('step-up token works once and expires after 60 s', async () => {
  const { srv, mac, clock } = await boot();
  try {
    const c = mac(), a = new Authenticator();
    await c.register(a);
    const req = (token: string, cookie = c.cookie) => ({ headers: { cookie, 'x-helios-stepup': token } }) as any;
    const t1 = (await c.stepUp(a)).body.stepUpToken;
    assert.equal(typeof t1, 'string');
    await srv.auth.requireStepUp(req(t1));
    await assert.rejects(srv.auth.requireStepUp(req(t1)), { status: 403 });
    const t2 = (await c.stepUp(a)).body.stepUpToken;
    clock.t += 61_000;
    await assert.rejects(srv.auth.requireStepUp(req(t2)), { status: 403 });
    await assert.rejects(srv.auth.requireStepUp(req('')), { status: 403 });
    // Bound to the session that produced it.
    const t3 = (await c.stepUp(a)).body.stepUpToken;
    const other = mac();
    await other.login(a);
    await assert.rejects(srv.auth.requireStepUp(req(t3, other.cookie)), { status: 403 });
  } finally { await srv.close(); }
});

test('a copied session cookie without the passkey cannot step up', async () => {
  const { srv, mac } = await boot();
  try {
    const c = mac(), a = new Authenticator();
    await c.register(a);
    const thief = mac();
    thief.cookie = c.cookie; thief.session = c.session; // cookie and header token both stolen
    assert.equal((await thief.get('/api/people')).status, 200);
    const forged = new Authenticator();
    forged.id = a.id; // knows the credential id, not the private key
    const r = await thief.stepUp(forged);
    assert.equal(r.status, 400);
    assert.equal(r.body.stepUpToken, undefined);
    // A challenge minted for one session can't be redeemed by another.
    const o = await c.post('/api/auth/stepup/options');
    const other = mac();
    await other.login(a);
    assert.equal((await other.post('/api/auth/stepup/verify', a.assert(o.body, c.origin))).status, 400);
  } finally { await srv.close(); }
});

test('sessions survive restart, slide, expire after 30 idle days, and log out', async () => {
  const { srv, dir, clock, mac } = await boot();
  const c = mac();
  await c.register(new Authenticator());
  await srv.close();
  const b = await boot(dir, clock);
  try {
    const c2 = b.mac(); c2.cookie = c.cookie; c2.session = c.session;
    assert.equal((await c2.get('/api/people')).status, 200, 'persisted');
    clock.t += 20 * DAY;
    assert.equal((await c2.get('/api/people')).status, 200);
    clock.t += 20 * DAY;
    assert.equal((await c2.get('/api/people')).status, 200, 'slid');
    clock.t += 31 * DAY;
    assert.equal((await c2.get('/api/people')).status, 401, 'expired');
    const a = new Authenticator();
    const d = b.mac(); assert.equal((await d.register(a)).status, 403);
  } finally { await b.srv.close(); }
});

test('logout ends the session; 127.0.0.1 cannot run ceremonies', async () => {
  const { srv, mac, port } = await boot();
  try {
    const c = mac(), a = new Authenticator();
    await c.register(a);
    const cookie = c.cookie;
    assert.equal((await c.post('/api/auth/logout')).status, 200);
    const stale = mac(); stale.cookie = cookie; stale.session = c.session;
    assert.equal((await stale.get('/api/people')).status, 401);
    const ip = new Client(srv.url, `127.0.0.1:${port}`);
    assert.equal((await ip.post('/api/auth/login/options')).status, 400);
    assert.deepEqual((await ip.get('/api/auth/session')).body, { signedIn: false, registered: true });
  } finally { await srv.close(); }
});

test('401 sweep covers HEAD and encoded or dot-dot paths', async () => {
  const { srv, mac } = await boot();
  try {
    const c = mac();
    assert.equal((await c.req('HEAD', '/api/people')).status, 401);
    for (const p of ['/api/%2e%2e/api/people', '/api/auth/../people', '/api/auth/%2e%2e/people', '/api/people%2F..', '/api//people'])
      assert.equal((await c.get(p)).status, 401, p);
    // A literal segment under /api/auth/ stays in the auth router, which serves no data.
    assert.equal((await c.get('/api/auth/..%2fpeople')).status, 405);
  } finally { await srv.close(); }
});

test('owner unset: any Tailscale-User-Login is 403', async () => {
  const { srv, phone } = await boot(undefined, undefined, '');
  try {
    for (const login of ['', 'me@example.com']) {
      const c = phone(login);
      assert.equal((await c.get('/')).status, 403, login);
      assert.equal((await c.get('/api/auth/session')).status, 403, login);
      assert.equal((await c.post('/api/auth/login/options')).status, 403, login);
    }
  } finally { await srv.close(); }
});

test('login replay and missing user verification are rejected', async () => {
  const { srv, mac } = await boot();
  try {
    const c = mac(), a = new Authenticator();
    await c.register(a);
    const o = await c.post('/api/auth/login/options');
    const body = a.assert(o.body, c.origin);
    assert.equal((await c.post('/api/auth/login/verify', body)).status, 200);
    assert.equal((await c.post('/api/auth/login/verify', body)).status, 400, 'replay');
    const o2 = await c.post('/api/auth/login/options');
    assert.equal((await c.post('/api/auth/login/verify', a.assert(o2.body, c.origin, 0x01))).status, 400, 'UP only, no UV');
  } finally { await srv.close(); }
});

test('signing in again revokes the previous session', async () => {
  const { srv, mac } = await boot();
  try {
    const c = mac(), a = new Authenticator();
    await c.register(a);
    const old = c.cookie;
    assert.equal((await c.login(a)).status, 200);
    assert.notEqual(c.cookie, old);
    const stale = mac(); stale.cookie = old;
    assert.equal((await stale.get('/api/people')).status, 401);
    assert.equal((await c.get('/api/people')).status, 200);
  } finally { await srv.close(); }
});

test('pending challenges are capped (oldest evicted)', async () => {
  const { srv, mac } = await boot();
  try {
    const c = mac(), a = new Authenticator();
    await c.register(a);
    const first = await c.post('/api/auth/login/options');
    let last = first;
    for (let i = 0; i < 300; i++) last = await c.post('/api/auth/login/options');
    assert.equal((await c.post('/api/auth/login/verify', a.assert(first.body, c.origin))).status, 400, 'evicted');
    assert.equal((await c.post('/api/auth/login/verify', a.assert(last.body, c.origin))).status, 200);
  } finally { await srv.close(); }
});

test('a failed write does not wedge later saves', async () => {
  const { srv, mac, dir } = await boot();
  const data = join(dir, 'data');
  try {
    const c = mac(), a = new Authenticator();
    await c.register(a);
    await chmod(data, 0o500); // read-only: the next save fails
    assert.equal((await c.post('/api/auth/logout')).status, 500);
    await chmod(data, 0o700);
    assert.equal((await c.login(a)).status, 200, 'login saves again after the failure');
    assert.equal((await c.get('/api/people')).status, 200);
    assert.deepEqual((await readdir(data)).filter((f) => f.endsWith('.tmp')), []);
  } finally { await chmod(data, 0o700); await srv.close(); }
});

test('corrupt or empty sessions.json: warn and start with no sessions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'auth-'));
  await mkdir(join(dir, 'data'), { recursive: true });
  const warn = console.warn; const warned: string[] = []; console.warn = (m: string) => { warned.push(m); };
  try {
    for (const bad of ['', '{"trunc', 'null']) {
      await writeFile(join(dir, 'data', 'sessions.json'), bad);
      const { srv, mac } = await boot(dir);
      try {
        assert.equal((await mac().get('/api/people')).status, 401);
      } finally { await srv.close(); }
    }
    assert.equal(warned.length, 3);
    assert.ok(warned.every((w) => w.includes('sessions.json')));
  } finally { console.warn = warn; }
});

test('corrupt passkeys.json fails loudly instead of reopening bootstrap', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'auth-'));
  await mkdir(join(dir, 'data'), { recursive: true });
  await writeFile(join(dir, 'data', 'passkeys.json'), '{"userID":');
  await assert.rejects(boot(dir), (e: Error) => e.message.includes('passkeys.json') && /corrupt/.test(e.message));
});

test('two concurrent first-passkey ceremonies: only one registers (bootstrap TOCTOU)', async () => {
  const { srv, mac } = await boot();
  after(() => srv.close());
  const a = mac(), b = mac(), ka = new Authenticator(), kb = new Authenticator();
  const [oa, ob] = await Promise.all([a.post('/api/auth/register/options', {}), b.post('/api/auth/register/options', {})]);
  const [ra, rb] = await Promise.all([a.post('/api/auth/register/verify', ka.register(oa.body, a.origin)), b.post('/api/auth/register/verify', kb.register(ob.body, b.origin))]);
  assert.deepEqual([ra.status, rb.status].sort(), [200, 403]);
});

test('with agents set up, the first passkey needs the one-time setup code from the brain log', async () => {
  const { srv, mac } = await boot(undefined, undefined, OWNER, { setupCode: 'K7Q2-9XPD' });
  after(() => srv.close());
  const c = mac(), k = new Authenticator();
  const session = await c.get('/api/auth/session');
  assert.equal(session.body.setupCode, true, 'the sign-in screen knows to ask for the code');
  assert.equal((await c.register(k)).status, 403);
  assert.equal((await c.register(k, { 'x-helios-setup': 'WRONG' })).status, 403);
  assert.equal((await c.register(k, { 'x-helios-setup': 'K7Q2-9XPD' })).status, 200);
  const other = mac();
  assert.equal((await other.register(new Authenticator(), { 'x-helios-setup': 'K7Q2-9XPD' })).status, 403, 'once a passkey exists, bootstrap is closed');
});

test('a phone pairs once with a 10-minute code from the Mac; without one, a Tailscale registration is 403', async () => {
  const clock = { t: Date.parse('2026-10-25T12:00:00Z') };
  const { srv, mac } = await boot(undefined, clock);
  after(() => srv.close());
  const c = mac(), a = new Authenticator();
  await c.register(a);
  const viaTs = () => new Client(srv.url, TS, `https://${TS}`, { 'tailscale-user-login': OWNER });
  assert.equal((await viaTs().register(new Authenticator())).status, 403, 'no pairing code');
  assert.equal((await c.post('/api/auth/pair', {})).status, 403, 'pairing needs a step-up');
  const pair = await c.post('/api/auth/pair', {}, { 'x-helios-stepup': (await c.stepUp(a)).body.stepUpToken });
  assert.equal(pair.status, 200);
  const code = new URL(pair.body.url).hash.split('/').pop();
  assert.equal(new URL(pair.body.url).host, TS);
  const phoneKey = new Authenticator(), p = viaTs();
  const r = await p.register(phoneKey, { 'x-helios-pair': code });
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.session, 'string', 'pairing signs the phone in');
  assert.equal((await viaTs().register(new Authenticator(), { 'x-helios-pair': code })).status, 403, 'single use');
  const late = await c.post('/api/auth/pair', {}, { 'x-helios-stepup': (await c.stepUp(a)).body.stepUpToken });
  clock.t += 10 * 60_000 + 1;
  assert.equal((await viaTs().register(new Authenticator(), { 'x-helios-pair': new URL(late.body.url).hash.split('/').pop() })).status, 403, 'expired after 10 minutes');
});

test('cookie-only requests without X-Helios-Session are rejected on authenticated /api/auth/* routes', async () => {
  const { srv, mac } = await boot();
  after(() => srv.close());
  const c = mac(), a = new Authenticator();
  await c.register(a);
  const cookieOnly = mac();
  cookieOnly.cookie = c.cookie;
  assert.equal((await cookieOnly.post('/api/auth/logout')).status, 401);
  assert.equal((await cookieOnly.post('/api/auth/pair')).status, 401);
  assert.equal((await cookieOnly.post('/api/auth/stepup/options')).status, 401);
  assert.equal((await cookieOnly.post('/api/auth/register/options')).status, 403);
  assert.equal((await c.get('/api/people')).status, 200, 'cookie-only logout did not revoke session');
});
