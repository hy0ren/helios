#!/usr/bin/env node
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {mockApp} from './fixtures/section-assets.mjs';
import {tmpdir,homedir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const build=resolve(dirname(fileURLToPath(import.meta.url)),'..'),require=createRequire(import.meta.url);
let chromium;
for(const c of [process.env.PLAYWRIGHT_MODULE,...['playwright','playwright-core'].map(n=>{try{return require.resolve(n);}catch{return null;}}),join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)){try{({chromium}=await import(pathToFileURL(c).href));if(chromium)break;}catch{}}
assert(chromium,'Playwright required');
const work=await mkdtemp(join(tmpdir(),'helios-contracts-'));let browser,server;
try {
  const html=join(work,'helios.html'),assembled=spawnSync('python3',[join(build,'assemble.py'),'--out',html],{encoding:'utf8'});assert.equal(assembled.status,0,assembled.stderr);
  server=await mockApp(html);
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BINARY||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const url=`http://127.0.0.1:${server.address().port}/helios.html?mock=1`;await page.goto(url);await page.locator('#tb-search').waitFor();
  const result=await page.evaluate(async()=>{
    const H=Helios,P=H.policy;let calls=0;const check=(v,m)=>{if(!v)throw new Error(m);};
    check(P.decision('unknown','read')==='deny','unknown agent');check(P.decision('recruiter','unknown')==='deny','unknown action');
    check(!P.execute('recruiter','send',{approved:true},()=>calls++).ok,'recruiter denied');check(!P.execute('ledger','money.move',{approved:true},()=>calls++).ok,'ledger denied');
    check(!P.execute('sync','install',{},()=>calls++).ok,'ask needs consent');P.set('sync',{install:'allow',purchase:'allow'});check(P.decision('sync','install')==='ask'&&P.decision('sync','purchase')==='deny','ceilings');check(!P.execute('scout','purchase',{approved:true},()=>calls++).ok&&!P.execute('builder','money.move',{approved:true},()=>calls++).ok,'finances read-only for every agent');
    P.set('recruiter',{send:'allow'});P.set('ledger',{'money.move':'allow'});check(P.decision('recruiter','send')==='deny'&&P.decision('ledger','money.move')==='deny','protected saved invariants');check(calls===0,'blocked callbacks');
    const people=H.data.list('people'),person=people[0],before=JSON.stringify(people);let rejected=false;try{H.data.replace('people',[{...person,cadence:'bad'}]);}catch{rejected=true;}check(rejected&&JSON.stringify(people)===before,'atomic typed rejection');
    rejected=false;try{H.data.replace('people',[{...person,id:undefined}]);}catch{rejected=true;}check(rejected,'external stable ID required');
    const newPeople=people.map(x=>({...x}));newPeople[0].name='Marcus Repository';H.data.replace('people',newPeople);check(people===H.data.list('people')&&people[0].name==='Marcus Repository','canonical identity');
    let finish;const pending=H.data.load('people',{list:()=>new Promise(r=>finish=r)});await H.data.load('people',{list:async()=>newPeople.map(x=>({...x,name:x.id==='marcus'?'Newest Marcus':x.name}))});finish(newPeople);await pending;check(people[0].name==='Newest Marcus','stale load ignored');
    await H.data.load('people',{list:async()=>[{...person,cadence:null}]});check(H.data.status('people').status==='error'&&people[0].name==='Newest Marcus','failed load retained');H.data.replace('people',people);
    const agents=H.data.list('agents').map(x=>({...x}));const added={...agents[0],id:'custom-check',n:'Custom Check'};H.data.replace('agents',[...agents,added]);check(H.agents.list().some(a=>a.id===added.id),'agent source add');check(P.decision(added.id,'read')==='ask','custom safe default');
    H.data.replace('agents',agents);check(!H.agents.list().some(a=>a.id===added.id),'agent source removal');
    H.state.gvNotes={'projects/p-helios':[{id:'test-note',title:'Repository boundary note',body:'One canonical record'}]};
    H.panel.tabs.open('Live panel conversation',{activate:false});
    return true;
  });assert(result);
  // Map sits after Chats without taking a number from the others, and brings its layout library only when it opens.
  const rail=await page.evaluate(()=>[...document.querySelectorAll('#rail-secs [data-sec]')].map(b=>[b.dataset.sec,b.dataset.keys?.match(/\d$/)?.[0]??'']));
  assert.deepEqual(rail.slice(0,4),[['command','1'],['chats','2'],['map',''],['comms','3']]);assert.deepEqual(rail.find(([id])=>id==='plugins'),['plugins','9']);
  assert.equal(await page.evaluate(()=>typeof window.d3),'undefined');
  await page.keyboard.press('Control+3');await page.waitForFunction(()=>Helios.current.section==='comms');await page.keyboard.press('Control+9');await page.waitForFunction(()=>Helios.current.section==='plugins');
  await page.evaluate(()=>Helios.navigate('command','overview'));await page.waitForFunction(()=>Helios.current.section==='command');
  // Native dialog close events are queued: reopening in the same task must dispose the old DOM now.
  assert(await page.evaluate(()=>{
    for(let i=0;i<30;i++){
      Helios.search.open('Live panel conversation');
      const input=document.querySelector('#global-search-input');
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      Helios.search.open('Repository boundary note');
      if(document.querySelectorAll('dialog.global-search').length!==1||document.querySelectorAll('#global-search-input').length!==1)throw new Error('Duplicate palette during rapid reopen');
      Helios.search.close();
      if(document.querySelectorAll('dialog.global-search').length!==0)throw new Error('Palette close was not synchronous');
      // Also cover an outside caller using the native API directly.
      Helios.search.open();document.querySelector('dialog.global-search').close();Helios.search.open();
      if(document.querySelectorAll('dialog.global-search').length!==1)throw new Error('Native close left a stale palette');
      Helios.search.close();
    }
    return true;
  }));
  await page.locator('#tb-search').focus();await page.keyboard.press('Control+k');const dialog=page.locator('dialog.global-search'),input=dialog.locator('#global-search-input');await input.fill('pause Recruiter');await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>Helios.agents.get('recruiter').paused),true);
  await page.keyboard.press('Meta+k');await input.fill('Recruiter');assert.match(await dialog.textContent(),/Paused/);await page.keyboard.press('Escape');assert.equal(await page.locator('#tb-search').evaluate(n=>n===document.activeElement),true);
  await page.keyboard.press('Control+k');await input.fill('open Alex');await page.keyboard.press('Enter');await page.waitForFunction(()=>Helios.current.page==='romantic:Alex');
  await page.keyboard.press('Control+k');await input.fill('Live panel conversation');assert.equal(await dialog.locator('[role=option]').count(),1);await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>Helios.panel.tabs.list().find(t=>t.title==='Live panel conversation').active),true);
  await page.keyboard.press('Control+k');await input.fill('Repository boundary note');assert.equal(await dialog.locator('[role=option]').count(),1);await input.fill('zzzz-no-match');await page.keyboard.press('Enter');assert.equal(await dialog.isVisible(),true);assert.match(await dialog.locator('[role=status]').textContent(),/No results/);await input.fill('');await page.keyboard.press('ArrowDown');assert.equal(await input.getAttribute('aria-activedescendant'),'search-result-1');await page.keyboard.press('ArrowUp');assert.equal(await input.getAttribute('aria-activedescendant'),'search-result-0');await page.keyboard.press('Escape');
  await page.evaluate(()=>Helios.openPermissions('recruiter'));await page.waitForFunction(()=>Helios.current.page==='permissions:recruiter');await page.getByRole('button',{name:'Edit limits'}).click();assert.equal(await page.locator('dialog select[name=send]').inputValue(),'deny');assert.equal(await page.locator('dialog select[name=send]').isDisabled(),true);await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.evaluate(()=>{Helios.policy.set('sync',{install:'deny'});Helios.navigate('plugins','overview');});await page.waitForFunction(()=>Helios.current.section==='plugins');
  // Every plugin install/sync UI control must be blocked before its own listener can mutate state.
  const blocked=await page.evaluate(()=>{
    const H=Helios, before=JSON.stringify(H.state.command);const values=[['data-th','sync'],['data-th','push'],['data-th','install'],['data-inst','pdf'],['data-share','pdf'],['data-tv','sync']];
    values.forEach(([k,v])=>{const b=document.createElement('button');b.setAttribute(k,v);b.textContent='Test install';document.body.appendChild(b);let ran=false;b.addEventListener('click',()=>{ran=true;});b.click();b.remove();if(ran)throw new Error('Denied event reached mutation listener');});return before===JSON.stringify(H.state.command);
  });assert(blocked);
  await page.evaluate(()=>{Helios.policy.set('sync',{install:'ask'});const b=document.createElement('button');b.id='test-policy-install';b.dataset.th='install';b.textContent='Install test skill in Cursor';window.installRuns=0;b.onclick=()=>window.installRuns++;document.body.appendChild(b);});await page.locator('#test-policy-install').click();await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.evaluate(()=>installRuns),0);await page.locator('#test-policy-install').click();await page.locator('dialog button[type=submit]').click();assert.equal(await page.evaluate(()=>installRuns),1);
  // Real install surfaces, rather than only synthetic event targets.
  await page.evaluate(()=>{Helios.policy.set('sync',{install:'deny'});Helios.navigate('plugins','overview');});await page.waitForFunction(()=>Helios.current.section==='plugins'&&Helios.current.page==='overview');
  let snapshot=await page.evaluate(()=>JSON.stringify(Helios.state.command.hubOverride||{}));await page.locator('[data-th="sync"]').click();assert.equal(await page.evaluate(()=>JSON.stringify(Helios.state.command.hubOverride||{})),snapshot);
  await page.evaluate(()=>Helios.navigate('plugins','skills'));await page.waitForFunction(()=>Helios.current.page==='skills');assert(await page.locator('[data-inst]').count());await page.locator('[data-inst]').first().click();assert.equal(await page.evaluate(()=>JSON.stringify(Helios.state.command.hubOverride||{})),snapshot);
  await page.evaluate(()=>{Helios.policy.set('sync',{install:'ask'});Helios.navigate('plugins','overview');});await page.waitForFunction(()=>Helios.current.page==='overview');await page.locator('[data-th="sync"]').click();await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.evaluate(()=>JSON.stringify(Helios.state.command.hubOverride||{})),snapshot);
  await page.evaluate(()=>{Helios.policy.set('sync',{install:'deny'});Helios.navigate('agents','b-hq');});await page.waitForFunction(()=>Helios.current.page==='b-hq');await page.locator('[data-ac="approve"]').first().click();assert.equal(await page.evaluate(()=>!!Helios.state.command.mcpApproved),false);
  await page.evaluate(()=>Helios.navigate('projects','p-helios'));await page.waitForFunction(()=>Helios.current.page==='p-helios');await page.locator('[data-pj="approve"]').click();assert.equal(await page.evaluate(()=>!!Helios.state.command.mcpApproved),false);
  await page.evaluate(()=>{Helios.agents.pause('recruiter',false);Helios.policy.set('recruiter',{read:'deny'});Helios.navigate('command','jobs');});await page.waitForFunction(()=>Helios.current.page==='jobs');let boards=await page.evaluate(()=>Helios.state.command.boards);await page.waitForTimeout(4300);assert.equal(await page.evaluate(()=>Helios.state.command.boards),boards);await page.evaluate(()=>Helios.navigate('agents','b-career'));await page.waitForFunction(()=>Helios.current.page==='b-career');await page.waitForTimeout(4400);assert.equal(await page.evaluate(()=>Helios.state.command.boards),boards);
  await page.evaluate(()=>{Helios.data.replace('notes',[{id:'source-vault-note',title:'Actual source vault note',body:'Loaded through repository',folder:'command/source-vault'}]);});await page.keyboard.press('Control+k');await input.fill('Actual source vault note');assert.equal(await dialog.locator('[role=option]').count(),1);await page.keyboard.press('Enter');await page.waitForFunction(()=>Helios.current.page==='source-vault');assert.match(await page.locator('#main-scroll').textContent(),/Actual source vault note/);
  // Untrusted service values render as text, and active URL schemes fail before commit.
  await page.evaluate(()=>{const x=Helios.data.list('transactions')[0];Helios.data.replace('transactions',[{...x,merchant:'<img src=x onerror="window.sourceInjected=true">'}]);Helios.navigate('pillars','financial:Checking');});await page.waitForFunction(()=>Helios.current.page==='financial:Checking');assert.equal(await page.locator('.wm-tx img').count(),0);assert.match(await page.locator('.wm-tx').textContent(),/<img/);
  await page.evaluate(()=>{const j=Helios.data.list('jobs')[0];Helios.data.replace('jobs',[{...j,t:'<img src=x onerror="window.sourceInjected=true">'}]);Helios.navigate('command','jobs');});await page.waitForFunction(()=>Helios.current.page==='jobs');assert.equal(await page.locator('.jb-table img').count(),0);assert.equal(await page.evaluate(()=>!!window.sourceInjected),false);
  assert(await page.evaluate(()=>{const r=Helios.data.list('runs')[0];try{Helios.data.replace('runs',[{...r,go:['Bad','javascript:alert(1)']}]);return false;}catch{return true;}}));
  await page.evaluate(()=>{Helios.data.replace('jobs',[]);Helios.data.replace('holdings',[]);Helios.navigate('pillars','financial:Brokerage');});await page.waitForFunction(()=>Helios.current.page==='financial:Brokerage');assert.equal((await page.locator('#helios-errors').textContent()).trim(),'');await page.evaluate(()=>Helios.navigate('command','jobs'));await page.waitForFunction(()=>Helios.current.page==='jobs');assert.equal((await page.locator('#helios-errors').textContent()).trim(),'');
  await page.evaluate(()=>Helios.policy.set('sync',{install:'ask'}));
  await page.reload();await page.locator('#tb-search').waitFor();assert.equal(await page.evaluate(()=>Helios.policy.decision('recruiter','send')),'deny');assert.equal(await page.evaluate(()=>Helios.policy.decision('sync','install')),'ask');
  for(const [section,path] of [['agents','city'],['agents','b-career'],['briefing','jobs'],['command','log'],['chats','chat-print'],['pillars','social:Friendship'],['pillars','financial:Checking'],['projects','p-overview'],['connectors','overview'],['plugins','overview'],['briefing','today']]){await page.evaluate(([s,p])=>Helios.navigate(s,p),[section,path]);await page.waitForFunction(([s,p])=>Helios.current.section===s&&Helios.current.page===p,[section,path]);assert.equal((await page.locator('#helios-errors').textContent()).trim(),'');}
  await page.evaluate(() => {
    Helios.data.replace('connectors', Helios.data.list('connectors').filter(c => ['gcal','gmail'].includes(c.id)).map(c => ({ ...c, need: 'Sign in again' })));
    Helios.navigate('connectors', 'linked');
  });
  const calendar = page.locator('.sec-connectors .lrow').filter({ hasText: 'Google Calendar' }).first();
  await calendar.waitFor();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const desc = calendar.locator('.lrow-desc');
    assert.match(await desc.innerText(), /professional/i);
    assert(await desc.evaluate(n => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight), 'full pillar names fit at ' + width);
    assert.equal(await page.locator('.sec-connectors .btn-primary').count(), 1);
    assert.match(await page.locator('.sec-connectors .page-head').innerText(), /2 need attention/);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#tb-search').click();await input.fill('Recruiter');const shots=process.env.HELIOS_SCREENSHOT_DIR||join(build,'shots');await mkdir(shots,{recursive:true});await page.screenshot({path:join(shots,'global-search-desktop.png')});await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(shots,'global-search-mobile.png')});assert(await page.locator('#tb-search').isVisible());assert.equal(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);assert.deepEqual(errors,[]);console.log('contracts/search/policy: all checks passed');
} finally {if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));await rm(work,{recursive:true,force:true});}
