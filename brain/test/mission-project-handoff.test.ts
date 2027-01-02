import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Vault } from '../src/vault.ts';
import { createMissions } from '../src/missions.ts';
import { createHarness } from '../src/harness/session.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';

test('project handoff records one scoped turn, survives restart and enforces budget', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'mission-project-')); t.after(()=>rm(dir,{recursive:true,force:true}));
  const project=join(dir,'project'); await mkdir(project);
  await writeFile(join(project,'one.js'),'original one'); await writeFile(join(project,'two.js'),'unrelated staged work');
  execFileSync('git',['init','-q'],{cwd:project}); execFileSync('git',['add','two.js'],{cwd:project});
  const index=await readFile(join(project,'.git/index'));
  const vault=new Vault(join(dir,'vault')); await vault.ensureLayout();
  const session='chat-12345678-1234-1234-1234-123456789abc', updatedAt='2030-01-01T00:00:00.000Z';
  await vault.write('Chats/session.md',{id:session,type:'harness',sensitivity:'local',source:{kind:'user',ref:session}},'');
  const events:any[]=[], sends:any[]=[];
  const harness={get:()=>({id:session,title:'Fixture',backend:'Codex',state:'idle',updatedAt}),events:()=>events,
    send:async (...args:any[])=>{sends.push(args); events.push({t:'user',turnId:args[5].turnId,seq:1});return {turnId:args[5].turnId};}};
  const repo=(createMissions as any)(vault,undefined,Date.now,harness);
  let m=(await repo.apply({action:'create',title:'Repair project',budget:{maxRuns:1},origin:{channel:'dm-helios',thread:'m-12345678-1234-1234-1234-123456789abc'}})).mission;
  const change=async(action:string,fields:any)=>{m=(await repo.apply({action,id:m.id,revision:m.revision,...fields})).mission;};
  await change('task',{title:'Repair'}); const task=m.tasks[0].id;
  await change('link',{type:'session',ref:session});
  await change('project',{task,session,backend:'Codex',updatedAt,brief:'Fix the two files',confirm:true});
  assert.equal(sends.length,1); assert.equal(sends[0][1],'Fix the two files');
  assert.equal(await readFile(join(project,'two.js'),'utf8'),'unrelated staged work');
  assert.deepEqual(await readFile(join(project,'.git/index')),index);
  await assert.rejects(change('project',{task,session,backend:'Codex',updatedAt,brief:'Retry',confirm:true}),/budget|active/i);
  const restarted=(await (createMissions as any)(vault,undefined,Date.now,harness).list()).missions[0];
  assert.equal(restarted.origin.channel,'dm-helios'); assert.equal(restarted.tasks[0].assignments.length,1);
  assert.equal(restarted.tasks[0].assignments[0].state,'running');
  events.push({t:'done',outcome:'interrupted',turnId:sends[0][5].turnId,seq:2});
  assert.equal((await repo.list()).missions[0].tasks[0].assignments[0].state,'cancelled');
  assert.equal(sends.length,1);
});

test('real harness accepts only a confirmed handoff to the reviewed session', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'mission-harness-')); const project=join(dir,'project'); await mkdir(project);
  const vault=new Vault(join(dir,'vault')); await vault.ensureLayout();
  const index=new Index(':memory:'); let received='';
  const harness=await createHarness({vault,index,log:new EventLog(vault),dataDir:dir,
    backendFactory:()=>({async *turn(_history:any,text:string){received=text; yield {t:'text',v:'Done'} as const;},close(){}})});
  t.after(async()=>{await harness.close();await rm(dir,{recursive:true,force:true});});
  const {id}=await harness.create({cwd:project,backend:'Codex',mode:'default'});
  const repo=createMissions(vault,undefined,Date.now,harness); let m=(await repo.apply({action:'create',title:'Fix project'})).mission;
  const change=async(action:string,fields:any)=>{m=(await repo.apply({action,id:m.id,revision:m.revision,...fields})).mission;};
  await change('task',{title:'Repair'}); await change('link',{type:'session',ref:id});
  const session=harness.get(id), input={task:m.tasks[0].id,session:id,backend:session.backend,updatedAt:session.updatedAt,brief:'Fix the project',confirm:true};
  await assert.rejects(change('project',{...input,confirm:false}),/confirm/i);
  await assert.rejects(change('project',{...input,updatedAt:'2000-01-01T00:00:00.000Z'}),/review/i);
  await change('project',input);
  for(let i=0;i<100&&!received;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(received,'Fix the project');
});
