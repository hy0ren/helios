import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSecrets, envName } from '../src/secrets.ts';
import { createConnectorRegistry, NeedsSignIn, type ConnectorDef } from '../src/connectors/base.ts';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { Scheduler } from '../src/scheduler.ts';
import { connectorRecords, type ConnectorEntry } from '../src/collections.ts';

const fakeSecrets = { get: async () => null, set: async () => {}, del: async () => {} };
const def = (id: string, sync: ConnectorDef['sync']): ConnectorDef => ({ id, name: id, logo: id, what: 'Test data', pillars: ['briefing'], tier: 'local', access: 'Read-only', every: 'every 15m', sync });
// Rewrites one saved connector the way an older build may have left it.
async function patchSaved(vault: Vault, patch: Partial<ConnectorEntry> & Record<string, unknown>) {
  const note = await vault.read('System/Connectors.md'), [first, ...rest] = note.fm.connectors as ConnectorEntry[];
  await vault.write(note.path, { ...note.fm, connectors: [{ ...first, ...patch }, ...rest] }, note.body);
}
async function fixture(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'connectors-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db'));
  let time = new Date('2026-10-27T09:00:00Z');
  const scheduler = new Scheduler(log, { now: () => time });
  const deps = { vault, log, index, secrets: fakeSecrets, scheduler, now: () => time };
  const registry = await createConnectorRegistry(deps);
  t.after(() => registry.close());
  return { dir, vault, log, index, registry, deps, advance: (ms: number) => { time = new Date(+time + ms); } };
}

test('secrets live in the .env: round-trip any bytes, keep other lines, 0600, never leak values', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-secrets-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, '.env');
  await writeFile(file, '# notes\nFRED_API_KEY=fred\nPASTED=plain-value \n');
  const secrets = createSecrets({ file });
  assert.equal(await secrets.get('google.refresh'), null);
  assert.equal(await secrets.get('pasted'), 'plain-value');   // a hand-pasted line reads as is
  for (const value of ['token"\nexit\n秘密', 'last line\n', '0xdeadbeef', 'helios-secret:v1:literal', 'a=b#c', '']) {
    await secrets.set('google.refresh', value); assert.equal(await secrets.get('google.refresh'), value);
  }
  await Promise.all([secrets.set('plaid-Ab1', 'one'), secrets.set('strava-tokens', 'two'), secrets.set('mcp-magic-API_KEY', 'three')]);
  assert.deepEqual([await secrets.get('plaid-Ab1'), await secrets.get('strava-tokens'), await secrets.get('mcp-magic-API_KEY')], ['one', 'two', 'three']);
  const text = await readFile(file, 'utf8');
  assert.match(text, /^# notes\nFRED_API_KEY=fred\nPASTED=plain-value \n/); assert.ok(!text.includes('three'));   // others kept; values enveloped
  assert.match(text, /\nMCP_MAGIC_API_KEY=helios-secret:v1:/); assert.equal((await stat(file)).mode & 0o777, 0o600);
  await secrets.del('google.refresh'); assert.equal(await secrets.get('google.refresh'), null); assert.ok(!(await readFile(file, 'utf8')).includes('GOOGLE_REFRESH'));
  assert.equal(envName('free-groq'), 'FREE_GROQ'); assert.equal(envName('GROQ_API_KEY'), 'GROQ_API_KEY');
});

test('secrets reject bad identifiers and corrupt envelopes without echoing values', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-secrets-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, '.env'), secrets = createSecrets({ file });
  for (const key of ['bad key', '-flag', 'x\nexit', '']) await assert.rejects(secrets.get(key), /Invalid secret identifier/);
  await writeFile(file, 'TEST=helios-secret:v1:!invalid RAW SECRET\n');
  await assert.rejects(secrets.get('test'), e => String(e) === 'Error: Secret store operation failed');
  assert.equal(await createSecrets({ file: join(dir, 'missing', '.env') }).get('test'), null);
});

test('successful sync persists metadata and wire health; rebuild offline restores exact records', async t => {
  const { vault, log, index, registry, dir } = await fixture(t);
  await registry.register(def('one', async () => {}));
  await registry.sync('one');
  const records = registry.records();
  assert.equal(records[0].last, '2026-10-27T09:00:00.000Z');
  assert.equal(records[0].name, 'one'); assert.deepEqual(records[0].err, [0, 0, 0, 0, 0, 0, 0]);
  const note = await vault.read('System/Connectors.md'); assert.equal(note.fm.sensitivity, 'local');
  await vault.write('System/Other.md', { id: 'not-a-connector', type: 'other', sensitivity: 'local', source: { kind: 'vault', ref: 'test' } }, '');
  const rebuilt = new Index(join(dir, 'rebuilt.db')); await rebuilt.rebuild(vault, log);
  assert.deepEqual(rebuilt.list('connectors'), records); assert.deepEqual(index.list('connectors'), records);
});

test('NeedsSignIn notifies once across retries/restart; failure redacted; success recovers and later transition notifies', async t => {
  const f = await fixture(t); let mode = 'need';
  const connector = def('one', async () => { if (mode === 'need') throw new NeedsSignIn('RAW TOKEN'); if (mode === 'fail') throw new Error('RAW TOKEN'); });
  await f.registry.register(connector); await assert.rejects(f.registry.sync('one'), /Connector needs sign-in/);
  await assert.rejects(f.registry.sync('one'));
  const restarted = await createConnectorRegistry({ ...f.deps, scheduler: new Scheduler(f.log) }); t.after(() => restarted.close());
  await restarted.register(connector); await assert.rejects(restarted.sync('one'));
  assert.equal((await f.log.all()).filter(e => e.type === 'notify').length, 1);
  assert.equal(restarted.records()[0].need, 'Sign in again');
  mode = 'fail'; await assert.rejects(restarted.sync('one'), /Connector sync failed/);
  assert.equal(restarted.records()[0].need, 'Sign in again');
  mode = 'ok'; await restarted.sync('one'); assert.equal(restarted.records()[0].need, undefined);
  mode = 'need'; await assert.rejects(restarted.sync('one'));
  const events = await f.log.all(); assert.equal(events.filter(e => e.type === 'notify').length, 2);
  assert.ok(!JSON.stringify(events).includes('RAW TOKEN')); assert.ok(!JSON.stringify(restarted.records()).includes('RAW TOKEN'));
  assert.deepEqual(events[0].link, ['connectors', 'health']); assert.equal(events[0].tone, 'need');
});

test('same connector coalesces manual/scheduled work; different connectors retain serialized health writes', async t => {
  const f = await fixture(t); let release!: () => void; let calls = 0;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await f.registry.register(def('one', async () => { calls++; await waiting; }));
  await f.registry.register(def('two', async () => {}));
  const one = f.registry.sync('one'), again = f.registry.sync('one');
  await f.registry.sync('two'); release(); await Promise.all([one, again]);
  assert.equal(calls, 1); assert.ok(f.registry.records().every(r => r.last));
  const note = await f.vault.read('System/Connectors.md'); assert.equal((note.fm.connectors as any[]).length, 2);
});

test('seven-day error window ages by date and shutdown aborts work', async t => {
  const f = await fixture(t);
  await f.registry.register(def('one', async () => { throw Error('secret'); }));
  await assert.rejects(f.registry.sync('one')); assert.equal(f.registry.records()[0].err[6], 1);
  f.advance(2 * 86400000); assert.deepEqual(f.registry.records()[0].err, [0, 0, 0, 0, 1, 0, 0]);
  f.advance(7 * 86400000); assert.deepEqual(f.registry.records()[0].err, [0, 0, 0, 0, 0, 0, 0]);
  await f.registry.register(def('two', async ({ signal }) => { await new Promise<void>(resolve => signal!.addEventListener('abort', () => resolve(), { once: true })); }));
  const work = f.registry.sync('two'); await Promise.resolve(); await f.registry.close(); await work;
  await assert.rejects(f.registry.sync('one'), /Connector registry closed/);
});

test('extra fields saved on a connector survive restart and writes but never enter generic wire records', async t => {
  const f = await fixture(t); await f.registry.register(def('one', async () => {}));
  await patchSaved(f.vault, { secretRef: 'google.refresh', syncState: { cursor: 'opaque-cursor' }, expiry: '2026-11-01' });
  const registry = await createConnectorRegistry({ ...f.deps, scheduler: new Scheduler(f.log) }); t.after(() => registry.close());
  const record = registry.records()[0]; assert.equal(record.expiry, '2026-11-01');
  assert.ok(!JSON.stringify(record).includes('opaque-cursor')); assert.ok(!JSON.stringify(record).includes('google.refresh'));
  await registry.register(def('one', async () => {}));
  const stored = (await f.vault.read('System/Connectors.md')).fm.connectors as any[];
  assert.equal(stored[0].syncState.cursor, 'opaque-cursor'); assert.equal(stored[0].expiry, '2026-11-01');
});

test('scheduled callback coalesces with a manual sync and failure remains visible to scheduler', async t => {
  const f = await fixture(t); const jobs: any[] = []; let release!: () => void; let count = 0;
  const registry = await createConnectorRegistry({ ...f.deps, scheduler: { add: job => { jobs.push(job); }, remove: () => {}, nextRun: () => '2026-10-27T09:15:00Z' } }); t.after(() => registry.close());
  await registry.register(def('one', async () => { count++; await new Promise<void>(r => { release = r; }); throw new Error('RAW SECRET'); }));
  const manual = registry.sync('one'); await Promise.resolve();
  const scheduled = jobs[0].run({ signal: new AbortController().signal }); release();
  await assert.rejects(manual, /Connector sync failed/); await assert.rejects(scheduled, /Connector sync failed/);
  assert.equal(count, 1); assert.equal(jobs[0].id, 'connector-one');
  assert.equal(registry.records()[0].next, '2026-10-27T09:15:00Z');
});

test('notification failure is redacted and durable transition retries after restart', async t => {
  const f = await fixture(t); let fail = true;
  const append = f.log.append.bind(f.log);
  f.log.append = async e => { if (fail) throw new Error('RAW SECRET'); return append(e); };
  await f.registry.register(def('one', async () => { throw new NeedsSignIn(); }));
  await assert.rejects(f.registry.sync('one'), /Connector state saved; notification unavailable/);
  assert.equal((await f.log.all()).length, 0);
  fail = false;
  const registry = await createConnectorRegistry({ ...f.deps, scheduler: new Scheduler(f.log) }); t.after(() => registry.close());
  await registry.register(def('one', async () => { throw new NeedsSignIn(); }));
  await assert.rejects(registry.sync('one'));
  assert.equal((await f.log.all()).filter(e => e.type === 'notify').length, 1);
});

test('disabled registry schedules and performs no connector or secret operations', async t => {
  const f = await fixture(t); let schedules = 0, calls = 0;
  const registry = await createConnectorRegistry({ ...f.deps, enabled: false, scheduler: { add: () => { schedules++; }, remove: () => {}, nextRun: () => null } });
  t.after(() => registry.close());
  await registry.register(def('one', async () => { calls++; throw new Error('must not run'); }));
  await assert.rejects(registry.sync('one'), /Connector operations disabled/);
  assert.equal(schedules, 0); assert.equal(calls, 0);
});

test('uncommitted health and registrations remain invisible while pending and after failed vault writes', async t => {
  const f = await fixture(t); let need = true;
  await f.registry.register(def('one', async () => { if (need) throw new NeedsSignIn(); }));
  await assert.rejects(f.registry.sync('one'));
  const before = f.registry.records();
  const write = f.vault.write.bind(f.vault); let rejectWrite!: (e: Error) => void; let pending!: () => void;
  f.vault.write = async () => { pending(); return await new Promise((_, reject) => { rejectWrite = reject; }); };
  let entered = new Promise<void>(r => { pending = r; });
  const registering = f.registry.register(def('two', async () => {}));
  await entered;
  const pendingRegister = f.registry.records();
  rejectWrite(Error('write failed')); await assert.rejects(registering, /Connector state unavailable/);
  assert.deepEqual(pendingRegister, before);
  assert.deepEqual(f.registry.records(), before);
  entered = new Promise<void>(r => { pending = r; }); need = false;
  const health = f.registry.sync('one'); await entered;
  const pendingHealth = f.registry.records();
  rejectWrite(Error('write failed')); await assert.rejects(health, /Connector state unavailable/);
  assert.deepEqual(pendingHealth, before);
  assert.deepEqual(f.registry.records(), before);
  f.vault.write = write;
  await f.registry.register(def('two', async () => {}));
  const durable = (await f.vault.read('System/Connectors.md')).fm.connectors as any[];
  assert.equal(durable[0].last, ''); assert.equal(durable[0].need, 'Sign in again');
  assert.equal((await f.log.all()).filter(e => e.type === 'notify').length, 1);
  await f.registry.sync('one'); assert.equal(f.registry.records()[0].need, undefined);
});

test('failed registration exposes neither health nor callback and can retry', async t => {
  const f = await fixture(t); const write = f.vault.write.bind(f.vault); let calls = 0;
  f.vault.write = async () => { throw Error('failed write'); };
  await assert.rejects(f.registry.register(def('one', async () => { calls++; })), /Connector state unavailable/);
  assert.deepEqual(f.registry.records(), []);
  await assert.rejects(f.registry.sync('one'), /Unknown connector/);
  assert.equal(calls, 0);
  f.vault.write = write;
  await f.registry.register(def('one', async () => { calls++; })); await f.registry.sync('one');
  assert.equal(calls, 1);
});

test('post-write cache failures preserve committed health and published definition', async t => {
  const f = await fixture(t); const upsert = f.index.upsert.bind(f.index);
  f.index.upsert = () => { throw Error('RAW SECRET'); };
  await assert.rejects(f.registry.register(def('one', async () => {})), /Connector state saved; cache unavailable/);
  assert.equal(f.registry.records()[0].id, 'one');
  f.index.upsert = upsert;
  await f.registry.sync('one');
  f.index.upsert = () => { throw Error('RAW SECRET'); };
  f.advance(3_600_000);
  await assert.rejects(f.registry.sync('one'), /Connector state saved; cache unavailable/);
  assert.equal(f.registry.records()[0].last, '2026-10-27T10:00:00.000Z');
  assert.equal(((await f.vault.read('System/Connectors.md')).fm.connectors as any[])[0].last, '2026-10-27T10:00:00.000Z');
  f.index.upsert = upsert;
  f.advance(3_600_000); await f.registry.sync('one');
  assert.equal((f.index.list('connectors')[0] as any).last, '2026-10-27T11:00:00.000Z');
});

test('health snapshots do not expose mutable registry objects', async t => {
  const f = await fixture(t); await f.registry.register(def('one', async () => {}));
  f.registry.records()[0].pillars.push('changed');
  assert.deepEqual(f.registry.records()[0].pillars, ['briefing']);
});

test('NeedsSignIn with a custom need shows that text; plain detail stays redacted as Sign in again', async t => {
  const f = await fixture(t), need = 'Needs Full Disk Access: System Settings › Privacy & Security › Full Disk Access › add node';
  await f.registry.register(def('disk', async () => { throw new NeedsSignIn({ need }); }));
  await assert.rejects(f.registry.sync('disk'), (e: any) => e instanceof NeedsSignIn && e.need === need);
  assert.equal(f.registry.records()[0].need, need); assert.equal((f.index.list('connectors')[0] as any).need, need);
  await f.registry.register(def('google', async () => { throw new NeedsSignIn('RAW TOKEN'); }));
  await assert.rejects(f.registry.sync('google'), (e: any) => e instanceof NeedsSignIn && e.need === undefined);
  assert.equal(f.registry.records()[1].need, 'Sign in again'); assert.ok(!JSON.stringify(f.registry.records()).includes('RAW TOKEN'));
  // The watcher and a restart re-map System/Connectors.md through connectorRecords: the custom text must survive.
  const rebuilt = connectorRecords(await f.vault.read('System/Connectors.md')) as any[];
  assert.deepEqual(rebuilt.map(r => r.need), [need, 'Sign in again']); assert.ok(!JSON.stringify(rebuilt).includes('RAW TOKEN'));
  // The notification names the real problem, not a sign-in.
  const titles = (await f.log.all()).filter(e => e.type === 'notify').map(e => e.title);
  assert.ok(titles.some(t => /needs Full Disk Access$/.test(t)), JSON.stringify(titles)); assert.ok(titles.some(t => /needs sign-in$/.test(t)));
});
