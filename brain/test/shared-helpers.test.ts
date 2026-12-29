import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createQueue } from '../src/queue.ts';
import { readBounded } from '../src/read-bounded.ts';
import { writeAtomic } from '../src/write-atomic.ts';

test('createQueue runs jobs one at a time, in order, past a failed one', async () => {
  const run = createQueue(), seen: string[] = [];
  const job = (name: string, ms: number, fail = false) => run(async () => { seen.push(`+${name}`); await new Promise(r => setTimeout(r, ms)); seen.push(`-${name}`); if (fail) throw new Error(name); return name; });
  const a = job('a', 10), b = job('b', 5, true), c = job('c', 0);
  await assert.rejects(b, /^Error: b$/);
  assert.deepEqual([await a, await c], ['a', 'c']);
  assert.deepEqual(seen, ['+a', '-a', '+b', '-b', '+c', '-c']);
});

test('writeAtomic replaces the file with the mode asked for and leaves no tmp file, even when it fails', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'write-atomic-')); t.after(() => rm(dir, { recursive: true, force: true }));
  await writeAtomic(join(dir, 'a'), 'one'); await writeAtomic(join(dir, 'a'), 'two', 0o600);
  assert.equal(await readFile(join(dir, 'a'), 'utf8'), 'two'); assert.equal((await stat(join(dir, 'a'))).mode & 0o777, 0o600);
  await mkdir(join(dir, 'folder'));
  await assert.rejects(writeAtomic(join(dir, 'folder'), 'x'));
  assert.deepEqual((await readdir(dir)).sort(), ['a', 'folder']);
});

test('readBounded returns the body up to the limit; past it, it throws and cancels the download', async () => {
  let cancelled = false;
  const body = () => new ReadableStream<Uint8Array>({ pull(c) { c.enqueue(new Uint8Array(4)); }, cancel() { cancelled = true; } });
  await assert.rejects(readBounded(body(), 10, () => new Error('too big')), /too big/); assert.equal(cancelled, true);
  assert.equal((await readBounded(new Response('0123456789').body!, 10, () => new Error('too big'))).toString(), '0123456789');
});
