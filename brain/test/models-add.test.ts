// Task 15: Daniel adds a local model from chat; Helios pins the Hugging Face commit, sizes the shards and downloads in the background.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelManager, DEFAULT_MODELS } from '../src/models.ts';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';

const SHA = 'a'.repeat(40);
// A small Hugging Face: one repo with a two-shard model and a single file.
const hf: typeof fetch = async input => {
  const u = new URL(String(input));
  assert.equal(u.origin, 'https://huggingface.co');
  if (u.pathname === '/api/models/owner/small-GGUF') return Response.json({ sha: SHA });
  if (u.pathname === `/api/models/owner/small-GGUF/tree/${SHA}` && u.searchParams.get('recursive') === 'true') return Response.json([
    { type: 'file', path: 'Q4/small-00001-of-00002.gguf', size: 100, lfs: { size: 3e9 } },
    { type: 'file', path: 'Q4/small-00002-of-00002.gguf', size: 100, lfs: { size: 1.5e9 } },
    { type: 'file', path: 'one.gguf', size: 100, lfs: { size: 2e9 } }]);
  return new Response('not found', { status: 404 });
};
async function fixture(t: any, o: { download?: (repo: string, file: string, rev: string) => Promise<void>; hasHf?: () => boolean } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'models-add-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const log = new EventLog(vault), events: any[] = []; log.on(e => events.push(e));
  const manager = await ModelManager.create(vault, log, { modelsDir: dir, fetch: hf, hasHf: o.hasHf ?? (() => true), download: o.download ?? (async () => {}) });
  t.after(() => manager.close());
  return { dir, vault, manager, events };
}

test('an added model is pinned, sized and given a free port, and downloads with that commit before it can load', async t => {
  let finish!: () => void; const calls: string[][] = [];
  const f = await fixture(t, { download: (repo, file, rev) => { calls.push([repo, file, rev]); return new Promise<void>(ok => { finish = ok; }); } });
  const added = await f.manager.add({ repo: 'owner/small-GGUF', file: 'Q4/small-00001-of-00002.gguf', name: 'Small coder', role: 'coder' });
  assert.equal(typeof added, 'object');
  const m = ((await f.vault.read('System/Models.md')).fm.models as any[]).find(x => x.name === 'Small coder');
  assert.deepEqual([m.id, m.revision, m.sizeGB, m.port, m.ctx, m.offlineDefaultFor], ['local-small-coder', SHA, 4.5, 4113, 32768, []]);
  assert.deepEqual(calls, [['owner/small-GGUF', 'Q4/small-00001-of-00002.gguf', SHA]]);
  assert.equal(f.manager.status().find(x => x.id === 'local-small-coder')!.state, 'downloading');
  await assert.rejects(f.manager.load('local-small-coder'), /Still downloading/);
  finish(); for (let i = 0; i < 100 && f.manager.status().find(x => x.id === 'local-small-coder')!.state !== 'ready'; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(f.manager.status().find(x => x.id === 'local-small-coder')!.state, 'ready');
  const again = await f.manager.add({ repo: 'owner/small-GGUF', file: 'one.gguf', name: 'Small coder', role: 'general' });
  assert.equal((again as any).id, 'local-small-coder-2'); assert.equal((again as any).port, 4114);
});

test('bad repos, non-gguf files, files missing upstream and a missing hf are refused, and nothing is written', async t => {
  const f = await fixture(t);
  const before = await readFile(join(f.vault.root, 'System/Models.md'), 'utf8');
  for (const bad of [{ repo: '../escape', file: 'x.gguf' }, { repo: 'owner/small-GGUF', file: 'x.bin' }, { repo: 'owner/small-GGUF', file: '../x.gguf' }, { repo: 'owner/small-GGUF', file: 'missing.gguf' }, { repo: 'owner/nope', file: 'x.gguf' }])
    assert.equal(typeof await f.manager.add({ ...bad, name: 'X', role: 'general' } as never), 'string', JSON.stringify(bad));
  assert.equal(typeof await f.manager.add({ repo: 'owner/small-GGUF', file: 'one.gguf', name: 'X', role: 'boss' } as never), 'string');
  const noHf = await fixture(t, { hasHf: () => false });
  assert.match(String(await noHf.manager.add({ repo: 'owner/small-GGUF', file: 'one.gguf', name: 'X', role: 'general' })), /Install the Hugging Face CLI \(hf\) first/);
  assert.equal(await readFile(join(f.vault.root, 'System/Models.md'), 'utf8'), before);
});

test('a failed download shows failed with its first error line', async t => {
  const f = await fixture(t, { download: async () => { throw new Error('401 Unauthorized: gated repo\ntraceback…'); } });
  await f.manager.add({ repo: 'owner/small-GGUF', file: 'one.gguf', name: 'Gated', role: 'general' });
  for (let i = 0; i < 100 && f.manager.status().find(x => x.id === 'local-gated')!.state === 'downloading'; i++) await new Promise(r => setTimeout(r, 10));
  const s = f.manager.status().find(x => x.id === 'local-gated')!;
  assert.deepEqual([s.state, s.error], ['failed', '401 Unauthorized: gated repo']);
  assert.ok(f.events.some(e => e.type === 'warn' && /Gated/.test(e.title)));
});

test('download.sh takes a pinned commit for a new repo', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dl-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const argsFile = join(dir, 'hf-args');
  await writeFile(join(dir, 'hf'), `#!${process.execPath}\nimport { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));\n`, { mode: 0o700 });
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, HELIOS_MODELS_DIR: join(dir, 'm') };
  await promisify(execFile)('bash', ['tools/models/download.sh', 'owner/small-GGUF', 'one.gguf', SHA], { env });
  const args = JSON.parse(await readFile(argsFile, 'utf8'));
  assert.equal(args[args.indexOf('--revision') + 1], SHA);
  await assert.rejects(promisify(execFile)('bash', ['tools/models/download.sh', 'owner/small-GGUF', 'one.gguf', 'main; rm -rf /'], { env }));
  assert.ok(DEFAULT_MODELS.length);
});

test('POST /api/models adds a model for a signed-in session and says why when it can’t', async t => {
  const { startServer } = await import('../src/server.ts');
  const { createPolicy } = await import('../src/policy.ts');
  const { Index } = await import('../src/index-db.ts');
  const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const f = await fixture(t), log = new EventLog(f.vault), appDir = join(f.dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
  const server = await startServer({ config: { vault: f.dir, root: f.vault.root, port: 0, dataDir: f.dir, owner: '', hosts: [] }, vault: f.vault, log, index: new Index(join(f.dir, 'index.db')), policy: createPolicy(log), appDir, models: f.manager } as never);
  t.after(() => server.close());
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`);
  const body = { repo: 'owner/small-GGUF', file: 'one.gguf', name: 'One', role: 'general' };
  assert.equal((await client.post('/api/models', body)).status, 401);
  await client.register(new Authenticator());
  assert.equal((await client.post('/api/models', body, { origin: 'http://evil.example' })).status, 403);
  const bad = await client.post('/api/models', { ...body, file: 'missing.gguf' });
  assert.deepEqual([bad.status, bad.body.error], [400, "missing.gguf isn't in owner/small-GGUF"]);
  const ok = await client.post('/api/models', body);
  assert.deepEqual([ok.status, ok.body.id, ok.body.state], [201, 'local-one', 'downloading']);
  assert.ok((await client.get('/api/models')).body.some((m: any) => m.id === 'local-one'));
});
