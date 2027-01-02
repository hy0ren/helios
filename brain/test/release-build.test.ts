import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identify } from '../../tools/release/build.mjs';
import { promote } from '../../tools/release/ledger.mjs';

async function fixture(t: import('node:test').TestContext) {
  const root=await mkdtemp(join(tmpdir(),'helios-build-'));
  t.after(()=>rm(root,{force:true,recursive:true}));
  await mkdir(join(root,'app/sections'),{recursive:true});
  await writeFile(join(root,'package.json'),'{"version":"1.1.0"}');
  await writeFile(join(root,'app/sections/view.js'),'let state = 1');
  return root;
}
test('a build is reproducible, component specific, and makes no release until promoted',async t=>{
  const root=await fixture(t);
  const first=await identify(root);
  assert.equal(first.number,null);
  assert.equal(first.version,'1.1.0');
  assert.equal(first.dirty,null);
  await mkdir(join(root,'app/dist'));
  await writeFile(join(root,'app/dist/index.html'),'generated');
  assert.equal(first.source,(await identify(root)).source);
  const candidate={...first,revision:'b'.repeat(40),notes:{improvements:['Demo'],fixes:[],known:[]}};
  await promote({archive:join(root,'archive'),catalog:join(root,'releases')},candidate);
  assert.equal((await identify(root)).number,1);
  const {releaseStatus}=await import('../../tools/release/status.mjs');
  await writeFile(join(root,'app/dist/build.json'),JSON.stringify(first));
  assert.deepEqual((await releaseStatus(first,root)).pending,['brain','ui'],'promotion changes the displayed identity without changing source');
  await writeFile(join(root,'app/sections/view.js'),'let state = 2');
  const next=await identify(root);
  assert.equal(next.number,null);
  assert.equal(next.latest,1);
  assert.notEqual(next.components.ui,first.components.ui);
  assert.equal(next.components.brain,first.components.brain);
  assert.notEqual(first.source,next.source);
});
test('symlinks in application sources are never followed',async t=>{
  const root=await fixture(t);
  await symlink('../../package.json',join(root,'app/sections/new.js'));
  await assert.rejects(identify(root),/symlink/i);
});
test('version status detects stale UI, stale brain, absent and altered helper binaries without executing them',async t=>{
  const {releaseStatus,stampHelper}=await import('../../tools/release/status.mjs');
  const root=await fixture(t);
  const tool=join(root,'tools/file-search'), exe=join(tool,'bin/helios-file-search');
  await mkdir(join(tool,'bin'),{recursive:true});
  await writeFile(join(tool,'Cargo.toml'),'[package]\nversion = "0.4.1"\n');
  await writeFile(exe,'fixture');
  await stampHelper(root,'file-search',exe);
  const running=await identify(root);
  await mkdir(join(root,'app/dist'));
  await writeFile(join(root,'app/dist/build.json'),JSON.stringify(running));
  const status=await releaseStatus(running,root);
  assert.equal(status.helpers.find(h=>h.name==='file-search').state,'current');
  assert.equal(status.helpers.find(h=>h.name==='folder-index').state,'missing');
  assert.deepEqual(status.pending,[]);
  await writeFile(exe,'bad');
  await writeFile(join(root,'app/sections/view.js'),'changed');
  await mkdir(join(root,'brain/src'),{recursive:true});
  await writeFile(join(root,'brain/src/index.ts'),'changed');
  const later=await releaseStatus(running,root);
  assert.equal(later.helpers.find(h=>h.name==='file-search').state,'changed');
  assert.deepEqual(later.pending.sort(),['brain','ui']);
});
