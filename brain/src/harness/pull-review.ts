import { createHash } from 'node:crypto';
import type { PullMergeMethod, ReviewEvent } from './pull-submit.ts';

const API = 'https://api.github.com';
const pageSize = 20;
const sha = /^[a-f0-9]{40}$/;
export const pullRevision = /^[a-f0-9]{40}\.[a-f0-9]{40}$/;
type ReviewState='opened'|'merged'|'closed'|'all';
export function reviewListState(state:unknown):state is ReviewState {
  return state==='opened'||state==='merged'||state==='closed'||state==='all';
}
export type ReviewListQuery={state:ReviewState;query:string;page:number};
export type HostedReviewPart={revision:string;page:number;section?:'commits'|'checks'|'discussion'};
export type HostedReviewNote={body:string;author:string;location?:string};
export type HostedDiscussion={notes:HostedReviewNote[];replyTo?:string|number;resolved?:boolean};
export type HostedInlineLocation={path:string;previous?:string;side:'left'|'right';line:number;revision:string};
export class HostedCommentRejected extends Error {}
export async function setHostedResolution(request:typeof fetch,url:string,headers:Record<string,string>,
  method:'POST'|'PUT'|'DELETE',provider:string,verify?:(body:any)=>boolean) {
  const response=await request(url,{method,headers:{accept:'application/json',...headers},redirect:'error',
    signal:AbortSignal.timeout(15_000)}).catch(()=>{throw Error('Could not confirm the update. Refresh the review.');});
  if(response.status!==(method==='DELETE'?204:200)){
    void response.body?.cancel().catch(()=>{});
    throw Error(provider+' could not update the discussion ('+response.status+'). Refresh the review.');
  }
  if(!verify){void response.body?.cancel().catch(()=>{});return;}
  const result=await boundedJson(response,provider).catch(()=>null);
  if(!verify(result))throw Error('Could not confirm the update. Refresh the review.');
}
export function validateHostedComment(body:unknown,gitlab:boolean) {
  if(typeof body!=='string'||!body.trim()||body.length>4000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body)){
    throw Error('Enter a comment of up to 4,000 characters');
  }
  if(gitlab&&body.split(/[\r\n\u0085\u2028\u2029]/).some(line=>line.trimStart().startsWith('/'))){
    throw Error('GitLab slash commands are unavailable in review comments');
  }
  return body.trim();
}
export async function sendHostedComment(request:typeof fetch,url:string,headers:Record<string,string>,payload:object,provider:string,gitlabThread=false) {
  let response:Response;
  try{
    response=await request(url,{method:'POST',headers:{accept:'application/json','content-type':'application/json',...headers},
      body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(15_000)});
  }catch{throw Error('Could not confirm delivery. Check '+provider+' before trying again.');}
  if(!response.ok){
    void response.body?.cancel().catch(()=>{});
    if([400,401,403,404,409,422,429].includes(response.status))throw new HostedCommentRejected(provider+' rejected the comment ('+response.status+')');
    throw Error('Could not confirm delivery. Check '+provider+' before trying again.');
  }
  const result=await boundedJson(response,provider).catch(()=>null);
  const id=gitlabThread?result?.notes?.[0]?.id:result?.id;
  if(!Number.isSafeInteger(id)||id<1)throw Error('Could not confirm delivery. Check '+provider+' before trying again.');
  return id as number;
}
export async function hostedNoteLocation(paths:unknown[],line:unknown,visible:(path:string)=>Promise<boolean>) {
  const unique=[...new Set(paths.filter(path=>path!==null&&path!==undefined))];
  if(!unique.length)return null;
  for(const path of unique){
    if(typeof path!=='string'||!path||path.length>4096||/[\r\n\0]/.test(path)||!await visible(path))return null;
  }
  const path=unique[0] as string;
  return typeof line==='number'&&Number.isSafeInteger(line)&&line>0 ? path+':'+line : path;
}
type Target = { repository: string; number: number };
export const githubPullUrl=({repository,number}:Target)=>`https://github.com/${repository}/pull/${number}`;
export const githubIssueUrl=({repository,number}:Target)=>`https://github.com/${repository}/issues/${number}`;
export type PullSnapshot = {
  revision:string; state:'Open'|'Draft'|'Merged'|'Closed'; conflict:boolean|null; comments:number;
  runs?:string; runFailures?:number; status?:string; reviews?:string;
};
const pullState = (pr:any):PullSnapshot['state'] => pr.merged ? 'Merged' : pr.state === 'closed' ? 'Closed' : pr.draft ? 'Draft' : 'Open';
export class GithubRateLimit extends Error {
  retryAt:number;
  constructor(retryAt:number) { super('GitHub rate limit reached'); this.retryAt=retryAt; }
}
export class GithubReviewRejected extends Error {}
type ReviewComment={path:string;line:number;side:'LEFT'|'RIGHT';body:string};
export type PullPart = { section: 'files' | 'activity' | 'checks' | 'commits'; page: number; revision: string };
const involvementQualifiers={assigned:'assignee',authored:'author',mentioned:'mentions',involved:'involves',requested:'review-requested',reviewed:'reviewed-by'} as const;
type Involvement=keyof typeof involvementQualifiers;
export const inboxOrders=['updated-desc','updated-asc','created-desc','created-asc'] as const;
export type GithubInboxQuery = {kind:'pulls'|'issues';state:'open'|'closed'|'all';page:number;query:string;
  involvement?:Involvement;order?:typeof inboxOrders[number]};
export function validInboxInvolvement(value:string,kind:GithubInboxQuery['kind']):value is Involvement {
  return Object.hasOwn(involvementQualifiers,value)&&(kind==='pulls'||value!=='requested'&&value!=='reviewed');
}
export function validInboxOrder(value:string):value is NonNullable<GithubInboxQuery['order']> {
  return inboxOrders.some(order=>order===value);
}
function githubItemTarget(link:string,kind:'pull'|'issues'):Target|null {
  const url = URL.parse(link);
  if (url?.origin !== 'https://github.com' || url.username || url.password) return null;
  const match = /^\/([a-z0-9][a-z0-9-]{0,38})\/([\w.-]{1,100})\/(pull|issues)\/([1-9][0-9]{0,9})\/?$/i.exec(url.pathname);
  if (!match || match[3].toLowerCase()!==kind || match[2] === '.' || match[2] === '..') return null;
  return { repository: (match[1] + '/' + match[2]).toLowerCase(), number: Number(match[4]) };
}
export const githubPullTarget=(link:string)=>githubItemTarget(link,'pull');
export const githubIssueTarget=(link:string)=>githubItemTarget(link,'issues');

export async function boundedReviewBody(response:Response,provider:string,limit:number) {
  const reader = response.body?.getReader();
  if (!reader) throw Error(provider+' returned an empty response');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw Error(provider+' response is too large to preview');
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks);
}

export async function boundedJson(response: Response,provider='GitHub') {
  const body=await boundedReviewBody(response,provider,2_000_000);
  try { return JSON.parse(body.toString('utf8')); }
  catch { throw Error(provider+' returned an unreadable response'); }
}

const text = (value: unknown, limit: number) => typeof value !== 'string' ? ''
  : value.length <= limit ? value : value.slice(0, limit) + '…';
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
const list = (value: unknown): any[] => {
  if (!Array.isArray(value)) throw Error('GitHub returned an unreadable list');
  return value.slice(0, pageSize);
};
function requestedReviewers(pr:any) {
  const names=(rows:unknown,key:string)=>Array.isArray(rows)?rows.slice(0,100).flatMap(row=>
    typeof row?.[key]==='string'&&row[key].length<=100?[row[key].toLowerCase()]:[]):[];
  return {reviewers:names(pr.requested_reviewers,'login'),teams:names(pr.requested_teams,'slug')};
}

export function createGithubPullReview({ fetch: get = fetch, token = async () => null, reviewToken = async () => null, mergeToken = async () => null }: {
  fetch?: typeof fetch; token?: () => Promise<string | null>; reviewToken?: () => Promise<string | null>; mergeToken?: () => Promise<string | null>;
} = {}) {
  let identity:{key:string;expires:number;login:Promise<string>}|undefined;
  function reader(auth:string|null,missing='this pull request') {
    const signal = AbortSignal.timeout(8000);
    const headers:Record<string,string> = { accept:'application/vnd.github+json', 'user-agent':'helios', ...(auth ? { authorization:'Bearer ' + auth } : {}) };
    async function call(path: string, hasNext?: (more:boolean)=>void) {
      let response;
      try { response = await get(API + path, { headers, signal, redirect:'error' }); }
      catch { throw Error('Could not reach GitHub'); }
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        if (response.status===429||response.status===403&&(response.headers.get('x-ratelimit-remaining')==='0'||response.headers.has('retry-after'))) {
          const retry=Number(response.headers.get('retry-after'))*1000;
          const reset=response.headers.get('x-ratelimit-remaining')==='0'?Number(response.headers.get('x-ratelimit-reset'))*1000:0;
          throw new GithubRateLimit(Math.max(Date.now()+Math.max(120_000,retry||0),reset||0));
        }
        if (response.status === 404) throw Error('GitHub could not find '+missing+' or the configured token cannot read it');
        if ([401,403,429].includes(response.status)) throw Error('GitHub denied this request or its rate limit was reached');
        throw Error('GitHub answered ' + response.status);
      }
      hasNext?.(/;\s*rel="next"(?:\s*[,;]|$)/.test(response.headers.get('link')??''));
      return boundedJson(response);
    }
    return {call,headers};
  }
  async function loginFor(auth:string|null) {
    if(!auth)throw Error('Add a personal GitHub read token to Helios to use “me” filters.');
    const key=createHash('sha256').update(auth).digest('hex');
    if(identity?.key===key&&Date.now()<identity.expires)return identity.login;
    const login=reader(auth,'your account').call('/user').then(user=>{
      if(typeof user?.login!=='string'||!/^[a-z0-9][a-z0-9_-]{0,38}$/i.test(user.login)){
        throw Error('The GitHub read token does not identify a personal account.');
      }
      return user.login;
    });
    identity={key,expires:Date.now()+300_000,login};
    try{return await login;}
    catch(error){if(identity?.login===login)identity=undefined;throw error;}
  }
  function client(target:Target,auth:string|null) {
    const repo = '/repos/' + target.repository, pull = repo + '/pulls/' + target.number;
    const {call,headers}=reader(auth);
    async function raw() {
      const pr = await call(pull);
      if (pr?.number !== target.number || !sha.test(pr?.base?.sha) || !sha.test(pr?.head?.sha)
        || typeof pr.base.repo?.full_name !== 'string' || pr.base.repo.full_name.toLowerCase() !== target.repository) {
        throw Error('GitHub returned an unexpected pull request');
      }
      return pr;
    }
    return {call,raw,repo,pull,headers};
  }
  async function checkedComment(target:Target,id:number,auth:string|null,visible:(path:string)=>Promise<boolean>) {
    const {call,pull,repo}=client(target,auth), row=await call(repo+'/pulls/comments/'+id);
    if(row?.id!==id||typeof row.pull_request_url!=='string'||row.pull_request_url.toLowerCase()!==API+pull
      ||row.in_reply_to_id!=null||typeof row.path!=='string'||!await visible(row.path)){
      throw Error('This review comment is unavailable');
    }
    return {path:row.path as string,author:text(row.user?.login,100)};
  }
  async function postPullChange(path:string,headers:Record<string,string>,body:unknown,uncertain:string,invalid:string) {
    let response;
    try {
      response=await get(API+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)});
    }catch{throw Error(uncertain);}
    if(!response.ok){
      void response.body?.cancel().catch(()=>{});
      if([400,401,403,404,409,422,429].includes(response.status)){
        throw new GithubReviewRejected(response.status===422?invalid
          :[401,403,404].includes(response.status)?'The GitHub review token needs pull request write access for this repository'
          :'GitHub rejected the request ('+response.status+')');
      }
      throw Error(uncertain);
    }
    return boundedJson(response).catch(()=>null);
  }
  async function review(target: Target, part: PullPart | undefined, visible: (path: string) => Promise<boolean>) {
    const {call,raw,repo,pull}=await client(target,await token());
    async function overview() {
      const pr=await raw();
      return {
        number:target.number, title:text(pr.title,500), body:text(pr.body,12_000), author:text(pr.user?.login,100),
        state:pullState(pr),
        base:text(pr.base.ref,256), head:text(pr.head.ref,256), revision:pr.base.sha + '.' + pr.head.sha,
        changedFiles:count(pr.changed_files), additions:count(pr.additions), deletions:count(pr.deletions),
        requested:requestedReviewers(pr),
      };
    }
    const meta = await overview();
    if (!part) return meta;
    const { section, page, revision } = part;
    const checkRevision = (latest: typeof meta) => {
      if (latest.revision !== revision) throw Error('The pull request changed. Refresh the review.');
    };
    checkRevision(meta);
    const pagination = '?per_page=' + pageSize + '&page=' + page;
    if (section === 'files') {
      const files = list(await call(pull + '/files' + pagination));
      checkRevision(await overview());
      const entries = await Promise.all(files.map(async file => {
        if (typeof file?.filename !== 'string' || !await visible(file.filename) || (file.previous_filename !== undefined || file.status === 'renamed')
          && (typeof file.previous_filename !== 'string' || !await visible(file.previous_filename))) return null;
        const patch = typeof file.patch === 'string' && file.patch.length <= 48_000 ? file.patch : '';
        const blob=typeof file.sha==='string' && sha.test(file.sha) ? file.sha : undefined;
        return { path:file.filename, previous:file.previous_filename, status:text(file.status,24), additions:count(file.additions), deletions:count(file.deletions), patch, blob };
      }));
      return { files:entries.filter(entry => entry !== null), omitted:entries.some(e => !e), more:page * pageSize < Math.min(meta.changedFiles,3000) };
    }
    if (section === 'checks') {
      const commit = repo + '/commits/' + revision.slice(41);
      const [runs, statuses] = await Promise.allSettled([
        call(commit + '/check-runs' + pagination).then(result => ({
          entries:list(result?.check_runs).map(check => ({
            id:count(check?.id)?String(check.id):undefined,name:text(check?.name,300),status:text(check?.conclusion || check?.status,80),
          })),
          more:page * pageSize < count(result?.total_count)
        })),
        call(commit + '/status' + pagination).then(result => ({
          entries:list(result?.statuses).map(check => ({ name:text(check?.context,300), status:text(check?.state,80) })),
          more:page * pageSize < count(result?.total_count)
        }))
      ]);
      if (runs.status === 'rejected' && statuses.status === 'rejected') throw runs.reason;
      const available = [runs, statuses].flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      return {
        checks:available.flatMap(result => result.entries), more:available.some(result => result.more),
        unavailable:[...(runs.status === 'rejected' ? ['Check runs'] : []), ...(statuses.status === 'rejected' ? ['Commit statuses'] : [])]
      };
    }
    if (section === 'commits') {
      const commits = list(await call(pull + '/commits' + pagination));
      checkRevision(await overview());
      return { commits:commits.flatMap(row => typeof row?.sha === 'string' && sha.test(row.sha)
        ? [{ id:row.sha, title:text(row.commit?.message,500).split('\n')[0], date:text(row.commit?.author?.date,40) }] : []),
        more:commits.length === pageSize };
    }
    const [comments, reviews, inline] = await Promise.all([
      call(repo + '/issues/' + target.number + '/comments' + pagination).then(list),
      call(pull + '/reviews' + pagination).then(list),
      call(pull + '/comments' + pagination).then(list)
    ]);
    const activity = (row:any,prefix:string) => ({
      anchor:count(row?.id)?prefix+row.id:undefined,
      author:text(row?.user?.login,100), body:text(row?.body,4000),
      date:text(row?.submitted_at ?? row?.created_at,40), state:text(row?.state,40),
    });
    const inlineComments = await Promise.all(inline.map(async row => typeof row?.path === 'string' && await visible(row.path)
      ? { ...activity(row,'discussion_r'), path:row.path, line:count(row.line ?? row.original_line),
          replyTo:row.in_reply_to_id==null?count(row.id):0 } : null));
    return { comments:comments.map(row=>activity(row,'issuecomment-')),reviews:reviews.map(row=>activity(row,'pullrequestreview-')),inlineComments:inlineComments.filter(Boolean),
      more:[comments,reviews,inline].some(rows => rows.length === pageSize) };
  }
  return Object.assign(review,{
    async prepareMerge(target:Target,revision:string,method:PullMergeMethod) {
      const auth=await mergeToken();
      if(!auth)throw Error('Set GITHUB_PUSH in the Helios .env to merge pull requests');
      const readAuth=await token() || auth;
      const {pull,headers}=client(target,auth);
      const readPreview=async()=>{
        const pr=await client(target,readAuth).raw();
        if(pr.base.sha+'.'+pr.head.sha!==revision)throw Error('The pull request changed. Refresh the review.');
        if(pullState(pr)!=='Open')throw Error('Only open pull requests ready for review can be merged');
        if(pr.mergeable===false)throw Error('Resolve the pull request conflicts on GitHub before merging');
        const base=pr.base.ref,head=pr.head.ref;
        if(![base,head].every(ref=>typeof ref==='string'&&ref.length>0&&ref.length<=1024&&!/[\x00-\x1f\x7f]/.test(ref))){
          throw Error('GitHub did not return both pull request branches');
        }
        return {url:githubPullUrl(target),title:text(pr.title,500),base,head,revision,method};
      };
      const preview=await readPreview();
      return {preview,async merge(){
        const latest=await readPreview();
        if(JSON.stringify(latest)!==JSON.stringify(preview))throw Error('The pull request changed. Refresh the review.');
        const uncertain='GitHub may have merged this pull request. Refresh its status before trying again.';
        let response;
        try{
          response=await get(API+pull+'/merge',{method:'PUT',redirect:'error',signal:AbortSignal.timeout(8000),
            headers:{...headers,'content-type':'application/json'},
            body:JSON.stringify({sha:revision.slice(41),merge_method:method})});
        }catch{throw Error(uncertain);}
        if(!response.ok){
          void response.body?.cancel().catch(()=>{});
          if(response.status===409)throw Error('The pull request head changed. Refresh the review.');
          if([401,403,404].includes(response.status))throw Error('GitHub denied the merge. Check the token’s Contents write access and repository rules.');
          if([405,422].includes(response.status))throw Error('GitHub did not allow this merge method. Check the required reviews, checks, and repository settings.');
          throw Error(uncertain);
        }
        const result=await boundedJson(response).catch(()=>null);
        if(result?.merged===false)throw Error('GitHub did not merge this pull request. Check its merge requirements.');
        if(result?.merged!==true||!sha.test(result.sha))throw Error(uncertain);
        return {url:preview.url,sha:result.sha as string};
      }};
    },
    async pullCreation(input:{repository:string;headRepository:string;base:string;title:string;body:string;draft:boolean},
      source:{branch:string;head:string}) {
      const auth=await reviewToken();
      if(!auth)throw Error('Set GITHUB_REVIEW in the Helios .env to create pull requests');
      const {call,headers}=reader(auth,'the repository or branch');
      const repo='/repos/'+input.repository;
      const validBranch=(branch:unknown):branch is string=>typeof branch==='string'&&branch.length<=250&&!!branch
        && !/[\s\x00-\x1f\x7f~^:?*[\]\\]|\.{2}|@\{/.test(branch)
        && branch.split('/').every(part=>part&&!part.startsWith('.')&&!part.endsWith('.')&&!part.endsWith('.lock'));
      const branchPath=(branch:string)=>branch.split('/').map(encodeURIComponent).join('/');
      const ref=async(repository:string,branch:string)=>{
        if(!validBranch(branch))throw Error('Enter a valid Git branch name');
        const result=await call('/repos/'+repository+'/git/ref/heads/'+branchPath(branch));
        if(result?.ref!=='refs/heads/'+branch||result.object?.type!=='commit'||!sha.test(result.object?.sha)){
          throw Error('GitHub returned an unexpected branch');
        }
        return result.object.sha as string;
      };
      let base=input.base;
      if(!base){
        const metadata=await call(repo);
        if(metadata?.full_name?.toLowerCase()!==input.repository||!validBranch(metadata.default_branch))throw Error('GitHub did not return a default branch');
        base=metadata.default_branch;
      }
      const crossRepository=input.repository!==input.headRepository;
      if(!crossRepository && base===source.branch)throw Error('Choose a different base branch');
      const [headCommit,baseCommit]=await Promise.all([
        ref(input.headRepository,source.branch),ref(input.repository,base)
      ]);
      if(headCommit!==source.head)throw Error('Push the current local commit to the selected source branch before creating a pull request');
      if(headCommit===baseCommit)throw Error('The two branches have the same commit');
      const preview={...input,base,branch:source.branch,headCommit,baseCommit};
      return {preview,async submit(){
        const uncertain='GitHub may have created this pull request. Check GitHub before trying again.';
        const head=crossRepository?input.headRepository.split('/')[0]+':'+source.branch:source.branch;
        const result=await postPullChange(repo+'/pulls',headers,{title:input.title,body:input.body,base,head,draft:input.draft,
          ...(crossRepository?{head_repo:input.headRepository.split('/')[1]}:{})},uncertain,
          'GitHub rejected this pull request. Check that the branches differ and a pull request does not already exist.');
        if(!count(result?.number)||result.base?.repo?.full_name?.toLowerCase()!==input.repository||
          result.head?.repo?.full_name?.toLowerCase()!==input.headRepository||result.base?.ref!==base||result.head?.ref!==source.branch||
          !sha.test(result.base?.sha)||!sha.test(result.head?.sha))throw Error(uncertain);
        return {number:result.number as number,branchMoved:result.base.sha!==baseCommit||result.head.sha!==headCommit};
      }};
    },
    async replyTarget(target:Target,id:number,visible:(path:string)=>Promise<boolean>) {
      return checkedComment(target,id,await token(),visible);
    },
    async reply(target:Target,revision:string,id:number,body:string,visible:(path:string)=>Promise<boolean>,reserve:(path:string)=>Promise<number|null>) {
      const auth=await reviewToken();
      if(!auth)throw Error('Set GITHUB_REVIEW in the Helios .env to post replies');
      const comment=await checkedComment(target,id,auth,visible);
      const {raw,pull,headers}=client(target,auth), pr=await raw();
      if(pr.base.sha+'.'+pr.head.sha!==revision)throw Error('The pull request changed. Refresh the review.');
      const previous=await reserve(comment.path);
      if(previous!==null)return previous;
      const uncertain='GitHub may have received this reply. Check GitHub before trying again.';
      const result=await postPullChange(pull+'/comments/'+id+'/replies',headers,{body},uncertain,'GitHub rejected the reply or its review thread.');
      if(!count(result?.id)||result.in_reply_to_id!==id||typeof result.pull_request_url!=='string'
        ||result.pull_request_url.toLowerCase()!==API+pull)throw Error(uncertain);
      return result.id as number;
    },
    async requestReviewers(target:Target,revision:string,wanted:{reviewers:string[];teams:string[]},reserve:()=>Promise<number|null>) {
      const auth=await reviewToken();
      if(!auth)throw Error('Set GITHUB_REVIEW in the Helios .env to request reviews');
      const {raw,pull,headers}=client(target,auth), pr=await raw();
      if(pr.base.sha+'.'+pr.head.sha!==revision)throw Error('The pull request changed. Refresh the review.');
      if(['Closed','Merged'].includes(pullState(pr)))throw Error('The pull request is no longer open');
      const pending=requestedReviewers(pr);
      const reviewers=wanted.reviewers.filter(name=>!pending.reviewers.includes(name));
      const team_reviewers=wanted.teams.filter(name=>!pending.teams.includes(name));
      if(!reviewers.length&&!team_reviewers.length)return {state:'pending' as const,requested:pending};
      if(await reserve()!==null)return {state:'already-sent' as const,requested:pending};
      const uncertain='GitHub may have received the reviewer request. Check GitHub before trying again.';
      const result=await postPullChange(pull+'/requested_reviewers',headers,{reviewers,team_reviewers},uncertain,
        'GitHub rejected a reviewer or team. Check their names and repository access.');
      if(result?.number!==target.number||typeof result?.base?.repo?.full_name!=='string'
        ||result.base.repo.full_name.toLowerCase()!==target.repository)throw Error(uncertain);
      return {state:'requested' as const,requested:requestedReviewers(result)};
    },
    async inbox(repository:string,filter:GithubInboxQuery) {
      const auth=await token(), repo='/repos/'+repository, {kind,state,page,query,involvement,order='updated-desc'}=filter;
      const cleaned=query.replace(/["\\\p{Cc}]/gu,' ').replace(/\s+/g,' ').trim();
      if(involvement&&!validInboxInvolvement(involvement,kind))throw Error('Invalid GitHub inbox involvement');
      const account=involvement?await loginFor(auth):null, searching=!!(cleaned||account);
      const {call}=reader(auth,'this repository');
      const [sort,direction]=order.split('-');
      const params=new URLSearchParams({per_page:String(pageSize),page:String(page),sort});
      let data, more=false, incomplete=false;
      const recordNext=(value:boolean)=>{more=value;};
      if(searching){
        params.set('order',direction);
        params.set('q',[`repo:${repository}`,kind==='pulls'?'is:pr':'is:issue',state==='all'?'':'is:'+state,
          involvement&&account?involvementQualifiers[involvement]+':'+account:'',cleaned?'"'+cleaned+'"':''].filter(Boolean).join(' '));
        if(page>50)return {items:[],more:false,incomplete:true};
        const result=await call('/search/issues?'+params,recordNext);
        data=result?.items;
        incomplete=result?.incomplete_results===true||page===50&&count(result?.total_count)>1000;
        more=more&&page<50;
      }else{
        params.set('direction',direction);
        params.set('state',state);
        data=await call(repo+'/'+kind+'?'+params,recordNext);
      }
      const items=list(data).flatMap(row=>{
        const number=count(row?.number);
        const isPull=searching?!!row?.pull_request:kind==='pulls'||!!row?.pull_request;
        const currentRepo=kind==='pulls'&&!searching?row?.base?.repo?.full_name:row?.repository_url;
        const expected=kind==='pulls'&&!searching?repository:API+repo;
        if(!number||number>9_999_999_999||isPull!==(kind==='pulls')||typeof currentRepo!=='string'
          ||currentRepo.toLowerCase()!==expected||!['open','closed'].includes(row.state))return [];
        return [{number,title:text(row.title,500),author:text(row.user?.login,100),
          state:isPull?pullState({...row,merged:!!(row.merged_at||row.pull_request?.merged_at)}):row.state==='closed'?'Closed':'Open',
          updated:text(row.updated_at,40),url:`https://github.com/${repository}/${isPull?'pull':'issues'}/${number}`}];
      });
      return {items,more,incomplete};
    },
    async inboxIssue(repository:string,number:number,page?:number) {
      const {call}=reader(await token(),'this issue'), repo='/repos/'+repository;
      const url=githubIssueUrl({repository,number});
      const path=repo+'/issues/'+number, issue=await call(path);
      if(issue?.number!==number||issue.pull_request||typeof issue.repository_url!=='string'
        ||issue.repository_url.toLowerCase()!==API+repo||!['open','closed'].includes(issue.state))throw Error('GitHub returned an unexpected issue');
      if(page!==undefined){
        let more=false;
        const rows=list(await call(path+'/comments?per_page='+pageSize+'&page='+page,value=>{more=value;}));
        const discussion=rows.flatMap(row=>typeof row?.issue_url==='string'&&row.issue_url.toLowerCase()===API+path?[{
          author:text(row.user?.login,100),body:text(row.body,4000),date:text(row.created_at,40),
        }]:[]);
        return {discussion,more};
      }
      return {url,title:text(issue.title,500),state:issue.state==='closed'?'Closed':'Open',author:text(issue.user?.login,100),
        body:text(issue.body,20_000),comments:count(issue.comments)};
    },
    async submit(target:Target,revision:string,review:{event:ReviewEvent;body:string;comments:ReviewComment[]},reserve:()=>Promise<number|null>) {
      const auth=await reviewToken();
      if(!auth)throw Error('Set GITHUB_REVIEW in the Helios .env to submit reviews');
      const {raw,pull,headers}=client(target,auth), pr=await raw();
      if(pr.base.sha+'.'+pr.head.sha!==revision)throw Error('The pull request changed. Refresh the review.');
      if(['Closed','Merged'].includes(pullState(pr)))throw Error('The pull request is no longer open');
      const posted=await reserve();
      if(posted!==null)return posted;
      const uncertain='GitHub may have received this review. Check GitHub before submitting again.';
      let response;
      try {
        response=await get(API+pull+'/reviews',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
          headers:{...headers,'content-type':'application/json'},
          body:JSON.stringify({...review,commit_id:pr.head.sha})});
      }catch{throw Error(uncertain);}
      if(!response.ok){
        void response.body?.cancel().catch(()=>{});
        if([400,401,403,404,409,422,429].includes(response.status)){
          throw new GithubReviewRejected(response.status===422?'GitHub rejected the review or its line anchors'
            :[401,403,404].includes(response.status)?'The GitHub review token needs pull request write access for this repository'
            :'GitHub rejected the review ('+response.status+')');
        }
        throw Error(uncertain);
      }
      const result=await boundedJson(response).catch(()=>null);
      if(!count(result?.id)||result.commit_id!==pr.head.sha||!result.submitted_at)throw Error(uncertain);
      return result.id as number;
    },
    async watch(target:Target):Promise<PullSnapshot> {
      const {call,raw,repo}=client(target,await token()), pr=await raw();
      const snapshot:PullSnapshot={
        revision:pr.base.sha+'.'+pr.head.sha,state:pullState(pr),
        conflict:typeof pr.mergeable==='boolean'?!pr.mergeable:null,
        comments:count(pr.comments)+count(pr.review_comments),
      };
      if(snapshot.state==='Merged'||snapshot.state==='Closed')return snapshot;
      const commit=repo+'/commits/'+pr.head.sha;
      const [runs,status,reviews]=await Promise.allSettled([
        call(commit+'/check-runs?filter=latest&per_page=100').then(data=>{
          if(!Array.isArray(data?.check_runs))throw Error('Invalid GitHub checks');
          const rows=data.check_runs.slice(0,100).map((run:any)=>JSON.stringify([text(run?.name,300),text(run?.conclusion||run?.status,80)])).sort();
          const failures=data.check_runs.slice(0,100).filter((run:any)=>['failure','timed_out','action_required','startup_failure'].includes(run?.conclusion)).length;
          return {runs:createHash('sha256').update(JSON.stringify([count(data.total_count),rows])).digest('hex'),runFailures:failures};
        }),
        call(commit+'/status?per_page=1').then(data=>{
          if(!['pending','success','failure','error'].includes(data?.state))throw Error('Invalid GitHub commit status');
          return data.state+':'+count(data.total_count);
        }),
        call(repo+'/pulls/'+target.number+'/reviews?per_page=100').then(data=>{
          if(!Array.isArray(data))throw Error('Invalid GitHub reviews');
          const rows=data.slice(0,100).filter(review=>review?.state!=='PENDING')
            .map(review=>[count(review?.id),text(review?.state,40)]).sort((a,b)=>Number(a[0])-Number(b[0]));
          return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
        }),
      ]);
      for(const result of [runs,status,reviews])if(result.status==='rejected'&&result.reason instanceof GithubRateLimit)throw result.reason;
      return {...snapshot,...(runs.status==='fulfilled'?runs.value:{}),...(status.status==='fulfilled'?{status:status.value}:{}),
        ...(reviews.status==='fulfilled'?{reviews:reviews.value}:{})};
    },
  });
}
