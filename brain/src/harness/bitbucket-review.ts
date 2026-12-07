import { boundedJson, boundedReviewBody, reviewListState, type ReviewListQuery } from './pull-review.ts';
import { changedLines } from './pull-drafts.ts';

const origin='https://bitbucket.org', api='https://api.bitbucket.org', hash=/^[a-f0-9]{12,40}$/, maxPages=20, pageSize=10;
export const bitbucketRevision=/^[a-f0-9]{12,40}\.[a-f0-9]{12,40}$/;
type Target={repository:string;number:number;link:string};
type Part={revision:string;page:number};

export function bitbucketPullTarget(value:string):Target|null {
  const url=URL.parse(value);
  if(url?.origin!==origin||url.username||url.password||url.search)return null;
  const route=/^\/([\w.-]{1,100}\/[\w.-]{1,100})\/pull-requests\/([1-9]\d{0,9})(?:\/diff)?\/?$/.exec(url.pathname);
  if(!route||route[1].split('/').some(part=>part==='.'||part==='..'))return null;
  const repository=route[1].toLowerCase();
  return {repository,number:Number(route[2]),link:origin+'/'+repository+'/pull-requests/'+route[2]};
}

const text=(value:unknown,limit:number)=>typeof value==='string'?value.slice(0,limit):'';
const states={opened:['OPEN'],merged:['MERGED'],closed:['DECLINED','SUPERSEDED'],all:['OPEN','MERGED','DECLINED','SUPERSEDED']};

function matchesPatch(patch:string,before:string|null,after:string|null) {
  const hunk=patch.indexOf('\n@@ ');
  if(hunk<0||!patch.startsWith('diff --git ')||patch.indexOf('\ndiff --git ')>=0)return false;
  const header=patch.slice(0,hunk).split('\n');
  const side=(path:string|null,prefix:string)=>path===null?'/dev/null':prefix+path;
  return header.includes('--- '+side(before,'a/'))&&header.includes('+++ '+side(after,'b/'))&&changedLines(patch.slice(hunk+1)).length>0;
}

export function createBitbucketReview(options:{token?:()=>Promise<string|null>;fetch?:typeof fetch}={}) {
  const request=options.fetch??fetch;
  async function client(){
    const token=await options.token?.(), signal=AbortSignal.timeout(20_000);
    return async(url:string,accept='application/json')=>{
      const response=await request(url,{headers:{accept,...(token?{authorization:'Bearer '+token}:{})},redirect:'error',signal});
      if(!response.ok){
        void response.body?.cancel().catch(()=>{});
        throw Error([401,403,404].includes(response.status)?'Bitbucket pull request unavailable. Check access or configure BITBUCKET in the Helios .env.':`Bitbucket could not load this pull request (${response.status})`);
      }
      return response;
    };
  }
  const review=async(target:Target,visible:(path:string)=>Promise<boolean>,part?:Part)=>{
    const canonical=bitbucketPullTarget(target.link);
    if(!canonical||canonical.repository!==target.repository||canonical.number!==target.number)throw Error('Invalid Bitbucket pull request');
    if(part&&(!bitbucketRevision.test(part.revision)||!Number.isInteger(part.page)||part.page<1||part.page>maxPages))throw Error('Invalid Bitbucket diff page');
    const read=await client(), root=api+'/2.0/repositories/'+target.repository;
    async function overview(){
      const body=await boundedJson(await read(root+'/pullrequests/'+target.number),'Bitbucket');
      const confirmed=typeof body?.links?.html?.href==='string' && bitbucketPullTarget(body.links.html.href);
      if(!confirmed||confirmed.link!==canonical.link||body.id!==target.number||body.destination?.repository?.full_name?.toLowerCase()!==target.repository)throw Error('Bitbucket returned a different pull request');
      const commits=[body.source?.commit?.hash,body.destination?.commit?.hash];
      const revision=commits.every(commit=>typeof commit==='string'&&hash.test(commit))?commits.join('.'):null;
      return {revision,title:text(body.title,500),description:text(body.description,12_000),author:text(body.author?.display_name,100),
        state:text(body.state,30),source:text(body.source?.branch?.name,250),base:text(body.destination?.branch?.name,250)};
    }
    const meta=await overview();
    if(!part)return {meta};
    const changed='The Bitbucket pull request changed. Refresh the review.';
    if(meta.revision!==part.revision)throw Error(changed);
    const spec=part.revision.replace('.','..'), stats=root+'/diffstat/'+spec;
    let url=stats+'?'+new URLSearchParams({topic:'true',pagelen:String(pageSize)}), values:unknown[]=[], more=false;
    for(let page=1;page<=part.page;page++){
      const body=await boundedJson(await read(url),'Bitbucket');
      if(!Array.isArray(body?.values)||body.values.length>pageSize)throw Error('Bitbucket returned an unexpected diff page');
      values=body.values;
      more=typeof body.next==='string'&&!!body.next;
      if(page===part.page)break;
      const next=more && URL.parse(body.next);
      if(!next||next.origin!==api||next.username||next.password||next.pathname!==new URL(stats).pathname||next.hash
        ||[...next.searchParams.keys()].some(key=>!['topic','pagelen','page','cursor'].includes(key)||next.searchParams.getAll(key).length!==1))throw Error('Bitbucket returned an unexpected next diff page');
      next.searchParams.set('topic','true');
      next.searchParams.set('pagelen',String(pageSize));
      if(next.href===url)throw Error('Bitbucket repeated the current diff page');
      url=next.href;
    }
    const entries=await Promise.all(values.map(async(item:any)=>{
      const before=item?.old===null?null:item?.old?.path, after=item?.new===null?null:item?.new?.path;
      if(![before,after].every(path=>path===null||typeof path==='string'&&!!path&&path.length<=4096&&!/[\r\n\0]/.test(path)))return null;
      const path=after??before;
      if(!path||!await visible(path)||before&&before!==path&&!await visible(before))return null;
      let patch='';
      try {
        const query=new URLSearchParams({topic:'true',path});
        const bytes=await boundedReviewBody(await read(root+'/diff/'+spec+'?'+query,'text/plain'),'Bitbucket',48_000);
        const candidate=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
        if(matchesPatch(candidate,before,after))patch=candidate;
      } catch { /* The file is still listed when its text diff is unavailable. */ }
      return {path,previous:before&&before!==path?before:undefined,patch};
    }));
    if((await overview()).revision!==part.revision)throw Error(changed);
    return {meta,files:entries.filter(entry=>entry!==null),omitted:entries.some(entry=>!entry?.patch),more:more&&part.page<maxPages};
  };
  return Object.assign(review,{async list(repository:string,{state,query,page}:ReviewListQuery){
    if(bitbucketPullTarget(origin+'/'+repository+'/pull-requests/1')?.repository!==repository||!reviewListState(state)
      ||typeof query!=='string'||query.length>120||/[\x00-\x1f\x7f]/.test(query)||!Number.isInteger(page)||page<1||page>150){
      throw Error('Invalid Bitbucket pull request filters');
    }
    const params=new URLSearchParams({page:String(page),pagelen:'20',sort:'-updated_on'});
    for(const value of states[state])params.append('state',value);
    const terms=query.split(/["\\]/).map(term=>term.trim()).filter(Boolean);
    if(terms.length)params.set('q',terms.map(term=>'title ~ "'+term+'"').join(' AND '));
    const endpoint=api+'/2.0/repositories/'+repository+'/pullrequests';
    const read=await client(), body=await boundedJson(await read(endpoint+'?'+params),'Bitbucket');
    if(!Array.isArray(body?.values)||body.values.length>20)throw Error('Bitbucket returned an unexpected pull request page');
    const entries=body.values.flatMap(row=>{
      const target=typeof row?.links?.html?.href==='string'&&bitbucketPullTarget(row.links.html.href);
      const destination=text(row?.destination?.repository?.full_name,201).toLowerCase();
      if(!target||target.repository!==repository||target.number!==row.id||destination!==repository||!states[state].includes(row.state))return [];
      const status=row.state==='OPEN'?'opened':row.state==='MERGED'?'merged':'closed';
      return [{link:target.link,number:target.number,title:text(row.title,500),state:status,author:text(row.author?.display_name,100),draft:row.draft===true}];
    });
    const next=typeof body.next==='string'&&body.next.length<=4096&&URL.parse(body.next);
    return {entries,more:page<150&&!!next&&next.origin===api&&!next.username&&!next.password&&!next.hash
      &&next.pathname===new URL(endpoint).pathname&&next.searchParams.get('page')===String(page+1)};
  }});
}
