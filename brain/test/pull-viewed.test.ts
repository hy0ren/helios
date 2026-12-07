import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pullFileIdentity, pullViewedStore } from '../src/harness/pull-viewed.ts';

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
  const status=await restarted.status(pr,revision);
  assert.deepEqual(['first.txt','second.txt','other.txt'].map(path=>status(path)),['viewed','viewed','unviewed']);
  assert.equal((await restarted.status(pr,changedBase))('first.txt'),'unviewed');
  assert.equal((await restarted.status(other,revision))('first.txt'),'unviewed');
  const [file]=await readdir(dir);
  assert.doesNotMatch(await readFile(join(dir,file),'utf8'),/first\.txt|second\.txt/);
  await restarted.mark(pr,revision,'first.txt',false);
  const updated=await store.status(pr,revision);
  assert.deepEqual(['first.txt','second.txt'].map(path=>updated(path)),['unviewed','viewed']);
});

test('viewed follows an identical full diff and clears when explicitly unmarked',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'helios-viewed-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const pr='https://github.com/fixture/repo/pull/42', path='first.txt';
  const revision='a'.repeat(40)+'.'+'b'.repeat(40), next='a'.repeat(40)+'.'+'c'.repeat(40);
  const file={blob:'d'.repeat(40),status:'modified',additions:1,deletions:1,patch:'@@ -1 +1 @@\n-old\n+new'};
  const identity=pullFileIdentity(file);
  assert.match(identity ?? '',/^[0-9a-f]{64}$/);
  assert.equal(pullFileIdentity({...file,patch:''}),undefined);
  assert.equal(pullFileIdentity({...file,patch:'@@ -1 +1 @@\n-old'}),undefined);
  assert.equal(pullFileIdentity({...file,additions:2}),undefined);
  assert.notEqual(pullFileIdentity({...file,patch:file.patch.replace('-old','-other')}),identity);
  assert.notEqual(pullFileIdentity({...file,blob:'e'.repeat(40)}),identity);
  const store=pullViewedStore(dir);
  await store.mark(pr,revision,path,true,identity);
  const lookup=await pullViewedStore(dir).status(pr,next);
  assert.equal(lookup(path,identity),'viewed');
  assert.equal(lookup(path,pullFileIdentity({...file,blob:'e'.repeat(40)})),'changed');
  assert.equal(lookup(path),'unviewed');
  await store.mark(pr,next,path,false,identity);
  assert.equal((await store.status(pr,next))(path,identity),'unviewed');
  assert.equal((await store.status(pr,revision))(path,identity),'unviewed');
});

test('legacy hashed marks remain readable on their original revision',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'helios-viewed-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const pr='https://github.com/fixture/repo/pull/42';
  const revision='a'.repeat(40)+'.'+'b'.repeat(40), path='old.txt';
  const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
  await writeFile(join(dir,'pull-viewed-'+hash(pr)+'.json'),JSON.stringify([{revision,files:[hash(path)]}]));
  const store=pullViewedStore(dir);
  assert.equal((await store.status(pr,revision))(path),'viewed');
  await store.mark(pr,revision,'another.txt',true);
  assert.equal((await store.status(pr,revision))(path),'viewed');
});
