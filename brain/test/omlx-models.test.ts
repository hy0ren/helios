import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ModelManager, DEFAULT_MODELS } from '../src/models.ts';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';

const FIRST = 'apetersson/DeepSeek-V4.1-Flash-1214-oQ2h-177GB-Abliterated-MLX';
const SECOND = 'other-model';

async function studio(t: TestContext) {
  const state = { ids: [FIRST, SECOND], listed: 0, redirected: 0, redirect: false, key: '', sent: [] as (string | undefined)[] };
  const server = createServer((req, res) => {
    if (req.url !== '/v1/models') { state.redirected++; res.end(); return; }
    state.listed++;
    state.sent.push(req.headers.authorization);
    if (state.redirect) { res.writeHead(307, { location: '/unexpected' }).end(); return; }
    if (state.key && req.headers.authorization !== `Bearer ${state.key}`) { res.writeHead(401).end(req.headers.authorization); return; }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ object: 'list', data: state.ids.map(id => ({ id, max_model_len: 32_768 })) }));
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const stop = () => new Promise<void>(ok => { server.close(() => ok()); server.closeAllConnections(); });
  t.after(stop);
  return { state, baseUrl, stop };
}

async function setup(t: TestContext, options: { omlxKey?: (origin: string) => Promise<string | null> } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'omlx-models-'));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const log = new EventLog(vault);
  const events: object[] = []; log.on(event => events.push(event));
  const manager = await ModelManager.create(vault, log, {
    ...options,
    hasHf: () => assert.fail('oMLX should not require the Hugging Face CLI'),
    executable: '/missing-llama-server',
    freeMemory: () => assert.fail('oMLX should not require a memory estimate'),
  });
  t.after(async () => { await manager.close(); await rm(dir, { recursive: true, force: true }); });
  return { dir, vault, log, manager, events };
}

const input = (baseUrl: string, modelId = FIRST, role: 'general' | 'coder' = 'general') => ({ runtime: 'omlx' as const, baseUrl, modelId, name: `MLX ${role}`, role, ctx: 16_384 });

test('oMLX adds two models sharing an origin and connects without a child, download or memory estimate', async t => {
  const { state, baseUrl } = await studio(t), { manager, vault } = await setup(t);
  const [catalog, sameCatalog] = await Promise.all([manager.discover(baseUrl), manager.discover(`${baseUrl}/`)]);
  assert.deepEqual(catalog, [FIRST, SECOND].map(id => ({ id, ctx: 32_768 })));
  assert.deepEqual(sameCatalog, catalog);
  assert.equal(state.listed, 1);
  const general = await manager.add(input(baseUrl)), coder = await manager.add(input(baseUrl, SECOND, 'coder'));
  assert.equal(typeof general, 'object');
  assert.equal(typeof coder, 'object');
  if (typeof general === 'string' || typeof coder === 'string') assert.fail('could not add models');
  assert.deepEqual(await manager.choices(), { claude: 'sonnet', codex: '', antigravity: '', general: 'local-general', coder: 'local-coder' });
  assert.deepEqual([general.state, general.loaded, 'memGB' in general, 'sizeGB' in general], ['disconnected', false, false, false]);
  assert.equal(manager.endpoint('general'), null);
  await Promise.all([manager.load(general.id), manager.load(coder.id)]);
  assert.equal(state.listed, 1);
  const endpoint = manager.endpoint('general');
  assert.equal(typeof endpoint, 'object');
  assert.deepEqual(endpoint && typeof endpoint !== 'string' ? [endpoint.runtime, endpoint.baseUrl, endpoint.modelId, await endpoint.key()] : null, ['omlx', baseUrl, FIRST, null]);
  assert.equal(manager.endpoint('general', undefined, { llamaOnly: true }), null);
  assert.equal(manager.url('general'), null);
  assert.equal(manager.ctx('general'), 16_384);
  const coding = manager.endpoint('coder');
  assert.equal(coding && typeof coding !== 'string' ? coding.modelId : null, SECOND);
  const saved = (await vault.read('System/Models.md')).fm.models as object[];
  assert.deepEqual(saved, [DEFAULT_MODELS[0], { id: general.id, ...input(baseUrl) }, { id: coder.id, ...input(baseUrl, SECOND, 'coder') }]);
  await manager.unload(general.id);
  assert.equal(manager.endpoint('general'), null);
  assert.ok(manager.endpoint('coder'));
  await manager.close();
  assert.ok((await fetch(`${baseUrl}/v1/models`)).ok, 'Helios close left oMLX running');
});

test('a saved oMLX selection is probed by background defaults, not during registry creation', async t => {
  const { state, baseUrl } = await studio(t), { manager, vault, log } = await setup(t);
  const note = await vault.read('System/Models.md');
  await vault.write(note.path, { ...note.fm, models: [{ id: 'local-mlx', ...input(baseUrl) }], choices: { general: 'local-mlx' } }, note.body);
  await manager.close();
  const restarted = await ModelManager.create(vault, log);
  t.after(() => restarted.close());
  assert.deepEqual([state.listed, restarted.status()[0].state], [0, 'disconnected']);
  const loading = restarted.loadDefaults();
  assert.equal(restarted.status()[0].state, 'checking');
  await loading;
  assert.deepEqual([state.listed, restarted.status()[0].state], [1, 'ready']);
});

test('oMLX reports wrong key, missing model and server down, and refreshes a previously ready model', async t => {
  const { state, baseUrl, stop } = await studio(t);
  let now = Date.now(); t.mock.method(Date, 'now', () => now);
  let key = 'wrong-key-kept-out-of-errors'; state.key = 'server-key';
  const { manager, events } = await setup(t, { omlxKey: async origin => { assert.equal(origin, baseUrl); return key; } });
  await assert.rejects(manager.discover(baseUrl), /key|authentication/i);
  key = state.key;
  now += 10_000;
  const model = await manager.add(input(baseUrl));
  if (typeof model === 'string') assert.fail(model);
  key = 'wrong-key-kept-out-of-errors';
  now += 10_000;
  await assert.rejects(manager.load(model.id), /key|authentication/i);
  const row = () => manager.status().find(m => m.id === model.id)!;
  assert.deepEqual([row().state, row().loaded], ['failed', false]);
  assert.equal(manager.endpoint('general'), null);
  assert.doesNotMatch(JSON.stringify([row(), events]), /wrong-key-kept-out-of-errors|server-key/);
  key = state.key;
  await manager.load(model.id);
  assert.equal(row().state, 'ready');
  state.ids = [SECOND]; now += 10_000;
  for (let i = 0; i < 100 && row().loaded; i++) await delay(10);
  assert.deepEqual([row().state, row().loaded], ['failed', false]);
  assert.match(row().error!, /model|list/i);
  state.ids = [FIRST];
  await manager.load(model.id);
  await stop(); now += 10_000;
  await assert.rejects(manager.load(model.id), /connect|reach|unavailable|respond/i);
  assert.deepEqual([row().state, row().loaded], ['failed', false]);
});

test('oMLX validates the literal HTTP loopback spelling and rejects redirected discovery', async t => {
  const { baseUrl, state } = await studio(t), { manager } = await setup(t);
  for (const url of ['http://localhost:8000', 'http://127.1:8000', 'http://2130706433:8000', 'http://0x7f000001:8000', 'https://127.0.0.1:8000', 'http://user@127.0.0.1:8000', 'http://@127.0.0.1:8000', 'http://[0:0:0:0:0:0:0:1]:8000', `${baseUrl}/v1`, `${baseUrl}/?x=1`, `${baseUrl}#`, 'http://192.0.2.1:8000']) {
    await assert.rejects(manager.discover(url), /loopback|address|origin|127\.0\.0\.1/i, url);
    assert.equal(typeof await manager.add(input(url)), 'string', url);
  }
  assert.equal(state.listed, 0);
  state.redirect = true;
  await assert.rejects(manager.discover(baseUrl), /redirect/i);
  assert.deepEqual([state.listed, state.redirected], [1, 0]);
});

test('oMLX discovery and add share the signed-in owner model API', async t => {
  const { startServer } = await import('../src/server.ts');
  const { createPolicy } = await import('../src/policy.ts');
  const { Index } = await import('../src/index-db.ts');
  const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const { baseUrl, state } = await studio(t), { dir, vault, log, manager } = await setup(t);
  const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
  const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, log, index: new Index(join(dir, 'index.db')), policy: createPolicy(log), appDir, models: manager } as never);
  t.after(() => server.close());
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`);
  assert.equal((await client.post('/api/models/discover', { baseUrl })).status, 401);
  await client.register(new Authenticator());
  assert.equal((await client.post('/api/models/discover', { baseUrl }, { origin: 'http://evil.example' })).status, 403);
  assert.equal(state.listed, 0);
  const listed = await client.post('/api/models/discover', { baseUrl });
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.models.map((m: { id: string }) => m.id), [FIRST, SECOND]);
  assert.equal((await client.post('/api/models', input(baseUrl, 'not-in-catalog'))).status, 400);
  const added = await client.post('/api/models', input(baseUrl));
  assert.equal(added.status, 201);
  const path = `/api/models/${added.body.id}`;
  assert.equal((await client.post(`${path}/load`, {})).status, 200);
  assert.equal((await client.get('/api/models')).body.find((r: { id: string }) => r.id === added.body.id).state, 'ready');
  assert.equal((await client.post(`${path}/unload`, {})).status, 200);
  assert.equal((await client.get('/api/models')).body.find((r: { id: string }) => r.id === added.body.id).state, 'disconnected');
});
