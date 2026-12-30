#!/usr/bin/env node
/* Standing watches: the page, its slash command, and the real routes on a brain with connectors off (nothing is ever fetched).
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/watches.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), chromium = await loadChromium(), shots = process.env.WATCHES_SHOTS;
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);
const work = await mkdtemp(join(tmpdir(), 'helios-watches-')), home = join(work, 'home'); await mkdir(home);
const port = await freePort();
const env = { ...process.env, HOME: home, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: join(work, 'vault'), HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HELIOS_DATA_DIR: join(work, 'data') };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' }), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000);
  const cdp = await context.newCDPSession(page); await addPasskey(cdp);
  await page.goto(`http://localhost:${port}/`); await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && !Helios.booting);
  const main = page.locator('#main-scroll'), status = main.locator('[data-night-status]'), sent = [], chats = [];
  page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/chat')) chats.push(r.url()); });
  const go = p => page.evaluate(p => Helios.navigate('briefing', p), p), look = main.getByRole('textbox', { name: 'What to look for' }), address = main.getByRole('textbox', { name: 'Page address' });

  // The real brain, offline: a page watch waits for the internet, and shows on the Schedule page.
  await go('watches'); await look.fill('Tell me when applications open'); await address.fill('https://a.example/jobs');
  assert.equal(await main.getByRole('combobox', { name: 'Look at' }).count(), 0, 'no agent users, so only pages');
  await main.getByRole('button', { name: 'Add watch' }).press('Enter'); await status.getByText('Watch added.').waitFor();
  const real = main.getByRole('article', { name: 'Tell me when applications open' }); await real.getByText('Waiting for the internet').waitFor();
  await look.fill('x'); await address.fill('http://a.example/'); await main.getByRole('button', { name: 'Add watch' }).click(); await status.getByText(/starts with https/).waitFor(); assert.equal(await look.inputValue(), 'x', 'a refused form keeps its words');
  await page.evaluate(() => Helios.emit('source', { type: 'notes' })); await page.waitForTimeout(150); assert.equal(await look.inputValue(), 'x', 'a note changing elsewhere never wipes the form');
  await go('schedule'); await main.getByText('Every day at 9:00 AM. Tell me when applications open').waitFor();
  await go('watches'); await real.getByRole('button', { name: 'Pause' }).press('Enter'); await real.getByText('Paused', { exact: true }).waitFor(); assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Resume', 'focus stays on the same button');
  await real.getByRole('button', { name: 'Delete' }).press('Enter'); await status.getByText('Watch moved to the trash.').waitFor(); await main.getByText('Nothing is being watched yet.').waitFor(); assert.equal(await page.evaluate(() => document.activeElement.name), 'look', 'focus goes to the form when the list is empty');
  await page.evaluate(() => Helios.navigate('command', 'trash')); await main.getByText('Tell me when applications open').first().waitFor();

  // Every state, with fixture rows.
  const id = n => `watch-${String(n).repeat(8)}-1111-4111-8111-111111111111`, base = { kind: 'page', url: 'https://a.example/jobs', when: 'daily 09:00', private: false, paused: false, checking: false, fails: 0, past: [], checked: '2026-12-24T17:00:00Z' };
  let items = [{ ...base, id: id(1), look: 'Changes', seen: 'Jobs at A', past: [{ at: '2026-12-24T17:00:00Z', summary: '<img src=x onerror="window.pwned=1"> see https://evil.example/' }, { at: '2026-12-20T17:00:00Z', summary: 'Older news' }] },
    { ...base, id: id(2), look: 'Limit', waiting: 'claude' }, { ...base, id: id(3), look: 'Local', waiting: 'local', private: true, kind: 'question', url: undefined, agent: 'ledger' }, { ...base, id: id(4), look: 'Net', waiting: 'internet' },
    { ...base, id: id(5), look: 'Broken', fails: 3, error: 'That page answered 404' }, { ...base, id: id(6), look: 'Off', paused: true, when: 'every 6h', url: 'https://a.example/' + 'long'.repeat(60) }];
  await page.route('**/api/watches**', async route => {
    const r = route.request(), path = new URL(r.url()).pathname;
    if (r.method() === 'GET') return route.fulfill({ json: { items, broken: ['mine.md'], agents: [{ id: 'scout', label: 'Scout', local: false }, { id: 'ledger', label: 'Ledger', local: true }] } });
    sent.push([r.method(), path, r.postDataJSON()]);
    const [, , , one, act] = path.split('/');
    if (act === 'pause' || act === 'resume') items = items.map(w => w.id === one ? { ...w, paused: act === 'pause' } : w);
    if (r.method() === 'DELETE') items = items.filter(w => w.id !== one);
    return route.fulfill({ status: 200, json: { ok: true } });
  });
  await go('watches'); const row = name => main.getByRole('article', { name, exact: true });
  for (const [name, text] of [['Changes', 'Watching'], ['Limit', 'Waiting for Claude’s limit to reset'], ['Local', 'Waiting for a local model'], ['Net', 'Waiting for the internet'], ['Broken', 'Stuck: That page answered 404'], ['Off', 'Paused']]) await row(name).getByText(text, { exact: true }).waitFor();
  assert.match(await row('Changes').innerText(), /Every day at 9:00 AM\. https:\/\/a\.example\/jobs\. Checked Dec 24/); assert.match(await row('Changes').innerText(), /Helios can read: Jobs at A/); assert.match(await row('Local').innerText(), /Ledger looks it up\. Private/); assert.match(await main.innerText(), /can’t read mine\.md/);
  const past = row('Changes').locator('.watch-past li'); await row('Changes').getByText('2 changes found').press('Enter'); assert.match(await past.nth(0).innerText(), /<img src=x onerror=/); assert.match(await past.nth(1).innerText(), /Older news/);
  assert.equal(await row('Changes').locator('a, img').count(), 0, 'nothing a page said becomes a link or a picture'); assert.equal(await page.evaluate(() => window.pwned), undefined);
  await row('Changes').getByRole('button', { name: 'Pause' }).press('Enter'); await row('Changes').getByRole('button', { name: 'Resume' }).waitFor(); assert.equal(await row('Changes').locator('details').evaluate(n => n.open), true, 'the open list stays open'); assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Resume');
  await row('Changes').getByRole('button', { name: 'Check now' }).press('Enter'); await status.getByText('Checking now.').waitFor(); await row('Limit').getByRole('button', { name: 'Delete' }).press('Enter'); await row('Limit').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.closest('article').getAttribute('aria-label')), 'Local', 'focus moves to the next watch');
  assert.deepEqual(sent.map(s => s.slice(0, 2)), [['POST', `/api/watches/${id(1)}/pause`], ['POST', `/api/watches/${id(1)}/check`], ['DELETE', `/api/watches/${id(2)}`]]);

  // The form sends exactly these fields.
  sent.length = 0; await look.fill(' Tell me '); await address.fill('https://a.example/jobs'); await main.getByRole('checkbox', { name: 'Keep this private' }).check();
  await main.getByRole('combobox', { name: 'How often' }).click(); await page.getByRole('option', { name: 'Every 6 hours' }).click(); await main.getByRole('button', { name: 'Add watch' }).click(); await status.getByText('Watch added.').waitFor();
  assert.deepEqual(sent, [['POST', '/api/watches', { kind: 'page', look: 'Tell me', url: 'https://a.example/jobs', when: 'every 6h', private: true }]]); sent.length = 0;
  await main.getByRole('combobox', { name: 'Look at' }).click(); await page.getByRole('option', { name: 'A question' }).click(); await address.waitFor({ state: 'hidden' }); await main.getByText(/watches your notes, not the web/).waitFor();
  await main.getByRole('combobox', { name: 'Who looks' }).click(); await page.getByRole('option', { name: 'Ledger (local, your notes)' }).click(); await look.fill('Quotes'); await main.getByRole('button', { name: 'Add watch' }).click();
  await page.waitForFunction(() => document.querySelector('[data-night-status]').textContent === 'Watch added.' && !document.querySelector('[name="look"]').value);
  assert.deepEqual(sent, [['POST', '/api/watches', { kind: 'question', look: 'Quotes', when: 'every 6h', agent: 'ledger' }]]); sent.length = 0;

  // /watch drafts; nothing is sent.
  await page.evaluate(() => Helios.panel.open()); const box = page.locator('#hp-input'), slash = page.locator('#hp-slash-picker');
  await box.fill('/wat'); await slash.getByText('/watch').waitFor(); await box.press('Enter'); assert.equal(await box.inputValue(), '/watch ');
  await go('today'); await box.fill('/watch tell me when https://a.example/jobs. opens'); await slash.getByText('Draft this watch').waitFor(); await box.press('Enter');
  await page.waitForFunction(() => Helios.current.page === 'watches'); await address.waitFor(); assert.equal(await look.inputValue(), 'tell me when https://a.example/jobs. opens'); assert.equal(await address.inputValue(), 'https://a.example/jobs'); assert.equal(await box.inputValue(), '');
  await box.fill('/watch any news on the visa rules'); await slash.getByText('Draft this watch').waitFor(); await box.press('Enter'); await address.waitFor({ state: 'hidden' });
  assert.equal(await look.inputValue(), 'any news on the visa rules'); assert.match(await main.getByRole('combobox', { name: 'Look at' }).innerText(), /A question/); assert.deepEqual(sent, []); assert.deepEqual(chats, []);

  // Phone and desktop, in every theme: nothing overflows, buttons are easy to tap, no accessibility errors.
  if (await page.evaluate(() => Helios.panel.isOpen())) await page.locator('#tb-panel').click();
  await page.addScriptTag({ path: axe }); await go('today'); await go('watches'); await row('Changes').waitFor(); await row('Changes').getByText('2 changes found').click();
  for (const width of [1440, 390]) for (const theme of ['', 'apollo', 'luna']) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 }); await page.evaluate(t => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }, theme);
    await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
    const bad = await main.evaluate((el, phone) => [...(el.scrollWidth > el.clientWidth + 1 ? ['page overflows'] : []), ...(phone ? [...el.querySelectorAll('.watch-work button, .watch-work .input, .watch-private')].filter(n => n.offsetParent && n.getBoundingClientRect().height < 43.5).map(n => `${n.textContent.trim() || n.name} ${n.getBoundingClientRect().height}`) : [])], width === 390);
    assert.deepEqual(bad, [], `${width} ${theme}`);
    const found = await page.evaluate(() => axe.run('.watch-work', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => [v.id, ...v.nodes.map(n => n.target + n.failureSummary)]))); assert.deepEqual(found, [], `${width} ${theme}`);
    if (shots && width === 390) { await row('Changes').scrollIntoViewIfNeeded(); await page.screenshot({ path: join(shots, `${width}-${theme || 'flight'}-rows.png`), animations: 'disabled' }); await look.scrollIntoViewIfNeeded(); }
    if (shots) await page.screenshot({ path: join(shots, `${width}-${theme || 'flight'}.png`), animations: 'disabled' });
  }
  assert.deepEqual(errors, []); console.log('PASS watches');
} finally { await browser?.close(); brain.kill(); await new Promise(ok => brain.exitCode !== null ? ok() : brain.once('exit', ok)); await rm(work, { recursive: true, force: true }); }
