import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { createDecisionHistory } from '../src/decision-history.ts';
import { activityReport, searchActivity } from '../src/activity.ts';
import { extendTimeMachine, filterTimeMachine, summarizeTimeMachine } from '../src/time-machine.ts';

test('decision history persists rationale, provenance and a single append-only revision', async t => {
  const root=await mkdtemp(join(tmpdir(),'helios-decisions-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const vault=new Vault(root), history=createDecisionHistory(vault);
  const sources={missions:[],projects:[{id:'demo',name:'Demo'}],chats:[]};
  const first=await history.add({text:'Use a monorepo',reason:'A single CI queue',status:'inferred',links:[
    {type:'project',ref:'demo'},{type:'evidence',ref:'Build report from May'}]},sources);
  assert.equal(await vault.sensitivityFor('System/Decisions/'+first.id+'.md'),'local');
  const promoted={text:'Keep the monorepo',reason:'Shared release cadence',status:'confirmed',supersedes:first.id};
  const answers=await Promise.allSettled([history.add(promoted,sources),history.add(promoted,sources)]);
  assert.equal(answers.filter(x=>x.status==='fulfilled').length,1);
  const {decisions}=await createDecisionHistory(vault).list();
  assert.equal(decisions.length,2);
  const original=decisions.find(d=>d.id===first.id)!;
  assert.equal(original.supersededBy,decisions.find(d=>d.id!==first.id)?.id);
  assert.equal(original.reason,'A single CI queue');
  assert.equal(decisions.find(d=>d.id!==first.id)?.links[0]?.ref,'demo');
  await assert.rejects(history.add({...promoted,supersedes:undefined,links:[{type:'chat',ref:'chat-29f157d9-3df6-4118-b6d0-be117bd235ea'}]},sources),/saved conversation/);
  await assert.rejects(history.add({...promoted,supersedes:undefined,links:[{type:'evidence',ref:''}]},sources),/evidence/i);
});

test('time machine filters by structured IDs, searches decision reasoning and summarizes unavailable file history', () => {
  const at='2026-04-02T23:00:00.000Z';
  const {rows}=activityReport([],[],[{id:'other',title:'Other',updatedAt:at}],
    [{id:'chat-a',title:'Integration',cwd:'/shared/demo',updatedAt:at,changes:[{path:'src/server.ts',at}]}]);
  extendTimeMachine(rows,[{id:'d',text:'Keep queues',reason:'Avoid duplicate runs',status:'confirmed',at,links:[{type:'project',ref:'demo'}]}]);
  assert.equal(filterTimeMachine(searchActivity(rows,'duplicate'),{project:'demo'}).length,1);
  assert.equal(filterTimeMachine(rows,{agent:'absent'}).length,0);
  const summary=summarizeTimeMachine(filterTimeMachine(rows,{project:'demo'}));
  assert.equal(summary.fileChanges,1);
  assert.equal(summary.decisions,1);
  assert.equal(summary.projectSessions,1);
});
