import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { backupStatus } from '../src/backup-status.ts';

test('Studio reports stale, failed and interrupted backups without exposing logs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'backup-status-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'backup-status'), at = '2026-12-10T03:00:00Z', now = Date.parse(at);
  assert.deepEqual(await backupStatus(dir), { state: 'unknown' });
  await writeFile(file, at + ' ok\n');
  assert.deepEqual(await backupStatus(dir, now), { state: 'ok', at });
  assert.deepEqual(await backupStatus(dir, now + 36 * 3600000), { state: 'overdue', at });
  await writeFile(file, at + ' running\n');
  assert.deepEqual(await backupStatus(dir, now), { state: 'running', at });
  assert.deepEqual(await backupStatus(dir, now + 8 * 3600000), { state: 'overdue', at });
  await writeFile(file, at + ' failed\n');
  assert.deepEqual(await backupStatus(dir, now), { state: 'failed', at });
  await writeFile(file, at + ' failed private path\n');
  assert.deepEqual(await backupStatus(dir, now), { state: 'unknown' });
  await rm(file);
  await writeFile(join(dir, 'other'), at + ' ok\n');
  await symlink('other', file);
  assert.deepEqual(await backupStatus(dir, now), { state: 'unknown' });
});
