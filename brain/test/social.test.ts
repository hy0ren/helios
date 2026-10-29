import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rhythm, upcomingBirthdays, reachOut } from '../src/social.ts';

const p = (id: string, o: { last?: string; cadence?: number; bday?: string | null } = {}) =>
  ({ id, name: id, last: o.last ?? '', cadence: o.cadence ?? 30, bday: o.bday ?? null });

test('cadence 30 at 29, 30 and 60 days is ok, due and drifting', () => {
  assert.deepEqual(rhythm(p('a', { last: '2026-09-29' }), '2026-10-28'), { status: 'ok', days: 29 });
  assert.deepEqual(rhythm(p('a', { last: '2026-09-28' }), '2026-10-28'), { status: 'due', days: 30 });
  assert.deepEqual(rhythm(p('a', { last: '2026-08-29' }), '2026-10-28'), { status: 'drifting', days: 60 });
});

test('never contacted is drifting', () => {
  assert.equal(rhythm(p('a'), '2026-10-28').status, 'drifting');
});

test('a February 29 birthday shows on February 28 in 2027', () => {
  const r = upcomingBirthdays([p('a', { bday: '02-29' })], '2027-02-25');
  assert.deepEqual(r, [{ id: 'a', name: 'a', date: '2027-02-28' }]);
  assert.equal(upcomingBirthdays([p('a', { bday: '02-29' })], '2028-02-25')[0].date, '2028-02-29');
});

test('turns only when the birth year is known', () => {
  const r = upcomingBirthdays([p('y', { bday: '1996-11-01' }), p('n', { bday: '11-02' })], '2026-10-28');
  assert.deepEqual(r, [
    { id: 'y', name: 'y', date: '2026-11-01', turns: 30 },
    { id: 'n', name: 'n', date: '2026-11-02' },
  ]);
});

test('birthdays across the new year count within 7 days, later ones do not', () => {
  const r = upcomingBirthdays([p('a', { bday: '1990-01-02' }), p('b', { bday: '01-07' }), p('c', { bday: '12-29' })], '2026-12-30');
  assert.deepEqual(r, [{ id: 'a', name: 'a', date: '2027-01-02', turns: 37 }]);
});

test('reachOut caps at 5 and puts a birthday first', () => {
  const people = [
    ...['d1', 'd2', 'd3', 'd4', 'd5'].map((id, i) => p(id, { last: `2026-0${i + 1}-01` })),
    p('never'),
    p('bday', { last: '2026-10-27', bday: '10-30' }),
    p('fine', { last: '2026-10-20' }),
  ];
  const r = reachOut(people, '2026-10-28');
  assert.equal(r.length, 5);
  assert.equal(r[0].id, 'bday');
  assert.deepEqual(r.slice(1).map(x => x.id), ['d1', 'd2', 'd3', 'd4']);
  assert.ok(r.every(x => x.why));
});

test('reachOut sorts drifting people by how far past their goal they are, whatever the input order', () => {
  const people = [p('near', { last: '2026-08-20' }), p('far', { last: '2026-01-01' }), p('mid', { last: '2026-05-01' })];
  assert.deepEqual(reachOut(people, '2026-10-28').map(x => x.id), ['far', 'mid', 'near']);
});
