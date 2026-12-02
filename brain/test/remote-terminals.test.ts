import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, stat, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { createRemoteTerminals } from '../src/harness/remote-terminals.ts';

test('remote shell resize and interrupt reach the PTY and revocation stops background jobs',{skip:process.platform!=='darwin'},async()=>{
 const fixture=await realpath(await mkdtemp(join(tmpdir(),'helios-remote-pty-')));
 const project=join(fixture,'checkout');
 const privateDir=join(fixture,'private');
 await mkdir(project);
 await mkdir(privateDir);
 const service=createRemoteTerminals({folder:async id=>id==='too-broad'?fixture:project,protectedPaths:[privateDir]});
 let signedIn=true;
 try {
  await assert.rejects(service.open('owner','too-broad',()=>true,fixture),/overlaps/);
  const {id}=await service.open('owner','project',()=>signedIn,project);
  const lines=()=>{
   const active=service.state(id,'owner','project',-1);
   return active.screen?.lines.map(row=>row.map(([fragment])=>fragment).join('').trim()) ?? [];
  };
  async function expectLine(expected:string) {
   for (let i=0;i<100;i++) { if (lines().includes(expected)) return; await wait(40); }
   assert.fail('Missing terminal line: '+expected+'\n'+lines().join('\n'));
  }
  const keys=(value:string)=>service.act(id,'owner','project',{action:'keys',value});
  service.act(id,'owner','project',{action:'resize',value:{rows:19,columns:73}});
  await expectLine('checkout %');
  keys('stty size\r');
  await expectLine('19 73');
  keys('echo interrupt-ready; sleep 10; echo missed-interrupt\r');
  await expectLine('interrupt-ready');
  await wait(100);
  keys('\x03');
  keys('echo interrupt-done\r');
  await expectLine('interrupt-done');
  assert.ok(!lines().includes('missed-interrupt'));
  keys('(sleep 3; echo missed-revocation > leaked)& echo revoke-ready\r');
  await expectLine('revoke-ready');
  signedIn=false;
  assert.throws(()=>service.state(id,'owner','project',-1),/Terminal closed/);
  await wait(3400);
  await assert.rejects(stat(join(project,'leaked')),{code:'ENOENT'});
 } finally { await service.close(); await rm(fixture,{recursive:true,force:true}); }
});

test('preview is scoped to one passkey session and the approved project folder',{skip:process.platform!=='darwin'},async()=>{
 const fixture=await realpath(await mkdtemp(join(tmpdir(),'helios-preview-terminal-')));
 const project=join(fixture,'checkout'), exchanged=join(fixture,'other');
 await mkdir(project); await mkdir(exchanged);
 let current=project;
 const service=createRemoteTerminals({folder:async()=>current,protectedPaths:[]});
 const signal=new AbortController().signal;
 const unrelated=createServer(socket=>socket.destroy());
 try {
  await new Promise<void>(resolve=>unrelated.listen(join(project,'fixture.sock'),resolve));
  const {id}=await service.open('owner','project',()=>true,project,true);
  const port=3200;
  for (let i=0;i<100;i++) {
   if (service.state(id,'owner','project',-1).status==='Shell running') break;
   await wait(20);
  }
  assert.equal(service.state(id,'owner','project',-1).status,'Shell running');
  const probe=`node -e 'const n=require("node:net");n.connect("fixture.sock").on("error",()=>console.log("Unix denied")).on("connect",()=>console.log("Unix allowed"));n.createServer().on("error",()=>console.log("TCP denied")).listen(0,"127.0.0.1",()=>console.log("TCP allowed"))'\r`;
  service.act(id,'owner','project',{action:'keys',value:probe});
  const lines=()=>service.state(id,'owner','project',-1).screen?.lines.map(row=>row.map(([fragment])=>fragment).join('').trim()) ?? [];
  for (let i=0;i<100 && !(lines().includes('Unix denied') && lines().includes('TCP denied'));i++) await wait(20);
  assert.ok(lines().includes('Unix denied') && lines().includes('TCP denied'),lines().join('\n'));
  const command=`node -e 'require("node:http").createServer((req,res)=>res.end("remote project")).listen(${port},"0.0.0.0")'\r`;
  service.act(id,'owner','project',{action:'keys',value:command});
  let discovered:Awaited<ReturnType<typeof service.previewServers>>=[];
  for (let i=0;i<100 && !discovered.length;i++) {
   discovered=await service.previewServers('owner','project');
   if (!discovered.length) await wait(30);
  }
  assert.deepEqual(discovered,[{id,port,address:'http://127.0.0.1:'+port+'/',revision:1}],
   service.state(id,'owner','project',-1).screen?.lines.map(row=>row.map(([fragment])=>fragment).join('')).join('\n'));
  assert.deepEqual(await service.previewServers('visitor','project'),[]);
  await assert.rejects(service.preview(id,'visitor','project',port,'/',false,signal),/preview is closed/);
  await assert.rejects(service.preview(id,'owner','other-project',port,'/',false,signal),/preview is closed/);
  const page=await service.preview(id,'owner','project',port,'/',false,signal);
  assert.equal(Buffer.from(page.content,'base64').toString(),'remote project');
  await assert.rejects(service.previewRevision(id,'visitor','project',port),/preview is closed/);
  await assert.rejects(service.previewRevision(id,'owner','project',3201),/port is unavailable/);
  await writeFile(join(exchanged,'outside.txt'),'unrelated');
  await mkdir(join(project,'dist'));
  await writeFile(join(project,'dist','generated.js'),'generated');
  await wait(650);
  assert.deepEqual(await service.previewRevision(id,'owner','project',port),{revision:1});
  await writeFile(join(project,'page.txt'),'changed');
  let revision=1;
  for (let i=0;i<60 && revision===1;i++) {
   await wait(50);
   ({revision}=await service.previewRevision(id,'owner','project',port));
  }
  assert.equal(revision,2);
  current=exchanged;
  assert.deepEqual(await service.previewServers('owner','project'),[]);
  await assert.rejects(service.previewRevision(id,'owner','project',port),/preview is closed/);
  await assert.rejects(service.preview(id,'owner','project',port,'/',false,signal),/preview is closed/);
 } finally {
  await service.close();
  await new Promise<void>(resolve=>unrelated.close(()=>resolve()));
  await rm(fixture,{recursive:true,force:true});
 }
});
