import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromGoogle, toGoogle, eventRecord, eventId, calendarsFrom, validEvent, occurrences, eventsBetween, type CalendarEvent } from '../src/calendar.ts';
import { localDay } from '../src/dates.ts';

const cal = { googleId: 'primary', name: 'Daniel', cal: 'personal' as const };
// What Google returns after an insert: our body plus its identity fields.
const google = (ev: CalendarEvent, id: string) => ({ id, etag: '"1"', updated: '2026-10-28T12:00:00Z', status: 'confirmed', ...toGoogle(ev) });
const roundTrip = (ev: CalendarEvent, id = 'g1') => {
  const note = fromGoogle(google(ev, id), cal)!;
  return eventRecord({ path: note.path, fm: note.fm, body: note.body } as any) as any;
};

test('timed, all-day and weekly recurring events round-trip through Google JSON', () => {
  const timed: CalendarEvent = { date: '2026-11-03', s: 9 * 60 + 30, e: 11 * 60, allDay: false, title: 'Dentist', cal: 'personal', loc: 'Main St', notes: 'Bring card', repeat: 'none' };
  const allDay: CalendarEvent = { date: '2026-12-24', s: null, e: null, allDay: true, title: 'Holiday', cal: 'personal', loc: '', notes: '', repeat: 'none' };
  const weekly: CalendarEvent = { date: '2026-11-02', s: 18 * 60, e: 19 * 60, allDay: false, title: 'Long run', cal: 'personal', loc: '', notes: '', repeat: 'weekly' };
  for (const ev of [timed, allDay, weekly]) {
    const r = roundTrip(ev); const { id, createdAt, updatedAt, provenance, on, ...wire } = r;
    assert.deepEqual(wire, ev); assert.match(id, /^ev-[0-9a-f]{32}$/);
  }
  assert.deepEqual(toGoogle(allDay).end, { date: '2026-12-25' }); assert.deepEqual(toGoogle(weekly).recurrence, ['RRULE:FREQ=WEEKLY']);
  const note = fromGoogle(google(timed, 'g1'), cal)!;
  assert.equal(note.path, `Calendar/2026/11/${note.id}.md`); assert.equal(note.fm.sensitivity, 'summary'); assert.equal(note.fm.etag, '"1"');
});

test('a cancelled event maps to deletion; ids are per calendar', () => {
  assert.equal(fromGoogle({ id: 'g1', status: 'cancelled' }, cal), null);
  assert.notEqual(eventId('primary', 'g1'), eventId('work', 'g1'));
});

test('calendar config is explicit; invalid edits are rejected', () => {
  assert.deepEqual(calendarsFrom(undefined), []);
  assert.deepEqual(calendarsFrom({ fm: { calendars: [{ googleId: 'a', name: 'A', cal: 'school' }, { googleId: 'b', name: 'B', cal: 'work' }] } } as any), [{ googleId: 'a', name: 'A', cal: 'school' }]);
  assert.equal(validEvent({ date: '2026-11-03', s: 600, e: 500, allDay: false, title: 'x', cal: 'personal', loc: '', notes: '', repeat: 'none' }), false);
  assert.equal(validEvent({ date: '2026-11-03', s: null, e: null, allDay: true, title: 'x', cal: 'personal', loc: '', notes: '', repeat: 'none' }), true);
});

test('attendee emails are stored lowercased, without the calendar owner (R11)', () => {
  const g = { ...google({ date: '2026-11-03', s: 600, e: 660, allDay: false, title: 'Lunch', cal: 'personal', loc: '', notes: '', repeat: 'none' }, 'g1'),
    attendees: [{ email: 'daniel@example.com', self: true }, { email: ' Alex@Example.com ' }, { displayName: 'no email' }] };
  assert.deepEqual(fromGoogle(g, cal)!.fm.attendees, ['alex@example.com']);
  const r = eventRecord({ path: 'x', fm: fromGoogle(g, cal)!.fm, body: '' } as any) as any;
  assert.equal(r.attendees, undefined, 'the wire record does not change');
});

test('timed notes keep the canonical end instant while the wire retains clipped local minutes', () => {
  for (const end of ['2026-10-28T03:00:00Z', '2026-10-30T02:30:15+09:00']) {
    const note = fromGoogle({ id: end, summary: 'Trip', start: { dateTime: '2026-10-27T00:00:00Z' }, end: { dateTime: end } }, cal)!;
    assert.equal(note.fm.endAt, new Date(end).toISOString());
    assert.equal(note.fm.e, 1440);
    assert.equal((eventRecord({ ...note } as any) as any).endAt, undefined);
  }
});

const series = (rule: string[], date = '2026-11-03', extra: object = {}) => fromGoogle({ id: 's', status: 'confirmed', summary: 'S', start: { dateTime: `${date}T09:00:00` }, end: { dateTime: `${date}T10:00:00` }, recurrence: rule, ...extra }, { googleId: 'primary', name: 'D', cal: 'personal' })!.fm;
test('a repeating event falls on the days its Google rule says', () => {
  const on = (rule: string[], from: string, to: string, date?: string) => occurrences(series(rule, date), from, to);
  assert.deepEqual(on(['RRULE:FREQ=WEEKLY;BYDAY=TU,TH'], '2026-11-01', '2026-11-13'), ['2026-11-03', '2026-11-05', '2026-11-10', '2026-11-12']);
  assert.deepEqual(on(['RRULE:FREQ=WEEKLY;INTERVAL=2'], '2026-11-01', '2026-12-05'), ['2026-11-03', '2026-11-17', '2026-12-01']);
  assert.deepEqual(on(['RRULE:FREQ=WEEKLY;UNTIL=20261111T080000Z'], '2026-11-01', '2026-12-31'), ['2026-11-03', '2026-11-10']);
  assert.deepEqual(on(['RRULE:FREQ=DAILY;COUNT=3'], '2026-11-04', '2026-12-31'), ['2026-11-04', '2026-11-05']);
  assert.deepEqual(on(['RRULE:FREQ=DAILY;COUNT=3', 'EXDATE;TZID=America/Los_Angeles:20261104T090000'], '2026-11-01', '2026-12-31'), ['2026-11-03', '2026-11-05']);
  assert.deepEqual(on(['RRULE:FREQ=MONTHLY;BYDAY=1TU'], '2026-11-01', '2027-01-31'), ['2026-11-03', '2026-12-01', '2027-01-05']);
  assert.deepEqual(on(['RRULE:FREQ=MONTHLY;BYDAY=-1FR'], '2026-11-01', '2026-12-31', '2026-11-27'), ['2026-11-27', '2026-12-25']);
  assert.deepEqual(on(['RRULE:FREQ=MONTHLY'], '2027-01-01', '2027-03-31', '2026-12-31'), ['2027-01-31', '2027-03-31']);
  assert.deepEqual(on(['RRULE:FREQ=YEARLY'], '2027-01-01', '2028-12-31'), ['2027-11-03', '2028-11-03']);
  assert.deepEqual(on([], '2026-11-01', '2026-12-31'), ['2026-11-03']);
  assert.deepEqual(on(['RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1'], '2026-11-01', '2026-12-31'), ['2026-11-03'], 'a rule Helios cannot read shows once, never on wrong days');
});
test('a repeating record lists its days, and a day’s events include it', () => {
  const today = localDay(new Date()), fm: any = series(['RRULE:FREQ=DAILY'], '2026-01-01');
  const rec: any = eventRecord({ path: 'Calendar/x.md', fm, body: '' } as any);
  assert.ok(rec.on.includes(today));
  assert.deepEqual(eventsBetween([rec, { id: 'one', date: today }] as any, today, today).map((e: any) => [e.id, e.date]), [[fm.id, today], ['one', today]]);
  assert.equal('on' in (eventRecord({ path: 'Calendar/x.md', fm: series([]), body: '' } as any) as any), false);
});
