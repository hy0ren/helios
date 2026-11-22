import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGithubPullReview, type GithubInboxQuery } from '../src/harness/pull-review.ts';

const filter:GithubInboxQuery={kind:'issues',state:'open',page:1,query:'',involvement:'assigned'};

test('personal inbox searches share a verified identity and switch when the read credential changes',async()=>{
  const calls:URL[]=[];
  let token='first';
  const inbox=createGithubPullReview({token:async()=>token,fetch:async(url,init)=>{
    const parsed=new URL(String(url));
    calls.push(parsed);
    const auth=new Headers(init?.headers).get('authorization');
    if(parsed.pathname==='/user')return Response.json({login:auth==='Bearer first'?'first-account':'second-account_test'});
    return Response.json({items:[]});
  }}).inbox;
  await Promise.all([inbox('fixture/sample',filter),inbox('fixture/second',filter)]);
  assert.equal(calls.filter(url=>url.pathname==='/user').length,1);
  assert.equal(calls.filter(url=>url.searchParams.get('q')?.includes('assignee:first-account')).length,2);
  token='second';
  await inbox('fixture/sample',filter);
  assert.equal(calls.filter(url=>url.pathname==='/user').length,2);
  assert.match(calls.at(-1)!.searchParams.get('q')!,/assignee:second-account_test$/);
});

test('personal inbox filters require a user credential and reject an invalid account before search',async()=>{
  const publicInbox=createGithubPullReview({fetch:async()=>assert.fail('personal filters do not use anonymous search')}).inbox;
  await assert.rejects(publicInbox('fixture/sample',filter),/personal GitHub read token/);
  const malformed=createGithubPullReview({token:async()=>'fixture',fetch:async(url)=>{
    assert.equal(new URL(String(url)).pathname,'/user');
    return Response.json({login:'not-a-login repo:outside/scope'});
  }}).inbox;
  await assert.rejects(malformed('fixture/sample',filter),/does not identify a personal account/);
  await assert.rejects(malformed('fixture/sample',{...filter,involvement:'requested'}),/Invalid GitHub inbox involvement/);
});
