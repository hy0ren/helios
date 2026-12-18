import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityReport, recommendAgents, searchActivity } from '../src/activity.ts';

const at='2026-12-10T01:00:00Z', jobId='job-aaaaaaaa-0000-0000-0000-000000000001';
const job={type:'run',agent:'reader',by:'Reader',title:'Review Atlas',jobId,at};
const available=[{id:'reader',paused:false,tool:'codex',model:'example'}];

test('recommendations use matching tools and configured models and exclude reverted work',()=>{
  const events=[{...job,tool:'local-coder',outcome:'run'},{...job,outcome:'fail'},
    {...job,tool:'codex',model:'example',outcome:'run'},{...job,outcome:'done',touched:['src/index.ts']}];
  const {agents,rows}=activityReport(events as never,[],[],[]);
  assert.equal(agents[0].tools['local-coder'],1);
  assert.equal(agents[0].models['codex / example'],1);
  assert.equal(searchActivity(rows,'Atlas').length,2);
  assert.equal(recommendAgents(agents,'Review changes',available)[0].failed,0);
  assert.deepEqual(recommendAgents(agents,'Review changes',[{...available[0],model:'other'}]),[]);
  const revised=activityReport([...events,{type:'job.review',jobId,review:'reverted',at}] as never,[],[],[]);
  assert.deepEqual(recommendAgents(revised.agents,'Review changes',available),[]);
});

test('masked overnight work links to its report and never trains code recommendations',()=>{
  const {agents,rows}=activityReport([{...job,title:'Overnight task',tool:'codex',model:'example',outcome:'done',link:['briefing','overnight']},
    {type:'notify',title:'Update',at,link:5},{type:'job.review',jobId,review:'tools',at}] as never,[],[],[]);
  assert.equal(rows[0].href,'#/briefing/overnight');
  assert.equal(rows[1].href,'#/command/inbox');
  assert.equal(agents[0].tools.codex,1);
  assert.deepEqual(recommendAgents(agents,'Build app',available),[]);
});

test('project catch-up links to the exact run and preserves the time each file was touched',()=>{
  const {rows}=activityReport([
    {...job,title:'Update icons',proj:'Atlas',outcome:'run',touched:['start.svg']},
    {...job,outcome:'fail',at:'2026-12-10T02:00:00Z'},
    {...job,outcome:'run',at:'2026-12-10T03:00:00Z',touched:['end.svg']},
    {...job,outcome:'done',at:'2026-12-10T04:00:00Z'}
  ] as never,[],[],[]);
  const matches=searchActivity(rows,'What changed in Atlas while I was away?');
  assert.deepEqual(matches.map(r=>r.title),['Update icons','end.svg','start.svg']);
  assert.equal(matches[2].at,at);
  assert.equal(matches[1].at,'2026-12-10T03:00:00Z');
  assert.ok(matches.every(r=>r.href==='#/command/log?job='+jobId));
  assert.equal(searchActivity(rows,'What changed in Atlas?').length,3);
});

test('project names and generic historical questions are not coding assignments',()=>{
  const {agents}=activityReport([{...job,tool:'codex',model:'example',title:'Build Atlas',outcome:'done'}] as never,[],[],[]);
  assert.equal(recommendAgents(agents,'Build another page',available).length,1);
  for(const q of ['Atlas','What changed in app.js?','What changed in Atlas while I was away?'])
    assert.deepEqual(recommendAgents(agents,q,available),[]);
});
