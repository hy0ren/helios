import { boundedJson, reviewListState, type ReviewListQuery } from './pull-review.ts';

const origin='https://gitlab.com', sha=/^[a-f0-9]{40}$/, pageSize=20;
export const gitlabRevision=/^[a-f0-9]{40}(?:\.[a-f0-9]{40}){2}$/;
type Target={repository:string;number:number;link:string};
type Part={revision:string;page:number};

export function gitlabMergeTarget(value:string):Target|null {
  const url=URL.parse(value);
  if(url?.origin!==origin||url.username||url.password||url.search)return null;
  const route=/^\/((?:[\w.-]{1,255}\/){1,12}[\w.-]{1,255})\/-\/merge_requests\/([1-9]\d{0,9})\/?$/.exec(url.pathname);
  if(!route||route[1].split('/').some(part=>part==='.'||part==='..'||part==='-')||route[1].length>768)return null;
  return {repository:route[1],number:Number(route[2]),link:origin+'/'+route[1]+'/-/merge_requests/'+route[2]};
}

export function createGitlabReview(options:{token?:()=>Promise<string|null>;fetch?:typeof fetch}={}) {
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
  const review=async(target:Target,visible:(path:string)=>Promise<boolean>,part?:Part)=>{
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
    const {body,headers}=await read(root+'/diffs?'+new URLSearchParams({page:String(part.page),per_page:String(pageSize)}));
    if((await overview()).revision!==part.revision)throw Error('The merge request changed. Refresh the review.');
    if(!Array.isArray(body)||body.length>pageSize)throw Error('GitLab returned an unexpected diff page');
    const entries=await Promise.all(body.map(async file=>{
      if(typeof file?.new_path!=='string'||typeof file.old_path!=='string'||file.new_path.length>4096||file.old_path.length>4096
        ||!await visible(file.new_path)||file.old_path!==file.new_path&&!await visible(file.old_path))return null;
      const patch=typeof file.diff==='string'&&file.diff.length<=48_000&&!file.collapsed&&!file.too_large?file.diff:'';
      return {path:file.new_path,previous:file.old_path!==file.new_path?file.old_path:undefined,patch};
    }));
    return {meta,files:entries.filter(entry=>entry!==null),omitted:entries.some(entry=>!entry?.patch),
      more:hasNext(headers,part.page,body.length)};
  };
  return Object.assign(review,{async list(repository:string,{state,query,page}:ReviewListQuery){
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
