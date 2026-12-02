import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { lstat, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createPreviewBroker, overlapsPreviewControl, readPreview } from '../src/harness/remote-preview.ts';

test('remote previews use authenticated reverse connections and filter project responses',{skip:process.platform!=='darwin'},async()=>{
 const broker=await createPreviewBroker();
 const other=await mkdtemp('/private/tmp/helios-preview-test-');
 const signal=new AbortController().signal;
 let otherRequests=0;
 const unrelated=createServer((_request,response)=>{otherRequests++;response.end('unrelated');});
 const script=`
  require('node:http').createServer((request,response)=>{
   if (request.url==='/leave') return response.writeHead(302,{location:'http://localhost:4100/api/people'}).end();
   if (request.url==='/jump') return response.writeHead(302,{location:'/docs?ok=1'}).end();
   if (request.url==='/hold') { console.log('holding'); return; }
   response.writeHead(200,{'content-type':'text/html','set-cookie':'internal=fixture'}).end('<h1>Project preview</h1>');
  }).listen(3032,'0.0.0.0');
 `;
 let child:ReturnType<typeof spawn>|undefined;
 try {
  assert.equal(overlapsPreviewControl('/private/tmp'),true);
  assert.equal(overlapsPreviewControl(broker.root),true);
  assert.equal(overlapsPreviewControl(other),false);
  await new Promise<void>(resolve=>unrelated.listen(join(other,'host.sock'),resolve));
  await rename(join(other,'host.sock'),join(other,'3031.sock'));
  const fake=connect(broker.address,()=>fake.write('3031:'+'z'.repeat(43)+'\n'));
  fake.on('error',()=>{});
  await once(fake,'close');
  assert.deepEqual(broker.ports(),[]);
  await assert.rejects(readPreview(broker,3031,'/',false,signal),/preview port is unavailable/);
  assert.equal(otherRequests,0);

  child=spawn(process.execPath,['--require',broker.shim,'-e',script],{
   env:{TMPDIR:other,HELIOS_PREVIEW_SOCKET:broker.address,HELIOS_PREVIEW_CAPABILITY:broker.capability},
   stdio:['ignore','pipe','ignore']
  });
  for (let i=0;i<100 && !broker.ports().includes(3032);i++) await wait(20);
  assert.deepEqual(broker.ports(),[3032]);
  const pages=await Promise.all(Array.from({length:12},()=>readPreview(broker,3032,'/',false,signal)));
  for (const page of pages) {
   assert.equal(Buffer.from(page.content,'base64').toString(),'<h1>Project preview</h1>');
   assert.deepEqual(page.headers,{'content-type':'text/html'});
  }
  assert.equal((await readPreview(broker,3032,'/jump',false,signal)).headers.location,'/docs?ok=1');
  await assert.rejects(readPreview(broker,3032,'/leave',false,signal),/redirected outside/);
  assert.equal((await readPreview(broker,3032,'/',true,signal)).content,'');
  const held=once(child.stdout!,'data',{signal:AbortSignal.timeout(2000)});
  const request=readPreview(broker,3032,'/hold',false,signal);
  const rejected=assert.rejects(request,/unavailable|interrupted/);
  assert.match(String((await held)[0]),/holding/);
  await broker.close();
  await rejected;
  await assert.rejects(lstat(broker.root),{code:'ENOENT'});
 } finally {
  if (child && child.exitCode===null && child.signalCode===null) {
   const exited=once(child,'exit'); child.kill(); await exited;
  }
  await broker.close();
  await new Promise<void>(resolve=>unrelated.close(()=>resolve()));
  await rm(other,{recursive:true,force:true});
 }
});
