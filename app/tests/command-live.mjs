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
  /* Weather: no OpenWeather here, so the brain's two read routes are stubbed; the page, the location fix and the Overview readout are what's under test */
  const wxDay=(date,low,high)=>({date,low,high,pop:30,icon:'10d',desc:'Light rain'}),wxCity=(city,tz,temp,home,here=false,lat=0,lon=0)=>({city,country:'XX',lat,lon,home,here,tz,temp,feels:temp-2,desc:'Clear sky',icon:'01d',low:temp-5,high:temp+5,humidity:50,wind:4,pressure:1012,visibility:6,sunrise:1794200000,sunset:1794240000,hours:Array.from({length:8},(_,i)=>({at:1794200000+i*10800,temp:temp+i,pop:i?0:40,icon:'04n'})),days:['2026-11-09','2026-11-10','2026-11-11','2026-11-12','2026-11-13'].map((d,i)=>wxDay(d,temp-6,temp+i))});
  let home = wxCity('Homeville',-21600,41,true,false,41.9,-87.6), holdWeather;
  const here = wxCity('Here Town',-28800,58,false,true,37.4,-122.1), wxAsked = [], hasFix = r => new URL(r.request().url()).searchParams.has('lat');
  const moscow = {...wxCity('Moscow',10800,28,false,false,55.75,37.6), icon:'13d', desc:'Snow'};
  const singapore = {...wxCity('Singapore',28800,86,false,false,1.3,103.8), icon:'01n'};
  await page.route(/\/api\/weather\/cities(\?|$)/,r=>{wxAsked.push(r.request().url());r.fulfill({json:{cities:[...(hasFix(r)?[here]:[]),moscow,home,singapore],list:['Moscow,RU','Singapore,SG']}});});
  await page.route(/\/api\/weather(\?|$)/,async r=>{
    wxAsked.push(r.request().url());
    const reading=hasFix(r)?here:home, held=holdWeather; holdWeather=null;
    if (held) { held.arrived(); await held.gate; }
    await r.fulfill({json:reading});
  });
  /* location allowed: the forecast where Daniel is leads, and the brain gets his coordinates rounded to two places */
  await page.clock.setFixedTime(new Date('2026-11-18T12:00:00Z'));
  await context.grantPermissions(['geolocation'],{origin:server.url});await context.setGeolocation({latitude:41.8781,longitude:-87.6298});
  await page.goto(server.url+'/#/briefing/weather');await page.locator('.wxs-lead').filter({hasText:'Here Town'}).waitFor();
  assert.ok(wxAsked.some(u=>u.endsWith('/api/weather/cities?lat=41.88&lon=-87.63')),wxAsked.join(' '));
  assert.match(await page.locator('.wxs-where').innerText(),/where you are/);
  await page.locator('.wxs-scrub').fill('96');assert.notEqual(await page.locator('.wxs-at').innerText(),'Now','the timeline under the sky plays the hours');
  assert.equal(await page.getByRole('button',{name:'Use my location'}).count(),0,'no location offer while the fix works');
  assert.deepEqual(await page.locator('.wx-row .wx-where b').allTextContents(),['HomevilleHome','Singapore','Moscow'],'home first, then the day moving west; the lead city is not repeated');
  assert.equal(await page.locator('.wx-open').count(),0,'every city starts folded');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.wx-row[data-wx-city="Moscow,XX"]').click();
  assert.equal(await page.locator('.wx-open .wx-day').count(),5);assert.equal(await page.locator('.wx-open .wx-hours>div').count(),8);
  const snow = page.locator('.wx-open .wx-scene[data-wx-sky="snow"][data-wx-light="day"]');
  assert.equal(await snow.getAttribute('aria-hidden'), 'true');
  assert.ok(await snow.evaluate(el => el.getAnimations({subtree:true}).length > 0), 'snow animates in the expanded forecast');
  assert.ok(await snow.locator('.wx-clouds').evaluate(el =>
    el.getAnimations({subtree:true}).filter(a => a.animationName === 'wx-cloud-drift').length === 2), 'both cloud layers drift');
  assert.ok(await snow.evaluate(el => el.getAnimations({subtree:true}).some(a =>
    a.animationName === 'wx-snow-tumble')), 'snowflakes turn independently as they fall');
  // NASA JPL Horizons at 12:00 UTC: Moscow Sun 218.91° azimuth, 7.23° elevation.
  const diskPosition = (disc) => disc.evaluate(el =>
    ['--wx-x', '--wx-y'].map(key => parseFloat(el.style.getPropertyValue(key))));
  const [sunX, sunY] = await diskPosition(snow.locator('.wx-sun'));
  assert.ok(Math.abs(sunX - 59.51) < .2 && Math.abs(sunY - 80.05) < .3, 'the Moscow sun is low in the southwest');
  await page.locator('.wx-row[data-wx-city="Singapore,XX"]').click();
  assert.equal(await page.locator('.wx-open').count(),1,'one city open at a time');
  const nightSky = page.locator('.wx-open .wx-scene[data-wx-sky="clear"][data-wx-light="night"]');
  await nightSky.locator('.wx-stars .wx-particle').first().waitFor({state:'attached'});
  // NASA JPL Horizons at 12:00 UTC: Singapore Moon 195.37° azimuth, 80.50° elevation.
  const [moonX, moonY] = await diskPosition(nightSky.locator('.wx-moon'));
  assert.ok(Math.abs(moonX - 53.76) < 1 && Math.abs(moonY - 19.81) < .5, 'the Singapore moon is high in the south');
  assert.equal(await nightSky.locator('.wx-sun').isVisible(), false, 'the sun is below Singapore’s horizon');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await nightSky.evaluate(el => el.getAnimations({subtree:true}).length), 0, 'reduced motion keeps the sky still');
  await page.locator('.wx-row[data-wx-city="Singapore,XX"]').click();
  assert.equal(await page.locator('.wx-open').count(),0,'clicking the open city folds it');
  /* Global view: every city is a marker (here included), a marker opens its forecast under the map, and the choice sticks */
  await page.getByRole('button',{name:'Global',exact:true}).click();
  await page.locator('.wx-map').waitFor();
  assert.deepEqual((await page.locator('[data-wx-pick]').evaluateAll(n=>n.map(b=>b.dataset.wxPick))).sort(),['Here Town,XX','Homeville,XX','Moscow,XX','Singapore,XX']);
  assert.equal(await page.locator('.wx-mk.here').count(),1,'where you are is marked');
  assert.match(await page.locator('[data-wx-pick="Singapore,XX"]').getAttribute('aria-label'),/^Singapore, 86°, clear sky, \d+:\d\d [AP]M$/);
  await page.locator('[data-wx-pick="Singapore,XX"]').click();
  await page.locator('.wx-sel').filter({hasText:'Singapore'}).waitFor();
  assert.equal(await page.locator('.wx-sel .wx-day').count(),5);assert.equal(await page.locator('.wx-sel .wx-hours>div').count(),8);
  assert.equal(await page.locator('.wx-sel .wx-scene[data-wx-light="night"]').count(),1,'map selection shows the same city sky');
  assert.equal(await page.locator('[data-wx-pick="Singapore,XX"]').getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'Close Singapore'}).click();
  assert.equal(await page.locator('.wx-sel').count(),0,'closing the forecast clears the selection');
  await page.getByRole('button',{name:'Zoom in'}).click();await page.getByRole('button',{name:'Zoom in'}).click();
  assert.equal(await page.locator('.wx-map.wx-named').count(),1,'names show once zoomed in');
  await page.getByRole('button',{name:'Show the whole world'}).click();
  assert.equal(await page.getByRole('button',{name:'Zoom out'}).isDisabled(),true,'back at the whole world');
  const mapBox=await page.locator('.wx-map').boundingBox();await page.mouse.move(mapBox.x+mapBox.width/2,mapBox.y+mapBox.height/2);await page.mouse.wheel(0,-400);
  assert.equal(await page.getByRole('button',{name:'Zoom out'}).isDisabled(),false,'the wheel zooms the map');
  await page.reload();await page.locator('.wx-map').waitFor();
  assert.equal(await page.getByRole('button',{name:'Global',exact:true}).getAttribute('aria-pressed'),'true','the view choice survives a reload');
  await page.getByRole('button',{name:'List',exact:true}).click();await page.locator('.wx-row').first().waitFor();
  await page.goto(server.url+'/#/command/overview');await page.locator('.ov-wx').filter({hasText:'Here Town'}).waitFor();
  assert.match(await page.locator('.ov-wx-now').innerText(),/58°\s*Here Town, clear sky/);
  assert.match(await page.locator('.ov-wx').getAttribute('aria-label'),/Here Town, where you are/);
  assert.ok(wxAsked.some(u=>u.endsWith('/api/weather?lat=41.88&lon=-87.63')),'the Overview asks for the weather where Daniel is');
  /* location refused: the home city leads, no coordinates go out, the refusal is remembered and "Use my location" is the way back */
  await context.clearPermissions();await page.evaluate(()=>localStorage.removeItem('helios.weather.fix'));wxAsked.length=0;
  await page.goto(server.url+'/#/briefing/weather');await page.locator('.wxs-lead').filter({hasText:'Homeville'}).waitFor();
  assert.match(await page.locator('.wxs-where').innerText(),/your home city/);
  await page.getByRole('button',{name:'Use my location'}).waitFor();
  assert.ok(wxAsked.length&&wxAsked.every(u=>!u.includes('lat=')),wxAsked.join(' '));
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('helios.weather.fix')).denied),true);
  await page.goto(server.url+'/#/command/overview');await page.locator('.ov-wx').filter({hasText:'Homeville'}).waitFor();
  assert.match(await page.locator('.ov-wx').getAttribute('aria-label'),/Homeville, your home city/);
  let oldArrived, releaseOld;
  const oldReading = new Promise(resolve=>{oldArrived=resolve;});
  holdWeather = { arrived:oldArrived, gate:new Promise(resolve=>{releaseOld=resolve;}) };
  await page.evaluate(()=>Helios.rerender()); await oldReading;
  await page.evaluate(()=>Helios.navigate('briefing','weather'));
  await page.getByRole('button',{name:'Home city'}).click();
  const weatherDialog=page.locator('dialog[open]');
  assert.deepEqual(await weatherDialog.locator('input').evaluateAll(n=>n.map(i=>i.name)),['city'],'the Home city dialog has no key field');
  await weatherDialog.locator('[name="city"]').fill('New Home');
  let releaseSetup, sawSetup, setups=0;
  const setupGate=new Promise(resolve=>{releaseSetup=resolve;}), setupSent=new Promise(resolve=>{sawSetup=resolve;});
  await page.route('**/api/weather/setup',async r=>{
    setups++; sawSetup(); await setupGate;
    home=wxCity('New Home',-18000,65,true); await r.fulfill({json:home});
  });
  await weatherDialog.locator('form').evaluate(form=>{form.requestSubmit(); form.requestSubmit();});
  await setupSent;
  assert.equal(await weatherDialog.getByRole('button',{name:'Save'}).isDisabled(),true,'a pending setup locks the submit action');
  releaseSetup();
  await weatherDialog.waitFor({state:'detached'});
  await page.locator('.wxs-lead').filter({hasText:'New Home'}).waitFor();
  assert.equal(setups,1,'a second submit cannot start another setup');
  const oldResponse=page.waitForResponse(async r=>r.url().endsWith('/api/weather') && (await r.json()).city==='Homeville');
  releaseOld(); await oldResponse;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  let newArrived, releaseNew;
  const newReading=new Promise(resolve=>{newArrived=resolve;});
  holdWeather={arrived:newArrived,gate:new Promise(resolve=>{releaseNew=resolve;})};
  await page.evaluate(()=>Helios.navigate('command','overview')); await newReading;
  assert.match(await page.locator('.ov-wx-now').innerText(),/65°/,'a read from the old Overview must not replace the newly saved home');
  releaseNew();
  await page.unroute('**/api/weather/setup');
  await context.grantPermissions(['geolocation'],{origin:server.url});
  await page.evaluate(()=>Helios.navigate('briefing','weather'));await page.getByRole('button',{name:'Use my location'}).click();
  await page.locator('.wxs-lead').filter({hasText:'Here Town'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Use my location'}).count(),0,'a fresh fix retires the offer');
  /* the board's cities: remove one, add one with Enter, save sends the new list */
  await page.getByRole('button',{name:'Edit cities'}).first().click();
  const editor=page.locator('dialog[open]');
  assert.deepEqual(await editor.locator('.wx-ed li').evaluateAll(n=>n.map(l=>l.dataset.q)),['Moscow,RU','Singapore,SG']);
  assert.deepEqual(await editor.locator('input').evaluateAll(n=>n.map(i=>i.name)),['add'],'the cities dialog asks for nothing but a city');
  await editor.getByRole('button',{name:'Remove Moscow, RU'}).click();
  await editor.locator('[name="add"]').fill('Berlin , DE'); await editor.locator('[name="add"]').press('Enter');
  let sentList; await page.route('**/api/weather/list',async r=>{sentList=r.request().postDataJSON(); await r.fulfill({json:{list:sentList.cities}});});
  await editor.getByRole('button',{name:'Save'}).click(); await editor.waitFor({state:'detached'});
  assert.deepEqual(sentList,{cities:['Berlin,DE','Singapore,SG']});
  await page.unroute('**/api/weather/list');
  /* no key in .env: the page says where it goes, with no field to paste one, and the Overview shows no weather at all */
  await page.unroute(/\/api\/weather\/cities(\?|$)/);await page.unroute(/\/api\/weather(\?|$)/);
  await page.route(/\/api\/weather(\/cities)?(\?|$)/,r=>r.fulfill({json:{need:'setup'}}));
  await page.reload();await page.locator('.empty').filter({hasText:'Add OPENWEATHER_API_KEY to the .env file in the Helios folder, then try again.'}).waitFor();
  await page.getByRole('button',{name:'Try again'}).waitFor();
  assert.equal(await page.locator('#main-scroll input').count(),0,'no key field on the page');
  await page.evaluate(()=>Helios.navigate('command','overview'));await page.locator('.ov-wx-slot').waitFor();
  await page.waitForFunction(()=>!document.querySelector('.ov-wx-wait'));
  assert.equal(await page.locator('.ov-wx-slot').innerHTML(),'','the Overview shows nothing for weather without a key');
  await page.unroute(/\/api\/weather(\/cities)?(\?|$)/);await context.clearPermissions();
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>Helios.panel.open());
  for(const id of ['hp-force-local','hp-send']){const rect=await page.locator('#'+id).boundingBox();assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=390&&rect.y+rect.height<=844,JSON.stringify({id,rect}));}
  assert.equal(await page.locator('#hp-composer').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  assert.deepEqual(errors,[]); console.log('PASS command-live: models, Knowledge FTS, health, offline, fragmented SSE, narrow composer');
}finally{await browser?.close();await server?.close();await rm(work,{recursive:true,force:true});}
