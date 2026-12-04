import {mkdtemp,mkdir,readFile,writeFile,rm,realpath,open,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,dirname} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {profile} from './tools/sandbox.ts';
import {roots,resolve,protection,protectedRoots} from './scope.ts';
import type {Tool,ToolContext} from './tools/types.ts';
import type {Mode} from './session.ts';
export interface Rules {allow:string[];deny:string[]}
type Config={cwd:string;dirs?:readonly string[];mode?:Mode;protectedPaths?:string[]};
type Call={name:string;input:unknown};
const empty=():Rules=>({allow:[],deny:[]});
function parsed(raw:any):Rules {
 const value=raw?.permissions??raw;
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid permission settings');
 for(const key of ['allow','deny'])if(value[key]!==undefined&&(!Array.isArray(value[key])||value[key].length>1000||value[key].some((s:unknown)=>typeof s!=='string'||s.length>1000)))throw Error('Invalid permission rules');
 return {allow:value.allow??[],deny:value.deny??[]};
}
// Only simple literal argv is eligible for saved command permissions. Shell
// expansion, quoting, escapes and operators intentionally fall back to asking.
function argv(command:unknown):string[]|undefined {
 if(typeof command!=='string'||!command.trim()||!/^[A-Za-z0-9_./,:=+@% -]+$/.test(command))return;
 const words=command.trim().split(/ +/);if(words[0].includes('=')||words.some(w=>w==='..'))return;
 return words;
}
function matches(rule:string,name:string,input:any):boolean {
 const m=/^([a-z_]+)\(([^\n]*)\)$/.exec(rule);if(!m||m[1]!==name)return false;
 if(name==='ask_session')return m[2]===input?.session;   // Always allow: that one window
 if(name==='bash'){
  const words=argv(input?.command),pattern=m[2];if(!words||!pattern.endsWith('*'))return false;
  const prefix=argv(pattern.slice(0,-1));return !!prefix&&prefix.length>=2&&prefix.every((w,i)=>words[i]===w);
 }
 const path=input?.path;if(typeof path!=='string'||isAbsolute(path)||path.split('/').includes('..'))return false;
 const pattern=m[2];if(!pattern||pattern.startsWith('/')||pattern.split('/').includes('..'))return false;
 const regex=pattern.split('**').map(p=>p.split('*').map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('[^/]*')).join('.*');
 return new RegExp('^'+regex+'$').test(path.replace(/^\.\//,''));
}
function safeAutoCommand(input:unknown):boolean {
 let raw=typeof (input as any)?.command==='string'?(input as any).command.trim():'';
 const env=/^(PATH=[A-Za-z0-9_./:@-]+(?::\$PATH)?)\s+([\s\S]+)$/.exec(raw);
 if(env){if(env[1].includes('..'))return false;raw=env[2];}
 const words=argv(raw);if(!words?.length)return false;
 const [cmd,sub,arg2]=words;
 if(cmd==='git')return ['status','diff','log','show','branch','rev-parse','ls-files'].includes(sub??'')&&(sub!=='branch'||!words.slice(2).some(w=>/^(-[dDmMcC]|--(delete|move|copy)(?:=|$))/.test(w)));
 if(['ls','pwd','cat','head','tail','wc','grep','rg','find','which','stat','file','echo'].includes(cmd))return true;
 if(cmd==='npm')return sub==='test'||(sub==='run'&&['test','lint','typecheck','check','build','build:app'].includes(arg2??''));
 if(cmd==='pnpm'||cmd==='yarn')return ['test','lint','typecheck','check','build'].includes(sub??'');
 if(cmd==='node')return sub==='--test'||sub==='--check';
 if(cmd==='tsc'||(cmd==='npx'&&sub==='tsc'))return words.includes('--noEmit');
 if(cmd==='pytest'||(cmd==='go'&&sub==='test')||(cmd==='cargo'&&['test','check','clippy'].includes(sub??'')))return true;
 if(cmd==='python3')return sub==='app/assemble.py'||(sub==='-m'&&['unittest','pytest'].includes(arg2??''));
 return false;
}
export function check(tool:Pick<Tool,'name'|'risk'>,input:unknown,ctx:{mode:Mode;rules:Rules}):'allow'|'ask'|'deny' {
 if(ctx.mode==='plan'&&tool.risk!=='read')return 'deny';
 if(ctx.rules.deny.some(r=>matches(r,tool.name,input)))return 'deny';
 if(ctx.mode==='review')return tool.risk==='read'?'allow':'ask';
 if(ctx.rules.allow.some(r=>matches(r,tool.name,input)))return 'allow';
 if(ctx.mode==='turbo')return 'allow';
 if(ctx.mode==='auto')return tool.risk==='read'||tool.risk==='write'||(tool.name==='bash'&&safeAutoCommand(input))?'allow':'ask';
 return tool.risk==='read'||tool.risk==='write'&&ctx.mode==='acceptEdits'?'allow':'ask';
}
export function rememberRule(call:Call):string {
 if(call.name==='bash'){
  const words=argv((call.input as any)?.command);
  if(words?.[0]==='git'&&['status','diff','log','show'].includes(words[1]))return `bash(git ${words[1]}*)`;
 }
 const session=(call.input as any)?.session;
 if(call.name==='ask_session'&&typeof session==='string'&&/^chat-[0-9a-f-]{36}$/.test(session))return `ask_session(${session})`;
 // Exact file paths avoid guessing a folder-wide editing capability.
 const path=(call.input as any)?.path;
 if(['write_file','edit_file'].includes(call.name)&&typeof path==='string'&&/^[A-Za-z0-9_./ -]+$/.test(path)&&!isAbsolute(path)&&!path.split('/').includes('..'))return `${call.name}(${path})`;
 throw Error('Cannot safely remember this operation; choose allow once');
}
// Reads at most limit+1 bytes so an oversized global note is never fully allocated.
async function bounded(path:string):Promise<string> {
 if(!path)return '';
 const handle=await open(path,'r').catch(e=>{if(e.code==='ENOENT')return;throw e;});if(!handle)return '';
 try{const data=Buffer.alloc(1_000_001);let count=0;while(count<data.length){const {bytesRead}=await handle.read(data,count,data.length-count,null);if(!bytesRead)break;count+=bytesRead;}
  if(count>1_000_000)throw Error('Permission settings too large');return data.subarray(0,count).toString('utf8');}
 finally{await handle.close();}
}
let saves:Promise<unknown>=Promise.resolve();const exec=promisify(execFile);
export function createPermissions(options:{vault:{resolve(path:string):Promise<string>};protectedPaths?:string[];beforeIO?:()=>void|Promise<void>;grants?:{covers(cwd:string):Promise<boolean>};dataDir?:string}) {
 // A granted folder (and inside one) is written by helios-agent without prompts, so its .helios/ can only narrow: its allow
 // rules are ignored, and Always allow there is kept in brain data, one file per folder.
 const granted=async(cwd:string)=>!!options.grants&&await options.grants.covers(cwd);
 async function kept(cwd:string){if(!options.dataDir)throw Error('Permission settings unavailable');return join(options.dataDir,'permissions',createHash('sha256').update(await realpath(cwd)).digest('hex')+'.json');}
 async function keptRules(cwd:string):Promise<Rules>{const raw=await bounded(await kept(cwd));return raw?parsed(JSON.parse(raw)):empty();}
 async function project(config:Config,rule?:string):Promise<Rules> {
  if(process.platform!=='darwin')throw Error('Permission settings require macOS sandbox-exec');
  const ctx={cwd:config.cwd,dirs:[...(config.dirs??[])],protectedPaths:[...(options.protectedPaths??[]),...(config.protectedPaths??[])]};
  await roots(ctx);const cwd=await realpath(config.cwd),folder=join(cwd,'.helios'),file=join(folder,'settings.json'),temp=join(folder,`settings.json.tmp-${randomUUID()}`);
  const scratch=await realpath(await mkdtemp(join(tmpdir(),'helios-permission-')));
  try{
   const policy=await protection(ctx);const runtime=await profile([],scratch,await protectedRoots(ctx),undefined,{readPatterns:policy.readPatterns,writePatterns:[]});
   const script=join(scratch,'worker.mjs');await writeFile(script,await readFile(new URL('./permissions-worker.mjs',import.meta.url)),{flag:'wx',mode:0o600});
   // No project subtree grant: the worker can see only these exact destinations.
   const ancestors=[];for(let p=cwd;p!=='/';p=dirname(p))ancestors.push(p);
   const source=runtime.source+`\n(allow file-read-metadata ${ancestors.map(p=>`(literal ${JSON.stringify(p)})`).join(' ')})`+`\n(allow file-read-metadata (literal ${JSON.stringify(cwd)}))\n(allow file-read* file-write* ${[folder,file,temp].map(p=>`(literal ${JSON.stringify(p)})`).join(' ')})\n`+policy.readPatterns.map(p=>`(deny file-read* file-write* (regex ${JSON.stringify(p)}))`).join('\n')+ (await protectedRoots(ctx)).map(p=>`\n(deny file-read* file-write* (subpath ${JSON.stringify(p)}))`).join('');
   await writeFile(join(scratch,'request.json'),JSON.stringify({cwd,folder,file,temp,rule}),{flag:'wx',mode:0o600});
   await options.beforeIO?.();
   const {stdout}=await exec('/usr/bin/sandbox-exec',['-p',source,runtime.node,script],{cwd:scratch,env:{HOME:scratch,TMPDIR:scratch,PATH:'/usr/bin:/bin',OPENSSL_CONF:'/dev/null'},timeout:10000,maxBuffer:2_000_000}).catch(e=>{throw Error('Permission settings unavailable: '+String(e.stderr??e.message).slice(0,1000));});
   // Worker takes trusted configuration from a scratch file, never argv secrets.
   return parsed(JSON.parse(stdout));
  }finally{await rm(scratch,{recursive:true,force:true});}
 }
 async function invoke(config:Config,rule?:string):Promise<Rules> {return project(config,rule);}
 const service={
  async loadRules(config:Pick<Config,'cwd'>):Promise<Rules>{
   const global=await bounded(await options.vault.resolve('System/CLI.md').catch(e=>{if(e.code==='ENOENT')return '';throw e;}));
   const json=/```json\s*([\s\S]*?)```/.exec(global)?.[1]??global.trim();const a=json?parsed(JSON.parse(json)):empty(),project=await invoke(config);
   const b=await granted(config.cwd)?{allow:(await keptRules(config.cwd)).allow,deny:project.deny}:project;return {allow:[...a.allow,...b.allow],deny:[...a.deny,...b.deny]};
  },
  async check(tool:Tool,input:unknown,config:Config&{mode:Mode},rules?:Rules){
   const ctx:ToolContext={cwd:config.cwd,dirs:[...(config.dirs??[])],protectedPaths:[...(options.protectedPaths??[]),...(config.protectedPaths??[])],signal:new AbortController().signal};
   await tool.preflight(input,ctx);
   let normalized=input;
   if(typeof (input as any)?.path==='string'){const path=await resolve((input as any).path,ctx,tool.risk==='write');normalized={...(input as any),path:relative(await realpath(config.cwd),path)};}
   if(config.mode==='plan'&&tool.risk!=='read')return 'deny';
   return check(tool,normalized,{mode:config.mode,rules:rules??await service.loadRules(config)});
  },
  // Saves run one at a time in call order (a global queue taken before any await).
  remember(call:Call,config:Config){const task=saves.then(()=>save(call,config));saves=task.catch(()=>{});return task;},
 };
 async function save(call:Call,config:Config){
   const ctx={cwd:config.cwd,dirs:[...(config.dirs??[])],protectedPaths:[...(options.protectedPaths??[]),...(config.protectedPaths??[])]};
   let normalized=call;
   if(['write_file','edit_file'].includes(call.name)){const path=await resolve((call.input as any)?.path,ctx,true);normalized={...call,input:{...(call.input as any),path:relative(await realpath(config.cwd),path)}};}
   const rule=rememberRule(normalized),cwd=await realpath(config.cwd);
   if(!await granted(cwd))return void await invoke({...config,cwd},rule);
   const file=await kept(cwd),allow=[...new Set([...(await keptRules(cwd)).allow,rule])];if(allow.length>1000)throw Error('Invalid permission rules');
   await mkdir(dirname(file),{recursive:true,mode:0o700});const temp=`${file}.tmp-${randomUUID()}`;
   try{await writeFile(temp,JSON.stringify({allow},null,2)+'\n',{flag:'wx',mode:0o600});await rename(temp,file);}catch(e){await rm(temp,{force:true});throw e;}
 }
 return service;
}
