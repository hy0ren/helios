import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, symlink, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { createAgentControl, type AgentControl } from '../src/agent-control.ts';
import { createSlots } from '../src/crew.ts';
import { createComms } from '../src/comms.ts';
import { createRunner } from '../src/jobs/runner.ts';
import { workspacePath, workspaceScope } from '../src/jobs/coordination.ts';
import type { AgentDef } from '../src/agents.ts';

async function fixture(t:TestContext) {
  const dir = await mkdtemp(join(tmpdir(),'helios-agent-control-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5}));
  const vault = new Vault(join(dir,'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault);
  const control = await createAgentControl(dir,log);
  return {dir,log,control,vault};
}
const id = ()=>'job-'+randomUUID();
test('execution limits persist, refuse invalid input and never exceed the crew ceiling', async t=>{
  const {dir,log,control}=await fixture(t);
  const base = control.limits();
  assert.equal(base.crew,12);
  for(const limits of [{crew:13},{minutes:-1},{steps:1.2},{repeats:'9'},{retries:101},{unknown:0}])
    assert.ok('error' in await control.act({action:'limits',limits:{...base,...limits}}));
  const limits={...base,crew:2,retries:0};
  assert.deepEqual(await control.act({action:'limits',limits}),{ok:true});
  assert.deepEqual((await createAgentControl(dir,log)).limits(),limits);
  const path=join(dir,'agent-limits.json');
  const raw=await readFile(path,'utf8');
  await writeFile(path,'{}');
  const recovered=await createAgentControl(dir,log);
  assert.equal(recovered.limits().crew,1);
  assert.ok((await recovered.report()).warning);
  await writeFile(path,raw);
});

test('crew slots yield to returning parents, interleave requesters and obey lower limits', async()=>{
  let max=1;
  const slots=createSlots(()=>max), order:string[]=[];
  const request=(name:string,group:string,first=false)=>slots.take(()=>true,first,group).then(()=>order.push(name));
  await request('first','big');
  void request('second','big'); void request('third','big'); void request('small','small'); void request('return','big',true);
  slots.give(); await Promise.resolve(); assert.deepEqual(order,['first','return']);
  slots.give(); await Promise.resolve(); assert.deepEqual(order,['first','return','small']);
  max=2; slots.sweep(); await Promise.resolve(); assert.equal(order.at(-1),'second');
  max=1; slots.give(); await Promise.resolve(); assert.equal(order.at(-1),'second');
  slots.give(); await Promise.resolve(); assert.equal(order.at(-1),'third');
});

test('reports join parents, queued work, checkpoints, test results, model outcomes and reviews',async t=>{
  const {dir,log,control}=await fixture(t);
  const root=id(), child=id(), task={type:'run' as const,title:'Build a checkout',agent:'build',by:'Builder',jobId:root};
  await log.append({...task,outcome:'run',tool:'codex',model:'mini',proj:'Site'});
  const dequeue=control.enqueue(root,'Designer','claude','opus');
  const started=await control.report();
  assert.equal(started.nodes.find(n=>n.status==='queued')?.parent,root);
  dequeue();
  await log.append({...task,jobId:child,agent:'test',by:'Tester',outcome:'run',execution:{parent:root,origin:'delegated'}});
  await log.append({...task,jobId:child,agent:'test',outcome:'done'});
  await log.append({...task,steps:[['10:00','Ran npm test']],touched:['index.html'],execution:{passed:1}});
  await log.append({...task,outcome:'done'});
  const report=await control.report(), row=report.nodes.find(n=>n.id===root)!;
  assert.equal(row.passed,1);
  assert.equal(row.steps,1);
  assert.equal(report.nodes.find(n=>n.id===child)?.parent,root);
  assert.equal(report.nodes.length,2);
  assert.ok('error' in await control.act({action:'review',jobId:root,detail:'',review:'accepted'}));
  assert.deepEqual(await control.act({action:'review',jobId:root,detail:'Checked checkout',review:'accepted'}),{ok:true});
  const recovered=await (await createAgentControl(dir,log)).report();
  assert.equal(recovered.nodes.find(n=>n.id===root)?.review,'accepted');
  const line=recovered.ranking.find(r=>r.model==='mini')!;
  assert.equal(line.accepted,1);
  assert.equal(line.kind,'code');
  assert.equal(line.rank,null);
});

test('failed checks and unfinished descendants cannot pass independent review',async t=>{
  const {log,control}=await fixture(t);
  const jobId=id(), child=id();
  const task={type:'run' as const,title:'Fix test',agent:'a',jobId};
  await log.append({...task,outcome:'run'});
  await log.append({...task,jobId:child,outcome:'run',execution:{parent:jobId,origin:'delegated'}});
  await log.append({...task,outcome:'done',execution:{failed:1}});
  const row=(await control.report()).nodes.find(n=>n.id===jobId)!;
  assert.ok(row.gaps.some(g=>/child|delegated/i.test(g)));
  assert.ok(row.gaps.some(g=>/failed/i.test(g)));
  assert.ok('error' in await control.act({action:'review',jobId,detail:'OK',review:'accepted'}));
  assert.deepEqual(await control.act({action:'review',jobId,detail:'Fix tests first',review:'reverted'}),{ok:true});
});

test('workspace jobs serialize, while an unrelated workspace can work and a queued job can stop', async t => {
  const { dir, log, control } = await fixture(t);
  const left = agent('left', join(dir, 'shared')), right = agent('right', join(dir, 'shared', 'child'));
  const separate = agent('separate', join(dir, 'other'));
  const { runner, launches } = controlledRunner({ dir, log, control }, [left, right, separate]);
  const a = await runner.createJob({ agent: left.id, task: 'Edit first' });
  const b = await runner.createJob({ agent: right.id, task: 'Edit same workspace' });
  const c = await runner.createJob({ agent: separate.id, task: 'Edit independent workspace' });
  assert.equal(launches.length, 2);
  assert.equal((await control.report()).nodes.find(row => row.id === b.id)?.status, 'queued');
  assert.ok((await control.report()).nodes.find(row => row.id === b.id)?.reason?.includes('workspace'));
  assert.equal((await control.report()).nodes.find(row => row.id === b.id)?.blockedBy,a.id);
  assert.deepEqual(await control.act({ action: 'stop', jobId: b.id }), { ok: true });
  await runner.cancelJob(a.id);
  await runner.cancelJob(c.id);
  assert.equal(launches.length, 2, 'cancelled queued work never launched');
  assert.equal((await control.report()).nodes.find(row => row.id === b.id)?.status, 'cancelled');
});

test('queued work updates its blocker and refuses a workspace that changes before launch', async t=>{
  const {dir,log,control} = await fixture(t);
  const workspace = join(dir,'common'), alias = join(dir,'alias');
  const left = agent('left',join(workspace,'left')), right = agent('right',join(workspace,'right')), wide = agent('wide',alias);
  await mkdir(left.realm.workspace,{recursive:true});
  await mkdir(right.realm.workspace,{recursive:true});
  await symlink(workspace,alias);
  const {runner,launches} = controlledRunner({dir,log,control},[left,right,wide]);
  const first = await runner.createJob({agent:left.id,task:'Inspect left'});
  const second = await runner.createJob({agent:right.id,task:'Inspect right'});
  const queued = await runner.createJob({agent:wide.id,task:'Inspect all'});
  const current = async () => (await control.report()).nodes.find(n=>n.id===queued.id)!;
  assert.equal((await current()).blockedBy,first.id);
  await runner.cancelJob(first.id);
  for (let attempt=0; attempt<40 && (await current()).blockedBy!==second.id; attempt++)
    await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal((await current()).blockedBy,second.id);
  await unlink(alias);
  await symlink(dir,alias);
  const end = runner.waitEnd(queued.id);
  await runner.cancelJob(second.id);
  assert.equal((await end).outcome,'fail');
  assert.match((await current()).reason!,/workspace changed/);
  assert.equal(launches.length,2);
});

test('a watch neither waits for a workspace nor holds one, and its question stays private', async t => {
  const { dir, log, control } = await fixture(t);
  const one = agent('one', join(dir, 'shared'));
  const { runner, launches } = controlledRunner({ dir, log, control }, [one]);
  const job = await runner.createJob({ agent: one.id, task: 'Edit files' });
  const watch = await runner.startDef(one, 'SECRET_QUESTION', { watch: true });
  assert.equal(launches.length, 2, 'the watch started beside the edit');
  await runner.cancelJob(job.id);
  const next = await runner.createJob({ agent: one.id, task: 'Edit again' });
  assert.equal(launches.length, 3, 'the watch did not hold the workspace');
  launches[1].send({ type: 'item.completed', item: { type: 'command_execution', command: 'cat SECRET_QUESTION' } });
  await eventually(() => launches[1].input().includes('SECRET_QUESTION'));
  await runner.cancelJob(watch); await runner.cancelJob(next.id);
  const row = (await control.report()).nodes.find(r => r.id === watch)!;
  assert.deepEqual([row.title, row.origin, row.resumable], ['Watch check', 'watch', false]);
  assert.ok(!JSON.stringify(await log.history('activity')).includes('SECRET_QUESTION'));
});

test('a nested crew is usable with one slot and shared workspaces', async t => {
  const { dir, log, control, vault } = await fixture(t);
  await control.act({ action: 'limits', limits: { ...control.limits(), crew: 1 } });
  const lead = agent('lead', dir), agents = [lead];
  const { runner, launches, registry } = controlledRunner({ dir, log, control }, agents);
  const comms = createComms({ vault, log, agentControl: control, runner, agents: registry });
  await comms.post('dm-lead', { text: 'Owner-only briefing text' });
  await eventually(() => launches.length === 1);
  const root = (await control.report()).nodes[0];
  const crew = comms.crew({ jobId: root.id, agent: lead, target: 'codex' }, { tasks: [
    { role: 'Writer', task: 'Write the first section' }, { role: 'Editor', task: 'Review it' }
  ] });
  await eventually(() => launches.length === 2);
  const writer = (await control.report()).nodes.find(row => row.title === 'Writer')!;
  assert.equal(writer.status, 'active');
  assert.equal(writer.parent, root.id);
  assert.equal((await control.report()).nodes.find(row => row.title === 'Editor')?.status, 'queued');
  const sub = comms.crew({ jobId: writer.id, agent: comms.agent(writer.agentId)!, target: 'codex' },
    { tasks: [{ role: 'Check facts', task: 'Check a source' }] });
  await eventually(() => launches.length === 3);
  launches[2].done();
  assert.equal((await sub).status, 'ok');
  launches[1].done();
  await eventually(() => launches.length === 4);
  launches[3].done();
  assert.deepEqual((await crew).answers, [
    { role: 'Writer', status: 'ok', answer: '(no answer)' },
    { role: 'Editor', status: 'ok', answer: '(no answer)' }
  ]);
  await runner.cancelJob(root.id);
  assert.doesNotMatch(JSON.stringify(await log.activity()), /Owner-only briefing text|Write the first section|Check a source/);
});

test('only supported structured checks qualify as evidence and repetitive work trips the budget', async t => {
  const { dir, log, control } = await fixture(t);
  const build = agent('builder', dir);
  await control.act({ action: 'limits', limits: { ...control.limits(), repeats: 2 } });
  const { runner, launches } = controlledRunner({ dir, log, control }, [build]);
  const job = await runner.createJob({ agent: build.id, task: 'Test and build' });
  const child = launches[0];
  const waited = runner.waitEnd(job.id);
  const command = (command: string, exit_code: number) => child.send({ type: 'item.completed', item: { type: 'command_execution', command, exit_code } });
  command('npm test; true', 0);
  command('node --test engine.test.js', 1);
  command('cargo test --offline', 0);
  command('cargo test --offline', 0);
  const end = await waited;
  assert.equal(end.outcome, 'fail');
  assert.match(end.detail!, /repeated/);
  const row = (await control.report()).nodes.find(n => n.id === job.id)!;
  assert.deepEqual([row.steps, row.passed, row.failed, row.canAccept], [4, 2, 1, false]);
});

test('different calls that share a label are not repetition, and the same call is', async t => {
  const { dir, log, control } = await fixture(t);
  const codex = agent('codex', join(dir, 'a')), claude = { ...agent('claude', join(dir, 'b')), tool: 'claude' as const };
  await control.act({ action: 'limits', limits: { ...control.limits(), repeats: 3 } });
  const { runner, launches } = controlledRunner({ dir, log, control }, [codex, claude]);
  const a = await runner.createJob({ agent: 'codex', task: 'Read notes' }), b = await runner.createJob({ agent: 'claude', task: 'Edit a page' });
  const read = (path: string) => launches[0].send({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'helios', tool: 'vault_read', arguments: { path } } });
  const long = 'echo ' + 'x'.repeat(200);
  for (const n of [1, 2, 3, 4]) launches[0].send({ type: 'item.completed', item: { type: 'command_execution', command: long + n, exit_code: 0 } });
  for (const n of [1, 2, 3, 4]) read(`Projects/${n}.md`);
  for (const id of ['i1', 'i2', 'i3', 'i4']) launches[0].send({ type: 'item.completed', item: { id, type: 'file_change', changes: [{ path: 'page.md' }] } });
  for (const n of [1, 2, 3, 4]) launches[1].send({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'page.md', old_string: `${n}`, new_string: 'x' } }] } });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(runner.isRunning(a.id) && runner.isRunning(b.id), 'both jobs are still working');
  const stopped = runner.waitEnd(a.id);
  for (let i = 0; i < 3; i++) read('Projects/same.md');
  assert.match((await stopped).detail!, /repeated/);
  await runner.cancelJob(b.id);
});

test('provider usage and routing survive job reporting and restart', async t => {
  const { dir, log, control } = await fixture(t);
  const build = agent('builder', dir), { runner, launches } = controlledRunner({ dir, log, control }, [build]);
  const job = await runner.createJob({ agent: build.id, task: 'Inspect fixture' });
  const waited = runner.waitEnd(job.id);
  launches[0].send({ type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 25 } });
  launches[0].done();
  await waited;
  const row = (await control.report()).nodes.find(n => n.id === job.id)!;
  assert.deepEqual(row.usage, { input: 100, output: 25 });
  assert.equal(row.usage?.costUsd, undefined);
  assert.ok(row.tool);
  assert.equal(row.routeReason, 'Selected agent provider');
  const recovered = (await (await createAgentControl(dir, log)).report()).nodes.find(n => n.id === job.id)!;
  assert.deepEqual(recovered.usage, row.usage);
  assert.equal(recovered.routeReason, row.routeReason);
});

test('a restarted job requires an operator checkpoint and retries preserve earlier evidence', async t => {
  const { dir, log } = await fixture(t);
  const build = agent('builder', dir), jobId = id();
  await log.append({ type: 'run', jobId, agent: build.id, by: build.n, title: 'Original task includes an irreversible action', outcome: 'run', tool: 'codex',
    execution: { origin: 'job', scope: workspaceScope(workspacePath(dir)), attempt: 1 } });
  await log.append({ type: 'run', jobId, agent: build.id, title: 'Original task includes an irreversible action', touched: ['kept.txt'], execution: { passed: 1 } });
  const control = await createAgentControl(dir, log);
  const { runner, launches } = controlledRunner({ dir, log, control }, [build]);
  await runner.recover(false);
  assert.equal(launches.length, 0);
  const stopped = (await control.report()).nodes[0];
  assert.equal(stopped.interrupted, true);
  assert.equal(await runner.resumeJob(jobId),false,'an interrupted attempt cannot replay its original task');
  assert.ok('error' in await control.act({ action: 'retry', jobId, detail: '' }));
  assert.deepEqual(await control.act({ action: 'retry', jobId, detail: 'Finish the remaining tests', version: stopped.version }), { ok: true });
  assert.equal(launches.length, 1);
  assert.match(launches[0].input(), /Finish the remaining tests/);
  assert.match(launches[0].input(), /kept\.txt/);
  assert.doesNotMatch(launches[0].input(), /irreversible action/);
  const end = runner.waitEnd(jobId);
  launches[0].done();
  assert.equal((await end).outcome, 'done');
  const row = (await (await createAgentControl(dir, log)).report()).nodes[0];
  assert.equal(row.attempt, 2);
  assert.equal(row.previous?.[0].passed, 1);
  assert.equal(row.previous?.[0].status, 'failed');
  assert.deepEqual(row.previous?.[0].paths, ['kept.txt']);
  assert.ok('error' in await control.act({ action: 'review', jobId, detail: 'Stale review', review: 'accepted', version: stopped.version }));
});

test('retry refuses moved workspaces, private-to-cloud changes and reviews updated during dispatch', async t => {
  const { dir, log, control } = await fixture(t);
  const build = agent('builder', dir), workspace = workspaceScope(workspacePath(dir));
  const { runner, launches, registry } = controlledRunner({ dir, log, control }, [build]);
  const record = async (tool: string) => {
    const jobId = id(), event = {type:'run' as const,jobId,agent:build.id,title:'Implement review notes',tool,
      execution:{origin:'job' as const,scope:workspace}};
    await log.append({...event,outcome:'run'});
    await log.append({...event,outcome:'fail'});
    return jobId;
  };
  const jobId = await record('codex');
  build.realm.workspace = join(dir,'moved');
  assert.ok('error' in await control.act({action:'retry',jobId,detail:'Check the existing file'}));
  build.realm.workspace = dir;
  const localId = await record('local-coder');
  assert.ok('error' in await control.act({action:'retry',jobId:localId,detail:'Check the private results'}));
  registry.load = async () => {
    await control.act({action:'review',jobId,review:'reverted',detail:'New review while loading agent'});
  };
  const before = (await control.report()).nodes.find(n=>n.id===jobId)!.version;
  assert.ok('error' in await control.act({action:'retry',jobId,version:before,detail:'Use superseded review'}));
  assert.equal(launches.length,0);
});

function agent(id: string, workspace: string): AgentDef {
  return { id, n: id, role: id, b: 'hq', fl: 1, tool: 'codex', grp: 'ask', cadence: 'ask', builtin: false,
    paused: false, limits: {}, brief: 'Do the tests', path: 'agent.md', realm: { folders: [], tools: [], workspace } };
}

function controlledRunner({ dir, log, control }: { dir: string; log: EventLog; control: AgentControl }, agents: AgentDef[]) {
  const launches: { send: (record: object) => void; done: () => void; input: () => string }[] = [];
  const registry = { get: (id: string) => agents.find(a => a.id === id), async load() {}, list: () => agents };
  const runner = createRunner({ log, agents: registry, agentControl: control, jobsDir: join(dir, 'jobs'), url: 'http://127.0.0.1:0',
    mcp: { command: '/test-fixture', args: [] }, caps: { capped: () => false, hit() {} }, spawn() {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), exitCode: null as number | null, signalCode: null,
        kill() { queueMicrotask(() => exit(1)); return true; },
      });
      let text = '';
      child.stdin.on('data', value => { text += value; });
      function exit(code: number) {
        if (child.exitCode !== null) return;
        child.exitCode = code;
        child.emit('close', code);
      }
      const send = (record: object) => child.stdout.write(JSON.stringify(record) + '\n');
      launches.push({ send, done: () => { send({ type: 'turn.completed' }); exit(0); }, input: () => text });
      return child as unknown as ChildProcess;
    } });
  return { runner, launches, registry };
}

async function eventually(check: () => boolean) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.ok(check(), 'expected the agent to launch');
}

test('two agents reporting the same file in one project are flagged, others are not', async t => {
  const { log, control } = await fixture(t), [a, b, c] = [id(), id(), id()];
  for (const [jobId, proj, file] of [[a, 'Site', 'index.html'], [b, 'Site', 'index.html'], [c, 'Site', 'about.html']]) {
    await log.append({ type: 'run', title: 'Edit ' + file, agent: 'agent-' + jobId.slice(4, 8), by: 'Builder', jobId, outcome: 'run', proj, cwd: '/fixture/site', touched: [file], steps: [['10:00', 'Edited ' + file]] } as never);
  }
  const { conflicts } = await control.report();
  assert.deepEqual(conflicts.map(x => [new Set([x.id, x.other]), x.path]), [[new Set([a, b]), 'index.html']]);
});

test('assignment suggestions require five independent reviews for the eligible agent, exact tool and model',async t=>{
  const {log,control}=await fixture(t);
  async function completed(agent:string,model:string,review?:'accepted'|'reverted') {
    const jobId=id(), task={type:'run' as const,jobId,agent,tool:'codex',model,title:'Implement keyboard controls'};
    await log.append({...task,outcome:'run'});
    await log.append({...task,outcome:'done'});
    if (review) await log.append({type:'job.review',jobId,review,title:'Job review'});
  }
  for (let n=0;n<5;n++) {
    await completed('eligible','mini',n ? 'accepted' : 'reverted');
    await completed('changed','mini','accepted');
    await completed('unavailable','mini','accepted');
    await completed('self-reported','mini');
    if (n<4) await completed('small-sample','mini','accepted');
  }
  const choices = ['eligible','changed','self-reported','small-sample'].map(agent=>({agent,tool:'codex',model:agent==='changed'?'large':'mini'}));
  assert.deepEqual(await control.recommend(choices),[{agent:'eligible',kind:'code',accepted:4,reviewed:5,rank:1}]);
});
