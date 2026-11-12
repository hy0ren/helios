import { randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, stat, writeFile, unlink } from 'node:fs/promises';
import { dirname, relative, isAbsolute } from 'node:path';
import type { Team, Teams } from './teams.ts';
import { taskKind } from './propose.ts';
import type { Vault, Sensitivity, Note } from '../vault.ts';
import type { Index } from '../index-db.ts';
import type { EventLog } from '../log.ts';
import { COLLECTIONS } from '../collections.ts';
import type { HarnessEvent, SessionEvent, WireEvent } from './events.ts';
export type { HarnessEvent, WireEvent } from './events.ts';
export type Choice = 'Auto' | 'Claude' | 'Codex' | 'Local general' | 'Local coder';
export type Mode = 'default' | 'acceptEdits' | 'plan';
export type Effort = 'low' | 'medium' | 'high';
const efforts: Effort[] = ['low', 'medium', 'high'];
export interface HarnessConfig { id: string; cwd: string; dirs: readonly string[]; backend: Choice; mode: Mode; sensitivity: Sensitivity; effort?: Effort; team?: string; noninteractive?: boolean }
export type PermissionCall = Omit<Extract<HarnessEvent, {t:'permission'}>, 't'>;
export type Decision = 'allow' | 'always' | 'deny';
export interface HistoryMessage {
  role: 'user' | 'assistant' | 'tool'; text: string;
  toolCall?: {id:string;name:string;input:unknown}; toolCallId?:string; name?:string;
}
export interface HarnessContext {
  signal: AbortSignal; session: Readonly<HarnessConfig>;
  history: readonly Readonly<HistoryMessage>[];
  runTool(name: string, input: unknown): Promise<unknown>;
  emit(event: HarnessEvent): Promise<void>;
  getSensitivity(): Sensitivity;
  waitPermission(call: PermissionCall): Promise<Decision>;
  readNote(path: string): Promise<Note>;
  updateSensitivity(level: Sensitivity): Promise<void>;
  denied(name: string): void;
}
export interface Backend { turn(history: readonly WireEvent[], text: string, ctx: HarnessContext): AsyncIterable<HarnessEvent>; close(): void | Promise<void> }
interface Dependencies {
  vault: Vault; index: Pick<Index,'upsert'>; log: EventLog; dataDir: string;
  backendFactory?: (config: Readonly<HarnessConfig>) => Backend | Promise<Backend>;
  runTool?: (name: string,input: unknown,ctx: HarnessContext) => Promise<unknown>;
  rememberPermission?: (call: PermissionCall,config: Readonly<HarnessConfig>) => Promise<void>;
  canonicalizeDirs?: (cwd: string,dirs: string[]) => Promise<string[]>;
  teams?: Pick<Teams,'get'|'list'|'save'|'setModel'>;
  propose?: (task: string, cwd: string) => Promise<{ team: Team; why: string[] }>;
}
type Message = {id:string;text:string;at:string};
type RecordLine = {kind:'config';config:HarnessConfig;title:string} | {kind:'message';message:Message} | {kind:'event';event:WireEvent} | {kind:'clear'};
interface Session {config:HarnessConfig;title:string;updatedAt:string;path:string;records:RecordLine[];events:WireEvent[];messages:Message[];queue:Message[];state:'thinking'|'running'|'waiting'|'idle';listeners:Set<(e:WireEvent)=>void>;active?:{id:string;controller:AbortController;backend?:Backend;denied:string[];failed:boolean;permission?:{call:PermissionCall;config:Readonly<HarnessConfig>;resolve:(d:Decision)=>void}}}
const choices = ['Auto','Claude','Codex','Local general','Local coder'];
const levels = ['cloud','summary','local'];
const escapeBody = (s:string) => s.replace(/^(\\*#)/gm,'\\$1');
function validRecoveredEvent(e:any,seq:number,ids:Set<string>):boolean {
  if(!e||typeof e!=='object'||Array.isArray(e)||e.seq!==seq||!ids.has(e.turnId))return false;
  switch(e.t){
    case 'user':case 'text':return typeof e.v==='string';
    case 'tool_call':return typeof e.id==='string'&&typeof e.name==='string'&&['read','write','exec'].includes(e.risk)&&Object.hasOwn(e,'input');
    case 'tool_result':return typeof e.id==='string'&&typeof e.ok==='boolean'&&typeof e.summary==='string'&&(e.diff===undefined||typeof e.diff==='string');
    case 'permission_resolved':return typeof e.id==='string'&&['allow','always','deny'].includes(e.decision);
    case 'permission':return typeof e.id==='string'&&typeof e.name==='string'&&typeof e.reason==='string'&&Object.hasOwn(e,'input');
    case 'status':return ['thinking','running','waiting','idle'].includes(e.state);
    case 'backend':return typeof e.target==='string'&&typeof e.reason==='string';
    case 'approval':return typeof e.id==='string'&&typeof e.action==='string'&&typeof e.detail==='string';
    case 'error':return typeof e.message==='string';
    case 'done':return (e.outcome===undefined||['success','error','permission_denied','interrupted'].includes(e.outcome))&&(e.deniedTools===undefined||Array.isArray(e.deniedTools)&&e.deniedTools.every((n:unknown)=>typeof n==='string'));
    default:return false;
  }
}
export async function createHarness(deps: Dependencies) {
  const sessions = new Map<string,Session>(); const tasks=new Set<Promise<void>>(); const cleanups=new Set<Promise<void>>(); const backendClosures=new WeakMap<Backend,Promise<void>>(); let closed=false; let chain:Promise<unknown>=Promise.resolve();
  const mutate = <T>(fn:()=>Promise<T>):Promise<T> => {const p=chain.then(fn);chain=p.catch(()=>{});return p;};
  const getSession=(id:string)=>{const s=sessions.get(id);if(!s)throw Error('Session not found');return s;};
  const snapshot=(s:Session)=>Object.freeze({...s.config,dirs:Object.freeze([...s.config.dirs])});
  const summary=(s:Session)=>({...snapshot(s),title:s.title,updatedAt:s.updatedAt,pendingPermissionId:s.active?.permission?.call.id,state:s.state==='idle'&&(s.active||s.queue.length)?'thinking':s.state});
  function closeBackend(backend?:Backend):Promise<void> {
    if(!backend)return Promise.resolve();
    const existing=backendClosures.get(backend);if(existing)return existing;
    const cleanup=Promise.resolve().then(()=>backend.close());backendClosures.set(backend,cleanup);cleanups.add(cleanup);
    void cleanup.then(()=>cleanups.delete(cleanup),()=>cleanups.delete(cleanup));return cleanup;
  }
  async function save(s:Session, event?: WireEvent) {
    const file=await deps.vault.resolve(`System/Harness/${s.config.id}.jsonl`); await mkdir(dirname(file),{recursive:true,mode:0o700});
    const events = event ? [...s.events, event] : s.events;
    const records = event ? [...s.records, {kind:'event',event}] : s.records;
    let body='';
    for(const m of s.messages){
      body+=`### Daniel · ${m.at}\n\n${escapeBody(m.text)}\n\n`;
      const turnEvents=events.filter(e=>e.turnId===m.id); let reply='';
      for(const e of turnEvents){if(e.t==='text')reply+=e.v;else if(e.t==='tool_call')reply+=`\n> Tool: ${e.name}\n`;else if(e.t==='tool_result')reply+=`\n> ${e.ok?'Done':'Failed'}: ${e.summary}\n`;else if(e.t==='error')reply+=`\n> ${e.message}\n`;}
      if(turnEvents.length)body+=`### Helios · ${m.at} · ${s.config.backend}\n\n${escapeBody(reply)}\n\n`;
    }
    const temp=`${file}.tmp-${randomUUID()}`;
    try {
      await writeFile(temp,records.map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx',mode:0o600});
      const note=await deps.vault.write(s.path,{id:s.config.id,type:'harness',title:s.title,cwd:s.config.cwd,dirs:[...s.config.dirs],backend:s.config.backend,mode:s.config.mode,effort:s.config.effort??'medium',...(s.config.team?{team:s.config.team}:{}),sensitivity:s.config.sensitivity,source:{kind:'user',ref:s.config.id}},body);
      await rename(temp,file);
      try { deps.index.upsert('chats',COLLECTIONS.chats.toRecord(note),note); }
      catch { console.error('helios: could not index harness session', s.config.id); }
    } catch(e){await unlink(temp).catch(()=>{});throw e;}
  }
  async function emit(s:Session,event:SessionEvent,turnId:string) {
    const wire={...event,seq:s.events.length+1,turnId} as WireEvent;
    await save(s,wire);
    s.events.push(wire);s.records.push({kind:'event',event:wire});if(event.t==='status')s.state=event.state;for(const fn of s.listeners){try{fn(structuredClone(wire));}catch{}}
    if(event.t==='tool_call'||event.t==='tool_result')await deps.log.append({type:'run',agent:'Helios',title:'Harness tool step',outcome:event.t==='tool_call'?'run':event.ok?'done':'fail',link:['Chat',s.config.id]});
    return wire;
  }
  async function validate(raw:any,previous?:HarnessConfig):Promise<HarnessConfig> {
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!(previous?['backend','mode','dirs','effort','team']:['cwd','backend','mode','dirs','effort','team','noninteractive']).includes(k))||(!previous&&raw.noninteractive!==undefined&&typeof raw.noninteractive!=='boolean'))throw Error('Invalid harness config');
    const c={...previous,...raw};
    if(typeof c.cwd!=='string'||!isAbsolute(c.cwd)||!choices.includes(c.backend)||!['default','acceptEdits','plan'].includes(c.mode)||(c.effort!==undefined&&!efforts.includes(c.effort))||(c.team!==undefined&&(typeof c.team!=='string'||(c.team!==''&&!/^[a-z0-9][a-z0-9-]{0,40}$/.test(c.team))))||!Array.isArray(c.dirs??[])||(c.dirs??[]).length>32||(c.dirs??[]).some((d:any)=>typeof d!=='string'||!isAbsolute(d)))throw Error('Invalid harness config');
    if(previous&&c.cwd!==previous.cwd)throw Error('Working folder is immutable');
    const cwd=await realpath(c.cwd);if(!(await stat(cwd)).isDirectory())throw Error('Invalid working folder');
    const dirs=deps.canonicalizeDirs?await deps.canonicalizeDirs(cwd,c.dirs??[]):await Promise.all((c.dirs??[]).map(async(d:string)=>{const p=await realpath(d);if(!(await stat(p)).isDirectory())throw Error('Invalid added directory');return p;}));
    let sensitivity: Sensitivity=previous?.sensitivity??'cloud';
    for(const p of [cwd,...dirs]){const rel=relative(deps.vault.root,p);if(!rel.startsWith('..')&&!isAbsolute(rel)){const level=await deps.vault.sensitivityFor(`${rel}/.harness-sensitivity.md`);if(levels.indexOf(level)>levels.indexOf(sensitivity))sensitivity=level;}}
    if(sensitivity==='local'&&['Claude','Codex'].includes(c.backend))throw Error('Local session cannot use cloud backend');
    if(c.team){if(!deps.teams)throw Error('Teams unavailable');await deps.teams.get(c.team);}
    return {id:previous?.id??`chat-${randomUUID()}`,cwd,dirs:[...new Set(dirs)] as string[],backend:c.backend,mode:c.mode,sensitivity,effort:c.effort??'medium',...(c.team?{team:c.team}:{}),...(c.noninteractive?{noninteractive:true}:{})};
  }
  async function pump(s:Session) {
    if(closed||s.active||!s.queue.length)return;
    const m=s.queue.shift()!; const active={id:m.id,controller:new AbortController(),denied:[],failed:false} as NonNullable<Session['active']>;s.active=active;
    const config=snapshot(s); const current=()=>!closed&&s.active===active&&!active.controller.signal.aborted;
    const publish=(e:HarnessEvent)=>mutate(async()=>{if(!['text','tool_call','tool_result','permission','approval','status','backend','error','done'].includes(e.t))throw Error('Invalid backend event');if(current()){if(e.t==='error')active.failed=true;await emit(s,e,m.id);}});
    // A team session's turns are its runs: team proposals (Task 11) rank teams by how these went.
    const teamRun=async(outcome:string)=>{if(config.team)await deps.log.append({type:'team-run',team:config.team,kind:taskKind(m.text),outcome}).catch(()=>{});};
    const priorMessages=s.messages.slice(0,s.messages.indexOf(m));
    const priorIds=new Set(priorMessages.map(message=>message.id));
    const eventHistory=structuredClone(s.events.filter(e=>priorIds.has(e.turnId)));
    const history:HistoryMessage[]=[];
    for(const prior of priorMessages){
      history.push({role:'user',text:prior.text});
      for(const e of s.events.filter(e=>e.turnId===prior.id)){
        if(e.t==='text')history.push({role:'assistant',text:e.v});
        if(e.t==='tool_call')history.push({role:'assistant',text:'',toolCall:{id:e.id,name:e.name,input:structuredClone(e.input)}});
        if(e.t==='tool_result'){const call=s.events.find(call=>call.t==='tool_call'&&call.turnId===e.turnId&&call.id===e.id);history.push({role:'tool',text:e.summary,toolCallId:e.id,name:call?.t==='tool_call'?call.name:undefined});}
      }
    }
    const ctx:HarnessContext={signal:active.controller.signal,session:config,history:Object.freeze(history.map(value=>Object.freeze(value))),emit:publish,getSensitivity:()=>s.config.sensitivity,denied:name=>{if(typeof name==='string'&&!active.denied.includes(name))active.denied.push(name);},
      runTool:async(name,input)=>{if(!current())throw Error('Turn interrupted');if(!deps.runTool)throw Error('Tools unavailable');return deps.runTool(name,input,ctx);},
      waitPermission:async(call)=>{
        const {answer} = await mutate(async () => {
          if(!current()||active.permission)throw Error('Permission unavailable');
          // Print mode never leaves an unanswered prompt: asking is refusing.
          if(config.noninteractive){ctx.denied(call?.name);return {answer:'deny' as const};}
          if(typeof call?.id!=='string'||s.events.some(e=>e.t==='permission'&&e.id===call.id))throw Error('Permission id reused');
          let resolve!:(d:Decision)=>void;
          const answer=new Promise<Decision>(r=>resolve=r);
          await emit(s,{t:'permission',...call},m.id);
          active.permission={call:structuredClone(call),config,resolve};
          await emit(s,{t:'status',state:'waiting'},m.id);
          return {answer};
        });
        return answer;
      },
      updateSensitivity:level=>mutate(async()=>{if(!levels.includes(level))throw Error('Invalid sensitivity');if(!current())throw Error('Turn interrupted');if(levels.indexOf(level)>levels.indexOf(s.config.sensitivity)){s.config={...s.config,sensitivity:level};s.records.push({kind:'config',config:s.config,title:s.title});await save(s);}}),
      readNote:async path=>{const level=await deps.vault.sensitivityFor(path);await ctx.updateSensitivity(level);if(config.sensitivity!==level&&levels.indexOf(level)>levels.indexOf(config.sensitivity))throw Error('Sensitivity changed; start a new turn');return deps.vault.read(path);},
    };
    try {
      await publish({t:'status',state:'thinking'});
      if(!current())return;
      const backend=await (deps.backendFactory?.(config)??Promise.reject(Error('Harness backend unavailable')));active.backend=backend;
      if(!current()){await closeBackend(backend);return;}
      for await(const event of backend.turn(eventHistory,m.text,ctx)){
        if(!current())break;
        if((event as any).t==='user')throw Error('Backend cannot emit user events');
        if(event.t==='permission'){await ctx.waitPermission(event);continue;}
        if(event.t==='done'||event.t==='status'&&event.state==='idle')continue;
        await publish(event);
      }
      if(current()){const outcome=active.failed?'error':active.denied.length?'permission_denied':'success';await publish({t:'done',outcome,...(active.denied.length?{deniedTools:[...active.denied]}:{})});await teamRun(outcome);}
    } catch(e){if(current()){await publish({t:'error',message:(e as Error).message});await publish({t:'done',outcome:'error',...(active.denied.length?{deniedTools:[...active.denied]}:{})});await teamRun('error');}}
    finally {
      void closeBackend(active.backend).catch(()=>{});
      await mutate(async()=>{if(!closed&&s.active===active){if(active.permission){await emit(s,{t:'permission_resolved',id:active.permission.call.id,decision:'deny'},m.id);active.permission.resolve('deny');}s.active=undefined;await emit(s,{t:'status',state:'idle'},m.id);}});
      start(s);
    }
  }
  function start(s:Session) {const task=pump(s);tasks.add(task);void task.then(()=>tasks.delete(task),()=>tasks.delete(task));}
  for(const note of await deps.vault.list('Chats')) {
    if(note.fm.type!=='harness'||!/^chat-[0-9a-f-]{36}$/.test(note.fm.id))continue;
    const records:RecordLine[]=[];const raw=await readFile(await deps.vault.resolve(`System/Harness/${note.fm.id}.jsonl`),'utf8').catch((e)=>{if(e.code==='ENOENT')return '';throw e;});
    const recoveredIds=new Set<string>();let nextSeq=1;
    for(const line of raw.split('\n')){try{
      const r=JSON.parse(line);if(!r||typeof r!=='object'||Array.isArray(r))continue;
      if(r.kind==='clear'){records.push(r);continue;}
      if(r.kind==='config'){
        const c=r.config;
        if(c&&typeof c==='object'&&c.id===note.fm.id&&typeof r.title==='string'&&typeof c.cwd==='string'&&isAbsolute(c.cwd)&&Array.isArray(c.dirs)&&c.dirs.every((d:unknown)=>typeof d==='string'&&isAbsolute(d))&&choices.includes(c.backend)&&['default','acceptEdits','plan'].includes(c.mode)&&levels.includes(c.sensitivity)&&(c.effort===undefined||efforts.includes(c.effort))&&(c.team===undefined||(typeof c.team==='string'&&/^[a-z0-9][a-z0-9-]{0,40}$/.test(c.team)))&&(c.noninteractive===undefined||typeof c.noninteractive==='boolean'))records.push(r);
      }else if(r.kind==='message'){
        const m=r.message;
        if(m&&typeof m==='object'&&typeof m.id==='string'&&/^[0-9a-f-]{36}$/.test(m.id)&&!recoveredIds.has(m.id)&&typeof m.text==='string'&&m.text.trim()&&m.text.length<=200_000&&typeof m.at==='string'&&Number.isFinite(Date.parse(m.at))){records.push(r);recoveredIds.add(m.id);}
      }else if(r.kind==='event'&&validRecoveredEvent(r.event,nextSeq,recoveredIds)){records.push(r);nextSeq++;}
    }catch{}}

    const configs=records.filter(r=>r.kind==='config');if(!configs.length)continue;const latest=configs.at(-1) as Extract<RecordLine,{kind:'config'}>;
    const events=records.filter(r=>r.kind==='event').map(r=>(r as any).event) as WireEvent[];
    const s:Session={config:latest.config,title:latest.title,updatedAt:'',path:note.path,records,events,messages:records.filter(r=>r.kind==='message').map(r=>(r as any).message),queue:[],state:'idle',listeners:new Set()};s.updatedAt=s.messages.at(-1)?.at??(typeof note.fm.updated==='string'?note.fm.updated:'');sessions.set(s.config.id,s);
    const unfinished=s.messages.filter(m=>!events.some(e=>e.turnId===m.id&&e.t==='status'&&e.state==='idle'));
    for(const m of unfinished){
      // Replay in journal order: each resolution closes the latest open prompt with that id.
      const open:string[]=[];
      for(const e of events){if(e.turnId!==m.id)continue;if(e.t==='permission')open.push(e.id);else if(e.t==='permission_resolved'){const i=open.lastIndexOf(e.id);if(i>=0)open.splice(i,1);}}
      for(const pid of open)await emit(s,{t:'permission_resolved',id:pid,decision:'deny'},m.id);
      await emit(s,{t:'error',message:'Turn interrupted by brain restart; send a new message to resume'},m.id);await emit(s,{t:'done',outcome:'interrupted'},m.id);await emit(s,{t:'status',state:'idle'},m.id);}
    await save(s);
  }
  return {
    create:(raw:{cwd:string;backend:Choice;mode:Mode;dirs?:string[];effort?:Effort;team?:string})=>mutate(async()=>{if(closed)throw Error('Harness closed');const config=await validate(raw);const s:Session={config,title:'New harness session',updatedAt:new Date().toISOString(),path:`Chats/${new Date().toISOString().slice(0,10)}-${config.id}.md`,records:[],events:[],messages:[],queue:[],state:'idle',listeners:new Set()};s.records.push({kind:'config',config,title:s.title});await save(s);sessions.set(config.id,s);return {id:config.id};}),
    list:()=>[...sessions.values()].map(summary),teams:async()=>deps.teams?await deps.teams.list():[],
    // A proposal is saved as the team "proposal": Daniel can change its members' models, then use it like any team.
    propose:async(task:string,cwd:string)=>{if(!deps.propose||!deps.teams)throw Error('Teams unavailable');if(typeof task!=='string'||!task.trim()||task.length>20_000)throw Error('Describe the task');const p=await deps.propose(task,cwd);const team=await deps.teams.save({...p.team,name:'proposal'},`Proposed for: ${task.slice(0,500)}\n\nWhy:\n${p.why.map(w=>`- ${w}`).join('\n')}\n`);return {team,why:p.why};},
    setTeamModel:async(name:string,who:string,model:string)=>{if(!deps.teams)throw Error('Teams unavailable');return deps.teams.setModel(name,who,model);},get:(id:string)=>summary(getSession(id)),
    update:(id:string,patch:Partial<Pick<HarnessConfig,'backend'|'mode'|'dirs'|'effort'|'team'>>)=>mutate(async()=>{const s=getSession(id);
      // A model or effort switch is safe mid-turn (the running turn keeps its frozen config); mode and folders change authority, so they wait.
      const onlyBackend=patch&&typeof patch==='object'&&!Array.isArray(patch)&&Object.keys(patch).length>=1&&Object.keys(patch).every(k=>k==='backend'||k==='effort'||k==='team');
      if((s.active||s.queue.length)&&!onlyBackend)throw Error('Wait for the turn to finish or interrupt before changing mode or folders');s.config=await validate(patch,s.config);s.records.push({kind:'config',config:s.config,title:s.title});await save(s);return summary(s);}),
    send:async(id:string,text:string):Promise<{turnId:string}>=>{
      const turnId=await mutate(async()=>{
        if(closed||typeof text!=='string'||!text.trim()||text.length>200_000)throw Error('Invalid harness message');
        const s=getSession(id), m={id:randomUUID(),text,at:new Date().toISOString()};
        const {title,updatedAt}=s, recordCount=s.records.length;
        s.messages.push(m);s.updatedAt=m.at;s.records.push({kind:'message',message:m});
        if(s.messages.length===1){s.title=text.trim().slice(0,100);s.records.push({kind:'config',config:s.config,title:s.title});}
        try { await emit(s,{t:'user',v:text},m.id); }
        catch(error){s.messages.pop();s.records.length=recordCount;s.title=title;s.updatedAt=updatedAt;throw error;}
        s.queue.push(m);
        return m.id;
      });
      start(getSession(id));return {turnId};
    },
    events:(id:string,after=0)=>{if(!Number.isSafeInteger(after)||after<0)throw Error('Invalid event cursor');return structuredClone(getSession(id).events.filter(e=>e.seq>after));},
    subscribe:(id:string,fn:(e:WireEvent)=>void)=>{const s=getSession(id);s.listeners.add(fn);return ()=>s.listeners.delete(fn);},
    permission:(id:string,pid:string,decision:Decision)=>mutate(async()=>{if(!['allow','always','deny'].includes(decision))throw Error('Invalid decision');const s=getSession(id),p=s.active?.permission;if(!p||p.call.id!==pid)throw Error('Permission not pending');if(decision==='always'){if(!deps.rememberPermission)throw Error('Persistent permission unavailable');await deps.rememberPermission(p.call,p.config);}await emit(s,{t:'permission_resolved',id:pid,decision},s.active!.id);s.active!.permission=undefined;p.resolve(decision);await emit(s,{t:'status',state:'running'},s.active!.id);}),
    interrupt:(id:string)=>mutate(async()=>{const s=getSession(id),a=s.active;const queued=s.queue.splice(0);if(a){if(a.permission){await emit(s,{t:'permission_resolved',id:a.permission.call.id,decision:'deny'},a.id);a.permission.resolve('deny');a.permission=undefined;}a.controller.abort();s.active=undefined;void closeBackend(a.backend).catch(()=>{});}s.records.push({kind:'clear'});for(const m of queued){await emit(s,{t:'error',message:'Queued message cancelled by interrupt'},m.id);await emit(s,{t:'done',outcome:'interrupted'},m.id);await emit(s,{t:'status',state:'idle'},m.id);}if(a){await emit(s,{t:'error',message:'Turn interrupted'},a.id);await emit(s,{t:'done',outcome:'interrupted'},a.id);await emit(s,{t:'status',state:'idle'},a.id);}else await save(s);}),
    close:async()=>{
      closed=true;
      const results=await Promise.allSettled([...sessions.values()].map(s=>mutate(async()=>{
        const a=s.active;
        if(a){
          a.controller.abort();
          void closeBackend(a.backend).catch(()=>{});
          s.active=undefined;
          if(a.permission){
            try{await emit(s,{t:'permission_resolved',id:a.permission.call.id,decision:'deny'},a.id);}
            finally{a.permission.resolve('deny');}
          }
          if(!s.events.some(e=>e.turnId===a.id&&e.t==='done')){
            await emit(s,{t:'error',message:'Turn interrupted by brain shutdown'},a.id);
            await emit(s,{t:'done',outcome:'interrupted'},a.id);
          }
          await emit(s,{t:'status',state:'idle'},a.id);
        }
      })));
      await Promise.allSettled([...tasks]);await Promise.allSettled([...cleanups]);await chain;
      const failed=results.find(r=>r.status==='rejected');
      if(failed?.status==='rejected')throw failed.reason;
    },
  };
}
export type Harness = Awaited<ReturnType<typeof createHarness>>;
