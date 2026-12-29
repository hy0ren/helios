import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createPolicy } from '../src/policy.ts';
import { createGcal } from '../src/connectors/gcal.ts';
import { startServer } from '../src/server.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

// A small in-memory Google Calendar with etags, sync tokens and change history.
function fakeGoogle() {
  const events = new Map<string, any>(); let version = 0, tokenVersion = new Map<string, number>(), expired = false, moves = true;
  const calls: { method: string; path: string; ifMatch?: string; body?: any }[] = [];
  const list = { status: 200, items: [{ id: 'me@example.com', summary: 'Daniel', primary: true }, { id: 'run@group.calendar.google.com', summary: 'Running' }] as any[] };
  const put = (e: any) => { version++; const ev = { ...e, etag: `"${version}"`, updated: new Date(Date.now() + version).toISOString(), v: version }; events.set(e.id, ev); return ev; };
  const fetcher: typeof fetch = async (input, init) => {
    const u = new URL(String(input)), method = init?.method ?? 'GET', h = (init?.headers ?? {}) as Record<string, string>;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined; calls.push({ method, path: u.pathname + u.search, ifMatch: h['if-match'], body });
    assert.equal(u.origin, 'https://www.googleapis.com'); assert.equal(init?.redirect, 'error');
    if (u.pathname === '/calendar/v3/users/me/calendarList') return Response.json(list.status === 200 ? { items: list.items } : {}, { status: list.status });
    const id = u.pathname.split('/events/')[1];
    if (method === 'GET' && !id) {
      const token = u.searchParams.get('syncToken');
      if (token && expired) { expired = false; return Response.json({}, { status: 410 }); }
      const since = token ? tokenVersion.get(token) ?? 0 : 0;
      const items = [...events.values()].filter(e => e.v > since && (token || e.status !== 'cancelled'));
      const next = `tok-${version}`; tokenVersion.set(next, version);
      return Response.json({ items, nextSyncToken: next });
    }
    if (method === 'GET') return Response.json(events.get(id));
    if (id?.endsWith('/move')) return moves ? Response.json(put(events.get(id.slice(0, -5)))) : Response.json({}, { status: 403 });
    if (method === 'POST') {   // like Google: a client-chosen id is kept, and a second insert with it is 409
      if (body.id && events.has(body.id)) return Response.json({}, { status: 409 });
      return Response.json(put({ ...body, id: body.id ?? `g${events.size + 1}`, status: 'confirmed' }));
    }
    const current = events.get(id);
    if (h['if-match'] && h['if-match'] !== current.etag) return Response.json({}, { status: 412 });
    if (method === 'PATCH') return Response.json(put({ ...current, ...body }));
    if (method === 'DELETE') { put({ ...current, status: 'cancelled' }); return new Response(null, { status: 204 }); }
    throw new Error('unexpected');
  };
  return { events, calls, put, fetcher, list, expire: () => { expired = true; }, refuseMoves: () => { moves = false; } };
}
const timed = (title: string, date = '2026-11-03') => ({ summary: title, start: { dateTime: `${date}T09:00:00` }, end: { dateTime: `${date}T10:00:00` }, status: 'confirmed' });

async function fixture(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-gcal-')); await chmod(dir, 0o700);
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const index = new Index(join(dir, 'index.db')), log = new EventLog(vault), policy = createPolicy(log), g = fakeGoogle();
  await vault.write('System/Calendars.md', { id: 'calendars', type: 'calendars', sensitivity: 'local', source: { kind: 'user', ref: 'calendars' }, calendars: [{ googleId: 'primary', name: 'Daniel', cal: 'personal' }] }, '');
  const gcal = createGcal({ vault, index, log, policy, google: { googleToken: async () => 'fake-token', invalidate() {} }, fetch: g.fetcher });
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, vault, index, log, policy, g, gcal };
}
const titles = (index: Index) => (index.list('events') as any[]).map(e => e.title).sort();

test('incremental pull applies adds, edits and deletes; an expired sync token resyncs fully', async t => {
  const f = await fixture(t);
  f.g.put({ id: 'a', ...timed('Dentist') }); f.g.put({ id: 'b', ...timed('Gym', '2026-11-30') });
  await f.gcal.sync(); assert.deepEqual(titles(f.index), ['Dentist', 'Gym']);
  f.g.put({ ...f.g.events.get('a'), summary: 'Dentist (moved)', start: { dateTime: '2026-12-01T09:00:00' }, end: { dateTime: '2026-12-01T10:00:00' } });
  f.g.put({ ...f.g.events.get('b'), status: 'cancelled' }); f.g.put({ id: 'c', ...timed('New') });
  await f.gcal.sync(); assert.deepEqual(titles(f.index), ['Dentist (moved)', 'New']);
  const moved = (f.index.list('events') as any[]).find(e => e.title === 'Dentist (moved)');
  assert.match(moved.provenance.ref, /^Calendar\/2026\/12\//); assert.deepEqual((await f.vault.list('Calendar/2026/11')).map(n => n.fm.title), ['New']);
  assert.ok(f.g.calls.at(-1)!.path.includes('/events') && f.g.calls.some(c => c.method === 'GET'));
  f.g.expire(); await f.gcal.sync(); assert.deepEqual(titles(f.index), ['Dentist (moved)', 'New']);
  assert.match(String((await f.vault.read('System/Calendars.md')).fm.syncState?.primary), /^tok-/);
});

test("Daniel's edit goes to Google first; a stale etag resolves to the newer version and logs a warning", async t => {
  const f = await fixture(t);
  const created: any = await f.gcal.create({ date: '2026-11-05', s: 600, e: 660, allDay: false, title: 'Coffee', cal: 'personal', loc: '', notes: '', repeat: 'none' });
  assert.equal(f.g.calls.at(-1)!.method, 'POST'); assert.equal(created.title, 'Coffee');
  // Google changes it after our copy, newer than our edit attempt.
  const g = [...f.g.events.values()][0]; f.g.put({ ...g, summary: 'Coffee with Alex', updated: undefined });
  f.g.events.get(g.id).updated = new Date(Date.now() + 60_000).toISOString();
  const result: any = await f.gcal.update(created.id, { ...created, title: 'Coffee (local)' });
  assert.equal(result.title, 'Coffee with Alex'); assert.ok(f.g.calls.some(c => c.method === 'PATCH' && c.ifMatch));
  const lost = (await f.log.all()).find(e => e.type === 'warn' && /lost to a newer change/.test(e.title)) as any;
  assert.ok(lost); assert.equal(lost.lost.title, 'Coffee (local)', 'your version is kept in the log'); assert.match(lost.detail, /Coffee \(local\)/);
  await f.gcal.remove(created.id); assert.deepEqual(titles(f.index), []);
});

test('approving an agent proposal needs a fresh passkey step-up; with it, exactly one insert', async t => {
  const f = await fixture(t);
  const ev = { date: '2026-11-07', s: 840, e: 900, allDay: false, title: 'Interview', cal: 'personal', loc: '', notes: '', repeat: 'none' };
  await f.vault.write('Calendar/Proposals/p1.md', { id: 'p1', type: 'proposal', sensitivity: 'summary', source: { kind: 'service', ref: 'agent:recruiter' }, agent: 'recruiter', why: 'Interview slot', ev }, '');
  await f.index.rebuild(f.vault, f.log); assert.equal((f.index.list('proposals') as any[])[0].ev.title, 'Interview');
  const appDir = join(f.dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'Helios');
  const srv = await startServer({ config: { vault: f.dir, root: f.vault.root, port: 0, dataDir: f.dir, owner: '', hosts: [], socket: join(f.dir, 'b.sock') }, vault: f.vault, index: f.index, log: f.log, policy: f.policy, appDir, gcal: f.gcal }); t.after(() => srv.close());
  const client = new Client(srv.url, `localhost:${new URL(srv.url).port}`), a = new Authenticator(); await client.register(a);
  assert.equal((await client.post('/api/proposals/p1/approve', {})).status, 403); assert.ok(!f.g.calls.some(c => c.method === 'POST'));
  const step = (await client.stepUp(a)).body.stepUpToken;
  const ok = await client.post('/api/proposals/p1/approve', {}, { 'x-helios-stepup': step }); assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const again = await client.post('/api/proposals/p1/approve', {}, { 'x-helios-stepup': (await client.stepUp(a)).body.stepUpToken });
  assert.equal(again.status, 409); assert.equal(f.g.calls.filter(c => c.method === 'POST').length, 1);
  assert.deepEqual((f.index.list('proposals') as any[]), []); assert.deepEqual(titles(f.index), ['Interview']);
});

test('event notes synced before attendees were stored are refilled by one full pull', async t => {
  const f = await fixture(t);
  f.g.put({ id: 'a', ...timed('Dinner') });
  const cfg = await f.vault.read('System/Calendars.md');
  await f.vault.write(cfg.path, { ...cfg.fm, syncState: { primary: 'tok-old' } } as any, cfg.body);
  await f.gcal.sync();
  const firstPull = f.g.calls.find(c => c.method === 'GET')!;
  assert.ok(!firstPull.path.includes('syncToken'), 'no sync token on the backfill pull');
  assert.equal((await f.vault.read('System/Calendars.md')).fm.attendeesStored, true);
  await f.gcal.sync();
  assert.equal(titles(f.index).length, 1);
});

test('a title-only edit keeps a multi-day span and the full recurrence rule; moving it keeps the span', async t => {
  const f = await fixture(t);
  const rule = ['RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261231T000000Z', 'EXDATE;VALUE=DATE:20261117'];
  f.g.put({ id: 'trip', summary: 'Trip', start: { date: '2026-11-03' }, end: { date: '2026-11-08' }, recurrence: rule, status: 'confirmed' });
  await f.gcal.sync();
  const ev: any = (f.index.list('events') as any[])[0];
  await f.gcal.update(ev.id, { ...ev, title: 'Trip to Busan' });
  const g = f.g.events.get('trip');
  assert.deepEqual([g.summary, g.start, g.end, g.recurrence], ['Trip to Busan', { date: '2026-11-03' }, { date: '2026-11-08' }, rule]);
  const moved: any = (f.index.list('events') as any[])[0];
  await f.gcal.update(moved.id, { ...moved, date: '2026-11-10' });
  assert.deepEqual([f.g.events.get('trip').start, f.g.events.get('trip').end], [{ date: '2026-11-10' }, { date: '2026-11-15' }]);
});

test('a proposal whose note write failed after the insert is approved again without a second Google event', async t => {
  const f = await fixture(t);
  const ev = { date: '2026-11-07', s: 840, e: 900, allDay: false, title: 'Interview', cal: 'personal', loc: '', notes: '', repeat: 'none' };
  await f.vault.write('Calendar/Proposals/p2.md', { id: 'p2', type: 'proposal', sensitivity: 'summary', source: { kind: 'service', ref: 'agent:recruiter' }, agent: 'recruiter', why: 'Interview slot', ev }, '');
  const write = f.vault.write.bind(f.vault); let fail = true;
  (f.vault as any).write = async (path: string, ...rest: any[]) => { if (fail && path === 'Calendar/Proposals/p2.md') { fail = false; throw new Error('disk full'); } return (write as any)(path, ...rest); };
  const approval = async () => ({ ok: true }) as any;
  (f.policy as any).execute = async (_a: string, _k: string, _o: unknown, run: () => Promise<unknown>) => ({ ok: true, value: await run() });
  await assert.rejects(f.gcal.approve('p2', approval), /disk full/);
  await f.gcal.approve('p2', approval);
  assert.equal([...f.g.events.values()].filter(e => e.summary === 'Interview').length, 1);
  assert.equal((await f.vault.read('Calendar/Proposals/p2.md')).fm.status, 'approved');
});

test('Daniel picks calendars from his Google list; a dropped one loses its notes, a re-kinded one pulls again', async t => {
  const f = await fixture(t);
  f.g.put({ id: 'a', ...timed('Dinner') }); await f.gcal.sync();
  // The 'primary' alias in an older config matches Google's primary calendar.
  assert.deepEqual(await f.gcal.calendars(), [
    { googleId: 'me@example.com', name: 'Daniel', primary: true, cal: 'personal' },
    { googleId: 'run@group.calendar.google.com', name: 'Running', primary: false, cal: null }]);
  await assert.rejects(f.gcal.choose([{ googleId: 'someone-else@example.com', cal: 'personal' }]), (e: any) => e.status === 400);
  await assert.rejects(f.gcal.choose([{ googleId: 'me@example.com', cal: 'work' }]), (e: any) => e.status === 400);
  await f.gcal.choose([{ googleId: 'run@group.calendar.google.com', name: 'Ignored', cal: 'training' }]);
  assert.deepEqual(titles(f.index), [], 'the dropped calendar takes its event notes with it');
  const cfg = (await f.vault.read('System/Calendars.md')).fm;
  assert.deepEqual(cfg.calendars, [{ googleId: 'run@group.calendar.google.com', name: 'Running', cal: 'training' }]);
  assert.deepEqual(cfg.syncState, {});
  await f.gcal.sync();
  assert.deepEqual((f.index.list('events') as any[]).map(e => [e.title, e.cal]), [['Dinner', 'training']]);
  // Same calendar, new kind: its cursor is dropped so a full pull rewrites the notes.
  await f.gcal.choose([{ googleId: 'run@group.calendar.google.com', cal: 'social' }]); await f.gcal.sync();
  assert.deepEqual((f.index.list('events') as any[]).map(e => [e.title, e.cal]), [['Dinner', 'social']]);
  f.g.list.status = 403;
  await assert.rejects(f.gcal.calendars(), (e: any) => e.status === 409 && /sign in/i.test(e.message));
});

test('choosing calendars with no config yet writes a fresh one', async t => {
  const f = await fixture(t);
  await f.vault.remove('System/Calendars.md');
  assert.deepEqual((await f.gcal.calendars()).map(c => c.cal), [null, null]);
  await f.gcal.choose([{ googleId: 'me@example.com', cal: 'personal' }]);
  const note = await f.vault.read('System/Calendars.md');
  assert.equal(note.fm.type, 'calendars'); assert.equal(note.fm.sensitivity, 'local');
  assert.deepEqual(note.fm.calendars, [{ googleId: 'me@example.com', name: 'Daniel', cal: 'personal' }]);
});

test('the calendar picker routes list Google calendars and save choices', async t => {
  const f = await fixture(t);
  const appDir = join(f.dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'Helios');
  const srv = await startServer({ config: { vault: f.dir, root: f.vault.root, port: 0, dataDir: f.dir, owner: '', hosts: [], socket: join(f.dir, 'b.sock') }, vault: f.vault, index: f.index, log: f.log, policy: f.policy, appDir, gcal: f.gcal }); t.after(() => srv.close());
  const client = new Client(srv.url, `localhost:${new URL(srv.url).port}`), a = new Authenticator(); await client.register(a);
  const list = await client.get('/api/calendars'); assert.equal(list.status, 200); assert.equal(list.body.calendars.length, 2);
  assert.equal((await client.post('/api/calendars', { calendars: [{ googleId: 'nope', cal: 'personal' }] })).status, 400);
  const saved = await client.post('/api/calendars', { calendars: [{ googleId: 'run@group.calendar.google.com', cal: 'training' }] });
  assert.equal(saved.status, 200); assert.deepEqual(saved.body.calendars.map((c: any) => c.cal), [null, 'training']);
});

test('one skipped or moved day of a repeating event leaves the series on every other day', async t => {
  const f = await fixture(t);
  f.g.put({ id: 'm_20261110T170000Z', status: 'cancelled', recurringEventId: 'm', originalStartTime: { dateTime: '2026-11-10T09:00:00' } });
  f.g.put({ id: 'm', ...timed('Standup'), recurrence: ['RRULE:FREQ=WEEKLY;COUNT=4'] });
  const on = () => (f.index.list('events') as any[]).find(e => e.title === 'Standup').on;
  await f.gcal.sync();
  assert.deepEqual(on(), ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'], 'the fake leaves cancelled items out of a full pull');
  f.g.put({ id: 'm_20261110T170000Z', status: 'cancelled', recurringEventId: 'm', originalStartTime: { dateTime: '2026-11-10T09:00:00' } });
  f.g.put({ id: 'm_20261117T170000Z', ...timed('Standup (moved)', '2026-11-18'), recurringEventId: 'm', originalStartTime: { dateTime: '2026-11-17T09:00:00' } });
  await f.gcal.sync(); assert.deepEqual(on(), ['2026-11-03', '2026-11-24']);
  f.g.put({ ...f.g.events.get('m'), location: 'Room 2' }); await f.gcal.sync();
  assert.deepEqual(on(), ['2026-11-03', '2026-11-24'], 'an edit to the series keeps its skipped days');
});
test('repeating events stored before their rule was kept are pulled once more', async t => {
  const f = await fixture(t), cfg = await f.vault.read('System/Calendars.md');
  await f.vault.write(cfg.path, { ...cfg.fm, attendeesStored: true, syncState: { primary: 'tok-old' } } as any, cfg.body);
  await f.gcal.sync(); assert.ok(!f.g.calls[0].path.includes('syncToken'));
  await f.gcal.sync(); assert.ok(f.g.calls.at(-1)!.path.includes('syncToken'));
});

test('changing an event’s calendar moves it in Google, and says so when Google refuses', async t => {
  const f = await fixture(t), cfg = await f.vault.read('System/Calendars.md');
  await f.vault.write(cfg.path, { ...cfg.fm, calendars: [{ googleId: 'primary', name: 'Daniel', cal: 'personal' }, { googleId: 'run@x', name: 'Running', cal: 'training' }] } as any, cfg.body);
  const made: any = await f.gcal.create({ date: '2026-11-05', s: 600, e: 660, allDay: false, title: 'Run', cal: 'personal', loc: '', notes: '', repeat: 'none' });
  const calls = f.g.calls.length;
  await assert.rejects(f.gcal.update(made.id, { ...made, cal: 'school' }), /No Google calendar is set up for school/);
  assert.equal(f.g.calls.length, calls, 'nothing is changed first');
  const moved: any = await f.gcal.update(made.id, { ...made, title: 'Long run', cal: 'training' });
  assert.match(f.g.calls.at(-1)!.path, /calendars\/primary\/events\/g1\/move\?destination=run%40x$/);
  assert.deepEqual([moved.title, moved.cal], ['Long run', 'training']);
  assert.deepEqual((f.index.list('events') as any[]).map(e => [e.id, e.cal]), [[moved.id, 'training']], 'one copy');
  assert.equal((await f.vault.list('Calendar/2026/11')).length, 1);
  f.g.refuseMoves();
  await assert.rejects(f.gcal.update(moved.id, { ...moved, title: 'Easy run', cal: 'personal' }), /Google didn’t move it/);
  assert.deepEqual((f.index.list('events') as any[]).map(e => [e.title, e.cal]), [['Easy run', 'training']], 'the other changes were saved');
});
