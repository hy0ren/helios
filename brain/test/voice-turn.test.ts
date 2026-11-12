import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceTurn } from '../src/voice/turn.ts';
const input = { choice: 'Auto' as const, effort: 'High' as const, context: ['People/private.md'] };
test('voice streams audio before generation finishes and retains routing inputs', async () => {
  let release!: () => void; const waiting = new Promise<void>(r => release = r); let called: any;
  const voice = createVoiceTurn({ speech: { stt: async () => 'Hello', tts: async t => Buffer.from(t) }, chat: { async *stream(req: any) { called = req; yield { event: 'text', data: { t: 'First. ' } }; await waiting; yield { event: 'text', data: { t: 'Second.' } }; yield { event: 'done', data: {} }; } } as any });
  const events = [];
  for await (const e of voice.stream(Buffer.from('audio'), 'audio/wav', input, new AbortController().signal)) { events.push(e); if(e.event === 'audio') release(); }
  assert.deepEqual(called, { ...input, text: 'Hello', via: 'voice' });
  assert.deepEqual(events.filter(e => e.event === 'audio').map(e => e.data.seq), [0, 1]);
  assert.equal(events.at(-1)?.event, 'done');
});
test('recognition failure and empty speech never call chat', async () => {
  for (const fail of [true, false]) {
    const voice = createVoiceTurn({ speech: { stt: async () => { if(fail) throw Error('secret'); return ''; }, tts: async () => Buffer.alloc(0) }, chat: { stream() { throw Error('unexpected chat'); } } as any });
    const events = await Array.fromAsync(voice.stream(Buffer.alloc(0), 'audio/wav', input, new AbortController().signal));
    assert.deepEqual(events, fail ? [{ event: 'error', data: { message: 'Speech recognition is offline' } }] : [{ event: 'heard', data: { text: '' } }, { event: 'done', data: {} }]);
  }
});

test('a chat stream that ends before done reports the interruption without speaking a trailing fragment', async () => {
  const spoken: string[] = [];
  const voice = createVoiceTurn({
    chat: { async *stream() { yield { event: 'text', data: { t: 'An unfinished reply' } }; } },
    speech: { stt: async () => 'Hello', tts: async text => { spoken.push(text); return Buffer.from(text); } },
  });
  const events = await Array.fromAsync(voice.stream(Buffer.from('audio'), 'audio/wav', input, new AbortController().signal));
  assert.deepEqual(events.map(e => e.event), ['heard', 'text', 'error']);
  assert.deepEqual(spoken, []);
});

test('typed and voice share private routing and voice provenance survives persistence', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { Vault } = await import('../src/vault.ts'); const { Index } = await import('../src/index-db.ts'); const { Caps } = await import('../src/caps.ts'); const { createChatService } = await import('../src/chat.ts');
  const dir = await mkdtemp(join(tmpdir(), 'voice-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout(); const index = new Index(':memory:');
  await vault.write('People/private.md', { id: 'private', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'test' } }, 'SECRET');
  let clouds = 0;
  const chat = createChatService({ dataDir: dir, vault, index, caps: new Caps(dir), models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true, claude: async function*() { clouds++; yield { kind: 'done' }; }, local: async function*() { yield { kind: 'text', text: 'Local answer.' }; yield { kind: 'done' }; } });
  const typed = await Array.fromAsync(chat.stream({ ...input, text: 'Hello' }, new AbortController().signal));
  const voice = createVoiceTurn({ chat, speech: { stt: async () => 'Hello', tts: async () => Buffer.from('wav') } });
  const spoken = await Array.fromAsync(voice.stream(Buffer.from('a'), 'audio/wav', input, new AbortController().signal));
  assert.equal(spoken.find(e => e.event === 'meta')?.data.target, typed.find(e => e.event === 'meta')?.data.target); assert.equal(clouds, 0);
  const saved = (await vault.list('Chats')).filter(n => (n.fm.turns as any[]).some(t => t.via === 'voice'));
  assert.equal(saved.length, 1);
  assert.match(saved[0].body, /### Daniel · [^\n]* · voice\n\nHello/);
  const { chatRecord } = await import('../src/collections.ts'); assert.match((chatRecord(saved[0]) as any).sub, /local-general$/);
});

test('Force local on a voice turn routes to the local target, same as typed', async t => {
  const { mkdtemp, rm, mkdir, writeFile } = await import('node:fs/promises'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { Vault } = await import('../src/vault.ts'); const { Index } = await import('../src/index-db.ts'); const { Caps } = await import('../src/caps.ts'); const { createChatService } = await import('../src/chat.ts');
  const { EventLog } = await import('../src/log.ts'); const { createPolicy } = await import('../src/policy.ts'); const { startServer } = await import('../src/server.ts'); const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const dir = await mkdtemp(join(tmpdir(), 'voice-local-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout(); const index = new Index(':memory:'); const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
  let clouds = 0;
  const chat = createChatService({ dataDir: dir, vault, index, caps: new Caps(dir), models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true, claude: async function*() { clouds++; yield { kind: 'text', text: 'Cloud.' }; yield { kind: 'done' }; }, local: async function*() { yield { kind: 'text', text: 'Local.' }; yield { kind: 'done' }; } });
  const voice = createVoiceTurn({ chat, speech: { stt: async () => 'Hello', tts: async () => Buffer.from('wav') } });
  const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, log: new EventLog(vault), index, policy: createPolicy(new EventLog(vault)), appDir, chat, voice, probe: async () => true }); t.after(() => server.close());
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`); await client.register(new Authenticator());
  const target = (body: string) => JSON.parse(/event: meta\ndata: (.*)\n/.exec(body)![1]).target;
  const typed = await client.post('/api/chat', { text: 'Hello', choice: 'Auto', effort: 'Medium', context: [], forceLocal: true });
  const spoken = await client.req('POST', '/api/voice/turn?forceLocal=true', undefined, { 'content-type': 'audio/wav' });
  assert.equal(spoken.status, 200); assert.equal(target(spoken.body), target(typed.body)); assert.match(target(spoken.body), /^local/); assert.equal(clouds, 0);
  assert.equal(target((await client.req('POST', '/api/voice/turn', undefined, { 'content-type': 'audio/wav' })).body), 'claude');
  assert.equal((await client.req('POST', '/api/voice/turn?forceLocal=maybe', undefined, { 'content-type': 'audio/wav' })).status, 400);

  const form = new FormData();
  form.append('audio', new Blob([Buffer.from('synthetic audio')], { type: 'audio/webm' }), 'voice.webm');
  form.append('inlineContext', JSON.stringify([{ section: 'command/overview', text: 'private attachment' }]));
  const headers = { origin: client.origin, cookie: client.cookie, 'X-Helios-Session': client.session };
  const attached = await fetch(`http://${client.host}/api/voice/turn`, { method: 'POST', headers, body: form });
  assert.equal(attached.status, 200);
  assert.match(target(await attached.text()), /^local/);
  assert.equal(clouds, 1, 'the inline attachment must use the same private routing as a typed turn');
  form.append('inlineContext', '[]');
  const duplicate = await fetch(`http://${client.host}/api/voice/turn`, { method: 'POST', headers, body: form });
  assert.equal(duplicate.status, 400);

});

test('abort propagates to pending synthesis and stops output; TTS errors terminate without done', async () => {
  for (const cancel of [true, false]) {
    const controller = new AbortController(); let aborted = false;
    const voice = createVoiceTurn({ chat: { async *stream() { yield { event: 'text', data: { t: 'First. Second. Third. ' } }; yield { event: 'done', data: {} }; } } as any, speech: { stt: async () => 'Hello', tts: async (_t, opts) => {
      if (!cancel) throw Error('private backend error');
      return new Promise((_resolve, reject) => { opts!.signal!.addEventListener('abort', () => { aborted = true; reject(Error('aborted')); }, { once: true }); queueMicrotask(() => controller.abort()); });
    } } });
    const events = await Array.fromAsync(voice.stream(Buffer.from('a'), 'audio/wav', input, controller.signal));
    assert.equal(events.some(e => e.event === 'done'), false);
    if (cancel) assert.equal(aborted, true); else assert.equal(events.at(-1)?.event, 'error');
  }
});

test('voice endpoints keep session and Origin guards and validate context and settings', async t => {
  const { mkdtemp, rm, mkdir, writeFile } = await import('node:fs/promises'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { Vault } = await import('../src/vault.ts'); const { Index } = await import('../src/index-db.ts'); const { EventLog } = await import('../src/log.ts'); const { createPolicy } = await import('../src/policy.ts'); const { createSpeech } = await import('../src/voice/speech.ts');
  const { startServer } = await import('../src/server.ts'); const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const dir = await mkdtemp(join(tmpdir(), 'voice-http-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout(); const log = new EventLog(vault); const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
  const speech = createSpeech({ vault }); let received: any;
  const voice = { close() {}, async *stream(_audio: Buffer, _mime: string, req: any) { received = req; yield { event: 'heard', data: { text: '' } }; yield { event: 'done', data: {} }; } };
  const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, log, index: new Index(':memory:'), policy: createPolicy(log), appDir, speech, voice: voice as any, probe: async () => true }); t.after(() => server.close());
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`);
  assert.equal((await client.req('POST', '/api/voice/turn', undefined, { 'content-type': 'audio/wav' })).status, 401);
  assert.equal((await client.get('/api/voice/settings')).status, 401);
  await client.register(new Authenticator());
  assert.equal((await client.req('POST', '/api/voice/turn', undefined, { 'content-type': 'audio/wav', origin: 'https://evil.example' })).status, 403);
  assert.equal((await client.post('/api/voice/settings', { speed: 1 }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await client.get('/api/voice/settings', { 'x-helios-session': '' })).status, 401);
  assert.equal((await client.post('/api/voice/settings', { speed: 9 })).status, 400);
  assert.equal((await client.post('/api/voice/settings', { speed: 1.2 })).body.speed, 1.2);
  const bad = '/api/voice/turn?context=' + encodeURIComponent(JSON.stringify(['../secret.md']));
  assert.equal((await client.req('POST', bad, undefined, { 'content-type': 'audio/wav' })).status, 400);
  const good = '/api/voice/turn?choice=Codex&effort=High&context=' + encodeURIComponent(JSON.stringify(['People/private.md']));
  const response = await client.req('POST', good, undefined, { 'content-type': 'audio/wav' });
  assert.equal(response.status, 200); assert.match(response.body, /event: heard/); assert.deepEqual(received.context, ['People/private.md']); assert.equal(received.choice, 'Codex'); assert.equal(received.effort, 'High');
});

test('long prose stays within the speech service text limit without losing text', async () => {
  const prose = ('word '.repeat(1620)).trim() + '.';
  for (const trailing of ['', ' ']) {
  const spoken: string[] = [];
  const voice = createVoiceTurn({ chat: { async *stream() { yield { event: 'text', data: { t: prose + trailing } }; yield { event: 'done', data: {} }; } } as any,
    speech: { stt: async () => 'Hello', tts: async text => { assert.ok(text.length <= 8000); spoken.push(text); return Buffer.from('wav'); } } });
  const events = await Array.fromAsync(voice.stream(Buffer.from('a'), 'audio/wav', input, new AbortController().signal));
  assert.equal(events.at(-1)?.event, 'done');
  assert.equal(spoken.join(' '), prose);
  }
});

const BODY = 'Good morning, Daniel. Read [the story](https://news.example/a) today.\n\nSee https://secret.example/x for more.\n\n```\nconst x = 1;\n```\n\nLights out by 11.\n';
const SPOKEN = ['Good morning, Daniel.', 'Read the story today.', 'See for more.', 'I put the code in the chat.', 'Lights out by 11.'];

test('reading a briefing note speaks its body only, in order, through the Vault, without a chat turn', async t => {
  const { mkdtemp, rm, mkdir, writeFile } = await import('node:fs/promises'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { Vault } = await import('../src/vault.ts'); const { Index } = await import('../src/index-db.ts'); const { EventLog } = await import('../src/log.ts'); const { createPolicy } = await import('../src/policy.ts'); const { createSpeech } = await import('../src/voice/speech.ts');
  const { startServer } = await import('../src/server.ts'); const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const dir = await mkdtemp(join(tmpdir(), 'voice-read-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout(); const log = new EventLog(vault); const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
  await vault.write('Briefings/Daily/2026-11-04.md', { id: 'briefing-2026-11-04', type: 'briefing', sensitivity: 'local', source: { kind: 'service', ref: 'herald' }, date: '2026-11-04', headline: 'FM-HEADLINE' }, BODY);
  await writeFile(join(dir, 'outside.md'), '---\nid: x\n---\nOUTSIDE');
  const spoken: string[] = [];
  const voice = createVoiceTurn({ chat: { stream() { throw Error('unexpected chat'); } } as any, speech: { stt: async () => '', tts: async text => { spoken.push(text); return Buffer.from(text); } } });
  const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, log, index: new Index(':memory:'), policy: createPolicy(log), appDir, speech: createSpeech({ vault }), voice, probe: async () => true }); t.after(() => server.close());
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`);
  const noteId = 'Briefings/Daily/2026-11-04.md';
  assert.equal((await client.post('/api/voice/read', { noteId })).status, 401);
  await client.register(new Authenticator());
  assert.equal((await client.post('/api/voice/read', { noteId }, { origin: 'https://evil.example' })).status, 403);
  for (const bad of ['../outside.md', join(dir, 'outside.md'), '/etc/hosts', 42, '']) assert.equal((await client.post('/api/voice/read', { noteId: bad })).status, 400, String(bad));
  assert.equal((await client.post('/api/voice/read', { noteId: 'Briefings/Daily/1999-01-01.md' })).status, 404);
  const response = await client.post('/api/voice/read', { noteId });
  assert.equal(response.status, 200);
  const events = [...String(response.body).matchAll(/event: (\w+)\ndata: (.*)\n\n/g)].map(m => ({ event: m[1], data: JSON.parse(m[2]) }));
  assert.deepEqual(events.map(e => e.event), [...SPOKEN.map(() => 'audio'), 'done']);
  assert.deepEqual(events.filter(e => e.event === 'audio').map(e => Buffer.from(e.data.b64, 'base64').toString()), SPOKEN);
  assert.deepEqual(spoken, SPOKEN);
  assert.equal(spoken.some(s => /FM-HEADLINE|herald|example/.test(s)), false);
  assert.equal((await vault.list('Chats')).length, 0);
});

test('"Helios, brief me" reads today\'s briefing instead of a chat turn', async () => {
  for (const [body, expected] of [[BODY, SPOKEN], [null, ['Herald hasn’t written today’s briefing yet.']]] as const) {
    const spoken: string[] = [];
    const voice = createVoiceTurn({ briefing: async () => body, chat: { stream() { throw Error('unexpected chat'); } } as any, speech: { stt: async () => 'Helios, brief me.', tts: async text => { spoken.push(text); return Buffer.from('wav'); } } });
    const events = await Array.fromAsync(voice.stream(Buffer.from('a'), 'audio/wav', input, new AbortController().signal));
    assert.deepEqual(events.map(e => e.event), ['heard', ...expected.map(() => 'audio'), 'done']);
    assert.deepEqual(spoken, expected);
  }
});
