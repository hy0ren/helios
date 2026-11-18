import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Harness } from './session.ts';
import { GONE } from './tools/task.ts';
const json=(res:ServerResponse,status:number,value:unknown)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(value));
async function body(req:IncomingMessage) {
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>1024*1024){req.resume();throw Error('Request too large');}chunks.push(chunk);}
  const value=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid request');return value;
}
export async function harnessHttp(harness:Harness|undefined,path:string,req:IncomingMessage,res:ServerResponse) {
  if(!harness)return json(res,503,{error:'Harness unavailable'});
  if(path==='/api/harness/projects/organization'){
    res.setHeader('cache-control','no-store');
    try {
      if(req.method==='GET')return json(res,200,await harness.projectOrganization());
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
      const {folder,...patch}=await body(req);
      return json(res,200,await harness.organizeProject(folder,patch));
    } catch(error){return json(res,400,{error:(error as Error).message});}
  }
  // Teams: list (GET), propose one for a task (POST propose {task, cwd}), change a member's model (POST <name>/model {who, model}).
  const team=/^\/api\/harness\/teams(?:\/(propose)|\/([a-z0-9][a-z0-9-]{0,40})\/model)?$/.exec(path);
  if(team){
    try{
      if(!team[1]&&!team[2])return req.method==='GET'?json(res,200,await harness.teams()):json(res,405,{error:'Method not allowed'});
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
      const input=await body(req);
      if(team[1]){if(Object.keys(input).some(k=>!['task','cwd'].includes(k))||typeof input.cwd!=='string')throw Error('Invalid proposal request');return json(res,200,await harness.propose(input.task,input.cwd));}
      if(Object.keys(input).some(k=>!['who','model'].includes(k))||typeof input.who!=='string'||typeof input.model!=='string')throw Error('Invalid team change');
      return json(res,200,await harness.setTeamModel(team[2],input.who,input.model));
    }catch(e){return json(res,400,{error:(e as Error).message});}
  }
  // Many sessions' events over one stream (?s=<id>:<seq>,…): a browser holds at most six connections to the brain.
  if(path==='/api/harness/events'){
    if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
    const want=(new URL(req.url!,'http://x').searchParams.get('s')??'').split(',').map(c=>c.split(':'));
    if(want.length>64||want.some(([id,after,x])=>!/^chat-[0-9a-f-]{36}$/.test(id)||!/^\d{1,9}$/.test(after??'')||x!==undefined))return json(res,400,{error:'Invalid event cursor'});
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache',connection:'keep-alive'});
    const send=(event:string,data:unknown)=>{if(!res.destroyed)res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);};
    const offs=want.map(([id,after])=>{
      let events;try{events=harness.events(id,Number(after));}catch{send('gone',{id});return undefined;}
      for(const e of events)send('data',{id,seq:e.seq,data:e});
      return harness.subscribe(id,e=>send('data',{id,seq:e.seq,data:e}));
    });
    res.write(': ok\n\n');
    const timer=setInterval(()=>{if(!res.destroyed)res.write(': hb\n\n');},15000);
    res.once('close',()=>{clearInterval(timer);offs.forEach(off=>off?.());});return;
  }
  // Daniel talks to a subagent: POST sessions/<id>/subs/<role>/messages {text} → 202 {queued}.
  const sub=/^\/api\/harness\/sessions\/(chat-[0-9a-f-]{36})\/subs\/([^/]{1,200})\/messages$/.exec(path);
  if(sub){
    try{
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
      const input=await body(req);if(Object.keys(input).some(k=>k!=='text'))throw Error('Invalid message');
      return json(res,202,await harness.tellSub(sub[1],decodeURIComponent(sub[2]),input.text));
    }catch(e){const m=(e as Error).message;return json(res,m===GONE||m==='Session not found'?404:400,{error:m});}
  }
  const route=/^\/api\/harness\/sessions(?:\/(chat-[0-9a-f-]{36})(?:\/(messages|git|fork|stashes|title|organization|cancel-queued|edit-queued|move-queued|interrupt|events|config|permissions)(?:\/([^/]+))?)?)?$/.exec(path);
  if(!route)return json(res,404,{error:'Not found'});
  const [,id,action,pid]=route;
  try{
    if(action==='stashes')res.setHeader('cache-control','no-store');
    if(req.method==='GET'){
      if(!id)return json(res,200,harness.list());
      if(!action)return json(res,200,harness.get(id));
      if(action==='stashes'&&!pid)return json(res,200,await harness.promptStash(id));
      if(action==='git'&&!pid){
        const query=new URL(req.url!,'http://x').searchParams, path=query.get('path'), kind=query.get('kind');
        res.setHeader('cache-control','no-store');
        if(query.has('worktrees')){
          if(query.size!==1||query.get('worktrees')!=='1')throw Error('Invalid Git worktree request');
          return json(res,200,await harness.gitChanges(id,{worktrees:true}));
        }
        const base=query.get('base'),revision=query.get('revision');
        if(query.has('commits')||query.has('commit')){
          const commit=query.get('commit');
          if([...query.keys()].some(key=>!['commits','commit','base','path'].includes(key)||query.getAll(key).length!==1)
            ||base===''||path==='')throw Error('Invalid Git commit review request');
          if(query.has('commits')){
            if(query.get('commits')!=='1'||commit!==null||path!==null)throw Error('Invalid Git commit history request');
            return json(res,200,await harness.gitChanges(id,{commits:true,...(base?{base}:{})}));
          }
          if(!commit)throw Error('Invalid Git commit review request');
          return json(res,200,await harness.gitChanges(id,{commit,...(base?{base}:{}),...(path?{path}:{})}));
        }
        if(base!==null){
          if(!base||kind!==null||path===null&&revision!==null||path!==null&&(!path||!revision))throw Error('Invalid Git comparison request');
          return json(res,200,await harness.gitChanges(id,path===null?{base}:{base,path,revision:revision!}));
        }
        if(path===null&&kind===null)return json(res,200,await harness.gitChanges(id));
        if(!path||kind!=='staged'&&kind!=='working'&&kind!=='untracked')throw Error('Invalid Git review request');
        return json(res,200,await harness.gitChanges(id,{path,kind}));
      }
      if(action==='events'){
        const raw=new URL(req.url!,'http://x').searchParams.get('after')??'0';if(!/^\d+$/.test(raw))throw Error('Invalid event cursor');
        const events=harness.events(id,Number(raw));
        res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache',connection:'keep-alive'});
        const send=(e:any)=>{if(!res.destroyed)res.write(`id: ${e.seq}\nevent: data\ndata: ${JSON.stringify(e)}\n\n`);};
        for(const e of events)send(e);
        const unsubscribe=harness.subscribe(id,send);res.write(': ok\n\n');
        const timer=setInterval(()=>{if(!res.destroyed)res.write(': hb\n\n');},15000);
        res.once('close',()=>{clearInterval(timer);unsubscribe();});return;
      }
    }
    if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
    const input=await body(req);
    if(!id)return json(res,201,await harness.create(input));
    if(action==='title'&&!pid){
      if(Object.keys(input).length!==1||typeof input.title!=='string')throw Error('Invalid session title');
      return json(res,200,await harness.renameSession(id,input.title));
    }
    if(action==='organization'&&!pid)return json(res,200,await harness.organizeSession(id,input));
    if(action==='stashes'){
      if(pid&&Object.keys(input).length===0)return json(res,200,await harness.removeStashedPrompt(id,pid));
      if(!pid&&Object.keys(input).length===1&&typeof input.text==='string')return json(res,201,await harness.stashPrompt(id,input.text));
      throw Error('Invalid prompt stash request');
    }
    if(action==='git'&&pid==='worktree'){
      if(Object.keys(input).some(k=>!['name','start','base','branch','attach'].includes(k))||typeof input.name!=='string'||typeof input.start!=='string'
        ||Object.hasOwn(input,'base')&&typeof input.base!=='string'||Object.hasOwn(input,'branch')&&typeof input.branch!=='string'
        ||Object.hasOwn(input,'attach')&&input.attach!==true)throw Error('Invalid worktree request');
      return json(res,201,await harness.createWorktree(id,input));
    }
    if(action==='fork'){
      if(pid||Object.keys(input).some(k=>k!=='turnId'&&k!=='before')||typeof input.turnId!=='string'||!/^[0-9a-f-]{36}$/.test(input.turnId)
        ||Object.hasOwn(input,'before')&&input.before!==true)throw Error('Invalid fork request');
      return json(res,201,await harness.fork(id,input.turnId,input.before===true?{before:true}:undefined));
    }
    if(action==='cancel-queued'||action==='edit-queued'||action==='move-queued'){
      const turnId=/^[0-9a-f-]{36}$/;
      if(!pid||!turnId.test(pid))throw Error('Invalid queued message');
      let ok:boolean;
      if(action==='cancel-queued'){
        if(Object.keys(input).length)throw Error('Invalid queued message');
        ok=await harness.cancelQueued(id,pid);
      }else if(action==='edit-queued'){
        if(Object.keys(input).some(k=>k!=='text'&&k!=='revision'))throw Error('Invalid queued message');
        ok=await harness.editQueued(id,pid,input);
      }else{
        if(Object.keys(input).length!==1||typeof input.before!=='string'||!turnId.test(input.before))throw Error('Invalid queued message');
        ok=await harness.moveQueued(id,pid,input.before);
      }
      return ok?json(res,200,{ok:true}):json(res,409,{error:'The queue changed. Check the current message and try again.'});
    }
    if(action==='messages'){if(Object.keys(input).some(k=>k!=='text'))throw Error('Invalid message');return json(res,202,{ok:true,...await harness.send(id,input.text)});}
    if(action==='config'||!action)return json(res,200,await harness.update(id,input));
    if(action==='interrupt'){if(Object.keys(input).length)throw Error('Invalid interrupt');await harness.interrupt(id);return json(res,200,{ok:true});}
    if(action==='permissions'&&pid){if(Object.keys(input).some(k=>k!=='decision'))throw Error('Invalid permission');await harness.permission(id,pid,input.decision);return json(res,200,{ok:true});}
    return json(res,404,{error:'Not found'});
  }catch(e){return json(res,(e as Error).message==='Session not found'?404:400,{error:(e as Error).message});}
}
