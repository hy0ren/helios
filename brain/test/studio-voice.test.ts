import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
import { createSpeech } from '../src/voice/speech.ts';
import { createIngestAuth } from '../src/ingest-auth.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

import { createStudio } from '../src/voice/studio.ts';

const TOKEN = 'listener-token-' + 'x'.repeat(32);

async function wake(vault: Vault, wakeWord: boolean) {
  await createSpeech({ vault }).saveSettings({ wakeWord, wakeThreshold: 0.7 });
}

async function setup(t: any, voice?: any, now?: () => number) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
  const played: string[] = [], seen: any[] = [];
  const turn = voice ?? { close() {}, async *stream(_a: Buffer, mime: string, input: any) {
    seen.push({ mime, input });
    yield { event: 'heard', data: { text: 'What time is it' } };
    yield { event: 'meta', data: { target: 'local' } };
    yield { event: 'text', data: { t: 'It is noon. ' } };
    yield { event: 'audio', data: { seq: 0, b64: Buffer.from('one').toString('base64') } };
    yield { event: 'text', data: { t: 'Enjoy lunch.' } };
    yield { event: 'audio', data: { seq: 1, b64: Buffer.from('two').toString('base64') } };
    yield { event: 'done', data: {} };
  } };
  const speech = createSpeech({ vault });
  const studio = createStudio({ voice: turn, speech, token: async () => TOKEN, play: async wav => { await new Promise(r => setTimeout(r, 20)); played.push(wav.toString()); } });
  const socket = join(dir, 'b.sock');
  const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [], socket } as never, vault, log, index: new Index(':memory:'),
    policy: createPolicy(log), appDir, speech, voice: turn, studio, ingestAuth: createIngestAuth({ dataDir: dir }), ingest: { health: async () => ({ ok: true }) }, probe: async () => true, now });
  t.after(() => server.close());
  const bearer = (method: string, path: string, token = TOKEN, body?: Buffer, sock = false, headers: Record<string, string> = {}) => new Promise<{ status: number; body: string }>((ok, bad) => {
    const u = new URL(server.url);
    request({ ...(sock ? { socketPath: socket } : { host: u.hostname, port: u.port }), path, method, headers: { host: u.host, authorization: `Bearer ${token}`, 'content-type': 'audio/wav', ...headers } },
      r => { let s = ''; r.on('data', c => s += c); r.on('end', () => ok({ status: r.statusCode!, body: s })); }).on('error', bad).end(body);
  });
  return { dir, vault, server, bearer, played, seen };
}

test('the listener token opens only the studio routes', async t => {
  const f = await setup(t);
  assert.equal((await f.bearer('GET', '/voice/listener-state')).status, 200);
  // Every literal /api route in the server, plus parameterized samples: the listener token is refused on all of them.
  const source = await readFile(new URL('../src/server.ts', import.meta.url), 'utf8');
  const literal = [...source.matchAll(/'(\/api\/[a-z0-9/_-]+)'/g)].map(m => m[1]).filter(p => !p.endsWith('/'));
  const samples = ['/', '/index.html', '/kiwix/x', '/api/people', '/api/people/someone', '/api/events/e1', '/api/mail/mail-' + 'a'.repeat(64) + '/send',
    '/api/proposals/p1/approve', '/api/ingest/health', '/api/agent/note', '/api/harness/sessions', '/api/ingest-tokens/0b6c6f8a-0000-4000-8000-000000000000', '/api/auth/session', '/api/auth/register/options', '/api/voice/studio', '/api/voice/listener-state'];
  const routes = [...new Set([...literal, ...samples])];
  assert.ok(routes.length > 30, 'route list extracted');
  for (const path of routes) for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
    const r = await f.bearer(method, path);
    assert.ok(r.status === 401, `${method} ${path} -> ${r.status}`);
  }
});

test('studio routes refuse sessions, wrong tokens and the socket', async t => {
  const f = await setup(t);
  const host = `localhost:${new URL(f.server.url).port}`, mac = new Client(f.server.url, host);
  await mac.register(new Authenticator());
  assert.equal((await mac.get('/voice/listener-state')).status, 401);
  assert.equal((await mac.req('POST', '/voice/studio', undefined, { 'content-type': 'audio/wav' })).status, 401);
  assert.equal((await f.bearer('GET', '/voice/listener-state', 'listener-token-' + 'y'.repeat(32))).status, 401);
  assert.equal((await f.bearer('POST', '/voice/studio', 'short')).status, 401);
  assert.equal((await f.bearer('GET', '/voice/listener-state', TOKEN, undefined, true)).status, 404);
  for (const headers of [{ origin: 'https://example.com' }, { cookie: mac.cookie }, { 'x-helios-session': mac.session }, { 'tailscale-user-login': 'a' }, { host }]) {
    assert.equal((await f.bearer('GET', '/voice/listener-state', TOKEN, undefined, false, headers)).status, 403);
  }
  await wake(f.vault, true);
  assert.equal((await f.bearer('POST', '/voice/studio', TOKEN, Buffer.alloc(640045))).status, 413);
  assert.equal((await f.bearer('POST', '/voice/studio', TOKEN, Buffer.alloc(0))).status, 400);
  assert.equal((await f.bearer('POST', '/voice/studio', TOKEN, Buffer.from('x'), false, { 'content-type': 'text/plain' })).status, 415);
  assert.equal(f.seen.length, 0);
});

test('listener-state is paused until Voice.md enables the wake word', async t => {
  const f = await setup(t);
  assert.deepEqual(JSON.parse((await f.bearer('GET', '/voice/listener-state')).body), { state: 'paused' });
  await wake(f.vault, true);
  assert.deepEqual(JSON.parse((await f.bearer('GET', '/voice/listener-state')).body), { state: 'listening', threshold: 0.7 });
  await wake(f.vault, false);
  assert.equal((await f.bearer('POST', '/voice/studio', TOKEN, Buffer.from('RIFF'))).status, 409);
  assert.deepEqual(f.seen, []);
});

test('the Python listener ignores invalid predictions and sends a full-length WAV to the brain', async t => {
  const f = await setup(t);
  await wake(f.vault, true);
  const fixture = fileURLToPath(new URL('./fixtures/studio-listener.py', import.meta.url));
  await new Promise<void>((resolve, reject) => {
    const child = execFile('python3', ['-B', fixture, f.server.url], { timeout: 10000 },
      error => error ? reject(error) : resolve());
    child.stdin!.end(TOKEN + '\n');
  });
  assert.deepEqual(f.played, ['one', 'two']);
  assert.equal(f.seen.length, 1);
  assert.equal(f.seen[0].mime, 'audio/wav');
});

test('a studio turn plays the reply in order and broadcasts voice states in order', async t => {
  const f = await setup(t);
  await wake(f.vault, true);
  const host = `localhost:${new URL(f.server.url).port}`, mac = new Client(f.server.url, host);
  await mac.register(new Authenticator());
  const ac = new AbortController(); t.after(() => ac.abort());
  const stream = await fetch(f.server.url + '/api/stream', { signal: ac.signal, headers: { cookie: mac.cookie } });
  const reader = stream.body!.getReader(); let sse = '';
  await reader.read();
  const r = await f.bearer('POST', '/voice/studio', TOKEN, Buffer.from('RIFF....WAVE'));
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.body), { ok: true });
  assert.deepEqual(f.played, ['one', 'two']);
  assert.equal(f.seen[0].mime, 'audio/wav');
  assert.deepEqual(f.seen[0].input, { choice: 'Auto', effort: 'Medium', context: [] });
  while (!sse.includes('standing-by')) sse += new TextDecoder().decode((await reader.read()).value);
  const states = [...sse.matchAll(/event: voice\ndata: (.*)\n\n/g)].map(m => JSON.parse(m[1]));
  assert.deepEqual(states.map(s => s.state), ['listening', 'thinking', 'speaking', 'standing-by']);
  assert.equal(states[1].text, 'What time is it');
});

test('a failed studio turn still stands by and reports an error', async t => {
  const voice = { close() {}, async *stream() { yield { event: 'error', data: { message: 'Speech recognition is offline' } }; } };
  const f = await setup(t, voice);
  await wake(f.vault, true);
  const r = await f.bearer('POST', '/voice/studio', TOKEN, Buffer.from('RIFF'));
  assert.equal(r.status, 502);
  assert.deepEqual(f.played, []);
});

test('disconnect stops current playback and leaves queued sentences unplayed', async () => {
  const played: string[] = [];
  let firstStarted!: () => void;
  const started = new Promise<void>(resolve => { firstStarted = resolve; });
  const studio = createStudio({ token: async () => TOKEN,
    speech: { settings: async () => ({ voice: 'af_heart', speed: 1, wakeWord: true, wakeThreshold: 0.5 }) },
    voice: { async *stream() {
      for (const text of ['one', 'two', 'three']) yield { event: 'audio' as const, data: { b64: Buffer.from(text).toString('base64') } };
    } },
    play: async (wav, signal) => {
      played.push(wav.toString());
      firstStarted();
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  });
  const controller = new AbortController(), states: string[] = [];
  const running = studio.turn(Buffer.from('audio'), state => states.push(state), controller.signal);
  await started;
  controller.abort();
  await running;
  assert.deepEqual(played, ['one']);
  assert.equal(states.at(-1), 'standing-by');
});

for (const invalidation of ['sign out', 'expiry']) test(`a Studio turn sends no private SSE text after ${invalidation}`, async t => {
  let now = Date.now();
  const f = await setup(t, undefined, () => now);
  await wake(f.vault, true);
  const mac = new Client(f.server.url, `localhost:${new URL(f.server.url).port}`);
  assert.equal((await mac.register(new Authenticator())).status, 200);
  const stream = await fetch(f.server.url + '/api/stream', { signal: AbortSignal.timeout(5000), headers: { cookie: mac.cookie } });
  const reader = stream.body!.getReader();
  await reader.read();
  if (invalidation === 'sign out') assert.equal((await mac.post('/api/auth/logout')).status, 200);
  else now += 31 * 86_400_000;
  assert.equal((await f.bearer('POST', '/voice/studio', TOKEN, Buffer.from('RIFF'))).status, 200);
  assert.equal((await reader.read()).done, true);
});
