#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { Caps } from '../../brain/src/caps.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { createChatService } from '../../brain/src/chat.ts';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
assert.equal(spawnSync('python3', ['app/assemble.py', '--out', 'app/dist/index.html']).status, 0);
const dir = await mkdtemp(join(tmpdir(), 'helios-chat-ui-'));
const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
const index = new Index(':memory:'), log = new EventLog(vault);
await vault.write('Knowledge/private.md', {id:'private-note',type:'note',title:'Private balance',folder:'command/knowledge',sensitivity:'local',source:{kind:'user',ref:'fixture'}}, 'PRIVATE_NOTE_BODY');
await index.rebuild(vault, log);
let fail = false, cloudCalls = 0, hold = false, stopped = false;
const local = async function*(_url, _messages, signal) {
 yield { kind: 'text', text: 'Stream <img src=x onerror=alert(1)> ' };
 if (hold) { await new Promise(resolve => { if (signal.aborted) resolve(); else signal.addEventListener('abort', resolve, { once: true }); }); stopped = true; return; }
 await new Promise(r => setTimeout(r, 180)); yield { kind: 'text', text: '안녕 complete' }; yield { kind: 'done' };
};
const chat = createChatService({ vault, index, caps: new Caps(dir), dataDir: dir, models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true, local, claude: async function*(opts) { cloudCalls++; if (fail) { fail = false; yield { kind: 'error', message: 'Injected failure' }; } else { yield* local(null, null, opts.signal); } }, ground: async () => ({ passages: [{ lib: 'Library', t: 'Safe source', ref: 'https://example.com/source' }, {lib:'Unsafe',t:'Unsafe source',ref:'javascript:alert(1)'}], block: '' }) });
const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, index, log, policy: createPolicy(log), appDir: new URL('../dist', import.meta.url).pathname, chat, probe: async () => true });
let browser;
try {
 browser = await chromium.launch({ headless:true, executablePath:process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
 const context = await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}), page = await context.newPage(); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000);
 const errors=[]; page.on('pageerror',e=>errors.push(e.message)); const requests=[]; page.on('request',r=>{if(r.url().endsWith('/api/chat'))requests.push(r.postDataJSON());});
 const cdp=await context.newCDPSession(page); await cdp.send('WebAuthn.enable'); await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true}});
 await page.goto(server.url); await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({state:'detached'});
 await page.evaluate(()=>Helios.panel.open());
 await page.locator('#hp-model').click(); await page.getByRole('menuitemradio',{name:/^Claude/}).click(); await page.locator('#hp-model').click(); await page.getByRole('menuitem',{name:/^Effort/}).click(); await page.getByRole('menuitemradio',{name:/^High/}).click();
 assert.equal((await page.locator('#hp-model').innerText()).replace(/\s+/g,' '),'Claude High','one chip shows the model and how hard it thinks');
 // One menu: models with number keys, then effort and more models.
 await page.locator('#hp-model').click(); await page.getByRole('menuitem',{name:/^Effort/}).waitFor();
 assert.deepEqual(await page.locator('[role="menu"] .mi-key').allTextContents(),['1','2','3','4','5']);
 await page.keyboard.press('2');
 assert.equal(await page.locator('[role="menu"]').count(),0,'a number picks and closes');
 // / previews commands; Esc hides them for that word and keeps the text; Enter then sends what was typed.
 const box=page.locator('#hp-input'), slash=page.locator('#hp-slash-picker');
 await box.pressSequentially('/mo'); await slash.filter({hasText:'Choose a model'}).waitFor();
 await page.keyboard.press('Escape'); await slash.waitFor({state:'detached'});
 assert.equal(await box.inputValue(),'/mo','Esc keeps what was typed');
 assert.equal(await page.evaluate(()=>Helios.panel.isOpen()),true,'Esc only closes the preview');
 await box.pressSequentially('d'); await page.waitForTimeout(50);
 assert.equal(await slash.count(),0,'stays hidden while you finish the word');
 await box.fill(''); await box.pressSequentially('/mo'); await slash.waitFor();
 await page.keyboard.press('Enter'); await page.getByRole('menuitem',{name:/^Effort/}).waitFor();
 assert.equal(await box.inputValue(),'','the command is not left in the box'); await page.keyboard.press('Escape');
 // @ previews notes the same way, and Esc leaves it alone.
 await page.evaluate(()=>{window.realNotes=Helios.chat.notes;Helios.chat.notes=async()=>[{id:'a',title:'Base plan',provenance:{kind:'vault',ref:'Wellness/Base plan.md'}}];});
 const at=page.locator('#hp-note-picker');
 await box.fill(''); await box.pressSequentially('see @ba'); await at.filter({hasText:'Wellness/Base plan.md'}).waitFor();
 await page.keyboard.press('Escape'); await at.waitFor({state:'detached'});
 await box.pressSequentially('s'); await page.waitForTimeout(50); assert.equal(await at.count(),0); await box.fill('');
 // Esc and focus changes also dismiss lookups that haven't returned yet.
 for (const dismiss of ['escape', 'blur']) {
   await page.evaluate(()=>{Helios.chat.notes=()=>new Promise(resolve=>{window.releaseNoteLookup=resolve;});});
   await box.fill('@ba');
   if (dismiss === 'escape') await box.press('Escape');
   else await page.locator('#hp-model').focus();
   await page.evaluate(async()=>{window.releaseNoteLookup([{id:'a',title:'Base plan',provenance:{ref:'Wellness/Base plan.md'}}]); await new Promise(requestAnimationFrame);});
   assert.equal(await at.count(),0,'a dismissed lookup cannot reopen the picker');
   assert.equal(await box.inputValue(),'@ba');
   assert.equal(await page.evaluate(()=>Helios.panel.isOpen()),true);
   await box.fill('');
 }
 await page.evaluate(()=>{Helios.chat.notes=window.realNotes;});
 await page.locator('#hp-force-local').click(); await page.locator('#hp-input').fill('Panel question'); await page.locator('#hp-send').click();
 await page.locator('#hp-thread', {hasText:'안녕 complete'}).waitFor();
 assert.equal(requests[0].choice,'Claude'); assert.equal(requests[0].effort,'High'); assert.equal(requests[0].forceLocal,true);
 assert.match(await page.locator('#hp-thread').innerText(),/Local general · stays on the Studio/);
 assert.equal(await page.locator('#hp-thread img').count(),0);
 assert.equal(await page.locator('#hp-thread a[href="https://example.com/source"]').count(),1);
 assert.equal(await page.locator('#hp-thread a[href^="javascript:"]').count(),0);
 await page.waitForFunction(()=>Helios.data.list('chats').length===1 && !Helios.panel.tabs.list().some(t=>t.status==='run'));
 const id=requests[0].chatId || await page.evaluate(()=>Helios.data.list('chats')[0].id);
 await page.evaluate(id=>Helios.navigate('chats',id),id);
 await page.locator('#cx-in').fill('Unsent draft before first send');
 for await (const event of chat.stream({text:'Draft refresh fixture',choice:'Local general',effort:'Low',context:[]},new AbortController().signal)) {}
 await page.waitForFunction(()=>Helios.data.list('chats').length===2);
 assert.equal(await page.locator('#cx-in').inputValue(),'Unsent draft before first send','unsent draft survives real collection refresh');
 await page.locator('#cx-in').fill('Full chat question'); await page.locator('[data-cx="send"]').click();
 await page.locator('.cx-log .entry.ai p',{hasText:'안녕 complete'}).nth(1).waitFor(); assert.equal(requests.at(-1).chatId,id); assert.equal(requests.at(-1).text,'Full chat question');
 await page.evaluate(()=>{Helios.panel.open(); Helios.panel.tabs.open();});
 await page.locator('#hp-force-local').click(); fail=true;
 await page.locator('#hp-input').fill('Failure question'); await page.locator('#hp-send').click();
 await page.getByRole('button',{name:'Retry locally',exact:true}).click();
 await page.locator('#hp-thread',{hasText:'안녕 complete'}).waitFor(); assert.equal(requests.at(-1).forceLocal,true); assert.ok(/^chat-/.test(requests.at(-1).chatId));
 await page.evaluate(()=>Helios.navigate('pillars','financial:Checking')); await page.waitForFunction(()=>Helios.current.page==='financial:Checking');
 await page.locator('#main-scroll [data-ai]').first().click({button:'right'}); await page.locator('.cm-ask input').fill('Explain balance'); await page.locator('.cm-ask input').press('Enter');
 await page.locator('.minichat',{hasText:'안녕 complete'}).waitFor(); assert.equal(requests.at(-1).forceLocal,true); assert.deepEqual(requests.at(-1).context,[]); assert.match(requests.at(-1).inlineContext[0].text,/Read-only via Plaid/);
 await page.waitForFunction(()=>!document.querySelector('.minichat .composer.thinking')); await page.locator('.minichat textarea').fill('Follow up'); await page.locator('.minichat form').evaluate(f=>f.requestSubmit()); await page.waitForFunction(()=>document.querySelectorAll('.minichat .chat-reply').length===2 && document.querySelectorAll('.minichat .chat-reply')[1].textContent.includes('complete'));  assert.equal(requests.at(-1).forceLocal,true);
 await page.locator('.minichat [data-mc="close"]').click();
 // Recents reflect durable brain records, ordered newest first and capped at five.
 for (let i=0;i<6;i++) for await (const event of chat.stream({text:'Recent '+i,choice:'Local general',effort:'Low',context:[]},new AbortController().signal)) {}
 await page.waitForFunction(()=>Helios.data.list('chats').length>=9);
 const newest=await page.evaluate(()=>Helios.data.list('chats').slice().sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0,5).map(c=>c.id));
 await page.evaluate(()=>Helios.panel.open()); await page.locator('#hp-history').click(); assert.equal(await page.locator('.menu.float [role="menuitem"]').count(),5);
 await page.locator('.menu.float [role="menuitem"]').first().click(); await page.waitForFunction(id=>Helios.current.section==='chats' && Helios.current.page===id,newest[0]);
 assert.equal(await page.locator('#rail [data-sec="chats"]').count(),1);
 // Keyboard @ selections attach only the note path; local note sensitivity overrides Claude.
 await page.evaluate(()=>{Helios.panel.open(); Helios.panel.tabs.open();});
 const callsBeforeNote=cloudCalls;
 await page.locator('#hp-input').fill('@Private');
 await page.locator('#hp-note-picker').waitFor({timeout:2000});
 await page.locator('#hp-input').press('ArrowDown'); await page.keyboard.press('Enter');
 assert.match(await page.locator('#hp-ctx').innerText(),/Private balance/);
 await page.locator('#hp-input').fill('Explain selected note'); await page.locator('#hp-send').click();
 const beforeBusyBubble=await page.locator('#hp-thread .entry.me').count();
 await page.locator('#hp-quick [data-q]').first().click();
 assert.equal(await page.locator('#hp-thread .entry.me').count(),beforeBusyBubble,'busy quick command does not append an unsent bubble');
 await page.locator('#hp-thread',{hasText:'안녕 complete'}).waitFor();
 assert.equal(requests.at(-1).choice,'Claude'); assert.equal(requests.at(-1).forceLocal,false); assert.match(await page.locator('#hp-thread').innerText(),/Local general/); assert.deepEqual(requests.at(-1).context,['Knowledge/private.md']); assert.deepEqual(requests.at(-1).inlineContext,[]);
 assert.doesNotMatch(JSON.stringify(requests.at(-1)),/PRIVATE_NOTE_BODY/); assert.equal(cloudCalls,callsBeforeNote);
 await page.waitForFunction(()=>!Helios.panel.tabs.list().some(t=>t.status==='run'));
 const noteId=await page.evaluate(()=>Helios.data.list('chats').find(c=>c.messages[0].text==='Explain selected note').id);
 await page.evaluate(id=>Helios.navigate('chats',id),noteId);
 await page.locator('#cx-in').fill('@Private'); await page.locator('#cx-note-picker').waitFor();
 const requestsBeforeSelection=requests.length; await page.locator('#cx-in').press('Enter');
 assert.equal(requests.length,requestsBeforeSelection,'Enter selects note without sending a chat request');
 await page.locator('#cx-in').fill('Chat note context');
 for await (const event of chat.stream({text:'Selected context refresh',choice:'Local general',effort:'Low',context:[]},new AbortController().signal)) {}
 await page.waitForFunction(()=>Helios.data.list('chats').some(c=>c.messages[0].text==='Selected context refresh'));
 assert.equal(await page.locator('#cx-in').inputValue(),'Chat note context'); assert.match(await page.locator('#cx-ctx').innerText(),/Private balance/);
 await page.locator('[data-cx="send"]').click(); await page.locator('.cx-log .entry.ai p',{hasText:'안녕 complete'}).nth(1).waitFor(); assert.deepEqual(requests.at(-1).context,['Knowledge/private.md']);
 await page.waitForFunction(()=>!document.querySelector('.cx-composer.thinking'));
 // Stop cancels the provider while preserving the next draft, in both chat surfaces.
 for (const surface of ['panel', 'full']) {
   if (surface === 'panel') await page.evaluate(()=>{Helios.panel.open(); Helios.panel.tabs.open();});
   else await page.evaluate(id=>Helios.navigate('chats',id),noteId);
   const input=page.locator(surface === 'panel' ? '#hp-input' : '#cx-in');
   const send=page.locator(surface === 'panel' ? '#hp-send' : '[data-cx="send"]');
   hold=true; stopped=false;
   await input.fill('Stop fixture'); await send.click();
   await page.waitForFunction(selector=>document.querySelector(selector)?.getAttribute('aria-label')==='Stop reply',surface === 'panel' ? '#hp-send' : '[data-cx="send"]');
   await input.fill('Keep this unsent draft'); await input.press('Enter');
   assert.equal(await input.inputValue(),'Keep this unsent draft','Enter while busy preserves the draft');
   await send.click();
   await page.waitForFunction(selector=>document.querySelector(selector)?.getAttribute('aria-label')==='Send',surface === 'panel' ? '#hp-send' : '[data-cx="send"]');
   for (let i=0;i<100 && !stopped;i++) await new Promise(r=>setTimeout(r,20));
   assert.equal(stopped,true,'stop reaches the provider');
   assert.equal(await input.inputValue(),'Keep this unsent draft');
   assert.match(await page.locator(surface === 'panel' ? '#hp-thread' : '.cx-new').innerText(),/Reply stopped/);
   hold=false;
 }
 assert.deepEqual(errors,[]); console.log('chat: PASS');
} finally { await browser?.close(); await server.close(); await rm(dir,{recursive:true,force:true}); }
