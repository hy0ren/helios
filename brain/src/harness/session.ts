import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, stat, writeFile, unlink } from 'node:fs/promises';
import { basename, dirname, relative, isAbsolute, join } from 'node:path';
import type { Team, Teams } from './teams.ts';
import { taskKind } from './propose.ts';
import type { Vault, Sensitivity, Note } from '../vault.ts';
import type { Index } from '../index-db.ts';
import type { EventLog } from '../log.ts';
import { COLLECTIONS } from '../collections.ts';
import { moveToTrash } from '../trash.ts';
import type { HarnessEvent, Outcome, SessionEvent, WireEvent } from './events.ts';
import { captureGitCheckpoint, comparisonCheckpoint, createGitWorktree, createGitWorktreeGroup, githubPullCheckout, githubPullSource, githubRepositories, gitReview, isGitBranchRef, linkedProjectRoot, prepareGroupedCheckpointRestore, prepareGitBranchSwitch, prepareGitInit, prepareGithubBranchPush, prepareGithubPublishSource, prepareWorktreeGroupRemoval, prepareWorktreeRemoval, stagedGitCommit, updateGitCheckpointRef, updateGitIndex, worktreeBases, type GitIndexAction, type GitIndexHunk, type GitQuery, type WorktreeRequest } from './git-review.ts';
import { GithubRateLimit, GithubReviewRejected, githubIssueTarget, githubIssueUrl, githubPullTarget, githubPullUrl, pullRevision, type createGithubPullReview, type GithubInboxQuery, type PullPart } from './pull-review.ts';
import { pullWatchUpdate, terminalPull, validPullWatch, type PullWatch } from './pull-monitor.ts';
import { pullViewedStore } from './pull-viewed.ts';
import { changedLines, draftFingerprint, pullDraftStore, reviewHash, validDraft, type DraftInput } from './pull-drafts.ts';
import { pullCreationInput, pullMergeInput, reviewAttempts, reviewerInput, reviewInput, reviewReplyInput } from './pull-submit.ts';
import type { GithubPullPack } from './pull-fetch.ts';
import { pushRepository, type createGithubPush } from './github-push.ts';
import { githubPublishName, type createGithubPublish } from './github-publish.ts';
import { downloadGithubClone, planGithubClone, type GithubClone } from './github-clone.ts';
import { checkpointLabel, checkpointStore, type ProjectCheckpoint } from './checkpoints.ts';
import { worktreeActionRunning } from './worktree-actions.ts';
import { inside, protectedRoots, resolve as resolveProjectPath } from './scope.ts';
import { promptStashStore } from './prompt-stash.ts';
import { validScreenshot } from './image.ts';
import { projectFiles, type ProjectFileQuery } from './tools/filesystem.ts';
export type { HarnessEvent, WireEvent } from './events.ts';
import { EXTERNAL, isExternal, refusal, type External } from './backends/external.ts';
import { GONE } from './tools/task.ts';
import { LEVELS, type Level } from '../capabilities.ts';
import { validModelName } from '../models.ts';
export type Choice = 'Auto' | 'Claude' | 'Codex' | 'Local general' | 'Local coder' | 'Free' | External;
export type Mode = 'default' | 'acceptEdits' | 'plan';
export type Effort = Level;
type CreateSession = { cwd: string; backend: Choice; model?: string; mode: Mode; dirs?: string[]; effort?: Effort; fast?: boolean; ultra?: boolean; thinking?: boolean; team?: string; noninteractive?: boolean };
type NewSessionWorktree = { name: string; branch?: string; carryEdits?: true; start?: string; repositories?: string[] };
type ForkWorktree = Omit<NewSessionWorktree, 'start' | 'repositories'> & { checkpoint?: string };
const validRepositories=(value:unknown):value is string[]=>Array.isArray(value)&&value.length<=32
  && value.every(path=>typeof path==='string'&&path.length<=4096&&isAbsolute(path)&&!/[\0\r\n]/.test(path));
function checkedSessionWorktree(value: unknown, kind?: 'fork' | 'create'): ForkWorktree & NewSessionWorktree {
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
type Organization = { pinned: boolean; archived: boolean };
type Settlement = { id: string; at: number };
type SessionOrganization = Organization & { settled: boolean; settlement?: Settlement; snoozedUntil?: string; autoSettle?: false };
type SessionOrganizationPatch = Partial<Organization & { settled: boolean; snoozedUntil: string | null; autoSettle: boolean }>;
const AUTO_SETTLE_AFTER_MS=7*24*60*60*1000;
type ProjectDefaults = { backend: Exclude<Choice,External>; effort: Effort; model?: string; checkout?: 'worktree'; branchPrefix?: string };
type ProjectOrganization = Organization & { folder: string; defaults?: ProjectDefaults; repositories?: string[] };
type ProjectOrganizationPatch = Partial<Organization & { defaults: ProjectDefaults | null; repositories: string[] }>;
const validOrganizationPatch = (patch: Partial<Organization>) => patch && Object.keys(patch).length === 1
  && Object.entries(patch).every(([key,value])=>(key==='pinned'||key==='archived')&&typeof value==='boolean');
const snoozeDeadline = (value: unknown) => value==='indefinite' ? Infinity
  : typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  ? Date.parse(value) : NaN;
const validSnooze = (value: unknown): value is string => {
  if(value==='indefinite')return true;
  const time=snoozeDeadline(value);
  return Number.isFinite(time)&&new Date(time).toISOString()===value;
};
const validSessionOrganizationPatch = (patch: SessionOrganizationPatch) => !!patch && Object.keys(patch).length===1
  && Object.entries(patch).every(([key,value])=>key==='snoozedUntil' ? value===null||validSnooze(value)
    : (key==='pinned'||key==='archived'||key==='settled'||key==='autoSettle')&&typeof value==='boolean');
const efforts: readonly Effort[] = LEVELS;
const validSessionModel = (backend: Choice, model: unknown) => model===undefined || ((backend==='Claude'||backend==='Codex'||backend==='Antigravity') && validModelName(model));
const validBranchPrefix = (prefix: unknown) => typeof prefix==='string' && prefix.length<=60
  && /^(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)+$/.test(prefix) && !prefix.includes('..') && !prefix.includes('.lock/');
const validProjectDefaults = (value: ProjectDefaults) => value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).every(key=>['backend','effort','model','checkout','branchPrefix'].includes(key))
  && choices.includes(value.backend) && !isExternal(value.backend) && efforts.includes(value.effort) && validSessionModel(value.backend,value.model)
  && (value.checkout===undefined||value.checkout==='worktree') && (value.branchPrefix===undefined||validBranchPrefix(value.branchPrefix));
type ForkSource = { id: string; turnId: string; omitted?: number };
type PullOrigin = { url: string; revision: string };
type LinkedIssue = { url:string; title:string };
type PullTracking = {watch?:PullWatch;checkedAt?:string;error?:string;request?:object};
export interface HarnessConfig { id: string; cwd: string; dirs: readonly string[]; backend: Choice; model?: string; mode: Mode; sensitivity: Sensitivity; effort?: Effort; fast?: boolean; ultra?: boolean; thinking?: boolean; team?: string; noninteractive?: boolean; openedBy?: string; sideOf?: string; forkedFrom?: ForkSource; autoCheckpoint?: true; pullRequests?:readonly PullOrigin[]; githubIssues?:readonly LinkedIssue[] }   // openedBy: the dispatcher window that opened it
export type PermissionCall = Omit<Extract<HarnessEvent, {t:'permission'}>, 't'>;
export type Decision = 'allow' | 'always' | 'deny';
export interface HistoryMessage {
  role: 'user' | 'assistant' | 'tool'; text: string;
  toolCall?: {id:string;name:string;input:unknown}; toolCallId?:string; name?:string;
}
export interface HarnessContext {
  signal: AbortSignal; session: Readonly<HarnessConfig>;
  history: readonly Readonly<HistoryMessage>[];
  historyRevision?: number;
  image?: string;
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
export interface Subs { roles(id: string): string[]; tell(id: string, role: string, text: string, canQueue: boolean, report: (why: 'stopped' | 'error') => void): 'queued' | 'idle' | undefined; followUp(ctx: HarnessContext, role: string, text: string): Promise<void>; saved(id: string): unknown[]; restore(id: string, list: unknown[]): void }
export interface Backend { steering?:true; turn(history: readonly WireEvent[], text: string, ctx: HarnessContext): AsyncIterable<HarnessEvent>; close(): void | Promise<void> }
interface Dependencies {
  vault: Vault; index: Pick<Index,'upsert'>; log: EventLog; dataDir: string;
  backendFactory?: (config: Readonly<HarnessConfig>) => Backend | Promise<Backend>;
  runTool?: (name: string,input: unknown,ctx: HarnessContext) => Promise<unknown>;
  rememberPermission?: (call: PermissionCall,config: Readonly<HarnessConfig>) => Promise<void>;
  approvalPending?: (id: string) => boolean;
  canonicalizeDirs?: (cwd: string,dirs: string[]) => Promise<string[]>;
  teams?: Pick<Teams,'get'|'list'|'save'|'setModel'>;
  propose?: (task: string, cwd: string) => Promise<{ team: Team; why: string[] }>;
  grants?: { covers(cwd: string): Promise<boolean> };   // folders Daniel granted to the external harnesses; none without it
  subs?: Subs;
  githubPull?: ReturnType<typeof createGithubPullReview>;
  githubPullPack?: GithubPullPack;
  githubPush?: ReturnType<typeof createGithubPush>;
  githubPublish?: ReturnType<typeof createGithubPublish>;
  githubClone?: GithubClone;
  pullWatchIntervalMs?:number;
  now?:()=>number;
  autoSettleIntervalMs?:number;
}
// from: another window asked (ask_session); sub: Daniel talking to an idle subagent of this session.
type Message = {id:string;text:string;at:string;localOnly?:true;from?:{id:string;title:string};sub?:string};
type SteeringRequest = {text:string;localOnly:boolean;queuedTurnId?:string;resolve:(delivered:boolean)=>void};
type RecordLine = {kind:'config';config:HarnessConfig;title:string} | {kind:'message';message:Message} | {kind:'event';event:WireEvent} | {kind:'clear'};
interface Session {config:HarnessConfig;projectRoot?:string;worktreeCreatedAt?:number;worktreeGroup?:true;worktreeCleanup?:'pending'|'removed';worktreeSetup?:'pending'|'failed'|'ready';worktreeSetupAttempt?:string;worktreeSetupAt?:number;organization?:SessionOrganization;pullTracking:Map<string,PullTracking>;title:string;customTitle?:true;updatedAt:string;lastActivityAt:number;path:string;records:RecordLine[];events:WireEvent[];messages:Message[];queue:Message[];state:'thinking'|'running'|'waiting'|'idle';listeners:Set<(e:WireEvent)=>void>;checkpointing?:string;active?:{id:string;controller:AbortController;backend?:Backend;steerTarget?:string;steerClosed?:true;steerRequest?:SteeringRequest;steeredSize?:number;denied:string[];failed:boolean;approvals?:Set<string>;permission?:{call:PermissionCall;config:Readonly<HarnessConfig>;resolve:(d:Decision)=>void}}}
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
const maxPullLinks=12;
const maxIssueLinks=24;
function recoverIssueLinks(value:unknown) {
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
function canonicalPullLink(link:string) {
  const target=githubPullTarget(link);
  return target?githubPullUrl(target):null;
}
function recoverPullLinks(config:{pullRequest?:unknown;pullRequests?:unknown}) {
  const entries=config.pullRequests===undefined?(config.pullRequest===undefined?[]:[config.pullRequest]):config.pullRequests;
  if(!Array.isArray(entries)||entries.length>maxPullLinks||!entries.every(validPullOrigin))return null;
  const links=new Map(entries.map(entry=>{
    const url=canonicalPullLink(entry.url)!;
    return [url,{url,revision:entry.revision}] as const;
  }));
  return [...links.values()];
}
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
function transcriptMessages(records:readonly RecordLine[]) {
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
function validRecoveredEvent(e:any,seq:number,ids:Set<string>):boolean {
  if(!e||typeof e!=='object'||Array.isArray(e)||e.seq!==seq||!ids.has(e.turnId))return false;
  switch(e.t){
    case 'user':return typeof e.v==='string'&&(e.sub===undefined||typeof e.sub==='string')&&(e.queued===undefined||e.queued===true)&&(e.undelivered===undefined||typeof e.sub==='string'&&['stopped','error'].includes(e.undelivered))&&(e.from===undefined||typeof e.from?.id==='string'&&typeof e.from?.title==='string')&&(e.screenshot===undefined||e.screenshot===true&&!e.sub&&!e.from);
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
    case 'steer':return validPrompt(e.v)&&(e.queuedTurnId===undefined||e.queuedTurnId!==e.turnId&&ids.has(e.queuedTurnId));
    case 'rewind':return Array.isArray(e.removed)&&e.removed[0]===e.turnId&&new Set(e.removed).size===e.removed.length&&e.removed.every((id:unknown)=>typeof id==='string'&&ids.has(id));
    case 'queue_edited':return validPrompt(e.text);
    case 'queue_moved':return e.before!==e.turnId&&ids.has(e.before);
    case 'checkpoint':return e.state==='saving'||e.state==='saved'||e.state==='failed'&&typeof e.message==='string';
    default:return false;
  }
}
export async function createHarness(deps: Dependencies) {
  const sessions = new Map<string,Session>(); const tasks=new Set<Promise<void>>(); const cleanups=new Set<Promise<void>>(); const backendClosures=new WeakMap<Backend,Promise<void>>(); let closed=false; let chain:Promise<unknown>=Promise.resolve();
  const mutate = <T>(fn:()=>Promise<T>):Promise<T> => {const p=chain.then(fn);chain=p.catch(()=>{});return p;};
  const now=deps.now??Date.now;
  const newSettlement=():Settlement=>({id:randomUUID(),at:now()});
  const grants=deps.grants??{covers:async()=>false};
  const getSession=(id:string)=>{const s=sessions.get(id);if(!s)throw Error('Session not found');return s;};
  const stash=promptStashStore(deps.dataDir);
  const checkpoints=checkpointStore(deps.dataDir), capturing=new Set<string>();
  const viewedFiles=pullViewedStore(deps.dataDir);
  const reviewDrafts=pullDraftStore(deps.dataDir);
  const submissions=reviewAttempts(deps.dataDir);
  const requestingReviewers=new Set<string>();
  const mergingPulls=new Set<string>();
  const projectScope=(cwd:string)=>({cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]});
  const cloning=new Set<string>();
  const publishing=new Set<string>();
  const usesCheckout=(s:Session,checkout:string)=>[s.config.cwd,...s.config.dirs]
    .some(path=>inside(path,checkout)||inside(checkout,path));
  const worktreeUsed=(checkout:string)=>[...sessions.values()].some(s=>usesCheckout(s,checkout));
  const worktreeInUse='A saved project session uses this folder.';
  const requireIdleCheckout=(cwd:string,operation='restoring')=>{
    if([...sessions.values()].some(s=>(working(s)||capturing.has(s.config.id))&&usesCheckout(s,cwd))){
      throw Error('Wait for project sessions using this checkout to finish before '+operation);
    }
  };
  const checkpointPaths=(s:Session)=>[s.config.cwd,...(s.worktreeGroup?s.config.dirs:[])];
  const checkpointScope=(s:Session)=>({...projectScope(s.config.cwd),dirs:s.worktreeGroup?[...s.config.dirs]:[]});
  function requireIdleCheckouts(s:Session) {
    for(const path of checkpointPaths(s))requireIdleCheckout(path);
  }
  async function requireUnsharedWorktree(source:Session) {
    const paths=checkpointPaths(source);
    for(const peer of sessions.values()){
      if(peer===source||!paths.some(path=>usesCheckout(peer,path)))continue;
      if(!working(peer)&&!capturing.has(peer.config.id)){
        try{await requireSavedSession(peer.config.id);}
        catch(error){if((error as Error).message==='Session not found')continue;throw error;}
      }
      throw Error('Another project session uses this checkout');
    }
  }
  async function prepareGroupCleanup(id:string) {
    const source=getSession(await requireSavedSession(id));
    if(!source.worktreeGroup||source.worktreeCleanup==='removed')throw Error('This session has no coordinated workspace to clean up');
    requireIdleCheckouts(source);
    await requireUnsharedWorktree(source);
    if(await worktreeActionRunning(summary(source),deps.dataDir))throw Error('Wait for the worktree action to finish before cleaning up');
    return {source,plan:await prepareWorktreeGroupRemoval(checkpointScope(source),source.worktreeCleanup==='pending')};
  }
  async function captureProjectCheckpoint(s:Session,linkedOnly=false):Promise<ProjectCheckpoint> {
    const [main,...paths]=checkpointPaths(s);
    const snapshot=await captureGitCheckpoint(projectScope(main),linkedOnly||paths.length>0);
    if(!paths.length)return snapshot;
    const companions=[];
    for(const path of paths)companions.push({path,snapshot:await captureGitCheckpoint(projectScope(path),true)});
    return {...snapshot,companions};
  }
  function checkpointRefs(s:Session,snapshot:ProjectCheckpoint) {
    const parts=[{path:s.config.cwd,snapshot},...(snapshot.companions??[])];
    if(parts.slice(1).some(({path})=>!s.worktreeGroup||!s.config.dirs.includes(path)))throw Error('A saved repository is outside this worktree group');
    return parts;
  }
  async function persistCheckpoint(s:Session,turnId:string,label:string,snapshot:ProjectCheckpoint,automatic?:true,before?:string) {
    const id=await requireSavedSession(s.config.id), checkpoint=randomUUID(), refs=checkpointRefs(s,snapshot);
    const retained:typeof refs=[];
    let result:Awaited<ReturnType<typeof checkpoints.add>>;
    try {
      for(const ref of refs){await updateGitCheckpointRef(projectScope(ref.path),ref.snapshot,checkpoint);retained.push(ref);}
      result=await checkpoints.add(id,checkpoint,turnId,label,snapshot,automatic,before);
    } catch(error){
      for(const ref of retained)await updateGitCheckpointRef(projectScope(ref.path),ref.snapshot,checkpoint,true).catch(()=>{});
      throw error;
    }
    for(const old of result.expired)for(const ref of checkpointRefs(s,old))await updateGitCheckpointRef(projectScope(ref.path),ref.snapshot,old.id,true).catch(()=>{});
    return result.saved;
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
        &&typeof row.pinned==='boolean'&&typeof row.archived==='boolean'
        &&(row.defaults===undefined||validProjectDefaults(row.defaults))
        &&(row.repositories===undefined||validRepositories(row.repositories))))throw Error('Invalid project organization');
      return rows.map(({folder,pinned,archived,defaults,repositories})=>({folder,pinned,archived,...(defaults?{defaults}:{}),
        ...(repositories?.length?{repositories}:{})}));
    } catch { throw Error('Could not read project organization'); }
  }
  const organizeProject=(folder:string,patch:ProjectOrganizationPatch)=>mutate(async()=>{
    const defaultsPatch=patch && Object.keys(patch).length===1 && Object.hasOwn(patch,'defaults')
      && (patch.defaults===null || validProjectDefaults(patch.defaults!));
    const repositoriesPatch=patch && Object.keys(patch).length===1 && Object.hasOwn(patch,'repositories') && validRepositories(patch.repositories);
    if(closed||!validProjectFolder(folder)||!(defaultsPatch||repositoriesPatch||validOrganizationPatch(patch)))throw Error('Invalid project organization request');
    const rows=await projectOrganization(), index=rows.findIndex(row=>row.folder===folder);
    if(index<0&&![...sessions.values()].some(s=>(s.projectRoot||s.config.cwd)===folder))throw Error('Unknown project');
    const {defaults,repositories,...row}={folder,pinned:false,archived:false,...rows[index],...patch};
    const additional=repositoriesPatch?[...new Set(repositories)].filter(path=>path!==folder):repositories;
    if(repositoriesPatch)for(const path of additional!){
      const scope=projectScope(path);
      const canonical=await resolveProjectPath('.',scope);
      if((await protectedRoots(scope)).some(root=>inside(canonical,root)))throw Error('This folder contains protected Helios data');
      if(!await worktreeBases(scope))throw Error('Choose a Git repository folder');
    }
    const next={...row,...(defaults?{defaults}:{}),...(additional?.length?{repositories:additional}:{})};
    const keep=next.pinned||next.archived||next.defaults||next.repositories;
    if(index<0) { if(keep)rows.push(next); }
    else if(keep)rows[index]=next;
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
  async function requireSideParent(s:Session) {
    if(!s.config.sideOf)return;
    if(s.organization?.archived)throw Error('Unarchive this side chat before continuing it');
    const parent=getSession(await requireSavedSession(s.config.sideOf));
    if(parent.organization?.archived)throw Error('Unarchive the parent session before continuing this side chat');
  }
  const snapshot=(s:Session)=>Object.freeze({...s.config,dirs:Object.freeze([...s.config.dirs]),...(s.config.forkedFrom?{forkedFrom:Object.freeze({...s.config.forkedFrom})}:{}),
    ...(s.config.githubIssues?{githubIssues:Object.freeze(s.config.githubIssues.map(issue=>Object.freeze({...issue})))}:{}),
    ...(s.config.pullRequests?{pullRequests:Object.freeze(s.config.pullRequests.map(link=>Object.freeze({...link})))}:{})});
  const canSteer=(a:Session['active'])=>!!(a?.backend?.steering&&a.steerTarget&&!a.steerClosed&&!a.failed&&!a.permission&&!a.controller.signal.aborted);
  const summary=(s:Session)=>({...snapshot(s),...(s.worktreeCreatedAt!==undefined?{worktreeCreatedAt:s.worktreeCreatedAt}:{}),...(s.worktreeGroup?{worktreeGroup:true as const}:{}),...(s.worktreeCleanup?{worktreeCleanup:s.worktreeCleanup}:{}),...(s.worktreeSetup?{worktreeSetupManaged:true as const}:{}),...(s.worktreeSetup && s.worktreeSetup!=='ready'?{worktreeSetup:s.worktreeSetup,worktreeSetupAttempt:s.worktreeSetupAttempt,worktreeSetupAt:s.worktreeSetupAt}:{}),...(s.config.pullRequests?.length?{pullRequest:{...s.config.pullRequests[0]}}:{}),...s.organization,settled:s.organization?.settled??false,...(s.projectRoot?{projectRoot:s.projectRoot}:{}),title:s.title,updatedAt:s.updatedAt,pendingPermissionId:s.active?.permission?.call.id,...(canSteer(s.active)?{steerTurnId:s.active!.id}:{}),state:s.state==='idle'&&working(s)?'thinking':s.state,subs:deps.subs?.roles(s.config.id)??[]});
  function closeBackend(backend?:Backend):Promise<void> {
    if(!backend)return Promise.resolve();
    const existing=backendClosures.get(backend);if(existing)return existing;
    const cleanup=Promise.resolve().then(()=>backend.close());backendClosures.set(backend,cleanup);cleanups.add(cleanup);
    void cleanup.then(()=>cleanups.delete(cleanup),()=>cleanups.delete(cleanup));return cleanup;
  }
  function workspaceState(s:Session,event?:WireEvent) {
    const status=event?.t==='status'?event.state:s.state;
    if(s.worktreeSetup==='failed')return 'attention';
    if(s.worktreeSetup==='pending')return 'working';
    if(status==='waiting'||event?.t==='permission'||event?.t==='approval'||[...s.active?.approvals??[]].some(id=>deps.approvalPending?.(id)))return 'attention';
    if(status!=='idle'||working(s)||event?.t==='user'&&!event.undelivered)return 'working';
    const watching=[...s.pullTracking.values()].filter(row=>row.watch?.enabled);
    if(watching.some(({watch})=>watch?.snapshot.conflict||watch?.snapshot.runFailures||/^(failure|error):/.test(watch?.snapshot.status??'')))return 'attention';
    return watching.length?'working':'idle';
  }
  async function save(s:Session, event?: WireEvent) {
    const file=await deps.vault.resolve(`System/Harness/${s.config.id}.jsonl`); await mkdir(dirname(file),{recursive:true,mode:0o700});
    const events = event ? [...s.events, event] : s.events;
    const records = event ? [...s.records, {kind:'event',event}] : s.records;
    let body='';
    for(const m of s.messages){
      body+=`### Daniel · ${m.at}\n\n${escapeBody(m.from?`From ${m.from.title}: ${m.text}`:m.sub?`To ${m.sub}: ${m.text}`:m.text)}\n\n`;
      const turnEvents=events.filter(e=>e.turnId===m.id); let reply='';
      for(const e of turnEvents){if(e.t==='text'&&e.sub===m.sub)reply+=e.v;else if(e.t==='steer')reply+=`\n\n> Daniel steered: ${e.v.replaceAll('\n','\n> ')}\n\n`;else if(e.t==='tool_call')reply+=`\n> Tool: ${e.name}\n`;else if(e.t==='tool_result')reply+=`\n> ${e.ok?'Done':'Failed'}: ${e.summary}\n`;else if(e.t==='error')reply+=`\n> ${e.message}\n`;}
      if(turnEvents.length)body+=`### Helios · ${m.at} · ${s.config.backend}\n\n${escapeBody(reply)}\n\n`;
    }
    const temp=`${file}.tmp-${randomUUID()}`;
    // Its subagents' kept conversations ride along, as one last line rewritten with every save (restored on startup).
    const subs=deps.subs?.saved(s.config.id)??[];
    const metadata=[{kind:'activity',at:s.lastActivityAt},...(s.worktreeCreatedAt!==undefined?[{kind:'worktreeCreated',at:s.worktreeCreatedAt}]:[]),...(s.worktreeGroup?[{kind:'worktreeGroup'}]:[]),...(s.worktreeCleanup?[{kind:'worktreeCleanup',state:s.worktreeCleanup}]:[]),...(s.worktreeSetup?[{kind:'worktreeSetup',state:s.worktreeSetup,attempt:s.worktreeSetupAttempt,at:s.worktreeSetupAt}]:[]),...(subs.length?[{kind:'subs',subs}]:[]),...(s.organization?[{kind:'organization',...s.organization}]:[]),
      ...[...s.pullTracking].flatMap(([link,{watch}])=>watch?[{kind:'pullWatch',link,watch}]:[]),
      ...(s.customTitle?[{kind:'customTitle'}]:[])];
    try {
      await writeFile(temp,[...records,...metadata].map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx',mode:0o600});
      const note=await deps.vault.write(s.path,{id:s.config.id,type:'harness',title:s.title,cwd:s.config.cwd,dirs:[...s.config.dirs],backend:s.config.backend,mode:s.config.mode,effort:s.config.effort??'medium',...(s.config.fast?{fast:true}:{}),...(s.config.ultra?{ultra:true}:{}),...(s.config.thinking===false?{thinking:false}:{}),...(s.config.team?{team:s.config.team}:{}),...(s.organization?.settled?{settled:true}:{}),...(s.organization?.snoozedUntil?{snoozedUntil:s.organization.snoozedUntil}:{}),...(s.organization?.autoSettle===false?{autoSettle:false}:{}),...(s.worktreeSetup==='pending'||s.worktreeSetup==='failed'?{worktreeSetup:s.worktreeSetup}:{}),workspaceState:workspaceState(s,event),workspaceActivityAt:s.lastActivityAt,sensitivity:s.config.sensitivity,source:{kind:'user',ref:s.config.id}},body);
      await rename(temp,file);
      try { deps.index.upsert('chats',COLLECTIONS.chats.toRecord(note),note); }
      catch { console.error('helios: could not index harness session', s.config.id); }
    } catch(e){await unlink(temp).catch(()=>{});throw e;}
  }
  async function emit(s:Session,event:SessionEvent,turnId:string) {
    const wire={...event,seq:s.events.length+1,turnId} as WireEvent;
    const {organization:previous,lastActivityAt}=s;
    if(event.t==='user'&&!event.undelivered||event.t==='steer'||event.t==='rewind'||event.t==='permission'||event.t==='approval'||event.t==='status'&&event.state==='idle')s.lastActivityAt=now();
    if(previous?.snoozedUntil&&(event.t==='user'&&!event.undelivered||event.t==='permission'||event.t==='approval'||event.t==='error'||event.t==='checkpoint'&&event.state==='failed')){
      s.organization={...previous,snoozedUntil:undefined};
    }
    try { await save(s,wire); }
    catch(error){s.organization=previous;s.lastActivityAt=lastActivityAt;throw error;}
    if(event.t==='approval'&&s.active?.id===turnId)(s.active.approvals??=new Set()).add(event.id);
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
    const {title,updatedAt,organization,config}=s, recordCount=s.records.length;
    if(m.localOnly&&config.sensitivity!=='local'){
      s.config={...config,sensitivity:'local'};
      s.records.push({kind:'config',config:s.config,title});
    }
    if(organization?.settled&&!m.sub)s.organization={...organization,settled:false,settlement:undefined};
    s.messages.push(m);s.updatedAt=m.at;s.records.push({kind:'message',message:m});
    if(s.messages.length===1&&!s.customTitle){s.title=m.text.trim().slice(0,100);s.records.push({kind:'config',config:s.config,title:s.title});}
    try { await emit(s,event,m.id); }
    catch(error){s.messages.pop();s.records.length=recordCount;s.title=title;s.updatedAt=updatedAt;s.organization=organization;s.config=config;throw error;}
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
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!(previous?['backend','model','mode','dirs','effort','fast','ultra','thinking','team']:['cwd','backend','model','mode','dirs','effort','fast','ultra','thinking','team','noninteractive']).includes(k))||(!previous&&raw.noninteractive!==undefined&&typeof raw.noninteractive!=='boolean'))throw Error('Invalid harness config');
    const c={...previous,...raw};
    const model=Object.hasOwn(raw,'model') ? raw.model : c.backend===previous?.backend ? previous?.model : undefined;
    if(!validSessionModel(c.backend,model) && !(previous && model===null))throw Error('Invalid session model');
    if(typeof c.cwd!=='string'||!isAbsolute(c.cwd)||!choices.includes(c.backend)||!['default','acceptEdits','plan'].includes(c.mode)||(c.effort!==undefined&&!efforts.includes(c.effort))||[c.fast,c.ultra,c.thinking].some(b=>b!==undefined&&typeof b!=='boolean')||(c.team!==undefined&&(typeof c.team!=='string'||(c.team!==''&&!/^[a-z0-9][a-z0-9-]{0,40}$/.test(c.team))))||!Array.isArray(c.dirs??[])||(c.dirs??[]).length>32||(c.dirs??[]).some((d:any)=>typeof d!=='string'||!isAbsolute(d)))throw Error('Invalid harness config');
    if(previous&&c.cwd!==previous.cwd)throw Error('Working folder is immutable');
    const cwd=await realpath(c.cwd);if(!(await stat(cwd)).isDirectory())throw Error('Invalid working folder');
    const dirs=deps.canonicalizeDirs?await deps.canonicalizeDirs(cwd,c.dirs??[]):await Promise.all((c.dirs??[]).map(async(d:string)=>{const p=await realpath(d);if(!(await stat(p)).isDirectory())throw Error('Invalid added directory');return p;}));
    let sensitivity: Sensitivity=previous?.sensitivity??'cloud';
    for(const p of [cwd,...dirs]){const rel=relative(deps.vault.root,p);if(!rel.startsWith('..')&&!isAbsolute(rel)){const level=await deps.vault.sensitivityFor(`${rel}/.harness-sensitivity.md`);if(levels.indexOf(level)>levels.indexOf(sensitivity))sensitivity=level;}}
    if(previous?.sideOf&&isExternal(c.backend))throw Error('Use a Helios model for a side chat with inherited conversation');
    if(sensitivity==='local'&&(['Claude','Codex','Free'].includes(c.backend)||isExternal(c.backend)))throw Error('Local session cannot use cloud backend');
    if(c.team){if(!deps.teams)throw Error('Teams unavailable');await deps.teams.get(c.team);}
    const config:HarnessConfig={id:previous?.id??`chat-${randomUUID()}`,cwd,dirs:[...new Set(dirs)] as string[],backend:c.backend,mode:c.mode,sensitivity,effort:c.effort??'medium',...(c.fast?{fast:true}:{}),...(c.ultra?{ultra:true}:{}),...(c.thinking===false?{thinking:false}:{}),...(c.team?{team:c.team}:{}),...(c.noninteractive?{noninteractive:true}:{}),...(previous?.openedBy?{openedBy:previous.openedBy}:{}),...(previous?.sideOf?{sideOf:previous.sideOf}:{}),...(previous?.forkedFrom?{forkedFrom:previous.forkedFrom}:{}),...(previous?.autoCheckpoint?{autoCheckpoint:true}:{}),...(previous?.pullRequests?{pullRequests:previous.pullRequests}:{}),...(previous?.githubIssues?{githubIssues:previous.githubIssues}:{})};
    if (model) config.model=model;
    const why=await refusal(config,grants);if(why)throw Error(why);
    return config;
  }
  const projectRoot=(cwd:string)=>linkedProjectRoot({cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]});
  async function inheritConfig(source:Session,cwd:string,dirs:readonly string[]) {
    const {mode,effort,backend,model}=source.config;
    const config=await validate({cwd,dirs,mode,effort,backend:'Local coder'});
    const level=await deps.vault.sensitivityFor(source.path);
    config.sensitivity=levels[Math.max(...[config.sensitivity,source.config.sensitivity,level].map(v=>levels.indexOf(v)))] as Sensitivity;
    if(!isExternal(backend)&&(config.sensitivity==='cloud'||LOCAL_MODELS.includes(backend))){
      config.backend=backend;
      if(model)config.model=model;
    }
    return config;
  }
  function replayConversation(s:Session,context:ForkTurn[]) {
    for(const {text,reply,outcome} of context){
      const message={id:randomUUID(),text,at:s.updatedAt};
      s.messages.push(message);s.records.push({kind:'message',message});
      const entries:SessionEvent[]=[{t:'user',v:text},
        ...(outcome==='error'||outcome==='interrupted'?[{t:'status',state:'thinking'} as const]:[]),
        ...(reply?[{t:'text',v:reply} as const]:[]),{t:'done',outcome},{t:'status',state:'idle'}];
      for(const entry of entries){
        const event={...entry,turnId:message.id,seq:s.events.length+1};
        s.events.push(event);s.records.push({kind:'event',event});
      }
    }
  }
  const fresh=async(config:HarnessConfig):Promise<Session>=>({config,pullTracking:new Map(config.pullRequests?.map(({url})=>[url,{}])),projectRoot:await projectRoot(config.cwd),title:'New harness session',updatedAt:new Date().toISOString(),lastActivityAt:now(),path:`Chats/${new Date().toISOString().slice(0,10)}-${config.id}.md`,records:[{kind:'config',config,title:'New harness session'}],events:[],messages:[],queue:[],state:'idle',listeners:new Set()});
  async function saveGithubSession(config:HarnessConfig,label:string,title:string,worktreeCreatedAt?:number) {
    const s=await fresh(config);
    s.worktreeCreatedAt=worktreeCreatedAt;
    s.title=(label+(title?' · '+title.replace(/[\x00-\x1f\x7f]+/g,' '):'')).slice(0,100);
    s.customTitle=true;
    s.records=[{kind:'config',config,title:s.title},{kind:'customTitle'}];
    await save(s);
    sessions.set(config.id,s);
    return s;
  }
  async function createSession(input:CreateSession, firstMessage?:string, worktreeCreatedAt?:number, waitForWorktreeSetup=false, worktreeGroup?:true) {
    const session=await mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const config=await validate(input), s=await fresh(config);
      s.worktreeCreatedAt=worktreeCreatedAt;
      s.worktreeGroup=worktreeGroup;
      if(waitForWorktreeSetup){s.worktreeSetup='pending';s.worktreeSetupAttempt=randomUUID();s.worktreeSetupAt=now();}
      if(firstMessage!==undefined) {
        const m={id:randomUUID(),text:firstMessage,at:new Date().toISOString()};
        await enqueue(s,m,{t:'user',v:firstMessage});
      } else await save(s);
      sessions.set(config.id,s);
      return s;
    });
    if(firstMessage!==undefined)start(session);
    return {id:session.config.id};
  }
  async function create(raw:CreateSession & {worktree?:NewSessionWorktree;firstMessage?:string;waitForWorktreeSetup?:true}) {
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid harness config');
    const {worktree,firstMessage,waitForWorktreeSetup,...input}=raw;
    if(waitForWorktreeSetup!==undefined && (waitForWorktreeSetup!==true || !Object.hasOwn(raw,'worktree')))throw Error('Invalid worktree setup wait');
    if(Object.hasOwn(raw,'firstMessage')&&!validPrompt(firstMessage))throw Error('Invalid first project message');
    if(!Object.hasOwn(raw,'worktree'))return createSession(input,firstMessage);
    if(closed)throw Error('Harness closed');
    const {repositories,...checkout}=checkedSessionWorktree(worktree,'create');
    if(isExternal(input.backend))throw Error('Choose an existing folder already granted to this model');
    if(repositories?.length) {
      if(Object.hasOwn(input,'dirs'))throw Error('Choose the repositories to isolate in the worktree request');
      const source=await validate({...input,dirs:repositories});
      const scope={...projectScope(source.cwd),dirs:[...source.dirs]};
      const group=await createGitWorktreeGroup(scope,{...checkout,start:checkout.start??'HEAD'},source.dirs);
      try { return await createSession({...input,cwd:group.path,dirs:group.dirs},firstMessage,now(),waitForWorktreeSetup,true); }
      catch(error){throw Error(`Worktrees kept at ${dirname(group.path)}. Open the main checkout at ${group.path} to retry. ${(error as Error).message}`);}
    }
    const source=await validate(input);
    const {path}=await createGitWorktree({cwd:source.cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]}, {...checkout,start:checkout.start??'HEAD'});
    const worktreeCreatedAt=now();
    try { return await createSession({...input,cwd:path},firstMessage,worktreeCreatedAt,waitForWorktreeSetup); }
    catch(error){throw Error(`Worktree created at ${path}. Open that folder to retry. ${(error as Error).message}`);}
  }
  async function compareModels(raw:any) {
    if(!raw || typeof raw!=='object' || Array.isArray(raw) || Object.keys(raw).some(k=>!['cwd','mode','firstMessage','worktree','models','revision','waitForWorktreeSetup'].includes(k))
      || (raw.revision!==undefined && (typeof raw.revision!=='string' || !/^[a-f0-9]{64}$/.test(raw.revision)))
      || (raw.waitForWorktreeSetup!==undefined && raw.waitForWorktreeSetup!==true)
      || !validPrompt(raw.firstMessage) || !Array.isArray(raw.models) || raw.models.length<1 || raw.models.length>8) throw Error('Invalid model comparison');
    const worktree=raw.worktree;
    if(!worktree || typeof worktree!=='object' || Array.isArray(worktree) || Object.keys(worktree).some(k=>!['start','carryEdits','branchPrefix'].includes(k))
      || (worktree.start!==undefined && worktree.start!=='HEAD' && !isGitBranchRef(worktree.start))
      || (worktree.carryEdits!==undefined && worktree.carryEdits!==true)
      || (worktree.carryEdits && worktree.start!==undefined && worktree.start!=='HEAD')
      || (worktree.branchPrefix!==undefined && !validBranchPrefix(worktree.branchPrefix))) throw Error('Invalid model comparison worktree');
    const seen=new Set<string>();
    for(const choice of raw.models) {
      if(!choice || typeof choice!=='object' || Array.isArray(choice) || Object.keys(choice).some(k=>!['backend','model','effort'].includes(k))
        || !choices.includes(choice.backend) || isExternal(choice.backend) || !validSessionModel(choice.backend,choice.model)
        || (choice.effort!==undefined && !efforts.includes(choice.effort))) throw Error('Invalid model comparison choice');
      const key=JSON.stringify([choice.backend,choice.model??null]);
      if(seen.has(key)) throw Error('Duplicate model comparison choice');
      seen.add(key);
    }
    if(closed) throw Error('Harness closed');
    for(const choice of raw.models) await validate({cwd:raw.cwd,mode:raw.mode,...choice});
    const cwd=await realpath(raw.cwd), scope={cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]};
    const checkpoint=await comparisonCheckpoint(scope,worktree.start??'HEAD',!!worktree.carryEdits);
    const revision=reviewHash([cwd,checkpoint]);
    if(raw.revision!==undefined && raw.revision!==revision) throw Error('The starting checkout changed. Start a new comparison to use its current state.');
    const results=[];
    for(const choice of raw.models) {
      const identity={backend:choice.backend,...(choice.model!==undefined?{model:choice.model}:{})};
      try {
        const suffix=randomUUID().slice(0,12), name=`helios-compare-${suffix}`;
        const branch=(worktree.branchPrefix??'helios/')+'compare-'+suffix;
        const {path}=await createGitWorktree(scope,{name,start:'HEAD',branch},{checkpoint});
        const worktreeCreatedAt=now();
        try { results.push({...identity,...await createSession({cwd:path,mode:raw.mode,...choice},raw.firstMessage,worktreeCreatedAt,raw.waitForWorktreeSetup===true)}); }
        catch(error) { throw Error(`Worktree created at ${path}. Open that folder to retry. ${(error as Error).message}`); }
      } catch(error) { results.push({...identity,error:(error as Error).message}); }
    }
    return {results,revision};
  }
  // Known ground for a dispatcher (dispatcher spec): a granted folder or a live project's folder, or inside one. The vault
  // and brain data never are, nor is a folder holding them. cwd is already resolved; project folders were when created.
  async function known(cwd:string) {
    const off=await Promise.all([deps.vault.root,deps.dataDir].map(p=>realpath(p).catch(()=>p)));
    if(off.some(p=>within(p,cwd)||within(cwd,p)))return false;
    if(await grants.covers(cwd))return true;
    for(const s of sessions.values())if(!s.worktreeCleanup&&within(s.config.cwd,cwd)&&await deps.vault.read(s.path).then(()=>true,()=>false))return true;   // a trashed project no longer counts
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
  // Image bytes are kept off the session journal and used only by the turn that owns them.
  const screenshots=new Map<string,{data:string;backend:Choice}>();
  const lastTurn=(t:Session)=>t.messages.findLast(m=>!m.sub)?.id??'';
  // With a turnId, only that turn (an asking window stopping its ask): Daniel's own queued messages stay.
  const interrupt=(id:string,turnId?:string)=>mutate(async()=>{const s=getSession(id),a=turnId===undefined||s.active?.id===turnId?s.active:undefined;const queued=turnId===undefined?s.queue.splice(0):s.queue.filter(m=>m.id===turnId);if(turnId!==undefined){if(!a&&!queued.length)return;s.queue=s.queue.filter(m=>m.id!==turnId);}if(a){if(a.permission){await emit(s,{t:'permission_resolved',id:a.permission.call.id,decision:'deny'},a.id);a.permission.resolve('deny');a.permission=undefined;}a.controller.abort();s.active=undefined;void closeBackend(a.backend).catch(()=>{});}s.records.push({kind:'clear'});for(const m of queued){screenshots.delete(m.id);await emit(s,{t:'error',message:'Queued message cancelled by interrupt'},m.id);await emit(s,{t:'done',outcome:'interrupted'},m.id);await emit(s,{t:'status',state:'idle'},m.id);}if(a){await emit(s,{t:'error',message:'Turn interrupted'},a.id);await emit(s,{t:'done',outcome:'interrupted'},a.id);await emit(s,{t:'status',state:'idle'},a.id);}else await save(s);});
  async function requestSteering(id:string,turnId:string,read:(s:Session)=>Omit<SteeringRequest,'resolve'>|undefined) {
    const request=await mutate(async()=>{
      const s=getSession(await requireSavedSession(id)), a=s.active;
      if(closed||!a||a.id!==turnId||!canSteer(a)||a.steerRequest)return;
      const next=read(s);
      if(!next||next.localOnly&&!a.steerTarget?.startsWith('local-'))return;
      const prompt=s.messages.find(m=>m.id===a.id);
      if((a.steeredSize??prompt?.text.length??0)+next.text.length>200_000)throw Error('This turn’s steering text is too long');
      const {promise,resolve}=Promise.withResolvers<boolean>();
      a.steerRequest={...next,resolve};
      return {promise};
    });
    return request ? await request.promise : false;
  }
  const logRun=(title:string,outcome:'done'|'fail'|'cancel',detail:string,from:string)=>void deps.log.append({type:'run',agent:'Helios',title,outcome,detail,link:['Chat',from]}).catch(()=>{});
  async function pump(s:Session) {
    const claim=await mutate(async()=>{
      if(closed||s.active||s.checkpointing||s.worktreeSetup==='pending'||s.worktreeSetup==='failed'||!s.queue.length)return;
      const m=s.queue.shift()!;
      const screenshot=screenshots.get(m.id);
      screenshots.delete(m.id);
      const active:NonNullable<Session['active']>={id:m.id,controller:new AbortController(),denied:[],failed:false};
      active.controller.signal.addEventListener('abort',()=>active.steerRequest?.resolve(false),{once:true});
      s.active=active;
      return {m,active,config:snapshot(s),screenshot};
    });
    if(!claim)return;
    const {m,active,config,screenshot}=claim;
    const current=()=>!closed&&s.active===active&&!active.controller.signal.aborted;
    // A window tool's call and prompt carry the target window's title, so the app never looks it up: an opened window
    // is titled by its task; wait, read and stop name only windows this one opened.
    const titled=(e:any)=>{
      const t=sessions.get(e.input?.session);
      if(e.name==='open_session'&&typeof e.input?.task==='string')return {...e,title:e.input.task.trim().slice(0,100)};
      return t&&(e.name==='ask_session'||['wait_session','read_session','stop_session'].includes(e.name)&&t.config.openedBy===config.id)?{...e,title:t.title}:e;
    };
    // Reasoning goes to whoever is watching now and nowhere else: it keeps the last seq, so replays and the CLI skip it.
    const think=(v:string,sub?:string)=>mutate(async()=>{if(!current()||typeof v!=='string'||!v)return;const wire={t:'thinking',v,...(typeof sub==='string'?{sub}:{}),seq:s.events.length,turnId:m.id,live:true} as unknown as WireEvent;for(const fn of s.listeners){try{fn(structuredClone(wire));}catch{}}});
    const publish=(e:HarnessEvent)=>e.t==='thinking'?think(e.v,e.sub):mutate(async()=>{if(!['text','tool_call','tool_result','permission','approval','status','backend','error','done'].includes(e.t)&&!((e as any).t==='user'&&typeof (e as any).sub==='string'))throw Error('Invalid backend event');if(current()){
      if(e.t==='error')active.failed=true;
      if(e.t==='backend'&&ownPrompt(m))active.steerTarget=e.target;
      await emit(s,titled(e),m.id);
    }});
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
        if(e.t==='steer')history.push({role:'user',text:e.v});
        if(e.t==='tool_call')history.push({role:'assistant',text:'',toolCall:{id:e.id,name:e.name,input:structuredClone(e.input)}});
        if(e.t==='tool_result'){const call=s.events.find(call=>call.t==='tool_call'&&call.turnId===e.turnId&&call.id===e.id);history.push({role:'tool',text:e.summary,toolCallId:e.id,name:call?.t==='tool_call'?call.name:undefined});}
      }
    }
    const ctx:HarnessContext={signal:active.controller.signal,session:config,history:Object.freeze(history.map(value=>Object.freeze(value))),historyRevision:s.events.findLast(event=>event.t==='rewind')?.seq,...(screenshot?{image:screenshot.data}:{}),emit:publish,getSensitivity:()=>s.config.sensitivity,denied:name=>{if(typeof name==='string'&&!active.denied.includes(name))active.denied.push(name);},
      // One level: an opened window never opens or asks windows. One hop: a window answering another opens and asks none,
      // and starts no subagent unless its own dispatcher is the one asking.
      runTool:async(name,input)=>{if(!current())throw Error('Turn interrupted');
        if(config.openedBy&&(name==='open_session'||name==='ask_session'))return {ok:false,output:ONE_LEVEL};
        if(m.from&&(name==='ask_session'||name==='open_session'||name==='task'&&m.from.id!==config.openedBy))return {ok:false,output:ONE_HOP};if(!deps.runTool)throw Error('Tools unavailable');return deps.runTool(name,input,ctx);},
      takeSteering:finishing=>mutate(async()=>{
        const request=active.steerRequest;
        active.steerRequest=undefined;
        const at=request?.queuedTurnId ? s.queue.findIndex(item=>item.id===request.queuedTurnId&&ownPrompt(item)&&item.text===request.text) : -1;
        if(!request||!current()||request.queuedTurnId&&at<0||request.localOnly&&!active.steerTarget?.startsWith('local-')){
          if(finishing)active.steerClosed=true;
          request?.resolve(false);
          return;
        }
        const previous=s.config, raised=request.localOnly&&previous.sensitivity!=='local';
        if(raised){s.config={...previous,sensitivity:'local'};s.records.push({kind:'config',config:s.config,title:s.title});}
        const messages=s.messages;
        const queued=at<0 ? undefined : s.queue.splice(at,1)[0];
        if(queued)s.messages=messages.filter(item=>item.id!==queued.id);
        try { await emit(s,{t:'steer',v:request.text,...(queued?{queuedTurnId:queued.id}:{})},m.id); }
        catch(error) {
          if(raised){s.records.pop();s.config=previous;}
          if(queued){s.queue.splice(at,0,queued);s.messages=messages;}
          request.resolve(false);throw error;
        }
        active.steeredSize=(active.steeredSize??m.text.length)+request.text.length;
        request.resolve(true);
        return request.text;
      }),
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
      if(screenshot&&(config.backend!==screenshot.backend||ctx.getSensitivity()!=='cloud'))throw Error('The model or privacy level changed. Reattach the image to send it again.');
      const why=await refusal(config,grants);if(why)throw Error(why);   // a grant can be revoked between turns
      if(config.autoCheckpoint&&ownPrompt(m)&&s.projectRoot&&s.projectRoot!==config.cwd){
        try {
          await requireUnsharedWorktree(s);
          if(!current())return;
          const saved=await captureProjectCheckpoint(s,true);
          await mutate(async()=>{
            if(!current())return;
            await requireUnsharedWorktree(s);
            await persistCheckpoint(s,m.id,('Before '+m.text.replace(/[\s\0]+/g,' ').trim()).slice(0,100),saved,true,config.cwd);
          });
        } catch { /* A missing snapshot leaves the conversation-only rewind available. */ }
        if(!current())return;
      }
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
        active.steerRequest?.resolve(false);
        active.steerRequest=undefined;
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
      if(s.worktreeGroup)await requireUnsharedWorktree(s);
      const snapshot=await captureProjectCheckpoint(s);
      const label=m.text.replace(/[\s\0]+/g,' ').trim().slice(0,100);
      await mutate(async()=>{
        if(closed)throw Error('The Brain shut down while saving the checkpoint');
        if(s.worktreeGroup)await requireUnsharedWorktree(s);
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
  function rewindTarget(s:Session,turnId:string,revision:number) {
    if(working(s))throw Error('Wait for the turn and its queue to finish before editing this conversation');
    if(deps.subs?.roles(s.config.id).length)throw Error('Use Edit in new session to continue separately from this chat’s subagents');
    if(revision!==s.events.length)throw Error('The conversation changed. Select the turn again.');
    const at=s.messages.findIndex(message=>message.id===turnId&&ownPrompt(message));
    if(at<0||!completedTurns(s).some(turn=>turn.id===turnId))throw Error('Choose a completed turn in this project');
    return at;
  }
  async function applyRewind(s:Session,turnId:string,at:number) {
    const messages=s.messages, target=messages[at];
    const removed=messages.slice(at).map(message=>message.id);
    s.messages=messages.slice(0,at);
    try { await emit(s,{t:'rewind',removed},turnId); }
    catch(error){s.messages=messages;throw error;}
    const hadImage=s.events.some(event=>event.t==='user'&&event.turnId===turnId&&event.screenshot);
    return {text:target.text,...(s.config.sensitivity!=='cloud'?{localOnly:true as const}:{}),...(hadImage?{hadImage:true as const}:{})};
  }
  async function prepareRewindRestore(id:string,turnId:string,sequence:number) {
    if(closed)throw Error('Harness closed');
    const s=getSession(await requireSavedSession(id));
    await requireSideParent(s);
    const at=rewindTarget(s,turnId,sequence), cwd=s.config.cwd;
    requireIdleCheckouts(s);
    await requireUnsharedWorktree(s);
    const before=(await checkpoints.list(id)).find(entry=>entry.turnId===turnId&&entry.before===cwd);
    if(!before)throw Error('No checkpoint from before this turn is available for this worktree');
    const saved=await checkpoints.get(id,before.id);
    const plan=await prepareGroupedCheckpointRestore(checkpointScope(s),saved,true);
    const revision=createHash('sha256').update(JSON.stringify([id,turnId,sequence,saved.id,plan.revision])).digest('hex');
    return {s,at,saved,plan,revision};
  }
  const recoveredProjects=new Map<string,string|undefined>();
  for(const note of await deps.vault.list('Chats')) {
    if(note.fm.type!=='harness'||!/^chat-[0-9a-f-]{36}$/.test(note.fm.id))continue;
    const records:RecordLine[]=[];const raw=await readFile(await deps.vault.resolve(`System/Harness/${note.fm.id}.jsonl`),'utf8').catch((e)=>{if(e.code==='ENOENT')return '';throw e;});
    const recoveredIds=new Set<string>();let nextSeq=1;let subs:unknown[]=[];let organization:SessionOrganization|undefined;
    let customTitle:true|undefined, legacyWatch:PullWatch|undefined, activity:number|undefined, worktreeCreatedAt:number|undefined, worktreeSetup:Session['worktreeSetup'], worktreeSetupAttempt:string|undefined, worktreeSetupAt:number|undefined, worktreeGroup:true|undefined, worktreeCleanup:Session['worktreeCleanup'];
    const watches=new Map<string,PullWatch>();
    for(const line of raw.split('\n')){try{
      const r=JSON.parse(line);if(!r||typeof r!=='object'||Array.isArray(r))continue;
      if(r.kind==='clear'){records.push(r);continue;}
      if(r.kind==='subs'){subs=Array.isArray(r.subs)?r.subs:[];continue;}
      if(r.kind==='customTitle'){customTitle=true;continue;}
      if(r.kind==='pullWatch'){
        if(validPullWatch(r.watch)){
          if(r.link===undefined)legacyWatch=r.watch;
          else if(typeof r.link==='string'){
            const link=canonicalPullLink(r.link);
            if(link)watches.set(link,r.watch);
          }
        }
        continue;
      }
      if(r.kind==='worktreeSetup'){
        if(['pending','failed','ready'].includes(r.state) && typeof r.attempt==='string' && /^[0-9a-f-]{36}$/.test(r.attempt) && Number.isSafeInteger(r.at) && r.at>=0){worktreeSetup=r.state;worktreeSetupAttempt=r.attempt;worktreeSetupAt=r.at;}
        continue;
      }
      if(r.kind==='worktreeCreated'){
        if(worktreeCreatedAt===undefined&&Number.isSafeInteger(r.at)&&r.at>=0)worktreeCreatedAt=r.at;
        continue;
      }
      if(r.kind==='activity'){
        if(Number.isSafeInteger(r.at)&&r.at>=0)activity=r.at;
        continue;
      }
      if(r.kind==='worktreeGroup'){worktreeGroup=true;continue;}
      if(r.kind==='worktreeCleanup'){if(r.state==='pending'||r.state==='removed')worktreeCleanup=r.state;continue;}
      if(r.kind==='organization'){
        const settlement=r.settlement;
        const validSettlement=r.settled===true&&typeof settlement?.id==='string'&&/^[0-9a-f-]{36}$/.test(settlement.id)
          &&Number.isSafeInteger(settlement.at)&&settlement.at>=0;
        if(typeof r.pinned==='boolean'&&typeof r.archived==='boolean')organization={pinned:r.pinned,archived:r.archived,settled:r.settled===true,
          ...(validSettlement?{settlement:{id:settlement.id,at:settlement.at}}:{}),
          ...(!r.archived&&r.settled!==true&&validSnooze(r.snoozedUntil)?{snoozedUntil:r.snoozedUntil}:{}),...(r.autoSettle===false?{autoSettle:false}:{})};
        continue;
      }
      if(r.kind==='config'){
        if(!r.config||typeof r.config!=='object')continue;
        const pullRequests=recoverPullLinks(r.config), {pullRequest:_,pullRequests:__,githubIssues,...c}=r.config;
        const issues=recoverIssueLinks(githubIssues);
        if(!validSessionModel(c.backend,c.model))continue;
        if(pullRequests&&c.id===note.fm.id&&typeof r.title==='string'&&typeof c.cwd==='string'&&isAbsolute(c.cwd)&&Array.isArray(c.dirs)&&c.dirs.every((d:unknown)=>typeof d==='string'&&isAbsolute(d))&&choices.includes(c.backend)&&['default','acceptEdits','plan'].includes(c.mode)&&levels.includes(c.sensitivity)&&(c.effort===undefined||efforts.includes(c.effort))&&[c.fast,c.ultra,c.thinking].every(b=>b===undefined||typeof b==='boolean')&&(c.team===undefined||(typeof c.team==='string'&&/^[a-z0-9][a-z0-9-]{0,40}$/.test(c.team)))&&(c.noninteractive===undefined||typeof c.noninteractive==='boolean')&&(c.openedBy===undefined||typeof c.openedBy==='string'&&/^chat-[0-9a-f-]{36}$/.test(c.openedBy))&&(c.sideOf===undefined||typeof c.sideOf==='string'&&/^chat-[0-9a-f-]{36}$/.test(c.sideOf))&&(c.forkedFrom===undefined||validForkSource(c.forkedFrom))&&(c.autoCheckpoint===undefined||c.autoCheckpoint===true)){
          records.push({...r,config:{...c,...(pullRequests.length?{pullRequests}:{}),...(issues.length?{githubIssues:issues}:{})}});
        }
      }else if(r.kind==='message'){
        const m=r.message;
        if(m&&typeof m==='object'&&typeof m.id==='string'&&/^[0-9a-f-]{36}$/.test(m.id)&&!recoveredIds.has(m.id)&&typeof m.text==='string'&&m.text.trim()&&m.text.length<=200_000&&(m.localOnly===undefined||m.localOnly===true)&&typeof m.at==='string'&&Number.isFinite(Date.parse(m.at))&&(m.from===undefined||typeof m.from?.id==='string'&&typeof m.from?.title==='string')&&(m.sub===undefined||typeof m.sub==='string')){records.push(r);recoveredIds.add(m.id);}
      }else if(r.kind==='event'&&validRecoveredEvent(r.event,nextSeq,recoveredIds)){records.push(r);nextSeq++;}
    }catch{}}

    const configs=records.filter(r=>r.kind==='config');if(!configs.length)continue;const latest=configs.at(-1) as Extract<RecordLine,{kind:'config'}>;
    const events=records.filter(r=>r.kind==='event').map(r=>(r as any).event) as WireEvent[];
    const messages=transcriptMessages(records);
    const updatedAt=records.findLast(r=>r.kind==='message')?.message.at??(typeof note.fm.updated==='string'?note.fm.updated:'');
    const restoredAt=now();
    let lastActivityAt=Math.min(restoredAt,activity??(Date.parse(note.fm.updated)||Date.parse(updatedAt)||restoredAt));
    if(organization&&snoozeDeadline(organization.snoozedUntil)<=Date.now()){
      organization.snoozedUntil=undefined;
      lastActivityAt=restoredAt;
    }
    const {cwd}=latest.config;
    if(!recoveredProjects.has(cwd))recoveredProjects.set(cwd,await projectRoot(cwd));
    if(!worktreeGroup&&worktreeCreatedAt!==undefined&&recoveredProjects.get(cwd)&&latest.config.dirs.length
      && validRepositories(latest.config.dirs)&&latest.config.dirs.every(path=>path!==cwd&&dirname(path)===dirname(cwd))){
      // Earlier coordinated checkouts have the same parent and distinct, verified Git roots.
      const roots=[recoveredProjects.get(cwd)];
      for(const path of latest.config.dirs)roots.push(await projectRoot(path));
      if(roots.every(Boolean)&&new Set(roots).size===roots.length)worktreeGroup=true;
    }
    const pullTracking=new Map<string,PullTracking>();
    for(const [position,{url}] of (latest.config.pullRequests??[]).entries()){
      const watch=watches.get(url)??(position===0&&!watches.size?legacyWatch:undefined);
      pullTracking.set(url,watch?{watch:organization?.archived?{...watch,enabled:false}:watch}:{});
    }
    const s:Session={config:latest.config,pullTracking,projectRoot:recoveredProjects.get(cwd),worktreeCreatedAt,worktreeGroup,worktreeCleanup,worktreeSetup,worktreeSetupAttempt,worktreeSetupAt,organization,title:latest.title,customTitle,updatedAt,lastActivityAt,path:note.path,records,events,messages,queue:[],state:'idle',listeners:new Set()};sessions.set(s.config.id,s);
    try{deps.subs?.restore(s.config.id,subs);}catch{console.error('helios: could not restore subagents of', s.config.id);}
    const finished=new Set(events.filter(e=>e.t==='queue_cancelled'||e.t==='status'&&e.state==='idle').map(e=>e.turnId));
    const unfinished=s.messages.filter(m=>!finished.has(m.id));
    for(const m of unfinished){
      if(s.worktreeSetup==='pending'||s.worktreeSetup==='failed'){s.queue.push(m);continue;}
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
  let snoozeTimer:ReturnType<typeof setTimeout>|undefined;
  function armSnoozeTimer(retryDelay=0) {
    clearTimeout(snoozeTimer);
    if(closed)return;
    let next=Infinity;
    for(const s of sessions.values()){
      const at=snoozeDeadline(s.organization?.snoozedUntil);
      if(at<next)next=at;
    }
    if(next===Infinity)return;
    snoozeTimer=setTimeout(()=>{void mutate(async()=>{
      if(closed)return;
      const cutoff=Date.now();
      let retry=false;
      for(const s of sessions.values()){
        const {organization:previous,lastActivityAt}=s;
        if(!previous||!(snoozeDeadline(previous.snoozedUntil)<=cutoff))continue;
        try {
          await requireSavedSession(s.config.id);
          s.organization={...previous,snoozedUntil:undefined};
          s.lastActivityAt=now();
          await save(s);
        } catch {
          s.organization=previous;
          s.lastActivityAt=lastActivityAt;
          retry=true;
        }
      }
      armSnoozeTimer(retry?10_000:0);
    }).catch(()=>{});},Math.max(retryDelay,1,Math.min(60_000,next-Date.now())));
    snoozeTimer.unref();
  }
  async function settleIdleChats() {
    if(closed)return;
    const deadline=now()-AUTO_SETTLE_AFTER_MS;
    const busyParents=new Set<string>();
    for(const s of sessions.values())if(working(s)||capturing.has(s.config.id)){
      if(s.config.openedBy)busyParents.add(s.config.openedBy);
      if(s.config.sideOf)busyParents.add(s.config.sideOf);
    }
    for(const s of sessions.values()){
      const {organization:previous}=s, id=s.config.id;
      if(previous?.archived||previous?.settled||previous?.pinned||previous?.snoozedUntil||previous?.autoSettle===false||s.config.sideOf||
        working(s)||capturing.has(id)||busyParents.has(id))continue;
      const watches=[...s.pullTracking.values()].map(row=>row.watch);
      if(watches.some(watch=>watch?.enabled))continue;
      const finishedPulls=watches.length>0&&watches.every(watch=>watch&&terminalPull(watch.snapshot.state))&&
        watches.some(watch=>watch&&Date.parse(watch.at)>s.lastActivityAt);
      if(!finishedPulls&&(!s.messages.length||s.lastActivityAt>deadline))continue;
      try {
        await requireSavedSession(id);
        if(capturing.has(id))continue;
        s.organization={pinned:false,archived:false,...previous,settled:true,settlement:newSettlement()};
        await save(s);
      } catch { s.organization=previous; }
    }
  }
  await settleIdleChats();
  armSnoozeTimer();
  const autoSettleTimer=setInterval(()=>{void mutate(settleIdleChats).catch(()=>{});},deps.autoSettleIntervalMs??15*60_000);
  autoSettleTimer.unref();
  const activeWatch=(s:Session,row:PullTracking)=>row.watch?.enabled&&!s.organization?.archived;
  function watchStatus(s:Session,link:string|null) {
    const row=link?s.pullTracking.get(link):undefined, watch=row?.watch;
    return {
      link:row?link:null,enabled:!!row&&!!activeWatch(s,row),
      ...(watch?{state:watch.snapshot.state,revision:watch.snapshot.revision,at:watch.at,changes:[...watch.changes]}:{}),
      ...(row?.checkedAt?{checkedAt:row.checkedAt}:{}),...(row?.error?{error:row.error}:{}),
    };
  }
  async function saveWatch(s:Session,row:PullTracking,watch:PullWatch) {
    const previous=row.watch;
    row.watch=watch;
    try{await save(s);}catch(error){row.watch=previous;throw error;}
  }
  let polling=false, waitForGithub=0;
  const github=deps.githubPull;
  async function localGithubBranch(id:string) {
    const source=getSession(await requireSavedSession(id));
    const cwd=source.config.cwd, git=await githubPullSource(projectScope(cwd));
    return {cwd,...git};
  }
  async function preparePush(id:string,repository:string,expected?:string) {
    if(!deps.githubPush)throw Error('GitHub push is unavailable');
    const local=await localGithubBranch(id);
    if(!pushRepository(repository)||!local.repositories.includes(repository))throw Error('Choose a GitHub repository configured as a remote');
    const remote=await deps.githubPush(repository),{branch,head}=local;
    const previous=remote.branches.get(branch)??null;
    const revision=reviewHash([id,local.cwd,repository,branch,previous,head]);
    if(expected!==undefined&&revision!==expected)throw Error('The local or GitHub branch changed. Review the push again.');
    const pack=previous===head?null:await prepareGithubBranchPush(projectScope(local.cwd),branch,head,previous,remote.branches.values());
    const preview={repository,branch,head,previous,revision,upToDate:!pack};
    return {preview,local,remote,pack};
  }
  async function publishSource(id:string) {
    const source=getSession(await requireSavedSession(id));
    return prepareGithubPublishSource(projectScope(source.config.cwd));
  }
  async function preparePublish(id:string,name:string,isPrivate:boolean,expected?:string) {
    if(!deps.githubPublish||!deps.githubPush)throw Error('GitHub publishing is unavailable');
    if(!githubPublishName(name)||typeof isPrivate!=='boolean')throw Error('Enter a valid GitHub repository name and visibility');
    const local=await publishSource(id), account=await deps.githubPublish();
    const {cwd,common,identity,configHash,branch,head}=local;
    const repository=account.owner+'/'+name;
    const revision=reviewHash([id,cwd,common,identity,configHash,repository,branch,head,isPrivate]);
    if(expected!==undefined&&expected!==revision)throw Error('The project, GitHub account, or branch changed. Review it again.');
    const pack=await prepareGithubBranchPush(projectScope(cwd),branch,head,null,[]);
    if(!pack)throw Error('This branch has no history to publish');
    const preview={repository,branch,head,private:isPrivate,revision};
    return {local,account,pack,preview};
  }
  async function preparePullCreation(id:string,request:unknown) {
    if(!github)throw Error('GitHub pull request creation is unavailable');
    const {revision:expected,...input}=pullCreationInput(request), source=await localGithubBranch(id);
    if(!source.repositories.includes(input.repository)||!source.repositories.includes(input.headRepository)){
      throw Error('Choose GitHub repositories configured as remotes for this project');
    }
    const {preview,submit}=await github.pullCreation(input,source);
    const revision=reviewHash([id,source.cwd,preview]);
    if(expected!==undefined&&expected!==revision)throw Error('The branches or draft changed. Review the pull request again.');
    return {preview:{...preview,revision},submit,confirmed:expected!==undefined};
  }
  async function reviewScope(id:string,link:string) {
    const target=githubPullTarget(link);
    if(!target)throw Error('Invalid pull request link');
    const source=getSession(await requireSavedSession(id)), cwd=source.config.cwd;
    const visible=await githubPullCheckout(projectScope(cwd),target.repository);
    const url=githubPullUrl(target), drafts=await reviewDrafts.list(id,url);
    const allowed=await Promise.all(drafts.map(async draft=>await visible(draft.path)&&
      (!draft.previous||await visible(draft.previous))));
    return {target,cwd,url,drafts:drafts.filter((_,index)=>allowed[index])};
  }
  async function prepareReview(id:string,request:unknown) {
    const input=reviewInput(request), scope=await reviewScope(id,input.link);
    const drafts=scope.drafts.filter(row=>row.revision===input.revision)
      .map(row=>({row,fingerprint:draftFingerprint(row)})).sort((a,b)=>a.fingerprint.localeCompare(b.fingerprint));
    if(JSON.stringify(drafts.map(d=>d.fingerprint))!==JSON.stringify(input.notes))throw Error('Review drafts changed. Reload the pull request review.');
    const comments=drafts.map(({row})=>({
      path:row.path,line:row.line,side:row.side==='left'?'LEFT' as const:'RIGHT' as const,body:row.text,
    }));
    const payload={event:input.event,body:input.body,comments};
    return {...scope,input,payload,key:reviewHash([scope.url,input.revision,payload])};
  }
  async function preparePullMerge(id:string,request:unknown) {
    if(!github)throw Error('GitHub pull request merging is unavailable');
    const input=pullMergeInput(request), target=githubPullTarget(input.link)!;
    const source=getSession(await requireSavedSession(id)),cwd=source.config.cwd;
    await githubPullCheckout(projectScope(cwd),target.repository);
    const {preview,merge}=await github.prepareMerge(target,input.revision,input.method);
    const confirmation=reviewHash([id,cwd,preview]);
    if(input.confirmation!==undefined&&input.confirmation!==confirmation)throw Error('The pull request changed. Review the merge again.');
    return {preview:{...preview,confirmation},merge,cwd,target,confirmed:input.confirmation===confirmation};
  }
  async function pollPullWatches() {
    if(!github||closed||polling||Date.now()<waitForGithub)return;
    polling=true;
    let closedPull=false;
    try {
      const groups=new Map<string,{session:Session;row:PullTracking;watch:PullWatch}[]>();
      for(const s of sessions.values()){
        if(s.organization?.archived||![...s.pullTracking.values()].some(row=>row.watch?.enabled))continue;
        try{await requireSavedSession(s.config.id);}catch{continue;}
        for(const [link,row] of s.pullTracking){
          if(!row.watch||!activeWatch(s,row))continue;
          if(!groups.has(link))groups.set(link,[]);
          groups.get(link)!.push({session:s,row,watch:row.watch});
        }
      }
      for(const [link, group] of groups){
        if(closed)break;
        const target=githubPullTarget(link);
        if(!target)continue;
        let snapshot:Awaited<ReturnType<typeof github.watch>>;
        try { snapshot=await github.watch(target); }
        catch(error){
          for(const {session,row,watch} of group)if(session.pullTracking.get(link)===row&&row.watch===watch)row.error='GitHub update temporarily unavailable';
          if(error instanceof GithubRateLimit){waitForGithub=error.retryAt;break;}
          continue;
        }
        await mutate(async()=>{
          if(closed)return;
          for(const {session:s,row,watch} of group){
            if(s.pullTracking.get(link)!==row||row.watch!==watch||!activeWatch(s,row))continue;
            try{await requireSavedSession(s.config.id);}catch{continue;}
            const checkedAt=new Date().toISOString(), next=pullWatchUpdate(watch,snapshot,checkedAt);
            if(next!==watch){
              await saveWatch(s,row,next);
              closedPull ||= terminalPull(next.snapshot.state);
              if(next.changes!==watch.changes&&next.changes.length)await deps.log.append({type:'notify',source:'connector',by:'GitHub',
                title:'GitHub PR #'+target.number+' updated',detail:next.changes.join(' · '),tone:'info',link:['chats',s.config.id]});
            }
            row.checkedAt=checkedAt;row.error=undefined;
          }
        });
      }
      if(closedPull)await mutate(settleIdleChats);
    } finally {polling=false;}
  }
  const watchTimer=github?setInterval(()=>{void pollPullWatches().catch(()=>{});},deps.pullWatchIntervalMs??120_000):undefined;
  watchTimer?.unref();
  async function githubInboxScope(id:string,repository:string) {
    if(!github)throw Error('GitHub is unavailable');
    const source=getSession(await requireSavedSession(id));
    await githubPullCheckout(projectScope(source.config.cwd),repository);
    return github;
  }
  async function reviewReplyScope(id:string,request:unknown) {
    const input=reviewReplyInput(request), target=githubPullTarget(input.link)!;
    const s=getSession(await requireSavedSession(id));
    if(!github)throw Error('GitHub pull request review is unavailable');
    const visible=await githubPullCheckout(projectScope(s.config.cwd),target.repository);
    return {input,target,visible,service:github};
  }
  return {
    projectOrganization, organizeProject, compareModels,
    worktreeBases: async (folder:unknown) => {
      if (closed || !validProjectFolder(folder)) throw Error('Invalid project folder');
      const cwd=await realpath(folder).catch(()=>{throw Error('The project folder is unavailable');});
      return worktreeBases(projectScope(cwd));
    },
    githubInboxProjects:async()=>{
      if(!github)throw Error('GitHub is unavailable');
      const archived=new Set((await projectOrganization()).filter(project=>project.archived).map(project=>project.folder));
      const active=[...sessions.values()].filter(s=>!s.organization?.archived&&!archived.has(s.projectRoot||s.config.cwd))
        .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
      const groups=new Map<string,Session[]>();
      for(const s of active){
        const key=s.projectRoot||s.config.cwd, group=groups.get(key);
        if(group)group.push(s);else groups.set(key,[s]);
      }
      const repositories=new Map<string,string>();
      const pending=[...groups.values()].entries();
      const byProject:({id:string;remotes:string[]}|undefined)[]=[];
      await Promise.all(Array.from({length:Math.min(4,groups.size)},async()=>{
        for(const [index,group] of pending){
          const checked=new Set<string>();
          for(const s of group){
            const {id,cwd}=s.config;
            if(checked.has(cwd))continue;
            checked.add(cwd);
            try{
              await requireSavedSession(id);
              const remotes=await githubRepositories(projectScope(cwd));
              if(remotes.length){byProject[index]={id,remotes};break;}
            }catch{ /* A checkout may have moved or been removed. */ }
          }
        }
      }));
      for(const result of byProject){
        if(!result)continue;
        for(const remote of result.remotes)if(!repositories.has(remote))repositories.set(remote,result.id);
      }
      return {projects:[...repositories].sort(([a],[b])=>a.localeCompare(b)).map(([repository,id])=>({repository,id}))};
    },
    githubInboxPage:async(id:string,repository:string,filter:GithubInboxQuery)=>
      (await githubInboxScope(id,repository)).inbox(repository,filter),
    githubInboxIssue:async(id:string,repository:string,number:number,page?:number)=>{
      const issue=await (await githubInboxScope(id,repository)).inboxIssue(repository,number,page);
      return 'url' in issue?{...issue,linked:!!getSession(id).config.githubIssues?.some(row=>row.url===issue.url)}:issue;
    },
    createGithubIssueSession:async(id:string,input:{link:string;worktree?:unknown})=>{
      const target=githubIssueTarget(input.link);
      if(!target)throw Error('Invalid GitHub issue link');
      const checkout=Object.hasOwn(input,'worktree')?checkedSessionWorktree(input.worktree):undefined;
      if(checkout?.carryEdits)throw Error('Issue worktrees start from a clean checkout');
      const source=getSession(await requireSavedSession(id)), cwd=source.config.cwd, scope=projectScope(cwd);
      const issue=await (await githubInboxScope(id,target.repository)).inboxIssue(target.repository,target.number);
      if(!('url' in issue)||issue.url!==githubIssueUrl(target))throw Error('GitHub returned an unexpected issue');
      await requireSavedSession(id);
      await githubPullCheckout(scope,target.repository);
      const worktree=checkout?(await createGitWorktree(scope,{...checkout,start:'HEAD'})).path:undefined;
      const worktreeCreatedAt=worktree?now():undefined;
      try{
        return await mutate(async()=>{
          const s=getSession(await requireSavedSession(id));
          if(s.config.cwd!==cwd)throw Error('The project chat changed. Open the issue again.');
          const config=await inheritConfig(s,worktree??cwd,worktree?[]:s.config.dirs);
          await githubPullCheckout(projectScope(config.cwd),target.repository);
          config.githubIssues=[{url:issue.url,title:issue.title}];
          const created=await saveGithubSession(config,'Issue #'+target.number,issue.title,worktreeCreatedAt);
          return {session:summary(created),draft:'Investigate this GitHub issue and propose an approach.\n\n'+issue.url};
        });
      }catch(error){
        if(worktree)throw Error(`Worktree created at ${worktree}. Open that folder to retry. ${(error as Error).message}`);
        throw error;
      }
    },
    setGithubIssueLink:async(id:string,link:string,remove:boolean)=>{
      const target=githubIssueTarget(link);
      if(!target)throw Error('Invalid GitHub issue link');
      const url=githubIssueUrl(target), source=getSession(await requireSavedSession(id)), cwd=source.config.cwd;
      let item:LinkedIssue|undefined;
      if(!remove&&!source.config.githubIssues?.some(issue=>issue.url===url)){
        const detail=await (await githubInboxScope(id,target.repository)).inboxIssue(target.repository,target.number);
        if(!('url' in detail)||detail.url!==url)throw Error('GitHub returned an unexpected issue');
        item={url,title:detail.title};
      }
      return mutate(async()=>{
        const s=getSession(await requireSavedSession(id)), config=s.config;
        const {githubIssues=[],...rest}=config;
        const present=githubIssues.some(issue=>issue.url===url);
        if(remove?!present:present)return summary(s);
        if(!remove&&(!item||cwd!==config.cwd))throw Error('The project chat changed. Open the issue again.');
        if(!remove)await githubPullCheckout(projectScope(cwd),target.repository);
        const issues=item?[...githubIssues,item]:githubIssues.filter(issue=>issue.url!==url);
        if(issues.length>maxIssueLinks)throw Error('Unlink another issue first');
        s.config={...rest,...(issues.length?{githubIssues:issues}:{})};
        s.records.push({kind:'config',config:s.config,title:s.title});
        try{await save(s);}catch(error){s.config=config;s.records.pop();throw error;}
        return summary(s);
      });
    },
    renameSession:(id:string,input:unknown)=>mutate(async()=>{
      const title=typeof input==='string'?input.trim():'';
      if(!title||title.length>100||/[\x00-\x1f\x7f]/.test(title))throw Error('Invalid session title. Use 1–100 characters on one line.');
      const s=getSession(await requireSavedSession(id)), previous=s.title, wasCustom=s.customTitle;
      s.title=title;s.customTitle=true;
      s.records.push({kind:'config',config:s.config,title});
      try { await save(s); } catch(error) { s.title=previous;s.customTitle=wasCustom;s.records.pop();throw error; }
      return summary(s);
    }),
    organizeSession:(id:string,patch:SessionOrganizationPatch)=>mutate(async()=>{
      if(!validSessionOrganizationPatch(patch))throw Error('Invalid session organization request');
      const s=getSession(await requireSavedSession(id)), {organization:previous,pullTracking:previousTracking,lastActivityAt}=s;
      if(s.worktreeCleanup&&patch.archived===false)throw Error('This workspace has been retired for cleanup');
      const {snoozedUntil,autoSettle,...changes}=patch;
      if(autoSettle!==undefined&&s.config.sideOf)throw Error('Auto-settle is only available for project chats');
      if(snoozedUntil){
        if(snoozeDeadline(snoozedUntil)<=Date.now())throw Error('Choose a wake time in the future');
        if(previous?.archived||previous?.settled||s.config.sideOf)throw Error('Only active project chats can be snoozed');
        if(s.active?.permission||s.active&&s.events.some(e=>e.turnId===s.active?.id&&e.t==='approval'&&deps.approvalPending?.(e.id)))throw Error('Answer the pending approval before snoozing this chat');
      }
      if(patch.settled&&(s.organization?.archived||working(s)||capturing.has(id)||[...s.pullTracking.values()].some(row=>row.watch?.enabled)))throw Error('Finish active work and unarchive this session before settling it');
      s.organization={pinned:false,archived:false,settled:false,...previous,...changes};
      if(changes.settled===true&&!previous?.settled)s.organization.settlement=newSettlement();
      if(changes.settled===false)s.organization.settlement=undefined;
      if(snoozedUntil!==undefined||changes.archived||changes.settled)s.organization.snoozedUntil=snoozedUntil??undefined;
      if(autoSettle!==undefined)s.organization.autoSettle=autoSettle?undefined:false;
      if(changes.settled===false&&previous?.settled||changes.archived===false&&previous?.archived||snoozedUntil===null&&previous?.snoozedUntil||
        autoSettle===true&&previous?.autoSettle===false)s.lastActivityAt=now();
      if(s.organization.archived)s.pullTracking=new Map([...previousTracking].map(([url,{watch,checkedAt,error}])=>
        [url,{watch:watch?{...watch,enabled:false}:undefined,checkedAt,error}]));
      try { await save(s); } catch(error) { s.organization=previous;s.pullTracking=previousTracking;s.lastActivityAt=lastActivityAt;throw error; }
      if(s.organization.snoozedUntil!==previous?.snoozedUntil)armSnoozeTimer();
      return summary(s);
    }),
    trashChat:(path:string,title:string)=>mutate(()=>moveToTrash(deps.vault,path,title)),
    promptStash:async(id:string)=>stash.list(await requireSavedSession(id)),
    stashedPrompt:async(id:string,prompt:string)=>stash.get(await requireSavedSession(id),prompt),
    stashPrompt:(id:string,draft:unknown)=>mutate(async()=>stash.add(await requireSavedSession(id),draft)),
    removeStashedPrompt:(id:string,promptId:string)=>mutate(async()=>stash.remove(await requireSavedSession(id),promptId)),
    listCheckpoints:async(id:string)=>checkpoints.list(await requireSavedSession(id)),
    previewCheckpointRestore:async(id:string,checkpoint:string,revision?:string)=>{
      const source=getSession(await requireSavedSession(id));
      requireIdleCheckouts(source);
      const saved=await checkpoints.get(id,checkpoint);
      const plan=await prepareGroupedCheckpointRestore(checkpointScope(source),saved);
      if(revision!==undefined&&revision!==plan.revision)throw Error('The checkout changed. Review the restore again.');
      const {path,commit,currentCommit,paths,stagedPaths,repositories,revision:preview}=plan;
      return {path,commit,currentCommit,paths,stagedPaths,repositories,revision:preview,label:saved.label,checkpoint};
    },
    restoreCheckpoint:(id:string,checkpoint:string,revision:string,by:'desktop'|'passkey')=>mutate(async()=>{
      const source=getSession(await requireSavedSession(id));
      requireIdleCheckouts(source);
      const saved=await checkpoints.get(id,checkpoint);
      const plan=await prepareGroupedCheckpointRestore(checkpointScope(source),saved);
      const turn=completedTurns(source).at(-1)?.id??saved.turnId;
      let recovery:Awaited<ReturnType<typeof persistCheckpoint>>|undefined;
      try{
        await plan.restore(revision,async snapshot=>{
          requireIdleCheckouts(source);
          await deps.log.append({type:'approval',agent:'owner',action:'local.write',outcome:'done',by,
            title:'Approved in-place checkpoint restore',detail:revision});
          recovery=await persistCheckpoint(source,turn,('Before restoring '+saved.label).slice(0,100),snapshot);
        });
      }catch(error){
        if(!recovery)throw error;
        await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'fail',
          title:'Checkpoint restore did not finish',detail:revision}).catch(()=>{});
        throw Error('Restore did not finish. A recovery checkpoint named “'+recovery.label+'” was saved. '+(error as Error).message);
      }
      await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'done',
        title:'Restored a project checkpoint in place',detail:revision}).catch(()=>{});
      return {ok:true,recovery};
    }),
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
      const refs=checkpointRefs(source,saved), cleared:typeof refs=[];
      try {
        for(const ref of refs){await updateGitCheckpointRef(projectScope(ref.path),ref.snapshot,checkpoint,true);cleared.push(ref);}
        return await checkpoints.remove(id,checkpoint);
      }
      catch(error){
        for(const ref of cleared)await updateGitCheckpointRef(projectScope(ref.path),ref.snapshot,checkpoint).catch(()=>{});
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
        if(source.worktreeGroup)await requireUnsharedWorktree(source);
        const snapshot=await captureProjectCheckpoint(source);
        return await mutate(async()=>{
          if(closed||working(source)||source.events.length!==cursor||source.config.cwd!==cwd)throw Error('The session changed while saving. Try again when it is idle');
          if(source.worktreeGroup)await requireUnsharedWorktree(source);
          return persistCheckpoint(source,turnId,label,snapshot);
        });
      }finally{capturing.delete(id);}
    },
    projectFolder:async(id:string)=>{
      const source=getSession(await requireSavedSession(id));
      if(source.worktreeCleanup)throw Error('This workspace has been retired for cleanup');
      const scope=projectScope(source.config.cwd), path=await resolveProjectPath('.',scope);
      if((await protectedRoots(scope)).some(root=>inside(path,root)))throw Error('This folder contains protected Helios data');
      const project=source.projectRoot && await linkedProjectRoot(scope);
      const settlement=project&&project!==path&&source.organization?.settled&&!source.organization.archived&&!source.config.sideOf&&
        ![...sessions.values()].some(peer=>(working(peer)||capturing.has(peer.config.id))&&usesCheckout(peer,path))
        ? source.organization.settlement : undefined;
      const worktreeCreatedAt=project&&project!==path&&!source.organization?.archived&&!source.organization?.settled
        ? source.worktreeCreatedAt : undefined;
      return {path,project:project || path,...(worktreeCreatedAt!==undefined?{worktreeCreatedAt}:{}),
        ...(worktreeCreatedAt!==undefined&&source.worktreeSetup?{worktreeSetupManaged:true as const}:{}),
        ...(worktreeCreatedAt!==undefined && source.worktreeSetup && source.worktreeSetup!=='ready'?{worktreeSetup:source.worktreeSetup,worktreeSetupAttempt:source.worktreeSetupAttempt,worktreeSetupAt:source.worktreeSetupAt}:{}),...(source.organization?.settled ? {settled:true} : {}),...(settlement?{settlement}: {})};
    },
    previewClone:async(repository:string,parent:string)=>{
      if(!deps.githubClone)throw Error('GitHub clone is unavailable');
      return (await planGithubClone(projectScope(parent),repository,parent)).preview;
    },
    submitClone:async(repository:string,parent:string,revision:string,by:'desktop'|'passkey')=>{
      if(!deps.githubClone)throw Error('GitHub clone is unavailable');
      const plan=await planGithubClone(projectScope(parent),repository,parent);
      const {path}=plan.preview;
      if(revision!==plan.preview.revision)throw Error('The clone destination changed. Review it again.');
      if(cloning.has(path))throw Error('This repository is already being cloned here');
      cloning.add(path);
      try {
        await deps.log.append({type:'approval',agent:'owner',action:'local.write',outcome:'done',by,title:'Approved cloning a GitHub repository',detail:path});
        const result=await downloadGithubClone(plan,deps.githubClone);
        await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'done',title:'Cloned a GitHub repository',detail:path}).catch(()=>{});
        return result;
      } finally {cloning.delete(path);}
    },
    projectFiles:async(id:string,query:ProjectFileQuery,signal:AbortSignal)=>{
      const source=getSession(await requireSavedSession(id));
      return projectFiles(query,{...projectScope(source.config.cwd),signal});
    },
    gitChanges:async(id:string,query?:GitQuery,repository?:string)=>{
      const source=repository===undefined?getSession(id):getSession(await requireSavedSession(id));
      if(repository!==undefined && (!isAbsolute(repository)||!source.config.dirs.includes(repository)))throw Error('Choose a saved additional directory');
      const scope=projectScope(repository??source.config.cwd);
      if(repository!==undefined){
        if(query&&'worktrees' in query)throw Error('Worktree review requires the primary repository');
        const path=await resolveProjectPath('.',scope);
        if(path!==repository||(await protectedRoots(scope)).some(root=>inside(path,root)))throw Error('This folder contains protected Helios data');
      }
      return gitReview(scope,query);
    },
    previewGitInit:async(id:string,confirmed?:string)=>{
      const source=getSession(await requireSavedSession(id));
      const {path,branch,revision}=await prepareGitInit(projectScope(source.config.cwd));
      if(confirmed!==undefined && confirmed!==revision)throw Error('The project folder changed. Review it again.');
      return {path,branch,revision};
    },
    initializeGit:(id:string,revision:string,by:'desktop'|'passkey')=>mutate(async()=>{
      const source=getSession(await requireSavedSession(id));
      const plan=await prepareGitInit(projectScope(source.config.cwd));
      const result=await plan.initialize(revision,async()=>{
        await deps.log.append({type:'approval',agent:'owner',action:'local.write',outcome:'done',by,
          title:'Approved initializing a Git repository',detail:plan.path});
      });
      await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'done',
        title:'Initialized a Git repository',detail:result.path}).catch(()=>{});
      return result;
    }),
    updateIndex:(id:string,path:string,action:GitIndexAction,hunk?:GitIndexHunk)=>mutate(async()=>{
      const source=getSession(await requireSavedSession(id));
      return updateGitIndex(projectScope(source.config.cwd),path,action,hunk);
    }),
    pushOptions:async(id:string)=>{
      if(!deps.githubPush)throw Error('GitHub push is unavailable');
      const {branch,head,repositories}=await localGithubBranch(id);
      return {branch,head,repositories};
    },
    publishOptions:async(id:string)=>{
      if(!deps.githubPublish||!deps.githubPush)throw Error('GitHub publishing is unavailable');
      const {branch,head,common}=await publishSource(id), {owner}=await deps.githubPublish();
      const proposed=basename(dirname(common)).toLowerCase().replace(/[^a-z0-9_.-]+/g,'-').slice(0,100);
      return {owner,name:githubPublishName(proposed)?proposed:'',branch,head};
    },
    previewPublish:async(id:string,name:string,isPrivate:boolean,revision?:string)=>
      (await preparePublish(id,name,isPrivate,revision)).preview,
    submitPublish:async(id:string,name:string,isPrivate:boolean,revision:string,by:'desktop'|'passkey')=>{
      const push=deps.githubPush;
      if(!push)throw Error('GitHub publishing is unavailable');
      const {local,account,pack,preview}=await preparePublish(id,name,isPrivate,revision);
      const {repository,branch,head}=preview, url='https://github.com/'+repository;
      if(publishing.has(local.common))throw Error('This project is already being published');
      publishing.add(local.common);
      let created=false, attached=false;
      const recheck=async()=>{
        const current=await publishSource(id);
        if(current.cwd!==local.cwd||current.common!==local.common||current.identity!==local.identity||
          current.configHash!==local.configHash||current.branch!==branch||current.head!==head){
          throw Error('The local repository changed. Review it again.');
        }
      };
      try {
        await pack(async path=>{
          await mutate(async()=>{
            await recheck();
            await deps.log.append({type:'approval',agent:'owner',action:'publish',outcome:'done',by,
              title:'Approved publishing a GitHub repository',detail:revision});
          });
          await account.create(name,isPrivate);
          created=true;
          await mutate(async()=>{
            await recheck();
            await local.addOrigin(repository);
          });
          attached=true;
          const remote=await push(repository);
          if(remote.branches.size)throw Error('The new repository already has branches.');
          await remote.send(branch,null,head,path);
        });
        await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'done',
          title:'Published a GitHub repository',detail:revision,link:[url,'GitHub repository']}).catch(()=>{});
        return {url,head};
      } catch(error) {
        if(!created)throw error;
        const warning=attached
          ? 'GitHub created the repository and Helios added origin. The branch push is unconfirmed. Use Push branch to check or retry.'
          : 'GitHub created the repository. Helios could not attach origin or push the branch. Check the local Git configuration before continuing.';
        await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'fail',
          title:'GitHub repository publication incomplete',detail:revision,link:[url,'GitHub repository']}).catch(()=>{});
        return {url,head,warning};
      } finally {publishing.delete(local.common);}
    },
    previewPush:async(id:string,repository:string,revision?:string)=>(await preparePush(id,repository,revision)).preview,
    submitPush:async(id:string,repository:string,revision:string,by:'desktop'|'passkey')=>{
      const {preview,local,remote,pack}=await preparePush(id,repository,revision);
      const {branch,head,previous}=preview;
      const url='https://github.com/'+repository+'/commit/'+head;
      if(!pack)return {url,head};
      let approved=false;
      try{
        await pack(async path=>{
          await mutate(async()=>{
            const current=await localGithubBranch(id);
            if(current.cwd!==local.cwd||current.branch!==branch||current.head!==head||!current.repositories.includes(repository)){
              throw Error('The local branch changed. Review the push again.');
            }
            await deps.log.append({type:'approval',agent:'owner',action:'publish',outcome:'done',by,
              title:'Approved GitHub branch push',detail:revision});
            approved=true;
          });
          await remote.send(branch,previous,head,path);
        });
        await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'done',title:'Pushed a GitHub branch',detail:revision,
          link:[url,'GitHub commit']}).catch(()=>{});
        return {url,head};
      }catch(error){
        if(approved)await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'fail',
          title:'GitHub branch push was not confirmed',detail:revision}).catch(()=>{});
        throw error;
      }
    },
    previewBranchSwitch:async(id:string,ref:string,revision?:string,create=false)=>{
      const source=getSession(await requireSavedSession(id));
      requireIdleCheckout(source.config.cwd,'switching branches');
      const {switch:_,...preview}=await prepareGitBranchSwitch(projectScope(source.config.cwd),ref,create);
      if(revision!==undefined&&preview.revision!==revision)throw Error('The checkout changed. Review the branch switch again');
      return preview;
    },
    switchBranch:(id:string,ref:string,revision:string,by:'desktop'|'passkey',create=false)=>mutate(async()=>{
      const source=getSession(await requireSavedSession(id)), cwd=source.config.cwd;
      requireIdleCheckout(cwd,'switching branches');
      const plan=await prepareGitBranchSwitch(projectScope(cwd),ref,create);
      const detail=reviewHash([id,revision]);
      let approved=false;
      try{
        const result=await plan.switch(revision,async()=>{
          requireIdleCheckout(cwd,'switching branches');
          await deps.log.append({type:'approval',agent:'owner',action:'local.write',outcome:'done',by,
            title:create?'Approved creating a Git branch':'Approved switching Git branches',detail});
          approved=true;
        });
        await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'done',title:create?'Created and switched Git branches':'Switched Git branches',detail}).catch(()=>{});
        return result;
      }catch(error){
        if(approved)await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'fail',title:create?'Git branch creation failed':'Git branch switch failed',detail}).catch(()=>{});
        throw error;
      }
    }),
    previewCommit:async(id:string,message:string,revision?:string)=>{
      const source=getSession(await requireSavedSession(id));
      const preview=await stagedGitCommit(projectScope(source.config.cwd),message);
      if(revision!==undefined&&preview.revision!==revision)throw Error('The staged snapshot or branch changed. Review the commit again.');
      return preview;
    },
    createCommit:(id:string,message:string,revision:string,by:'desktop'|'passkey')=>mutate(async()=>{
      const source=getSession(await requireSavedSession(id)),detail=reviewHash([id,revision]);
      let approved=false;
      try{
        const result=await stagedGitCommit(projectScope(source.config.cwd),message,{revision,approve:async()=>{
          await deps.log.append({type:'approval',agent:'owner',action:'local.write',outcome:'done',by,title:'Approved a local Git commit',detail});
          approved=true;
        }});
        await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'done',title:'Created a local Git commit',detail}).catch(()=>{});
        return result;
      }catch(error){
        if(approved)await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'fail',title:'Local Git commit failed',detail}).catch(()=>{});
        throw error;
      }
    }),
    previewWorktreeGroupRemoval:async(id:string,revision?:string)=>{
      const {plan:{path,repositories,revision:current}}=await prepareGroupCleanup(id);
      if(revision!==undefined&&revision!==current)throw Error('The group changed. Check cleanup again.');
      return {path,repositories,revision:current};
    },
    removeWorktreeGroup:(id:string,revision:string,by:'desktop'|'passkey')=>mutate(async()=>{
      const {source,plan}=await prepareGroupCleanup(id);
      if(revision!==plan.revision)throw Error('The group changed. Check cleanup again.');
      const detail=reviewHash([id,revision]);
      await deps.log.append({type:'approval',agent:'owner',action:'delete',outcome:'done',by,
        title:'Approved archiving the chat and removing its Git worktrees',detail});
      const {organization,pullTracking,worktreeCleanup}=source;
      source.worktreeCleanup='pending';
      source.organization={pinned:false,settled:false,...organization,archived:true,snoozedUntil:undefined};
      source.pullTracking=new Map([...pullTracking].map(([url,row])=>[url,{...row,watch:row.watch?{...row.watch,enabled:false}:undefined}]));
      try { await save(source); }
      catch(error){source.organization=organization;source.pullTracking=pullTracking;source.worktreeCleanup=worktreeCleanup;throw error;}
      if(organization?.snoozedUntil)armSnoozeTimer();
      try {
        if(await worktreeActionRunning(summary(source),deps.dataDir))throw Error('Wait for the worktree action to finish before retrying');
        const result=await plan.remove(revision);
        source.worktreeCleanup='removed';
        await save(source);
        await deps.log.append({type:'action',agent:'owner',action:'delete',outcome:'done',title:'Removed a coordinated Git workspace',detail}).catch(()=>{});
        return {ok:true,...result};
      } catch(error){
        await deps.log.append({type:'action',agent:'owner',action:'delete',outcome:'fail',title:'Coordinated workspace cleanup did not finish',detail}).catch(()=>{});
        throw Error('The chat is archived. '+(error as Error).message);
      }
    }),
    inspectWorktreeCleanup:async(id:string,checkout:string)=>{
      const source=getSession(await requireSavedSession(id));
      const result=await gitReview(projectScope(source.config.cwd),{worktrees:true,checkout,cleanup:true});
      if(!result)throw Error('This worktree is no longer available');
      return {blockers:worktreeUsed(checkout)?[...result.blockers,worktreeInUse]:result.blockers};
    },
    previewWorktreeRemoval:async(id:string,checkout:string)=>{
      const source=getSession(await requireSavedSession(id));
      const {path,branch,revision}=await prepareWorktreeRemoval(projectScope(source.config.cwd),checkout);
      if(worktreeUsed(path))throw Error(worktreeInUse);
      return {path,branch,revision};
    },
    removeWorktree:(id:string,checkout:string,revision:string,by:'desktop'|'passkey')=>mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const source=getSession(await requireSavedSession(id));
      if(worktreeUsed(checkout))throw Error(worktreeInUse);
      const task=await prepareWorktreeRemoval(projectScope(source.config.cwd),checkout);
      if(task.revision!==revision)throw Error('This worktree changed. Check cleanup again.');
      const detail=reviewHash([id,checkout,revision]);
      await deps.log.append({type:'approval',agent:'owner',action:'delete',outcome:'done',by,title:'Approved Git worktree removal',detail});
      try { await task.remove(revision); }
      catch(error){
        await deps.log.append({type:'action',agent:'owner',action:'delete',outcome:'fail',title:'Git worktree removal failed',detail}).catch(()=>{});
        throw error;
      }
      await deps.log.append({type:'action',agent:'owner',action:'delete',outcome:'done',title:'Removed a Git worktree',detail}).catch(()=>{});
      return {path:task.path};
    }),
    pullReview:async(id:string,link:string,part?:PullPart)=>{
      const target=githubPullTarget(link);
      if(!target)throw Error('Enter a GitHub pull request link');
      if(!deps.githubPull)throw Error('GitHub pull request review is unavailable');
      const source=getSession(await requireSavedSession(id));
      const visible=await githubPullCheckout(projectScope(source.config.cwd),target.repository);
      const review=await deps.githubPull(target,part,visible);
      if(part?.section!=='files'||!('files' in review)||!review.files)return review;
      const isViewed=await viewedFiles.viewed(githubPullUrl(target),part.revision).catch(()=>()=>false);
      return {...review,files:review.files.map(file=>({...file,viewed:isViewed(file.path),
        anchors:file.patch?changedLines(file.patch):[]}))};
    },
    pullCreationOptions:async(id:string)=>{
      if(!github)throw Error('GitHub pull request creation is unavailable');
      const {branch,repositories}=await localGithubBranch(id);
      return {branch,repositories};
    },
    previewPullCreation:async(id:string,request:unknown)=>(await preparePullCreation(id,request)).preview,
    previewPullMerge:async(id:string,request:unknown)=>(await preparePullMerge(id,request)).preview,
    submitPullMerge:async(id:string,request:unknown,by:'desktop'|'passkey')=>{
      const {preview,merge,cwd,target,confirmed}=await preparePullMerge(id,request);
      if(!confirmed)throw Error('Review the pull request before merging');
      const {url,confirmation}=preview;
      if(mergingPulls.has(url))throw Error('A merge is already in progress for this pull request');
      mergingPulls.add(url);
      let approved=false;
      try{
        await mutate(async()=>{
          const source=getSession(await requireSavedSession(id));
          if(source.config.cwd!==cwd)throw Error('The project checkout changed. Review the merge again.');
          await githubPullCheckout(projectScope(cwd),target.repository);
          await deps.log.append({type:'approval',agent:'owner',action:'publish',outcome:'done',by,
            title:'Approved GitHub pull request merge',detail:confirmation,link:[url,'GitHub pull request']});
          approved=true;
        });
        const result=await merge();
        await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'done',
          title:'Merged a GitHub pull request',detail:confirmation,link:[url,'GitHub pull request']}).catch(()=>{});
        return result;
      }catch(error){
        if(approved)await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'fail',
          title:'GitHub pull request merge was not confirmed',detail:confirmation,link:[url,'GitHub pull request']}).catch(()=>{});
        throw error;
      }finally{mergingPulls.delete(url);}
    },
    submitPullCreation:async(id:string,request:unknown,by:'desktop'|'passkey')=>{
      const {preview,submit,confirmed}=await preparePullCreation(id,request);
      if(!confirmed)throw Error('Review the pull request before creating it');
      const {repository,revision}=preview;
      const reservation=reviewHash(['create-pull',repository,preview.headRepository,preview.branch,preview.base,revision]);
      const approved=await mutate(async()=>{
        const current=await localGithubBranch(id);
        if(current.branch!==preview.branch||current.head!==preview.headCommit||
          !current.repositories.includes(repository)||!current.repositories.includes(preview.headRepository)) {
          throw Error('The local branch changed. Review the pull request again.');
        }
        await deps.log.append({type:'approval',agent:'owner',action:'publish',outcome:'done',by,
          title:'Approved GitHub pull request creation',detail:revision});
        return submissions.reserve(reservation,'GitHub may have created this pull request. Check GitHub before trying again.');
      });
      if(approved!==null)return {url:githubPullUrl({repository,number:approved}),branchMoved:false};
      try{
        const {number,branchMoved}=await submit();
        const url=githubPullUrl({repository,number});
        await submissions.posted(reservation,number).catch(()=>{});
        await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'done',
          title:'Created a GitHub pull request',detail:revision,link:[url,'GitHub pull request']}).catch(()=>{});
        return {url,branchMoved};
      }catch(error){
        if(error instanceof GithubReviewRejected)await submissions.rejected(reservation).catch(()=>{});
        await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'fail',
          title:'GitHub pull request creation failed',detail:revision}).catch(()=>{});
        throw error;
      }
    },
    markPullFile:async(id:string,input:{link:string;revision:string;page:number;path:string;viewed:boolean})=>{
      const target=githubPullTarget(input.link);
      if(!target||!pullRevision.test(input.revision)||!Number.isInteger(input.page)||input.page<1||input.page>150
        ||typeof input.path!=='string'||!input.path||input.path.length>4096||input.path.includes('\0')||typeof input.viewed!=='boolean'){
        throw Error('Invalid pull request file');
      }
      if(!github)throw Error('GitHub pull request review is unavailable');
      const source=getSession(await requireSavedSession(id));
      const visible=await githubPullCheckout(projectScope(source.config.cwd),target.repository);
      const result=await github(target,{section:'files',revision:input.revision,page:input.page},visible);
      if(!('files' in result)||!result.files?.some(file=>file.path===input.path))throw Error('This file is unavailable in the reviewed pull request page');
      return mutate(async()=>{
        await requireSavedSession(id);
        return viewedFiles.mark(githubPullUrl(target),input.revision,input.path,input.viewed);
      });
    },
    pullDrafts:async(id:string,link:string)=>{
      const {drafts}=await reviewScope(id,link);
      return {drafts:drafts.map(draft=>({...draft,fingerprint:draftFingerprint(draft)}))};
    },
    previewPullSubmission:async(id:string,request:unknown)=>{
      const {url,input,payload}=await prepareReview(id,request);
      return {url,revision:input.revision,event:input.event,body:input.body,count:payload.comments.length};
    },
    previewReviewReply:async(id:string,request:unknown)=>{
      const {input,target,visible,service}=await reviewReplyScope(id,request);
      const comment=await service.replyTarget(target,input.comment,visible);
      return {url:githubPullUrl(target)+'#discussion_r'+input.comment,body:input.body,...comment};
    },
    submitReviewReply:async(id:string,request:unknown,by:'desktop'|'passkey')=>{
      const {input,target,visible,service}=await reviewReplyScope(id,request);
      const url=githubPullUrl(target), key=reviewHash(['reply',url,input.comment,input.body]);
      let reserved=false;
      try{
        const comment=await service.reply(target,input.revision,input.comment,input.body,visible,path=>mutate(async()=>{
          const latest=await reviewReplyScope(id,request);
          if(!await latest.visible(path))throw Error('This review comment is unavailable');
          await deps.log.append({type:'approval',agent:'owner',action:'publish',outcome:'done',by,
            title:'Approved GitHub review reply',detail:reviewHash([id,input.revision,key]),link:[url+'#discussion_r'+input.comment,'GitHub review comment']});
          const prior=await submissions.reserve(key,'This review reply may have been sent. Check GitHub before trying again.');
          reserved=prior===null;
          return prior;
        }));
        const replyUrl=url+'#discussion_r'+comment;
        if(reserved){
          await submissions.posted(key,comment).catch(()=>{});
          await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'done',
            title:'Posted GitHub review reply',link:[replyUrl,'GitHub review reply']}).catch(()=>{});
        }
        return {url:replyUrl};
      }catch(error){
        if(reserved&&error instanceof GithubReviewRejected)await submissions.rejected(key);
        if(reserved)await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'fail',
          title:'GitHub review reply failed',detail:key,link:[url,'GitHub pull request']});
        throw error;
      }
    },
    previewReviewerRequest:async(id:string,request:unknown)=>{
      const input=reviewerInput(request), target=githubPullTarget(input.link)!;
      await githubInboxScope(id,target.repository);
      return {url:githubPullUrl(target),revision:input.revision,reviewers:input.reviewers,teams:input.teams};
    },
    submitReviewerRequest:async(id:string,request:unknown,by:'desktop'|'passkey')=>{
      const input=reviewerInput(request), target=githubPullTarget(input.link)!;
      const github=await githubInboxScope(id,target.repository), url=githubPullUrl(target);
      const key=reviewHash(['reviewers',url,input.revision,input.reviewers,input.teams]);
      if(requestingReviewers.has(url))throw Error('A reviewer request is already in progress for this pull request.');
      requestingReviewers.add(url);
      let reserved=false;
      try{
        const result=await github.requestReviewers(target,input.revision,input,()=>mutate(async()=>{
          await githubInboxScope(id,target.repository);
          await deps.log.append({type:'approval',agent:'owner',action:'publish',outcome:'done',by,
            title:'Approved GitHub reviewer request',detail:reviewHash([id,key]),link:[url,'GitHub pull request']});
          const posted=await submissions.reserve(key,'This reviewer request may have been sent. Check GitHub before trying again.');
          reserved=posted===null;
          return posted;
        }));
        if(reserved){
          await submissions.posted(key,target.number).catch(()=>{});
          await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'done',
            title:'Requested GitHub reviewers',link:[url,'GitHub pull request']}).catch(()=>{});
        }
        return result;
      }catch(error){
        if(reserved&&error instanceof GithubReviewRejected)await submissions.rejected(key);
        if(reserved)await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'fail',
          title:'GitHub reviewer request failed',detail:key,link:[url,'GitHub pull request']});
        throw error;
      }finally{requestingReviewers.delete(url);}
    },
    submitPullSubmission:async(id:string,request:unknown,by:'desktop'|'passkey')=>{
      if(!github)throw Error('GitHub pull request review is unavailable');
      const {target,url,input,payload,key,cwd}=await prepareReview(id,request);
      let reserved=false;
      let reviewId:number;
      try{
        reviewId=await github.submit(target,input.revision,payload,()=>mutate(async()=>{
          const latest=await prepareReview(id,request);
          if(latest.cwd!==cwd||latest.key!==key)throw Error('Review drafts changed. Reload the pull request review.');
          await deps.log.append({type:'approval',agent:'owner',action:'publish',outcome:'done',by,
            title:'Approved GitHub pull request review',detail:reviewHash([id,key]),link:[url,'GitHub pull request']});
          const posted=await submissions.reserve(key);
          reserved=posted===null;
          return posted;
        }));
      }catch(error){
        if(reserved&&error instanceof GithubReviewRejected)await submissions.rejected(key);
        if(reserved)await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'fail',
          title:'GitHub review submission failed',detail:key,link:[url,'GitHub pull request']});
        throw error;
      }
      const reviewUrl=url+'#pullrequestreview-'+reviewId;
      if(reserved)await submissions.posted(key,reviewId).catch(()=>{});
      const cleared=await mutate(async()=>{
        await reviewDrafts.removeSubmitted(id,url,input.notes);
        return true;
      }).catch(()=>false);
      await deps.log.append({type:'action',agent:'owner',action:'publish',outcome:'done',
        title:'Submitted GitHub pull request review',link:[reviewUrl,'GitHub review']}).catch(()=>{});
      return {url:reviewUrl,cleared};
    },
    savePullDraft:async(id:string,link:string,input:DraftInput)=>{
      const target=githubPullTarget(link);
      const {revision,path,side,line,page}=input;
      const draft={revision,path,side,line,text:input.text};
      if(!target||!validDraft(draft)||!Number.isInteger(page)||page<1||page>150)throw Error('Invalid pull request draft');
      const url=githubPullUrl(target), text=draft.text.trim();
      const source=getSession(await requireSavedSession(id)), cwd=source.config.cwd;
      const visible=await githubPullCheckout(projectScope(cwd),target.repository);
      let previous:string|undefined;
      if(text){
        if(!github)throw Error('GitHub pull request review is unavailable');
        const result=await github(target,{section:'files',revision,page},visible);
        const file='files' in result && result.files?.find(file=>file.path===path);
        if(!file||!file.patch||!changedLines(file.patch).some(anchor=>anchor.side===side&&anchor.line===line)){
          throw Error('This changed line is unavailable in the reviewed pull request page');
        }
        previous=file.previous;
      }
      return mutate(async()=>{
        const current=getSession(await requireSavedSession(id));
        if(current.config.cwd!==cwd)throw Error('The project checkout changed');
        const allowed=await githubPullCheckout(projectScope(cwd),target.repository);
        if(!await allowed(path)||previous&&!await allowed(previous))throw Error('This draft is unavailable');
        if(!text){
          const saved=(await reviewDrafts.list(id,url)).find(row=>row.revision===revision&&row.path===path&&row.side===side&&row.line===line);
          if(!saved||saved.previous&&!await allowed(saved.previous))throw Error('This draft is unavailable');
        }
        const value={...draft,text,...(previous?{previous}:{})};
        await reviewDrafts.save(id,url,value);
        return {draft:{...value,fingerprint:draftFingerprint(value)}};
      });
    },
    setPullLink:async(id:string,input:{link:string;revision:string}|{link:string;remove:true})=>{
      const s=getSession(await requireSavedSession(id)), target=githubPullTarget(input.link);
      if(!target)throw Error('Invalid pull request link');
      const url=githubPullUrl(target), removing='remove' in input;
      const previous=s.pullTracking.get(url);
      if(removing?!previous:previous)return summary(s);
      let next:PullOrigin|undefined;
      if(!removing){
        if(!pullRevision.test(input.revision))throw Error('Invalid pull request revision');
        if(!github)throw Error('GitHub pull request review is unavailable');
        const visible=await githubPullCheckout(projectScope(s.config.cwd),target.repository);
        const overview=await github(target,undefined,visible);
        if(!('revision' in overview)||overview.revision!==input.revision)throw Error('The pull request changed. Refresh the review.');
        next={url,revision:overview.revision};
      }
      return mutate(async()=>{
        await requireSavedSession(id);
        if(s.pullTracking.get(url)!==previous)return summary(s);
        const config=s.config, tracking=s.pullTracking, {pullRequests=[],...rest}=config;
        const links=next?[...pullRequests,next]:pullRequests.filter(link=>link.url!==url);
        if(links.length>maxPullLinks)throw Error('Unlink another pull request first');
        s.config={...rest,...(links.length?{pullRequests:links}:{})};
        s.pullTracking=new Map(tracking);
        if(next)s.pullTracking.set(url,{});
        else s.pullTracking.delete(url);
        s.records.push({kind:'config',config:s.config,title:s.title});
        try{await save(s);}catch(error){s.config=config;s.pullTracking=tracking;s.records.pop();throw error;}
        return summary(s);
      });
    },
    pullWatch:async(id:string,selector?:string)=>{
      const s=getSession(await requireSavedSession(id));
      const link=selector===undefined?s.config.pullRequests?.[0]?.url??null:canonicalPullLink(selector);
      if(selector!==undefined&&!link)throw Error('Invalid pull request link');
      return watchStatus(s,link);
    },
    setPullWatch:async(id:string,enabled:boolean,selector?:string)=>{
      const s=getSession(await requireSavedSession(id));
      const link=selector===undefined?s.config.pullRequests?.[0]?.url??null:canonicalPullLink(selector);
      const row=link?s.pullTracking.get(link):undefined, target=link?githubPullTarget(link):null;
      if(!github||closed||!row||!link||!target)throw Error('Link a pull request to this chat before watching it');
      const request={};row.request=request;
      const current=()=>row.request===request&&s.pullTracking.get(link)===row;
      if(!enabled)return mutate(async()=>{
        if(!current())return watchStatus(s,link);
        if(row.watch?.enabled)await saveWatch(s,row,{...row.watch,enabled:false});
        row.checkedAt=undefined;row.error=undefined;
        return watchStatus(s,link);
      });
      if(activeWatch(s,row))return watchStatus(s,link);
      if(s.organization?.archived)throw Error('Unarchive this session before watching its pull request');
      if(s.organization?.settled)throw Error('Return this session to active before watching its pull request');
      if(Date.now()<waitForGithub)throw Error('GitHub rate limit reached. Try again later.');
      await githubPullCheckout(projectScope(s.config.cwd),target.repository);
      const snapshot=await github.watch(target).catch(error=>{
        if(error instanceof GithubRateLimit)waitForGithub=error.retryAt;
        throw error;
      });
      return mutate(async()=>{
        if(!current())return watchStatus(s,link);
        if(closed||s.organization?.archived||s.organization?.settled)throw Error('This pull request session is unavailable');
        await requireSavedSession(id);
        if(activeWatch(s,row))return watchStatus(s,link);
        if(terminalPull(snapshot.state))throw Error('This pull request is '+snapshot.state.toLowerCase());
        const active=[...sessions.values()].reduce((count,session)=>count+[...session.pullTracking.values()].filter(item=>activeWatch(session,item)).length,0);
        if(active>=12)throw Error('Stop watching another pull request first');
        const checkedAt=new Date().toISOString();
        await saveWatch(s,row,{enabled:true,snapshot,at:checkedAt,changes:[]});
        row.checkedAt=checkedAt;row.error=undefined;
        return watchStatus(s,link);
      });
    },
    createPullSession:async(id:string,input:{link:string;revision:string;name:string;branch?:string})=>{
      const target=githubPullTarget(input.link);
      if(!target||!pullRevision.test(input.revision))throw Error('Invalid pull request revision');
      if(!deps.githubPull||closed)throw Error('GitHub pull request review is unavailable');
      const source=getSession(await requireSavedSession(id)), scope=projectScope(source.config.cwd);
      const visible=await githubPullCheckout(scope,target.repository);
      const overview=await deps.githubPull(target,undefined,visible);
      if(!('revision' in overview)||overview.revision!==input.revision)throw Error('The pull request changed. Refresh the review.');
      const head=overview.revision.slice(41), {githubPullPack,githubPull}=deps;
      const withPack=githubPullPack && ((use:(pack:string)=>Promise<void>)=>githubPullPack(target,head,async pack=>{
        if(closed||source.config.cwd!==scope.cwd)throw Error('The project changed while downloading the pull request');
        await requireSavedSession(id);
        const latest=await githubPull(target,undefined,visible);
        if(!('revision' in latest)||latest.revision!==overview.revision)throw Error('The pull request changed. Refresh the review.');
        await use(pack);
      }));
      const {path}=await createGitWorktree(scope,{name:input.name,branch:input.branch,start:head}, {pullRepository:target.repository,withPack});
      const worktreeCreatedAt=now();
      try {
        return await mutate(async()=>{
          if(closed)throw Error('Harness closed');
          await requireSavedSession(id);
          const config=await inheritConfig(source,path,[]);
          config.pullRequests=[{url:githubPullUrl(target),revision:overview.revision}];
          await saveGithubSession(config,'PR #'+target.number,overview.title,worktreeCreatedAt);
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
    sideChat:async(id:string,text:string,localOnly=false)=>{
      const result=await mutate(async()=>{
        if(closed||!validPrompt(text)||typeof localOnly!=='boolean')throw Error('Invalid harness message');
        const source=getSession(await requireSavedSession(id));
        if(source.organization?.archived)throw Error('Unarchive this session before starting a side chat');
        if(source.config.sideOf||source.config.openedBy)throw Error('Side chats require a project session');
        if(isExternal(source.config.backend))throw Error('Choose a Helios model before starting a side chat');
        if(localOnly&&!LOCAL_MODELS.includes(source.config.backend))throw Error('Choose a local model to send local-only content');
        const note=await deps.vault.read(source.path);
        if(note.fm.id!==id||note.fm.type!=='harness')throw Error('Session not found');
        const turns=completedTurns(source), last=turns.at(-1);
        const context=last?forkConversation(source,last.id,false).context:[];
        let config=await inheritConfig(source,source.config.cwd,source.config.dirs);
        config.sideOf=id;
        config=await validate({fast:!!source.config.fast,ultra:!!source.config.ultra,thinking:source.config.thinking!==false,...(source.config.team?{team:source.config.team}:{})},config);
        const s=await fresh(config);
        replayConversation(s,context);
        const message:Message={id:randomUUID(),text,at:new Date().toISOString(),...(localOnly?{localOnly:true}:{})};
        s.title=text.trim().slice(0,100);
        s.records.push({kind:'config',config,title:s.title});
        await enqueue(s,message,{t:'user',v:text});
        sessions.set(config.id,s);
        return {session:s,turnId:message.id};
      });
      start(result.session);
      return {id:result.session.config.id,turnId:result.turnId};
    },
    sideReply:(id:string,turnId:string)=>mutate(async()=>{
      const side=getSession(await requireSavedSession(id)), parentId=side.config.sideOf;
      if(!parentId)throw Error('Open a side chat to add its reply to the parent draft');
      await requireSideParent(side);
      if(!completedTurns(side).some(turn=>turn.id===turnId&&turn.outcome==='success')){
        throw Error('Choose a completed turn with a reply');
      }
      let text='';
      for(const event of side.events){
        if(event.turnId!==turnId||event.t!=='text'||event.sub)continue;
        text+=event.v;
        if(text.length>200_000)throw Error('This reply is too long. Copy the part you want to add.');
      }
      text=text.trim();
      if(!text)throw Error('This turn has no reply to add');
      const localOnly=side.config.sensitivity!=='cloud'||await deps.vault.sensitivityFor(side.path)!=='cloud';
      return {parentId,text,localOnly};
    }),
    rewind:(id:string,turnId:string,revision:number)=>mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const s=getSession(await requireSavedSession(id));
      await requireSideParent(s);
      return applyRewind(s,turnId,rewindTarget(s,turnId,revision));
    }),
    previewRewindRestore:async(id:string,turnId:string,sequence:number)=>{
      const {saved,plan,revision}=await prepareRewindRestore(id,turnId,sequence);
      const {path,commit,currentCommit,paths,stagedPaths,repositories}=plan;
      return {turnId,sequence,path,commit,currentCommit,paths,stagedPaths,repositories,checkpoint:saved.id,revision};
    },
    rewindWithRestore:(id:string,turnId:string,sequence:number,revision:string,by:'desktop'|'passkey')=>mutate(async()=>{
      const {s,at,saved,plan,revision:current}=await prepareRewindRestore(id,turnId,sequence);
      if(current!==revision)throw Error('The checkout changed. Review the restore again.');
      let recovery:Awaited<ReturnType<typeof persistCheckpoint>>|undefined;
      await deps.log.append({type:'approval',agent:'owner',action:'local.write',outcome:'done',by,
        title:'Approved worktree restore and conversation rewind',detail:revision});
      try {
        if(plan.paths.length)await plan.restore(plan.revision,async snapshot=>{
          requireIdleCheckouts(s);
          await requireUnsharedWorktree(s);
          recovery=await persistCheckpoint(s,turnId,('Before rewinding '+saved.label.replace(/^Before /,'')).slice(0,100),snapshot);
        });
        const draft=await applyRewind(s,turnId,at);
        await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'done',
          title:'Restored a worktree and rewound its conversation',detail:revision}).catch(()=>{});
        return {...draft,...(recovery?{recovery}:{})};
      }catch(error){
        if(!recovery)throw error;
        await deps.log.append({type:'action',agent:'owner',action:'local.write',outcome:'fail',
          title:'Worktree rewind did not finish',detail:revision}).catch(()=>{});
        throw Error('The rewind did not finish. Recovery checkpoint “'+recovery.label+'” was saved. '+(error as Error).message);
      }
    }),
    rewindHistory:async(id:string)=>{
      const s=getSession(await requireSavedSession(id));
      const prompts=new Map<string,string>();
      const history=[];
      for(const event of s.events){
        if(event.t==='user'&&!event.sub)prompts.set(event.turnId,event.v);
        else if(event.t==='queue_edited')prompts.set(event.turnId,event.text);
        else if(event.t==='rewind')history.push({revision:event.seq,prompt:(prompts.get(event.turnId)??'').slice(0,200),count:event.removed.length});
      }
      return history.reverse();
    },
    recoverRewind:(id:string,revision:number)=>mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const source=getSession(await requireSavedSession(id));
      const rewind=source.events[revision-1];
      if(rewind?.t!=='rewind')throw Error('Choose a saved conversation');
      const boundary=source.records.findIndex(record=>record.kind==='event'&&record.event.seq===revision);
      if(boundary<0)throw Error('Saved conversation unavailable');
      const config=await inheritConfig(source,source.config.cwd,source.config.dirs);
      config.forkedFrom={id,turnId:rewind.turnId};
      const copy=await fresh(config);
      copy.title=('Recovered: '+source.title).slice(0,100);
      copy.customTitle=true;
      copy.records=[{kind:'config',config,title:copy.title}];
      copy.messages=transcriptMessages(source.records.slice(0,boundary));
      const eventsByTurn=new Map(copy.messages.map(message=>[message.id,[] as WireEvent[]]));
      for(const event of source.events.slice(0,revision-1)){
        if(event.t!=='rewind'&&event.t!=='queue_moved'&&event.t!=='queue_edited')eventsByTurn.get(event.turnId)?.push(event);
      }
      for(const message of copy.messages){
        copy.records.push({kind:'message',message});
        for(const event of eventsByTurn.get(message.id)!){
          const wire={...event,seq:copy.events.length+1};
          if(wire.t==='user'&&!wire.sub)wire.v=message.text;
          if(wire.t==='steer')delete wire.queuedTurnId;
          copy.events.push(wire);
          copy.records.push({kind:'event',event:wire});
        }
      }
      await save(copy);
      sessions.set(config.id,copy);
      return {id:config.id};
    }),
    fork:async(id:string,turnId:string,options?:{before?:true;worktree?:ForkWorktree})=>{
      let destination:string|undefined, worktreeCreatedAt:number|undefined, groupedDirs:string[]|undefined;
      if(options&&Object.hasOwn(options,'worktree')){
        const {checkpoint,...checkout}=checkedSessionWorktree(options.worktree,'fork');
        const source=getSession(await requireSavedSession(id));
        if(checkout.carryEdits&&working(source))throw Error('Wait for this session to finish before copying its edits');
        forkConversation(source,turnId,options.before===true);
        const saved=checkpoint?await checkpoints.get(id,checkpoint):undefined;
        if(saved&&(saved.turnId!==turnId||saved.before||options.before))throw Error('This checkpoint belongs to a different point in the conversation');
        if(saved?.companions?.length&&!source.worktreeGroup)throw Error('This checkpoint belongs to a different worktree group');
        const request={...checkout,start:'HEAD'}, scope=projectScope(source.config.cwd);
        if(source.worktreeGroup&&(!saved||saved.companions?.length)){
          if(checkout.carryEdits)requireIdleCheckouts(source);
          const dirs=[...source.config.dirs];
          const group=await createGitWorktreeGroup({...scope,dirs},request,dirs,{checkpoint:saved,siblingOfGroup:true});
          destination=group.path;
          groupedDirs=group.dirs;
        } else ({path:destination}=await createGitWorktree(scope,request,saved?{checkpoint:saved}:undefined));
        worktreeCreatedAt=now();
      }
      return mutate(async()=>{
        if(closed)throw Error('Harness closed');
        const source=getSession(id),{context,draft,omitted}=forkConversation(source,turnId,options?.before===true);
        const note=await deps.vault.read(source.path).catch(error=>{if(error.code==='ENOENT')throw Error('Session not found');throw error;});
        if(note.fm.id!==id||note.fm.type!=='harness')throw Error('Session not found');
        const config=await inheritConfig(source,destination??source.config.cwd,destination?(groupedDirs??[]):source.config.dirs);
        config.forkedFrom={id,turnId,...(omitted?{omitted}:{})};
        const s=await fresh(config);
        s.worktreeCreatedAt=worktreeCreatedAt;
        s.worktreeGroup=destination?(groupedDirs?.length?true:undefined):source.worktreeGroup;
        s.title=('Fork of '+source.title).slice(0,100);
        s.records=[{kind:'config',config,title:s.title}];
        replayConversation(s,context);
        await save(s);
        sessions.set(config.id,s);
        return {id:config.id,...(draft===undefined?{}:{draft})};
      }).catch(error=>{
        if(destination&&groupedDirs?.length)throw Error(`Worktrees kept at ${dirname(destination)}. Could not continue the session. ${(error as Error).message}`);
        if(destination)throw Error(`Worktree created at ${destination}. Could not continue the session. ${(error as Error).message}`);
        throw error;
      });
    },
    list:()=>[...sessions.values()].map(summary),teams:async()=>deps.teams?await deps.teams.list():[],
    // A proposal is saved as the team "proposal": Daniel can change its members' models, then use it like any team.
    propose:async(task:string,cwd:string)=>{if(!deps.propose||!deps.teams)throw Error('Teams unavailable');if(typeof task!=='string'||!task.trim()||task.length>20_000)throw Error('Describe the task');const p=await deps.propose(task,cwd);const team=await deps.teams.save({...p.team,name:'proposal'},`Proposed for: ${task.slice(0,500)}\n\nWhy:\n${p.why.map(w=>`- ${w}`).join('\n')}\n`);return {team,why:p.why};},
    setTeamModel:async(name:string,who:string,model:string)=>{if(!deps.teams)throw Error('Teams unavailable');return deps.teams.setModel(name,who,model);},get:(id:string)=>summary(getSession(id)),
    update:(id:string,patch:Partial<Pick<HarnessConfig,'backend'|'mode'|'dirs'|'effort'|'fast'|'ultra'|'thinking'|'team'> & {model:string|null}>)=>mutate(async()=>{const s=getSession(id);
      if(s.worktreeGroup&&patch&&Object.hasOwn(patch,'dirs'))throw Error('The folders in a coordinated worktree cannot be changed');
      // A model or effort switch is safe mid-turn (the running turn keeps its frozen config); mode and folders change authority, so they wait.
      const onlyBackend=patch&&typeof patch==='object'&&!Array.isArray(patch)&&Object.keys(patch).length>=1&&Object.keys(patch).every(k=>k==='backend'||k==='model'||k==='effort'||k==='team'||k==='fast'||k==='ultra'||k==='thinking');
      if(working(s)&&!onlyBackend)throw Error('Wait for the turn to finish or interrupt before changing mode or folders');s.config=await validate(patch,s.config);s.records.push({kind:'config',config:s.config,title:s.title});await save(s);return summary(s);}),
    resolveWorktreeSetup:async(id:string,outcome:'ready'|'failed'|'skip',attempt?:string)=>{
      const s=await mutate(async()=>{
        const s=getSession(await requireSavedSession(id)), previous=s.worktreeSetup;
        if(!['ready','failed','skip'].includes(outcome) || (attempt!==undefined && (typeof attempt!=='string'||!/^[0-9a-f-]{36}$/.test(attempt))))throw Error('Invalid worktree setup outcome');
        if(outcome!=='skip' && attempt!==undefined && attempt!==s.worktreeSetupAttempt)return s;
        if(outcome==='skip' ? previous!=='pending'&&previous!=='failed'&&previous!=='ready' : previous!=='pending'&&previous!==outcome)throw Error('Worktree setup is not pending');
        const next=outcome==='skip'?'ready':outcome;
        if(previous!==next){s.worktreeSetup=next;try{await save(s);}catch(error){s.worktreeSetup=previous;throw error;}}
        return s;
      });
      if(s.worktreeSetup==='ready')start(s);
      return summary(s);
    },
    retryWorktreeSetup:(id:string)=>mutate(async()=>{
      const s=getSession(await requireSavedSession(id));
      if(s.worktreeSetup!=='failed')throw Error('Worktree setup has not failed');
      const previousAttempt=s.worktreeSetupAttempt, previousAt=s.worktreeSetupAt;
      s.worktreeSetup='pending';s.worktreeSetupAttempt=randomUUID();s.worktreeSetupAt=now();
      try{await save(s);}catch(error){s.worktreeSetup='failed';s.worktreeSetupAttempt=previousAttempt;s.worktreeSetupAt=previousAt;throw error;}
      return summary(s);
    }),
    send:async(id:string,text:string,image?:unknown,localOnly=false):Promise<{turnId:string}>=>{
      const turnId=await mutate(async()=>{
        if(closed||!validPrompt(text)||typeof localOnly!=='boolean')throw Error('Invalid harness message');
        const s=getSession(id), backend=s.config.backend;
        if(s.worktreeCleanup)throw Error('This workspace has been retired for cleanup');
        if(localOnly&&!LOCAL_MODELS.includes(backend))throw Error('Choose a local model to send local-only content');
        await requireSideParent(s);
        if(image!==undefined){
          if(s.worktreeSetup==='pending'||s.worktreeSetup==='failed')throw Error('Wait for worktree setup before sending an image');
          if(!validScreenshot(image))throw Error('Attach a JPEG image no larger than 576 KB');
          if(s.config.sensitivity!=='cloud'||!['Claude','Codex'].includes(backend))throw Error('Choose Claude or Codex in a cloud-level project chat to send an image');
          if(working(s))throw Error('Wait for the current turn to finish before sending an image');
        }
        const m:Message={id:randomUUID(),text,at:new Date().toISOString(),...(localOnly?{localOnly:true}:{})};
        await enqueue(s,m,{t:'user',v:text,...(image?{screenshot:true as const}:{})});
        if(typeof image==='string')screenshots.set(m.id,{data:image,backend});
        return m.id;
      });
      start(getSession(id));return {turnId};
    },
    steer:async(id:string,turnId:string,text:unknown,localOnly:boolean)=>{
      if(!validPrompt(text)||typeof localOnly!=='boolean')throw Error('Invalid steering message');
      return requestSteering(id,turnId,()=>({text,localOnly}));
    },
    steerQueued:(id:string,turnId:string,queuedTurnId:string)=>requestSteering(id,turnId,s=>{
      const queued=s.queue.find(item=>item.id===queuedTurnId&&ownPrompt(item));
      if(queued&&!screenshots.has(queued.id))return {text:queued.text,localOnly:!!queued.localOnly,queuedTurnId};
    }),
    cancelQueued:(id:string,turnId:string)=>mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const s=getSession(id);
      if(s.events.some(e=>e.turnId===turnId&&e.t==='queue_cancelled'))return true;
      const at=s.queue.findIndex(m=>m.id===turnId&&ownPrompt(m));
      if(at<0)return false;
      const [message]=s.queue.splice(at,1);
      try { await emit(s,{t:'queue_cancelled'},turnId); }
      catch(error){s.queue.splice(at,0,message);throw error;}
      screenshots.delete(turnId);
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
        await requireSideParent(t);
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
      clearInterval(watchTimer);
      clearInterval(autoSettleTimer);
      clearTimeout(snoozeTimer);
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
      screenshots.clear();
      await Promise.allSettled([...tasks]);await Promise.allSettled([...cleanups]);await chain;
      const failed=results.find(r=>r.status==='rejected');
      if(failed?.status==='rejected')throw failed.reason;
    },
  };
}
export type Harness = Awaited<ReturnType<typeof createHarness>>;
