import { boundedJson, hostedNoteLocation, reviewListState, sendHostedComment, setHostedResolution, validateHostedComment, type HostedDiscussion, type HostedInlineLocation, type HostedReviewPart, type ReviewListQuery } from './pull-review.ts';
import { hostedPatchAnchors } from './pull-drafts.ts';

const origin='https://gitlab.com', sha=/^[a-f0-9]{40}$/, pageSize=20;
const discussionId=(value:unknown):value is string=>typeof value==='string'&&sha.test(value);
export const gitlabRevision=/^[a-f0-9]{40}(?:\.[a-f0-9]{40}){2}$/;
type Target={repository:string;number:number;link:string};

export function gitlabMergeTarget(value:string):Target|null {
  const url=URL.parse(value);
  if(url?.origin!==origin||url.username||url.password||url.search)return null;
  const route=/^\/((?:[\w.-]{1,255}\/){1,12}[\w.-]{1,255})\/-\/merge_requests\/([1-9]\d{0,9})\/?$/.exec(url.pathname);
  if(!route||route[1].split('/').some(part=>part==='.'||part==='..'||part==='-')||route[1].length>768)return null;
  return {repository:route[1],number:Number(route[2]),link:origin+'/'+route[1]+'/-/merge_requests/'+route[2]};
}

export function createGitlabReview(options:{token?:()=>Promise<string|null>;commentToken?:()=>Promise<string|null>;fetch?:typeof fetch}={}) {
  const request=options.fetch??fetch;
  const text=(value:unknown,limit:number)=>typeof value==='string'?value.slice(0,limit):'';
  function readClient(token:string|null|undefined) {
    const signal=AbortSignal.timeout(15_000);
    return async(url:string)=>{
      const response=await request(url,{headers:{accept:'application/json',...(token?{'private-token':token}:{})},redirect:'error',signal});
      if(!response.ok){
        void response.body?.cancel().catch(()=>{});
        throw Error([401,403,404].includes(response.status)?'GitLab merge requests unavailable. Check access or configure GITLAB in the Helios .env.':`GitLab could not load merge requests (${response.status})`);
      }
      return {body:await boundedJson(response,'GitLab'),headers:response.headers};
    };
  }
  const requests=(repository:string)=>origin+'/api/v4/projects/'+encodeURIComponent(repository)+'/merge_requests';
  const hasNext=(headers:Headers,page:number,count:number)=>{
    const next=headers.get('x-next-page');
    return page<150&&(next===String(page+1)||next===null&&count===pageSize);
  };
  const review=async(target:Target,visible:(path:string)=>Promise<boolean>,part?:HostedReviewPart)=>{
    const canonical=gitlabMergeTarget(target.link);
    if(!canonical||canonical.repository!==target.repository||canonical.number!==target.number)throw Error('Invalid GitLab merge request');
    if(part&&(!gitlabRevision.test(part.revision)||!Number.isInteger(part.page)||part.page<1||part.page>150))throw Error('Invalid GitLab diff page');
    const read=readClient(await options.token?.()), root=requests(target.repository)+'/'+target.number;
    async function overview(){
      const {body}=await read(root);
      const confirmed=typeof body?.web_url==='string' && gitlabMergeTarget(body.web_url);
      if(!confirmed||confirmed.link!==canonical.link||body.iid!==target.number)throw Error('GitLab returned a different merge request');
      const refs=body.diff_refs, commits=[refs?.base_sha,refs?.start_sha,refs?.head_sha];
      const revision=commits.every(commit=>typeof commit==='string'&&sha.test(commit))?commits.join('.'):null;
      return {revision,title:text(body.title,500),description:text(body.description,12_000),author:text(body.author?.username,100),
        state:text(body.state,30),source:text(body.source_branch,250),base:text(body.target_branch,250)};
    }
    const meta=await overview();
    if(!part)return {meta};
    if(meta.revision!==part.revision)throw Error('The merge request changed. Refresh the review.');
    const section=part.section==='discussion'?'discussions':part.section==='checks'?'pipelines':part.section==='commits'?'commits':'diffs';
    const {body,headers}=await read(root+'/'+section+'?'+new URLSearchParams({page:String(part.page),per_page:String(pageSize)}));
    if((await overview()).revision!==part.revision)throw Error('The merge request changed. Refresh the review.');
    if(!Array.isArray(body)||body.length>pageSize)throw Error('GitLab returned an unexpected '+section+' page');
    if(section==='discussions'){
      const discussions:HostedDiscussion[]=[];
      let discussionOmitted=false;
      for(const thread of body){
        if(!Array.isArray(thread?.notes)||!thread.notes.length||thread.notes.length>50
          ||thread.notes[0]?.type==='DiffNote'&&!thread.notes[0].position){
          discussionOmitted=true;
          continue;
        }
        let location:string|undefined, hidden=false;
        for(const note of thread.notes){
          if(!note||note.internal||note.confidential){hidden=true;break;}
          const position=note.position;
          if(!position)continue;
          const path=await hostedNoteLocation([position.new_path,position.old_path],position.new_line??position.old_line,visible);
          if(path===null){hidden=true;break;}
          location??=path;
        }
        if(hidden){discussionOmitted=true;continue;}
        const notes=thread.notes.flatMap((note:any)=>{
          const body=text(note.body,4000).trim();
          return body&&!note.system ? [{body,author:text(note.author?.username,100),location}] : [];
        });
        const root=thread.notes[0], canReply=!root.system&&discussionId(thread.id);
        if(notes.length)discussions.push({notes,...(canReply?{replyTo:thread.id}:{}),
          ...(canReply&&root.resolvable===true&&typeof root.resolved==='boolean'?{resolved:root.resolved}:{})});
      }
      return {meta,discussions,discussionOmitted,more:hasNext(headers,part.page,body.length)};
    }
    if(section==='pipelines'){
      const checks=body.flatMap(row=>{
        const status=text(row?.status,60).trim().replaceAll('_',' ');
        if(!Number.isSafeInteger(row?.id)||row.id<1||!status)return [];
        const commit=typeof row.sha==='string'&&sha.test(row.sha)?row.sha:undefined;
        return [{name:'Pipeline #'+row.id,status,commit}];
      });
      return {meta,checks,more:hasNext(headers,part.page,body.length)};
    }
    if(section==='commits'){
      const commits=body.flatMap(row=>typeof row?.id==='string'&&sha.test(row.id)
        ? [{id:row.id,title:text(row.title,500),author:text(row.author_name,100)}] : []);
      return {meta,commits,more:hasNext(headers,part.page,body.length)};
    }
    const entries=await Promise.all(body.map(async file=>{
      if(typeof file?.new_path!=='string'||typeof file.old_path!=='string'||file.new_path.length>4096||file.old_path.length>4096
        ||!await visible(file.new_path)||file.old_path!==file.new_path&&!await visible(file.old_path))return null;
      const patch=typeof file.diff==='string'&&file.diff.length<=48_000&&!file.collapsed&&!file.too_large?file.diff:'';
      return {path:file.new_path,previous:file.old_path!==file.new_path?file.old_path:undefined,patch,anchors:hostedPatchAnchors(patch)};
    }));
    return {meta,files:entries.filter(entry=>entry!==null),omitted:entries.some(entry=>!entry?.patch),
      more:hasNext(headers,part.page,body.length)};
  };
  return Object.assign(review,{
  async resolveDiscussion(target:Target,thread:string|number,resolved:boolean){
    const canonical=gitlabMergeTarget(target.link);
    if(!canonical||canonical.repository!==target.repository||canonical.number!==target.number||!discussionId(thread))throw Error('Invalid GitLab discussion');
    const token=await options.commentToken?.();
    if(!token)throw Error('Configure GITLAB_COMMENTS in the Helios .env to update discussions');
    const url=requests(canonical.repository)+'/'+canonical.number+'/discussions/'+thread+'?resolved='+resolved;
    await setHostedResolution(request,url,{'private-token':token},'PUT','GitLab',
      body=>body?.id===thread&&Array.isArray(body.notes)&&body.notes[0]?.resolved===resolved);
  },
  async prepareComment(target:Target,body:string,replyTo?:string|number,inline?:HostedInlineLocation){
    const canonical=gitlabMergeTarget(target.link);
    if(!canonical||canonical.repository!==target.repository||canonical.number!==target.number)throw Error('Invalid GitLab merge request');
    if(replyTo!==undefined&&!discussionId(replyTo))throw Error('Invalid GitLab discussion thread');
    const value=validateHostedComment(body,true), token=await options.commentToken?.();
    if(!token)throw Error('Configure GITLAB_COMMENTS in the Helios .env to post comments');
    const root=requests(canonical.repository)+'/'+canonical.number;
    if(inline){
      const [base_sha,start_sha,head_sha]=inline.revision.split('.');
      const position={position_type:'text',base_sha,start_sha,head_sha,old_path:inline.previous??inline.path,new_path:inline.path,
        ...(inline.side==='left'?{old_line:inline.line}:{new_line:inline.line})};
      return ()=>sendHostedComment(request,root+'/discussions',{'private-token':token},{body:value,position},'GitLab',true);
    }
    const endpoint=replyTo===undefined?root+'/notes':root+'/discussions/'+replyTo+'/notes';
    return ()=>sendHostedComment(request,endpoint,{'private-token':token},{body:value},'GitLab');
  },
  async list(repository:string,{state,query,page}:ReviewListQuery){
    if(gitlabMergeTarget(origin+'/'+repository+'/-/merge_requests/1')?.repository!==repository||!reviewListState(state)
      ||typeof query!=='string'||query.length>120||/[\x00-\x1f\x7f]/.test(query)||!Number.isInteger(page)||page<1||page>150){
      throw Error('Invalid GitLab merge request filters');
    }
    const read=readClient(await options.token?.());
    const params=new URLSearchParams({state,scope:'all',order_by:'updated_at',sort:'desc',page:String(page),per_page:String(pageSize)});
    if(query.trim()){params.set('search',query.trim());params.set('in','title');}
    const {body,headers}=await read(requests(repository)+'?'+params);
    if(!Array.isArray(body)||body.length>pageSize)throw Error('GitLab returned an unexpected merge request page');
    const entries=body.flatMap(row=>{
      const target=typeof row?.web_url==='string'&&gitlabMergeTarget(row.web_url);
      if(!target||target.repository!==repository||target.number!==row.iid)return [];
      return [{link:target.link,number:target.number,title:text(row.title,500),state:text(row.state,30),author:text(row.author?.username,100),draft:row.draft===true}];
    });
    return {entries,more:hasNext(headers,page,body.length)};
  }});
}
