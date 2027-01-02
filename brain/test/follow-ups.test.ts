import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { createFollowUps } from '../src/follow-ups.ts';

test('follow-ups deliver when due, persist, pause and remove', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-follow-up-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  let now = Date.parse('2030-01-01T00:00:00Z');
  const follow = createFollowUps(vault, () => now);
  const item = await follow.apply({ action: 'create', text: 'Check progress', at: '2030-01-01T01:00:00.000Z', repeat: 'daily' });
  const seen: string[] = [];
  await follow.tick(async (x: any) => { seen.push(x.id); });
  assert.deepEqual(seen, []);
  now += 3600000;
  await follow.tick(async (x: any) => { seen.push(x.id); });
  assert.deepEqual(seen, [item.id]);
  await createFollowUps(vault, () => now).tick(async (x: any) => { seen.push(x.id); });
  assert.deepEqual(seen, [item.id]);
  await follow.apply({ action: 'pause', id: item.id });
  now += 86400000;
  await follow.tick(async (x: any) => { seen.push(x.id); });
  assert.deepEqual(seen, [item.id]);
  await follow.apply({ action: 'resume', id: item.id });
  await follow.apply({ action: 'remove', id: item.id });
  assert.deepEqual(await follow.list(), []);
});

test('failed delivery pauses across restart and malformed inputs are refused', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-follow-up-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const now = Date.parse('2030-01-01T00:00:00Z');
  const follow = createFollowUps(vault, () => now);
  await assert.rejects(follow.apply({ action: 'create', text: '', at: 'bad', repeat: 'weekly' }));
  const item = await follow.apply({ action: 'create', text: 'Review', at: '2030-01-01T00:00:01.000Z', repeat: 'once' });
  const due = createFollowUps(vault, () => now + 2000);
  await due.tick(async () => { throw new Error('offline'); });
  assert.equal((await createFollowUps(vault, () => now + 2000).list()).find((x: any) => x.id === item.id)?.paused, true);
  await assert.rejects(createFollowUps(vault, () => now + 2000).apply({ action: 'resume', id: item.id }), /uncertain|replac|interrupt|inspect/i);
  let calls = 0;
  await createFollowUps(vault, () => now + 2000).tick(async () => { calls++; });
  assert.equal(calls, 0);
});
