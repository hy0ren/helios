import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, unlink, rm } from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { watchVault } from '../src/watch.ts';

// fs events can lag well past a second on a busy machine; waiting longer only costs time when broken.
const until = async (ok: () => boolean, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (ok()) return;
  assert.fail('timed out');
};
const note = (id: string, name: string) =>
  `---\nid: ${id}\ntype: person\ncreated: 2026-10-24T00:00:00Z\nupdated: 2026-10-24T00:00:00Z\nsource: {kind: user, ref: obsidian}\nsensitivity: local\nname: ${name}\n---\nbody`;

test('vault edits reach the index: add, change, delete, index unmapped notes too', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'watch-'));
  const v = new Vault(join(dir, 'Helios'));
  await v.ensureLayout();
  const ix = new Index(join(dir, 'i.db'));
  const changed: string[] = [];
  ix.onChange((t) => changed.push(t));
  const w = watchVault(v, ix, 50);
  try {
    const file = await v.resolve('People/ana.md');
    await writeFile(file, note('ana', 'Ana'));
    await until(() => (ix.list('people') as any[]).some((p) => p.name === 'Ana'));
    assert.ok(changed.includes('people'));
    assert.equal(ix.search('Ana')[0].path, 'People/ana.md');

    await writeFile(file, note('ana', 'Ana Lima'));
    await until(() => (ix.list('people') as any[])[0]?.name === 'Ana Lima');

    await writeFile(await v.resolve('People/broken.md'), '---\n: : [\n---\n'); // half-written: ignored, no throw
    await writeFile(await v.resolve('Briefings/Daily/x.md'), note('x', 'X') + ' unmappedword'); // no collection for this folder
    await until(() => ix.search('unmappedword').length === 1);
    await writeFile(await v.resolve('Knowledge/no-id.md'), '---\ntitle: No id\n---\nwatchword');
    await until(() => ix.search('watchword').length === 1);

    await writeFile(await v.resolve('Pillars/Financial/private.md'), note('finance', 'Hidden body') + ' axolotl');
    await until(() => ix.search('axolotl').length === 1);
    await writeFile(await v.resolve('Pillars/Financial/private.md'), note('finance', 'Updated') + ' narwhal');
    await until(() => ix.search('narwhal').length === 1);
    assert.equal(ix.search('axolotl').length, 0);
    await unlink(await v.resolve('Pillars/Financial/private.md'));
    await until(() => ix.search('narwhal').length === 0);

    await unlink(file);
    await until(() => ix.list('people').length === 0);
    assert.equal(ix.search('Ana').length, 0);
  } finally { w.close(); await rm(dir, { recursive: true, force: true }); }
});

test('watcher errors and failing index calls are logged, never crash the brain', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'watch-'));
  const v = new Vault(join(dir, 'Helios'));
  await v.ensureLayout();
  const rejections: unknown[] = [];
  const onRej = (e: unknown) => rejections.push(e);
  process.on('unhandledRejection', onRej);
  const fake = Object.assign(new EventEmitter(), { closed: 0, close() { this.closed++; } });
  let cb: (ev: string, name: string) => void = () => {};
  const watchFn = ((_root: string, _o: object, f: typeof cb) => { cb = f; return fake; }) as any;
  const boom = () => { throw new Error('index down'); };
  const ix = { upsert: boom, list: boom, remove: boom } as any;
  const errLog = console.error; const logged: unknown[] = []; console.error = (...a: unknown[]) => { logged.push(a); };
  try {
    watchVault(v, ix, 10, watchFn);
    cb('rename', join('People', 'missing.md')); // ENOENT path -> index.list throws
    await new Promise((r) => setTimeout(r, 100));
    fake.emit('error', Object.assign(new Error('EMFILE'), { code: 'EMFILE' }));
    assert.equal(fake.closed, 1);
    assert.equal(logged.length, 2);
    assert.deepEqual(rejections, []);
  } finally {
    console.error = errLog; process.off('unhandledRejection', onRej);
    await rm(dir, { recursive: true, force: true });
  }
});

test('events during the startup rebuild are held and replayed after it, so the rebuild cannot overwrite them', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'watch-'));
  const v = new Vault(join(dir, 'Helios'));
  await v.ensureLayout();
  const ix = new Index(join(dir, 'i.db'));
  let done!: () => void;
  const ready = new Promise<void>((r) => { done = r; });
  const w = watchVault(v, ix, 20, undefined, ready);
  try {
    await writeFile(await v.resolve('People/ana.md'), note('ana', 'Ana'));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(ix.list('people').length, 0, 'held while rebuilding');
    assert.equal(ix.search('Ana').length, 0, 'FTS also held');
    done();
    await until(() => (ix.list('people') as any[])[0]?.name === 'Ana');
    assert.equal(ix.search('Ana').length, 1);
  } finally { w.close(); await rm(dir, { recursive: true, force: true }); }
});

test('a folder note that stops producing a record drops its old record', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'watch-stale-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const v = new Vault(join(dir, 'Helios')); await v.ensureLayout();
  const ix = new Index(join(dir, 'i.db'));
  const w = watchVault(v, ix, 20);
  t.after(() => w.close());
  const file = await v.resolve('People/ana.md');
  await writeFile(file, note('ana', 'Ana'));
  await until(() => (ix.list('people') as any[]).length === 1);
  await writeFile(file, note('ana', 'Ana').replace('type: person', 'type: note'));
  await until(() => (ix.list('people') as any[]).length === 0);
});

test('closing the watcher discards events already waiting for the startup rebuild', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'watch-close-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout();
  const index = new Index(':memory:');
  const {promise: ready, resolve: rebuilt} = Promise.withResolvers<void>();
  const fake = Object.assign(new EventEmitter(), { close() {} });
  let change!: () => void;
  const watchFn = ((_root, _options, cb) => { change = () => cb('change', 'People/ana.md'); return fake; }) as typeof import('node:fs').watch;
  const watcher = watchVault(vault, index, 0, watchFn, ready);
  await writeFile(await vault.resolve('People/ana.md'), note('ana', 'Ana'));
  change();
  await new Promise(resolve => setTimeout(resolve, 10));
  watcher.close();
  rebuilt();
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(index.list('people').length, 0);
});

test('shared connector note keeps its FTS row when a connector record is removed', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'watch-connectors-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const index = new Index(join(dir, 'index.db')), watcher = watchVault(vault, index, 10);
  t.after(() => watcher.close());
  const entry = (id: string) => ({ id, name: id, logo: id, what: '', pillars: [], tier: 'local', access: 'Read-only', every: '' });
  const write = (connectors: any[]) => vault.write('System/Connectors.md', { id: 'connectors', type: 'connectors', sensitivity: 'local', source: { kind: 'vault', ref: 'test' }, title: 'Connector health', connectors }, 'sharedsearchword');
  await write([entry('one'), entry('two')]); await until(() => index.list('connectors').length === 2);
  assert.equal(index.search('sharedsearchword').length, 1);
  await write([entry('two')]); await until(() => index.list('connectors').length === 1);
  assert.equal(index.search('sharedsearchword').length, 1);
  await unlink(await vault.resolve('System/Connectors.md')); await until(() => index.list('connectors').length === 0);
  assert.equal(index.search('sharedsearchword').length, 0);
});

test('unmapped briefing and Romantic edits notify live readers after indexing', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'watch-live-notes-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const index = new Index(join(dir, 'cache.db')), watcher = watchVault(vault, index, 10);
  t.after(() => watcher.close());
  const changes: string[] = []; index.onChange(type => changes.push(type));
  for (const [path, id] of [['Briefings/Daily/live.md', 'live-briefing'], ['Pillars/Romantic/live.md', 'live-romantic']]) {
    const fm = { id, type: 'note', sensitivity: 'local' as const, source: { kind: 'user', ref: 'test' } };
    changes.length = 0;
    await vault.write(path, fm, 'firstliveword');
    await until(() => index.search('firstliveword').some(row => row.path === path));
    assert.ok(changes.includes('notes'), `${path} create must notify readers`);
    changes.length = 0;
    await vault.write(path, fm, 'updatedliveword');
    await until(() => index.search('updatedliveword').some(row => row.path === path));
    assert.ok(changes.includes('notes'), `${path} update must notify readers`);
    changes.length = 0;
    await unlink(await vault.resolve(path));
    await until(() => !index.search('updatedliveword').some(row => row.path === path));
    assert.ok(changes.includes('notes'), `${path} removal must notify readers`);
  }
});
