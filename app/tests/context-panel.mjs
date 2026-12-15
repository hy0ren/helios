#!/usr/bin/env node
/* The Context panel and compaction in project windows, on a real Brain with a temp vault. The two context routes are answered
   here, and each window's events come from a script, so no model runs and the suite tests only the app. SHOTS=<dir> saves pictures. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { createHarness } from '../../brain/src/harness/session.ts';
import { addPasskey, launchChrome, loadChromium } from './lib.mjs';

const dir = await realpath(await mkdtemp(join(tmpdir(), 'helios-context-')));
let browser, server, harness;
try {
  const appDir = join(dir, 'app'), dataDir = join(dir, 'data'), folder = join(dir, 'helios');
  assert.equal(spawnSync('python3', ['app/assemble.py', '--out', join(appDir, 'index.html')], { encoding: 'utf8' }).status, 0);
  const vault = new Vault(join(dir, 'vault'));
  await vault.ensureLayout(); await mkdir(dataDir); await mkdir(folder);
  const index = new Index(':memory:'), log = new EventLog(vault);
  harness = await createHarness({ vault, index, log, dataDir, homeDir: dir, backendFactory: () => ({ async *turn() {}, close() {} }) });

  /* scripted events: `say` journals one (replayed after a reload), `live` only broadcasts it, with the last seq */
  const saved = new Map(), listeners = new Map(), sent = [];
  const eventsOf = id => saved.get(id) || saved.set(id, []).get(id);
  const tell = (id, event) => { for (const fn of listeners.get(id) || []) fn(event); };
  const say = (id, t, event = {}, turnId = randomUUID()) => { const e = { t, ...event, turnId, seq: eventsOf(id).length + 1 }; eventsOf(id).push(e); tell(id, e); return turnId; };
  const live = (id, t, event) => tell(id, { t, ...event, turnId: randomUUID(), seq: eventsOf(id).length, live: true });
  const turn = (id, text, reply) => { const t = say(id, 'user', { v: text }); say(id, 'status', { state: 'thinking' }, t); say(id, 'text', { v: reply }, t); say(id, 'done', {}, t); say(id, 'status', { state: 'idle' }, t); return t; };
  const scripted = { ...harness, events: (id, after = 0) => eventsOf(id).filter(e => e.seq > after),
    subscribe: (id, fn) => { if (!listeners.has(id)) listeners.set(id, new Set()); listeners.get(id).add(fn); return () => listeners.get(id).delete(fn); },
    send: async (id, text) => { sent.push(text); return { turnId: randomUUID() }; } };
  server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir, owner: '', hosts: [] }, vault, index, log, policy: createPolicy(log), appDir, harness: scripted, probe: async () => true });

  const [main, managed, old] = [await harness.create({ cwd: folder, backend: 'Claude', mode: 'plan' }), await harness.create({ cwd: folder, backend: 'Local coder', mode: 'plan' }),
    await harness.create({ cwd: folder, backend: 'Local coder', mode: 'plan' })].map(s => s.id);
  const full = () => ({
    used: 337100, limit: 400000, window: 1000000, percent: 84, estimated: false,
    autoCompact: { value: null, auto: 400000, options: [32000, 64000, 100000, 200000, 400000] },
    categories: [['messages', 'Messages', 195700], ['mcp_tools', 'MCP tools', 60100], ['system_tools', 'System tools', 24700], ['system_prompt', 'System prompt', 4900], ['skills', 'Skills', 21600],
      ['memory_files', 'Memory files', 7900], ['custom_agents', 'Custom agents', 1200], ['added_since_update', 'Added since update', 21000], ['autocompact_buffer', 'Autocompact buffer', 40000], ['free_space', 'Free space', 22900]]
      .map(([id, label, tokens]) => ({ id, label, tokens })),
    deferred: [{ id: 'skill_bodies', label: 'Skill instructions (deferred)', tokens: 418300 }],
    lists: [{ id: 'mcp_tools', label: 'MCP tools', items: Array.from({ length: 42 }, (_, i) => ({ name: i ? `vault_tool_${i}` : '<img src=x onerror=alert(1)>', tokens: 1900 - i * 20 })) },
      { id: 'memory_files', label: 'Memory files', items: [{ name: 'AGENTS.md', tokens: 5400 }, { name: 'CLAUDE.md', tokens: 1600 }, { name: 'MEMORY.md', tokens: 900 }] },
      { id: 'skills', label: 'Skills', items: Array.from({ length: 234 }, (_, i) => ({ name: 'skill-' + i, tokens: 90 })) }],
    compacting: false, canCompact: true, soon: true });
  const empty = { used: 0, limit: 0, window: 0, percent: 0, estimated: false, autoCompact: { value: null, auto: 0, options: [] }, categories: [], deferred: [], lists: [], compacting: false, canCompact: false, soon: false };
  let report = full(), gets = 0, slow = null, configFails = false, compactAnswer = null;
  const reports = { [managed]: () => ({ ...empty, managed: 'Cursor' }), [main]: () => report };

  browser = await launchChrome(await loadChromium());
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })).newPage(), errors = [], configs = [], compacts = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { errors.push('alert: ' + d.message()); d.dismiss(); });
  await addPasskey(await page.context().newCDPSession(page));
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify(body) });
  const idOf = route => new URL(route.request().url()).pathname.split('/')[4];
  await page.route('**/api/harness/sessions/*/context', async route => {
    const answer = reports[idOf(route)];
    if (!answer) return json(route, 404, { error: 'Not found' });
    const body = structuredClone(answer()), held = slow;
    if (idOf(route) === main) gets++;
    if (held) { slow = null; await held; }
    await json(route, 200, body).catch(() => {});
  });
  await page.route('**/api/harness/sessions/*/compact', async route => { compacts.push(route.request().postDataJSON()); const [status, body] = await compactAnswer(); await json(route, status, body); });
  await page.route('**/api/harness/sessions/*/config', async route => {
    const patch = route.request().postDataJSON(); configs.push(patch);
    if (configFails) return json(route, 400, { error: 'Choose one of the offered sizes.' });
    report.autoCompact.value = patch.autoCompact;
    await json(route, 200, harness.get(idOf(route)));
  });
  const signIn = async () => {
    await page.waitForFunction(() => document.querySelector('.signin-go,.ws-win'));
    if (await page.locator('.signin-go').count()) { await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' }); }
  };
  const open = id => page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'tab'), id);
  const win = page.locator('.ws-win.focus'), chip = win.locator('[data-wp="context"]'), panel = page.getByRole('dialog', { name: 'Context', exact: true });
  const composer = win.getByRole('textbox', { name: 'Message', exact: true }), focused = () => page.evaluate(() => document.activeElement?.dataset.wp || document.activeElement?.tagName);
  const type = async text => { await composer.fill(text); await win.getByRole('button', { name: 'Send', exact: true }).click(); };
  const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name) }); };

  const first = turn(main, 'Tidy the release script', 'Done. It now checks the version first.'), second = turn(main, 'Add a dry run flag', 'Added `--dry-run`.');
  await page.goto(server.url.replace('127.0.0.1', 'localhost') + '#/chats/start');
  await signIn(); await win.waitFor(); await open(main);

  /* the chip, then the panel from the keyboard */
  await chip.waitFor();
  assert.equal((await chip.textContent()).trim(), 'Context 84%');
  assert.equal(await chip.getAttribute('aria-label'), 'Context 84% used');
  assert.ok(await chip.evaluate(n => n.classList.contains('hot')), 'ember from 80%');
  await chip.focus(); await page.keyboard.press('Enter');
  await panel.waitFor();
  assert.equal(await chip.getAttribute('aria-expanded'), 'true');
  const meter = panel.getByRole('meter', { name: 'Context used', exact: true });
  assert.equal(await meter.getAttribute('aria-valuenow'), '84');
  assert.equal(await meter.getAttribute('aria-valuetext'), '84% used, 337.1K of 400K tokens');
  assert.equal(await meter.locator('i').count(), 10);
  const row = id => panel.locator(`[data-categories] > [data-id="${id}"]`);
  assert.deepEqual(await row('messages').locator('.num').allTextContents(), ['195.7K', '48.9%']);
  assert.equal(await panel.locator('[data-deferred] li').textContent(), 'Skill instructions (deferred)418.3K–not counted');
  assert.equal(await panel.getByText('Auto-compacts soon', { exact: true }).isVisible(), true);
  assert.equal(await panel.locator('[data-estimated]').isVisible(), false);
  const colours = await meter.locator('i').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).backgroundColor));
  assert.equal(new Set(colours).size, 10, 'every category has its own colour');
  console.log('context: the chip opens the panel, with a meter, categories and deferred rows');

  /* a list opens, and it, the scroll position and focus stay through a refresh and the header's re-render */
  const mcp = panel.getByRole('button', { name: 'MCP tools 42', exact: true });
  await mcp.press('Enter');
  await panel.getByText('<img src=x onerror=alert(1)>', { exact: true }).waitFor();
  assert.equal(await panel.locator('img').count(), 0, 'names are text');
  const scroller = panel.locator('.ws-context-scroll');
  await scroller.evaluate(n => { n.scrollTop = 260; });
  await mcp.evaluate(n => { window.kept = n; window.chipBefore = document.querySelector('.ws-win.focus [data-wp="context"]'); });
  report = { ...full(), used: 340000, percent: 85, estimated: true, categories: full().categories.map(c => c.id === 'messages' ? { ...c, tokens: 198600 } : c) };
  live(main, 'context', { percent: 85, used: 340000, limit: 400000 });
  await chip.getByText('85%', { exact: true }).waitFor();
  await panel.getByText('198.6K', { exact: true }).waitFor();
  assert.equal(await panel.getByText('Estimated until the next reply', { exact: true }).count(), 1);
  assert.deepEqual(await page.evaluate(() => ({ same: document.activeElement === window.kept, replaced: !window.chipBefore.isConnected, open: window.kept.getAttribute('aria-expanded'), top: document.querySelector('.ws-context-scroll').scrollTop })),
    { same: true, replaced: true, open: 'true', top: 260 });
  const anchored = async () => { const [a, b] = [await chip.boundingBox(), await panel.boundingBox()]; return Math.abs(b.y - a.y - a.height - 6) < 2; };
  assert.ok(await anchored(), 'the panel stays under the new chip');
  await shot('context-list.png');
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await focused(), 'context', 'Escape returns to the chip, though it was replaced');
  live(main, 'context', { percent: 86, used: 344000, limit: 400000 });
  await chip.getByText('86%', { exact: true }).waitFor();
  assert.equal(await focused(), 'context', 'a focused chip keeps focus when its number changes');
  report = full();
  await chip.click(); await panel.waitFor(); await chip.click(); await panel.waitFor({ state: 'hidden' });
  await chip.click(); await panel.waitFor();
  await panel.getByRole('button', { name: 'Show the Memory files list', exact: true }).click();
  await panel.getByText('AGENTS.md', { exact: true }).waitFor();
  console.log('context: an open list, the scroll position and focus survive a refresh');

  /* an answer that left before newer news is ignored */
  let release; slow = new Promise(r => { release = r; });
  report = { ...full(), percent: 11 };
  const before = gets;
  live(main, 'context', { percent: 84, used: 337100, limit: 400000 });
  await page.waitForFunction(() => true); while (gets === before) await page.waitForTimeout(20);
  report = full();
  live(main, 'context', { percent: 84, used: 337100, limit: 400000 });
  while (gets === before + 1) await page.waitForTimeout(20);
  release(); await page.waitForTimeout(150);
  assert.equal((await chip.textContent()).trim(), 'Context 84%');

  /* the select */
  const auto = panel.getByRole('combobox', { name: 'Auto-compact at', exact: true });
  assert.match(await auto.textContent(), /Auto \(400K\)/);
  await auto.click();
  assert.deepEqual((await panel.getByRole('option').allTextContents()).map(t => t.trim()), ['Auto (400K)', '32K', '64K', '100K', '200K', '400K']);
  await panel.getByRole('option', { name: '200K', exact: true }).click();
  await page.waitForFunction(() => /200K/.test(document.querySelector('.ws-context-panel [role=combobox]').textContent));
  assert.deepEqual(configs, [{ autoCompact: 200000 }]);
  configFails = true;
  await auto.click(); await panel.getByRole('option', { name: '32K', exact: true }).click();
  await page.locator('.toast', { hasText: 'Choose one of the offered sizes.' }).waitFor();
  await page.waitForFunction(() => /200K/.test(document.querySelector('.ws-context-panel [role=combobox]').textContent));
  configFails = false;
  await auto.press('Enter'); await panel.getByRole('listbox').waitFor(); await page.keyboard.press('Home'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Auto/.test(document.querySelector('.ws-context-panel [role=combobox]').textContent));
  assert.deepEqual(configs.at(-1), { autoCompact: null });
  await auto.press('Enter'); await panel.getByRole('listbox').waitFor(); await page.keyboard.press('Escape');
  await panel.getByRole('listbox').waitFor({ state: 'hidden' });
  assert.equal(await panel.isVisible(), true, 'Escape in the list closes only the list');
  console.log('context: Auto-compact at saves a size and goes back when the Brain refuses');

  /* Compact session: refused, running, finished */
  const compact = panel.locator('[data-compact]');
  compactAnswer = async () => [400, { error: 'Wait for this turn to finish.' }];
  await compact.click();
  await page.locator('.toast', { hasText: 'Wait for this turn to finish.' }).waitFor();
  await panel.locator('footer').getByText('Wait for this turn to finish.', { exact: true }).waitFor();
  let finish; const finished = new Promise(r => { finish = r; });
  compactAnswer = async () => { await finished; return [200, { ok: true, before: 61234, after: 12100 }]; };
  await compact.click();
  await panel.getByRole('button', { name: 'Compacting…', exact: true }).waitFor();
  assert.equal(await compact.getAttribute('aria-disabled'), 'true');
  await page.waitForTimeout(200);
  assert.notEqual(await compact.evaluate(n => getComputedStyle(n).color), 'rgba(0, 0, 0, 0)', 'the words stay readable while it runs');
  report = { ...full(), compacting: true, canCompact: false };
  live(main, 'compacting', { state: 'started', auto: false });
  const working = win.getByText('Summarizing earlier messages…', { exact: true });
  await working.waitFor();
  await win.getByRole('button', { name: 'Stop', exact: true }).waitFor();
  await compact.press('Enter'); assert.equal(compacts.length, 2, 'a second press does nothing');
  const summary = '## Where things stand\n\n- The release script checks the version\n\n<img src=x onerror=alert(2)><script>alert(3)</script>';
  report = { ...full(), used: 41000, percent: 10, soon: false, canCompact: false, why: 'Nothing new has been said since the last summary.' };
  say(main, 'compacted', { summary, through: first, before: 61234, after: 12100, auto: false });
  finish();
  await working.waitFor({ state: 'detached' });
  await chip.getByText('10%', { exact: true }).waitFor();
  assert.equal(await chip.evaluate(n => n.classList.contains('hot')), false);
  await page.waitForFunction(() => document.querySelector('[data-compact]').textContent === 'Compact session');
  assert.equal(await compact.getAttribute('aria-disabled'), 'true');
  await compact.focus(); assert.equal(await focused(), 'BUTTON', 'still reachable from the keyboard');
  assert.equal(await compact.evaluate(n => document.getElementById(n.getAttribute('aria-describedby')).textContent), 'Nothing new has been said since the last summary.');
  await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' });
  console.log('context: Compact session reports refusals, runs once and says why it is off');

  /* the divider sits after the last summarized turn, shows the summary as text and comes back after a reload */
  const divider = win.locator('.ws-compacted'), opener = divider.getByRole('button');
  const check = async () => {
    await divider.waitFor();
    assert.equal((await opener.textContent()).trim(), 'Earlier messages summarized, 61K to 12K');
    assert.deepEqual(await win.locator('.ws-log').evaluate(n => [...n.children].map(c => c.classList[0])), ['ws-turn', 'ws-compacted', 'ws-turn'], 'no phantom turn');
    await divider.locator('button[aria-expanded]').waitFor();   /* ui-sdk has taken over the button */
    await opener.press('Enter');
    await divider.getByRole('heading', { name: 'Where things stand' }).waitFor();
    assert.equal(await divider.locator('img,script').count(), 0);
    assert.match(await divider.textContent(), /<img src=x onerror=alert\(2\)>/);
  };
  await check(); await shot('context-divider.png'); await page.reload(); await signIn(); await chip.waitFor(); await check();
  live(main, 'compacting', { state: 'started', auto: true }); await working.waitFor();
  live(main, 'compacting', { state: 'failed', auto: true, message: 'The model did not answer.' }); await working.waitFor({ state: 'detached' });
  say(main, 'rewind', { removed: [second] }, second);
  await page.waitForFunction(() => document.querySelectorAll('.ws-win.focus .ws-turn').length === 1);
  assert.equal(await divider.count(), 1, 'the summary still covers the turn that is left');
  say(main, 'rewind', { removed: [first] }, first);
  await divider.waitFor({ state: 'detached' });
  console.log('context: a compaction leaves one divider with a safe summary, and rewinding past it removes it');

  /* slash commands stay in the app */
  report = full();
  await type('/context'); await panel.waitFor();
  assert.equal(await composer.inputValue(), '');
  await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' });
  assert.equal(await focused(), 'TEXTAREA', 'it goes back to the composer it was opened from');
  compactAnswer = async () => [400, { error: 'Nothing to compact yet.' }];
  await type('/compact'); await page.locator('.toast', { hasText: 'Nothing to compact yet.' }).waitFor();
  await composer.evaluate(async input => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2;
    const data = new DataTransfer(); data.items.add(new File([await new Promise(r => canvas.toBlob(r, 'image/png'))], 'a.png', { type: 'image/png' }));
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await win.getByRole('img', { name: 'Attached image' }).waitFor();
  const asked = compacts.length;
  await type('/compact'); await page.getByText('Remove attachments before using this command.', { exact: true }).waitFor();
  assert.equal(compacts.length, asked); assert.deepEqual(sent, [], 'nothing reached the model');
  await win.getByRole('button', { name: 'Remove attached image' }).click(); await composer.fill('');
  await win.getByRole('button', { name: 'More', exact: true }).click(); await page.getByRole('menuitem', { name: 'Context', exact: true }).click(); await panel.waitFor();
  console.log('context: /context, /compact and the window menu work without the model');

  /* a tool that keeps its own context, and an older Brain */
  await page.keyboard.press('Escape');
  await open(managed); await chip.waitFor();
  assert.equal((await chip.textContent()).trim(), 'Context');
  await chip.click(); await panel.getByText('Cursor keeps its own context.', { exact: true }).waitFor(); await shot('context-managed.png');
  assert.equal(await panel.getByRole('meter').isVisible(), false); assert.equal(await panel.locator('footer').isVisible(), false);
  await page.keyboard.press('Escape');
  const missing = page.waitForResponse(r => r.url().includes(old + '/context') && r.status() === 404);
  await open(old); await missing; await win.locator('[data-wp="model"]').waitFor();
  assert.equal(await chip.count(), 0);
  await type('/context'); await page.getByText('Context details aren’t available for this window.', { exact: true }).waitFor();
  await composer.fill('');

  /* pictures in each theme, then a phone */
  await open(main); await chip.waitFor();
  for (const theme of ['helios', 'luna', 'apollo']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await chip.click(); await panel.waitFor(); await panel.getByText('195.7K', { exact: true }).waitFor(); await page.waitForTimeout(200);
    await shot({ helios: 'context-dark.png', luna: 'context-luna.png', apollo: 'context-light.png' }[theme]);
    assert.equal(new Set(await meter.locator('i').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).backgroundColor))).size, 10, theme);
    await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'helios'; });
  await page.setViewportSize({ width: 375, height: 812 }); await chip.waitFor(); await page.waitForTimeout(200);
  await chip.click(); await panel.waitFor(); await page.waitForTimeout(200);
  await shot('context-phone.png');
  const box = await panel.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 375 && box.y >= 0 && box.y + box.height <= 812, JSON.stringify(box));
  assert.equal(await panel.evaluate(n => n.scrollWidth <= n.clientWidth), true);
  for (const control of [auto, compact, panel.getByRole('button', { name: 'Skills 234', exact: true })]) assert.ok((await control.boundingBox()).height >= 44);
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  console.log('context-panel: PASS');
} finally {
  await browser?.close(); await server?.close(); await harness?.close(); await rm(dir, { recursive: true, force: true });
}
