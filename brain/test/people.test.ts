import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { syncPeople, hangoutsFromCalendar, peopleNotes, addPerson } from '../src/people.ts';
import { fromGoogle, eventRecord } from '../src/calendar.ts';
import { COLLECTIONS } from '../src/collections.ts';
import type { Contact } from '../src/connectors/contacts.ts';
import type { LastContact } from '../src/connectors/imessage.ts';

const mk = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'people-'));
  const vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout();
  return { vault, index: new Index(join(dir, 'i.db')) };
};
const alex: Contact = { contactId: 'C1', name: 'Alex Rivera', birthday: '1995-03-14', groups: ['Climbing'],
  phones: ['+15125550100', '(512) 555-0199'], emails: ['Alex@Example.com '] };
const msg = (at: string): LastContact => ({ at, fromMe: true, count90: 1 });
const run = (ctx: Awaited<ReturnType<typeof mk>>, contacts: Contact[], last: Map<string, LastContact> | null = null) =>
  syncPeople({ ...ctx, contacts: async () => contacts, lastContacts: async () => last });

test('first sync creates a local note with defaults and a wire record', async () => {
  const ctx = await mk();
  assert.deepEqual(await run(ctx, [alex]), { created: 1, updated: 0 });
  const n = await ctx.vault.read('People/Alex Rivera.md');
  assert.equal(n.fm.type, 'person'); assert.equal(n.fm.sensitivity, 'local');
  assert.deepEqual(n.fm.source, { kind: 'service', ref: 'contacts:C1' });
  assert.equal(n.fm.circle, 'Friendship'); assert.equal(n.fm.cadence, 30);
  assert.deepEqual([n.fm.bring, n.fm.log, n.fm.updates, n.fm.line], [[], [], [], '']);
  assert.deepEqual(n.fm.handles, ['+15125550100', '+15125550199', 'alex@example.com']);
  assert.equal(n.fm.bday, '1995-03-14'); assert.equal(n.fm.inContacts, true);
  const [p] = ctx.index.list('people') as any[];
  assert.equal(p.name, 'Alex Rivera'); assert.equal(p.ini, 'AR'); assert.equal(p.last, ''); assert.equal(p.cadence, 30);
  assert.deepEqual(p.provenance, { kind: 'service', ref: 'People/Alex Rivera.md' });
  assert.deepEqual(await run(ctx, [alex]), { created: 0, updated: 0 }, 'unchanged contacts write nothing');
});

test("a second sync keeps Daniel's fields", async () => {
  const ctx = await mk();
  await run(ctx, [alex]);
  const n = await ctx.vault.read('People/Alex Rivera.md');
  await ctx.vault.write(n.path, { ...n.fm, cadence: 14, circle: 'Family', bring: [['Trip', false]], log: [['2026-10-01', 'call', 'x']], romantic: true }, 'my notes');
  await run(ctx, [{ ...alex, groups: ['Climbing', 'Work'] }]);
  const after = await ctx.vault.read(n.path);
  assert.equal(after.fm.cadence, 14); assert.equal(after.fm.circle, 'Family'); assert.equal(after.fm.romantic, true);
  assert.deepEqual(after.fm.bring, [['Trip', false]]); assert.deepEqual(after.fm.log, [['2026-10-01', 'call', 'x']]);
  assert.deepEqual(after.fm.groups, ['Climbing', 'Work']); assert.equal(after.body, 'my notes');
});

test('a renamed contact updates name and keeps the note path, cadence, bring and log', async () => {
  const ctx = await mk();
  await run(ctx, [alex]);
  const n = await ctx.vault.read('People/Alex Rivera.md');
  await ctx.vault.write(n.path, { ...n.fm, cadence: 7, bring: [['Book', true]], log: [['2026-10-02', 'hangout', 'Lunch']] }, n.body);
  assert.deepEqual(await run(ctx, [{ ...alex, name: 'Alex Rivera-Stone' }]), { created: 0, updated: 1 });
  const notes = await ctx.vault.list('People');
  assert.deepEqual(notes.map(x => x.path), ['People/Alex Rivera.md']);
  const fm = notes[0].fm;
  assert.equal(fm.name, 'Alex Rivera-Stone'); assert.equal(fm.id, n.fm.id); assert.equal(fm.cadence, 7);
  assert.deepEqual(fm.bring, [['Book', true]]); assert.deepEqual(fm.log, [['2026-10-02', 'hangout', 'Lunch']]);
});

test('three handles of one contact give one note with the latest lastContact', async () => {
  const ctx = await mk();
  const last = new Map([
    ['+15125550100', msg('2026-10-01T10:00:00.000Z')],
    ['+15125550199', msg('2026-10-20T10:00:00.000Z')],
    ['alex@example.com', msg('2026-10-10T10:00:00.000Z')],
    ['+19995550000', msg('2026-10-27T10:00:00.000Z')],
  ]);
  await run(ctx, [alex], last);
  const notes = await ctx.vault.list('People');
  assert.equal(notes.length, 1);
  assert.deepEqual(notes[0].fm.lastContact, { at: '2026-10-20T10:00:00.000Z', via: 'imessage' });
  const [p] = ctx.index.list('people') as any[];
  assert.equal(p.lastWhat, 'Message'); assert.equal(p.verb, 'talked');
  assert.match(p.last, /^\d{4}-\d{2}-\d{2}$/);
});

test('a newer manual or calendar lastContact beats an older iMessage one; a newer message replaces it', async () => {
  const ctx = await mk();
  await run(ctx, [alex]);
  const n = await ctx.vault.read('People/Alex Rivera.md');
  await ctx.vault.write(n.path, { ...n.fm, lastContact: { at: '2026-10-25T18:00:00.000Z', via: 'calendar' } }, n.body);
  await run(ctx, [alex], new Map([['+15125550100', msg('2026-10-20T10:00:00.000Z')]]));
  assert.deepEqual((await ctx.vault.read(n.path)).fm.lastContact, { at: '2026-10-25T18:00:00.000Z', via: 'calendar' });
  await run(ctx, [alex], new Map([['+15125550100', msg('2026-10-26T10:00:00.000Z')]]));
  assert.deepEqual((await ctx.vault.read(n.path)).fm.lastContact, { at: '2026-10-26T10:00:00.000Z', via: 'imessage' });
});

test('lastContact compares instants, not strings: offsets order correctly, unparseable is older', async () => {
  const ctx = await mk();
  await run(ctx, [alex]);
  const n = await ctx.vault.read('People/Alex Rivera.md');
  const later = { at: '2026-10-20T10:00:00-07:00', via: 'calendar' }; // 17:00Z
  await ctx.vault.write(n.path, { ...n.fm, lastContact: later }, n.body);
  await run(ctx, [alex], new Map([['+15125550100', msg('2026-10-20T12:00:00.000Z')]]));
  assert.deepEqual((await ctx.vault.read(n.path)).fm.lastContact, later);
  const bad = { at: 'someday', via: 'manual' };
  await ctx.vault.write(n.path, { ...n.fm, lastContact: bad }, n.body);
  await run(ctx, [alex], new Map([['+15125550100', msg('2026-10-20T12:00:00.000Z')]]));
  assert.deepEqual((await ctx.vault.read(n.path)).fm.lastContact, { at: '2026-10-20T12:00:00.000Z', via: 'imessage' }, 'unparseable counts as older');
  await run(ctx, [alex], new Map([['+15125550100', msg('garbage')]]));
  assert.deepEqual((await ctx.vault.read(n.path)).fm.lastContact, { at: '2026-10-20T12:00:00.000Z', via: 'imessage' }, 'unparseable message ignored');
});

test('without iMessage (null) contacts still import and keep their lastContact', async () => {
  const ctx = await mk();
  await run(ctx, [alex], new Map([['alex@example.com', msg('2026-10-10T10:00:00.000Z')]]));
  await run(ctx, [alex], null);
  assert.deepEqual((await ctx.vault.read('People/Alex Rivera.md')).fm.lastContact, { at: '2026-10-10T10:00:00.000Z', via: 'imessage' });
});

test('a person deleted from Contacts keeps their note with inContacts false, and comes back true', async () => {
  const ctx = await mk();
  const sam: Contact = { contactId: 'C2', name: 'Sam Lee', birthday: null, groups: [], phones: [], emails: [] };
  await run(ctx, [alex, sam]);
  assert.deepEqual(await run(ctx, [alex]), { created: 0, updated: 1 });
  const s = await ctx.vault.read('People/Sam Lee.md');
  assert.equal(s.fm.inContacts, false); assert.equal(s.fm.name, 'Sam Lee');
  await run(ctx, [alex, sam]);
  assert.equal((await ctx.vault.read('People/Sam Lee.md')).fm.inContacts, true);
});

test('two contacts with the same name get distinct paths; unsafe characters are replaced', async () => {
  const ctx = await mk();
  const twin = { ...alex, contactId: 'C9', phones: [], emails: [] };
  const odd: Contact = { contactId: 'C3', name: '../Jo/Smith: ok?', birthday: null, groups: [], phones: [], emails: [] };
  await run(ctx, [alex, twin, odd]);
  const paths = (await ctx.vault.list('People')).map(n => n.path);
  assert.equal(paths.length, 3);
  assert.ok(paths.includes('People/Alex Rivera.md'));
  assert.ok(paths.some(p => /^People\/Alex Rivera \([0-9a-f]{6}\)\.md$/.test(p)));
  assert.ok(paths.every(p => p.split('/').length === 2));
  assert.deepEqual(await run(ctx, [alex, twin, odd]), { created: 0, updated: 0 }, 'paths are stable across syncs');
});

test("a hand-written People note at the contact's path is never overwritten; the contact takes the hash suffix", async () => {
  const ctx = await mk();
  await ctx.vault.write('People/Alex Rivera.md', { id: 'mine', type: 'note', sensitivity: 'local', source: { kind: 'user', ref: 'obsidian' } }, 'My notes about Alex');
  await writeFile(await ctx.vault.resolve('People/Jo Park.md'), 'no frontmatter, just text');
  const jo: Contact = { contactId: 'C4', name: 'Jo Park', birthday: null, groups: [], phones: [], emails: [] };
  assert.deepEqual(await run(ctx, [alex, jo]), { created: 2, updated: 0 });
  const mine = await ctx.vault.read('People/Alex Rivera.md');
  assert.equal(mine.fm.type, 'note'); assert.equal(mine.body, 'My notes about Alex');
  assert.equal(await readFile(await ctx.vault.resolve('People/Jo Park.md'), 'utf8'), 'no frontmatter, just text');
  const people = ctx.index.list('people') as any[];
  assert.ok(people.some(p => /^People\/Alex Rivera \([0-9a-f]{6}\)\.md$/.test(p.provenance.ref)));
  assert.ok(people.some(p => /^People\/Jo Park \([0-9a-f]{6}\)\.md$/.test(p.provenance.ref)));
});

test('occupied primary and repeated hash paths preserve every note and allocate a stable free path', async () => {
  const ctx = await mk();
  await run(ctx, [jo]);
  const existing = await ctx.vault.read('People/Jo Park.md');
  await ctx.vault.write(existing.path, { ...existing.fm, cadence: 14, bring: [['Book', false]], romantic: true }, 'Keep my body');
  const suffix = createHash('sha256').update(alex.contactId).digest('hex').slice(0, 6);
  const occupied = [
    ['People/ALEX RIVERA.MD', 'raw handwritten primary'],
    [`People/alex rivera (${suffix}).md`, '---\nbroken: [\n---\nmalformed suffix'],
    [`People/Alex Rivera (${suffix}-2).md`, 'third occupied note'],
  ];
  for (const [path, body] of occupied) await writeFile(await ctx.vault.resolve(path), body);
  assert.deepEqual(await run(ctx, [alex, { ...jo, name: 'Jo Renamed' }]), { created: 1, updated: 1 });
  const record = (ctx.index.list('people') as any[]).find(p => p.name === alex.name);
  assert.equal(record.provenance.ref, `People/Alex Rivera (${suffix}-3).md`);
  for (const [path, body] of occupied) assert.equal(await readFile(await ctx.vault.resolve(path), 'utf8'), body);
  const after = await ctx.vault.read(existing.path);
  assert.equal(after.fm.id, existing.fm.id); assert.equal(after.body, 'Keep my body');
  assert.equal(after.fm.cadence, 14); assert.equal(after.fm.romantic, true); assert.deepEqual(after.fm.bring, [['Book', false]]);
  assert.deepEqual(await run(ctx, [{ ...jo, name: 'Jo Renamed' }, alex]), { created: 0, updated: 0 });
});

test('a literal suffixed contact name in the same batch cannot be overwritten', async () => {
  const ctx = await mk();
  const suffix = createHash('sha256').update(alex.contactId).digest('hex').slice(0, 6);
  const literal = { ...jo, name: `Alex Rivera (${suffix})` };
  await writeFile(await ctx.vault.resolve('People/Alex Rivera.md'), 'Daniel owns this');
  assert.deepEqual(await run(ctx, [literal, alex]), { created: 2, updated: 0 });
  const people = (await peopleNotes(ctx.vault)).notes.filter(n => n.fm.type === 'person');
  assert.equal(people.length, 2); assert.deepEqual(new Set(people.map(n => n.fm.contactId)), new Set([jo.contactId, alex.contactId]));
  const paths = new Map(people.map(n => [n.fm.contactId, n.path]));
  assert.deepEqual(await run(ctx, [alex, literal]), { created: 0, updated: 0 });
  assert.deepEqual(new Map((await peopleNotes(ctx.vault)).notes.filter(n => n.fm.type === 'person').map(n => [n.fm.contactId, n.path])), paths);
});

test('a plain Obsidian note in People (no frontmatter) breaks neither sync nor hangouts', async () => {
  const ctx = await mk();
  await writeFile(await ctx.vault.resolve('People/plain.md'), 'just text');
  assert.deepEqual(await run(ctx, [alex]), { created: 1, updated: 0 });
  assert.deepEqual(await hangoutsFromCalendar({ ...ctx, now: () => Date.parse('2026-10-28T12:00:00Z') }), { updated: 0 });
});

test('a person note moved into a subfolder is updated in place, not duplicated', async () => {
  const ctx = await mk();
  await run(ctx, [alex]);
  await mkdir(join(ctx.vault.root, 'People', 'College'));
  await rename(join(ctx.vault.root, 'People', 'Alex Rivera.md'), join(ctx.vault.root, 'People', 'College', 'Alex Rivera.md'));
  assert.deepEqual(await run(ctx, [{ ...alex, groups: ['Climbing', 'Work'] }]), { created: 0, updated: 1 });
  const moved = await ctx.vault.read('People/College/Alex Rivera.md');
  assert.deepEqual(moved.fm.groups, ['Climbing', 'Work']);
  await assert.rejects(ctx.vault.read('People/Alex Rivera.md'), { code: 'ENOENT' });
});

test('people mapper fills the Person wire shape from a sparse note', () => {
  const r = COLLECTIONS.people.toRecord({ path: 'People/x.md', body: '', fm: { id: 'p1', type: 'person', sensitivity: 'local',
    source: { kind: 'service', ref: 'contacts:x' }, created: 'c', updated: 'u', name: 'jo',
    lastContact: { at: '2026-10-20T11:00:00.000Z', via: 'calendar' } } }) as any; // 20 Oct from UTC-11 to UTC+12
  assert.equal(r.last, '2026-10-20', 'local YYYY-MM-DD');
  assert.deepEqual({ ...r, last: undefined }, { id: 'p1', name: 'jo', ini: 'J', circle: 'Friendship', groups: [], verb: 'saw', line: '',
    last: undefined, lastWhat: 'Hangout', cadence: 30, bday: null, bring: [], updates: [], log: [], romantic: false, inContacts: true, relation: '', since: null,
    createdAt: 'c', updatedAt: 'u', provenance: { kind: 'service', ref: 'People/x.md' } });
  const e = COLLECTIONS.people.toRecord({ path: 'People/y.md', body: '', fm: { id: 'p2', name: '\u{1F600}x zed' } }) as any;
  assert.equal(e.ini, '\u{1F600}Z', 'initials take whole code points');
});

const cal = { googleId: 'primary', name: 'Daniel', cal: 'social' as const };
const addEvent = async (ctx: Awaited<ReturnType<typeof mk>>, id: string, title: string, start: string, end: string, attendees: string[] = []) => {
  const m = fromGoogle({ id, summary: title, start: { dateTime: start }, end: { dateTime: end },
    attendees: [{ email: 'me@example.com', self: true }, ...attendees.map(email => ({ email }))] }, cal)!;
  const note = await ctx.vault.write(m.path, m.fm as never, m.body);
  ctx.index.upsert('events', eventRecord(note), note);
};
const jo: Contact = { contactId: 'C4', name: 'Jo Park', birthday: null, groups: [], phones: [], emails: ['jo@example.com'] };
const alexB: Contact = { contactId: 'C5', name: 'Alex Moreno', birthday: null, groups: [], phones: [], emails: [] };
const NOW = Date.parse('2026-10-28T12:00:00Z');
const person = async (ctx: Awaited<ReturnType<typeof mk>>, rel: string) => (await ctx.vault.read(rel)).fm as any;

test('an attendee email match updates lastContact and logs the hangout', async () => {
  const ctx = await mk();
  await run(ctx, [jo]);
  await addEvent(ctx, 'e1', 'Climbing', '2026-10-20T18:00:00Z', '2026-10-20T20:00:00Z', ['JO@example.com']);
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  const fm = await person(ctx, 'People/Jo Park.md');
  assert.deepEqual(fm.lastContact, { at: '2026-10-20T20:00:00.000Z', via: 'calendar' });
  assert.equal(fm.log.length, 1);
  assert.deepEqual(fm.log[0].slice(1), ['hangout', 'Climbing']);
  assert.match(fm.log[0][0], /^2026-10-2\d$/);
  const [p] = ctx.index.list('people') as any[];
  assert.equal(p.lastWhat, 'Hangout'); assert.equal(p.verb, 'saw');
});

test('a name in the title counts: full name always, first name only when unique', async () => {
  const ctx = await mk();
  await run(ctx, [alex, alexB, jo]);
  await addEvent(ctx, 'e1', 'Dinner with Alex', '2026-10-20T18:00:00Z', '2026-10-20T20:00:00Z');
  await addEvent(ctx, 'e2', 'coffee w/ alex moreno', '2026-10-21T18:00:00Z', '2026-10-21T19:00:00Z');
  await addEvent(ctx, 'e3', 'Jo + Jordan run', '2026-10-22T18:00:00Z', '2026-10-22T19:00:00Z');
  await addEvent(ctx, 'e4', 'Joanna party', '2026-10-23T18:00:00Z', '2026-10-23T19:00:00Z');
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  assert.equal((await person(ctx, 'People/Alex Rivera.md')).lastContact, undefined, 'shared first name does not match');
  assert.deepEqual((await person(ctx, 'People/Alex Moreno.md')).log.map((l: string[]) => l[2]), ['coffee w/ alex moreno']);
  assert.deepEqual((await person(ctx, 'People/Jo Park.md')).log.map((l: string[]) => l[2]), ['Jo + Jordan run'], 'whole words only');
});

test('the same event processed twice adds one log line, even after a title edit', async () => {
  const ctx = await mk();
  await run(ctx, [jo]);
  await addEvent(ctx, 'e1', 'Lunch', '2026-10-20T18:00:00Z', '2026-10-20T19:00:00Z', ['jo@example.com']);
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  await addEvent(ctx, 'e1', 'Lunch with Jo', '2026-10-20T18:00:00Z', '2026-10-20T19:00:00Z', ['jo@example.com']);
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  assert.equal((await person(ctx, 'People/Jo Park.md')).log.length, 1);
});

test('a future or ongoing event changes nothing; an older hangout logs but keeps a newer lastContact', async () => {
  const ctx = await mk();
  await run(ctx, [jo], new Map([['jo@example.com', msg('2026-10-25T10:00:00.000Z')]]));
  await addEvent(ctx, 'e1', 'Trip', '2026-10-30T18:00:00Z', '2026-10-30T19:00:00Z', ['jo@example.com']);
  await addEvent(ctx, 'e2', 'Call', '2026-10-28T11:00:00Z', '2026-10-28T13:00:00Z', ['jo@example.com']);
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  let fm = await person(ctx, 'People/Jo Park.md');
  assert.deepEqual(fm.log, []); assert.deepEqual(fm.lastContact, { at: '2026-10-25T10:00:00.000Z', via: 'imessage' });
  await addEvent(ctx, 'e3', 'Lunch', '2026-10-10T18:00:00Z', '2026-10-10T19:00:00Z', ['jo@example.com']);
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  fm = await person(ctx, 'People/Jo Park.md');
  assert.equal(fm.log.length, 1); assert.deepEqual(fm.lastContact, { at: '2026-10-25T10:00:00.000Z', via: 'imessage' });
  assert.equal(fm.sensitivity, 'local');
});

test('unique common-word names require social context, with word boundaries and capitalization', async () => {
  const ctx = await mk();
  const will: Contact = { contactId: 'C6', name: 'Will Tran', birthday: null, groups: [], phones: [], emails: [] };
  const sam: Contact = { contactId: 'C7', name: 'Sam Ortiz', birthday: null, groups: [], phones: [], emails: [] };
  const grace = { ...jo, contactId: 'C8', name: 'Grace Lee', emails: [] };
  await run(ctx, [will, sam, grace]);
  await addEvent(ctx, 'w1', 'Will call bank', '2026-10-20T18:00:00Z', '2026-10-20T19:00:00Z');
  await addEvent(ctx, 'w2', 'Coffee with Will', '2026-10-21T18:00:00Z', '2026-10-21T19:00:00Z');
  await addEvent(ctx, 's1', 'sam plumber visit', '2026-10-22T18:00:00Z', '2026-10-22T19:00:00Z');
  await addEvent(ctx, 's2', 'review samples', '2026-10-23T18:00:00Z', '2026-10-23T19:00:00Z');
  await addEvent(ctx, 'g1', 'Grace period ends', '2026-10-20T18:00:00Z', '2026-10-20T19:00:00Z');
  await addEvent(ctx, 'g2', 'Dinner with Grace', '2026-10-21T18:00:00Z', '2026-10-21T19:00:00Z');
  await addEvent(ctx, 'w4', 'Coffee with William', '2026-10-21T18:00:00Z', '2026-10-21T19:00:00Z');
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  assert.deepEqual((await person(ctx, 'People/Will Tran.md')).log.map((l: any) => l[2]), ['Coffee with Will']);
  assert.deepEqual((await person(ctx, 'People/Grace Lee.md')).log.map((l: any) => l[2]), ['Dinner with Grace']);
  assert.equal((await person(ctx, 'People/Sam Ortiz.md')).log.length, 0, 'a lowercase word or a name inside another word does not count');
  await addEvent(ctx, 's3', 'Lunch with Sam', '2026-10-24T18:00:00Z', '2026-10-24T19:00:00Z');
  await addEvent(ctx, 'w3', 'Coffee with Will Tran', '2026-10-25T18:00:00Z', '2026-10-25T19:00:00Z');
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  assert.deepEqual((await person(ctx, 'People/Sam Ortiz.md')).log.map((l: any) => l[2]), ['Lunch with Sam']);
  assert.deepEqual((await person(ctx, 'People/Will Tran.md')).log.map((l: any) => l[2]), ['Coffee with Will', 'Coffee with Will Tran']);
});

test('overnight and multiday hangouts wait for their true end instant, including source offsets', async () => {
  const ctx = await mk();
  await run(ctx, [jo]);
  const events = [
    ['night', 'Overnight', '2026-10-27T23:00:00Z', '2026-10-28T03:00:00Z'],
    ['trip', 'Trip', '2026-10-26T18:00:00-07:00', '2026-10-29T02:30:00+09:00'],
  ];
  for (const [id, title, start, end] of events) await addEvent(ctx, id, title, start, end, ['jo@example.com']);
  assert.deepEqual(await hangoutsFromCalendar({ ...ctx, now: () => Date.parse('2026-10-28T01:00:00Z') }), { updated: 0 });
  assert.deepEqual((await person(ctx, 'People/Jo Park.md')).log, []);
  await hangoutsFromCalendar({ ...ctx, now: () => Date.parse('2026-10-28T03:00:00Z') });
  let fm = await person(ctx, 'People/Jo Park.md');
  assert.deepEqual(fm.log.map((l: any) => l[2]), ['Overnight']);
  assert.deepEqual(fm.lastContact, { at: '2026-10-28T03:00:00.000Z', via: 'calendar' });
  await hangoutsFromCalendar({ ...ctx, now: () => Date.parse('2026-10-28T17:30:00Z') });
  fm = await person(ctx, 'People/Jo Park.md');
  assert.equal(fm.log.length, 2);
  assert.deepEqual(fm.lastContact, { at: '2026-10-28T17:30:00.000Z', via: 'calendar' });
});

test('legacy valid same-day and all-day events retain end fallback; invalid canonical end fails closed', async () => {
  const ctx = await mk();
  await run(ctx, [jo]);
  const save = async (id: string, fields: any) => {
    const note = await ctx.vault.write(`Calendar/${id}.md`, { id, type: 'event', sensitivity: 'summary', source: { kind: 'service', ref: 'fixture' },
      title: id, date: '2026-10-20', attendees: ['jo@example.com'], ...fields }, '');
    ctx.index.upsert('events', eventRecord(note), note);
  };
  await save('legacy', { allDay: false, s: 600, e: 660 });
  await save('all-day', { allDay: true, endDate: '2026-10-22' });
  await save('invalid-canonical', { allDay: false, s: 600, e: 660, endAt: 'garbage' });
  await save('normalized-canonical', { allDay: false, s: 600, e: 660, endAt: '2026-02-30T12:00:00Z' });
  await save('noncanonical-canonical', { allDay: false, s: 600, e: 660, endAt: '2026-10-20T11:00:00+00:00' });
  await save('invalid-minutes', { allDay: false, s: 600, e: -1 });
  await hangoutsFromCalendar({ ...ctx, now: () => NOW });
  const fm = await person(ctx, 'People/Jo Park.md');
  assert.deepEqual(fm.log.map((l: any) => l[2]).sort(), ['all-day', 'legacy']);
  assert.deepEqual(fm.lastContact, { at: new Date(2026, 9, 22).toISOString(), via: 'calendar' });
});


test('social context still cannot disambiguate shared common-word first names', async () => {
  const ctx = await mk();
  await run(ctx, [{ ...jo, contactId: 'W1', name: 'Will Tran', emails: [] }, { ...jo, contactId: 'W2', name: 'Will Lee', emails: [] }]);
  await addEvent(ctx, 'shared', 'Coffee with Will', '2026-10-20T18:00:00Z', '2026-10-20T19:00:00Z');
  assert.deepEqual(await hangoutsFromCalendar({ ...ctx, now: () => NOW }), { updated: 0 });
});


test('legacy clipped midnight ends remain uncredited until a canonical end is re-pulled', async () => {
  const ctx = await mk();
  await run(ctx, [jo]);
  const note = await ctx.vault.write('Calendar/legacy-night.md', { id: 'legacy-night', type: 'event', sensitivity: 'summary',
    source: { kind: 'service', ref: 'fixture' }, title: 'Overnight', date: '2026-10-27', s: 1380, e: 1440,
    allDay: false, attendees: ['jo@example.com'] }, '');
  ctx.index.upsert('events', eventRecord(note), note);
  const scan = (now: string) => hangoutsFromCalendar({ ...ctx, now: () => Date.parse(now) });
  assert.deepEqual(await scan('2026-10-28T01:00:00Z'), { updated: 0 });
  assert.deepEqual(await scan('2026-10-30T12:00:00Z'), { updated: 0 }, 'elapsed days cannot establish the unknown true end');
  assert.deepEqual((await person(ctx, 'People/Jo Park.md')).log, []);
  await ctx.vault.write(note.path, { ...note.fm, endAt: '2026-10-28T03:00:00.000Z' }, note.body);
  assert.deepEqual(await scan('2026-10-28T01:00:00Z'), { updated: 0 });
  assert.deepEqual(await scan('2026-10-28T03:00:00Z'), { updated: 1 });
  const fm = await person(ctx, 'People/Jo Park.md');
  assert.equal(fm.log.length, 1);
  assert.deepEqual(fm.lastContact, { at: '2026-10-28T03:00:00.000Z', via: 'calendar' });
});

test('moving someone out of Romantic clears the flag', async () => {
  const { vault } = await mk();
  const { record } = await addPerson(vault, { name: 'Sam Lee', circle: 'Romantic' }) as any;
  assert.equal(record.romantic, true);
  const again = await addPerson(vault, { name: 'Sam Lee', circle: 'Friendship' }) as any;
  assert.equal(again.record.romantic, false);
  const { notes } = await peopleNotes(vault);
  assert.equal(notes.find(n => n.fm.name === 'Sam Lee')?.fm.romantic, undefined);
});
