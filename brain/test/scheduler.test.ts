import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Scheduler } from '../src/scheduler.ts';
import { EventLog } from '../src/log.ts';
import { Vault } from '../src/vault.ts';

class Clock {
  time: number;
  timers = new Map<number, { at: number; fn: () => void }>();
  serial = 0;
  constructor(date: Date) { this.time = +date; }
  now = () => new Date(this.time);
  setTimeout = (fn: () => void, ms: number) => { const id = ++this.serial; this.timers.set(id, { at: this.time + ms, fn }); return id; };
  clearTimeout = (id: unknown) => { this.timers.delete(id as number); };
  async advance(ms: number, scheduler: Scheduler) {
    const target = this.time + ms;
    for (;;) {
      const next = [...this.timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > target) break;
      this.time = next[1].at; this.timers.delete(next[0]); next[1].fn(); await scheduler.idle();
    }
    this.time = target;
  }
}
async function fixture(t: any, date = new Date(2026, 9, 27, 5)) {
  const root = await mkdtemp(join(tmpdir(), 'helios-scheduler-'));
  const vault = new Vault(join(root, 'Helios'));
  const log = new EventLog(vault);
  const clock = new Clock(date);
  const scheduler = new Scheduler(log, { now: clock.now, timers: clock });
  t.after(async () => { await scheduler.close(); await rm(root, { recursive: true, force: true }); });
  return { scheduler, clock, log, vault };
}

test('daily uses local time, one nearest timer, and durable restart deduplication', async t => {
  const { scheduler, clock, log } = await fixture(t);
  let runs = 0;
  scheduler.add({ id: 'daily', when: 'daily 05:30', run: async () => { runs++; } });
  scheduler.add({ id: 'later', when: 'daily 06:30', run: async () => {} });
  scheduler.start(); await scheduler.idle();
  assert.equal(clock.timers.size, 1);
  assert.equal(scheduler.nextRun('daily'), new Date(2026, 9, 27, 5, 30).toISOString());
  await clock.advance(30 * 60_000, scheduler); assert.equal(runs, 1);
  await clock.advance(30 * 60_000, scheduler); assert.equal(runs, 1);
  await scheduler.close();
  const second = new Scheduler(log, { now: clock.now, timers: clock });
  second.add({ id: 'daily', when: 'daily 05:30', run: async () => { runs++; } });
  second.start(); await second.idle(); await second.close();
  assert.equal(runs, 1);
  const events = (await log.all()).filter(e => e.jobId === 'daily');
  assert.deepEqual(events.map(e => e.outcome), ['run', 'done']);
  assert.equal(events[0].occurrence, '2026-10-27');
});

test('list orders jobs by next run and reports last outcome and running state', async t => {
  const { scheduler, clock } = await fixture(t);
  scheduler.add({ id: 'later', when: 'daily 06:30', run: async () => {} });
  scheduler.add({ id: 'early', when: 'daily 05:30', run: async () => {} });
  scheduler.start(); await scheduler.idle();
  await clock.advance(30 * 60_000, scheduler);
  const jobs = scheduler.list();
  assert.deepEqual(jobs.map(j => j.id), ['later', 'early']);
  assert.deepEqual(jobs.map(j => j.when), ['daily 06:30', 'daily 05:30']);
  assert.deepEqual(jobs.map(j => j.next), [new Date(2026, 9, 27, 6, 30).toISOString(), new Date(2026, 9, 28, 5, 30).toISOString()]);
  assert.deepEqual(jobs.map(j => j.running), [false, false]);
  assert.equal(jobs[0].last, null);
  assert.equal(jobs[1].last?.outcome, 'done');
});

test('07:00 startup catches today once; interval aligns to four slots per hour', async t => {
  const { scheduler, clock } = await fixture(t, new Date(2026, 9, 27, 7));
  let daily = 0, intervals = 0;
  scheduler.add({ id: 'daily', when: 'daily 05:30', run: async () => { daily++; } });
  scheduler.add({ id: 'sync', when: 'every 15m', run: async () => { intervals++; } });
  scheduler.start(); await scheduler.idle(); assert.equal(daily, 1); assert.equal(intervals, 0);
  await clock.advance(60 * 60_000, scheduler); assert.equal(intervals, 4); assert.equal(daily, 1);
});

test('weekly catches only latest due week; failures are redacted and later schedules run', async t => {
  const { scheduler, clock, log } = await fixture(t, new Date(2026, 9, 27, 7));
  let weekly = 0, attempts = 0;
  scheduler.add({ id: 'weekly', when: 'weekly sun 21:00', run: async () => { weekly++; } });
  scheduler.add({ id: 'throw', when: 'every 15m', run: async () => { attempts++; throw new Error('secret-content'); } });
  scheduler.start(); await scheduler.idle(); assert.equal(weekly, 1);
  await clock.advance(30 * 60_000, scheduler); assert.equal(attempts, 2);
  const events = await log.all();
  assert.equal(events.filter(e => e.outcome === 'fail').length, 2);
  assert.equal(JSON.stringify(events).includes('secret-content'), false);
  assert.equal(events.find(e => e.jobId === 'weekly')!.occurrence, '2026-10-19');
});

test('pending jobs do not overlap and stop aborts their signal', async t => {
  const { scheduler, clock, log } = await fixture(t);
  let resolve!: () => void, runs = 0, signal!: AbortSignal;
  scheduler.add({ id: 'slow', when: 'every 15m', run: async context => {
    runs++; signal = context.signal; await new Promise<void>(r => { resolve = r; });
  } });
  scheduler.start(); await scheduler.idle();
  clock.time += 15 * 60_000;
  const [timerId, timer] = [...clock.timers.entries()][0];
  clock.timers.delete(timerId); timer.fn();
  await scheduler.ready();
  while (!resolve) await new Promise(r => setImmediate(r));
  clock.time += 60 * 60_000;
  scheduler.stop(); assert.equal(signal.aborted, true); assert.equal(runs, 1);
  resolve(); await scheduler.idle(); assert.equal(clock.timers.size, 0);
  assert.equal((await log.all()).at(-1)!.outcome, 'cancel');
});

test('abandoned start retries on restart, terminal failure suppresses catch-up', async t => {
  const { scheduler, log } = await fixture(t, new Date(2026, 9, 27, 7));
  await log.append({ type: 'run', title: 'Scheduled job', source: 'job', jobId: 'daily', schedule: 'daily 05:30', occurrence: '2026-10-27', outcome: 'run' });
  let runs = 0;
  scheduler.add({ id: 'daily', when: 'daily 05:30', run: async () => { runs++; } });
  scheduler.start(); await scheduler.idle(); assert.equal(runs, 1);
});

test('invalid schedules and duplicate ids are rejected', async t => {
  const { scheduler } = await fixture(t);
  for (const when of ['daily 25:00', 'weekly nope 05:00', 'every 0m', 'every 1s']) {
    assert.throws(() => scheduler.add({ id: when, when, run: async () => {} }));
  }
  scheduler.add({ id: 'one', when: 'daily 05:30', run: async () => {} });
  assert.throws(() => scheduler.add({ id: 'one', when: 'daily 05:30', run: async () => {} }));
});


test('sleep and wall-clock jumps collapse overdue slots without replaying backlog', async t => {
  const { scheduler, clock } = await fixture(t);
  let daily = 0, interval = 0;
  scheduler.add({ id: 'daily', when: 'daily 05:30', run: async () => { daily++; } });
  scheduler.add({ id: 'interval', when: 'every 15m', run: async () => { interval++; } });
  scheduler.start(); await scheduler.idle();
  const [id, timer] = [...clock.timers.entries()][0]; clock.timers.delete(id);
  clock.time = +new Date(2026, 9, 27, 10); timer.fn(); await scheduler.idle();
  assert.equal(daily, 1); assert.equal(interval, 1);
  clock.time = +new Date(2026, 9, 27, 6);
  await clock.advance(5 * 60 * 60_000, scheduler);
  assert.equal(daily, 1); assert.equal(interval, 5);
});

test('DST gap and fold each fire once in an isolated local timezone', async t => {
  if (process.env.HELIOS_SCHEDULER_DST !== '1') {
    const env = { ...process.env, TZ: 'America/New_York', HELIOS_SCHEDULER_DST: '1' };
    delete env.NODE_TEST_CONTEXT;
    const result = execFileSync(process.execPath, ['--test', '--test-name-pattern=DST gap', fileURLToPath(import.meta.url)], {
      env, encoding: 'utf8',
    });
    assert.match(result, /pass 1/); return;
  }
  const spring = await fixture(t, new Date(2026, 2, 8, 0));
  let springRuns = 0;
  spring.scheduler.add({ id: 'spring', when: 'daily 02:30', run: async () => { springRuns++; } });
  spring.scheduler.start(); await spring.scheduler.idle();
  assert.equal(spring.scheduler.nextRun('spring'), '2026-03-08T07:00:00.000Z');
  await spring.clock.advance(24 * 60 * 60_000, spring.scheduler);
  assert.equal(springRuns, 1);
  const fall = await fixture(t, new Date(2026, 10, 1, 0));
  let fallRuns = 0;
  fall.scheduler.add({ id: 'fall', when: 'daily 01:30', run: async () => { fallRuns++; } });
  fall.scheduler.start(); await fall.scheduler.idle();
  assert.equal(fall.scheduler.nextRun('fall'), '2026-11-01T05:30:00.000Z');
  await fall.clock.advance(24 * 60 * 60_000, fall.scheduler);
  assert.equal(fallRuns, 1);
  assert.equal(fall.scheduler.nextRun('fall'), '2026-11-02T06:30:00.000Z');
});


test('failed occurrences stay attempted after restart; two abandoned starts exhaust recovery', async t => {
  for (const outcomes of [['run', 'fail'], ['run', 'run']] as const) {
    const { scheduler, log } = await fixture(t, new Date(2026, 9, 27, 7));
    for (const outcome of outcomes) await log.append({ type: 'run', title: 'Scheduled job', source: 'job', jobId: 'daily', schedule: 'daily 05:30', occurrence: '2026-10-27', outcome });
    let runs = 0;
    scheduler.add({ id: 'daily', when: 'daily 05:30', run: async () => { runs++; } });
    scheduler.start(); await scheduler.idle(); assert.equal(runs, 0);
  }
});

test('a failed start append prevents the job from executing', async t => {
  const { log, clock } = await fixture(t, new Date(2026, 9, 27, 7));
  const append = log.append.bind(log);
  log.append = async () => { throw new Error('storage unavailable'); };
  const scheduler = new Scheduler(log, { now: clock.now, timers: clock });
  let runs = 0;
  scheduler.add({ id: 'daily', when: 'daily 05:30', run: async () => { runs++; } });
  scheduler.start(); await scheduler.idle();
  assert.equal(runs, 0); assert.equal(clock.timers.size, 1, 'the next day is still planned'); await scheduler.close();
  log.append = append;
});

test('pre-due restart catches the latest missed daily occurrence since history once', async t => {
  const { scheduler, clock, log } = await fixture(t, new Date(2026, 9, 28, 4));
  await log.append({ type: 'run', title: 'Scheduled job', jobId: 'daily', schedule: 'daily 05:30', occurrence: '2026-10-26', scheduledAt: new Date(2026, 9, 26, 5, 30).toISOString(), outcome: 'done' });
  const seen: { occurrence: string; scheduledAt: string }[] = [];
  const job = { id: 'daily', when: 'daily 05:30', run: async (context: any) => { seen.push(context); } };
  scheduler.add(job); scheduler.start(); await scheduler.idle();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].occurrence, '2026-10-27');
  assert.equal(seen[0].scheduledAt, new Date(2026, 9, 27, 5, 30).toISOString());
  await scheduler.close();
  const restarted = new Scheduler(log, { now: clock.now, timers: clock });
  t.after(() => restarted.close());
  restarted.add(job); restarted.start(); await restarted.idle();
  assert.equal(seen.length, 1);
  await clock.advance(90 * 60_000, restarted);
  assert.deepEqual(seen.map(s => s.occurrence), ['2026-10-27', '2026-10-28']);
});

test('first-ever daily startup before its due time does not invent yesterday', async t => {
  const { scheduler, clock } = await fixture(t, new Date(2026, 9, 28, 4));
  let runs = 0;
  scheduler.add({ id: 'new', when: 'daily 05:30', run: async () => { runs++; } });
  scheduler.start(); await scheduler.idle(); assert.equal(runs, 0);
  await clock.advance(90 * 60_000, scheduler); assert.equal(runs, 1);
});

test('replay skips null and non-object JSONL values and activity identifies its job', async t => {
  const { scheduler, log, vault } = await fixture(t, new Date(2026, 9, 28, 7));
  const { appendFile } = await import('node:fs/promises');
  const event = await log.append({ type: 'system', title: 'seed' });
  const date = new Date(event.at);
  const filename = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  await appendFile(await vault.resolve(`System/Log/${filename}.jsonl`), 'null\n42\n"text"\n[]\n');
  scheduler.add({ id: 'visible-daily', when: 'daily 05:30', run: async () => {} });
  scheduler.start(); await scheduler.idle();
  const events = (await log.all()).filter(e => e && e.jobId === 'visible-daily');
  assert.equal(events.length, 2);
  assert.ok(events.every(e => e.title.includes('visible-daily')));
});

test('older daily downtime collapses to one latest occurrence and future ledger stays ahead of clock rollback', async t => {
  const { scheduler, log } = await fixture(t, new Date(2026, 9, 28, 4));
  for (const [jobId, occurrence] of [['old', '2026-10-01'], ['future', '2026-10-29']]) {
    await log.append({ type: 'run', title: 'Scheduled job', jobId, schedule: 'daily 05:30', occurrence, outcome: 'done' });
  }
  const seen: string[] = [];
  scheduler.add({ id: 'old', when: 'daily 05:30', run: async context => { seen.push(context.occurrence); } });
  scheduler.add({ id: 'future', when: 'daily 05:30', run: async () => { assert.fail('clock rollback must not invent older runs'); } });
  scheduler.start(); await scheduler.idle();
  assert.deepEqual(seen, ['2026-10-27']);
});

test('remove aborts a running job but close awaits cleanup, and re-add never overlaps it', async t => {
  const { scheduler, clock, log } = await fixture(t, new Date(2026, 9, 27, 7));
  let release!: () => void, signal!: AbortSignal, replacementRuns = 0;
  scheduler.add({ id: 'removed', when: 'daily 05:30', run: async context => {
    signal = context.signal; await new Promise<void>(resolve => { release = resolve; });
  } });
  scheduler.start(); await scheduler.ready();
  while (!release) await new Promise(r => setImmediate(r));
  scheduler.remove('removed'); assert.equal(signal.aborted, true); assert.equal(scheduler.nextRun('removed'), null);
  assert.equal(clock.timers.size, 0);
  scheduler.add({ id: 'removed', when: 'daily 05:30', run: async () => { replacementRuns++; } });
  await scheduler.ready(); assert.equal(replacementRuns, 0);
  let finished = false; const close = scheduler.close().then(() => { finished = true; });
  await Promise.resolve(); assert.equal(finished, false);
  release(); await close;
  assert.equal((await log.all()).filter(e => e.outcome === 'run').length, 1);
  assert.equal((await log.all()).at(-1)?.outcome, 'cancel');
});

test('removed pending schedule stops firing and same id can be registered again', async t => {
  const { scheduler, clock } = await fixture(t); let runs = 0;
  scheduler.add({ id: 'replace', when: 'every 15m', run: async () => { runs++; } });
  scheduler.start(); await scheduler.idle(); scheduler.remove('replace');
  assert.equal(clock.timers.size, 0); await clock.advance(15 * 60_000, scheduler); assert.equal(runs, 0);
  scheduler.add({ id: 'replace', when: 'every 15m', run: async () => { runs++; } }); await scheduler.ready();
  await clock.advance(15 * 60_000, scheduler); assert.equal(runs, 1);
});

test('one failed log write skips that run, not every later one, and shutdown still completes', async t => {
  const { log, clock } = await fixture(t);
  const scheduler = new Scheduler(log, { now: clock.now, timers: clock }), append = log.append.bind(log);
  let runs = 0, broken = true;
  log.append = async e => { if (broken) throw new Error('storage unavailable'); return append(e); };
  scheduler.add({ id: 'often', when: 'every 15m', run: async () => { runs++; } });
  scheduler.start(); await scheduler.ready();
  await clock.advance(15 * 60_000, scheduler); assert.equal(runs, 0);
  broken = false; await clock.advance(15 * 60_000, scheduler); assert.equal(runs, 1);
  broken = true; await clock.advance(15 * 60_000, scheduler);
  await scheduler.close();
});

test('a job added with no catch-up waits for its next time', async t => {
  const { scheduler } = await fixture(t, new Date(2026, 9, 27, 10));
  let runs = 0; scheduler.start(); await scheduler.idle();
  scheduler.add({ id: 'new', when: 'daily 05:30', catchUp: false, run: async () => { runs++; } });
  await scheduler.idle(); assert.equal(runs, 0); assert.equal(scheduler.nextRun('new'), new Date(2026, 9, 28, 5, 30).toISOString());
});

test('holding schedules for an update defers a due job without losing or repeating it', async t=>{
  const {scheduler,clock}=await fixture(t);
  let runs=0;
  scheduler.add({id:'held',when:'daily 05:30',run:async()=>{runs++;}});
  scheduler.start(); await scheduler.idle();
  scheduler.hold(true);
  await clock.advance(31*60000,scheduler);
  assert.equal(runs,0);
  scheduler.hold(false); await scheduler.idle();
  assert.equal(runs,1);
  await clock.advance(60000,scheduler);
  assert.equal(runs,1);
});
