import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import type { Harness } from './session.ts';
import type { ProjectFileQuery } from './tools/filesystem.ts';
import { githubPullTarget, pullRevision, reviewListState, validInboxInvolvement, validInboxOrder, type GithubInboxQuery } from './pull-review.ts';
import { GONE } from './tools/task.ts';
import { MAX_SCREENSHOTS, SCREENSHOT_BYTES } from './image.ts';
import { stashMetadata } from './prompt-stash.ts';
import { pdfPage } from './upload-preview.ts';
import { gitlabRevision } from './gitlab-review.ts';
import { bitbucketRevision } from './bitbucket-review.ts';
const json=(res:ServerResponse,status:number,value:unknown)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(value));
async function body(req:IncomingMessage,limit=1024*1024) {
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>limit){req.resume();throw Error('Request too large');}chunks.push(chunk);}
  const value=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid request');return value;
}
export async function harnessHttp(harness:Harness|undefined,path:string,req:IncomingMessage,res:ServerResponse,local=false) {
  if(!harness)return json(res,503,{error:'Harness unavailable'});
  if(path==='/api/harness/projects/compare-models'){
    res.setHeader('cache-control','no-store');
    try {
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
      return json(res,200,await harness.compareModels(await body(req,1024*1024+768_000)));
    } catch(error){return json(res,400,{error:(error as Error).message});}
  }
  if(path==='/api/harness/projects/local-checkouts'){
    res.setHeader('cache-control','no-store');
    if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
    if(new URL(req.url!,'http://x').searchParams.size)return json(res,400,{error:'This picker lists checkouts on the Brain only'});
    try { return json(res,200,await harness.localCheckouts()); }
    catch { return json(res,500,{error:'Could not list Git checkouts on this Brain'}); }
  }
  if(path==='/api/harness/projects/folders'){
    res.setHeader('cache-control','no-store');
    if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
    const params=new URL(req.url!,'http://x').searchParams;
    try { return json(res,200,await harness.browseFolders(params.get('path')??undefined,params.get('q')??undefined)); }
    catch(error){return json(res,400,{error:(error as Error).message});}
  }
  if(path==='/api/harness/projects/worktree-bases'){
    res.setHeader('cache-control','no-store');
    try {
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
      const input=await body(req,8192);
      if(Object.keys(input).length!==1||typeof input.folder!=='string')throw Error('Invalid project folder');
      return json(res,200,await harness.worktreeBases(input.folder));
    } catch(error){return json(res,400,{error:(error as Error).message});}
  }
  if(path==='/api/harness/projects/discover-repositories'){
    res.setHeader('cache-control','no-store');
    if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
    try {
      const input=await body(req,8192);
      if(Object.keys(input).length!==1)throw Error('Invalid project folder');
      return json(res,200,await harness.discoverProjectRepositories(input.folder));
    } catch(error){return json(res,400,{error:(error as Error).message});}
  }
  if(path==='/api/harness/projects/git-graph'){
    res.setHeader('cache-control','no-store');
    try {
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
      const input=await body(req,8192);
      if(Object.keys(input).some(k=>k!=='folder'&&k!=='limit')||typeof input.folder!=='string')throw Error('Invalid Git graph request');
      if(input.limit!==undefined&&(typeof input.limit!=='number'||!Number.isInteger(input.limit)||input.limit<1||input.limit>200))throw Error('Invalid Git graph limit');
      return json(res,200,await harness.gitGraph(input.folder,input.limit));
    } catch(error){return json(res,400,{error:(error as Error).message});}
  }
  if(path==='/api/harness/projects/github'){
    res.setHeader('cache-control','no-store');
    try{
      if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
      return json(res,200,await harness.githubInboxProjects());
    }catch(error){return json(res,400,{error:(error as Error).message});}
  }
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
      for(const e of events)send('data',{id,seq:e.seq,replay:true,data:e});
      return harness.subscribe(id,e=>send('data',{id,seq:e.seq,...((e as any).live?{live:true}:{}),data:e}));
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
  const upload=/^\/api\/harness\/sessions\/(chat-[0-9a-f-]{36})\/attachments(?:\/([0-9a-f-]{36})(?:\/(remove|preview))?)?$/.exec(path);
  if(upload){
    const [,session,key,operation]=upload;
    res.setHeader('cache-control','no-store');
    res.setHeader('x-content-type-options','nosniff');
    try {
      const query=new URL(req.url!,'http://x').searchParams;
      const page=query.get('page');
      if(query.size&&(operation!=='preview'||req.method!=='GET'||query.size!==1||!page||!/^[1-9]\d{0,8}$/.test(page)))throw Error('Invalid attachment request');
      if(req.method==='POST'&&!key){
        const name=req.headers['x-attachment-name'];
        if(req.headers['content-type']!=='application/octet-stream'||typeof name!=='string'||name.length>2048)throw Error('Invalid attachment upload');
        const requestId=req.headers['x-attachment-id'];
        if(requestId!==undefined && typeof requestId!=='string')throw Error('Invalid upload ID');
        const saved=await harness.uploadProjectAttachment(session,decodeURIComponent(name),req.iterator({destroyOnReturn:false}),requestId);
        req.resume();
        return json(res,201,saved);
      }
      if(req.method==='GET'&&!key)return json(res,200,await harness.projectAttachments(session));
      if(req.method==='POST'&&key&&operation==='remove'){
        if(Object.keys(await body(req,1024)).length)throw Error('Invalid attachment removal');
        return json(res,200,await harness.removeProjectAttachment(session,key));
      }
      if(req.method==='GET'&&key&&operation==='preview'){
        const controller=new AbortController(), abort=()=>controller.abort();
        res.once('close',abort);
        if(res.destroyed)abort();
        try {
          const {name,stream}=await harness.readProjectAttachment(session,key);
          try {
            const {png,pages}=await pdfPage(name,stream,{page:page===null?1:Number(page),signal:controller.signal});
            if(!res.destroyed)res.writeHead(200,{'content-type':'image/png','content-length':png.length,...(pages?{'x-pdf-pages':pages}:{})}).end(png);
          } finally { stream.destroy(); }
        } finally { res.removeListener('close',abort); }
        return;
      }
      if(req.method==='GET'&&key&&!operation){
        const {name,size,stream}=await harness.readProjectAttachment(session,key);
        const filename=encodeURIComponent(name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
        res.writeHead(200,{'content-type':'application/octet-stream','content-length':size,'content-disposition':`attachment; filename*=UTF-8''${filename}`});
        await pipeline(stream,res);
        return;
      }
      return json(res,405,{error:'Method not allowed'});
    } catch (error) {
      if(res.headersSent||res.destroyed)return;
      req.resume();
      const message=(error as Error).message;
      const status=/^(?:Session|Attachment) not found$/.test(message)?404:message==='Upload is already in progress'?409:400;
      return json(res,status,{error:message});
    }
  }
  const route=/^\/api\/harness\/sessions(?:\/(chat-[0-9a-f-]{36})(?:\/(messages|steer|steer-queued|send-next-queued|rewind|context-reset|context|compact|git|pull|folder|files|fork|side-chat|stashes|checkpoints|title|organization|cancel-queued|edit-queued|move-queued|resume-queue|interrupt|events|config|permissions|worktree-setup)(?:\/([^/]+))?)?)?$/.exec(path);
  if(!route)return json(res,404,{error:'Not found'});
  const [,id,action,pid]=route;
  try{
    if(action==='git' && (req.method!=='GET'||pid) && new URL(req.url!,'http://x').searchParams.has('repository'))throw Error('Additional repository review is read-only');
    if(action==='worktree-setup'&&!pid){
      res.setHeader('cache-control','no-store');
      if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
      const {outcome,attempt,...extra}=await body(req,2048);
      if(Object.keys(extra).length)throw Error('Invalid worktree setup request');
      if(outcome==='ready'||outcome==='failed'){
        if(!local||req.headers['x-helios-worktree-setup']!=='native')return json(res,403,{error:'The desktop runner reports setup results'});
        if(typeof attempt!=='string'||!/^[0-9a-f-]{36}$/.test(attempt))throw Error('Invalid worktree setup attempt');
        return json(res,200,await harness.resolveWorktreeSetup(id,outcome,attempt));
      }
      if((outcome!=='skip'&&outcome!=='retry')||attempt!==undefined)throw Error('Invalid worktree setup request');
      return json(res,200,outcome==='retry'?await harness.retryWorktreeSetup(id):await harness.resolveWorktreeSetup(id,outcome));
    }
    if(action==='stashes'||action==='checkpoints')res.setHeader('cache-control','no-store');
    if(action==='context'&&!pid){
      res.setHeader('cache-control','no-store');
      if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
      return json(res,200,await harness.context(id));
    }
    if(action==='files'&&pid==='preview'){
      if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
      res.setHeader('cache-control','no-store');
      res.setHeader('x-content-type-options','nosniff');
      const query=new URL(req.url!,'http://x').searchParams;
      const file=query.get('path'), repository=query.get('repository')??undefined, worktree=query.get('worktree')??undefined, page=query.get('page');
      const pdf=Boolean(file && /\.pdf$/i.test(file));
      if(!file || [...query.keys()].some(key=>!['path','repository','worktree','page'].includes(key)||query.getAll(key).length!==1) ||
         repository!==undefined&&(!repository||repository.length>4096||repository.includes('\0')) ||
         worktree!==undefined&&(repository!==undefined||!worktree||worktree.length>4096||worktree.includes('\0')) ||
         page!==null&&(!pdf||!/^[1-9]\d{0,8}$/.test(page)))throw Error('Invalid project file preview request');
      const controller=new AbortController(), abort=()=>controller.abort();
      res.once('close',abort);
      if(res.destroyed)abort();
      try {
        await harness.previewProjectFile(id,file,controller.signal,repository,async (snapshot,size)=>{
          const stream=createReadStream(snapshot);
          try {
            if(pdf){
              const {png,pages}=await pdfPage(file,stream,{page:page===null?1:Number(page),signal:controller.signal});
              if(!res.destroyed)res.writeHead(200,{'content-type':'image/png','content-length':png.length,...(pages?{'x-pdf-pages':pages}:{})}).end(png);
            } else if(!res.destroyed){
              res.writeHead(200,{'content-type':'application/octet-stream','content-length':size,'content-disposition':'attachment'});
              await pipeline(stream,res,{signal:controller.signal});
            }
          } finally { stream.destroy(); }
        },worktree);
      } catch(error) { if(!res.destroyed&&!res.headersSent)throw error; }
      finally { res.removeListener('close',abort); }
      return;
    }
    if(action==='files'&&!pid){
      res.setHeader('cache-control','no-store');
      const query=new URL(req.url!,'http://x').searchParams;
      let input:ProjectFileQuery;
      let repository:unknown, worktree:unknown;
      if(req.method==='POST'){
        const {kind,q,repository:selected,worktree:checkout,...rest}=await body(req,16*1024);
        repository=selected;
        worktree=checkout;
        if(query.size||Object.keys(rest).length||kind!=='search'&&kind!=='content'||typeof q!=='string')throw Error('Invalid project file request');
        input={kind,path:'.',q};
      }else if(req.method==='GET'){
        const kind=query.get('kind'), path=query.get('path')??'.', offset=query.get('offset'), q=query.get('q');
        repository=query.get('repository')??undefined;
        worktree=query.get('worktree')??undefined;
        if(kind!=='directory'&&kind!=='file'&&kind!=='search'||[...query.keys()].some(key=>!['kind','path','offset','q','repository','worktree'].includes(key)||query.getAll(key).length!==1)
          ||kind==='search'&&(q===null||offset!==null)||kind!=='search'&&q!==null
          ||offset!==null&&!/^\d{1,4}$/.test(offset))throw Error('Invalid project file request');
        input={kind,path,...(offset===null?{}:{offset:Number(offset)}),...(q===null?{}:{q})};
      }else return json(res,405,{error:'Method not allowed'});
      if(repository!==undefined&&(typeof repository!=='string'||!repository||repository.length>4096||repository.includes('\0')))throw Error('Invalid project repository');
      if(worktree!==undefined&&(repository!==undefined||typeof worktree!=='string'||!worktree||worktree.length>4096||worktree.includes('\0')))throw Error('Invalid project worktree');
      const controller=new AbortController(), abort=()=>controller.abort();
      res.once('close',abort);
      if(res.destroyed)abort();
      try{const view=await harness.projectFiles(id,input,controller.signal,repository,worktree);
        if(!res.destroyed)return json(res,200,view);
        return;
      }catch(error){if(!res.destroyed)throw error;return;
      }finally{res.removeListener('close',abort);}
    }
    if(req.method==='GET'){
      if(action==='git'&&pid==='push-options'){
        res.setHeader('cache-control','no-store');
        return json(res,200,await harness.pushOptions(id));
      }
      if(action==='git'&&pid==='publish-options'){
        res.setHeader('cache-control','no-store');
        return json(res,200,await harness.publishOptions(id));
      }
      if(action==='pull'&&pid==='creation-options'){
        res.setHeader('cache-control','no-store');
        return json(res,200,await harness.pullCreationOptions(id));
      }
      if(action==='pull'&&(pid==='gitlab'||pid==='bitbucket')){
        res.setHeader('cache-control','no-store');
        const query=new URL(req.url!,'http://x').searchParams, link=query.get('link');
        if(!link||link.length>2048||query.getAll('link').length!==1)throw Error('Invalid source-control review');
        if(query.size===1)return json(res,200,await harness.hostedPullReview(id,pid,link));
        const page=query.get('page'), revision=query.get('revision');
        const section=query.get('section');
        const revisionPattern=pid==='gitlab'?gitlabRevision:bitbucketRevision;
        if((section!==null&&section!=='commits'&&section!=='checks'&&section!=='discussion')||query.size!==(section?4:3)||!page||!/^[1-9]\d{0,2}$/.test(page)
          ||Number(page)>150||!revision||!revisionPattern.test(revision))throw Error('Invalid review page');
        return json(res,200,await harness.hostedPullReview(id,pid,link,{page:Number(page),revision,...(section?{section}:{})}));
      }
      if(action==='pull'&&(pid==='gitlab-list'||pid==='bitbucket-list')){
        res.setHeader('cache-control','no-store');
        const provider=pid==='gitlab-list'?'gitlab':'bitbucket';
        const params=new URL(req.url!,'http://x').searchParams;
        if(!params.size)return json(res,200,await harness.hostedReviewRepositories(id,provider));
        const repository=params.get('repository'), state=params.get('state'), query=params.get('q'), page=params.get('page');
        if(params.size!==4||!repository||repository.length>768||!reviewListState(state)||query===null||query.length>120
          ||!page||!/^[1-9]\d{0,2}$/.test(page)||Number(page)>150)throw Error('Invalid review list filters');
        return json(res,200,await harness.listHostedReviews(id,provider,repository,{state,query,page:Number(page)}));
      }
      if(!id)return json(res,200,harness.list());
      if(!action)return json(res,200,harness.get(id));
      if(action==='side-chat'&&pid&&/^[0-9a-f-]{36}$/.test(pid)){
        res.setHeader('cache-control','no-store');
        return json(res,200,await harness.sideReply(id,pid));
      }
      if(action==='stashes'){
        if(pid)return json(res,200,await harness.stashedPrompt(id,pid));
        const prompts=(await harness.promptStash(id)).map(stashMetadata);
        return json(res,200,prompts);
      }
      if(action==='checkpoints'&&!pid)return json(res,200,await harness.listCheckpoints(id));
      if(action==='pull'&&pid==='suggestions'){
        res.setHeader('cache-control','no-store');
        const query=new URL(req.url!,'http://x').searchParams, text=query.get('q');
        if(query.size!==1||text===null||!/^[\p{L}\p{N}_-]{0,64}$/u.test(text))throw Error('Invalid pull request search');
        return json(res,200,await harness.githubPullSuggestions(id,text));
      }
      if(action==='folder'&&!pid){
        res.setHeader('cache-control','no-store');
        return json(res,200,await harness.projectFolder(id));
      }
      if(action==='pull'&&!pid){
        res.setHeader('cache-control','no-store');
        const query=new URL(req.url!,'http://x').searchParams, link=query.get('link');
        if(!link||link.length>2048||query.getAll('link').length!==1)throw Error('Invalid pull request');
        if(query.size===1)return json(res,200,await harness.pullReview(id,link));
        const section=query.get('section'), revision=query.get('revision'), page=query.get('page');
        if(query.size!==4||query.getAll('section').length!==1||query.getAll('revision').length!==1||query.getAll('page').length!==1
          ||(section!=='files'&&section!=='activity'&&section!=='checks'&&section!=='commits')||!revision||!pullRevision.test(revision)
          ||!page||!/^([1-9][0-9]{0,2})$/.test(page)||Number(page)>150)throw Error('Invalid pull request review page');
        return json(res,200,await harness.pullReview(id,link,{section,page:Number(page),revision}));
      }
      if(action==='pull'&&(pid==='inbox'||pid==='issue')){
        res.setHeader('cache-control','no-store');
        const params=new URL(req.url!,'http://x').searchParams, repository=params.get('repository');
        if(!repository||repository.length>140||githubPullTarget('https://github.com/'+repository+'/pull/1')?.repository!==repository){
          throw Error('Invalid GitHub repository');
        }
        if(pid==='issue'){
          const number=params.get('number'), page=params.get('page');
          if(params.size!==(page===null?2:3)||!number||!/^[1-9][0-9]{0,9}$/.test(number)
            ||page!==null&&!/^[1-9][0-9]?$/.test(page))throw Error('Invalid GitHub issue');
          return json(res,200,await harness.githubInboxIssue(id,repository,Number(number),page===null?undefined:Number(page)));
        }
        const kind=params.get('kind'), state=params.get('state'), page=params.get('page'), query=params.get('query');
        const involvement=params.get('involvement'), order=params.get('order');
        const keys=['repository','kind','state','page','query','involvement','order'];
        if([...params.keys()].some(key=>!keys.includes(key)||params.getAll(key).length!==1)
          ||kind!=='pulls'&&kind!=='issues'||state!=='open'&&state!=='closed'&&state!=='all'
          ||involvement!==null&&involvement!==''&&!validInboxInvolvement(involvement,kind)
          ||order!==null&&!validInboxOrder(order)
          ||!page||!/^[1-9][0-9]?$/.test(page)||query===null||query.length>120)throw Error('Invalid GitHub inbox filters');
        return json(res,200,await harness.githubInboxPage(id,repository,{kind,state,page:Number(page),query,
          ...(involvement?{involvement:involvement as NonNullable<GithubInboxQuery['involvement']>}:{}),...(order?{order}:{})}));
      }
      if(action==='pull'&&pid==='guide'){
        res.setHeader('cache-control','no-store');
        const query=new URL(req.url!,'http://x').searchParams, link=query.get('link'), revision=query.get('revision');
        if(query.size!==2||!link||link.length>2048||!revision||!pullRevision.test(revision))throw Error('Invalid pull request guide request');
        return json(res,200,await harness.readPullGuide(id,link,revision));
      }
      if(action==='pull'&&pid==='drafts'){
        res.setHeader('cache-control','no-store');
        const query=new URL(req.url!,'http://x').searchParams, link=query.get('link');
        if(query.size!==1||!link||link.length>2048)throw Error('Invalid pull request draft');
        return json(res,200,await harness.pullDrafts(id,link));
      }
      if(action==='pull'&&pid==='watch'){
        res.setHeader('cache-control','no-store');
        const query=new URL(req.url!,'http://x').searchParams, link=query.get('link');
        if(query.size>1||query.size===1&&(!link||link.length>2048))throw Error('Invalid pull request watch request');
        return json(res,200,await harness.pullWatch(id,link??undefined));
      }
      if(action==='git'&&!pid){
        const query=new URL(req.url!,'http://x').searchParams, path=query.get('path'), kind=query.get('kind');
        res.setHeader('cache-control','no-store');
        const repositories=query.getAll('repository');
        if(repositories.length>1||repositories.length===1&&(!repositories[0]||repositories[0].length>4096||repositories[0].includes('\0')))throw Error('Invalid Git repository');
        const repository=repositories[0];
        if(repository!==undefined&&query.has('worktrees'))throw Error('Worktree review requires the primary repository');
        if(repository!==undefined&&query.has('graph'))throw Error('Git graph requires the primary repository');
        query.delete('repository');
        const whitespace = query.getAll('ignoreWhitespace');
        if(whitespace.length&&(whitespace.length!==1||whitespace[0]!=='1'||!path||query.has('export')||query.has('graph')||
          query.has('worktrees')&&!query.has('review')||query.has('commits')))throw Error('Invalid Git whitespace filter');
        query.delete('ignoreWhitespace');
        const snapshot=query.getAll('snapshot');
        if(snapshot.length&&(snapshot.length!==1||snapshot[0]!=='1'||!path||kind!==null||whitespace.length||
          query.has('export')||query.has('graph')||query.has('commits')||
          !['base','commit','link'].some(key=>query.has(key))))throw Error('Invalid historical file request');
        query.delete('snapshot');
        const patchView={...(whitespace.length?{ignoreWhitespace:true as const}:{}),...(snapshot.length?{snapshot:true as const}:{})};
        const changes=(selection?:Parameters<Harness['gitChanges']>[1])=>harness.gitChanges(id,selection,repository);
        const base=query.get('base'),revision=query.get('revision');
        if(query.has('review')){
          const checkout=query.get('checkout'), exporting=query.get('export');
          if(query.get('review')!=='1'||query.get('worktrees')!=='1'||!checkout||checkout.length>4096||checkout.includes('\0')
            ||[...query.keys()].some(key=>!['review','worktrees','checkout','path','kind','base','revision','export'].includes(key)||query.getAll(key).length!==1))throw Error('Invalid worktree review request');
          const review={worktrees:true,checkout,review:true} as const;
          if(exporting!==null){
            if(exporting!=='1'||!base||!revision||path!==null||kind!==null)throw Error('Invalid worktree patch export request');
            return json(res,200,await changes({...review,selection:{base,revision,exportPatch:true}}));
          }
          if(base!==null){
            if(!base||kind!==null||(path===null?revision!==null:!path||!revision))throw Error('Invalid worktree comparison request');
            const selection=path===null?{base}:{base,path,revision:revision!,...patchView};
            return json(res,200,await changes({...review,selection}));
          }
          if(revision!==null)throw Error('Invalid worktree review request');
          if(path===null&&kind===null)return json(res,200,await changes(review));
          if(!path||kind!=='staged'&&kind!=='working'&&kind!=='untracked')throw Error('Invalid worktree patch request');
          return json(res,200,await changes({...review,selection:{path,kind,...patchView}}));
        }
        if(query.has('export')){
          const link=query.get('link'), commit=query.get('commit');
          if(query.size>3||query.get('export')!=='1'||[...query.keys()].some(key=>query.getAll(key).length!==1))throw Error('Invalid Git patch export request');
          if(link&&link.length<=2048&&revision&&query.size===3)return json(res,200,await changes({link,revision,exportPatch:true}));
          if(commit&&((base===null&&query.size===2)||(base&&query.size===3)))return json(res,200,await changes({commit,...(base?{base}:{}),exportPatch:true}));
          if(base&&revision&&query.size===3)return json(res,200,await changes({base,revision,exportPatch:true}));
          throw Error('Invalid Git patch export request');
        }
        if(query.has('link')){
          const link=query.get('link');
          if(!link||link.length>2048||query.getAll('link').length!==1
            ||(path===null?query.size!==1:!path||!revision||query.size!==3||query.getAll('path').length!==1||query.getAll('revision').length!==1))throw Error('Invalid Git commit link request');
          return json(res,200,await changes(path===null?{link}:{link,path,revision:revision!,...patchView}));
        }
        if(query.has('graph')){
          const rawLimit=query.get('limit'), commit=query.get('commit');
          if(query.get('graph')!=='1'||[...query.keys()].some(key=>!['graph','limit','commit'].includes(key)||query.getAll(key).length!==1)
            ||(rawLimit!==null&&!/^[1-9][0-9]{0,2}$/.test(rawLimit))
            ||(commit!==null&&(!commit||rawLimit!==null)))throw Error('Invalid Git graph request');
          if(commit!==null)return json(res,200,await changes({graph:true,commit}));
          const limit=rawLimit!==null?Math.max(1,Math.min(200,Number(rawLimit))):80;
          return json(res,200,await changes({graph:true,limit}));
        }
        if(query.has('worktrees')){
          const checkout=query.get('checkout'), cleanup=query.get('cleanup');
          if(query.get('worktrees')!=='1'||[...query.keys()].some(key=>!['worktrees','checkout','cleanup'].includes(key)||query.getAll(key).length!==1)
            ||(cleanup!==null&&(cleanup!=='1'||checkout===null))
            ||(checkout!==null&&(!checkout||checkout.length>4096||checkout.includes('\0'))))throw Error('Invalid Git worktree request');
          if(checkout!==null&&cleanup!==null)return json(res,200,await harness.inspectWorktreeCleanup(id,checkout));
          if(checkout!==null)return json(res,200,await changes({worktrees:true,checkout}));
          return json(res,200,await changes({worktrees:true}));
        }
        if(query.has('commits')||query.has('commit')){
          const commit=query.get('commit');
          if([...query.keys()].some(key=>!['commits','commit','base','path'].includes(key)||query.getAll(key).length!==1)
            ||base===''||path==='')throw Error('Invalid Git commit review request');
          if(query.has('commits')){
            if(query.get('commits')!=='1'||commit!==null||path!==null)throw Error('Invalid Git commit history request');
            return json(res,200,await changes({commits:true,...(base?{base}:{})}));
          }
          if(!commit)throw Error('Invalid Git commit review request');
          return json(res,200,await changes({commit,...(base?{base}:{}),...(path?{path,...patchView}:{})}));
        }
        if(base!==null){
          if(!base||kind!==null||path===null&&revision!==null||path!==null&&(!path||!revision))throw Error('Invalid Git comparison request');
          return json(res,200,await changes(path===null?{base}:{base,path,revision:revision!,...patchView}));
        }
        if(path===null&&kind===null)return json(res,200,await changes());
        if(!path||kind!=='staged'&&kind!=='working'&&kind!=='untracked')throw Error('Invalid Git review request');
        return json(res,200,await changes({path,kind,...patchView}));
      }
      if(action==='rewind'&&!pid)return json(res,200,await harness.rewindHistory(id));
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
    const attachmentLimit = action==='messages' || action==='stashes'&&!pid ? MAX_SCREENSHOTS*SCREENSHOT_BYTES : !id || action==='side-chat' ? SCREENSHOT_BYTES : 0;
    const input=await body(req,1024*1024+attachmentLimit);
    if(!id)return json(res,201,await harness.create(input));
    if(action==='title'&&!pid){
      if(Object.keys(input).length!==1||typeof input.title!=='string')throw Error('Invalid session title');
      return json(res,200,await harness.renameSession(id,input.title));
    }
    if(action==='organization'&&!pid)return json(res,200,await harness.organizeSession(id,input));
    if(action==='stashes'){
      if(pid&&Object.keys(input).length===0)return json(res,200,await harness.removeStashedPrompt(id,pid));
      if(!pid&&Object.keys(input).every(key=>['text','excerpts','localOnly','image','images'].includes(key))){
        return json(res,201,stashMetadata(await harness.stashPrompt(id,input)));
      }
      throw Error('Invalid prompt stash request');
    }
    if(action==='checkpoints'){
      if(pid==='automatic'){
        if(Object.keys(input).length!==1||typeof input.enabled!=='boolean')throw Error('Invalid automatic checkpoint setting');
        return json(res,200,await harness.setAutomaticCheckpoints(id,input.enabled));
      }
      if(pid&&Object.keys(input).length===0)return json(res,200,await harness.removeCheckpoint(id,pid));
      if(!pid&&Object.keys(input).length===1&&typeof input.label==='string')return json(res,201,await harness.saveCheckpoint(id,input.label));
      throw Error('Invalid checkpoint request');
    }
    if(action==='pull'&&pid==='issue-session'){
      const {link}=input;
      if(Object.keys(input).some(key=>key!=='link'&&key!=='worktree')||typeof link!=='string'||link.length>2048){
        throw Error('Invalid GitHub issue session request');
      }
      res.setHeader('cache-control','no-store');
      return json(res,201,await harness.createGithubIssueSession(id,input));
    }
    if(action==='pull'&&pid==='issue-link'){
      const {link,remove}=input;
      if(Object.keys(input).length!==2||typeof link!=='string'||link.length>2048||typeof remove!=='boolean'){
        throw Error('Invalid GitHub issue link request');
      }
      res.setHeader('cache-control','no-store');
      return json(res,200,await harness.setGithubIssueLink(id,link,remove));
    }
    if(action==='pull'&&pid==='drafts'){
      const {link,revision,path,side,line,page,text}=input;
      if(Object.keys(input).length!==7||typeof link!=='string'||link.length>2048)throw Error('Invalid pull request draft');
      res.setHeader('cache-control','no-store');
      return json(res,200,await harness.savePullDraft(id,link,{revision,path,side,line,page,text}));
    }
    if(action==='pull'&&pid==='viewed'){
      if(Object.keys(input).length!==5||!Object.hasOwn(input,'link')||typeof input.link!=='string'||input.link.length>2048
        ||typeof input.revision!=='string'||!Object.hasOwn(input,'page')||!Object.hasOwn(input,'path')||!Object.hasOwn(input,'viewed')){
        throw Error('Invalid pull request file');
      }
      res.setHeader('cache-control','no-store');
      return json(res,200,await harness.markPullFile(id,input));
    }
    if(action==='pull'&&pid==='watch'){
      if(Object.keys(input).some(key=>key!=='enabled'&&key!=='link')||typeof input.enabled!=='boolean'
        ||input.link!==undefined&&(typeof input.link!=='string'||!input.link||input.link.length>2048))throw Error('Invalid pull request watch request');
      return json(res,200,await harness.setPullWatch(id,input.enabled,input.link));
    }
    if(action==='pull'&&pid==='link'){
      const {link,revision,remove}=input;
      if(Object.keys(input).length!==2||typeof link!=='string'||link.length>2048
        ||(remove===true?revision!==undefined:remove!==undefined||typeof revision!=='string'||!pullRevision.test(revision))){
        throw Error('Invalid pull request link request');
      }
      res.setHeader('cache-control','no-store');
      return json(res,200,await harness.setPullLink(id,remove?{link,remove:true}:{link,revision}));
    }
    if(action==='pull'&&pid==='worktree'){
      if(Object.keys(input).some(key=>!['link','revision','name','branch'].includes(key))
        ||typeof input.link!=='string'||input.link.length>2048||typeof input.revision!=='string'||!pullRevision.test(input.revision)
        ||typeof input.name!=='string'||Object.hasOwn(input,'branch')&&typeof input.branch!=='string')throw Error('Invalid pull request worktree request');
      res.setHeader('cache-control','no-store');
      return json(res,201,await harness.createPullSession(id,input));
    }
    if(action==='git'&&pid==='draft-commit' || action==='pull'&&['draft-creation','guide'].includes(pid || '')){
      const keys=action==='git'?[]:pid==='guide'?['link','revision']:['repository','headRepository','base'];
      if(Object.keys(input).length!==keys.length || keys.some(key=>!Object.hasOwn(input,key)) || new URL(req.url!,'http://x').searchParams.size)throw Error('Invalid Git draft request');
      res.setHeader('cache-control','no-store');
      const controller=new AbortController(), abort=()=>controller.abort();
      res.once('close',abort);
      if(res.destroyed)abort();
      try {
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30_000)]);
        if(pid==='guide'){
          if(typeof input.link!=='string'||input.link.length>2048||typeof input.revision!=='string')throw Error('Invalid pull request guide request');
          return json(res,200,await harness.writePullGuide(id,input.link,input.revision,signal));
        }
        const draft=action==='git'?await harness.draftCommitMessage(id,signal)
          :await harness.draftPullCreation(id,{repository:input.repository,headRepository:input.headRepository,base:input.base},signal);
        return json(res,200,draft);
      } finally { res.off('close',abort); }
    }
    if(action==='git'&&pid==='index'){
      const {path,action:change,hunk}=input;
      if(Object.keys(input).some(k=>!['path','action','hunk'].includes(k))||typeof path!=='string'||!path||path.length>4096
        ||change!=='stage'&&change!=='unstage'||Object.hasOwn(input,'hunk')&&(!hunk||typeof hunk!=='object'||Array.isArray(hunk)
          ||Object.keys(hunk).length!==2||typeof hunk.revision!=='string'||!Number.isSafeInteger(hunk.index))){
        throw Error('Invalid Git index request');
      }
      res.setHeader('cache-control','no-store');
      return json(res,200,await harness.updateIndex(id,path,change,hunk));
    }
    if(action==='git'&&pid==='worktree'){
      if(Object.keys(input).some(k=>!['name','start','base','branch','attach','carryEdits'].includes(k))||typeof input.name!=='string'||typeof input.start!=='string'
        ||Object.hasOwn(input,'base')&&typeof input.base!=='string'||Object.hasOwn(input,'branch')&&typeof input.branch!=='string'
        ||Object.hasOwn(input,'attach')&&input.attach!==true||Object.hasOwn(input,'carryEdits')&&input.carryEdits!==true)throw Error('Invalid worktree request');
      return json(res,201,await harness.createWorktree(id,input));
    }
    if(action==='side-chat'){
      if(pid||Object.keys(input).some(key=>key!=='text'&&key!=='localOnly')||typeof input.text!=='string')throw Error('Invalid side chat request');
      return json(res,201,await harness.sideChat(id,input.text,input.localOnly));
    }
    if(action==='rewind'){
      if(Object.keys(input).length!==1||!Number.isSafeInteger(input.revision)||input.revision<1||pid&&!/^[0-9a-f-]{36}$/.test(pid))throw Error('Invalid rewind request');
      if(!pid)return json(res,201,await harness.recoverRewind(id,input.revision));
      return json(res,200,await harness.rewind(id,pid,input.revision));
    }
    if(action==='fork'){
      if(pid||Object.keys(input).some(k=>!['turnId','before','worktree'].includes(k))||typeof input.turnId!=='string'||!/^[0-9a-f-]{36}$/.test(input.turnId)
        ||Object.hasOwn(input,'before')&&input.before!==true)throw Error('Invalid fork request');
      const {turnId,...options}=input;
      return json(res,201,await harness.fork(id,turnId,options));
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
    if(action==='messages'){
      const {text,image,images,localOnly,chatReferences,...extra}=input;
      if(Object.keys(extra).length || image!==undefined&&(typeof image!=='string'||images!==undefined) || images!==undefined&&!Array.isArray(images)) throw Error('Invalid message');
      return json(res,202,{ok:true,...await harness.send(id,text,images??image,localOnly,chatReferences)});
    }
    if(action==='context-reset'){
      if(pid||Object.keys(input).length)throw Error('Invalid agent session reset');
      return json(res,200,await harness.resetContext(id));
    }
    if(action==='compact'){
      if(pid||Object.keys(input).length)throw Error('Invalid compact request');
      res.setHeader('cache-control','no-store');
      return json(res,200,await harness.compact(id));
    }
    if(action==='steer'){
      if(!pid||!/^[0-9a-f-]{36}$/.test(pid)||Object.keys(input).some(k=>k!=='text'&&k!=='localOnly'))throw Error('Invalid steering message');
      const ok=await harness.steer(id,pid,input.text,input.localOnly);
      return ok?json(res,200,{ok:true}):json(res,409,{error:input.localOnly?'A local model must be running this turn to steer with local-only content.':'This turn could not accept the follow-up. Send it as a new message or try again.'});
    }
    if(action==='steer-queued'){
      const turn=/^[0-9a-f-]{36}$/;
      if(!pid||!turn.test(pid)||Object.keys(input).length!==1||typeof input.turnId!=='string'||!turn.test(input.turnId))throw Error('Invalid queued steering request');
      const ok=await harness.steerQueued(id,input.turnId,pid);
      return ok?json(res,200,{ok:true}):json(res,409,{error:'This turn could not accept the queued message.'});
    }
    if(action==='config'||!action)return json(res,200,await harness.update(id,input));
    if(action==='send-next-queued'){
      if(!pid||!/^[0-9a-f-]{36}$/.test(pid)||Object.keys(input).length)throw Error('Invalid queued message');
      return await harness.sendNextQueued(id,pid)?json(res,200,{ok:true}):json(res,409,{error:'The first paused message changed or a turn is running.'});
    }
    if(action==='resume-queue'){
      if(pid||Object.keys(input).length)throw Error('Invalid queue resume');
      return json(res,200,await harness.resumeQueue(id));
    }
    if(action==='interrupt'){if(Object.keys(input).length)throw Error('Invalid interrupt');await harness.interrupt(id);return json(res,200,{ok:true});}
    if(action==='permissions'&&pid){if(Object.keys(input).some(k=>k!=='decision'))throw Error('Invalid permission');await harness.permission(id,pid,input.decision);return json(res,200,{ok:true});}
    return json(res,404,{error:'Not found'});
  }catch(e){return json(res,(e as Error).message==='Session not found'?404:400,{error:(e as Error).message});}
}
