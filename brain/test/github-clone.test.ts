import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { downloadGithubClone, planGithubClone } from '../src/harness/github-clone.ts';

test('GitHub clone plans a canonical destination and excludes protected folders and other hosts', async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'helios-clone-plan-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const parent=join(root,'projects'), vault=join(root,'vault');
  await mkdir(parent); await mkdir(vault);
  const scope={protectedPaths:[vault]};
  const expected=await planGithubClone(scope,'Owner/Repo',parent);
  assert.deepEqual((await planGithubClone(scope,'https://github.com/Owner/Repo.git',parent)).preview,expected.preview);
  assert.equal(expected.preview.path,join(parent,'Repo'));
  for (const url of ['https://example.test/Owner/Repo','https://user@github.com/Owner/Repo','Owner/..','Owner/.git','Owner/Repo/extra']) {
    await assert.rejects(planGithubClone(scope,url,parent),/GitHub repository/);
  }
  await assert.rejects(planGithubClone(scope,'Owner/Repo',root),/protected/);
  await assert.rejects(planGithubClone(scope,'Owner/Repo',vault),/protected/);
  await writeFile(expected.preview.path,'existing file');
  await assert.rejects(planGithubClone(scope,'Owner/Repo',parent),/already exists/);
});

test('GitHub clone installs a staged checkout exclusively and cleans a failed download', {skip:process.platform!=='darwin'}, async t=>{
  const parent=await realpath(await mkdtemp(join(tmpdir(),'helios-clone-install-')));
  t.after(()=>rm(parent,{recursive:true,force:true}));
  const plan=await planGithubClone({},'fixture/repo',parent);
  const staging=async(checkout:string)=>{
    await mkdir(join(checkout,'.git'),{recursive:true});
    await writeFile(join(checkout,'README.md'),'Downloaded fixture');
  };
  await assert.rejects(downloadGithubClone(plan,async(_,checkout)=>{
    await staging(checkout);
    throw Error('Fixture interrupted');
  }),/interrupted/);
  assert.deepEqual(await readdir(parent),[]);
  await assert.rejects(downloadGithubClone(plan,async(_,checkout)=>{
    await staging(checkout);
    await mkdir(plan.preview.path);
  }),/destination/);
  assert.deepEqual(await readdir(plan.preview.path),[],'a concurrently created folder must survive');
  assert.deepEqual(await readdir(parent),['repo']);
  await rm(plan.preview.path,{recursive:true});
  assert.deepEqual(await downloadGithubClone(plan,async(repository,checkout)=>{
    assert.equal(repository,'fixture/repo'); await staging(checkout);
  }),{path:plan.preview.path});
  assert.equal(await readFile(join(plan.preview.path,'README.md'),'utf8'),'Downloaded fixture');
  assert.deepEqual(await readdir(parent),['repo']);
});
