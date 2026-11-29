import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createGoogleOAuth, GOOGLE_SCOPES, YOUTUBE_SCOPES, CALENDAR_LIST_SCOPES, DRIVE_SCOPES, OAuthError } from '../src/google/oauth.ts';
import { NeedsSignIn } from '../src/connectors/base.ts';
import { mkdtemp, mkdir, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';


function fixture(options: Record<string, any> = {}) {
  const values = new Map([['google-client', JSON.stringify({ installed: { client_id: 'client', client_secret: 'secret' } })], ['google-refresh', 'refresh']]);
  let time = 0, calls = 0;
  const bodies: URLSearchParams[] = [];
  const secrets = { get: async (key: string) => values.get(key) ?? null, set: async (key: string, value: string) => { values.set(key, value); }, del: async (key: string) => { values.delete(key); } };
  const oauth = createGoogleOAuth({ secrets, now: () => time, redirectUri: 'http://127.0.0.1:4100/oauth/google/callback', fetch: async (_url, init) => {
    calls++; bodies.push(new URLSearchParams(String(init?.body)));
    return Response.json({ access_token: 'access-' + calls, ...(bodies.at(-1)!.get('grant_type') === 'authorization_code' ? { refresh_token: 'refresh' } : {}), expires_in: 3600, token_type: 'Bearer', scope: GOOGLE_SCOPES.join(' ') });
  }, ...options });
  return { oauth, values, bodies, calls: () => calls, advance: (ms: number) => { time += ms; } };
}
const callback = (url: string, extra = 'code=code') => new URLSearchParams(`state=${new URL(url).searchParams.get('state')}&${extra}`);

test('PKCE authorization uses exact scopes, offline consent, one pending flow per authenticated binding', async () => {
  const f = fixture(); const first = await f.oauth.connect('session'); const url = new URL(await f.oauth.connect('session'));
  assert.equal(url.origin, 'https://accounts.google.com'); assert.equal(url.searchParams.get('access_type'), 'offline');
  // YouTube's read-only scopes are asked for too, but optional: a grant without them still signs Gmail and Calendar in.
  assert.equal(url.searchParams.get('scope'), [...GOOGLE_SCOPES, ...YOUTUBE_SCOPES, ...CALENDAR_LIST_SCOPES, ...DRIVE_SCOPES].join(' ')); assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('prompt'), 'consent'); assert.ok(!url.toString().includes('secret'));
  await assert.rejects(f.oauth.callback(callback(first)), (e: any) => e.status === 400);
  await f.oauth.callback(callback(url.href));
  assert.equal(createHash('sha256').update(f.bodies[0].get('code_verifier')!).digest('base64url'), url.searchParams.get('code_challenge'));
  assert.equal(f.bodies[0].get('redirect_uri'), 'http://127.0.0.1:4100/oauth/google/callback');
  assert.equal(f.values.get('google-refresh'), 'refresh');
  await assert.rejects(f.oauth.callback(callback(url.href)), (e: any) => e.status === 400); assert.equal(f.calls(), 1);
});

test('wrong, expired, duplicate, denied and replayed callback states fail before token exchange', async () => {
  const f = fixture(); await assert.rejects(f.oauth.callback(new URLSearchParams('state=wrong&code=code')), OAuthError);
  const url = await f.oauth.connect('session'); f.advance(10 * 60_000);
  await assert.rejects(f.oauth.callback(callback(url)), OAuthError);
  const denied = await f.oauth.connect('session'); await assert.rejects(f.oauth.callback(callback(denied, 'error=access_denied')), OAuthError);
  await assert.rejects(f.oauth.callback(callback(denied)), OAuthError);
  const duplicate = await f.oauth.connect('session'); const params = callback(duplicate); params.append('code', 'other');
  await assert.rejects(f.oauth.callback(params), OAuthError); await assert.rejects(f.oauth.callback(callback(duplicate)), OAuthError);
  assert.equal(f.calls(), 0);
});

test('access reuse ends exactly 60 seconds before expiry and concurrent refreshes coalesce', async () => {
  const f = fixture(); assert.deepEqual(await Promise.all([f.oauth.googleToken(), f.oauth.googleToken()]), ['access-1', 'access-1']);
  f.advance(3_539_999); assert.equal(await f.oauth.googleToken(), 'access-1');
  f.advance(1); assert.equal(await f.oauth.googleToken(), 'access-2'); assert.equal(f.calls(), 2);
  f.oauth.invalidate(); assert.equal(await f.oauth.googleToken(), 'access-3');
});

test('invalid_grant/missing refresh need sign-in; transient, malformed and missing scopes stay redacted', async () => {
  const f = fixture({ fetch: async () => Response.json({ error: 'invalid_grant', error_description: 'RAW SECRET' }, { status: 400 }) });
  await assert.rejects(f.oauth.googleToken(), NeedsSignIn);
  f.values.delete('google-refresh'); await assert.rejects(f.oauth.googleToken(), NeedsSignIn);
  for (const fetcher of [async () => { throw new Error('RAW SECRET'); }, async () => Response.json({ error: 'RAW SECRET' }, { status: 503 }), async () => Response.json({ access_token: 'RAW SECRET', expires_in: 0 }), async () => Response.json({ access_token: 'RAW SECRET', expires_in: 3600, token_type: 'Bearer', scope: 'unknown' }), async () => new Response('x'.repeat(65_537))]) {
    await assert.rejects(fixture({ fetch: fetcher }).oauth.googleToken(), (e: any) => !(e instanceof NeedsSignIn) && !String(e).includes('RAW SECRET'));
  }
});

test('callback stores replacement refresh, requires scopes, consumes state before concurrent exchange', async () => {
  const f = fixture({ fetch: async () => Response.json({ access_token: 'token', refresh_token: 'replacement', expires_in: 3600, token_type: 'Bearer', scope: GOOGLE_SCOPES.join(' ') }) });
  const url = await f.oauth.connect('session');
  const result = await Promise.allSettled([f.oauth.callback(callback(url)), f.oauth.callback(callback(url))]);
  assert.equal(result.filter(r => r.status === 'fulfilled').length, 1); assert.equal(f.values.get('google-refresh'), 'replacement'); assert.equal(await f.oauth.googleToken(), 'token');
  const bad = fixture({ fetch: async () => Response.json({ access_token: 'token', refresh_token: 'bad', expires_in: 3600, token_type: 'Bearer' }) });
  await assert.rejects(bad.oauth.callback(callback(await bad.oauth.connect('session')))); assert.equal(bad.values.get('google-refresh'), 'refresh');
});

test('disabled OAuth never reads secrets; invalid client/redirect fail safely', async () => {
  const f = fixture({ enabled: false, secrets: { get: async () => { throw new Error('MUST NOT READ'); } } });
  for (const op of [() => f.oauth.connect('session'), () => f.oauth.googleToken(), () => f.oauth.callback(new URLSearchParams())]) await assert.rejects(op(), /Google OAuth unavailable/);
  for (const client of ['bad JSON', '{}', '{"installed":{"client_id":"x","client_secret":""}}']) {
    const g = fixture(); g.values.set('google-client', client); await assert.rejects(g.oauth.connect('session'), /Google client configuration unavailable/);
  }
  assert.throws(() => fixture({ redirectUri: 'https://evil.test/oauth/google/callback' }));
});


test('HTTP OAuth initiation keeps session+header guard; callback only exact loopback TCP Host with no-store safe response', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'google-oauth-')); t.after(() => rm(dir, { recursive: true, force: true }));
  await chmod(dir, 0o700); const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'Helios');
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout(); const log = new EventLog(vault), index = new Index(join(dir, 'index.db'));
  const f = fixture(); let url = 'http://127.0.0.1:4100';
  const google = { ...f.oauth, get redirectUri() { return url + '/oauth/google/callback'; } };
  const socket = join(dir, 'brain.sock');
  const srv = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: ['extra.test'], socket }, vault, log, index, policy: createPolicy(log), appDir, google });
  url = srv.url; t.after(() => srv.close());
  const client = new Client(url, `localhost:${new URL(url).port}`); await client.register(new Authenticator());
  assert.equal((await fetch(url + '/api/google/connect')).status, 401);
  assert.equal((await fetch(url + '/api/google/connect', { headers: { cookie: client.cookie } })).status, 401);
  const init = await fetch(url + '/api/google/connect', { headers: { cookie: client.cookie, 'x-helios-session': client.session } });
  assert.equal(init.status, 200); assert.equal(init.headers.get('cache-control'), 'no-store'); const authURL = (await init.json()).url;
  const params = callback(authURL).toString();
  const wrongHost = await new Promise<number>((resolve, reject) => { request(url + '/oauth/google/callback?' + params, { headers: { host: 'extra.test' } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode!)); }).on('error', reject).end(); });
  assert.equal(wrongHost, 421);
  const socketStatus = await new Promise<number>((resolve, reject) => { request({ socketPath: socket, path: '/oauth/google/callback?' + params }, res => { res.resume(); res.on('end', () => resolve(res.statusCode!)); }).on('error', reject).end(); });
  assert.equal(socketStatus, 404); assert.equal(f.calls(), 0);
  const done = await fetch(url + '/oauth/google/callback?' + params); assert.equal(done.status, 200);
  assert.equal(done.headers.get('cache-control'), 'no-store'); assert.equal(done.headers.get('referrer-policy'), 'no-referrer');
  const body = await done.text(); assert.ok(!body.includes('code')); assert.ok(!body.includes('refresh'));
  assert.equal((await fetch(url + '/oauth/google/callback?' + params)).status, 400);
  assert.equal((await fetch(url + '/api/google/callback?' + params)).status, 401);
});

test('separate authenticated bindings coexist; closing aborts exchange and invalidates all pending flows', async () => {
  let aborted = false;
  const f = fixture({ fetch: async (_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal!.addEventListener('abort', () => { aborted = true; reject(new Error('RAW SECRET')); }, { once: true });
  }) });
  const a = await f.oauth.connect('a'), b = await f.oauth.connect('b'); assert.notEqual(a, b);
  const work = f.oauth.callback(callback(a)); f.oauth.close();
  await assert.rejects(work, /Google OAuth unavailable/); assert.equal(aborted, true);
  await assert.rejects(f.oauth.callback(callback(b)), /Google OAuth unavailable/);
  assert.equal(f.values.get('google-refresh'), 'refresh');
});

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
const grant = (access: string, refresh?: string) => Response.json({ access_token: access, ...(refresh ? { refresh_token: refresh } : {}), expires_in: 3600, token_type: 'Bearer', scope: GOOGLE_SCOPES.join(' ') });

test('late old-account refresh cannot overwrite or return the grant installed by callback', async () => {
  const old = deferred<Response>(), started = deferred<void>();
  const f = fixture({ fetch: async (_url: string, init: RequestInit) => {
    const body = new URLSearchParams(String(init.body));
    if (body.get('grant_type') === 'refresh_token') { started.resolve(); return old.promise; }
    return grant('new-account', 'new-refresh');
  } });
  const token = f.oauth.googleToken(); await started.promise;
  await f.oauth.callback(callback(await f.oauth.connect('session')));
  old.resolve(grant('old-account', 'old-rotated-refresh'));
  assert.equal(await token, 'new-account'); assert.equal(f.values.get('google-refresh'), 'new-refresh');
  assert.equal(await f.oauth.googleToken(), 'new-account');
});

test('invalidate supersedes pending refresh and consumers join a fresh generation', async () => {
  const old = deferred<Response>(), started = deferred<void>(); let calls = 0;
  const f = fixture({ fetch: async () => { calls++; if (calls === 1) { started.resolve(); return old.promise; } return grant('fresh'); } });
  const token = f.oauth.googleToken(); await started.promise; f.oauth.invalidate();
  const fresh = f.oauth.googleToken(); old.resolve(grant('stale', 'stale-rotation'));
  assert.equal(await fresh, 'fresh'); assert.equal(await token, 'fresh'); assert.equal(calls, 2);
  assert.equal(f.values.get('google-refresh'), 'refresh');
});

test('credential writes serialize so a pending rotated refresh cannot finish after successful callback', async () => {
  const writeStarted = deferred<void>(), releaseWrite = deferred<void>(); let stored = 'old-refresh'; const writes: string[] = [];
  const f = fixture({ secrets: {
    get: async (key: string) => key === 'google-refresh' ? stored : JSON.stringify({ installed: { client_id: 'id', client_secret: 'secret' } }),
    set: async (_key: string, value: string) => { writes.push(value); if (value === 'rotated-old') { writeStarted.resolve(); await releaseWrite.promise; } stored = value; }, del: async () => {},
  }, fetch: async (_url: string, init: RequestInit) => new URLSearchParams(String(init.body)).get('grant_type') === 'refresh_token' ? grant('old-account', 'rotated-old') : grant('new-account', 'new-refresh') });
  const token = f.oauth.googleToken(); await writeStarted.promise;
  const connected = f.oauth.callback(callback(await f.oauth.connect('session')));
  await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(writes, ['rotated-old']);
  releaseWrite.resolve(); await connected; await token;
  assert.deepEqual(writes, ['rotated-old', 'new-refresh']); assert.equal(stored, 'new-refresh'); assert.equal(await f.oauth.googleToken(), 'new-account');
});

test('callback without fresh refresh grant never pairs new-account access with previous account refresh', async () => {
  let reads = 0, writes = 0;
  const f = fixture({ secrets: {
    get: async (key: string) => { reads++; return key === 'google-client' ? JSON.stringify({ installed: { client_id: 'id', client_secret: 'secret' } }) : 'old-refresh'; },
    set: async () => { writes++; }, del: async () => {},
  }, fetch: async (_url: string, init: RequestInit) => grant(new URLSearchParams(String(init.body)).get('grant_type') === 'authorization_code' ? 'new-account' : 'old-account') });
  const url = await f.oauth.connect('session'); const before = reads;
  await assert.rejects(f.oauth.callback(callback(url)), NeedsSignIn);
  assert.equal(reads, before); assert.equal(writes, 0); assert.equal(await f.oauth.googleToken(), 'old-account');
});

test('concurrent callbacks publish coherent refresh/access pairs in serialized completion order', async () => {
  const started = deferred<void>(), release = deferred<void>(); let stored = 'initial'; const writes: string[] = [];
  const f = fixture({ secrets: {
    get: async (key: string) => key === 'google-refresh' ? stored : JSON.stringify({ installed: { client_id: 'id', client_secret: 'secret' } }),
    set: async (_key: string, value: string) => { writes.push(value); if (value === 'first-refresh') { started.resolve(); await release.promise; } stored = value; }, del: async () => {},
  }, fetch: async (_url: string, init: RequestInit) => { const code = new URLSearchParams(String(init.body)).get('code'); return grant(code + '-access', code + '-refresh'); } });
  const firstURL = await f.oauth.connect('first'), secondURL = await f.oauth.connect('second');
  const first = f.oauth.callback(callback(firstURL, 'code=first')); await started.promise;
  const second = f.oauth.callback(callback(secondURL, 'code=second'));
  await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(writes, ['first-refresh']);
  release.resolve(); await Promise.all([first, second]);
  assert.deepEqual(writes, ['first-refresh', 'second-refresh']); assert.equal(stored, 'second-refresh'); assert.equal(await f.oauth.googleToken(), 'second-access');
});

test('restarting sign-in for a binding supersedes its unfinished callback', async () => {
  const older = deferred<Response>(), started = deferred<void>();
  const f = fixture({ fetch: async (_url: string, init: RequestInit) => {
    const code = new URLSearchParams(String(init.body)).get('code');
    if (code === 'first') { started.resolve(); return older.promise; }
    return grant('second-access', 'second-refresh');
  } });
  const first = f.oauth.callback(callback(await f.oauth.connect('session'), 'code=first'));
  await started.promise;
  await f.oauth.callback(callback(await f.oauth.connect('session'), 'code=second'));
  older.resolve(grant('first-access', 'first-refresh'));
  await assert.rejects(first, (e: unknown) => e instanceof OAuthError && e.status === 409);
  assert.equal(f.values.get('google-refresh'), 'second-refresh');
  assert.equal(await f.oauth.googleToken(), 'second-access');
});

test('close while secret persistence is pending prevents queued secret writes and cache publication', async () => {
  const started = deferred<void>(), release = deferred<void>(); const writes: string[] = [];
  const f = fixture({ secrets: {
    get: async () => JSON.stringify({ installed: { client_id: 'id', client_secret: 'secret' } }),
    set: async (_key: string, value: string) => { writes.push(value); started.resolve(); await release.promise; }, del: async () => {},
  }, fetch: async () => grant('access', 'refresh') });
  const firstURL = await f.oauth.connect('first'), secondURL = await f.oauth.connect('second');
  const first = f.oauth.callback(callback(firstURL)); await started.promise;
  const second = f.oauth.callback(callback(secondURL));
  const outcomes = Promise.allSettled([first, second]);
  await new Promise(resolve => setImmediate(resolve)); f.oauth.close(); release.resolve();
  assert.ok((await outcomes).every(r => r.status === 'rejected')); assert.deepEqual(writes, ['refresh']);
  await assert.rejects(f.oauth.googleToken(), /Google OAuth unavailable/);
});

test('close during initial refresh-secret lookup prevents all later secret access', async () => {
  const started = deferred<void>(), release = deferred<string>(); const reads: string[] = [];
  const f = fixture({ secrets: { get: async (key: string) => { reads.push(key); started.resolve(); return release.promise; }, set: async () => { throw new Error('must not write'); }, del: async () => {} } });
  const work = f.oauth.googleToken(); await started.promise; f.oauth.close(); release.resolve('refresh');
  await assert.rejects(work, /Google OAuth unavailable/); assert.deepEqual(reads, ['google-refresh']); assert.equal(f.calls(), 0);
});

test('superseded refresh invalid_grant does not erase or fail the newly connected account', async () => {
  const old = deferred<Response>(), started = deferred<void>();
  const f = fixture({ fetch: async (_url: string, init: RequestInit) => {
    if (new URLSearchParams(String(init.body)).get('grant_type') === 'refresh_token') { started.resolve(); return old.promise; }
    return grant('new-account', 'new-refresh');
  } });
  const token = f.oauth.googleToken(); await started.promise;
  await f.oauth.callback(callback(await f.oauth.connect('session')));
  old.resolve(Response.json({ error: 'invalid_grant' }, { status: 400 }));
  assert.equal(await token, 'new-account'); assert.equal(f.values.get('google-refresh'), 'new-refresh');
});
