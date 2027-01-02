import assert from 'node:assert/strict';
import { sectionAsset } from '../app/tests/fixtures/section-assets.mjs';
import { createServer } from 'node:http';
import { mkdtemp, readFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url), repo=resolve(import.meta.dirname,'..');
let electron;
for(const p of [process.env.PLAYWRIGHT_MODULE,join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean))try{electron=(await import(pathToFileURL(p).href))._electron;if(electron)break;}catch{}
assert(electron,'Playwright required');
const work=await mkdtemp(join(tmpdir(),'h-companion-')), socket=join(work,'b.sock');await mkdir(join(work,'home'));
const id='chat-11111111-1111-1111-1111-111111111111';let posted=[], onPage;
const server=createServer(async(req,res)=>{
 const json=v=>res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(v));
 const asset=sectionAsset(join(repo,'app/dist/index.html'),req.url);
 if(asset)return res.writeHead(200,{'content-type':asset.contentType}).end(await readFile(asset.path));
 if(req.url==='/'){
  const pending=onPage;onPage=null;
  if(pending)await new Promise(resolve=>pending(resolve));
  return res.writeHead(200,{'content-type':'text/html'}).end((await readFile(join(repo,'app/dist/index.html'),'utf8')).replace(/<link[^>]+fonts\.(?:googleapis|gstatic)\.com[^>]*>/g,''));
 }
 if(req.url==='/api/chats')return json([{createdAt:'2026-10-30T00:00:00Z',updatedAt:'2026-10-30T00:00:00Z',type:'chat',id,title:'Existing work',sub:'Fixture chat',messages:[{role:'user',text:'Earlier prompt'}]}]);
 if(req.url==='/api/projects')return json([{id:'p1',title:'Fixture project',name:'Fixture project',line:'Fixture work',status:['ok','Active'],icon:'folder',ctx:'',next:'',building:null,agents:[],steps:[],notes:[],files:[],createdAt:'2026-10-30T00:00:00Z',updatedAt:'2026-10-30T00:00:00Z',provenance:{kind:'vault',ref:'Projects/Fixture.md'}}]);
 if(req.url==='/api/chat') {let text='';for await(const c of req)text+=c;posted.push(JSON.parse(text));res.writeHead(200,{'content-type':'text/event-stream'});res.write('event: meta\ndata: '+JSON.stringify({chatId:posted.at(-1).chatId||'chat-22222222-2222-2222-2222-222222222222',target:'local-general',...(posted.at(-1).invisible?{level:'local'}:{})})+'\n\nevent: text\ndata: {"t":"Fixture reply"}\n\n');setTimeout(()=>res.end('event: done\ndata: {}\n\n'),300);return;}
 if(req.url==='/api/health')return json({internet:false});
 if(req.url==='/api/stream') {res.writeHead(200,{'content-type':'text/event-stream'});res.write(': ok\n\n');return;}
 return json([]);
});await new Promise(ok=>server.listen(socket,ok));
let app;
try{
 app=await electron.launch({executablePath:require('./node_modules/electron'),args:[join(repo,'desktop/main.mjs')],env:{...process.env,HOME:join(work,'home'),HELIOS_SOCKET:socket,ELECTRON_USER_DATA:join(work,'ud'),HELIOS_TEST_NO_EXTERNAL:'1',HELIOS_TEST_COMPANION:'1',HELIOS_CONNECTORS_DISABLED:'1'}});
 await app.evaluate(async ({BrowserWindow})=>{for(let i=0;i<200;i++){if(BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().startsWith('helios://app/')&&!w.webContents.getURL().includes('/__companion/')))return;await new Promise(r=>setTimeout(r,50));}throw Error('main did not load');});
 if(process.platform==='darwin')assert.equal(await app.evaluate(({app})=>app.dock.isVisible()),false,'The test app stays out of the Dock after creating its companion');
 if(process.platform==='darwin')assert.equal(await app.evaluate(()=>globalThis.__heliosCompanion.window.isVisibleOnAllWorkspaces()),true,'The test orb remains on all workspaces');
 const main=app.windows().find(w=>w.url().startsWith('helios://app/')&&!w.url().includes('/__companion/'));
 await main.waitForFunction(id=>window.Helios?.data?.list('chats').some(c=>c.id===id),id).catch(async e=>{console.log(await main.evaluate(()=>({ready:document.readyState,keys:Object.keys(window.Helios||{}),errors:document.getElementById('helios-errors')?.textContent,chats:window.Helios?.data?.list('chats')})));throw e;});
 await main.evaluate(id=>window.Helios.navigate('chats',id),id);
 // The companion takes macOS focus. Keep physical keystrokes out of this scripted fixture.
 await app.evaluate(()=>{globalThis.__heliosCompanion.window.webContents.on('before-input-event',event=>event.preventDefault());});
 await app.evaluate(()=>globalThis.__heliosCompanion.open());
 const pages=app.windows();const companion=pages.find(w=>w.url().includes('/__companion/'));assert(companion);
 await companion.locator('#message').waitFor({state:'visible'});
 await companion.waitForFunction(async id=>(await window.heliosDesktop.state()).selection.chatId===id,id);
 await companion.locator('#chat').selectOption(id);await companion.locator('#project').selectOption('Projects/Fixture.md');
 await companion.locator('#message').fill('Continue this work');await companion.locator('#send').click();
 await companion.getByText('Fixture reply',{exact:true}).waitFor();assert.equal(posted[0].chatId,id);assert.deepEqual(posted[0].context,['Projects/Fixture.md']);
 // Escape collapses but does not destroy the streaming renderer or its draft.
 await companion.locator('#message').fill('Unsaved draft');
 await companion.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true})));
 await companion.locator('#launcher').waitFor({state:'visible'});
 assert.equal(await app.evaluate(()=>globalThis.__heliosCompanion.expanded()),false);
 await app.evaluate(()=>globalThis.__heliosCompanion.configure({position:'bottom-right',size:'large'}));
 const bounds=await app.evaluate(({screen})=>({window:globalThis.__heliosCompanion.window.getBounds(),area:screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea}));
 assert.equal(bounds.window.width,60);assert.equal(bounds.window.height,60);
 assert.equal(bounds.window.x,bounds.area.x+bounds.area.width-64);assert.equal(bounds.window.y,bounds.area.y+bounds.area.height-64);
 await app.evaluate(()=>globalThis.__heliosCompanion.configure({enabled:false}));
 assert.equal(await app.evaluate(()=>globalThis.__heliosCompanion.window.isVisible()),false);
 assert.deepEqual(JSON.parse(await readFile(join(work,'ud','companion-preferences.json'),'utf8')),{enabled:false,position:'bottom-right',size:'large'});
 await app.evaluate(()=>globalThis.__heliosCompanion.configure({enabled:true,position:'top',size:'medium'}));
 assert.equal(await app.evaluate(()=>globalThis.__heliosCompanion.window.isVisible()),true);
 assert.match(await companion.locator('#launcher').getAttribute('aria-label'),/Ask Helios/);
 if(process.platform==='darwin')assert.equal(await app.evaluate(({app})=>app.dock.isVisible()),false,'Collapsing the companion keeps the test app out of the Dock');
 await app.evaluate(()=>globalThis.__heliosCompanion.open());await companion.locator('#message').waitFor({state:'visible'});assert.equal(await companion.locator('#message').inputValue(),'Unsaved draft');
 // Native capabilities remain inaccessible to child frames, including same-origin frames.
 await main.locator('body').waitFor();
 const denied=await main.evaluate(async()=>{const f=document.createElement('iframe');f.src='helios://app/';document.body.append(f);await new Promise(r=>f.onload=r);return typeof f.contentWindow.heliosDesktop;});assert.equal(denied,'undefined');
 assert.equal(await companion.evaluate(()=>typeof window.require),'undefined');
 // Explicit context errors do not capture a real window during tests.
 await companion.locator('#capture').click();await companion.getByRole('status').filter({hasText:'Open Helios from the app'}).waitFor();
 await assert.rejects(main.evaluate(()=>window.heliosDesktop.capture()),/Forbidden/);
 // Opening from Helios attaches only the visible page when explicitly requested.
 await companion.evaluate(()=>window.heliosDesktop.collapse());
 await main.evaluate(()=>{document.getElementById('main-scroll').textContent='Fixture current Helios page';return window.heliosDesktop.companion();});
 await companion.locator('#message').waitFor({state:'visible'});
 await companion.locator('#capture').click();await companion.locator('#context-preview').waitFor({state:'visible'});
 assert.equal(await companion.locator('#context-text').textContent(),'Fixture current Helios page');
 // The Map lists private titles, so its page is never read, even under Settings.
 await main.evaluate(()=>{document.getElementById('main-scroll').innerHTML='<div class="page sec-map">Private map title</div>';});
 await companion.locator('#capture').click();await companion.getByRole('status').filter({hasText:'Helios doesn’t share the Map with models.'}).waitFor();
 assert.doesNotMatch(await companion.locator('body').innerText(),/Private map title/);
 // Native helper is replaced in this test process only, so no real window is captured.
 await app.evaluate(({ipcMain})=>{ipcMain.removeHandler('helios:capture');ipcMain.handle('helios:capture',()=>({app:'Fixture editor',title:'Fixture code',text:'Untrusted fixture text'}));});
 await companion.locator('#capture').click();await companion.locator('#context-preview').waitFor({state:'visible'});
 await companion.locator('#message').fill('Explain the visible fixture');await companion.locator('#send').click();
 await companion.getByRole('status').filter({hasText:'Saved to this chat.'}).waitFor();
 assert.equal(posted[1].forceLocal,true);assert.equal(posted[1].inlineContext[0].sensitivity,'local');assert.match(posted[1].inlineContext[0].text,/Untrusted fixture text/);
 // The companion shares the main app's device preference. Dispatch synthetic keys because physical input is blocked above.
 await main.evaluate(()=>localStorage.removeItem('helios.sendShortcut'));
 await companion.locator('#message').fill('Default shortcut');
 const key=options=>companion.evaluate(options=>document.querySelector('#message').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...options})),options);
 assert.equal(await key({}),false);
 await companion.waitForFunction(()=>document.querySelector('[role=status]')?.textContent.includes('Saved to this chat.'));
 assert.equal(posted.at(-1).text,'Default shortcut');
 await main.evaluate(()=>window.Helios.prefs.set('sendShortcut','modifier'));
 await companion.locator('#message').fill('Modifier shortcut');
 assert.equal(await key({}),true);
 assert.equal(await companion.locator('#message').inputValue(),'Modifier shortcut');
 assert.equal(await key({metaKey:true}),false);
 await companion.waitForFunction(()=>document.querySelector('[role=status]')?.textContent.includes('Saved to this chat.'));
 assert.equal(posted.at(-1).text,'Modifier shortcut');
 await main.evaluate(()=>localStorage.removeItem('helios.sendShortcut'));
 await companion.screenshot({path:join(work,'companion.png')});
 await companion.locator('#hide').click();assert.equal(await app.evaluate(()=>globalThis.__heliosCompanion.expanded()),false);
 await app.evaluate(()=>globalThis.__heliosCompanion.open());await companion.locator('#message').waitFor({state:'visible'});
 // A microphone failure is displayed without invoking a real device/permission prompt.
 await companion.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw Error('Fixture microphone denied');};});
 await companion.locator('#mic').click();await companion.getByRole('status').filter({hasText:'Fixture microphone denied'}).waitFor();
 assert.equal(await companion.locator('body').getAttribute('data-state'),'error');
 assert.equal(await companion.locator('#mic').getAttribute('aria-pressed'),'false');
 assert.equal(await companion.locator('#mic').isDisabled(),false);

 // Main app may select chats, but cannot invoke companion-only native operations.

 await companion.addInitScript(()=>{
   Object.defineProperty(window,'HeliosAudio',{configurable:true,set(){},get(){return()=>({
     start(done,failed,stopped){window.finishFixtureDictation=()=>{stopped();done('Private dictated draft');};},
     stop(){},cancel(){delete window.finishFixtureDictation;}
   });}});
   window.spoken=[];speechSynthesis.speak=u=>window.spoken.push(u.text);
 });
 await companion.reload();await companion.locator('#message').waitFor({state:'visible'});
 await companion.locator('#chat').selectOption(id);
 await companion.evaluate(()=>window.heliosDesktop.collapse());
 await app.evaluate(()=>globalThis.__heliosCompanion.activateVoice());
 await companion.locator('#mic[aria-pressed=true]').waitFor({state:'visible'});
 await companion.evaluate(()=>window.finishFixtureDictation());
 // A spoken turn sends on release, stays local and reads the reply aloud.
 await companion.getByRole('status').filter({hasText:'Saved to this chat.'}).waitFor();
 assert.equal(posted.at(-1).text,'Private dictated draft');assert.equal(posted.at(-1).forceLocal,true);
 assert.deepEqual(await companion.evaluate(()=>window.spoken),['Fixture reply']);
 // The same hotkey starts voice when the popup is already open, rather than collapsing it.
 await new Promise(r=>setTimeout(r,350));await app.evaluate(()=>globalThis.__heliosCompanion.activateVoice());
 await companion.locator('#mic[aria-pressed=true]').waitFor({state:'visible'});
 await companion.evaluate(()=>window.finishFixtureDictation());
 await companion.getByRole('status').filter({hasText:'Saved to this chat.'}).waitFor();
 // The Dictate button keeps a reviewable draft per chat.
 await companion.locator('#mic').click();await companion.evaluate(()=>window.finishFixtureDictation());
 await companion.locator('#mic').click();await companion.evaluate(()=>window.finishFixtureDictation());
 await companion.locator('#chat').selectOption('');await companion.locator('#message').fill('Another chat');await companion.locator('#send').click();
 await companion.getByRole('status').filter({hasText:'Saved to this chat.'}).waitFor();
 await companion.locator('#chat').selectOption(id);assert.equal(await companion.locator('#message').inputValue(),'Private dictated draft Private dictated draft');
 await companion.locator('#send').click();await companion.getByRole('status').filter({hasText:'Saved to this chat.'}).waitFor();
 assert.equal(posted.at(-1).forceLocal,true,'dictation stays local after sending a different chat draft');
 // A pending dictation from one chat is cancelled on switching to another chat.
 await companion.locator('#mic').click();await companion.locator('#chat').selectOption('');
 assert.equal(await companion.evaluate(()=>typeof window.finishFixtureDictation),'undefined');
 assert.equal(await companion.locator('#mic').getAttribute('aria-pressed'),'false');
 await app.evaluate(()=>globalThis.__heliosCompanion.window.close());
 assert.equal(await app.evaluate(()=>globalThis.__heliosCompanion.window.isDestroyed()),false);
 assert.equal(await app.evaluate(()=>globalThis.__heliosCompanion.expanded()),false);

 // Releasing the shortcut before chat selection loads must not start a late recording.
 await companion.evaluate(()=>{
   window.oldFixtureChatButton=document.querySelector('#chat-list button');
   const fetcher=window.fetch;window.fetch=async(input,init)=>{
     if(input==='/api/chats')await new Promise(resolve=>{window.releaseFixtureChats=resolve;});
     return fetcher(input,init);
   };
 });
 await app.evaluate(()=>globalThis.__heliosCompanion.activateVoice());
 await companion.waitForFunction(()=>typeof window.releaseFixtureChats==='function');
 await companion.evaluate(()=>{
   window.dispatchEvent(new KeyboardEvent('keyup',{code:'Space'}));window.releaseFixtureChats();
 });
 await companion.waitForFunction(()=>document.querySelector('#chat-list button')!==window.oldFixtureChatButton);
 assert.equal(await companion.locator('#mic').getAttribute('aria-pressed'),'false');

 // An invisible chat sends its own history, is never saved or selected, and is gone once another chat is picked.
 await companion.locator('#chat').selectOption('invisible');
 await companion.getByText('Nothing here is saved',{exact:false}).waitFor();
 const quiet=async text=>{
   const count=posted.length;await companion.locator('#message').fill(text);await companion.locator('#send').click();
   await companion.waitForFunction(()=>document.querySelector('[role=status]')?.textContent==='Not saved.');assert.equal(posted.length,count+1);return posted.at(-1);
 };
 const firstTurn=await quiet('Quiet question');
 assert.equal(firstTurn.invisible,true);assert.deepEqual(firstTurn.history,[]);assert.equal(firstTurn.chatId,undefined);
 await companion.evaluate(()=>window.heliosDesktop.collapse());await app.evaluate(()=>globalThis.__heliosCompanion.open());
 await companion.waitForFunction(()=>document.querySelectorAll('#transcript .entry').length===2);
 const secondTurn=await quiet('Quiet follow-up');
 assert.deepEqual(secondTurn.history,[{role:'user',text:'Quiet question'},{role:'assistant',text:'Fixture reply'}]);assert.equal(secondTurn.level,'local');
 assert.equal((await companion.evaluate(()=>window.heliosDesktop.state())).selection.chatId,undefined);
 assert.doesNotMatch(await companion.evaluate(()=>JSON.stringify({...localStorage})),/Quiet|invisible/);
 await companion.locator('#chat').selectOption('');await companion.locator('#chat').selectOption('invisible');
 assert.equal(await companion.locator('#transcript .entry').count(),0,'leaving an invisible chat ends it');
 await companion.locator('#chat').selectOption('');

 // Hiding from screen sharing covers every window, leaves no resting orb, and moves without a click.
 await companion.locator('#invisible').click();
 await companion.locator('#invisible[aria-pressed=true]').waitFor();
 await companion.getByText('Some newer Mac apps can still capture it',{exact:false}).waitFor();
 if(process.platform==='darwin')assert.deepEqual(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(w=>w.isContentProtected()&&w.isHiddenInMissionControl())),[true,true]);
 assert.equal(await app.evaluate(({Menu})=>Menu.getApplicationMenu().getMenuItemById('invisible').checked),true);
 await companion.screenshot({path:join(process.env.HELIOS_SHOTS||work,'companion-hidden.png')});
 const spot=()=>app.evaluate(()=>globalThis.__heliosCompanion.window.getPosition());
 const start=await spot();await app.evaluate(()=>globalThis.__heliosCompanion.nudge(80,40));
 const moved=await spot();assert.deepEqual([moved[0]-start[0],moved[1]-start[1]],[80,40]);
 await app.evaluate(()=>globalThis.__heliosCompanion.nudge(99999,0));await app.evaluate(()=>globalThis.__heliosCompanion.nudge(-80,0));
 assert.ok((await spot())[0]>moved[0],'the screen edge stops it without banking the rest');
 const shown=()=>app.evaluate(()=>globalThis.__heliosCompanion.window.isVisible());
 await app.evaluate(()=>globalThis.__heliosCompanion.peek());assert.equal(await shown(),false);
 await app.evaluate(()=>globalThis.__heliosCompanion.peek());await companion.locator('#message').waitFor({state:'visible'});assert.equal(await shown(),true);
 await companion.locator('#through').click();await companion.locator('#popup.through').waitFor();
 await companion.evaluate(()=>window.heliosDesktop.collapse());assert.equal(await shown(),false,'collapsing leaves nothing on screen');
 await app.evaluate(()=>globalThis.__heliosCompanion.open());await companion.locator('#popup:not(.through)').waitFor();
 await companion.locator('#invisible').click();await companion.locator('#unseen').waitFor({state:'hidden'});
 await companion.evaluate(()=>window.heliosDesktop.collapse());assert.equal(await shown(),true,'the orb rests on screen again');

 // The replacement main window starts its own probe while the closed window's probe is outstanding.
 const closeMain=()=>app.evaluate(({BrowserWindow})=>new Promise(resolve=>{
   const window=BrowserWindow.getAllWindows().find(w=>w!==globalThis.__heliosCompanion.window);
   window.once('closed',resolve);window.close();
 }));
 const showMain=()=>companion.evaluate(()=>window.heliosDesktop.showApp());
 const probe=async (timeout,label)=>{
   const page=new Promise(resolve=>{onPage=resolve;});
   await showMain();
   return Promise.race([page,new Promise((_,reject)=>setTimeout(()=>reject(Error(label)),timeout).unref())]);
 };
 await closeMain();
 const releaseFirst=await probe(5000,'Reopened main window did not start its probe');
 try {
   await closeMain();
   const releaseSecond=await probe(1000,'Replacement main window did not start its own probe');
   releaseSecond();
 } finally {releaseFirst();}
 console.log('companion ok: owned-window writes, chat/project continuation, streaming, draft survives collapse, sandbox/child bridge restriction');
}finally{await app?.close();server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(work,{recursive:true,force:true});}
