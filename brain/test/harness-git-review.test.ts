import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { link, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureGitCheckpoint, createGitWorktree, gitReview, linkedProjectRoot, prepareCheckpointRestore, prepareGitBranchSwitch, prepareGitInit, prepareWorktreeRemoval, stagedGitCommit, updateGitIndex } from '../src/harness/git-review.ts';
import { writeGitHistory, writeGitWorktree } from '../../app/tests/fixtures/git-history.mjs';

test('branch switch preserves local files, rejects stale approval and refuses to overwrite edits', {skip:process.platform!=='darwin'}, async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-switch-test-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'project'), scope={cwd,dirs:[],homeForTests:root};
  const git=(...args:string[])=>execFileSync('/usr/bin/git',['-C',cwd,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8',
  }).trim();
  await mkdir(cwd);
  git('init','-q','-b','feature');
  const history=await writeGitHistory(cwd,'feature');
  git('read-tree','--reset','-u',history.head);
  git('branch','target',history.base);
  await assert.rejects(prepareGitBranchSwitch(scope,'refs/heads/feature~1'),/existing local Git branch/i);
  await writeFile(join(cwd,'keep.txt'),'Keep local draft\n');
  git('add','--','keep.txt');
  const task=await prepareGitBranchSwitch(scope,'refs/heads/target');
  assert.equal(task.current,'feature');
  assert.deepEqual(task.paths,['readme.txt']);
  await writeFile(join(cwd,'other.txt'),'Change since preview\n');
  await assert.rejects(task.switch(task.revision,async()=>assert.fail('stale approval')),/checkout changed/i);
  await writeFile(join(cwd,'readme.txt'),'Do not overwrite me\n');
  const conflict=await prepareGitBranchSwitch(scope,'refs/heads/target');
  await assert.rejects(conflict.switch(conflict.revision,async()=>{}),/could not switch/i);
  assert.equal(git('branch','--show-current'),'feature');
  assert.equal(await readFile(join(cwd,'readme.txt'),'utf8'),'Do not overwrite me\n');
  await writeFile(join(cwd,'readme.txt'),'branch-only version\n');
  const clean=await prepareGitBranchSwitch(scope,'refs/heads/target');
  assert.deepEqual(await clean.switch(clean.revision,async()=>{}),{branch:'target',head:history.base});
  assert.equal(await readFile(join(cwd,'readme.txt'),'utf8'),'base-only version\n');
  assert.equal(await readFile(join(cwd,'keep.txt'),'utf8'),'Keep local draft\n');
  assert.equal(git('show',':keep.txt'),'Keep local draft');
  assert.equal(await readFile(join(cwd,'other.txt'),'utf8'),'Change since preview\n');
  await createGitWorktree(scope,{name:'occupied',start:'refs/heads/feature',attach:true});
  await assert.rejects(prepareGitBranchSwitch(scope,'refs/heads/feature'),/checked out in another worktree/i);
});

test('creating a branch keeps staged, unstaged and untracked edits and rechecks its review', {skip:process.platform!=='darwin'}, async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-create-branch-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'project'),scope={cwd,dirs:[],homeForTests:root};
  await mkdir(cwd);
  const git=(...args:string[])=>execFileSync('/usr/bin/git',['-C',cwd,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8',
  }).trim();
  git('init','-q','-b','feature');
  const {head}=await writeGitHistory(cwd,'feature');
  git('read-tree','--reset','-u',head);
  await writeFile(join(cwd,'readme.txt'),'staged edit\n');
  git('add','readme.txt');
  await writeFile(join(cwd,'readme.txt'),'working edit\n');
  await writeFile(join(cwd,'scratch.txt'),'untracked edit\n');
  await assert.rejects(prepareGitBranchSwitch(scope,'refs/heads/bad..name',true),/valid/i);
  await assert.rejects(prepareGitBranchSwitch(scope,'refs/heads/feature',true),/exists|conflict/i);
  await assert.rejects(prepareGitBranchSwitch(scope,'refs/heads/feature/nested',true),/exists|conflict/i);
  const stale=await prepareGitBranchSwitch(scope,'refs/heads/new/topic',true);
  assert.equal(stale.creating,true);
  assert.equal(stale.from,head);
  assert.deepEqual(stale.paths,[]);
  await writeFile(join(cwd,'another.txt'),'new file\n');
  await assert.rejects(stale.switch(stale.revision,async()=>assert.fail('stale approval')),/changed/i);
  const raced=await prepareGitBranchSwitch(scope,'refs/heads/raced',true);
  await assert.rejects(raced.switch(raced.revision,async()=>{git('branch','raced');}),/exists|conflict|changed/i);
  const task=await prepareGitBranchSwitch(scope,'refs/heads/new/topic',true);
  assert.deepEqual(await task.switch(task.revision,async()=>{}),{branch:'new/topic',head});
  assert.equal(git('show',':readme.txt'),'staged edit');
  assert.equal(await readFile(join(cwd,'readme.txt'),'utf8'),'working edit\n');
  assert.equal(await readFile(join(cwd,'scratch.txt'),'utf8'),'untracked edit\n');
  assert.equal(git('branch','--show-current'),'new/topic');
  assert.throws(()=>git('config','--get','branch.new/topic.merge'));
});

test('Git initialization reviews an existing folder and leaves its files unstaged', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(),'helios-git-init-')));
  t.after(() => rm(root,{recursive:true,force:true}));
  const cwd = join(root,'project'), scope = {cwd,dirs:[],homeForTests:root};
  await mkdir(cwd);
  await writeFile(join(cwd,'README.md'),'Existing file\n');
  await writeFile(join(cwd,'.env'),'private fixture\n');
  const approve = async()=>{};
  const plan = await prepareGitInit(scope);
  assert.equal(plan.path,cwd);
  assert.equal(plan.branch,'main');
  assert.equal(await gitReview(scope),null);
  await assert.rejects(plan.initialize('0'.repeat(64),approve),/changed|review/i);
  await plan.initialize(plan.revision,approve);
  assert.equal(await readFile(join(cwd,'.git/HEAD'),'utf8'),'ref: refs/heads/main\n');
  assert.equal(await readFile(join(cwd,'README.md'),'utf8'),'Existing file\n');
  assert.equal(await readFile(join(cwd,'.env'),'utf8'),'private fixture\n');
  assert.deepEqual((await gitReview(scope))?.files,[{path:'README.md',staged:'?',working:'?'}]);
  await updateGitIndex(scope,'README.md','stage');
  assert.equal((await gitReview(scope))?.files[0]?.staged,'A');
  for (const [key,value] of [['user.name','Helios Fixture'],['user.email','helios@example.test']]) {
    execFileSync('/usr/bin/git',['-C',cwd,'config','--local',key,value],{
      env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'}
    });
  }
  const preview=await stagedGitCommit(scope,'Initial commit');
  assert.deepEqual(preview.files,['README.md']);
  const {commit}=await stagedGitCommit(scope,preview.message,{revision:preview.revision,approve:async()=>{}});
  assert.equal(await readFile(join(cwd,'.git/refs/heads/main'),'utf8'),commit+'\n');
  await assert.rejects(plan.initialize(plan.revision,approve),/already|changed/i);
  const nested = join(cwd,'nested');
  await mkdir(nested);
  await assert.rejects(prepareGitInit({cwd:nested,dirs:[]}),/already|inside/i);
  await assert.rejects(prepareGitInit({cwd:root,dirs:[],protectedPaths:[nested]}),/protected/i);
  const other = join(root,'other');
  await mkdir(other);
  await symlink(join(cwd,'.git'),join(other,'.git'));
  await assert.rejects(prepareGitInit({cwd:other,dirs:[]}),/already|Git metadata/i);
  const concurrent = join(root,'concurrent');
  await mkdir(concurrent);
  const stale = await prepareGitInit({cwd:concurrent,dirs:[]});
  await assert.rejects(stale.initialize(stale.revision,async()=>{
    await mkdir(join(concurrent,'.git'));
    await writeFile(join(concurrent,'.git','sentinel'),'someone else created this');
  }),/already|destination/i);
  assert.equal(await readFile(join(concurrent,'.git/sentinel'),'utf8'),'someone else created this');

  const replaced = join(root,'replaced'), original = join(root,'original');
  await mkdir(replaced);
  const moved = await prepareGitInit({cwd:replaced,dirs:[]});
  await assert.rejects(moved.initialize(moved.revision,async()=>{
    await rename(replaced,original);
    await mkdir(replaced);
  }),/prepare|changed/i);
  for (const folder of [replaced,original]) {
    await assert.rejects(readFile(join(folder,'.git/HEAD')),{code:'ENOENT'});
  }
});

test('Git review reads staged, working and untracked changes inside the project', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-git-review-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  await mkdir(cwd);
  await mkdir(join(root, 'outside'));
  const scope = { cwd, dirs: [], protectedPaths: [join(cwd, 'private')] };
  const git = (...args: string[]) => execFileSync('/usr/bin/git', ['-C', cwd, ...args], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  assert.equal(await gitReview(scope), null);
  git('init', '-q', '-b', 'review-fixture');
  await writeFile(join(cwd, 'file name.txt'), 'staged fixture\n');
  await writeFile(join(cwd, '.env'), 'PROTECTED_SENTINEL\n');
  await mkdir(join(cwd, 'private'));
  await writeFile(join(cwd, 'private', 'note.txt'), 'PROTECTED_SENTINEL\n');
  git('add', '--', 'file name.txt', '.env', 'private/note.txt');
  await writeFile(join(cwd, 'file name.txt'), 'working fixture\n');
  await writeFile(join(cwd, ':literal.txt'), 'new fixture\n');
  await writeFile(join(cwd, '.gitignore'), 'ignored.txt\n');
  await writeFile(join(cwd, 'ignored.txt'), 'IGNORED_SENTINEL\n');
  const hook = join(cwd, '.git', 'fsmonitor');
  await writeFile(hook, '#!/bin/sh\ntouch ran-helper\n', { mode: 0o700 });
  git('config', 'core.fsmonitor', hook);
  git('config', 'diff.external', hook);
  await writeFile(join(root, 'outside', 'file.txt'), 'OUTSIDE_SENTINEL');
  await symlink(join(root, 'outside'), join(cwd, 'escape'));
  const before = await readFile(join(cwd, '.git/index'));
  const status = await gitReview(scope);
  assert.equal(status?.branch, 'review-fixture');
  assert.deepEqual(status?.files.find(f => f.path === 'file name.txt'), { path: 'file name.txt', staged: 'A', working: 'M' });
  assert.deepEqual(status?.files.find(f => f.path === ':literal.txt'), { path: ':literal.txt', staged: '?', working: '?' });
  for (const path of ['.env', 'private/note.txt', 'ignored.txt']) assert.ok(!status?.files.some(f => f.path === path));
  assert.match((await gitReview(scope, { path: 'file name.txt', kind: 'staged' }))!.patch!, /^\+staged fixture$/m);
  assert.match((await gitReview(scope, { path: 'file name.txt', kind: 'working' }))!.patch!, /^\+working fixture$/m);
  assert.match((await gitReview(scope, { path: ':literal.txt', kind: 'untracked' }))!.patch!, /^\+new fixture$/m);
  for (const path of ['../outside/file.txt', 'escape/file.txt', '.env', 'private/note.txt', '.git/config']) {
    await assert.rejects(gitReview(scope, { path, kind: 'staged' }), /outside|invalid/i);
  }
  await assert.rejects(gitReview(scope, { path: 'ignored.txt', kind: 'untracked' }), /not untracked/i);
  await assert.rejects(readFile(join(cwd, 'ran-helper')), { code: 'ENOENT' });
  assert.deepEqual(await readFile(join(cwd, '.git/index')), before);
});

test('Git staging updates exactly one index entry and leaves working files and other worktrees alone', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(),'helios-index-')));
  t.after(() => rm(root,{recursive:true,force:true}));
  const cwd = join(root,'repo'), scope = {cwd,dirs:[]};
  await mkdir(cwd);
  const git = (at: string,...args: string[]) => execFileSync('/usr/bin/git',['-C',at,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8'
  });
  git(cwd,'init','-q','-b','main');
  const added = ':hello there.txt';
  await writeFile(join(cwd,added),'initial\n');
  await writeFile(join(cwd,'other.txt'),'unrelated\n');
  await writeFile(join(cwd,'.env'),'protected\n');
  await assert.rejects(updateGitIndex(scope,'.env','stage'),/protected|outside|invalid/i);
  await updateGitIndex(scope,'other.txt','stage');
  await updateGitIndex(scope,added,'stage');
  assert.equal(git(cwd,'show',':'+added),'initial\n');
  await writeFile(join(cwd,added),'edited after staging\n');
  await updateGitIndex(scope,added,'unstage');
  assert.equal(git(cwd,'ls-files'),'other.txt\n');
  assert.equal(await readFile(join(cwd,added),'utf8'),'edited after staging\n');
  await assert.rejects(updateGitIndex(scope,added,'unstage'),/staged|refresh/i);

  await writeGitHistory(cwd,'main');
  const {path:linked} = await createGitWorktree(scope,{name:'linked',start:'HEAD',branch:'linked'});
  const linkedScope = {cwd:linked,dirs:[]};
  const name = 'readme.txt';
  await writeFile(join(linked,name),'staged edit\n');
  await updateGitIndex(linkedScope,name,'stage');
  await writeFile(join(linked,name),'working edit\n');
  await updateGitIndex(linkedScope,name,'unstage');
  assert.equal(git(linked,'show',':'+name),'branch-only version\n');
  assert.equal(await readFile(join(linked,name),'utf8'),'working edit\n');
  assert.equal(git(cwd,'ls-files'),'other.txt\n');
  await rm(join(linked,name));
  await updateGitIndex(linkedScope,name,'stage');
  assert.equal(git(linked,'ls-files'),'');
  await updateGitIndex(linkedScope,name,'unstage');
  assert.equal(git(linked,'ls-files'),name+'\n');
  await assert.rejects(readFile(join(linked,name)),{code:'ENOENT'});
  await mkdir(join(linked,name));
  await writeFile(join(linked,name,'nested.txt'),'nested file\n');
  await updateGitIndex(linkedScope,name,'stage');
  assert.equal(git(linked,'ls-files'),'');
  await updateGitIndex(linkedScope,name,'unstage');
  assert.equal(git(linked,'ls-files'),name+'\n');
  assert.equal(await readFile(join(linked,name,'nested.txt'),'utf8'),'nested file\n');
  await mkdir(join(linked,'folder'));
  await writeFile(join(linked,'folder','.env'),'do not stage\n');
  await assert.rejects(updateGitIndex(linkedScope,'folder','stage'),/file|outside|invalid/i);
  await symlink(join(cwd,'.env'),join(linked,'escape.txt'));
  await assert.rejects(updateGitIndex(linkedScope,'escape.txt','stage'),/protected|outside|invalid/i);
  await link(join(cwd,'.env'),join(linked,'hard.txt'));
  await assert.rejects(updateGitIndex(linkedScope,'hard.txt','stage'),/hard links/i);
  await writeFile(join(linked,'note.txt'),'note\n');
  await symlink('note.txt',join(linked,'note-link'));
  await updateGitIndex(linkedScope,'note-link','stage');
  assert.equal(git(linked,'show',':note-link'),'note.txt');
  await updateGitIndex(linkedScope,'note-link','unstage');
  const sentinel = join(root,'filter-ran');
  git(cwd,'config','filter.fixture.clean','touch '+sentinel+' && cat');
  git(cwd,'config','filter.fixture.required','true');
  await writeFile(join(linked,'.gitattributes'),'filtered.txt filter=fixture\n');
  await writeFile(join(linked,'filtered.txt'),'filtered\n');
  await assert.rejects(updateGitIndex(linkedScope,'filtered.txt','stage'),/update this Git index/i);
  await assert.rejects(realpath(sentinel),{code:'ENOENT'});
  assert.equal(git(linked,'ls-files'),name+'\n');
});

test('Git stages and unstages a single reviewed hunk without touching the checkout', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-hunks-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'), scope = { cwd, dirs: [] };
  const git = (...args: string[]) => execFileSync('/usr/bin/git', ['-C', cwd, ...args], {
    env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' }, encoding: 'utf8'
  });
  await mkdir(cwd);
  git('init', '-q', '-b', 'main');
  const path = 'sample with spaces.txt';
  const lines = Array.from({length:32}, (_, i) => `Line ${i + 1}`);
  const contents = (rows: string[]) => rows.join('\n');
  const first = [...lines.slice(0, 2), 'First insertion', ...lines.slice(2)];
  const second = [...lines.slice(0, 30), 'Second edit', ...lines.slice(31)];
  const both = [...first.slice(0, 31), ...second.slice(30)];
  const {head} = await writeGitHistory(cwd, 'main', {[path]: contents(lines), 'other.txt': 'original\n'});
  git('read-tree', head);
  git('checkout-index', '-a');
  await writeFile(join(cwd, path), contents(both));
  const formatting = '   Line     1';
  await writeFile(join(cwd, path), contents([formatting, ...lines.slice(1)]));
  assert.equal((await gitReview(scope,{path,kind:'working',ignoreWhitespace:true}))?.patch,'');
  await writeFile(join(cwd, path), contents([formatting, ...both.slice(1)]));
  const filtered = await gitReview(scope,{path,kind:'working',ignoreWhitespace:true});
  assert.match(filtered!.patch,/^\+Second edit$/m);
  assert.doesNotMatch(filtered!.patch,/^\+ +Line +1$/m);
  assert.equal(filtered!.hunkRevision,undefined);
  assert.match((await gitReview(scope,{path,kind:'working'}))!.patch,/^\+ +Line +1$/m);
  await writeFile(join(cwd, path), contents(both));
  await writeFile(join(cwd, 'other.txt'), 'unrelated edit\n');
  git('add', '--', 'other.txt');
  git('update-index', '--split-index');

  const working = (await gitReview(scope, {path, kind: 'working'}))!;
  assert.match(working.hunkRevision!, /^[a-f0-9]{64}$/);
  const lock = join(cwd,'.git/index.lock');
  await writeFile(lock,'another Git process');
  await assert.rejects(updateGitIndex(scope, path, 'stage', {revision: working.hunkRevision!, index: 1}), /refresh/i);
  assert.equal(await readFile(lock,'utf8'),'another Git process');
  assert.equal(git('show', ':' + path), contents(lines));
  await rm(lock);
  await updateGitIndex(scope, path, 'stage', {revision: working.hunkRevision!, index: 1});
  assert.equal(git('show', ':' + path), contents(second));
  await assert.rejects(updateGitIndex(scope, path, 'stage', {revision: working.hunkRevision!, index: 0}), /refresh/i);
  await updateGitIndex(scope, path, 'stage');
  const staged = (await gitReview(scope, {path, kind: 'staged'}))!;
  await updateGitIndex(scope, path, 'unstage', {revision: staged.hunkRevision!, index: 1});
  assert.equal(git('show', ':' + path), contents(first));
  assert.equal(await readFile(join(cwd, path), 'utf8'), contents(both));
  assert.equal(git('show', ':other.txt'), 'unrelated edit\n');
  assert.equal(git('rev-parse', 'HEAD').trim(), head);
  await writeFile(join(cwd, path), contents([formatting, ...both.slice(1)]));
  await updateGitIndex(scope,path,'stage');
  const stagedFiltered = await gitReview(scope,{path,kind:'staged',ignoreWhitespace:true});
  assert.match(stagedFiltered!.patch,/^\+Second edit$/m);
  assert.doesNotMatch(stagedFiltered!.patch,/^\+ +Line +1$/m);
  assert.equal(stagedFiltered!.hunkRevision,undefined);
  await writeFile(join(cwd,'new.txt'),'new file\n');
  await updateGitIndex(scope,'new.txt','stage');
  assert.equal((await gitReview(scope,{path:'new.txt',kind:'staged'}))!.hunkRevision,undefined);
});

test('local commits advance the approved branch with exactly its staged snapshot', { skip: process.platform !== 'darwin' }, async t => {
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-commit-test-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'repo'), scope={cwd,dirs:[],homeForTests:root};
  await mkdir(cwd);
  const git=(at:string,...args:string[])=>execFileSync('/usr/bin/git',['-C',at,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8'
  });
  git(cwd,'init','-q','-b','main');
  await writeFile(join(root,'.gitconfig'),'[user]\n  name = Helios Fixture\n  email = helios@example.test\n');
  const file=join(cwd,'fixture.txt'), message='Add the first file\n\nOne exact staged snapshot.';
  await writeFile(file,'staged snapshot\n');
  await updateGitIndex(scope,'fixture.txt','stage');
  const first=await stagedGitCommit(scope,message);
  assert.equal(first.branch,'main');
  assert.equal(first.author,'Helios Fixture <helios@example.test>');
  assert.deepEqual(first.files,['fixture.txt']);
  await writeFile(file,'new staged snapshot\n');
  await updateGitIndex(scope,'fixture.txt','stage');
  await writeFile(join(cwd,'intent.txt'),'intent only\n');
  git(cwd,'add','--intent-to-add','--','intent.txt');
  git(cwd,'update-index','--split-index');
  const approve=async()=>{};
  await assert.rejects(stagedGitCommit(scope,message,{revision:first.revision,approve}),/snapshot or branch changed/i);
  const preview=await stagedGitCommit(scope,message);
  await writeFile(file,'working file stays intact\n');
  const before=await readFile(join(cwd,'.git/index'));
  const {commit}=await stagedGitCommit(scope,message,{revision:preview.revision,approve});
  assert.equal(git(cwd,'rev-parse','HEAD').trim(),commit);
  assert.equal(git(cwd,'log','-1','--format=%B').trim(),message);
  assert.equal(git(cwd,'show','HEAD:fixture.txt'),'new staged snapshot\n');
  assert.equal(git(cwd,'ls-tree','--name-only','HEAD'),'fixture.txt\n');
  assert.equal(await readFile(file,'utf8'),'working file stays intact\n');
  assert.deepEqual(await readFile(join(cwd,'.git/index')),before);
  const {path:linked}=await createGitWorktree(scope,{name:'linked',branch:'linked',start:'HEAD'});
  const linkedScope={...scope,cwd:linked};
  await writeFile(join(linked,'fixture.txt'),'linked changes\n');
  await updateGitIndex(linkedScope,'fixture.txt','stage');
  const hooksFile=join(cwd,'.git/hooks/pre-commit');
  await writeFile(hooksFile,'#!/bin/sh\nexit 1\n',{mode:0o700});
  await assert.rejects(stagedGitCommit(linkedScope,'Linked'),/commit hooks/i);
  await rm(hooksFile);
  git(cwd,'config','commit.gpgsign','true');
  await assert.rejects(stagedGitCommit(linkedScope,'Linked'),/signed commits/i);
  git(cwd,'config','--unset','commit.gpgsign');
  const global=join(root,'.gitconfig');
  const globalConfig=await readFile(global,'utf8'), externalConfig=join(root,'required-signing.conf');
  await writeFile(externalConfig,'[commit]\n  gpgsign = true\n');
  await writeFile(global,globalConfig+'[include]\n  path = '+externalConfig+'\n');
  await assert.rejects(stagedGitCommit(linkedScope,'Linked'),/read|author|committer|config|signed/i);
  await writeFile(global,globalConfig);
  const oldLinkedPreview=await stagedGitCommit(linkedScope,'Linked');
  await assert.rejects(stagedGitCommit(linkedScope,'Linked',{revision:oldLinkedPreview.revision,approve:async()=>{
    await writeFile(join(linked,'fixture.txt'),'updated during confirmation\n');
    await updateGitIndex(linkedScope,'fixture.txt','stage');
  }}),/staged snapshot or branch changed/i);
  assert.equal(git(linked,'rev-parse','HEAD').trim(),commit);
  const linkedPreview=await stagedGitCommit(linkedScope,'Linked');
  const linkedResult=await stagedGitCommit(linkedScope,'Linked',{revision:linkedPreview.revision,approve});
  assert.equal(git(linked,'rev-parse','HEAD').trim(),linkedResult.commit);
  assert.equal(git(cwd,'rev-parse','HEAD').trim(),commit);
  assert.equal(git(linked,'rev-parse','HEAD^').trim(),commit);
  await assert.rejects(stagedGitCommit(linkedScope,'Empty'),/stage at least one file/i);
  await writeFile(join(linked,'.env'),'fixture secret\n');
  git(linked,'add','--','.env');
  await assert.rejects(stagedGitCommit(linkedScope,'Protected'),/protected path/i);
});

test('checkpoint restore verifies the staged, working, and new files before applying the saved state', { skip:process.platform!=='darwin' }, async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-restore-test-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const cwd=join(root,'repo'), scope={cwd,dirs:[]};
  await mkdir(cwd);
  const git=(...args:string[])=>execFileSync('/usr/bin/git',['-C',cwd,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1'},encoding:'utf8'
  });
  git('init','-q','-b','main');
  const savedBinary=Buffer.from([0,255,13,0,75]);
  const {head,base}=await writeGitHistory(cwd,'main',{'checkpoint.bin':savedBinary});
  git('read-tree',head);
  git('checkout-index','-a');
  await writeFile(join(cwd,'readme.txt'),'saved staged\n');
  git('add','--','readme.txt');
  await writeFile(join(cwd,'readme.txt'),'saved working\n');
  await writeFile(join(cwd,'saved.txt'),'new at the checkpoint\n');
  const saved=await captureGitCheckpoint(scope);
  await writeFile(join(cwd,'readme.txt'),'current staged\n');
  git('add','--','readme.txt');
  await writeFile(join(cwd,'readme.txt'),'current working\n');
  await rm(join(cwd,'saved.txt'));
  await writeFile(join(cwd,'later.txt'),'new after the checkpoint\n');
  const current=await captureGitCheckpoint(scope);
  const preview=await prepareCheckpointRestore(scope,saved);
  assert.deepEqual(preview.paths,['later.txt','readme.txt','saved.txt']);
  assert.deepEqual(await captureGitCheckpoint(scope),current);
  await writeFile(join(cwd,'later.txt'),'changed after preview\n');
  await assert.rejects(preview.restore(preview.revision,async()=>assert.fail('stale restore saved a recovery copy')),/checkout changed/i);
  await writeFile(join(cwd,'later.txt'),'new after the checkpoint\n');
  await writeFile(join(cwd,'.git/info/exclude'),'saved.txt\n');
  await writeFile(join(cwd,'saved.txt'),'ignored file stays\n');
  await assert.rejects(prepareCheckpointRestore(scope,saved),/ignored or uncaptured/i);
  await rm(join(cwd,'saved.txt'));
  const ready=await prepareCheckpointRestore(scope,saved);
  let backedUp=false;
  await ready.restore(ready.revision,async recovery=>{
    assert.deepEqual(recovery,current);
    backedUp=true;
  });
  assert.ok(backedUp);
  assert.equal(git('rev-parse','HEAD').trim(),head);
  assert.equal(git('show',':readme.txt'),'saved staged\n');
  assert.equal(await readFile(join(cwd,'readme.txt'),'utf8'),'saved working\n');
  assert.equal(await readFile(join(cwd,'saved.txt'),'utf8'),'new at the checkpoint\n');
  await assert.rejects(readFile(join(cwd,'later.txt')),{code:'ENOENT'});
  await writeFile(join(cwd,'.git/info/exclude'),'');
  await writeFile(join(cwd,'.git/refs/heads/main'),base+'\n');
  git('read-tree',base);
  git('checkout-index','-af');
  await rm(join(cwd,'checkpoint.bin'));
  await rm(join(cwd,'saved.txt'));
  await writeFile(join(cwd,'later.txt'),'recover after restoring an older commit\n');
  const original=await captureGitCheckpoint(scope);
  const historical=await prepareCheckpointRestore(scope,saved);
  assert.equal(historical.currentCommit,base);
  assert.equal(historical.commit,head);
  assert.deepEqual(historical.paths,['checkpoint.bin','later.txt','readme.txt','saved.txt']);
  assert.deepEqual(historical.stagedPaths,['checkpoint.bin','readme.txt']);
  await historical.restore(historical.revision,async recovery=>assert.deepEqual(recovery,original));
  assert.equal(git('rev-parse','HEAD').trim(),base);
  assert.equal(git('show',':readme.txt'),'saved staged\n');
  assert.equal(await readFile(join(cwd,'readme.txt'),'utf8'),'saved working\n');
  assert.deepEqual(await readFile(join(cwd,'checkpoint.bin')),savedBinary);
  assert.equal(await readFile(join(cwd,'saved.txt'),'utf8'),'new at the checkpoint\n');
  const undo=await prepareCheckpointRestore(scope,original);
  await undo.restore(undo.revision,async()=>{});
  assert.deepEqual(await captureGitCheckpoint(scope),original);
  assert.equal(git('rev-parse','HEAD').trim(),base);
  const protectedCommit=await writeGitHistory(cwd,'guard',{'.env':'fixture protected\n'});
  await assert.rejects(prepareCheckpointRestore(scope,{...saved,commit:protectedCommit.head}),/protected path/i);
});

test('branch comparison uses the merge base, pins the patch list and refuses protected paths', { skip: process.platform !== 'darwin' }, async t => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'helios-git-compare-')));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const scope = { cwd, dirs: [], protectedPaths: [join(cwd, 'private')] };
  execFileSync('/usr/bin/git', ['-C', cwd, 'init', '-q', '-b', 'feature'], { env: { PATH: '/usr/bin:/bin', HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' } });
  const { ancestor, base: baseCommit, head } = await writeGitHistory(cwd, 'feature', {
    '.env': 'PROTECTED_SENTINEL\n',
    'blocked[1].txt': 'OUTSIDE_SENTINEL\n',
    'blocked1.txt': 'visible neighbor\n',
    ':asset.bin': Buffer.from([0, 1, 2, 255]),
  });
  await symlink('/dev/null', join(cwd, 'blocked[1].txt'));
  await writeFile(join(cwd, 'readme.txt'), 'working version\n');
  const base = 'refs/remotes/origin/main';
  assert.deepEqual((await gitReview(scope))?.bases, ['refs/heads/feature', base]);
  const result = await gitReview(scope, { base });
  assert.deepEqual(result?.files, [
    { path: ':asset.bin', status: 'A' }, { path: 'blocked1.txt', status: 'A' },
    { path: 'blocked[1].txt', status: 'A' }, { path: 'readme.txt', status: 'M' }
  ]);
  assert.equal(result?.revision, `${ancestor}.${head}`);
  const request = { base, revision: result!.revision, path: 'readme.txt' };
  const patch = (await gitReview(scope, request))?.patch;
  assert.match(patch!, /^-shared version$/m);
  assert.match(patch!, /^\+branch-only version$/m);
  assert.doesNotMatch(patch!, /base-only|working version/);
  assert.deepEqual(await gitReview(scope,{...request,snapshot:true}),{commit:head,text:'branch-only version\n'});
  const exportQuery = { base, revision: result!.revision, exportPatch: true } as const;
  const exported = await gitReview(scope, exportQuery);
  assert.equal(exported?.omitted, true);
  assert.match(exported!.patch, /GIT binary patch/);
  assert.match(exported!.patch, /^\+visible neighbor$/m);
  assert.match(exported!.patch, /^\+branch-only version$/m);
  assert.doesNotMatch(exported!.patch, /\.env|blocked\[1\]|SENTINEL|base-only|working version/);
  assert.deepEqual(await gitReview(scope, { commit: head, base, exportPatch: true }), exported);
  await writeFile(join(cwd, 'readme.txt'), 'shared version\n');
  execFileSync('/usr/bin/git', ['-C', cwd, 'apply', '--check', '-'], { input: exported!.patch });
  await assert.rejects(gitReview(scope, { base: '--output=elsewhere' }), /invalid/i);
  await assert.rejects(gitReview(scope, { ...request, path: 'private/note.txt' }), /outside/i);
  await writeFile(join(cwd, '.git', 'refs', 'heads', 'feature'), baseCommit + '\n');
  await assert.rejects(gitReview(scope, request), /refresh/i);
  await assert.rejects(gitReview(scope,{...request,snapshot:true}),/refresh/i);
  await assert.rejects(gitReview(scope, exportQuery), /refresh/i);
});

test('commit review lists branch history and shows individual first-parent patches', { skip: process.platform !== 'darwin' }, async t => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'helios-git-commits-')));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const scope = { cwd, dirs: [] };
  execFileSync('/usr/bin/git', ['-C', cwd, 'init', '-q', '-b', 'feature'], { env: { PATH: '/usr/bin:/bin', HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' } });
  assert.deepEqual(await gitReview(scope, { commits: true }), { commits: [] });
  const { ancestor, base: baseCommit, head, merged } = await writeGitHistory(cwd, 'feature');
  execFileSync('/usr/bin/git', ['-C', cwd, 'remote', 'add', 'origin', 'git@github.com:Owner/Fixture.git']);
  const link = 'https://github.com/owner/fixture/commit/' + baseCommit;
  assert.deepEqual(await gitReview(scope, { link }), { commit: baseCommit, files: [{ path: 'readme.txt', status: 'M' }] });
  assert.match((await gitReview(scope, { link, path: 'readme.txt', revision: baseCommit }))!.patch, /^\+base-only version$/m);
  assert.deepEqual(await gitReview(scope,{link,path:'readme.txt',revision:baseCommit,snapshot:true}),{commit:baseCommit,text:'base-only version\n'});
  assert.match((await gitReview(scope, { link, revision: baseCommit, exportPatch: true }))!.patch, /^\+base-only version$/m);
  await assert.rejects(gitReview(scope, { link, revision: head, exportPatch: true }), /refresh/i);
  await assert.rejects(gitReview(scope, { link, path: 'readme.txt', revision: head }), /refresh/i);
  assert.equal(await gitReview(scope, { link: link.replace('/fixture/', '/other/') }), null);
  assert.equal(await gitReview(scope, { link: 'https://github.com/owner/fixture/commit/' + 'a'.repeat(40) }), null);
  await assert.rejects(gitReview(scope, { link, path: '.env', revision: baseCommit }), /outside/i);
  for (const [remote, prefix] of [
    ['ssh://git@gitlab.com/owner/group/fixture.git', 'https://gitlab.com/owner/group/fixture/-/commit/'],
    ['https://bitbucket.org/owner/fixture.git', 'https://bitbucket.org/owner/fixture/commits/'],
  ]) {
    execFileSync('/usr/bin/git', ['-C', cwd, 'remote', 'set-url', 'origin', remote]);
    assert.equal((await gitReview(scope, { link: prefix + baseCommit.slice(0,12) }))?.commit, baseCommit);
  }
  const base = 'refs/remotes/origin/main';
  await writeFile(join(cwd, 'readme.txt'), 'working version\n');
  assert.deepEqual((await gitReview(scope, { commits: true, base }))?.commits.map(c => c.id), [head]);
  assert.deepEqual((await gitReview(scope, { commits: true }))?.commits.map(c => c.id), [head, ancestor]);
  assert.deepEqual(await gitReview(scope, { commit: ancestor }), { files: [{ path: 'readme.txt', status: 'A' }] });
  assert.match((await gitReview(scope, { commit: ancestor, path: 'readme.txt' }))!.patch, /^\+shared version$/m);
  assert.match((await gitReview(scope, { commit: ancestor, exportPatch: true }))!.patch, /^\+shared version$/m);
  const patch = (await gitReview(scope, { commit: head, path: 'readme.txt', base }))!.patch;
  assert.match(patch, /^\+branch-only version$/m);
  assert.doesNotMatch(patch, /working version/);
  assert.deepEqual(await gitReview(scope,{commit:head,path:'readme.txt',base,snapshot:true}),{commit:head,text:'branch-only version\n'});
  await assert.rejects(gitReview(scope,{commit:head,path:'.env',snapshot:true}),/outside/i);
  await assert.rejects(gitReview(scope,{commit:head,path:'missing.txt',snapshot:true}),/changed in this commit/i);
  await assert.rejects(gitReview(scope, { commit: baseCommit }), /recent commits/i);
  await assert.rejects(gitReview(scope, { commit: 'HEAD~1' }), /invalid/i);
  await assert.rejects(gitReview(scope, { commit: head, path: '.env' }), /outside/i);
  await assert.rejects(gitReview(scope, { commit: head, path: 'missing.txt' }), /changed in this commit/i);
  await writeFile(join(cwd, '.git', 'refs', 'heads', 'feature'), merged + '\n');
  const mergePatch = (await gitReview(scope, { commit: merged, path: 'readme.txt' }))!.patch;
  assert.match(mergePatch, /^-branch-only version$/m);
  assert.match(mergePatch, /^\+merged version$/m);
  assert.doesNotMatch(mergePatch, /base-only version/);
});

test('Git review follows reciprocal worktree metadata and uses the linked checkout’s own index', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-linked-review-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repo = join(root, 'repo'), cwd = join(root, 'linked');
  const git = (at: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', at, ...args], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  await mkdir(repo);
  git(repo, 'init', '-q', '-b', 'primary');
  await writeGitHistory(repo, 'linked-branch', { '.env': 'PROTECTED_SENTINEL\n' });
  const gitDir = await writeGitWorktree(repo, cwd, 'linked-branch');
  const inspect = () => gitReview({cwd:repo,dirs:[]}, {worktrees:true,checkout:cwd,cleanup:true});
  await writeFile(join(repo, 'primary-only.txt'), 'PRIMARY_SENTINEL\n');
  await writeFile(join(cwd, 'readme.txt'), 'staged in linked checkout\n');
  git(cwd, 'add', '--', 'readme.txt');
  await writeFile(join(cwd, 'readme.txt'), 'working in linked checkout\n');
  const index = await readFile(join(gitDir, 'index'));
  const scope = { cwd, dirs: [] };
  assert.equal(await linkedProjectRoot(scope), repo);
  assert.equal(await linkedProjectRoot({ ...scope, protectedPaths: [repo] }), undefined);
  const result = await gitReview(scope);
  assert.equal(result?.branch, 'linked-branch');
  assert.deepEqual(result?.files, [{ path: 'readme.txt', staged: 'M', working: 'M' }]);
  assert.match((await gitReview(scope, { path: 'readme.txt', kind: 'staged' }))!.patch, /^\+staged in linked checkout$/m);
  assert.match((await gitReview(scope, { path: 'readme.txt', kind: 'working' }))!.patch, /^\+working in linked checkout$/m);
  const comparison = await gitReview(scope, { base: 'refs/remotes/origin/main' });
  assert.deepEqual(comparison?.files, [{ path: 'readme.txt', status: 'M' }]);
  assert.deepEqual(await gitReview({ cwd: repo, dirs: [] }, { worktrees: true }), {
    worktrees: [{ path: cwd, branch: 'linked-branch' }]
  });
  assert.equal((await gitReview(scope, { worktrees: true }))?.worktrees[0]?.path, repo);
  assert.deepEqual(await gitReview({cwd:repo,dirs:[]}, {worktrees:true,checkout:cwd}), {changed:true});
  const linkedReview = {worktrees:true,checkout:cwd,review:true} as const;
  const linkedStatus = await gitReview({cwd:repo,dirs:[]},linkedReview);
  assert.deepEqual(linkedStatus?.files,[{path:'readme.txt',staged:'M',working:'M'}]);
  assert.equal(linkedStatus?.canPublish,undefined);
  const primaryScope = {cwd:repo,dirs:[]};
  assert.match((await gitReview(primaryScope,{...linkedReview,selection:{path:'readme.txt',kind:'staged'}}))!.patch,/^\+staged in linked checkout$/m);
  await assert.rejects(gitReview(primaryScope,{...linkedReview,selection:{path:'../repo/primary-only.txt',kind:'untracked'}}),/outside|invalid/i);
  const base = 'refs/remotes/origin/main', revision = comparison!.revision;
  assert.deepEqual(await gitReview(primaryScope,{...linkedReview,selection:{base}}),comparison);
  const filePatch = await gitReview(primaryScope,{...linkedReview,selection:{base,revision,path:'readme.txt'}});
  assert.match(filePatch!.patch,/^\+branch-only version$/m);
  const exportQuery = {...linkedReview,selection:{base,revision,exportPatch:true as const}};
  assert.deepEqual(await gitReview(primaryScope,exportQuery),{patch:filePatch!.patch,omitted:true});
  await assert.rejects(gitReview(primaryScope,{...linkedReview,selection:{base,revision,path:'.env'}}),/invalid|outside/i);
  await assert.rejects(gitReview(primaryScope,{...exportQuery,selection:{...exportQuery.selection,revision:'stale'}}),/refresh the comparison/i);
  await assert.rejects(gitReview({cwd:repo,dirs:[],protectedPaths:[cwd]},linkedReview),/no longer available/i);
  assert.deepEqual(await inspect(),{blockers:['This worktree has local changes.']});
  await writeFile(join(repo,'.git','info','exclude'),'build-cache.txt\n');
  await writeFile(join(cwd,'build-cache.txt'),'ignored content');
  git(repo,'worktree','lock','--reason','kept by the test',cwd);
  assert.deepEqual(await inspect(),{blockers:['This worktree is locked.','This worktree has local changes.','This worktree contains ignored files.']});
  git(repo,'worktree','unlock',cwd);
  assert.deepEqual(await gitReview(scope,{worktrees:true,checkout:repo,cleanup:true}),{blockers:['This is the primary checkout.']});
  await assert.rejects(gitReview({cwd:repo,dirs:[],protectedPaths:[cwd]}, {worktrees:true,checkout:cwd}), /no longer available/i);
  await assert.rejects(gitReview(scope, {worktrees:true,checkout:root}), /no longer available/i);
  assert.deepEqual(await gitReview({ cwd: repo, dirs: [], protectedPaths: [cwd] }, { worktrees: true }), { worktrees: [] });
  await assert.rejects(gitReview({ ...scope, protectedPaths: [repo] }), /outside|protected/i);
  await assert.rejects(gitReview(scope, { path: '../repo/primary-only.txt', kind: 'untracked' }), /outside|invalid/i);
  assert.deepEqual(await readFile(join(gitDir, 'index')), index);
  await writeFile(join(gitDir, 'gitdir'), join(repo, '.git') + '\n');
  assert.equal(await linkedProjectRoot(scope), undefined);
  await assert.rejects(gitReview(scope), /metadata/i);
  assert.deepEqual(await gitReview({ cwd: repo, dirs: [] }, { worktrees: true }), { worktrees: [] });
});

test('a new worktree checks out the chosen commit without changing the source index or files', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-create-worktree-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'), scope = { cwd, dirs: [], protectedPaths: [join(root, 'private')] };
  await mkdir(cwd);
  const git = (...args: string[]) => execFileSync('/usr/bin/git', ['-C', cwd, ...args], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  git('init', '-q', '-b', 'feature');
  const { ancestor, base } = await writeGitHistory(cwd, 'feature');
  await writeFile(join(cwd, 'readme.txt'), 'pending source edit\n');
  git('add', '--', 'readme.txt');
  await writeFile(join(cwd, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\ntouch hook-ran\n', { mode: 0o700 });
  const before = await readFile(join(cwd, '.git', 'index'));
  await assert.rejects(createGitWorktree(scope, { name: '../bad', start: 'HEAD' }), /invalid/i);
  await assert.rejects(createGitWorktree(scope, { name: 'private', start: 'HEAD' }), /protected/i);
  await assert.rejects(createGitWorktree(scope, { name: 'existing', start: 'HEAD~1' }), /branch/i);
  const created = await createGitWorktree(scope, { name: 'review copy', start: 'refs/remotes/origin/main' });
  assert.equal(created.path, join(root, 'review copy'));
  assert.equal(await readFile(join(created.path, 'readme.txt'), 'utf8'), 'base-only version\n');
  assert.equal(execFileSync('/usr/bin/git', ['-C', created.path, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), base);
  assert.equal((await gitReview({ cwd: created.path, dirs: [] }))?.files.length, 0);
  assert.deepEqual(await gitReview(scope,{worktrees:true,checkout:created.path,cleanup:true}),{blockers:['The detached commit is not kept by a local branch or tag.']});
  await assert.rejects(readFile(join(created.path, 'hook-ran')), { code: 'ENOENT' });
  assert.equal(await readFile(join(cwd, 'readme.txt'), 'utf8'), 'pending source edit\n');
  assert.deepEqual(await readFile(join(cwd, '.git', 'index')), before);
  await assert.rejects(createGitWorktree(scope, { name: 'outside-history', start: base }), /outside the recent commits/i);
  await assert.rejects(createGitWorktree(scope, { name: 'outside-range', start: ancestor, base: 'refs/remotes/origin/main' }), /outside the recent commits/i);
  const earlier = await createGitWorktree(scope, { name: 'earlier', start: ancestor, branch: 'revisit' });
  assert.equal(await readFile(join(earlier.path, 'readme.txt'), 'utf8'), 'shared version\n');
  assert.equal((await gitReview({ cwd: earlier.path, dirs: [] }))?.branch, 'revisit');
  assert.deepEqual(await gitReview(scope,{worktrees:true,checkout:earlier.path,cleanup:true}),{blockers:[]});
  assert.deepEqual(await readFile(join(cwd, '.git', 'index')), before);
  await assert.rejects(createGitWorktree(scope, { name: 'review copy', start: 'HEAD' }), /already exists/i);
});

test('removal rechecks a linked worktree and keeps its branch and the source checkout', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-remove-worktree-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'), scope = { cwd, dirs: [] };
  await mkdir(cwd);
  const git = (at: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', at, ...args], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  git(cwd, 'init', '-q', '-b', 'feature');
  const { head } = await writeGitHistory(cwd, 'feature');
  await writeFile(join(cwd, 'readme.txt'), 'source edit\n');
  const { path } = await createGitWorktree(scope, { name: 'removable', start: 'HEAD', branch: 'keep-me' });
  const candidate = await prepareWorktreeRemoval(scope,path);
  await writeFile(join(cwd,'.git/info/exclude'),'cache.txt\n');
  await writeFile(join(path,'cache.txt'),'do not remove\n');
  await assert.rejects(prepareWorktreeRemoval(scope,path),/ignored/i);
  await assert.rejects(candidate.remove(candidate.revision),/ignored/i);
  assert.equal(await readFile(join(path,'cache.txt'),'utf8'),'do not remove\n');
  await rm(join(path,'cache.txt'));
  const rebase = join(cwd,'.git/worktrees/removable/rebase-merge');
  await mkdir(rebase);
  await assert.rejects(candidate.remove(candidate.revision),/operation in progress/i);
  await rm(rebase,{recursive:true});
  git(path,'update-index','--assume-unchanged','readme.txt');
  await assert.rejects(prepareWorktreeRemoval(scope,path),/hidden|skip|assume/i);
  git(path,'update-index','--no-assume-unchanged','readme.txt');
  await assert.rejects(candidate.remove('stale'),/changed/i);
  await candidate.remove(candidate.revision);
  await assert.rejects(realpath(path),{code:'ENOENT'});
  assert.deepEqual((await gitReview(scope,{worktrees:true}))?.worktrees,[]);
  assert.equal(await readFile(join(cwd,'.git/refs/heads/keep-me'),'utf8'),head+'\n');
  assert.equal(await readFile(join(cwd,'readme.txt'),'utf8'),'source edit\n');
});

test('a new worktree can own a named branch or attach an existing local branch', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-worktree-branch-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'), scope = { cwd, dirs: [] };
  await mkdir(cwd);
  execFileSync('/usr/bin/git', ['-C', cwd, 'init', '-q', '-b', 'feature'], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  const { base, head } = await writeGitHistory(cwd, 'feature');
  const start = 'refs/remotes/origin/main', branch = 'helios/review';
  await assert.rejects(createGitWorktree(scope, { name: 'invalid', start, branch: '../escape' }), /invalid branch/i);
  const named = await createGitWorktree(scope, { name: 'named', start, branch });
  assert.equal(await readFile(join(cwd, '.git/refs/heads', branch), 'utf8'), base + '\n');
  assert.equal((await gitReview({ cwd: named.path, dirs: [] }))?.branch, branch);
  await assert.rejects(createGitWorktree(scope, { name: 'duplicate', start, branch }), /already exists/i);
  await assert.rejects(createGitWorktree(scope, { name: 'duplicate', start: 'refs/heads/' + branch, attach: true }), /already checked out/i);
  await assert.rejects(createGitWorktree(scope, { name: 'remote', start, attach: true }), /local branch/i);
  await assert.rejects(createGitWorktree(scope, { name: 'unsafe', start: 'refs/heads/../../escape', attach: true }), /invalid branch/i);
  await writeFile(join(cwd, '.git/refs/heads/unopened'), base + '\n');
  await writeFile(join(cwd, '.git/refs/tags/unopened'), head + '\n');
  const attached = await createGitWorktree(scope, { name: 'attached', start: 'refs/heads/unopened', attach: true });
  assert.equal((await gitReview({ cwd: attached.path, dirs: [] }))?.branch, 'unopened');
  assert.equal(await readFile(join(attached.path, 'readme.txt'), 'utf8'), 'base-only version\n');
  assert.equal(await readFile(join(cwd, '.git/refs/heads/unopened'), 'utf8'), base + '\n');
  assert.equal((await gitReview(scope))?.branch, 'feature');
  const raced = await Promise.allSettled(['first', 'second'].map(name => createGitWorktree(scope, { name, start, branch: 'one-owner' })));
  assert.equal(raced.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await gitReview(scope, { worktrees: true }))?.worktrees.filter(w => w.branch === 'one-owner').length, 1);
});

test('a worktree can carry staged, unstaged and new files without touching the source', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-worktree-carry-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'), scope = { cwd, dirs: [] };
  await mkdir(cwd);
  const git = (at: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', at, ...args]);
  git(cwd, 'init', '-q', '-b', 'feature');
  await writeGitHistory(cwd, 'feature');
  await writeFile(join(cwd, 'readme.txt'), 'staged\n');
  await writeFile(join(cwd, ':asset.bin'), Buffer.from([0, 1, 254]));
  await mkdir(join(cwd, 'swap'));
  await writeFile(join(cwd, 'swap', 'child.txt'), 'staged child\n');
  git(cwd, 'add', '--', 'readme.txt', './:asset.bin', 'swap/child.txt');
  await writeFile(join(cwd, 'readme.txt'), 'working\n');
  await writeFile(join(cwd, ':asset.bin'), Buffer.from([0, 9, 255]));
  await rm(join(cwd, 'swap'), { recursive: true });
  await writeFile(join(cwd, 'swap'), 'untracked replacement\n');
  await writeFile(join(cwd, 'scratch.txt'), 'untracked\n');
  await writeFile(join(cwd, '.git/info/exclude'), 'ignored.txt\n');
  await writeFile(join(cwd, 'ignored.txt'), 'ignored\n');
  await writeFile(join(cwd, '.env'), 'protected\n');
  const index = await readFile(join(cwd, '.git/index'));
  const {path} = await createGitWorktree(scope, { name: 'copy', start: 'HEAD', carryEdits: true });
  assert.equal(await readFile(join(path, 'readme.txt'), 'utf8'), 'working\n');
  assert.deepEqual(await readFile(join(path, ':asset.bin')), Buffer.from([0, 9, 255]));
  assert.equal(git(path, 'show', ':readme.txt').toString(), 'staged\n');
  assert.deepEqual(git(path, 'show', '::asset.bin'), Buffer.from([0, 1, 254]));
  assert.equal(git(path, 'show', ':swap/child.txt').toString(), 'staged child\n');
  assert.equal(await readFile(join(path, 'swap'), 'utf8'), 'untracked replacement\n');
  assert.equal(await readFile(join(path, 'scratch.txt'), 'utf8'), 'untracked\n');
  assert.equal(git(path, 'ls-files', '--', 'scratch.txt', 'swap').toString(), 'swap/child.txt\n');
  await assert.rejects(readFile(join(path, 'ignored.txt')), { code: 'ENOENT' });
  await assert.rejects(readFile(join(path, '.env')), { code: 'ENOENT' });
  assert.deepEqual(await readFile(join(cwd, '.git/index')), index);
  assert.equal(await readFile(join(cwd, 'readme.txt'), 'utf8'), 'working\n');
  await assert.rejects(createGitWorktree(scope, { name: 'old', start: 'refs/remotes/origin/main', carryEdits: true }), /current commit/i);
  await writeFile(join(cwd, 'oversize.bin'), Buffer.alloc(1_000_001));
  await assert.rejects(createGitWorktree(scope, { name: 'oversize', start: 'HEAD', carryEdits: true }), /too large/i);
  await assert.rejects(readFile(join(root, 'oversize', '.git')), { code: 'ENOENT' });
  await rm(join(cwd, 'oversize.bin'));
  git(cwd, 'add', '--', '.env');
  await assert.rejects(createGitWorktree(scope, { name: 'protected', start: 'HEAD', carryEdits: true }), /protected/i);
  await assert.rejects(readFile(join(root, 'protected', '.git')), { code: 'ENOENT' });
});

test('git graph returns branches, worktrees, merge DAG and hides helios checkpoint refs', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-git-graph-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'), empty = join(root, 'empty'), notGit = join(root, 'plain');
  await Promise.all([mkdir(cwd), mkdir(empty), mkdir(notGit)]);
  const git = (at: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', at, ...args], {
    env: {
      PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Daniel', GIT_AUTHOR_EMAIL: 'daniel@example.com',
      GIT_COMMITTER_NAME: 'Daniel', GIT_COMMITTER_EMAIL: 'daniel@example.com',
    },
    encoding: 'utf8',
  }).trim();

  assert.equal(await gitReview({ cwd: notGit, dirs: [] }, { graph: true }), null);

  git(empty, 'init', '-q', '-b', 'main');
  const unborn = await gitReview({ cwd: empty, dirs: [] }, { graph: true });
  assert.ok(unborn);
  assert.equal(unborn.head, '');
  assert.equal(unborn.branch, 'main');
  assert.deepEqual(unborn.branches, []);
  assert.deepEqual(unborn.commits, []);
  assert.equal(unborn.worktrees.length, 1);
  assert.equal(unborn.worktrees[0].current, true);
  assert.equal(unborn.worktrees[0].primary, true);

  git(cwd, 'init', '-q', '-b', 'main');
  await writeFile(join(cwd, 'app.txt'), 'v1\n');
  git(cwd, 'add', 'app.txt');
  git(cwd, 'commit', '-q', '-m', 'Initial commit');
  const c1 = git(cwd, 'rev-parse', 'HEAD');

  git(cwd, 'checkout', '-q', '-b', 'feat/ui');
  await writeFile(join(cwd, 'ui.txt'), 'button\n');
  git(cwd, 'add', 'ui.txt');
  git(cwd, 'commit', '-q', '-m', 'Add UI button');
  const featCommit = git(cwd, 'rev-parse', 'HEAD');

  git(cwd, 'checkout', '-q', 'main');
  await writeFile(join(cwd, 'app.txt'), 'v2\n');
  git(cwd, 'add', 'app.txt');
  git(cwd, 'commit', '-q', '-m', 'Main update');
  git(cwd, 'merge', '--no-ff', '-q', 'feat/ui', '-m', 'Merge feat/ui');
  const mergeCommit = git(cwd, 'rev-parse', 'HEAD');

  // Add a hidden Helios checkpoint commit/ref and verify it never leaks into the graph.
  const cpCommit = git(cwd, 'commit-tree', `${c1}^{tree}`, '-p', c1, '-m', 'Hidden checkpoint ref');
  git(cwd, 'update-ref', 'refs/helios/checkpoints/test', cpCommit);

  const scope = { cwd, dirs: [] };
  const wtAttached = await createGitWorktree(scope, { name: 'wt-topic', start: 'HEAD', branch: 'topic/wt' });
  const wtDetached = await createGitWorktree(scope, { name: 'wt-detached', start: 'HEAD' });
  await writeFile(join(wtAttached.path, 'topic.txt'), 'wt work\n');
  git(wtAttached.path, 'add', 'topic.txt');
  git(wtAttached.path, 'commit', '-q', '-m', 'Worktree topic commit');
  const topicCommit = git(wtAttached.path, 'rev-parse', 'HEAD');

  const graph = await gitReview(scope, { graph: true });
  assert.ok(graph);
  assert.equal(graph.cwd, cwd);
  assert.equal(graph.head, mergeCommit);
  assert.equal(graph.branch, 'main');

  assert.equal(graph.worktrees.length, 3);
  const curWt = graph.worktrees.find(w => w.path === cwd);
  assert.equal(curWt?.current, true);
  assert.equal(curWt?.primary, true);
  assert.equal(curWt?.branch, 'main');
  const topicWt = graph.worktrees.find(w => w.path === wtAttached.path);
  assert.equal(topicWt?.branch, 'topic/wt');
  assert.equal(topicWt?.commit, topicCommit);
  const detachedWt = graph.worktrees.find(w => w.path === wtDetached.path);
  assert.equal(detachedWt?.detached, true);
  assert.equal(detachedWt?.commit, mergeCommit);

  const mainBr = graph.branches.find(b => b.name === 'main' && b.kind === 'local');
  assert.equal(mainBr?.current, true);
  assert.equal(mainBr?.worktreePath, cwd);
  const topicBr = graph.branches.find(b => b.name === 'topic/wt');
  assert.equal(topicBr?.worktreePath, wtAttached.path);
  assert.equal(graph.branches.some(b => b.ref.includes('helios')), false);

  assert.equal(graph.commits.some(c => c.id === cpCommit), false);
  const mergeRow = graph.commits.find(c => c.id === mergeCommit);
  assert.ok(mergeRow);
  assert.equal(mergeRow.parents.length, 2);
  assert.equal(mergeRow.parents[1], featCommit);
  assert.equal(mergeRow.short, mergeCommit.slice(0, 7));

  const limited = await gitReview(scope, { graph: true, limit: 2 });
  assert.ok(limited);
  assert.equal(limited.commits.length, 2);
  assert.equal(limited.truncated, true);

  assert.deepEqual(await gitReview(scope, { graph: true, commit: topicCommit }), { files: [{ path: 'topic.txt', status: 'A' }] });
  await assert.rejects(gitReview(scope, { graph: true, commit: cpCommit }), /outside the recent graph commits/i);

  const filteredWt = await gitReview({ cwd, dirs: [], protectedPaths: [wtDetached.path] }, { graph: true });
  assert.ok(filteredWt);
  assert.equal(filteredWt.worktrees.some(w => w.path === wtDetached.path), false);

  await assert.rejects(gitReview({ cwd: join(root, 'missing'), dirs: [] }, { graph: true }));
});
