import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { watch, type FSWatcher } from 'node:fs';
import { request } from 'node:http';
import { createServer, type Socket } from 'node:net';
import { EventEmitter, once } from 'node:events';
import { join } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../auth.ts';
import { inside } from './scope.ts';

const maxBytes = 8 * 1024 * 1024;
const requestLimit = 16, portLimit = 16, idlePerPort = 4;
const generated = new Set(['.git','node_modules','.next','.vite','.turbo','dist','coverage','.DS_Store','Thumbs.db']);
const parent='/private/tmp', prefix=join(parent,'helios-preview-control-');
export const overlapsPreviewControl = (path:string) => inside(path.toLowerCase(),parent) || path.toLowerCase().startsWith(prefix);
export const previewPort = (value:number) => Number.isInteger(value) && value>0 && value<=65535 && value!==4100;

export async function createPreviewBroker(checkout?:string) {
 const root=await mkdtemp(prefix), address=join(root,'broker.sock'), shim=join(root,'listen.cjs');
 const capability=randomBytes(32).toString('base64url');
 const peers=new Set<Socket>();
 const ports=new Map<number,{idle:Set<Socket>;live:number;opened:number}>();
 const events=new EventEmitter().setMaxListeners(requestLimit+1);
 const closed=new AbortController();
 let clock=0, changed=0;
 let watcher:FSWatcher|undefined, pendingChange:NodeJS.Timeout|undefined;
 let closing:Promise<void>|undefined;
 function stopWatching() {
  watcher?.close();
  watcher=undefined;
  clearTimeout(pendingChange);
 }
 function startWatching() {
  if (!checkout || watcher) return;
  try {
   // Publish a counter only. The watcher never reads project files or returns paths.
   watcher=watch(checkout,{recursive:true,persistent:false},(_event,path)=>{
    if (!path || path.split('/').some(part=>!part || part==='..' || generated.has(part))) return;
    clearTimeout(pendingChange);
    pendingChange=setTimeout(()=>{changed=++clock;},350);
    pendingChange.unref();
   });
   watcher.once('error',stopWatching);
  } catch { /* Manual reload stays available when the file watcher cannot start. */ }
 }
 const server=createServer(socket=>{
  if (closed.signal.aborted || peers.size>=portLimit*idlePerPort+requestLimit+8) { socket.destroy(); return; }
  peers.add(socket);
  socket.on('error',()=>socket.destroy());
  const deadline=setTimeout(()=>socket.destroy(),5000);
  deadline.unref();
  socket.once('close',()=>{clearTimeout(deadline);peers.delete(socket);});
  let frame=Buffer.alloc(0);
  function register(chunk:Buffer) {
   if (frame.length+chunk.length>50) { socket.destroy(); return; }
   frame=Buffer.concat([frame,chunk]);
   if (!frame.includes(10)) return;
   const match=/^([1-9]\d{0,4}):([A-Za-z0-9_-]{43})\n$/.exec(frame.toString('latin1'));
   const port=Number(match?.[1]);
   if (!match || !previewPort(port) || !timingSafeEqual(Buffer.from(match[2]),Buffer.from(capability))) {
    socket.destroy(); return;
   }
   let state=ports.get(port);
   if (!state) {
    if (ports.size>=portLimit) { socket.destroy(); return; }
    state={idle:new Set(),live:0,opened:++clock};
    ports.set(port,state);
    startWatching();
   }
   if (state.idle.size>=idlePerPort) { socket.destroy(); return; }
   state.live++;
   state.idle.add(socket);
   socket.off('data',register);
   socket.on('data',discardEarlyData);
   clearTimeout(deadline);
   socket.once('close',()=>{
    state.idle.delete(socket);
    if (--state.live===0) {
     ports.delete(port);
     if (!ports.size) stopWatching();
    }
   });
   events.emit(String(port));
  }
  socket.on('data',register);
 });
 function discardEarlyData(this:Socket) { this.destroy(); }
 try {
  await copyFile(new URL('./preview-listen.cjs',import.meta.url),shim);
  server.listen(address);
  await once(server,'listening');
  server.on('error',()=>{void close();});
 } catch (error) { await close(); throw error; }
 function close() {
  if (closing) return closing;
  closed.abort();
  stopWatching();
  for (const socket of peers) socket.destroy();
  closing=new Promise<void>(resolve=>server.close(()=>resolve()))
   .then(()=>rm(root,{recursive:true,force:true}).catch(()=>{}));
  return closing;
 }
 async function take(port:number,signal:AbortSignal) {
  if (!ports.has(port)) throw new HttpError(404,'The preview port is unavailable');
  const available=AbortSignal.any([signal,closed.signal,AbortSignal.timeout(2000)]);
  while (!available.aborted) {
   const state=ports.get(port);
   if (!state) break;
   for (const socket of state.idle) {
    state.idle.delete(socket);
    if (socket.destroyed || !socket.writable || socket.readableEnded) continue;
    socket.off('data',discardEarlyData);
    return socket;
   }
   try { await once(events,String(port),{signal:available}); } catch { break; }
  }
  throw new HttpError(404,'The preview port is unavailable');
 }
 function revision(port:number) {
  const state=ports.get(port);
  return state && Math.max(state.opened,changed);
 }
 return {root,address,shim,capability,close,take,requests:0,revision,
  ports:()=>[...ports.keys()].sort((a,b)=>a-b)};
}

export type PreviewBroker=Awaited<ReturnType<typeof createPreviewBroker>>;
export async function readPreview(broker:PreviewBroker,port:number,path:string,head:boolean,signal:AbortSignal) {
 if (!previewPort(port) || !path.startsWith('/') || path.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(path) || path.length>4096) {
  throw new HttpError(400,'Invalid preview address');
 }
 if (broker.requests>=requestLimit) throw new HttpError(429,'The preview has too many requests');
 broker.requests++;
 try {
  const socket=await broker.take(port,signal);
  if (signal.aborted) { socket.destroy(); throw new HttpError(404,'The preview was closed'); }
  return await new Promise<{status:number;headers:Record<string,string>;content:string}>((resolve,reject)=>{
   const origin='http://127.0.0.1:'+port;
   const client=request({createConnection:()=>socket,path,method:head?'HEAD':'GET',signal,headers:{host:'127.0.0.1:'+port,connection:'close'}},upstream=>{
    const status=upstream.statusCode || 502, headers:Record<string,string>={};
    for (const key of ['content-type','content-encoding']) {
     const value=upstream.headers[key];
     if (typeof value==='string') headers[key]=value;
    }
    if (status>=300 && status<400 && upstream.headers.location) {
     const location=URL.parse(upstream.headers.location,origin+path);
     if (!location || location.origin!==origin || location.username || location.password) {
      reject(new HttpError(403,'The preview redirected outside its server')); client.destroy(); return;
     }
     headers.location=location.pathname+location.search+location.hash;
    }
    let size=0;
    const chunks:Buffer[]=[];
    upstream.on('data',(chunk:Buffer)=>{
     size+=chunk.length;
     if (size>maxBytes) { reject(new HttpError(413,'The preview response is too large')); client.destroy(); return; }
     chunks.push(chunk);
    });
    upstream.once('end',()=>resolve({status,headers,content:Buffer.concat(chunks).toString('base64')}));
    const interrupted=()=>reject(new HttpError(502,'The preview response was interrupted'));
    upstream.once('error',interrupted);
    upstream.once('aborted',interrupted);
   });
   const deadline=setTimeout(()=>{
    reject(new HttpError(504,'The preview response timed out'));
    client.destroy();
   },10_000);
   client.once('close',()=>clearTimeout(deadline));
   client.once('error',()=>reject(new HttpError(502,'The project server is unavailable')));
   client.end();
  });
 } finally { broker.requests--; }
}
