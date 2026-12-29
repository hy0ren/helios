// Second audit, Dec 24: one test per bug found.
process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createPolicy } from '../src/policy.ts';
import { ConnectorCache } from '../src/connector-cache.ts';
import { createAgents } from '../src/agents.ts';
import { toGoogle, patchFor, fromGoogle, eventRecord, eventsBetween, type CalendarEvent } from '../src/calendar.ts';
import { mirror } from '../src/connectors/mirror.ts';
import { createTodoist } from '../src/connectors/todoist.ts';
import { createGmail } from '../src/connectors/gmail.ts';
import { createFinance, vsBenchmark } from '../src/finance.ts';
import { createProject, patchProject } from '../src/projects.ts';
import { syncPeople, hangoutsFromCalendar } from '../src/people.ts';
import { createTeamRuns } from '../src/jobs/team-run.ts';

async function setup(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-audit2-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  return { dir, vault, log: new EventLog(vault) };
}
const cal = { googleId: 'primary', name: 'Daniel', cal: 'personal' as const };
const ev = (o: Partial<CalendarEvent> = {}): CalendarEvent => ({ date: '2026-11-03', s: 540, e: 600, allDay: false, title: 'Run', cal: 'personal', loc: '', notes: '', repeat: 'none', ...o });
const zone = 'America/New_York';

test('a repeating timed event names its time zone, which Google requires', () => {
  const g = toGoogle(ev({ repeat: 'weekly' })) as any;
  assert.deepEqual([g.start.timeZone, g.end.timeZone], [zone, zone]);
  const single = fromGoogle({ id: 'a', summary: 'Run', start: { dateTime: '2026-11-03T09:00:00-05:00' }, end: { dateTime: '2026-11-03T10:00:00-05:00' } }, cal)!.fm;
  const p = patchFor(single, ev({ repeat: 'daily' })) as any;
  assert.deepEqual([p.start.timeZone, p.end.timeZone, p.recurrence], [zone, zone, ['RRULE:FREQ=DAILY']], 'making an existing event repeat');
  const series = { ...single, repeat: 'daily', rrule: 'RRULE:FREQ=DAILY' };
  assert.equal((patchFor(series, ev({ repeat: 'daily', s: 600, e: 660 })) as any).start.timeZone, undefined, 'an existing series keeps its own zone');
});

test('switching between all-day and timed clears the other kind of time', () => {
  const timed = { date: '2026-11-03', s: 540, e: 600, allDay: false, title: 'Run', cal: 'personal' };
  const p = patchFor(timed, ev({ allDay: true, s: null, e: null })) as any;
  assert.deepEqual([p.start, p.end], [{ date: '2026-11-03', dateTime: null }, { date: '2026-11-04', dateTime: null }]);
  const q = patchFor({ ...timed, s: null, e: null, allDay: true }, ev()) as any;
  assert.deepEqual([q.start.date, q.end.date], [null, null]);
});

test('a multi-day all-day event shows on each of its days', () => {
  const rec = (g: object) => { const n = fromGoogle({ id: 'trip', summary: 'Trip', ...g }, cal)!; return eventRecord({ path: n.path, fm: n.fm, body: '' } as never) as any; };
  const days = (r: any) => eventsBetween([r], '2026-11-01', '2026-11-30').map(e => e.date);
  assert.deepEqual(days(rec({ start: { date: '2026-11-03' }, end: { date: '2026-11-06' } })), ['2026-11-03', '2026-11-04', '2026-11-05']);
  assert.deepEqual(days(rec({ start: { date: '2026-11-03' }, end: { date: '2026-11-05' }, recurrence: ['RRULE:FREQ=WEEKLY;COUNT=2'] })), ['2026-11-03', '2026-11-04', '2026-11-10', '2026-11-11']);
  assert.equal(rec({ start: { date: '2026-11-03' }, end: { date: '2026-11-04' } }).on, undefined);
});

test('two mirrored notes that swap or pass on a name both survive the sync', async t => {
  const { vault } = await setup(t), o = { folder: 'Reminders', ref: 'reminders', type: 'reminders', sensitivity: 'summary' as const };
  const item = (key: string, title: string) => ({ key, title, fm: { list: title }, body: `${key}\n` });
  await mirror(vault, o, [item('1', 'Groceries'), item('2', 'Home')]);
  await mirror(vault, o, [item('1', 'Home'), item('2', 'House')]);
  assert.deepEqual((await vault.list('Reminders')).map(n => [n.path, n.body.trim()]).sort(), [['Reminders/Home.md', '1'], ['Reminders/House.md', '2']]);
});

test('Todoist times in UTC become local dates', async t => {
  const { vault } = await setup(t);
  const get = async (u: any) => { const p = new URL(String(u)).pathname; return Response.json({ results: p.endsWith('/projects') ? [{ id: 'p', name: 'Inbox' }]
    : p.endsWith('/tasks') ? [{ project_id: 'p', content: 'Call', priority: 1, due: { date: '2026-12-02T03:30:00Z' } }] : [{ project_id: 'p', content: 'Pay', completed_at: '2026-11-30T02:00:00.000000Z' }] }); };
  await createTodoist({ fetch: get as never, now: () => new Date('2026-11-30T12:00:00Z') }).definition.sync({ vault, secrets: { get: async () => 'tok' } } as never);
  const body = (await vault.read('Todoist/Inbox.md')).body;
  assert.match(body, /Call \(due 2026-12-01 22:30\)/); assert.match(body, /Pay \(done 2026-11-29\)/);
});

async function mail(t: any) {
  const f = await setup(t), index = new Index(join(f.dir, 'i.db')), cache = new ConnectorCache(join(f.dir, 'i.db')); t.after(() => cache.close());
  let messages: any[] = [], draft = 'Reply body'; const seen: string[] = [];
  const add = (from: string, at: string, body: Buffer | string, o: { charset?: string; references?: string } = {}) => messages.push({ id: `m${messages.length}`, internalDate: String(Date.parse(at)), payload: { mimeType: 'text/plain',
    headers: [{ name: 'From', value: from }, { name: 'Subject', value: 'Hi' }, { name: 'Message-ID', value: `<m${messages.length}@x.test>` }, ...(o.references ? [{ name: 'References', value: o.references }] : []), { name: 'Content-Type', value: `text/plain; charset=${o.charset ?? 'utf-8'}` }], body: { data: Buffer.from(body as string).toString('base64url') } } });
  const get = async (u: any) => { const p = new URL(String(u)).pathname; return Response.json(p.endsWith('/profile') ? { emailAddress: 'me@x.test' } : p.endsWith('/threads') ? { threads: [{ id: 'a' }] } : { id: 'a', messages }); };
  const gmail = createGmail({ vault: f.vault, index, cache, policy: createPolicy(f.log), google: { googleToken: async () => 'tok', invalidate() {} }, fetch: get as never, models: { url: () => 'http://127.0.0.1:1' } as never,
    local: async function* (_u: string, m: any[]) { seen.push(m[1].content); yield { kind: 'text', text: JSON.stringify({ sum: 'S', due: null, urgent: true, needsReply: !!draft, ...(draft ? { draft } : {}) }) }; yield { kind: 'done' }; } as never });
  const note = async () => (await f.vault.list('Mail'))[0];
  return { ...f, add, gmail, seen, note, setDraft: (v: string) => { draft = v; } };
}

test('mail in an older charset is read; one Helios doesn’t know still fails', async t => {
  const f = await mail(t);
  f.add('A <a@x.test>', '2026-11-01T10:00:00Z', Buffer.from('caf\xe9 \x93ok\x94', 'latin1'), { charset: 'windows-1252' });
  await f.gmail.sync(); assert.match(f.seen[0], /café “ok”/);
  const g = await mail(t); g.add('A <a@x.test>', '2026-11-01T10:00:00Z', 'x', { charset: 'x-made-up' });
  await assert.rejects(g.gmail.sync(), /Mail unavailable/);
});

test('long threads and long newsletters are trimmed to what the local model can hold, newest kept', async t => {
  const f = await mail(t);
  const refs = Array.from({ length: 60 }, (_, i) => `<ref-${i}-${'x'.repeat(20)}@x.test>`).join(' ');
  f.add('A <a@x.test>', '2026-11-01T10:00:00Z', 'OLDEST ' + 'a'.repeat(50_000));
  f.add('A <a@x.test>', '2026-11-02T10:00:00Z', 'NEWEST ' + 'b'.repeat(200_000), { references: refs });
  await f.gmail.sync();
  assert.ok(Buffer.byteLength(f.seen[0]) < 70_000); assert.match(f.seen[0], /NEWEST/);
  const p = (await f.note()).fm.payload as any;
  assert.ok(p.references.length <= 900); assert.ok(p.references.startsWith('<ref-0-')); assert.match(p.references, /<ref-59-x+@x\.test>$/);
});

test('no draft is addressed to Daniel himself when his message is the last one', async t => {
  const f = await mail(t);
  f.add('A <a@x.test>', '2026-11-01T10:00:00Z', 'question'); f.add('Me <me@x.test>', '2026-11-01T11:00:00Z', 'answer');
  await f.gmail.sync(); const n = await f.note();
  assert.equal(n.fm.payload, null); assert.equal(n.fm.status, 'summarized');
});

test('a new message after a sent reply needs a reply again', async t => {
  const f = await mail(t); f.add('A <a@x.test>', '2026-11-01T10:00:00Z', 'question'); await f.gmail.sync();
  let n = await f.note(); await f.vault.write(n.path, { ...n.fm, status: 'sent', sentId: 's1', attempt: { key: 'k', at: '2026-11-01T11:00:00.000Z' } } as never, n.body);
  f.add('Me <me@x.test>', '2026-11-01T11:00:01Z', 'answer'); await f.gmail.sync();
  assert.equal((await f.note()).fm.status, 'sent', 'his own reply changes nothing');
  f.setDraft('Second reply'); f.add('A <a@x.test>', '2026-11-02T10:00:00Z', 'another question'); await f.gmail.sync();
  n = await f.note(); assert.equal(n.fm.status, 'draft'); assert.equal((n.fm.payload as any).body, 'Second reply'); assert.equal(n.fm.attempt, undefined);
});

test('one broken agent note is logged once, not on every read', async t => {
  const { vault, log } = await setup(t), agents = createAgents({ vault, log });
  await writeFile(await vault.resolve('Agents/bad.md'), '---\nid: [\n---\n');
  await vault.write('Agents/odd.md', { id: 'odd', type: 'agent', tool: 'toaster', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' } } as never, '');
  await agents.load(); await agents.load(); await agents.load();
  assert.equal((await log.all()).filter(e => /^Skipped agent note/.test(e.title)).length, 2);
});

test('a renamed project gives its old name back', async t => {
  const { vault } = await setup(t);
  const a = await createProject(vault, { name: 'Alpha' }) as any; await patchProject(vault, a.project.id, { name: 'Beta' });
  const b = await createProject(vault, { name: 'Alpha' }) as any;
  assert.equal(b.project?.name, 'Alpha'); assert.notEqual(b.project.id, a.project.id);
});

test('the benchmark fetches prices together, and a failed one is tried again soon', async t => {
  const { vault } = await setup(t); let open = 0, most = 0, calls = 0, up = false;
  const get = async () => { calls++; most = Math.max(most, ++open); await new Promise(r => setTimeout(r, 5)); open--; return up ? new Response('Date,Open,High,Low,Close,Volume\n2025-10-01,1,1,1,100,1\n2026-10-20,1,1,1,150,1\n') : new Response('', { status: 503 }); };
  await vsBenchmark([{ t: 'VTI', sh: 1 }, { t: 'NVDA', sh: 1 }], 365, { fetch: get as never }); assert.equal(most, 3);
  let now = Date.parse('2026-10-20T12:00:00Z'); calls = 0;
  const f = createFinance({ vault, index: { list: () => [{ t: 'VTI', sh: 1 }] } as never, transactions: () => [], benchmark: true, fetch: get as never, now: () => new Date(now) });
  await f.view(); up = true; now += 60_000; await f.view(); assert.equal(calls, 2, 'not on every page view');
  now += 15 * 60_000; assert.deepEqual((await f.view()).benchmark, { portfolioPct: 50, spxPct: 50 });
  now += 60 * 60_000; await f.view(); assert.equal(calls, 4, 'a good answer is kept for hours');
});

test('a repeating event counts as contact each time it happens', async t => {
  const { vault, dir } = await setup(t), index = new Index(join(dir, 'i.db'));
  await syncPeople({ vault, index, contacts: async () => [{ contactId: 'C', name: 'Jo Park', birthday: null, groups: [], phones: [], emails: ['jo@x.test'] }], lastContacts: async () => null });
  const m = fromGoogle({ id: 'w', summary: 'Climbing', start: { dateTime: '2026-10-06T18:00:00-04:00' }, end: { dateTime: '2026-10-06T20:00:00-04:00' }, attendees: [{ email: 'jo@x.test' }], recurrence: ['RRULE:FREQ=WEEKLY'] }, cal)!;
  const n = await vault.write(m.path, m.fm as never, m.body); index.upsert('events', eventRecord(n), n);
  const at = async (now: string) => { await hangoutsFromCalendar({ vault, index, now: () => Date.parse(now) }); return (await vault.read('People/Jo Park.md')).fm as any; };
  assert.equal((await at('2026-10-07T12:00:00Z')).lastContact.at, '2026-10-07T00:00:00.000Z');
  const later = await at('2026-11-04T12:00:00Z');
  assert.equal(later.lastContact.at, '2026-11-04T01:00:00.000Z', '8 PM local, after the clocks change'); assert.equal(later.log.length, 2);
  assert.equal((await at('2026-11-04T13:00:00Z')).log.length, 2, 'once per time');
  assert.equal((await at('2026-11-10T22:00:00Z')).log.length, 2, 'not before it ends');
});

test('a team run packs a project with a deleted file, and its base holds tracked files that are also ignored', async t => {
  const { dir, log } = await setup(t), repo = join(dir, 'p'), ws = join(dir, 'ws');
  const git = (...a: string[]) => execFileSync('git', ['-C', a[0], '-c', 'user.name=t', '-c', 'user.email=t@t', ...a.slice(1)], { encoding: 'utf8' });
  execFileSync('git', ['init', '-q', repo]); execFileSync('mkdir', [ws]);
  await writeFile(join(repo, 'gone.txt'), 'x'); await writeFile(join(repo, 'build.js'), 'one\n'); git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'a');
  await writeFile(join(repo, '.gitignore'), 'build.js\n'); await rm(join(repo, 'gone.txt'));
  const real = (argv: string[]) => argv.slice(argv.findIndex(a => a.startsWith('/usr/bin/'))).map(a => a.startsWith('/Users/Shared/Helios/Workspaces/') ? ws : a);
  const model = { model: 'Claude' };
  const runs = createTeamRuns({ runner: { startDef: async () => 'j', waitEnd: async () => ({}), onEnd() {}, isRunning: () => true } as never, teams: { get: async () => ({ name: 'T', orchestrator: { ...model, prompt: 'p' }, members: [] }) } as never,
    log, jobsDir: join(dir, 'jobs'), dataDir: join(dir, 'data'), makeWorkspace: async () => {}, exec: async (a: string[]) => { const [c, ...r] = real(a); execFileSync(c, r); }, execOut: async () => '', sensitivityOf: async () => 'cloud' } as never);
  await runs.start({ team: 'T', task: 'go', cwd: repo });
  assert.deepEqual(git(ws, 'ls-files').trim().split('\n'), ['.gitignore', 'build.js']);
  assert.equal(await readFile(join(ws, 'build.js'), 'utf8'), 'one\n');
});
