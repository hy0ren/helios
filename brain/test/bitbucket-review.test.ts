import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bitbucketPullTarget, createBitbucketReview } from '../src/harness/bitbucket-review.ts';

test('Bitbucket reviews pin both commits and request patches only for visible paths',async()=>{
  const link='https://bitbucket.org/example/demo/pull-requests/7', target=bitbucketPullTarget(link)!;
  const head='a'.repeat(40), base='b'.repeat(40), root='/2.0/repositories/example/demo';
  let moved=false, patchReads=0;
  assert.equal(bitbucketPullTarget(link.replace('bitbucket.org','name@bitbucket.org')),null);
  const review=createBitbucketReview({token:async()=>'fixture',fetch:async(url,init)=>{
    const u=new URL(String(url));
    assert.equal(u.origin,'https://api.bitbucket.org');
    assert.equal(init?.redirect,'error');
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer fixture');
    if(u.pathname===root+'/pullrequests/7')return Response.json({id:7,title:'Fixture',links:{html:{href:link}},
      source:{commit:{hash:head}},destination:{repository:{full_name:'example/demo'},commit:{hash:moved?head:base}}});
    assert.equal(u.searchParams.get('topic'),'true');
    const spec='/'+head+'..'+base;
    if(u.pathname===root+'/diffstat'+spec)return Response.json({values:[
      {old:{path:'.env'},new:{path:'public.txt'}},{old:{path:'some file.txt'},new:{path:'some file.txt'}},
    ]});
    assert.equal(u.pathname,root+'/diff'+spec);
    assert.equal(u.searchParams.get('path'),'some file.txt');
    patchReads++;
    return new Response('diff --git a/some file.txt b/some file.txt\n--- a/some file.txt\n+++ b/some file.txt\n@@ -1 +1 @@\n-old\n+new\n');
  }});
  const part={page:1,revision:head+'.'+base};
  const visible=async(path:string)=>path!=='.env';
  const page=await review(target,visible,part);
  assert.equal(page.files?.[0].path,'some file.txt');
  assert.match(page.files?.[0].patch??'',/\+new/);
  assert.equal(page.omitted,true);
  assert.equal(patchReads,1);
  moved=true;
  await assert.rejects(review(target,visible,part),/pull request changed/i);
});

test('Bitbucket listing scopes closed states, literal title search, pagination and project identity',async()=>{
  const link='https://bitbucket.org/example/demo/pull-requests/7';
  const review=createBitbucketReview({fetch:async(url,options)=>{
    const request=new URL(String(url));
    assert.equal(request.pathname,'/2.0/repositories/example/demo/pullrequests');
    assert.deepEqual(request.searchParams.getAll('state'),['DECLINED','SUPERSEDED']);
    assert.equal(request.searchParams.get('q'),'title ~ "quoted" AND title ~ "title"');
    assert.equal(request.searchParams.get('page'),'2');
    assert.equal(options?.redirect,'error');
    const entry={id:7,links:{html:{href:link}},title:'Quoted title',state:'DECLINED',destination:{repository:{full_name:'example/demo'}}};
    request.searchParams.set('page','3');
    return Response.json({values:[entry,{...entry,id:8,links:{html:{href:link.replace('/demo/','/other/').replace('/7','/8')}}}],next:request.href});
  }});
  assert.deepEqual(await review.list('example/demo',{state:'closed',query:'quoted "title"',page:2}),{
    entries:[{link,number:7,title:'Quoted title',state:'closed',author:'',draft:false}],more:true
  });
});

test('Bitbucket follows only commit continuation links for the same pull request',async()=>{
  const link='https://bitbucket.org/example/demo/pull-requests/7', target=bitbucketPullTarget(link)!;
  const head='a'.repeat(40), base='b'.repeat(40);
  let next='https://api.bitbucket.org/2.0/repositories/example/demo/pullrequests/7/commits?cursor=second';
  const review=createBitbucketReview({fetch:async(url)=>{
    const request=new URL(String(url));
    if(request.pathname.endsWith('/commits'))return request.searchParams.has('cursor')
      ? Response.json({values:[{hash:head,message:'Fix input\n\nDetails',author:{user:{display_name:'Fixture'}}}]})
      : Response.json({values:[],next});
    assert.equal(request.pathname,'/2.0/repositories/example/demo/pullrequests/7');
    return Response.json({id:7,links:{html:{href:link}},source:{commit:{hash:head}},
      destination:{repository:{full_name:'example/demo'},commit:{hash:base}}});
  }});
  const part={page:2,revision:head+'.'+base,section:'commits' as const};
  const result=await review(target,async()=>true,part);
  assert.deepEqual(result.commits,[{id:head,title:'Fix input',author:'Fixture'}]);
  assert.equal(result.more,false);
  next=next.replace('/7/','/8/');
  await assert.rejects(review(target,async()=>true,part),/unexpected next commit page/i);
});

test('lists Bitbucket build outcomes without trusting build URLs',async()=>{
  const link='https://bitbucket.org/example/demo/pull-requests/7', target=bitbucketPullTarget(link)!;
  const head='a'.repeat(40), base='b'.repeat(40);
  const review=createBitbucketReview({fetch:async(url)=>{
    const request=new URL(String(url));
    if(request.pathname.endsWith('/statuses'))return Response.json({values:[
      {key:'build',name:'Project tests',state:'SUCCESSFUL',url:'https://example.com/builds/17'},
      {key:'lint',state:'INPROGRESS'},
      {name:'Malformed row'},
    ]});
    assert.equal(request.pathname,'/2.0/repositories/example/demo/pullrequests/7');
    return Response.json({id:7,links:{html:{href:link}},source:{commit:{hash:head}},
      destination:{repository:{full_name:'example/demo'},commit:{hash:base}}});
  }});
  const result=await review(target,async()=>true,{page:1,revision:head+'.'+base,section:'checks'});
  assert.deepEqual(result.checks,[{name:'Project tests',status:'successful'},{name:'lint',status:'in progress'}]);
});

test('Bitbucket checks the ancestry of replies across comment pages',async()=>{
  const link='https://bitbucket.org/example/demo/pull-requests/7', target=bitbucketPullTarget(link)!;
  const head='a'.repeat(40), base='b'.repeat(40);
  const parentReads:number[]=[];
  const review=createBitbucketReview({fetch:async(url)=>{
    const path=new URL(String(url)).pathname;
    if(path.endsWith('/comments'))return Response.json({values:[
      {id:1,content:{raw:'General'}},
      {id:2,content:{raw:'Visible reply'},parent:{id:6}},
      {id:3,content:{raw:'Hidden reply'},parent:{id:7}},
      {id:4,content:{raw:'Another hidden reply'},parent:{id:7}},
    ]});
    const parent=/\/comments\/(\d+)$/.exec(path);
    if(parent){
      const id=Number(parent[1]); parentReads.push(id);
      return Response.json({id,inline:{path:id===6?'sample.ts':'.env',to:3}});
    }
    return Response.json({id:7,links:{html:{href:link}},source:{commit:{hash:head}},
      destination:{repository:{full_name:'example/demo'},commit:{hash:base}}});
  }});
  const page=await review(target,async path=>path==='sample.ts',{page:1,revision:head+'.'+base,section:'discussion'});
  assert.deepEqual(page.discussions?.map(thread=>thread.notes[0].body),['General','Visible reply']);
  assert.equal(page.discussions?.[1].notes[0].location,'sample.ts:3');
  assert.equal(page.discussions?.[1].replyTo,6);
  assert.deepEqual(parentReads,[6,7]);
  assert.equal(page.discussionOmitted,true);
});
