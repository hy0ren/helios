#!/usr/bin/env node
import './fixtures/mac-stand-in.mjs';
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
import { createFinance } from '../../brain/src/finance.ts';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
assert.equal(spawnSync('python3', ['app/assemble.py', '--out', 'app/dist/index.html']).status, 0);
const dir = await mkdtemp(join(tmpdir(), 'helios-chat-ui-'));
const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
const index = new Index(':memory:'), log = new EventLog(vault);
await vault.write('Knowledge/private.md', {id:'private-note',type:'note',title:'Private balance',folder:'command/knowledge',sensitivity:'local',source:{kind:'user',ref:'fixture'}}, 'PRIVATE_NOTE_BODY');
await index.rebuild(vault, log);
let fail = false, cloudCalls = 0, hold = false, stopped = false, script = null, scriptThought = false;
const pieces = (s, n) => s.match(new RegExp('[\\s\\S]{1,' + n + '}', 'g'));
const MD = ['### Plan', '', 'Here is **the short version** with a [docs link](https://example.com/docs).', '', '- First item', '- Second item', '',
 '| Name | Qty |', '| --- | --: |', '| Apples | 12 |', '| Pears | 3 |', '', '```js', 'const x = a < b && c > d;', '```'].join('\n');
const EVIL = ['<img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '<script>alert(2)</script>', '[q](https://example.com/"onmouseover="alert(3))'].join('\n\n');
const WIDE = '| ' + Array(8).fill('a-rather-long-column-header').join(' | ') + ' |\n|' + ' --- |'.repeat(8) + '\n| ' + Array(8).fill('cell').join(' | ') + ' |';
const local = async function*(_url, _messages, signal) {
 if (scriptThought) { scriptThought = false; yield {kind:'thinking',text:'Checking the examples'}; }
 if (script) { for (const text of pieces(script, 17)) { await new Promise(r => setTimeout(r, 30)); yield { kind: 'text', text }; } yield { kind: 'done' }; return; }
 yield { kind: 'text', text: 'Stream <img src=x onerror=alert(1)> ' };
 if (hold) { await new Promise(resolve => { if (signal.aborted) resolve(); else signal.addEventListener('abort', resolve, { once: true }); }); stopped = true; return; }
 await new Promise(r => setTimeout(r, 180)); yield { kind: 'text', text: '안녕 complete' }; yield { kind: 'done' };
};
const reviewer = async function*({prompt}) {
 yield {kind:'text',text:prompt.includes('VERDICT') ? 'APPROVE' : '# Review test\n\nTest content'};
 yield {kind:'done'};
};
const LOCAL='Qwen3.8 Flash Next';
const chat = createChatService({ codex:reviewer, vault, index, caps: new Caps(dir), dataDir: dir, models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true, local, claude: async function*(opts) { if (opts.prompt.includes('/debate gpt+claude Export test')) return yield* reviewer(opts); cloudCalls++; if (fail) { fail = false; yield { kind: 'error', message: 'Injected failure' }; } else { yield* local(null, null, opts.signal); } }, ground: async () => ({ passages: [{ lib: 'Library', t: 'Safe source', ref: 'https://example.com/source' }, {lib:'Unsafe',t:'Unsafe source',ref:'javascript:alert(1)'}], block: '' }) });
let claudeCaps = { levels: ['low','medium','high','xhigh','max'], fast: 'Uses extra usage credits', ultra: false };   /* swapped below for a model with nothing to pick */
let modelChoices={claude:'opus',codex:'gpt-5.5',antigravity:'',general:'general',coder:'coder'};
const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, index, log, policy: createPolicy(log), appDir: new URL('../dist', import.meta.url).pathname, chat, probe: async () => true,
 finance: createFinance({ vault, index, transactions: () => [], benchmark: false }),
 // Effort menu fixtures: the brain's capabilities for the saved Claude and Codex models.
 models: { choices: async () => modelChoices, choose: async patch => (modelChoices={...modelChoices,...patch}), codexUsed: () => ['gpt-5.5','gpt-5.4'], status: () => [{ id: 'local-general', name: LOCAL, role: 'general', loaded: true, state: 'ready' }], close: async () => {} },
 capabilities: (() => { const all = ['low','medium','high','xhigh','max'], codex = { levels: all, fast: '1.5x speed', ultra: true };
   return { all: async () => ({ claude: { opus: claudeCaps }, codex: { 'gpt-5.5': codex }, codexDefault: 'gpt-5.5' }), claude: async () => claudeCaps, codex: async () => codex }; })() });
let browser;
try {
 browser = await chromium.launch({ headless:true, executablePath:process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
 const context = await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}), page = await context.newPage(); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000);
 const errors=[]; page.on('pageerror',e=>errors.push(e.message)); const requests=[]; page.on('request',r=>{if(r.url().endsWith('/api/chat'))requests.push(r.postDataJSON());});
 const cdp=await context.newCDPSession(page); await cdp.send('WebAuthn.enable'); await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true}});
 await page.goto(server.url); await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({state:'detached'});
 await page.evaluate(()=>Helios.panel.open());
 // The picker opens inside the chat box: provider, exact model, then an intelligence slider. Escape discards changes.
 const picker=page.getByRole('group',{name:'Model and intelligence'});
 const option=name=>picker.getByRole('option',{name:new RegExp('^'+name.replace(/[.]/g,'\\.')+'(,|$)')});
 const intelligence=picker.getByRole('slider',{name:'Intelligence'});
 const level=()=>intelligence.getAttribute('aria-valuetext');
 const openPicker=async()=>{ await page.locator('#hp-model').click(); await picker.getByRole('option').first().waitFor(); };
 const confirm=async()=>{ await picker.getByRole('button',{name:'Use model'}).click(); await picker.waitFor({state:'detached'}); };
 const pickModel=async name=>{ await openPicker(); await option(name).click(); await confirm(); };
 const chooseEffort=async key=>{ await intelligence.press(key); await confirm(); };
 await openPicker(); await option('Claude').click();
 assert.equal(await level(),'Medium');
 await chooseEffort('ArrowRight');
 assert.equal((await page.locator('#hp-model').innerText()).replace(/\s+/g,' '),'Claude High','one chip shows the model and intelligence');
 await openPicker(); assert.equal(await option('Claude').getAttribute('aria-selected'),'true','the current provider is highlighted');
 await page.keyboard.press('Enter'); assert.equal(await option('Claude Opus').getAttribute('aria-selected'),'true','Enter opens its models at the current one');
 await page.keyboard.press('Backspace'); await option('Claude').waitFor();
 assert.equal(await intelligence.isVisible(),false,'the provider step shows no model controls');
 await page.getByRole('combobox',{name:'Search models'}).fill('son'); await option('Claude Sonnet').waitFor();
 assert.ok((await picker.getByRole('option').evaluateAll(r=>r.map(b=>b.getAttribute('aria-label')))).every(l=>/sonnet/i.test(l)),'search narrows the list');
 await page.keyboard.press('Escape'); await picker.waitFor({state:'detached'});
 assert.equal(await page.evaluate(()=>document.activeElement.id),'hp-input','Esc returns to the message box');
 // / previews commands; Esc hides them for that word and keeps the text; Enter then sends what was typed.
 const box=page.locator('#hp-input'), slash=page.locator('#hp-slash-picker');
 await box.fill('/deb'); await slash.filter({hasText:'Choose reviewers'}).waitFor();
 await box.press('Enter');
 const debate=page.getByRole('dialog',{name:'Choose reviewers'});
 await debate.getByRole('button',{name:'Use reviewers'}).click();
 await debate.getByRole('alert').filter({hasText:'two or three'}).waitFor();
 await debate.getByRole('textbox').fill('gpt-5.');
 for (const id of ['gpt-5.5','gpt-5.4']) {
   const choice=debate.getByRole('checkbox',{name:new RegExp(id)});
   await choice.press('Space'); assert.ok(await choice.isChecked());
 }
 await debate.getByRole('checkbox',{name:/Google Slides/}).press('Space');
 await debate.getByRole('button',{name:'Use reviewers'}).click();
 await debate.waitFor({state:'detached'});
 assert.match(await box.inputValue(),/^\/debate gpt:gpt-5\.[45]\+gpt:gpt-5\.[45] --slides /);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'hp-input');
 await page.route('**/api/model-choices',route=>route.fulfill({json:{choices:{codex:'private-model'},local:[
   {id:'loaded',name:'Loaded local model',role:'general',loaded:true},
   {id:'asleep',name:'Inactive model',role:'general',loaded:false}
 ]}}));
 await page.route('**/api/settings/keys',route=>route.fulfill({json:{keys:[{name:'GEMINI_API_KEY',set:false}]}}));
 await box.fill('/deb'); await slash.waitFor(); await box.press('Enter');
 await debate.getByRole('checkbox',{name:/Loaded local model/}).waitFor();
 await page.setViewportSize({width:390,height:844});
 await page.waitForFunction(()=>document.querySelector('.review-models')?.closest('dialog').getBoundingClientRect().right <= innerWidth);
 assert.ok(await debate.evaluate(d=>d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth));
 assert.equal(await debate.getByRole('checkbox',{name:/Inactive model|Gemini/}).count(),0);
 await debate.getByRole('checkbox',{name:/private-model/}).click();
 await debate.getByRole('checkbox',{name:/Loaded local model/}).click();
 await debate.locator('.review-selected').filter({hasText:'local:loaded'}).waitFor();
 await debate.getByRole('textbox').fill('unmatched-reviewer');
 await debate.getByText('No matching models.').waitFor();
 await debate.getByRole('button',{name:'Cancel'}).click();
 await page.unroute('**/api/model-choices'); await page.unroute('**/api/settings/keys');
 await page.setViewportSize({width:1440,height:1000});
 await debate.waitFor({state:'detached'});
 await box.fill('/mo'); await slash.filter({hasText:'Choose a model'}).waitFor();
 await page.keyboard.press('Escape'); await slash.waitFor({state:'detached'});
 assert.equal(await box.inputValue(),'/mo','Esc keeps what was typed');
 assert.equal(await page.evaluate(()=>Helios.panel.isOpen()),true,'Esc only closes the preview');
 await box.pressSequentially('d'); await page.waitForTimeout(50);
 assert.equal(await slash.count(),0,'stays hidden while you finish the word');
 await box.fill(''); await box.pressSequentially('/mo'); await slash.waitFor();
 await page.keyboard.press('Enter'); await picker.waitFor();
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
 assert.match(await page.locator('#hp-thread').innerText(),/Local model · stays on the Studio/);
 assert.equal(await page.locator('#hp-thread img').count(),0);
 assert.equal(await page.locator('#hp-thread a[href="https://example.com/source"]').count(),1);
 assert.equal(await page.locator('#hp-thread a[href^="javascript:"]').count(),0);
 await page.waitForFunction(()=>Helios.data.list('chats').length===1 && !Helios.panel.tabs.list().some(t=>t.status==='run'));
 const id=requests[0].chatId || await page.evaluate(()=>Helios.data.list('chats')[0].id);
 await page.evaluate(id=>Helios.navigate('chats',id),id);
 await page.locator('.ws-win.focus textarea').fill('Unsent draft before first send');
 for await (const event of chat.stream({text:'Draft refresh fixture',choice:'Local general',effort:'Low',context:[]},new AbortController().signal)) {}
 await page.waitForFunction(()=>Helios.data.list('chats').length===2);
 assert.equal(await page.locator('.ws-win.focus textarea').inputValue(),'Unsent draft before first send','unsent draft survives real collection refresh');
 await page.locator('.ws-win.focus textarea').fill('Full chat question'); await page.locator('[data-cx="send"]').click();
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
 assert.equal(requests.at(-1).choice,'Claude'); assert.equal(requests.at(-1).forceLocal,false); assert.match(await page.locator('#hp-thread').innerText(),/Local model/); assert.deepEqual(requests.at(-1).context,['Knowledge/private.md']); assert.deepEqual(requests.at(-1).inlineContext,[]);
 assert.doesNotMatch(JSON.stringify(requests.at(-1)),/PRIVATE_NOTE_BODY/); assert.equal(cloudCalls,callsBeforeNote);
 await page.waitForFunction(()=>!Helios.panel.tabs.list().some(t=>t.status==='run'));
 const noteId=await page.evaluate(()=>Helios.data.list('chats').find(c=>c.messages[0].text==='Explain selected note').id);
 await page.evaluate(id=>Helios.navigate('chats',id),noteId);
 await page.locator('.ws-win.focus textarea').fill('@Private'); await page.locator('[id^="ws-note-"]').waitFor();
 const requestsBeforeSelection=requests.length; await page.locator('.ws-win.focus textarea').press('Enter');
 assert.equal(requests.length,requestsBeforeSelection,'Enter selects note without sending a chat request');
 await page.locator('.ws-win.focus textarea').fill('Chat note context');
 for await (const event of chat.stream({text:'Selected context refresh',choice:'Local general',effort:'Low',context:[]},new AbortController().signal)) {}
 await page.waitForFunction(()=>Helios.data.list('chats').some(c=>c.messages[0].text==='Selected context refresh'));
 assert.equal(await page.locator('.ws-win.focus textarea').inputValue(),'Chat note context'); assert.match(await page.locator('.ws-win.focus .ws-ctx').innerText(),/Private balance/);
 await page.locator('[data-cx="send"]').click(); await page.locator('.cx-log .entry.ai p',{hasText:'안녕 complete'}).nth(1).waitFor(); assert.deepEqual(requests.at(-1).context,['Knowledge/private.md']);
 await page.waitForFunction(()=>!document.querySelector('.ws-win .composer.thinking'));
 // Stop cancels the provider while preserving the next draft, in both chat surfaces.
 for (const surface of ['panel', 'full']) {
   if (surface === 'panel') await page.evaluate(()=>{Helios.panel.open(); Helios.panel.tabs.open();});
   else await page.evaluate(id=>Helios.navigate('chats',id),noteId);
   const input=page.locator(surface === 'panel' ? '#hp-input' : '.ws-win.focus textarea');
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
   if (surface === 'panel') assert.match(await page.locator('#hp-thread').innerText(),/Reply stopped/);
   else { await page.locator('.cx-log .entry.ai blockquote',{hasText:'Reply interrupted'}).waitFor(); assert.equal(await page.locator('.cx-new').innerText(),'','once saved, the stopped turn shows as the record has it'); }
   hold=false;
 }
 // Model replies render as Markdown while they stream, in the panel and in mini chats; Daniel's words and the raw source stay as written.
 await page.evaluate(()=>{Helios.panel.open(); Helios.panel.tabs.open();});
 script=MD; scriptThought=true; await page.locator('#hp-input').fill('Format **this** <b>please</b>'); await page.locator('#hp-send').click();
 await page.waitForFunction(()=>document.querySelector('#hp-thread .chat-reply > .md strong') && document.querySelector('#hp-composer.thinking'));   /* painted before the reply ends */
 await page.waitForFunction(()=>!document.querySelector('#hp-composer.thinking'));
 const shape=sel=>page.evaluate(sel=>{
   const md=document.querySelector(sel), all=[...md.querySelectorAll('*')];
   return { tags:[...new Set(all.map(e=>e.localName))].sort(), attrs:[...new Set(all.flatMap(e=>[...e.attributes].map(a=>a.name)))].sort(),
     heading:md.querySelector('h5')?.textContent, strong:md.querySelector('p strong')?.textContent, items:[...md.querySelectorAll('ul > li')].map(li=>li.textContent),
     table:[...md.querySelector('table').rows].map(r=>[...r.cells].map(c=>c.textContent)), code:md.querySelector('.md-code pre > code')?.textContent,
     links:[...md.querySelectorAll('a')].map(a=>[a.textContent,a.getAttribute('href'),a.target,a.rel]) };
 },sel);
 const expectMd=got=>assert.deepEqual(got,{ tags:['a','code','div','h5','li','p','pre','strong','table','tbody','td','th','thead','tr','ul'], attrs:['class','href','rel','target'],
   heading:'Plan', strong:'the short version', items:['First item','Second item'], table:[['Name','Qty'],['Apples','12'],['Pears','3']], code:'const x = a < b && c > d;',
   links:[['docs link','https://example.com/docs','_blank','noopener noreferrer']] });
 expectMd(await shape('#hp-thread .chat-reply:last-child > .md'));
 const liveReply=page.locator('#hp-thread .chat-reply').last();
 const thought=liveReply.locator('.chat-thought');
 assert.match(await thought.locator('summary').innerText(),/^Thought for \d+s$/);
 await thought.locator('summary').click();
 assert.equal(await thought.locator('.md').innerText(),'Checking the examples');
 await page.evaluate(()=>{navigator.clipboard.writeText=t=>{window.copied=t;return Promise.resolve();}; Helios.orb.talk=s=>{window.talked=s;};});
 await liveReply.hover();
 await liveReply.locator('[data-act="copy"]').click({timeout:3500});
 assert.equal(await page.evaluate(()=>window.copied),MD,'Copy keeps the answer Markdown');
 await liveReply.locator('[data-act="read"]').click();
 assert.equal(await page.evaluate(()=>window.talked),await liveReply.locator(':scope > .md').evaluate(md=>md.innerText.split(/\s+/).length*.045+.4),'Read aloud uses the answer');
 const originalTab=await page.evaluate(()=>Helios.panel.tabs.list().find(t=>t.active).id);
 await liveReply.locator('[data-act="branch"]').click();
 await page.waitForFunction(()=>Helios.panel.tabs.list().find(t=>t.active).title.startsWith('Branch of'));
 assert.equal(await page.locator('#hp-thread .chat-thought').count(),0,'branching copies answers without reasoning');
 await page.evaluate(id=>{Helios.panel.tabs.close(Helios.panel.tabs.list().find(t=>t.active).id);Helios.panel.tabs.select(id);},originalTab);
 assert.equal(await page.locator('#hp-thread .entry.me',{hasText:'Format **this** <b>please</b>'}).count(),1);
 assert.equal(await page.locator('#hp-thread .entry.me p strong, #hp-thread .entry.me p b').count(),0,"Daniel's message stays as typed");
 // A hostile reply shows as text: no element, handler or unsafe link comes from it.
 script=EVIL; await page.locator('#hp-input').fill('Hostile'); await page.locator('#hp-send').click();
 await page.waitForFunction(()=>!document.querySelector('#hp-composer.thinking'));
 const evil=await page.locator('#hp-thread .chat-reply:last-child > .md').evaluate(md=>({ tags:[...new Set([...md.querySelectorAll('*')].map(e=>e.localName))].sort(),
   attrs:[...new Set([...md.querySelectorAll('*')].flatMap(e=>[...e.attributes].map(a=>a.name+'='+a.value)))].sort(), text:md.innerText }));
 assert.deepEqual(evil.tags,['a','p']); assert.deepEqual(evil.attrs,['href=https://example.com/%22onmouseover=%22alert(3)','rel=noopener noreferrer','target=_blank']);
 for (const t of EVIL.split('\n\n').slice(0,3)) assert.ok(evil.text.includes(t),'shows as text: '+t);
 assert.equal(await page.locator('#hp-thread img, #hp-thread script, #hp-thread [onerror], #hp-thread [onmouseover], #hp-thread a[href^="javascript:"]').count(),0);
 // Restored from the record, the reply renders again; Copy, Branch and Read aloud work from the raw Markdown.
 script=MD; const panelChat=await page.evaluate(()=>Helios.panel.selection().chatId);
 for await (const event of chat.stream({chatId:panelChat,text:'Again',choice:'Local general',effort:'Low',context:[]},new AbortController().signal)) {}
 await page.waitForFunction(()=>document.querySelectorAll('#hp-thread .entry').length===6 && document.querySelectorAll('#hp-thread .entry.ai > .md table').length===2);
 expectMd(await shape('#hp-thread .entry.ai:last-child > .md'));
 assert.equal(await page.locator('#hp-thread .chat-thought').count(),0,'thinking stays out of the saved transcript');
 const last=page.locator('#hp-thread .entry.ai').last();
 await last.hover(); await last.locator('[data-act="copy"]').click(); assert.equal(await page.evaluate(()=>window.copied),MD,'Copy carries the Markdown as written');
 await last.locator('[data-act="read"]').click();
 assert.equal(await page.evaluate(()=>window.talked),await last.locator(':scope > .md').evaluate(md=>md.innerText.split(/\s+/).length*.045+.4),'Read aloud goes by the words, not the markers');
 await last.locator('[data-act="branch"]').click(); await page.waitForFunction(()=>Helios.panel.tabs.list().find(t=>t.active).title.startsWith('Branch of'));
 const branched=page.locator('#hp-thread .entry.ai').last(); await page.evaluate(()=>{window.copied='';});
 await branched.hover(); await branched.locator('[data-act="copy"]').click(); assert.equal(await page.evaluate(()=>window.copied),MD,'a branch keeps the Markdown source');
 // A mini chat renders a wide table inside its 340px: the table scrolls sideways on its own.
 await page.evaluate(()=>Helios.navigate('pillars','financial:Checking')); await page.waitForFunction(()=>Helios.current.page==='financial:Checking');
 script=MD+'\n\n'+WIDE; await page.locator('#main-scroll [data-ai]').first().click({button:'right'}); await page.locator('.cm-ask input').fill('Table please'); await page.locator('.cm-ask input').press('Enter');
 await page.locator('.minichat .chat-reply > .md table').nth(1).waitFor(); await page.waitForFunction(()=>!document.querySelector('.minichat .composer.thinking'));
 expectMd(await shape('.minichat .chat-reply > .md'));
 const fit=await page.locator('.minichat').evaluate(w=>{ const r=w.getBoundingClientRect(), body=w.querySelector('.mc-body'), wide=[...w.querySelectorAll('.md .md-table')].pop();
   return { width:r.width, body:body.scrollWidth<=body.clientWidth, scrolls:wide.scrollWidth>wide.clientWidth, inside:wide.getBoundingClientRect().right<=r.right }; });
 assert.deepEqual(fit,{ width:340, body:true, scrolls:true, inside:true });
 await page.locator('.minichat [data-mc="close"]').click(); script=null;
 // One panel shows the exact model, discrete intelligence levels and supported controls.
 await page.evaluate(()=>{Helios.panel.open(); Helios.panel.tabs.open();});
 const chipText=async()=>(await page.locator('#hp-model').innerText()).replace(/\s+/g,' ').trim();
 const steps=()=>intelligence.getAttribute('max');
 const toggles=()=>picker.getByRole('checkbox');
 const sendFor=async()=>{ let sent; await page.route('**/api/chat',r=>{sent=JSON.parse(r.request().postData()); r.abort();});
   await page.locator('#hp-input').fill('Effort fixture'); await page.locator('#hp-send').click();
   for (let i=0;i<30 && !sent;i++) await page.waitForTimeout(100);
   await page.unroute('**/api/chat'); await page.waitForFunction(()=>!document.querySelector('#hp-composer.thinking')); return sent; };
 await openPicker(); await option('Claude').click();
 assert.equal(await steps(),'4');
 assert.equal(await toggles().count(),1); assert.match(await picker.locator('.mp-flags').textContent(),/Uses extra usage credits/);
 assert.equal(await picker.getByRole('checkbox',{name:'Ultra'}).count(),0);
 await chooseEffort('End'); assert.equal(await chipText(),'Claude Max');
 await openPicker(); await option('Codex').click(); await option('gpt-5.5').click();
 const ultra=picker.getByRole('checkbox',{name:'Ultra'}), fast=picker.getByRole('checkbox',{name:'Fast'});
 await ultra.waitFor();
 await intelligence.press('Home'); await fast.check();
 await option('gpt-5.4').click();
 await ultra.waitFor();
 assert.equal(await level(),'Max','the next model keeps its own draft settings');
 assert.equal(await fast.isChecked(),false);
 await option('gpt-5.5').click();
 assert.equal(await level(),'Low');
 assert.equal(await fast.isChecked(),true);
 await option('gpt-5.4').click();
 assert.match(await picker.locator('.mp-flags').textContent(),/1\.5x speed/);
 assert.equal(await fast.isChecked(),false); await ultra.check();
 assert.equal(modelChoices.codex,'gpt-5.5','browsing and changing options do not save the draft');
 await intelligence.press('Home'); assert.equal(await level(),'Low');
 await intelligence.press('End'); assert.equal(await level(),'Max');
 await confirm();
 assert.equal(modelChoices.codex,'gpt-5.4');
 assert.equal(await chipText(),'Codex Max · Ultra');
 let sent=await sendFor(); assert.equal(sent.choice,'Codex'); assert.equal(sent.effort,'Max'); assert.equal(sent.ultra,true); assert.equal(sent.fast,false); assert.equal('thinking' in sent,false);
 await pickModel('Free'); assert.equal(await chipText(),'Free High','Free shows the nearest level it has');
 await openPicker(); await option('Free').click(); assert.equal(await steps(),'2'); assert.equal(await toggles().count(),0); await page.keyboard.press('Escape');
 await pickModel('Claude'); assert.equal(await chipText(),'Claude Max','switching back restores Max');
 const localGeneral=()=>picker.getByRole('option',{name:/Local$/}).first();
 await openPicker(); await localGeneral().click();
 const thinking=picker.getByRole('checkbox',{name:'Thinking'}); await thinking.waitFor();
 assert.equal(await intelligence.isVisible(),false); assert.equal(await toggles().count(),1);
 assert.equal(await thinking.isChecked(),true);
 await thinking.uncheck(); await confirm(); assert.equal(await chipText(),LOCAL+' Thinking off');
 sent=await sendFor(); assert.equal(sent.thinking,false); assert.equal('ultra' in sent,false); assert.equal('fast' in sent,false);
 await openPicker(); await option('Antigravity').click();
 await intelligence.waitFor(); assert.ok(Number(await steps())>=2); assert.equal(await toggles().count(),0); await page.keyboard.press('Escape');
 await openPicker(); await option('Auto').click(); await intelligence.waitFor();
 assert.equal(await steps(),'4'); assert.equal(await toggles().count(),0); await confirm();
 // A shared switch updates every visible chip.
 await page.evaluate(id=>Helios.navigate('chats',id),noteId); await page.evaluate(()=>Helios.panel.open());
 const wsChip=page.locator('.ws-win.focus [data-cx="model"]');
 await wsChip.click(); await localGeneral().click(); await confirm();
 await openPicker(); await localGeneral().click(); await thinking.check(); await confirm();
 assert.equal((await wsChip.innerText()).replace(/\s+/g,' ').trim(),LOCAL);
 await openPicker(); await localGeneral().click(); await thinking.uncheck(); await confirm();
 assert.equal((await wsChip.innerText()).replace(/\s+/g,' ').trim(),LOCAL+' Thinking off');
 // A workspace chat can override an exact cloud model independently of the shared default.
 await wsChip.click(); await option('Codex').click(); await option('gpt-5.5').click(); await confirm();
 assert.equal(modelChoices.codex,'gpt-5.4');
 assert.equal(await wsChip.locator('.cc-m').textContent(),'gpt-5.5');
 const selectionPath='/api/chats/'+noteId+'/model-selection';
 const savedSelection=await page.evaluate(path=>Helios.call('GET',path),selectionPath);
 assert.equal(savedSelection.configured,true);
 assert.equal(savedSelection.selection.provider,'Codex');
 assert.equal(savedSelection.selection.version,'gpt-5.5');
 await page.reload();
 await wsChip.locator('.cc-m').filter({hasText:'gpt-5.5'}).waitFor();
 await page.evaluate(id=>Helios.workspace.close('chat:'+id),noteId);
 await page.evaluate(()=>{
   localStorage.removeItem('helios.workspace.model-versions');
   localStorage.removeItem('helios.workspace');
 });
 await page.reload();
 await page.waitForFunction(()=>Helios.workspace.windows().length>0);
 await page.evaluate(id=>Helios.workspace.open({kind:'chat',id},'tab'),noteId);
 await wsChip.locator('.cc-m').filter({hasText:'gpt-5.5'}).waitFor();
 await page.route('**/api/chat',r=>r.abort());
 const workspace=page.locator('.ws-win.focus');
 await workspace.getByRole('textbox',{name:'Message'}).fill('Check the exact model');
 const submitted=page.waitForRequest(r=>r.url().endsWith('/api/chat') && r.method()==='POST');
 await workspace.getByRole('button',{name:'Send',exact:true}).click();
 const workspaceRequest=(await submitted).postDataJSON();
 assert.equal(workspaceRequest.choice,'Codex');
 assert.equal(workspaceRequest.model,'gpt-5.5');
 await page.unroute('**/api/chat');
 await page.evaluate(()=>Helios.panel.open());
 // Saving a switch alone leaves the chosen intelligence level unpinned.
 await page.evaluate(()=>{ window.__setCalls=[]; Helios.effortMenu(document.querySelector('#hp-model'),'Codex','High',v=>window.__setCalls.push(v)); });
 await fast.check(); await fast.uncheck(); await confirm();
 assert.deepEqual(await page.evaluate(()=>window.__setCalls),[]);
 claudeCaps = { levels: [], fast: null, ultra: false };
 await page.evaluate(()=>Helios.prefs.set('model','Claude')); await page.waitForFunction(()=>Helios.caps().claude.levels.length===0);
 await openPicker(); await option('Claude').click(); await page.waitForTimeout(200);
 assert.equal(await intelligence.isVisible(),false); assert.equal(await toggles().count(),0); await page.keyboard.press('Escape');
 await page.evaluate(async()=>{
   const host=document.createElement('div');
   host.id='review-test'; document.body.prepend(host);
   await Helios.chat.reply({}, {text:'/debate gpt+claude Export test',choice:'Auto',effort:'Medium',context:[]},host);
 });
 const reviewed=page.locator('#review-test');
 assert.match(await reviewed.innerText(),/Unanimous approval/);
 await reviewed.getByText('View debate',{exact:true}).click();
 assert.match(await reviewed.locator('.ct-body').innerText(),/Peer reviews[\s\S]+gpt[\s\S]+claude[\s\S]+Round 1[\s\S]+APPROVE/);
 for(const format of ['PDF','DOCX']) {
   const file=page.waitForEvent('download');
   await reviewed.getByRole('button',{name:'Download '+format}).press('Enter');
   assert.equal((await file).suggestedFilename(),'Helios.'+format.toLowerCase());
   assert.equal(await (await file).failure(),null);
 }
 // Cited notes: numbered buttons that open the passage, and the private-match row. The meta events are scripted.
 await vault.write('Projects/Print shop.md', {id:'note-print-shop',type:'note',title:'Print shop',folder:'projects/print',sensitivity:'cloud',source:{kind:'user',ref:'fixture'}}, 'We picked Atlas Knit.');
 index.upsertNote(await vault.read('Projects/Print shop.md'));
 const cite=(t,ref,s='We picked <b>Atlas Knit</b> for the print shop.')=>({lib:'Vault',t,ref,s});
 const cited=[]; let privateMatches=3;
 await page.route('**/api/chat',route=>{
   cited.push(route.request().postDataJSON());
   const meta={chatId:'chat-cited',target:'claude',reason:'Auto'};
   const events=[['meta',{...meta,sources:[cite('Replaced later','Projects/Old.md')],...(cited.at(-1).forceLocal?{}:{privateMatches})}],
     ['meta',{...meta,sources:[cite('Print shop','Projects/Print shop.md'),cite('Gone note','Projects/Gone.md'),cite('<img src=x onerror=alert(1)>','Projects/Evil.md')]}],
     ['text',{t:'Atlas Knit [1].'}],['done',{}]];
   return route.fulfill({contentType:'text/event-stream',body:events.map(([e,d])=>`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('')});
 });
 await page.evaluate(()=>{Helios.panel.open(); Helios.panel.tabs.open();});
 await box.fill('/rese'); await slash.filter({hasText:'/research'}).waitFor(); await box.press('Enter');
 assert.equal(await box.inputValue(),'/research ','/research fills the box and waits'); assert.equal(cited.length,0);
 await box.fill('What did we decide about the print shop?'); await page.locator('#hp-send').click();
 const thread=page.locator('#hp-thread'), source=thread.getByRole('button',{name:'[1] Print shop',exact:true});
 await source.waitFor();
 assert.equal(await thread.getByText('Replaced later').count(),0,'a later meta replaces the sources');
 assert.match(await thread.innerText(),/\[3\] <img src=x onerror=alert\(1\)>/);
 assert.equal(await thread.locator('img').count(),0);
 const reader=page.getByRole('dialog',{name:'Vault note'});
 const looked=page.waitForResponse(r=>r.url().includes('/api/search'));
 await source.press('Enter'); await reader.waitFor();
 assert.match(await reader.innerText(),/Print shop[\s\S]+Projects\/Print shop\.md[\s\S]+We picked <b>Atlas Knit<\/b> for the print shop\./);
 await (await looked).finished(); await page.evaluate(()=>new Promise(r=>setTimeout(r)));
 assert.doesNotMatch(await reader.innerText(),/Search can’t find/);
 await page.keyboard.press('Escape'); await reader.waitFor({state:'detached'});
 assert.equal(await source.evaluate(b=>document.activeElement===b),true,'Escape returns focus to the source');
 await thread.getByRole('button',{name:'[2] Gone note'}).click();
 await reader.getByText('Search can’t find this note. It may have been moved, renamed or deleted.').waitFor();
 assert.match(await reader.innerText(),/Atlas Knit/,'the passage stays');
 await reader.getByRole('button',{name:'Close'}).click(); await reader.waitFor({state:'detached'});
 await thread.getByText('3 private notes also matched.').waitFor();
 await thread.getByRole('button',{name:'Ask locally',exact:true}).dblclick();
 await page.waitForFunction(()=>!Helios.panel.tabs.list().some(t=>t.status==='run'));
 await thread.getByRole('button',{name:'Ask locally'}).waitFor({state:'detached'});
 assert.equal(cited.length,2,'a double click sends once'); assert.equal(cited[1].forceLocal,true); assert.equal(cited[1].text,cited[0].text);
 assert.equal(await thread.getByText('Atlas Knit [1].').count(),2,'the first answer stays and the local one follows');
 assert.equal(await thread.locator('.entry.me',{hasText:cited[0].text}).count(),2,'the question shows again'); assert.equal(await thread.getByText('also matched').count(),0);
 privateMatches=1; await box.fill('And the price?'); await page.locator('#hp-send').click();
 await thread.getByText('1 private note also matched.').waitFor();
 await page.unroute('**/api/chat');
 // Real saved turns from here, with a private count added to the stream.
 let failNext=false, offerNext=null;
 await page.route('**/api/chat',async route=>{
   const body=route.request().postDataJSON(), events=[];
   if (failNext) events.push({event:'meta',data:{chatId:body.chatId,target:'claude',reason:'Auto',sources:[],privateMatches:2}},{event:'error',data:{message:'Injected failure'}});
   else for await (const e of chat.stream(body,new AbortController().signal)) events.push(e);
   const meta=events.find(e=>e.event==='meta'); if(offerNext??!body.forceLocal) meta.data={...meta.data,privateMatches:2};
   return route.fulfill({contentType:'text/event-stream',body:events.map(e=>`event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join('')});
 });
 const idle=()=>page.waitForFunction(()=>!Helios.panel.tabs.list().some(t=>t.status==='run'));
 const phone=async(chatId,text)=>{ for(let tries=0;;tries++) try { for await (const e of chat.stream({chatId,text,choice:'Local general',effort:'Low',context:[]},new AbortController().signal)) {} return; }
   catch(e) { if(tries>50 || e.message!=='Chat already running') throw e; await new Promise(r=>setTimeout(r,100)); } };   /* the last turn is still closing */
 await page.evaluate(()=>{Helios.panel.open(); Helios.panel.tabs.open();});
 await box.fill('Panel saved question'); await page.locator('#hp-send').click();
 const askLocal=thread.getByRole('button',{name:'Ask locally'}); await askLocal.waitFor(); await idle();
 // Branch leaves the private row behind.
 await thread.locator('[data-act="branch"]').last().click();
 await thread.getByText('Branched from').waitFor();
 assert.equal(await askLocal.count(),0,'a branch has no dead Ask locally'); assert.equal(await thread.getByText('also matched').count(),0);
 // A failed reply offers Retry locally only.
 failNext=true; await box.fill('Failing question'); await page.locator('#hp-send').click();
 await thread.getByRole('button',{name:'Retry locally'}).waitFor(); await idle(); failNext=false;
 assert.equal(await askLocal.count(),0,'never both buttons');
 // The panel's rebuild from the record keeps the sources.
 await page.evaluate(()=>Helios.panel.tabs.open());
 await box.fill('Rebuild question'); await page.locator('#hp-send').click(); await askLocal.waitFor(); await idle();
 const panelId=await page.evaluate(()=>Helios.panel.selection().chatId);
 await phone(panelId,'Sent from the phone to the panel');
 await thread.getByText('Sent from the phone to the panel').waitFor();
 const kept=thread.locator('.chat-sources a',{hasText:'Safe source'}); await kept.nth(1).waitFor();   /* the phone's answer lands just after its question */
 assert.equal(await kept.count(),2,'a rebuilt thread keeps its sources');
 // The chats window: a private-row turn doesn't hide what is saved later, and Ask locally adds a turn below.
 await page.evaluate(id=>Helios.navigate('chats',id),panelId);
 const win=page.locator('.ws-win.focus'), send=async text=>{ await win.getByRole('textbox',{name:'Message'}).fill(text); await win.getByRole('button',{name:'Send',exact:true}).click(); };
 await send('Window question'); await win.getByRole('button',{name:'Ask locally'}).waitFor();
 await phone(panelId,'Sent from the phone to the window');
 await win.getByText('Sent from the phone to the window').waitFor();
 await send('Second window question'); await win.getByRole('button',{name:'Ask locally'}).waitFor();
 await win.getByRole('button',{name:'Ask locally'}).click();
 await page.waitForFunction(()=>[...document.querySelectorAll('.ws-win.focus .entry.me')].filter(e=>e.textContent.includes('Second window question')).length===2);
 assert.equal(await win.getByRole('button',{name:'Ask locally'}).count(),0);
 // The mini chat: Ask locally adds a turn and keeps the first answer.
 offerNext=true;
 await page.evaluate(()=>Helios.navigate('pillars','financial:Checking')); await page.waitForFunction(()=>Helios.current.page==='financial:Checking');
 await page.locator('#main-scroll [data-ai]').first().click({button:'right'}); await page.locator('.cm-ask input').fill('Mini ');
 await page.evaluate(()=>Helios.rerender()); await page.waitForTimeout(200); await page.keyboard.type('question');
 assert.equal(await page.locator('.cm-ask input').inputValue(),'Mini question','fresh data keeps the menu and a question half typed in it');
 await page.keyboard.press('Enter');
 const mini=page.locator('.minichat'); await mini.getByRole('button',{name:'Ask locally'}).waitFor(); offerNext=false;
 const beforeMini=requests.length;
 await mini.getByRole('button',{name:'Ask locally'}).click();
 await page.waitForFunction(()=>document.querySelectorAll('.minichat .chat-reply').length===2 && document.querySelectorAll('.minichat .chat-reply')[1].textContent.includes('complete'));
 assert.equal(requests.length,beforeMini+1); assert.equal(requests.at(-1).forceLocal,true);
 assert.match(await mini.locator('.chat-reply').first().innerText(),/complete/,'the first answer stays');
 assert.equal(await mini.locator('.entry.me',{hasText:'Mini question'}).count(),2);
 await mini.locator('[data-mc="close"]').click();
 await page.unroute('**/api/chat');
 assert.deepEqual(errors,[]); console.log('chat: PASS');
} finally { await browser?.close(); await server.close(); await rm(dir,{recursive:true,force:true}); }
