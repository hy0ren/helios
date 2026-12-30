import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { mkdir, mkdtemp, rm, readFile } from 'node:fs/promises';
import { freePort } from '../app/tests/lib.mjs';
import { brain } from './restart.mjs';
import { createUpdates } from './update.mjs';

const run=promisify(execFile), root=resolve(import.meta.dirname,'..');
test('signed local package, isolated preparation, activation and rollback serve matching brain and UI', {skip:process.platform!=='darwin',timeout:240000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'hx-package-')),home=join(dir,'h'),socket=join(home,'b.sock');
  await mkdir(home,{mode:0o700});
  t.after(()=>rm(dir,{force:true,recursive:true,maxRetries:4}));
  const env={...process.env,HOME:home,HELIOS_VAULT:join(dir,'vault'),HELIOS_SOCKET:socket,HELIOS_KNOWLEDGE_DIR:join(dir,'libs'),
    HELIOS_CONNECTORS_DISABLED:'1',HELIOS_TEST_NO_EXTERNAL:'1',HELIOS_JOBS_DIR:join(dir,'jobs'),HELIOS_PORT:String(await freePort())};
  const build=(...args)=>run(process.execPath,['desktop/build-app.mjs',...args],{cwd:root,env,timeout:90000});
  const updates=createUpdates(join(home,'Applications'));
  await build();
  const first=(await updates.inspect()).installed;
  const verify=async expected=>{
    const proc=spawn(process.execPath,['--input-type=module','-e',
      "import {loadInstalled} from './tools/release/installed.mjs'; await loadInstalled(); await import('./brain/src/service.ts');"],
      {env,cwd:root,stdio:['ignore','pipe','pipe']});
    let err='';
    try {
      await new Promise((ok,bad)=>{
        proc.stderr.on('data',chunk=>{err=(err+chunk).slice(-3500);});
        proc.stdout.on('data',chunk=>{if(String(chunk).includes('listening'))ok();});
        proc.once('exit',code=>bad(Error('Boot failed '+code+' '+err)));
        proc.once('error',bad);
      });
      const {json,status}=await brain(socket,'GET','/api/releases');
      assert.equal(status,200);
      assert.equal(json.running.builtAt,expected.builtAt);
      assert.equal(json.ui.builtAt,expected.builtAt);
      assert.equal((await brain(socket,'GET','/api/update-readiness')).json.ready,true);
      const html=await readFile(join(updates.installed,'Contents/Resources/app/ui/index.html'),'utf8');
      assert(html.includes(expected.builtAt));
    } finally {
      if(proc.exitCode===null && !proc.signalCode) {const exited=once(proc,'exit');proc.kill('SIGTERM');await exited;}
    }
  };
  await verify(first);
  await build('--prepare');
  const state=await updates.inspect();
  assert.equal(state.installed.builtAt,first.builtAt);
  assert.notEqual(state.candidate.builtAt,first.builtAt);
  await updates.apply('install',verify);
  await updates.apply('rollback',verify);
  assert.equal((await updates.inspect()).installed.builtAt,first.builtAt);
});
