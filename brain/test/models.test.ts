import { test } from 'node:test';
import childProcess, { type ChildProcess } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { ModelManager, DEFAULT_MODELS } from '../src/models.ts';
import { Vault } from '../src/vault.ts';
import { parseVmStat } from '../src/memory-free.ts';
import { EventLog } from '../src/log.ts';

const port = async () => {
  const s = createServer(); await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  const p = (s.address() as { port: number }).port;
  await new Promise<void>(r => s.close(() => r())); return p;
};
async function fixture(t: any, opts: object = {}, script = '', over: object = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'models-'));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const model = { id: 'general', name: 'Helios General', role: 'general', repo: 'owner/model', file: 'model.gguf', sizeGB: 1, ctx: 1024, port: await port(), offlineDefaultFor: ['chat'], ...over };
  await vault.write('System/Models.md', { id: 'models', type: 'models', source: { kind: 'user', ref: 'test' }, sensitivity: 'local', models: [model] }, '');
  await mkdir(join(dir, 'weights/owner/model'), { recursive: true });
  await writeFile(join(dir, 'weights/owner/model/model.gguf'), 'fake');
  const binary = join(dir, 'llama-server');
  await writeFile(binary, `#!${process.execPath}\nimport { createServer } from 'node:http';\nimport { writeFileSync } from 'node:fs';\nconst args = process.argv.slice(2);\nwriteFileSync(${JSON.stringify(join(dir, 'args'))}, JSON.stringify({ args, pid: process.pid }));\n${script || "createServer((req,res) => res.writeHead(req.url === '/health' ? 200 : 404).end()).listen(Number(args[args.indexOf('--port')+1]), '127.0.0.1');"}\n`, { mode: 0o700 });
  const log = new EventLog(vault); const events: any[] = []; log.on(e => events.push(e));
  const manager = await ModelManager.create(vault, log, { modelsDir: join(dir, 'weights'), executable: binary, freeMemory: () => 10e9, timeoutMs: 5000, ...opts });
  t.after(async () => { await manager.close(); await rm(dir, { recursive: true, force: true }); });
  return { dir, vault, model, manager, events, log };
}

test('load waits for health, loopback arguments, status/url and unload', async t => {
  const { manager, dir, model, events } = await fixture(t);
  assert.equal(manager.url('general'), null);
  await Promise.all([manager.load('general'), manager.load('general')]);
  const { args, pid } = JSON.parse(await readFile(join(dir, 'args'), 'utf8'));
  assert.deepEqual(args, ['-m', await realpath(join(dir, 'weights/owner/model/model.gguf')), '--host', '127.0.0.1', '--port', String(model.port), '-c', '1024', '--jinja']);
  assert.deepEqual(manager.status(), [{ id: 'general', name: 'Helios General', role: 'general', loaded: true, port: model.port, memGB: 1.25, sizeGB: 1, state: 'ready' }]);
  assert.equal(manager.url('general'), `http://127.0.0.1:${model.port}`);
  assert.equal(manager.url('general', 'general'), manager.url('general'));
  assert.equal(manager.url('general', 'another'), null);
  assert.equal(manager.url('coder', 'general'), null);
  await manager.unload('general'); assert.equal(manager.status()[0].loaded, false);
  assert.throws(() => process.kill(pid, 0));
  assert.deepEqual(events.map(e => e.type), ['system', 'system']);
});

test('with no coder in the registry the general model writes code; a registered coder never borrows it', async t => {
  const { manager, vault, model, dir, log } = await fixture(t);
  await manager.load('general');
  assert.equal(manager.url('coder'), `http://127.0.0.1:${model.port}`);
  await manager.close();
  const note = await vault.read('System/Models.md');
  await vault.write(note.path, { ...note.fm, models: [model, { ...model, id: 'coder', role: 'coder', port: await port() }] }, note.body);
  const m = await ModelManager.create(vault, log, { modelsDir: join(dir, 'weights'), executable: join(dir, 'llama-server'), freeMemory: () => 10e9, timeoutMs: 5000 });
  t.after(() => m.close());
  await m.load('general');
  assert.equal(m.url('coder'), null);
});

test('memory refuses before spawn and unknown IDs reject', async t => {
  const { manager, dir } = await fixture(t, { freeMemory: () => 1e9 });
  await assert.rejects(manager.load('general'), /Not enough memory: needs 1.25 GB, 1.00 GB free/);
  await assert.rejects(readFile(join(dir, 'args')), { code: 'ENOENT' });
});

test('memory counts the context window the server reserves, not just the file', async t => {
  const { manager } = await fixture(t, { freeMemory: () => 3e9 }, '', { ctx: 32768 });
  await assert.rejects(manager.load('general'), /Not enough memory: needs 6.02 GB, 3.00 GB free/);
  await assert.rejects(manager.load('missing'), /Unknown model/);
});

test('crash clears status and records warning', async t => {
  const { manager, dir, events } = await fixture(t);
  await manager.load('general'); const { pid } = JSON.parse(await readFile(join(dir, 'args'), 'utf8'));
  process.kill(pid, 'SIGKILL');
  for (let i = 0; i < 100 && !events.some(e => e.type === 'warn'); i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(manager.status()[0].loaded, false); assert.equal(manager.url('general'), null);
  assert.ok(events.some(e => e.type === 'warn'));
});

// Observe OS process creation: a child need not execute its JavaScript before a load times out.
function nextSpawn(t: any): Promise<ChildProcess> {
  const original = childProcess.spawn;
  const spawned = new Promise<ChildProcess>((resolve, reject) => {
    const spy = t.mock.method(childProcess, 'spawn', (...args: Parameters<typeof original>) => {
      const child = original(...args);
      child.once('spawn', () => resolve(child));
      child.once('error', reject);
      return child;
    });
    t.after(() => { spy.mock.restore(); syncBuiltinESMExports(); });
  });
  syncBuiltinESMExports();
  return spawned;
}

test('load timeout waits for child termination even before child JavaScript starts', async t => {
  const { manager } = await fixture(t, { timeoutMs: 100 }, 'setInterval(() => {}, 1000);');
  const spawned = nextSpawn(t);
  const rejected = assert.rejects(manager.load('general'), /Timed out/);
  const child = await spawned;
  assert.ok(child.pid, 'OS assigned a child PID');
  await rejected;
  assert.throws(() => process.kill(child.pid!, 0), { code: 'ESRCH' });
  assert.equal(manager.status()[0].loaded, false);
});

test('close cancels an in-flight load and waits for child termination', async t => {
  const { manager } = await fixture(t, {}, 'setInterval(() => {}, 1000);');
  const spawned = nextSpawn(t);
  const rejected = assert.rejects(manager.load('general'), /closed|stopped/);
  const child = await spawned;
  assert.ok(child.pid, 'child started before cancellation');
  await manager.close();
  await rejected;
  assert.throws(() => process.kill(child.pid!, 0), { code: 'ESRCH' });
  assert.equal(manager.status()[0].loaded, false);
});

test('missing files/shards refuse load and defaults are persistent registry data', async t => {
  const { manager, vault, log } = await fixture(t); await manager.close();
  await rm(await vault.resolve('System/Models.md'));
  const defaults = await ModelManager.create(vault, log, { modelsDir: join(vault.root, '../weights') });
  t.after(() => defaults.close());
  assert.equal((await vault.read('System/Models.md')).fm.models.length, 1);
  assert.equal(DEFAULT_MODELS[0].sizeGB, 111.334654778);
  await assert.rejects(defaults.load(DEFAULT_MODELS[0].id), /ENOENT/);
  const m = DEFAULT_MODELS[0]; const file = join(vault.root, `../weights/${m.repo}/${m.file}`);
  await mkdir(join(file, '..'), { recursive: true }); await writeFile(file, 'first shard');
  await assert.rejects(defaults.load(m.id), /00002-of-00004/);
});

test('a list saved before Dec 4 loses the retired coder and shows what the general model is; models Daniel added stay', async t => {
  const { manager, vault, log } = await fixture(t); await manager.close();
  const coder = { ...DEFAULT_MODELS[0], id: 'local-coder', name: 'Helios Coder', role: 'coder', repo: 'unsloth/Qwen3-Coder-Next-GGUF', file: 'Qwen3-Coder-Next-Q4_K_M.gguf', port: 4112 };
  const reopen = async (models: object[]) => {
    const note = await vault.read('System/Models.md'); await vault.write(note.path, { ...note.fm, models }, note.body);
    const m = await ModelManager.create(vault, log); await m.close();
    const saved = (await vault.read('System/Models.md')).fm.models.map((x: any) => [x.id, x.name]);
    assert.deepEqual(m.status().map(x => [x.id, x.name]), saved); return saved;
  };
  const old = { ...DEFAULT_MODELS[0], name: 'Helios General' };
  assert.deepEqual(await reopen([old, coder]), [['local-general', 'Qwen3.8 Flash Next']]);
  assert.deepEqual(await reopen([{ ...old, repo: 'huihui-ai/Huihui-Qwen3.5-122B-A10B-abliterated-GGUF' }]), [['local-general', 'Qwen3.5 122B']], 'older weights are named as they are');
  assert.deepEqual(await reopen([{ ...old, name: 'Mine' }, { ...coder, id: 'local-mine', name: 'My coder' }]), [['local-general', 'Mine'], ['local-mine', 'My coder']]);
});

test('occupied port is refused instead of trusting another health endpoint', async t => {
  const { manager, model } = await fixture(t);
  const s = createServer(); await new Promise<void>(r => s.listen(model.port, '127.0.0.1', r));
  try { await assert.rejects(manager.load('general'), /EADDRINUSE/); } finally { await new Promise<void>(r => s.close(() => r())); }
});

test('concurrent loads recheck memory after the first model is ready', async t => {
  const { manager, vault, model, dir, log } = await fixture(t); await manager.close();
  const coder = { ...model, id: 'coder', role: 'coder', port: await port() };
  const note = await vault.read('System/Models.md');
  await vault.write(note.path, { ...note.fm, models: [model, coder] }, note.body);
  let checks = 0;
  const m = await ModelManager.create(vault, log, { modelsDir: join(dir, 'weights'), executable: join(dir, 'llama-server'), freeMemory: () => (++checks === 1 ? 2e9 : 1e9) });
  t.after(() => m.close());
  const results = await Promise.allSettled([m.load(model.id), m.load(coder.id)]);
  assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
  assert.match((results[1] as PromiseRejectedResult).reason.message, /Not enough memory/);
  assert.equal(checks, 2); assert.equal(m.status().filter(s => s.loaded).length, 1);
});

test('defaults warn for missing files and continue; missing executable cleans state', async t => {
  const { manager, dir, vault, log, events } = await fixture(t); await manager.close();
  const missing = await ModelManager.create(vault, log, { modelsDir: join(dir, 'absent') });
  t.after(() => missing.close());
  await missing.loadDefaults(); assert.ok(events.some(e => e.type === 'warn' && e.title.endsWith('unavailable')));
  const badBinary = await ModelManager.create(vault, log, { modelsDir: join(dir, 'weights'), executable: join(dir, 'absent-binary'), freeMemory: () => 10e9 });
  t.after(() => badBinary.close());
  await assert.rejects(badBinary.load('general'), /ENOENT/); assert.equal(badBinary.status()[0].loaded, false);
});

test('models API uses injected state, requires sessions and closes manager', async t => {
  const { startServer } = await import('../src/server.ts');
  const { Index } = await import('../src/index-db.ts');
  const { createPolicy } = await import('../src/policy.ts');
  const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const { manager, vault, dir, log } = await fixture(t);
  const index = new Index(join(dir, 'index.db'));
  const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
  const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, log, index, policy: createPolicy(log), appDir, models: manager });
  t.after(async () => { await server.close(); });
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`);
  for (const [method, path] of [['GET', '/api/models'], ['POST', '/api/models/general/load'], ['POST', '/api/models/general/unload']]) {
    assert.equal((await client.req(method, path)).status, 401);
  }
  assert.equal((await client.register(new Authenticator())).status, 200);
  assert.equal((await client.get('/api/models', { 'x-helios-session': '' })).status, 401);
  assert.equal((await client.post('/api/models/general/load', {}, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await client.get('/api/models')).body[0].loaded, false);
  assert.equal((await client.post('/api/models/general/load')).body[0].loaded, true);
  assert.equal((await client.get('/api/models/general/load')).status, 405);
  assert.equal((await client.post('/api/models/unknown/load')).status, 404);
  assert.equal((await client.post('/api/models/general/unload')).body[0].loaded, false);
  await manager.load('general'); await server.close();
  assert.equal(manager.status()[0].loaded, false);
  await assert.rejects(manager.load('general'), /closed/);
});

test('download helper pins known revisions and includes all shards without downloading', async t => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { dir } = await fixture(t);
  const argsFile = join(dir, 'hf-args');
  await writeFile(join(dir, 'hf'), `#!${process.execPath}\nimport { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));\n`, { mode: 0o700 });
  const run = promisify(execFile);
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, HELIOS_MODELS_DIR: join(dir, 'downloads') };
  for (const model of DEFAULT_MODELS) {
    await run('bash', ['tools/models/download.sh', model.repo, model.file], { env });
    const args = JSON.parse(await readFile(argsFile, 'utf8'));
    assert.equal(args[0], 'download'); assert.equal(args[1], model.repo);
    assert.equal(args[args.indexOf('--revision') + 1], model.revision);
    assert.equal(args[args.indexOf('--local-dir') + 1], join(dir, 'downloads', model.repo));
    const files = args.slice(2, args.indexOf('--revision'));
    assert.equal(files.length, model.role === 'general' ? 4 : 1);
    if (model.role === 'general') assert.equal(files[3], 'UD-Q4_K_XL/Qwen3.8-Flash-Next-UD-Q4_K_XL-00004-of-00004.gguf');
  }
  await assert.rejects(run('bash', ['tools/models/download.sh', '../escape', 'file.gguf'], { env }));
});

test('available memory counts reclaimable macOS pages, not just free ones', () => {
  const vmStat = 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:                                     8530.\nPages active:                                 207497.\nPages inactive:                               203099.\nPages speculative:                              3331.\n';
  assert.equal(parseVmStat(vmStat), 16384 * (8530 + 203099 + 3331));
  assert.equal(parseVmStat('garbage'), null);
});

async function twoModels(t: any, opts: object = {}) {
  const f = await fixture(t, opts); await f.manager.close();
  const note = await f.vault.read('System/Models.md');
  await f.vault.write(note.path, { ...note.fm, models: [f.model, { ...f.model, id: 'second', name: 'Second', port: await port(), offlineDefaultFor: [] }], choices: { ...(note.fm.choices as object), general: 'second' } } as never, note.body);
  const manager = await ModelManager.create(f.vault, f.log, { modelsDir: join(f.dir, 'weights'), executable: join(f.dir, 'llama-server'), freeMemory: () => 10e9, timeoutMs: 5000, ...opts });
  t.after(() => manager.close());
  const loaded = () => manager.status().filter(m => m.loaded).map(m => m.id);
  return { ...f, manager, loaded };
}
test('the local model Daniel chose is the one loaded after a restart', async t => {
  const f = await twoModels(t); await f.manager.loadDefaults(); assert.deepEqual(f.loaded(), ['second']);
});
test('choosing another model frees the old one when both do not fit, and puts it back if the new one fails', async t => {
  let free = 10e9; const f = await twoModels(t, { freeMemory: () => free });
  const until = async (id: string) => { for (let i = 0; i < 300 && f.loaded().join() !== id; i++) await new Promise(r => setTimeout(r, 10)); };
  await f.manager.load('general'); free = 0.5e9; await assert.rejects(f.manager.load('second'), /Not enough memory/);
  await f.manager.choose({ general: 'second' }); await until('second'); assert.deepEqual(f.loaded(), ['second']);
  await rm(join(f.dir, 'weights/owner/model/model.gguf')); await f.manager.choose({ general: 'general' });
  await new Promise(r => setTimeout(r, 200)); assert.deepEqual(f.loaded(), ['second'], 'missing weights never cost the loaded model');
});
test('loading weights that are not on disk says so in plain words', async t => {
  const { manager, dir } = await fixture(t); await rm(join(dir, 'weights/owner/model/model.gguf'));
  await assert.rejects(manager.load('general'), /Helios General isn't downloaded/);
});
