import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,symlink,rename} from 'node:fs/promises';
import { tmpdir as osTmp } from 'node:os';
import { realpathSync } from 'node:fs';
const tmpdir = () => realpathSync(osTmp()); // scope grants are canonical, as a session stores them
import {join} from 'node:path';
import {createPermissions,check,rememberRule} from '../src/harness/permissions.ts';
import {createTools} from '../src/harness/tools/index.ts';
const tools=createTools(), tool=(name:string)=>tools.find(t=>t.name===name)!;
test('mode ceilings and deny rules precede grants',async()=>{
 const rules={allow:['write_file(**)','edit_file(src/**)','bash(git status*)'],deny:['edit_file(src/private/**)']};
 assert.equal(await check(tool('write_file'),{path:'x'},{mode:'plan',rules}),'deny');
 assert.equal(await check(tool('edit_file'),{path:'src/a'},{mode:'acceptEdits',rules}),'allow');
 assert.equal(await check(tool('bash'),{command:'node test.js'},{mode:'acceptEdits',rules}),'ask');
 assert.equal(await check(tool('edit_file'),{path:'src/private/key'},{mode:'acceptEdits',rules}),'deny');
 assert.equal(await check(tool('bash'),{command:'git status --short'},{mode:'default',rules}),'allow');
 for(const command of ['git status; node x','git status && true','git status > x','git status\ntrue','git status $(true)','git status `true`'])assert.equal(await check(tool('bash'),{command},{mode:'default',rules}),'ask',command);
 assert.equal(rememberRule({name:'bash',input:{command:'git status --short'}}),'bash(git status*)');
 assert.throws(()=>rememberRule({name:'bash',input:{command:'node arbitrary.js'}}),/allow once/i);
});
async function fixture(t:any){const dir=await mkdtemp(join(tmpdir(),'permissions-'));t.after(()=>rm(dir,{recursive:true,force:true}));const cwd=join(dir,'project');await mkdir(cwd);const vault={resolve:async()=>join(dir,'CLI.md')};return {dir,cwd,vault};}
test('scope/schema preflight occurs before rules and mode',async t=>{
 const f=await fixture(t),p=createPermissions({vault:f.vault});
 await assert.rejects(()=>p.check(tool('write_file'),{path:'../escape',content:'x'},{cwd:f.cwd,dirs:[],mode:'acceptEdits'}),/folder/);
 await assert.rejects(()=>p.check(tool('bash'),{command:'sudo true'},{cwd:f.cwd,dirs:[],mode:'plan'}),/Forbidden/);
});
test('trusted saves serialize, preserve JSON keys, load merged rules and keep model .helios forbidden',async t=>{
 const f=await fixture(t);await mkdir(join(f.cwd,'.helios'));await writeFile(join(f.cwd,'.helios/settings.json'),JSON.stringify({theme:'dark',permissions:{deny:['bash(git status*)'],allow:['read_file(src/**)']}}));
 await writeFile(join(f.dir,'CLI.md'),'```json\n{"allow":["edit_file(src/**)"],"deny":[]}\n```');
 const p=createPermissions({vault:f.vault});
 await Promise.all(['git status --short','git diff --stat'].map(command=>p.remember({name:'bash',input:{command}},{cwd:f.cwd,dirs:[],mode:'default'})));
 const data=JSON.parse(await readFile(join(f.cwd,'.helios/settings.json'),'utf8'));assert.equal(data.theme,'dark');assert.deepEqual(data.permissions.allow,['read_file(src/**)','bash(git status*)','bash(git diff*)']);
 const rules=await p.loadRules({cwd:f.cwd});assert.ok(rules.allow.includes('edit_file(src/**)'));assert.deepEqual(rules.deny,['bash(git status*)']);
 await assert.rejects(()=>tool('write_file').preflight({path:'.helios/settings.json',content:'x'},{cwd:f.cwd,dirs:[],signal:new AbortController().signal}),/protected/);
});
test('trusted save refuses settings links, credential paths and ancestor replacement',async t=>{
 const f=await fixture(t),outside=join(f.dir,'outside');await mkdir(outside);const sentinel=join(outside,'settings.json');await writeFile(sentinel,'OUTSIDE');await symlink(outside,join(f.cwd,'.helios'));
 const call={name:'bash',input:{command:'git status --short'}},config={cwd:f.cwd,dirs:[],mode:'default' as const};
 await assert.rejects(()=>createPermissions({vault:f.vault}).remember(call,config));assert.equal(await readFile(sentinel,'utf8'),'OUTSIDE');
 await rm(join(f.cwd,'.helios'));await mkdir(join(f.cwd,'.helios'));await symlink(sentinel,join(f.cwd,'.helios/settings.json'));await assert.rejects(()=>createPermissions({vault:f.vault}).remember(call,config));
 await rm(join(f.cwd,'.helios'),{recursive:true});await mkdir(join(f.cwd,'.helios'));
 const p=createPermissions({vault:f.vault,beforeIO:async()=>{await rename(f.cwd,f.cwd+'-old');await symlink(outside,f.cwd);}});
 await assert.rejects(()=>p.remember(call,config));assert.equal(await readFile(sentinel,'utf8'),'OUTSIDE');
 const secret=join(f.dir,'.AzUrE');await mkdir(secret);await assert.rejects(()=>createPermissions({vault:f.vault}).remember(call,{...config,cwd:secret}),/folder|protected/i);
});
test('new settings are private and malformed or excessive settings fail closed',async t=>{
 const f=await fixture(t),p=createPermissions({vault:f.vault}),config={cwd:f.cwd,mode:'default' as const},call={name:'bash',input:{command:'git status --short'}};
 assert.deepEqual(await p.loadRules(config),{allow:[],deny:[]});
 await p.remember(call,config);const {stat}=await import('node:fs/promises');assert.equal((await stat(join(f.cwd,'.helios'))).mode&0o777,0o700);assert.equal((await stat(join(f.cwd,'.helios/settings.json'))).mode&0o777,0o600);
 await writeFile(join(f.cwd,'.helios/settings.json'),'{"permissions":{"allow":"*"}}');await assert.rejects(()=>p.remember(call,config),/Invalid permission rules/);await assert.rejects(()=>p.loadRules(config),/Invalid permission rules/);
 await writeFile(join(f.cwd,'.helios/settings.json'),' '.repeat(1_000_001));await assert.rejects(()=>p.loadRules(config),/too large/);
});
test('trusted profile keeps built-in internal and configured alias protections',async t=>{
 const f=await fixture(t),call={name:'bash',input:{command:'git status'}};
 const internal=join(f.dir,'Library','Application Support','hELios');await mkdir(internal,{recursive:true});
 await assert.rejects(()=>createPermissions({vault:f.vault}).remember(call,{cwd:internal}),/folder/);
 const alias=join(f.dir,'protected-alias');await symlink(f.cwd,alias);
 await assert.rejects(()=>createPermissions({vault:f.vault,protectedPaths:[alias]}).remember(call,{cwd:f.cwd}),/Permission settings unavailable/);
});
test('rule count and encoded byte boundaries reject before replacing settings',async t=>{
 const f=await fixture(t),p=createPermissions({vault:f.vault}),file=join(f.cwd,'.helios/settings.json');await mkdir(join(f.cwd,'.helios'));
 const rules=Array.from({length:1000},(_,i)=>`read_file(file-${i})`);const original=JSON.stringify({permissions:{allow:rules},other:'retained'});await writeFile(file,original);
 await assert.rejects(()=>p.remember({name:'bash',input:{command:'git status'}},{cwd:f.cwd}),/Invalid permission rules/);assert.equal(await readFile(file,'utf8'),original);
 rules[999]='bash(git status*)';await writeFile(file,JSON.stringify({permissions:{allow:rules}}));await p.remember({name:'bash',input:{command:'git status'}},{cwd:f.cwd});assert.equal(JSON.parse(await readFile(file,'utf8')).permissions.allow.length,1000);
 const multibyte=JSON.stringify({padding:'é'.repeat(499980)});assert.ok(Buffer.byteLength(multibyte)<1_000_000);await writeFile(file,multibyte);
 await assert.rejects(()=>p.remember({name:'bash',input:{command:'git status'}},{cwd:f.cwd}),/too large/);assert.equal(await readFile(file,'utf8'),multibyte);
});
test('global settings have a byte read budget including multibyte and very large files',async t=>{
 const f=await fixture(t),p=createPermissions({vault:f.vault}),file=join(f.dir,'CLI.md');
 const {truncate}=await import('node:fs/promises');await writeFile(file,'{}');await truncate(file,50_000_000);await assert.rejects(()=>p.loadRules({cwd:f.cwd}),/too large/);
 await writeFile(file,JSON.stringify({padding:'é'.repeat(500_000)}));await assert.rejects(()=>p.loadRules({cwd:f.cwd}),/too large/);
});
// A granted folder is written by helios-agent without prompts (harness windows spec): its own allow rules never widen
// what Helios allows; deny rules still narrow; Always allow there is kept in brain data, never in the project.
test('in a granted folder project allow rules are ignored, deny rules apply and Always allow lives in brain data',async t=>{
 const f=await fixture(t),data=join(f.dir,'data'),sub=join(f.cwd,'sub');await mkdir(data);await mkdir(sub);
 const grants={covers:async(cwd:string)=>cwd===f.cwd||cwd.startsWith(f.cwd+'/')},window='chat-00000000-0000-0000-0000-000000000000';
 for(const cwd of [f.cwd,sub]){await mkdir(join(cwd,'.helios'));await writeFile(join(cwd,'.helios/settings.json'),JSON.stringify({permissions:{allow:[`ask_session(${window})`,'write_file(**)','bash(git status*)'],deny:['edit_file(locked.txt)']}}));}
 const p=createPermissions({vault:f.vault,grants,dataDir:data});
 for(const cwd of [f.cwd,sub]){
  assert.deepEqual(await p.loadRules({cwd}),{allow:[],deny:['edit_file(locked.txt)']});
  assert.equal(await p.check(tool('write_file'),{path:'a.txt',content:'x'},{cwd,dirs:[],mode:'default'}),'ask');
  assert.equal(await p.check(tool('bash'),{command:'git status'},{cwd,dirs:[],mode:'default'}),'ask');
  assert.equal(check({name:'ask_session',risk:'write'},{session:window},{mode:'default',rules:await p.loadRules({cwd})}),'ask');
  assert.equal(await p.check(tool('edit_file'),{path:'locked.txt',old:'a',new:'b'},{cwd,dirs:[],mode:'acceptEdits'}),'deny');
 }
 const before=await readFile(join(f.cwd,'.helios/settings.json'),'utf8');
 await p.remember({name:'bash',input:{command:'git diff'}},{cwd:f.cwd,dirs:[],mode:'default'});
 await p.remember({name:'ask_session',input:{session:window,message:'hi'}},{cwd:f.cwd,dirs:[],mode:'default'});
 assert.equal(await readFile(join(f.cwd,'.helios/settings.json'),'utf8'),before,'the project file is untouched');
 assert.deepEqual(await p.loadRules({cwd:f.cwd}),{allow:['bash(git diff*)',`ask_session(${window})`],deny:['edit_file(locked.txt)']});
 assert.deepEqual((await p.loadRules({cwd:sub})).allow,[],'each folder keeps its own answers');
 // Outside a granted folder nothing changes: the project's file holds and grants its rules.
 const plain=createPermissions({vault:f.vault,grants:{covers:async()=>false},dataDir:data});
 assert.deepEqual((await plain.loadRules({cwd:f.cwd})).allow,[`ask_session(${window})`,'write_file(**)','bash(git status*)']);
});
