import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLifecycle } from '../src/restarts.ts';
import { createHealth } from '../src/health.ts';

const T = (m: number) => new Date(Date.UTC(2026, 11, 15, 12, m)).toISOString();
const dir = () => mkdtemp(join(tmpdir(), 'restarts-'));

test('the first start has no history; a clean stop then start is a plain restart', async () => {
  const d = await dir();
  const a = await startLifecycle({ dir: d, now: () => T(0) });
  assert.deepEqual([a.lastRestart.kind, a.crashes24h], ['first', 0]);
  await a.markClean();
  const b = await startLifecycle({ dir: d, now: () => T(5) });
  assert.deepEqual([b.lastRestart.kind, b.lastRestart.at, b.crashes24h], ['restart', T(5), 0]);
});

test('a start after no clean stop is a crash, with the last line of brain.err.log written since', async () => {
  const d = await dir(), err = join(d, 'brain.err.log');
  await startLifecycle({ dir: d, now: () => T(0), errLog: err });
  await writeFile(err, 'old noise\nTypeError: x is not a function\n\n');
  await utimes(err, new Date(T(2)), new Date(T(2)));
  const b = await startLifecycle({ dir: d, now: () => T(5), errLog: err });
  assert.deepEqual([b.lastRestart.kind, b.lastRestart.detail, b.crashes24h], ['crash', 'TypeError: x is not a function', 1]);
  const c = await startLifecycle({ dir: d, now: () => T(6), errLog: err });
  assert.deepEqual([c.lastRestart.kind, c.lastRestart.detail, c.crashes24h], ['crash', undefined, 2], 'an old error line is not blamed on a newer crash');
});

test('crashes older than a day stop counting', async () => {
  const d = await dir();
  await startLifecycle({ dir: d, now: () => T(0) });
  await startLifecycle({ dir: d, now: () => T(1) });   // a crash at T1
  const later = await startLifecycle({ dir: d, now: () => new Date(Date.parse(T(0)) + 2 * 86_400_000).toISOString() });
  assert.equal(later.crashes24h, 1, 'only the crash the later start itself found');
});

test('a damaged record starts fresh instead of stopping the brain', async () => {
  const d = await dir(); await writeFile(join(d, 'lifecycle.json'), '{nope');
  assert.equal((await startLifecycle({ dir: d, now: () => T(0) })).lastRestart.kind, 'first');
});

test('health reports the restart record', async () => {
  const d = await dir(), l = await startLifecycle({ dir: d, now: () => T(0) });
  const h = await createHealth(async () => true, '1', T(0), undefined, l)();
  assert.deepEqual(h.restarts, { kind: 'first', at: T(0), crashes24h: 0 });
});

test('crash diagnostics keep error categories and remove sensitive current and historic log text', async () => {
  const d = await dir(), err = join(d,'brain.err.log'), file=join(d,'lifecycle.json');
  const secret='PRIVATE_CONTENT';
  await writeFile(file,JSON.stringify({startedAt:T(0),clean:false,crashes:[{at:T(0),detail:secret}]}));
  await writeFile(err,'Error: /private/'+secret+'?key='+secret);
  await utimes(err,new Date(T(2)),new Date(T(2)));
  const record=await startLifecycle({dir:d,now:()=>T(5),errLog:err});
  assert.equal(record.lastRestart.detail,'Error');
  assert.doesNotMatch(await (await import('node:fs/promises')).readFile(file,'utf8'),/PRIVATE_CONTENT/);
});
