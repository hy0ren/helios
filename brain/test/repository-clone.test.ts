import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { downloadRepositoryClone, planRepositoryClone } from '../src/harness/repository-clone.ts';
import { fetchGitPack } from '../src/harness/pull-fetch.ts';

test('clone pins supported hosts and canonical paths and excludes protected folders', async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-clone-plan-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const parent=join(root,'projects'), vault=join(root,'vault');
  await mkdir(parent); await mkdir(vault);
  const scope={protectedPaths:[vault]};
  const expected=await planRepositoryClone(scope,'Owner/Repo',parent);
  assert.deepEqual((await planRepositoryClone(scope,'https://github.com/Owner/Repo.git',parent)).preview,expected.preview);
  assert.equal(expected.preview.path,join(parent,'Repo'));
  const gitlab=(await planRepositoryClone(scope,'https://gitlab.com/Owner/Group/Repo.git/',parent)).preview;
  const bitbucket=(await planRepositoryClone(scope,'https://bitbucket.org/Owner/Repo/',parent)).preview;
  assert.equal(gitlab.repository,'https://gitlab.com/Owner/Group/Repo.git');
  assert.equal(gitlab.path,join(parent,'Repo'));
  assert.notEqual(gitlab.revision,expected.preview.revision,'approval cannot change hosts even with the same destination');
  assert.equal(bitbucket.repository,'https://bitbucket.org/owner/repo.git');
  assert.equal(bitbucket.path,join(parent,'repo'));
  for(const [page,preview] of [
    ['https://github.com/Owner/Repo/tree/topic/release.git',expected.preview],
    ['https://github.com/Owner/Repo/blob/main/README.md?plain=1#L3',expected.preview],
    ['https://gitlab.com/Owner/Group/Repo/-/tree/Main',gitlab],
    ['https://gitlab.com/Owner/Group/Repo/-/blob/Main/template.git#L4',gitlab],
    ['https://bitbucket.org/Owner/Repo/src/master/docs%2Fguide.md',bitbucket],
  ] as const)assert.deepEqual((await planRepositoryClone(scope,page,parent)).preview,preview);
  assert.equal((await planRepositoryClone(scope,'https://gitlab.com/Owner/src/branch/Repo.git',parent)).preview.repository,
    'https://gitlab.com/Owner/src/branch/Repo.git');
  for(const preview of [gitlab,bitbucket])assert.deepEqual((await planRepositoryClone(scope,preview.repository,parent)).preview,preview);
  for (const url of ['https://example.test/Owner/Repo','https://user@github.com/Owner/Repo','Owner/..','Owner/.git','Owner/Repo/extra',
    'https://gitlab.com/A/../Repo','https://gitlab.com/A%2FGroup/Repo','https://gitlab.com:443/A/Repo',
    'http://bitbucket.org/A/Repo','https://bitbucket.org/A/Group/Repo','https://bitbucket.org/A/Repo?x=1',
    'https://github.com/Owner/Repo/blob/main/%2e%2e/Other','https://github.com/Owner/Repo/tree/',
    'https://gitlab.com/Owner/Repo/-/issues/10','https://github.com/Owner%2fOther/Repo/blob/main/test']) {
    await assert.rejects(planRepositoryClone(scope,url,parent),/Enter a GitHub/);
  }
  await assert.rejects(planRepositoryClone(scope,'Owner/Repo',root),/protected/);
  await assert.rejects(planRepositoryClone(scope,'Owner/Repo',vault),/protected/);
  await writeFile(expected.preview.path,'existing file');
  await assert.rejects(planRepositoryClone(scope,'Owner/Repo',parent),/already exists/);
});

test('clone installs a staged checkout exclusively and cleans a failed download', {skip:process.platform!=='darwin'}, async t=>{
  const parent=await realpath(await mkdtemp(join(tmpdir(),'helios-clone-install-')));
  t.after(()=>rm(parent,{recursive:true,force:true}));
  const plan=await planRepositoryClone({},'fixture/repo',parent);
  const staging=async(checkout:string)=>{
    await mkdir(join(checkout,'.git'),{recursive:true});
    await writeFile(join(checkout,'README.md'),'Downloaded fixture');
  };
  await assert.rejects(downloadRepositoryClone(plan,async(_,checkout)=>{
    await staging(checkout);
    throw Error('Fixture interrupted');
  }),/interrupted/);
  assert.deepEqual(await readdir(parent),[]);
  const abort=new AbortController();
  let publishing=false;
  await assert.rejects(downloadRepositoryClone(plan,async(_,checkout)=>{
    await staging(checkout);
    abort.abort();
  },abort.signal,()=>{publishing=true;}),{name:'AbortError'});
  assert.equal(publishing,false);
  assert.deepEqual(await readdir(parent),[],'cancellation removes staging before publication');
  await assert.rejects(downloadRepositoryClone(plan,async(_,checkout)=>{
    await staging(checkout);
    await mkdir(plan.preview.path);
  }),/destination/);
  assert.deepEqual(await readdir(plan.preview.path),[],'a concurrently created folder must survive');
  assert.deepEqual(await readdir(parent),['repo']);
  await rm(plan.preview.path,{recursive:true});
  assert.deepEqual(await downloadRepositoryClone(plan,async(repository,checkout)=>{
    assert.equal(repository,'fixture/repo'); await staging(checkout);
  }),{path:plan.preview.path});
  assert.equal(await readFile(join(plan.preview.path,'README.md'),'utf8'),'Downloaded fixture');
  assert.deepEqual(await readdir(parent),['repo']);
});

test('cancelling a Git download stops its child process', {timeout:5000}, async()=>{
  const controller=new AbortController();
  const download=fetchGitPack('/bin/sleep',['30'],tmpdir(),{PATH:'/usr/bin:/bin'},'Download failed',controller.signal);
  setTimeout(()=>controller.abort(),40);
  await assert.rejects(download,{name:'AbortError'});
});
