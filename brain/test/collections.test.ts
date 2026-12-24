import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { localDay } from '../src/dates.ts';

const src = { kind: 'vault' as const, ref: 'x' };
const mk = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'idx-'));
  const v = new Vault(join(dir, 'Helios'));
  await v.ensureLayout();
  return { dir, v, log: new EventLog(v), db: join(dir, 'i.db') };
};
const person = (v: Vault, rel: string, id: string) =>
  v.write(rel, { id, type: 'person', sensitivity: 'local', source: src, name: id }, 'b');

test('rebuild indexes People notes (recursive)', async () => {
  const { v, log, db } = await mk();
  await person(v, 'People/a.md', 'a');
  await person(v, 'People/sub/b.md', 'b');
  const ix = new Index(db);
  assert.deepEqual(await ix.rebuild(v, log), { records: 2, skipped: [] });
  const p = ix.list('people') as any[];
  assert.equal(p.length, 2);
  assert.deepEqual(p[0].provenance, { kind: 'vault', ref: p[0].provenance.ref });
  assert.ok(p[0].createdAt);
});

test('broken note is skipped with a warn event; others still index', async () => {
  const { v, log, db } = await mk();
  await person(v, 'People/a.md', 'a');
  await writeFile(await v.resolve('People/bad.md'), '---\n: : [\n---\nx');
  await writeFile(await v.resolve('People/noid.md'), '---\ntype: person\n---\nx');
  const ix = new Index(db);
  const r = await ix.rebuild(v, log);
  assert.deepEqual(r, { records: 1, skipped: ['People/bad.md', 'People/noid.md'] });
  assert.ok((await log.all()).some((e) => e.type === 'warn'));
});

test('deleting the db and rebuilding gives the same list', async () => {
  const { v, log, db } = await mk();
  await person(v, 'People/a.md', 'a');
  const one = new Index(db);
  await one.rebuild(v, log);
  const before = one.list('people');
  await rm(db);
  const two = new Index(db);
  await two.rebuild(v, log);
  assert.deepEqual(two.list('people'), before);
});

test('notifications reflect notify.read; runs derive from log', async () => {
  const { v, log, db } = await mk();
  const n1 = await log.append({ type: 'notify', title: 'one' });
  await log.append({ type: 'notify', title: 'two' });
  await log.append({ type: 'notify.read', title: 'read', ids: [n1.id] });
  await log.append({ type: 'run', title: 'r', agent: 'a' });
  const ix = new Index(db);
  await ix.rebuild(v, log);
  const n = ix.list('notifications') as any[];
  assert.deepEqual(n.map((x) => [x.title, x.read]).sort(), [['one', true], ['two', false]]);
  assert.equal(ix.list('runs').length, 1);
});

test('rebuild applies live events exactly once across its log snapshot', async t => {
  const { dir, v, log, db } = await mk();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const ix = new Index(db);
  const jobId = 'job-11111111-1111-1111-1111-111111111111';
  const base = { type: 'run' as const, jobId, title: 'Example job' };
  await log.append({ ...base, outcome: 'run' });
  log.on(event => ix.apply(event));
  const beforeRead = Promise.withResolvers<void>(), read = Promise.withResolvers<void>();
  const sampled = Promise.withResolvers<void>(), commit = Promise.withResolvers<void>();
  const day = log.day.bind(log);
  log.day = async date => {
    beforeRead.resolve();
    await read.promise;
    const snapshot = await day(date);
    sampled.resolve();
    await commit.promise;
    return snapshot;
  };
  const rebuilding = ix.rebuild(v, log, 1);
  await beforeRead.promise;
  await log.append({ ...base, steps: [['10:00 AM', 'One step']] });
  read.resolve();
  await sampled.promise;
  await log.append({ ...base, outcome: 'done' });
  commit.resolve();
  await rebuilding;

  const [job] = ix.list('jobs') as { out: string; steps: number }[];
  assert.equal(job.out, 'done');
  assert.equal(job.steps, 1);
});

test('unknown collection throws; upsert updates and fires onChange', async () => {
  const { db } = await mk();
  const ix = new Index(db);
  assert.throws(() => ix.list('unknown'), /Unknown collection/);
  const seen: string[] = [];
  ix.onChange((t) => seen.push(t));
  ix.upsert('agents', { id: 'x', name: 'one' });
  ix.upsert('agents', { id: 'x', name: 'two' });
  assert.deepEqual(ix.list('agents'), [{ id: 'x', name: 'two' }]);
  assert.deepEqual(seen, ['agents', 'agents']);
});

test('inherited keys are not collections', async () => {
  const { db } = await mk();
  const ix = new Index(db);
  assert.throws(() => ix.list('constructor'), /Unknown collection/);
  assert.throws(() => ix.list('__proto__'), /Unknown collection/);
  assert.throws(() => ix.upsert('__proto__', { id: 'x' }), /Unknown collection/);
  assert.throws(() => ix.upsert('toString', { id: 'x' }), /Unknown collection/);
});

test('malformed log lines do not abort rebuild', async () => {
  const { v, log, db } = await mk();
  const good = await log.append({ type: 'notify', title: 'good' });
  const f = await v.resolve(`System/Log/${localDay(new Date(good.at))}.jsonl`);
  await appendFile(f, ['null', '5', '{"type":"notify"}', '{"type":"notify.read","ids":"x"}', '{"type":"run"}'].join('\n') + '\n');
  const ix = new Index(db);
  await ix.rebuild(v, log);
  assert.deepEqual((ix.list('notifications') as any[]).map((n) => n.id), [good.id]);
  assert.equal(ix.list('runs').length, 0);
});

test('throwing onChange listener does not break upsert or rebuild', async () => {
  const { v, log, db } = await mk();
  const ix = new Index(db);
  ix.onChange(() => { throw new Error('boom'); });
  ix.upsert('agents', { id: 'x' });
  await ix.rebuild(v, log);
});

// Port of the required-field checks in app/shell/11-data.js validate() for the two log-derived collections.
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/;
function appValid(type: 'runs' | 'notifications', r: any) {
  const id = type === 'runs' ? r.key : r.id;
  assert.ok(typeof id === 'string' && ID.test(id), 'id');
  const req = type === 'runs' ? ['key', 'id', 'tool', 'out', 'x'] : ['title', 'source'];
  for (const k of req) assert.ok(k in r && r[k] != null, 'missing ' + k);
  assert.ok(Number.isFinite(Date.parse(r.createdAt)) && Number.isFinite(Date.parse(r.updatedAt)), 'timestamps');
  assert.ok(['mock', 'vault', 'service', 'user'].includes(r.provenance?.kind) && typeof r.provenance.ref === 'string', 'provenance');
  if (type === 'runs') {
    for (const k of ['key', 'id', 'tool', 'out', 'x', 't']) assert.equal(typeof r[k], 'string', k);
    for (const k of ['steps', 'touched', 'go']) assert.ok(Array.isArray(r[k]), k);
    assert.ok(r.go.length === 2 && typeof r.go[0] === 'string' && /^#\/[a-z0-9-]+\//.test(r.go[1]), 'go route');
    assert.ok(['run', 'done', 'fail', 'need', 'cancel', 'pause'].includes(r.out), 'out');
    assert.equal(typeof r.d, 'number');
  } else {
    for (const k of ['title', 'source']) assert.equal(typeof r[k], 'string', k);
    assert.ok(['agent', 'job', 'connector', 'system'].includes(r.source) && ['need', 'done', 'warn', 'info'].includes(r.tone), 'enums');
    if (r.link) assert.ok(Array.isArray(r.link) && r.link.length === 2 && r.link.every((v: unknown) => typeof v === 'string'), 'link');
    assert.equal(r.day, 'Today'); assert.match(r.time, /^\d{1,2}:\d{2} [AP]M$/); assert.equal(typeof r.read, 'boolean');
  }
}

test('log events are indexed live in the app wire shape; notify.read marks read without restart', async () => {
  const { v, log, db } = await mk();
  const ix = new Index(db);
  await ix.rebuild(v, log);
  log.on((e) => ix.apply(e)); // as main.ts wires it
  const seen: string[] = [];
  ix.onChange((t) => seen.push(t));
  const n = await log.append({ type: 'notify', title: 'Digest ready', detail: '3 papers', tone: 'done', link: ['briefing', 'today'] });
  const bare = await log.append({ type: 'notify', title: 'bare' });
  const r = await log.append({ type: 'run', title: 'Filed 3 notes', agent: 'librarian', tool: 'gen', outcome: 'done', steps: [['Read', 'x']], link: ['agents', 'b-hq'] });
  await log.append({ type: 'run', title: 'defaults' });
  const notes = ix.list('notifications') as any[], runs = ix.list('runs') as any[];
  assert.equal(notes.length, 2); assert.equal(runs.length, 2);
  notes.forEach((x) => appValid('notifications', x)); runs.forEach((x) => appValid('runs', x));
  const nb = notes.find((x) => x.id === bare.id);
  assert.deepEqual([nb.source, nb.by, nb.tone, nb.read], ['system', 'Helios', 'info', false]);
  const rr = runs.find((x) => x.key === r.id);
  assert.deepEqual([rr.id, rr.d, rr.out, rr.x, rr.go], ['librarian', 0, 'done', 'Filed 3 notes', ['Open', '#/agents/b-hq']]);
  assert.deepEqual(runs.find((x) => x.key !== r.id).go, ['Open activity log', '#/command/log']);
  assert.ok(seen.includes('notifications') && seen.includes('runs'));

  await log.append({ type: 'notify.read', title: 'read', ids: [n.id] });
  assert.equal((ix.list('notifications') as any[]).find((x) => x.id === n.id).read, true);
  // a rebuild (restart) produces the same records
  const live = { n: ix.list('notifications'), r: ix.list('runs') };
  await ix.rebuild(v, log);
  assert.deepEqual({ n: ix.list('notifications'), r: ix.list('runs') }, live);
});

test('a chat subtitle dates the chat by its local day, not UTC', async () => {
  const { chatRecord } = await import('../src/collections.ts');
  const created = '2026-11-21T01:30:00.000Z';
  const sub = (chatRecord({ path: 'Chats/x.md', fm: { id: 'c', created, title: 'T', turns: [] }, body: '' } as never) as { sub: string }).sub;
  assert.equal(sub.slice(0, 10), localDay(new Date(created)));
  assert.match(sub, /^\d{4}-\d{2}-\d{2} · /);
});

test('day labels follow the calendar, not the day the brain started', async t => {
  const index = new Index(':memory:'), at = new Date(); at.setDate(at.getDate() - 1); at.setHours(23, 30);
  t.mock.timers.enable({ apis: ['Date'], now: at });
  index.apply({ id: 'n1', at: at.toISOString(), type: 'notify', title: 'Late' } as any); index.apply({ id: 'r1', at: at.toISOString(), type: 'run', agent: 'scout', title: 'Ran' } as any);
  assert.equal((index.list('notifications')[0] as any).day, 'Today'); assert.equal((index.list('runs')[0] as any).d, 0);
  t.mock.timers.tick(2 * 3_600_000);
  assert.match((index.list('notifications')[0] as any).day, /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/); assert.equal((index.list('runs')[0] as any).d, -1);
});
