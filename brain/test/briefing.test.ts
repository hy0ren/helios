import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { route } from '../src/router.ts';
import { createDaily, type Sources } from '../src/briefing/daily.ts';

async function fixture(t: any, sources: Partial<Sources> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-briefing-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout(); const log = new EventLog(vault);
  const routed: any[] = [], prompts: string[] = [];
  const daily = createDaily({
    vault, log, models: { url: role => role === 'general' ? 'http://127.0.0.1:4111' : null },
    route: r => { routed.push(r); return route(r); },
    local: async function* (url, messages) { assert.equal(url, 'http://127.0.0.1:4111'); prompts.push(messages[1].content); yield { kind: 'text', text: JSON.stringify({ headline: 'A quiet Tuesday', prose: 'Two replies wait for you.', why: ['Trade affects prices.'] }) }; yield { kind: 'done' }; },
    sources: {
      mail: async () => [{ id: 'mail-1', from: 'Alex', subj: 'Lunch?', due: '', draft: 'Sure', hand: true }, { id: 'mail-2', from: 'News', subj: 'Digest' }],
      events: async () => [{ id: 'ev-1', title: 'Dentist', s: 600, e: 660, allDay: false }],
      holdings: async () => [{ t: 'VTI', sh: 10, px: 250 }],
      quotes: async () => [{ sym: '^spx', close: 1, prevClose: 1, pct: 0.5, date: '2026-10-27' }, { sym: 'xauusd', close: 1, prevClose: 1, pct: -0.2, date: '2026-10-27' }, { sym: 'vti.us', close: 1, prevClose: 1, pct: 1.2, date: '2026-10-27' }],
      headlines: async () => [{ source: 'BBC World', title: 'Trade deal signed', link: 'https://bbc.test/1', published: '2026-10-28T08:00:00Z' }],
      ...sources,
    },
  });
  return { vault, log, daily, routed, prompts };
}

test('the briefing note carries every structured part and a notification', async t => {
  const f = await fixture(t); const note = await f.daily.writeDaily('2026-10-28');
  assert.equal(note.path, 'Briefings/Daily/2026-10-28.md'); assert.equal(note.fm.sensitivity, 'local');
  for (const key of ['mail', 'today', 'markets', 'gold', 'holdings', 'news', 'wellness', 'people', 'headline']) assert.ok(key in note.fm, key);
  assert.deepEqual(note.fm.mail, [{ id: 'mail-1', from: 'Alex', subj: 'Lunch?', due: '', draft: 'Sure' }]);
  assert.deepEqual(note.fm.today, ['ev-1']); assert.deepEqual(note.fm.markets, [{ sym: '^spx', pct: 0.5 }]); assert.equal(note.fm.gold, -0.2);
  assert.deepEqual(note.fm.holdings, { total: 2500, dayPct: 1.2 }); assert.equal(note.fm.headline, 'A quiet Tuesday');
  assert.deepEqual(note.fm.news, [{ title: 'Trade deal signed', why: 'Trade affects prices.', link: 'https://bbc.test/1', source: 'BBC World' }]);
  assert.ok((await f.log.all()).some(e => e.type === 'notify' && e.title === "This morning's briefing is ready"));
});

test('Gmail failing becomes one "Email unavailable" line instead of failing the briefing', async t => {
  const f = await fixture(t, { mail: async () => { throw new Error('Gmail needs you to sign in again'); } });
  const note = await f.daily.writeDaily('2026-10-28');
  assert.match(note.body, /Email unavailable: Gmail needs you to sign in again/); assert.deepEqual(note.fm.mail, []);
});

test('only summarize routing, always Local general; running twice overwrites', async t => {
  const f = await fixture(t);
  await f.daily.writeDaily('2026-10-28'); await f.daily.writeDaily('2026-10-28');
  assert.ok(f.routed.every(r => r.kind === 'summarize')); assert.equal(f.routed.length, 2);
  assert.equal((await f.vault.list('Briefings/Daily')).length, 1);
});

test('the briefing lists people to reach out to, and the local model sees them', async t => {
  const people = [{ id: 'person-a', name: 'Ann Lee', why: 'Birthday Oct 30, turns 30' }, { id: 'person-b', name: 'Ben Ode', why: '70 days since you talked' }];
  const asked: string[] = [];
  const f = await fixture(t, { people: async date => { asked.push(date); return people; } });
  const note = await f.daily.writeDaily('2026-10-28');
  assert.deepEqual(asked, ['2026-10-28']); assert.deepEqual(note.fm.people, people);
  assert.deepEqual(JSON.parse(f.prompts[0]).reachOut, people);
});

test('People failing becomes one "People unavailable" line', async t => {
  const f = await fixture(t, { people: async () => { throw new Error('index closed'); } });
  const note = await f.daily.writeDaily('2026-10-28');
  assert.deepEqual(note.fm.people, []); assert.match(note.body, /People unavailable: index closed/);
});

test('the wellness list comes from the training plan and today’s recovery, and reaches the local model', async t => {
  const f = await fixture(t, { wellness: async date => { assert.equal(date, '2026-10-28'); return ['Week 12 of 18: 41 mi planned, long run 15 mi']; } });
  const note = await f.daily.writeDaily('2026-10-28');
  assert.deepEqual(note.fm.wellness, ['Week 12 of 18: 41 mi planned, long run 15 mi']);
  assert.match(f.prompts[0], /long run 15 mi/);
});

test('mail already answered, or last heard from days ago, is not carried into every later briefing', async t => {
  const f = await fixture(t, { mail: async () => [
    { id: 'mail-1', from: 'Alex', subj: 'Lunch?', hand: true, when: '2026-10-27T20:00:00Z' },
    { id: 'mail-2', from: 'Sam', subj: 'Replied', hand: true, status: 'sent', when: '2026-10-27T20:00:00Z' },
    { id: 'mail-3', from: 'Old', subj: 'From last month', urgent: true, when: '2026-09-20T09:00:00Z' }] });
  assert.deepEqual((await f.daily.writeDaily('2026-10-28')).fm.mail.map((m: any) => m.id), ['mail-1']);
});

test('Herald only gets relevant task titles, deadlines and sources on the local model', async t => {
  const f = await fixture(t, { commitments: async () => ({
    items: [
      { title: 'Send Alex slides', due: '2026-10-28 09:30', source: 'Reminders', snippet: 'unrelated private detail' },
      { title: 'Next month', due: '2026-11-15', source: 'Todoist' },
    ], unavailable: ['Notes'],
  }) });
  const note = await f.daily.writeDaily('2026-10-28');
  assert.equal(note.fm.sensitivity, 'local');
  assert.equal(f.routed[0].sensitivity, 'local');
  const input = JSON.parse(f.prompts[0]);
  assert.deepEqual(input.openTasks, [{ title: 'Send Alex slides', due: '2026-10-28 09:30', source: 'Reminders' }]);
  assert.ok(input.unavailable.includes('Notes unavailable'));
});
