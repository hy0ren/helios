import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { ingestHealth } from '../src/connectors/health.ts';

const FIXTURE = JSON.parse(await readFile(new URL('./fixtures/health-auto-export.json', import.meta.url), 'utf8'));
async function setup() {
  const vault = new Vault(join(await mkdtemp(join(tmpdir(), 'health-')), 'Helios')); await vault.ensureLayout();
  return vault;
}

test('Health Auto Export JSON becomes daily Wellness notes; sleep counts toward the wake-up date', async () => {
  const vault = await setup();
  const r = await ingestHealth(vault, FIXTURE);
  assert.deepEqual(r, { days: ['2026-10-19', '2026-10-20'], workouts: 1, ignored: ['vo2_max_mystery_metric'] });
  const d19 = (await vault.read('Pillars/Wellness/Daily/2026-10-19.md')).fm as any, d20 = (await vault.read('Pillars/Wellness/Daily/2026-10-20.md')).fm as any;
  assert.equal(d19.steps, 9123);
  assert.equal(d19.sleepMin, undefined, 'the night of the 19th belongs to the 20th');
  assert.deepEqual([d20.sleepMin, d20.rhr, d20.hrv, d20.steps, d20.weightKg], [426, 51, 68.4, 812, 74.8]);
  assert.equal(d20.sensitivity, 'local');
  assert.deepEqual(d20.workouts, [{ key: '2026-10-20T06:02:00-05:00|Outdoor Run', type: 'Outdoor Run', start: '2026-10-20T06:02:00-05:00', min: 45, km: 8.37, kcal: 610 }]);
});

test('posting the same export twice changes nothing', async () => {
  const vault = await setup();
  await ingestHealth(vault, FIXTURE);
  const first = await vault.read('Pillars/Wellness/Daily/2026-10-20.md');
  await ingestHealth(vault, FIXTURE);
  const again = await vault.read('Pillars/Wellness/Daily/2026-10-20.md');
  const { updated: a, ...x } = first.fm, { updated: b, ...y } = again.fm;
  assert.deepEqual(y, x);
  assert.equal((again.fm as any).workouts.length, 1);
});

test('a later export keeps what Daniel and other sources wrote to the day', async () => {
  const vault = await setup();
  await ingestHealth(vault, FIXTURE);
  const n = await vault.read('Pillars/Wellness/Daily/2026-10-20.md');
  await vault.write(n.path, { ...n.fm, mood: 4, routines: ['morning:SPF'] } as never, 'Felt good.\n');
  await ingestHealth(vault, { data: { metrics: [{ name: 'step_count', units: 'count', data: [{ date: '2026-10-20 00:00:00 -0500', qty: 10400 }] }] } });
  const after = await vault.read('Pillars/Wellness/Daily/2026-10-20.md');
  assert.deepEqual([(after.fm as any).steps, (after.fm as any).mood, (after.fm as any).rhr, after.body], [10400, 4, 51, 'Felt good.\n']);
});

test('malformed input is refused', async () => {
  const vault = await setup();
  await assert.rejects(ingestHealth(vault, { nope: 1 }), /Health Auto Export/);
  await assert.rejects(ingestHealth(vault, { data: { metrics: [{ name: 'step_count', data: [{ date: '../../etc', qty: 1 }] }] } }), /Health Auto Export/);
});
