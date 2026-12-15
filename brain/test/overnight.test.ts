import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { overnightQueue } from '../src/jobs/overnight.ts';

async function setup(t: import('node:test').TestContext) {
  const dataDir = await mkdtemp(join(tmpdir(), 'overnight-'));
  t.after(() => rm(dataDir, { recursive:true, force:true }));
  let now = Date.parse('2026-12-17T22:00:00Z'), starts = 0;
  const choices = [{ agent:'scout', label:'Scout', tool:'claude', fingerprint:'v1' }];
  const deps = { dataDir, now:()=>now, choices:async()=>choices,
    start:async()=> 'job-' + ++starts, cancel:async()=>true };
  const queue = await overnightQueue(deps);
  const task = { at:new Date(now+60000).toISOString(), agent:'scout', task:'Research layouts' };
  return { queue, deps, choices, task, advance:()=>{now+=61000;}, starts:()=>starts };
}

test('queued work survives a restart, claims once and records the report privately', async t => {
  const {queue, deps, task, advance, starts} = await setup(t);
  const {id} = await queue.add(task);
  await queue.tick();
  assert.equal(starts(),0);
  const next = await overnightQueue(deps);
  advance();
  await Promise.all([next.tick(), next.tick()]);
  assert.equal(starts(),1);
  await next.finish('job-1',{ outcome:'done', text:'Research complete. Tests passed.' });
  assert.equal(next.list()[0].result,'Research complete. Tests passed.');
  await next.act(id,'review');
  assert.equal((await overnightQueue(deps)).list()[0].reviewed,true);
  assert.equal((await stat(join(deps.dataDir,'overnight.json'))).mode & 0o777,0o600);
});

test('rejects untrusted fields, changed assignments and stale replay', async t=>{
  const {queue, deps, choices, task, advance, starts} = await setup(t);
  await assert.rejects(queue.add({...task,approved:true}));
  await assert.rejects(queue.add({...task,agent:'absent'}));
  await assert.rejects(queue.add({...task,at:'yesterday'}));
  await queue.add(task);
  await queue.add(task);
  const {id} = await queue.add(task);
  await queue.act(id,'cancel');
  advance(); choices[0].fingerprint = 'v2';
  await queue.tick();
  assert.equal(starts(),0);
  assert.deepEqual(queue.list().map(i=>i.state).sort(),['cancelled','failed','failed']);
  await queue.add({...task,at:new Date(deps.now()+5000).toISOString()});
  advance(); await queue.tick();
  const restarted = await overnightQueue(deps);
  await restarted.tick();
  assert.equal(starts(),1);
  assert.equal(restarted.list()[0].state,'failed');
});
