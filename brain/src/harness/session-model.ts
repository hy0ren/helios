/* The harness's session types, input checks and transcript helpers, shared by session.ts and session-github.ts. */
import { isAbsolute } from 'node:path';
import type { Team, Teams } from './teams.ts';
import type { Vault, Sensitivity, Note } from '../vault.ts';
import type { Index } from '../index-db.ts';
import type { EventLog } from '../log.ts';
import type { HarnessEvent, Outcome, SessionEvent, WireEvent } from './events.ts';
import { validCheckResult, type ProjectCheck } from './project-checks.ts';
import type { ToolOutcome } from './dispatch.ts';
import { isGitBranchRef } from './git-review.ts';
import { githubIssueTarget, githubIssueUrl, githubPullTarget, githubPullUrl, pullRevision, type createGithubPullReview } from './pull-review.ts';
import type { PullWatch } from './pull-monitor.ts';
import type { GithubPullPack } from './pull-fetch.ts';
import type { createGithubPush } from './github-push.ts';
import type { createGithubPublish } from './github-publish.ts';
import type { RepositoryClone } from './repository-clone.ts';
import { EXTERNAL, isExternal, type External } from './backends/external.ts';
import { LEVELS, type Level } from '../capabilities.ts';
import { validModelName } from '../models.ts';
import { MAX_SCREENSHOTS } from './image.ts';
import { projectReferences } from './project-references.ts';
import { SUMMARY_CHARS, type ContextMeasure, type ModelCall } from './context-usage.ts';
export type Choice = 'Auto' | 'Claude' | 'Codex' | 'Local general' | 'Local coder' | 'Free' | External;
export type Mode = 'review' | 'default' | 'acceptEdits' | 'auto' | 'turbo' | 'plan';
export const VALID_MODES: readonly Mode[] = ['review', 'default', 'acceptEdits', 'auto', 'turbo', 'plan'];
export type Effort = Level;
export type CreateSession = { cwd: string; backend: Choice; model?: string; mode: Mode; dirs?: string[]; effort?: Effort; fast?: boolean; ultra?: boolean; thinking?: boolean; team?: string; noninteractive?: boolean };
export type NewSessionWorktree = { name: string; branch?: string; carryEdits?: true; start?: string; repositories?: string[] };
export type ForkWorktree = Omit<NewSessionWorktree, 'start' | 'repositories'> & { checkpoint?: string };
export const validRepositories=(value:unknown):value is string[]=>Array.isArray(value)&&value.length<=32
  && value.every(path=>typeof path==='string'&&path.length<=4096&&isAbsolute(path)&&!/[\0\r\n]/.test(path));
export function checkedSessionWorktree(value: unknown, kind?: 'fork' | 'create'): ForkWorktree & NewSessionWorktree {
  const worktree = value as ForkWorktree & NewSessionWorktree;
  if(!worktree||typeof worktree!=='object'||Array.isArray(worktree)||Object.keys(worktree).some(k=>!['name','branch','carryEdits'].includes(k)
    &&!(kind==='fork'&&k==='checkpoint')&&!(kind==='create'&&(k==='start'||k==='repositories')))
    ||typeof worktree.name!=='string'||Object.hasOwn(worktree,'branch')&&typeof worktree.branch!=='string'
    ||Object.hasOwn(worktree,'start')&&worktree.start!=='HEAD'&&!isGitBranchRef(worktree.start)
    ||Object.hasOwn(worktree,'repositories')&&!validRepositories(worktree.repositories)
    ||Object.hasOwn(worktree,'carryEdits')&&worktree.carryEdits!==true
    ||Object.hasOwn(worktree,'checkpoint')&&(typeof worktree.checkpoint!=='string'||!worktree.checkpoint||worktree.carryEdits))throw Error('Invalid new session worktree');
  return worktree;
}
export type Organization = { pinned: boolean; archived: boolean };
export type Settlement = { id: string; at: number };
export type SessionOrganization = Organization & { settled: boolean; settlement?: Settlement; snoozedUntil?: string; autoSettle?: false };
export type SessionOrganizationPatch = Partial<Organization & { settled: boolean; snoozedUntil: string | null; autoSettle: boolean }>;
export const AUTO_SETTLE_AFTER_MS=7*24*60*60*1000;
export type ProjectDefaults = { backend: Exclude<Choice,External>; effort: Effort; model?: string; checkout?: 'worktree'; branchPrefix?: string };
export type ProjectOrganization = Organization & { folder: string; defaults?: ProjectDefaults; repositories?: string[] };
export type ProjectOrganizationPatch = Partial<Organization & { defaults: ProjectDefaults | null; repositories: string[] }>;
export const validOrganizationPatch = (patch: Partial<Organization>) => patch && Object.keys(patch).length === 1
  && Object.entries(patch).every(([key,value])=>(key==='pinned'||key==='archived')&&typeof value==='boolean');
export const snoozeDeadline = (value: unknown) => value==='indefinite' ? Infinity
  : typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  ? Date.parse(value) : NaN;
export const validSnooze = (value: unknown): value is string => {
  if(value==='indefinite')return true;
  const time=snoozeDeadline(value);
  return Number.isFinite(time)&&new Date(time).toISOString()===value;
};
export const validSessionOrganizationPatch = (patch: SessionOrganizationPatch) => !!patch && Object.keys(patch).length===1
  && Object.entries(patch).every(([key,value])=>key==='snoozedUntil' ? value===null||validSnooze(value)
    : (key==='pinned'||key==='archived'||key==='settled'||key==='autoSettle')&&typeof value==='boolean');
export const efforts: readonly Effort[] = LEVELS;
export const validSessionModel = (backend: Choice, model: unknown) => model===undefined || ((backend==='Claude'||backend==='Codex'||backend==='Antigravity') && validModelName(model));
export const validBranchPrefix = (prefix: unknown) => typeof prefix==='string' && prefix.length<=60
  && /^(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)+$/.test(prefix) && !prefix.includes('..') && !prefix.includes('.lock/');
export const validProjectDefaults = (value: ProjectDefaults) => value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).every(key=>['backend','effort','model','checkout','branchPrefix'].includes(key))
  && choices.includes(value.backend) && !isExternal(value.backend) && efforts.includes(value.effort) && validSessionModel(value.backend,value.model)
  && (value.checkout===undefined||value.checkout==='worktree') && (value.branchPrefix===undefined||validBranchPrefix(value.branchPrefix));
export type ForkSource = { id: string; turnId: string; omitted?: number };
export type PullOrigin = { url: string; revision: string };
export type LinkedIssue = { url:string; title:string };
export type PullTracking = {watch?:PullWatch;checkedAt?:string;error?:string;request?:object};
export interface HarnessConfig { id: string; cwd: string; dirs: readonly string[]; backend: Choice; model?: string; mode: Mode; sensitivity: Sensitivity; effort?: Effort; fast?: boolean; ultra?: boolean; thinking?: boolean; team?: string; noninteractive?: boolean; autoCompact?: number; openedBy?: string; sideOf?: string; forkedFrom?: ForkSource; autoCheckpoint?: true; pullRequests?:readonly PullOrigin[]; githubIssues?:readonly LinkedIssue[] }   // openedBy: the dispatcher window that opened it
export type PermissionCall = Omit<Extract<HarnessEvent, {t:'permission'}>, 't'>;
export type Decision = 'allow' | 'always' | 'deny';
export interface HistoryMessage {
  role: 'user' | 'assistant' | 'tool'; text: string;
  toolCall?: {id:string;name:string;input:unknown}; toolCallId?:string; name?:string;
  summary?: true;   // a compaction's summary: stands for every turn before it
}
export interface ProjectHistoryMessage { role: 'user' | 'assistant'; text: string }
export interface ProjectHistory { messages: readonly ProjectHistoryMessage[]; sensitivity: Sensitivity }
export interface HarnessContext {
  signal: AbortSignal; session: Readonly<HarnessConfig>;
  history: readonly Readonly<HistoryMessage>[];
  historyRevision?: number;
  contextGeneration?: string;
  turnId?: string; previousTurnId?: string;
  readProjectHistory?(): Promise<ProjectHistory>;
  readLinkedProjectHistory?(id:string): Promise<ProjectHistory>;
  onModelCall?(call:ModelCall): Promise<void>;   // the window's own calls only, never a subagent's
  prepareProjectUploads?(scratch:string): Promise<void>;
  images?: string[];
  runTool(name: string, input: unknown): Promise<unknown>;
  emit(event: HarnessEvent): Promise<void>;
  takeSteering?(finishing?: boolean): Promise<string | undefined>;
  getSensitivity(): Sensitivity;
  waitPermission(call: PermissionCall): Promise<Decision>;
  readNote(path: string): Promise<Note>;
  updateSensitivity(level: Sensitivity): Promise<void>;
  denied(name: string): void;
}
// The task tool's kept subagent conversations, so Daniel can talk to one (tools/task.ts).
// report: called once if a queued message is never delivered (the subagent stopped or failed first). saved/restore: its
// conversations, written with the session's records and read back on startup.
export interface Subs { roles(id: string, generation?: string): string[]; tell(id: string, role: string, text: string, canQueue: boolean, report: (why: 'stopped' | 'error') => void, generation?: string): 'queued' | 'idle' | undefined; followUp(ctx: HarnessContext, role: string, text: string): Promise<void>; saved(id: string): unknown[]; restore(id: string, list: unknown[]): void }
export interface Backend { steering?:true; turn(history: readonly WireEvent[], text: string, ctx: HarnessContext): AsyncIterable<HarnessEvent>; close(): void | Promise<void>;
  // The Context panel and compaction. Absent: the tool keeps its own context (Cursor, OpenCode, Hermes, Antigravity).
  measure?(): Promise<ContextMeasure>; summarize?(history: readonly Readonly<HistoryMessage>[], o: { signal: AbortSignal; getSensitivity(): Sensitivity }): Promise<string> }
export interface Dependencies {
  vault: Vault; index: Pick<Index,'upsert'>; log: EventLog; dataDir: string; checkoutsRoot?: string; homeDir?: string;
  backendFactory?: (config: Readonly<HarnessConfig>) => Backend | Promise<Backend>;
  runTool?: (name: string,input: unknown,ctx: HarnessContext) => Promise<unknown>;
  runProjectCheck?: (input:{command:string;timeout_s:number},ctx:HarnessContext) => Promise<ToolOutcome>;
  writeGitDraft?: (kind:'commit'|'pull'|'guide',patch:string,signal:AbortSignal,sensitivity:Sensitivity)=>Promise<string>;
  rememberPermission?: (call: PermissionCall,config: Readonly<HarnessConfig>) => Promise<void>;
  approvalPending?: (id: string) => boolean;
  canonicalizeDirs?: (cwd: string,dirs: string[]) => Promise<string[]>;
  teams?: Pick<Teams,'get'|'list'|'save'|'setModel'>;
  propose?: (task: string, cwd: string) => Promise<{ team: Team; why: string[] }>;
  grants?: { covers(cwd: string): Promise<boolean> };   // folders Daniel granted to the external harnesses; none without it
  subs?: Subs;
  githubPull?: ReturnType<typeof createGithubPullReview>;
  gitlabReview?: ReturnType<typeof import('./gitlab-review.ts').createGitlabReview>;
  bitbucketReview?: ReturnType<typeof import('./bitbucket-review.ts').createBitbucketReview>;
  githubPullPack?: GithubPullPack;
  githubPush?: ReturnType<typeof createGithubPush>;
  githubPublish?: ReturnType<typeof createGithubPublish>;
  repositoryClone?: RepositoryClone;
  pullWatchIntervalMs?:number;
  now?:()=>number;
  autoSettleIntervalMs?:number;
}
// from: another window asked (ask_session); sub: Daniel talking to an idle subagent of this session.
export type Message = {id:string;text:string;at:string;localOnly?:true;from?:{id:string;title:string};sub?:string;chatReferences?:string[];projectCheck?:ProjectCheck};
export type SteeringRequest = {text:string;localOnly:boolean;queuedTurnId?:string;resolve:(delivered:boolean)=>void};
export type RecordLine = {kind:'customTitle'} | {kind:'config';config:HarnessConfig;title:string} | {kind:'message';message:Message} | {kind:'event';event:WireEvent} | {kind:'clear'};
export interface Session {config:HarnessConfig;projectRoot?:string;worktreeCreatedAt?:number;worktreeGroup?:true;worktreeCleanup?:'pending'|'removed';worktreeSetup?:'pending'|'failed'|'ready';worktreeSetupAttempt?:string;worktreeSetupAt?:number;organization?:SessionOrganization;pullTracking:Map<string,PullTracking>;title:string;customTitle?:true;updatedAt:string;lastActivityAt:number;path:string;records:RecordLine[];events:WireEvent[];messages:Message[];queue:Message[];queuePaused?:boolean;state:'thinking'|'running'|'waiting'|'idle';listeners:Set<(e:WireEvent)=>void>;checkpointing?:string;compacting?:{id:string;controller:AbortController};measured?:{turnId:string;seq:number;call:ModelCall;added:number};active?:{id:string;controller:AbortController;backend?:Backend;steerTarget?:string;steerClosed?:true;steerRequest?:SteeringRequest;steeredSize?:number;denied:string[];failed:boolean;approvals?:Set<string>;permission?:{call:PermissionCall;config:Readonly<HarnessConfig>;resolve:(d:Decision)=>void}}}
export const choices = ['Auto','Claude','Codex','Local general','Local coder','Free',...EXTERNAL];
export const levels: Sensitivity[] = ['cloud','summary','local'];
export const escapeBody = (s:string) => s.replace(/^(\\*#)/gm,'\\$1');
export const LOCAL_MODELS = ['Local general','Local coder'];
export const ONE_HOP = "This window is answering another window, so it can't ask one or start a subagent.";
export const ONE_LEVEL = "This window was opened by another window, so it can't open or ask windows.";
export const NOT_MINE = "This window didn't open that one, so it can't wait for, read or stop it.";
// A window above the reader's level keeps its title (and folder) to itself in anything a model reads: titles can hold local-only words.
export const PRIVATE_TITLE = '(local-only window)';
export const titleFor = (w:{title:string;sensitivity:Sensitivity},level:Sensitivity) => levels.indexOf(w.sensitivity)>levels.indexOf(level)?PRIVATE_TITLE:w.title;
export const within = (parent:string,p:string) => p===parent||p.startsWith(parent+'/');
export const subText = (e:any) => (e.t==='text'||e.t==='user')&&e.sub!==undefined;   // a subagent's conversation: shown, never the parent's context
export const validPrompt = (text:unknown):text is string => typeof text==='string'&&!!text.trim()&&text.length<=200_000;
export const ownPrompt = (m:Message) => !m.from&&!m.sub&&!m.projectCheck;
export const working = (s:Session) => Boolean(s.active||s.checkpointing||s.queue.length);
export const validForkSource = (value:any):value is ForkSource => value&&typeof value.id==='string'&&/^chat-[0-9a-f-]{36}$/.test(value.id)
  &&typeof value.turnId==='string'&&/^[0-9a-f-]{36}$/.test(value.turnId)
  &&(value.omitted===undefined||Number.isSafeInteger(value.omitted)&&value.omitted>0);
export const validPullOrigin=(value:any):value is PullOrigin=>!!value&&typeof value.url==='string'&&!!githubPullTarget(value.url)
  &&typeof value.revision==='string'&&pullRevision.test(value.revision);
export const maxPullLinks=12;
export const maxIssueLinks=24;
export function recoverIssueLinks(value:unknown) {
  if(!Array.isArray(value)||value.length>maxIssueLinks)return [];
  const issues=new Map<string,LinkedIssue>();
  for(const row of value){
    const target=typeof row?.url==='string'&&row.url.length<=2048?githubIssueTarget(row.url):null;
    if(!target||typeof row.title!=='string'||row.title.length>501)continue;
    const url=githubIssueUrl(target);
    issues.set(url,{url,title:row.title});
  }
  return [...issues.values()];
}
export function canonicalPullLink(link:string) {
  const target=githubPullTarget(link);
  return target?githubPullUrl(target):null;
}
export function recoverPullLinks(config:{pullRequest?:unknown;pullRequests?:unknown}) {
  const entries=config.pullRequests===undefined?(config.pullRequest===undefined?[]:[config.pullRequest]):config.pullRequests;
  if(!Array.isArray(entries)||entries.length>maxPullLinks||!entries.every(validPullOrigin))return null;
  const links=new Map(entries.map(entry=>{
    const url=canonicalPullLink(entry.url)!;
    return [url,{url,revision:entry.revision}] as const;
  }));
  return [...links.values()];
}
export const FORK_CONTEXT_BYTES = 24_000;
export type ForkTurn = {text:string;reply:string;outcome:Outcome};
export function completedTurns(source:Session) {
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
export function conversationSections(events: readonly WireEvent[]) {
  type Reset = Extract<WireEvent,{t:'context_reset'}>;
  const turns = new Map<string,Reset|undefined>();
  let latest: Reset | undefined;
  for (const event of events) {
    if (event.t==='context_reset') latest=event;
    else if (event.t==='user' && !turns.has(event.turnId)) turns.set(event.turnId,latest);
  }
  return {latest,turns};
}

// The earlier turns a new one builds on: this section's, less the cancelled ones. A compaction counts while the last turn it
// covers is still among them, so rewinding past it or a reset brings back (or leaves behind) the full history.
export function priorTurns(s: Pick<Session,'events'|'messages'>, before?: Message) {
  const cancelled=new Set(s.events.filter(e=>e.t==='queue_cancelled').map(e=>e.turnId));
  const {latest,turns:sections}=conversationSections(s.events), reset=before?sections.get(before.id):latest;
  const prior=s.messages.slice(0,before?s.messages.indexOf(before):undefined).filter(m=>!m.projectCheck&&!cancelled.has(m.id)&&sections.get(m.id)===reset);
  const at=new Map(prior.map((m,i)=>[m.id,i]));
  const compacted=s.events.findLast((e):e is Extract<WireEvent,{t:'compacted'}>=>e.t==='compacted'&&at.has(e.through));
  return {reset,prior,compacted,kept:compacted?prior.slice(at.get(compacted.through)!+1):prior};
}

// The prompts and replies of these turns, in order, with steers as prompts of their own. Callers choose the turns.
export function projectHistory(source: Pick<Session,'events'>, turns: readonly Pick<Message,'id'|'text'>[]): ProjectHistoryMessage[] {
  const byTurn=new Map(turns.map(turn=>[turn.id,[] as WireEvent[]]));
  for (const event of source.events) byTurn.get(event.turnId)?.push(event);
  const history: ProjectHistoryMessage[]=[];
  for (const turn of turns) {
    history.push({role:'user',text:turn.text});
    let reply: string[]=[];
    const finishReply=()=>{
      if (!reply.length) return;
      history.push({role:'assistant',text:reply.join('')});
      reply=[];
    };
    for (const event of byTurn.get(turn.id)!) {
      if (event.t==='text'&&!event.sub) reply.push(event.v);
      if (event.t==='steer') { finishReply(); history.push({role:'user',text:event.v}); }
    }
    finishReply();
  }
  return history;
}

export function linkedProjectHistory(source: Session): ProjectHistoryMessage[] {
  const {latest,turns:sections}=conversationSections(source.events);
  const eligible=completedTurns(source).filter(turn=>sections.get(turn.id)===latest);
  return projectHistory(source,eligible);
}

export function forkConversation(source:Session,turnId:string,before:boolean) {
  const {turns:sections} = conversationSections(source.events);
  const section = sections.get(turnId);
  const turns=completedTurns(source).filter(turn=>sections.get(turn.id)===section), end=turns.findIndex(m=>m.id===turnId);
  if(end<0)throw Error('Choose a completed turn in this project');
  const eligible=turns.slice(0,before?end:end+1);
  const replies=new Map(eligible.map(m=>[m.id,{chunks:[] as string[],chars:0}]));
  for(const e of source.events){
    if(e.t!=='steer'&&(e.t!=='text'||e.sub))continue;
    const reply=replies.get(e.turnId), text=e.t==='steer'?`\n\nDaniel steered: ${e.v}\n\n`:e.v;
    if(reply){reply.chars+=text.length;if(reply.chars<=FORK_CONTEXT_BYTES)reply.chunks.push(text);}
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
export type QueueChange = Extract<SessionEvent,{t:'queue_edited'|'queue_moved'}>;
export function reviseMessages(messages:Message[],turnId:string,event:QueueChange):Message[] {
  if(event.t==='queue_edited')return messages.map(m=>{
    if(m.id!==turnId)return m;
    const {chatReferences,...message}=m;
    const tokens=chatReferences ? projectReferences(event.text) : undefined;
    const remaining=chatReferences?.filter(id=>tokens?.has(id));
    return {...message,text:event.text,...(remaining?.length?{chatReferences:remaining}:{})};
  });
  const at=messages.findIndex(m=>m.id===turnId), before=messages.findIndex(m=>m.id===event.before);
  if(before<0||at<=before)return messages;
  const next=messages.slice();
  const [message]=next.splice(at,1);
  next.splice(before,0,message);
  return next;
}
export function transcriptMessages(records:readonly RecordLine[]) {
  let messages:Message[]=[];
  for(const record of records){
    if(record.kind==='message'){messages.push(record.message);continue;}
    if(record.kind!=='event')continue;
    const {event}=record;
    if(event.t==='queue_edited'||event.t==='queue_moved')messages=reviseMessages(messages,event.turnId,event);
    if(event.t==='steer'&&event.queuedTurnId)messages=messages.filter(message=>message.id!==event.queuedTurnId);
    if(event.t==='rewind'){
      const removed=new Set(event.removed);
      messages=messages.filter(message=>!removed.has(message.id));
    }
  }
  return messages;
}
export function validRecoveredEvent(e:any,seq:number,ids:Set<string>):boolean {
  if(!e||typeof e!=='object'||Array.isArray(e)||e.seq!==seq)return false;
  if(e.t==='context_reset')return typeof e.turnId==='string'&&/^[0-9a-f-]{36}$/.test(e.turnId)&&!ids.has(e.turnId);
  if(e.t==='compacted')return typeof e.turnId==='string'&&/^[0-9a-f-]{36}$/.test(e.turnId)&&!ids.has(e.turnId)&&ids.has(e.through)
    &&typeof e.summary==='string'&&!!e.summary.trim()&&e.summary.length<=SUMMARY_CHARS&&[e.before,e.after].every(n=>Number.isSafeInteger(n)&&n>=0)&&typeof e.auto==='boolean';
  if(!ids.has(e.turnId))return false;
  switch(e.t){
    case 'user':return typeof e.v==='string'&&(e.sub===undefined||typeof e.sub==='string')&&(e.queued===undefined||e.queued===true)&&(e.undelivered===undefined||typeof e.sub==='string'&&['stopped','error'].includes(e.undelivered))&&(e.from===undefined||typeof e.from?.id==='string'&&typeof e.from?.title==='string')&&(e.screenshot===undefined||e.screenshot===true&&!e.sub&&!e.from)
      &&(e.imageCount===undefined||e.screenshot===true&&Number.isInteger(e.imageCount)&&e.imageCount>=2&&e.imageCount<=MAX_SCREENSHOTS)
      &&(e.projectCheck===undefined||e.projectCheck===true&&!e.from&&!e.sub&&!e.screenshot)
      &&(e.queueResumed===undefined||e.queueResumed===true&&!e.from&&!e.sub);
    case 'text':return typeof e.v==='string'&&(e.sub===undefined||typeof e.sub==='string');
    case 'tool_call':return typeof e.id==='string'&&typeof e.name==='string'&&['read','write','exec'].includes(e.risk)&&Object.hasOwn(e,'input');
    case 'tool_result':return typeof e.id==='string'&&typeof e.ok==='boolean'&&typeof e.summary==='string'&&(e.diff===undefined||typeof e.diff==='string')&&(e.session===undefined||typeof e.session==='string')&&
      (e.changes===undefined||Array.isArray(e.changes)&&e.changes.length<=8&&e.changes.every((change:any)=>typeof change?.path==='string'&&change.path.length>0&&change.path.length<=2048&&!change.path.includes('\0')&&(change.status===undefined||change.status==='A'||change.status==='D')&&(change.observed===undefined||change.observed===true||change.observed==='provider'||change.observed==='provider-worktree')&&(change.diff===undefined||typeof change.diff==='string'&&change.diff.length>0&&change.diff.length<=65536)));
    case 'permission_resolved':return typeof e.id==='string'&&['allow','always','deny'].includes(e.decision);
    case 'permission':return typeof e.id==='string'&&typeof e.name==='string'&&typeof e.reason==='string'&&Object.hasOwn(e,'input')&&(e.once===undefined||e.once===true);
    case 'project_check':return validCheckResult(e.result);
    case 'status':return ['thinking','running','waiting','idle'].includes(e.state);
    case 'backend':return typeof e.target==='string'&&typeof e.reason==='string';
    case 'approval':return typeof e.id==='string'&&typeof e.action==='string'&&typeof e.detail==='string';
    case 'error':return typeof e.message==='string';
    case 'done':return (e.outcome===undefined||['success','error','permission_denied','interrupted'].includes(e.outcome))&&(e.deniedTools===undefined||Array.isArray(e.deniedTools)&&e.deniedTools.every((n:unknown)=>typeof n==='string'));
    case 'queue_cancelled':return e.queuePaused===undefined||e.queuePaused===false;
    case 'queue_state':return typeof e.paused==='boolean';
    case 'steer':return validPrompt(e.v)&&(e.queuedTurnId===undefined||e.queuedTurnId!==e.turnId&&ids.has(e.queuedTurnId));
    case 'rewind':return Array.isArray(e.removed)&&e.removed[0]===e.turnId&&new Set(e.removed).size===e.removed.length&&e.removed.every((id:unknown)=>typeof id==='string'&&ids.has(id));
    case 'queue_edited':return validPrompt(e.text);
    case 'queue_moved':return e.before!==e.turnId&&ids.has(e.before);
    case 'checkpoint':return e.state==='saving'||e.state==='saved'||e.state==='failed'&&typeof e.message==='string';
    default:return false;
  }
}
