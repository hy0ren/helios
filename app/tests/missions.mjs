#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { overnightQueue } from '../../brain/src/jobs/overnight.ts';
import { Client, Authenticator } from '../../brain/test/helpers/authenticator.ts';

const require = createRequire(import.meta.url);
let chromium;
for (const candidate of [process.env.PLAYWRIGHT_MODULE, ...['playwright','playwright-core'].map(name=>{
  try { return require.resolve(name); } catch { return null; }
}), join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({chromium}=await import(pathToFileURL(resolve(candidate)).href)); if (chromium) break; } catch {}
}
assert(chromium,'Playwright required');
const dir = await mkdtemp(join(tmpdir(),'helios-mission-browser-'));
let browser, server;
try {
  const appDir = join(dir,'app');
  execFileSync('python3',[fileURLToPath(new URL('../assemble.py',import.meta.url)),'--out',join(appDir,'index.html')]);
  const vault = new Vault(join(dir,'vault'));
  await vault.ensureLayout();
  const index = new Index(':memory:'), log = new EventLog(vault);
  const overnight = await overnightQueue({dataDir:dir,now:Date.now,
    choices:async()=>[{agent:'scout',label:'Scout',tool:'claude',fingerprint:'fixture'}],
    start:async()=> 'job-'+ 'a'.repeat(36), cancel:async()=>true});
  server = await startServer({config:{vault:dir,root:vault.root,port:0,dataDir:dir,owner:'',hosts:[]},
    vault,index,log,policy:createPolicy(log),overnight,appDir,probe:async()=>true});
  const url = server.url+'/#/command/missions';
  const privateRoute = server.url+'/api/missions';
  assert.equal((await fetch(privateRoute)).status,401);
  const client = new Client(server.url,'localhost:'+new URL(server.url).port);
  assert.equal((await client.register(new Authenticator())).status,200);
  browser = await chromium.launch({executablePath:process.env.CHROME_BINARY||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const context = await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  await context.addCookies([{name:'helios_session',value:client.cookie.split('=')[1],url:server.url,httpOnly:true,sameSite:'Strict'}]);
  await context.addInitScript(token=>localStorage.setItem('helios.session',token),client.session);
  const page = await context.newPage(), errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(8000);
  const main = page.locator('.view-missions');
  const button = (name,root=main)=>root.getByRole('button',{name,exact:true});
  const dialog = page.getByRole('dialog');
  await page.goto(url);
  await main.getByText('Create a mission to plan and track a goal.').waitFor();
  await button('New mission').focus();
  await page.keyboard.press('Enter');
  await dialog.getByLabel('Goal',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.textContent.includes('New mission'));
  await button('New mission').click();

  const goal = dialog.getByRole('textbox',{name:'Goal',exact:true});
  await dialog.getByRole('combobox',{name:'Priority',exact:true}).waitFor();
  assert.equal(await goal.evaluate(async input=>{
    await customElements.whenDefined('ui-input');
    return input.closest('ui-input').api.setValue('Help me launch the handbook over the next three weeks.',{source:'agent'});
  }),true);
  await dialog.getByLabel('Success criteria').fill('Review the published handbook.');
  await button('Create mission',dialog).click();
  await main.getByRole('heading',{name:'Launch the handbook',exact:true}).waitFor();
  await page.waitForURL(/mission=[0-9a-f-]{36}/);
  await button('Edit budget').click();
  await dialog.getByLabel('Maximum assignments').fill('3');
  await button('Save budget',dialog).click();
  await main.getByText('0 assignments of 3 allowed').waitFor();
  const selected=page.url();
  await main.getByRole('tab',{name:'List',exact:true}).waitFor();
  await main.getByRole('tab',{name:'List',exact:true}).focus();
  await page.keyboard.press('ArrowRight');
  await main.getByRole('tabpanel',{name:'Kanban',exact:true}).getByRole('heading',{name:/In progress/}).waitFor();
  await page.keyboard.press('ArrowRight');
  await main.getByRole('tabpanel',{name:'Timeline',exact:true}).waitFor();
  await page.keyboard.press('ArrowRight');
  await main.getByRole('tabpanel',{name:'Dependencies',exact:true}).getByText('Depends on', {exact:false}).first().waitFor();
  await main.getByRole('tab',{name:'List',exact:true}).click();

  await button('Record decision').click();
  await dialog.getByLabel('Decision',{exact:true}).fill('Publish in the existing handbook.');
  await dialog.getByLabel('Reason',{exact:true}).fill('People already know where to find it.');
  await button('Save decision',dialog).click();
  await main.getByText('Publish in the existing handbook.',{exact:true}).waitFor();
  await button('Add link').click();
  await dialog.getByLabel('Reference',{exact:true}).fill('p-handbook');
  await button('Add context link',dialog).click();
  await main.getByRole('link',{name:'p-handbook'}).waitFor();

  const first='Outline how to launch the handbook';
  await button('Assign '+first).click();
  const start=new Date(Date.now()+3*3600000);
  start.setMinutes(start.getMinutes()-start.getTimezoneOffset());
  await dialog.getByLabel('Start time').fill(start.toISOString().slice(0,16));
  await dialog.getByLabel('Agent brief').fill('Review the public documentation.');
  await button('Confirm and schedule',dialog).click();
  await main.getByText('scout: queued',{exact:true}).waitFor();
  assert.equal(overnight.list()[0].task,'Review the public documentation.');
  await button('Update status for '+first).click();
  const picker=dialog.getByRole('combobox',{name:'Task status'});
  await picker.click();
  await page.getByRole('option',{name:'Done',exact:true}).click();
  await button('Save task status',dialog).click();
  await dialog.getByRole('alert').filter({hasText:'Cancel or finish the assignment'}).waitFor();
  await button('Cancel',dialog).click();
  await overnight.act(overnight.list()[0].id,'cancel');
  await button('Refresh').click();
  await main.getByText('scout: Cancelled',{exact:true}).waitFor();
  await button('Update status for '+first).click();
  await dialog.getByRole('combobox',{name:'Task status'}).click();
  await page.getByRole('option',{name:'Done',exact:true}).click();
  await button('Save task status',dialog).click();
  await dialog.getByRole('alert').filter({hasText:'completion evidence'}).waitFor();
  await dialog.getByLabel('Completion evidence').fill('Outline reviewed and saved.');
  await button('Save task status',dialog).click();
  await main.getByText('Outline reviewed and saved.',{exact:true}).waitFor();

  await page.reload();
  await main.getByText('Outline reviewed and saved.',{exact:true}).waitFor();
  assert.equal(page.url(),selected);
  await page.route(privateRoute,route=>route.abort('internetdisconnected'));
  await button('Refresh').click();
  await main.getByRole('alert').waitFor();
  await main.getByText('Outline reviewed and saved.',{exact:true}).waitFor();
  await page.unroute(privateRoute);
  await button('Refresh').click();
  await main.getByRole('alert').waitFor({state:'hidden'});

  const axe = require('axe-core');
  await page.evaluate(axe.source);
  const results = await page.evaluate(()=>axe.run('.view-missions',{runOnly:['wcag2a','wcag2aa','wcag21aa']}));
  assert.deepEqual(results.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),[]);
  await page.goto(selected+'&noagent=1');
  await main.getByRole('heading',{name:'Launch the handbook',exact:true}).waitFor();
  for (const width of [320,390,430,768,1024,1440,1920]) {
    await page.setViewportSize({width,height:900});
    const fit=await main.evaluate(el=>[el.scrollWidth,el.clientWidth]);
    assert.ok(fit[0]<=fit[1]+1,`Mission view overflows at ${width}px (${fit.join('/')})`);
    if (process.env.HELIOS_MISSION_SCREENSHOTS && [390,1440].includes(width)) {
      await page.waitForFunction(()=>!document.querySelector('.toast-msg'));
      await page.screenshot({path:join(process.env.HELIOS_MISSION_SCREENSHOTS,`mission-${width}.png`)});
    }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS mission control (keyboard, agent controls, assignment, evidence, reload, reconnect, accessibility, seven widths)');
} finally {
  await browser?.close();
  await server?.close();
  await rm(dir,{recursive:true,force:true});
}
