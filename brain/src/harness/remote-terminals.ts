import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createScreen } from '../../../desktop/terminal/screen.mjs';
import { HttpError } from '../auth.ts';
import { canonical, inside, protectedRoots, protection, roots } from './scope.ts';
import { profile } from './tools/sandbox.ts';
import { createPreviewBroker, overlapsPreviewControl, readPreview, type PreviewBroker } from './remote-preview.ts';

const helper = fileURLToPath(new URL('../../../desktop/terminal/pty.py',import.meta.url));
const installation = fileURLToPath(new URL('../../../',import.meta.url));
const lease = 30_000, limit = 8;
const initial = {columns:100,rows:24};
const startingShell = 'Shell starting…';
const dimensions = (input: unknown): input is typeof initial => {
 if (!input || typeof input!=='object') return false;
 const {columns,rows} = input as typeof initial;
 return Number.isInteger(columns) && columns>=20 && columns<=160 && Number.isInteger(rows) && rows>=4 && rows<=55;
};

type Shell = ChildProcessByStdio<Writable,Readable,Readable>;
type Terminal = {
 id: string; owner: string; project: string; path: string; active: () => boolean; touched: number;
 revision: number; status: string; screen: ReturnType<typeof createScreen>; child: Shell;
 controller: Writable; finished: Promise<void>;
 preview?: PreviewBroker; cancellation: AbortController;
};

export function createRemoteTerminals({ folder, protectedPaths }:{folder:(project:string)=>Promise<string>;protectedPaths:string[]}) {
 const terminals = new Map<string,Terminal>();
 const starting = new Set<Promise<unknown>>();
 const stopping = new Set<Promise<void>>();
 let closed = false, sweeping = false;
 const stop = (terminal:Terminal) => {
  if (terminals.delete(terminal.id)) {
   stopping.add(terminal.finished);
   terminal.cancellation.abort();
   void terminal.preview?.close();
   void terminal.finished.then(()=>stopping.delete(terminal.finished));
   terminal.controller.end();
  }
  return terminal.finished;
 };
 const previewBound = async (terminal:Terminal) => {
  if (await folder(terminal.project).catch(()=>null)!==terminal.path) {
   void stop(terminal);
   return false;
  }
  return terminals.get(terminal.id)===terminal && terminal.active() && !terminal.cancellation.signal.aborted;
 };
 const sweep = setInterval(async () => {
  if (sweeping) return;
  sweeping = true;
  try {
   await Promise.all([...terminals.values()].map(async terminal => {
    if (!terminal.active() || Date.now()-terminal.touched>lease ||
        await folder(terminal.project).catch(()=>null)!==terminal.path) await stop(terminal);
   }));
  } finally { sweeping = false; }
 },2000);
 sweep.unref();

 async function start(owner:string,project:string,active:()=>boolean,approvedPath:string,allowPreview:boolean) {
  const cwd = await folder(project);
  if (cwd!==approvedPath) throw new HttpError(409,'The project folder changed. Open the terminal again.');
  const scope = {cwd,dirs:[],protectedPaths:[...protectedPaths,installation]};
  const allowed = await roots(scope), forbidden = await protectedRoots(scope);
  if (overlapsPreviewControl(cwd) || forbidden.some(path=>inside(cwd,path)||inside(path,cwd))) {
   throw new HttpError(403,'The checkout overlaps the Helios installation or its private data');
  }
  const scratch = await mkdtemp(join(await canonical(tmpdir()),'helios-remote-shell-'));
  let preview:PreviewBroker | undefined;
  try {
   if (allowPreview) preview=await createPreviewBroker(cwd);
   const guard = await profile(allowed,scratch,forbidden,undefined,await protection(scope));
   const rules = join(scratch,'shell.sb');
   const previewRules=preview ? `\n(allow file-read-metadata (literal "/private/tmp") (literal ${JSON.stringify(preview.root)}))\n`+
     `(allow file-read* (literal ${JSON.stringify(preview.shim)}))\n`+
     `(allow network-outbound (remote unix-socket (literal ${JSON.stringify(preview.address)})))\n`+
     `(allow network-bind (local unix-socket (subpath ${JSON.stringify(scratch)})))` : '';
   await writeFile(rules,guard.source+'\n(allow file-ioctl (literal (param "HELIOS_PTY")))'+previewRules+'\n',{mode:0o600,flag:'wx'});
   if (closed || !active() || await folder(project)!==cwd) throw new HttpError(409,'The project or sign-in changed');
   const child = spawn('/usr/bin/python3',['-I',helper,String(initial.columns),String(initial.rows),'--sandbox-shell',rules],{
    cwd,stdio:['pipe','pipe','pipe','pipe'],env:{PATH:[dirname(guard.node),...guard.bin,'/usr/bin:/bin:/usr/sbin:/sbin'].join(':'),
     HOME:scratch,TMPDIR:scratch,LANG:'en_US.UTF-8',TERM:'xterm-256color',PS1:'%1~ %# ',OPENSSL_CONF:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',
     ...(preview ? {NODE_OPTIONS:'--require='+preview.shim,HELIOS_PREVIEW_SOCKET:preview.address,HELIOS_PREVIEW_CAPABILITY:preview.capability} : {})},
   });
   const controller = child.stdio[3] as Writable;
   const screen = createScreen(initial.columns,initial.rows,(reply:string)=>{
    if (child.stdin.writable && child.stdin.writableLength<32_768) child.stdin.write(reply);
   });
   const id = randomUUID();
   const terminal:Terminal = {id,owner,project,path:cwd,active,touched:Date.now(),revision:1,status:startingShell,screen,child,controller,preview,cancellation:new AbortController(),
    finished:new Promise(resolve=>child.once('close',code=>{
     if (terminal.status==='Shell running' || terminal.status===startingShell) terminal.status = code===0 ? 'Shell exited' : 'Shell exited ('+(code ?? 'stopped')+')';
     terminal.revision++;
     terminal.touched=Date.now();
     terminal.cancellation.abort();
     void Promise.allSettled([rm(scratch,{recursive:true,force:true}),...(preview?[preview.close()]:[])]).finally(resolve);
    }))};
   const read = (chunk:string) => { screen.write(chunk); terminal.revision++; };
   child.stdout.setEncoding('utf8').on('data',chunk=>{
    if (terminal.status===startingShell) terminal.status='Shell running';
    read(chunk);
   });
   child.stderr.setEncoding('utf8').on('data',read);
   child.stdin.on('error',()=>{});
   controller.on('error',()=>{});
   child.on('error',()=>{terminal.status='Could not start the project shell';terminal.revision++;});
   terminals.set(id,terminal);
   return {id,path:cwd};
  } catch (error) {
   await Promise.allSettled([rm(scratch,{recursive:true,force:true}),...(preview?[preview.close()]:[])]);
   throw error;
  }
 }
 function get(id:string,owner:string,project:string) {
  const terminal = terminals.get(id);
  if (!terminal || terminal.owner!==owner || terminal.project!==project || !terminal.active()) throw new HttpError(404,'Terminal closed');
  if (!terminal.cancellation.signal.aborted) terminal.touched = Date.now();
  return terminal;
 }
 async function getPreview(id:string,owner:string,project:string) {
  const terminal=terminals.get(id);
  if (!terminal?.preview || terminal.owner!==owner || terminal.project!==project || !await previewBound(terminal)) {
   throw new HttpError(404,'The project preview is closed');
  }
  return {terminal,broker:terminal.preview};
 }
 return {
  available:process.platform==='darwin',
  open(owner:string,project:string,active:()=>boolean,approvedPath:string,allowPreview=false) {
   if (closed || process.platform!=='darwin') throw new HttpError(503,'Remote terminal unavailable');
   if (terminals.size+starting.size+stopping.size>=limit) throw new HttpError(409,'Close another project terminal first');
   const operation = start(owner,project,active,approvedPath,allowPreview);
   starting.add(operation);
   return operation.finally(()=>starting.delete(operation));
  },
  state(id:string,owner:string,project:string,after:number) {
   const terminal = get(id,owner,project);
   return after===terminal.revision ? {revision:after} : {revision:terminal.revision,status:terminal.status,screen:terminal.screen.snapshot()};
  },
  async previewServers(owner:string,project:string) {
   const owned=[...terminals.values()].filter(t=>t.owner===owner && t.project===project && t.preview && t.active() && !t.cancellation.signal.aborted);
   const ports=await Promise.all(owned.map(async terminal=>{
    if (!await previewBound(terminal)) return [];
    const found=terminal.preview!.ports();
    return found.map(port=>({id:terminal.id,port,address:'http://127.0.0.1:'+port+'/',revision:terminal.preview!.revision(port)}));
   }));
   return ports.flat();
  },
  async previewRevision(id:string,owner:string,project:string,port:number) {
   const {broker}=await getPreview(id,owner,project);
   const revision=broker.revision(port);
   if (revision===undefined) throw new HttpError(404,'The preview port is unavailable');
   return {revision};
  },
  async preview(id:string,owner:string,project:string,port:number,path:string,head:boolean,signal:AbortSignal) {
   const {terminal,broker}=await getPreview(id,owner,project);
   const response=await readPreview(broker,port,path,head,AbortSignal.any([signal,terminal.cancellation.signal]));
   if (!await previewBound(terminal)) throw new HttpError(404,'The project preview is closed');
   return response;
  },
  act(id:string,owner:string,project:string,input:unknown) {
   const terminal = get(id,owner,project);
   if (!input || typeof input!=='object' || Array.isArray(input)) throw new HttpError(400,'Invalid terminal request');
   const {action,value} = input as {action:unknown;value:unknown};
   if (action==='close') { void stop(terminal); return {ok:true}; }
   if (action==='history') {
    const {from,count}=value as {from:number;count:number} ?? {};
    if (!Number.isSafeInteger(from)||!Number.isSafeInteger(count)||count<1||count>64) throw new HttpError(400,'Invalid terminal history range');
    return {ok:true,...terminal.screen.history(from,count)};
   }
   if (action==='copy-output') {
    if (value!==undefined) throw new HttpError(400,'Invalid terminal copy request');
    const text=terminal.screen.copyText();
    if (!text.trim()) throw new HttpError(409,'There is no terminal output to copy');
    return {ok:true,text};
   }
   if (action==='find') {
    const query=(value as {query?:unknown} | null)?.query;
    if (typeof query!=='string' || !query.trim() || query.length>160) throw new HttpError(400,'Invalid terminal search');
    return {ok:true,...terminal.screen.find(query)};
   }
   if (terminal.status!=='Shell running' && !(terminal.status===startingShell && action==='resize')) throw new HttpError(409,'The shell is unavailable');
   if (action==='resize') {
    if (!dimensions(value)) throw new HttpError(400,'Invalid terminal size');
    if (terminal.controller.writableLength>512) throw new HttpError(409,'The shell is busy');
    terminal.controller.write(value.columns+' '+value.rows+'\n');
    terminal.screen.resize(value.columns,value.rows); terminal.revision++;
   } else if (action==='keys' || action==='mouse-legacy') {
    if (typeof value!=='string' || !value || value.includes('\0') || Buffer.byteLength(value)>65_536 ||
        action==='mouse-legacy'&&!/^\x1b\[M[\x20-\xff]{3}$/.test(value)) throw new HttpError(400,'Invalid terminal input');
    if (!terminal.child.stdin.writable || terminal.child.stdin.writableLength>65_536) throw new HttpError(409,'The shell is busy');
    terminal.child.stdin.write(action==='mouse-legacy' ? Buffer.from(value,'latin1') : value);
   } else throw new HttpError(400,'Invalid terminal action');
   return {ok:true};
  },
  async close() {
   closed = true; clearInterval(sweep);
   await Promise.allSettled([...starting]);
   await Promise.all([...terminals.values()].map(stop).concat([...stopping]));
  }
 };
}
