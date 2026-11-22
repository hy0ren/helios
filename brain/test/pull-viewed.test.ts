import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pullViewedStore } from '../src/harness/pull-viewed.ts';

test('viewed progress is durable and scoped to both the pull request and its base/head pair',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'helios-viewed-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const pr='https://github.com/fixture/repo/pull/42', other='https://github.com/fixture/repo/pull/43';
  const revision='a'.repeat(40)+'.'+'b'.repeat(40), changedBase='c'+revision.slice(1);
  const store=pullViewedStore(dir);
  await store.mark(pr,revision,'first.txt',true);
  await store.mark(pr,revision,'second.txt',true);
  await store.mark(pr,revision,'first.txt',true);
  const restarted=pullViewedStore(dir);
  const viewed=await restarted.viewed(pr,revision);
  assert.deepEqual(['first.txt','second.txt','other.txt'].map(viewed),[true,true,false]);
  assert.equal((await restarted.viewed(pr,changedBase))('first.txt'),false);
  assert.equal((await restarted.viewed(other,revision))('first.txt'),false);
  const [file]=await readdir(dir);
  assert.doesNotMatch(await readFile(join(dir,file),'utf8'),/first\.txt|second\.txt/);
  await restarted.mark(pr,revision,'first.txt',false);
  assert.deepEqual(['first.txt','second.txt'].map(await store.viewed(pr,revision)),[false,true]);
});
