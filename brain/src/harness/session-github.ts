/* GitHub for project windows: the pull request watch loop, inbox, issue and pull sessions, review, publish and push. */
import { basename, dirname, join } from 'node:path';
import { createGitWorktree, githubPullCheckout, githubPullDraftPatch, githubPullSource, githubRepositories, prepareGithubBranchPush, prepareGithubPublishSource } from './git-review.ts';
import { GithubRateLimit, GithubReviewRejected, githubIssueTarget, githubIssueUrl, githubPullTarget, githubPullUrl, pullRevision, type GithubInboxQuery, type PullPart } from './pull-review.ts';
import { pullWatchUpdate, terminalPull, type PullWatch } from './pull-monitor.ts';
import { pullFileIdentity, pullViewedStore } from './pull-viewed.ts';
import { pullGuideStore } from './pull-guide.ts';
import { changedLines, draftFingerprint, pullDraftStore, reviewHash, validDraft, type DraftInput } from './pull-drafts.ts';
import { pullCreationInput, pullMergeInput, reviewAttempts, reviewerInput, reviewInput, reviewReplyInput } from './pull-submit.ts';
import { pushRepository } from './github-push.ts';
import { githubPublishName } from './github-publish.ts';
import { checkedSessionWorktree, maxPullLinks, maxIssueLinks, canonicalPullLink, type ProjectOrganization, type PullOrigin, type LinkedIssue, type PullTracking, type HarnessConfig, type Dependencies, type Session } from './session-model.ts';
type GithubHost = {
  isClosed(): boolean; getSession(id: string): Session; inheritConfig(source: Session, cwd: string, dirs: readonly string[]): Promise<HarnessConfig>;
  mergingPulls: Set<string>; requestingReviewers: Set<string>; publishing: Set<string>; sessions: Map<string, Session>;
  mutate<T>(fn: () => Promise<T>): Promise<T>; now(): number; projectOrganization(): Promise<ProjectOrganization[]>;
  projectScope(cwd: string): { cwd: string; dirs: string[]; protectedPaths: string[] }; requireSavedSession(id: string): Promise<string>;
  reviewDrafts: ReturnType<typeof pullDraftStore>; submissions: ReturnType<typeof reviewAttempts>; viewedFiles: ReturnType<typeof pullViewedStore>;
  save(s: Session): Promise<void>; saveGithubSession(config: HarnessConfig, label: string, title: string, worktreeCreatedAt?: number): Promise<Session>;
  settleIdleChats(): Promise<void>; summary(s: Session): object;
};
export function githubMethods(deps: Dependencies, h: GithubHost) {
  const { getSession, inheritConfig, mergingPulls, mutate, now, projectOrganization, projectScope, publishing, requestingReviewers, requireSavedSession, reviewDrafts, save, saveGithubSession, sessions, settleIdleChats, submissions, summary, viewedFiles, isClosed } = h;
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
  const pullGuides=pullGuideStore(deps.dataDir);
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
    return {preview:{...preview,revision},cwd:source.cwd,submit,confirmed:expected!==undefined};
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
    if(!github||isClosed()||polling||Date.now()<waitForGithub)return;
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
        if(isClosed())break;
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
          if(isClosed())return;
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
    watchTimer,
    methods: {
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
    githubPullSuggestions:async(id:string, query:string)=>{
      if(!github)throw Error('GitHub is unavailable');
      const source=getSession(await requireSavedSession(id)), cwd=source.config.cwd;
      const [repository]=await githubRepositories(projectScope(cwd));
      const numeric=/^\d+$/.test(query), needle=query.toLowerCase();
      const linked=(source.config.pullRequests??[]).flatMap(({url})=>{
        const target=githubPullTarget(url);
        if(!target)return [];
        const state=source.pullTracking.get(url)?.watch?.snapshot.state;
        return [{number:target.number,title:target.repository,url,linked:true as const,...(state?{state}:{})}];
      });
      type Suggestion = {number:number;title:string;url:string;state?:'Open'|'Draft'|'Merged'|'Closed';linked?:true};
      let listed:Suggestion[]=[];
      if(repository){
        try {
          listed=(await github.inbox(repository,{kind:'pulls',state:'all',page:1,query:numeric?'':query,order:'created-desc'})).items;
        } catch(error) { if(!linked.length)throw error; }
      }
      const exactNumber=numeric&&/^[1-9][0-9]{0,9}$/.test(query)?Number(query):undefined;
      let exact=listed.find(row=>row.number===exactNumber);
      if(repository&&exactNumber&&!exact){
        const target={repository,number:exactNumber};
        const info=await github(target,undefined,async()=>false).catch(()=>null);
        if(info&&'title' in info)exact={number:exactNumber,title:info.title,state:info.state,url:githubPullUrl(target)};
      }
      const byUrl=new Map(listed.map(item=>[item.url,item]));
      if(exact)byUrl.set(exact.url,exact);
      const linkedUrls=new Set(linked.map(item=>item.url));
      const items=new Map<string,Suggestion>();
      const add=(item:Suggestion)=>{
        if(!items.has(item.url))items.set(item.url,{...item,...(linkedUrls.has(item.url)?{linked:true}:{})});
      };
      if(exact)add(exact);
      for(const item of linked){
        const result=byUrl.get(item.url)??item;
        if(!query||(numeric?String(result.number).includes(query):result.title.toLowerCase().includes(needle)))add(result);
      }
      for(const item of listed)if(!numeric||String(item.number).includes(query))add(item);
      await requireSavedSession(id);
      if(source.config.cwd!==cwd)throw Error('The project changed during the search');
      return {items:[...items.values()].slice(0,12)};
    },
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
    pullReview:async(id:string,link:string,part?:PullPart)=>{
      const target=githubPullTarget(link);
      if(!target)throw Error('Enter a GitHub pull request link');
      if(!deps.githubPull)throw Error('GitHub pull request review is unavailable');
      const source=getSession(await requireSavedSession(id));
      const visible=await githubPullCheckout(projectScope(source.config.cwd),target.repository);
      const review=await deps.githubPull(target,part,visible);
      if(part?.section!=='files'||!('files' in review)||!review.files)return review;
      const status=await viewedFiles.status(githubPullUrl(target),part.revision).catch(()=>()=> 'unviewed');
      return {...review,files:review.files.map(({blob,...file})=>{
        const anchors=file.patch?changedLines(file.patch):[];
        const state=status(file.path,pullFileIdentity({...file,blob},anchors));
        return {...file,anchors,viewed:state==='viewed',changedSinceViewed:state==='changed'};
      })};
    },
    pullCreationOptions:async(id:string)=>{
      if(!github)throw Error('GitHub pull request creation is unavailable');
      const {branch,repositories}=await localGithubBranch(id);
      return {branch,repositories};
    },
    readPullGuide:async(id:string,link:string,revision:string)=>{
      const target=githubPullTarget(link);
      if(!target||!pullRevision.test(revision))throw Error('Invalid pull request guide request');
      if(!github)throw Error('Pull request review is unavailable');
      const source=getSession(await requireSavedSession(id)), cwd=source.config.cwd;
      const visible=await githubPullCheckout(projectScope(cwd),target.repository);
      const latest=await github(target,undefined,visible);
      if(!('revision' in latest)||latest.revision!==revision||getSession(await requireSavedSession(id)).config.cwd!==cwd){
        throw Error('The pull request changed. Refresh the review.');
      }
      const saved=await pullGuides.read(id,cwd,githubPullUrl(target));
      if(!saved||saved.guide.revision!==revision)return {guide:null,rewrite:!!saved};
      for(const path of saved.paths)if(!await visible(path))return {guide:null,rewrite:true};
      return {guide:saved.guide,rewrite:false};
    },
    writePullGuide:async(id:string,link:string,revision:string,signal:AbortSignal)=>{
      const target=githubPullTarget(link);
      if(!target||!pullRevision.test(revision))throw Error('Invalid pull request guide request');
      if(!github||!deps.writeGitDraft)throw Error('Local pull request guides are unavailable');
      const source=getSession(await requireSavedSession(id)), cwd=source.config.cwd;
      const visible=await githubPullCheckout(projectScope(cwd),target.repository);
      const files:{path:string;page:number;anchors:ReturnType<typeof changedLines>}[]=[], excerpts:string[]=[];
      const paths=new Set<string>();
      let bytes=0, more=true, limited=false;
      for(let page=1;page<=4&&more;page++){
        signal.throwIfAborted();
        const value=await github(target,{section:'files',page,revision},visible);
        if(!('files' in value)||!value.files)throw Error('This pull request has no files to guide');
        more=value.more;
        limited ||= value.omitted;
        for(const file of value.files){
          const entry=JSON.stringify({file:files.length+1,path:file.path,patch:file.patch});
          const size=Buffer.byteLength(entry)+1;
          if(!file.patch||bytes+size>32_000){limited=true;continue;}
          files.push({path:file.path,page,anchors:changedLines(file.patch)});
          paths.add(file.path);
          if(file.previous)paths.add(file.previous);
          excerpts.push(entry);
          bytes+=size;
        }
      }
      if(!files.length)throw Error('No reviewable patches fit in the guide');
      signal.throwIfAborted();
      const raw=await deps.writeGitDraft('guide',excerpts.join('\n'),signal);
      signal.throwIfAborted();
      const invalid='The local model did not return a usable review guide';
      if(raw.length>4257)throw Error(invalid);
      let stops;
      try { stops=JSON.parse(raw.trim().replace(/^```(?:json)?\s*\n([\s\S]+)\n```$/i,'$1')); }
      catch { throw Error(invalid); }
      if(!Array.isArray(stops)||!stops.length||stops.length>8)throw Error(invalid);
      const used=new Set<number>();
      const entries=stops.map(stop=>{
        if(!stop||!Number.isSafeInteger(stop.file)||!files[stop.file-1]||used.has(stop.file)||typeof stop.focus!=='boolean'
          ||typeof stop.note!=='string'||!stop.note.trim()||stop.note.length>600||stop.note.includes('\0'))throw Error(invalid);
        used.add(stop.file);
        const {path,page,anchors}=files[stop.file-1];
        const line=anchors.find(anchor=>anchor.side===stop.side&&anchor.line===stop.line);
        return {path,page,focus:stop.focus,note:stop.note.trim(),...(line ? {anchor:{side:line.side,line:line.line}} : {})};
      });
      const guide={revision,entries,limited:limited||more};
      await mutate(async()=>{
        signal.throwIfAborted();
        if(isClosed())throw Error('Project service is closed');
        const current=getSession(await requireSavedSession(id));
        if(current.config.cwd!==cwd)throw Error('The pull request changed. Refresh the review.');
        const canRead=await githubPullCheckout(projectScope(cwd),target.repository);
        const latest=await github(target,undefined,canRead);
        if(!('revision' in latest)||latest.revision!==revision)throw Error('The pull request changed. Refresh the review.');
        for(const path of paths)if(!await canRead(path))throw Error('Project file access changed. Write the guide again.');
        signal.throwIfAborted();
        await pullGuides.save(id,cwd,githubPullUrl(target),{guide,paths:[...paths]});
      });
      return guide;
    },
    previewPullCreation:async(id:string,request:unknown)=>(await preparePullCreation(id,request)).preview,
    draftPullCreation:async(id:string,input:{repository:unknown;headRepository:unknown;base:unknown},signal:AbortSignal)=>{
      if(!deps.writeGitDraft)throw Error('Local pull request drafting is unavailable');
      const request={...input,title:'Pull request draft',body:'',draft:false};
      const {preview,cwd}=await preparePullCreation(id,request);
      const patch=await githubPullDraftPatch(projectScope(cwd),preview.baseCommit,preview.headCommit);
      signal.throwIfAborted();
      const generated=(await deps.writeGitDraft('pull',patch,signal)).trim();
      signal.throwIfAborted();
      const split=generated.indexOf('\n');
      if(split<0)throw Error('The local model did not return a title and description');
      const title=generated.slice(0,split).trim(), body=generated.slice(split+1).trim();
      if(!title||title.length>256||/[\r\n\0]/.test(title)||!body||body.length>4000||body.includes('\0')) {
        throw Error('The local model did not return a usable pull request draft');
      }
      await preparePullCreation(id,{...request,revision:preview.revision});
      return {title,body};
    },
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
      const file='files' in result && result.files?.find(file=>file.path===input.path);
      if(!file)throw Error('This file is unavailable in the reviewed pull request page');
      return mutate(async()=>{
        await requireSavedSession(id);
        return viewedFiles.mark(githubPullUrl(target),input.revision,input.path,input.viewed,pullFileIdentity(file));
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
      if(!github||isClosed()||!row||!link||!target)throw Error('Link a pull request to this chat before watching it');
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
        if(isClosed()||s.organization?.archived||s.organization?.settled)throw Error('This pull request session is unavailable');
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
      if(!deps.githubPull||isClosed())throw Error('GitHub pull request review is unavailable');
      const source=getSession(await requireSavedSession(id)), scope=projectScope(source.config.cwd);
      const visible=await githubPullCheckout(scope,target.repository);
      const overview=await deps.githubPull(target,undefined,visible);
      if(!('revision' in overview)||overview.revision!==input.revision)throw Error('The pull request changed. Refresh the review.');
      const head=overview.revision.slice(41), {githubPullPack,githubPull}=deps;
      const withPack=githubPullPack && ((use:(pack:string)=>Promise<void>)=>githubPullPack(target,head,async pack=>{
        if(isClosed()||source.config.cwd!==scope.cwd)throw Error('The project changed while downloading the pull request');
        await requireSavedSession(id);
        const latest=await githubPull(target,undefined,visible);
        if(!('revision' in latest)||latest.revision!==overview.revision)throw Error('The pull request changed. Refresh the review.');
        await use(pack);
      }));
      const {path}=await createGitWorktree(scope,{name:input.name,branch:input.branch,start:head}, {pullRepository:target.repository,withPack});
      const worktreeCreatedAt=now();
      try {
        return await mutate(async()=>{
          if(isClosed())throw Error('Harness closed');
          await requireSavedSession(id);
          const config=await inheritConfig(source,path,[]);
          config.pullRequests=[{url:githubPullUrl(target),revision:overview.revision}];
          await saveGithubSession(config,'PR #'+target.number,overview.title,worktreeCreatedAt);
          return {id:config.id};
        });
      }catch(error){throw Error(`Worktree created at ${path}. Open that folder to retry. ${(error as Error).message}`);}
    },
    },
  };
}
