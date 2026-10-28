import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { pace, weekOf, dayOfYear, createReviews } from '../src/briefing/review.ts';

test('pace math: 1,200 miles by day 293', () => {
  assert.equal(dayOfYear('2026-10-20'), 293);
  assert.equal(pace(960, 1200, 293), 'on pace'); assert.equal(pace(900, 1200, 293), 'behind'); assert.equal(pace(null, 1200, 293), 'No data yet');
});

test('weeks run Monday to Sunday, local', () => {
  assert.deepEqual(weekOf('2026-10-28'), { start: '2026-10-26', end: '2026-11-01', label: '2026-W44' });
  assert.equal(weekOf('2026-11-01').start, '2026-10-26'); assert.equal(weekOf('2026-11-02').start, '2026-11-02');
  assert.equal(weekOf('2027-01-01').label, '2026-W53');
});

test('weekly totals spending against the budget; yearly shows No data yet for goals without data', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-review-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  await vault.write('System/Goals.md', { id: 'goals', type: 'goals', sensitivity: 'local', source: { kind: 'user', ref: 'goals' }, weeklyBudget: { Food: 100 },
    goals: [{ id: 'miles', label: 'Run 1,200 miles', target: 1200, unit: 'miles', source: 'training' }, { id: 'read', label: 'Read 20 books', target: 20, unit: 'books', source: 'manual', actual: 17 }] }, '');
  const seen: string[][] = [];
  const reviews = createReviews({ vault, sources: {
    transactions: async (from, to) => { seen.push([from, to]); return [{ date: '2026-10-27', category: 'Food', amount: -60 }, { date: '2026-10-28', category: 'Food', amount: -55.5 }, { date: '2026-10-28', category: 'Income', amount: 500 }]; },
    events: async () => [{}, {}],
  } });
  const weekly = await reviews.writeWeekly('2026-10-28');
  assert.equal(weekly.path, 'Briefings/Weekly/2026-W44.md'); assert.deepEqual(seen[0], ['2026-10-26', '2026-11-01']);
  assert.deepEqual(weekly.fm.spending, [{ category: 'Food', spent: 115.5, budget: 100 }]); assert.match(weekly.body, /Food: \$115\.50 of \$100\.00 \(over\)/);
  const yearly = await reviews.writeYearly('2026-10-20');
  assert.match(yearly.body, /^Day 293 of 365\./); assert.match(yearly.body, /Run 1,200 miles: No data yet/); assert.match(yearly.body, /Read 20 books: 17 of 20 books, on pace/);
});
