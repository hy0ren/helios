// Task 14: Daniel chooses the exact model for Claude, Codex and each local role; effort is passed through, never a model swap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { ModelManager } from '../src/models.ts';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { Caps } from '../src/caps.ts';
import { createChatService, validateChatRequest } from '../src/chat.ts';
import { runClaude } from '../src/cli/claude.ts';
import { runCodex } from '../src/cli/codex.ts';
import { createHarness } from '../src/harness/session.ts';
import { createDispatcher } from '../src/harness/dispatch.ts';
import { createBackendFactory } from '../src/harness/backends/index.ts';

const port = async () => {
  const s = createServer(); await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  const p = (s.address() as { port: number }).port; await new Promise<void>(r => s.close(() => r())); return p;
};
async function registry(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'choices-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const m = async (id: string, role: string) => ({ id, name: id, role, repo: 'owner/model', file: `${id}.gguf`, sizeGB: 1, ctx: 1024, port: await port(), offlineDefaultFor: [] });
  const models = [await m('general-a', 'general'), await m('general-b', 'general'), await m('coder-a', 'coder')];
  await vault.write('System/Models.md', { id: 'models', type: 'models', source: { kind: 'user', ref: 'test' }, sensitivity: 'local', models }, '# Local models\n');
  await mkdir(join(dir, 'weights/owner/model'), { recursive: true });
  for (const x of models) await writeFile(join(dir, 'weights/owner/model', x.file), 'fake');
  const binary = join(dir, 'llama-server');
  await writeFile(binary, `#!${process.execPath}\nimport { createServer } from 'node:http';\nconst args = process.argv.slice(2);\ncreateServer((req,res) => res.writeHead(req.url === '/health' ? 200 : 404).end()).listen(Number(args[args.indexOf('--port')+1]), '127.0.0.1');\n`, { mode: 0o700 });
  const manager = await ModelManager.create(vault, new EventLog(vault), { modelsDir: join(dir, 'weights'), executable: binary, freeMemory: () => 10e9, timeoutMs: 5000 });
  t.after(() => manager.close());
  return { dir, vault, manager, models };
}

test('choices default, save beside the registry, and refuse bad names, wrong roles and unknown keys', async t => {
  const { vault, manager, models } = await registry(t);
  assert.deepEqual(await manager.choices(), { claude: 'sonnet', codex: '', antigravity: '', general: 'local-general', coder: 'local-coder' });
  assert.deepEqual(await manager.choose({ claude: 'opus', codex: 'gpt-5.5-codex', antigravity: 'fixture-model', general: 'general-b' }),
    { claude: 'opus', codex: 'gpt-5.5-codex', antigravity: 'fixture-model', general: 'general-b', coder: 'local-coder' });
  const fm = (await vault.read('System/Models.md')).fm as any;
  assert.equal(fm.choices.claude, 'opus'); assert.equal(fm.choices.antigravity, 'fixture-model');
  assert.deepEqual(fm.models, models); assert.deepEqual(fm.codexUsed, ['gpt-5.5-codex']);
  for (const bad of [{ general: 'coder-a' }, { coder: 'nope' }, { claude: 'bad name' }, { codex: '-oops' }, { claude: 'x'.repeat(81) }, { other: 'x' }])
    assert.equal(await manager.choose(bad as never), 'invalid', JSON.stringify(bad));
  assert.equal((await manager.choices()).claude, 'opus');
});

test('url(role) serves the chosen local model when it is loaded, and choosing an unloaded one loads it', async t => {
  const { manager, models } = await registry(t);
  await manager.load('general-a');
  assert.equal(manager.url('general'), `http://127.0.0.1:${models[0].port}`);
  await manager.choose({ general: 'general-b' });
  for (let i = 0; i < 200 && !manager.status().find(m => m.id === 'general-b')!.loaded; i++) await new Promise(r => setTimeout(r, 25));
  assert.equal(manager.url('general'), `http://127.0.0.1:${models[1].port}`);
});

test('Claude gets --effort and Codex gets -m and the reasoning effort', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cli-args-')); t.after(() => rm(dir, { recursive: true, force: true }));
  for (const name of ['claude', 'codex']) await writeFile(join(dir, name), `#!/bin/sh\nprintf '%s\\n' "$@" > ${JSON.stringify(join(dir, name + '.args'))}\n`, { mode: 0o700 });
  const prev = process.env.PATH; process.env.PATH = `${dir}:${prev}`; t.after(() => { process.env.PATH = prev; });
  await Array.fromAsync(runClaude({ prompt: 'x', cwd: dir, signal: new AbortController().signal, model: 'opus', effort: 'high' }));
  await Array.fromAsync(runCodex({ prompt: 'x', cwd: dir, signal: new AbortController().signal, model: 'gpt-5.5-codex', effort: 'low' }));
  const claude = (await readFile(join(dir, 'claude.args'), 'utf8')).split('\n'), codex = (await readFile(join(dir, 'codex.args'), 'utf8')).split('\n');
  assert.ok(claude.includes('--model=opus') && claude.includes('--effort=high'));
  assert.equal(codex[codex.indexOf('-m') + 1], 'gpt-5.5-codex'); assert.ok(codex.includes('model_reasoning_effort="low"'));
});

test('chat uses the saved Claude model whatever the effort, and passes the effort through', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-choice-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const calls: any[] = [];
  const claude = async function*(opts: any) { calls.push(opts); yield { kind: 'text', text: 'ok' } as const; yield { kind: 'done' } as const; };
  const chat = createChatService({ dataDir: dir, vault, index: new Index(':memory:'), caps: new Caps(dir), internet: async () => true, claude,
    local: async function*() { yield { kind: 'text', text: 't' } as const; yield { kind: 'done' } as const; },
    models: { url: () => 'http://127.0.0.1:1', choices: async () => ({ claude: 'haiku', codex: '', general: 'local-general', coder: 'local-coder' }) } } as never);
  for await (const _ of chat.stream({ text: 'hi', choice: 'Claude', effort: 'High', context: [] } as never, new AbortController().signal)) {}
  assert.equal(calls[0].model, 'haiku'); assert.equal(calls[0].effort, 'high');
});

test('chat model overrides are validated, request-scoped, and use the selected model capabilities', async t => {
  const base = { text: 'hi', choice: 'Claude', effort: 'High', context: [] };
  for (const model of ['', '-flag', 'bad name', 3]) assert.throws(() => validateChatRequest({ ...base, model }));
  for (const choice of ['Auto', 'Free', 'Local general', 'Local coder']) assert.throws(() => validateChatRequest({ ...base, choice, model: 'opus' }));
  const dir = await mkdtemp(join(tmpdir(), 'chat-override-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const calls: any[] = [], caps: string[] = [], localModels: string[] = [];
  const run = async function*(opts: any) { calls.push(opts); yield { kind: 'text', text: 'ok' } as const; yield { kind: 'done' } as const; };
  const choices = { claude: 'sonnet', codex: 'saved-codex', antigravity: 'saved-gemini', general: 'local-general', coder: 'local-coder' };
  const capability = async (model: string) => { caps.push(model); return { levels: ['low'], fast: null, ultra: false }; };
  const chat = createChatService({ dataDir: dir, vault, index: new Index(':memory:'), caps: new Caps(dir), internet: async () => true,
    claude: run, codex: run, capabilities: { claude: capability, codex: capability }, geminiKey: async () => 'test',
    local: async function*(_url: any, _messages: any, _signal: any, opts: any) { if (opts?.auth) localModels.push(opts.auth.model); yield { kind: 'text', text: 'ok' } as const; yield { kind: 'done' } as const; },
    models: { url: () => 'http://127.0.0.1:1', choices: async () => choices } } as never);
  for (const request of [{ ...base, model: 'opus' }, { ...base }, { ...base, choice: 'Codex', model: 'custom-codex' }, { ...base, choice: 'Antigravity', model: 'custom-gemini' }, { ...base, model: 'opus', forceLocal: true }])
    await Array.fromAsync(chat.stream(request as never, new AbortController().signal));
  assert.deepEqual(calls.map(c => c.model), ['opus', 'sonnet', 'custom-codex']);
  assert.deepEqual(caps, ['opus', 'sonnet', 'custom-codex']);
  assert.deepEqual(calls.map(c => c.effort), ['low', 'low', 'low']);
  assert.deepEqual(localModels, ['custom-gemini']);
  assert.equal(choices.claude, 'sonnet');
});

test('a harness turn on Claude uses the saved model and the session effort; effort is a session setting', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'harness-choice-'));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const seen: any[] = [];
  const claude = async function*(opts: any) { seen.push(opts); yield { kind: 'text' as const, text: '{"final":"done"}' }; yield { kind: 'done' as const }; };
  const harness = await createHarness({ vault, index: new Index(':memory:'), log: new EventLog(vault), dataDir: dir,
    runTool: createDispatcher({ tools: [], permissions: { check: async () => 'allow' as const } }),
    backendFactory: createBackendFactory({ models: { url: () => null, choices: async () => ({ claude: 'opus', codex: '', general: 'local-general', coder: 'local-coder' }) }, caps: { capped: () => false, hit() {} }, tools: [], internet: async () => true, claude }) });
  t.after(async () => { await harness.close(); await rm(dir, { recursive: true, force: true }); });
  const { id } = await harness.create({ cwd: dir, backend: 'Claude', mode: 'default' });
  assert.equal(harness.get(id).effort, 'medium');
  await harness.update(id, { effort: 'high' } as never);
  await harness.send(id, 'hello');
  for (let i = 0; i < 400 && !seen.length; i++) await new Promise(r => setTimeout(r, 5));
  assert.equal(seen[0].model, 'opus'); assert.equal(seen[0].effort, 'high');
  await assert.rejects(harness.update(id, { effort: 'ultra' } as never));
});

test('the choices API needs a session, lists every provider, and saves a valid choice', async t => {
  const { startServer } = await import('../src/server.ts');
  const { createPolicy } = await import('../src/policy.ts');
  const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const { manager, vault, dir } = await registry(t);
  const log = new EventLog(vault), appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
  const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, log, index: new Index(join(dir, 'index.db')), policy: createPolicy(log), appDir, models: manager } as never);
  t.after(() => server.close());
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`);
  assert.equal((await client.get('/api/model-choices')).status, 401);
  await client.register(new Authenticator());
  const list = await client.get('/api/model-choices');
  assert.deepEqual([list.body.choices.claude, list.body.claude, list.body.local.map((m: any) => m.id)], ['sonnet', ['opus', 'sonnet', 'haiku'], ['general-a', 'general-b', 'coder-a']]);
  assert.equal((await client.req('PATCH', '/api/model-choices', { claude: 'bad name' }, { origin: client.origin })).status, 400);
  assert.equal((await client.req('PATCH', '/api/model-choices', { claude: 'opus' }, { origin: 'http://evil.example' })).status, 403);
  const ok = await client.req('PATCH', '/api/model-choices', { claude: 'opus', codex: 'gpt-5.5-codex' }, { origin: client.origin });
  assert.equal(ok.status, 200); assert.equal(ok.body.choices.claude, 'opus'); assert.deepEqual(ok.body.codex, ['gpt-5.5-codex']);
});

test('the capabilities API needs a session and reports saved models with their levels, or the fallbacks', async t => {
  const { startServer } = await import('../src/server.ts');
  const { createPolicy } = await import('../src/policy.ts');
  const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const fake = { all: async () => ({ claude: {}, codex: {}, codexDefault: 'gpt-x' }), claude: async () => ({ levels: ['low', 'high'], fast: 'Uses extra usage credits', ultra: false }), codex: async (model: string) => model === 'gpt-x:mini' ? ({ levels: ['low'], fast: null, ultra: false }) : ({ levels: ['medium'], fast: null, ultra: true }) };
  const boot = async (extra: object) => {
    const { manager, vault, dir } = await registry(t), log = new EventLog(vault), appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
    const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, log, index: new Index(join(dir, `index.db`)), policy: createPolicy(log), appDir, models: manager, ...extra } as never);
    t.after(() => server.close()); return { client: new Client(server.url, `localhost:${new URL(server.url).port}`), manager };
  };
  const { client: withCaps, manager } = await boot({ capabilities: fake });
  assert.equal((await withCaps.get('/api/models/capabilities')).status, 401);
  const variant = '/api/models/capabilities?provider=codex&model=gpt-x%3Amini';
  assert.equal((await withCaps.get(variant)).status, 401);
  await withCaps.register(new Authenticator());
  await manager.choose({ claude: 'opus', codex: '' });
  const antigravityLevels = ['low', 'medium', 'high', 'xhigh', 'max'];
  assert.deepEqual((await withCaps.get('/api/models/capabilities')).body, {
    claude: { model: 'opus', levels: ['low', 'high'], fast: 'Uses extra usage credits' },
    codex: { model: 'gpt-x', levels: ['medium'], ultra: true, fast: null },
    antigravity: { model: '', levels: antigravityLevels, fast: null },
    free: { levels: ['low', 'medium', 'high'] },
    local: { name: 'general-a', coderName: 'coder-a', levels: [], thinking: true },
  });
  assert.deepEqual((await withCaps.get(variant)).body, { levels: ['low'], fast: null, ultra: false });
  assert.deepEqual((await withCaps.get('/api/models/capabilities?provider=antigravity&model=gemini-fixture')).body,
    { levels: antigravityLevels, fast: null, ultra: false });
  for (const query of ['?provider=codex','?provider=local&model=mini','?provider=claude&model=--flag']) {
    assert.equal((await withCaps.get('/api/models/capabilities'+query)).status, 400);
  }
  const { client: bare } = await boot({});
  await bare.register(new Authenticator());
  const b = (await bare.get('/api/models/capabilities')).body;
  assert.deepEqual([b.claude.levels, b.codex.levels, b.codex.ultra], [['low', 'medium', 'high', 'xhigh', 'max'], ['low', 'medium', 'high'], false]);
});
