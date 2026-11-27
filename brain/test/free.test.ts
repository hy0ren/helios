import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFree, FREE_NONE, FREE_PROVIDERS, routedVia, type FreeEndpoint } from '../src/free.ts';
import { completion } from '../src/harness/backends/local.ts';
import { streamLocal } from '../src/local-llm.ts';

const secrets = (keys: Record<string, string>) => ({ get: async (k: string) => keys[k] ?? null });
const all = Object.fromEntries(FREE_PROVIDERS.map(p => [p.account, 'k-' + p.name]));
async function drain<T, R>(g: AsyncGenerator<T, R>) { const out: T[] = []; let r = await g.next(); while (!r.done) { out.push(r.value); r = await g.next(); } return { out, ret: r.value }; }
async function* say(...xs: string[]): AsyncGenerator<string, string[]> { for (const x of xs) yield x; return []; }

test('skips providers without a key', async () => {
  const seen: FreeEndpoint[] = [], picked: string[] = [];
  const free = createFree({ secrets: secrets({ 'AXFORGE_API_KEY': 'sk' }) });
  await drain(free.stream(e => { seen.push(e); return say('x'); }, n => { picked.push(n); }));
  assert.equal(seen.length, 1); assert.equal(seen[0].name, 'AxForge'); assert.equal(seen[0].key, 'sk'); assert.deepEqual(picked, ['AxForge']);
});

test('FreeLLMAPI comes first, app then Docker, on one key and only on loopback', async () => {
  const seen: FreeEndpoint[] = [];
  const free = createFree({ secrets: secrets({ 'FREELLMAPI_API_KEY': 'u', 'GROQ_API_KEY': 'g' }) });
  await assert.rejects(drain(free.stream(e => { seen.push(e); return (async function* () { throw new TypeError('fetch failed'); })(); })), { message: FREE_NONE });
  assert.deepEqual(seen.map(e => [e.name, e.base, e.model]), [['FreeLLMAPI', 'http://127.0.0.1:31415/v1', 'auto'], ['FreeLLMAPI (Docker)', 'http://127.0.0.1:3001/v1', 'auto'], ['Groq', 'https://api.groq.com/openai/v1', 'openai/gpt-oss-120b']]);
  assert.ok(FREE_PROVIDERS.every(p => p.base.startsWith('https://') || p.base.startsWith('http://127.0.0.1:')));
});

test('rotates past a failing provider', async () => {
  let n = 0; const picked: string[] = [];
  const free = createFree({ secrets: secrets(all) });
  const r = await drain(free.stream(async function* () { if (n++ === 0) throw Object.assign(new Error('x'), { status: 429 }); yield 'hi'; return []; }, p => { picked.push(p); }));
  assert.deepEqual(r.out, ['hi']); assert.deepEqual(r.ret, []); assert.deepEqual(picked, [FREE_PROVIDERS[1].name]);
});

test('limited provider is skipped until Retry-After', async () => {
  let t = 1000, first = 0; const names: string[] = [];
  const free = createFree({ secrets: secrets({ 'GROQ_API_KEY': 'g' }), now: () => t });
  const attempt = (e: FreeEndpoint) => { names.push(e.name); return (async function* () { if (first++ === 0) throw Object.assign(new Error('x'), { status: 429, retryAfter: '120' }); yield 'ok'; return []; })(); };
  await assert.rejects(drain(free.stream(attempt)), { message: FREE_NONE });
  t += 60_000; await assert.rejects(drain(free.stream(attempt)), { message: FREE_NONE });
  assert.equal(names.length, 1);
  t += 61_000; assert.deepEqual((await drain(free.stream(attempt))).out, ['ok']); assert.equal(names.length, 2);
});

test('a prompt too large for one provider skips it for that request only', async () => {
  const names: string[] = [];
  const free = createFree({ secrets: secrets({ 'GROQ_API_KEY': 'g', 'OPENROUTER_API_KEY': 'o' }) });
  const attempt = (big: boolean) => (e: FreeEndpoint) => { names.push(e.name); return (async function* () { if (big && e.name === 'Groq') throw Object.assign(new Error('x'), { status: 413 }); yield e.name; return []; })(); };
  assert.deepEqual((await drain(free.stream(attempt(true)))).out, ['OpenRouter']);
  assert.deepEqual((await drain(free.stream(attempt(false)))).out, ['Groq']);
  assert.deepEqual(names, ['Groq', 'OpenRouter', 'Groq']);
});

test('mid-stream failure does not rotate', async () => {
  let calls = 0; const free = createFree({ secrets: secrets(all) }); const got: string[] = [];
  const g = free.stream(async function* () { calls++; yield 'a'; throw new Error('boom'); });
  await assert.rejects((async () => { for await (const x of g) got.push(x as string); })(), { message: 'boom' });
  assert.deepEqual(got, ['a']); assert.equal(calls, 1);
});

test('abort does not mark limited', async () => {
  const free = createFree({ secrets: secrets({ 'GROQ_API_KEY': 'g' }) }); let calls = 0;
  const abort = new DOMException('', 'AbortError');
  await assert.rejects(drain(free.stream(async function* () { calls++; throw abort; })), e => e === abort);
  assert.deepEqual((await drain(free.stream(() => { calls++; return say('ok'); }))).out, ['ok']); assert.equal(calls, 2);
});

test('no keys gives FREE_NONE', async () => {
  await assert.rejects(drain(createFree({ secrets: secrets({}) }).stream(() => say('x'))), { message: FREE_NONE });
});

test('keyed completion sends bearer and model', async () => {
  const real = globalThis.fetch; let seen: { url: string; init: RequestInit } | undefined;
  globalThis.fetch = (async (url: string | URL, init: RequestInit) => { seen = { url: String(url), init }; return new Response('', { status: 429, headers: { 'retry-after': '7' } }); }) as typeof fetch;
  try {
    const err = await drain(completion('https://x.test/v1/', [], [], new AbortController().signal, { model: 'm', key: 'sk-test-SECRET' })).catch(e => e);
    assert.equal(seen!.url, 'https://x.test/v1/chat/completions');
    assert.equal((seen!.init.headers as Record<string, string>).authorization, 'Bearer sk-test-SECRET');
    assert.equal(JSON.parse(seen!.init.body as string).model, 'm'); assert.equal(seen!.init.redirect, 'error');
    assert.equal(err.status, 429); assert.equal(err.retryAfter, '7'); assert.ok(!JSON.stringify({ m: err.message, s: String(err) }).includes('sk-test-SECRET'));
    assert.ok(!('reasoning_effort' in JSON.parse(seen!.init.body as string)));
    await drain(completion('https://x.test/v1/', [], [], new AbortController().signal, { model: 'm', key: 'sk-test-SECRET' }, { reasoning_effort: 'low' })).catch(() => {});
    assert.equal(JSON.parse(seen!.init.body as string).reasoning_effort, 'low');
  } finally { globalThis.fetch = real; }
});

test('keyed streamLocal sends bearer and model', async () => {
  const real = globalThis.fetch; let seen: { url: string; init: RequestInit } | undefined;
  globalThis.fetch = (async (url: string | URL, init: RequestInit) => { seen = { url: String(url), init }; return new Response('', { status: 429, headers: { 'retry-after': '7' } }); }) as typeof fetch;
  try {
    const err = await drain(streamLocal('https://x.test/v1/', [], new AbortController().signal, { auth: { model: 'm', key: 'sk-test-SECRET' } }) as AsyncGenerator<unknown, unknown>).catch(e => e);
    assert.equal(seen!.url, 'https://x.test/v1/chat/completions');
    assert.equal((seen!.init.headers as Record<string, string>).authorization, 'Bearer sk-test-SECRET');
    assert.equal(JSON.parse(seen!.init.body as string).model, 'm'); assert.equal(seen!.init.redirect, 'error');
    assert.equal(err.status, 429); assert.equal(err.retryAfter, '7'); assert.ok(!JSON.stringify({ m: err.message, s: String(err) }).includes('sk-test-SECRET'));
    assert.ok(!('reasoning_effort' in JSON.parse(seen!.init.body as string)));
    await drain(streamLocal('https://x.test/v1/', [], new AbortController().signal, { auth: { model: 'm', key: 'sk-test-SECRET' }, extra: { reasoning_effort: 'low' } }) as AsyncGenerator<unknown, unknown>).catch(() => {});
    assert.equal(JSON.parse(seen!.init.body as string).reasoning_effort, 'low');
  } finally { globalThis.fetch = real; }
});

test('streamLocal skips empty text, so a role-only first chunk is not a start', async () => {
  const real = globalThis.fetch;
  const body = ['{"choices":[{"delta":{"role":"assistant","content":""}}]}', '{"choices":[{"delta":{"content":"hi"}}]}', '[DONE]'].map(d => `data: ${d}\n\n`).join('');
  globalThis.fetch = (async () => new Response(body, { status: 200 })) as typeof fetch;
  try { assert.deepEqual((await drain(streamLocal('http://127.0.0.1:1', [], new AbortController().signal) as AsyncGenerator<unknown, unknown>)).out, [{ kind: 'text', text: 'hi' }, { kind: 'done' }]); }
  finally { globalThis.fetch = real; }
});

test('keyed streamers report the routed model; anything but a plain model id is dropped', async () => {
  const real = globalThis.fetch, body = 'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n';
  let header = 'ovh/gpt-oss-120b';
  globalThis.fetch = (async () => new Response(body, { status: 200, headers: { 'x-routed-via': header } })) as typeof fetch;
  try {
    const heard: string[] = [], auth = { model: 'auto', key: 'k', via: (v: string) => { heard.push(v); } };
    await drain(streamLocal('http://127.0.0.1:1/v1', [], new AbortController().signal, { auth }) as AsyncGenerator<unknown, unknown>);
    header = 'kilo/nvidia/nemotron-3-ultra-550b-a55b:free';
    await drain(completion('http://127.0.0.1:1/v1', [], [], new AbortController().signal, auth));
    assert.deepEqual(heard, ['ovh/gpt-oss-120b', 'kilo/nvidia/nemotron-3-ultra-550b-a55b:free']);
  } finally { globalThis.fetch = real; }
  for (const bad of ['<b>x</b>', 'a b', 'x'.repeat(101), '']) assert.equal(routedVia(new Headers(bad ? { 'x-routed-via': bad } : {})), '');
});

test('a provider with no first token in time is skipped for ten minutes and the next one answers', async () => {
  let t = 0; const free = createFree({ secrets: secrets({ 'GROQ_API_KEY': 'g', 'AXFORGE_API_KEY': 'a' }), firstTokenMs: 20, now: () => t }); const got: string[] = []; let stuck = 0;
  const attempt = (e: FreeEndpoint) => (async function* () {
    if (e.name === 'Groq') { stuck++; await new Promise((_, no) => e.signal.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' })))); }
    yield e.name; return [] as string[];
  })();
  assert.deepEqual((await drain(free.stream(attempt, n => { got.push(n); }))).out, ['AxForge']);
  await drain(free.stream(attempt)); assert.equal(stuck, 1); assert.deepEqual(got, ['AxForge']);
  t += 5 * 60_000; await drain(free.stream(attempt)); assert.equal(stuck, 1);
  t += 6 * 60_000; await drain(free.stream(attempt)); assert.equal(stuck, 2);
});
