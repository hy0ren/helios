import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { runsOutOn, remindReorders, checkRoutine, setMood, wellnessView } from '../src/routines.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'routines-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault);
  const w = (rel: string, fm: object, body = '') => vault.write(rel, { id: rel, sensitivity: 'local', source: { kind: 'user', ref: rel }, ...fm } as never, body);
  await w('Pillars/Wellness/Appearance/Routines.md', { type: 'routines', morning: ['Cleanse', 'Sunscreen'], night: ['Cleanse', 'Floss'] });
  await w('Pillars/Wellness/Appearance/Products/Anthelios SPF 50.md', { type: 'product', sizeMl: 50, perUseMl: 2, usesPerDay: 1, openedOn: '2026-09-29' });
  return { dir, vault, log };
}

test('50 ml sunscreen, 2 ml a use, once a day, opened Sep 29: runs out Oct 24, reminder Oct 19', () => {
  assert.deepEqual(runsOutOn({ sizeMl: 50, perUseMl: 2, usesPerDay: 1, openedOn: '2026-09-29' }), { runsOut: '2026-10-24', remindOn: '2026-10-19' });
  assert.equal(runsOutOn({ sizeMl: 50, perUseMl: 0, usesPerDay: 1, openedOn: '2026-09-29' }), null);
});

test('the reorder reminder is a notification on its day, once', async () => {
  const { vault, log } = await setup();
  assert.deepEqual(await remindReorders(vault, log, '2026-10-18'), []);
  assert.deepEqual(await remindReorders(vault, log, '2026-10-19'), ['Anthelios SPF 50']);
  assert.deepEqual(await remindReorders(vault, log, '2026-10-19'), []);
  assert.deepEqual(await remindReorders(vault, log, '2026-10-20'), [], 'a missed day still reminds only once');
  const notes = (await log.all()).filter(e => e.type === 'notify');
  assert.equal(notes.length, 1);
  assert.match(notes[0].title, /Anthelios SPF 50 runs out Oct 24/);
});

test('checking a routine step twice records it once; unchecking removes it; unknown steps are refused', async () => {
  const { vault } = await setup();
  await checkRoutine(vault, '2026-10-20', { routine: 'morning', step: 'Sunscreen', done: true });
  await checkRoutine(vault, '2026-10-20', { routine: 'morning', step: 'Sunscreen', done: true });
  assert.deepEqual((await vault.read('Pillars/Wellness/Daily/2026-10-20.md')).fm.routines, ['morning:Sunscreen']);
  await checkRoutine(vault, '2026-10-20', { routine: 'morning', step: 'Sunscreen', done: false });
  assert.deepEqual((await vault.read('Pillars/Wellness/Daily/2026-10-20.md')).fm.routines, []);
  assert.equal(await checkRoutine(vault, '2026-10-20', { routine: 'morning', step: 'Floss', done: true }), 'invalid');
  assert.equal(await checkRoutine(vault, '2026-10-20', { routine: 'noon', step: 'Cleanse', done: true } as never), 'invalid');
});

test('a new mood without a note clears the previous note', async () => {
  const { vault } = await setup();
  await setMood(vault, '2026-10-21', { score: 2, note: 'Slept badly' });
  await setMood(vault, '2026-10-21', { score: 4 });
  const fm = (await vault.read('Pillars/Wellness/Daily/2026-10-21.md')).fm as any;
  assert.deepEqual([fm.mood, fm.moodNote], [4, undefined]);
  await setMood(vault, '2026-10-21', { score: 3, note: 'Fine' });
  await setMood(vault, '2026-10-21', { score: 5, note: '' });
  assert.deepEqual([(await vault.read('Pillars/Wellness/Daily/2026-10-21.md')).fm.mood, (await vault.read('Pillars/Wellness/Daily/2026-10-21.md')).fm.moodNote], [5, undefined]);
});

test('mood is 1–5 on today’s note, beside Health data', async () => {
  const { vault } = await setup();
  await vault.write('Pillars/Wellness/Daily/2026-10-20.md', { id: 'wellness-2026-10-20', type: 'wellness-day', sensitivity: 'local', source: { kind: 'service', ref: 'h' }, date: '2026-10-20', steps: 900 } as never, '');
  assert.equal(await setMood(vault, '2026-10-20', { score: 6 }), 'invalid');
  assert.equal(await setMood(vault, '2026-10-20', { score: 3.5 }), 'invalid');
  await setMood(vault, '2026-10-20', { score: 4, note: 'Long run felt easy' });
  const fm = (await vault.read('Pillars/Wellness/Daily/2026-10-20.md')).fm as any;
  assert.deepEqual([fm.mood, fm.moodNote, fm.steps, fm.sensitivity], [4, 'Long run felt easy', 900, 'local']);
});

test('the wellness view: recent days, routines with today’s checks, products with run-out dates', async () => {
  const { vault } = await setup();
  await checkRoutine(vault, '2026-10-20', { routine: 'night', step: 'Floss', done: true });
  const v = await wellnessView(vault, new Date('2026-10-20T12:00:00'));
  assert.deepEqual(v.routines, { morning: [['Cleanse', false], ['Sunscreen', false]], night: [['Cleanse', false], ['Floss', true]] });
  assert.deepEqual(v.products.map(p => [p.name, p.runsOut, p.remindOn]), [['Anthelios SPF 50', '2026-10-24', '2026-10-19']]);
  assert.deepEqual(v.days.map(d => d.date), ['2026-10-20']);
});

test('POST /api/routines/check, POST /api/mood and GET /api/wellness', async t => {
  const { dir, vault, log } = await setup();
  const index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault, log, index, policy: createPolicy(log), appDir, probe: async () => true,
    wellness: { view: () => wellnessView(vault, new Date('2026-10-20T12:00:00')), check: (b: unknown) => checkRoutine(vault, '2026-10-20', b as never), mood: (b: unknown) => setMood(vault, '2026-10-20', b as never) } });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host);
  await mac.register(new Authenticator());
  assert.equal((await mac.post('/api/mood', { score: 0 })).status, 400);
  assert.equal((await mac.post('/api/mood', { score: 5 })).status, 200);
  assert.equal((await mac.post('/api/routines/check', { routine: 'morning', step: 'Nope', done: true })).status, 400);
  assert.equal((await mac.post('/api/routines/check', { routine: 'morning', step: 'Cleanse', done: true })).status, 200);
  const v = await mac.get('/api/wellness');
  assert.equal(v.status, 200);
  assert.deepEqual(v.body.routines.morning[0], ['Cleanse', true]);
});
