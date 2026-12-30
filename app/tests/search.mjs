#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createChatService } from '../../brain/src/chat.ts';
import { Caps } from '../../brain/src/caps.ts';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { createHarness } from '../../brain/src/harness/session.ts';
import { startServer } from '../../brain/src/server.ts';
import { Client, Authenticator } from '../../brain/test/helpers/authenticator.ts';
import { launchChrome } from './lib.mjs';

const require = createRequire(import.meta.url); let chromium;
for (const candidate of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(candidate).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
const work = await mkdtemp(join(tmpdir(), 'helios-ground-ui-'));
let browser, server, harness;
let cloudCalls = 0, localCalls = 0;
try {
  const vault = new Vault(join(work, 'vault')); await vault.ensureLayout(); const index = new Index(':memory:'); const log = new EventLog(vault);
  await vault.write('Pillars/Financial/treasury.md', { id: 'treasury', title: '<img src=x onerror=alert(1)> Treasury', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'fixture' } }, 'axolotl PRIVATE_FINANCIAL_BODY <script>window.attacked=true</script>');
  await vault.write('Knowledge/generic.md', { id: 'generic', title: 'Canonical generic', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'fixture' } }, 'canonical body');
  const chatId='chat-11111111-1111-4111-8111-111111111111', archivedId='chat-22222222-2222-4222-8222-222222222222';
  for (const [id,title,archived] of [[chatId,'Planning notes',false],[archivedId,'Archived planning notes',true]]) {
    await vault.write(`Chats/${id}.md`, {id,title,archived,type:'chat',sensitivity:'cloud',source:{kind:'user',ref:'fixture'},
      created:'2026-10-01T09:00:00Z',updated:'2026-10-01T09:00:00Z'}, '### Daniel · 2026-10-01T09:00:00Z\n\nFixture message\n');
  }
  await index.rebuild(vault, log);
  const projectFolder=join(await realpath(work),'fixture-checkout');
  await mkdir(projectFolder);
  harness=await createHarness({vault,index,log,dataDir:work,homeDir:work});
  const {id:projectId}=await harness.create({cwd:projectFolder,backend:'Codex',mode:'default'});
  await harness.renameSession(projectId,'Review release branch');
  const chat = createChatService({ vault, index, caps: new Caps(work), dataDir: work, models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true,
    local: async function*() { localCalls++; yield { kind: 'text', text: 'Local selected note complete' }; yield { kind: 'done' }; },
    claude: async function*() { cloudCalls++; yield { kind: 'done' }; }
  });
  server = await startServer({ config: { vault: work, root: vault.root, port: 0, dataDir: work, owner: '', hosts: [] }, vault, index, log, policy: createPolicy(log), appDir: resolve('app/dist'), chat, harness, probe: async () => true,
    knowledge: { registry: async () => [], update: async () => {}, search: async () => ({ results: [{ id: 'q', t: 'Public axolotl', s: 'Public source', lib: 'book', ref: '/kiwix/content/book/Q' }], offline: [] }) },
    kiwixFetch: async () => new Response('<h1>Public source</h1>', { headers: { 'content-type': 'text/html' } }) });
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`); assert.equal((await client.register(new Authenticator())).status, 200);
  browser = await launchChrome(chromium); const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addCookies([{ name: 'helios_session', value: client.cookie.split('=')[1], url: server.url, httpOnly: true, sameSite: 'Strict' }]);
  await context.addInitScript(token => localStorage.setItem('helios.session', token), client.session);
  const page = await context.newPage(), errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('request', r => { if (r.url().endsWith('/api/chat')) requests.push(r.postDataJSON()); });
  await page.goto(server.url + '/#/command/overview'); await page.waitForFunction(() => window.Helios && Helios.chat && Helios.search);
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.keyboard.press(modifier + '+Shift+p');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.waitFor({timeout:3500});
  await palette.getByRole('combobox').fill('> open settings');
  await palette.getByRole('combobox').press('Enter');
  await page.waitForFunction(() => Helios.current.section === 'settings');
  await page.evaluate(() => Helios.navigate('settings', 'keyboard'));
  await page.getByRole('button', {name:'Change Command palette shortcut'}).click();
  const shortcut = page.getByRole('dialog', {name:'Command palette shortcut'});
  await page.keyboard.press(modifier + '+k');
  await shortcut.getByText('Already used by Search Helios.', {exact:true}).waitFor();
  await page.keyboard.press(modifier + '+Alt+7');
  await shortcut.getByRole('button',{name:'Save shortcut'}).click();
  await page.reload();
  await page.getByRole('button', {name:'Change Command palette shortcut'}).waitFor();
  await page.keyboard.press(modifier + '+Shift+p');
  assert.equal(await palette.count(),0,'the old shortcut is released');
  await page.keyboard.press(modifier + '+Alt+7');
  await palette.waitFor();
  await palette.getByRole('combobox').fill('> command center');
  await palette.getByRole('combobox').press('Enter');
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'overview');
  await page.locator('dialog.settings-dlg').waitFor({state:'hidden'});
  await page.evaluate(() => Helios.navigate('chats','start'));
  const tabs = page.getByRole('tablist',{name:'Open conversations'}).getByRole('tab');
  await tabs.first().waitFor();
  const initialTabs = await tabs.count();
  await page.keyboard.press(modifier + '+Alt+7');
  await palette.getByRole('combobox').fill('> new chat tab');
  await palette.getByRole('combobox').press('Enter');
  assert.equal(await tabs.count(),initialTabs+1);
  await page.waitForFunction(id=>Helios.workspace.projects().some(session=>session.id===id),projectId);
  await page.keyboard.press(modifier+'+Shift+u');
  const switcher=page.getByRole('dialog',{name:'Switch conversation'}), findConversation=switcher.getByRole('combobox');
  await switcher.waitFor({timeout:3500});
  await findConversation.fill('planning notes');
  assert.equal(await switcher.getByRole('option').count(),1,'archived chats stay out of the quick switcher');
  await findConversation.press('Enter');
  await page.waitForFunction(id=>Helios.current.section==='chats'&&Helios.current.page===id,chatId);
  const planningDraft=page.getByRole('region',{name:'Planning notes',exact:true}).getByRole('textbox',{name:'Message'});
  await planningDraft.focus();
  await planningDraft.fill('Draft to keep');
  assert.equal(await planningDraft.inputValue(),'Draft to keep');
  await page.keyboard.press(modifier+'+Shift+u');
  await findConversation.fill('fixture-checkout codex');
  await switcher.getByRole('option',{name:/Review release branch/}).waitFor();
  await findConversation.press('Enter');
  await page.waitForFunction(id=>Helios.current.section==='chats'&&Helios.current.page===id,projectId);
  await page.keyboard.press(modifier+'+Alt+7');
  await palette.getByRole('combobox').fill('> open checkpoints');
  await palette.getByRole('option',{name:/Open checkpoints/}).waitFor();
  await palette.getByRole('combobox').press('Enter');
  const checkpoints=page.getByRole('dialog',{name:'Checkpoints'});
  await checkpoints.waitFor();
  await page.keyboard.press('Escape');
  await checkpoints.waitFor({state:'detached'});
  await page.keyboard.press(modifier+'+Shift+a');
  await page.getByRole('menuitemradio',{name:/^Plan only\b/}).waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press(modifier+'+Alt+7');
  await palette.getByRole('combobox').fill('> new session in this project');
  await palette.getByRole('combobox').press('Enter');
  const newSession=page.getByRole('dialog',{name:'New session'});
  assert.equal(await newSession.getByLabel('Folder',{exact:true}).inputValue(),projectFolder);
  assert.equal(await newSession.getByRole('button',{name:'Browse folder'}).count(),1);
  await page.keyboard.press('Escape');
  await newSession.waitFor({state:'detached'});
  await page.keyboard.press(modifier+'+Shift+u');
  await findConversation.fill('planning notes');
  await findConversation.press('Enter');
  await page.waitForFunction(id=>Helios.current.page===id,chatId);
  assert.equal(await planningDraft.inputValue(),'Draft to keep');
  await page.evaluate(()=>{ navigator.clipboard.writeText=()=>Promise.reject(Error('Clipboard unavailable')); });
  await page.keyboard.press(modifier+'+Shift+c');
  const copied=page.getByRole('dialog',{name:'Conversation link'});
  assert.equal(await copied.getByRole('textbox',{name:'Conversation link'}).inputValue(),server.url+'/#/chats/'+chatId);
  await copied.getByRole('button',{name:'Close'}).click();
  await copied.waitFor({state:'detached'});
  await page.evaluate(() => Helios.navigate('command','overview'));
  await page.waitForFunction(() => Helios.current.section === 'command');
  await page.evaluate(() => Helios.search.open('axolotl'));
  const note = page.locator('#global-search-results [role=option]').filter({ hasText: 'Treasury' }); await note.waitFor();
  assert.match(await note.innerText(), /PRIVATE_FINANCIAL_BODY/); assert.equal(await note.locator('img,script').count(), 0);
  await note.click(); await page.locator('.search-note-reader').waitFor();
  assert.match(await page.locator('.search-note-reader').innerText(), /PRIVATE_FINANCIAL_BODY/);
  assert.equal(await page.locator('.search-note-reader img,.search-note-reader script').count(), 0);
  assert.equal(await page.evaluate(() => window.attacked), undefined);
  await page.locator('.search-note-reader button').click();
  assert.equal(cloudCalls + localCalls, 0); assert.equal(requests.length, 0);
  await page.evaluate(() => Helios.search.open('axolotl'));
  await page.locator('#global-search-results [role=option]').filter({ hasText: 'Public axolotl' }).click();
  await page.frameLocator('.chat-source-reader iframe').getByRole('heading', { name: 'Public source' }).waitFor();
  await page.locator('.chat-source-reader button').click();
  // Canonical live notes have provenance.ref but may not have a folder.
  await page.evaluate(() => Helios.search.open('Canonical generic'));
  await page.locator('#global-search-results [role=option]').filter({ hasText: 'Canonical generic' }).first().click();
  await page.locator('.search-note-reader').waitFor(); await page.locator('.search-note-reader button').click();
  // The Map opens a note by its path alone: the reader finds the passage, or says why it has none.
  await page.locator('.search-note-reader').waitFor({ state: 'detached' });
  const reader = page.locator('.search-note-reader'), read = (path, title) => page.evaluate(([path, title]) => Helios.readNote({ path, title, snippet: '' }), [path, title]);
  await read('Knowledge/generic.md', 'Canonical generic'); await reader.getByText('canonical body').waitFor();
  assert.equal(await reader.locator('.note-gone').textContent(), ''); await page.keyboard.press('Escape'); await reader.waitFor({ state: 'detached' });
  await read('Knowledge/🙂.md', '🙂'); await reader.getByText('Helios can’t show this note’s text here.').waitFor(); await page.keyboard.press('Escape'); await reader.waitFor({ state: 'detached' });
  await read('Knowledge/moved.md', 'Canonical generic'); await reader.getByText('Search can’t find this note.', { exact: false }).waitFor(); assert.doesNotMatch(await reader.innerText(), /canonical body/); await page.keyboard.press('Escape'); await reader.waitFor({ state: 'detached' });
  // A slow response for an abandoned query must not replace the current results.
  await page.evaluate(() => { window.searchTestFetch = window.fetch; window.fetch = (url, opts) => window.searchTestFetch(url, String(url).startsWith('/api/search?') ? { ...opts, signal: undefined } : opts); });
  let release, captured;
  const held = new Promise(r => { captured = r; }), gate = new Promise(r => { release = r; });
  await page.route('**/api/search?q=axolotl', async route => {
    const response = await route.fetch(); captured(); await gate;
    await route.fulfill({ response }).catch(() => {});
  });
  await page.evaluate(() => Helios.search.open('axolotl')); await held;
  await page.locator('#global-search-input').fill('Canonical generic');
  await page.waitForResponse(r => r.url().includes('/api/search?q=Canonical'));
  const oldResponse = page.waitForResponse(r => r.url().includes('/api/search?q=axolotl'));
  release(); await oldResponse;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForFunction(() => ![...document.querySelectorAll('#global-search-results [role=option]')].some(n => n.textContent.includes('Treasury')));
  assert.equal(await page.locator('#global-search-results [role=option]').filter({ hasText: 'Treasury' }).count(), 0);
  await page.locator('.search-close').click(); await page.unroute('**/api/search?q=axolotl');
  await page.evaluate(() => { window.fetch = window.searchTestFetch; delete window.searchTestFetch; });
  await page.evaluate(() => { Helios.panel.open(); Helios.panel.tabs.open(); });
  await page.locator('#hp-model').click();
  const modelPicker=page.getByRole('group',{name:'Model and intelligence'});
  await modelPicker.getByRole('option',{name:/^Claude(,|$)/}).click();
  await page.keyboard.press('Enter');
  await modelPicker.waitFor({state:'detached'});
  await page.locator('#hp-input').fill('@axolotl'); await page.locator('#hp-note-picker').waitFor();
  await page.locator('#hp-input').press('Enter');
  assert.equal(requests.length, 0); assert.equal(cloudCalls + localCalls, 0);
  await page.locator('#hp-input').fill('Explain selected treasury'); await page.locator('#hp-send').click();
  await page.locator('#hp-thread', { hasText: 'Local selected note complete' }).waitFor();
  assert.equal(requests.at(-1).choice, 'Claude'); assert.equal(requests.at(-1).forceLocal, false);
  assert.deepEqual(requests.at(-1).context, ['Pillars/Financial/treasury.md']); assert.deepEqual(requests.at(-1).inlineContext, []);
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /PRIVATE_FINANCIAL_BODY|<script>/);
  assert.match(await page.locator('#hp-thread').innerText(), /Local model/); assert.equal(cloudCalls, 0); assert.equal(localCalls, 2);
  assert.deepEqual(errors, []); console.log('PASS search: conversation switching, project commands, body search, safe readers and local Financial context');
} finally {
  await browser?.close();
  if (server) await server.close();
  else await harness?.close();
  await rm(work, { recursive: true, force: true });
}
