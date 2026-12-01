import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, appendFile, stat, symlink, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { harnessHttp } from '../src/harness/http.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createHarness, type Backend, type HarnessContext } from '../src/harness/session.ts';
import { writeGitHistory } from '../../app/tests/fixtures/git-history.mjs';
async function fixture(t: any, backendFactory?: any, overrides:Partial<Parameters<typeof createHarness>[0]>={}) {
  const dir = await mkdtemp(join(tmpdir(), 'harness-'));
  const vault = new Vault(join(dir,'vault')); await vault.ensureLayout(); const index = new Index(':memory:');
  const deps = {vault,index,log:new EventLog(vault),dataDir:dir,backendFactory,...overrides};
  const harness = await createHarness(deps);
  t.after(async () => { await harness.close(); await rm(dir, {recursive:true,force:true}); });
  return {dir,vault,index,deps,harness};
}
async function idle(h: any,id: string) { for(let i=0;i<200;i++){ if(h.get(id).state==='idle') return; await new Promise(r=>setTimeout(r,5)); } throw Error('timeout'); }
test('creating a project session with a first message saves and runs exactly one turn', async t => {
  const seen:string[]=[];
  const f=await fixture(t,()=>({
    async *turn(_history:unknown,text:string) { seen.push(text); yield {t:'text',v:'first reply'}; },
    close() {}
  }));
  const config={cwd:f.dir,backend:'Local coder',mode:'plan'} as const;
  await assert.rejects(f.harness.create({...config,firstMessage:'   '}),/invalid .*message/i);
  assert.equal(f.harness.list().length,0);
  const {id}=await f.harness.create({...config,firstMessage:'First queued prompt'});
  assert.equal(f.harness.get(id).title,'First queued prompt');
  assert.equal(f.harness.get(id).mode,'plan');
  assert.equal(f.harness.events(id).filter(e=>e.t==='user').length,1);
  await idle(f.harness,id);
  assert.deepEqual(seen,['First queued prompt']);
  assert.ok(f.harness.events(id).some(e=>e.t==='text'&&e.v==='first reply'));
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>recovered.close());
  assert.equal(recovered.events(id).filter(e=>e.t==='user').length,1);
});
test('a project screenshot reaches the selected model for one turn and only its marker is stored', async t => {
  const jpeg = Buffer.from([0xff,0xd8,0xff,0xe0,0,2,0xff,0xd9]).toString('base64');
  const seen: (string|undefined)[] = [];
  const f = await fixture(t, () => ({ async *turn(_history:unknown, _text:string, ctx:HarnessContext) {
    seen.push(ctx.image);
    yield {t:'text',v:'reply'};
  }, close() {} }));
  const {id} = await f.harness.create({cwd:f.dir,backend:'Codex',mode:'plan'});
  const auto = await f.harness.create({cwd:f.dir,backend:'Auto',mode:'plan'});
  await assert.rejects(f.harness.send(auto.id,'inspect',jpeg), /Claude or Codex/);
  await assert.rejects(f.harness.send(id,'inspect','invalid image'), /JPEG/);
  const {turnId} = await f.harness.send(id,'inspect',jpeg);
  await idle(f.harness,id);
  await f.harness.send(id,'continue');
  await idle(f.harness,id);
  assert.deepEqual(seen,[jpeg,undefined]);
  const log = await readFile(await f.vault.resolve(`System/Harness/${id}.jsonl`),'utf8');
  assert(!log.includes(jpeg));
  assert(f.harness.events(id).some(e=>e.t==='user' && e.turnId===turnId && e.screenshot===true));
});
test('pinning and archiving projects keeps sessions and survives restart', async t => {
  const f = await fixture(t);
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'plan' });
  const { cwd } = f.harness.get(id);
  await assert.rejects(f.harness.organizeProject('/unknown-project', { pinned: true }), /unknown project/i);
  await f.harness.organizeProject(cwd, { pinned: true });
  await f.harness.organizeProject(cwd, { archived: true });
  assert.deepEqual(await f.harness.projectOrganization(), [{ folder: cwd, pinned: true, archived: true }]);
  const defaults = { backend: 'Claude', model: 'sonnet', effort: 'high', checkout:'worktree', branchPrefix:'feature/team/' } as const;
  await f.harness.organizeProject(cwd, { defaults });
  const {backend,model,effort} = defaults;
  const {id: cloud} = await f.harness.create({cwd, backend, model, effort, mode:'plan'});
  await assert.rejects(f.harness.organizeProject(cwd, { defaults: { ...defaults, branchPrefix:'feature/../' } }), /invalid project organization/i);
  await assert.rejects(f.harness.organizeProject(cwd, { defaults: { ...defaults, backend: 'Cursor' } } as any), /invalid project organization/i);
  assert.equal(f.harness.get(id).cwd, cwd);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.deepEqual(await recovered.projectOrganization(), [{ folder: cwd, pinned: true, archived: true, defaults }]);
  assert.equal(recovered.get(cloud).model, 'sonnet');
  assert.equal((await recovered.update(cloud, {backend:'Codex'})).model, undefined);
  await recovered.organizeProject(cwd, { archived: false });
  await recovered.organizeProject(cwd, { pinned: false });
  assert.deepEqual(await recovered.projectOrganization(), [{ folder: cwd, pinned: false, archived: false, defaults }]);
  await recovered.organizeProject(cwd, { pinned: true });
  await recovered.organizeProject(cwd, { defaults: null });
  assert.deepEqual(await recovered.projectOrganization(), [{ folder: cwd, pinned: true, archived: false }]);
  assert.equal(recovered.get(id).backend, 'Local coder');
  assert.equal(recovered.get(id).mode, 'plan');
});
test('session pins and archives survive restart without changing turn history', async t => {
  const f = await fixture(t, () => ({ async *turn() { yield { t: 'text', v: 'reply' }; }, close() {} }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'plan' });
  await f.harness.send(id, 'remember this'); await idle(f.harness, id);
  const events = f.harness.events(id);
  await f.harness.organizeSession(id, { pinned: true });
  const archived = await f.harness.organizeSession(id, { archived: true });
  assert.equal(archived.archived, true);
  assert.equal(archived.pinned, true);
  assert.deepEqual(f.harness.events(id), events);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.equal(recovered.get(id).archived, true);
  assert.equal(recovered.get(id).pinned, true);
  const restored = await recovered.organizeSession(id, { archived: false });
  assert.equal(restored.archived, false);
  assert.equal(restored.pinned, true);
  assert.deepEqual(recovered.events(id), events);
});
test('settled sessions persist independently and reopen only after a saved turn', async t => {
  let release!:()=>void;
  const f=await fixture(t,()=>({async *turn(){await new Promise<void>(resolve=>{release=resolve;});yield {t:'text',v:'reply'};},close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'plan'});
  assert.equal(f.harness.get(id).settled,false);
  await assert.rejects(f.harness.organizeProject(f.harness.get(id).cwd,{settled:true} as any),/invalid project organization/i);
  await f.harness.organizeSession(id,{pinned:true});
  await f.harness.organizeSession(id,{settled:true});
  assert.equal(f.harness.get(id).pinned,true);
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>recovered.close());
  assert.equal(recovered.get(id).settled,true);
  const write=f.vault.write.bind(f.vault);
  f.vault.write=async()=>{throw Error('test write failure');};
  try { await assert.rejects(recovered.send(id,'failed'),/test write failure/); }
  finally { f.vault.write=write; }
  assert.equal(recovered.get(id).settled,true);
  await recovered.send(id,'continue');
  assert.equal(recovered.get(id).settled,false);
  await assert.rejects(recovered.organizeSession(id,{settled:true}),/active work/i);
  while(!release)await new Promise(r=>setTimeout(r,5));
  release();await idle(recovered,id);
  await recovered.organizeSession(id,{settled:true});
  await recovered.organizeSession(id,{archived:true});
  assert.equal(recovered.get(id).settled,true);
  await recovered.organizeSession(id,{settled:false});
  await assert.rejects(recovered.organizeSession(id,{settled:true}),/unarchive/i);
});
test('the chats collection reports working and attention state for sessions without an open pane', async t => {
  let now=Date.now();
  const {promise:mayAsk,resolve:requestPermission}=Promise.withResolvers<void>();
  const f=await fixture(t,()=>({async *turn(_history:unknown,_text:string,ctx:HarnessContext){
    await mayAsk;
    await ctx.waitPermission({id:'sidebar-permission',name:'fixture',input:{},reason:'Needs your input'});
    yield {t:'text',v:'reply'};
  },close(){requestPermission();}}),{now:()=>now});
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'default'});
  const row=()=>f.index.list('chats').find((item:any)=>item.id===id) as any;
  assert.equal(row().workspaceState,'idle');
  await f.harness.send(id,'work');
  assert.equal(row().workspaceState,'working');
  now+=1000;
  requestPermission();
  for(let i=0;i<200&&f.harness.get(id).state!=='waiting';i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(row().workspaceState,'attention');
  assert.equal(row().workspaceActivityAt,now);
  now+=1000;
  await f.harness.permission(id,'sidebar-permission','deny'); await idle(f.harness,id);
  assert.equal(row().workspaceState,'idle');
  assert.equal(row().workspaceActivityAt,now);
});
test('inactive project chats settle after seven days and keep explicit overrides after restart', async t => {
  const day=24*60*60*1000;
  let now=Date.now();
  const f=await fixture(t,()=>({async *turn(){yield {t:'text',v:'reply'};},close(){}}),{now:()=>now,autoSettleIntervalMs:20});
  const config={cwd:f.dir,backend:'Local coder',mode:'plan'} as const;
  const [due,optedOut,pinned,snoozed,draft]=await Promise.all(Array.from({length:5},()=>f.harness.create(config)));
  for(const {id} of [due,optedOut,pinned,snoozed]){
    await f.harness.send(id,'work'); await idle(f.harness,id);
  }
  await f.harness.organizeSession(optedOut.id,{autoSettle:false});
  await f.harness.organizeSession(pinned.id,{pinned:true});
  await f.harness.organizeSession(snoozed.id,{snoozedUntil:'indefinite'});
  now+=7*day-1;
  await new Promise(r=>setTimeout(r,40));
  assert.equal(f.harness.get(due.id).settled,false);
  await f.harness.close();
  now+=1;
  const recovered=await createHarness(f.deps);
  try {
    assert.equal(recovered.get(due.id).settled,true);
    assert.equal(recovered.get(optedOut.id).autoSettle,false);
    for(const {id} of [optedOut,pinned,snoozed,draft])assert.equal(recovered.get(id).settled,false);
    await recovered.organizeSession(due.id,{settled:false});
    await recovered.organizeSession(optedOut.id,{autoSettle:true});
    await recovered.organizeSession(snoozed.id,{snoozedUntil:null});
    await new Promise(r=>setTimeout(r,40));
    for(const {id} of [due,optedOut,snoozed])assert.equal(recovered.get(id).settled,false);
    assert.equal(recovered.get(optedOut.id).autoSettle,undefined);
    now+=7*day;
    for(let i=0;i<100&&!recovered.get(due.id).settled;i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(recovered.get(due.id).settled,true);
  } finally { await recovered.close(); }
});
test('auto-settle measures inactivity from the end of a running turn', async t => {
  const day=24*60*60*1000;
  let now=Date.now();
  const {promise:waiting,resolve:entered}=Promise.withResolvers<void>();
  const {promise:blocked,resolve:release}=Promise.withResolvers<void>();
  const f=await fixture(t,()=>({async *turn(){entered();await blocked;yield {t:'text',v:'reply'};},close(){release();}}),{now:()=>now,autoSettleIntervalMs:20});
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'plan'});
  await f.harness.send(id,'long turn'); await waiting;
  now+=8*day;
  try {
    await new Promise(r=>setTimeout(r,40));
    assert.equal(f.harness.get(id).settled,false);
  } finally { release(); }
  await idle(f.harness,id);
  await new Promise(r=>setTimeout(r,40));
  assert.equal(f.harness.get(id).settled,false);
  now+=7*day;
  for(let i=0;i<100&&!f.harness.get(id).settled;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(f.harness.get(id).settled,true);
});
test('a project chat settles when all of its watched pulls finish', {skip:process.platform!=='darwin'}, async t => {
  const revision='a'.repeat(40)+'.'+'b'.repeat(40);
  const finished=new Set<number>();
  const github=Object.assign(async()=>({revision}),{
    watch:async ({number}:{number:number})=>({revision,state:finished.has(number)?'Merged':'Open',conflict:false,comments:0}),
  }) as unknown as NonNullable<Parameters<typeof createHarness>[0]['githubPull']>;
  const f=await fixture(t,undefined,{githubPull:github,pullWatchIntervalMs:20,autoSettleIntervalMs:20});
  const cwd=await realpath(await mkdtemp(join(tmpdir(),'harness-watch-checkout-')));
  t.after(()=>rm(cwd,{recursive:true,force:true}));
  execFileSync('/usr/bin/git',['init','-q',cwd]);
  execFileSync('/usr/bin/git',['-C',cwd,'remote','add','origin','https://github.com/fixture/project.git']);
  const {id}=await f.harness.create({cwd,backend:'Local coder',mode:'plan'});
  const pulls=[1,2].map(number=>`https://github.com/fixture/project/pull/${number}`);
  for(const link of pulls){
    await f.harness.setPullLink(id,{link,revision});
    await f.harness.setPullWatch(id,true,link);
  }
  assert.equal((f.index.list('chats')[0] as any).workspaceState,'working');
  finished.add(1);
  for(let i=0;i<100&&(await f.harness.pullWatch(id,pulls[0])).enabled;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal((await f.harness.pullWatch(id,pulls[0])).state,'Merged');
  assert.equal(f.harness.get(id).settled,false);
  finished.add(2);
  for(let i=0;i<100&&!f.harness.get(id).settled;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(f.harness.get(id).settled,true);
  await f.harness.organizeSession(id,{settled:false});
  assert.equal((f.index.list('chats')[0] as any).workspaceState,'idle');
  await new Promise(r=>setTimeout(r,40));
  assert.equal(f.harness.get(id).settled,false);
});
test('project snooze survives restart, expires, and clears on a saved message', async t => {
  const f=await fixture(t,()=>({async *turn(){yield {t:'text',v:'reply'};},close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'plan'});
  await assert.rejects(f.harness.organizeSession(id,{snoozedUntil:'tomorrow'}),/invalid session organization/i);
  await assert.rejects(f.harness.organizeSession(id,{snoozedUntil:new Date(0).toISOString()}),/future/i);
  await f.harness.organizeSession(id,{snoozedUntil:'indefinite'});
  await f.harness.close();
  const recovered=await createHarness(f.deps);
  t.after(()=>recovered.close());
  assert.equal(recovered.get(id).snoozedUntil,'indefinite');
  assert.equal((f.index.list('chats')[0] as any).snoozedUntil,'indefinite');
  await recovered.organizeSession(id,{snoozedUntil:new Date(Date.now()+200).toISOString()});
  for(let i=0;i<200&&(f.index.list('chats')[0] as any).snoozedUntil;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(recovered.get(id).snoozedUntil,undefined);
  assert.equal((f.index.list('chats')[0] as any).snoozedUntil,undefined);
  assert.deepEqual(recovered.events(id),[]);
  await recovered.organizeSession(id,{snoozedUntil:'indefinite'});
  const write=f.vault.write.bind(f.vault);
  f.vault.write=async()=>{throw Error('test write failure');};
  try { await assert.rejects(recovered.send(id,'failed'),/test write failure/); }
  finally { f.vault.write=write; }
  assert.equal(recovered.get(id).snoozedUntil,'indefinite');
  await recovered.send(id,'continue'); await idle(recovered,id);
  assert.equal(recovered.get(id).snoozedUntil,undefined);
  const wakeAt=Date.now()+200;
  await recovered.organizeSession(id,{snoozedUntil:new Date(wakeAt).toISOString()});
  await recovered.close();
  await new Promise(r=>setTimeout(r,Math.max(0,wakeAt-Date.now()+10)));
  const restarted=await createHarness(f.deps);
  t.after(()=>restarted.close());
  assert.equal(restarted.get(id).snoozedUntil,undefined);
  assert.equal((f.index.list('chats')[0] as any).snoozedUntil,undefined);
});
test('a permission request wakes a running snoozed chat before the user answers', async t => {
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const f=await fixture(t,()=>({async *turn(_history:unknown,_text:string,ctx:HarnessContext){
    await gate;
    await ctx.waitPermission({id:'snooze-permission',name:'fixture',input:{},reason:'Needs your input'});
    yield {t:'text',v:'reply'};
  },close(){}}));
  t.after(()=>release());
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'default'});
  await f.harness.send(id,'start');
  try {
    const snoozed=await f.harness.organizeSession(id,{snoozedUntil:'indefinite'});
    assert.notEqual(snoozed.state,'idle');
    assert.equal(snoozed.snoozedUntil,'indefinite');
  } finally { release(); }
  for(let i=0;i<200&&f.harness.get(id).state!=='waiting';i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(f.harness.get(id).state,'waiting');
  assert.equal(f.harness.get(id).snoozedUntil,undefined);
  await assert.rejects(f.harness.organizeSession(id,{snoozedUntil:'indefinite'}),/pending approval/i);
  await f.harness.permission(id,'snooze-permission','deny'); await idle(f.harness,id);
});
test('a snooze expiry cannot recreate a chat moved to Trash', async t => {
  const f=await fixture(t);
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'plan'});
  const [{path}]=await f.vault.list('Chats');
  await f.harness.organizeSession(id,{snoozedUntil:new Date(Date.now()+200).toISOString()});
  const {promise:writing,resolve:startWrite}=Promise.withResolvers<void>();
  const {promise:blocked,resolve:releaseWrite}=Promise.withResolvers<void>();
  const {promise:timedOut,reject:rejectWait}=Promise.withResolvers<never>();
  const timeout=setTimeout(()=>rejectWait(Error('No wake write')),3000);
  const write=f.vault.write.bind(f.vault);
  f.vault.write=async(...args)=>{startWrite();await blocked;return write(...args);};
  try {
    await Promise.race([writing,timedOut]);
    const trashed=f.harness.trashChat(path,'Snoozed project');
    releaseWrite();
    assert.deepEqual(await trashed,[path]);
    assert.deepEqual(await f.vault.list('Chats'),[]);
  } finally {
    clearTimeout(timeout);
    releaseWrite();
    f.vault.write=write;
  }
});
test('a manually named session keeps its title across restart and the first prompt', async t => {
  const f = await fixture(t, () => ({ async *turn() { yield { t: 'text', v: 'reply' }; }, close() {} }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'plan' });
  await assert.rejects(f.harness.renameSession(id, '  '), /invalid/i);
  await assert.rejects(f.harness.renameSession(id, 'line\nbreak'), /invalid/i);
  assert.equal((await f.harness.renameSession(id, '  Release notes  ')).title, 'Release notes');
  assert.equal((await f.vault.list('Chats'))[0].fm.title, 'Release notes');
  assert.deepEqual(f.harness.events(id), []);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.equal(recovered.get(id).title, 'Release notes');
  await recovered.send(id, 'first prompt'); await idle(recovered, id);
  assert.equal(recovered.get(id).title, 'Release notes');
  assert.equal((await recovered.renameSession(id, 'Final release notes')).title, 'Final release notes');
});
test('starting an isolated session validates first, then opens a named worktree', { skip: process.platform !== 'darwin' }, async t => {
  const f = await fixture(t, () => ({
    async *turn(_events:unknown, _text:string, ctx:HarnessContext) {
      await ctx.updateSensitivity('local');
      yield { t:'text', v:'private reply' };
    },
    close() {},
  }));
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-isolated-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  await mkdir(cwd);
  execFileSync('/usr/bin/git', ['-C', cwd, 'init', '-q', '-b', 'feature'], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  await writeGitHistory(cwd, 'feature');
  const request = { cwd, mode: 'plan', worktree: { name: 'isolated', branch: 'helios/isolated' } } as const;
  await assert.rejects(f.harness.create({ ...request, backend: 'Cursor' }), /existing folder/i);
  assert.deepEqual(f.harness.list(), []);
  const { id } = await f.harness.create({ ...request, backend: 'Local coder' });
  const path = join(root, 'isolated');
  assert.equal(f.harness.get(id).cwd, path);
  assert.equal(f.harness.get(id).projectRoot, cwd);
  assert.equal(f.harness.get(id).mode, 'plan');
  assert.equal((await f.harness.gitChanges(id))?.branch, 'helios/isolated');
  assert.equal(await readFile(join(path, 'readme.txt'), 'utf8'), 'branch-only version\n');
  assert.deepEqual(f.harness.events(id), []);
  await assert.rejects(f.harness.create({ ...request, backend: 'Local coder' }), /folder already exists/i);
  assert.equal(f.harness.list().length, 1);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.equal(recovered.get(id).cwd, path);
  assert.equal(recovered.get(id).projectRoot, cwd);
  await writeFile(join(path, 'readme.txt'), 'pending edit\n');
  const { turnId } = await recovered.send(id, 'continue the review'); await idle(recovered, id);
  const { id: fork } = await recovered.fork(id, turnId, { worktree: { name:'handoff', branch:'helios/handoff', carryEdits:true } });
  const handoff = join(root, 'handoff');
  assert.equal(recovered.get(fork).cwd, handoff);
  assert.equal(recovered.get(fork).sensitivity, 'local');
  assert.equal(recovered.get(fork).mode, 'plan');
  assert.deepEqual(recovered.get(fork).forkedFrom, { id, turnId });
  assert.ok(recovered.events(fork).some(e => e.t === 'text' && e.v === 'private reply'));
  assert.equal(await readFile(join(handoff, 'readme.txt'), 'utf8'), 'pending edit\n');
  assert.equal(await readFile(join(path, 'readme.txt'), 'utf8'), 'pending edit\n');
});
test('new worktrees select a listed base without changing the source checkout', { skip: process.platform !== 'darwin' }, async t => {
  const f = await fixture(t);
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-bases-')));
  t.after(() => rm(root, {recursive:true,force:true}));
  const cwd = join(root, 'repo'); await mkdir(cwd);
  execFileSync('/usr/bin/git', ['-C',cwd,'init','-q','-b','feature'], {env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'}});
  const history = await writeGitHistory(cwd, 'feature');
  const server = createServer((req,res) => void harnessHttp(f.harness,new URL(req.url!,'http://x').pathname,req,res)).listen(0,'127.0.0.1');
  await new Promise<void>(resolve => server.once('listening',resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as {port:number}).port}/api/harness/projects/worktree-bases`;
  const lookup = (folder:unknown) => fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({folder})});
  const result = await lookup(cwd);
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(), {branch:'feature',bases:['refs/heads/feature','refs/remotes/origin/main'],hasHead:true});
  const alias=join(root,'alias');
  await symlink(cwd,alias);
  assert.equal((await (await lookup(alias)).json()).branch,'feature');
  assert.equal(await (await lookup(root)).json(),null);
  assert.equal((await lookup(f.vault.root)).status,400);
  assert.equal((await lookup('relative')).status,400);
  const config = {cwd,backend:'Local coder',mode:'plan'} as const;
  for (const start of [history.base, 'origin/main', 'refs/tags/v1', 'HEAD~1']) {
    await assert.rejects(f.harness.create({...config,worktree:{name:'bad',start}}),/invalid/i);
  }
  await assert.rejects(f.harness.create({...config,worktree:{name:'bad',start:'refs/remotes/origin/main',carryEdits:true}}),/current commit/i);
  const {id} = await f.harness.create({...config,worktree:{name:'selected',branch:'helios/selected',start:'refs/remotes/origin/main'}});
  await assert.rejects(f.harness.createGithubIssueSession(id,{link:'https://github.com/example/repo/issues/1',worktree:{name:'issue',start:'refs/heads/feature'}}),/invalid/i);
  await assert.rejects(f.harness.fork(id,'unused',{worktree:{name:'fork',start:'refs/heads/feature'} as any}),/invalid/i);
  const path=join(root,'selected');
  assert.equal(await readFile(join(path,'readme.txt'),'utf8'),'base-only version\n');
  assert.equal((await f.harness.gitChanges(id))?.branch,'helios/selected');
  assert.equal(await readFile(join(cwd,'.git','HEAD'),'utf8'),'ref: refs/heads/feature\n');
  assert.deepEqual(await (await lookup(path)).json(),{branch:'helios/selected',bases:['refs/heads/feature','refs/heads/helios/selected','refs/remotes/origin/main'],hasHead:true});
  const empty=join(root,'empty'); await mkdir(empty);
  execFileSync('/usr/bin/git',['-C',empty,'init','-q','-b','new'],{env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'}});
  assert.deepEqual(await (await lookup(empty)).json(),{branch:'new',bases:[],hasHead:false});
});
test('a saved checkpoint survives restart and restores its Git state and conversation into a new worktree', { skip: process.platform !== 'darwin' }, async t => {
  const f = await fixture(t, () => ({ async *turn() { yield { t:'text', v:'Review saved' }; }, close() {} }));
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-checkpoint-')));
  t.after(() => rm(root, { recursive:true, force:true }));
  const cwd = join(root, 'repo');
  const git = (folder: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', folder, ...args], {
    env:{ PATH:'/usr/bin:/bin', HOME:root, GIT_CONFIG_NOSYSTEM:'1' }
  }).toString().trim();
  await mkdir(cwd);
  git(cwd, 'init', '-q', '-b', 'feature');
  const history = await writeGitHistory(cwd, 'feature');
  const { id } = await f.harness.create({ cwd, mode:'plan', backend:'Local coder' });
  const { turnId } = await f.harness.send(id, 'Review this version'); await idle(f.harness, id);
  await writeFile(join(cwd, 'readme.txt'), 'checkpoint staged\n');
  git(cwd, 'add', '--', 'readme.txt');
  const blob = git(cwd, 'rev-parse', ':readme.txt');
  await writeFile(join(cwd, 'readme.txt'), 'checkpoint working\n');
  await mkdir(join(cwd, 'new folder'));
  const binary = join('new folder', 'a\nbinary');
  await writeFile(join(cwd, binary), Buffer.from([0, 3, 255]), {mode:0o755});
  await writeFile(join(cwd, 'empty.txt'), '');
  await symlink('readme.txt', join(cwd, 'untracked-link'));
  const saved = await f.harness.saveCheckpoint(id, 'Before the rewrite');
  assert.equal(saved.turnId, turnId);
  assert.equal(saved.commit, history.head);
  assert.equal(git(cwd, 'rev-parse', 'refs/helios/checkpoints/' + saved.id), history.head);
  await rm(join(cwd, '.git/objects', blob.slice(0, 2), blob.slice(2)));
  await writeFile(join(cwd, '.git/refs/heads/feature'), history.base + '\n');
  await writeFile(join(cwd, 'readme.txt'), 'source rewritten\n');
  await writeFile(join(cwd, binary), 'new source value');
  await rm(join(cwd, 'empty.txt'));
  git(cwd, 'add', '--', 'readme.txt');
  const { turnId: newer } = await f.harness.send(id, 'This later turn stays here'); await idle(f.harness, id);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index:new Index(':memory:') });
  t.after(() => recovered.close());
  assert.deepEqual(await recovered.listCheckpoints(id), [saved]);
  await assert.rejects(recovered.fork(id, newer, { worktree:{ name:'wrong-turn', checkpoint:saved.id } }), /belongs/i);
  const { id: resumed } = await recovered.fork(id, turnId, { worktree:{ name:'resume', checkpoint:saved.id } });
  const target = recovered.get(resumed).cwd;
  assert.equal(git(target, 'rev-parse', 'HEAD'), history.head);
  assert.equal(git(target, 'show', ':readme.txt'), 'checkpoint staged');
  assert.equal(await readFile(join(target, 'readme.txt'), 'utf8'), 'checkpoint working\n');
  assert.deepEqual(await readFile(join(target, binary)), Buffer.from([0, 3, 255]));
  assert.ok((await stat(join(target, binary))).mode & 0o100);
  assert.equal(await readFile(join(target, 'empty.txt'), 'utf8'), '');
  assert.equal(git(target, 'ls-files', '--', 'new folder', 'empty.txt'), '');
  await assert.rejects(readFile(join(target, 'untracked-link')), {code:'ENOENT'});
  assert.equal(await readFile(join(cwd, 'readme.txt'), 'utf8'), 'source rewritten\n');
  assert.deepEqual(recovered.events(resumed).filter(e => e.t === 'user').map(e => e.v), ['Review this version']);
  git(cwd, 'pack-refs', '--all');
  await recovered.removeCheckpoint(id, saved.id);
  assert.deepEqual(await recovered.listCheckpoints(id), []);
  assert.equal(git(cwd, 'for-each-ref', '--format=%(refname)', 'refs/helios/checkpoints'), '');
});
test('automatic checkpoints pin each finished turn before the next queued turn and survive restart', { skip: process.platform !== 'darwin' }, async t => {
  let release!: () => void, began!: () => void;
  const hold = new Promise<void>(r => { release = r; }), entered = new Promise<void>(r => { began = r; });
  const f = await fixture(t, config => {
    let failClose=false;
    return {
      async *turn(_events:unknown,text:string) {
        failClose=text==='Cleanup fails';
        if(text==='First edit'){began();await hold;}
        await writeFile(join(config.cwd, 'readme.txt'), text+'\n');
        await writeFile(join(config.cwd, 'new.txt'), text+'\n');
        yield {t:'text',v:'Edited'};
      },
      close() { if(failClose)throw Error('Provider cleanup failed'); },
    };
  });
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-auto-checkpoint-')));
  t.after(() => { release(); return rm(root, {recursive:true,force:true}); });
  const cwd = join(root, 'repo');
  await mkdir(cwd);
  execFileSync('/usr/bin/git', ['-C', cwd, 'init', '-q', '-b', 'feature']);
  await writeGitHistory(cwd, 'feature');
  await writeFile(join(cwd, 'readme.txt'), 'branch-only version\n');
  execFileSync('/usr/bin/git', ['-C',cwd,'add','--','readme.txt']);
  const { id } = await f.harness.create({ cwd, backend:'Local coder', mode:'default' });
  await f.harness.setAutomaticCheckpoints(id,true);
  const first = await f.harness.send(id,'First edit'); await entered;
  const second = await f.harness.send(id,'Second edit'); release(); await idle(f.harness,id);
  const automatic = await f.harness.listCheckpoints(id);
  assert.deepEqual(automatic.map(x=>[x.turnId,x.automatic]), [[second.turnId,true],[first.turnId,true]]);
  const events = f.harness.events(id);
  const ready = events.findIndex(e=>e.t==='checkpoint'&&e.state==='saved'&&e.turnId===first.turnId);
  const next = events.findIndex(e=>e.t==='status'&&e.state==='thinking'&&e.turnId===second.turnId);
  assert.ok(ready >= 0 && ready < next);
  const {id:fork} = await f.harness.fork(id, first.turnId, {worktree:{name:'first-edit',checkpoint:automatic[1].id}});
  assert.equal(await readFile(join(f.harness.get(fork).cwd, 'readme.txt'), 'utf8'), 'First edit\n');
  assert.equal(await readFile(join(f.harness.get(fork).cwd, 'new.txt'), 'utf8'), 'First edit\n');
  assert.equal(await readFile(join(cwd,'new.txt'),'utf8'),'Second edit\n');
  assert.equal(await readFile(join(cwd,'readme.txt'),'utf8'),'Second edit\n');
  const manual = await f.harness.saveCheckpoint(id, 'Keep this');
  for(let i=0;i<4;i++){await f.harness.send(id,'Edit '+i);await idle(f.harness,id);}
  const retained = await f.harness.listCheckpoints(id);
  assert.equal(retained.filter(x=>x.automatic).length,5);
  assert.ok(retained.some(x=>x.id===manual.id));
  assert.ok(!retained.some(x=>x.id===automatic[1].id));
  assert.throws(()=>execFileSync('/usr/bin/git',['-C',cwd,'show-ref','--verify','--quiet','refs/helios/checkpoints/'+automatic[1].id]));
  const failed = await f.harness.send(id,'Cleanup fails'); await idle(f.harness,id);
  assert.deepEqual(await f.harness.listCheckpoints(id),retained);
  assert.ok(f.harness.events(id).some(e=>e.turnId===failed.turnId&&e.t==='checkpoint'&&e.state==='failed'));
  await f.harness.close();
  const journal = await f.vault.resolve(`System/Harness/${id}.jsonl`);
  const records = (await readFile(journal,'utf8')).trimEnd().split('\n').map(line=>JSON.parse(line));
  // Simulate process loss while finalizing the last turn.
  await writeFile(journal,records.flatMap(record=>{
    const event=record.event;
    if(record.kind!=='event'||event.turnId!==failed.turnId)return [JSON.stringify(record)];
    if(event.t==='status'&&event.state==='idle')return [];
    if(event.t==='checkpoint'&&event.state==='failed')return [];
    return [JSON.stringify(record)];
  }).join('\n')+'\n');
  const recovered = await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>recovered.close());
  assert.equal(recovered.get(id).autoCheckpoint,true);
  assert.deepEqual(await recovered.listCheckpoints(id),retained);
  const finished=recovered.events(id).filter(e=>e.turnId===failed.turnId);
  assert.deepEqual(finished.flatMap(e=>e.t==='done'?[e.outcome]:[]),['success']);
  assert.ok(finished.some(e=>e.t==='checkpoint'&&e.state==='failed'&&/restarted/.test(e.message)));
  await recovered.setAutomaticCheckpoints(id,false);
  await recovered.send(id,'No new checkpoint'); await idle(recovered,id);
  assert.deepEqual(await recovered.listCheckpoints(id),retained);
});
test('ordered replay, durable queue and canonical app transcript survive index loss and torn journal', async t=>{
  let active=0,max=0; const seen:string[]=[];
  const f=await fixture(t,()=>({async *turn(_history:any,text:string){ max=Math.max(max,++active); seen.push(text); await new Promise(r=>setTimeout(r,15)); yield {t:'text',v:`reply ${text}`}; active--; },close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});
  await Promise.all([f.harness.send(id,'one'),f.harness.send(id,'two')]); await idle(f.harness,id);
  const events=f.harness.events(id,0); assert.equal(max,1); assert.deepEqual(seen,['one','two']); assert.deepEqual(events.map(e=>e.seq),events.map((_,i)=>i+1));
  assert.deepEqual(f.harness.events(id,events[1].seq),events.slice(2));
  assert.match((await f.vault.list('Chats'))[0].body,/reply one/); assert.equal((f.index.list('chats')[0] as any).messages.length,4);
  await f.harness.close(); await appendFile(await f.vault.resolve(`System/Harness/${id}.jsonl`),'torn');
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')}); t.after(()=>recovered.close());
  assert.deepEqual(recovered.events(id,0),events); assert.equal(recovered.get(id).state,'idle');
});
test('permission binds session and pending id; disconnect unsubscribes only; interrupt resolves waiting and closes provider',async t=>{
  let closed=0,ctx!:HarnessContext;
  const f=await fixture(t,()=>({async *turn(_h:any,_text:string,c:HarnessContext){ctx=c; const decision=await c.waitPermission({id:'p',name:'edit_file',input:{path:'x'},reason:'edit'}); if(decision!=='deny')yield {t:'text',v:'allowed'};},close(){closed++;}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'}); const other=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});
  const unsubscribe=f.harness.subscribe(id,()=>{}); await f.harness.send(id,'go'); unsubscribe();
  for(let i=0;i<100&&f.harness.get(id).state!=='waiting';i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(f.harness.get(id).state,'waiting'); await assert.rejects(()=>f.harness.permission(other.id,'p','allow'));
  const start=Date.now(); await f.harness.interrupt(id); assert.ok(Date.now()-start<1000); assert.deepEqual(f.harness.events(id).filter(e=>e.t==='permission_resolved').map(e=>e.decision),['deny']);assert.equal(ctx.signal.aborted,true); assert.ok(closed); assert.equal(f.harness.get(id).state,'idle');
  await assert.rejects(()=>f.harness.permission(id,'p','allow'));
});
test('config is validated and immutable per turn; production default fails visibly',async t=>{
  const f=await fixture(t); await assert.rejects(()=>f.harness.create({cwd:f.dir,backend:'garbage',mode:'default'} as any));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'plan'}); await f.harness.send(id,'go'); await idle(f.harness,id);
  assert.ok(f.harness.events(id,0).some(e=>e.t==='error'&&/unavailable/i.test(e.message))); assert.ok(!f.harness.events(id,0).some(e=>e.t==='text'));
});
test('HTTP routes retain passkey guard; socket SSE disconnect leaves turn and pending permission alive',async t=>{
  const {mkdir,writeFile,chmod}=await import('node:fs/promises'); const {request}=await import('node:http');
  const {startServer}=await import('../src/server.ts');const {createPolicy}=await import('../src/policy.ts');const {Authenticator,Client}=await import('./helpers/authenticator.ts');
  const f=await fixture(t,()=>({async *turn(_h:any,_text:string,c:HarnessContext){await c.waitPermission({id:'http-p',name:'write_file',input:{path:'x'},reason:'edit'});yield {t:'text',v:'finished after disconnect'};},close(){}}));
  const appDir=join(f.dir,'dist');await mkdir(appDir);await writeFile(join(appDir,'index.html'),'hi');await chmod(f.dir,0o700);
  const socket=join(f.dir,'brain.sock');const srv=await startServer({config:{vault:f.dir,root:f.vault.root,port:0,dataDir:f.dir,owner:'',hosts:[],socket},vault:f.vault,index:f.index,log:f.deps.log,policy:createPolicy(f.deps.log),appDir,harness:f.harness});t.after(()=>srv.close());
  assert.equal((await fetch(srv.url+'/api/harness/sessions')).status,401);
  const client=new Client(srv.url,`localhost:${new URL(srv.url).port}`);await client.register(new Authenticator());
  const headers={cookie:client.cookie,'x-helios-session':client.session};
  assert.equal((await fetch(srv.url+'/api/harness/sessions',{headers})).status,200);
  const post=(path:string,body:any)=>new Promise<any>((resolve,reject)=>{const req=request({socketPath:socket,path,method:'POST',headers:{'content-type':'application/json'}},res=>{let data='';res.on('data',c=>data+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(data)}));});req.on('error',reject);req.end(JSON.stringify(body));});
  const created=await post('/api/harness/sessions',{cwd:f.dir,backend:'Auto',mode:'default'});assert.equal(created.status,201);const id=created.body.id;
  await post(`/api/harness/sessions/${id}/messages`,{text:'run'});
  for(let i=0;i<100&&f.harness.get(id).state!=='waiting';i++)await new Promise(r=>setTimeout(r,5));
  const {turnId}=await f.harness.send(id,'queued');
  const cancelUrl=`${srv.url}/api/harness/sessions/${id}/cancel-queued/${turnId}`;
  const origin=new URL(srv.url).origin;
  assert.equal((await fetch(cancelUrl,{method:'POST',headers:{origin}})).status,401);
  assert.equal((await fetch(cancelUrl,{method:'POST',headers:{...headers,origin}})).status,200);
  const chunk=await new Promise<string>((resolve,reject)=>{const req=request({socketPath:socket,path:`/api/harness/sessions/${id}/events?after=0`},res=>res.once('data',c=>{resolve(c.toString());res.destroy();}));req.on('error',reject);req.end();});assert.match(chunk,/seq/);
  assert.equal(f.harness.get(id).state,'waiting');assert.equal((await post(`/api/harness/sessions/${id}/permissions/http-p`,{decision:'allow'})).status,200);await idle(f.harness,id);
  assert.ok(f.harness.events(id,0).some(e=>e.t==='text'&&e.v==='finished after disconnect'));
});
test('turn configuration snapshots stay frozen across updates and interrupt aborts an owned child',async t=>{
  const {spawn}=await import('node:child_process');let context!:HarnessContext,child:any,exited!:Promise<void>;
  const f=await fixture(t,()=>({async *turn(_h:any,_text:string,c:HarnessContext){context=c;child=spawn('/bin/sleep',['100']);exited=new Promise<void>(r=>child.once('exit',()=>r()));c.signal.addEventListener('abort',()=>child.kill('SIGKILL'),{once:true});await exited;},close(){child?.kill('SIGKILL');}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'go');
  for(let i=0;i<100&&!child;i++)await new Promise(r=>setTimeout(r,5));
  await assert.rejects(()=>f.harness.update(id,{mode:'plan'}),/wait|interrupt/i);assert.equal(context.session.mode,'default');assert.equal(Object.isFrozen(context.session),true);assert.equal(Object.isFrozen(context.session.dirs),true);
  const at=Date.now();await f.harness.interrupt(id);await exited;assert.ok(Date.now()-at<1000);
});
test('normal chat service refuses a harness id without overwriting canonical transcript',async t=>{
  const {createChatService}=await import('../src/chat.ts');const {Caps}=await import('../src/caps.ts');
  const f=await fixture(t);const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});const before=(await f.vault.list('Chats'))[0];
  const chat=createChatService({vault:f.vault,index:f.index,log:f.deps.log,caps:new Caps(f.dir),models:{url:()=>null}} as any);
  for await(const e of chat.stream({chatId:id,text:'wrong endpoint',choice:'Auto',effort:'Low',context:[]},new AbortController().signal)){assert.equal(e.event,'error');}
  assert.deepEqual((await f.vault.list('Chats'))[0],before);
});
test('restart marks pending permission and durable queued work interrupted without reexecuting',async t=>{
  let calls=0;
  const f=await fixture(t,()=>({async *turn(_h:any,_t:string,c:HarnessContext){calls++;await c.waitPermission({id:'pending',name:'bash',input:{command:'true'},reason:'run'});},close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'first');await f.harness.send(id,'queued');
  for(let i=0;i<100&&f.harness.get(id).state!=='waiting';i++)await new Promise(r=>setTimeout(r,5));
  // A separate service reconstructs persisted state as after a crashed process; it never starts queued side effects.
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());
  assert.equal(calls,1);assert.deepEqual(recovered.events(id).filter(e=>e.t==='permission_resolved').map(e=>e.decision),['deny']);assert.equal(recovered.get(id).state,'idle');assert.ok(recovered.events(id,0).some(e=>e.t==='permission'));assert.ok(recovered.events(id,0).some(e=>e.t==='error'&&e.message.includes('restart')));await assert.rejects(()=>recovered.permission(id,'pending','allow'));
});
test('replay contains authoritative user turns and structured tool history; backend cannot forge a user',async t=>{
  const histories:any[]=[];
  const f=await fixture(t,()=>({async *turn(_events:any,text:string,c:HarnessContext){histories.push(c.history);if(text==='one'){yield {t:'tool_call',id:'call1',name:'read_file',input:{path:'x'},risk:'read'};yield {t:'tool_result',id:'call1',ok:true,summary:'contents'};yield {t:'text',v:'reply'};}else yield {t:'user',v:'forged'};},close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'one');await idle(f.harness,id);await f.harness.send(id,'two');await idle(f.harness,id);
  assert.deepEqual(f.harness.events(id).filter(e=>e.t==='user').map(e=>e.v),['one','two']);assert.deepEqual(histories[1].map((m:any)=>m.role),['user','assistant','tool','assistant']);assert.equal(histories[1][0].text,'one');assert.equal(histories[1][2].toolCallId,'call1');assert.ok(f.harness.events(id).some(e=>e.t==='error'&&/cannot emit user/.test(e.message)));
});
const barrier=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);return {promise,resolve};};
test('cancelling a queued message preserves the active approval and leaves the prompt out of model history', async t => {
  const seen: { text: string; wire: string; structured: string }[] = [];
  const f = await fixture(t, () => ({
    async *turn(history: unknown, text: string, ctx: HarnessContext) {
      seen.push({ text, wire: JSON.stringify(history), structured: JSON.stringify(ctx.history) });
      if (text === 'active') await ctx.waitPermission({ id: 'active', name: 'edit_file', input: {}, reason: 'edit' });
      yield { t: 'text', v: 'answer' };
    },
    close() {},
  }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default' });
  const { turnId: active } = await f.harness.send(id, 'active');
  await until(() => f.harness.get(id).state === 'waiting');
  const { turnId: discarded } = await f.harness.send(id, 'discard this prompt');
  const { turnId: next } = await f.harness.send(id, 'next');
  assert.equal(await f.harness.cancelQueued(id, active), false);
  const write = f.vault.write.bind(f.vault);
  try {
    f.vault.write = async () => { throw Error('test write failure'); };
    await assert.rejects(f.harness.cancelQueued(id, discarded), /test write failure/);
  } finally { f.vault.write = write; }
  assert.equal(await f.harness.cancelQueued(id, discarded), true);
  assert.equal(await f.harness.cancelQueued(id, discarded), true);
  assert.equal(f.harness.get(id).pendingPermissionId, 'active');
  assert.equal(f.harness.get(id).state, 'waiting');
  await f.harness.permission(id, 'active', 'allow');
  await idle(f.harness, id);
  assert.deepEqual(seen.map(turn => turn.text), ['active', 'next']);
  assert.equal(await f.harness.cancelQueued(id, next), false);
  assert.doesNotMatch(seen[1].wire, /discard this prompt/);
  assert.doesNotMatch(seen[1].structured, /discard this prompt/);
  const events = f.harness.events(id);
  assert.deepEqual(events.filter(e => e.turnId === discarded).map(e => e.t), ['user', 'queue_cancelled']);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.deepEqual(recovered.events(id), events);
  await recovered.send(id, 'after restart');
  await idle(recovered, id);
  assert.doesNotMatch(seen.at(-1)!.wire, /discard this prompt/);
  assert.doesNotMatch(seen.at(-1)!.structured, /discard this prompt/);
});
test('edited and reordered queued prompts run in the new order and replay their final text', async t => {
  const release = barrier(), started = barrier();
  const seen: { text: string; wire: string[]; structured: string[] }[] = [];
  const f = await fixture(t, () => ({
    async *turn(history: import('../src/harness/events.ts').WireEvent[], text: string, ctx: HarnessContext) {
      seen.push({ text, wire: history.filter(e => e.t === 'user').map(e => e.v), structured: ctx.history.filter(e => e.role === 'user').map(e => e.text) });
      if (text === 'active') { started.resolve(); await release.promise; }
      yield { t: 'text', v: 'answer' };
    },
    close() { release.resolve(); },
  }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default' });
  const { turnId: active } = await f.harness.send(id, 'active');
  await started.promise;
  try {
    const { turnId: first } = await f.harness.send(id, 'first');
    const { turnId: second } = await f.harness.send(id, 'old text');
    const revision = f.harness.events(id).find(e => e.turnId === second && e.t === 'user')!.seq;
    assert.equal(await f.harness.editQueued(id, active, { text: 'wrong', revision }), false);
    assert.equal(await f.harness.editQueued(id, second, { text: 'revised', revision }), true);
    assert.equal(await f.harness.editQueued(id, second, { text: 'stale edit', revision }), false);
    assert.equal(await f.harness.moveQueued(id, second, active), false);
    assert.equal(await f.harness.moveQueued(id, second, first), true);
  } finally { release.resolve(); }
  await idle(f.harness, id);
  assert.deepEqual(seen.map(x => x.text), ['active', 'revised', 'first']);
  assert.deepEqual(seen[2].structured, ['active', 'revised']);
  assert.deepEqual(seen[2].wire, ['active', 'revised']);
  const events = f.harness.events(id);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.deepEqual(recovered.events(id), events);
  await recovered.send(id, 'after restart');
  await idle(recovered, id);
  assert.deepEqual(seen[3].structured, ['active', 'revised', 'first']);
  assert.deepEqual(seen[3].wire, seen[3].structured);
  const [note] = await f.vault.list('Chats');
  assert.doesNotMatch(note.body, /old text/);
  assert.ok(note.body.indexOf('revised') < note.body.indexOf('first'));
});
test('project prompt stashes survive restart and stay out of conversation and model history', async t => {
  const histories: unknown[] = [];
  const f = await fixture(t, () => ({
    async *turn(_events: unknown, _text: string, ctx: HarnessContext) {
      histories.push(ctx.history);
      yield { t: 'text', v: 'reply' };
    },
    close() {},
  }));
  const config = { cwd: f.dir, backend: 'Auto', mode: 'plan' } as const;
  const { id } = await f.harness.create(config);
  const { id: other } = await f.harness.create(config);
  await assert.rejects(f.harness.stashPrompt(id, '   '), /invalid/i);
  const first = await f.harness.stashPrompt(id, '  private draft\n');
  const second = await f.harness.stashPrompt(id, 'second draft');
  const draft = {text:'BeforeAfter',localOnly:true,excerpts:[
    {kind:'reply',name:'reply',text:'quoted words',source:8,comment:'Explain this',localOnly:true,at:6},
    {kind:'file',name:'./example.txt:2',text:''},
  ]};
  const quote = await f.harness.stashPrompt(id, draft);
  const jpeg = Buffer.from([0xff,0xd8,0xff,0xe0,0,2,0xff,0xd9]).toString('base64');
  const image = await f.harness.stashPrompt(id, {text:'',image:{kind:'preview',data:jpeg}});
  assert.deepEqual(image.image, {kind:'preview',data:jpeg});
  await assert.rejects(f.harness.stashPrompt(id, {text:'image',image:{kind:'attachment',data:'invalid'}}), /invalid/i);
  assert.deepEqual(quote, {...draft,id:quote.id,createdAt:quote.createdAt});
  await assert.rejects(f.harness.stashPrompt(id, {...draft,excerpts:[{...draft.excerpts[0],source:0}]}), /invalid/i);
  await assert.rejects(f.harness.stashPrompt(id, {...draft,excerpts:[{...draft.excerpts[0],at:13}]}), /position/i);
  assert.deepEqual(await f.harness.promptStash(id), [image, quote, second, first]);
  assert.deepEqual(await f.harness.promptStash(other), []);
  assert.deepEqual(f.harness.events(id), []);
  await f.harness.send(id, 'send this'); await idle(f.harness, id);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.deepEqual(await recovered.promptStash(id), [image, quote, second, first]);
  assert.deepEqual(await recovered.stashedPrompt(id,image.id),image);
  await assert.rejects(recovered.stashedPrompt(other,image.id), /not found/i);
  await recovered.removeStashedPrompt(other, first.id);
  assert.deepEqual(await recovered.promptStash(id), [image, quote, second, first]);
  await recovered.removeStashedPrompt(id, first.id);
  await recovered.removeStashedPrompt(id, first.id);
  assert.deepEqual(await recovered.promptStash(id), [image, quote, second]);
  await recovered.send(id, 'follow up'); await idle(recovered, id);
  assert.doesNotMatch(JSON.stringify(histories), /private draft|second draft|quoted words/);
  assert.doesNotMatch(JSON.stringify(recovered.events(id)), /private draft|second draft|quoted words/);
  assert.ok(!JSON.stringify(histories).includes(jpeg));
  assert.ok(!JSON.stringify(recovered.events(id)).includes(jpeg));
});

test('a portable fork keeps the original request and recent partial replies within its budget', async t => {
  const longReply = 'reply ' + '🧩'.repeat(2_000);
  const f = await fixture(t, () => ({
    async *turn(_events: unknown, text: string) {
      if (text === 'partial turn') {
        yield { t: 'text', v: 'partial reply' };
        throw Error('provider error detail');
      }
      yield { t: 'text', v: text.startsWith('original ') ? 'oversized reply ' + '🧩'.repeat(7_000) : text === 'recent' ? longReply : 'completed' };
    },
    close() {},
  }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'plan' });
  const original = 'original ' + '🧩'.repeat(2_000), oversized = 'skip ' + '🧩'.repeat(7_000);
  await f.harness.send(id, original); await idle(f.harness, id);
  await f.harness.send(id, oversized); await idle(f.harness, id);
  await f.harness.send(id, 'recent'); await idle(f.harness, id);
  const { turnId } = await f.harness.send(id, 'partial turn'); await idle(f.harness, id);
  const { id: fork } = await f.harness.fork(id, turnId);
  const events = f.harness.events(fork);
  assert.deepEqual(events.filter(e => e.t === 'user').map(e => e.v), [original, 'recent', 'partial turn']);
  assert.ok(events.some(e => e.t === 'text' && e.v === 'partial reply'));
  assert.ok(events.some(e => e.t === 'text' && e.v === longReply));
  assert.ok(events.some(e => e.t === 'done' && e.outcome === 'error'));
  assert.doesNotMatch(JSON.stringify(events), /provider error detail|skip 🧩|oversized reply/);
  assert.deepEqual(f.harness.get(fork).forkedFrom, { id, turnId, omitted: 2 });
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.deepEqual(recovered.get(fork).forkedFrom, { id, turnId, omitted: 2 });
  assert.deepEqual(recovered.events(fork), events);
});

test('side chats snapshot completed turns while the parent works and survive recovery', async t => {
  let release!:()=>void, entered!:()=>void;
  const waiting=new Promise<void>(r=>release=r), active=new Promise<void>(r=>entered=r);
  t.after(()=>release());
  const histories:{text:string;history:readonly unknown[]}[]=[];
  const f=await fixture(t,()=>({async *turn(_events:unknown,text:string,ctx:HarnessContext){
    histories.push({text,history:ctx.history});
    if(text==='active'){entered();await waiting;}
    if(text==='side question')await ctx.updateSensitivity('local');
    yield {t:'text',v:'reply '+text};
  },close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'plan'});
  await f.harness.send(id,'completed');await idle(f.harness,id);
  await f.harness.send(id,'active');await active;
  const side=await f.harness.sideChat(id,'side question');await idle(f.harness,side.id);
  assert.equal(f.harness.get(side.id).sideOf,id);
  assert.equal(f.harness.get(side.id).mode,'plan');
  assert.deepEqual(histories.find(h=>h.text==='side question')?.history,[{role:'user',text:'completed'},{role:'assistant',text:'reply completed'}]);
  assert.doesNotMatch(JSON.stringify(f.harness.events(side.id)),/active/);
  assert.deepEqual(await f.harness.sideReply(side.id,side.turnId),{parentId:id,text:'reply side question',localOnly:true});
  await assert.rejects(f.harness.sideReply(id,side.turnId),/side chat/i);
  await assert.rejects(f.harness.sideReply(side.id,'00000000-0000-4000-8000-000000000000'),/finished|completed/i);
  await assert.rejects(f.harness.sideChat(side.id,'nested'),/project session/i);
  await assert.rejects(f.harness.update(side.id,{backend:'Cursor'}),/inherited conversation/i);
  release();await idle(f.harness,id);
  assert.doesNotMatch(JSON.stringify(f.harness.events(id)),/side question/);
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());
  assert.equal(recovered.get(side.id).sideOf,id);
  await recovered.update(side.id,{effort:'high'});
  assert.equal(recovered.get(side.id).sideOf,id);
  await recovered.organizeSession(id,{archived:true});
  await assert.rejects(recovered.sideReply(side.id,side.turnId),/unarchive/i);
  await assert.rejects(recovered.send(side.id,'follow up'),/unarchive/i);
  await assert.rejects(recovered.ask(id,side.id,'follow up from another window','cloud'),/unarchive/i);
  await assert.rejects(recovered.sideChat(id,'another'),/unarchive/i);
});
test('a project fork copies completed conversation through the selected turn and inherits privacy', async t => {
  const histories: { text: string; history: readonly unknown[] }[] = [];
  const f = await fixture(t, () => ({
    async *turn(_events: unknown, text: string, ctx: HarnessContext) {
      histories.push({ text, history: ctx.history });
      if (text === 'anchor') {
        await ctx.updateSensitivity('local');
        yield { t: 'tool_call', id: 'edit', name: 'edit_file', input: { path: 'private patch' }, risk: 'write' };
        yield { t: 'tool_result', id: 'edit', ok: true, summary: 'changed', diff: '+private patch' };
        yield { t: 'text', v: 'private side conversation', sub: 'Worker' };
      }
      yield { t: 'text', v: 'reply ' + text };
    },
    close() {},
  }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'plan' });
  const { turnId } = await f.harness.send(id, 'anchor'); await idle(f.harness, id);
  await f.harness.send(id, 'later'); await idle(f.harness, id);
  const source = f.harness.events(id);
  await assert.rejects(f.harness.fork(id, 'invalid'), /completed turn/i);
  const { id: fork } = await f.harness.fork(id, turnId);
  assert.notEqual(fork, id);
  assert.deepEqual(f.harness.get(fork).forkedFrom, { id, turnId });
  assert.equal(f.harness.get(fork).mode, 'plan');
  assert.equal(f.harness.get(fork).sensitivity, 'local');
  assert.equal(f.harness.get(fork).backend, 'Local coder');
  assert.deepEqual(f.harness.events(id), source);
  const copied = f.harness.events(fork);
  assert.deepEqual(copied.map(e => e.t), ['user', 'text', 'done', 'status']);
  assert.doesNotMatch(JSON.stringify(copied), /later|private patch|side conversation/);
  const later = source.findLast(e => e.t === 'user' && e.v === 'later')!.turnId;
  const edited = await f.harness.fork(id, later, { before: true });
  assert.equal(edited.draft, 'later');
  assert.equal(f.harness.get(edited.id).sensitivity, 'local');
  assert.deepEqual(f.harness.events(edited.id).filter(e => e.t === 'user').map(e => e.v), ['anchor']);
  assert.doesNotMatch(JSON.stringify(f.harness.events(edited.id)), /later|private patch|side conversation/);
  const first = await f.harness.fork(id, turnId, { before: true });
  assert.equal(first.draft, 'anchor');
  assert.deepEqual(f.harness.events(first.id), []);
  assert.deepEqual(f.harness.events(id), source);
  assert.equal(histories.length, 2);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.deepEqual(recovered.events(fork), copied);
  assert.deepEqual(recovered.get(fork).forkedFrom, { id, turnId });
  await recovered.send(edited.id, 'revised prompt'); await idle(recovered, edited.id);
  assert.deepEqual(histories.at(-1)?.history, [{ role: 'user', text: 'anchor' }, { role: 'assistant', text: 'reply anchor' }]);
  await assert.rejects(recovered.update(fork, { backend: 'Claude' }), /cannot use cloud/i);
  await assert.rejects(recovered.update(fork, { backend: 'Free' }), /cannot use cloud/i);
  await recovered.send(fork, 'continue'); await idle(recovered, fork);
  assert.deepEqual(histories.at(-1)?.history, [{ role: 'user', text: 'anchor' }, { role: 'assistant', text: 'reply anchor' }]);
  const { id: cloud } = await recovered.create({ cwd: f.dir, backend: 'Claude', mode: 'default' });
  const { turnId: cloudTurn } = await recovered.send(cloud, 'ship'); await idle(recovered, cloud);
  const { id: cloudFork } = await recovered.fork(cloud, cloudTurn);
  assert.equal(recovered.get(cloudFork).backend, 'Claude');
  await assert.rejects(recovered.update(cloudFork, { backend: 'Cursor' }), /inherited conversation/i);
  await recovered.update(cloudFork, { backend: 'Codex' });
  await recovered.send(cloudFork, 'review'); await idle(recovered, cloudFork);
  assert.deepEqual(histories.at(-1)?.history, [{ role: 'user', text: 'ship' }, { role: 'assistant', text: 'reply ship' }]);
});
async function until(check:()=>boolean){for(let i=0;i<200;i++){if(check())return;await new Promise(r=>setTimeout(r,5));}throw Error('condition timeout');}
test('always remembers the original pending turn config after settings change',async t=>{
  let captured:any;let original:any;
  const f=await fixture(t,()=>({async *turn(_h:any,_text:string,c:HarnessContext){original=c.session;await c.waitPermission({id:'original',name:'bash',input:{command:'true'},reason:'run'});},close(){}}));
  const h=await createHarness({...f.deps,rememberPermission:async(_call:any,config:any)=>{captured=config;}});t.after(()=>h.close());
  const {id}=await h.create({cwd:f.dir,backend:'Auto',mode:'default'});await h.send(id,'go');await until(()=>h.get(id).state==='waiting');await assert.rejects(()=>h.update(id,{mode:'plan'}),/wait|interrupt/i);await h.permission(id,'original','always');await idle(h,id);
  assert.equal(captured,original);assert.equal(captured.mode,'default');assert.ok(Object.isFrozen(captured));
});
test('blocked factory cannot include future queued user input in active backend history',async t=>{
  const ready=barrier(),release=barrier();const seen:any[]=[];
  const f=await fixture(t,async()=>{ready.resolve();await release.promise;return {async *turn(history:any,text:string,c:HarnessContext){seen.push({history,text,structured:c.history});yield {t:'text',v:'reply'};},close(){}};});
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'one');await ready.promise;await f.harness.send(id,'two');release.resolve();await idle(f.harness,id);
  assert.equal(seen.length,2);assert.equal(seen[0].history.some((e:any)=>e.t==='user'&&e.v==='two'),false);assert.deepEqual(seen[0].history,[]);assert.ok(seen[1].history.some((e:any)=>e.t==='user'&&e.v==='one'));
});
test('a rejected message never runs when a later message succeeds', async t => {
  const seen: string[] = [];
  const f = await fixture(t, () => ({
    async *turn(_history: unknown, message: string) { seen.push(message); },
    close() {},
  }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default' });
  const write = f.vault.write.bind(f.vault);
  f.vault.write = async () => { throw Error('test write failure'); };
  await assert.rejects(f.harness.send(id, 'rejected'), /test write failure/);
  assert.equal(f.harness.get(id).state, 'idle');
  assert.equal(f.harness.get(id).title, 'New harness session');
  f.vault.write = write;
  await f.harness.send(id, 'accepted');
  await idle(f.harness, id);
  assert.deepEqual(seen, ['accepted']);
  assert.deepEqual(f.harness.events(id).filter(e => e.t === 'user').map(e => e.v), ['accepted']);
});
test('a prompt answered as soon as it appears leaves the turn running', async t => {
  const resumed = barrier(), release = barrier();
  const f = await fixture(t, () => ({
    async *turn(_history: unknown, _message: string, ctx: HarnessContext) {
      await ctx.waitPermission({ id: 'quick', name: 'read_file', input: { path: 'x' }, reason: 'read' });
      resumed.resolve();
      await release.promise;
    },
    close() { release.resolve(); },
  }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default' });
  let answered: Promise<void> | undefined;
  f.harness.subscribe(id, event => {
    if (event.t === 'permission') answered = f.harness.permission(id, event.id, 'deny');
  });
  await f.harness.send(id, 'go');
  await resumed.promise;
  await answered;
  try {
    assert.equal(f.harness.get(id).state, 'running');
    assert.equal(f.harness.get(id).pendingPermissionId, undefined);
  } finally { release.resolve(); }
});
test('graceful shutdown records an interrupted outcome for the active turn', async t => {
  const started = barrier();
  const f = await fixture(t, () => ({
    async *turn(_history: unknown, _message: string, ctx: HarnessContext) {
      started.resolve();
      await new Promise<void>(resolve => ctx.signal.addEventListener('abort', () => resolve(), { once: true }));
    },
    close() {},
  }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default' });
  const { turnId } = await f.harness.send(id, 'go');
  await started.promise;
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  const outcome = recovered.events(id).find(event => event.t === 'done' && event.turnId === turnId);
  assert.equal(outcome?.t === 'done' ? outcome.outcome : undefined, 'interrupted');
});
test('shutdown waits for asynchronous child cleanup after prompt interrupt returns idle',async t=>{
  const started=barrier(),release=barrier();let closeCalls=0;
  const f=await fixture(t,()=>({async *turn(_h:any,_text:string,c:HarnessContext){started.resolve();await new Promise<void>(r=>c.signal.addEventListener('abort',()=>r(),{once:true}));},close(){closeCalls++;return release.promise;}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'go');await started.promise;await f.harness.interrupt(id);assert.equal(f.harness.get(id).state,'idle');
  let finished=false;const closing=f.harness.close().then(()=>finished=true);await new Promise(r=>setTimeout(r,20));const premature=finished;release.resolve();await closing;
  assert.equal(premature,false);assert.equal(closeCalls,1);
});
test('recovery skips syntactically valid malformed journal records',async t=>{
  const f=await fixture(t);const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'hello');await idle(f.harness,id);await f.harness.close();const before=f.harness.events(id);
  await appendFile(await f.vault.resolve(`System/Harness/${id}.jsonl`),'\n'+[null,{kind:'event',event:null},{kind:'config',config:null},{kind:'message',message:null},{kind:'event',event:{seq:999,t:'status',state:'fake',turnId:'bad'}},{kind:'message',message:{id:'bad',text:null,at:'bad'}}].map(r=>JSON.stringify(r)).join('\n')+'\n');
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());assert.deepEqual(recovered.events(id),before);assert.equal(recovered.get(id).state,'idle');
});

test('permission resolution is service-owned, persisted before release, and stale answers cannot save',async t=>{
 let saves=0,released=false;const f=await fixture(t,()=>({async *turn(_h:any,_t:string,c:HarnessContext){await c.waitPermission({id:'one',name:'bash',input:{command:'git status'},reason:'run'});released=true;yield {t:'permission_resolved',id:'forged',decision:'allow'};},close(){}}));
 const h=await createHarness({...f.deps,rememberPermission:async()=>{if(++saves===1)throw Error('save failed');}});t.after(()=>h.close());
 const {id}=await h.create({cwd:f.dir,backend:'Auto',mode:'default'});await h.send(id,'go');await until(()=>h.get(id).state==='waiting');
 await assert.rejects(()=>h.permission(id,'one','always'),/save failed/);assert.equal(released,false);assert.equal(h.get(id).pendingPermissionId,'one');assert.equal(h.events(id).some(e=>e.t==='permission_resolved'),false);
 const seen:any[]=[];h.subscribe(id,e=>{if(e.t==='permission_resolved')seen.push({event:e,released});});
 await Promise.allSettled([h.permission(id,'one','always'),h.permission(id,'one','always')]);await idle(h,id);assert.equal(saves,2);assert.equal(seen.length,1);assert.equal(seen[0].released,false);assert.equal(h.get(id).pendingPermissionId,undefined);
 assert.deepEqual(h.events(id).filter(e=>e.t==='permission_resolved').map(e=>e.id),['one']);assert.ok(h.events(id).some(e=>e.t==='error'&&/Invalid backend event/.test(e.message)));
 await assert.rejects(()=>h.update(id,{cwd:f.dir} as any),/immutable|config/i);
 const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());assert.deepEqual(recovered.events(id).filter(e=>e.t==='permission_resolved'),h.events(id).filter(e=>e.t==='permission_resolved'));
});

test('failed resolution journal persistence leaves the prompt and replay truly pending',async t=>{
 let released=false;const f=await fixture(t,()=>({async *turn(_h:any,_t:string,c:HarnessContext){await c.waitPermission({id:'durable',name:'bash',input:{command:'git status'},reason:'run'});released=true;},close(){}}));
 const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'go');await until(()=>f.harness.get(id).state==='waiting');
 const write=f.vault.write.bind(f.vault);let fail=true;f.vault.write=async(...args:any[])=>{if(fail)throw Error('disk failure');return write(...args as Parameters<typeof write>);};
 await assert.rejects(()=>f.harness.permission(id,'durable','allow'),/disk failure/);assert.equal(released,false);assert.equal(f.harness.get(id).pendingPermissionId,'durable');assert.equal(f.harness.events(id).some(e=>e.t==='permission_resolved'),false);
 fail=false;await f.harness.permission(id,'durable','deny');await idle(f.harness,id);assert.equal(f.harness.events(id).filter(e=>e.t==='permission_resolved').length,1);
});
test('a delayed answer cannot authorize a later reused permission id',async t=>{
 let second=false;const f=await fixture(t,()=>({async *turn(_h:any,_t:string,c:HarnessContext){await c.waitPermission({id:'reused',name:'bash',input:{command:'git status'},reason:'first'});await c.waitPermission({id:'reused',name:'bash',input:{command:'node dangerous.js'},reason:'second'});second=true;},close(){}}));
 const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'go');await until(()=>f.harness.get(id).state==='waiting');await f.harness.permission(id,'reused','allow');
 await until(()=>f.harness.events(id).some(e=>e.t==='error')||f.harness.events(id).filter(e=>e.t==='permission').length===2);
 await assert.rejects(()=>f.harness.permission(id,'reused','allow'),/not pending/);await idle(f.harness,id);assert.equal(second,false);assert.equal(f.harness.events(id).filter(e=>e.t==='permission').length,1);
 // Recovered history must retain the used-id exclusion across new turns.
 const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());await recovered.send(id,'retry');await idle(recovered,id);assert.equal(recovered.events(id).filter(e=>e.t==='permission').length,1);
});
test('restart closes the final legacy duplicate-id prompt in journal order',async t=>{
 const f=await fixture(t,()=>({async *turn(_h:any,_t:string,c:HarnessContext){await c.waitPermission({id:'legacy',name:'bash',input:{command:'git status'},reason:'run'});},close(){}}));
 const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'go');await until(()=>f.harness.get(id).state==='waiting');const events=f.harness.events(id),last=events.at(-1)!;
 await appendFile(await f.vault.resolve(`System/Harness/${id}.jsonl`),[{t:'permission_resolved',id:'legacy',decision:'allow'},{t:'permission',id:'legacy',name:'bash',input:{command:'node x'},reason:'second'}].map((e,i)=>JSON.stringify({kind:'event',event:{...e,turnId:last.turnId,seq:last.seq+i+1}})).join('\n')+'\n');
 const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());assert.deepEqual(recovered.events(id).filter(e=>e.t==='permission_resolved').map(e=>e.decision),['allow','deny']);await assert.rejects(()=>recovered.permission(id,'legacy','allow'),/not pending/);
});

test('windows take the full effort set, fast, ultra and thinking, and keep them across restart', async t => {
  const f = await fixture(t, () => ({ async *turn() { yield { t: 'text', v: 'r' }; }, close() {} }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'plan', effort: 'max', fast: true } as any);
  assert.equal(f.harness.get(id).effort, 'max'); assert.equal(f.harness.get(id).fast, true);
  await f.harness.send(id, 'x'); await idle(f.harness, id);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.equal(recovered.get(id).effort, 'max'); assert.equal(recovered.get(id).fast, true);
  await assert.rejects(recovered.create({ cwd: f.dir, backend: 'Local coder', mode: 'plan', effort: 'ultra' } as any), /invalid/i);
  await assert.rejects(recovered.create({ cwd: f.dir, backend: 'Local coder', mode: 'plan', fast: 'yes' } as any), /invalid/i);
  await assert.rejects(recovered.update(id, { thinking: 'no' } as any), /invalid/i);
});
test('ultra and thinking switch mid-turn', async t => {
  let release: () => void = () => {}; const gate = new Promise<void>(r => { release = r; });
  const f = await fixture(t, () => ({ async *turn() { await gate; yield { t: 'text', v: 'r' }; }, close() {} }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'plan' });
  await f.harness.send(id, 'x');
  const u = await f.harness.update(id, { ultra: true, thinking: false } as any);
  assert.equal((u as any).ultra, true); assert.equal((u as any).thinking, false);
  release(); await idle(f.harness, id);
});
test('a mid-turn patch mixing mode and fast waits like a mode change alone, and changes nothing', async t => {
  let release: () => void = () => {}; const gate = new Promise<void>(r => { release = r; });
  const f = await fixture(t, () => ({ async *turn() { await gate; yield { t: 'text', v: 'r' }; }, close() {} }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' });
  await f.harness.send(id, 'x');
  await assert.rejects(() => f.harness.update(id, { mode: 'acceptEdits', fast: true }), /wait|interrupt/i);
  assert.equal(f.harness.get(id).mode, 'default'); assert.equal((f.harness.get(id) as any).fast, undefined);
  release(); await idle(f.harness, id);
});

test('reasoning reaches live watchers only: never saved, numbered or replayed', async t => {
  const f = await fixture(t, () => ({ async *turn() { yield {t:'thinking',v:'Weighing it'}; yield {t:'text',v:'Answer'}; }, close() {} }));
  const {id} = await f.harness.create({cwd:f.dir,backend:'Codex',mode:'plan'});
  const live: any[] = []; const off = f.harness.subscribe(id, e => live.push(e));
  await f.harness.send(id,'go'); await idle(f.harness,id); off();
  const thought = live.find(e => e.t === 'thinking');
  assert.equal(thought?.v, 'Weighing it'); assert.equal(thought.live, true);
  assert.equal(thought.seq, live[live.indexOf(thought) - 1].seq);   // keeps the last seq: replays and the CLI skip it
  assert(!f.harness.events(id).some(e => (e as any).t === 'thinking'));
  assert(!(await readFile(await f.vault.resolve(`System/Harness/${id}.jsonl`),'utf8')).includes('Weighing'));
});

test('model comparisons start independent worktrees from one snapshot', { skip: process.platform !== 'darwin' }, async t => {
  const seen:string[]=[];
  const f=await fixture(t,()=>({async *turn(_history:unknown,text:string) {seen.push(text);},close(){}}));
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-compare-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'repo'); await mkdir(cwd);
  execFileSync('/usr/bin/git',['-C',cwd,'init','-q','-b','feature'],{env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'}});
  await writeGitHistory(cwd,'feature');
  await writeFile(join(cwd,'readme.txt'),'shared edit\n');
  const request={cwd,mode:'plan',firstMessage:'Compare this',worktree:{carryEdits:true,branchPrefix:'compare/'},models:[{backend:'Claude',model:'sonnet'},{backend:'Codex',model:'gpt-5'}]};
  await assert.rejects(f.harness.compareModels({...request,models:[request.models[0],request.models[0]]}),/duplicate/i);
  await assert.rejects(f.harness.compareModels({...request,models:[{backend:'Cursor'}]}),/invalid/i);
  assert.equal(f.harness.list().length,0);
  const {results,revision}=await f.harness.compareModels(request);
  assert.equal(results.length,2);
  const ids=results.map((r:any)=>r.id); assert.ok(ids.every(Boolean));
  const paths=ids.map((id:string)=>f.harness.get(id).cwd); assert.notEqual(paths[0],paths[1]);
  for(const path of paths) assert.equal(await readFile(join(path,'readme.txt'),'utf8'),'shared edit\n');
  await writeFile(join(paths[0],'readme.txt'),'independent\n');
  assert.equal(await readFile(join(paths[1],'readme.txt'),'utf8'),'shared edit\n');
  for(const id of ids) await idle(f.harness,id);
  assert.deepEqual(seen,['Compare this','Compare this']);
  assert.equal(execFileSync('/usr/bin/git',['-C',cwd,'branch','--show-current'],{encoding:'utf8'}).trim(),'feature');
  await writeFile(join(cwd,'readme.txt'),'changed starting edits\n');
  await assert.rejects(f.harness.compareModels({...request,revision,models:[request.models[1]]}),/starting checkout changed/i);
  assert.equal(f.harness.list().length,2);
});

test('comparison reports an individual session failure without losing successful starts', { skip: process.platform !== 'darwin' }, async t => {
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-compare-failure-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'repo'); await mkdir(cwd);
  execFileSync('/usr/bin/git',['-C',cwd,'init','-q','-b','feature'],{env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'}});
  await writeGitHistory(cwd,'feature');
  let worktrees=0;
  const {harness}=await fixture(t,()=>({async *turn(){},close(){}}),{canonicalizeDirs:async(path:string)=>{
    if(path.startsWith(join(root,'helios-compare-')) && ++worktrees===2) throw Error('simulated session failure');
    return [];
  }});
  const server=createServer((req,res)=>harnessHttp(harness,new URL(req.url!,'http://localhost').pathname,req,res));
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise<void>(resolve=>{ server.close(resolve); server.closeAllConnections(); }));
  const url=`http://127.0.0.1:${(server.address() as {port:number}).port}/api/harness/projects/compare-models`;
  const send=(data:unknown)=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const request={cwd,mode:'plan',firstMessage:'Run this',worktree:{},models:[{backend:'Claude'},{backend:'Codex'}]};
  assert.equal((await send({...request,models:[{backend:'Claude'},{backend:'Claude'}]})).status,400);
  const response=await send(request); assert.equal(response.status,200);
  const {results,revision}=await response.json() as any;
  assert.ok(results[0].id); assert.match(results[1].error,/Worktree created at .*simulated session failure/);
  assert.equal(harness.list().length,1);
  const retry=await send({...request,revision,models:[request.models[1]]});
  assert.equal(retry.status,200);
  const retried=(await retry.json() as any).results;
  assert.equal(retried.length,1);
  assert.ok(retried[0].id);
  assert.deepEqual(harness.list().map(session=>session.backend),['Claude','Codex']);
  for (const {id} of [...results.filter(row=>row.id),...retried]) await idle(harness,id);
});
