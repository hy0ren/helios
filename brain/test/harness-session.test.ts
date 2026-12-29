import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, appendFile, stat, symlink, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { harnessHttp } from '../src/harness/http.ts';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createHarness, type Backend, type Harness, type HarnessContext } from '../src/harness/session.ts';
import { createDispatcher } from '../src/harness/dispatch.ts';
import { bashTool } from '../src/harness/tools/bash.ts';
import { createGithubPullReview } from '../src/harness/pull-review.ts';
import { writeGitHistory } from '../../app/tests/fixtures/git-history.mjs';
import { projectActionReceipts } from '../../desktop/terminal/action-receipts.mjs';
async function fixture(t: any, backendFactory?: any, overrides:Partial<Parameters<typeof createHarness>[0]>={}) {
  const dir = await mkdtemp(join(tmpdir(), 'harness-'));
  const vault = new Vault(join(dir,'vault')); await vault.ensureLayout(); const index = new Index(':memory:');
  const deps = {vault,index,log:new EventLog(vault),dataDir:dir,backendFactory,...overrides};
  const harness = await createHarness(deps);
  t.after(async () => { await harness.close(); await rm(dir, {recursive:true,force:true}); });
  return {dir,vault,index,deps,harness};
}
async function idle(h: Harness,id: string) {
  if(h.get(id).state==='idle')return;
  await new Promise<void>((resolve,reject)=>{
    const stop=h.subscribe(id,event=>{
      if(event.t!=='status'||event.state!=='idle'||h.get(id).state!=='idle')return;
      stop();
      clearTimeout(timer);
      resolve();
    });
    const timer=setTimeout(()=>{
      stop();
      reject(Error('Project session did not become idle'));
    },12_000);
  });
}
test('uploaded bytes are scoped to the project and to the owner turn that selects them',{skip:process.platform!=='darwin'},async t=>{
  const checkout=await realpath(await mkdtemp(join(tmpdir(),'helios-upload-checkout-')));
  t.after(()=>rm(checkout,{recursive:true,force:true}));
  const bytes=Buffer.from([0,255,1,23]), name='試験.bin';
  let fileId='', observed:{ok:boolean;output:string}|undefined, laterHasUploads:unknown;
  const f=await fixture(t,()=>({async *turn(_history:unknown,text:string,ctx:HarnessContext){
    if(text.startsWith('Inspect')){
      assert.match(text,/\$HELIOS_UPLOADS/);
      observed=await ctx.runTool('bash',{command:`od -An -tx1 "$HELIOS_UPLOADS/${fileId}.bin"`}) as typeof observed;
    }else laterHasUploads=ctx.prepareProjectUploads;
    yield {t:'text',v:'Done'};
  },close(){}}),{runTool:createDispatcher({tools:[bashTool],permissions:{check:async()=> 'allow'}})});
  const {id}=await f.harness.create({cwd:checkout,backend:'Local coder',mode:'default'});
  const {id:other}=await f.harness.create({cwd:checkout,backend:'Local coder',mode:'default'});
  const server=createServer((req,res)=>void harnessHttp(f.harness,new URL(req.url!,'http://x').pathname,req,res)).listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve)); t.after(()=>server.close());
  const base=`http://127.0.0.1:${(server.address() as {port:number}).port}/api/harness/sessions/`;
  const endpoint=base+id+'/attachments';
  const upload=(file:string)=>fetch(endpoint,{method:'POST',headers:{'content-type':'application/octet-stream','x-attachment-name':encodeURIComponent(file)},body:bytes});
  assert.equal((await upload('.env')).status,400);
  const response=await upload(name);
  assert.equal(response.status,201);
  const stored=await response.json();
  fileId=stored.id;
  assert.deepEqual(stored,{id:fileId,name,size:bytes.length});
  assert.deepEqual(await (await fetch(endpoint)).json(),[stored]);
  assert.equal((await fetch(base+other+'/attachments/'+fileId)).status,404);
  assert.deepEqual(Buffer.from(await (await fetch(endpoint+'/'+fileId)).arrayBuffer()),bytes);
  await assert.rejects(f.harness.send(other,'Inspect\n@upload:'+fileId),/unavailable/);
  await f.harness.send(id,'Inspect\n@upload:'+fileId);
  await idle(f.harness,id);
  assert.equal(observed?.ok,true,observed?.output);
  assert.deepEqual(observed.output.trim().split(/\s+/),['00','ff','01','17']);
  await f.harness.send(id,'Next question');
  await idle(f.harness,id);
  assert.equal(laterHasUploads,undefined);
  assert.equal((await fetch(endpoint+'/'+fileId+'/remove',{method:'POST'})).status,200);
  assert.deepEqual(await (await fetch(endpoint)).json(),[]);
});
test('pull suggestions search the checkout repository and resolve older exact numbers',async t=>{
  const calls: URL[]=[];
  const sha='a'.repeat(40), repository='fixture/repository';
  const githubPull=createGithubPullReview({fetch:async value=>{
    const url=new URL(String(value)); calls.push(url);
    const row={number:12,title:'Improve the editor',state:'open',base:{repo:{full_name:repository}}};
    if(url.pathname==='/search/issues')return Response.json({items:[
      {...row,pull_request:{},repository_url:'https://api.github.com/repos/'+repository},
      {...row,number:99,pull_request:{},repository_url:'https://api.github.com/repos/outside/project'},
    ]});
    if(url.pathname==='/repos/'+repository+'/pulls/143')return Response.json({
      ...row,number:143,title:'Older pull request',state:'closed',merged:true,base:{...row.base,sha},head:{sha},
    });
    assert.equal(url.pathname,'/repos/'+repository+'/pulls');
    return Response.json([row]);
  }});
  const f=await fixture(t,undefined,{githubPull}), checkout=await mkdtemp(join(tmpdir(),'helios-pull-suggestions-'));
  t.after(()=>rm(checkout,{recursive:true,force:true}));
  execFileSync('git',['init','-q'],{cwd:checkout});
  execFileSync('git',['remote','add','origin','https://github.com/'+repository],{cwd:checkout});
  const {id}=await f.harness.create({cwd:checkout,backend:'Local coder',mode:'plan'});
  assert.deepEqual((await f.harness.githubPullSuggestions(id,'editor')).items.map(item=>item.number),[12]);
  assert.match(calls[0].searchParams.get('q')!,/^repo:fixture\/repository is:pr "editor"$/);
  const older=(await f.harness.githubPullSuggestions(id,'143')).items;
  assert.deepEqual(older,[{number:143,title:'Older pull request',state:'Merged',url:'https://github.com/fixture/repository/pull/143'}]);
  assert.equal(f.harness.get(id).pullRequests,undefined);
});
test('a failing log never hides a GitHub error, and stops an action whose approval it could not record',{skip:process.platform!=='darwin'},async t=>{
  let blocked='action';
  const sent:string[]=[], revision='a'.repeat(40)+'.'+'b'.repeat(40), link='https://github.com/fixture/repository/pull/1';
  const refuse=(name:string)=>async(...args:any[])=>{
    await args.findLast(arg=>typeof arg==='function')('file.ts');
    sent.push(name);
    throw Error('GitHub refused the '+name);
  };
  const githubPull=Object.assign(async()=>({}),{submit:refuse('review'),reply:refuse('reply'),requestReviewers:refuse('request')}) as unknown as NonNullable<Parameters<typeof createHarness>[0]['githubPull']>;
  const f=await fixture(t,undefined,{githubPull}), checkout=await realpath(await mkdtemp(join(tmpdir(),'helios-log-failure-')));
  t.after(()=>rm(checkout,{recursive:true,force:true}));
  execFileSync('git',['init','-q'],{cwd:checkout});
  execFileSync('git',['remote','add','origin','https://github.com/fixture/repository'],{cwd:checkout});
  const {id}=await f.harness.create({cwd:checkout,backend:'Local coder',mode:'plan'});
  const append=f.deps.log.append.bind(f.deps.log);
  f.deps.log.append=async event=>{ if(event.type===blocked)throw Error('Log is full'); return append(event); };
  const attempts=(body:string)=>[
    ()=>f.harness.submitPullSubmission(id,{link,revision,event:'COMMENT',body,notes:[]},'desktop'),
    ()=>f.harness.submitReviewReply(id,{link,revision,comment:1,body},'desktop'),
    ()=>f.harness.submitReviewerRequest(id,{link,revision,reviewers:[body],teams:[]},'desktop'),
  ];
  for(const attempt of attempts('first'))await assert.rejects(attempt,/GitHub refused/);
  assert.deepEqual(sent.splice(0),['review','reply','request']);
  blocked='approval';
  for(const attempt of attempts('second'))await assert.rejects(attempt,/Log is full/);
  assert.deepEqual(sent,[]);
});
test('Git review selects only a saved additional directory', {skip:process.platform!=='darwin'}, async t => {
  const f=await fixture(t), root=await realpath(await mkdtemp(join(tmpdir(),'helios-git-select-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const primary=join(root,'primary'), extra=join(root,'extra'), other=join(root,'other');
  for(const [path,branch] of [[primary,'primary'],[extra,'extra'],[other,'other']]){
    await mkdir(path); execFileSync('/usr/bin/git',['-C',path,'init','-q','-b',branch]);
  }
  await writeFile(join(extra,'new.txt'),'additional repository\n');
  const {id}=await f.harness.create({cwd:primary,dirs:[extra],backend:'Local coder',mode:'plan'});
  const server=createServer((req,res)=>void harnessHttp(f.harness,new URL(req.url!,'http://x').pathname,req,res)).listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve)); t.after(()=>server.close());
  const url=`http://127.0.0.1:${(server.address() as {port:number}).port}/api/harness/sessions/${id}/git`;
  const get=(params:Record<string,string>)=>fetch(url+'?'+new URLSearchParams(params));
  assert.equal((await (await get({})).json()).branch,'primary');
  assert.equal((await (await get({repository:extra})).json()).branch,'extra');
  assert.match((await (await get({repository:extra,path:'new.txt',kind:'untracked'})).json()).patch,/additional repository/);
  const write=await fetch(url+'/index?'+new URLSearchParams({repository:extra}),{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:'new.txt',action:'stage'})
  });
  assert.equal(write.status,400);
  assert.match((await write.json()).error,/read-only/);
  for(const repository of [other,extra+'/../other','relative',f.vault.root]) assert.equal((await get({repository})).status,400);
  assert.equal((await fetch(url+'?repository='+encodeURIComponent(extra)+'&repository='+encodeURIComponent(extra))).status,400);
  const protectedDir=dirname(await realpath(f.dir));
  const protectedSession=await f.harness.create({cwd:primary,dirs:[protectedDir],backend:'Local coder',mode:'plan'});
  await assert.rejects(f.harness.gitChanges(protectedSession.id,undefined,protectedDir),/protected/i);
  await rm(extra,{recursive:true}); await symlink(other,extra);
  assert.equal((await get({repository:extra})).status,400);
});
test('rewinding a prompt keeps the session and journals a recoverable cut across restart', async t => {
  const histories: string[][] = [];
  const f = await fixture(t, () => ({
    async *turn(_events: unknown, text: string, ctx: HarnessContext) {
      histories.push(ctx.history.map(message => message.text));
      yield {t:'text',v:'Reply to '+text};
    },
    close() {},
  }));
  const {id} = await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'plan'});
  const {turnId:kept} = await f.harness.send(id,'Keep the first prompt');
  await idle(f.harness,id);
  const {turnId:edited} = await f.harness.send(id,'Original second prompt',undefined,true);
  await idle(f.harness,id);
  const {turnId:later} = await f.harness.send(id,'Later prompt');
  await idle(f.harness,id);
  const before = f.harness.events(id);
  await assert.rejects(f.harness.rewind(id,edited,before.length-1),/conversation changed/i);
  const draft = await f.harness.rewind(id,edited,before.length);
  assert.deepEqual(draft,{text:'Original second prompt',localOnly:true});
  const events = f.harness.events(id);
  assert.deepEqual(events.slice(0,-1),before);
  assert.deepEqual(events.at(-1),{t:'rewind',turnId:edited,removed:[edited,later],seq:before.length+1});
  assert.equal(f.harness.get(id).sensitivity,'local');
  await assert.rejects(f.harness.fork(id,edited), /completed turn/i);
  assert.ok(await f.harness.fork(id,kept));
  await f.harness.close();
  const restored = await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>restored.close());
  assert.deepEqual(restored.events(id),events);
  await restored.send(id,'Revised second prompt');
  await idle(restored,id);
  assert.deepEqual(histories.at(-1),['Keep the first prompt','Reply to Keep the first prompt']);
  assert.deepEqual(await restored.rewindHistory(id),[{revision:events.length,prompt:'Original second prompt',count:2}]);
  const active = restored.events(id);
  const {id:archive} = await restored.recoverRewind(id,events.length);
  assert.notEqual(archive,id);
  assert.equal(restored.get(archive).sensitivity,'local');
  assert.deepEqual(restored.events(archive).flatMap(event=>event.t==='user'?[event.v]:[]),[
    'Keep the first prompt','Original second prompt','Later prompt',
  ]);
  assert.ok(restored.events(archive).some(event=>event.t==='text'&&event.v==='Reply to Later prompt'));
  assert.deepEqual(restored.events(id),active);
  await restored.rewind(id,kept,active.length);
  const [latest,original] = await restored.rewindHistory(id);
  assert.equal(original.revision,events.length);
  assert.equal(latest.count,2);
  await restored.close();
  const reopened = await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>reopened.close());
  const {id:secondArchive} = await reopened.recoverRewind(id,latest.revision);
  assert.deepEqual(reopened.events(secondArchive).flatMap(event=>event.t==='user'?[event.v]:[]),[
    'Keep the first prompt','Revised second prompt',
  ]);
  assert.deepEqual(reopened.events(archive).flatMap(event=>event.t==='user'?[event.v]:[]),[
    'Keep the first prompt','Original second prompt','Later prompt',
  ]);
});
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
  const seen: (string[]|undefined)[] = [];
  const f = await fixture(t, () => ({ async *turn(_history:unknown, _text:string, ctx:HarnessContext) {
    seen.push(ctx.images);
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
  assert.deepEqual(seen,[[jpeg],undefined]);
  const log = await readFile(await f.vault.resolve(`System/Harness/${id}.jsonl`),'utf8');
  assert(!log.includes(jpeg));
  assert(f.harness.events(id).some(e=>e.t==='user' && e.turnId===turnId && e.screenshot===true));
});
test('fresh agent sessions separate queued turns and preserve the journal across restart', async t => {
  const first = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const seen: {text:string;history:string[];lookup:string[];previous?:string;revision?:number}[] = [];
  const f = await fixture(t, () => ({async *turn(events, text, ctx) {
    const history = ctx.history.map(row=>row.text);
    const lookup = (await ctx.readProjectHistory?.())?.messages.map(row=>row.text) ?? [];
    assert.ok(events.filter(e=>e.t==='user').every(e=>history.includes(e.v)));
    seen.push({text,history,lookup,previous:ctx.previousTurnId,revision:ctx.historyRevision});
    if(text==='first prompt'){first.resolve();await release.promise;}
    yield {t:'text',v:'reply to '+text};
  },close(){}}));
  const {id} = await f.harness.create({cwd:f.dir,backend:'Codex',mode:'plan'});
  await f.harness.send(id,'first prompt');
  await first.promise;
  try {
    const old = await f.harness.send(id,'older queued prompt');
    await f.harness.resetContext(id);
    const fresh = await f.harness.send(id,'fresh prompt');
    assert.equal(await f.harness.moveQueued(id,fresh.turnId,old.turnId),false);
  } finally {release.resolve();}
  await idle(f.harness,id);
  assert.deepEqual(seen.map(row=>row.text),['first prompt','older queued prompt','fresh prompt']);
  assert.ok(seen[1].history.includes('first prompt'));
  assert.equal(seen[1].revision,undefined);
  assert.deepEqual(seen[2].history,[]);
  assert.deepEqual(seen[2].lookup,[]);
  assert.equal(seen[2].previous,undefined);
  const reset = f.harness.events(id).find(e=>e.t==='context_reset');
  assert.equal(seen[2].revision,reset?.seq);
  await f.harness.close();
  const recovered = await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>recovered.close());
  assert.deepEqual(recovered.events(id).filter(e=>e.t==='context_reset'),[reset]);
  assert.equal(recovered.events(id).filter(e=>e.t==='user').length,3);
  await recovered.send(id,'continue');
  await idle(recovered,id);
  assert.deepEqual(seen[3].history,['fresh prompt','reply to fresh prompt']);
  assert.deepEqual(seen[3].history,seen[3].lookup);
  const beforeRewind = recovered.events(id);
  await recovered.rewind(id,beforeRewind.find(e=>e.t==='user')!.turnId,beforeRewind.length);
  const archive = await recovered.recoverRewind(id,beforeRewind.length+1);
  assert.equal(recovered.events(archive.id).filter(e=>e.t==='context_reset').length,1);
  await recovered.send(archive.id,'continue old copy');
  await idle(recovered,archive.id);
  assert.deepEqual(seen.at(-1)?.history,['fresh prompt','reply to fresh prompt','continue','reply to continue']);
  await recovered.resetContext(archive.id);
  await recovered.resetContext(archive.id);
  assert.equal(recovered.events(archive.id).filter(e=>e.t==='context_reset').length,2);
  const side = await recovered.sideChat(archive.id,'side after reset');
  await idle(recovered,side.id);
  assert.deepEqual(seen.at(-1)?.history,[]);
});
test('linked project history reads only owner-selected chats at the current privacy level', async t => {
  let refId = '', otherId = '';
  const seen: {capable:boolean;linked?:string[];refused:string[]}[] = [];
  const f = await fixture(t, () => ({async *turn(_events, text, ctx) {
    if (text.startsWith('lookup')) {
      const refused: string[] = [];
      let linked: string[] | undefined;
      for (const id of [refId, otherId]) {
        try { linked = (await ctx.readLinkedProjectHistory?.(id))?.messages.map(item=>item.text) ?? linked; }
        catch { refused.push(id); }
      }
      seen.push({capable:!!ctx.readLinkedProjectHistory,linked,refused});
    }
    yield {t:'text',v:'reply to '+text};
  },close(){}}));
  const config = {cwd:f.dir,backend:'Codex',mode:'plan'} as const;
  const source = await f.harness.create(config), other = await f.harness.create(config), destination = await f.harness.create(config);
  refId=source.id; otherId=other.id;
  await f.harness.send(refId,'older source text');
  await idle(f.harness,refId);
  await f.harness.resetContext(refId);
  await f.harness.send(refId,'current source text');
  await idle(f.harness,refId);
  await assert.rejects(f.harness.send(destination.id,'lookup without a token',undefined,false,[refId]),/reference/i);
  const {turnId: attached} = await f.harness.send(destination.id,'lookup @chat:'+refId,undefined,false,[refId]);
  await idle(f.harness,destination.id);
  assert.deepEqual(seen[0],{capable:true,linked:['current source text','reply to current source text'],refused:[otherId]});
  const {turnId: plain} = await f.harness.send(destination.id,'lookup @chat:'+refId);
  await idle(f.harness,destination.id);
  assert.deepEqual(seen[1],{capable:false,linked:undefined,refused:[]});
  const note = (await f.vault.list('Chats')).find(row=>row.fm.id===refId)!;
  await f.vault.write(note.path,{...note.fm,sensitivity:'local'},note.body);
  await f.harness.send(destination.id,'lookup @chat:'+refId,undefined,false,[refId]);
  await idle(f.harness,destination.id);
  assert.deepEqual(seen[2],{capable:true,linked:undefined,refused:[refId,otherId]});
  function eventRefs(h: Harness, turnId: string) {
    const event = h.events(destination.id).find(event=>event.t==='user'&&event.turnId===turnId);
    return event?.t==='user' ? event.chatReferences : undefined;
  }
  assert.deepEqual(eventRefs(f.harness,attached),[refId]);
  assert.equal(eventRefs(f.harness,plain),undefined);
  await f.harness.close();
  const journal = await f.vault.resolve(`System/Harness/${destination.id}.jsonl`);
  const records = (await readFile(journal,'utf8')).trimEnd().split('\n').map(line=>JSON.parse(line));
  for (const record of records) {
    if (record.event?.t!=='user') continue;
    if (record.event.turnId===attached) delete record.event.chatReferences;
    if (record.event.turnId===plain) record.event.chatReferences=[refId];
  }
  await writeFile(journal,records.map(record=>JSON.stringify(record)).join('\n')+'\n');
  const recovered = await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>recovered.close());
  assert.deepEqual(eventRefs(recovered,attached),[refId]);
  assert.equal(eventRefs(recovered,plain),undefined);
});
test('a project turn sends ordered screenshots together without persisting their bytes', async t => {
  const images = [1,2].map(n => Buffer.from([0xff,0xd8,0xff,0xe0,0,n,0xff,0xd9]).toString('base64'));
  const seen: unknown[] = [];
  const f = await fixture(t, () => ({ async *turn(_history:unknown, _text:string, ctx:HarnessContext) {
    seen.push(ctx.images);
    yield {t:'text',v:'reply'};
  }, close() {} }));
  const {id} = await f.harness.create({cwd:f.dir,backend:'Codex',mode:'plan'});
  await assert.rejects(f.harness.send(id,'inspect',[]), /JPEG/);
  await assert.rejects(f.harness.send(id,'inspect',[...images,...images,images[0]]), /JPEG/);
  await assert.rejects(f.harness.send(id,'inspect',[images[0],'invalid image']), /JPEG/);
  const {turnId} = await f.harness.send(id,'compare both screenshots',images);
  await idle(f.harness,id);
  await f.harness.send(id,'continue');
  await idle(f.harness,id);
  assert.deepEqual(seen,[images,undefined]);
  const log = await readFile(await f.vault.resolve(`System/Harness/${id}.jsonl`),'utf8');
  assert.ok(images.every(image => !log.includes(image)));
  await f.harness.close();
  const recovered = await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>recovered.close());
  const event = recovered.events(id).find(e=>e.t==='user' && e.turnId===turnId);
  assert.ok(event?.t==='user' && event.screenshot && event.imageCount===2);
  await f.vault.write('System/Sensitivity.md', {
    id:'sensitivity',type:'settings',sensitivity:'local',source:{kind:'user',ref:'fixture'},folders:{Chats:'local'},
  }, '');
  await assert.rejects(recovered.send(id,'compare both screenshots',images), /cloud-level/);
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
test('project repository lists persist and do not add folders to sessions implicitly', {skip:process.platform!=='darwin'}, async t => {
  const f=await fixture(t), root=await realpath(await mkdtemp(join(tmpdir(),'helios-project-repositories-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'main'), repository=join(root,'repo'), plain=join(root,'plain'), moved=join(root,'moved');
  for(const path of [cwd,repository,plain])await mkdir(path);
  execFileSync('/usr/bin/git',['-C',repository,'init','-q']);
  await symlink(repository,moved);
  const input={cwd,backend:'Local coder',mode:'plan'} as const;
  const {id}=await f.harness.create(input);
  await f.harness.organizeProject(cwd,{repositories:[cwd,repository,repository]});
  await f.harness.organizeProject(cwd,{pinned:true});
  const saved=[{folder:cwd,pinned:true,archived:false,repositories:[repository]}];
  for(const candidate of [plain,moved,await realpath(f.dir)]){
    await assert.rejects(f.harness.organizeProject(cwd,{repositories:[candidate]}));
    assert.deepEqual(await f.harness.projectOrganization(),saved);
  }
  assert.deepEqual(f.harness.get(id).dirs,[]);
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>recovered.close());
  assert.deepEqual(await recovered.projectOrganization(),saved);
  const second=await recovered.create(input);
  assert.deepEqual(recovered.get(second.id).dirs,[]);
  await recovered.organizeProject(cwd,{repositories:[]});
  assert.deepEqual(await recovered.projectOrganization(),[{folder:cwd,pinned:true,archived:false}]);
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
test('linked worktree settlements keep a stable identity until the chat settles again', {skip:process.platform!=='darwin'}, async t => {
  let now=Date.now();
  const f=await fixture(t,()=>({async *turn(){yield {t:'text',v:'reply'};},close(){}}),{now:()=>now});
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-settle-worktree-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'project');
  await mkdir(cwd);
  execFileSync('/usr/bin/git',['-C',cwd,'init','-q','-b','feature']);
  await writeGitHistory(cwd,'feature');
  const config={cwd,backend:'Local coder',mode:'plan'} as const;
  const {id}=await f.harness.create({...config,worktree:{name:'settlement-fixture',start:'HEAD'}});
  const {id:primary}=await f.harness.create(config);
  await f.harness.organizeSession(primary,{settled:true});
  assert.equal((await f.harness.projectFolder(primary)).settlement,undefined);
  await f.harness.organizeSession(id,{settled:true});
  const first=(await f.harness.projectFolder(id)).settlement;
  assert.ok(first?.id);
  assert.equal(first.at,now);
  await f.harness.organizeSession(id,{settled:true});
  assert.deepEqual((await f.harness.projectFolder(id)).settlement,first);
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>recovered.close());
  assert.deepEqual((await recovered.projectFolder(id)).settlement,first);
  await recovered.send(id,'Reopen the worktree chat');
  await idle(recovered,id);
  assert.equal((await recovered.projectFolder(id)).settlement,undefined);
  await recovered.close();
  now+=7*24*60*60*1000;
  const automatic=await createHarness({...f.deps,index:new Index(':memory:')});
  t.after(()=>automatic.close());
  const next=(await automatic.projectFolder(id)).settlement;
  assert.ok(next?.id);
  assert.notEqual(next.id,first.id);
  assert.equal(next.at,now);
  await automatic.organizeSession(id,{archived:true});
  assert.equal((await automatic.projectFolder(id)).settlement,undefined);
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
test('project alerts cover live permission waits and turn outcomes without exposing session details', async t => {
  const f = await fixture(t, () => ({
    async *turn(_history: unknown, text: string, ctx: HarnessContext) {
      if (text.startsWith('ask')) {
        await ctx.waitPermission({ id: text, name: 'fixture', input: { path: 'private-tool-input' }, reason: 'private-approval-reason' });
      }
      if (text === 'private-failing-prompt') throw Error('private-backend-error');
      yield { t: 'text', v: 'private-response' };
    },
    close() {},
  }));
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'default' });
  const alerts = async () => (await f.deps.log.all()).filter(event => event.type === 'notify');
  await f.harness.send(id, 'ask-to-run', undefined, true);
  await until(() => f.harness.get(id).state === 'waiting');
  await f.harness.permission(id, 'ask-to-run', 'allow');
  await idle(f.harness, id);
  await f.harness.send(id, 'private-failing-prompt');
  await idle(f.harness, id);
  await f.harness.send(id, 'ask-before-cancel');
  await until(() => f.harness.get(id).state === 'waiting');
  await f.harness.send(id, 'private-queued-prompt');
  await f.harness.interrupt(id);
  const beforeRestart = await alerts();
  assert.deepEqual(beforeRestart.map(({ tone, title, detail, link }) => ({ tone, title, detail, link })), [
    { tone: 'need', title: 'Project turn needs approval', detail: 'Open Helios to review the request.', link: ['chats', id] },
    { tone: 'done', title: 'Project turn finished', detail: undefined, link: ['chats', id] },
    { tone: 'warn', title: 'Project turn failed', detail: 'Open Helios to see what happened.', link: ['chats', id] },
    { tone: 'need', title: 'Project turn needs approval', detail: 'Open Helios to review the request.', link: ['chats', id] },
  ]);
  assert.doesNotMatch(JSON.stringify(beforeRestart), /private-|ask-to-run|ask-before-cancel/);
  assert.equal(f.harness.get(id).sensitivity, 'local');
  await f.harness.close();
  const reopened = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => reopened.close());
  assert.deepEqual(await alerts(), beforeRestart, 'restoring retained events does not send new alerts');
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
  const {worktreeCreatedAt} = f.harness.get(id);
  assert.ok(Number.isSafeInteger(worktreeCreatedAt));
  assert.equal((await f.harness.projectFolder(id)).worktreeCreatedAt, worktreeCreatedAt);
  await assert.rejects(f.harness.create({cwd:path,backend:'Local coder',mode:'plan',worktreeCreatedAt} as any),/invalid harness config/i);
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
  assert.equal((await recovered.projectFolder(id)).worktreeCreatedAt, worktreeCreatedAt);
  const {id:reused} = await recovered.create({cwd:path,backend:'Local coder',mode:'plan'});
  assert.equal((await recovered.projectFolder(reused)).worktreeCreatedAt,undefined);
  await recovered.organizeSession(id,{archived:true});
  assert.equal((await recovered.projectFolder(id)).worktreeCreatedAt,undefined);
  await recovered.organizeSession(id,{archived:false});
  await writeFile(join(path, 'readme.txt'), 'pending edit\n');
  const { turnId } = await recovered.send(id, 'continue the review'); await idle(recovered, id);
  const { id: fork } = await recovered.fork(id, turnId, { worktree: { name:'handoff', branch:'helios/handoff', carryEdits:true } });
  const handoff = join(root, 'handoff');
  assert.equal(recovered.get(fork).cwd, handoff);
  assert.ok(Number.isSafeInteger((await recovered.projectFolder(fork)).worktreeCreatedAt));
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
test('a working project chat blocks branch switches in its shared checkout', {skip:process.platform!=='darwin'}, async t => {
  const hold=Promise.withResolvers<void>(), entered=Promise.withResolvers<void>();
  const f=await fixture(t,()=>({
    async *turn() {
      entered.resolve();
      await hold.promise;
      yield {t:'text',v:'Finished'};
    },
    close() {},
  }));
  const cwd=await realpath(await mkdtemp(join(tmpdir(),'helios-shared-switch-')));
  t.after(()=>rm(cwd,{recursive:true,force:true}));
  const git=(...args:string[])=>execFileSync('/usr/bin/git',['-C',cwd,...args]);
  git('init','-q','-b','feature');
  const history=await writeGitHistory(cwd,'feature');
  git('read-tree','--reset','-u',history.head);
  git('branch','target',history.base);
  const config={cwd,backend:'Local coder',mode:'plan'} as const;
  const {id}=await f.harness.create(config), {id:peer}=await f.harness.create(config);
  const ref='refs/heads/target';
  const preview=await f.harness.previewBranchSwitch(id,ref);
  try {
    await f.harness.send(peer,'Keep the checkout busy');
    await entered.promise;
    await assert.rejects(f.harness.previewBranchSwitch(id,ref),/finish before switching branches/i);
    await assert.rejects(f.harness.switchBranch(id,ref,preview.revision,'desktop'),/finish before switching branches/i);
    assert.equal(git('branch','--show-current').toString().trim(),'feature');
  } finally {
    hold.resolve();
  }
  await idle(f.harness,peer);
  assert.deepEqual(await f.harness.switchBranch(id,ref,preview.revision,'desktop'),{branch:'target',head:history.base});
});
test('an isolated project saves the exact worktree state from before a turn', {skip:process.platform!=='darwin'}, async t => {
  const f=await fixture(t,config=>({
    async *turn() {
      await writeFile(join(config.cwd,'readme.txt'),'Agent change\n');
      yield {t:'text',v:'Edited'};
    },
    close() {},
  }));
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-rewind-worktree-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'checkpoint-source');
  await mkdir(cwd);
  execFileSync('/usr/bin/git',['-C',cwd,'init','-q','-b','feature']);
  await writeGitHistory(cwd,'feature');
  const {id}=await f.harness.create({
    cwd,backend:'Local coder',mode:'default',worktree:{name:'rewind-fixture',start:'HEAD'},
  });
  const checkout=f.harness.get(id).cwd;
  await f.harness.setAutomaticCheckpoints(id,true);
  await writeFile(join(checkout,'readme.txt'),'Manual change just before sending\n');
  const {turnId}=await f.harness.send(id,'Edit the fixture');
  await idle(f.harness,id);
  const checkpoints=await f.harness.listCheckpoints(id);
  assert.equal(checkpoints.length,2);
  const before=checkpoints.find(checkpoint=>checkpoint.before===checkout)!;
  assert.equal(before.turnId,turnId);
  const sequence=f.harness.events(id).length;
  const {id:other}=await f.harness.create({cwd:checkout,backend:'Local coder',mode:'plan'});
  await assert.rejects(f.harness.previewRewindRestore(id,turnId,sequence),/another project session/i);
  const otherNote=(await f.vault.list('Chats')).find(note=>note.fm.id===other)!;
  await f.harness.trashChat(otherNote.path,'Other project chat');
  const result=await f.harness.previewRewindRestore(id,turnId,sequence);
  assert.deepEqual(result.paths,['readme.txt']);
  assert.equal(result.checkpoint,before.id);
  await writeFile(join(checkout,'readme.txt'),'An edit made after the preview\n');
  await assert.rejects(f.harness.rewindWithRestore(id,turnId,sequence,result.revision,'desktop'),/checkout changed/i);
  assert.equal(f.harness.events(id).length,sequence);
  const current=await f.harness.previewRewindRestore(id,turnId,sequence);
  const restored=await f.harness.rewindWithRestore(id,turnId,sequence,current.revision,'desktop');
  assert.equal(await readFile(join(checkout,'readme.txt'),'utf8'),'Manual change just before sending\n');
  assert.equal(f.harness.events(id).at(-1)?.t,'rewind');
  const recovery=await f.harness.previewCheckpointRestore(id,restored.recovery!.id);
  await f.harness.restoreCheckpoint(id,restored.recovery!.id,recovery.revision,'desktop');
  assert.equal(await readFile(join(checkout,'readme.txt'),'utf8'),'An edit made after the preview\n');
});
test('forking a grouped checkpoint restores saved edits in a new sibling workspace', {skip:process.platform!=='darwin'}, async t=>{
  const f=await fixture(t,()=>({async *turn(){yield {t:'text',v:'Saved response'};},close(){}}));
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-group-fork-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'main'), companion=join(root,'companion');
  const git=(path:string,...args:string[])=>execFileSync('/usr/bin/git',['-C',path,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8'
  }).trim();
  for(const path of [cwd,companion]){await mkdir(path);git(path,'init','-q','-b','main');await writeGitHistory(path,'main');}
  const {id}=await f.harness.create({cwd,backend:'Local coder',mode:'plan',worktree:{name:'original-group',repositories:[companion]}});
  const source=f.harness.get(id), mainFile=join(source.cwd,'readme.txt'), extraFile=join(source.dirs[0],'notes.txt');
  const {turnId}=await f.harness.send(id,'Keep this conversation');
  await idle(f.harness,id);
  await writeFile(mainFile,'Staged edit\n'); git(source.cwd,'add','--','readme.txt');
  await writeFile(mainFile,'Unstaged edit\n');
  await writeFile(extraFile,'Untracked companion file\n');
  const checkpoint=await f.harness.saveCheckpoint(id,'Across both repositories');
  await writeFile(mainFile,'Newer source edits\n');
  await writeFile(extraFile,'Newer companion edits\n');
  const fork=await f.harness.fork(id,turnId,{worktree:{name:'resumed-group',checkpoint:checkpoint.id,branch:'continued'}});
  const next=f.harness.get(fork.id), dest=join(root,'resumed-group');
  assert.equal(next.worktreeGroup,true);
  assert.equal(dirname(next.cwd),dest);
  assert.equal(dirname(next.dirs[0]),dest);
  assert.equal(git(next.cwd,'branch','--show-current'),'continued');
  assert.equal(git(next.dirs[0],'branch','--show-current'),'continued');
  assert.equal(git(next.cwd,'show',':readme.txt'),'Staged edit');
  assert.equal(await readFile(join(next.cwd,'readme.txt'),'utf8'),'Unstaged edit\n');
  assert.equal(await readFile(join(next.dirs[0],'notes.txt'),'utf8'),'Untracked companion file\n');
  assert.equal(await readFile(mainFile,'utf8'),'Newer source edits\n');
  assert.equal(await readFile(extraFile,'utf8'),'Newer companion edits\n');
  assert.ok(f.harness.events(fork.id).some(event=>event.t==='text'&&event.v==='Saved response'));
});
test('rewind restores every coordinated checkout and saves recovery for both', {skip:process.platform!=='darwin'}, async t=>{
  const f=await fixture(t,config=>({async *turn(){
    for(const path of [config.cwd,...config.dirs])await writeFile(join(path,'readme.txt'),'Agent edits\n');
    yield {t:'text',v:'Edited each repository'};
  },close(){}}));
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-group-rewind-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'main'), companion=join(root,'companion');
  for(const path of [cwd,companion]){
    await mkdir(path);
    execFileSync('/usr/bin/git',['-C',path,'init','-q','-b','main']);
    await writeGitHistory(path,'main');
  }
  const {id}=await f.harness.create({cwd,backend:'Local coder',mode:'plan',worktree:{name:'together',repositories:[companion]}});
  const [mainFile,companionFile]=[f.harness.get(id).cwd,...f.harness.get(id).dirs].map(path=>join(path,'readme.txt'));
  await writeFile(mainFile,'Main before\n');
  await writeFile(companionFile,'Companion before\n');
  await f.harness.setAutomaticCheckpoints(id,true);
  const {turnId}=await f.harness.send(id,'Edit both repositories');
  await idle(f.harness,id);
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());
  assert.equal(recovered.get(id).worktreeGroup,true);
  const sequence=recovered.events(id).length;
  const preview=await recovered.previewRewindRestore(id,turnId,sequence);
  assert.deepEqual(preview.repositories?.map(repo=>repo.paths),[['readme.txt'],['readme.txt']]);
  await writeFile(companionFile,'Changed after approval preview\n');
  await assert.rejects(recovered.rewindWithRestore(id,turnId,sequence,preview.revision,'desktop'),/checkout changed/i);
  assert.equal(await readFile(mainFile,'utf8'),'Agent edits\n');
  assert.equal(recovered.events(id).length,sequence);
  const fresh=await recovered.previewRewindRestore(id,turnId,sequence);
  const result=await recovered.rewindWithRestore(id,turnId,sequence,fresh.revision,'desktop');
  assert.equal(result.recovery?.repositories,2);
  assert.equal(await readFile(mainFile,'utf8'),'Main before\n');
  assert.equal(await readFile(companionFile,'utf8'),'Companion before\n');
  assert.equal(recovered.events(id).at(-1)?.t,'rewind');
  const restore=await recovered.previewCheckpointRestore(id,result.recovery!.id);
  await recovered.restoreCheckpoint(id,restore.checkpoint,restore.revision,'desktop');
  assert.equal(await readFile(mainFile,'utf8'),'Agent edits\n');
  assert.equal(await readFile(companionFile,'utf8'),'Changed after approval preview\n');
  await recovered.removeCheckpoint(id,result.recovery!.id);
  assert.ok((await recovered.listCheckpoints(id)).every(entry=>entry.id!==result.recovery!.id));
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
test('restart interrupts the active turn and pauses queued messages until they are resumed',async t=>{
  let calls=0;
  const f=await fixture(t,()=>({async *turn(_h:any,_t:string,c:HarnessContext){calls++;await c.waitPermission({id:'pending',name:'bash',input:{command:'true'},reason:'run'});},close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});await f.harness.send(id,'first');await f.harness.send(id,'queued');
  for(let i=0;i<100&&f.harness.get(id).state!=='waiting';i++)await new Promise(r=>setTimeout(r,5));
  // A separate service reconstructs persisted state as after a crashed process; it never starts queued side effects.
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());
  assert.equal(calls,1);assert.deepEqual(recovered.events(id).filter(e=>e.t==='permission_resolved').map(e=>e.decision),['deny']);assert.equal(recovered.get(id).state,'idle');assert.equal(recovered.get(id).queuePaused,true);assert.ok(recovered.events(id,0).some(e=>e.t==='permission'));assert.ok(recovered.events(id,0).some(e=>e.t==='error'&&e.message.includes('restart')));await assert.rejects(()=>recovered.permission(id,'pending','allow'));
});
test('Stop pauses queued owner messages across restart and Resume runs them in order', async t=>{
  const seen:string[]=[];
  const f=await fixture(t,()=>({async *turn(_h:any,text:string,c:HarnessContext){
    seen.push(text);
    if(text==='active')await c.waitPermission({id:'stop-'+seen.length,name:'bash',input:{command:'true'},reason:'run'});
    yield {t:'text',v:'done'};
  },close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Auto',mode:'default'});
  await f.harness.send(id,'active');
  await until(()=>f.harness.get(id).state==='waiting');
  const first=await f.harness.send(id,'first');
  const remove=await f.harness.send(id,'remove');
  await f.harness.send(id,'second');
  await f.harness.interrupt(id);
  assert.equal(f.harness.get(id).queuePaused,true);
  assert.equal(f.harness.get(id).state,'idle');
  assert.equal(await f.harness.cancelQueued(id,remove.turnId),true);
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());
  assert.equal(recovered.get(id).queuePaused,true);
  assert.deepEqual(seen,['active']);
  assert.equal(recovered.events(id).some(e=>e.turnId===first.turnId&&e.t==='done'),false);
  assert.equal(await recovered.sendNextQueued(id,remove.turnId),false);
  assert.deepEqual(await Promise.all([recovered.sendNextQueued(id,first.turnId),recovered.sendNextQueued(id,first.turnId)]),[true,false]);
  await until(()=>recovered.events(id).some(e=>e.turnId===first.turnId&&e.t==='status'&&e.state==='idle'));
  assert.deepEqual(seen,['active','first']);
  assert.equal(recovered.get(id).queuePaused,true);
  await recovered.close();
  const restarted=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>restarted.close());
  assert.equal(restarted.get(id).queuePaused,true);
  assert.deepEqual(seen,['active','first']);
  await restarted.resumeQueue(id);
  await until(()=>seen.length===3);
  await idle(restarted,id);
  assert.deepEqual(seen,['active','first','second']);
  assert.equal(restarted.get(id).queuePaused,undefined);
  await restarted.send(id,'active');
  await until(()=>restarted.get(id).state==='waiting');
  await restarted.send(id,'queued again');
  await restarted.interrupt(id);
  await restarted.send(id,'new message');
  await until(()=>seen.length===6);
  await idle(restarted,id);
  assert.deepEqual(seen.slice(3),['active','queued again','new message']);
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
    {kind:'file',name:'./example.txt:2',text:'example',comment:'Check this line.\nExplain the result.'},
    {kind:'paste',name:'Pasted text',text:'first line\n\nlast line\n',at:6},
    {kind:'upload',name:'document.pdf',text:'',uploadId:'6fe70c0d-1e30-4e12-8c71-2d8f972f1d4a'},
    {kind:'diff',name:'Working tree in example.txt (new line 2)',text:'@@ -2 +2 @@\n+new line',comment:'Keep this wording',at:6},
  ]};
  const quote = await f.harness.stashPrompt(id, draft);
  const jpeg = Buffer.from([0xff,0xd8,0xff,0xe0,0,2,0xff,0xd9]).toString('base64');
  const image = await f.harness.stashPrompt(id, {text:'',image:{kind:'preview',data:jpeg}});
  assert.deepEqual(image.image, {kind:'preview',data:jpeg});
  await assert.rejects(f.harness.stashPrompt(id, {text:'image',image:{kind:'attachment',data:'invalid'}}), /invalid/i);
  const images = [image.image!,{kind:'attachment',data:jpeg}];
  const group = await f.harness.stashPrompt(id,{text:'',images});
  assert.deepEqual(group.images,images);
  await assert.rejects(f.harness.stashPrompt(id,{text:'',image:image.image,images}), /invalid/i);
  assert.deepEqual(quote, {...draft,id:quote.id,createdAt:quote.createdAt});
  await assert.rejects(f.harness.stashPrompt(id, {text:'',excerpts:[{...draft.excerpts[3],uploadId:'../file'}]}), /invalid upload|invalid prompt upload/i);
  await assert.rejects(f.harness.stashPrompt(id, {...draft,excerpts:[{...draft.excerpts[0],source:0}]}), /invalid/i);
  await assert.rejects(f.harness.stashPrompt(id, {...draft,excerpts:[{...draft.excerpts[1],comment:'x'.repeat(4001)}]}), /invalid/i);
  await assert.rejects(f.harness.stashPrompt(id, {...draft,excerpts:[{...draft.excerpts[1],text:'x'.repeat(199_975)}]}), /invalid/i);
  await assert.rejects(f.harness.stashPrompt(id, {text:'',excerpts:[{kind:'paste',name:'Pasted text',text:'x'.repeat(200_000)}]}), /invalid/i);
  await assert.rejects(f.harness.stashPrompt(id, {...draft,excerpts:[{...draft.excerpts[0],at:13}]}), /position/i);
  assert.deepEqual(await f.harness.promptStash(id), [group, image, quote, second, first]);
  assert.deepEqual(await f.harness.promptStash(other), []);
  assert.deepEqual(f.harness.events(id), []);
  await f.harness.send(id, 'send this'); await idle(f.harness, id);
  await f.harness.close();
  const recovered = await createHarness({ ...f.deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  assert.deepEqual(await recovered.promptStash(id), [group, image, quote, second, first]);
  assert.deepEqual(await recovered.stashedPrompt(id,group.id),group);
  assert.deepEqual(await recovered.stashedPrompt(id,image.id),image);
  await assert.rejects(recovered.stashedPrompt(other,image.id), /not found/i);
  await recovered.removeStashedPrompt(other, first.id);
  assert.deepEqual(await recovered.promptStash(id), [group, image, quote, second, first]);
  await recovered.removeStashedPrompt(id, first.id);
  await recovered.removeStashedPrompt(id, first.id);
  assert.deepEqual(await recovered.promptStash(id), [group, image, quote, second]);
  await recovered.send(id, 'follow up'); await idle(recovered, id);
  assert.doesNotMatch(JSON.stringify(histories), /private draft|second draft|quoted words|Check this line/);
  assert.doesNotMatch(JSON.stringify(recovered.events(id)), /private draft|second draft|quoted words|Check this line/);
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
test('a side chat started with a local-only draft keeps the draft local from its first turn', async t => {
  const levels:string[]=[];
  const f=await fixture(t,()=>({async *turn(_events:unknown,_text:string,ctx:HarnessContext){
    levels.push(ctx.getSensitivity());
    yield {t:'text',v:'Private reply'};
  },close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'plan'});
  const side=await f.harness.sideChat(id,'Private draft',true);
  await idle(f.harness,side.id);
  assert.deepEqual(levels,['local']);
  assert.equal(f.harness.get(side.id).sensitivity,'local');
  assert.equal(f.harness.get(id).sensitivity,'cloud');
  assert.deepEqual(await f.harness.sideReply(side.id,side.turnId),{parentId:id,text:'Private reply',localOnly:true});
  await f.harness.update(id,{backend:'Codex'});
  await assert.rejects(f.harness.sideChat(id,'Private draft',true),/choose a local model/i);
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
  for(const id of ids) assert.ok(Number.isSafeInteger((await f.harness.projectFolder(id)).worktreeCreatedAt));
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

test('coordinated cleanup checks the whole workspace and preserves its archived chat', {skip:process.platform!=='darwin'}, async t=>{
  const f=await fixture(t,()=>({async *turn(){yield {t:'text',v:'Kept conversation'};},close(){}}));
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-cleanup-group-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'main'), companion=join(root,'companion');
  const git=(path:string,...args:string[])=>execFileSync('/usr/bin/git',['-C',path,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8'
  }).trim();
  for(const path of [cwd,companion]){await mkdir(path);git(path,'init','-q','-b','main');await writeGitHistory(path,'main');}
  const {id}=await f.harness.create({cwd,backend:'Local coder',mode:'plan',worktree:{name:'cleanup',branch:'kept',repositories:[companion]}});
  const source=f.harness.get(id), members=[source.cwd,...source.dirs], container=dirname(source.cwd);
  await f.harness.send(id,'Archive this project chat'); await idle(f.harness,id);
  const receipts=projectActionReceipts(f.dir), key=JSON.stringify([id,'runOnWorktreeCreate',source.worktreeCreatedAt]);
  assert.ok(receipts.claim(key,{pid:process.pid}));
  await assert.rejects(f.harness.previewWorktreeGroupRemoval(id),/worktree action to finish/i);
  receipts.finish(key,'succeeded');
  const preview=await f.harness.previewWorktreeGroupRemoval(id);
  assert.deepEqual(preview.repositories,members.map(path=>({path,branch:'kept'})));
  const extra=join(container,'keep.txt');
  await writeFile(extra,'Outside the checkouts');
  await assert.rejects(f.harness.previewWorktreeGroupRemoval(id),/unrelated files/i);
  await rm(extra);
  const edited=join(members[1],'readme.txt'), original=await readFile(edited);
  await writeFile(edited,'Dirty companion\n');
  await assert.rejects(f.harness.removeWorktreeGroup(id,preview.revision,'desktop'),/local changes/i);
  assert.equal(f.harness.get(id).archived,undefined);
  for(const path of members)assert.ok((await stat(path)).isDirectory());
  await writeFile(edited,original);
  const ready=await f.harness.previewWorktreeGroupRemoval(id);
  const result=await f.harness.removeWorktreeGroup(id,ready.revision,'desktop');
  assert.deepEqual(result.removed,members);
  await assert.rejects(stat(container),{code:'ENOENT'});
  for(const path of [cwd,companion])assert.equal(git(path,'branch','--list','kept'),'kept');
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());
  assert.equal(recovered.get(id).archived,true);
  assert.equal(recovered.get(id).worktreeCleanup,'removed');
  assert.ok(recovered.events(id).some(event=>event.t==='text'&&event.v==='Kept conversation'));
  await assert.rejects(recovered.send(id,'Write again'),/retired for cleanup/i);
  const retry=await recovered.create({cwd,backend:'Local coder',mode:'plan',worktree:{name:'remaining-group',repositories:[companion]}});
  const remaining=recovered.get(retry.id);
  git(companion,'worktree','remove','--',remaining.dirs[0]);
  const retryPreview=await recovered.previewWorktreeGroupRemoval(retry.id);
  assert.deepEqual(retryPreview.repositories[1],{path:remaining.dirs[0],missing:true});
  assert.deepEqual((await recovered.removeWorktreeGroup(retry.id,retryPreview.revision,'desktop')).removed,[remaining.cwd]);
  await assert.rejects(stat(dirname(remaining.cwd)),{code:'ENOENT'});
});

test('coordinated worktrees isolate every selected repository in the session', {skip:process.platform!=='darwin'}, async t=>{
  const f=await fixture(t), root=await realpath(await mkdtemp(join(tmpdir(),'helios-worktree-group-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'main','code'), companion=join(root,'companion','code');
  const git=(path:string,...args:string[])=>execFileSync('/usr/bin/git',['-C',path,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8'
  }).trim();
  for(const path of [cwd,companion]){await mkdir(path,{recursive:true});git(path,'init','-q','-b','main');}
  await writeGitHistory(cwd,'main',{'main.txt':'from main\n'});
  await writeGitHistory(cwd,'topic',{'topic.txt':'from topic\n'});
  await writeGitHistory(companion,'main',{'companion.txt':'from companion\n'});
  const input={cwd,backend:'Local coder',mode:'plan'} as const;
  const worktree={name:'grouped',branch:'feature/grouped',start:'refs/heads/topic',repositories:[companion]};
  const {id}=await f.harness.create({...input,worktree,waitForWorktreeSetup:true,firstMessage:'Review both repositories'});
  const saved=f.harness.get(id), container=join(dirname(cwd),'grouped');
  assert.equal(saved.cwd,join(container,'code'));
  assert.deepEqual(saved.dirs,[join(container,'code-2')]);
  assert.equal(saved.projectRoot,cwd);
  assert.equal(saved.worktreeSetup,'pending');
  assert.equal(git(saved.cwd,'branch','--show-current'),'feature/grouped');
  assert.equal(git(saved.dirs[0],'branch','--show-current'),'feature/grouped');
  assert.equal(await readFile(join(saved.cwd,'topic.txt'),'utf8'),'from topic\n');
  assert.equal(await readFile(join(saved.dirs[0],'companion.txt'),'utf8'),'from companion\n');
  assert.equal(git(cwd,'branch','--show-current'),'main');
  assert.equal(git(companion,'branch','--show-current'),'main');
  await assert.rejects(f.harness.create({...input,worktree:{...worktree,name:'collision'}}),/branch .*already exists/i);
  await assert.rejects(stat(join(dirname(cwd),'collision')),{code:'ENOENT'});
  await assert.rejects(f.harness.create({...input,worktree:{...worktree,name:'duplicate',repositories:[saved.dirs[0],companion]}}),/distinct Git repositories/i);
  for(const path of [cwd,companion]){git(path,'read-tree','HEAD');git(path,'checkout-index','-a');}
  await writeFile(join(companion,'.env'),'protected fixture\n');
  git(companion,'add','--','.env');
  await assert.rejects(f.harness.create({...input,worktree:{name:'rollback',carryEdits:true,repositories:[companion]}}),/protected/i);
  const rolledBack=join(dirname(cwd),'rollback');
  await assert.rejects(stat(rolledBack),{code:'ENOENT'});
  assert.ok(!git(cwd,'worktree','list','--porcelain').includes(rolledBack));
  assert.equal(f.harness.list().length,1);
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());
  assert.deepEqual(recovered.get(id).dirs,saved.dirs);
});

test('worktree setup gates queued prompts durably and ignores stale retry results', {skip:process.platform!=='darwin'}, async t=>{
  const calls:string[]=[];
  const f=await fixture(t,()=>({async *turn(_events:unknown,text:string){calls.push(text);yield {t:'text',v:'done'};},close(){}}));
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-setup-gate-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'repo');await mkdir(cwd);
  execFileSync('/usr/bin/git',['-C',cwd,'init','-q','-b','main'],{env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'}});
  await writeGitHistory(cwd,'main');
  await assert.rejects(f.harness.create({cwd,backend:'Local coder',mode:'plan',waitForWorktreeSetup:true}),/setup wait/i);
  const {id}=await f.harness.create({cwd,backend:'Local coder',mode:'plan',worktree:{name:'waiting'},waitForWorktreeSetup:true,firstMessage:'first'});
  const initial=f.harness.get(id);
  assert.equal(initial.worktreeSetup,'pending');
  assert.equal((await f.harness.projectFolder(id)).worktreeSetupAttempt,initial.worktreeSetupAttempt);
  await f.harness.send(id,'second');
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.deepEqual(calls,[]);
  await f.harness.resolveWorktreeSetup(id,'failed',initial.worktreeSetupAttempt);
  await f.harness.close();
  const recovered=await createHarness({...f.deps,index:new Index(':memory:')});t.after(()=>recovered.close());
  assert.equal(recovered.get(id).worktreeSetup,'failed');
  assert.deepEqual(calls,[]);
  const retried=await recovered.retryWorktreeSetup(id);
  assert.notEqual(retried.worktreeSetupAttempt,initial.worktreeSetupAttempt);
  await recovered.resolveWorktreeSetup(id,'ready',initial.worktreeSetupAttempt);
  assert.equal(recovered.get(id).worktreeSetup,'pending');
  await recovered.resolveWorktreeSetup(id,'skip');
  for(let i=0;i<100 && calls.length<2;i++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.deepEqual(calls,['first','second']);
  await idle(recovered,id);
  assert.equal(recovered.get(id).worktreeSetup,undefined);
});

test('comparison gates each worktree independently', {skip:process.platform!=='darwin'}, async t=>{
  const calls:string[]=[];
  const f=await fixture(t,()=>({async *turn(_events:unknown,text:string){calls.push(text);yield {t:'text',v:'done'};},close(){}}));
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-setup-compare-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'repo');await mkdir(cwd);
  execFileSync('/usr/bin/git',['-C',cwd,'init','-q','-b','main'],{env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'}});
  await writeGitHistory(cwd,'main');
  const {results}=await f.harness.compareModels({cwd,mode:'plan',firstMessage:'compare',worktree:{},models:[{backend:'Claude'},{backend:'Codex'}],waitForWorktreeSetup:true});
  assert.equal(results.length,2);
  const [a,b]=results.map(row=>row.id!);
  assert.equal(f.harness.get(a).worktreeSetup,'pending');assert.equal(f.harness.get(b).worktreeSetup,'pending');
  await f.harness.resolveWorktreeSetup(a,'ready',f.harness.get(a).worktreeSetupAttempt);
  for(let i=0;i<100 && !calls.length;i++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.deepEqual(calls,['compare']);
  assert.equal(f.harness.get(b).worktreeSetup,'pending');
});

for(const outcome of ['success','error'])test(`a turn that announced its end (${outcome}) can no longer be steered`,async t=>{
  const f=await fixture(t,()=>({steering:true,async *turn(){
    yield {t:'backend',target:'local-coder',reason:'Fixture'};
    if(outcome==='error')throw Error('Fixture failure');
  },close(){}}));
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'plan'});
  const seen:Record<string,unknown>={}, late:Promise<boolean>[]=[];
  f.harness.subscribe(id,event=>{
    if(event.t!=='backend'&&event.t!=='done')return;
    seen[event.t]=f.harness.get(id).steerTurnId;
    if(event.t==='done')late.push(f.harness.steer(id,event.turnId,'Too late',false));
  });
  const {turnId}=await f.harness.send(id,'Go');
  await idle(f.harness,id);
  assert.deepEqual(seen,{backend:turnId,done:undefined});
  assert.deepEqual(await Promise.all(late),[false]);
});
