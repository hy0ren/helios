import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGithubPullReview, GithubRateLimit, type PullSnapshot } from '../src/harness/pull-review.ts';
import { pullWatchUpdate, validPullWatch, type PullWatch } from '../src/harness/pull-monitor.ts';

const sha='a'.repeat(40), head='b'.repeat(40), later='2026-11-22T00:00:00.000Z';
const revision=sha+'.'+head, pending=():PullWatch=>({
  enabled:true,snapshot:{revision,state:'Open',conflict:false,comments:1,runs:'a'.repeat(64),runFailures:0,status:'pending:1'},
  at:'2026-11-21T00:00:00.000Z',changes:[],
});

test('PR watch keeps last known checks and mergeability during partial failures',()=>{
  const watch=pending();
  const unavailable:PullSnapshot={revision,state:'Open',conflict:null,comments:1};
  assert.equal(pullWatchUpdate(watch,unavailable,later),watch);
  const failed=pullWatchUpdate(watch,{...unavailable,runs:'b'.repeat(64),runFailures:1},later);
  assert.deepEqual(failed.changes,['Checks failed']);
  assert.equal(failed.snapshot.status,'pending:1');
  assert.equal(failed.snapshot.runFailures,1);
  assert.equal(validPullWatch(failed),true);
});

test('a closed PR keeps its last update and stops monitoring',()=>{
  const closed=pullWatchUpdate(pending(),{revision,state:'Closed',conflict:null,comments:2},later);
  assert.equal(closed.enabled,false);
  assert.deepEqual(closed.changes,['Pull request closed','New pull request comments']);
});

test('PR watch snapshots contain check and review signals without titles or comment bodies',async()=>{
  const target={repository:'fixture/sample',number:42}, seen=[];
  const github=createGithubPullReview({token:async()=>'fixture-token',fetch:async(url,opts)=>{
    const path=new URL(String(url));seen.push(path.pathname);
    assert.equal(path.origin,'https://api.github.com');
    assert.equal(new Headers(opts?.headers).get('authorization'),'Bearer fixture-token');
    if(path.pathname.endsWith('/42'))return Response.json({number:42,state:'open',base:{sha,repo:{full_name:'fixture/sample'}},head:{sha:head},comments:1,review_comments:2,mergeable:false,title:'Test title'});
    if(path.pathname.endsWith('/check-runs'))return Response.json({total_count:1,check_runs:[{name:'Build',conclusion:'failure'}]});
    if(path.pathname.endsWith('/reviews'))return Response.json([{id:12,state:'APPROVED',body:'Comment fixture'}]);
    return new Response(null,{status:503});
  }});
  const snapshot=await github.watch(target);
  assert.equal(seen.length,4);
  assert.deepEqual(Object.keys(snapshot).sort(),['comments','conflict','reviews','revision','runFailures','runs','state']);
  assert.equal(snapshot.comments,3);assert.equal(snapshot.conflict,true);assert.equal(snapshot.runFailures,1);
  assert.equal(validPullWatch({enabled:true,snapshot,at:later,changes:[]}),true);
});

test('rate limits are signaled to the background watcher with a retry time',async()=>{
  const github=createGithubPullReview({fetch:async()=>new Response(null,{status:429,headers:{'retry-after':'120'}})});
  await assert.rejects(github.watch({repository:'fixture/sample',number:42}),
    error=>error instanceof GithubRateLimit&&error.retryAt>Date.now());
});
