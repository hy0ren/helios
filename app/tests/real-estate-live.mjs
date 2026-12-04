#!/usr/bin/env node
/* Markets against a real brain on a temp vault. With no keys the brain says which to add; with data (faked at the
   browser, no FRED or EIA from tests) the page and the overview show it. Never the real Keychain: keys are never saved here.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/markets-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
let chromium;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(c).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

const work = await mkdtemp(join(tmpdir(), 'helios-markets-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });

let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => err += d); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000);
  const cdp = await context.newCDPSession(page); await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(`http://localhost:${port}/`); await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section);
  /* collections still landing after sign-in re-render the page: wait for a quiet 400 ms before using it */
  await page.evaluate(() => { window.__rendered = performance.now(); Helios.on('render', () => { window.__rendered = performance.now(); }); });
  const settled = () => page.waitForFunction(() => !Helios.booting && performance.now() - window.__rendered > 400);
  const { REGIONS } = await import('../../brain/src/connectors/real-estate.ts');
  const metric = (value, kind) => ({ value, kind, date: '2026-09-30', mom: 1.2, yoy: -2.5, status: 'ok', source: 'Zillow Research', fetchedAt: '2026-11-10T12:00:00Z', outdated: false, url: 'https://files.zillowstatic.com/research/public_csvs/example.csv', points: Array.from({ length: 72 }, (_, i) => ({ date: new Date(Date.UTC(2020, 10 + i, 0)).toISOString().slice(0, 10), value: value * (.7 + .3 * i / 71) })) });
  const data = { checkedAt: '2026-11-10T12:00:00Z', source: 'Zillow Research', regions: REGIONS.map((r, i) => ({ id: r.id, name: r.name, geography: r.geo, scope: r.scope, home: metric(1000000 + i * 10000, 'Typical home value'), condo: metric(500000 + i * 10000, 'Typical condo/co-op value'), rent: metric(3000 + i * 100, 'All rental types'), apartmentRent: r.geo === 'metro' ? metric(2700 + i * 100, 'Multifamily apartment asking rent') : null })) };
  let down = false;
  await page.route('**/api/markets/real-estate', r => down ? r.fulfill({ status: 503, json: { error: 'Housing data unavailable' } }) : r.fulfill({ json: data }));
  await page.evaluate(() => Helios.navigate('briefing', 'real-estate'));
  const main = page.locator('#main-scroll');
  await main.getByRole('heading', { name: 'Real estate', exact: true }).waitFor();
  await main.locator('[data-re-region]').first().waitFor(); await settled(); assert.equal(await main.locator('[data-re-region]').count(), 8);
  await main.getByRole('heading', { name: 'Rent versus buy', exact: true }).waitFor();
  assert.match(await main.locator('[data-re-detail]').innerText(), /All rental types/);
  assert.match(await main.innerText(), /Sep 2026/); assert.match(await main.innerText(), /Monthly/);
  assert.equal(await main.locator('[data-re-chart] svg').count(), 2);
  assert.equal((await main.locator('[data-re-chart="price"] .re-grid line').count()) >= 3, true, 'value chart has gridlines');
  assert.equal(await main.locator('.re-trend').first().innerText().then(t => t.match(/Sep 2026/g)?.length), 1, 'latest month shown once per chart');
  const rows = await main.locator('.re-row').evaluateAll(r => r.map(x => x.getBoundingClientRect().height));
  assert.ok(rows.every(n => n <= 48), `compact region rows ${rows}`);
  /* Irvine, apartments: condo $500,000 against all-rental-types $3,000 a month */
  const facts = await main.locator('[data-re-facts]').innerText();
  assert.match(facts, /Price to rent\s*13\.9×/); assert.match(facts, /Gross rental yield\s*7\.2%/); assert.match(facts, /not matched units/);
  const plot = main.locator('[data-re-chart="price"]');
  await plot.focus(); await page.keyboard.press('ArrowLeft');
  assert.match(await plot.getAttribute('aria-valuetext'), /^Aug 2026, \$/); assert.match(await main.locator('[data-re-read="price"]').innerText(), /Aug 2026/);
  await page.keyboard.press('End'); assert.match(await main.locator('[data-re-read="price"]').innerText(), /Latest/);
  const order = () => main.locator('[data-re-region]').evaluateAll(b => b.map(x => x.dataset.reRegion));
  await main.locator('[data-re-sort="value"]').click();
  assert.equal(await main.locator('th:has([data-re-sort="value"])').getAttribute('aria-sort'), 'descending');
  assert.equal((await order())[0], 'seattle'); assert.ok(await page.evaluate(() => document.activeElement.matches('#main-scroll [data-re-sort="value"]')), 'sort keeps focus');
  await main.locator('[data-re-sort="value"]').click(); assert.equal((await order())[0], 'irvine');
  assert.equal(await main.locator('th:has([data-re-sort="value"])').getAttribute('aria-sort'), 'ascending');
  await main.locator('[data-re-sort="name"]').click(); assert.equal((await order())[0], 'austin');
  assert.equal(await main.locator('th:has([data-re-sort="value"])').getAttribute('aria-sort'), 'none');
  await main.locator('[data-re-region="silicon-valley"]').click();
  assert.match(await main.locator('[data-re-detail]').innerText(), /San Jose.*proxy/);
  assert.match(await main.locator('[data-re-detail]').innerText(), /Multifamily apartment asking rent/);
  await main.locator('[data-re-mode="housing"]').click();
  assert.equal(await main.getByLabel('Purchase price ($)', { exact: true }).inputValue(), '1050000');
  await main.locator('[data-re-range="1"]').click();
  assert.equal(await main.locator('[data-re-range="1"]').getAttribute('aria-pressed'), 'true');
  await main.locator('[data-re-mode="apartments"]').click();
  const set = async (label, value) => { await main.getByLabel(label, { exact: true }).fill(String(value)); };
  await set('Purchase price ($)', 500000); await set('Monthly rent ($)', 3000); await set('Down payment (%)', 20); await set('Mortgage rate (%)', 6); await set('Loan term (years)', 30);
  await set('Property tax (% / year)', 1.2); await set('HOA ($ / month)', 500); await set('Insurance ($ / month)', 150); await set('Maintenance (% / year)', .5); await set('PMI (% / year)', .5); await set('Renter insurance ($ / month)', 25);
  assert.equal(await main.locator('[data-re-own]').innerText(), '$3,756.54');
  assert.equal(await main.locator('[data-re-rent]').innerText(), '$3,025.00');
  assert.match(await main.locator('[data-re-costs]').innerText(), /398.20/);
  assert.match(await main.locator('[data-re-verdict]').innerText(), /Owning costs \$731\.54 a month more than renting/);
  const loanText = await main.locator('.re-loan').innerText(), pay = 400000 * .005 / (1 - 1.005 ** -360);
  assert.match(loanText, /First payment, interest\s*\$2,000\.00/); assert.match(loanText, /First payment, principal\s*\$398\.20/);
  assert.ok(loanText.includes('$' + Math.round(pay * 360 - 400000).toLocaleString('en-US')), 'total interest over the term');
  assert.equal(await main.locator('.re-bar i').count(), 5, 'stacked bar leaves out the zero PMI');
  await set('Mortgage rate (%)', 0); assert.ok(!(await main.innerText()).includes('NaN'));
  await set('Down payment (%)', 100); assert.match(await main.locator('[data-re-costs]').innerText(), /Mortgage principal and interest.*\$0.00/s);
  await set('Purchase price ($)', ''); await main.getByRole('alert').filter({ hasText: /Enter valid/ }).waitFor(); assert.equal(await main.locator('[data-re-own]').count(), 0);
  await set('Purchase price ($)', 500000);
  await page.evaluate(() => Helios.panel.close());
  for (const width of [1440, 900, 390]) {
    await page.setViewportSize({ width, height: 1100 }); await page.waitForTimeout(200);
    await main.getByRole('heading', { name: 'Real estate', exact: true }).waitFor({ state: 'visible' });
    assert.equal(await main.evaluate(m => m.scrollWidth > m.clientWidth + 1), false, `real estate fits ${width}`);
    assert.equal(await main.locator('[data-re-table]').evaluate(t => t.getBoundingClientRect().right <= t.parentElement.getBoundingClientRect().right + 1), true, `region table fits ${width}`);
    const tall = await main.locator('.re-row').evaluateAll(r => Math.max(...r.map(x => x.getBoundingClientRect().height)));
    assert.ok(tall <= 48, `region rows stay compact at ${width}: ${tall}`);
    if (width === 900) assert.equal(await main.locator('th:has([data-re-sort="yield"])').isVisible(), true, 'yield column shows when the list is wide');
  }
  await main.locator('.re-trends').screenshot({ path: '/tmp/helios-real-estate-phone-trends.png' });
  await main.evaluate(m => m.scrollTop = 0);
  await page.screenshot({ path: '/tmp/helios-real-estate-phone.png' });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.evaluate(() => Helios.panel.open()); await page.waitForTimeout(250); await main.evaluate(m => m.scrollTop = 0);
  await page.screenshot({ path: '/tmp/helios-real-estate-desktop.png' });
  down = true; await page.evaluate(() => Helios.navigate('briefing', 'domestic')); await page.evaluate(() => Helios.navigate('briefing', 'real-estate'));
  await main.getByText(/Showing the last good/i).waitFor(); assert.equal(await main.locator('[data-re-region]').count(), 8);
  const cold = await context.newPage(); cold.on('pageerror', e => errors.push(e.message));
  await cold.goto(`http://localhost:${port}/#/briefing/real-estate`); await cold.locator('#main-scroll').getByText(/couldn’t load.*housing/i).waitFor(); await cold.close();
  const mock = await context.newPage(); await mock.goto(`${pathToFileURL(join(app, 'dist/index.html')).href}#/briefing/real-estate?mock=1`); await mock.locator('[data-re-region]').first().waitFor(); await mock.close();
  assert.deepEqual(errors, []); console.log('real-estate-live: PASS');
} finally {
  await browser?.close(); await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); }); await rm(work, { recursive: true, force: true });
}
