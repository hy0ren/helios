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

test('yearly goals: refunds net against spending, training goals count activities, leap years have 366 days', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-review-y-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  await vault.write('System/Goals.md', { id: 'goals', type: 'goals', sensitivity: 'local', source: { kind: 'user', ref: 'goals' },
    goals: [{ id: 'dine', label: 'Dining', target: 1000, unit: 'dollars', source: 'transactions', category: 'Food' }, { id: 'miles', label: 'Run 1,200 miles', target: 1200, unit: 'miles', source: 'training', category: 'Run' }] }, '');
  const reviews = createReviews({ vault, sources: {
    transactions: async () => [{ date: '2028-03-01', category: 'Food', amount: -100 }, { date: '2028-03-02', category: 'Food', amount: 30 }],
    events: async () => [],
    activities: async () => [{ sport: 'Run', start: '2028-05-01T07:00:00Z', distM: 16093.44, durS: 3600 }, { sport: 'Bike', start: '2028-05-02T07:00:00Z', distM: 40000, durS: 3600 }],
  } as never });
  const y = await reviews.writeYearly('2028-12-31');
  assert.match(y.body, /^Day 366 of 366\./);
  assert.deepEqual((y.fm.goals as any[]).map(g => [g.id, g.actual]), [['dine', 70], ['miles', 10]]);
});

test('weekly spending nets a refund against its category; a limit goal under its line is on pace', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-review-w-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  await vault.write('System/Goals.md', { id: 'goals', type: 'goals', sensitivity: 'local', source: { kind: 'user', ref: 'goals' },
    goals: [{ id: 'dine', label: 'Dining under $1,000', target: 1000, unit: 'dollars', source: 'transactions', category: 'Food', limit: true },
      { id: 'fun', label: 'Fun under $100', target: 100, unit: 'dollars', source: 'transactions', category: 'Fun', limit: true }] }, '');
  const reviews = createReviews({ vault, sources: {
    transactions: async () => [{ date: '2026-10-27', category: 'Food', amount: -100 }, { date: '2026-10-28', category: 'Food', amount: 30 }, { date: '2026-10-28', category: 'Fun', amount: -90 }],
    events: async () => [],
  } });
  assert.deepEqual((await reviews.writeWeekly('2026-10-28')).fm.spending, [{ category: 'Food', spent: 70, budget: null }, { category: 'Fun', spent: 90, budget: null }]);
  const y = await reviews.writeYearly('2026-10-28');
  assert.deepEqual((y.fm.goals as any[]).map(g => g.status), ['on pace', 'over']);
  assert.match(y.body, /Dining under \$1,000: 70 of 1000 dollars, on pace/);
});

test('ISO week labels hold across the DST change (run with TZ=America/New_York)', () => {
  assert.equal(weekOf('2026-03-16').label, '2026-W12');
  assert.equal(weekOf('2026-03-23').label, '2026-W13');
});

test('a hand-typed budget string counts as a number, and a net refund is zero spend, not a positive one', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-review-n-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  await vault.write('System/Goals.md', { id: 'goals', type: 'goals', sensitivity: 'local', source: { kind: 'user', ref: 'goals' }, weeklyBudget: { Food: '100', Fun: 'lots' },
    goals: [{ id: 'dine', label: 'Dining', target: 1000, unit: 'dollars', source: 'transactions', category: 'Food' }] }, '');
  const spend = createReviews({ vault, sources: {
    transactions: async () => [{ date: '2026-10-27', category: 'Food', amount: -60 }], events: async () => [] } });
  assert.deepEqual((await spend.writeWeekly('2026-10-28')).fm.spending, [{ category: 'Food', spent: 60, budget: 100 }]);
  const refund = createReviews({ vault, sources: {
    transactions: async () => [{ date: '2026-10-27', category: 'Food', amount: 30 }], events: async () => [] } });
  const y = await refund.writeYearly('2026-10-28');
  assert.equal((y.fm.goals as any[])[0].actual, 0);
});
