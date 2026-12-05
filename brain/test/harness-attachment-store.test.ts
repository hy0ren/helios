import { test } from 'node:test';
import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { projectAttachmentStore } from '../src/harness/attachment-store.ts';

const source = async function* (data: Uint8Array) { yield data; };
test('an upload ID survives a lost response without allocating another slot', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-attachment-retry-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const session = `chat-${randomUUID()}`, id = randomUUID(), bytes = Buffer.from('fixture');
  const saved = await projectAttachmentStore(dir).save(session, 'retry.pdf', source(bytes), id);
  assert.equal(saved.id,id);
  const restarted = projectAttachmentStore(dir);
  assert.deepEqual(await restarted.save(session,'retry.pdf',source(bytes),id),saved);
  await assert.rejects(restarted.save(session,'other.pdf',source(bytes),id),/already used/);
  assert.deepEqual(await restarted.list(session),[saved]);
});
test('two clients cannot reserve the same upload ID concurrently', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-attachment-race-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const session = `chat-${randomUUID()}`, id = randomUUID(), bytes = Buffer.from('fixture');
  const entered=Promise.withResolvers<void>(), release=Promise.withResolvers<void>();
  const store=projectAttachmentStore(dir);
  const first=store.save(session,'race.pdf',(async function* () { entered.resolve(); await release.promise; yield bytes; })(),id);
  await entered.promise;
  try { await assert.rejects(store.save(session,'race.pdf',source(bytes),id),/in progress/); }
  finally { release.resolve(); }
  const saved=await first;
  assert.deepEqual(await store.save(session,'race.pdf',source(bytes),id),saved);
});
test('attachments are private, scoped, persistent and removable', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-attachment-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const session = `chat-${randomUUID()}`, other = `chat-${randomUUID()}`;
  const bytes = Buffer.from([0, 255, 12, 42]);
  const saved = await projectAttachmentStore(dir).save(session, '한글.pdf', source(bytes));
  assert.equal(saved.size, bytes.length);
  const store = projectAttachmentStore(dir), result = await store.read(session, saved.id);
  assert.deepEqual(await store.list(session), [saved]);
  const chunks = []; for await (const chunk of result.stream) chunks.push(chunk);
  assert.equal(result.name, '한글.pdf'); assert.deepEqual(Buffer.concat(chunks), bytes);
  await assert.rejects(store.read(other, saved.id), /not found/i);
  await assert.rejects(store.read('../bad', saved.id), /invalid/i);
  await assert.rejects(store.save(session, '../bad', source(bytes)), /invalid/i);
  assert.deepEqual(await store.remove(session, saved.id), {ok:true});
  await assert.rejects(store.read(session, saved.id), /not found/i);
});
test('concurrent reservations enforce the limit and failed uploads clean up', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-attachment-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const session = `chat-${randomUUID()}`, store = projectAttachmentStore(dir);
  await assert.rejects(store.save(session, 'large', source(Buffer.alloc(10 * 1024 * 1024 + 1))), /10 MiB/);
  const incoming = join(dir, 'project-attachments', session, '.incoming-99999999-'+randomUUID());
  await mkdir(incoming); await writeFile(join(incoming, '.upload'), 'partial');
  const results = await Promise.allSettled(Array.from({length:21}, () => store.save(session, 'a', source(Buffer.from('x')))));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 20);
  assert.equal((await readdir(join(dir, 'project-attachments', session))).filter(name => /^\d+$/.test(name)).length, 20);
  assert.equal((await store.list(session)).length, 20);
  assert.ok(!(await readdir(join(dir, 'project-attachments', session))).some(name=>name.startsWith('.incoming-')));
});
test('rejects symlinked attachment roots', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-attachment-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  await symlink(tmpdir(), join(dir, 'project-attachments'));
  await assert.rejects(projectAttachmentStore(dir).save(`chat-${randomUUID()}`, 'a', source(Buffer.from('a'))));
});

test('refuses hardlinked attachment files', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-attachment-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const session = `chat-${randomUUID()}`, store = projectAttachmentStore(dir);
  const saved = await store.save(session, 'a', source(Buffer.from('x')));
  await link(join(dir, 'project-attachments', session, '0', saved.id), join(dir, 'extra-link'));
  await assert.rejects(store.read(session, saved.id), /invalid/i);
  await assert.rejects(store.list(session), /invalid/i);
});
