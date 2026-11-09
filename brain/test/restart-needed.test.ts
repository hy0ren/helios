import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { createHealth } from '../src/health.ts';

test('a slow internet check never holds up health, and only one runs at a time', async () => {
  let calls = 0, finish!: (ok: boolean) => void;
  const health = createHealth(() => { calls++; return new Promise<boolean>(ok => { finish = ok; }); }, '1');
  const began = performance.now(), [first] = await Promise.all([health(), health()]);
  assert.ok(performance.now() - began < 1000); assert.equal(calls, 1); assert.equal(first.internet, true, 'assumed up until the first answer');
  finish(false); await new Promise(r => setTimeout(r));
  assert.equal((await health()).internet, false);
});

test('a quick internet check is reported on the first call', async () => {
  assert.equal((await createHealth(async () => false, '1')()).internet, false);
});

test('a slow first connection is not read as no internet', () => {
  assert.ok(getDefaultAutoSelectFamilyAttemptTimeout() >= 1000);
});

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
