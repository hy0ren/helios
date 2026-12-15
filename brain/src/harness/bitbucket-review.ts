import { boundedJson, boundedReviewBody, hostedNoteLocation, reviewListState, sendHostedComment, setHostedResolution, validateHostedComment, type HostedDiscussion, type HostedInlineLocation, type HostedReviewPart, type ReviewListQuery } from './pull-review.ts';
import { changedLines, hostedPatchAnchors } from './pull-drafts.ts';

const origin='https://bitbucket.org', api='https://api.bitbucket.org', hash=/^[a-f0-9]{12,40}$/, maxPages=20, pageSize=10;
export const bitbucketRevision=/^[a-f0-9]{12,40}\.[a-f0-9]{12,40}$/;
type Target={repository:string;number:number;link:string};

export function bitbucketPullTarget(value:string):Target|null {
  const url=URL.parse(value);
  if(url?.origin!==origin||url.username||url.password||url.search)return null;
  const route=/^\/([\w.-]{1,100}\/[\w.-]{1,100})\/pull-requests\/([1-9]\d{0,9})(?:\/diff)?\/?$/.exec(url.pathname);
  if(!route||route[1].split('/').some(part=>part==='.'||part==='..'))return null;
  const repository=route[1].toLowerCase();
  return {repository,number:Number(route[2]),link:origin+'/'+repository+'/pull-requests/'+route[2]};
}

const text=(value:unknown,limit:number)=>typeof value==='string'?value.slice(0,limit):'';
const commentId=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const states={opened:['OPEN'],merged:['MERGED'],closed:['DECLINED','SUPERSEDED'],all:['OPEN','MERGED','DECLINED','SUPERSEDED']};

function matchesPatch(patch:string,before:string|null,after:string|null) {
  const hunk=patch.indexOf('\n@@ ');
  if(hunk<0||!patch.startsWith('diff --git ')||patch.indexOf('\ndiff --git ')>=0)return false;
  const header=patch.slice(0,hunk).split('\n');
  const side=(path:string|null,prefix:string)=>path===null?'/dev/null':prefix+path;
  return header.includes('--- '+side(before,'a/'))&&header.includes('+++ '+side(after,'b/'))&&changedLines(patch.slice(hunk+1)).length>0;
}

export function createBitbucketReview(options:{token?:()=>Promise<string|null>;commentToken?:()=>Promise<string|null>;fetch?:typeof fetch}={}) {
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
  const review=async(target:Target,visible:(path:string)=>Promise<boolean>,part?:HostedReviewPart)=>{
    const canonical=bitbucketPullTarget(target.link);
    if(!canonical||canonical.repository!==target.repository||canonical.number!==target.number)throw Error('Invalid Bitbucket pull request');
    if(part&&(!bitbucketRevision.test(part.revision)||!Number.isInteger(part.page)||part.page<1||part.page>maxPages))throw Error('Invalid Bitbucket diff page');
    const read=await client(), root=api+'/2.0/repositories/'+target.repository;
    const overview=async()=>{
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
    const section=part.section, kind=section==='checks'?'status':section==='commits'?'commit':'diff';
    const spec=part.revision.replace('.','..');
    const endpoints={checks:'statuses',commits:'commits',discussion:'comments'};
    const endpoint=section?root+'/pullrequests/'+target.number+'/'+endpoints[section]:root+'/diffstat/'+spec;
    const path=new URL(endpoint).pathname, keys=section?['pagelen','page','cursor','ctx']:['topic','pagelen','page','cursor'];
    const params=new URLSearchParams({pagelen:String(pageSize),...(!section?{topic:'true'}:{})});
    let url=endpoint+'?'+params, values:unknown[]=[], more=false;
    const visited=new Set<string>();
    for(let page=1;page<=part.page;page++){
      visited.add(url);
      const body=await boundedJson(await read(url),'Bitbucket');
      if(!Array.isArray(body?.values)||body.values.length>pageSize)throw Error('Bitbucket returned an unexpected '+kind+' page');
      values=body.values;
      const next=typeof body.next==='string'&&body.next.length<=4096&&URL.parse(body.next);
      const valid=next&&next.origin===api&&!next.username&&!next.password&&next.pathname===path&&!next.hash
        &&[...next.searchParams.keys()].every(key=>keys.includes(key)&&next.searchParams.getAll(key).length===1);
      if(valid)for(const [key,value] of params)next.searchParams.set(key,value);
      more=!!valid&&!visited.has(next.href);
      if(page===part.page)break;
      if(!valid||!more)throw Error('Bitbucket returned an unexpected next '+kind+' page');
      url=next.href;
    }
    if(section){
      if(section==='discussion'){
        const known=new Map<number,Promise<any>>();
        for(const row of values as any[])if(commentId(row?.id))known.set(row.id,Promise.resolve(row));
        let remaining=20;
        function parent(id:number){
          if(!known.has(id)&&remaining>0){
            remaining--;
            known.set(id,read(endpoint+'/'+id).then(response=>boundedJson(response,'Bitbucket')).catch(()=>null));
          }
          return known.get(id);
        }
        const notes=await Promise.all(values.map(async(row:any)=>{
          const body=text(row?.content?.raw,4000).trim();
          if(!commentId(row?.id)||row.deleted||!body)return;
          const seen=new Set<number>();
          let current=row, location:string|undefined;
          for(let depth=0;depth<12;depth++){
            if(!commentId(current.id)||seen.has(current.id)||current.deleted)return null;
            seen.add(current.id);
            if(current.inline!==undefined&&current.inline!==null){
              const inline=current.inline;
              const path=await hostedNoteLocation([inline.path],inline.to??inline.from,visible);
              if(path===null)return null;
              location??=path;
            }
            if(current.parent===undefined||current.parent===null){
              const resolution=current.resolution;
              const resolved=resolution==null?false:typeof resolution==='object'&&!Array.isArray(resolution)?true:undefined;
              return {thread:current.id,note:{body,author:text(row.user?.display_name,100),location},
                root:row===current&&!row.pending,resolved};
            }
            const id=current.parent.id;
            if(!commentId(id)||seen.has(id))return null;
            current=await parent(id);
            if(!current||current.id!==id)return null;
          }
          return null;
        }));
        if((await overview()).revision!==part.revision)throw Error(changed);
        const threads=new Map<number,HostedDiscussion>();
        for(const value of notes){
          if(!value)continue;
          const thread:HostedDiscussion=threads.get(value.thread)??{replyTo:value.thread,notes:[]};
          if(value.root){thread.notes.unshift(value.note);thread.resolved=value.resolved;}
          else thread.notes.push(value.note);
          threads.set(value.thread,thread);
        }
        const discussions=[...threads.values()];
        return {meta,discussions,discussionOmitted:notes.includes(null),more:more&&part.page<maxPages};
      }
      if((await overview()).revision!==part.revision)throw Error(changed);
      if(section==='checks'){
        const checks=values.flatMap((row:any)=>{
          const name=text(row?.name,250).trim()||text(row?.key,120).trim();
          const state=text(row?.state,60).trim().toLowerCase();
          return name&&state ? [{name,status:state==='inprogress'?'in progress':state.replaceAll('_',' ')}] : [];
        });
        return {meta,checks,more:more&&part.page<maxPages};
      }
      const rows=values.flatMap((row:any)=>typeof row?.hash==='string'&&hash.test(row.hash)
        ? [{id:row.hash,title:text(row.message,500).split(/\r?\n/,1)[0],author:text(row.author?.user?.display_name,100)}] : []);
      return {meta,commits:rows,more:more&&part.page<maxPages};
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
      return {path,previous:before&&before!==path?before:undefined,patch,anchors:hostedPatchAnchors(patch)};
    }));
    if((await overview()).revision!==part.revision)throw Error(changed);
    return {meta,files:entries.filter(entry=>entry!==null),omitted:entries.some(entry=>!entry?.patch),more:more&&part.page<maxPages};
  };
  return Object.assign(review,{
  async resolveDiscussion(target:Target,thread:string|number,resolved:boolean){
    const canonical=bitbucketPullTarget(target.link);
    if(!canonical||canonical.repository!==target.repository||canonical.number!==target.number||!commentId(thread))throw Error('Invalid Bitbucket discussion');
    const token=await options.commentToken?.();
    if(!token)throw Error('Configure BITBUCKET_COMMENTS in the Helios .env to update discussions');
    const url=api+'/2.0/repositories/'+canonical.repository+'/pullrequests/'+canonical.number+'/comments/'+thread+'/resolve';
    await setHostedResolution(request,url,{authorization:'Bearer '+token},resolved?'POST':'DELETE','Bitbucket');
  },
  async prepareComment(target:Target,body:string,replyTo?:string|number,inline?:HostedInlineLocation){
    const canonical=bitbucketPullTarget(target.link);
    if(!canonical||canonical.repository!==target.repository||canonical.number!==target.number)throw Error('Invalid Bitbucket pull request');
    if(replyTo!==undefined&&!commentId(replyTo))throw Error('Invalid Bitbucket comment thread');
    const raw=validateHostedComment(body,false), token=await options.commentToken?.();
    if(!token)throw Error('Configure BITBUCKET_COMMENTS in the Helios .env to post comments');
    const url=api+'/2.0/repositories/'+canonical.repository+'/pullrequests/'+canonical.number+'/comments';
    const position=inline&&{path:inline.side==='left'?inline.previous??inline.path:inline.path,
      ...(inline.side==='left'?{from:inline.line}:{to:inline.line})};
    const payload={content:{raw},...(replyTo!==undefined?{parent:{id:replyTo}}:{}),...(position?{inline:position}:{})};
    return ()=>sendHostedComment(request,url,{authorization:'Bearer '+token},payload,'Bitbucket');
  },
  async list(repository:string,{state,query,page}:ReviewListQuery){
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
    const entries=body.values.flatMap((row: any)=>{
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
