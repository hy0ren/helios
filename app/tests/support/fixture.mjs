import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { loadChromium, launchChrome, freePort, addPasskey } from '../lib.mjs';

export async function fixture(run,seed=async()=>{}) {
  const root=resolve(import.meta.dirname,'../../..');
  execFileSync('python3',['app/assemble.py','--out','app/dist/index.html'],{cwd:root});
  const dir=await mkdtemp(join(tmpdir(),'hx-')), home=join(dir,'home'), vault=join(dir,'vault');
  let browser,brain;
  try {
    await mkdir(home,{mode:0o700});
    await mkdir(join(vault,'Helios'),{recursive:true});
    await seed({home,vault,dir});
    const port=await freePort(), origin='http://localhost:'+port;
    const env={...process.env,HELIOS_TEST_NO_EXTERNAL:'1',HELIOS_CONNECTORS_DISABLED:'1',HELIOS_SOCKET:join(home,'brain.sock'),
      HELIOS_VAULT:vault,HELIOS_KNOWLEDGE_DIR:join(dir,'libraries'),HELIOS_PORT:String(port),HOME:home,HELIOS_JOBS_DIR:join(dir,'jobs')};
    brain=spawn(process.execPath,['brain/src/main.ts'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
    await new Promise((ok,fail)=>{
      let detail='';
      brain.stderr.on('data',chunk=>{ detail=(detail+chunk).slice(-4000); });
      brain.stdout.on('data',chunk=>{ if (/listening/.test(chunk)) ok(); });
      brain.once('error',fail);
      brain.once('exit',code=>fail(Error('Brain stopped ('+code+') '+detail)));
    });
    browser=await launchChrome(await loadChromium());
    const context=await browser.newContext({viewport:{width:1440,height:950},serviceWorkers:'block',reducedMotion:'reduce'});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(12000);
    await page.route(/^https:\/\//,r=>r.abort());
    await addPasskey(await context.newCDPSession(page));
    await page.goto(origin+'/');
    await page.locator('.signin-go').click();
    await page.waitForFunction(()=>!Helios.booting && Helios.current.section && !document.querySelector('.signin'));
    await run({page,context,browser,origin,errors,dir,vault,home,main:page.locator('#main-scroll')});
    if(errors.length) throw Error(errors.join('\n'));
  } finally {
    await browser?.close();
    if(brain?.pid && brain.exitCode===null && !brain.signalCode) {
      const exited=once(brain,'exit');
      brain.kill('SIGTERM');
      await exited;
    }
    await rm(dir,{recursive:true,force:true,maxRetries:5});
  }
}
