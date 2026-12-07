import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGitlabReview, gitlabMergeTarget } from '../src/harness/gitlab-review.ts';

const link='https://gitlab.com/Example/Group/Project/-/merge_requests/42';
const target={repository:'Example/Group/Project',number:42,link};
const base='a'.repeat(40), start='b'.repeat(40), head='c'.repeat(40);

test('GitLab merge request URLs preserve nested project names and stay on GitLab.com',()=>{
  assert.deepEqual(gitlabMergeTarget(link+'#notes'),target);
  for(const bad of [link.replace('gitlab.com','gitlab.com.example.org'),link.replace('gitlab.com','owner@gitlab.com'),
    link.replace('/Group/','%2FGroup/'),link.replace('https:','http:'),link.replace('/42','/0')])assert.equal(gitlabMergeTarget(bad),null);
});

test('GitLab diff pages pin all three refs and exclude protected renames',async()=>{
  let moved=false, moveDuringRead=false;
  const api=createGitlabReview({token:async()=>'fixture-token',fetch:async(url,options)=>{
    const request=new URL(String(url));
    assert.equal(request.origin,'https://gitlab.com');
    assert.equal(options?.redirect,'error');
    assert.equal(new Headers(options?.headers).get('private-token'),'fixture-token');
    const root='/api/v4/projects/Example%2FGroup%2FProject/merge_requests/42';
    if(request.pathname===root)return Response.json({iid:42,web_url:link,title:'Fixture MR',diff_refs:{base_sha:base,head_sha:head,start_sha:moved?base:start}});
    assert.equal(request.pathname,root+'/diffs');
    if(moveDuringRead)moved=true;
    return Response.json([
      {old_path:'file.txt',new_path:'file.txt',diff:'@@ -1 +1 @@\n-before\n+after'},
      {old_path:'.env',new_path:'public.txt',diff:'secret'},
      {old_path:'binary',new_path:'binary',too_large:true},
    ],{headers:{'x-next-page':'2'}});
  }});
  const part={page:1,revision:[base,start,head].join('.')};
  const visible=async(path:string)=>path!=='.env';
  const page=await api(target,visible,part);
  assert.deepEqual(page.files?.map(file=>file.path),['file.txt','binary']);
  assert.equal(page.omitted,true);
  assert.equal(page.more,true);
  moveDuringRead=true;
  await assert.rejects(api(target,visible,part),/merge request changed/i);
});

test('lists only merge requests that belong to the selected GitLab project',async()=>{
  const review=createGitlabReview({fetch:async(url,options)=>{
    const u=new URL(String(url));
    assert.equal(u.pathname,'/api/v4/projects/Example%2FGroup%2FProject/merge_requests');
    assert.equal(u.searchParams.get('state'),'merged');
    assert.equal(u.searchParams.get('search'),'input fix');
    assert.equal(u.searchParams.get('page'),'2');
    assert.equal(options?.redirect,'error');
    return Response.json([{iid:42,web_url:link,title:'Input fix',state:'merged',author:{username:'fixture'}},
      {iid:44,web_url:link.replace('/Project/','/Other/').replace('/42','/44'),title:'Other project'}],{headers:{'x-next-page':'3'}});
  }});
  const result=await review.list(target.repository,{state:'merged',query:'input fix',page:2});
  assert.deepEqual(result,{entries:[{link,number:42,title:'Input fix',state:'merged',author:'fixture',draft:false}],more:true});
});
