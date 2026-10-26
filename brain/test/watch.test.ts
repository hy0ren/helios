import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, unlink, rm } from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { watchVault } from '../src/watch.ts';

const until = async (ok: () => boolean, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (ok()) return;
  assert.fail('timed out');
};
const note = (id: string, name: string) =>
  `---\nid: ${id}\ntype: person\ncreated: 2026-10-24T00:00:00Z\nupdated: 2026-10-24T00:00:00Z\nsource: {kind: user, ref: obsidian}\nsensitivity: local\nname: ${name}\n---\nbody`;

test('vault edits reach the index: add, change, delete, ignore non-collection files', async () => {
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

    await writeFile(file, note('ana', 'Ana Lima'));
    await until(() => (ix.list('people') as any[])[0]?.name === 'Ana Lima');

    await writeFile(await v.resolve('People/broken.md'), '---\n: : [\n---\n'); // half-written: ignored, no throw
    await writeFile(await v.resolve('Briefings/Daily/x.md'), note('x', 'X')); // no collection for this folder

    await unlink(file);
    await until(() => ix.list('people').length === 0);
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
    done();
    await until(() => (ix.list('people') as any[])[0]?.name === 'Ana');
  } finally { w.close(); await rm(dir, { recursive: true, force: true }); }
});
