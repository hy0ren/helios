#!/usr/bin/env node
/* The Map page against a real brain on a temp vault: details, keyboard, search, live updates, privacy, phone and themes.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/map.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';
import { mockApp } from './fixtures/section-assets.mjs';

const app = resolve(import.meta.dirname, '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url), chromium = await loadChromium();
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);
const work = await mkdtemp(join(tmpdir(), 'helios-map-')), vault = join(work, 'vault'), home = join(work, 'home'), root = join(vault, 'Helios');
const { Vault } = await import(pathToFileURL(join(repo, 'brain/src/vault.ts')).href);
const notes = new Vault(root); await notes.ensureLayout(); await mkdir(home);
const save = (path, fm, body = '') => notes.write(path, { id: path, type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'fixture' }, ...fm }, body);
const chatId = 'chat-11111111-1111-4111-8111-111111111111', shop = 'Projects/Print shop/Project.md', fabric = 'Knowledge/Fabric.md';
await save(shop, { id: 'p-print', type: 'project', title: 'Print shop', name: 'Print shop', status: ['ok', 'Active'], steps: [], agents: [] }, 'Our shop. See [[Costs]].');
await save('People/Marcus Lee.md', { id: 'person-marcus', type: 'person', sensitivity: 'local', name: 'Marcus Lee', contactId: 'marcus', circle: 'Friendship', cadence: 30, groups: [], bring: [], updates: [], log: [], line: '', handles: [], inContacts: true, bday: null });
await save(fabric, { title: 'Fabric' }, 'For the Print shop. See [[Costs]]. Ask Marcus Lee.');
await save('Knowledge/Costs.md', { title: 'Costs', sensitivity: 'local' }, 'PRIVATE_MAP_TEXT');
await save('Knowledge/Alone.md', { title: '<img src=x onerror="window.attacked=true"> Alone' }, 'Nothing here.');
await save(`Chats/${chatId}.md`, { id: chatId, type: 'chat', title: 'Fabric prices', created: '2026-10-01T09:00:00Z', updated: '2026-10-01T09:00:00Z', turns: [{ sources: [{ lib: 'Vault', ref: shop }] }] }, '### Daniel · 2026-10-01T09:00:00Z\n\nHow much?\n');
await save('Knowledge/Hub.md', { title: 'Hub' });
for (let i = 0; i < 620; i++) await writeFile(join(root, `Knowledge/filler-${String(i).padStart(3, '0')}.md`), `---\nid: filler-${i}\ntype: note\ntitle: Filler ${i}\nsensitivity: cloud\nsource: {kind: user, ref: fixture}\ncreated: "2026-10-01T09:00:00Z"\nupdated: "2026-10-01T09:00:00Z"\n---\n[[Hub]]\n`);
const port = await freePort();
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'),
  HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home, HELIOS_JOBS_DIR: join(work, 'jobs') } });
let browser, server;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' }), page = await context.newPage(), errors = [], asked = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000);
  page.on('request', r => { if (r.url().endsWith('/api/map')) asked.push(Date.now()); });
  const cdp = await context.newCDPSession(page); await addPasskey(cdp);
  await page.route(/^https:\/\//, r => r.abort());
  await page.goto(`http://localhost:${port}/`); await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => !Helios.booting && ['people', 'projects', 'chats', 'notes'].every(type => Helios.data.status(type).status === 'ready'));
  const main = page.locator('#main-scroll'), about = main.getByRole('region', { name: 'Details' }), search = main.getByRole('searchbox', { name: 'Search the map' }), status = main.locator('.map-status');
  const go = async (section, id) => { await page.evaluate(([s, p]) => Helios.navigate(s, p), [section, id]); await page.waitForFunction(s => Helios.current.section === s, section); };
  const names = name => about.locator('h3', { hasText: name }).locator('xpath=following-sibling::ul[1]').locator('button span').allInnerTexts();
  const heading = title => about.getByRole('heading', { level: 2, name: title, exact: true });

  // A failed request says so and can be tried again.
  await page.route('**/api/map', r => r.fulfill({ status: 500, json: { error: 'Internal error' } }), { times: 1 });
  await go('map', 'all'); await main.getByText('Couldn’t load the map.').waitFor(); await main.getByRole('button', { name: 'Try again' }).click();
  await status.getByText('Showing 500 of 626 connected notes.').waitFor();
  assert.equal(await main.locator('canvas').getAttribute('aria-hidden'), 'true'); assert.equal(await main.locator('canvas').evaluate(c => c.tabIndex), -1);

  // Keyboard only: search, choose, follow connections, focus.
  await search.focus(); await page.keyboard.type('print'); await main.locator('.map-found').getByText('1 result').waitFor();
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await heading('Print shop').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Print shop'); assert.equal(await about.locator('.map-kind').innerText(), 'Project');
  assert.deepEqual(await about.locator('h3').allInnerTexts(), ['Linked (1)', 'Cited by (1)', 'Mentioned in (1)']);
  assert.deepEqual([await names('Linked'), await names('Cited by'), await names('Mentioned in')], [['Costs'], ['Fabric prices'], ['Fabric']]);
  await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Open');
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  const focus = about.getByRole('button', { name: 'Focus' }); assert.equal(await focus.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Focus');
  await status.getByText('Showing 5 notes within two steps of Print shop.').waitFor(); await page.keyboard.press('Enter'); assert.equal(await focus.getAttribute('aria-pressed'), 'false');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); await heading('Fabric prices').waitFor(); assert.deepEqual(await names('Cites'), ['Print shop']);
  // Filters leave the details whole.
  await main.getByRole('checkbox', { name: 'People' }).click(); await status.getByText('Showing 500 of 625 connected notes.').waitFor();
  await search.fill('Fabric'); await main.locator('.map-find .map-note', { hasText: /^FabricNote$/ }).click(); await heading('Fabric').waitFor();
  assert.deepEqual([await names('Linked'), await names('Mentions')], [['Costs'], ['Marcus Lee', 'Print shop']]);
  await main.getByRole('checkbox', { name: 'People' }).click(); await status.getByText('Showing 500 of 626 connected notes.').waitFor();
  // Search reaches notes that aren't drawn, connected or not, and centers them.
  await search.fill('filler 619'); await main.locator('.map-find .map-note').click(); await heading('Filler 619').waitFor();
  await search.fill('alone'); await main.locator('.map-find .map-note').click(); await about.getByText('Nothing connects to this yet.').waitFor();
  await page.waitForFunction(() => { const s = Helios.state.map, at = s.positions.get('Knowledge/Alone.md'); return at && s.positions.key && Math.hypot(at[0] - s.positions.view.x, at[1] - s.positions.view.y) < 1; });
  assert.equal(await page.evaluate(() => window.attacked), undefined); assert.equal(await main.locator('.map-cols img').count(), 0);
  await search.fill('filler'); await main.locator('.map-found').getByText('20 of 620 results').waitFor(); await search.fill('zzz'); await main.getByText('No notes with that title.').waitFor();
  await main.getByRole('button', { name: 'Show all' }).click(); await status.getByText('Showing 626 connected notes.').waitFor(); await main.getByRole('button', { name: 'Show 500' }).click();

  // Open goes to the right place, and the reader gives focus back.
  const choose = async (text, title) => { await search.fill(text); await main.locator('.map-find .map-note').first().click(); await heading(title).waitFor(); };
  await choose('fabric', 'Fabric'); await about.getByRole('button', { name: 'Open' }).click();
  const reader = page.locator('.search-note-reader'); await reader.getByText('Ask Marcus Lee.', { exact: false }).waitFor(); await page.keyboard.press('Escape'); await reader.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Open');
  for (const [text, title, section, id] of [['print', 'Print shop', 'projects', 'p-print'], ['marcus', 'Marcus Lee', 'pillars', 'social:Friendship'], ['prices', 'Fabric prices', 'chats', chatId]]) {
    await choose(text, title); await about.getByRole('button', { name: 'Open' }).click(); await page.waitForFunction(([s, p]) => Helios.current.section === s && Helios.current.page === p, [section, id]);
    await go('map', 'all'); await heading(title).waitFor();   // still chosen
  }

  // Corrections: hide a mention, bring it back, connect two notes by hand, and take that away. Focus stays in the details.
  await choose('fabric', 'Fabric'); await about.getByRole('button', { name: 'Not related: Marcus Lee' }).click(); await about.getByText('Hidden by you').waitFor();
  assert.deepEqual([await names('Mentions'), await names('Hidden by you')], [['Print shop'], ['Marcus Lee']]); assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Fabric');
  await about.getByRole('button', { name: 'Show again: Marcus Lee' }).click(); await about.getByRole('button', { name: 'Not related: Marcus Lee' }).waitFor();
  await about.getByRole('button', { name: 'Connect', exact: true }).click(); await search.fill('alone'); await main.locator('.map-find .map-note').click(); await about.getByText('Added by you').waitFor(); await heading('Fabric').waitFor();
  await about.getByRole('button', { name: /^Remove: / }).click(); await about.getByText('Added by you').waitFor({ state: 'detached' });

  // Nothing here can be handed to a chat, and the address never names a note.
  assert.equal(await main.locator('[data-ai]').count(), 0); assert.doesNotMatch(await main.innerHTML(), /PRIVATE_MAP_TEXT/); assert.match(page.url(), /#\/map\/all$/);
  await about.locator('.map-note').first().click({ button: 'right' }); assert.equal(await page.locator('.amenu,[role=menu]:visible').count(), 0);
  const attached = async () => { await page.evaluate(() => Helios.panel.open()); await page.locator('#hp-attach').click(); await page.getByRole('menu').getByRole('menuitem').first().waitFor(); const text = await page.getByRole('menu').innerText(); await page.locator('#hp-attach').click(); await page.getByRole('menu').waitFor({ state: 'detached' }); return text; };
  assert.equal(await attached(), 'Nothing to attach here'); await go('projects', 'p-overview'); assert.match(await attached(), /This page/); await page.evaluate(() => Helios.panel.close?.()); await go('map', 'all');

  // Live: one more request for ten quick saves, with focus, selection and view untouched. None once away.
  await choose('costs', 'Costs'); await page.waitForTimeout(5500); await about.getByRole('button', { name: 'Focus' }).focus();
  const kept = () => page.evaluate(() => { const { selected, positions: { view } } = Helios.state.map; return [selected, view.k, document.activeElement.textContent, document.querySelector('[data-map-search]').value]; });
  const was = await kept(), before = asked.length;
  for (let i = 0; i < 10; i++) await writeFile(join(root, `Knowledge/late-${i}.md`), `---\nid: late-${i}\ntype: note\ntitle: Late ${i}\nsensitivity: cloud\nsource: {kind: user, ref: fixture}\ncreated: "2026-10-01T09:00:00Z"\nupdated: "2026-10-01T09:00:00Z"\n---\n[[Costs]]\n`);
  await about.getByText('Late 9').waitFor({ timeout: 15000 }); assert.deepEqual(await kept(), was);
  const during = asked.slice(before); assert.ok(during.length <= 2 && during.every((t, i) => !i || t - during[i - 1] >= 4900), 'asked too often: ' + during);
  await go('command', 'overview'); await page.waitForTimeout(300); const gone = asked.length;
  await writeFile(join(root, 'Knowledge/late-0.md'), '---\nid: late-0\ntype: note\ntitle: Later\nsensitivity: cloud\nsource: {kind: user, ref: fixture}\n---\n'); await page.waitForTimeout(6000); assert.equal(asked.length, gone);
  await go('map', 'all'); await page.waitForFunction(() => Helios.state.map.positions.key);

  // Both widths, all three themes, with data on screen.
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const shots = process.env.HELIOS_SHOTS; if (shots) await mkdir(shots, { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    for (const theme of ['helios', 'luna', 'apollo']) {
      await page.evaluate(t => HeliosTheme.set(t), theme); await page.waitForTimeout(400);
      const found = await page.evaluate(async () => { const m = document.getElementById('main-scroll'), r = await axe.run(m, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } }); return [m.scrollWidth - m.clientWidth, r.violations.flatMap(v => v.nodes.map(n => v.id + ' ' + n.target + ' ' + n.failureSummary))]; });
      assert.deepEqual(found, [0, []], `${width} ${theme}`);
      if (shots) await page.screenshot({ path: join(shots, `map-${width}-${theme}.png`) });
    }
  }
  // The phone: the lists first, then the graph around the most connected note, which a finger can scroll past.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce', storageState: await context.storageState() }), small = await phone.newPage(), touch = await phone.newCDPSession(small);
  small.on('pageerror', e => errors.push(e.message)); small.setDefaultTimeout(10000); await small.route(/^https:\/\//, r => r.abort());
  await small.goto(`http://localhost:${port}/#/map/all`); await small.locator('.map-status').getByText('Showing 500 notes within two steps of Hub.').waitFor();
  const tops = await small.evaluate(() => ['.map-find', '.map-about', '.map-graph'].map(c => document.querySelector(c).getBoundingClientRect().top)); assert.deepEqual(tops, [...tops].sort((a, b) => a - b));
  assert.deepEqual(await small.evaluate(() => [...document.querySelectorAll('.sec-map button:not([hidden]),.sec-map .map-check')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.textContent)), []);
  await small.evaluate(() => document.querySelector('.map-stage').scrollIntoView({ block: 'center', behavior: 'instant' })); await small.waitForTimeout(300);
  const top = () => small.evaluate(() => document.getElementById('main-scroll').scrollTop), from = await top(), middle = await small.evaluate(() => { const b = document.querySelector('.map-stage').getBoundingClientRect(); return b.top + b.height / 2; });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: middle }] });
  for (let y = 20; y <= 160; y += 20) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: middle + y }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await small.waitForTimeout(300);
  assert.ok(await top() < from - 50, 'one finger on the graph scrolls the page');

  // Nothing to show, and nothing connected.
  const reload = async view => { await small.route('**/api/map', r => r.fulfill({ json: view })); await small.reload(); };
  await reload({ nodes: [], links: [] }); await small.getByText('No notes in the vault yet.').waitFor(); await small.unroute('**/api/map');
  await reload({ nodes: [{ path: 'a.md', title: 'A', kind: 'note' }], links: [] }); await small.getByText('None of your notes are connected yet.').waitFor();
  await small.getByRole('button', { name: 'Show unconnected' }).click(); await small.locator('.map-status').getByText('Showing 1 note.').waitFor(); assert.equal(await small.getByRole('checkbox', { name: 'Unconnected' }).getAttribute('aria-checked'), 'true');

  // The sample app asks for nothing.
  server = await mockApp(join(app, 'dist/index.html'));
  const mock = await phone.newPage(), wanted = []; mock.on('request', r => { if (r.url().includes('/api/')) wanted.push(r.url()); });
  await mock.goto(`http://127.0.0.1:${server.address().port}/helios.html?mock=1#/map/all`); await mock.getByText('Connect to the brain to see your notes on the map.').waitFor(); assert.deepEqual(wanted, []); await mock.close();
  assert.deepEqual(errors, []);
  console.log('PASS map: details, keyboard, search, open, privacy, live updates, both widths and three themes');
} finally { await browser?.close(); server?.close(); brain.kill(); await new Promise(r => setTimeout(r, 300)); await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
