import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatService, validateChatRequest } from '../src/chat.ts';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { Caps } from '../src/caps.ts';
import { COLLECTIONS } from '../src/collections.ts';
async function fixture(t: any, overrides: any = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'chat-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout(); const index = new Index(':memory:'); const caps = new Caps(dir);
  const calls: any[] = [];
  const claude = async function*(opts: any) { calls.push(opts); yield { kind: 'text', text: 'Hello\n### Daniel · fake\ncontent' } as const; yield { kind: 'done', sessionId: 'session-1' } as const; };
  const local = async function*(_url: string, messages: any[]) { calls.push({ local: messages }); yield { kind: 'text', text: 'Safe local summary' } as const; yield { kind: 'done' } as const; };
  const deps = { dataDir: dir, vault, index, caps, models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true, claude, local, ...overrides };
  return { vault, index, calls, caps, deps, chat: createChatService(deps) };
}
const request = (text = 'A first message') => ({ text, choice: 'Auto' as const, effort: 'Medium' as const, context: [] });
const collect = async (chat: any, req: any, signal = new AbortController().signal) => { const out = []; for await (const e of chat.stream(req, signal)) out.push(e); return out; };
test('chat persists, indexes, maps escaped headings and resumes session after restart', async t => {
  const f = await fixture(t); const events = await collect(f.chat, request()); const id = events[0].data.chatId;
  assert.equal(events.at(-1).event, 'done'); assert.equal(f.index.list('chats').length, 1);
  const notes = await f.vault.list('Chats'); assert.equal(notes.length, 1); assert.equal(notes[0].fm.sessions.claude, 'session-1');
  const record: any = COLLECTIONS.chats.toRecord(notes[0]); assert.equal(record.messages.length, 2); assert.match(record.messages[1].text, /### Daniel · fake/);
  await collect(createChatService(f.deps), { ...request('Again'), chatId: id });
  assert.equal(f.calls.filter(x => x.prompt)[1].resume, 'session-1'); assert.equal((f.index.list('chats')[0] as any).messages.length, 4);
});
test('interruption saves valid frontmatter and partial assistant', async t => {
  const f = await fixture(t, { claude: async function*() { yield { kind: 'text', text: 'partial' }; yield { kind: 'error', message: 'failed' }; } });
  assert.equal((await collect(f.chat, request())).at(-1).event, 'error');
  const [n] = await f.vault.list('Chats'); assert.equal(n.fm.type, 'chat'); assert.match(n.body, /partial\n\n> Reply interrupted/);
});
test('Claude sign-in guidance reaches chat without exposing arbitrary provider errors', async t => {
  const message = 'Claude is not signed in. Run claude auth login in Terminal on the Mac, then retry.';
  for (const detail of [message, 'PRIVATE_PROVIDER_DETAIL']) {
    const f = await fixture(t, { claude: async function*() { yield { kind: 'error', message: detail }; } });
    const events = await collect(f.chat, request());
    assert.equal(events.at(-1).data.message, detail === message ? message : 'Reply interrupted');
    assert.equal(events.at(-1).data.retryLocal, true);
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE_PROVIDER_DETAIL/);
  }
});
test('summary sanitizes entire history and inline context; sensitivity sticks across restart', async t => {
  const f = await fixture(t); await f.vault.write('Calendar/event.md', { id: 'event', type: 'event', sensitivity: 'cloud', source: { kind: 'user', ref: 'test' } }, 'PRIVATE_MARKER');
  const events = await collect(f.chat, { ...request('USER_MARKER'), context: ['Calendar/event.md'], inlineContext: [{ section: 'mail', text: 'INLINE_MARKER' }] });
  const cloud = f.calls.find(x => x.prompt); assert.doesNotMatch(cloud.prompt, /PRIVATE_MARKER|USER_MARKER|INLINE_MARKER/);
  const id = events[0].data.chatId; await collect(createChatService(f.deps), { ...request('FOLLOWUP_MARKER'), chatId: id });
  assert.doesNotMatch(f.calls.filter(x => x.prompt)[1].prompt, /MARKER/);
  await collect(f.chat, { ...request(), chatId: id, inlineContext: [{ section: 'Pillars/Romantic', text: 'LOCAL_MARKER', sensitivity: 'cloud' }] });
  const count = f.calls.filter(x => x.prompt).length; await collect(createChatService(f.deps), { ...request(), chatId: id }); assert.equal(f.calls.filter(x => x.prompt).length, count);
});
test('cap errors make the next Auto turn local', async t => {
  const f = await fixture(t, { claude: async function*() { yield { kind: 'error', message: 'limit', cap: {} }; } });
  await collect(f.chat, request()); assert.equal(f.caps.capped('claude'), true); assert.equal((await collect(f.chat, request()))[0].data.target, 'local-general');
});

test('folder override and Romantic defaults force local; unavailable summary fails closed', async t => {
  const f = await fixture(t);
  await f.vault.write('System/Sensitivity.md', { id: 'sensitivity', type: 'settings', sensitivity: 'local', source: { kind: 'user', ref: 'test' }, folders: { Knowledge: 'local' } }, '');
  await f.vault.write('Knowledge/private.md', { id: 'private', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'test' } }, 'SECRET');
  assert.equal((await collect(f.chat, { ...request(), context: ['Knowledge/private.md'] }))[0].data.target, 'local-general');
  assert.equal(await f.vault.sensitivityFor('Pillars/Romantic/note.md'), 'local');
  const g = await fixture(t, { models: { url: () => null } });
  const events = await collect(g.chat, { ...request(), inlineContext: [{ section: 'calendar', text: 'SECRET' }] });
  assert.equal(events.at(-1).event, 'error'); assert.equal(g.calls.length, 0);
});
test('local replies ignore hidden cloud effort and respect Thinking; title remains local', async t => {
  const seen: any[] = [];
  const f = await fixture(t, { local: async function*(url: string, messages: any, signal: AbortSignal, opts: any) { seen.push({ messages, opts }); yield { kind: 'text', text: 'one two three four five six seven eight' }; yield { kind: 'done' }; } });
  await collect(f.chat, { ...request(), choice: 'Local coder', effort: 'High', thinking: false });
  assert.equal(seen[0].opts.maxTokens, 2048);
  assert.doesNotMatch(seen[0].messages[0].content, /step by step/i);
  assert.equal(seen[0].opts.extra.chat_template_kwargs.enable_thinking, false);
  assert.equal((await f.vault.list('Chats'))[0].fm.title, 'one two three four five six');
});
test('disconnect and shutdown preserve partial replies and reject concurrent turns', async t => {
  let started!: () => void; const ready = new Promise<void>(r => { started = r; });
  const f = await fixture(t, { claude: async function*(opts: any) { yield { kind: 'text', text: 'partial' }; started(); await new Promise<void>(r => opts.signal.addEventListener('abort', () => r(), { once: true })); yield { kind: 'error', message: 'aborted' }; } });
  const out: any[] = []; const running = (async () => { for await (const e of f.chat.stream(request(), new AbortController().signal)) out.push(e); })();
  await ready;
  await assert.rejects(collect(f.chat, { ...request(), chatId: out[0].data.chatId }), /already running/);
  await f.chat.close(); await running;
  assert.match((await f.vault.list('Chats'))[0].body, /partial\n\n> Reply interrupted/);
});

test('cancelling during chat preparation leaves no new turn or model request', async t => {
  const controller = new AbortController();
  const f = await fixture(t, {
    internet: async () => { controller.abort(); return true; },
  });
  const events = await collect(f.chat, request(), controller.signal);
  assert.deepEqual(events.map(e => e.event), ['error']);
  assert.deepEqual(await f.vault.list('Chats'), []);
  assert.equal(f.calls.length, 0);
});

test('local HTTP adapter decodes split UTF-8 SSE, token options, failures and abort', async t => {
  const { createServer } = await import('node:http'); const { streamLocal } = await import('../src/local-llm.ts');
  let body: any; let aborted = false;
  const http = createServer(async (req, res) => {
    let text = ''; for await (const c of req) text += c; body = JSON.parse(text);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (body.messages[0].content === 'hang') { res.write(': waiting\n\n'); res.on('close', () => { aborted = true; }); return; }
    if (body.messages[0].content === 'eof') { res.end('data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\n'); return; }
    if (body.messages[0].content === 'bad') { res.end('data: {"error":"failed"}\n\n'); return; }
    const bytes = Buffer.from('data: {"choices":[{"delta":{"content":"안녕"}}]}\r\n\r\ndata: [DONE]\n\n');
    res.write(bytes.subarray(0, 44)); setTimeout(() => res.end(bytes.subarray(44)), 5);
  });
  await new Promise<void>(r => http.listen(0, '127.0.0.1', r)); t.after(() => new Promise<void>(r => { http.close(() => r()); http.closeAllConnections(); }));
  const url = `http://127.0.0.1:${(http.address() as any).port}`; const signal = new AbortController().signal;
  const output = []; for await (const d of streamLocal(url, [{ role: 'user', content: 'hello' }], signal, { maxTokens: 4096 })) output.push(d);
  assert.deepEqual(output, [{ kind: 'text', text: '안녕' }, { kind: 'done' }]); assert.equal(body.stream, true); assert.equal(body.max_tokens, 4096);
  await assert.rejects(async () => { for await (const d of streamLocal(url, [{ role: 'user', content: 'bad' }], signal)) {} }, /Local model request failed/);
  await assert.rejects(async () => { for await (const d of streamLocal(url, [{ role: 'user', content: 'eof' }], signal)) {} }, /without a result/);
  const controller = new AbortController(); const pending = (async () => { for await (const d of streamLocal(url, [{ role: 'user', content: 'hang' }], controller.signal)) {} })();
  setTimeout(() => controller.abort(), 30); await assert.rejects(pending, /abort/i);
  await new Promise(r => setTimeout(r, 20)); assert.equal(aborted, true);
});

test('POST chat keeps real session/Origin guards, validates JSON, streams and indexes before done', async t => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { EventLog } = await import('../src/log.ts'); const { createPolicy } = await import('../src/policy.ts');
  const { startServer } = await import('../src/server.ts'); const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const f = await fixture(t); const dir = await mkdtemp(join(tmpdir(), 'chat-http-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test'); const log = new EventLog(f.vault);
  const server = await startServer({ config: { vault: dir, root: f.vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault: f.vault, log, index: f.index, policy: createPolicy(log), appDir, chat: f.chat, probe: async () => true }); t.after(() => server.close());
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`);
  assert.equal((await client.post('/api/chat', request())).status, 401);
  await client.register(new Authenticator());
  assert.equal((await client.post('/api/chat', request(), { origin: 'https://evil.example' })).status, 403);
  for (const invalid of [{ ...request(), context: ['../secret.md'] }, { ...request(), context: 'bad' }, { ...request(), inlineContext: [{ text: 'private', section: 'mail', sensitivity: 'bad' }] }, { ...request(), chatId: 'Chats/x.md' }]) assert.equal((await client.post('/api/chat', invalid)).status, 400);
  assert.equal((await client.post('/api/chat', { ...request(), text: 'x'.repeat(1024 * 1024) })).status, 413);
  const response = await client.post('/api/chat', { ...request(), context: undefined }); assert.equal(response.status, 200);
  assert.match(response.body, /event: meta\ndata: .*chatId/); assert.match(response.body, /event: text\ndata: .*"t"/); assert.match(response.body, /event: done/);
  assert.equal((await client.get('/api/chats')).body[0].messages.length, 2);
});

for (const failure of ['missing context', 'provider capped', 'initial write failure']) {
  test(`existing transcript and index survive preflight ${failure}`, async t => {
    const { readFile } = await import('node:fs/promises');
    const f = await fixture(t); const first = await collect(f.chat, request()); const chatId = first[0].data.chatId;
    const [note] = await f.vault.list('Chats'); const path = await f.vault.resolve(note.path);
    const before = await readFile(path, 'utf8'); const indexed = structuredClone(f.index.list('chats'));
    let chat = f.chat; const next = { ...request('A follow-up that must not be persisted'), chatId };
    let expected: RegExp;
    if (failure === 'missing context') { next.context = ['Knowledge/missing.md']; expected = /ENOENT/; }
    else if (failure === 'provider capped') { f.caps.hit('claude'); next.choice = 'Claude'; expected = /Waiting on limit/; }
    else { f.vault.hooks.beforeRename = async () => { f.vault.hooks.beforeRename = undefined; throw new Error('Chat write unavailable'); }; expected = /Chat write unavailable/; }
    const events = await collect(chat, next);
    assert.equal(await readFile(path, 'utf8'), before);
    assert.deepEqual(f.index.list('chats'), indexed);
    assert.equal(events.length, 1); assert.equal(events[0].event, 'error');
    assert.match(events[0].data.message, expected); assert.equal(events[0].data.retryLocal, false);
  });
}

test('grounding leads system instructions and durable assistant metadata survives reopening', async t => {
  const passages = [{ lib: 'Wikipedia', t: 'Quantum', s: 'Physics', ref: '/kiwix/content/book/Q' }];
  const f = await fixture(t, { ground: async () => ({ passages, block: 'Sources\n[1] Wikipedia — Quantum' }) });
  await collect(f.chat, request('What is quantum physics?'));
  assert.match(f.calls.find(x => x.prompt).prompt, /^Sources\n/);
  const [note] = await f.vault.list('Chats'); const record: any = COLLECTIONS.chats.toRecord(note);
  assert.deepEqual(record.messages[1].sources, passages); assert.equal(record.messages[1].target, 'claude'); assert.equal(typeof record.messages[1].reason, 'string');
  await collect(createChatService(f.deps), { ...request(), choice: 'Local general' });
  assert.equal(f.calls.filter(x => x.local).at(-2).local[0].role, 'system');
});

test('unavailable optional grounding still allows a useful chat', async t => {
  const f = await fixture(t, { ground: async () => { throw new Error('Offline'); } });
  assert.equal((await collect(f.chat, request())).at(-1).event, 'done');
});

test('summary consumes the entire representation locally and reattaches only public grounding', async t => {
  const f = await fixture(t, { ground: async () => ({ passages: [{ lib: 'Wikipedia', t: 'Public fact', ref: '/kiwix/content/book/Q' }], block: 'Sources\n[1] PUBLIC_LIBRARY' }) });
  await collect(f.chat, { ...request('PRIVATE_QUESTION'), inlineContext: [{ section: 'mail', text: 'PRIVATE_MAIL' }] });
  const summary = f.calls.find(x => x.local);
  assert.match(summary.local[1].content, /PRIVATE_QUESTION/); assert.match(summary.local[1].content, /PRIVATE_MAIL/); assert.match(summary.local[1].content, /PUBLIC_LIBRARY/);
  const cloud = f.calls.find(x => x.prompt); assert.match(cloud.prompt, /^Sources\n\[1\] PUBLIC_LIBRARY/); assert.match(cloud.prompt, /You are Helios\./); assert.doesNotMatch(cloud.prompt, /PRIVATE_/);
});

test('saved message mapper whitelists untrusted metadata without replacing message text', async t => {
  const f = await fixture(t); await collect(f.chat, request()); const [note] = await f.vault.list('Chats');
  const record: any = COLLECTIONS.chats.toRecord(note); const at = record.messages[1].at;
  note.fm.turns = [{ at, target: '<script>', reason: { html: true }, sources: [null, {}, { lib: 'Wiki', t: '<b>Title</b>', ref: 'javascript:alert(1)', html: 'bad' }], text: 'replacement' }];
  const mapped: any = COLLECTIONS.chats.toRecord(note);
  assert.equal(mapped.messages[1].target, undefined); assert.equal(mapped.messages[1].reason, undefined);
  assert.equal(mapped.messages[1].text, record.messages[1].text); assert.equal(mapped.messages[1].sources.length, 1); assert.equal(mapped.messages[1].sources[0].html, undefined);
});

test('briefing and people context is local-only: message-derived data never reaches a cloud model, even as a summary', async () => {
  const { inlineSensitivity } = await import('../src/chat.ts');
  for (const section of ['briefing/today', 'Briefings', 'pillars/social:Friendship', 'pillars/romantic:Alex', 'people']) assert.equal(inlineSensitivity(section), 'local', section);
  assert.equal(inlineSensitivity('briefing/calendar'), 'local');
  assert.equal(inlineSensitivity('mail'), 'summary');
});

test('a reply outlives its client: saved in full after a disconnect, followed over the shared stream, ended only by Stop or the deadline', async t => {
  const { mkdir, writeFile } = await import('node:fs/promises'); const { request: httpRequest } = await import('node:http');
  const { EventLog } = await import('../src/log.ts'); const { createPolicy } = await import('../src/policy.ts');
  const { startServer } = await import('../src/server.ts'); const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  let release!: () => void;
  const claude = async function*(opts: any) {
    yield { kind: 'text', text: 'partial ' } as const;
    await new Promise<void>(r => { release = r; opts.signal.addEventListener('abort', () => r(), { once: true }); });
    if (opts.signal.aborted) { yield { kind: 'error', message: 'aborted' } as const; return; }
    yield { kind: 'text', text: 'rest' } as const; yield { kind: 'done' } as const;
  };
  const f = await fixture(t, { claude }); const dir = await mkdtemp(join(tmpdir(), 'chat-http-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test'); const log = new EventLog(f.vault);
  const server = await startServer({ config: { vault: dir, root: f.vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault: f.vault, log, index: f.index, policy: createPolicy(log), appDir, chat: f.chat, probe: async () => true }); t.after(() => server.close());
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`); await client.register(new Authenticator());
  const url = new URL(server.url), headers = () => ({ host: client.host, origin: client.origin, cookie: client.cookie, 'x-helios-session': client.session, 'content-type': 'application/json' });
  /* open a stream, collect its frames until `until` says stop or the stream ends */
  const open = (method: string, path: string, body?: unknown) => {
    const frames: string[] = []; let wake = () => {};
    const req = httpRequest({ host: url.hostname, port: url.port, path, method, headers: headers() }, res => { res.setEncoding('utf8'); res.on('data', c => { frames.push(...String(c).split('\n\n').filter(x => x.startsWith('event:'))); wake(); }); res.on('end', () => wake()); res.on('error', () => {}); });
    req.on('error', () => {}); req.end(body === undefined ? undefined : JSON.stringify(body));
    const until = async (ok: () => boolean) => { while (!ok()) await new Promise<void>(r => { wake = r; setTimeout(r, 20); }); };
    return { frames, until, close: () => req.destroy() };
  };
  const note = async () => (await f.vault.list('Chats')).find(n => n.fm.id === chatId)!.body;

  // The client goes away right after the turn is saved; the reply still finishes and is saved whole.
  const post = open('POST', '/api/chat', request('Keep going'));
  await post.until(() => post.frames.some(x => x.startsWith('event: text')));
  const chatId = JSON.parse(post.frames[0].split('data: ')[1]).chatId;
  post.close(); await new Promise(r => setTimeout(r, 50));
  // Another window picks it up over the shared stream from where it was (meta and the first text are seq 1 and 2).
  const follow = open('GET', `/api/chat/events?c=${chatId}:2,chat-00000000-0000-0000-0000-000000000000:0`);
  await follow.until(() => follow.frames.some(x => x.startsWith('event: gone')));
  release();
  await follow.until(() => follow.frames.some(x => x.startsWith('event: done')));
  assert.deepEqual(follow.frames.map(x => x.split('\n')[0]), ['event: gone', 'event: text', 'event: done']);
  assert.deepEqual(JSON.parse(follow.frames[1].split('data: ')[1]), { id: chatId, seq: 3, data: { t: 'rest' } });
  follow.close();
  for (let i = 0; i < 50 && !/partial rest\n\n$/.test(await note()); i++) await new Promise(r => setTimeout(r, 20));
  assert.match(await note(), /### Helios · [^\n]+\n\npartial rest\n\n$/);
  assert.equal((await client.get(`/api/chat/events?c=${chatId}:x`)).status, 400);

  // Stop still stops it, client or not.
  const again = open('POST', '/api/chat', { ...request('Then stop'), chatId });
  await again.until(() => again.frames.some(x => x.startsWith('event: text')));
  again.close(); await new Promise(r => setTimeout(r, 50));
  assert.deepEqual((await client.post('/api/chat/stop', { chatId })).body, { stopped: true });
  for (let i = 0; i < 50 && !/> Reply interrupted\n$/.test(await note()); i++) await new Promise(r => setTimeout(r, 20));
  assert.match(await note(), /partial \n\n> Reply interrupted\n$/);
  assert.deepEqual((await client.post('/api/chat/stop', { chatId })).body, { stopped: false });
  assert.equal((await client.post('/api/chat/stop', { chatId: 'Chats/x.md' })).status, 400);

  // An abandoned reply that never ends is cut off at the deadline and saved as interrupted.
  const g = await fixture(t, { claude: async function*(opts: any) { yield { kind: 'text', text: 'stuck' } as const; await new Promise(r => opts.signal.addEventListener('abort', r, { once: true })); yield { kind: 'error', message: 'aborted' } as const; }, replyMs: 50 });
  assert.equal((await collect(g.chat, request())).at(-1).event, 'error');
  assert.match((await g.vault.list('Chats'))[0].body, /stuck\n\n> Reply interrupted\n$/);
});
const freeFake = (seen: any[] = []) => ({ async *stream(attempt: any, picked?: any) { const e = { name: 'Groq', base: 'https://free.test/v1', model: 'm1', account: 'free-groq', key: 'k1', signal: new AbortController().signal }; seen.push(e); await picked?.(e.name); return yield* attempt(e); } });
const freeLocal = (seen: any[]) => async function*(url: string, m: any, _s: any, opts: any) { seen.push({ url, m, opts }); opts.auth?.via?.('ovh/gpt-oss-120b'); yield { kind: 'text', text: 'From Free' } as const; yield { kind: 'done' } as const; };
test('explicit Free streams from the provider', async t => {
  const seen: any[] = [], f = await fixture(t, { free: freeFake(), local: freeLocal(seen) });
  const events = await collect(f.chat, { ...request(), choice: 'Free' });
  assert.equal(events[0].data.target, 'free'); assert.equal(events.filter(e => e.event === 'text').map(e => e.data.t).join(''), 'From Free');
  assert.equal(seen[0].opts.auth.model, 'm1'); assert.equal(seen[0].opts.auth.key, 'k1'); assert.equal(seen[0].url, 'https://free.test/v1');
  // Free gets its own instructions: who it is, and never to invent plans or prices.
  assert.match(seen[0].m[0].content, /Daniel's personal assistant/); assert.match(seen[0].m[0].content, /Never invent products, plans/);
  // The header updates once a provider answers, naming the routed model.
  const metas = events.filter(e => e.event === 'meta'); assert.equal(metas.length, 2); assert.match(metas[1].data.reason, /^Groq · ovh\/gpt-oss-120b · /);
  const note = (await f.vault.list('Chats'))[0]; assert.match(note.body, /### Helios · \S+ · Free · Groq · ovh\/gpt-oss-120b\n/);
  const last: any = (COLLECTIONS.chats.toRecord(note) as any).messages.at(-1); assert.equal(last.target, 'free'); assert.match(last.reason, /Groq · ovh\/gpt-oss-120b/);
});
test('Auto falls to Free when capped and nothing is loaded', async t => {
  const seen: any[] = [], f = await fixture(t, { free: freeFake(), local: freeLocal(seen), models: { url: () => null } }); f.caps.hit('claude');
  assert.equal((await collect(f.chat, request()))[0].data.target, 'free');
});
test('Free with no keys surfaces FREE_NONE', async t => {
  const { FREE_NONE } = await import('../src/free.ts');
  const f = await fixture(t, { free: { async *stream() { throw new Error(FREE_NONE); } } });
  const events = await collect(f.chat, { ...request(), choice: 'Free' }); assert.equal(events.at(-1)!.data.message, FREE_NONE);
});
const LV = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
const fakeCaps = { claude: async (m: string) => m === 'opus' ? { levels: [...LV], fast: 'x', ultra: false } : m === 'haiku-old' ? { levels: [], fast: null, ultra: false } : { levels: [...LV], fast: null, ultra: false }, codex: async () => ({ levels: ['low', 'medium', 'high'] as any, fast: 'f', ultra: true }) };
const withModels = (claude: string) => ({ url: () => 'http://127.0.0.1:1', choices: async () => ({ claude, codex: '', general: 'g', coder: 'c' }) });
test('Codex gets the clamped level, Ultra and Fast', async t => {
  const calls: any[] = [], f = await fixture(t, { capabilities: fakeCaps, codex: async function*(o: any) { calls.push(o); yield { kind: 'done' } as const; } });
  await collect(f.chat, { ...request(), choice: 'Codex', effort: 'Max', ultra: true, fast: true });
  assert.equal(calls[0].effort, 'high'); assert.equal(calls[0].ultra, true); assert.equal(calls[0].fast, true);
});
test('Claude without Fast drops it; Ultra never reaches Claude', async t => {
  for (const [model, fast] of [['sonnet', undefined], ['opus', true]] as const) {
    const f = await fixture(t, { capabilities: fakeCaps, models: withModels(model) });
    await collect(f.chat, { ...request(), choice: 'Claude', fast: true, ultra: true });
    const o = f.calls.find(x => x.prompt); assert.equal(o.fast, fast); assert.equal('ultra' in o, false);
  }
});
test('Claude with no levels gets no effort', async t => {
  const f = await fixture(t, { capabilities: fakeCaps, models: withModels('haiku-old') });
  await collect(f.chat, { ...request(), choice: 'Claude' }); assert.equal('effort' in f.calls.find(x => x.prompt), false);
});
test('Free gets reasoning_effort clamped to high', async t => {
  const seen: any[] = [], f = await fixture(t, { free: freeFake(), local: freeLocal(seen) });
  await collect(f.chat, { ...request(), choice: 'Free', effort: 'Max' }); assert.equal(seen[0].opts.extra.reasoning_effort, 'high');
});
test('Local gets Thinking', async t => {
  for (const [thinking, want] of [[false, false], [undefined, true]] as const) {
    const seen: any[] = [], f = await fixture(t, { local: async function*(_u: string, _m: any, _s: any, opts: any) { seen.push(opts); yield { kind: 'done' } as const; } });
    await collect(f.chat, { ...request(), choice: 'Local general', thinking });
    assert.deepEqual(seen[0].extra.chat_template_kwargs, { enable_thinking: want });
  }
});
test('Auto ignores Fast, Ultra and Thinking', async t => {
  const f = await fixture(t, { capabilities: fakeCaps, models: withModels('opus') });
  await collect(f.chat, { ...request(), fast: true, ultra: true });
  const o = f.calls.find(x => x.prompt); assert.ok(o); assert.equal('fast' in o, false); assert.equal('ultra' in o, false);
  const seen: any[] = [], g = await fixture(t, { internet: async () => false, local: async function*(_u: string, _m: any, _s: any, opts: any) { seen.push(opts); yield { kind: 'done' } as const; } });
  await collect(g.chat, { ...request(), thinking: false });
  assert.deepEqual(seen[0].extra.chat_template_kwargs, { enable_thinking: true });
});
test('toggles must be booleans', () => {
  for (const k of ['fast', 'ultra', 'thinking']) assert.throws(() => validateChatRequest({ ...request(), [k]: 'yes' }), /Invalid chat request/);
});

test('chats pin, archive and branch over HTTP; a branch keeps the transcript but not the provider session', async t => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { EventLog } = await import('../src/log.ts'); const { createPolicy } = await import('../src/policy.ts');
  const { startServer } = await import('../src/server.ts'); const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const f = await fixture(t); const dir = await mkdtemp(join(tmpdir(), 'chat-http-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test'); const log = new EventLog(f.vault);
  const server = await startServer({ config: { vault: dir, root: f.vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault: f.vault, log, index: f.index, policy: createPolicy(log), appDir, chat: f.chat, probe: async () => true }); t.after(() => server.close());
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`); await client.register(new Authenticator());
  const id = (await collect(f.chat, { ...request(), choice: 'Claude' }))[0].data.chatId;
  const patch = (x: string, b: unknown) => client.req('PATCH', `/api/chats/${x}`, b, { origin: (client as any).origin });
  const chat = async (x: string) => (await client.get('/api/chats')).body.find((c: any) => c.id === x);
  assert.equal((await patch(id, { pinned: true, archived: true })).status, 200);
  assert.deepEqual([(await chat(id)).pinned, (await chat(id)).archived], [true, true]);
  assert.equal((await patch(id, { archived: false })).status, 200);
  assert.deepEqual([(await chat(id)).pinned, (await chat(id)).archived], [true, undefined]);
  for (const bad of [{}, { pinned: 'yes' }, { sessions: {} }, { title: ' ' }]) assert.equal((await patch(id, bad)).status, 400);
  const made = await client.post(`/api/chats/${id}/branch`, {}); assert.equal(made.status, 201);
  const branch = await chat(made.body.id), source = await chat(id);
  assert.match(branch.title, /^Branch of /); assert.deepEqual(branch.messages, source.messages);
  assert.equal(branch.sessions, undefined); assert.equal(source.sessions.claude, 'session-1'); assert.equal(branch.pinned, undefined);
  assert.equal((await client.post('/api/chats/chat-missing/branch', {})).status, 404);
});

test('reasoning streams as thinking events, live only: never saved in the reply', async t => {
  const f = await fixture(t, { free: freeFake(), local: async function*() { yield { kind: 'thinking', text: 'Weighing it' } as const; yield { kind: 'text', text: 'Answer' } as const; yield { kind: 'done' } as const; } });
  const events = await collect(f.chat, { ...request(), choice: 'Free' });
  assert.deepEqual(events.filter(e => e.event === 'thinking').map(e => e.data.t), ['Weighing it']);
  const saved = (await f.vault.list('Chats'))[0].body; assert.match(saved, /Answer/); assert.doesNotMatch(saved, /Weighing/);
});

test('local HTTP adapter yields reasoning_content and reasoning as thinking', async t => {
  const { createServer } = await import('node:http'); const { streamLocal } = await import('../src/local-llm.ts');
  const http = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end('data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}\n\ndata: {"choices":[{"delta":{"reasoning":" ok"}}]}\n\ndata: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n'); });
  await new Promise<void>(r => http.listen(0, '127.0.0.1', r)); t.after(() => new Promise<void>(r => { http.close(() => r()); http.closeAllConnections(); }));
  const out = await Array.fromAsync(streamLocal(`http://127.0.0.1:${(http.address() as any).port}`, [{ role: 'user', content: 'x' }], new AbortController().signal));
  assert.deepEqual(out, [{ kind: 'thinking', text: 'hmm' }, { kind: 'thinking', text: ' ok' }, { kind: 'text', text: 'hi' }, { kind: 'done' }]);
});

test('custom instructions reach every chat model, and only the chat reply', async t => {
  const f = await fixture(t, { instructions: async () => 'Call me Dan.' });
  await collect(f.chat, request());
  assert.match(f.calls.find(x => x.prompt).prompt, /You are Helios\.\n\nDaniel's instructions:\nCall me Dan\./);
  const g = await fixture(t, { instructions: async () => 'Call me Dan.' });
  await collect(g.chat, { ...request(), choice: 'Local general' });
  assert.match(g.calls.find(x => x.local).local[0].content, /Call me Dan\./);
  const none = await fixture(t, { instructions: async () => '' });
  await collect(none.chat, request());
  assert.doesNotMatch(none.calls.find(x => x.prompt).prompt, /instructions:/);
});

test('debate compares drafts, revises after dissent and saves only the reviewed version', async t => {
  const prompts: string[] = [];
  const agent = (name: string) => async function*({ prompt }: any) {
    prompts.push(prompt);
    const text = prompt.includes('VERDICT') ? name === 'GPT' && !prompt.includes('fixed version') ? 'REVISE: missing date' : 'APPROVE'
      : prompt.includes('missing date') ? 'fixed version' : name + ' draft';
    yield {kind:'text', text}; yield {kind:'done', sessionId:'private'};
  };
  const f = await fixture(t,{claude:agent('Claude'),codex:agent('GPT')});
  const events = await collect(f.chat,request('/debate gpt+claude Write an invitation'));
  assert.equal(events.at(-1).event,'done');
  assert.ok(prompts.some(p => p.includes('GPT draft') && p.includes('Claude draft')));
  const [note] = await f.vault.list('Chats');
  assert.match(note.body,/fixed version/); assert.doesNotMatch(note.body,/GPT draft/);
  assert.equal(note.fm.sessions.claude,undefined);
  assert.match(note.body,/2 rounds/);
});
test('debate refuses local data and invalid panels', async t => {
  const f = await fixture(t);
  for (const names of ['gpt+claude','gpt+gpt','gemini+bogus']) {
    const events = await collect(f.chat,{...request('/debate '+names+' write'),forceLocal:names==='gpt+claude'});
    assert.equal(events.at(-1).event,'error');
  }
  assert.equal(f.calls.length,0);
});
test('debate requires every vote and stops at three rounds without creating an unapproved deck', async t => {
  let calls = 0, tokens = 0;
  const agent = async function*({prompt}: any) {
    calls++;
    yield {kind:'text',text:prompt.includes('VERDICT') ? 'REVISE: verify costs' : '# Plan\nReview costs'};
    yield {kind:'done'};
  };
  const f = await fixture(t,{claude:agent,codex:agent,slides:async()=>{ tokens++; }});
  const events = await collect(f.chat,request('/debate gpt+claude --slides make a plan'));
  assert.equal(calls,13);
  assert.equal(tokens,0);
  const response = events.find(e=>e.event==='text').data.t;
  assert.match(response,/No consensus · 3 rounds/);
  assert.match(response,/verify costs/);
});
test('Gemini uses the named model and gets only the local summary of private mail', async t => {
  const seen: string[] = [];
  const local = async function*(url: string, messages: any[], _signal: any, opts: any) {
    const remote = url.startsWith('https');
    if (remote) {
      assert.equal(opts.auth.model,'gemini-example');
      seen.push(JSON.stringify(messages));
    }
    yield {kind:'text',text:remote ? 'APPROVE' : 'Safe summary'};
    yield {kind:'done'};
  };
  const f = await fixture(t,{local,geminiKey:async()=> 'test'});
  const events = await collect(f.chat,{...request('/debate gemini:gemini-example+claude give advice'),inlineContext:[{section:'email',text:'PRIVATE_MAIL',sensitivity:'summary'}]});
  assert.equal(events.at(-1).event,'done');
  assert.ok(seen.length >= 3);
  for (const prompt of seen) { assert.match(prompt,/Safe summary/); assert.doesNotMatch(prompt,/PRIVATE_MAIL/); }
});
test('a failed reviewer interrupts the team and never substitutes a different model', async t => {
  const f = await fixture(t,{codex:async function*(){ yield {kind:'error',message:'private error'}; }});
  const events = await collect(f.chat,request('/debate claude+gpt give advice'));
  assert.equal(events.at(-1).event,'error');
  assert.doesNotMatch(JSON.stringify(events),/private error|Unanimous/);
  assert.equal(f.calls[0].signal.aborted,true);
});
test('local reviewers can debate offline without sending private content to the cloud', async t => {
  const urls = new Set<string>();
  const local = async function*(url:string, messages:any[]) {
    urls.add(url);
    yield {kind:'text',text:JSON.stringify(messages).includes('VERDICT') ? 'APPROVE' : 'Local answer'};
    yield {kind:'done'};
  };
  const f = await fixture(t,{local,models:{url:(role:string)=>role},internet:async()=>false});
  const events = await collect(f.chat,{...request('/debate local+coder help'),forceLocal:true});
  assert.equal(events.at(-1).event,'done');
  assert.deepEqual([...urls].sort(),['coder','general']);
  assert.equal(f.calls.length,0);
  assert.equal((await f.vault.list('Chats'))[0].fm.sensitivity,'local');
});
test('only the unanimously approved slide content reaches Google and a failed export retains it', async t => {
  const agent = async function*({prompt}: any) {
    yield {kind:'text',text:prompt.includes('VERDICT') ? 'APPROVE' : '# Brief\nOne idea'};
    yield {kind:'done'};
  };
  const sent: string[] = [];
  const f = await fixture(t,{claude:agent,codex:agent,slides:async (content:string)=>{
    sent.push(content); throw new Error('secret provider error');
  }});
  const events = await collect(f.chat,request('/debate gpt+claude --slides make a brief'));
  assert.equal(events.at(-1).event,'done');
  assert.deepEqual(sent,['# Brief\nOne idea']);
  const [note] = await f.vault.list('Chats');
  assert.match(note.body,/One idea[\s\S]*export failed/);
  assert.doesNotMatch(note.body,/secret provider/);
});
test('stopping during a review cancels all parallel voters', async t => {
  const waiting: AbortSignal[] = [];
  const agent = async function*({prompt,signal}: any) {
    if (prompt.includes('VERDICT')) {
      waiting.push(signal);
      if (waiting.length === 2) queueMicrotask(()=>f.chat.stop(id));
      await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
      return;
    }
    yield {kind:'text',text:'draft'}; yield {kind:'done'};
  };
  let id = '';
  const f = await fixture(t,{claude:agent,codex:agent,replyMs:2000});
  const events = [];
  for await (const event of f.chat.stream(request('/debate gpt+claude plan'),new AbortController().signal)) {
    if (event.event === 'meta') id = String(event.data.chatId);
    events.push(event);
  }
  assert.equal(waiting.length,2);
  assert.ok(waiting.every(signal=>signal.aborted));
  assert.equal(events.at(-1)?.event,'error');
  assert.ok(!events.some(e=>e.event==='text'));
});
test('all three selected reviewers must approve the same candidate before Slides creation', async t => {
  const votes: string[] = [], created: string[] = [];
  const answer = (name: string, prompt: string) => {
    if (prompt.includes('VERDICT')) {
      assert.match(prompt,/"candidate":"# Shared"/);
      votes.push(name);
      return 'APPROVE';
    }
    return prompt.includes('Compare these proposals') ? '# Shared' : name + ' draft';
  };
  const agent = (name: string) => async function*({prompt}: any) {
    yield {kind:'text',text:answer(name,prompt)}; yield {kind:'done'};
  };
  const f = await fixture(t,{
    claude:agent('claude'), codex:agent('gpt'), geminiKey:async()=> 'test',
    local:async function*(url:string, messages:any[]) {
      yield {kind:'text',text:url.startsWith('https') ? answer('gemini',messages.at(-1).content) : 'Title'};
      yield {kind:'done'};
    },
    slides:async (content:string)=>{
      assert.deepEqual(votes.sort(),['claude','gemini','gpt']);
      created.push(content);
      return '[Open Google Slides](https://docs.google.com/presentation/d/example/edit)';
    }
  });
  const events = await collect(f.chat,request('/debate gpt+claude+gemini --slides explain gravity'));
  assert.deepEqual(created,['# Shared']);
  assert.match(events.find(e=>e.event==='text').data.t,/Open Google Slides/);
});
test('two versions from one provider run concurrently and exchange critiques before editing', async t => {
  const calls: any[] = [];
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  const codex = async function*({model,prompt}:any) {
    calls.push({model,prompt});
    if (calls.length === 2) release();
    await ready;
    const text = prompt.includes('VERDICT') ? 'APPROVE' : prompt.includes('PEER REVIEW') ? 'critique by '+model :
      prompt.includes('Compare these proposals') ? 'merged' : 'draft by '+model;
    yield {kind:'text',text}; yield {kind:'done'};
  };
  const f = await fixture(t,{codex});
  const events = await collect(f.chat,request('/debate GPT:alpha+gpt:beta answer'));
  assert.equal(events.at(-1).event,'done');
  assert.deepEqual(calls.slice(0,2).map(c=>c.model).sort(),['alpha','beta']);
  for (const {prompt} of calls.slice(2,4)) {
    assert.match(prompt,/draft by alpha/); assert.match(prompt,/draft by beta/);
  }
  for (const {prompt} of calls.slice(4)) {
    assert.match(prompt,/critique by alpha/); assert.match(prompt,/critique by beta/);
  }
});
test('a default and its explicit model cannot vote twice, including local role fallback', async t => {
  const f = await fixture(t);
  for (const reviewers of ['claude+claude:sonnet','local+coder','gpt:--flag+claude','gpt:alpha+gpt:alpha']) {
    const events = await collect(f.chat,request('/debate '+reviewers+' do this'));
    assert.equal(events.at(-1).event,'error');
    assert.equal(events.length,1);
  }
  assert.equal(f.calls.length,0);
});
test('a rename, pin or archive made while Helios replies is kept', async t => {
  let f: any; const edit = async () => { const [n] = await f.vault.list('Chats'); await f.vault.write(n.path, { ...n.fm, title: 'Renamed', pinned: true }, n.body); };
  let during = false;
  f = await fixture(t, { claude: async function*() { yield { kind: 'text', text: 'Hi' }; if (during) await edit(); yield { kind: 'done' }; } });
  const id = (await collect(f.chat, request()))[0].data.chatId; during = true;
  await collect(f.chat, { ...request('Again'), chatId: id });
  const [n] = await f.vault.list('Chats'); assert.equal(n.fm.title, 'Renamed'); assert.equal(n.fm.pinned, true); assert.equal((n.fm.turns as any[]).length, 2);
  assert.equal((f.index.list('chats')[0] as any).title, 'Renamed');
  const g: any = f; during = true; await collect(g.chat, request('Brand new'));
  assert.ok((await g.vault.list('Chats')).every((x: any) => x.fm.title === 'Renamed' || x.fm.title === 'Safe local summary'));
});
test('a chat deleted while Helios replies stays deleted', async t => {
  let f: any;
  f = await fixture(t, { claude: async function*() { yield { kind: 'text', text: 'Hi' }; const [n] = await f.vault.list('Chats'); await f.vault.remove(n.path); f.index.remove('chats', n.fm.id); yield { kind: 'done' }; } });
  await collect(f.chat, request());
  assert.deepEqual(await f.vault.list('Chats'), []); assert.deepEqual(f.index.list('chats'), []);
});
test('a local reply that thinks gets room to answer, and one with no answer says so instead of saving nothing', async t => {
  const seen: any[] = [], f = await fixture(t, { local: async function*(_u: string, _m: any, _s: any, opts: any) { seen.push(opts); yield { kind: 'thinking', text: 'hmm' }; yield { kind: 'done', truncated: true }; } });
  const events = await collect(f.chat, { ...request(), choice: 'Local general' });
  assert.equal(seen[0].maxTokens, 8192);
  assert.equal(events.at(-1).event, 'error'); assert.match(events.at(-1).data.message, /ran out of room/);
});
test('a reply cut off by the length limit says so', async t => {
  const f = await fixture(t, { local: async function*() { yield { kind: 'text', text: 'Half an ans' }; yield { kind: 'done', truncated: true }; } });
  const events = await collect(f.chat, { ...request(), choice: 'Local general' });
  assert.equal(events.at(-1).event, 'done');
  assert.match((await f.vault.list('Chats'))[0].body, /Half an ans[\s\S]*Cut off at the length limit/);
});
