#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { createHarness } from '../../brain/src/harness/session.ts';
import { addPasskey, launchChrome, loadChromium } from './lib.mjs';
import { writeGitHistory } from './fixtures/git-history.mjs';

const dir=await realpath(await mkdtemp(join(tmpdir(),'helios-time-machine-')));
let browser, server, harness;
try {
  const appDir=join(dir,'app'), dataDir=join(dir,'data'), repo=join(dir,'fixture-project');
  await mkdir(dataDir);
  await mkdir(repo);
  execFileSync('python3',['app/assemble.py','--out',join(appDir,'index.html')]);
  const vault=new Vault(join(dir,'vault'));
  await vault.ensureLayout();
  const index=new Index(':memory:'), log=new EventLog(vault);
  await log.append({type:'action',title:'Tool fixture',agent:'fixture-agent',proj:'fixture-project'});
  const file=join(repo,'readme.txt');
  let checkpoint, session;
  if(process.platform==='darwin') {
    execFileSync('/usr/bin/git',['-C',repo,'init','-q','-b','feature']);
    await writeGitHistory(repo,'feature');
    execFileSync('/usr/bin/git',['-C',repo,'read-tree','HEAD']);
    await writeFile(file,'Saved version\n');
    harness=await createHarness({vault,index,log,dataDir,homeDir:dir,backendFactory:()=>({
      async *turn(){ yield {t:'text',v:'Fixture answer'}; },close(){}
    })});
    ({id:session}=await harness.create({cwd:repo,backend:'Local coder',mode:'plan'}));
    await harness.send(session,'Save this fixture');
    for(let i=0;i<200&&harness.get(session).state!=='idle';i++) await delay(25);
    assert.equal(harness.get(session).state,'idle');
    checkpoint=await harness.saveCheckpoint(session,'Before the edit');
    await writeFile(file,'Current user work\n');
  }
  server=await startServer({config:{vault:dir,root:vault.root,port:0,dataDir,owner:'',hosts:[]},vault,index,log,
    policy:createPolicy(log),appDir,harness,probe:async()=>true});
  assert.equal((await fetch(server.url+'/api/decisions')).status,401);
  browser=await launchChrome(await loadChromium());
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(10000);
  await addPasskey(await context.newCDPSession(page));
  const origin=server.url.replace('127.0.0.1','localhost');
  await page.goto(origin+'/#/command/timeline');
  await page.locator('.signin-go').click();
  await page.getByRole('heading',{name:'Time Machine',exact:true}).waitFor();
  const axe=createRequire(import.meta.url).resolve('axe-core/axe.min.js');
  await page.addScriptTag({path:axe});
  const violations=selector=>page.evaluate(s=>axe.run(s,{runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']})
    .then(result=>result.violations.map(issue=>[issue.id,...issue.nodes.flatMap(node=>node.target)])),selector);
  const dialog=page.getByRole('dialog');
  const record=page.getByRole('button',{name:'Record decision',exact:true});
  await record.press('Enter');
  await dialog.getByLabel('Decision',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.textContent==='Record decision');
  await record.click();
  await dialog.getByLabel('Decision',{exact:true}).fill('Keep the old naming convention');
  assert.equal(await dialog.getByLabel('Reason',{exact:true}).evaluate(async input=>{
    await customElements.whenDefined('ui-textarea');
    return input.closest('ui-textarea').api.setValue('Existing users recognize it.',{source:'agent'});
  }),true);
  await dialog.getByRole('combobox',{name:'Confirmation'}).click();
  await dialog.getByRole('option',{name:'Inferred preference'}).click();
  await dialog.getByText('Link sources',{exact:true}).click();
  await dialog.getByLabel('Evidence references',{exact:true}).fill('Support tickets from March');
  await dialog.getByRole('button',{name:'Save decision'}).click();
  const detail=page.getByRole('region',{name:'Decision details'});
  await detail.getByText('Existing users recognize it.').waitFor();
  await detail.getByText(/Inferred preference/).waitFor();
  await detail.getByText(/Support tickets from March/).waitFor();
  const original=page.url();
  await detail.getByRole('button',{name:'Revise decision'}).click();
  await dialog.getByLabel('Decision',{exact:true}).fill('Adopt descriptive names');
  await dialog.getByLabel('Reason',{exact:true}).fill('The migration now supports aliases.');
  await dialog.getByRole('combobox',{name:'Confirmation'}).click();
  await dialog.getByRole('option',{name:'Confirmed decision'}).click();
  await dialog.getByRole('button',{name:'Save decision'}).click();
  await detail.getByText('The migration now supports aliases.').waitFor();
  assert.equal(new URL(await detail.getByRole('link',{name:'Keep the old naming convention',exact:true}).getAttribute('href'),origin+'/').href,original);
  await page.getByRole('combobox',{name:'Agent',exact:true}).click();
  await page.getByRole('option',{name:'fixture-agent',exact:true}).click();
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByText('Showing 1 of 1 event.',{exact:true}).waitFor();

  if(checkpoint) {
    await page.getByText('Project checkpoints',{exact:true}).click();
    await page.getByRole('combobox',{name:'Project conversation'}).click();
    await page.getByRole('option',{name:'Save this fixture',exact:true}).click();
    const preview=page.getByRole('button',{name:'Preview Before the edit'});
    await preview.click();
    await dialog.getByText('readme.txt',{exact:true}).waitFor();
    if(process.env.HELIOS_SHOTS) {
      await page.locator('#toasts .toast').first().waitFor({state:'hidden'});
      await page.screenshot({path:join(process.env.HELIOS_SHOTS,'time-machine-restore.png')});
    }
    assert.equal(await readFile(file,'utf8'),'Current user work\n','preview leaves current bytes intact');
    const unstamped=await page.evaluate(async ({session,checkpoint})=>{
      const path='/api/harness/sessions/'+session+'/git';
      const {revision}=await Helios.call('POST',path+'/preview-restore',{checkpoint});
      try { await Helios.call('POST',path+'/submit-restore',{checkpoint,revision}); }
      catch(error) { return error.message; }
    },{session,checkpoint:checkpoint.id});
    assert.match(unstamped,/step-up required/i);
    await dialog.getByRole('button',{name:'Confirm restore'}).click();
    await page.getByText(/Recovery checkpoint .* saved/).waitFor();
    assert.equal(await readFile(file,'utf8'),'Saved version\n');
    const recovery=(await harness.listCheckpoints(session)).find(entry=>entry.id!==checkpoint.id);
    assert(recovery,'restore saves a recovery checkpoint');
    assert((await harness.previewCheckpointRestore(session,recovery.id)).paths.includes('readme.txt'));
  }
  for(const width of [320,390,430,768,1024,1440,1920]) {
    await page.setViewportSize({width,height:960});
    const overflows=await page.locator('.history-view').evaluate(node=>{
      if(node.scrollWidth-node.clientWidth<=1) return [];
      const edge=node.getBoundingClientRect().right;
      return [...node.querySelectorAll('*')].filter(child=>child.getBoundingClientRect().right>edge+1)
        .map(child=>child.outerHTML.slice(0,130));
    });
    assert.deepEqual(overflows,[],`Timeline overflow at ${width}px`);
    assert.deepEqual(await violations('.history-view'),[],`Timeline accessibility at ${width}px`);
  }
  if(process.env.HELIOS_SHOTS) {
    await page.locator('#toasts .toast').first().waitFor({state:'hidden'});
    await page.screenshot({path:join(process.env.HELIOS_SHOTS,'time-machine-wide.png')});
  }
  assert.deepEqual(errors,[]);
  console.log('OK: authenticated Time Machine, keyboard and agent input, decision revisions, filters, responsive widths'+(checkpoint?', and passkey-confirmed restore':''));
} finally {
  await browser?.close();
  await server?.close();
  await harness?.close();
  await rm(dir,{recursive:true,force:true});
}
