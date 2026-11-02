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
  const events = new Map<string, any>(); let version = 0, tokenVersion = new Map<string, number>(), expired = false;
  const calls: { method: string; path: string; ifMatch?: string; body?: any }[] = [];
  const put = (e: any) => { version++; const ev = { ...e, etag: `"${version}"`, updated: new Date(Date.now() + version).toISOString(), v: version }; events.set(e.id, ev); return ev; };
  const fetcher: typeof fetch = async (input, init) => {
    const u = new URL(String(input)), method = init?.method ?? 'GET', h = (init?.headers ?? {}) as Record<string, string>;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined; calls.push({ method, path: u.pathname + u.search, ifMatch: h['if-match'], body });
    assert.equal(u.origin, 'https://www.googleapis.com'); assert.equal(init?.redirect, 'error');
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
  return { events, calls, put, fetcher, expire: () => { expired = true; } };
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
