#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createChatService } from '../../brain/src/chat.ts';
import { Caps } from '../../brain/src/caps.ts';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { Client, Authenticator } from '../../brain/test/helpers/authenticator.ts';

import { Knowledge } from '../../brain/src/knowledge.ts';
import { DatabaseSync } from 'node:sqlite';
const require = createRequire(import.meta.url); let chromium;
for (const candidate of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(candidate).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
const work = await mkdtemp(join(tmpdir(), 'helios-command-ui-'));
let browser, server;
try {
  const vault = new Vault(join(work, 'vault')); await vault.ensureLayout(); const index = new Index(':memory:'); const log = new EventLog(vault);
  const root = join(work, 'libraries'); await mkdir(root);
  function database(path, title, ref) {
    const db = new DatabaseSync(path); db.exec('CREATE VIRTUAL TABLE entries USING fts5(id UNINDEXED,title,body,ref UNINDEXED)');
    db.prepare('INSERT INTO entries VALUES (?,?,?,?)').run('1', title, 'Quantum fixture body', ref); db.close();
  }
  database(join(root,'papers.db'), 'Quantum paper', 'https://arxiv.org/abs/1');
  database(join(root,'places.db'), 'Quantum place', 'javascript:alert(1)');
  let releaseUpdate; const updateGate = new Promise(resolve => { releaseUpdate = resolve; });
  const knowledge = await Knowledge.create(vault, { root, download: async (_id, path) => { await updateGate; database(path, 'Quantum updated', 'https://example.com/updated'); } });
  const entries = [{id:'local-general',name:'Fixture General',role:'general',loaded:false,port:4111,sizeGB:7.5,memGB:0}, {id:'local-coder',name:'Fixture Coder',role:'coder',loaded:false,port:4112,sizeGB:9,memGB:0}];
  const actions = [];
  const models = { status:()=>entries, load:async id=>{actions.push('load:'+id); if(id==='local-coder') throw new Error('Not enough memory: needs 9.90 GB, 1.00 GB free'); entries[0].loaded=true;entries[0].memGB=8.25;}, unload:async id=>{actions.push('unload:'+id);entries[0].loaded=false;entries[0].memGB=0;},close:async()=>{} };
  const chat = createChatService({ vault,index,caps:new Caps(work),dataDir:work,models:{url:()=> 'http://127.0.0.1:1'},internet:async()=>false,local:async function*(){yield {kind:'text',text:'Offline fixture answer'};yield {kind:'done'};} });
  server = await startServer({config:{vault:work,root:vault.root,port:0,dataDir:work,owner:'',hosts:[]},vault,index,log,policy:createPolicy(log),appDir:resolve('app/dist'),models,knowledge,chat,probe:async()=>false});
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`); assert.equal((await client.register(new Authenticator())).status,200);
  browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_BINARY||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  await context.addCookies([{name:'helios_session',value:client.cookie.split('=')[1],url:server.url,httpOnly:true,sameSite:'Strict'}]);
  await context.addInitScript(token=>localStorage.setItem('helios.session',token),client.session);
  const page=await context.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  await page.goto(server.url+'/#/command/models');
  await page.getByRole('button',{name:'Load Fixture General',exact:true}).click();
  await page.getByRole('button',{name:'Unload Fixture General',exact:true}).waitFor();
  assert.match(await page.locator('#main-scroll').innerText(),/8.25/);
  await page.getByRole('button',{name:'Unload Fixture General',exact:true}).click();
  await page.getByRole('button',{name:'Load Fixture General',exact:true}).waitFor();
  await page.getByRole('button',{name:'Load Fixture Coder',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Not enough memory: needs 9.90 GB, 1.00 GB free'}).waitFor();
  assert.deepEqual(actions,['load:local-general','unload:local-general','load:local-coder']);
  assert.equal(await page.locator('.page-sample').count(),0);
  await page.evaluate(()=>Helios.navigate('command','knowledge'));
  await page.locator('[data-library="wikipedia"]').filter({hasText:'not installed'}).waitFor();
  assert.match(await page.locator('[data-library="wikipedia"]').innerText(),/Unknown/);
  await page.locator('#kn-q').fill('Quantum');await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.locator('[data-library-results="papers"]').filter({hasText:'Quantum paper'}).waitFor();
  await page.locator('[data-library-results="osm"]').filter({hasText:'Quantum place'}).waitFor();
  assert.equal(await page.locator('[data-library-results="osm"] a').count(),0);
  assert.equal(await page.locator('[data-library-results="papers"] a').getAttribute('href'),'https://arxiv.org/abs/1');
  await page.getByRole('button',{name:'Update Research papers',exact:true}).click();
  await page.getByRole('button',{name:'Update Research papers',exact:true}).filter({hasText:'Updating'}).waitFor();
  await page.locator('#kn-q').press('Enter');
  await page.locator('[data-library-results="papers"]').filter({hasText:'Quantum paper'}).waitFor();
  assert.equal(await page.locator('#kn-q').isEnabled(),true);
  releaseUpdate();
  await page.locator('[data-library-results="papers"]').filter({hasText:'Quantum updated'}).waitFor();
  await page.evaluate(()=>Helios.navigate('command','system'));await page.waitForFunction(()=>Helios.conn.health);
  const health=await page.evaluate(()=>Helios.conn.health.studio);
  for(const [key,total,used] of [['memory',health.memTotal,health.memUsed],['disk',health.diskTotal,health.diskUsed]]) {
    const text=await page.locator('[data-health="'+key+'"]').innerText();
    assert.ok(text.includes(String(Math.round(total/1073741824))),text);assert.ok(text.includes(String(Math.round(used/1073741824))),text);
  }
  assert.equal(await page.locator('[data-temp]').innerText(),'—');
  assert.doesNotMatch(await page.locator('#main-scroll').innerText(),/1,240 rpm|Health 96|80-core|Sample/);
  await page.locator('#tb-conn').filter({hasText:'Offline'}).waitFor();
  await page.evaluate(()=>{Helios.panel.open();Helios.panel.tabs.open();});
  await page.locator('#hp-input').fill('Offline question');await page.locator('#hp-send').click();
  await page.locator('#hp-thread').filter({hasText:'Offline fixture answer'}).waitFor();
  assert.match(await page.locator('#hp-thread').innerText(),/Local general/);
  const stream = await page.evaluate(async()=>{
    const original=window.fetch;const events=[];
    try {
      const bytes=new TextEncoder().encode('event: delta\r\ndata: {"text":"한글 🪐"}\r\n\r\nevent: done\r\ndata: {}\r\n\r\n');
      window.fetch=async()=>new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i++)c.enqueue(bytes.slice(i,i+1));c.close();}}));
      await Helios.chat.request({},(event,data)=>events.push([event,data]));
      window.fetch=async()=>new Response('event: delta\n'+'data: {"text":"unfinished"}\n\n');
      let eof='';try {await Helios.chat.request({},()=>{});}catch(e){eof=e.message;}
      return {events,eof};
    }finally{window.fetch=original;}
  });
  assert.deepEqual(stream.events,[['delta',{text:'한글 🪐'}],['done',{}]]);assert.match(stream.eof,/before completion/);
  /* Weather: no OpenWeather here, so the brain's two read routes are stubbed; the page and the Overview readout are what's under test */
  const wxDay=(date,low,high)=>({date,low,high,pop:30,icon:'10d',desc:'Light rain'}),wxCity=(city,tz,temp,home)=>({city,country:'XX',home,tz,temp,feels:temp-2,desc:'Clear sky',icon:'01d',low:temp-5,high:temp+5,humidity:50,wind:4,pressure:1012,visibility:6,sunrise:1794200000,sunset:1794240000,hours:Array.from({length:8},(_,i)=>({at:1794200000+i*10800,temp:temp+i,pop:i?0:40,icon:'04n'})),days:['2026-11-09','2026-11-10','2026-11-11','2026-11-12','2026-11-13'].map((d,i)=>wxDay(d,temp-6,temp+i))});
  await page.route('**/api/weather/cities',r=>r.fulfill({json:{cities:[wxCity('Moscow',10800,28,false),wxCity('Homeville',-21600,41,true),wxCity('Singapore',28800,86,false)]}}));
  await page.route('**/api/weather',r=>r.fulfill({json:wxCity('Homeville',-21600,41,true)}));
  await page.goto(server.url+'/#/briefing/weather');await page.waitForSelector('.wx-row');
  assert.deepEqual(await page.locator('.wx-row .wx-where b').allTextContents(),['HomevilleHome','Singapore','Moscow'],'home first, then the day moving west');
  assert.equal(await page.locator('.wx-open').count(),0,'every city starts folded');
  await page.locator('.wx-row[data-wx-city="Moscow"]').click();
  assert.equal(await page.locator('.wx-open .wx-day').count(),5);assert.equal(await page.locator('.wx-open .wx-hours>div').count(),8);
  await page.locator('.wx-row[data-wx-city="Singapore"]').click();
  assert.equal(await page.locator('.wx-open').count(),1,'one city open at a time');
  await page.locator('.wx-row[data-wx-city="Singapore"]').click();
  assert.equal(await page.locator('.wx-open').count(),0,'clicking the open city folds it');
  await page.goto(server.url+'/#/command/overview');await page.waitForSelector('.ov-wx');
  assert.match(await page.locator('.ov-wx-now').innerText(),/41°\s*Clear sky/);
  await page.unroute('**/api/weather/cities');await page.unroute('**/api/weather');
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>Helios.panel.open());
  for(const id of ['hp-force-local','hp-send']){const rect=await page.locator('#'+id).boundingBox();assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=390&&rect.y+rect.height<=844,JSON.stringify({id,rect}));}
  assert.equal(await page.locator('#hp-composer').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  assert.deepEqual(errors,[]); console.log('PASS command-live: models, Knowledge FTS, health, offline, fragmented SSE, narrow composer');
}finally{await browser?.close();await server?.close();await rm(work,{recursive:true,force:true});}
