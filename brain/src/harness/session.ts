import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, realpath, rename, stat, writeFile, unlink } from 'node:fs/promises';
import { dirname, relative, isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { taskKind } from './propose.ts';
import type { Sensitivity } from '../vault.ts';
import { strictest } from '../router.ts';
import { createQueue } from '../queue.ts';
import { COLLECTIONS } from '../collections.ts';
import { moveToTrash } from '../trash.ts';
import type { HarnessEvent, LiveEvent, Outcome, SessionEvent, WireEvent } from './events.ts';
import { captureGitCheckpoint, comparisonCheckpoint, createGitWorktree, createGitWorktreeGroup, gitReview, hostedReviewCheckout, hostedReviewRepositories, isGitBranchRef, linkedProjectRoot, prepareGroupedCheckpointRestore, prepareGitBranchSwitch, prepareGitInit, prepareWorktreeGroupRemoval, prepareWorktreeRemoval, reviewedWorktreeScope, stagedGitCommit, updateGitCheckpointRef, updateGitIndex, worktreeBases, type GitIndexAction, type GitIndexHunk, type GitQuery, type WorktreeRequest } from './git-review.ts';
import { terminalPull, validPullWatch, type PullWatch } from './pull-monitor.ts';
import { gitlabMergeTarget } from './gitlab-review.ts';
import { HostedCommentRejected, validateHostedComment, type HostedReviewPart, type ReviewListQuery } from './pull-review.ts';
import { bitbucketPullTarget } from './bitbucket-review.ts';
import { reviewHash } from './pull-drafts.ts';
import { reviewAttempts } from './pull-submit.ts';
import { downloadRepositoryClone, planRepositoryClone } from './repository-clone.ts';
import { checkpointLabel, checkpointStore, type ProjectCheckpoint } from './checkpoints.ts';
import { worktreeActionRunning } from './worktree-actions.ts';
import { inside, protectedRoots, resolve as resolveProjectPath } from './scope.ts';
import { promptStashStore } from './prompt-stash.ts';
import { writePrivateJson } from './private-json.ts';
import { projectAttachmentStore } from './attachment-store.ts';
import { credentialPattern, permissionPattern } from './protected.ts';
import { discoverProjectRepositories, listLocalCheckouts } from './local-checkouts.ts';
import { browseFolders, createFolderIndex } from './folders.ts';
import { MAX_SCREENSHOTS, validScreenshots } from './image.ts';
import { validProjectReferences } from './project-references.ts';
import { projectFiles, previewProjectFile, saveProjectFile, type ProjectFileQuery, type ProjectFileSave } from './tools/filesystem.ts';
import { isExternal, refusal } from './backends/external.ts';
import { GONE } from './tools/task.ts';
import { historyLine, portableHistory } from './backends/history.ts';
import { AUTO_COMPACT_OPTIONS, autoCompactOptions, baseTokens, checkedSummary, CompactError, contextLimit, contextReport, historyBudget, managedReport, SUMMARY_CHARS, summaryText, tokensOf, type ContextReport } from './context-usage.ts';
import { validRepositories, checkedSessionWorktree, AUTO_SETTLE_AFTER_MS, validOrganizationPatch, snoozeDeadline, validSnooze, validSessionOrganizationPatch, efforts, validSessionModel, validBranchPrefix, validProjectDefaults, choices, levels, VALID_MODES, escapeBody, LOCAL_MODELS, ONE_HOP, ONE_LEVEL, NOT_MINE, titleFor, within, subText, validPrompt, ownPrompt, working, validForkSource, recoverIssueLinks, canonicalPullLink, recoverPullLinks, completedTurns, conversationSections, priorTurns, linkedProjectHistory, projectHistory, forkConversation, reviseMessages, transcriptMessages, validRecoveredEvent, type Choice, type CreateSession, type NewSessionWorktree, type ForkWorktree, type Settlement, type SessionOrganization, type SessionOrganizationPatch, type ProjectOrganization, type ProjectOrganizationPatch, type PullTracking, type HarnessConfig, type Decision, type HistoryMessage, type HarnessContext, type Backend, type Dependencies, type Message, type SteeringRequest, type RecordLine, type Session, type ForkTurn, type QueueChange } from './session-model.ts';
export type { HarnessEvent, WireEvent } from './events.ts';
export type { Choice, Mode, Effort, HarnessConfig, PermissionCall, Decision, HistoryMessage, HarnessContext, Subs, Backend } from './session-model.ts';
export { PRIVATE_TITLE, titleFor } from './session-model.ts';
import { githubMethods, type LogAction, type LogApproval } from './session-github.ts';
import { checkDigest, nextProjectCheck, projectCheckRecords, validProjectCheck, type CheckResult, type CheckRevision, type ProjectCheck } from './project-checks.ts';
const projectUploadIds=(text:string)=>[...new Set([...text.matchAll(/^@upload:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})[ \t]*$/gm)].map(match=>match[1]))];
const uploadFilename=(id:string,name:string)=>id+(/\.[a-z0-9]{1,10}$/i.exec(name)?.[0].toLowerCase()??'');
export async function createHarness(deps: Dependencies) {
  const sessions = new Map<string,Session>(); const tasks=new Set<Promise<void>>(); const cleanups=new Set<Promise<void>>(); const backendClosures=new WeakMap<Backend,Promise<void>>(); let closed=false;
  const mutate = createQueue();
  const now=deps.now??Date.now;
  const newSettlement=():Settlement=>({id:randomUUID(),at:now()});
  const grants=deps.grants??{covers:async()=>false};
  const getSession=(id:string)=>{const s=sessions.get(id);if(!s)throw Error('Session not found');return s;};
  const stash=promptStashStore(deps.dataDir);
  const attachments=projectAttachmentStore(deps.dataDir);
  const folderIndex=createFolderIndex(deps.homeDir ?? homedir(), [deps.vault.root, deps.dataDir]);
  const checkpoints=checkpointStore(deps.dataDir), capturing=new Set<string>();
  let draftingCommit=false;
  const submissions=reviewAttempts(deps.dataDir);
  const projectScope=(cwd:string)=>({cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]});
  async function repositoryScope(source:Session,repository?:string) {
    if(repository===undefined)return projectScope(source.config.cwd);
    if(!isAbsolute(repository)||!source.config.dirs.includes(repository))throw Error('Choose a saved additional directory');
    const scope=projectScope(repository), path=await resolveProjectPath('.',scope);
    if(path!==repository||(await protectedRoots(scope)).some(root=>inside(path,root)))throw Error('This folder contains protected Helios data');
    return scope;
  }
  async function fileReadScope(source:Session,repository?:string,worktree?:string) {
    if (worktree===undefined) return repositoryScope(source,repository);
    if (repository!==undefined) throw Error('Choose either a repository or a worktree');
    return reviewedWorktreeScope(projectScope(source.config.cwd),worktree);
  }
  async function projectFileEdit(id:string,input:ProjectFileSave,repository?:string) {
    const source=getSession(await requireSavedSession(id));
    if(source.worktreeCleanup)throw Error('This workspace has been retired for cleanup');
    const scope=await repositoryScope(source,repository);
    requireIdleCheckout(scope.cwd,'saving a project file');
    const path=join(scope.cwd,input.path);
    const confirmation=createHash('sha256').update(JSON.stringify([id,path,input.revision,input.text])).digest('hex');
    return {scope,path,confirmation};
  }
  const cloning=new Set<string>();
  const activeClones=new Map<string,{controller:AbortController;cancellable:boolean}>();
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
    const {defaults,repositories,...row}={...(rows[index] ?? {folder,pinned:false,archived:false}),...patch};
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
    await writePrivateJson(organizationPath,JSON.stringify(rows),'Could not save project organization');
    return rows;
  });
  const requireSavedSession=async(id:string)=>{
    if(closed)throw Error('Harness closed');
    const s=getSession(id);
    try { if((await stat(await deps.vault.resolve(s.path))).isFile())return id; }
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    throw Error('Session not found');
  };
  async function uploadsFor(config:Readonly<HarnessConfig>,text:string) {
    const ids=projectUploadIds(text);
    if(!ids.length)return [];
    if(process.platform!=='darwin'||config.noninteractive||config.openedBy||isExternal(config.backend))throw Error('Use a managed macOS project chat to send uploads');
    if(ids.length>4)throw Error('Include up to four uploads per message');
    const items=await attachments.list(await requireSavedSession(config.id));
    return ids.map(id=>{
      const item=items.find(candidate=>candidate.id===id);
      if(!item)throw Error('A linked upload is unavailable in this project chat');
      return {...item,filename:uploadFilename(id,item.name)};
    });
  }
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
  const summary=(s:Session)=>({...snapshot(s),...(s.worktreeCreatedAt!==undefined?{worktreeCreatedAt:s.worktreeCreatedAt}:{}),...(s.worktreeGroup?{worktreeGroup:true as const}:{}),...(s.worktreeCleanup?{worktreeCleanup:s.worktreeCleanup}:{}),...(s.worktreeSetup?{worktreeSetupManaged:true as const}:{}),...(s.worktreeSetup && s.worktreeSetup!=='ready'?{worktreeSetup:s.worktreeSetup,worktreeSetupAttempt:s.worktreeSetupAttempt,worktreeSetupAt:s.worktreeSetupAt}:{}),...(s.config.pullRequests?.length?{pullRequest:{...s.config.pullRequests[0]}}:{}),...s.organization,settled:s.organization?.settled??false,...(s.projectRoot?{projectRoot:s.projectRoot}:{}),title:s.title,updatedAt:s.updatedAt,pendingPermissionId:s.active?.permission?.call.id,...(canSteer(s.active)?{steerTurnId:s.active!.id}:{}),...(s.queuePaused&&s.queue.length?{queuePaused:true as const}:{}),state:s.state==='idle'&&working(s)&&!s.queuePaused?'thinking':s.state,subs:deps.subs?.roles(s.config.id,s.events.findLast(e=>e.t==='context_reset')?.turnId)??[]});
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
    if(status!=='idle'||!!s.active||!!s.checkpointing||!s.queuePaused&&(s.queue.length>0||event?.t==='user'&&!event.undelivered))return 'working';
    const watching=[...s.pullTracking.values()].filter(row=>row.watch?.enabled);
    if(watching.some(({watch})=>watch?.snapshot.conflict||watch?.snapshot.runFailures||/^(failure|error):/.test(watch?.snapshot.status??'')))return 'attention';
    return watching.length?'working':'idle';
  }
  async function save(s:Session, event?: WireEvent) {
    const file=await deps.vault.resolve(`System/Harness/${s.config.id}.jsonl`); await mkdir(dirname(file),{recursive:true,mode:0o700});
    const byTurn = eventsByTurn(s,s.messages);
    if(event)byTurn.get(event.turnId)?.push(event);
    const records = event ? [...s.records, {kind:'event',event}] : s.records;
    let body='';
    for(const m of s.messages){
      body+=`### Daniel · ${m.at}\n\n${escapeBody(m.from?`From ${m.from.title}: ${m.text}`:m.sub?`To ${m.sub}: ${m.text}`:m.text)}\n\n`;
      const turnEvents=byTurn.get(m.id)!; let reply='';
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
    const wire={...event,...(event.t==='tool_result'&&event.changes?.length?{at:now()}:{}),seq:s.events.length+1,turnId} as WireEvent;
    const {organization:previous,lastActivityAt}=s;
    if(event.t==='user'&&!event.undelivered||event.t==='steer'||event.t==='rewind'||event.t==='context_reset'||event.t==='compacted'||event.t==='permission'||event.t==='approval'||event.t==='status'&&event.state==='idle')s.lastActivityAt=now();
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
  // Goes to whoever is watching now and nowhere else: it keeps the last seq, so replays and the CLI skip it.
  function live(s:Session,event:LiveEvent|Extract<HarnessEvent,{t:'thinking'}>,turnId:string) {
    const wire={...event,seq:s.events.length,turnId,live:true} as unknown as WireEvent;
    for(const fn of s.listeners){try{fn(structuredClone(wire));}catch{}}
  }
  async function changeQueue(s:Session,turnId:string,event:QueueChange) {
    const old=s.messages;
    s.messages=reviseMessages(old,turnId,event);
    try { await emit(s,event,turnId); }
    catch(error){s.messages=old;throw error;}
    s.queue=reviseMessages(s.queue,turnId,event);
    return true;
  }
  function userEventReferences<T extends Extract<SessionEvent,{t:'user'}>>(event:T, refs?:string[]) {
    const {chatReferences:_,...rest}=event;
    return {...rest,...(!event.from&&!event.sub&&refs?.length?{chatReferences:[...refs]}:{})};
  }
  // A new turn: its message, its user event, then the queue.
  async function enqueue(s:Session,m:Message,event:SessionEvent) {
    const {title,updatedAt,organization,config,queuePaused}=s, recordCount=s.records.length;
    const sensitivity=m.localOnly?'local':strictest(config.sensitivity,await deps.vault.sensitivityFor(s.path));
    if(sensitivity!==config.sensitivity){
      s.config={...config,sensitivity};
      s.records.push({kind:'config',config:s.config,title});
    }
    if(organization?.settled&&!m.sub)s.organization={...organization,settled:false,settlement:undefined};
    s.messages.push(m);s.updatedAt=m.at;s.records.push({kind:'message',message:m});
    if(s.messages.length===1&&!s.customTitle){s.title=m.text.trim().slice(0,100);s.records.push({kind:'config',config:s.config,title:s.title});}
    if(event.t==='user'&&event.queueResumed)s.queuePaused=false;
    try { await emit(s,event.t==='user'?userEventReferences(event,m.chatReferences):event,m.id); }
    catch(error){s.messages.pop();s.records.length=recordCount;s.title=title;s.updatedAt=updatedAt;s.organization=organization;s.config=config;s.queuePaused=queuePaused;throw error;}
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
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!(previous?['backend','model','mode','dirs','effort','fast','ultra','thinking','team','autoCompact']:['cwd','backend','model','mode','dirs','effort','fast','ultra','thinking','team','noninteractive']).includes(k))||(!previous&&raw.noninteractive!==undefined&&typeof raw.noninteractive!=='boolean'))throw Error('Invalid harness config');
    const c={...previous,...raw};
    const model=Object.hasOwn(raw,'model') ? raw.model : c.backend===previous?.backend ? previous?.model : undefined;
    if(!validSessionModel(c.backend,model) && !(previous && model===null))throw Error('Invalid session model');
    if(typeof c.cwd!=='string'||!isAbsolute(c.cwd)||!choices.includes(c.backend)||!VALID_MODES.includes(c.mode)||(c.effort!==undefined&&!efforts.includes(c.effort))||[c.fast,c.ultra,c.thinking].some(b=>b!==undefined&&typeof b!=='boolean')||(c.team!==undefined&&(typeof c.team!=='string'||(c.team!==''&&!/^[a-z0-9][a-z0-9-]{0,40}$/.test(c.team))))||!Array.isArray(c.dirs??[])||(c.dirs??[]).length>32||(c.dirs??[]).some((d:any)=>typeof d!=='string'||!isAbsolute(d)))throw Error('Invalid harness config');
    if(previous&&c.cwd!==previous.cwd)throw Error('Working folder is immutable');
    const cwd=await realpath(c.cwd);if(!(await stat(cwd)).isDirectory())throw Error('Invalid working folder');
    const dirs=deps.canonicalizeDirs?await deps.canonicalizeDirs(cwd,c.dirs??[]):await Promise.all((c.dirs??[]).map(async(d:string)=>{const p=await realpath(d);if(!(await stat(p)).isDirectory())throw Error('Invalid added directory');return p;}));
    let sensitivity: Sensitivity=previous?.sensitivity??'cloud';
    for(const p of [cwd,...dirs]){const rel=relative(deps.vault.root,p);if(!rel.startsWith('..')&&!isAbsolute(rel)){const level=await deps.vault.sensitivityFor(`${rel}/.harness-sensitivity.md`);if(levels.indexOf(level)>levels.indexOf(sensitivity))sensitivity=level;}}
    if(previous?.sideOf&&isExternal(c.backend))throw Error('Use a Helios model for a side chat with inherited conversation');
    if(sensitivity==='local'&&(['Claude','Codex','Free'].includes(c.backend)||isExternal(c.backend)))throw Error('Local session cannot use cloud backend');
    if(c.team){if(!deps.teams)throw Error('Teams unavailable');await deps.teams.get(c.team);}
    const config:HarnessConfig={id:previous?.id??`chat-${randomUUID()}`,cwd,dirs:[...new Set(dirs)] as string[],backend:c.backend,mode:c.mode,sensitivity,effort:c.effort??'medium',...(c.fast?{fast:true}:{}),...(c.ultra?{ultra:true}:{}),...(c.thinking===false?{thinking:false}:{}),...(c.team?{team:c.team}:{}),...(c.noninteractive?{noninteractive:true}:{}),...(typeof c.autoCompact==='number'?{autoCompact:c.autoCompact}:{}),...(previous?.openedBy?{openedBy:previous.openedBy}:{}),...(previous?.sideOf?{sideOf:previous.sideOf}:{}),...(previous?.forkedFrom?{forkedFrom:previous.forkedFrom}:{}),...(previous?.autoCheckpoint?{autoCheckpoint:true}:{}),...(previous?.pullRequests?{pullRequests:previous.pullRequests}:{}),...(previous?.githubIssues?{githubIssues:previous.githubIssues}:{})};
    if (model) config.model=model;
    const why=await refusal(config,grants);if(why)throw Error(why);
    if(raw.autoCompact!==undefined&&raw.autoCompact!==null){
      const options=AUTO_COMPACT_OPTIONS.includes(raw.autoCompact)&&!isExternal(config.backend)?await withBackend(config,async backend=>backend.measure?autoCompactOptions((await backend.measure()).model):[]):[];
      if(!options.includes(raw.autoCompact))throw Error('Choose one of the offered auto-compact limits');
    }
    return config;
  }
  const projectRoot=(cwd:string)=>linkedProjectRoot({cwd,dirs:[],protectedPaths:[deps.vault.root,deps.dataDir]});
  async function inheritConfig(source:Session,cwd:string,dirs:readonly string[]) {
    const {mode,effort,backend,model}=source.config;
    const config=await validate({cwd,dirs,mode,effort,backend:'Local coder'});
    const level=await deps.vault.sensitivityFor(source.path);
    config.sensitivity=strictest(config.sensitivity,source.config.sensitivity,level);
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
  const screenshots=new Map<string,{data:string[];backend:Choice}>();
  const lastTurn=(t:Session)=>t.messages.findLast(m=>!m.sub)?.id??'';
  // With a turnId, only that turn (an asking window stopping its ask): Daniel's own queued messages stay.
  async function setQueuePaused(s:Session,paused:boolean,turnId:string) {
    const previous=s.queuePaused;
    s.queuePaused=paused;
    try { await emit(s,{t:'queue_state',paused},turnId); }
    catch(error) { s.queuePaused=previous; throw error; }
  }
  const interrupt=(id:string,turnId?:string)=>mutate(async()=>{
    const s=getSession(id), a=turnId===undefined||s.active?.id===turnId?s.active:undefined;
    const preserve=turnId===undefined ? s.queue.filter(ownPrompt) : [];
    const cancelled=turnId===undefined ? s.queue.filter(m=>!ownPrompt(m)) : s.queue.filter(m=>m.id===turnId);
    if(turnId!==undefined&&!a&&!cancelled.length)return;
    if(turnId===undefined&&s.compacting){s.compacting.controller.abort();s.compacting=undefined;}
    if(preserve.length&&!s.queuePaused)await setQueuePaused(s,true,preserve[0].id);
    s.queue=s.queue.filter(m=>!cancelled.includes(m));
    if(a){
      if(a.permission){
        await emit(s,{t:'permission_resolved',id:a.permission.call.id,decision:'deny'},a.id);
        a.permission.resolve('deny');a.permission=undefined;
      }
      a.controller.abort();s.active=undefined;
      void closeBackend(a.backend).catch(()=>{});
    }
    s.records.push({kind:'clear'});
    for(const m of cancelled){
      screenshots.delete(m.id);
      await emit(s,{t:'error',message:'Queued message cancelled by interrupt'},m.id);
      await emit(s,{t:'done',outcome:'interrupted'},m.id);
      await emit(s,{t:'status',state:'idle'},m.id);
    }
    if(a){
      await emit(s,{t:'error',message:'Turn interrupted'},a.id);
      await emit(s,{t:'done',outcome:'interrupted'},a.id);
      await emit(s,{t:'status',state:'idle'},a.id);
    }else await save(s);
  });
  const decidePermission=(id:string,pid:string,decision:Decision)=>mutate(async()=>{
    if(!['allow','always','deny'].includes(decision))throw Error('Invalid decision');
    const s=getSession(id), active=s.active, pending=active?.permission;
    if(!active||!pending||pending.call.id!==pid)throw Error('Permission not pending');
    if(decision==='always'){
      if(pending.call.once)throw Error('A project check needs permission for each run.');
      if(!deps.rememberPermission)throw Error('Persistent permission unavailable');
      await deps.rememberPermission(pending.call,pending.config);
    }
    await emit(s,{t:'permission_resolved',id:pid,decision},active.id);
    active.permission=undefined;
    pending.resolve(decision);
    await emit(s,{t:'status',state:'running'},active.id);
  });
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
  // Owner actions. An approval must be on record before its action runs, so its failure stops the action: never catch it.
  const logApproval:LogApproval=async(action,by,title,detail,link)=>{
    await deps.log.append({type:'approval',agent:'owner',action,outcome:'done',by,title,detail,...(link?{link}:{})});
  };
  const logAction:LogAction=async(action,outcome,title,detail,link)=>{
    await deps.log.append({type:'action',agent:'owner',action,outcome,title,...(detail===undefined?{}:{detail}),...(link?{link}:{})}).catch(()=>{});
  };
  const logRun=(title:string,outcome:'done'|'fail'|'cancel',detail:string,from:string)=>void deps.log.append({type:'run',agent:'Helios',title,outcome,detail,link:['Chat',from]}).catch(()=>{});
  const notifyProject = (id: string, tone: 'need' | 'done' | 'warn') => {
    // Notification text is visible on lock screens, including for local-only sessions.
    const copy = {
      need: { title: 'Project turn needs approval', detail: 'Open Helios to review the request.' },
      done: { title: 'Project turn finished' },
      warn: { title: 'Project turn failed', detail: 'Open Helios to see what happened.' },
    };
    return deps.log.append({ type: 'notify', source: 'agent', by: 'Helios', tone, link: ['chats', id], ...copy[tone] }).catch(() => {});
  };
  async function claimTurn(s:Session,pausedHead?:string) {
    const m=s.queue[0];
    if(closed||s.active||s.checkpointing||s.compacting||s.worktreeSetup==='pending'||s.worktreeSetup==='failed'||!m)return;
    if(!pausedHead && s.queuePaused)return;
    if(pausedHead && (!s.queuePaused||m.id!==pausedHead||!ownPrompt(m)||s.worktreeCleanup||s.organization?.archived))return;
    if(pausedHead)await emit(s,{t:'status',state:'thinking'},m.id);
    s.queue.shift();
    const screenshot=screenshots.get(m.id);
    screenshots.delete(m.id);
    const active:NonNullable<Session['active']>={id:m.id,controller:new AbortController(),denied:[],failed:false};
    active.controller.signal.addEventListener('abort',()=>active.steerRequest?.resolve(false),{once:true});
    s.active=active;
    return {m,active,config:snapshot(s),screenshot,started:!!pausedHead};
  }
  async function pump(s:Session) {
    const claim=await mutate(()=>claimTurn(s));
    if(claim)await runTurn(s,claim);
  }
  const eventsByTurn=(s:Session,messages:readonly Message[])=>{
    const byTurn=new Map(messages.map(message=>[message.id,[] as WireEvent[]]));
    for(const event of s.events)byTurn.get(event.turnId)?.push(event);
    return byTurn;
  };
  // What the model is told of the earlier conversation: a compaction's summary, then the turns after it.
  function conversation(s:Session,{compacted,kept}:Pick<ReturnType<typeof priorTurns>,'compacted'|'kept'>) {
    const eventHistory:WireEvent[]=[], history:HistoryMessage[]=compacted?[{role:'assistant',text:summaryText(compacted.summary),summary:true}]:[];
    const byTurn=eventsByTurn(s,kept);
    for(const prior of kept){
      const own=byTurn.get(prior.id)!;
      // The backend sees completed turns in execution order, with the final prompt and without UI-only edits and titles.
      for(const event of own){
        if(subText(event)||event.t==='queue_edited'||event.t==='queue_moved'||event.t==='queue_state'||event.t==='checkpoint')continue;
        const {title:_,...e}=structuredClone(event) as WireEvent & {title?:string};
        eventHistory.push(e.t==='user'?userEventReferences({...e,v:prior.text}):e);
      }
      // Daniel's talk with an idle subagent reaches the orchestrator only as this note.
      if(prior.sub){history.push({role:'user',text:`Daniel talked to ${prior.sub} directly: ${own.filter(e=>e.t==='text'&&e.sub===prior.sub).map(e=>(e as {v:string}).v).join('').trim()||'(no answer)'}`});continue;}
      history.push({role:'user',text:prior.text});
      let streaming=false;   // a local model's reply is one event per token: one message here, not hundreds
      for(const e of own){
        if(e.t==='text'&&!e.sub){
          if(streaming)history.at(-1)!.text+=e.v;else history.push({role:'assistant',text:e.v});
          streaming=true;
        }else if(e.t==='steer'||e.t==='tool_call'||e.t==='tool_result')streaming=false;
        if(e.t==='steer')history.push({role:'user',text:e.v});
        if(e.t==='tool_call')history.push({role:'assistant',text:'',toolCall:{id:e.id,name:e.name,input:structuredClone(e.input)}});
        if(e.t==='tool_result'){const call=own.find(call=>call.t==='tool_call'&&call.id===e.id);history.push({role:'tool',text:e.summary,toolCallId:e.id,name:call?.t==='tool_call'?call.name:undefined});}
      }
    }
    return {history,eventHistory};
  }
  async function withBackend<T>(config:Readonly<HarnessConfig>,use:(backend:Backend)=>Promise<T>):Promise<T> {
    if(!deps.backendFactory)throw Error('Harness backend unavailable');
    const backend=await deps.backendFactory(config);
    try { return await use(backend); } finally { await closeBackend(backend).catch(()=>{}); }
  }
  // What fills the context now, or with the turn `before` about to run. The last call's breakdown stands until a reset, rewind or
  // compaction changes what comes next; without one, everything is estimated from what the next call would send.
  async function contextNow(s:Session,backend:Backend,before?:Message) {
    const measure=await backend.measure!(), turns=priorTurns(s,before), {autoCompact}=s.config, at=s.measured, tail=before?[before]:[];
    const {model}=measure, limit=contextLimit(model,autoCompact), from=at?turns.prior.findIndex(m=>m.id===at.turnId):-1;
    const next=()=>portableHistory(conversation(s,turns).history,historyBudget(limit.limit,baseTokens(measure.base)+tail.reduce((n,m)=>n+tokensOf(m.text),0)));
    const estimate=()=>tokensOf([...next().lines.map(historyLine),...tail.map(m=>m.text)].join('\n\n'));
    const fresh=at&&from>=0&&at.call.model.kind===model.kind&&!s.events.slice(at.seq).some(e=>e.t==='context_reset'||e.t==='compacted'||e.t==='rewind');
    const report=contextReport({model,autoCompact,skillBodies:measure.skillBodies,...(fresh
      ?{base:at.call.base,messages:at.call.messages,tokens:at.call.tokens,added:at.added+[...turns.prior.slice(from+1),...tail].reduce((n,m)=>n+tokensOf(m.text),0)}
      :{base:measure.base,messages:estimate(),added:0})});
    return {report,turns,due:()=>report.used>=limit.compactAt||next().shortened};
  }
  function compactRefusal(s:Session) {
    if(isExternal(s.config.backend))return `${s.config.backend} keeps its own context, so Helios can't compact it.`;
    if(s.worktreeCleanup)return 'This workspace has been retired for cleanup.';
    if(s.organization?.archived)return 'Unarchive this session before compacting it.';
    if(s.compacting)return 'Helios is already compacting this session.';
    if(s.checkpointing||capturing.has(s.config.id))return 'Wait for the checkpoint to finish before compacting.';
    if(working(s))return s.active?'Wait for the current turn to finish before compacting.':'Send or remove the queued messages before compacting.';
    const {compacted,kept}=priorTurns(s);
    if(!kept.length)return compacted?'Nothing has been said since the last compaction.':'There is no conversation to compact yet.';
  }
  // Writes the summary outside the lock, then saves it if the conversation it covers is still there.
  async function compact(s:Session,job:NonNullable<Session['compacting']>,backend:Backend,auto:boolean,signal:AbortSignal,before?:Message) {
    const stopped=()=>closed||signal.aborted||s.compacting!==job;
    const check=()=>{if(stopped())throw new CompactError('Compaction stopped.');};
    const abort=Promise.withResolvers<never>(), onAbort=()=>abort.reject(new CompactError('Compaction stopped.'));
    abort.promise.catch(()=>{});signal.addEventListener('abort',onAbort,{once:true});
    try {
      await mutate(async()=>live(s,{t:'compacting',state:'started',auto},job.id));
      check();
      if(!backend.measure||!backend.summarize)throw new CompactError('This model can’t compact a conversation.');
      const {report,turns}=await contextNow(s,backend,before), through=turns.prior.at(-1)!.id;
      check();
      const {history}=conversation(s,turns);
      const noteLevel=await deps.vault.sensitivityFor(s.path);
      check();
      const summary=checkedSummary(await Promise.race([backend.summarize(history,{signal,getSensitivity:()=>strictest(noteLevel,s.config.sensitivity)}),abort.promise]));
      const {base}=await backend.measure();
      return await mutate(async()=>{
        check();
        await requireSavedSession(s.config.id);
        const now=priorTurns(s,before);
        if(!now.prior.some(m=>m.id===through)||now.compacted?.seq!==turns.compacted?.seq)throw new CompactError('The conversation changed while it was being summarized. Try again.');
        const after=baseTokens(base)+tokensOf([historyLine({role:'assistant',text:summaryText(summary)}),...(before?[before.text]:[])].join('\n\n'));
        await emit(s,{t:'compacted',summary,through,before:report.used,after,auto},job.id);
        return {before:report.used,after};
      });
    } catch(error) {
      // Provider and file errors can quote the conversation, so only Helios's own sentences go further.
      const message=error instanceof CompactError?error.message:'The summary could not be written. The conversation is unchanged.';
      await mutate(async()=>live(s,{t:'compacting',state:'failed',auto,message},job.id));
      throw new CompactError(message);
    } finally {
      signal.removeEventListener('abort',onAbort);
      if(s.compacting===job)s.compacting=undefined;
    }
  }
  // Before a turn's first call, once the context reaches the compact point (or its history would be cut to fit). A summary may be SUMMARY_CHARS long, so an earlier
  // conversation not at least twice that is left alone: what fills the context is then something a summary can't shrink.
  async function autoCompact(s:Session,m:Message,backend:Backend,signal:AbortSignal) {
    if(!backend.measure||!backend.summarize||s.compacting)return false;
    const {turns,due}=await contextNow(s,backend,m);
    if(signal.aborted||!turns.kept.length||!due())return false;
    const size=conversation(s,turns).history.reduce((n,h)=>n+h.text.length,0);
    if(size<2*SUMMARY_CHARS)return false;
    const job={id:randomUUID(),controller:new AbortController()};
    s.compacting=job;
    await compact(s,job,backend,true,AbortSignal.any([signal,job.controller.signal]),m);
    return true;
  }
  async function checkRevision(config:Readonly<HarnessConfig>,check:ProjectCheck,signal:AbortSignal):Promise<CheckRevision> {
    const scope=projectScope(config.cwd), cwd=await resolveProjectPath('.',scope);
    if((await protectedRoots(scope)).some(root=>inside(cwd,root)))throw Error('The project contains protected Helios data.');
    const git=await worktreeBases(scope);
    const snapshot=git?.hasHead?await captureGitCheckpoint(scope):undefined;
    signal.throwIfAborted();
    const definitions=await Promise.all(check.guardPaths.map(async path=>{
      const file=await projectFiles({kind:'file',path},{...scope,signal});
      if(!('revision' in file)||!file.revision||file.truncated)throw Error('Could not fingerprint a protected check file.');
      return file.revision;
    }));
    return {...(snapshot?{index:checkDigest([snapshot.repository,git?.branch,snapshot.commit,snapshot.staged]),
      source:checkDigest([snapshot.working,snapshot.newFiles])}:{}),...(definitions.length?{definitions:checkDigest(definitions)}:{})};
  }
  async function runProjectCheck(s:Session,check:ProjectCheck,ctx:HarnessContext):Promise<CheckResult> {
    const blocked=(output:string):CheckResult=>({state:'blocked',output:output.slice(0,8000)});
    if(!deps.runProjectCheck)return blocked('The project check runner is unavailable.');
    const approvedRevision=await checkRevision(ctx.session,check,ctx.signal);
    const row=projectCheckRecords(s.records).find(item=>item.id===check.id);
    const baseline=row?.attempts.find(attempt=>attempt.state==='failed');
    if(baseline?.state==='failed'&&baseline.revision?.definitions!==approvedRevision.definitions)
      return blocked('A protected check file changed after the baseline. Restore it before verifying a repair.');
    if(baseline?.state==='failed'&&baseline.revision?.index!==approvedRevision.index)
      return blocked('The branch, HEAD or staged files changed after the baseline. Review the changes before starting a new baseline.');
    const guardedCtx={...ctx,history:[],session:{...ctx.session,dirs:[]},waitPermission:async(call:Parameters<HarnessContext['waitPermission']>[0])=>{
      const answer=await ctx.waitPermission(call);
      if(answer==='deny')return answer;
      const latest=await checkRevision(ctx.session,check,ctx.signal);
      if(checkDigest(latest)!==checkDigest(approvedRevision))throw Error('The checkout changed while waiting for permission. Review it before starting a new baseline.');
      return answer;
    }};
    const result=await deps.runProjectCheck({command:check.command,timeout_s:check.timeoutSeconds},guardedCtx);
    const {exitCode}=result, output=result.output.slice(0,8000);
    if(exitCode===undefined||!Number.isInteger(exitCode)||exitCode<0||exitCode>125||result.ok!==(exitCode===0))
      return blocked(output||'The command did not return a check result.');
    const finishedRevision=await checkRevision(ctx.session,check,ctx.signal);
    if(checkDigest(finishedRevision)!==checkDigest(approvedRevision))return blocked('The checkout changed during the check. Review it before starting a new baseline.');
    if(exitCode===0&&baseline?.state==='failed'&&approvedRevision.source!==undefined&&baseline.revision?.source===approvedRevision.source)
      return blocked('The check passed on the same files as the failure. Review a possible flaky check before starting a new baseline.');
    const evidence={output,revision:approvedRevision};
    return exitCode===0?{...evidence,state:'passed',exitCode}:{...evidence,state:'failed',exitCode};
  }
  async function runTurn(s:Session,{m,active,config,screenshot,started}:NonNullable<Awaited<ReturnType<typeof claimTurn>>>) {
    let checkResult:CheckResult|undefined;
    const current=()=>!closed&&s.active===active&&!active.controller.signal.aborted;
    // A window tool's call and prompt carry the target window's title, so the app never looks it up: an opened window
    // is titled by its task; wait, read and stop name only windows this one opened.
    const titled=(e:any)=>{
      const t=sessions.get(e.input?.session);
      if(e.name==='open_session'&&typeof e.input?.task==='string')return {...e,title:e.input.task.trim().slice(0,100)};
      return t&&(e.name==='ask_session'||['wait_session','read_session','stop_session'].includes(e.name)&&t.config.openedBy===config.id)?{...e,title:t.title}:e;
    };
    // Reasoning is live only.
    const think=(v:string,sub?:string)=>mutate(async()=>{if(current()&&typeof v==='string'&&v)live(s,{t:'thinking',v,...(typeof sub==='string'?{sub}:{})},m.id);});
    const publish=(e:HarnessEvent)=>e.t==='thinking'?think(e.v,e.sub):mutate(async()=>{if(!['text','tool_call','tool_result','permission','approval','status','backend','error','done'].includes(e.t)&&!((e as any).t==='user'&&typeof (e as any).sub==='string'))throw Error('Invalid backend event');if(current()){
      if(e.t==='error')active.failed=true;
      if(e.t==='backend'&&ownPrompt(m))active.steerTarget=e.target;
      await emit(s,titled(e),m.id);
    }});
    // A team session's turns are its runs: team proposals (Task 11) rank teams by how these went.
    // An external harness's turn is logged with its tool and folder.
    const teamRun=async(outcome:Exclude<Outcome,'interrupted'>)=>{if(config.team&&!m.projectCheck)await deps.log.append({type:'team-run',title:'Team turn',team:config.team,kind:taskKind(m.text),outcome}).catch(()=>{});
      if(isExternal(config.backend))await deps.log.append({type:'run',agent:'Helios',title:`${config.backend} turn`,tool:config.backend,detail:config.cwd,outcome:outcome==='success'?'done':'fail',link:['Chat',config.id]}).catch(()=>{});};
    async function finish(outcome: Exclude<Outcome, 'interrupted'>) {
      const completed = await mutate(async () => {
        if (!current()) return false;
        active.steerClosed = true;   // a window reloads on done, before the turn is cleared: it must not offer to steer it
        await emit(s, { t: 'done', outcome, ...(active.denied.length ? { deniedTools: [...active.denied] } : {}) }, m.id);
        if (!config.noninteractive && ownPrompt(m)) await notifyProject(config.id, outcome === 'success' ? 'done' : 'warn');
        return true;
      });
      if (completed) await teamRun(outcome);
    }

    const allowLookup=ownPrompt(m)&&!config.noninteractive&&!isExternal(config.backend);
    const turns=priorTurns(s,m), {reset,prior:priorMessages}=turns;
    let {history,eventHistory}=conversation(s,turns);
    // read_project_history: every own prompt and reply in this section, compacted or not.
    const lookupHistory=allowLookup?projectHistory(s,priorMessages.filter(ownPrompt)):[];
    const readProjectHistory = async () => {
      const noteLevel=await deps.vault.sensitivityFor(s.path);
      if(!current())throw Error('Turn interrupted');
      const sensitivity=strictest(noteLevel,s.config.sensitivity);
      return {messages:lookupHistory,sensitivity};
    };
    const linkedIds = new Set(allowLookup&&!config.openedBy ? m.chatReferences : undefined);
    const readLinkedProjectHistory = (id:string) => mutate(async()=>{
      const unavailable='That linked project chat is unavailable to this turn';
      if(!current()||id===config.id||!linkedIds.has(id))throw Error(unavailable);
      let source: Session, sourceLevel: Sensitivity;
      try {
        source=getSession(await requireSavedSession(id));
        await requireSideParent(source);
        sourceLevel=await deps.vault.sensitivityFor(source.path);
      } catch { throw Error(unavailable); }
      const sensitivity=strictest(sourceLevel,source.config.sensitivity);
      if(!current()||levels.indexOf(sensitivity)>levels.indexOf(s.config.sensitivity))throw Error(unavailable);
      return {messages:linkedProjectHistory(source),sensitivity};
    });
    const imageContext = screenshot ? {images:screenshot.data} : {};
    const ctx:HarnessContext={signal:active.controller.signal,session:config,history:Object.freeze(history.map(value=>Object.freeze(value))),turnId:m.id,previousTurnId:priorMessages.at(-1)?.id,historyRevision:Math.max(s.events.findLast(event=>event.t==='rewind')?.seq??0,reset?.seq??0)||undefined,contextGeneration:reset?.turnId,...imageContext,emit:publish,getSensitivity:()=>s.config.sensitivity,denied:name=>{if(typeof name==='string'&&!active.denied.includes(name))active.denied.push(name);},
      ...(allowLookup ? {readProjectHistory} : {}),
      ...(linkedIds.size ? {readLinkedProjectHistory} : {}),
      // One level: an opened window never opens or asks windows. One hop: a window answering another opens and asks none,
      // and starts no subagent unless its own dispatcher is the one asking.
      runTool:async(name,input)=>{if(!current())throw Error('Turn interrupted');
        if(config.openedBy&&(name==='open_session'||name==='ask_session'))return {ok:false,output:ONE_LEVEL};
        if(m.from&&(name==='ask_session'||name==='open_session'||name==='task'&&m.from.id!==config.openedBy))return {ok:false,output:ONE_HOP};if(!deps.runTool)throw Error('Tools unavailable');
        const result=await deps.runTool(name,input,ctx), output=(result as {output?:unknown}|undefined)?.output;
        if(s.measured?.turnId===m.id&&typeof output==='string')s.measured.added+=tokensOf(output);
        return result;},
      onModelCall:call=>mutate(async()=>{
        if(!current())return;
        s.measured={turnId:m.id,seq:s.events.length,call,added:call.reply};
        const {used,limit,percent}=contextReport({...call,autoCompact:s.config.autoCompact,added:call.reply,skillBodies:0});
        live(s,{t:'context',percent,used,limit},m.id);
      }),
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
        if(s.measured?.turnId===m.id)s.measured.added+=tokensOf(request.text);
        request.resolve(true);
        return request.text;
      }),
      waitPermission:async(call)=>{
        const {answer} = await mutate(async () => {
          if(!current()||active.permission)throw Error('Permission unavailable');
          // Print mode never leaves an unanswered prompt: asking is refusing.
          if(config.noninteractive){ctx.denied(call?.name);return {answer:'deny' as const};}
          if(typeof call?.id!=='string'||s.events.some(e=>e.t==='permission'&&e.id===call.id))throw Error('Permission id reused');
          const {promise:answer,resolve}=Promise.withResolvers<Decision>();
          await emit(s,titled({t:'permission',...call}),m.id);
          active.permission={call:structuredClone(call),config,resolve};
          await emit(s,{t:'status',state:'waiting'},m.id);
          await notifyProject(config.id, 'need');
          return {answer};
        });
        if(!m.projectCheck||!call.once)return answer;
        const expires=setTimeout(()=>void decidePermission(config.id,call.id,'deny').catch(()=>{}),10*60_000);
        expires.unref();
        try{return await answer;}finally{clearTimeout(expires);}
      },
      updateSensitivity:level=>mutate(async()=>{if(!levels.includes(level))throw Error('Invalid sensitivity');if(!current())throw Error('Turn interrupted');if(levels.indexOf(level)>levels.indexOf(s.config.sensitivity)){s.config={...s.config,sensitivity:level};s.records.push({kind:'config',config:s.config,title:s.title});await save(s);}}),
      readNote:async path=>{const level=await deps.vault.sensitivityFor(path);await ctx.updateSensitivity(level);if(config.sensitivity!==level&&levels.indexOf(level)>levels.indexOf(config.sensitivity))throw Error('Sensitivity changed; start a new turn');return deps.vault.read(path);},
    };
    try {
      const noteLevel=await deps.vault.sensitivityFor(s.path);
      if(!current())return;
      await ctx.updateSensitivity(noteLevel);
      if(ctx.session.sensitivity!==s.config.sensitivity)ctx.session=snapshot(s);
      if(!started)await publish({t:'status',state:'thinking'});
      if(screenshot&&(config.backend!==screenshot.backend||ctx.getSensitivity()!=='cloud'))throw Error('The model or privacy level changed. Reattach the images to send them again.');
      if(!current())return;
      const why=await refusal(ctx.session,grants);if(why)throw Error(why);   // a grant can be revoked between turns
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
      if(m.projectCheck){
        const result=await runProjectCheck(s,m.projectCheck,ctx).catch((error:Error):CheckResult=>({state:'blocked',output:error.message.slice(0,8000)}));
        checkResult=result;
        const earlierFailure=projectCheckRecords(s.records).find(item=>item.id===m.projectCheck!.id)?.attempts.some(attempt=>attempt.state==='failed');
        await publish({t:'text',v:result.state==='blocked'?'Project check blocked. See the result in Git changes.':
          result.state==='passed'?(earlierFailure?'The repair passed the same project check that failed in the baseline.':'The project check passed on the baseline.'):
            'The project check failed with exit code '+result.exitCode+'. See the result in Git changes.'});
        if(result.state!=='passed'&&!active.denied.length)active.failed=true;
      } else if(m.sub){if(!deps.subs)throw Error(GONE);await deps.subs.followUp(ctx,m.sub,m.text);}
      else {
        const uploads=ownPrompt(m) ? await uploadsFor(config,m.text) : [];
        let prompt=m.text;
        if(uploads.length){
          ctx.prepareProjectUploads=async scratch=>{
            if(!current())throw Error('Turn interrupted');
            await mkdir(scratch,{mode:0o700});
            for(const upload of uploads){
              if(!current())throw Error('Turn interrupted');
              const {stream}=await attachments.read(config.id,upload.id);
              await pipeline(stream,createWriteStream(join(scratch,upload.filename),{flags:'wx',mode:0o400}),{signal:ctx.signal});
            }
          };
          prompt+='\n\nSelected uploads are available to the permission-checked bash tool during this turn. Use the temporary copies under $HELIOS_UPLOADS. Do not execute these files.\n'+uploads.map(item=>JSON.stringify({name:item.name,file:'$HELIOS_UPLOADS/'+item.filename})).join('\n');
        }
        const backend=await (deps.backendFactory?.(ctx.session)??Promise.reject(Error('Harness backend unavailable')));active.backend=backend;
        if(!current()){await closeBackend(backend);return;}
        // A failed summary never stops the turn: its history is shortened to fit instead.
        if(await autoCompact(s,m,backend,active.controller.signal).catch(()=>false)){
          ({history,eventHistory}=conversation(s,priorTurns(s,m)));
          ctx.history=Object.freeze(history.map(value=>Object.freeze(value)));
        }
        if(!current())return;
        for await(const event of backend.turn(eventHistory,prompt,ctx)){
          if(!current())break;
          if((event as any).t==='user')throw Error('Backend cannot emit user events');
          if(event.t==='permission'){await ctx.waitPermission(event);continue;}
          if(event.t==='done'||event.t==='status'&&event.state==='idle')continue;
          await publish(event);
        }
      }
      await finish(active.failed ? 'error' : active.denied.length ? 'permission_denied' : 'success');
    } catch(e){
      if (current()) {
        await publish({ t: 'error', message: (e as Error).message });
        await finish('error');
      }
    }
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
        if(checkResult)await emit(s,{t:'project_check',result:checkResult},m.id);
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
  function trackTurn(task:Promise<void>) {tasks.add(task);void task.then(()=>tasks.delete(task),()=>tasks.delete(task));}
  function start(s:Session) {trackTurn(pump(s));}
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
    if(deps.subs?.roles(s.config.id,s.events.findLast(e=>e.t==='context_reset')?.turnId).length)throw Error('Use Edit in new session to continue separately from this chat’s subagents');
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
  for(const note of await deps.vault.list('Chats',path=>console.error('helios: skipped unreadable chat',path))) {
    if(note.fm.type!=='harness'||!/^chat-[0-9a-f-]{36}$/.test(note.fm.id))continue;
    const records:RecordLine[]=[];const raw=await readFile(await deps.vault.resolve(`System/Harness/${note.fm.id}.jsonl`),'utf8').catch((e)=>{if(e.code==='ENOENT')return '';throw e;});
    const recoveredIds=new Set<string>(), recoveredReferences=new Map<string,string[]>();
    let nextSeq=1;let subs:unknown[]=[];let organization:SessionOrganization|undefined;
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
        if(pullRequests&&c.id===note.fm.id&&typeof r.title==='string'&&typeof c.cwd==='string'&&isAbsolute(c.cwd)&&Array.isArray(c.dirs)&&c.dirs.every((d:unknown)=>typeof d==='string'&&isAbsolute(d))&&choices.includes(c.backend)&&VALID_MODES.includes(c.mode)&&levels.includes(c.sensitivity)&&(c.effort===undefined||efforts.includes(c.effort))&&[c.fast,c.ultra,c.thinking].every(b=>b===undefined||typeof b==='boolean')&&(c.team===undefined||(typeof c.team==='string'&&/^[a-z0-9][a-z0-9-]{0,40}$/.test(c.team)))&&(c.noninteractive===undefined||typeof c.noninteractive==='boolean')&&(c.autoCompact===undefined||AUTO_COMPACT_OPTIONS.includes(c.autoCompact))&&(c.openedBy===undefined||typeof c.openedBy==='string'&&/^chat-[0-9a-f-]{36}$/.test(c.openedBy))&&(c.sideOf===undefined||typeof c.sideOf==='string'&&/^chat-[0-9a-f-]{36}$/.test(c.sideOf))&&(c.forkedFrom===undefined||validForkSource(c.forkedFrom))&&(c.autoCheckpoint===undefined||c.autoCheckpoint===true)){
          records.push({...r,config:{...c,...(pullRequests.length?{pullRequests}:{}),...(issues.length?{githubIssues:issues}:{})}});
        }
      }else if(r.kind==='message'){
        const m=r.message;
        if(m&&typeof m==='object'&&typeof m.id==='string'&&/^[0-9a-f-]{36}$/.test(m.id)&&!recoveredIds.has(m.id)&&typeof m.text==='string'&&m.text.trim()&&m.text.length<=200_000&&(m.localOnly===undefined||m.localOnly===true)&&typeof m.at==='string'&&Number.isFinite(Date.parse(m.at))&&(m.from===undefined||typeof m.from?.id==='string'&&typeof m.from?.title==='string')&&(m.sub===undefined||typeof m.sub==='string')){
          const {chatReferences,projectCheck,...message}=m;
          if(projectCheck!==undefined&&!validProjectCheck(projectCheck))continue;
          if(ownPrompt(m)&&validProjectReferences(chatReferences,m.text))recoveredReferences.set(m.id,chatReferences);
          const refs=recoveredReferences.get(m.id);
          records.push({kind:'message',message:{...message,...(projectCheck?{projectCheck}:{}),...(refs?{chatReferences:refs}:{})}});
          recoveredIds.add(m.id);
        }
      }else if(r.kind==='event'&&validRecoveredEvent(r.event,nextSeq,recoveredIds)){
        const event:WireEvent=r.event;
        const refs=event.t==='user'?recoveredReferences.get(event.turnId):undefined;
        const visible=event.t==='user'?userEventReferences(event,validProjectReferences(refs,event.v)?refs:undefined):event;
        records.push({kind:'event',event:visible});nextSeq++;
      }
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
    const started=new Set(events.filter(e=>e.t==='status'||e.t==='done').map(e=>e.turnId));
    const imageTurns=new Set(events.filter(e=>e.t==='user'&&e.screenshot).map(e=>e.turnId));
    const unfinished=s.messages.filter(m=>!finished.has(m.id));
    for(const m of unfinished){
      if(s.worktreeSetup==='pending'||s.worktreeSetup==='failed'){s.queue.push(m);continue;}
      if(ownPrompt(m)&&!started.has(m.id)&&!imageTurns.has(m.id)) { s.queue.push(m); continue; }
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
    if(s.queue.length) {
      const state=events.findLast(e=>e.t==='queue_state'||e.t==='queue_cancelled'&&e.queuePaused===false||e.t==='user'&&e.queueResumed);
      if(state?.t==='queue_state'&&state.paused) s.queuePaused=true;
      else if(s.worktreeSetup!=='pending'&&s.worktreeSetup!=='failed')await setQueuePaused(s,true,s.queue[0].id);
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
  const githubSide=githubMethods(deps,{isClosed:()=>closed,getSession,inheritConfig,mutate,now,projectOrganization,projectScope,requireSavedSession,save,saveGithubSession,sessions,settleIdleChats,submissions,summary,logApproval,logAction});
  const {watchTimer}=githubSide;
  const hostedResolutions=new Set<string>();
  async function hostedReviewScope(id:string,provider:'gitlab'|'bitbucket',link:string){
    const gitlab=provider==='gitlab';
    const target=gitlab?gitlabMergeTarget(link):bitbucketPullTarget(link);
    const review=gitlab?deps.gitlabReview:deps.bitbucketReview;
    if(!target)throw Error('Enter a valid source-control review link');
    if(!review)throw Error('Source-control review is unavailable');
    const source=getSession(await requireSavedSession(id)), cwd=source.config.cwd;
    const visible=await hostedReviewCheckout(projectScope(cwd),(gitlab?'gitlab.com/':'bitbucket.org/')+target.repository);
    return {target,review,visible,cwd};
  }
  async function prepareHostedComment(id:string,request:unknown){
    const input=request as {provider:'gitlab'|'bitbucket';link:string;revision:string;body:string;reply?:{thread:string|number;page:number};
      inline?:{path:string;side:'left'|'right';line:number;page:number}}|undefined;
    if(!input||Object.keys(input).some(key=>!['provider','link','revision','body','reply','inline'].includes(key))||!['gitlab','bitbucket'].includes(input.provider)
      ||typeof input.link!=='string'||input.link.length>2048||typeof input.revision!=='string')throw Error('Invalid discussion comment');
    const gitlab=input.provider==='gitlab', provider=gitlab?'GitLab':'Bitbucket';
    const body=validateHostedComment(input.body,gitlab);
    const {target,review,visible,cwd}=await hostedReviewScope(id,input.provider,input.link);
    const {reply,inline}=input;
    if(reply!==undefined&&(!reply||Object.keys(reply).length!==2||!Number.isInteger(reply.page)||reply.page<1||reply.page>150||
      (gitlab?typeof reply.thread!=='string'||!/^[a-f0-9]{40}$/.test(reply.thread):!Number.isSafeInteger(reply.thread)||Number(reply.thread)<1))){
      throw Error('Invalid discussion thread');
    }
    if(inline!==undefined&&(!inline||reply||Object.keys(inline).length!==4||typeof inline.path!=='string'||!inline.path
      ||inline.path.length>4096||!['left','right'].includes(inline.side)||!Number.isSafeInteger(inline.line)||inline.line<1
      ||!Number.isInteger(inline.page)||inline.page<1||inline.page>150))throw Error('Invalid inline comment location');
    const part=reply?{revision:input.revision,page:reply.page,section:'discussion' as const}
      :inline?{revision:input.revision,page:inline.page}:undefined;
    const view=await review(target,visible,part);
    const {meta}=view;
    if(!meta.revision||meta.revision!==input.revision)throw Error('The review changed. Refresh before posting.');
    const note=reply?view.discussions?.find(thread=>thread.replyTo===reply.thread)?.notes[0]:undefined;
    if(reply&&!note)throw Error('This discussion is unavailable. Refresh the review.');
    const file=inline&&view.files?.find(file=>file.path===inline.path);
    const anchor=inline&&file?.anchors.find(anchor=>anchor.side===inline.side&&anchor.line===inline.line);
    if(inline&&(!file||!anchor||!gitlab&&file.previous))throw Error('This changed line is unavailable. Refresh the review.');
    const location=inline&&file&&{path:file.path,previous:file.previous,side:inline.side,line:inline.line,revision:meta.revision};
    const send=await review.prepareComment(target,body,reply?.thread,location);
    const preview={provider:input.provider,link:target.link,revision:meta.revision,body,...(reply?{reply}: {}),...(inline?{inline}:{})};
    const replyContext=note&&[note.author,note.location,note.body.slice(0,280)].filter(Boolean).join('\n');
    const inlineContext=location&&anchor&&file&&[(location.side==='left'?location.previous??location.path:location.path)+':'+location.line,
      file.patch.split('\n')[anchor.row].slice(0,280)].join('\n');
    return {cwd,send,preview,replyContext,inlineContext,location,provider,
      key:reviewHash(['hosted-comment',target.link,meta.revision,body,...(reply?[reply.thread]:location?[location]:[])])};
  }
  async function prepareHostedResolution(id:string,request:unknown,approved=false){
    const input=request as {provider:'gitlab'|'bitbucket';link:string;revision:string;thread:string|number;page:number;resolved:boolean;fingerprint?:string}|undefined;
    if(!input||Object.keys(input).some(key=>!['provider','link','revision','thread','page','resolved',...(approved?['fingerprint']:[])].includes(key))
      ||!['gitlab','bitbucket'].includes(input.provider)||typeof input.link!=='string'||input.link.length>2048||typeof input.revision!=='string'
      ||typeof input.resolved!=='boolean'||!Number.isInteger(input.page)||input.page<1||input.page>150
      ||(input.provider==='gitlab'?typeof input.thread!=='string'||!/^[a-f0-9]{40}$/.test(input.thread)
        :!Number.isSafeInteger(input.thread)||Number(input.thread)<1))throw Error('Invalid discussion update');
    const {target,review,visible,cwd}=await hostedReviewScope(id,input.provider,input.link);
    const view=await review(target,visible,{revision:input.revision,page:input.page,section:'discussion'});
    const thread=view.discussions?.find(thread=>thread.replyTo===input.thread);
    if(!thread?.notes[0]||typeof thread.resolved!=='boolean')throw Error('This discussion is unavailable. Refresh the review.');
    const note=thread.notes[0], fingerprint=reviewHash([cwd,target.link,input.thread,input.revision,thread.resolved,note]);
    if(thread.resolved===input.resolved||approved&&input.fingerprint!==fingerprint)throw Error('The discussion changed. Refresh the review.');
    const preview={provider:input.provider,link:target.link,revision:input.revision,thread:input.thread,page:input.page,resolved:input.resolved,fingerprint};
    return {target,review,preview,context:[note.author,note.location,note.body.slice(0,280)].filter(Boolean).join('\n'),
      key:reviewHash([target.link,input.thread])};
  }
  return {
    ...githubSide.methods,
    hostedReviewRepositories:async(id:string,provider:'gitlab'|'bitbucket')=>{
      const source=getSession(await requireSavedSession(id));
      const gitlab=provider==='gitlab';
      const repositories=await hostedReviewRepositories(projectScope(source.config.cwd),gitlab?'gitlab.com':'bitbucket.org');
      return {repositories:repositories.filter(repository=>{
        const target=gitlab?gitlabMergeTarget('https://gitlab.com/'+repository+'/-/merge_requests/1')
          :bitbucketPullTarget('https://bitbucket.org/'+repository+'/pull-requests/1');
        return target?.repository===repository;
      })};
    },
    listHostedReviews:async(id:string,provider:'gitlab'|'bitbucket',repository:string,query:ReviewListQuery)=>{
      const gitlab=provider==='gitlab', review=gitlab?deps.gitlabReview:deps.bitbucketReview;
      if(!review)throw Error('Source-control review is unavailable');
      const source=getSession(await requireSavedSession(id));
      await hostedReviewCheckout(projectScope(source.config.cwd),(gitlab?'gitlab.com/':'bitbucket.org/')+repository);
      return review.list(repository,query);
    },
    hostedPullReview:async(id:string,provider:'gitlab'|'bitbucket',link:string,part?:HostedReviewPart)=>{
      const {target,review,visible}=await hostedReviewScope(id,provider,link);
      return review(target,visible,part);
    },
    previewHostedComment:async(id:string,input:unknown)=>{
      const {preview,replyContext,inlineContext}=await prepareHostedComment(id,input);
      return {...preview,...(replyContext?{replyContext}:{}),...(inlineContext?{inlineContext}:{})};
    },
    previewHostedResolution:async(id:string,input:unknown)=>{
      const {preview,context}=await prepareHostedResolution(id,input);
      return {...preview,context};
    },
    submitHostedResolution:async(id:string,input:unknown,by:'desktop'|'passkey')=>{
      const {preview,key}=await prepareHostedResolution(id,input,true);
      if(hostedResolutions.has(key))throw Error('The discussion is already being updated.');
      hostedResolutions.add(key);
      const title=(preview.resolved?'Resolve':'Reopen')+' '+(preview.provider==='gitlab'?'GitLab':'Bitbucket')+' discussion';
      try {
        await logApproval('publish',by,title,key);
        const {target,review}=await prepareHostedResolution(id,input,true);
        await review.resolveDiscussion(target,preview.thread,preview.resolved);
        await logAction('publish','done',title,key);
        return {resolved:preview.resolved};
      } catch(error){
        await logAction('publish','fail',title,key);
        throw error;
      } finally {hostedResolutions.delete(key);}
    },
    submitHostedComment:async(id:string,input:unknown,by:'desktop'|'passkey')=>{
      const {cwd,send,preview,location,provider,key}=await prepareHostedComment(id,input);
      const prior=await mutate(async()=>{
        const latest=await hostedReviewScope(id,preview.provider,preview.link);
        if(latest.cwd!==cwd)throw Error('The project folder changed. Open the review again.');
        if(location&&(!await latest.visible(location.path)||location.previous&&!await latest.visible(location.previous))){
          throw Error('This changed line is unavailable. Refresh the review.');
        }
        await logApproval('publish',by,'Approved '+provider+' discussion comment',key);
        return submissions.reserve(key,'This comment may have been sent. Check '+provider+' before trying again.');
      });
      if(prior!==null)return {id:prior};
      try{
        const comment=await send();
        await submissions.posted(key,comment).catch(()=>{});
        await logAction('publish','done','Posted '+provider+' discussion comment',key);
        return {id:comment};
      }catch(error){
        if(error instanceof HostedCommentRejected)await submissions.rejected(key).catch(()=>{});
        await logAction('publish','fail',provider+' discussion comment failed',key);
        throw error;
      }
    },
    projectOrganization, organizeProject, compareModels,
    projectAttachments: async (id:string) => attachments.list(await requireSavedSession(id)),
    uploadProjectAttachment: async (id:string,name:string,source:AsyncIterable<Uint8Array>,requestId?:string) => {
      const session=getSession(await requireSavedSession(id));
      if(session.organization?.archived)throw Error('Unarchive this project chat before uploading a file');
      if(new RegExp(credentialPattern).test('/'+name)||new RegExp(permissionPattern).test('/'+name))throw Error('This file name is protected');
      return attachments.save(id,name,source,requestId);
    },
    readProjectAttachment: async (id:string,key:string) => attachments.read(await requireSavedSession(id),key),
    removeProjectAttachment: async (id:string,key:string) => attachments.remove(await requireSavedSession(id),key),
    localCheckouts: () => listLocalCheckouts(deps.checkoutsRoot, [deps.vault.root, deps.dataDir]),
    discoverProjectRepositories: (folder:unknown) => discoverProjectRepositories(folder, [deps.vault.root, deps.dataDir]),
    browseFolders: (path?:unknown,query?:unknown) => browseFolders(deps.homeDir ?? homedir(), [deps.vault.root, deps.dataDir], path, query, folderIndex),
    worktreeBases: async (folder:unknown) => {
      if (closed || !validProjectFolder(folder)) throw Error('Invalid project folder');
      const cwd=await realpath(folder).catch(()=>{throw Error('The project folder is unavailable');});
      return worktreeBases(projectScope(cwd));
    },
    gitGraph: async (folder:unknown, limit?:number) => {
      if (closed || !validProjectFolder(folder)) throw Error('Invalid project folder');
      const cwd=await realpath(folder).catch(()=>{throw Error('The project folder is unavailable');});
      return gitReview(projectScope(cwd), { graph: true, limit });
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
          await logApproval('local.write',by,'Approved in-place checkpoint restore',revision);
          recovery=await persistCheckpoint(source,turn,('Before restoring '+saved.label).slice(0,100),snapshot);
        });
      }catch(error){
        if(!recovery)throw error;
        await logAction('local.write','fail','Checkpoint restore did not finish',revision);
        throw Error('Restore did not finish. A recovery checkpoint named “'+recovery.label+'” was saved. '+(error as Error).message);
      }
      await logAction('local.write','done','Restored a project checkpoint in place',revision);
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
      if(!deps.repositoryClone)throw Error('Repository cloning is unavailable');
      return {...(await planRepositoryClone(projectScope(parent),repository,parent)).preview,cancellable:true};
    },
    cancelClone:(requestId:string)=>{
      const clone=activeClones.get(requestId);
      if(!clone?.cancellable)return {requested:false};
      clone.controller.abort();
      return {requested:true};
    },
    submitClone:async(repository:string,parent:string,revision:string,by:'desktop'|'passkey',requestId?:string)=>{
      if(!deps.repositoryClone)throw Error('Repository cloning is unavailable');
      if(requestId&&activeClones.has(requestId))throw Error('This clone request is already running');
      const active={controller:new AbortController(),cancellable:true};
      if(requestId)activeClones.set(requestId,active);
      const {signal}=active.controller;
      let destination:string|undefined;
      try {
        const plan=await planRepositoryClone(projectScope(parent),repository,parent);
        signal.throwIfAborted();
        const {path}=plan.preview;
        if(revision!==plan.preview.revision)throw Error('The clone destination changed. Review it again.');
        if(cloning.has(path))throw Error('This repository is already being cloned here');
        cloning.add(path);
        destination=path;
        await logApproval('local.write',by,'Approved cloning a repository',path);
        const result=await downloadRepositoryClone(plan,deps.repositoryClone,signal,()=>{active.cancellable=false;});
        await logAction('local.write','done','Cloned a repository',path);
        return result;
      } catch(error){
        if(signal.aborted)return {cancelled:true};
        throw error;
      } finally {
        if(destination)cloning.delete(destination);
        if(requestId)activeClones.delete(requestId);
      }
    },
    projectFiles:async(id:string,query:ProjectFileQuery,signal:AbortSignal,repository?:string,worktree?:string)=>{
      const source=getSession(await requireSavedSession(id));
      return projectFiles(query,{...await fileReadScope(source,repository,worktree),signal});
    },
    previewProjectFile:async<T>(id:string,path:string,signal:AbortSignal,repository:string|undefined,consume:(file:string,size:number)=>Promise<T>,worktree?:string)=>{
      const source=getSession(await requireSavedSession(id));
      return previewProjectFile(path,{...await fileReadScope(source,repository,worktree),signal},consume);
    },
    previewProjectFileSave:async(id:string,input:ProjectFileSave,signal:AbortSignal,repository?:string)=>{
      const {scope,path,confirmation}=await projectFileEdit(id,input,repository);
      await saveProjectFile(input,{...scope,signal},true);
      return {path,confirmation};
    },
    submitProjectFileSave:(id:string,input:ProjectFileSave,confirmation:string,by:'desktop'|'passkey',repository?:string)=>mutate(async()=>{
      const {scope,confirmation:expected}=await projectFileEdit(id,input,repository);
      if(confirmation!==expected)throw Error('The proposed edit changed. Review it before saving.');
      const result=await saveProjectFile(input,{...scope,signal:new AbortController().signal,beforeIO:async()=>{
        requireIdleCheckout(scope.cwd,'saving a project file');
        await logApproval('local.write',by,'Approved saving a project file',confirmation);
      }},false);
      await logAction('local.write','done','Saved a project file',confirmation);
      return {ok:true,revision:result.revision};
    }),
    gitChanges:async(id:string,query?:GitQuery,repository?:string)=>{
      const source=repository===undefined?getSession(id):getSession(await requireSavedSession(id));
      const scope=await repositoryScope(source,repository);
      if(repository!==undefined&&query&&'worktrees' in query)throw Error('Worktree review requires the primary repository');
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
        await logApproval('local.write',by,'Approved initializing a Git repository',plan.path);
      });
      await logAction('local.write','done','Initialized a Git repository',result.path);
      return result;
    }),
    updateIndex:(id:string,path:string,action:GitIndexAction,hunk?:GitIndexHunk)=>mutate(async()=>{
      const source=getSession(await requireSavedSession(id));
      return updateGitIndex(projectScope(source.config.cwd),path,action,hunk);
    }),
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
          await logApproval('local.write',by,create?'Approved creating a Git branch':'Approved switching Git branches',detail);
          approved=true;
        });
        await logAction('local.write','done',create?'Created and switched Git branches':'Switched Git branches',detail);
        return result;
      }catch(error){
        if(approved)await logAction('local.write','fail',create?'Git branch creation failed':'Git branch switch failed',detail);
        throw error;
      }
    }),
    draftCommitMessage:async(id:string,signal=AbortSignal.timeout(30_000))=>{
      if(!deps.writeGitDraft)throw Error('Local commit drafting is unavailable');
      if(draftingCommit)throw Error('A commit message is already being drafted');
      draftingCommit=true;
      try {
        const source=getSession(await requireSavedSession(id)), cwd=source.config.cwd;
        const scope=projectScope(cwd);
        const {revision,patch}=await stagedGitCommit(scope,null);
        signal.throwIfAborted();
        const sensitivity=strictest(source.config.sensitivity,await deps.vault.sensitivityFor(source.path));
        const message=(await deps.writeGitDraft('commit',patch,signal,sensitivity)).trim();
        signal.throwIfAborted();
        if(!message || message.length>4000 || message.includes('\0'))throw Error('The local model did not return a usable commit message');
        if(getSession(await requireSavedSession(id)).config.cwd!==cwd || revision!==(await stagedGitCommit(projectScope(cwd),null)).revision) {
          throw Error('Staged changes moved while drafting. Try again.');
        }
        return {message};
      } finally { draftingCommit=false; }
    },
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
          await logApproval('local.write',by,'Approved a local Git commit',detail);
          approved=true;
        }});
        await logAction('local.write','done','Created a local Git commit',detail);
        return result;
      }catch(error){
        if(approved)await logAction('local.write','fail','Local Git commit failed',detail);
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
      await logApproval('delete',by,'Approved archiving the chat and removing its Git worktrees',detail);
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
        await logAction('delete','done','Removed a coordinated Git workspace',detail);
        return {ok:true,...result};
      } catch(error){
        await logAction('delete','fail','Coordinated workspace cleanup did not finish',detail);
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
      await logApproval('delete',by,'Approved Git worktree removal',detail);
      try { await task.remove(revision); }
      catch(error){
        await logAction('delete','fail','Git worktree removal failed',detail);
        throw error;
      }
      await logAction('delete','done','Removed a Git worktree',detail);
      return {path:task.path};
    }),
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
        const {latest,turns:sections}=conversationSections(source.events);
        const last=completedTurns(source).findLast(turn=>sections.get(turn.id)===latest);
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
      await logApproval('local.write',by,'Approved worktree restore and conversation rewind',revision);
      try {
        if(plan.paths.length)await plan.restore(plan.revision,async snapshot=>{
          requireIdleCheckouts(s);
          await requireUnsharedWorktree(s);
          recovery=await persistCheckpoint(s,turnId,('Before rewinding '+saved.label.replace(/^Before /,'')).slice(0,100),snapshot);
        });
        const draft=await applyRewind(s,turnId,at);
        await logAction('local.write','done','Restored a worktree and rewound its conversation',revision);
        return {...draft,...(recovery?{recovery}:{})};
      }catch(error){
        if(!recovery)throw error;
        await logAction('local.write','fail','Worktree rewind did not finish',revision);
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
      const original=source.events.slice(0,revision-1);
      const resets=original.filter(event=>event.t==='context_reset');
      const {turns:sections}=conversationSections(original);
      let resetIndex=0;
      const eventsByTurn=new Map(copy.messages.map(message=>[message.id,[] as WireEvent[]]));
      for(const event of original){
        if(event.t!=='rewind'&&event.t!=='queue_moved'&&event.t!=='queue_edited')eventsByTurn.get(event.turnId)?.push(event);
      }
      const compactions=original.filter(event=>event.t==='compacted');
      const copyEvent=(event:WireEvent)=>{
        const wire={...event,seq:copy.events.length+1};
        copy.events.push(wire);
        copy.records.push({kind:'event',event:wire});
      };
      for(const message of copy.messages){
        const section=sections.get(message.id)?.seq??0;
        while(resetIndex<resets.length&&resets[resetIndex].seq<=section)copyEvent(resets[resetIndex++]);
        copy.records.push({kind:'message',message});
        for(const event of eventsByTurn.get(message.id)!){
          const wire={...event};
          if(wire.t==='user'&&!wire.sub)copyEvent(userEventReferences({...wire,v:message.text},message.chatReferences));
          else {
            if(wire.t==='steer')delete wire.queuedTurnId;
            copyEvent(wire);
          }
        }
        for(const event of compactions)if(event.through===message.id)copyEvent(event);
      }
      while(resetIndex<resets.length)copyEvent(resets[resetIndex++]);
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
    activity:()=>[...sessions.values()].map(s=>({
      id:s.config.id,title:s.title,cwd:s.config.cwd,updatedAt:s.updatedAt,
      changes:s.events.flatMap(e=>e.t==='tool_result'&&e.ok&&e.changes
        ? e.changes.map(change=>({path:change.path,at:e.at??s.updatedAt})) : []),
    })),
    list:()=>[...sessions.values()].map(summary),teams:async()=>deps.teams?await deps.teams.list():[],
    // A proposal is saved as the team "proposal": Daniel can change its members' models, then use it like any team.
    propose:async(task:string,cwd:string)=>{if(!deps.propose||!deps.teams)throw Error('Teams unavailable');if(typeof task!=='string'||!task.trim()||task.length>20_000)throw Error('Describe the task');const p=await deps.propose(task,cwd);const team=await deps.teams.save({...p.team,name:'proposal'},`Proposed for: ${task.slice(0,500)}\n\nWhy:\n${p.why.map(w=>`- ${w}`).join('\n')}\n`);return {team,why:p.why};},
    setTeamModel:async(name:string,who:string,model:string)=>{if(!deps.teams)throw Error('Teams unavailable');return deps.teams.setModel(name,who,model);},get:(id:string)=>summary(getSession(id)),
    update:(id:string,patch:Partial<Pick<HarnessConfig,'backend'|'mode'|'dirs'|'effort'|'fast'|'ultra'|'thinking'|'team'> & {model:string|null;autoCompact:number|null}>)=>mutate(async()=>{const s=getSession(id);
      if(s.worktreeGroup&&patch&&Object.hasOwn(patch,'dirs'))throw Error('The folders in a coordinated worktree cannot be changed');
      // A model or effort switch is safe mid-turn (the running turn keeps its frozen config); mode and folders change authority, so they wait.
      const onlyBackend=patch&&typeof patch==='object'&&!Array.isArray(patch)&&Object.keys(patch).length>=1&&Object.keys(patch).every(k=>k==='backend'||k==='model'||k==='effort'||k==='team'||k==='fast'||k==='ultra'||k==='thinking'||k==='autoCompact');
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
    resetContext:(id:string)=>mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const s=getSession(await requireSavedSession(id));
      await requireSideParent(s);
      if(s.worktreeCleanup)throw Error('This workspace has been retired for cleanup');
      if(s.organization?.archived)throw Error('Unarchive this session before starting a new agent session');
      const {latest,turns}=conversationSections(s.events);
      if(latest&&!s.messages.some(message=>turns.get(message.id)===latest))return {ok:true};
      await emit(s,{t:'context_reset'},randomUUID());
      return {ok:true};
    }),
    context:async(id:string):Promise<ContextReport>=>{
      const s=getSession(id), why=compactRefusal(s);
      if(isExternal(s.config.backend))return managedReport(s.config.backend,why!);
      try { return await withBackend(snapshot(s),async backend=>({...(await contextNow(s,backend)).report,compacting:!!s.compacting,canCompact:!why,...(why?{why}:{})})); }
      catch { throw Error('Helios could not measure this context. Check the window’s model and team.'); }
    },
    compact:async(id:string)=>{
      const {s,job}=await mutate(async()=>{
        if(closed)throw Error('Harness closed');
        const s=getSession(await requireSavedSession(id)), why=compactRefusal(s);
        if(why)throw Error(why);
        const job={id:randomUUID(),controller:new AbortController()};
        s.compacting=job;
        return {s,job};
      });
      const run=withBackend(snapshot(s),backend=>compact(s,job,backend,false,job.controller.signal))
        .catch(error=>{throw error instanceof CompactError?error:new CompactError('The summary could not be written. The conversation is unchanged.');})
        .finally(()=>{if(s.compacting===job)s.compacting=undefined;start(s);});
      trackTurn(run.then(()=>{},()=>{}));
      return {ok:true as const,...await run};
    },
    projectChecks:(id:string)=>mutate(async()=>structuredClone(projectCheckRecords(getSession(await requireSavedSession(id)).records))),
    startProjectCheck:async(id:string,input:unknown)=>{
      const result=await mutate(async()=>{
        const s=getSession(await requireSavedSession(id));
        await requireSideParent(s);
        const {config}=s;
        if(!deps.runProjectCheck||config.mode==='plan'||config.noninteractive||config.openedBy||isExternal(config.backend))
          throw Error('Open an interactive Helios project session with execution enabled to run checks.');
        if(s.worktreeCleanup||s.organization?.archived||s.worktreeSetup==='pending'||s.worktreeSetup==='failed'||s.compacting)
          throw Error('The project session is unavailable for checks.');
        requireIdleCheckout(config.cwd,'starting a project check');
        const check=nextProjectCheck(input,projectCheckRecords(s.records));
        const turnId=randomUUID(), text=Object.hasOwn(input as object,'checkId')?'Verify a project repair':'Run a project baseline check';
        const m:Message={id:turnId,text,at:new Date(now()).toISOString(),projectCheck:check};
        await enqueue(s,m,{t:'user',v:text,projectCheck:true,...(s.queuePaused?{queueResumed:true as const}:{})});
        return {turnId,checkId:check.id};
      });
      start(getSession(id));
      return result;
    },
    send:async(id:string,text:string,image?:unknown,localOnly=false,chatReferences?:unknown,mission?:{turnId:string;updatedAt:string;backend:string}):Promise<{turnId:string}>=>{
      const turnId=await mutate(async()=>{
        if(closed||!validPrompt(text)||typeof localOnly!=='boolean')throw Error('Invalid harness message');
        const s=getSession(id), backend=s.config.backend;
        if(mission){
          if(s.updatedAt!==mission.updatedAt||backend!==mission.backend||working(s)||s.queuePaused||s.queue.length||
             s.config.openedBy||s.organization?.archived||s.worktreeCleanup||s.compacting||
             s.messages.some(m=>m.id===mission.turnId))throw Error('Project changed. Review the session again.');
        }
        if(chatReferences!==undefined&&(!validProjectReferences(chatReferences,text)||chatReferences.includes(id)))throw Error('Invalid project chat references');
        if(chatReferences&&(s.config.noninteractive||s.config.openedBy||isExternal(backend)))throw Error('Project chat references require an interactive Helios model');
        await uploadsFor(s.config,text);
        if(s.worktreeCleanup)throw Error('This workspace has been retired for cleanup');
        if(localOnly&&!LOCAL_MODELS.includes(backend))throw Error('Choose a local model to send local-only content');
        await requireSideParent(s);
        const images = typeof image==='string' ? [image] : image;
        if(images!==undefined){
          if(!validScreenshots(images))throw Error(`Attach up to ${MAX_SCREENSHOTS} JPEG images, each no larger than 576 KB`);
          if(s.worktreeSetup==='pending'||s.worktreeSetup==='failed')throw Error('Wait for worktree setup before sending an image');
          if(s.config.sensitivity!=='cloud'||!['Claude','Codex'].includes(backend)||await deps.vault.sensitivityFor(s.path)!=='cloud')throw Error('Choose Claude or Codex in a cloud-level project chat to send an image');
          if(working(s))throw Error('Wait for the current turn to finish before sending an image');
        }
        const m:Message={id:mission?.turnId??randomUUID(),text,at:new Date().toISOString(),...(localOnly?{localOnly:true}:{}),...(chatReferences?{chatReferences:[...chatReferences]}:{})};
        await enqueue(s,m,{t:'user',v:text,...(s.queuePaused?{queueResumed:true as const}:{}),...(images?{screenshot:true as const,...(images.length>1?{imageCount:images.length}:{})}:{})});
        if(images)screenshots.set(m.id,{data:[...images],backend});
        return m.id;
      });
      start(getSession(id));return {turnId};
    },
    steer:async(id:string,turnId:string,text:unknown,localOnly:boolean)=>{
      if(!validPrompt(text)||typeof localOnly!=='boolean')throw Error('Invalid steering message');
      if(projectUploadIds(text).length)throw Error('Send project uploads as a new message');
      return requestSteering(id,turnId,()=>({text,localOnly}));
    },
    steerQueued:(id:string,turnId:string,queuedTurnId:string)=>requestSteering(id,turnId,s=>{
      const queued=s.queue.find(item=>item.id===queuedTurnId&&ownPrompt(item));
      const {turns:sections}=conversationSections(s.events);
      if(queued&&!queued.chatReferences?.length&&!projectUploadIds(queued.text).length&&!screenshots.has(queued.id)&&sections.get(turnId)===sections.get(queued.id))return {text:queued.text,localOnly:!!queued.localOnly,queuedTurnId};
    }),
    sendNextQueued:async(id:string,turnId:string)=>{
      const next=await mutate(async()=>{
        const s=getSession(await requireSavedSession(id));
        const claim=await claimTurn(s,turnId);
        return claim && {s,claim};
      });
      if(!next)return false;
      trackTurn(runTurn(next.s,next.claim));
      return true;
    },
    resumeQueue:async(id:string)=>{
      const s=await mutate(async()=>{
        if(closed)throw Error('Harness closed');
        const s=getSession(await requireSavedSession(id));
        if(s.worktreeCleanup||s.organization?.archived)throw Error('This project queue cannot be resumed');
        if(s.queuePaused&&s.queue.length)await setQueuePaused(s,false,s.queue[0].id);
        return s;
      });
      start(s);
      return summary(s);
    },
    cancelQueued:(id:string,turnId:string)=>mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const s=getSession(id);
      if(s.events.some(e=>e.turnId===turnId&&e.t==='queue_cancelled'))return true;
      const at=s.queue.findIndex(m=>m.id===turnId&&ownPrompt(m));
      if(at<0)return false;
      const [message]=s.queue.splice(at,1);
      const paused=s.queuePaused;
      if(!s.queue.length)s.queuePaused=false;
      try { await emit(s,{t:'queue_cancelled',...(paused&&!s.queuePaused?{queuePaused:false as const}:{})},turnId); }
      catch(error){s.queue.splice(at,0,message);s.queuePaused=paused;throw error;}
      screenshots.delete(turnId);
      return true;
    }),
    editQueued:(id:string,turnId:string,input:{text:string;revision:number})=>mutate(async()=>{
      if(closed||!validPrompt(input.text)||!Number.isSafeInteger(input.revision)||input.revision<1)throw Error('Invalid queued message');
      const s=getSession(id);
      if(!s.queue.some(m=>m.id===turnId&&ownPrompt(m)))return false;
      await uploadsFor(s.config,input.text);
      const last=s.events.findLast(e=>e.turnId===turnId&&(e.t==='user'||e.t==='queue_edited'));
      if(last?.seq!==input.revision)return false;
      return changeQueue(s,turnId,{t:'queue_edited',text:input.text});
    }),
    moveQueued:(id:string,turnId:string,before:string)=>mutate(async()=>{
      if(closed)throw Error('Harness closed');
      const s=getSession(id);
      const at=s.queue.findIndex(m=>m.id===turnId&&ownPrompt(m)), target=s.queue.findIndex(m=>m.id===before&&ownPrompt(m));
      if(target<0||at<=target)return false;
      const {turns:sections}=conversationSections(s.events);
      if(sections.get(turnId)!==sections.get(before))return false;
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
            logRun('Window asked window',a.outcome==='success'?'done':a.outcome==='interrupted'?'cancel':'fail',`${from} asked ${to}: ${a.outcome??'interrupted'}`,from);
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
        // Never looser than its dispatcher; Hermes has no mode of its own, so Ask first.
        const childMode = isExternal(d.config.backend) ? 'default' : d.config.mode;
        const v=await validate({cwd,backend:o.backend,mode:childMode,dirs:[]});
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
        const {latest,turns:sections}=conversationSections(s.events);
        const how=deps.subs?.tell(id,role,text,!!a&&sections.get(a.id)===latest,report,latest?.turnId);
        if(!how)throw Error(GONE);
        if(how==='queued'){await emit(s,{t:'user',v:text,sub:role,queued:true},a!.id);return {queued:true};}
        await enqueue(s,{id:randomUUID(),text,at:new Date().toISOString(),sub:role},{t:'user',v:text,sub:role});
        return {queued:false};
      });
      start(getSession(id));return r;
    },
    events:(id:string,after=0)=>{if(!Number.isSafeInteger(after)||after<0)throw Error('Invalid event cursor');return structuredClone(getSession(id).events.filter(e=>e.seq>after));},
    subscribe:(id:string,fn:(e:WireEvent)=>void)=>{const s=getSession(id);s.listeners.add(fn);return ()=>s.listeners.delete(fn);},
    permission:decidePermission,
    interrupt,
    close:async()=>{
      closed=true;
      clearInterval(watchTimer);
      clearInterval(autoSettleTimer);
      clearTimeout(snoozeTimer);
      const results=await Promise.allSettled([...sessions.values()].map(s=>mutate(async()=>{
        const a=s.active;
        s.compacting?.controller.abort();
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
      await Promise.allSettled([...tasks]);await Promise.allSettled([...cleanups]);await mutate(async()=>{});
      const failed=results.find(r=>r.status==='rejected');
      if(failed?.status==='rejected')throw failed.reason;
    },
  };
}
export type Harness = Awaited<ReturnType<typeof createHarness>>;
