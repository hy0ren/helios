import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filteredRows } from '../src/activity-filter.ts';
import { activityReport, activitySummary, searchActivity } from '../src/activity.ts';

const at = '2026-12-10T01:00:00Z', jobId = 'job-aaaaaaaa-0000-0000-0000-000000000001';
const start = { type:'run', agent:'reader', by:'Reader', tool:'codex', title:'Review mobile app', id:'start', jobId, at, outcome:'run' };
const events = [start, {...start,id:'failed',outcome:'fail',detail:'Offline',at:'2026-12-10T01:01:00Z'},
  {...start,id:'resume',at:'2026-12-10T01:02:00Z'}, {...start,id:'end',outcome:'done',at:'2026-12-10T01:03:00Z',touched:['app.js']},
  {type:'approval',title:'Send message',outcome:'need',at,id:'ask'}];
const marker=JSON.stringify({type:'run',agent:'Helios',title:'Harness tool step',outcome:'done'})+'\n';

test('activity prefilter keeps jobs and approvals with or without the helper',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'activity-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'events');
  await writeFile(file,marker.repeat(18000)+'broken\n'+events.map(e=>JSON.stringify(e)).join('\n'));
  assert.deepEqual(await filteredRows([file],'activity'),events);
  assert.deepEqual(await filteredRows([file],'activity',join(dir,'missing')),events);
});

test('activity batches sparse files through one helper and parses dense files directly',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'activity-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const a=join(dir,'a'), b=join(dir,'b'), helper=join(dir,'helper');
  const selected = {...events[1], detail:'Read through helper'};
  await writeFile(helper, '#!/bin/sh\nprintf "%s\\n" helios-activity-filter-v1\nprintf "%s\\n" "$*" >> "$0.calls"\n'+
    `sed 's/Offline/Read through helper/'\nprintf "%s\\n" helios-activity-filter-end-v1\n`, {mode:0o700});
  await writeFile(a, marker.repeat(8000)+JSON.stringify(events[0]));
  await writeFile(b, JSON.stringify(events[1])+'\nbroken\n'+marker.repeat(8000));
  assert.deepEqual(await filteredRows([a,b],'activity',helper),[events[0],selected]);
  assert.equal(await readFile(helper+'.calls','utf8'),'--stream-v1 activity\n');

  const approval = {...events[4], detail:'x'.repeat(1000)};
  await writeFile(a,(JSON.stringify(approval)+'\n').repeat(1000));
  await writeFile(b,(JSON.stringify(approval)+'\n').repeat(1000));
  assert.equal((await filteredRows([a,b],'activity',helper)).length,2000);
  assert.equal(await readFile(helper+'.calls','utf8'),'--stream-v1 activity\n');
});

test('a helper that exits successfully with truncated output falls back to complete history',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'activity-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'events'), helper=join(dir,'helper');
  await writeFile(file,marker.repeat(18000)+events.map(e=>JSON.stringify(e)).join('\n'));
  for (const rows of ['',JSON.stringify(start)+'\n',JSON.stringify(start)+'\nhelios-activity-filter-end-v1']) {
    await writeFile(helper, `#!/bin/sh\ncat >/dev/null\nprintf '%s' 'helios-activity-filter-v1\n${rows}'\n`, {mode:0o700});
    assert.deepEqual(await filteredRows([file],'jobs',helper),events.slice(0,4));
  }
});

const helperBinary = fileURLToPath(new URL('../../tools/activity-filter/bin/helios-activity-filter',import.meta.url));
test('the Rust helper reserves protocol markers and completes an unterminated last row',
  {skip:!existsSync(helperBinary)},()=>{
    const row = JSON.stringify({...start,detail:'helios-activity-filter-end-v1'});
    const header = 'helios-activity-filter-v1', trailer = 'helios-activity-filter-end-v1';
    for (const input of [[header,trailer,row].join('\n'),[header,row,trailer].join('\n')]) {
      const stream = spawnSync(helperBinary,['--stream-v1','activity'],{input,encoding:'utf8'});
      assert.equal(stream.status,0,stream.stderr);
      assert.equal(stream.stdout,[header,row,trailer,''].join('\n'));
    }
  });

test('failed and legacy helpers fall back to complete history',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'activity-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'events'), helper=join(dir,'helper');
  await writeFile(file,marker.repeat(18000)+events.map(e=>JSON.stringify(e)).join('\n'));
  for (const output of ["printf 'helios-activity-filter-v1\\n'\n",'',`printf '%s\\n' '${JSON.stringify(start)}'\n`]) {
    await writeFile(helper, '#!/bin/sh\ncat >/dev/null\n'+output+(output.startsWith("printf 'helios-") ? 'exit 1\n' : ''), {mode:0o700});
    assert.deepEqual(await filteredRows([file],'jobs',helper),events.slice(0,4));
  }
});

test('history readers preserve replay predicates across escaped, duplicate and missing fields',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'activity-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const a=join(dir,'a'), b=join(dir,'b');
  const job={type:'run',jobId}, scheduled={type:'run',jobId:'routine',schedule:'every',occurrence:'3'}, team={type:'team-run',team:'atlas'};
  await writeFile(a,marker.repeat(8000)+`null\n{"type":"approval","ty\\u0070e":"r\\u0075n","job\\u0049d":"${jobId}"}`);
  await writeFile(b,'{"schedule":"every","occurrence":"3","jobId":"routine","type":"run"}\n'+marker.repeat(8000)+JSON.stringify(team));
  for (const helper of [undefined,join(dir,'missing-helper')]) {
    const files=[a,join(dir,'missing-day'),b];
    assert.deepEqual(await filteredRows(files,'jobs',helper),[job]);
    assert.deepEqual(await filteredRows(files,'schedule',helper),[scheduled]);
    assert.deepEqual(await filteredRows(files,'team',helper),[team]);
  }
});

test('a stretch of history is summed up from its records',()=>{
  const again={...start,id:'s2',jobId:jobId.replace(/1$/,'2'),at:'2026-12-10T02:00:00Z'};
  const plan={id:'m1',title:'Store',history:[],decisions:[{id:'d',text:'Use A',reason:'Cheap',at},{id:'e',text:'Use B',reason:'Fast',at,supersedes:'d'}]};
  const rows=activityReport([...events,again,{...again,id:'e2',outcome:'fail',detail:'SECRET_DETAIL',at:'2026-12-10T02:01:00Z',touched:['app.js','b.js']}] as never,[],[],[],[plan]).rows;
  const s=activitySummary(rows);
  assert.deepEqual([s.done,s.failed],[1,1]);
  assert.deepEqual(s.decisions.top.map(d=>d.title),['Use B — Fast'],'a replaced decision is not what was decided');
  assert.deepEqual(s.files,{total:2,top:[{title:'app.js',times:2,href:'#/command/log?job='+again.jobId},{title:'b.js',times:1,href:'#/command/log?job='+again.jobId}]});
  assert.deepEqual(s.agents.top,[{name:'Reader',done:1,failed:1,files:2}]);
  assert.equal(s.failures.top[0].title,'Review mobile app');
  assert.doesNotMatch(JSON.stringify(s),/SECRET/);
  const one=activitySummary(rows,1); assert.deepEqual([one.files.top.length,one.files.total],[1,2]);
  assert.deepEqual(activitySummary([]).agents,{total:0,top:[]});
});

test('timeline joins project, file, chat, approval and job evidence without returning diffs or prompts',()=>{
  const plan={id:'m1',title:'Store',history:[{id:'h',text:'Created mission.',at},{id:'i',text:'Recorded a decision.',at}],decisions:[{id:'d',text:'Use A',reason:'Cheap',at},{id:'e',text:'Use B',reason:'Fast',at,supersedes:'d'}]};
  const planned=activityReport([],[],[],[],[plan]).rows;
  assert.deepEqual(planned.map(r=>[r.kind,r.title,r.outcome,r.mission]),[['Mission','Created mission.',undefined,'m1'],['Decision','Use A — Cheap','replaced later','m1'],['Decision','Use B — Fast',undefined,'m1']]);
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
