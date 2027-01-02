import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { createVersions, KEEP_DAYS, KEEP_MAX } from '../src/versions.ts';
import { createNote, noteRecord, patchNote, trashNote } from '../src/spaces.ts';
import { createInstructions } from '../src/instructions.ts';
import { createMemory } from '../src/memory.ts';
import { emptyTrash, listTrash, purgeFromTrash, restoreFromTrash } from '../src/trash.ts';

const uuid = '11111111-1111-4111-8111-111111111111';
async function setup(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'versions-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')), clock = { now: Date.parse('2026-12-01T09:00:00Z') };
  await vault.ensureLayout();
  const v = vault.versions = createVersions(vault, join(dir, 'data'), () => clock.now);
  const made = await createNote(vault, { folder: 'projects/print', title: 'Plan', body: 'one' }) as any;
  const texts = async (id = made.fm.id) => Promise.all((await v.list(id)).versions.map(async x => (await v.get(id, x.at)).text));
  const note = () => vault.read(made.path);
  return { dir, vault, clock, v, id: made.fm.id as string, note, texts, save: (body: string) => patchNote(vault, made.fm.id, { body }) };
}

test('each save keeps the words it replaces, and restoring keeps the words it replaces too', async t => {
  const { v, id, save, texts, note, dir, vault } = await setup(t);
  assert.deepEqual((await v.list(id)).versions, []);
  await save('two'); await save('two'); await save('three');
  assert.deepEqual(await texts(), ['two', 'one'], 'saving the same words again makes no copy');
  await v.restore(id, (await v.list(id)).versions[1].at);
  assert.equal((await note()).body, 'one'); assert.deepEqual(await texts(), ['three', 'two', 'one']);
  const renamed = await patchNote(vault, id, { title: 'New name', body: 'four' }) as any;
  assert.notEqual(renamed.result.path, (await v.get(id, (await v.list(id)).versions[0].at) as any).path);
  assert.deepEqual(await texts(), ['one', 'three', 'two', 'one'], 'history follows a renamed note');
  const at = join(dir, 'data/versions');
  assert.equal((await stat(at)).mode & 0o777, 0o700);
  for (const f of await readdir(join(at, id))) assert.equal((await stat(join(at, id, f))).mode & 0o777, 0o600);
});

test('copies end after 30 days, at 50 per note, and with the note', async t => {
  const { v, id, save, texts, clock, vault, dir } = await setup(t);
  await save('two'); clock.now += (KEEP_DAYS - 1) * 86_400_000; await save('three');
  clock.now += 86_400_000;
  assert.deepEqual(await texts(), ['two'], 'an old copy is never offered');
  await v.sweep(); assert.equal((await readdir(join(dir, 'data/versions', id))).length, 1, 'and is deleted');
  for (let i = 0; i < KEEP_MAX + 5; i++) await save('text ' + i);
  assert.equal((await texts()).length, KEEP_MAX);
  await trashNote(vault, id); const [gone] = await listTrash(vault);
  assert.equal((await texts()).length, KEEP_MAX, 'the trash can still give it all back');
  await assert.rejects(v.restore(id, (await v.list(id)).versions[0].at), { status: 404 });
  await restoreFromTrash(vault, gone.id); await v.restore(id, (await v.list(id)).versions[0].at);
  await trashNote(vault, id); await purgeFromTrash(vault, (await listTrash(vault))[0].id);
  assert.deepEqual(await readdir(join(dir, 'data/versions')), [], 'deleted for good means the copies too');
  const other = await createNote(vault, { folder: 'projects/print', title: 'B', body: 'b' }) as any;
  await patchNote(vault, other.fm.id, { body: 'c' }); await trashNote(vault, other.fm.id); await emptyTrash(vault);
  assert.deepEqual(await readdir(join(dir, 'data/versions')), []);
});

test('only what Daniel writes is kept, and private words stay private when they come back', async t => {
  const { v, vault, dir } = await setup(t), id = 'memory-' + uuid, path = `System/Memory/${id}.md`, source = { kind: 'user' as const, ref: 'settings' };
  const memory = (sensitivity: 'local' | 'cloud', body: string, more = {}) => vault.write(path, { id, type: 'memory', topic: 'Work', sensitivity, source, ...more } as never, body);
  await memory('local', 'secret\n'); await memory('cloud', 'fine\n', { cloudOk: true }); await memory('cloud', 'fine\n', { pinned: true, cloudOk: true });
  const { versions } = await v.list(id); assert.equal(versions.length, 1, 'pinning is not a new version');
  await v.restore(id, versions[0].at);
  const back = await vault.read(path); assert.equal(back.body, 'secret\n'); assert.equal(back.fm.sensitivity, 'local'); assert.equal((back.fm as any).cloudOk, undefined);
  await vault.write('Chats/x.md', { id: 'chat-' + uuid, type: 'chat', sensitivity: 'cloud', source }, 'a'); await vault.write('Chats/x.md', { id: 'chat-' + uuid, type: 'chat', sensitivity: 'cloud', source }, 'b');
  assert.deepEqual(await readdir(join(dir, 'data/versions')), [id], 'chats keep no copies');
  const instructions = createInstructions(vault); await instructions.set('be brief'); await instructions.set('');
  await v.restore('instructions', (await v.list('instructions')).versions[0].at); assert.equal(await instructions.text(), 'be brief');
  for (const bad of ['../x', 'chat-' + uuid, '..']) await assert.rejects(v.list(bad), { status: 404 });
  await assert.rejects(v.get(id, 'soon'), { status: 404 });
});

test('a copy that can’t be kept stops a restore but never a save', { skip: process.getuid?.() === 0 && 'root ignores folder permissions' }, async t => {
  const { v, id, save, note, dir } = await setup(t); await save('two');
  const folder = join(dir, 'data/versions', id), [first] = (await v.list(id)).versions;
  await chmod(folder, 0o500);
  await assert.rejects(v.restore(id, first.at)); assert.equal((await note()).body, 'two');
  await save('three'); assert.equal((await note()).body, 'three');
  await chmod(folder, 0o700);
});

test('an edit that started from older words is refused with the newer ones, and nothing is overwritten', async t => {
  const { vault, id, note, texts } = await setup(t), rev = async () => (noteRecord(await note()) as any).revision, opened = await rev();
  const other = await patchNote(vault, id, { body: 'from the phone', revision: opened }) as any; assert.equal(other.result.body, 'from the phone');
  const late = await patchNote(vault, id, { title: 'Plan', body: 'from the Mac', revision: opened }) as any;
  assert.equal(late.status, 409); assert.equal(late.now.body, 'from the phone'); assert.equal((await note()).body, 'from the phone'); assert.deepEqual(await texts(), ['one']);
  assert.ok(!('error' in await patchNote(vault, id, { title: 'Plan', body: 'from the phone', revision: opened })), 'sending the same words again is no clash');
  // Changed by hand in Obsidian: the dates in the note say nothing, the words do.
  const path = await vault.resolve('Spaces/projects/print/Plan.md'), before = await rev();
  await writeFile(path, (await readFile(path, 'utf8')).replace('from the phone', 'by hand'));
  assert.equal((await patchNote(vault, id, { body: 'x', revision: before }) as any).now.body, 'by hand');
  const kept = await patchNote(vault, id, { body: 'from the Mac', revision: late.now.revision }) as any; assert.equal(kept.status, 409, 'a second change since is refused too');
  assert.ok(!('error' in await patchNote(vault, id, { body: 'from the Mac', revision: kept.now.revision }))); assert.equal((await texts())[0], 'by hand', 'and what it replaced is in history');
  const instructions = createInstructions(vault); await instructions.set('short', ''); await instructions.set('long', 'short');
  await assert.rejects(instructions.set('mine', 'short'), (e: any) => e.status === 409 && e.now.text === 'long'); assert.equal(await instructions.text(), 'long');
  assert.deepEqual(await instructions.set('long', 'short'), { text: 'long' });
});

test('merging memories ends the absorbed one’s history and keeps the other’s', async t => {
  const { vault, v } = await setup(t), memories = createMemory(vault);
  for (const topic of ['Coffee', 'Hot drinks']) await memories.update({ action: 'add', topic, text: topic + ' first' });
  for (const m of await memories.list()) await memories.update({ action: 'edit', id: m.id, revision: m.revision, topic: m.topic, text: m.topic + ' second' });
  const [a, b] = await memories.list(); const count = async (id: string) => (await v.list(id)).versions.length;
  assert.deepEqual([await count(a.id), await count(b.id)], [1, 1]);
  await memories.update({ action: 'merge', id: a.id, revision: a.revision, otherId: b.id, otherRevision: b.revision, topic: 'Drinks', text: 'Both' });
  assert.deepEqual([await count(a.id), await v.list(b.id).then(r => r.versions.length, () => 0)], [2, 0]);
});
