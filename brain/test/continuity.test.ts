import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createContinuity } from '../src/continuity.ts';

test('handoff survives restart, uses owner-only storage and rejects competing writes', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'helios-continuity-'));
  t.after(() => rm(folder, {recursive:true,force:true}));
  const service = createContinuity(folder, async () => true);
  const start = {section:'chats',page:'start',draft:'Pick up here',position:0.42};
  const first = await service.update({revision:null,target:start});
  const restarted = createContinuity(folder, async () => true);
  assert.deepEqual(await restarted.read(), first);
  const [file] = await readdir(folder);
  assert.equal((await stat(join(folder,file))).mode & 0o777, 0o600);
  const attempts = await Promise.allSettled(['Mac','Phone'].map(draft => restarted.update({revision:first.revision,target:{...start,draft}})));
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length, 1);
  const rejected = attempts.find(x=>x.status==='rejected');
  assert.equal(rejected?.reason.status, 409);
  const winner = await restarted.read();
  assert.notEqual(winner.revision, first.revision);
  const cleared = await restarted.update({revision:winner.revision,target:null});
  assert.equal(cleared.target, null);
  await assert.rejects(restarted.update({revision:winner.revision,target:start}), {status:409});
});

test('handoff validates its schema and hides targets whose access changed', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'helios-continuity-'));
  t.after(() => rm(folder, {recursive:true,force:true}));
  let permitted = false;
  const store = createContinuity(folder, async () => permitted);
  const chat = {section:'chats',page:'chat-00000000-0000-0000-0000-000000000000',position:0};
  for (const target of [
    {...chat,page:'invisible-quick'}, {...chat,invisible:true}, {...chat,position:1.1},
    {...chat,draft:'x'.repeat(12001)}, {...chat,page:'start?prompt=private'},
    {section:'projects',page:'p-overview',position:0,draft:'private'},
    {section:'command',page:'missions',position:0,missionTab:'board'}
  ]) await assert.rejects(store.update({revision:null,target}), {status:400});
  await assert.rejects(store.update({revision:null,target:chat}), {status:403});
  assert.equal((await readdir(folder)).length, 0);
  permitted = true;
  const saved = await store.update({revision:null,target:chat});
  permitted = false;
  const current = await store.read();
  assert.equal(current.target, null);
  assert.equal(current.revision,saved.revision);
});
