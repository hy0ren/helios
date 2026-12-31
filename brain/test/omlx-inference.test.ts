import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test, type TestContext } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { streamLocal } from '../src/local-llm.ts';
import { completion } from '../src/harness/backends/local.ts';
import { createChatService } from '../src/chat.ts';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { Caps } from '../src/caps.ts';
import { createWatchAsk } from '../src/watch-ask.ts';

async function listen(t: TestContext, handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return `http://127.0.0.1:${address.port}`;
}

const messages = [{ role: 'user' as const, content: 'Hello' }];
const endpoint = (baseUrl: string) => ({ runtime: 'omlx' as const, baseUrl, modelId: 'lab/deepseek', key: async () => 'test-key' });
const signal = () => AbortSignal.timeout(5_000);
const collect = async <T>(it: AsyncIterable<T>) => Array.fromAsync(it);
const chatChunk = (delta: object) => ({ choices: [{ delta }] });
const sse = (...events: object[]) => events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';

test('oMLX sends the exact ID and usage request without changing llama requests', async t => {
  const requests: { path?: string; headers: IncomingMessage['headers']; body: Record<string, unknown> }[] = [];
  const url = await listen(t, async (req, res) => {
    const body = JSON.parse((await Array.fromAsync(req)).join(''));
    requests.push({ path: req.url, headers: req.headers, body });
    res.end(sse(chatChunk({ reasoning_content: 'thinking' }), chatChunk({ content: 'hello' }), { choices: [], usage: { prompt_tokens: 31, completion_tokens: 5 } }));
  });
  const extra = { chat_template_kwargs: { enable_thinking: false } };
  assert.deepEqual(await collect(streamLocal(endpoint(url), messages, signal(), { extra })), [
    { kind: 'thinking', text: 'thinking' }, { kind: 'text', text: 'hello' }, { kind: 'done', usage: { input: 31, output: 5 } },
  ]);
  await collect(streamLocal(url, messages, signal(), { extra }));
  let usage = 0;
  await collect(completion(endpoint(url), messages, [], signal(), undefined, extra, n => { usage = n; }));
  assert.equal(usage, 31);
  await collect(completion(url, messages, [], signal(), undefined, extra));
  assert.ok(requests.every(r => r.path === '/v1/chat/completions'));
  for (const i of [0, 2]) {
    assert.equal(requests[i].body.model, 'lab/deepseek');
    assert.deepEqual(requests[i].body.stream_options, { include_usage: true });
    assert.equal(requests[i].headers.authorization, 'Bearer test-key');
    assert.equal(requests[i].headers['x-omlx-cache'], 'off');
  }
  assert.deepEqual(requests[1].body, { messages, stream: true, max_tokens: 2048, ...extra });
  assert.deepEqual(requests[3].body, { messages, stream: true, stream_options: { include_usage: true }, max_tokens: 4096, ...extra, tools: [] });
});

test('oMLX never sends requests to redirects or non-literal origins and aborts an open stream', async t => {
  let redirected = false;
  const target = await listen(t, (_req, res) => { redirected = true; res.end(); });
  const redirect = await listen(t, (_req, res) => { res.writeHead(307, { location: target }); res.end(); });
  await assert.rejects(collect(completion(endpoint(redirect), messages, [], signal())), /redirect/i);
  await assert.rejects(collect(completion(redirect, messages, [], signal())));
  await assert.rejects(collect(streamLocal(endpoint(redirect), messages, signal())), /redirect/i);
  await assert.rejects(collect(streamLocal(endpoint(target.replace('127.0.0.1', '127.1')), messages, signal())), /loopback/i);
  assert.equal(redirected, false);

  const closed = Promise.withResolvers<void>();
  const running = await listen(t, (_req, res) => {
    res.on('close', () => closed.resolve());
    res.write(`data: ${JSON.stringify(chatChunk({ content: 'started' }))}\n\n`);
  });
  const controller = new AbortController();
  const stream = streamLocal(endpoint(running), messages, controller.signal);
  assert.deepEqual((await stream.next()).value, { kind: 'text', text: 'started' });
  controller.abort();
  await assert.rejects(stream.next(), { name: 'AbortError' });
  await closed.promise;
});

test('oMLX uses a direct socket even when Node is configured to proxy HTTP', async t => {
  let proxyCalls = 0;
  const proxy = createServer((_req, res) => { proxyCalls++; res.writeHead(502).end(); });
  proxy.on('connect', (_req, socket) => { proxyCalls++; socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); });
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
  t.after(() => proxy.close());
  const addr = proxy.address(); assert.ok(addr && typeof addr === 'object');
  const proxyUrl = `http://127.0.0.1:${addr.port}`;
  const url = await listen(t, (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer fixture-key');
    if (req.url === '/v1/models') res.end(JSON.stringify({ data: [{ id: 'model' }] }));
    else res.end(sse(chatChunk({ content: 'direct' })));
  });
  const script = `import { discoverOmlx } from './brain/src/omlx.ts';
    import { streamLocal } from './brain/src/local-llm.ts';
    const baseUrl = process.argv[1], key = async () => 'fixture-key';
    const catalog = await discoverOmlx(baseUrl, key);
    const output = await Array.fromAsync(streamLocal({ runtime: 'omlx', baseUrl, modelId: catalog[0].id, key }, [], AbortSignal.timeout(2000)));
    console.log(output[0].text);`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script, url], { cwd: new URL('../../', import.meta.url), timeout: 5_000,
    env: { ...process.env, NODE_USE_ENV_PROXY: '1', HTTP_PROXY: proxyUrl, http_proxy: proxyUrl, NO_PROXY: '', no_proxy: '' } });
  assert.equal(stdout.trim(), 'direct');
  assert.equal(proxyCalls, 0);
});

test('a shareable web watch passes the model ID, while a private watch waits for llama.cpp', async t => {
  const seen: any[] = [];
  const url = await listen(t, async (req, res) => {
    seen.push(JSON.parse((await Array.fromAsync(req)).join('')));
    res.end(sse(chatChunk({ content: '{"changed":true,"summary":"Open","finding":"Open"}' })));
  });
  const ask = createWatchAsk({ cwd: '', caps: { capped: () => true, hit: () => {} }, agents: {} as never, runner: {} as never,
    models: { url: () => null, endpoint: (_role, _id, options) => options?.llamaOnly ? null : endpoint(url) } });
  const watch = { kind: 'page' as const, private: false, look: 'Check status', earlier: [] };
  assert.deepEqual(await ask(watch, signal()), { changed: true, summary: 'Open', finding: 'Open' });
  assert.equal(seen[0].model, 'lab/deepseek');
  assert.deepEqual(await ask({ ...watch, private: true, look: 'PRIVATE_WATCH' }, signal()), { wait: 'local' });
  assert.equal(seen.length, 1);
});

test('chat runs multiple oMLX tool steps and blocks invisible and private input before inference', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'omlx-chat-'));
  const vault = new Vault(join(dir, 'vault'));
  await vault.ensureLayout();
  const index = new Index(':memory:');
  const requests: any[] = [];
  const url = await listen(t, async (req, res) => {
    const body = JSON.parse((await Array.fromAsync(req)).join(''));
    requests.push(body);
    const steps = body.messages.filter((m: any) => m.role === 'tool').length;
    if (body.tools?.length && steps < 2) {
      res.end(sse(chatChunk({ reasoning_content: 'look in the notes' }), chatChunk({ tool_calls: [{ index: 0, id: `call-${steps}`, function: { name: 'search_notes', arguments: '{"query":"keyword"}' } }] }), { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } }));
    } else res.end(sse(chatChunk({ content: 'Finished' }), { choices: [], usage: { prompt_tokens: 15, completion_tokens: 3 } }));
  });
  let cloud = 0, searches = 0;
  const chat = createChatService({ vault, index, dataDir: dir, caps: new Caps(dir), internet: async () => true,
    models: { url: () => null, endpoint: (_role, _id, opt) => opt?.llamaOnly ? null : endpoint(url) },
    notes: async (query, options) => {
      if (query === 'keyword') { assert.equal(options.local, false); searches++; }
      return { private: 0, passages: [{ lib: 'Vault', t: 'Public', ref: 'Projects/public.md', s: 'Public details', sensitivity: 'cloud' }] };
    },
    claude: async function* () { cloud++; yield { kind: 'done' }; },
  });
  t.after(async () => { await chat.close(); await rm(dir, { recursive: true, force: true }); });
  const ask = (extra = {}) => collect(chat.stream({ text: 'Look it up', choice: 'Local general', effort: 'Low', context: [], ...extra }, signal()));
  const events = await ask({ thinking: true });
  assert.equal(events.at(-1)?.event, 'done');
  assert.deepEqual(events.at(-1)?.data.usage, { input: 35, output: 7 });
  assert.equal(searches, 2);
  assert.ok(events.some(e => e.event === 'thinking'));
  assert.equal(requests[1].messages.at(-2).reasoning_content, 'look in the notes');
  assert.equal(requests[1].messages.at(-1).tool_call_id, 'call-0');
  assert.equal(requests[2].messages.at(-1).tool_call_id, 'call-1');
  assert.ok(requests.every(body => body.model === 'lab/deepseek'));
  assert.equal(requests[0].chat_template_kwargs.enable_thinking, true);
  const sent = requests.length;
  assert.match(String((await ask({ invisible: true })).at(-1)?.data.message), /Invisible.*oMLX/);
  await vault.write('People/private.md', { id: 'private', type: 'note', sensitivity: 'local', source: { kind: 'user', ref: 'test' } }, 'PRIVATE_NOTE');
  for (const extra of [{ choice: 'Claude', context: ['People/private.md'] }, { choice: 'Free', inlineContext: [{ text: 'RAW_GMAIL', section: 'Email' }] }]) {
    assert.match(String((await ask(extra)).at(-1)?.data.message), /needs a running llama\.cpp/);
  }
  assert.equal(requests.length, sent);
  assert.equal(cloud, 0);
});

test('chat reports why oMLX refused a reply instead of a generic interruption', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'omlx-refused-'));
  const vault = new Vault(join(dir, 'vault'));
  await vault.ensureLayout();
  let status = 401;
  const url = await listen(t, (_req, res) => { res.writeHead(status).end('UPSTREAM_DETAIL test-key'); });
  const chat = createChatService({ vault, index: new Index(':memory:'), dataDir: dir, caps: new Caps(dir), internet: async () => true,
    models: { url: () => null, endpoint: (_role, _id, opt) => opt?.llamaOnly ? null : endpoint(url) } });
  t.after(async () => { await chat.close(); await rm(dir, { recursive: true, force: true }); });
  for (const [code, reason] of [[401, /rejected the API key/], [302, /redirects are blocked/], [503, /returned HTTP 503/]] as const) {
    status = code;
    const events = await collect(chat.stream({ text: 'Hello', choice: 'Local general', effort: 'Low', context: [] }, signal()));
    assert.equal(events.at(-1)?.event, 'error');
    assert.match(String(events.at(-1)?.data.message), reason);
    assert.doesNotMatch(JSON.stringify(events), /UPSTREAM_DETAIL|test-key/);
  }
});
