#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const repo=resolve(import.meta.dirname,'../..'), app=join(repo,'app');
assert.equal(spawnSync('python3',[join(app,'assemble.py'),'--out',join(app,'dist/index.html')]).status,0);
const work=await mkdtemp(join(tmpdir(),'helios-briefing-combined-')), home=join(work,'home'), root=join(work,'vault','Helios');
await mkdir(home); const now=new Date(), tomorrow=new Date(now); tomorrow.setDate(tomorrow.getDate()+1);
const day=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const stamp=now.toISOString();
const files={
  'Calendar/fixture.md':`---\nid: fixture-event\ntype: event\nsensitivity: local\nsource: {kind: user, ref: fixture}\ndate: "${day(tomorrow)}"\ntitle: Fixture meeting\ncal: personal\ns: 600\ne: 660\nnotes: Bring the fixture agenda\n---\n`,
  'Mail/fixture.md':`---\nid: fixture-mail\ntype: mail\nsensitivity: local\nsource: {kind: service, ref: "gmail:fixture"}\nfrom: Fixture Sender\nwhen: "${stamp}"\nsubj: Fixture reply\nsum: Fixture summary for review\nurgent: true\nneedsReply: true\nstatus: received\n---\nFixture source email\n`,
  'Projects/Fixture project/Project.md':`---\nid: p-fixture-project\ntype: project\nsensitivity: local\nsource: {kind: user, ref: fixture}\nname: Fixture project\nstatus: active\nupdated: "${stamp}"\nnext: Review project plan\nsteps: []\n---\n`,
};
for(const [name,content] of Object.entries(files)){const path=join(root,name);await mkdir(resolve(path,'..'),{recursive:true});await writeFile(path,content);}
const port=await freePort(), env={...process.env,HOME:home,HELIOS_CONNECTORS_DISABLED:'1',HELIOS_SOCKET:join(home,'Library/Application Support/Helios/brain.sock'),HELIOS_VAULT:join(work,'vault'),HELIOS_KNOWLEDGE_DIR:join(work,'knowledge'),HELIOS_PORT:String(port)};
const brain=spawn(process.execPath,[join(repo,'brain/src/main.ts')],{env,stdio:['ignore','pipe','pipe']}); let browser;
try{
  await new Promise((ok,bad)=>{let err='';brain.stderr.on('data',d=>err+=d);brain.stdout.on('data',d=>{if(/listening/.test(d))ok();});brain.once('exit',c=>bad(Error('brain exited '+c+err)));});
  browser=await launchChrome(await loadChromium()); const context=await browser.newContext({viewport:{width:1440,height:1000}}), page=await context.newPage();
  page.setDefaultTimeout(10000); const cdp=await context.newCDPSession(page);await addPasskey(cdp);
  await page.route('**/api/projects',route=>route.fulfill({json:[{id:'p-fixture-project',name:'Fixture project',line:'Fixture activity',ctx:'',icon:'folder',status:['ok','Active'],building:null,agents:[],notes:[],files:[],next:'Review project plan',updatedAt:stamp,steps:[],provenance:{kind:'vault',ref:'Projects/Fixture project/Project.md'}}]}));
  await page.route('**/api/missions',route=>route.request().method()==='GET'?route.fulfill({json:{missions:[{id:'fixture-mission',title:'Fixture mission',status:'active',priority:'high',deadline:'',summary:{next:'Finish milestone',done:1,total:3,blocked:false,stalled:false}}],unreadable:0}}):route.continue());
  await page.route('**/api/overnight',route=>route.fulfill({json:{items:[{id:'fixture-night',task:'Fixture overnight task',state:'done',reviewed:false,result:'Fixture overnight report'}],choices:[]}}));
  await page.route('**/api/briefing/commitments',route=>route.fulfill({json:{items:[{title:'Fixture unfinished task',due:day(now),source:'Reminders',path:'Reminders/Fixture.md'}],unavailable:[]}}));
  await page.goto(`http://localhost:${port}/`);await page.locator('.signin-go').click();await page.locator('.signin').waitFor({state:'detached'});
  await page.waitForFunction(()=>window.Helios && Helios.data.list('mail').some(m=>m.id==='fixture-mail') && Helios.data.list('projects').some(p=>p.id==='p-fixture-project'));
  await page.evaluate(()=>Helios.navigate('briefing','today'));
  const priorities=page.locator('#briefing-priorities');
  for(const value of ['Fixture unfinished task','Prepare for Fixture meeting','Fixture reply','Fixture summary for review','Continue Fixture mission','Finish milestone','Project updated: Fixture project','Review project plan','Fixture overnight task','Fixture overnight report']) await priorities.getByText(value,{exact:false}).first().waitFor();
  assert.match(await priorities.getByText('Continue Fixture mission').locator('xpath=ancestor::a').getAttribute('href'), /fixture-mission/);
  await priorities.getByText('Fixture reply',{exact:false}).click();
  await page.locator('.search-note-reader').getByText('Fixture summary for review').waitFor();
  await page.locator('.search-note-reader button').click();
  console.log('PASS combined briefing: calendar, email, tasks, mission, project and overnight');
} finally {if(browser)await browser.close();brain.kill('SIGTERM');await new Promise(ok=>brain.once('exit',ok));await rm(work,{recursive:true,force:true});}
