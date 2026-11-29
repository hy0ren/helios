import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGithubPush } from '../src/harness/github-push.ts';
import { gitReview, prepareGithubBranchPush, prepareGithubPublishSource } from '../src/harness/git-review.ts';
import { writeGitHistory } from '../../app/tests/fixtures/git-history.mjs';

const packet=(value:string)=>(Buffer.byteLength(value)+4).toString(16).padStart(4,'0')+value;
const advertisement=(refs:string)=>new Response(packet('# service=git-receive-pack\n')+'0000'+refs+'0000',{
  headers:{'content-type':'application/x-git-receive-pack-advertisement'}
});

test('a single fast-forward sends a compare-and-swap Git command and verified pack', {skip:process.platform!=='darwin'}, async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-push-test-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'project'),scope={cwd,dirs:[],homeForTests:root};
  await mkdir(cwd);
  const git=(at:string,args:string[],input?:Buffer)=>execFileSync('/usr/bin/git',['-C',at,...args],{input,
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'}});
  git(cwd,['init','-q','-b','main']);
  const {ancestor,head,base}=await writeGitHistory(cwd,'main');
  const fixture=createGithubPush({token:async()=>'fixture-only',fetch:async(url,init)=>{
    const target=String(url);
    assert.equal(init?.redirect,'error');
    assert.equal(new Headers(init?.headers).get('authorization'),'Basic '+Buffer.from('x-access-token:fixture-only').toString('base64'));
    if(target==='https://github.com/fixture/test.git/info/refs?service=git-receive-pack'){
      return advertisement(packet(ancestor+' refs/heads/main\0report-status side-band-64k\n'));
    }
    assert.equal(target,'https://github.com/fixture/test.git/git-receive-pack');
    assert.equal(init?.method,'POST');
    const bytes=Buffer.from(await (init?.body as Blob).arrayBuffer());
    const command=packet(ancestor+' '+head+' refs/heads/main\0report-status\n')+'0000';
    assert.equal(bytes.subarray(0,command.length).toString(),command);
    assert.equal(bytes.subarray(command.length,command.length+4).toString(),'PACK');
    const mirror=join(root,'mirror');
    await mkdir(mirror);
    git(mirror,['init','--bare','-q']);
    git(mirror,['index-pack','--stdin'],bytes.subarray(command.length));
    assert.equal(git(mirror,['cat-file','-t',head]).toString().trim(),'commit');
    assert.throws(()=>git(mirror,['cat-file','-e',ancestor],undefined));
    return new Response(packet('unpack ok\n')+packet('ok refs/heads/main\n')+'0000',{
      headers:{'content-type':'application/x-git-receive-pack-result'}
    });
  }});
  await assert.rejects(prepareGithubBranchPush(scope,'main',head,base,[base]),/outside this local history/i);
  const remote=await fixture('fixture/test');
  const withPack=await prepareGithubBranchPush(scope,'main',head,ancestor,remote.branches.values());
  await withPack!(path=>remote.send('main',ancestor,head,path));
  await assert.rejects(fixture('../secret'),/configured GitHub/i);
  await writeGitHistory(cwd,'main',{'.env':'fixture secret\n'});
  const protectedHead=git(cwd,['rev-parse','HEAD']).toString().trim();
  await assert.rejects(prepareGithubBranchPush(scope,'main',protectedHead,ancestor,[ancestor]),/protected path/i);
  git(cwd,['config','core.hooksPath','custom-hooks']);
  await assert.rejects(prepareGithubBranchPush(scope,'main',protectedHead,null,[]),/custom Git hooks/i);
});

test('publishing adds origin without changing the branch or replacing a concurrent Git config edit', {skip:process.platform!=='darwin'}, async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-publish-source-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'project'),scope={cwd,dirs:[],homeForTests:root};
  await mkdir(cwd);
  const git=(...args:string[])=>execFileSync('/usr/bin/git',['-C',cwd,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8'
  }).trim();
  git('init','-q','-b','main');
  assert.equal((await gitReview(scope))?.canPublish,undefined);
  const {head}=await writeGitHistory(cwd,'main');
  assert.equal((await gitReview(scope))?.canPublish,true);
  const before=await prepareGithubPublishSource(scope);
  assert.equal(before.branch,'main');
  assert.equal(before.head,head);
  git('config','user.name','Concurrent editor');
  await assert.rejects(before.addOrigin('fixture/project'),/config|changed/i);
  assert.equal(git('remote'),'');
  const current=await prepareGithubPublishSource(scope);
  const lock=join(cwd,'.git/config.lock');
  await writeFile(lock,'Another Git process owns this lock');
  await assert.rejects(current.addOrigin('fixture/project'),/locked/i);
  assert.equal(await readFile(lock,'utf8'),'Another Git process owns this lock');
  await rm(lock);
  await current.addOrigin('fixture/project');
  assert.equal(git('config','--get','remote.origin.url'),'https://github.com/fixture/project.git');
  assert.equal(git('config','--get','remote.origin.fetch'),'+refs/heads/*:refs/remotes/origin/*');
  assert.equal(git('config','--get','user.name'),'Concurrent editor');
  assert.equal(git('rev-parse','HEAD'),head);
  assert.equal((await gitReview(scope))?.canPublish,undefined);
  await assert.rejects(prepareGithubPublishSource(scope),/existing|remote/i);
});
