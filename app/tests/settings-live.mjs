#!/usr/bin/env node
/* Settings, usage, chat thinking levels and the Chats list, in the live app against a real brain on a temp vault.
   HOME is a temp folder, so no real subscription is read.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/settings-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort, until } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
const chromium = await loadChromium();
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

const work = await mkdtemp(join(tmpdir(), 'helios-settings-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
await mkdir(join(vault, 'Helios/Chats'), { recursive: true }); await mkdir(join(home, '.claude'));
await writeFile(join(home, '.env'), 'GROQ_API_KEY=gsk-test-SECRET\n', { mode: 0o600 });   // the brain's .env in this temp HOME: a fake key
const inHours = h => Math.floor(Date.now() / 1000) + h * 3600;
await writeFile(join(home, '.claude/helios-usage.json'), JSON.stringify({ at: Date.now() / 1000, rate_limits: { five_hour: { used_percentage: 40, resets_at: inHours(2) }, seven_day: { used_percentage: 15, resets_at: inHours(100) } } }));
await writeFile(join(vault, 'Helios/Chats/2026-11-08-tax-question.md'), `---
id: chat-11111111-1111-4111-8111-111111111111
type: chat
title: Tax question
created: "2026-11-08T10:00:00Z"
updated: "2026-11-08T10:01:00Z"
source: {kind: user, ref: chat}
sensitivity: cloud
---
### Daniel · 2026-11-08T10:00:00Z

When are taxes due?

### Helios · 2026-11-08T10:01:00Z · claude

April 15.

`);
const port = await freePort();
const env = { ...process.env, HELIOS_STUDIO_LISTENER: '1', HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const dataDir = join(home, 'Library/Application Support/Helios');
await mkdir(dataDir, { recursive: true, mode: 0o700 });
await writeFile(join(dataDir, 'backup-status'), '2026-01-01T00:00:00Z failed\n');
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await addPasskey(cdp);
  let crashed = true;   // a flag, not unroute or unrouteAll: those break a reply still on its way
  await page.route('**/api/health', async r => { if (!crashed) return r.continue(); const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), restarts: { kind: 'crash', at: '2026-12-15T12:00:00.000Z', detail: 'TypeError: x is not a function', crashes24h: 2 } } }); });
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.agents.list().length === 16);
  const main = page.locator('#main-scroll');
  await page.waitForFunction(() => !Helios.booting);

  // The sidebar shows real numbers: no sample job count, and the gauges read this Mac.
  assert.equal(await page.evaluate(() => Helios.sections.find(s => s.id === 'briefing').tree.flatMap(n => n.items || [n]).find(n => n.id === 'jobs').badge), undefined);
  await page.waitForFunction(() => document.querySelector('#side-foot .gauge').dataset.frac !== '0.453');
  assert.doesNotMatch(await page.locator('#side-foot').textContent(), /of 256 GB/);

  await page.evaluate(()=>Helios.openSettings('general'));
  const workingGroup=page.getByRole('switch',{name:'Working group',exact:true});
  assert.equal(await workingGroup.getAttribute('aria-checked'),'true');
  await workingGroup.click();
  await page.reload();
  await page.waitForFunction(() => window.Helios && !Helios.booting && Helios.current.section === 'settings');
  assert.equal(await workingGroup.getAttribute('aria-checked'),'false');
  await workingGroup.click();
  await page.evaluate(()=>Helios.closeSettings());
  await page.locator('dialog.settings-dlg[open]').waitFor({state:'hidden'});

  // Thinking level on the right-hand chat: every level, it sticks, and it goes out with the message.
  await page.evaluate(()=>Helios.openSettings('keyboard'));
  const sendShortcut=page.getByRole('combobox',{name:'Send shortcut'});
  const followup=page.getByRole('combobox',{name:'Project chat follow-up'});
  await followup.waitFor();
  // Reproduce the delayed close event from the previous dialog on a busy browser.
  await page.locator('dialog.settings-dlg[open]').dispatchEvent('close');
  assert.equal(await page.evaluate(()=>location.hash.split('?')[0]), '#/settings/keyboard');
  await followup.click();
  await page.getByRole('option',{name:'Steer',exact:true}).click();
  assert.equal(await page.evaluate(() => localStorage.getItem('helios.projectFollowup')), 'steer');
  assert.equal(await sendShortcut.inputValue(),'enter');
  await sendShortcut.selectOption('modifier');
  await page.reload();
  assert.equal(await sendShortcut.inputValue(),'modifier');
  await followup.waitFor();
  assert.equal(await page.locator('ui-select[data-set="p:projectFollowup"]').evaluate(el => el.value), 'steer');
  await page.evaluate(()=>Helios.closeSettings());
  await page.locator('dialog.settings-dlg[open]').waitFor({state:'hidden'});
  const chip = page.locator('#hp-effort');
  await page.locator('#hp-model').click();
  const modelPicker=page.getByRole('group',{name:'Model and intelligence'});
  await modelPicker.locator('[role=option][aria-selected=true]').waitFor();
  await modelPicker.getByRole('combobox',{name:'Search models'}).press('ArrowRight');
  const intelligence=modelPicker.getByRole('slider',{name:'Intelligence'});
  await intelligence.and(page.locator(':focus')).waitFor();
  assert.equal(await intelligence.getAttribute('max'),'4');
  await intelligence.press('End'); await intelligence.press('ArrowLeft');
  await modelPicker.getByRole('button',{name:'Use model'}).click();
  await modelPicker.waitFor({state:'detached'});
  assert.equal(await chip.textContent(), 'Extra high');
  let sent;
  await page.route('**/api/chat', r => { sent = JSON.parse(r.request().postData()); r.fulfill({ contentType: 'text/event-stream', body: 'event: error\ndata: {"message":"Stand-in answer"}\n\n' }); });   // an aborted send would go back in the box
  const panelComposer=page.locator('#hp-input');
  await panelComposer.fill('Hello'); await panelComposer.press('Enter');
  assert.equal(await panelComposer.inputValue(),'Hello\n');
  await panelComposer.press('Shift+Enter');
  assert.equal(await panelComposer.inputValue(),'Hello\n\n');
  assert.equal(sent,undefined);
  await panelComposer.press(process.platform==='darwin'?'Meta+Enter':'Control+Enter');
  await page.waitForFunction(() => document.querySelector('#hp-input').value === '');
  for (let i = 0; i < 30 && !sent; i++) await page.waitForTimeout(100);
  assert.equal(sent.effort, 'Extra high'); await page.unroute('**/api/chat');
  assert.equal(sent.choice, 'Auto');
  assert.ok(['fast', 'ultra', 'thinking'].every(key => !(key in sent)), 'Auto sends only the effort shown in its menu');
  await page.evaluate(()=>Helios.openSettings('keyboard'));
  await page.getByRole('button',{name:'Reset to defaults'}).click();
  assert.equal(await sendShortcut.inputValue(),'enter');
  await followup.waitFor();
  assert.equal(await page.locator('ui-select[data-set="p:projectFollowup"]').evaluate(el => el.value), 'steer');
  await page.evaluate(()=>Helios.closeSettings());
  await page.locator('dialog.settings-dlg[open]').waitFor({state:'hidden'});

  // The Chats list is the real store: no sample chats, and rename and delete work.
  await page.evaluate(() => Helios.navigate('chats', Helios.sections.find(s => s.id === 'chats').def));
  await main.getByText('April 15.').waitFor();
  const tree = () => page.evaluate(() => Helios.sections.find(s => s.id === 'chats').tree.find(g => g.label === 'Recent').items.map(i => i.label));
  assert.deepEqual(await tree(), ['Tax question']);
  await main.locator('.ws-win.focus [data-ws="menu"]').click(); await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.locator('dialog[open] [name="title"]').fill('Taxes');
  await page.locator('dialog[open]').getByRole('button', { name: 'Rename' }).click();
  await page.waitForFunction(() => Helios.sections.find(s => s.id === 'chats').tree.find(g => g.label === 'Recent').items[0]?.label === 'Taxes');
  // The chat menu: find, pin, archive and restore, branch.
  const menu = async name => { await main.locator('.ws-win.focus [data-ws="menu"]').click(); await page.getByRole('menuitem', { name }).click(); };
  await main.locator('.ws-win.focus [data-ws="menu"]').click();
  assert.deepEqual(await page.locator('[role="menu"] [role^="menuitem"]').evaluateAll(i => i.map(x => x.innerText.trim())),
    ['Choose project folder…', 'Rename', 'Find in chat', 'Pin chat', 'Branch to new chat', 'Copy link', 'Copy as Markdown', 'Save as note', 'Remember my last message', 'Archive chat', 'Move to Trash']);
  await page.keyboard.press('Escape');
  await menu('Find in chat');
  await main.locator('.ws-win.focus .ws-find input').fill('April');
  await main.locator('.ws-win.focus .ws-find [role=status]', { hasText: /^1 of \d+$/ }).waitFor();
  await main.locator('.ws-win.focus .ws-find').getByRole('button', { name: 'Close find' }).click();
  const chatRec = () => page.evaluate(() => Helios.data.list('chats').find(c => c.title === 'Taxes'));
  await menu('Remember my last message');
  {
  const mem = page.locator('dialog.settings-dlg [data-personal-memory]');
  const cloud = mem.getByRole('checkbox', { name: 'Allow cloud models' });
  const memoryAction = name => mem.getByRole('button', { name, exact: true });
  await mem.getByRole('textbox', { name: 'Topic' }).fill('Tax dates');
  assert.equal(await mem.getByRole('textbox', { name: 'What to remember' }).inputValue(), 'When are taxes due?');
  assert.equal(await cloud.count(), 0, 'a saved chat message stays local');
  await memoryAction('Save memory').click();
  await mem.getByRole('link', { name: 'Taxes' }).waitFor();
  await memoryAction('Forget Tax dates').click();
  await memoryAction('Forget memory').click();
  await mem.getByText(/No memories yet/).waitFor();
  }
  await page.evaluate(() => Helios.closeSettings());
  await page.locator('dialog.settings-dlg[open]').waitFor({ state: 'hidden' });
  await menu('Pin chat');
  await page.waitForFunction(() => Helios.data.list('chats').find(c => c.title === 'Taxes')?.pinned === true);
  await menu('Archive chat');
  await page.waitForFunction(() => Helios.sections.find(s => s.id === 'chats').tree.find(g => g.label === 'Recent').items.find(i => i.label === 'Archived chats')?.items[0]?.label === 'Taxes');
  await menu('Restore chat');
  await page.waitForFunction(() => !Helios.data.list('chats').find(c => c.title === 'Taxes')?.archived);
  assert.equal((await chatRec()).pinned, true, 'restoring keeps the pin');
  await menu('Unpin chat');
  await page.waitForFunction(() => Helios.data.list('chats').find(c => c.title === 'Taxes')?.pinned === undefined);
  // A saved branch must open even when the chats collection has not refreshed yet.
  const chatsRoute = '**/api/chats';
  const chatsUpdate = Promise.withResolvers();
  const holdChats = async route => { await chatsUpdate.promise; await route.continue(); };
  await page.route(chatsRoute, holdChats);
  let branchId;
  try {
    const created = page.waitForResponse(response => response.request().method() === 'POST' && /\/api\/chats\/[^/]+\/branch$/.test(response.url()));
    await menu('Branch to new chat');
    ({id:branchId} = await (await created).json());
    assert.ok(branchId);
    await page.waitForFunction(id => Helios.current.page === id && Helios.workspace.windows().some(w => w.focused && w.leaf.id === id), branchId);
    await main.locator('.ws-win.focus').waitFor({timeout:4000});
    assert.equal(await page.evaluate(id => Helios.data.list('chats').some(c => c.id === id), branchId), false);
  } finally {
    chatsUpdate.resolve();
  }
  await page.waitForFunction(id => Helios.workspace.windows().some(w => w.focused && w.leaf.id === id && w.pane.title() === 'Branch of Taxes'), branchId);
  await main.locator('.ws-win.focus').getByText('April 15.').waitFor();
  await menu('Move to Trash');
  await page.waitForFunction(() => !Helios.data.list('chats').some(c => c.title === 'Branch of Taxes'));
  await page.evaluate(() => Helios.navigate('chats', Helios.data.list('chats').find(c => c.title === 'Taxes').id));
  await page.waitForFunction(() => Helios.workspace.windows().find(w => w.focused)?.pane.title() === 'Taxes');
  await main.locator('.ws-win.focus [data-ws="menu"]').click(); await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
  assert.equal(await page.locator('dialog[open]').count(), 0, 'a chat moves to Trash without a confirmation');
  await page.waitForFunction(() => Helios.current.page === 'start');
  await main.getByText('Ask anything, or type @ to bring in a note.').waitFor();

  // Usage: hover for the summary, click for the details.
  await page.locator('#rail-usage').hover();
  await page.locator('.usage-pop:not([hidden])').getByText('5h 40%', { exact: false }).waitFor();
  assert.match(await page.locator('.usage-pop').textContent(), /Week 15%/);
  await page.locator('#rail-usage').click();
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'usage');
  await main.getByText('40% used, 60% left').waitFor();
  assert.match(await main.textContent(), /Resets in/);
  assert.match(await main.textContent(), /doesn’t report banked resets/);

  // Settings: a modal over the page it was opened from, with real controls that save.
  const sd = page.locator('dialog.settings-dlg');
  await page.evaluate(() => Helios.openSettings('models'));
  await page.waitForFunction(() => Helios.current.section === 'settings' && Helios.current.page === 'models');
  await sd.locator('[data-set="p:effort"][data-value="Max"]').click();
  assert.equal(await chip.textContent(), 'Max', 'the chat follows the setting');
  await page.evaluate(() => Helios.navigate('settings', 'appearance'));
  await sd.locator('[data-set="theme"][data-value="apollo"]').click();
  // Studio shows a crash restart (time, last error line, count).
  await page.evaluate(() => Helios.navigate('settings', 'studio'));
  await sd.getByText('Backup failed', { exact: true }).waitFor();
  await sd.locator('[data-crashes]', { hasText: '2 in the last day' }).waitFor();
  assert.ok((await sd.textContent()).includes('TypeError: x is not a function'));
  crashed = false;
  // Chat defaults: switches save on this device; Force local by default sets the panel's chip at once.
  await page.evaluate(() => Helios.navigate('settings', 'models'));
  await sd.locator('[data-set="p:fast"]').click();
  assert.equal(await sd.locator('[data-set="p:fast"]').getAttribute('aria-checked'), 'true');
  assert.equal(await page.evaluate(() => Helios.prefs.flag('fast')), true);
  await sd.locator('[data-set="p:fast"]').click();
  assert.equal(await page.evaluate(() => Helios.prefs.flag('fast')), false);
  await sd.locator('[data-set="p:local"]').click();
  assert.equal(await page.locator('#hp-force-local').getAttribute('aria-pressed'), 'true', 'Force local by default reaches the panel');
  await sd.locator('[data-set="p:local"]').click();
  assert.equal(await page.locator('#hp-force-local').getAttribute('aria-pressed'), 'false');
  // Personalization: custom instructions save to the vault.
  await page.evaluate(() => Helios.navigate('settings', 'personalization'));
  const ins = sd.locator('[data-instructions]');
  await ins.fill('Call me Daniel. Keep answers short.');
  await sd.locator('[data-set-act="instructions"]').click();
  await page.getByText('Saved instructions', { exact: true }).waitFor();
  assert.match(await readFile(join(vault, 'Helios/System/Instructions.md'), 'utf8'), /Call me Daniel\. Keep answers short\./);
  await sd.getByRole('link', { name: 'Memory', exact: true }).click();
  const mem = sd.locator('[data-personal-memory]');
  const memoryAction = name => mem.getByRole('button', { name, exact: true });
  await memoryAction('Add memory').click({ timeout: 3000 });
  const scope = mem.getByRole('combobox', { name: 'Scope' });
  await scope.focus(); await scope.press('Enter');
  await mem.getByRole('option', { name: 'Personal', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await mem.getByRole('textbox', { name: 'Topic' }).fill('Meetings');
  await mem.getByRole('textbox', { name: 'What to remember' }).fill('Avoid scheduling before 10.');
  const cloud = mem.getByRole('checkbox', { name: 'Allow cloud models' });
  assert.equal(await cloud.getAttribute('aria-checked'), 'false');
  const draft = mem.getByRole('textbox', { name: 'What to remember' });
  const refreshDraft = async value => {
    await draft.evaluate(n => { n.focus(); n.setSelectionRange(3, 9); Helios.rerender(); });
    assert.equal(await draft.inputValue(), value);
    assert.deepEqual(await draft.evaluate(n => [document.activeElement === n, n.selectionStart, n.selectionEnd]), [true, 3, 9]);
  };
  await cloud.click();
  await refreshDraft('Avoid scheduling before 10.');
  assert.equal(await cloud.getAttribute('aria-checked'), 'true', 'refresh preserves the draft sharing choice');
  await cloud.click();
  await memoryAction('Save memory').click();
  await mem.getByText(/Local only/).first().waitFor();
  await memoryAction('Pin Meetings').click();
  await memoryAction('Unpin Meetings').waitFor();
  await memoryAction('Edit Meetings').click();
  await mem.getByRole('textbox', { name: 'What to remember' }).fill('Avoid scheduling before 11.');
  await refreshDraft('Avoid scheduling before 11.');
  assert.equal(await cloud.count(), 0, 'local edits stay local');
  await memoryAction('Save memory').click();
  await mem.getByText('Avoid scheduling before 11.', { exact: true }).waitFor();
  // A competing write invalidates the revision. Keep the unsubmitted draft for copying, never overwrite.
  await memoryAction('Edit Meetings').click();
  await draft.fill('My unsaved edit');
  await page.evaluate(async () => {
    const [{ id, revision }] = await Helios.call('GET', '/api/memory');
    await Helios.call('POST', '/api/memory', { action: 'edit', id, revision, topic: 'Meetings', text: 'Newer revision' });
  });
  await memoryAction('Save memory').click();
  await mem.getByRole('alert').or(mem.getByText('Newer revision', { exact: true })).first().waitFor({ timeout: 3000 });
  assert.equal(await draft.count(), 1, 'the changed revision does not discard the draft');
  assert.equal(await draft.inputValue(), 'My unsaved edit');
  assert(await memoryAction('Save memory').isDisabled());
  await memoryAction('Cancel').click();
  await mem.getByText('Newer revision', { exact: true }).waitFor();
  await memoryAction('Forget Meetings').click();
  await memoryAction('Cancel').click();
  await memoryAction('Forget Meetings').click();
  await memoryAction('Forget memory').click();
  await mem.getByText(/No memories yet/).waitFor();
  assert.deepEqual(await page.evaluate(() => Helios.call('GET', '/api/memory')), []);
  await page.evaluate(async () => {
    await Helios.call('POST', '/api/memory', { action: 'add', topic: 'Merge first', text: 'One' });
    await Helios.call('POST', '/api/memory', { action: 'add', topic: 'Merge second', text: 'Two' });
    Helios.navigate('settings', 'general');
  });
  await sd.locator('.view-general').waitFor();
  await sd.getByRole('link', { name: 'Memory', exact: true }).click();
  await memoryAction('Merge Merge first').click();
  await mem.getByRole('combobox', { name: 'Merge with' }).waitFor();
  await mem.getByRole('textbox', { name: 'Combined memory' }).fill('One and two');
  await memoryAction('Merge memories').click();
  await mem.getByText('One and two', { exact: true }).waitFor();
  const exported = page.waitForEvent('download');
  await memoryAction('Export memories').click();
  assert.equal((await exported).suggestedFilename(), 'helios-memories.json');
  await memoryAction('Forget Merge first').click();
  await memoryAction('Forget memory').click();
  await mem.getByText(/No memories yet/).waitFor();
  // Filtering is local, including conflicts. Escape clears a search before closing Settings.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(async () => {
    for (const [topic, text] of [['Meals','Breakfast'], ['Meals','Lunch'], ['Notes','Local details']]) {
      await Helios.call('POST','/api/memory', { action: 'add', topic, text, cloud: false });
    }
    Helios.navigate('settings', 'general');
  });
  await sd.locator('.view-general').waitFor();
  await sd.getByRole('link', { name: 'Memory', exact: true }).click();
  const filter = mem.getByRole('searchbox', { name: 'Search memories' });
  await filter.fill(' MEALS ');
  assert.equal(await mem.locator('.mem-row').count(), 2);
  assert(await mem.getByRole('heading', { name: 'Needs review' }).isVisible());
  await filter.fill('breakfast');
  assert.equal(await mem.locator('.mem-row').count(), 1);
  await page.evaluate(() => Helios.rerender());
  assert.equal(await filter.inputValue(), 'breakfast');
  assert(await sd.locator('.set-main').evaluate(n => n.scrollWidth <= n.clientWidth + 1), 'memory fits the phone');
  await filter.fill('absent');
  await mem.getByText('No matching memories').waitFor();
  await memoryAction('Clear search').click();
  assert(await filter.evaluate(n => document.activeElement === n && n.value === ''));
  await filter.fill('absent');
  await filter.press('Escape');
  assert.equal(await filter.inputValue(), '');
  assert.equal(await mem.locator('.mem-row').count(), 3);
  await filter.fill('details');
  await memoryAction('Edit Notes').click();
  await memoryAction('Cancel').click();
  assert.equal(await filter.inputValue(), 'details');
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Suggested memories: reviewed one by one, private until ticked, and only a shareable chat offers the tick.
  {
  // Three suggestions the night left: from a shareable chat, from a private one, and one with markup for a topic.
  const openChat = 'chat-33333333-3333-4333-8333-333333333333', privateChat = 'chat-22222222-2222-4222-8222-222222222222', openPath = 'Chats/2026-11-06-orders.md', privatePath = 'Chats/2026-11-07-family.md';
  for (const [id, title, level, path] of [[openChat, 'Orders', 'cloud', openPath], [privateChat, 'Family', 'local', privatePath]])
    await writeFile(join(vault, 'Helios', path), `---\nid: ${id}\ntype: chat\ntitle: ${title}\ncreated: "2026-11-07T10:00:00Z"\nupdated: "2026-11-07T10:00:00Z"\nsource: {kind: user, ref: chat}\nsensitivity: ${level}\n---\n### Daniel · 2026-11-07T10:00:00Z\n\nHi\n`);
  await page.waitForFunction(ids => ids.every(id => Helios.data.list('chats').some(c => c.id === id)), [openChat, privateChat]);
  await mkdir(join(vault, 'Helios/System/Memory/Suggested'), { recursive: true });
  const suggestion = (n, topic, text, chat, path) => writeFile(join(vault, `Helios/System/Memory/Suggested/suggestion-${String(n).repeat(8)}-1111-4111-8111-111111111111.md`), `---
id: suggestion-${String(n).repeat(8)}-1111-4111-8111-111111111111
type: memory-suggestion
topic: ${JSON.stringify(topic)}
sensitivity: local
source: {kind: user, ref: ${chat}}
chat: ${path}
created: "2026-12-2${n}T03:30:00.000Z"
---
${text}
`);
  await suggestion(3, 'Tees', 'I use Atlas Knit.', openChat, openPath);
  await suggestion(2, 'Family', 'My sister lives in Porto.', privateChat, privatePath);
  await suggestion(1, '<img src=x onerror="window.pwned=1">', 'Markup ' + 'x'.repeat(900), openChat, openPath);
  const openMemory = async () => { await page.evaluate(() => Helios.navigate('settings', 'general')); await sd.locator('.view-general').waitFor(); await page.evaluate(() => Helios.navigate('settings', 'memory')); await mem.getByRole('switch', { name: 'Suggest memories from chats' }).waitFor(); };
  const reopen = async () => { await page.reload(); await page.waitForFunction(() => window.Helios && !Helios.booting && Helios.data.list('chats').length); await openMemory(); };
  const sugg = mem.locator('.mem-suggested'), tick = topic => mem.getByRole('checkbox', { name: `Use with Claude and Codex: ${topic}` });
  const focused = name => memoryAction(name).and(page.locator(':focus')).waitFor({ timeout: 5000 });
  await openMemory();
  const heads = await mem.getByRole('heading').allTextContents(); assert(heads.indexOf('Suggested') >= 0 && heads.indexOf('Suggested') < heads.indexOf('Saved preferences and decisions'));
  assert.equal(await sugg.count(), 3); assert.equal(await mem.locator('img').count(), 0);
  assert.equal(await sugg.nth(0).getByRole('link', { name: 'Orders' }).getAttribute('href'), '#/chats/' + openChat);
  assert.equal(await tick('Tees').getAttribute('aria-checked'), 'false');
  assert.match(await sugg.nth(1).textContent(), /Local only/); assert.equal(await sugg.nth(1).getByRole('checkbox').count(), 0);
  for (const [width, height, theme] of [[390, 844, 'helios'], [390, 844, 'apollo'], [1440, 1000, 'helios'], [1440, 1000, 'luna'], [1440, 1000, 'apollo']]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(w => { const n = document.querySelector('.settings-dlg .set-main'); return innerWidth === w && n.clientWidth > w / 3 && n.scrollWidth <= n.clientWidth + 1; }, width);
    if (width === 390) assert.deepEqual(await sugg.locator('.btn, .mem-cloud').evaluateAll(list => list.filter(n => n.getBoundingClientRect().height < 44).length), 0, 'big enough to tap');
    if (process.env.HELIOS_SHOTS) { const old = await page.evaluate(t => { const was = HeliosTheme.get(); HeliosTheme.set(t); return was; }, theme); await page.screenshot({ path: join(process.env.HELIOS_SHOTS, `suggested-${width}-${theme}.png`) }); await page.evaluate(t => HeliosTheme.set(t), old); }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await tick('Tees').click(); await memoryAction('Edit Tees').click();
  assert.equal(await mem.getByRole('checkbox', { name: 'Use with Claude and Codex' }).getAttribute('aria-checked'), 'true', 'the tick carries into the editor');
  await memoryAction('Cancel').click(); assert.equal(await sugg.count(), 3); assert.equal(await tick('Tees').getAttribute('aria-checked'), 'true');
  // Dismissed: gone for good, focus on the next one.
  await memoryAction('Dismiss Family').click(); await focused('Accept <img src=x onerror="window.pwned=1">');
  await memoryAction('Edit <img src=x onerror="window.pwned=1">').click();
  await mem.getByRole('textbox', { name: 'Topic' }).fill('Notes'); await draft.fill('Kept short.'); await memoryAction('Save memory').click(); await focused('Accept Tees');
  assert.match(await mem.locator('.mem-results').textContent(), /Kept short\./);
  await memoryAction('Accept Tees').click(); await focused('Add memory');
  const tees = mem.locator('.mem-row', { hasText: 'Atlas Knit' }); assert.match(await tees.textContent(), /Local, Claude and Codex/);
  assert.equal(await mem.getByRole('heading', { name: 'Suggested', exact: true }).count(), 0, 'nothing left to review');
  await mem.getByRole('switch', { name: 'Suggest memories from chats' }).click();
  await until(page, async () => (await Helios.call('GET', '/api/memory/suggestions')).enabled === false);
  await reopen();
  assert.equal(await mem.getByRole('switch', { name: 'Suggest memories from chats' }).getAttribute('aria-checked'), 'false');
  assert.equal(await sugg.count(), 0); assert.match(await tees.textContent(), /Local, Claude and Codex/); assert.equal(await page.evaluate(() => window.pwned), undefined);
  // Its chat turns private: the memory goes back to local models only.
  const file = join(vault, 'Helios', openPath);
  await writeFile(file, (await readFile(file, 'utf8')).replace(/^sensitivity: cloud$/m, 'sensitivity: local'));
  // Changed elsewhere while being edited: the draft stays, the stale suggestion can't be saved.
  await suggestion(4, 'Socks', 'I wear wool socks.', openChat, openPath);
  await reopen(); assert.match(await tees.textContent(), /Local only/); assert.equal(await sugg.getByRole('checkbox').count(), 0);
  await memoryAction('Edit Socks').click(); await draft.fill('My unsaved words');
  await suggestion(4, 'Socks', 'I wear cotton socks.', openChat, openPath);
  await memoryAction('Save memory').click(); await mem.getByRole('alert').filter({ hasText: 'This suggestion changed elsewhere' }).waitFor();
  assert.equal(await draft.inputValue(), 'My unsaved words'); await memoryAction('Cancel').click(); await mem.getByText('I wear cotton socks.', { exact: true }).waitFor();
  await suggestion(4, 'Socks', 'I wear silk socks.', openChat, openPath);
  await memoryAction('Accept Socks').click(); await mem.getByText('I wear silk socks.', { exact: true }).waitFor(); await focused('Accept Socks');
  // Suggestions that can't load never hide what is saved.
  await page.route('**/api/memory/suggestions', r => r.fulfill({ status: 500, json: { error: 'No' } })); await page.reload();
  await page.waitForFunction(() => window.Helios && !Helios.booting); await page.evaluate(() => Helios.navigate('settings', 'memory'));
  await mem.getByText('Suggestions unavailable').waitFor(); await tees.waitFor(); await page.unroute('**/api/memory/suggestions');
  }
  // API keys: names and set or not set, never a value.
  await page.evaluate(() => Helios.navigate('settings', 'keys'));
  await sd.getByText('GROQ_API_KEY').waitFor();
  assert.match(await sd.locator('.lrow', { hasText: 'GROQ_API_KEY' }).textContent(), /Set/);
  assert.match(await sd.locator('.lrow', { hasText: 'GEMINI_API_KEY' }).textContent(), /Not set/);
  assert.doesNotMatch(await sd.textContent(), /SECRET/);
  // Tokens: a passkey step-up makes one, shown once; revoke asks first.
  await sd.getByRole('button', { name: 'New health token' }).click();
  const minted = sd.locator('[data-minted]'); await minted.waitFor();
  assert.match(await minted.inputValue(), /^[A-Za-z0-9_-]{20,}$/);
  await sd.getByRole('button', { name: 'Done' }).click();
  assert.equal(await sd.locator('[data-minted]').count(), 0, 'the token is gone once Done');
  await sd.locator('[data-token-revoke]').click();
  await page.getByRole('dialog', { name: 'Revoke this token?' }).getByRole('button', { name: 'Revoke token' }).click();
  await page.getByText('Revoked token', { exact: true }).waitFor();
  assert.equal(await sd.locator('[data-token-revoke]').count(), 0);
  // Remote access: off without a Tailscale address.
  await page.evaluate(() => Helios.navigate('settings', 'remote'));
  assert.match(await sd.locator('.lrow', { has: page.getByText('Phone access', { exact: true }) }).textContent(), /Off/);
  // Signed-in devices: this browser is listed and marked, with no token in sight.
  const here = sd.locator('.lrow', { hasText: 'This device' }); await here.waitFor();
  assert.match(await here.textContent(), /signed in/i);
  assert.doesNotMatch(await sd.textContent(), new RegExp(await page.evaluate(() => (localStorage.getItem('helios.session') || 'x').slice(0, 20))));
  // Passkeys: the one this browser used is marked; it's the only one for this Mac, so it can't be removed; rename works.
  const key = sd.locator('.lrow', { hasText: 'Signed in with this' }); await key.waitFor();
  assert.match(await key.textContent(), /only passkey for this Mac/);
  assert.equal(await sd.locator('[data-passkey-remove]').count(), 0);
  await key.getByRole('button', { name: 'Rename' }).click();
  const rn = page.getByRole('dialog', { name: 'Rename passkey' });
  await rn.locator('[name="name"]').fill('Test Mac');
  await rn.getByRole('button', { name: 'Rename' }).click();
  await page.getByText('Renamed passkey', { exact: true }).waitFor();
  await sd.getByText('Test Mac', { exact: true }).waitFor();
  // This authenticator already holds the Helios passkey: adding another here says so instead of failing silently.
  await sd.getByRole('button', { name: 'Add a passkey' }).click();
  await page.getByText(/already has a Helios passkey/).waitFor();
  // Keyboard: shortcuts by area, and Reset to defaults.
  await page.evaluate(() => Helios.navigate('settings', 'keyboard'));
  await sd.getByRole('heading', { name: 'Navigation' }).waitFor();
  await sd.locator('[data-set-act="keys-reset"]').click();
  await page.getByText('Shortcuts reset', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'apollo');
  await page.evaluate(() => Helios.navigate('settings', 'voice'));
  await sd.locator('[data-set="v:speed"]').waitFor();
  await sd.locator('[data-set="v:voice"]').selectOption('am_adam');
  for (let i = 0; i < 40; i++) { if (/am_adam/.test(await readFile(join(vault, 'Helios/System/Voice.md'), 'utf8').catch(() => ''))) break; await page.waitForTimeout(100); }
  assert.match(await readFile(join(vault, 'Helios/System/Voice.md'), 'utf8'), /am_adam/);
  const wake = sd.getByRole('switch', { name: 'Studio wake word' });
  await wake.waitFor();
  assert.equal(await wake.getAttribute('aria-checked'), 'false');
  await wake.press('Space');
  await until(page, async () => (await Helios.call('GET', '/api/voice/settings')).wakeWord === true);
  await wake.click();
  await until(page, async () => (await Helios.call('GET', '/api/voice/settings')).wakeWord === false);
  const rejectVoice = r => r.request().method() === 'POST'
    ? r.fulfill({ status: 503, json: { error: 'Voice settings unavailable' } }) : r.fallback();
  await page.route('**/api/voice/settings', rejectVoice);
  await sd.locator('[data-set="v:voice"]').selectOption('af_heart');
  await page.getByText('Voice settings unavailable', { exact: true }).waitFor();
  assert.equal(await sd.locator('[data-set="v:voice"]').inputValue(), 'am_adam', 'a rejected save restores the saved value');
  await page.unroute('**/api/voice/settings', rejectVoice);
  await page.evaluate(() => Helios.navigate('settings', 'models'));
  await sd.locator('[data-set="m:claude"]').selectOption('claude-opus-5-6');
  await until(page, async () => (await Helios.call('GET', '/api/model-choices')).choices.claude === 'claude-opus-5-6');
  await page.evaluate(() => Helios.call('PATCH', '/api/model-choices', { claude: 'claude-opus-5-5' })); await page.reload();
  await page.waitForFunction(() => window.Helios?.current?.section); await page.evaluate(() => Helios.navigate('command', 'usage'));
  await page.waitForFunction(() => Helios.current.page === 'usage'); await page.evaluate(() => Helios.navigate('settings', 'models'));
  await sd.locator('[data-set="m:claude"]').waitFor();
  assert.equal(await sd.locator('[data-set="m:claude"]').inputValue(), 'claude-opus-5-5', 'a saved model that left the list still shows as the choice');
  await page.evaluate(() => Helios.navigate('settings', 'privacy'));
  assert.match(await sd.textContent(), /Stays on this Mac/);
  assert.ok(await sd.locator('[data-permission-open]').count() > 5);

  // Settings search: a query finds a row in another category, its control still works, Esc clears it, a second Esc closes Settings.
  const search = sd.locator('[data-settings-search]');
  await page.keyboard.press('Meta+F');
  assert.equal(await page.evaluate(() => document.activeElement.matches('[data-settings-search]')), true, '⌘F focuses the search');
  await search.fill('theme');
  await sd.getByText('Appearance: Display').waitFor();
  await sd.locator('[data-settings-body] [data-set="theme"][data-value="luna"]').click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'luna', 'a search hit saves like the page does');
  await sd.locator('[data-settings-body] [data-set="theme"][data-value="apollo"]').click();
  await search.fill('zzz-nothing');
  await sd.getByText('No settings match “zzz-nothing”.').waitFor();
  await search.press('Escape');
  assert.equal(await search.inputValue(), '', 'Esc clears the search');
  assert.match(await sd.textContent(), /Agents and permissions/, 'the page comes back after Esc');
  await search.press('Escape');
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'usage', null, { timeout: 15000 });

  await page.evaluate(() => Helios.navigate('settings', 'remote'));
  assert.equal(await sd.locator('[data-pair]').count(), 1);
  await page.evaluate(() => Helios.navigate('settings', 'studio'));
  assert.equal(await sd.getByRole('button', { name: 'Copy diagnostics' }).count(), 1, 'Studio has Copy diagnostics');
  await sd.getByText('Build identity', { exact: true }).waitFor();
  await sd.getByText('Source revision', { exact: true }).waitFor();
  await sd.locator('[data-settings-close]').click();
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'usage', null, { timeout: 15000 });
  await page.reload();
  await page.waitForFunction(() => window.Helios && Helios.current.section && !Helios.booting);
  assert.equal(await page.locator('#hp-effort').textContent(), 'Max', 'it survives a reload');

  // A first-load failure reaches a stable error state, then the manual refresh recovers.
  let usageDown = true, usageRequests = 0;
  await page.route(/\/api\/usage(?:\?|$)/, r => { usageRequests++; return usageDown ? r.fulfill({ status: 503, json: { error: 'Usage unavailable' } }) : r.fallback(); });
  await page.goto(`http://localhost:${port}/#/command/usage`);
  await page.reload();
  await main.getByText('Helios couldn’t read your usage just now.', { exact: false }).waitFor();
  assert.equal(usageRequests, 1, 'rerendering the error does not restart the request');
  usageDown = false;
  await main.getByRole('button', { name: 'Refresh' }).click();
  await main.getByText('40% used, 60% left').waitFor();
  assert.equal(usageRequests, 2);

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('settings-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
