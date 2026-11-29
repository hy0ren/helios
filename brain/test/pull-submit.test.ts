import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pullMergeInput, reviewAttempts, reviewInput } from '../src/harness/pull-submit.ts';
import { createGithubPullReview } from '../src/harness/pull-review.ts';

test('a pull request merge rechecks the approved refs and submits only the pinned head and method',async()=>{
  const base='a'.repeat(40), originalHead='b'.repeat(40), sha='c'.repeat(40);
  const request={link:'https://github.com/fixture/example/pull/5',revision:base+'.'+originalHead,method:'rebase'};
  assert.equal(pullMergeInput(request).method,'rebase');
  assert.throws(()=>pullMergeInput({...request,method:'force'}),/invalid/i);
  const target={repository:'fixture/example',number:5};
  let head=originalHead, baseRef='main', responseStatus=200;
  const writes:unknown[]=[];
  const github=createGithubPullReview({token:async()=>'read-fixture',mergeToken:async()=>'write-fixture',fetch:async(url,options)=>{
    const endpoint='https://api.github.com/repos/fixture/example/pulls/5';
    assert.equal(options?.redirect,'error');
    const auth=new Headers(options?.headers).get('authorization');
    if(String(url)===endpoint){
      assert.equal(auth,'Bearer read-fixture');
      return Response.json({number:5,title:'Fixture',state:'open',mergeable:true,
        base:{sha:base,ref:baseRef,repo:{full_name:target.repository}},head:{sha:head,ref:'change'}});
    }
    assert.equal(auth,'Bearer write-fixture');
    assert.equal(String(url),endpoint+'/merge');
    assert.equal(options?.method,'PUT');
    writes.push(JSON.parse(String(options.body)));
    return Response.json({sha,merged:true},{status:responseStatus});
  }});
  const pending=await github.prepareMerge(target,request.revision,'rebase');
  head='d'.repeat(40);
  await assert.rejects(pending.merge(),/refresh the review/i);
  head=originalHead;
  baseRef='retargeted';
  await assert.rejects(pending.merge(),/refresh the review/i);
  assert.deepEqual(writes,[]);
  baseRef='main';
  responseStatus=409;
  await assert.rejects(pending.merge(),/head changed/i);
  responseStatus=200;
  assert.deepEqual(await pending.merge(),{url:request.link,sha});
  assert.deepEqual(writes,[{sha:originalHead,merge_method:'rebase'},{sha:originalHead,merge_method:'rebase'}]);
});

test('pull review attempts are exclusive, and a restart preserves unknown or posted results',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'helios-pr-submissions-'));
  try {
    const key='a'.repeat(64), first=reviewAttempts(dir), second=reviewAttempts(dir);
    const concurrent=await Promise.allSettled([first.reserve(key),second.reserve(key)]);
    assert.equal(concurrent.filter(result=>result.status==='fulfilled').length,1);
    await assert.rejects(reviewAttempts(dir).reserve(key),/may have been sent/);
    await first.posted(key,45);
    assert.equal(await reviewAttempts(dir).reserve(key),45);
    const refused='b'.repeat(64);
    assert.equal(await second.reserve(refused),null);
    await second.rejected(refused);
    assert.equal(await reviewAttempts(dir).reserve(refused),null);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('review submission validates scope and normalizes the exact requested payload',()=>{
  const input={link:'https://github.com/fixture/example/pull/5',revision:'a'.repeat(40)+'.'+'b'.repeat(40),
    body:' Comment ',event:'COMMENT',notes:['d'.repeat(64),'c'.repeat(64)]};
  assert.deepEqual(reviewInput(input),{...input,body:'Comment',notes:input.notes.toSorted()});
  assert.throws(()=>reviewInput({...input,event:'MERGE'}),/Invalid/);
  assert.throws(()=>reviewInput({...input,notes:['unscoped']}),/Invalid/);
  assert.throws(()=>reviewInput({...input,body:'   '}),/Enter a review summary/);
});
