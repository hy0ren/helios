import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { createComms } from '../src/comms.ts';
import { createDot, createMuse, type Outside } from '../src/outside.ts';

type Req = { url: string; method: string; body: any; auth: string };
// Answers each request from `reply`; time moves only when the code waits.
function world(env: Record<string, string>, reply: (r: Req, t: number) => { status?: number; json: unknown } | Error) {
  const reqs: Req[] = []; let t = 0;
  const f = (async (url: string, o: any) => {
    const r = { url: String(url), method: o.method, body: o.body ? JSON.parse(o.body) : null, auth: o.headers.authorization }; reqs.push(r);
    const a = reply(r, t); if (a instanceof Error) throw a;
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  const deps = { secrets: { get: async (k: string) => env[k] ?? null }, fetch: f, now: () => t, wait: async (ms: number, s: AbortSignal) => { if (s.aborted) throw s.reason; t += ms; await new Promise(r => setImmediate(r)); } };
  return { reqs, deps };
}
const turn = (state: Record<string, string> = {}) => { const said: string[] = [], saved: Record<string, string>[] = []; return { said, saved, turn: { state, save: async (s: any) => { saved.push(s); }, say: async (x: string) => { said.push(x); }, signal: new AbortController().signal } }; };
const MUSE = { 'useapi-token': 'tok', 'muse-email': 'me@example.com' }, DOT = { 'dot-slack-token': 'xoxp-1', 'dot-slack-user': 'U0DOT1' };

test('Muse: a new chat, a permission left to Daniel, then only the new answer', async () => {
  let polls = 0;
  const w = world(MUSE, r => r.method === 'POST' ? { status: 201, json: { chatId: 'c1', messageId: 'u1' } } : ++polls === 1 ? { json: { status: 'running', messages: [], pendingApprovals: [{ approvalId: 'a1', title: 'Open your calendar' }] } }
    : { json: { status: 'completed', messages: [{ messageId: 'u1', role: 'user', text: 'hi' }, { messageId: 'm1', role: 'assistant', text: 'Hello', files: [{}] }] } });
  const x = turn(); await createMuse(w.deps).send('hi', x.turn);
  assert.deepEqual(x.said, ['I need your permission: Open your calendar. Answer it in the Muse app and I’ll carry on.', 'Hello\n\n(1 file in the Muse app)']);
  assert.deepEqual(x.saved.at(-1), { chat: 'c1', last: 'm1' });
  assert.deepEqual(w.reqs[0], { url: 'https://api.useapi.net/v1/muse/chats', method: 'POST', body: { message: 'hi', email: 'me@example.com' }, auth: 'Bearer tok' });
  assert.ok(w.reqs.every(r => !r.url.includes('approvals')), 'Helios never answers a permission request');
});

test('Muse: a follow-up waits past the last turn’s answer, and a message is never sent twice', async () => {
  let polls = 0;
  const old = [{ messageId: 'u1', role: 'user', text: 'hi' }, { messageId: 'm1', role: 'assistant', text: 'Hello' }];
  const w = world(MUSE, r => r.method === 'POST' ? { json: {} } : { json: { status: 'completed', messages: ++polls < 3 ? old : [...old, { messageId: 'u2', role: 'user', text: 'more' }, { messageId: 'm2', role: 'assistant', text: 'More' }] } });
  const x = turn({ chat: 'c1', last: 'm1' }); await createMuse(w.deps).send('more', x.turn);
  assert.deepEqual(x.said, ['More']);
  assert.equal(w.reqs.filter(r => r.method === 'POST').length, 1);
  const lost = world(MUSE, () => new Error('socket')), y = turn({ chat: 'c1' });
  await assert.rejects(createMuse(lost.deps).send('x', y.turn), /didn’t send it twice/);
  assert.equal(lost.reqs.length, 1);
  await assert.rejects(createMuse(world(MUSE, () => ({ status: 401, json: { error: 'tok' } })).deps).send('x', turn().turn), /^Error: useapi.net refused the token/);
});

test('Dot: a direct message, answers read once they stop changing, a later edit read again, others ignored', async () => {
  const w = world(DOT, (r, t) => r.url.endsWith('conversations.open') ? { json: { ok: true, channel: { id: 'D1' } } } : r.url.endsWith('chat.postMessage') ? { json: { ok: true, ts: '100.1' } }
    : { json: { ok: true, messages: [{ user: 'UME', ts: '100.1', text: 'q' }, { user: 'UX', ts: '100.2', text: 'noise' }, { user: 'U0DOT1', ts: '99.0', text: 'old' }, { user: 'U0DOT1', ts: '100.3', text: t < 12_000 ? 'Work' : 'Working on it' }, ...(t > 40_000 ? [{ user: 'U0DOT1', ts: '100.4', text: 'Done: &lt;b&gt; <https://x.co|here>' }] : [])] } });
  const x = turn(); await createDot(w.deps).send('ping <!channel> & more', x.turn);
  assert.deepEqual(x.said, ['Work', 'Edited: Working on it', 'Done: <b> here (https://x.co)']);
  assert.equal(w.reqs[1].body.text, 'ping &lt;!channel&gt; &amp; more', 'typed text can’t ping a Slack channel');
});

test('Dot: in a channel it is mentioned, and the conversation stays in one thread', async () => {
  const w = world({ ...DOT, 'dot-slack-channel': 'C0ROOM' }, r => r.url.endsWith('chat.postMessage') ? { json: { ok: true, ts: '5.0' } } : { json: { ok: true, messages: [{ user: 'U0DOT1', ts: '5.1', text: 'Yes' }] } });
  const x = turn(); await createDot(w.deps).send('hi', x.turn);
  assert.deepEqual([x.said, x.saved], [['Yes'], [{ room: 'C0ROOM', thread: '5.0' }]]);
  assert.equal(w.reqs[0].body.text, '<@U0DOT1> hi');
  const y = turn({ room: 'C0ROOM', thread: '1.0' }); await createDot(w.deps).send('again', y.turn);
  assert.equal(w.reqs.filter(r => r.body).at(-1)!.body.thread_ts, '1.0');
  const silent = world(DOT, r => ({ json: { ok: true, ts: '1.0', channel: { id: 'D1' }, messages: [] } }));
  await assert.rejects(createDot(silent.deps).send('x', turn().turn), /hasn’t answered in 15 minutes/);
  await assert.rejects(createDot(world({ ...DOT, 'dot-slack-user': 'dot' }, () => ({ json: {} })).deps).send('x', turn().turn), /Slack ids look like/);
});

async function comms(o: Partial<Outside> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'outside-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const mk = (id: string, tool: string) => ({ id, n: id, role: '', tool, realm: { workspace: '/w', folders: [], tools: [] }, limits: {}, paused: false, brief: '' });
  const list = [mk('scout', 'claude'), mk('coder', 'local-coder')], sent: string[] = [], started: string[] = [], logged: any[] = [];
  const muse: Outside = { id: 'muse', n: 'Muse', role: 'r', tool: 'muse.ai', setup: 'Add the keys.', ready: async () => true, send: async (t, x) => { sent.push(t); await x.save({ chat: 'c' }); await x.say('@scout look at this'); }, ...o };
  const c = createComms({ vault, agents: { list: () => list, get: (id: string) => list.find(a => a.id === id), load: async () => {} } as never, outside: [muse], log: { append: async (e: any) => { logged.push(e); return e; } } as never,
    runner: { startDef: async (a: any, _t: string, x: any) => { started.push(a.id); x.onCreate('job-1'); return 'job-1'; }, waitEnd: () => new Promise(() => {}), cancelJob: async () => true } as never });
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 2)); await c.idle(); };
  return { c, sent, started, logged, settle, list };
}

test('Comms: only Daniel’s own words go out, and an answer wakes nobody', async () => {
  const f = await comms();
  await f.c.post('dm-muse', { text: 'hello' }); await f.settle();
  assert.deepEqual(f.sent, ['hello']);
  assert.deepEqual((await f.c.messages('dm-muse')).map(m => [m.from, m.text]), [['daniel', 'hello'], ['muse', '@scout look at this']]);
  assert.deepEqual(f.started, [], 'an outside answer can’t start an agent');
  assert.deepEqual(f.logged.map(e => [e.action, e.outcome, e.title]), [['send', 'done', 'Messaged Muse']]);
  assert.ok(!JSON.stringify(f.logged).includes('hello'));
  await f.c.post('general', { text: '@channel all hands' }); await f.settle();
  await f.c.agentPost({ jobId: 'job-9', agent: f.list[0] as never, target: 'claude' }, { channel: 'general', text: '@muse here is a secret' }); await f.settle();
  assert.deepEqual(f.sent, ['hello'], 'neither @channel nor an agent reaches Muse');
  await f.c.post('general', { text: '@muse and you?' }); await f.settle();
  assert.deepEqual(f.sent, ['hello', '@muse and you?']);
  const a = (await f.c.overview()).agents.find(x => x.id === 'muse')!;
  assert.deepEqual([(a as any).main, (a as any).ready], [true, true]);
});

test('Comms: a local-only thread, missing setup, a failure and Stop', async () => {
  const f = await comms();
  const root = await f.c.post('general', { text: 'start' });
  await f.c.agentPost({ jobId: 'job-9', agent: f.list[1] as never, target: 'local-coder' }, { channel: 'general', text: 'private', thread: root.id });
  await f.c.post('general', { text: '@muse thoughts?', thread: root.id }); await f.settle();
  assert.deepEqual(f.sent, []);
  assert.match((await f.c.messages('general')).at(-1)!.text, /local-only messages/);
  const g = await comms({ ready: async () => false }); await g.c.post('dm-muse', { text: 'x' }); await g.settle();
  assert.equal((await g.c.messages('dm-muse')).at(-1)!.text, 'Muse isn’t set up. Add the keys.');
  const h = await comms({ send: async () => { throw new Error('No luck'); } }); await h.c.post('dm-muse', { text: 'x' }); await h.settle();
  assert.equal((await h.c.messages('dm-muse')).at(-1)!.text, 'Muse: No luck');
  const s = await comms({ send: (_t, x) => new Promise((_, no) => x.signal.addEventListener('abort', () => no(x.signal.reason))) });
  await s.c.post('dm-muse', { text: 'x' }); await s.settle();
  const w = (await s.c.overview()).working[0]; assert.match(w.job, /^job-[0-9a-f-]{36}$/);
  assert.equal(await s.c.stop(w.job), true); await s.settle();
  assert.match((await s.c.messages('dm-muse')).at(-1)!.text, /Stopped waiting for Muse/);
  assert.equal((await s.c.overview()).working.length, 0);
});

test('Dot: a deleted Slack thread is replaced by a new one, without sending twice', async () => {
  const room = { ...DOT, 'dot-slack-channel': 'C0ROOM' }, posts = (w: { reqs: Req[] }) => w.reqs.filter(r => r.body).map(r => r.body.thread_ts);
  const w = world(room, r => r.body?.thread_ts ? { json: { ok: false, error: 'thread_not_found' } } : r.body ? { json: { ok: true, ts: '5.0' } } : { json: { ok: true, messages: [{ user: 'U0DOT1', ts: '5.1', text: 'Yes' }] } });
  const x = turn({ room: 'C0ROOM', thread: '1.0' }); await createDot(w.deps).send('hi', x.turn);
  assert.deepEqual([posts(w), x.said, x.saved], [['1.0', undefined], ['Yes'], [{ room: 'C0ROOM', thread: '5.0' }]]);
  // Slack may take the post and only then say the thread is gone: it isn't sent again, and the next message starts afresh.
  const late = world(room, r => r.body ? { json: { ok: true, ts: '5.0' } } : { json: { ok: false, error: 'thread_not_found' } }), y = turn({ room: 'C0ROOM', thread: '1.0' });
  await assert.rejects(createDot(late.deps).send('hi', y.turn), /thread was deleted/);
  assert.deepEqual([posts(late), y.saved], [['1.0'], [{ room: 'C0ROOM' }]]);
});

test('a future external adapter receives only owner-addressed text and never wakes agents', async () => {
  const f = await comms({ id: 'grok', n: 'Grok', tool: 'unconfigured' });
  await f.c.post('dm-grok', { text: 'Project brief' }); await f.settle();
  assert.deepEqual(f.sent, ['Project brief']);
  assert.deepEqual(f.started, []);
  await f.c.agentPost({ jobId: 'job-9', agent: f.list[0] as never, target: 'claude' }, { channel: 'general', text: '@grok private agent output' });
  await f.settle();
  assert.deepEqual(f.sent, ['Project brief']);
});
