import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdir, symlink, writeFile, unlink, mkdtemp, rm, stat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createOvernight, overnightQueue } from '../src/jobs/overnight.ts';
import { createRunner } from '../src/jobs/runner.ts';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { createAgents } from '../src/agents.ts';
import { createTeams } from '../src/harness/teams.ts';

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

test('mission cost ceilings fail closed and deadlines stop queued and running work', async t => {
  const {deps, task, advance} = await setup(t);
  const cancelled:string[] = [];
  const queue = await overnightQueue({...deps, cancel:async id => { cancelled.push(id); return true; }});
  const id = '12345678-1234-1234-1234-123456789abc';
  await assert.rejects(queue.add(task, {id, maxCostUsd: 1}), /cost/i);
  const deadlineAt = new Date(deps.now()+90000).toISOString();
  await queue.add(task, {id, deadlineAt});
  advance(); await queue.tick();
  assert.equal(queue.linked()[0].state, 'running');
  advance(); await queue.tick();
  assert.deepEqual(cancelled, ['job-1']);
  assert.notEqual(queue.linked()[0].state, 'running');
  await queue.tick();
  assert.deepEqual(cancelled, ['job-1']);
  await assert.rejects(queue.add({...task, at:new Date(deps.now()+60000).toISOString()}, {id:'22345678-1234-1234-1234-123456789abc', deadlineAt}), /deadline|time|budget/i);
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

test('scheduled agents dispatch through the runner, capture private reports and cancel without replay', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'night-run-'));
  t.after(() => rm(dataDir,{recursive:true,force:true}));
  const vault = new Vault(join(dataDir,'Helios'));
  await vault.ensureLayout();
  const log = new EventLog(vault), agents = createAgents({vault,log});
  await agents.seed();
  const teams = createTeams({vault,tools:()=>[]});
  let now = Date.now(), launches = 0;
  t.mock.method(Date,'now',()=>now);
  const runner = createRunner({
    agents,log,jobsDir:join(dataDir,'jobs'),caps:{capped:()=>false,hit:()=>{}},
    url:'http://127.0.0.1:4100',mcp:{command:'/node',args:[]},
    spawn:(_cmd,args,opts)=>{
      launches++;
      const script = args.includes('hermes') ? "console.log('First line');process.stdout.write('Last line '+process.env.HELIOS_JOB_TOKEN)" :
        `let input=''; for await(const chunk of process.stdin) input+=chunk;
        if(input.includes('wait here')) setInterval(()=>{},1000);
        else {
          console.log(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',name:'Bash',input:{command:'private marker'}}]}}));
          console.log(JSON.stringify({type:'result',subtype:'success',result:input.includes('private marker')?'Evidence ready':'Missing task'}));
        }`;
      const child=spawn(process.execPath,['--input-type=module','-e',script],{env:opts.env,stdio:'pipe'});
      t.after(()=>{if(child.exitCode===null)child.kill();});
      return child;
    },
  });
  const queue=await createOvernight(dataDir,runner,agents,teams);
  const at=new Date(now+10000).toISOString();
  const a=await queue.add({at,agent:'scout',task:'private marker'});
  const b=await queue.add({at,agent:'hermes',task:'private marker'});
  now+=12000;
  await queue.tick();
  for(let i=0;i<200 && queue.list().some(row=>row.state!=='done');i++)await delay(20);
  const get=(id:string)=>queue.list().find(row=>row.id===id)!;
  assert.equal(get(a.id).result,'Evidence ready');
  assert.equal(get(b.id).result,'First line\nLast line [token]');
  const c=await queue.add({at:new Date(now+10000).toISOString(),agent:'scout',task:'wait here'});
  now+=12000;
  await queue.tick();
  assert.equal(get(c.id).state,'running');
  await queue.act(c.id,'cancel');
  assert.equal(get(c.id).state,'cancelled');
  assert.equal(await runner.resumeJob(get(c.id).jobId!),false);
  const events=await log.all();
  assert.ok(events.some(e=>e.type==='notify'&&e.link?.[1]==='overnight'));
  assert.doesNotMatch(JSON.stringify(events),/private marker|wait here|Evidence ready|First line|For morning review/);
  const changed=await queue.add({at:new Date(now+10000).toISOString(),agent:'scout',task:'private marker'});
  await agents.patch('scout',{brief:'A different assignment'});
  now+=12000;
  const restarted=await createOvernight(dataDir,runner,agents,teams);
  await restarted.tick();
  assert.equal(restarted.list().find(row=>row.id===changed.id)?.state,'failed');
  assert.equal(restarted.list().find(row=>row.id===a.id)?.result,'Evidence ready');
  assert.equal(launches,3);
});

test('patch preview accepts only private regular files in the team run folder',async t=>{
  const {deps,task,advance}=await setup(t);
  const jobId='job-aaaaaaaa-1111-2222-3333-444444444444';
  const queue=await overnightQueue({...deps,choices:async()=>[{team:'design',tool:'Claude',label:'Design',fingerprint:'1'}],start:async()=>jobId});
  const {id}=await queue.add({at:task.at,team:'design',project:'/test',task:task.task});
  advance();await queue.tick();await queue.finish(jobId,{outcome:'done'});
  const root=join(deps.dataDir,'team-runs'), file=join(root,jobId+'.patch');
  await mkdir(root);
  await symlink(join(deps.dataDir,'overnight.json'),file);
  await assert.rejects(queue.patch(id));
  await unlink(file);
  await writeFile(file,'diff --git a b',{mode:0o600});
  assert.deepEqual(await queue.patch(id),{patch:'diff --git a b'});
});
