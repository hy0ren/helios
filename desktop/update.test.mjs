import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, rm, rename, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { createUpdates } from './update.mjs';

async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),'helios-updates-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const app=join(dir,'Helios.app'), finger=async path=>createHash('sha256').update(await readFile(join(path,'Contents/Resources/app/package.json'))).digest('hex');
  const build=async (path,n)=>{
    await mkdir(join(path,'Contents/Resources/app'),{recursive:true});
    const record={heliosBuild:true,name:'helios-desktop-app',checkout:dir,build:{version:'1.0.'+n,number:n,source:String(n).repeat(64)}};
    await writeFile(join(path,'Contents/Resources/app/package.json'),JSON.stringify(record));
  };
  const swap=async (a,b)=>{
    await rename(a,a+'.temp');await rename(b,a);await rename(a+'.temp',b);
  };
  const updates=createUpdates(dir,finger,swap);
  await build(app,1); await updates.trust(app);
  const prepared=join(dir,'prepared');
  await build(prepared,2);
  return {updates,app,prepared,dir,version:async()=>JSON.parse(await readFile(join(app,'Contents/Resources/app/package.json'))).build.number};
}
test('two-way swap retains the previous version and checks both receipts',async t=>{
  const {updates,app,prepared,version}=await setup(t);
  await updates.prepare(prepared);
  assert.equal((await updates.inspect()).candidate.number,2);
  await updates.apply('install',async()=>assert.equal(await version(),2));
  assert.equal((await updates.inspect()).previous.number,1);
  await updates.apply('rollback',async()=>{});
  assert.equal(await version(),1);
  assert.equal((await updates.verified(app)).build.number,1);
});
test('failed restart restores the original bundle and failed recheck never replaces it',async t=>{
  const {updates,prepared,version}=await setup(t);
  await updates.prepare(prepared);
  await assert.rejects(updates.apply('install',async()=>{throw Error('restart failed');}),/restart failed/);
  assert.equal(await version(),1);
  await writeFile(join(updates.candidate,'Contents/Resources/app/package.json'),'{}');
  await assert.rejects(updates.apply('install',async()=>{}));
  assert.equal(await version(),1);
});
test('untrusted, writable or changed sources never activate and concurrent installation is excluded',async t=>{
  const {updates,prepared,version}=await setup(t);
  await assert.rejects(updates.verified(prepared));
  await updates.prepare(prepared);
  await updates.apply('install',async()=>{
    await assert.rejects(updates.apply('install',async()=>{}),/already/);
  });
  await chmod(updates.store,0o777);
  await assert.rejects(updates.inspect(),/private/);
  assert.equal(await version(),2);
});
test('a dead installer restores its unconfirmed swap before a new update starts',async t=>{
  const {updates,prepared,app,version}=await setup(t);
  await updates.prepare(prepared);
  await writeFile(join(updates.store,'.installing'),'2147483646',{mode:0o600});
  await writeFile(join(updates.store,'recovery.json'),JSON.stringify({action:'install',before:createHash('sha256').update(await readFile(join(app,'Contents/Resources/app/package.json'))).digest('hex'),after:createHash('sha256').update(await readFile(join(updates.candidate,'Contents/Resources/app/package.json'))).digest('hex')}),{mode:0o600});
  const original=app+'.temp';
  await rename(app,original);await rename(updates.candidate,app);await rename(original,updates.candidate);
  await updates.recover();
  assert.equal(await version(),1);
  await updates.apply('install',async()=>{});
  assert.equal(await version(),2);
});
