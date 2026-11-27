#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createChatService } from '../../brain/src/chat.ts';
import { Caps } from '../../brain/src/caps.ts';
import { mkdtemp, rm } from 'node:fs/promises';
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

const require = createRequire(import.meta.url); let chromium;
for (const candidate of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(candidate).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
const work = await mkdtemp(join(tmpdir(), 'helios-ground-ui-'));
let browser, server;
let cloudCalls = 0, localCalls = 0;
try {
  const vault = new Vault(join(work, 'vault')); await vault.ensureLayout(); const index = new Index(':memory:'); const log = new EventLog(vault);
  await vault.write('Pillars/Financial/treasury.md', { id: 'treasury', title: '<img src=x onerror=alert(1)> Treasury', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'fixture' } }, 'axolotl PRIVATE_FINANCIAL_BODY <script>window.attacked=true</script>');
  await vault.write('Knowledge/generic.md', { id: 'generic', title: 'Canonical generic', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'fixture' } }, 'canonical body');
  await index.rebuild(vault, log);
  const chat = createChatService({ vault, index, caps: new Caps(work), dataDir: work, models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true,
    local: async function*() { localCalls++; yield { kind: 'text', text: 'Local selected note complete' }; yield { kind: 'done' }; },
    claude: async function*() { cloudCalls++; yield { kind: 'done' }; }
  });
  server = await startServer({ config: { vault: work, root: vault.root, port: 0, dataDir: work, owner: '', hosts: [] }, vault, index, log, policy: createPolicy(log), appDir: resolve('app/dist'), chat, probe: async () => true,
    knowledge: { registry: async () => [], update: async () => {}, search: async () => ({ results: [{ id: 'q', t: 'Public axolotl', s: 'Public source', lib: 'book', ref: '/kiwix/content/book/Q' }], offline: [] }) },
    kiwixFetch: async () => new Response('<h1>Public source</h1>', { headers: { 'content-type': 'text/html' } }) });
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`); assert.equal((await client.register(new Authenticator())).status, 200);
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }); const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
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
  await page.evaluate(() => Helios.navigate('chats','start'));
  const tabs = page.getByRole('tablist',{name:'Open conversations'}).getByRole('tab');
  await tabs.first().waitFor();
  const initialTabs = await tabs.count();
  await page.keyboard.press(modifier + '+Alt+7');
  await palette.getByRole('combobox').fill('> new chat tab');
  await palette.getByRole('combobox').press('Enter');
  assert.equal(await tabs.count(),initialTabs+1);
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
  await page.locator('#hp-model').click(); await page.getByRole('menuitemradio', { name: /^Claude/ }).click();
  await page.locator('#hp-input').fill('@axolotl'); await page.locator('#hp-note-picker').waitFor();
  await page.locator('#hp-input').press('Enter');
  assert.equal(requests.length, 0); assert.equal(cloudCalls + localCalls, 0);
  await page.locator('#hp-input').fill('Explain selected treasury'); await page.locator('#hp-send').click();
  await page.locator('#hp-thread', { hasText: 'Local selected note complete' }).waitFor();
  assert.equal(requests.at(-1).choice, 'Claude'); assert.equal(requests.at(-1).forceLocal, false);
  assert.deepEqual(requests.at(-1).context, ['Pillars/Financial/treasury.md']); assert.deepEqual(requests.at(-1).inlineContext, []);
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /PRIVATE_FINANCIAL_BODY|<script>/);
  assert.match(await page.locator('#hp-thread').innerText(), /Local general/); assert.equal(cloudCalls, 0); assert.equal(localCalls, 2);
  assert.deepEqual(errors, []); console.log('PASS search: real session, body search, safe readers, exact Financial context routes local');
} finally { await browser?.close(); await server?.close(); await rm(work, { recursive: true, force: true }); }
