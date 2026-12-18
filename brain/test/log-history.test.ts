import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog, type HeliosEvent } from '../src/log.ts';
import { foldJobs, isAgentJob } from '../src/jobs/store.ts';

test('history modes preserve source order and the existing consumers’ predicates', async t => {
  const dirRoot = await mkdtemp(join(tmpdir(), 'history-'));
  t.after(() => rm(dirRoot, { recursive: true, force: true }));
  const vault = new Vault(join(dirRoot, 'Helios'));
  const log = new EventLog(vault);
  assert.deepEqual(await log.history('jobs'), []);
  const dir = await vault.resolve('System/Log');
  await mkdir(dir, { recursive: true });
  const events = [
    { type: 'run', jobId: 'job-12345678-1234-1234-1234-123456789abc', title: 'job', at: '2020-01-01T00:00:00Z' },
    { type: 'run', jobId: 'daily', schedule: 'daily', occurrence: '2020-01-01', title: 'scheduled', at: '2020-01-01T00:00:00Z' },
    { type: 'team-run', title: 'team', at: '2020-01-01T00:00:00Z' },
    { type: 'notify.read', title: 'read', at: '2020-01-01T00:00:00Z' },
    { type: 'run', jobId: 'job-invalid', title: 'other', at: 'bad' },
    null,
  ];
  await writeFile(join(dir, '2020-01-02.jsonl'), events.slice(3).map(e => JSON.stringify(e)).join('\n') + '\n{bad\n');
  await writeFile(join(dir, '2020-01-01.jsonl'), events.slice(0, 3).map(e => JSON.stringify(e)).join('\n') + '\n');
  await writeFile(join(dir, 'ignore.jsonl'), JSON.stringify(events[0]));
  const all = await log.all();
  assert.deepEqual(all, events);
  assert.deepEqual(await log.history('jobs'), all.filter(isAgentJob));
  assert.deepEqual(await log.history('schedule'), all.filter(e => e && e.type === 'run' && typeof e.jobId === 'string' && typeof e.schedule === 'string' && typeof e.occurrence === 'string'));
  assert.deepEqual(await log.history('team'), all.filter(e => e?.type === 'team-run'));
  assert.deepEqual(await log.activity(), events.slice(0, 3));
  const pending = log.append({ type: 'team-run', title: 'new team' });
  const history = log.history('team');
  assert.deepEqual(await history, [events[2], await pending]);
});

test('history replays markers across multiple daily files over the helper threshold', async t => {
  const root = await mkdtemp(join(tmpdir(), 'history-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const vault = new Vault(join(root, 'Helios'));
  const log = new EventLog(vault);
  const dir = await vault.resolve('System/Log');
  await mkdir(dir, { recursive: true });

  const at = '2020-01-01T00:00:00Z';
  const jobId = 'job-12345678-1234-1234-1234-123456789abc';
  const jobStart: HeliosEvent = { type: 'run', id: 'job-start', jobId, title: 'Job', at, outcome: 'run' };
  const jobDone: HeliosEvent = { ...jobStart, id: 'job-done', at: '2020-01-03T00:00:00Z', outcome: 'done' };
  const scheduleStart: HeliosEvent = {
    type: 'run', id: 'schedule-start', jobId: 'daily', schedule: 'daily', occurrence: '2020-01-01', title: 'Scheduled', at, outcome: 'run',
  };
  const scheduleDone: HeliosEvent = { ...scheduleStart, id: 'schedule-done', at: jobDone.at, outcome: 'done' };
  const team: HeliosEvent = { type: 'team-run', id: 'team-run', title: 'Team', at };
  const filler = JSON.stringify({ type: 'run', agent: 'Helios', title: 'Harness tool step', at, detail: 'x'.repeat(1000) }) + '\n';
  const dayRows = filler.repeat(400);
  assert.ok(Buffer.byteLength(dayRows) < 1024 * 1024);
  assert.ok(Buffer.byteLength(dayRows) * 3 > 1024 * 1024);

  // Create newest first. The last marker in each file has no trailing newline.
  await writeFile(join(dir, '2020-01-03.jsonl'), dayRows + JSON.stringify(scheduleDone) + '\n' + JSON.stringify(jobDone));
  await writeFile(join(dir, '2020-01-02.jsonl'), dayRows + JSON.stringify(team));
  await writeFile(join(dir, '2020-01-01.jsonl'), dayRows + JSON.stringify(scheduleStart) + '\n' + JSON.stringify(jobStart));

  const all = await log.all();
  const jobs = await log.history('jobs');
  const now = new Date('2020-01-04T00:00:00Z');
  const folded = foldJobs(jobs, now);
  assert.deepEqual(jobs, [jobStart, jobDone]);
  assert.deepEqual(folded, foldJobs(all, now));
  assert.equal(folded.jobs.get(jobId)?.st, 'done');
  assert.deepEqual(await log.history('schedule'), [scheduleStart, scheduleDone]);
  assert.deepEqual(await log.history('team'), [team]);
  assert.deepEqual(await log.activity(), [scheduleStart, jobStart, team, scheduleDone, jobDone]);
});
