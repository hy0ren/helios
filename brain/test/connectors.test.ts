import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSecrets, type ProcessRunner } from '../src/secrets.ts';
import { createConnectorRegistry, NeedsSignIn, type ConnectorDef } from '../src/connectors/base.ts';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { Scheduler } from '../src/scheduler.ts';
import { connectorRecords } from '../src/collections.ts';

const fakeSecrets = { get: async () => null, set: async () => {}, del: async () => {} };
const def = (id: string, sync: ConnectorDef['sync']): ConnectorDef => ({ id, name: id, logo: id, what: 'Test data', pillars: ['briefing'], tier: 'local', access: 'Read-only', every: 'every 15m', sync });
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

test('secrets use stdin hex only, round-trip with fake runner, never spawn real Keychain', async () => {
  let stored: string | null = null;
  const calls: any[] = [];
  const run: ProcessRunner = async (file, args, input) => {
    calls.push({ file, args, input });
    if (args[0] === '-i') { stored = Buffer.from(/ -X ([a-f0-9]*)\n$/.exec(input!)![1], 'hex').toString('utf8'); return { code: 0, stdout: '', stderr: '' }; }
    if (args[0] === 'delete-generic-password') { stored = null; return { code: 0, stdout: '', stderr: '' }; }
    return stored === null ? { code: 44, stdout: '', stderr: 'not found' } : { code: 0, stdout: stored + '\n', stderr: '' };
  };
  const secrets = createSecrets({ service: 'helios-test', run });
  assert.equal(await secrets.get('google.refresh'), null);
  const value = 'token"\nexit\n秘密';
  await secrets.set('google.refresh', value);
  assert.equal(await secrets.get('google.refresh'), value);
  await secrets.del('google.refresh'); assert.equal(await secrets.get('google.refresh'), null);
  const add = calls.find(c => c.args[0] === '-i');
  assert.equal(add.file, '/usr/bin/security'); assert.deepEqual(add.args, ['-i', '-q']);
  assert.ok(!JSON.stringify(add.args).includes(value)); assert.equal(add.input.split('\n').length, 2);
  assert.match(add.input, /^add-generic-password -U -s helios-test -a google.refresh -X [a-f0-9]+\n$/);
});

test('secrets reject command injection/oversize before runner and redact all runner failures', async () => {
  let count = 0;
  const secrets = createSecrets({ run: async () => { count++; throw new Error('RAW SECRET'); } });
  for (const key of ['bad key', '-flag', 'x\nexit', '']) await assert.rejects(secrets.get(key), /Invalid secret identifier/);
  await assert.rejects(secrets.set('key', 'x'.repeat(2048)), /Secret exceeds Keychain input limit/);
  assert.equal(count, 0);
  await assert.rejects(secrets.get('key'), e => String(e) === 'Error: Keychain operation failed');
  for (const code of [1, 36, 128]) {
    const denied = createSecrets({ run: async () => ({ code, stdout: 'RAW SECRET', stderr: 'RAW SECRET' }) });
    for (const op of [() => denied.get('key'), () => denied.set('key', 'value'), () => denied.del('key')]) await assert.rejects(op(), /Keychain operation failed/);
  }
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

test('nonsecret identity/cursor metadata survives restart but never enters generic wire records', async t => {
  const f = await fixture(t); await f.registry.register(def('one', async () => {}));
  await f.registry.updateMetadata('one', { accountId: 'account-1', itemId: 'item-1', secretRef: 'google.refresh', syncState: { cursor: 'opaque-cursor' }, expiry: '2026-11-01' });
  const stored = (await f.vault.read('System/Connectors.md')).fm.connectors as any[];
  assert.equal(stored[0].accountId, 'account-1'); assert.equal(stored[0].syncState.cursor, 'opaque-cursor');
  const registry = await createConnectorRegistry({ ...f.deps, scheduler: new Scheduler(f.log) }); t.after(() => registry.close());
  const record = registry.records()[0]; assert.equal(record.expiry, '2026-11-01');
  assert.ok(!JSON.stringify(record).includes('opaque-cursor')); assert.ok(!JSON.stringify(record).includes('google.refresh'));
  await assert.rejects(registry.updateMetadata('one', { accessToken: 'no' } as any), /Invalid connector metadata/);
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

test('Keychain printable envelope round-trips UTF8, multiline, trailing newline and literal hex', async () => {
  let stored = ''; let calls = 0;
  const run: ProcessRunner = async (_file, args, input) => {
    calls++;
    if (args[0] === '-i') { stored = Buffer.from(/ -X ([a-f0-9]+)\n$/.exec(input!)![1], 'hex').toString('utf8'); return { code: 0, stdout: '', stderr: '' }; }
    // Apple prints nonprintable password bytes as one hex value.
    const bytes = Buffer.from(stored, 'utf8');
    const printable = [...bytes].every(byte => byte >= 32 && byte <= 126);
    return { code: 0, stdout: (printable ? stored : bytes.toString('hex')) + '\n', stderr: '' };
  };
  const secrets = createSecrets({ run });
  for (const value of ['秘密', 'line one\nline two', 'last line\n', '0xdeadbeef', 'deadbeef', 'helios-secret:v1:literal', '']) {
    await secrets.set('test', value); assert.equal(await secrets.get('test'), value);
    assert.match(stored, /^helios-secret:v1:/);
  }
  stored = '秘密'; await assert.rejects(secrets.get('test'), /Keychain legacy value requires replacement/);
  stored = 'legacy plain ASCII'; assert.equal(await secrets.get('test'), stored);
  stored = '0xdeadbeef'; await assert.rejects(secrets.get('test'), /Keychain legacy value requires replacement/);
  stored = 'helios-secret:v1:!invalid'; await assert.rejects(secrets.get('test'), /Keychain operation failed/);
  const before = calls;
  await assert.rejects(secrets.set('test', 'x'.repeat(1510)), /Secret exceeds Keychain input limit/);
  assert.equal(calls, before);
});

test('uncommitted health and metadata remain invisible while pending and after failed vault writes', async t => {
  const f = await fixture(t); let need = true;
  await f.registry.register(def('one', async () => { if (need) throw new NeedsSignIn(); }));
  await assert.rejects(f.registry.sync('one'));
  await f.registry.updateMetadata('one', { syncState: { cursor: 'committed' } });
  const before = f.registry.records(), beforeMetadata = f.registry.getMetadata('one');
  const write = f.vault.write.bind(f.vault); let rejectWrite!: (e: Error) => void; let pending!: () => void;
  f.vault.write = async () => { pending(); return await new Promise((_, reject) => { rejectWrite = reject; }); };
  let entered = new Promise<void>(r => { pending = r; });
  const metadata = f.registry.updateMetadata('one', { syncState: { cursor: 'uncommitted' }, expiry: 'new expiry' });
  await entered;
  const pendingMetadata = f.registry.records(), pendingCursor = f.registry.getMetadata('one');
  rejectWrite(Error('write failed')); await assert.rejects(metadata, /Connector state unavailable/);
  assert.deepEqual(pendingMetadata, before);
  assert.deepEqual(pendingCursor, beforeMetadata);
  assert.deepEqual(f.registry.getMetadata('one'), beforeMetadata);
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
  assert.equal(durable[0].syncState.cursor, 'committed'); assert.equal(durable[0].need, 'Sign in again');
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

test('post-write cache failures preserve committed metadata and published definition', async t => {
  const f = await fixture(t); const upsert = f.index.upsert.bind(f.index);
  f.index.upsert = () => { throw Error('RAW SECRET'); };
  await assert.rejects(f.registry.register(def('one', async () => {})), /Connector state saved; cache unavailable/);
  assert.equal(f.registry.records()[0].id, 'one');
  f.index.upsert = upsert;
  await f.registry.sync('one');
  f.index.upsert = () => { throw Error('RAW SECRET'); };
  await assert.rejects(f.registry.updateMetadata('one', { syncState: { cursor: 'durable' } }), /Connector state saved; cache unavailable/);
  assert.equal(f.registry.getMetadata('one').syncState?.cursor, 'durable');
  assert.equal(((await f.vault.read('System/Connectors.md')).fm.connectors as any[])[0].syncState.cursor, 'durable');
  f.index.upsert = upsert;
  await f.registry.updateMetadata('one', { expiry: 'retry cache update' });
  assert.equal((f.index.list('connectors')[0] as any).expiry, 'retry cache update');
});

test('health snapshots and metadata accessors do not expose mutable registry objects', async t => {
  const f = await fixture(t); await f.registry.register(def('one', async () => {}));
  await f.registry.updateMetadata('one', { syncState: { cursor: 'committed' } });
  f.registry.getMetadata('one').syncState!.cursor = 'changed';
  f.registry.records()[0].pillars.push('changed');
  assert.equal(f.registry.getMetadata('one').syncState?.cursor, 'committed');
  assert.deepEqual(f.registry.records()[0].pillars, ['briefing']);
});

test('legacy Apple bare even hex output requires replacement instead of silently becoming a different secret', async () => {
  for (const output of ['00ff', '616263', '0x00ff']) {
    const secrets = createSecrets({ run: async () => ({ code: 0, stdout: output + '\n', stderr: '' }) });
    await assert.rejects(secrets.get('legacy'), /legacy value requires replacement/);
  }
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
