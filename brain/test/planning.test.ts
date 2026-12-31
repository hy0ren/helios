import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMeetings, outcomesIn } from '../src/meetings.ts';
import { createScenarios, planMoney, planWork } from '../src/scenarios.ts';
import { listTrash } from '../src/trash.ts';
import { Vault } from '../src/vault.ts';

const today = '2026-12-30', now = () => new Date(2026, 11, 30, 10);
const uid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const mission = (n: number, title: string, deadline: string, tasks: number, more = {}) => ({ id: uid(n), title, status: 'active', deadline, decisions: [], tasks: Array.from({ length: tasks }, (_, i) => ({ id: String(i), title: `${title} step ${i}`, group: false, state: 'todo', due: '' })), ...more }) as any;
async function vaultFor(t: TestContext) { const dir = await mkdtemp(join(tmpdir(), 'planning-')); t.after(() => rm(dir, { recursive: true, force: true })); const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout(); return vault; }

test('outcomes come only from lines written as outcomes', () => {
  assert.deepEqual(outcomesIn('Talked about actions.\n- Decision: Ship in May\n- [ ] Send the deck by 2027-01-08\n- [x] Done already\nAction: Book a room by soon\nFollow-up: Call Sam'),
    [{ kind: 'decision', text: 'Ship in May', due: '' }, { kind: 'action', text: 'Send the deck', due: '2027-01-08' }, { kind: 'action', text: 'Book a room by soon', due: '' }, { kind: 'action', text: 'Call Sam', due: '' }]);
});

test('a meeting: brief, agenda, notes, stale edits, local summary kept only on request, trash', async t => {
  const vault = await vaultFor(t); let asked = 0, answer = '{"summary":"We agreed.","outcomes":[{"kind":"action","text":"Email\\u202e Priya","due":"soon"},{"kind":"decision","text":"ship in may"}]}';
  const m = createMeetings({ vault, now, events: () => [{ id: 'e1', date: '2026-12-31', s: 840, e: 900, title: 'Capsule launch with Priya', notes: '' }, { id: 'e2', date: '2027-02-01', s: 1, e: 2, title: 'Later' }],
    people: () => [{ name: 'Priya Shah', circle: 'Friendship', line: 'Design', last: '' }, { name: 'Al Lee', circle: 'Friendship', line: '', last: '' }],
    missions: async () => [mission(1, 'Capsule', '', 1, { decisions: [{ id: 'd1', text: 'Old host', reason: 'x', at: '2026-01-01' }, { id: 'd2', text: 'New host', reason: 'Cheaper', at: '2026-02-01', supersedes: 'd1' }] }), mission(2, 'Taxes', '', 1)],
    tasks: async () => ({ items: [{ title: 'Order capsule labels', due: '2027-01-02', source: 'Reminders', path: '', snippet: '' }], unavailable: [] }), notes: terms => terms.includes('capsule') ? [{ title: 'Capsule plan', path: 'Projects/capsule.md' }] : [],
    ask: async (_p, notes) => { asked++; assert.match(notes, /Ship in May/); return 'Here: ' + answer; } });
  assert.deepEqual((await m.list()).upcoming.map(e => e.title), ['Capsule launch with Priya']);
  let open = await m.act({ action: 'open', title: 'Capsule launch with Priya', date: '2026-12-31', event: 'e1' }) as any;
  assert.deepEqual(open.brief.people.map((p: any) => p.title), ['Priya Shah']); assert.deepEqual(open.brief.decisions.map((p: any) => p.title), ['New host']);
  assert.deepEqual(open.brief.open.map((p: any) => p.title), ['Capsule step 0', 'Order capsule labels']); assert.equal(open.brief.notes[0].path, 'Projects/capsule.md'); assert.match(open.meeting.agenda, /- Capsule step 0/);
  const { id, revision } = open.meeting; assert.equal((await m.act({ action: 'open', title: 'x', date: '2026-12-31', event: 'e1' }) as any).meeting.id, id, 'one record per event');
  assert.equal(await vault.sensitivityFor(`System/Meetings/${id}.md`), 'local');
  open = await m.act({ action: 'save', id, revision, agenda: '- Hosting', notes: 'Decision: Ship in May\nAction: Order labels' });
  await assert.rejects(m.act({ action: 'save', id, revision, agenda: '', notes: '' }), /changed elsewhere/);
  const said = await m.act({ action: 'summarize', id, revision: open.meeting.revision }) as any;
  assert.deepEqual(said, { summary: 'We agreed.', proposed: [{ kind: 'action', text: 'Email Priya', due: '' }] }); assert.equal((await m.get(id)).meeting.summary, '', 'nothing kept yet');
  answer = 'no'; await assert.rejects(m.act({ action: 'summarize', id, revision: open.meeting.revision }), /couldn’t read/); assert.equal(asked, 2);
  await assert.rejects(m.act({ action: 'sent', id, revision: open.meeting.revision, text: 'Invented' }), /from the notes/);
  open = await m.act({ action: 'sent', id, revision: open.meeting.revision, text: 'Order labels' }); assert.deepEqual(open.meeting.sent, ['Order labels']);
  for (const bad of ['../x', 'meeting-nope']) await assert.rejects(m.act({ action: 'save', id: bad, revision: '', agenda: '', notes: '' }), /gone/);
  await m.act({ action: 'remove', id, revision: open.meeting.revision }); assert.equal((await m.all()).length, 0); assert.match((await listTrash(vault))[0].name, /^Meeting: /);
  const without = createMeetings({ vault, now, events: () => [], people: () => [], missions: async () => [], tasks: async () => ({ items: [], unavailable: [] }), notes: () => [] });
  const plain = await without.act({ action: 'open', title: 'Solo', date: today }) as any; const saved = await without.act({ action: 'save', id: plain.meeting.id, revision: plain.meeting.revision, agenda: '', notes: 'x' }) as any;
  await assert.rejects(without.act({ action: 'summarize', id: plain.meeting.id, revision: saved.meeting.revision }), /never go to a cloud model/);
});

test('workload: earliest deadline first, meetings and weekends cost time, and what changes shows', () => {
  const base = { hoursPerDay: 4, weekends: false, hoursPerTask: 4, changes: {} }, plan = [mission(1, 'Later', '2027-01-29', 2), mission(2, 'Soon', '2026-12-31', 2), mission(3, 'Paused', '', 5, { status: 'paused' })];
  const r = planWork(base, plan, [], today), at = (x: typeof r, title: string) => x.missions.find(m => m.title === title)!;
  assert.deepEqual(r.missions.map(m => m.title), ['Later', 'Soon']); assert.equal(at(r, 'Soon').likely, '2026-12-31'); assert.equal(at(r, 'Soon').risk, 'tight');
  assert.equal(at(r, 'Later').likely, '2027-01-04', 'Friday, then Monday'); assert.equal(at(r, 'Later').risk, 'fits');
  const busy = planWork(base, plan, [{ date: today, s: 540, e: 780 }], today); assert.equal(at(busy, 'Soon').risk, 'late');
  const moved = planWork({ ...base, changes: { [uid(2)]: { shift: 60 } } }, plan, [], today); assert.equal(at(moved, 'Soon').deadline, '2027-03-01'); assert.equal(at(moved, 'Soon').actual, '2026-12-31'); assert.equal(at(moved, 'Later').likely, '2026-12-31');
  assert.equal(at(planWork({ ...base, changes: { [uid(2)]: { skip: true } } }, plan, [], today), 'Soon').likely, '');
  const never = planWork({ ...base, changes: { [uid(1)]: { hours: 5000 } } }, plan, [], today); assert.equal(at(never, 'Later').likely, ''); assert.equal(at(never, 'Later').risk, 'late');
});

test('savings are arithmetic on the inputs, and scenarios are saved privately, checked and removable', async t => {
  const flat = planMoney({ start: 1000, monthly: 100, years: 2, low: 0, expected: 0, high: 10 });
  assert.deepEqual(flat.expected, [1000, 2200, 3400]); assert.equal(flat.paidIn, 3400); assert.ok(flat.high[2] > 3400); assert.equal(planMoney({ start: 1000, monthly: 0, years: 1, low: 10, expected: 10, high: 10 }).low[1], 1100);
  assert.deepEqual(planMoney({ start: 100, monthly: -100, years: 1, low: 0, expected: 0, high: 0 }).low, [100, 0], 'never below zero');
  const vault = await vaultFor(t), s = createScenarios({ vault, now, missions: async () => [mission(1, 'A', '', 1)], events: () => [] }), inputs = { start: 1000, monthly: 100, years: 2, low: 1, expected: 4, high: 7 };
  const { saved } = await s.act({ action: 'save', name: 'Save more', kind: 'money', inputs }) as any; assert.equal(saved[0].name, 'Save more'); assert.equal(await vault.sensitivityFor(`System/Scenarios/${saved[0].id}.md`), 'local');
  for (const [kind, bad] of [['money', { ...inputs, low: 9 }], ['money', { ...inputs, years: 1e9 }], ['money', { ...inputs, start: '5' }], ['work', { hoursPerDay: 4, weekends: true, hoursPerTask: 1, changes: { evil: {} } }], ['trade', {}]] as const) await assert.rejects(s.act({ action: 'run', kind, inputs: bad }));
  await assert.rejects(s.act({ action: 'remove', id: '../../x' }), /saved scenario/); assert.deepEqual((await s.act({ action: 'remove', id: saved[0].id }) as any).saved, []);
});
