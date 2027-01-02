import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { createMissions, MissionError } from '../src/missions.ts';
import { overnightQueue } from '../src/jobs/overnight.ts';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'helios-missions-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const vault = new Vault(root);
  let clock = new Date(2027, 0, 1, 12).getTime();
  const now = () => clock;
  const issued = [];
  const queue = await overnightQueue({ dataDir:root, now,
    choices:async () => [{ agent:'scout', label:'Scout', tool:'claude', fingerprint:'fixed' }],
    start:async item => { issued.push(item.task); return 'job-' + 'a'.repeat(36); }, cancel:async () => true,
  });
  const repo = createMissions(vault,queue,now);
  const submit = async input => (await repo.apply(input)).mission;
  const create = (fields={}) => submit({ action:'create', title:'Release handbook', plan:false, ...fields });
  const change = (mission, action, fields={}) => submit({ action, id:mission.id, revision:mission.revision, ...fields });
  return { repo, now, issued, queue, vault, create, change, advance:days => { clock+=days*86400000; } };
}

test('natural goals form a dated plan persisted as a local note, recoverable after restart', async t => {
  const { create,vault,now }=await fixture(t);
  const m=await create({ title:'Help me launch this project over the next three weeks.', description:'Private details', plan:true });
  assert.equal(m.deadline,'2027-01-22');
  assert.match(m.title,/^Launch this project$/);
  assert.ok(m.tasks.length >= 5 && m.tasks.some(x=>x.parent));
  assert.ok(m.tasks.some(x=>x.depends.length && x.state==='waiting'));
  assert.match(m.summary.next,/launch/i);
  const [note]=await vault.list('System/Missions');
  assert.equal(note.fm.sensitivity,'local');
  assert.equal(note.body,'Private details');
  const restart=await createMissions(vault,undefined,now).list();
  assert.deepEqual(restart.missions,[m]);
});

test('conversation origin is validated and survives a restart', async t => {
  const { create, vault, now } = await fixture(t);
  const origin = { channel: 'dm-hermes', thread: 'm-12345678-1234-1234-1234-123456789abc' };
  const mission = await create({ origin });
  assert.deepEqual(mission.origin, origin);
  assert.deepEqual((await createMissions(vault, undefined, now).list()).missions[0].origin, origin);
  await assert.rejects(create({ origin: { channel: '../private' } }), /conversation/i);
  await assert.rejects(create({ origin: { channel: 'dm-hermes', thread: 'bad' } }), /conversation/i);
});

test('mission budgets survive restart and prevent extra or expired assignments', async t => {
  const { create, change, vault, now } = await fixture(t);
  let m = await create({ budget: { maxRuns: 1, deadlineAt: new Date(now() + 86400000).toISOString() } });
  m = await change(m, 'task', { title: 'First' });
  m = await change(m, 'task', { title: 'Second' });
  m = await change(m, 'assign', { task: m.tasks[0].id, agent: 'scout', brief: 'Inspect', confirm: true, at: new Date(now() + 3600000).toISOString() });
  await assert.rejects(change(m, 'assign', { task: m.tasks[1].id, agent: 'scout', brief: 'Inspect', confirm: true, at: new Date(now() + 3600000).toISOString() }), /budget/i);
  await assert.rejects(change(m, 'edit', { budget: { maxRuns: 2 } }), /assignment/i);
  assert.deepEqual((await createMissions(vault, undefined, now).list()).missions[0].budget, m.budget);
  await assert.rejects(create({ budget: { maxRuns: -1 } }), /budget/i);
  let cost = await create({ budget: { maxRuns: 1, maxCostUsd: 2 } });
  cost = await change(cost, 'task', { title: 'Cost limited' });
  await assert.rejects(change(cost, 'assign', { task:cost.tasks[0].id, agent:'scout', brief:'Inspect', confirm:true, at:new Date(now()+3600000).toISOString() }), /cost/i);
  const restored = (await createMissions(vault, undefined, now).list()).missions.find(item=>item.id===cost.id);
  assert.equal(restored.tasks[0].assignments.length, 0);
});

test('nested milestones gate work, dependencies survive edits and completions require proof', async t => {
  const { create,change }=await fixture(t);
  let m=await create();
  m=await change(m,'task',{title:'Design',kind:'milestone'});
  const first=m.tasks[0].id;
  m=await change(m,'task',{title:'Research',kind:'milestone',parent:first});
  const nested=m.tasks[1].id;
  m=await change(m,'task',{title:'Interview',parent:nested});
  const task=m.tasks[2].id;
  m=await change(m,'task',{title:'Publish',depends:[first]});
  const last=m.tasks[3].id;
  assert.equal(m.tasks[3].state,'waiting');
  await assert.rejects(change(m,'task',{task,title:'Interview',depends:[last]}),/cycle/);
  await assert.rejects(change(m,'task',{task:first,title:'Design',parent:nested}),/cycle/);
  await assert.rejects(change(m,'move',{task:last,state:'doing'}),/waiting/i);
  await assert.rejects(change(m,'move',{task,state:'done'}),/evidence/i);
  await assert.rejects(change(m,'status',{status:'completed',evidence:'Completed'}),/unfinished/);
  m=await change(m,'move',{task,state:'done',evidence:'Three responses received'});
  assert.equal(m.tasks[0].state,'done');
  assert.equal(m.summary.done,1);
  assert.equal(m.summary.total,2);
  assert.equal(m.summary.next,'Publish');
  m=await change(m,'move',{task:last,state:'done',evidence:'Report is in docs/index.md'});
  await assert.rejects(change(m,'move',{task,state:'todo'}),/dependent/);
  await assert.rejects(change(m,'status',{status:'completed'}),/evidence/i);
  m=await change(m,'status',{status:'completed',evidence:'Handbook checked against rubric'});
  assert.equal(m.status,'completed');
  assert.equal(m.review.week.completed,2);
  assert.equal(m.review.day.completed,2);
});

test('pause, resume, reprioritize, replan, react to an obstacle, cancel and archive', async t => {
  const { create,change,advance,repo }=await fixture(t);
  let m=await create({deadline:'2027-01-10'});
  m=await change(m,'task',{title:'Interviews',due:'2027-01-02'});
  const task=m.tasks[0].id;
  advance(4);
  m=(await repo.list()).missions[0];
  assert.equal(m.summary.stalled,true);
  assert.match(m.summary.reason,/overdue/);
  assert.ok(m.replan.some(x=>x.id===task && x.due>'2027-01-04'));
  m=await change(m,'replan',{changes:m.replan});
  assert.ok(m.tasks[0].due>'2027-01-04');
  m=await change(m,'move',{task,state:'blocked',reason:'Awaiting feedback'});
  assert.equal(m.summary.blocked,true);
  assert.match(m.summary.reason,/Awaiting feedback/);
  m=await change(m,'status',{status:'paused'});
  await assert.rejects(change(m,'move',{task,state:'todo'}),/resume/i);
  m=await change(m,'edit',{priority:'high'});
  m=await change(m,'status',{status:'active'});
  m=await change(m,'move',{task,state:'doing'});
  assert.equal(m.priority,'high');
  assert.equal(m.summary.blocked,false);
  assert.equal(m.review.day.completed,0);
  m=await change(m,'status',{status:'cancelled'});
  m=await change(m,'status',{status:'archived'});
  assert.equal(m.status,'archived');
  m=await change(m,'status',{status:'active'});
  assert.equal(m.status,'active');
});

test('mission prerequisites block execution until completed and cannot form cycles',async t=>{
  const {create,change,repo}=await fixture(t);
  let prep=await create({title:'Prepare launch'});
  let publish=await create({title:'Publish release',prerequisites:[prep.id]});
  publish=await change(publish,'task',{title:'Post release notes'});
  const task=publish.tasks[0].id;
  assert.deepEqual(publish.blockedBy,[{id:prep.id,title:prep.title,status:'active'}]);
  assert.equal(publish.summary.blocked,true);
  await assert.rejects(change(publish,'move',{task,state:'doing'}),/prerequisite missions/);
  await assert.rejects(change(prep,'edit',{prerequisites:[publish.id]}),/cycle/);
  await assert.rejects(change(prep,'edit',{prerequisites:[prep.id]}),/cycle/);
  prep=await change(prep,'status',{status:'completed',evidence:'Release checklist signed.'});
  publish=(await repo.list()).missions.find(entry=>entry.id===publish.id);
  assert.deepEqual(publish.blockedBy,[]);
  assert.equal(publish.summary.next,'Post release notes');
  publish=await change(publish,'move',{task,state:'doing'});
  assert.equal(publish.tasks[0].state,'doing');
});

test('stale writes conflict instead of losing decisions, invalid records are isolated', async t => {
  const { create,change,repo,vault }=await fixture(t);
  const initial=await create();
  const changes=await Promise.allSettled(['A','B'].map(text => change(initial,'decision',{text,reason:'Observed results'})));
  assert.equal(changes.filter(c=>c.status==='fulfilled').length,1);
  assert.ok(changes.some(c=>c.status==='rejected' && c.reason instanceof MissionError && c.reason.status===409));
  let m=(await repo.list()).missions[0];
  assert.equal(m.decisions.length,1);
  m=await change(m,'decision',{text:'Use C',reason:'Budget',supersedes:m.decisions[0].id});
  m=await change(m,'link',{type:'project',ref:'atlas'});
  assert.equal(m.links[0].ref,'atlas');
  await assert.rejects(change(m,'link',{type:'note',ref:'../secrets.md'}),/reference/i);
  await assert.rejects(change(m,'link',{type:'chat',ref:'invisible:fake'}),/reference/i);
  await assert.rejects(change(m,'edit',{id:'../bad'}),/mission/i);
  await writeFile(await vault.resolve('System/Missions/broken.md'),'No metadata');
  const state=await repo.list();
  assert.equal(state.unreadable,1);
  assert.equal(state.missions.length,1);
  const [note]=await vault.list('System/Missions',()=>{});
  await vault.write(note.path,note.fm,'Edited by hand');
  await assert.rejects(change(m,'edit',{title:'No overwrite'}),/changed/);
  assert.equal((await repo.list()).missions[0].description,'Edited by hand');
});

test('only a fresh explicit brief reaches Overnight, never the local plan or automatic completion', async t => {
  const { create,change,queue,advance,issued,repo,now }=await fixture(t);
  let m=await create({description:'Private data'});
  m=await change(m,'task',{title:'Private task'});
  const task=m.tasks[0].id;
  const brief={task,agent:'scout',brief:'Check public hours',at:new Date(now()+86400000).toISOString()};
  await assert.rejects(change(m,'assign',brief),/confirm/i);
  m=await change(m,'assign',{...brief,confirm:true});
  assert.equal(queue.list()[0].task,'Check public hours');
  assert.equal(m.tasks[0].assignments[0].state,'queued');
  await assert.rejects(change(m,'assign',{...brief,confirm:true}),/already/);
  await assert.rejects(change(m,'status',{status:'paused'}),/Overnight/);
  advance(1);
  await queue.tick();
  assert.deepEqual(issued,['Check public hours']);
  const id=queue.list()[0].jobId;
  await queue.finish(id,{outcome:'done',text:'Verified hours'});
  m=(await repo.list()).missions[0];
  assert.equal(m.tasks[0].assignments[0].jobId,id);
  assert.equal(m.tasks[0].assignments[0].state,'done');
  assert.equal(m.summary.done,0);
});

test('mission session links require an existing harness conversation', async t => {
  const {create,change,vault}=await fixture(t);
  const id='chat-11111111-1111-4111-8111-111111111111';
  await vault.write('Chats/project.md', {id,type:'harness',sensitivity:'local',source:{kind:'user',ref:id}} as never, 'Project window');
  let mission=await create();
  mission=await change(mission,'link',{type:'session',ref:id});
  assert.ok(mission.links.some(link=>link.type==='session'&&link.ref===id));
  await assert.rejects(change(mission,'link',{type:'session',ref:'chat-22222222-2222-4222-8222-222222222222'}),/session|reference/i);
  await assert.rejects(change(mission,'link',{type:'session',ref:'../bad'}),/session|reference/i);
});
