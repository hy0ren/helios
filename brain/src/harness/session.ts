import { randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, stat, writeFile, unlink } from 'node:fs/promises';
import { dirname, relative, isAbsolute, join } from 'node:path';
import type { Team, Teams } from './teams.ts';
import { taskKind } from './propose.ts';
import type { Vault, Sensitivity, Note } from '../vault.ts';
import type { Index } from '../index-db.ts';
import type { EventLog } from '../log.ts';
import { COLLECTIONS } from '../collections.ts';
import type { HarnessEvent, Outcome, SessionEvent, WireEvent } from './events.ts';
import { captureGitCheckpoint, createGitWorktree, githubPullCheckout, gitReview, linkedProjectRoot, updateGitCheckpointRef, type GitCheckpoint, type GitQuery, type WorktreeRequest } from './git-review.ts';
import { githubPullTarget, pullRevision, type createGithubPullReview, type PullPart } from './pull-review.ts';
import { checkpointLabel, checkpointStore } from './checkpoints.ts';
import { inside, protectedRoots, resolve as resolveProjectPath } from './scope.ts';
import { promptStashStore } from './prompt-stash.ts';
import { projectFiles, type ProjectFileQuery } from './tools/filesystem.ts';
export type { HarnessEvent, WireEvent } from './events.ts';
import { EXTERNAL, isExternal, refusal, type External } from './backends/external.ts';
import { GONE } from './tools/task.ts';
export type Choice = 'Auto' | 'Claude' | 'Codex' | 'Local general' | 'Local coder' | 'Free' | External;
export type Mode = 'default' | 'acceptEdits' | 'plan';
export type Effort = 'low' | 'medium' | 'high';
type CreateSession = { cwd: string; backend: Choice; mode: Mode; dirs?: string[]; effort?: Effort; team?: string; noninteractive?: boolean };
type NewSessionWorktree = { name: string; branch?: string; carryEdits?: true };
type ForkWorktree = NewSessionWorktree & { checkpoint?: string };
function checkedSessionWorktree(value: unknown, fork = false): ForkWorktree {
  const worktree = value as ForkWorktree;
  if(!worktree||typeof worktree!=='object'||Array.isArray(worktree)||Object.keys(worktree).some(k=>!['name','branch','carryEdits'].includes(k)&&!(fork&&k==='checkpoint'))
    ||typeof worktree.name!=='string'||Object.hasOwn(worktree,'branch')&&typeof worktree.branch!=='string'
    ||Object.hasOwn(worktree,'carryEdits')&&worktree.carryEdits!==true
    ||Object.hasOwn(worktree,'checkpoint')&&(typeof worktree.checkpoint!=='string'||!worktree.checkpoint||worktree.carryEdits))throw Error('Invalid new session worktree');
  return worktree;
}
type Organization = { pinned: boolean; archived: boolean };
type ProjectOrganization = Organization & { folder: string };
const validOrganizationPatch = (patch: Partial<Organization>) => patch && Object.keys(patch).length === 1
  && Object.entries(patch).every(([key,value])=>(key==='pinned'||key==='archived')&&typeof value==='boolean');
const efforts: Effort[] = ['low', 'medium', 'high'];
type ForkSource = { id: string; turnId: string; omitted?: number };
type PullOrigin = { url: string; revision: string };
export interface HarnessConfig { id: string; cwd: string; dirs: readonly string[]; backend: Choice; mode: Mode; sensitivity: Sensitivity; effort?: Effort; team?: string; noninteractive?: boolean; openedBy?: string; forkedFrom?: ForkSource; autoCheckpoint?: true; pullRequest?: PullOrigin }   // openedBy: the dispatcher window that opened it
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
// The task tool's kept subagent conversations, so Daniel can talk to one (tools/task.ts).
// report: called once if a queued message is never delivered (the subagent stopped or failed first). saved/restore: its
// conversations, written with the session's records and read back on startup.
export interface Subs { roles(id: string): string[]; tell(id: string, role: string, text: string, canQueue: boolean, report: (why: 'stopped' | 'error') => void): 'queued' | 'idle' | undefined; followUp(ctx: HarnessContext, role: string, text: string): Promise<void>; saved(id: string): unknown[]; restore(id: string, list: unknown[]): void }
export interface Backend { turn(history: readonly WireEvent[], text: string, ctx: HarnessContext): AsyncIterable<HarnessEvent>; close(): void | Promise<void> }
interface Dependencies {
  vault: Vault; index: Pick<Index,'upsert'>; log: EventLog; dataDir: string;
  backendFactory?: (config: Readonly<HarnessConfig>) => Backend | Promise<Backend>;
  runTool?: (name: string,input: unknown,ctx: HarnessContext) => Promise<unknown>;
  rememberPermission?: (call: PermissionCall,config: Readonly<HarnessConfig>) => Promise<void>;
  canonicalizeDirs?: (cwd: string,dirs: string[]) => Promise<string[]>;
  teams?: Pick<Teams,'get'|'list'|'save'|'setModel'>;
  propose?: (task: string, cwd: string) => Promise<{ team: Team; why: string[] }>;
  grants?: { covers(cwd: string): Promise<boolean> };   // folders Daniel granted to the external harnesses; none without it
  subs?: Subs;
  githubPull?: ReturnType<typeof createGithubPullReview>;
}
// from: another window asked (ask_session); sub: Daniel talking to an idle subagent of this session.
type Message = {id:string;text:string;at:string;from?:{id:string;title:string};sub?:string};
type RecordLine = {kind:'config';config:HarnessConfig;title:string} | {kind:'message';message:Message} | {kind:'event';event:WireEvent} | {kind:'clear'};
interface Session {config:HarnessConfig;projectRoot?:string;organization?:Organization;title:string;customTitle?:true;updatedAt:string;path:string;records:RecordLine[];events:WireEvent[];messages:Message[];queue:Message[];state:'thinking'|'running'|'waiting'|'idle';listeners:Set<(e:WireEvent)=>void>;checkpointing?:string;active?:{id:string;controller:AbortController;backend?:Backend;denied:string[];failed:boolean;permission?:{call:PermissionCall;config:Readonly<HarnessConfig>;resolve:(d:Decision)=>void}}}
const choices = ['Auto','Claude','Codex','Local general','Local coder','Free',...EXTERNAL];
const levels = ['cloud','summary','local'];
const escapeBody = (s:string) => s.replace(/^(\\*#)/gm,'\\$1');
const LOCAL_MODELS = ['Local general','Local coder'];
const ONE_HOP = "This window is answering another window, so it can't ask one or start a subagent.";
const ONE_LEVEL = "This window was opened by another window, so it can't open or ask windows.";
const NOT_MINE = "This window didn't open that one, so it can't wait for, read or stop it.";
// A window above the reader's level keeps its title (and folder) to itself in anything a model reads: titles can hold local-only words.
export const PRIVATE_TITLE = '(local-only window)';
export const titleFor = (w:{title:string;sensitivity:Sensitivity},level:Sensitivity) => levels.indexOf(w.sensitivity)>levels.indexOf(level)?PRIVATE_TITLE:w.title;
const within = (parent:string,p:string) => p===parent||p.startsWith(parent+'/');
const subText = (e:any) => (e.t==='text'||e.t==='user')&&e.sub!==undefined;   // a subagent's conversation: shown, never the parent's context
const validPrompt = (text:unknown):text is string => typeof text==='string'&&!!text.trim()&&text.length<=200_000;
const ownPrompt = (m:Message) => !m.from&&!m.sub;
const working = (s:Session) => Boolean(s.active||s.checkpointing||s.queue.length);
const validForkSource = (value:any):value is ForkSource => value&&typeof value.id==='string'&&/^chat-[0-9a-f-]{36}$/.test(value.id)
  &&typeof value.turnId==='string'&&/^[0-9a-f-]{36}$/.test(value.turnId)
  &&(value.omitted===undefined||Number.isSafeInteger(value.omitted)&&value.omitted>0);
const validPullOrigin=(value:any):value is PullOrigin=>!!value&&typeof value.url==='string'&&!!githubPullTarget(value.url)
  &&typeof value.revision==='string'&&pullRevision.test(value.revision);
const FORK_CONTEXT_BYTES = 24_000;
type ForkTurn = {text:string;reply:string;outcome:Outcome};
function completedTurns(source:Session) {
  const done=new Map<string,Outcome>(), started=new Set<string>(), settled=new Set<string>();
  for(const e of source.events){
    if(e.t==='done')done.set(e.turnId,e.outcome??'success');
    if(e.t==='status'&&e.state==='thinking')started.add(e.turnId);
    if(e.t==='status'&&e.state==='idle')settled.add(e.turnId);
  }
  const prompts=new Map(source.messages.filter(ownPrompt).map(m=>[m.id,m]));
  return [...done].flatMap(([id,outcome])=>{
    const prompt=prompts.get(id);
    if(!prompt||!settled.has(id)||!started.has(id)&&['error','interrupted'].includes(outcome))return [];
    return [{id,text:prompt.text,outcome}];
  });
}
function forkConversation(source:Session,turnId:string,before:boolean) {
  const turns=completedTurns(source), end=turns.findIndex(m=>m.id===turnId);
  if(end<0)throw Error('Choose a completed turn in this project');
  const eligible=turns.slice(0,before?end:end+1);
  const replies=new Map(eligible.map(m=>[m.id,{chunks:[] as string[],chars:0}]));
  for(const e of source.events){
    if(e.t!=='text'||e.sub)continue;
    const reply=replies.get(e.turnId);
    if(reply){reply.chars+=e.v.length;if(reply.chars<=FORK_CONTEXT_BYTES)reply.chunks.push(e.v);}
  }
  // Reserve the newest and original requests before spending their remaining budget on replies.
  const last=eligible.length-1;
  const anchors=last>0?[eligible[last],eligible[0]]:eligible;
  const kept=new Map<string,ForkTurn>();
  let remaining=FORK_CONTEXT_BYTES;
  function keepPrompt({id,text,outcome}: (typeof turns)[number]){
    if(text.length>remaining)return;
    const turn={text,reply:'',outcome};
    const bytes=Buffer.byteLength(JSON.stringify(turn));
    if(bytes>remaining)return;
    remaining-=bytes;kept.set(id,turn);
  }
  function keepReply({id}: {id:string}){
    const turn=kept.get(id);
    const reply=replies.get(id)!;
    if(!turn||!reply.chars||reply.chars>remaining)return;
    const text=reply.chunks.join(''), bytes=Buffer.byteLength(JSON.stringify(text))-2;
    if(bytes>remaining)return;
    remaining-=bytes;turn.reply=text;
  }
  anchors.forEach(keepPrompt);anchors.forEach(keepReply);
  for(const message of eligible.slice(1,last).reverse()){keepPrompt(message);keepReply(message);}
  const context=eligible.flatMap(({id})=>kept.has(id)?[kept.get(id)!]:[]);
  const omitted=eligible.filter(({id})=>!kept.has(id)||(replies.get(id)!.chars>0&&!kept.get(id)!.reply)).length;
  return {context,omitted,...(before?{draft:turns[end].text}:{})};
}
type QueueChange = Extract<SessionEvent,{t:'queue_edited'|'queue_moved'}>;
function reviseMessages(messages:Message[],turnId:string,event:QueueChange):Message[] {
  if(event.t==='queue_edited')return messages.map(m=>m.id===turnId?{...m,text:event.text}:m);
  const at=messages.findIndex(m=>m.id===turnId), before=messages.findIndex(m=>m.id===event.before);
  if(before<0||at<=before)return messages;
  const next=messages.slice();
  const [message]=next.splice(at,1);
  next.splice(before,0,message);
  return next;
}
function validRecoveredEvent(e:any,seq:number,ids:Set<string>):boolean {
  if(!e||typeof e!=='object'||Array.isArray(e)||e.seq!==seq||!ids.has(e.turnId))return false;
  switch(e.t){
    case 'user':return typeof e.v==='string'&&(e.sub===undefined||typeof e.sub==='string')&&(e.queued===undefined||e.queued===true)&&(e.undelivered===undefined||typeof e.sub==='string'&&['stopped','error'].includes(e.undelivered))&&(e.from===undefined||typeof e.from?.id==='string'&&typeof e.from?.title==='string');
    case 'text':return typeof e.v==='string'&&(e.sub===undefined||typeof e.sub==='string');
    case 'tool_call':return typeof e.id==='string'&&typeof e.name==='string'&&['read','write','exec'].includes(e.risk)&&Object.hasOwn(e,'input');
    case 'tool_result':return typeof e.id==='string'&&typeof e.ok==='boolean'&&typeof e.summary==='string'&&(e.diff===undefined||typeof e.diff==='string')&&(e.session===undefined||typeof e.session==='string');
    case 'permission_resolved':return typeof e.id==='string'&&['allow','always','deny'].includes(e.decision);
    case 'permission':return typeof e.id==='string'&&typeof e.name==='string'&&typeof e.reason==='string'&&Object.hasOwn(e,'input');
    case 'status':return ['thinking','running','waiting','idle'].includes(e.state);
    case 'backend':return typeof e.target==='string'&&typeof e.reason==='string';
    case 'approval':return typeof e.id==='string'&&typeof e.action==='string'&&typeof e.detail==='string';
    case 'error':return typeof e.message==='string';
    case 'done':return (e.outcome===undefined||['success','error','permission_denied','interrupted'].includes(e.outcome))&&(e.deniedTools===undefined||Array.isArray(e.deniedTools)&&e.deniedTools.every((n:unknown)=>typeof n==='string'));
    case 'queue_cancelled':return true;
    case 'queue_edited':return validPrompt(e.text);
    case 'queue_moved':return e.before!==e.turnId&&ids.has(e.before);
    case 'checkpoint':return e.state==='saving'||e.state==='saved'||e.state==='failed'&&typeof e.message==='string';
    default:return false;
  }
}
export async function createHarness(deps: Dependencies) {
  const sessions = new Map<string,Session>(); const tasks=new Set<Promise<void>>(); const cleanups=new Set<Promise<void>>(); const backendClosures=new WeakMap<Backend,Promise<void>>(); let closed=false; let chain:Promise<unknown>=Promise.resolve();
  const mutate = <T>(fn:()=>Promise<T>):Promise<T> => {const p=chain.then(fn);chain=p.catch(()=>{});return p;};
  const grants=deps.grants??{covers:async()=>false};
  const getSession=(id:string)=>{const s=sessions.get(id);if(!s)throw Error('Session not found');return s;};
  const stash=promptStashStore(deps.dataDir);
  const checkpoints=checkpointStore(deps.dataDir), capturing=new Set<string>();
  const projectScope=(cwd:string)=>({cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]});
  async function persistCheckpoint(s:Session,turnId:string,label:string,snapshot:GitCheckpoint,automatic?:true) {
    const id=await requireSavedSession(s.config.id), checkpoint=randomUUID(), scope=projectScope(s.config.cwd);
    await updateGitCheckpointRef(scope,snapshot,checkpoint);
    try {
      const {saved,expired}=await checkpoints.add(id,checkpoint,turnId,label,snapshot,automatic);
      for(const old of expired)await updateGitCheckpointRef(scope,old,old.id,true).catch(()=>{});
      return saved;
    } catch(error){
      await updateGitCheckpointRef(scope,snapshot,checkpoint,true).catch(()=>{});
      throw error;
    }
  }
  const organizationPath=join(deps.dataDir,'project-organization.json');
  const organizationLimit=1000;
  const validProjectFolder=(folder:unknown):folder is string=>typeof folder==='string'&&folder.length<=4096&&!folder.includes('\0')&&isAbsolute(folder);
  async function projectOrganization():Promise<ProjectOrganization[]> {
    const text=await readFile(organizationPath,'utf8').catch(error=>{
      if(error.code==='ENOENT')return '[]';
      throw Error('Could not read project organization');
    });
    try {
      const rows=JSON.parse(text);
      if(!Array.isArray(rows)||rows.length>organizationLimit||!rows.every(row=>row&&validProjectFolder(row.folder)
        &&typeof row.pinned==='boolean'&&typeof row.archived==='boolean'))throw Error('Invalid project organization');
      return rows.map(({folder,pinned,archived})=>({folder,pinned,archived}));
    } catch { throw Error('Could not read project organization'); }
  }
  const organizeProject=(folder:string,patch:Partial<Organization>)=>mutate(async()=>{
    if(closed||!validProjectFolder(folder)||!validOrganizationPatch(patch))throw Error('Invalid project organization request');
    const rows=await projectOrganization(), index=rows.findIndex(row=>row.folder===folder);
    if(index<0&&![...sessions.values()].some(s=>(s.projectRoot||s.config.cwd)===folder))throw Error('Unknown project');
    const next={folder,pinned:false,archived:false,...rows[index],...patch};
    if(index<0) { if(next.pinned||next.archived)rows.push(next); }
    else if(next.pinned||next.archived)rows[index]=next;
    else rows.splice(index,1);
    if(rows.length>organizationLimit)throw Error('Too many organized projects');
    const temp=organizationPath+'.'+randomUUID()+'.tmp';
    try { await writeFile(temp,JSON.stringify(rows),{flag:'wx',mode:0o600});await rename(temp,organizationPath); }
    catch { await unlink(temp).catch(()=>{});throw Error('Could not save project organization'); }
    return rows;
  });
  const requireSavedSession=async(id:string)=>{
    if(closed)throw Error('Harness closed');
    const s=getSession(id);
    try { if((await stat(await deps.vault.resolve(s.path))).isFile())return id; }
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    throw Error('Session not found');
  };
  const snapshot=(s:Session)=>Object.freeze({...s.config,dirs:Object.freeze([...s.config.dirs]),...(s.config.forkedFrom?{forkedFrom:Object.freeze({...s.config.forkedFrom})}:{}),...(s.config.pullRequest?{pullRequest:Object.freeze({...s.config.pullRequest})}:{})});
  const summary=(s:Session)=>({...snapshot(s),...s.organization,...(s.projectRoot?{projectRoot:s.projectRoot}:{}),title:s.title,updatedAt:s.updatedAt,pendingPermissionId:s.active?.permission?.call.id,state:s.state==='idle'&&working(s)?'thinking':s.state,subs:deps.subs?.roles(s.config.id)??[]});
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
      body+=`### Daniel · ${m.at}\n\n${escapeBody(m.from?`From ${m.from.title}: ${m.text}`:m.sub?`To ${m.sub}: ${m.text}`:m.text)}\n\n`;
      const turnEvents=events.filter(e=>e.turnId===m.id); let reply='';
      for(const e of turnEvents){if(e.t==='text'&&e.sub===m.sub)reply+=e.v;else if(e.t==='tool_call')reply+=`\n> Tool: ${e.name}\n`;else if(e.t==='tool_result')reply+=`\n> ${e.ok?'Done':'Failed'}: ${e.summary}\n`;else if(e.t==='error')reply+=`\n> ${e.message}\n`;}
      if(turnEvents.length)body+=`### Helios · ${m.at} · ${s.config.backend}\n\n${escapeBody(reply)}\n\n`;
    }
    const temp=`${file}.tmp-${randomUUID()}`;
    // Its subagents' kept conversations ride along, as one last line rewritten with every save (restored on startup).
    const subs=deps.subs?.saved(s.config.id)??[];
    const metadata=[...(subs.length?[{kind:'subs',subs}]:[]),...(s.organization?[{kind:'organization',...s.organization}]:[]),
      ...(s.customTitle?[{kind:'customTitle'}]:[])];
    try {
      await writeFile(temp,[...records,...metadata].map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx',mode:0o600});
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
  async function changeQueue(s:Session,turnId:string,event:QueueChange) {
    const old=s.messages;
    s.messages=reviseMessages(old,turnId,event);
    try { await emit(s,event,turnId); }
    catch(error){s.messages=old;throw error;}
    s.queue=reviseMessages(s.queue,turnId,event);
    return true;
  }
  // A new turn: its message, its user event, then the queue.
  async function enqueue(s:Session,m:Message,event:SessionEvent) {
    const {title,updatedAt}=s, recordCount=s.records.length;
    s.messages.push(m);s.updatedAt=m.at;s.records.push({kind:'message',message:m});
    if(s.messages.length===1&&!s.customTitle){s.title=m.text.trim().slice(0,100);s.records.push({kind:'config',config:s.config,title:s.title});}
    try { await emit(s,event,m.id); }
    catch(error){s.messages.pop();s.records.length=recordCount;s.title=title;s.updatedAt=updatedAt;throw error;}
    s.queue.push(m);
  }
  // What an asked window said: its own text (or errors), the files it wrote, and its level, which the asker rises to.
  function answer(s:Session,turnId:string) {
    const own=s.events.filter(e=>e.turnId===turnId) as any[];
    const ok=new Set(own.filter(e=>e.t==='tool_result'&&e.ok).map(e=>e.id));
    const touched=[...new Set(own.filter(e=>e.t==='tool_call'&&e.risk==='write'&&ok.has(e.id)&&typeof e.input?.path==='string').map(e=>e.input.path as string))];
    const text=own.filter(e=>e.t==='text'&&!e.sub).map(e=>e.v).join('').trim()||own.filter(e=>e.t==='error').map(e=>e.message).join('\n');
    return {outcome:own.findLast(e=>e.t==='done')?.outcome as string|undefined,text,touched,sensitivity:s.config.sensitivity};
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
    if(sensitivity==='local'&&(['Claude','Codex','Free'].includes(c.backend)||isExternal(c.backend)))throw Error('Local session cannot use cloud backend');
    if(c.team){if(!deps.teams)throw Error('Teams unavailable');await deps.teams.get(c.team);}
    const config:HarnessConfig={id:previous?.id??`chat-${randomUUID()}`,cwd,dirs:[...new Set(dirs)] as string[],backend:c.backend,mode:c.mode,sensitivity,effort:c.effort??'medium',...(c.team?{team:c.team}:{}),...(c.noninteractive?{noninteractive:true}:{}),...(previous?.openedBy?{openedBy:previous.openedBy}:{}),...(previous?.forkedFrom?{forkedFrom:previous.forkedFrom}:{}),...(previous?.autoCheckpoint?{autoCheckpoint:true}:{}),...(previous?.pullRequest?{pullRequest:previous.pullRequest}:{})};
    const why=await refusal(config,grants);if(why)throw Error(why);
    return config;
  }
  const projectRoot=(cwd:string)=>linkedProjectRoot({cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]});
  async function inheritConfig(source:Session,cwd:string,dirs:readonly string[]) {
    const {mode,effort,backend}=source.config;
    const config=await validate({cwd,dirs,mode,effort,backend:'Local coder'});
    const level=await deps.vault.sensitivityFor(source.path);
    config.sensitivity=levels[Math.max(...[config.sensitivity,source.config.sensitivity,level].map(v=>levels.indexOf(v)))] as Sensitivity;
    if(!isExternal(backend)&&(config.sensitivity==='cloud'||LOCAL_MODELS.includes(backend)))config.backend=backend;
    return config;
  }
  const fresh=async(config:HarnessConfig):Promise<Session>=>({config,projectRoot:await projectRoot(config.cwd),title:'New harness session',updatedAt:new Date().toISOString(),path:`Chats/${new Date().toISOString().slice(0,10)}-${config.id}.md`,records:[{kind:'config',config,title:'New harness session'}],events:[],messages:[],queue:[],state:'idle',listeners:new Set()});
  const createSession=(input:CreateSession)=>mutate(async()=>{
    if(closed)throw Error('Harness closed');
    const config=await validate(input), s=await fresh(config);
    await save(s);sessions.set(config.id,s);
    return {id:config.id};
  });
  async function create(raw:CreateSession & {worktree?:NewSessionWorktree}) {
    if(!raw||!Object.hasOwn(raw,'worktree'))return createSession(raw);
    if(closed)throw Error('Harness closed');
    const {worktree,...input}=raw;
    const checkout=checkedSessionWorktree(worktree);
    if(isExternal(input.backend))throw Error('Choose an existing folder already granted to this model');
    const source=await validate(input);
    const {path}=await createGitWorktree({cwd:source.cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]}, {...checkout,start:'HEAD'});
    try { return await createSession({...input,cwd:path}); }
    catch(error){throw Error(`Worktree created at ${path}. Open that folder to retry. ${(error as Error).message}`);}
  }
  // Known ground for a dispatcher (dispatcher spec): a granted folder or a live project's folder, or inside one. The vault
  // and brain data never are, nor is a folder holding them. cwd is already resolved; project folders were when created.
  async function known(cwd:string) {
    const off=await Promise.all([deps.vault.root,deps.dataDir].map(p=>realpath(p).catch(()=>p)));
    if(off.some(p=>within(p,cwd)||within(cwd,p)))return false;
    if(await grants.covers(cwd))return true;
    for(const s of sessions.values())if(within(s.config.cwd,cwd)&&await deps.vault.read(s.path).then(()=>true,()=>false))return true;   // a trashed project no longer counts
    return false;
  }
  // wait, read and stop reach only windows this one opened.
  function owned(from:string,to:string) {
    const t=sessions.get(to);if(!t)throw Error('No window with that id. Use list_sessions.');
    if(t.config.openedBy!==from)throw Error(NOT_MINE);
    return t;
  }
  // The target's title as the asking window may see it, read when the line is written (either level can rise meanwhile).
  const nameFor=(t:Session,from:string)=>titleFor({title:t.title,sensitivity:t.config.sensitivity},sessions.get(from)?.config.sensitivity??'cloud');
  const lastTurn=(t:Session)=>t.messages.findLast(m=>!m.sub)?.id??'';
  // With a turnId, only that turn (an asking window stopping its ask): Daniel's own queued messages stay.
  const interrupt=(id:string,turnId?:string)=>mutate(async()=>{const s=getSession(id),a=turnId===undefined||s.active?.id===turnId?s.active:undefined;const queued=turnId===undefined?s.queue.splice(0):s.queue.filter(m=>m.id===turnId);if(turnId!==undefined){if(!a&&!queued.length)return;s.queue=s.queue.filter(m=>m.id!==turnId);}if(a){if(a.permission){await emit(s,{t:'permission_resolved',id:a.permission.call.id,decision:'deny'},a.id);a.permission.resolve('deny');a.permission=undefined;}a.controller.abort();s.active=undefined;void closeBackend(a.backend).catch(()=>{});}s.records.push({kind:'clear'});for(const m of queued){await emit(s,{t:'error',message:'Queued message cancelled by interrupt'},m.id);await emit(s,{t:'done',outcome:'interrupted'},m.id);await emit(s,{t:'status',state:'idle'},m.id);}if(a){await emit(s,{t:'error',message:'Turn interrupted'},a.id);await emit(s,{t:'done',outcome:'interrupted'},a.id);await emit(s,{t:'status',state:'idle'},a.id);}else await save(s);});
  const logRun=(title:string,outcome:'done'|'fail'|'cancel',detail:string,from:string)=>void deps.log.append({type:'run',agent:'Helios',title,outcome,detail,link:['Chat',from]}).catch(()=>{});
  async function pump(s:Session) {
    const claim=await mutate(async()=>{
      if(closed||s.active||s.checkpointing||!s.queue.length)return;
      const m=s.queue.shift()!;
      const active:NonNullable<Session['active']>={id:m.id,controller:new AbortController(),denied:[],failed:false};
      s.active=active;
      return {m,active,config:snapshot(s)};
    });
    if(!claim)return;
    const {m,active,config}=claim;
    const current=()=>!closed&&s.active===active&&!active.controller.signal.aborted;
    // A window tool's call and prompt carry the target window's title, so the app never looks it up: an opened window
    // is titled by its task; wait, read and stop name only windows this one opened.
    const titled=(e:any)=>{
      const t=sessions.get(e.input?.session);
      if(e.name==='open_session'&&typeof e.input?.task==='string')return {...e,title:e.input.task.trim().slice(0,100)};
      return t&&(e.name==='ask_session'||['wait_session','read_session','stop_session'].includes(e.name)&&t.config.openedBy===config.id)?{...e,title:t.title}:e;
    };
    const publish=(e:HarnessEvent)=>mutate(async()=>{if(!['text','tool_call','tool_result','permission','approval','status','backend','error','done'].includes(e.t)&&!((e as any).t==='user'&&typeof (e as any).sub==='string'))throw Error('Invalid backend event');if(current()){if(e.t==='error')active.failed=true;await emit(s,titled(e),m.id);}});
    // A team session's turns are its runs: team proposals (Task 11) rank teams by how these went.
    // An external harness's turn is logged with its tool and folder.
    const teamRun=async(outcome:string)=>{if(config.team)await deps.log.append({type:'team-run',team:config.team,kind:taskKind(m.text),outcome}).catch(()=>{});
      if(isExternal(config.backend))await deps.log.append({type:'run',agent:'Helios',title:`${config.backend} turn`,tool:config.backend,detail:config.cwd,outcome:outcome==='success'?'done':'fail',link:['Chat',config.id]}).catch(()=>{});};
    const cancelled=new Set(s.events.filter(e=>e.t==='queue_cancelled').map(e=>e.turnId));
    const priorMessages=s.messages.slice(0,s.messages.indexOf(m)).filter(message=>!cancelled.has(message.id));
    const eventHistory:WireEvent[]=[];
    const history:HistoryMessage[]=[];
    for(const prior of priorMessages){
      const own=s.events.filter(e=>e.turnId===prior.id);
      // The backend sees completed turns in execution order, with the final prompt and without UI-only edits and titles.
      for(const event of own){
        if(subText(event)||event.t==='queue_edited'||event.t==='queue_moved'||event.t==='checkpoint')continue;
        const {title:_,...e}=structuredClone(event) as WireEvent & {title?:string};
        eventHistory.push(e.t==='user'?{...e,v:prior.text}:e);
      }
      // Daniel's talk with an idle subagent reaches the orchestrator only as this note.
      if(prior.sub){history.push({role:'user',text:`Daniel talked to ${prior.sub} directly: ${own.filter(e=>e.t==='text'&&e.sub===prior.sub).map(e=>(e as {v:string}).v).join('').trim()||'(no answer)'}`});continue;}
      history.push({role:'user',text:prior.text});
      for(const e of own){
        if(e.t==='text'&&!e.sub)history.push({role:'assistant',text:e.v});
        if(e.t==='tool_call')history.push({role:'assistant',text:'',toolCall:{id:e.id,name:e.name,input:structuredClone(e.input)}});
        if(e.t==='tool_result'){const call=s.events.find(call=>call.t==='tool_call'&&call.turnId===e.turnId&&call.id===e.id);history.push({role:'tool',text:e.summary,toolCallId:e.id,name:call?.t==='tool_call'?call.name:undefined});}
      }
    }
    const ctx:HarnessContext={signal:active.controller.signal,session:config,history:Object.freeze(history.map(value=>Object.freeze(value))),emit:publish,getSensitivity:()=>s.config.sensitivity,denied:name=>{if(typeof name==='string'&&!active.denied.includes(name))active.denied.push(name);},
      // One level: an opened window never opens or asks windows. One hop: a window answering another opens and asks none,
      // and starts no subagent unless its own dispatcher is the one asking.
      runTool:async(name,input)=>{if(!current())throw Error('Turn interrupted');
        if(config.openedBy&&(name==='open_session'||name==='ask_session'))return {ok:false,output:ONE_LEVEL};
        if(m.from&&(name==='ask_session'||name==='open_session'||name==='task'&&m.from.id!==config.openedBy))return {ok:false,output:ONE_HOP};if(!deps.runTool)throw Error('Tools unavailable');return deps.runTool(name,input,ctx);},
      waitPermission:async(call)=>{
        const {answer} = await mutate(async () => {
          if(!current()||active.permission)throw Error('Permission unavailable');
          // Print mode never leaves an unanswered prompt: asking is refusing.
          if(config.noninteractive){ctx.denied(call?.name);return {answer:'deny' as const};}
          if(typeof call?.id!=='string'||s.events.some(e=>e.t==='permission'&&e.id===call.id))throw Error('Permission id reused');
          let resolve!:(d:Decision)=>void;
          const answer=new Promise<Decision>(r=>resolve=r);
          await emit(s,titled({t:'permission',...call}),m.id);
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
      const why=await refusal(config,grants);if(why)throw Error(why);   // a grant can be revoked between turns
      if(m.sub){if(!deps.subs)throw Error(GONE);await deps.subs.followUp(ctx,m.sub,m.text);}
      else {
        const backend=await (deps.backendFactory?.(config)??Promise.reject(Error('Harness backend unavailable')));active.backend=backend;
        if(!current()){await closeBackend(backend);return;}
        for await(const event of backend.turn(eventHistory,m.text,ctx)){
          if(!current())break;
          if((event as any).t==='user')throw Error('Backend cannot emit user events');
          if(event.t==='permission'){await ctx.waitPermission(event);continue;}
          if(event.t==='done'||event.t==='status'&&event.state==='idle')continue;
          await publish(event);
        }
      }
      if(current()){const outcome=active.failed?'error':active.denied.length?'permission_denied':'success';await publish({t:'done',outcome,...(active.denied.length?{deniedTools:[...active.denied]}:{})});await teamRun(outcome);}
    } catch(e){if(current()){await publish({t:'error',message:(e as Error).message});await publish({t:'done',outcome:'error',...(active.denied.length?{deniedTools:[...active.denied]}:{})});await teamRun('error');}}
    finally {
      const cleanup=closeBackend(active.backend);
      void cleanup.catch(()=>{});
      const capture=await mutate(async()=>{
        if(closed||s.active!==active)return false;
        if(active.permission){
          await emit(s,{t:'permission_resolved',id:active.permission.call.id,decision:'deny'},m.id);
          active.permission.resolve('deny');
        }
        s.active=undefined;
        if(config.autoCheckpoint&&ownPrompt(m)&&s.events.some(e=>e.t==='done'&&e.turnId===m.id)){
          s.checkpointing=m.id;
          return true;
        }
        await emit(s,{t:'status',state:'idle'},m.id);
        return false;
      });
      if(capture)await finishAutomaticCheckpoint(s,m,cleanup);
      start(s);
    }
  }
  function start(s:Session) {const task=pump(s);tasks.add(task);void task.then(()=>tasks.delete(task),()=>tasks.delete(task));}
  async function finishAutomaticCheckpoint(s:Session,m:Message,cleanup:Promise<void>) {
    try {
      await mutate(()=>emit(s,{t:'checkpoint',state:'saving'},m.id));
      await cleanup;
      if(closed)throw Error('The Brain shut down while saving the checkpoint');
      const snapshot=await captureGitCheckpoint(projectScope(s.config.cwd));
      const label=m.text.replace(/[\s\0]+/g,' ').trim().slice(0,100);
      await mutate(async()=>{
        if(closed)throw Error('The Brain shut down while saving the checkpoint');
        await persistCheckpoint(s,m.id,label,snapshot,true);
        await emit(s,{t:'checkpoint',state:'saved'},m.id);
      });
    } catch(error) {
      await mutate(()=>emit(s,{t:'checkpoint',state:'failed',message:(error as Error).message},m.id)).catch(()=>{});
    } finally {
      await mutate(async()=>{
        s.checkpointing=undefined;
        await emit(s,{t:'status',state:'idle'},m.id);
      });
    }
  }
  const recoveredProjects=new Map<string,string|undefined>();
  for(const note of await deps.vault.list('Chats')) {
    if(note.fm.type!=='harness'||!/^chat-[0-9a-f-]{36}$/.test(note.fm.id))continue;
    const records:RecordLine[]=[];const raw=await readFile(await deps.vault.resolve(`System/Harness/${note.fm.id}.jsonl`),'utf8').catch((e)=>{if(e.code==='ENOENT')return '';throw e;});
    const recoveredIds=new Set<string>();let nextSeq=1;let subs:unknown[]=[];let organization:Organization|undefined;
    let customTitle:true|undefined;
    for(const line of raw.split('\n')){try{
      const r=JSON.parse(line);if(!r||typeof r!=='object'||Array.isArray(r))continue;
      if(r.kind==='clear'){records.push(r);continue;}
      if(r.kind==='subs'){subs=Array.isArray(r.subs)?r.subs:[];continue;}
      if(r.kind==='customTitle'){customTitle=true;continue;}
      if(r.kind==='organization'){
        if(typeof r.pinned==='boolean'&&typeof r.archived==='boolean')organization={pinned:r.pinned,archived:r.archived};
        continue;
      }
      if(r.kind==='config'){
        const c=r.config;
        if(c?.pullRequest!==undefined&&!validPullOrigin(c.pullRequest))continue;
        if(c&&typeof c==='object'&&c.id===note.fm.id&&typeof r.title==='string'&&typeof c.cwd==='string'&&isAbsolute(c.cwd)&&Array.isArray(c.dirs)&&c.dirs.every((d:unknown)=>typeof d==='string'&&isAbsolute(d))&&choices.includes(c.backend)&&['default','acceptEdits','plan'].includes(c.mode)&&levels.includes(c.sensitivity)&&(c.effort===undefined||efforts.includes(c.effort))&&(c.team===undefined||(typeof c.team==='string'&&/^[a-z0-9][a-z0-9-]{0,40}$/.test(c.team)))&&(c.noninteractive===undefined||typeof c.noninteractive==='boolean')&&(c.openedBy===undefined||typeof c.openedBy==='string'&&/^chat-[0-9a-f-]{36}$/.test(c.openedBy))&&(c.forkedFrom===undefined||validForkSource(c.forkedFrom))&&(c.autoCheckpoint===undefined||c.autoCheckpoint===true))records.push(r);
      }else if(r.kind==='message'){
        const m=r.message;
        if(m&&typeof m==='object'&&typeof m.id==='string'&&/^[0-9a-f-]{36}$/.test(m.id)&&!recoveredIds.has(m.id)&&typeof m.text==='string'&&m.text.trim()&&m.text.length<=200_000&&typeof m.at==='string'&&Number.isFinite(Date.parse(m.at))&&(m.from===undefined||typeof m.from?.id==='string'&&typeof m.from?.title==='string')&&(m.sub===undefined||typeof m.sub==='string')){records.push(r);recoveredIds.add(m.id);}
      }else if(r.kind==='event'&&validRecoveredEvent(r.event,nextSeq,recoveredIds)){records.push(r);nextSeq++;}
    }catch{}}

    const configs=records.filter(r=>r.kind==='config');if(!configs.length)continue;const latest=configs.at(-1) as Extract<RecordLine,{kind:'config'}>;
    const events=records.filter(r=>r.kind==='event').map(r=>(r as any).event) as WireEvent[];
    let messages:Message[]=[];
    for(const r of records){
      if(r.kind==='message')messages.push(r.message);
      if(r.kind==='event'&&(r.event.t==='queue_edited'||r.event.t==='queue_moved'))messages=reviseMessages(messages,r.event.turnId,r.event);
    }
    const updatedAt=records.findLast(r=>r.kind==='message')?.message.at??(typeof note.fm.updated==='string'?note.fm.updated:'');
    const {cwd}=latest.config;
    if(!recoveredProjects.has(cwd))recoveredProjects.set(cwd,await projectRoot(cwd));
    const s:Session={config:latest.config,projectRoot:recoveredProjects.get(cwd),organization,title:latest.title,customTitle,updatedAt,path:note.path,records,events,messages,queue:[],state:'idle',listeners:new Set()};sessions.set(s.config.id,s);
    try{deps.subs?.restore(s.config.id,subs);}catch{console.error('helios: could not restore subagents of', s.config.id);}
    const finished=new Set(events.filter(e=>e.t==='queue_cancelled'||e.t==='status'&&e.state==='idle').map(e=>e.turnId));
    const unfinished=s.messages.filter(m=>!finished.has(m.id));
    for(const m of unfinished){
      // Replay in journal order: each resolution closes the latest open prompt with that id.
      const open:string[]=[];
      for(const e of events){if(e.turnId!==m.id)continue;if(e.t==='permission')open.push(e.id);else if(e.t==='permission_resolved'){const i=open.lastIndexOf(e.id);if(i>=0)open.splice(i,1);}}
      for(const pid of open)await emit(s,{t:'permission_resolved',id:pid,decision:'deny'},m.id);
      const checkpoint=events.findLast(e=>e.t==='checkpoint'&&e.turnId===m.id);
      if(checkpoint?.t==='checkpoint'&&checkpoint.state==='saving'){
        const saved=(await checkpoints.list(s.config.id).catch(()=>[])).some(entry=>entry.automatic&&entry.turnId===m.id);
        await emit(s,saved?{t:'checkpoint',state:'saved'}:{t:'checkpoint',state:'failed',message:'The Brain restarted while saving the checkpoint'},m.id);
      }
      if(!events.some(e=>e.t==='done'&&e.turnId===m.id)){
        await emit(s,{t:'error',message:'Turn interrupted by brain restart; send a new message to resume'},m.id);
        await emit(s,{t:'done',outcome:'interrupted'},m.id);
      }
      await emit(s,{t:'status',state:'idle'},m.id);
    }
    await save(s);
  }
  return {
    projectOrganization, organizeProject,
    renameSession:(id:string,input:unknown)=>mutate(async()=>{
      const title=typeof input==='string'?input.trim():'';
      if(!title||title.length>100||/[\x00-\x1f\x7f]/.test(title))throw Error('Invalid session title. Use 1–100 characters on one line.');
      const s=getSession(await requireSavedSession(id)), previous=s.title, wasCustom=s.customTitle;
      s.title=title;s.customTitle=true;
      s.records.push({kind:'config',config:s.config,title});
      try { await save(s); } catch(error) { s.title=previous;s.customTitle=wasCustom;s.records.pop();throw error; }
      return summary(s);
    }),
    organizeSession:(id:string,patch:Partial<Organization>)=>mutate(async()=>{
      if(!validOrganizationPatch(patch))throw Error('Invalid session organization request');
      const s=getSession(await requireSavedSession(id)), previous=s.organization;
      s.organization={pinned:false,archived:false,...previous,...patch};
      try { await save(s); } catch(error) { s.organization=previous;throw error; }
      return summary(s);
    }),
    promptStash:async(id:string)=>stash.list(await requireSavedSession(id)),
    stashPrompt:(id:string,text:unknown)=>mutate(async()=>stash.add(await requireSavedSession(id),text)),
    removeStashedPrompt:(id:string,promptId:string)=>mutate(async()=>stash.remove(await requireSavedSession(id),promptId)),
    listCheckpoints:async(id:string)=>checkpoints.list(await requireSavedSession(id)),
    setAutomaticCheckpoints:(id:string,enabled:unknown)=>mutate(async()=>{
      if(closed||typeof enabled!=='boolean')throw Error('Invalid automatic checkpoint setting');
      const s=getSession(await requireSavedSession(id)), previous=s.config;
      if(Boolean(previous.autoCheckpoint)===enabled)return summary(s);
      const {autoCheckpoint:_,...config}=previous;
      s.config={...config,...(enabled?{autoCheckpoint:true}:{})};
      s.records.push({kind:'config',config:s.config,title:s.title});
      try { await save(s); } catch(error) { s.config=previous;s.records.pop();throw error; }
      return summary(s);
    }),
    removeCheckpoint:(id:string,checkpoint:string)=>mutate(async()=>{
      const source=getSession(await requireSavedSession(id)), saved=await checkpoints.get(id,checkpoint);
      const scope=projectScope(source.config.cwd);
      await updateGitCheckpointRef(scope,saved,checkpoint,true);
      try { return await checkpoints.remove(id,checkpoint); }
      catch(error){
        await updateGitCheckpointRef(scope,saved,checkpoint).catch(()=>{});
        throw error;
      }
    }),
    saveCheckpoint:async(id:string,label:unknown)=>{
      if(!checkpointLabel(label))throw Error('Enter a checkpoint name up to 100 characters');
      const source=getSession(await requireSavedSession(id));
      if(closed||working(source))throw Error('Wait for the session to finish before saving a checkpoint');
      const turnId=completedTurns(source).at(-1)?.id;
      if(!turnId)throw Error('Finish a turn before saving a checkpoint');
      if(capturing.has(id))throw Error('A checkpoint is already being saved');
      capturing.add(id);
      try{
        const cursor=source.events.length, cwd=source.config.cwd;
        const snapshot=await captureGitCheckpoint(projectScope(cwd));
        return await mutate(async()=>{
          if(closed||working(source)||source.events.length!==cursor||source.config.cwd!==cwd)throw Error('The session changed while saving. Try again when it is idle');
          return persistCheckpoint(source,turnId,label,snapshot);
        });
      }finally{capturing.delete(id);}
    },
    projectFolder:async(id:string)=>{
      const source=getSession(await requireSavedSession(id));
      const scope=projectScope(source.config.cwd), path=await resolveProjectPath('.',scope);
      if((await protectedRoots(scope)).some(root=>inside(path,root)))throw Error('This folder contains protected Helios data');
      const project=source.projectRoot && await linkedProjectRoot(scope);
      return {path,project:project || path};
    },
    projectFiles:async(id:string,query:ProjectFileQuery,signal:AbortSignal)=>{
      const source=getSession(await requireSavedSession(id));
      return projectFiles(query,{...projectScope(source.config.cwd),signal});
    },
    gitChanges:(id:string,query?:GitQuery)=>{
      const scope={cwd:getSession(id).config.cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]};
      return gitReview(scope,query);
    },
    pullReview:async(id:string,link:string,part?:PullPart)=>{
      const target=githubPullTarget(link);
      if(!target)throw Error('Enter a GitHub pull request link');
      if(!deps.githubPull)throw Error('GitHub pull request review is unavailable');
      const source=getSession(await requireSavedSession(id));
      const visible=await githubPullCheckout(projectScope(source.config.cwd),target.repository);
      return deps.githubPull(target,part,visible);
    },
    createPullSession:async(id:string,input:{link:string;revision:string;name:string;branch?:string})=>{
      const target=githubPullTarget(input.link);
      if(!target||!pullRevision.test(input.revision))throw Error('Invalid pull request revision');
      if(!deps.githubPull||closed)throw Error('GitHub pull request review is unavailable');
      const source=getSession(await requireSavedSession(id)), scope=projectScope(source.config.cwd);
      const visible=await githubPullCheckout(scope,target.repository);
      const overview=await deps.githubPull(target,undefined,visible);
      if(!('revision' in overview)||overview.revision!==input.revision)throw Error('The pull request changed. Refresh the review.');
      const {path}=await createGitWorktree(scope,{name:input.name,branch:input.branch,start:overview.revision.slice(41)}, {pullRepository:target.repository});
      try {
        return await mutate(async()=>{
          if(closed)throw Error('Harness closed');
          await requireSavedSession(id);
          const config=await inheritConfig(source,path,[]);
          config.pullRequest={url:`https://github.com/${target.repository}/pull/${target.number}`,revision:overview.revision};
          const s=await fresh(config);
          s.title=(`PR #${target.number}`+(overview.title?' · '+overview.title.replace(/[\x00-\x1f\x7f]+/g,' '):'')).slice(0,100);
          s.customTitle=true;
          s.records=[{kind:'config',config,title:s.title},{kind:'customTitle'}];
          await save(s);sessions.set(config.id,s);
          return {id:config.id};
        });
      }catch(error){throw Error(`Worktree created at ${path}. Open that folder to retry. ${(error as Error).message}`);}
    },
    createWorktree:(id:string,input:WorktreeRequest)=>{
      if(closed)throw Error('Harness closed');
      const source=getSession(id);
      if(input.carryEdits&&working(source))throw Error('Wait for this session to finish before copying its edits');
      return createGitWorktree({cwd:source.config.cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]},input);
    },
    create,
    fork:async(id:string,turnId:string,options?:{before?:true;worktree?:ForkWorktree})=>{
      let destination:string|undefined;
      if(options&&Object.hasOwn(options,'worktree')){
        const {checkpoint,...checkout}=checkedSessionWorktree(options.worktree,true);
        const source=getSession(await requireSavedSession(id));
        if(checkout.carryEdits&&working(source))throw Error('Wait for this session to finish before copying its edits');
        forkConversation(source,turnId,options.before===true);
        const saved=checkpoint?await checkpoints.get(id,checkpoint):undefined;
        if(saved&&(saved.turnId!==turnId||options.before))throw Error('This checkpoint belongs to a different point in the conversation');
        ({path:destination}=await createGitWorktree({cwd:source.config.cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]}, {...checkout,start:'HEAD'},saved?{checkpoint:saved}:undefined));
      }
      return mutate(async()=>{
        if(closed)throw Error('Harness closed');
        const source=getSession(id),{context,draft,omitted}=forkConversation(source,turnId,options?.before===true);
        const note=await deps.vault.read(source.path).catch(error=>{if(error.code==='ENOENT')throw Error('Session not found');throw error;});
        if(note.fm.id!==id||note.fm.type!=='harness')throw Error('Session not found');
        const config=await inheritConfig(source,destination??source.config.cwd,destination?[]:source.config.dirs);
        config.forkedFrom={id,turnId,...(omitted?{omitted}:{})};
        const s=await fresh(config);
        s.title=('Fork of '+source.title).slice(0,100);
        s.records=[{kind:'config',config,title:s.title}];
        for(const {text,reply,outcome} of context){
          const message={id:randomUUID(),text,at:s.updatedAt};
          s.messages.push(message);
          s.records.push({kind:'message',message});
          const entries:SessionEvent[]=[{t:'user',v:text},
            ...(outcome==='error'||outcome==='interrupted'?[{t:'status',state:'thinking'} as const]:[]),
            ...(reply?[{t:'text',v:reply} as const]:[]),{t:'done',outcome},{t:'status',state:'idle'}];
          for(const entry of entries){
            const event={...entry,turnId:message.id,seq:s.events.length+1};
            s.events.push(event);s.records.push({kind:'event',event});
          }
        }
        await save(s);
        sessions.set(config.id,s);
        return {id:config.id,...(draft===undefined?{}:{draft})};
      }).catch(error=>{
        if(destination)throw Error(`Worktree created at ${destination}. Could not continue the session. ${(error as Error).message}`);
        throw error;
      });
    },
    list:()=>[...sessions.values()].map(summary),teams:async()=>deps.teams?await deps.teams.list():[],
    // A proposal is saved as the team "proposal": Daniel can change its members' models, then use it like any team.
    propose:async(task:string,cwd:string)=>{if(!deps.propose||!deps.teams)throw Error('Teams unavailable');if(typeof task!=='string'||!task.trim()||task.length>20_000)throw Error('Describe the task');const p=await deps.propose(task,cwd);const team=await deps.teams.save({...p.team,name:'proposal'},`Proposed for: ${task.slice(0,500)}\n\nWhy:\n${p.why.map(w=>`- ${w}`).join('\n')}\n`);return {team,why:p.why};},
    setTeamModel:async(name:string,who:string,model:string)=>{if(!deps.teams)throw Error('Teams unavailable');return deps.teams.setModel(name,who,model);},get:(id:string)=>summary(getSession(id)),
    update:(id:string,patch:Partial<Pick<HarnessConfig,'backend'|'mode'|'dirs'|'effort'|'team'>>)=>mutate(async()=>{const s=getSession(id);
      // A model or effort switch is safe mid-turn (the running turn keeps its frozen config); mode and folders change authority, so they wait.
      const onlyBackend=patch&&typeof patch==='object'&&!Array.isArray(patch)&&Object.keys(patch).length>=1&&Object.keys(patch).every(k=>k==='backend'||k==='effort'||k==='team');
      if(working(s)&&!onlyBackend)throw Error('Wait for the turn to finish or interrupt before changing mode or folders');s.config=await validate(patch,s.config);s.records.push({kind:'config',config:s.config,title:s.title});await save(s);return summary(s);}),
    send:async(id:string,text:string):Promise<{turnId:string}>=>{
      const turnId=await mutate(async()=>{
        if(closed||!validPrompt(text))throw Error('Invalid harness message');
        const m={id:randomUUID(),text,at:new Date().toISOString()};
        await enqueue(getSession(id),m,{t:'user',v:text});
        return m.id;
      });
      start(getSession(id));return {turnId};
    },
    cancelQueued:(id:string,turnId:string)=>mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const s=getSession(id);
      if(s.events.some(e=>e.turnId===turnId&&e.t==='queue_cancelled'))return true;
      const at=s.queue.findIndex(m=>m.id===turnId&&ownPrompt(m));
      if(at<0)return false;
      const [message]=s.queue.splice(at,1);
      try { await emit(s,{t:'queue_cancelled'},turnId); }
      catch(error){s.queue.splice(at,0,message);throw error;}
      return true;
    }),
    editQueued:(id:string,turnId:string,input:{text:string;revision:number})=>mutate(async()=>{
      if(closed||!validPrompt(input.text)||!Number.isSafeInteger(input.revision)||input.revision<1)throw Error('Invalid queued message');
      const s=getSession(id);
      if(!s.queue.some(m=>m.id===turnId&&ownPrompt(m)))return false;
      const last=s.events.findLast(e=>e.turnId===turnId&&(e.t==='user'||e.t==='queue_edited'));
      if(last?.seq!==input.revision)return false;
      return changeQueue(s,turnId,{t:'queue_edited',text:input.text});
    }),
    moveQueued:(id:string,turnId:string,before:string)=>mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const s=getSession(id);
      const at=s.queue.findIndex(m=>m.id===turnId&&ownPrompt(m)), target=s.queue.findIndex(m=>m.id===before&&ownPrompt(m));
      if(target<0||at<=target)return false;
      return changeQueue(s,turnId,{t:'queue_moved',before});
    }),
    // One window asks another (tools/sessions.ts). Busy, self and local-only checks happen here, with the message, so none can race.
    ask:async(from:string,to:string,text:string,level:Sensitivity)=>{
      const r=await mutate(async()=>{
        if(closed||typeof text!=='string'||!text.trim()||text.length>200_000)throw Error('Invalid harness message');
        const sender=getSession(from),t=sessions.get(to);
        if(!t)throw Error('No window with that id. Use list_sessions.');
        if(t===sender)throw Error("A window can't ask itself.");
        if(level!=='cloud'&&!LOCAL_MODELS.includes(t.config.backend))throw Error('This window has local-only context. Ask a window on a local model.');
        if(working(t))throw Error(`${nameFor(t,from)} is busy. Try again when it finishes.`);
        // The message carries the asker's context, so the asked window rises to its level and keeps it.
        if(levels.indexOf(level)>levels.indexOf(t.config.sensitivity)){t.config={...t.config,sensitivity:level};t.records.push({kind:'config',config:t.config,title:t.title});}
        const m:Message={id:randomUUID(),text,at:new Date().toISOString(),from:{id:sender.config.id,title:sender.title}};
        await enqueue(t,m,{t:'user',v:text,from:m.from});
        const done=new Promise<ReturnType<typeof answer>>(resolve=>{
          const fn=(e:WireEvent)=>{
            if(e.turnId!==m.id||e.t!=='status'||e.state!=='idle')return;
            t.listeners.delete(fn);const a=answer(t,m.id);
            void deps.log.append({type:'run',agent:'Helios',title:'Window asked window',outcome:a.outcome==='success'?'done':a.outcome==='interrupted'?'cancel':'fail',detail:`${from} asked ${to}: ${a.outcome??'interrupted'}`,link:['Chat',from]}).catch(()=>{});
            resolve(a);
          };
          t.listeners.add(fn);
        });
        return {turnId:m.id,name:()=>nameFor(t,from),answer:done};
      });
      start(getSession(to));return r;
    },
    // A dispatcher opens a window (tools/sessions.ts). Every rule is checked here, with the create, so parallel calls can't race.
    open:async(from:string,o:{backend:Choice;cwd:string;text:string})=>{
      const r=await mutate(async()=>{
        if(closed||typeof o.text!=='string'||!o.text.trim()||o.text.length>200_000)throw Error('Invalid harness message');
        const d=getSession(from),level=d.config.sensitivity;
        if(d.config.mode==='plan')throw Error('Permission denied: open_session');
        const cwd=typeof o.cwd==='string'&&isAbsolute(o.cwd)?await realpath(o.cwd).catch(()=>''):'';
        if(!cwd||!await known(cwd))throw Error(`Helios hasn't worked in ${o.cwd} before. Daniel can start a project there first.`);
        const mine=[...sessions.values()].filter(s=>s.config.openedBy===from);
        if(mine.length>=12)throw Error('This window has opened 12 windows. Daniel can start a new dispatcher.');
        if(mine.filter(working).length>=4)throw Error('Four windows are already working. Wait for one to finish.');
        if(level!=='cloud'&&!LOCAL_MODELS.includes(o.backend))throw Error('This window has local-only context. Open a window on a local model.');
        // Never looser than its dispatcher: Accept edits only from Accept edits; Hermes has no mode of its own, so Ask first.
        const v=await validate({cwd,backend:o.backend,mode:d.config.mode==='acceptEdits'&&!isExternal(d.config.backend)?'acceptEdits':'default',dirs:[]});
        const t=await fresh({...v,sensitivity:levels.indexOf(level)>levels.indexOf(v.sensitivity)?level:v.sensitivity,openedBy:from});
        const m:Message={id:randomUUID(),text:o.text,at:new Date().toISOString(),from:{id:from,title:d.title}};
        await enqueue(t,m,{t:'user',v:o.text,from:m.from});sessions.set(t.config.id,t);
        logRun('Window opened window','done',`${from} opened ${t.config.id}: ${t.config.backend} in ${cwd}`,from);
        return {session:t.config.id,title:nameFor(t,from)};
      });
      start(getSession(r.session));return r;
    },
    // Its current turn's answer: at once when it has nothing left to do, else when it has.
    wait:(from:string,to:string)=>mutate(async()=>{
      const t=owned(from,to),settled=()=>!working(t);
      const report=()=>{const a=answer(t,lastTurn(t));logRun('Window waited for window',a.outcome==='success'?'done':a.outcome==='interrupted'?'cancel':'fail',`${from} waited for ${to}: ${a.outcome??'interrupted'}`,from);return a;};
      const name=()=>nameFor(t,from);
      if(settled())return {name,answer:Promise.resolve(report())};
      const done=new Promise<ReturnType<typeof answer>>(resolve=>{
        const fn=(e:WireEvent)=>{if(e.t!=='status'||e.state!=='idle'||!settled())return;t.listeners.delete(fn);resolve(report());};
        t.listeners.add(fn);
      });
      return {name,answer:done};
    }),
    // No waiting: its state, its last finished answer and its last ten steps.
    read:(from:string,to:string)=>{
      const t=owned(from,to),last=t.messages.filter(m=>!m.sub&&t.events.some(e=>e.turnId===m.id&&e.t==='done')).at(-1);
      const steps=t.events.filter(e=>e.t==='tool_call').slice(-10).map(c=>{
        const call=c as Extract<WireEvent,{t:'tool_call'}>,r=t.events.find(e=>e.t==='tool_result'&&e.turnId===c.turnId&&e.id===call.id) as Extract<WireEvent,{t:'tool_result'}>|undefined;
        return {step:call.name,...(r?{ok:r.ok,result:r.summary}:{})};
      });
      return {title:nameFor(t,from),state:t.active?.permission?'waiting on Daniel':working(t)?'working':'idle',answer:last?answer(t,last.id).text:'',steps,sensitivity:t.config.sensitivity};
    },
    // Its current turn only: Daniel's own queued messages stay.
    stop:async(from:string,to:string)=>{
      const {title,turnId}=await mutate(async()=>{const t=owned(from,to);return {title:nameFor(t,from),turnId:t.active?.id};});
      if(!turnId)return {title,stopped:false};
      await interrupt(to,turnId);logRun('Window stopped window','cancel',`${from} stopped ${to}`,from);
      return {title,stopped:true};
    },
    // Daniel talks to a subagent: queued into its running conversation, or a follow-up turn of this session when it is idle.
    tellSub:async(id:string,role:string,text:string):Promise<{queued:boolean}>=>{
      const r=await mutate(async()=>{
        if(closed||typeof text!=='string'||!text.trim()||text.length>200_000)throw Error('Invalid harness message');
        const s=getSession(id),a=s.active;
        // Not read before its subagent stopped or failed: said so on the turn it was queued in, so the app can give it back.
        const report=(why:'stopped'|'error')=>void mutate(()=>emit(s,{t:'user',v:text,sub:role,undelivered:why},a!.id)).catch(()=>{});
        const how=deps.subs?.tell(id,role,text,!!a,report);
        if(!how)throw Error(GONE);
        if(how==='queued'){await emit(s,{t:'user',v:text,sub:role,queued:true},a!.id);return {queued:true};}
        await enqueue(s,{id:randomUUID(),text,at:new Date().toISOString(),sub:role},{t:'user',v:text,sub:role});
        return {queued:false};
      });
      start(getSession(id));return r;
    },
    events:(id:string,after=0)=>{if(!Number.isSafeInteger(after)||after<0)throw Error('Invalid event cursor');return structuredClone(getSession(id).events.filter(e=>e.seq>after));},
    subscribe:(id:string,fn:(e:WireEvent)=>void)=>{const s=getSession(id);s.listeners.add(fn);return ()=>s.listeners.delete(fn);},
    permission:(id:string,pid:string,decision:Decision)=>mutate(async()=>{if(!['allow','always','deny'].includes(decision))throw Error('Invalid decision');const s=getSession(id),p=s.active?.permission;if(!p||p.call.id!==pid)throw Error('Permission not pending');if(decision==='always'){if(!deps.rememberPermission)throw Error('Persistent permission unavailable');await deps.rememberPermission(p.call,p.config);}await emit(s,{t:'permission_resolved',id:pid,decision},s.active!.id);s.active!.permission=undefined;p.resolve(decision);await emit(s,{t:'status',state:'running'},s.active!.id);}),
    interrupt,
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
