import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPush } from '../src/push.ts';
import type { HeliosEvent } from '../src/log.ts';

const sub = (n: number) => ({ endpoint: `https://web.push.apple.com/fixture-${n}`, keys: { p256dh: 'BFixtureKey' + n, auth: 'auth' + n } });
const ev = (tone: HeliosEvent['tone'], extra: Partial<HeliosEvent> = {}): HeliosEvent => ({ id: 'e1', at: new Date().toISOString(), type: 'notify', tone, title: 'Scout needs you', detail: 'Approve an email', link: ['command', 'jobs'], ...extra });

async function setup(status: (endpoint: string) => number = () => 201) {
  const dir = await mkdtemp(join(tmpdir(), 'push-'));
  const store = new Map<string, string>(), sent: { endpoint: string; payload: any }[] = [];
  const secrets = { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: string) => { store.set(k, v); }, del: async (k: string) => { store.delete(k); } };
  const push = createPush({ secrets, dataDir: dir, send: async (s, payload) => { sent.push({ endpoint: s.endpoint, payload: JSON.parse(payload) }); return status(s.endpoint); } });
  return { dir, store, sent, push };
}

test('VAPID keys are made once and kept in the Keychain', async () => {
  const f = await setup();
  const key = await f.push.publicKey();
  assert.match(key, /^[A-Za-z0-9_-]{80,}$/);
  assert.ok(JSON.parse(f.store.get('vapid')!).privateKey);
  assert.equal(await f.push.publicKey(), key);
});

test('concurrent first publicKey() calls share one VAPID pair, the stored one', async () => {
  const f = await setup();
  const [a, b] = await Promise.all([f.push.publicKey(), f.push.publicKey()]);
  assert.equal(a, b);
  assert.equal(a, JSON.parse(f.store.get('vapid')!).publicKey);
});

test('a need notification goes to every phone, with the page to open', async () => {
  const f = await setup();
  await f.push.subscribe(sub(1)); await f.push.subscribe(sub(2)); await f.push.subscribe(sub(2));
  assert.equal((await stat(join(f.dir, 'push.json'))).mode & 0o777, 0o600);
  await f.push.notify(ev('need'));
  assert.deepEqual(f.sent.map(s => s.endpoint).sort(), [sub(1).endpoint, sub(2).endpoint]);
  assert.deepEqual(f.sent[0].payload, { title: 'Scout needs you', body: 'Approve an email', url: '#/command/jobs' });
});

test('a project alert has a private lock-screen message and a Chats route', async () => {
  const f = await setup();
  await f.push.subscribe(sub(1));
  const project = 'chat-12345678-1234-1234-1234-123456789abc';
  await f.push.notify(ev('need', { title: 'Project turn needs approval', detail: 'Open Helios to review the request.', link: ['chats', project] }));
  assert.deepEqual(f.sent[0].payload, {
    title: 'Project turn needs approval', body: 'Open Helios to review the request.', url: '#/chats/' + project,
  });
});

test('info is not pushed; done and warn are', async () => {
  const f = await setup();
  await f.push.subscribe(sub(1));
  await f.push.notify(ev('info'));
  await f.push.notify({ ...ev('done'), type: 'run' } as HeliosEvent);
  assert.equal(f.sent.length, 0);
  await f.push.notify(ev('done')); await f.push.notify(ev('warn'));
  assert.equal(f.sent.length, 2);
});

test('a 410 drops that subscription only; the others still receive', async () => {
  const f = await setup(e => (e.endsWith('-1') ? 410 : 201));
  await f.push.subscribe(sub(1)); await f.push.subscribe(sub(2));
  await f.push.notify(ev('need'));
  assert.deepEqual(JSON.parse(await readFile(join(f.dir, 'push.json'), 'utf8')).map((s: any) => s.endpoint), [sub(2).endpoint]);
  f.sent.length = 0;
  await f.push.notify(ev('warn'));
  assert.deepEqual(f.sent.map(s => s.endpoint), [sub(2).endpoint]);
});

test('only well-formed https subscriptions are accepted', async () => {
  const f = await setup();
  for (const bad of [{}, { endpoint: 'http://x', keys: { p256dh: 'a', auth: 'b' } }, { ...sub(1), extra: 1 }, { endpoint: sub(1).endpoint, keys: {} }])
    await assert.rejects(f.push.subscribe(bad as never));
});
