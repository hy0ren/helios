import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHealth } from '../src/health.ts';

test('health flags code on disk that is newer than the running brain', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-code-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'voice'));
  const file = join(dir, 'voice/turn.ts'), started = new Date('2026-11-01T00:00:00Z');
  await writeFile(file, '');
  const check = (startedAt: string, code?: string) => createHealth(async () => true, '1', startedAt, code)();
  await utimes(file, started, new Date(started.getTime() - 1000));
  assert.equal((await check(started.toISOString(), dir)).restartNeeded, false);
  await utimes(file, started, new Date(started.getTime() + 1000));
  assert.equal((await check(started.toISOString(), dir)).restartNeeded, true, 'nested edit after start');
  assert.equal((await check(started.toISOString())).restartNeeded, false, 'no code folder to watch');
  assert.equal((await check(started.toISOString(), join(dir, 'gone'))).restartNeeded, false, 'an unreadable folder never warns');
});
