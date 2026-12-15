import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activityRows } from '../src/activity-filter.ts';
import { activityReport, searchActivity } from '../src/activity.ts';

const at = '2026-12-10T01:00:00Z', jobId = 'job-aaaaaaaa-0000-0000-0000-000000000001';
const start = { type:'run', agent:'reader', by:'Reader', tool:'codex', title:'Review mobile app', id:'start', jobId, at, outcome:'run' };
const events = [start, {...start,id:'failed',outcome:'fail',detail:'Offline',at:'2026-12-10T01:01:00Z'},
  {...start,id:'resume',at:'2026-12-10T01:02:00Z'}, {...start,id:'end',outcome:'done',at:'2026-12-10T01:03:00Z',touched:['app.js']},
  {type:'approval',title:'Send message',outcome:'need',at,id:'ask'}];

test('activity prefilter keeps jobs and approvals with or without the helper',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'activity-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'events');
  const marker=JSON.stringify({type:'run',agent:'Helios',title:'Harness tool step',outcome:'done'})+'\n';
  await writeFile(file,marker.repeat(18000)+'broken\n'+events.map(e=>JSON.stringify(e)).join('\n'));
  assert.deepEqual(await activityRows(file),events);
  assert.deepEqual(await activityRows(file,join(dir,'missing')),events);
});

test('timeline joins project, file, chat, approval and job evidence without returning diffs or prompts',()=>{
  const report=activityReport(events as never, [{id:'chat-1',title:'Mobile launch',updatedAt:at,messages:[{text:'PRIVATE_PROMPT'}]}],
    [{id:'p-one',name:'Atlas',updatedAt:at}], [{id:'chat-2',title:'Review Atlas',cwd:'/tmp/Atlas',updatedAt:at,changes:[{path:'entry.js',at,diff:'PRIVATE_DIFF'}]}]);
  assert.equal(report.agents[0].retries,1);
  assert.equal(report.agents[0].seconds,120);
  assert.equal(report.agents[0].failed,1);
  assert.equal(report.agents[0].done,1);
  assert.equal(report.agents[0].tools.codex,2);
  assert.equal(searchActivity(report.rows,'What changed in Atlas while I was away?').length,3);
  assert.ok(report.rows.some(r=>r.kind==='Approval'));
  assert.ok(report.rows.some(r=>r.title.includes('app.js')));
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE_/);
});
