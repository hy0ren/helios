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
