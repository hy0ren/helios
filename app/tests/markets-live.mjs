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
const row = (id, name, group, unit, value, prev, pct, date = '2026-11-06') => ({ id, name, group, unit, value, prev, change: Math.round((value - prev) * 100) / 100, pct, date, points: [prev - 3, prev, value], source: group === 'supply' ? 'EIA' : 'FRED' });
const data = { fetchedAt: '2026-11-07T12:00:00Z', need: [], failed: ['Wheat, monthly'], rows: [
  row('SP500', 'S&P 500', 'us', 'index', 7376.86, 7350, 0.37), row('NASDAQCOM', 'Nasdaq', 'us', 'index', 24579.42, 24700, -0.49), row('DJIA', 'Dow Jones', 'us', 'index', 46000, 45900, 0.22),
  row('NIKKEI225', 'Nikkei 225', 'foreign', 'index', 58775.5, 58000, 1.34), row('NASDAQQGLDI', 'Gold index', 'metals', 'index', 3120.5, 3100, 0.66), row('NASDAQQSLVO', 'Silver index', 'metals', 'index', 820.1, 830, -1.19),
  row('CBBTCUSD', 'Bitcoin', 'crypto', 'usd', 101234.56, 100000, 1.23), row('CBETHUSD', 'Ethereum', 'crypto', 'usd', 3456.78, 3500, -1.23), row('DCOILWTICO', 'WTI crude', 'energy', 'usd', 87.42, 88.12, -0.79),
  row('PCOPPUSDM', 'Copper, monthly', 'commodities', 'usd', 10500, 10400, 0.96, '2026-09-01'), row('DEXUSEU', 'Dollars per euro', 'currencies', 'fx', 1.1206, 1.1192, 0.13), row('DGS10', '10-year Treasury', 'rates', 'rate', 4.84, 4.95, null), row('DFF', 'Fed funds', 'rates', 'rate', 4.33, 4.33, null), row('DGS2', '2-year Treasury', 'rates', 'rate', 4.96, 4.9, null), row('DGS30', '30-year Treasury', 'rates', 'rate', 5.02, 5, null),
  row('WCESTUS1', 'Crude stocks, excluding reserve', 'supply', 'barrels', 419200, 420400, -0.29, '2026-10-31'), row('WCRFPUS2', 'Crude production', 'supply', 'flow', 13500, 13400, 0.75, '2026-10-31'), row('WPULEUS3', 'Refinery utilization', 'supply', 'percent', 91.2, 90.1, 1.22, '2026-10-31'),
] };
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section);
  const main = page.locator('#main-scroll');

  let moodDown = false, mapStale = false;
  const mood = { source: 'FearGreedChart', status: 'ok', fetchedAt: '2026-11-10T15:00:00Z', data: { score: 41, rating: 'Neutral', asOf: '2026-11-10T14:55:00Z', previousClose: 30, week: 42, month: 61, year: 50 } };
  const mapRows = Array.from({ length: 503 }, (_, i) => ({ symbol: i === 0 ? 'AAPL' : i === 1 ? 'BRK-B' : `S${i}`, name: i === 0 ? '<img src=x onerror=alert(1)>' : `Company ${i}`, sector: i < 200 ? 'Technology' : i < 400 ? 'Financial' : 'Energy', industry: i % 2 ? 'Industry A' : 'Industry B', marketCap: i === 0 ? 4e12 : i === 1 ? 1e12 : 1e11 / (1 + i / 30), pct: i === 0 ? -3.15 : i === 1 ? null : i % 3 ? 1.5 : -2 }));
  await page.route('**/api/markets/sentiment', r => r.fulfill({ json: moodDown ? { source: 'FearGreedChart', status: 'unavailable', fetchedAt: null, data: null } : mood }));
  await page.route('**/api/markets/heatmap', r => r.fulfill({ json: { source: 'Finviz', status: mapStale ? 'stale' : 'ok', fetchedAt: '2026-11-10T15:00:00Z', data: { rows: mapRows } } }));

  // Yahoo boards, the pulse and the consensus, faked at the browser from before the first Markets page opens.
  const yahoo = (symbol, name, price, pct, points = [10, 12, 11, 13]) => ({ symbol, name, price, change: pct === null ? null : 1.5, pct, currency: 'USD', points });
  const long = Array.from({ length: 63 }, (_, i) => i === 0 ? 80 : i === 41 ? 125 : 100);   // 1 month ago 125, 3 months ago 80, now 100
  const board = (id, title, groups) => ({ id, title, groups: groups.map(([t, rows]) => ({ title: t, rows })), breadth: { up: 9, down: 3, flat: 0 }, asOf: '2026-11-09T15:30:00Z' });
  const boards = {
    domestic: board('domestic', 'Domestic markets', [['Indexes', [yahoo('^VIX', 'Volatility index', null, null), yahoo('^GSPC', 'S&P 500', 6812.4, 0.42, long)]], ['Sectors', [yahoo('XLE', 'Energy', 90.5, -2.25), yahoo('XLK', 'Technology', 254.1, 1.1)]]]),
    international: board('international', 'International markets', [['Europe', [yahoo('^FTSE', 'FTSE 100', 10766, 0.3)]], ['Asia-Pacific', [yahoo('000001.SS', 'Shanghai Composite', 3900.5, -0.2)]], ['Americas', [yahoo('^BVSP', 'Bovespa', 150000, 0.1)]]]),
    oil: board('oil', 'Oil and energy', [['Prices', [yahoo('CL=F', 'WTI crude', 74.32, -0.79)]], ['Companies', [yahoo('XOM', 'Exxon Mobil', 118.2, 0.4)]], ['Fund', [yahoo('XLE', 'Energy fund', 90.5, 0.2)]]]),
    materials: board('materials', 'Materials', [['Industrial', [yahoo('HG=F', 'Copper', 4.8, 1)]], ['Agriculture', [yahoo('ZC=F', 'Corn', 4.3, -1)]], ['Companies', [yahoo('FCX', 'Freeport-McMoRan', 48, 2)]], ['Fund', [yahoo('XLB', 'Materials fund', 90, 0.1)]]]),
    metals: board('metals', 'Precious metals', [['Metals', [yahoo('GC=F', 'Gold', 4212.3, -0.35)]], ['Funds', [yahoo('GLD', 'SPDR Gold Shares', 390, 0.2)]], ['Miners', [yahoo('NEM', 'Newmont', 60, 1.2)]]]),
    crypto: board('crypto', 'Crypto', [['Largest coins', [yahoo('BTC-USD', 'Bitcoin', 98420.15, 1.24), yahoo('DOGE-USD', 'Dogecoin', 0.1834, -0.5)]]]),
  };
  const titles = { domestic: 'Domestic markets', international: 'International markets', oil: 'Oil and energy', materials: 'Materials', metals: 'Precious metals', crypto: 'Crypto' };
  let boardDown = null;
  await page.route('**/api/markets/board*', r => { const id = new URL(r.request().url()).searchParams.get('section'); return id === boardDown ? r.fulfill({ status: 503, json: { error: 'Market data is unavailable right now' } }) : r.fulfill({ json: boards[id] }); });
  const best = yahoo('XLE', 'Energy', 90.5, 3.1), worst = yahoo('^VIX', 'Volatility index', 16, -4.2);
  const pulse = { sections: Object.keys(titles).map(id => ({ id, title: titles[id], up: id === 'crypto' ? 0 : 9, down: id === 'crypto' ? 0 : 3, flat: 0, best: id === 'crypto' ? null : best, worst: id === 'crypto' ? null : worst })), asOf: '2026-11-09T15:30:00Z' };
  await page.route('**/api/markets/pulse', r => r.fulfill({ json: pulse }));
  const consensus = { rows: [{ symbol: 'AAPL', name: 'Apple', price: 267, rating: 'strong_buy', ratingMean: 1.8, analysts: 41, targetMean: 300.5, upsidePct: 12.55 }, { symbol: 'XOM', name: 'Exxon Mobil', price: 118, rating: 'hold', ratingMean: 2.5, analysts: 20, targetMean: 110, upsidePct: -6.8 }, { symbol: 'BRK-B', name: 'Berkshire Hathaway', price: 490, rating: null, ratingMean: null, analysts: null, targetMean: null, upsidePct: null }, { symbol: 'LLY', name: 'Eli Lilly', price: 900, rating: 'none', ratingMean: null, analysts: 3, targetMean: 1000, upsidePct: 11.11 }, { symbol: 'ZTS', name: 'Zoetis', price: 150, rating: 'ignore_this', ratingMean: null, analysts: 3, targetMean: 160, upsidePct: 6.67 }], asOf: '2026-11-09T15:30:00Z' };
  await page.route('**/api/markets/consensus', r => r.fulfill({ json: consensus }));

  // Markets lives in Briefings as a group; there is no separate markets section, and the old hash redirects
  await page.locator('#rail-secs [data-sec="briefing"]').waitFor();
  const tree = await page.evaluate(() => { const b = Helios.sections.find(s => s.id === 'briefing'), g = b.tree.find(n => n.group && n.key === 'markets'); return { section: Helios.sections.some(s => s.id === 'markets'), group: g?.label, labels: g?.items.map(n => n.label), ids: g?.items.map(n => n.id) }; });
  assert.deepEqual(tree, { section: false, group: 'Markets', labels: ['Overview', 'Heat map', 'Real estate', 'Domestic', 'International', 'Oil and energy', 'Materials', 'Precious metals', 'Crypto'], ids: ['markets', 'heatmap', 'real-estate', 'domestic', 'international', 'oil', 'materials', 'metals', 'crypto'] });
  // Past briefings fill their own group once the daily notes load; the Markets group keeps its pages (live-only path)
  const daily = page.waitForResponse(r => /\/api\/notes\?folder=Briefings(\/|%2F)Daily/.test(r.url()));
  await page.evaluate(() => Helios.navigate('briefing', 'today')); await Promise.race([daily, page.waitForTimeout(5000)]); await page.waitForTimeout(300);
  assert.deepEqual(await page.locator('#tree .t-row[data-page]').evaluateAll(n => n.map(e => e.dataset.page).filter(p => ['markets', 'heatmap', 'crypto'].includes(p))), ['markets', 'heatmap', 'crypto'], 'Markets pages stay in the sidebar after past briefings load');
  // the old #/markets/overview hash redirects to #/briefing/markets
  await page.evaluate(() => { location.hash = '#/markets/overview'; });
  await page.waitForFunction(() => location.hash === '#/briefing/markets');

  // A real brain with no keys: both pages say what to do, and nothing pretends to be a price.
  await page.evaluate(() => Helios.navigate('briefing', 'markets'));
  await main.getByRole('heading', { name: 'Connect market data' }).waitFor();
  assert.equal(await main.locator('input[name="fred"]').getAttribute('type'), 'password');
  await main.locator('input[name="eia"]').waitFor();
  assert.equal(await main.locator('.mr').count(), 0);
  await page.evaluate(() => Helios.navigate('command', 'overview'));
  await main.locator('#ov-markets', { hasText: 'Add your market keys' }).waitFor();

  // Candles, faked at the browser. Prices can change between polls.
  let btc = 74500, holdBtc; const asked = [];
  await page.route('**/api/markets/live*', async r => { const u = new URL(r.request().url()), id = u.searchParams.get('id'), range = u.searchParams.get('range'); asked.push(`${id}:${range}`);
    const n = { day: 5, '5d': 6, '1mo': 4, '1y': 210, '5y': 60 }[range] ?? 3, volume = n > 6, price = id === 'BTC-USD' ? btc : 681.5, candles = Array.from({ length: n }, (_, i) => ({ t: Date.parse('2026-11-09T15:00:00Z') + i * 3e5, o: 680 + i, h: 683 + i, l: 678 + i, c: i % 2 ? 679 + i : 682 + i, ...(volume ? { v: 1000 + i } : {}) }));
    if (id === 'BTC-USD' && holdBtc) { const held = holdBtc; held.arrived(); await held.gate; }   // every request while the hold is on: picking across groups sends two
    return r.fulfill({ json: { id, name: id === 'BTC-USD' ? 'Bitcoin' : 'S&P 500', kind: id === 'BTC-USD' ? 'crypto' : 'market', range, status: range === 'day' ? 'live' : 'daily', price, pct: 0.5, candles, updatedAt: '2026-11-09T15:30:00Z' } }); });
  // The first fetch takes a while: no false "add your keys", and the page updates by itself when it lands.
  let ready = false;
  await page.route('**/api/markets', r => r.fulfill({ json: ready ? data : { rows: [], fetchedAt: null, need: [], failed: [], loading: true } }));
  await page.evaluate(() => Helios.navigate('briefing', 'markets'));
  await main.getByRole('heading', { name: 'Fetching market data' }).waitFor();
  assert.equal(await main.getByText('Connect market data').count(), 0);
  ready = true; await main.locator('.mkt-read').waitFor();

  // With data: the brain's response drives everything.
  await page.evaluate(() => Helios.data.stored('accounts').push({ id: 'fid', name: 'Fidelity brokerage', current: 18430.12, cash: 1000, currency: 'USD', kind: 'investment', sub: 'brokerage', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }));
  await page.evaluate(() => { Helios.navigate('briefing', 'today'); Helios.navigate('command', 'overview'); });
  const tiles = main.locator('#ov-markets .mk');
  await tiles.first().waitFor();
  assert.deepEqual(await tiles.locator('.n').allInnerTexts().then(a => a.map(x => x.replace(/\s+/g, ' '))), ['S&P 500 7,376.86', 'Nasdaq 24,579.42', 'Gold index 3,120.50', 'Brokerage $18,430.12']);
  assert.equal(await main.locator('#ov-markets .delta').first().textContent(), '+0.37%');
  assert.equal(await main.locator('#ov-markets a', { hasText: 'Open Markets' }).getAttribute('href'), '#/briefing/markets');
  assert.deepEqual(await tiles.evaluateAll(n => n.map(e => e.tagName === 'A' ? e.getAttribute('href') : 'none')), ['#/briefing/quote%3A%5EGSPC', '#/briefing/quote%3A%5EIXIC', '#/briefing/quote%3AGC%3DF', 'none'], 'the tiles open quotes, brokerage stays put');

  await page.evaluate(() => Helios.navigate('briefing', 'markets'));
  await main.locator('.mkt-read').waitFor();
  const sub = await main.locator('.page-head .sub').textContent();
  assert.match(sub, /^Last closes are from Fri, Nov 6\. \S[^\n]* led, (up|down) \d+\.\d\d%/, 'the subtitle says when the closes are from, then the biggest move');
  assert.match(await main.locator('.mkt-morning').innerText(), /^\S[^\n]*? led, (up|down) \d+\.\d\d%/, 'one plain sentence on the biggest move');
  assert.deepEqual(await main.locator('.lgroup a.lrow').evaluateAll(n => n.map(e => e.getAttribute('href'))), ['#/briefing/domestic', '#/briefing/international', '#/briefing/oil', '#/briefing/materials', '#/briefing/metals', '#/briefing/crypto'], 'the boards list links each board');
  assert.match(await main.locator('.lgroup a.lrow', { hasText: 'Oil and energy' }).innerText(), /Oil and energy[\s\S]*\$\d/, 'each board shows its headline figure');
  // Candles: one per bar, red and green, hover reads open/high/low/close, and the timeframe and market switch.
  assert.equal(await main.locator('[data-candles] rect').count(), 5);
  assert.match(await main.locator('.mkt-read').innerText(), /S&P 500[\s\S]*681\.50[\s\S]*\+0\.50%[\s\S]*refreshes about every minute/);
  const box = await main.locator('[data-candles]').boundingBox(); await page.mouse.move(box.x + box.width * .1, box.y + box.height / 2);
  assert.match(await main.locator('[data-ohlc]').innerText(), /Open\s*680\.00[\s\S]*High\s*683\.00[\s\S]*Low\s*678\.00[\s\S]*Close\s*682\.00/);
  assert.equal(await main.locator('[data-cursor]').isVisible(), true);
  await page.mouse.move(box.x + box.width / 2, 5);
  assert.match(await main.locator('[data-ohlc]').innerText(), /Close\s*686\.00/, 'leaving the chart reads the latest candle again');
  assert.equal(await main.locator('[data-cursor]').isVisible(), false);
  assert.equal(await main.locator('[data-volume]').count(), 0, 'no volume in the data, no volume drawn');
  assert.doesNotMatch(await main.locator('.mkt-read').innerText(), /over /, 'today is change from the previous close');
  assert.deepEqual(await main.locator('[data-live-range]').allInnerTexts(), ['Today', '5 days', '1 month', '90 days', '1 year', '5 years']);
  const LIVE_GROUPS = { indexes: ['^GSPC', '^IXIC'], metals: ['GC=F', 'SI=F', 'PL=F', 'PA=F'], international: ['^N225', '^FTSE', '^GDAXI', '^HSI'], crypto: ['BTC-USD', 'ETH-USD', 'LTC-USD', 'BCH-USD'] };
  const pickLive = async id => { if (!await main.locator(`[data-live-id="${id}"]`).count()) await main.locator(`[data-live-group="${Object.keys(LIVE_GROUPS).find(g => LIVE_GROUPS[g].includes(id))}"]`).click(); await main.locator(`[data-live-id="${id}"]`).click(); };
  const ranged = async (range, candles) => { await main.locator(`[data-live-range="${range}"]`).click(); await page.waitForFunction(n => document.querySelectorAll('[data-candles] rect').length === n, candles); };
  await ranged('90d', 3);
  assert.match(await main.locator('.mkt-read').innerText(), /\+0\.50%[\s\S]*over 90 days[\s\S]*Daily candles through/);
  assert.equal(await main.locator('[data-ma]').count(), 0, 'no averages under a year');
  await ranged('5d', 6); assert.match(await main.locator('.mkt-read').innerText(), /over 5 days[\s\S]*15 minute candles through/);
  await ranged('1mo', 4); assert.match(await main.locator('.mkt-read').innerText(), /over 1 month[\s\S]*Hourly candles through/);
  await ranged('1y', 210);
  assert.equal(await main.locator('[data-volume]').count(), 1);
  assert.deepEqual(await main.locator('[data-ma]').evaluateAll(n => n.map(e => e.dataset.ma)), ['50', '200']);
  assert.equal(await main.locator('[data-ma="200"]').evaluate(e => e.getAttribute('points').trim().split(' ').length), 11, '200 period average starts at the 200th candle');
  await ranged('5y', 60);
  assert.match(await main.locator('.mkt-read').innerText(), /over 5 years[\s\S]*Weekly candles through/);
  assert.deepEqual(await main.locator('[data-ma]').evaluateAll(n => n.map(e => e.dataset.ma)), ['50'], 'not enough candles for the 200');
  await main.locator('[data-live-range="day"]').click(); await page.waitForFunction(() => document.querySelectorAll('[data-candles] rect').length === 5);
  // Every Live tab links to its quote page, with the symbol surviving the URL.
  assert.equal(await main.locator('[data-live-open]').innerText(), 'Open');
  assert.equal(await main.locator('[data-live-open]').getAttribute('href'), '#/briefing/quote%3A%5EGSPC');
  await pickLive('GC=F');
  assert.equal(await main.locator('[data-live-open]').getAttribute('href'), '#/briefing/quote%3AGC%3DF');
  await pickLive('^GSPC');
  await pickLive('BTC-USD'); await main.locator('.mkt-read', { hasText: '$74,500.00' }).waitFor();
  assert.match(await main.locator('.mkt-read').innerText(), /24 hours[\s\S]*Live, updated/);
  btc = 74999.5; await main.locator('.mkt-read', { hasText: '$74,999.50' }).waitFor({ timeout: 8000 });   // the poll, nothing clicked
  await pickLive('^GSPC'); await main.locator('.mkt-read', { hasText: 'S&P 500' }).waitFor();
  let releaseBtc, arrived;
  holdBtc = { gate: new Promise(resolve => { releaseBtc = resolve; }), arrived: () => arrived() };
  const btcRequested = new Promise(resolve => { arrived = resolve; });
  btc = 71000;
  await pickLive('BTC-USD'); await btcRequested;
  assert.equal(await main.locator('.mkt-read').count(), 0, 'the old market is hidden while the new one loads');
  holdBtc = null;
  await pickLive('^GSPC');
  btc = 72000;
  await pickLive('BTC-USD');
  const bitcoinRead = main.locator('.mkt-read', { hasText: '$72,000.00' });
  await bitcoinRead.waitFor();
  const earlierBtc = page.waitForResponse(async r => r.url().includes('/api/markets/live?id=BTC-USD') && (await r.json()).price === 71000);
  releaseBtc(); await earlierBtc;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await bitcoinRead.count(), 1, 'an old response cannot replace a newer visit to the same market');
  await pickLive('^GSPC'); await main.locator('.mkt-read', { hasText: 'S&P 500' }).waitFor();
  for (const title of ['US stocks', 'Metals', 'Crypto', 'Foreign markets', 'Oil and energy', 'Commodities', 'Currencies', 'Rates', 'US oil supply']) await main.getByRole('heading', { name: title, exact: true }).waitFor();
  const rowText = name => main.locator('.mr', { hasText: name }).innerText().then(t => t.replace(/\s+/g, ' '));
  assert.match(await rowText('Bitcoin'), /\$101,234\.56 \+1\.23%/);
  assert.match(await rowText('Silver index'), /820\.10 −1\.19%/);
  assert.match(await rowText('10-year Treasury'), /4\.84% −0\.11 pt/);
  assert.match(await rowText('Crude stocks'), /419\.2M bbl −1\.2M/);
  assert.match(await rowText('Crude production'), /13\.50M b\/d \+0\.10M/);
  assert.match(await rowText('Dollars per euro'), /1\.1206 \+0\.13%/);
  // FRED rows with a Yahoo equivalent open the quote page; the rest stay plain.
  const fredLink = name => main.locator('.mr', { hasText: name }).first().evaluate(e => e.tagName === 'A' ? e.getAttribute('href') : 'none');
  assert.equal(await fredLink('S&P 500'), '#/briefing/quote%3A%5EGSPC');
  assert.equal(await fredLink('Nasdaq'), '#/briefing/quote%3A%5EIXIC');
  assert.equal(await fredLink('Dow Jones'), '#/briefing/quote%3A%5EDJI');
  assert.equal(await fredLink('Nikkei 225'), '#/briefing/quote%3A%5EN225');
  assert.equal(await fredLink('Bitcoin'), '#/briefing/quote%3ABTC-USD');
  assert.equal(await fredLink('Ethereum'), '#/briefing/quote%3AETH-USD');
  for (const [name, symbol] of [['Gold index', 'GC%3DF'], ['Silver index', 'SI%3DF'], ['WTI crude', 'CL%3DF'], ['Copper, monthly', 'HG%3DF'], ['Dollars per euro', 'EURUSD%3DX'], ['10-year Treasury', '%5ETNX']]) assert.equal(await fredLink(name), '#/briefing/quote%3A' + symbol, name);
  assert.equal(await fredLink('Crude stocks'), 'none');
  await main.getByText('Wheat, monthly', { exact: false }).waitFor();
  await main.getByText('platinum and palladium, use Live above', { exact: false }).waitFor();
  // The 14 markets sit in four groups: one group's chips at a time, the choice remembered, and the chart stays near the top.
  assert.deepEqual(await main.locator('[data-live-group]').allInnerTexts(), ['Indexes', 'Metals', 'International', 'Crypto']);
  for (const [g, names] of [['metals', ['Gold', 'Silver', 'Platinum', 'Palladium']], ['international', ['Nikkei 225', 'FTSE 100', 'DAX', 'Hang Seng']], ['crypto', ['Bitcoin', 'Ethereum', 'Litecoin', 'Bitcoin Cash']], ['indexes', ['S&P 500', 'Nasdaq']]]) {
    await main.locator(`[data-live-group="${g}"]`).click();
    assert.deepEqual(await main.locator('[data-live-id]').allInnerTexts(), names, g);
    assert.equal(await main.locator(`[data-live-group="${g}"]`).getAttribute('aria-pressed'), 'true');
    assert.equal(await main.locator('[data-live-id][aria-pressed="true"]').count(), 1, 'the group opens on one selected market');
  }
  await main.locator('[data-live-group="metals"]').click(); await page.evaluate(() => Helios.rerender()); await main.locator('.mkt-read').waitFor();
  assert.deepEqual(await main.locator('[data-live-id]').allInnerTexts(), ['Gold', 'Silver', 'Platinum', 'Palladium'], 'the group survives a repaint');
  await pickLive('^GSPC'); await main.locator('.mkt-read', { hasText: 'S&P 500' }).waitFor();
  assert.ok(await main.locator('[data-live-body]').evaluate(e => e.getBoundingClientRect().top - document.querySelector('#main-scroll').getBoundingClientRect().top) < 330, 'the chart is reachable without scrolling past the chips');
  // Rates: the curve and one plain sentence about the 10-year minus 2-year spread.
  const curveBox = main.locator('.mkt-curve');
  assert.equal(await curveBox.locator('svg circle').count(), 4);
  assert.match(await curveBox.innerText(), /Fed funds[\s\S]*4\.33%[\s\S]*2-year[\s\S]*4\.96%[\s\S]*10-year[\s\S]*4\.84%[\s\S]*30-year[\s\S]*5\.02%/);
  assert.match(await curveBox.innerText(), /The curve is inverted by 0\.12 points/);
  // The eight tables pack into columns without blank holes, in the reading order Live, Pulse, mood, consensus, tables.
  const holes = () => main.locator('.mkt-tables').evaluate(t => { const cols = {}; for (const p of t.children) { const r = p.getBoundingClientRect(); (cols[Math.round(r.left)] ||= []).push(r); } return Object.values(cols).map(c => c.sort((a, b) => a.top - b.top).slice(1).map((r, i) => Math.round(r.top - c[i].bottom))).flat().filter(g => g > 32 || g < 0); });
  assert.deepEqual(await holes(), [], 'no gaps between tables');
  assert.equal(await page.evaluate(() => { const top = s => document.querySelector(s).getBoundingClientRect().top, order = ['[data-live-body]', '[data-mb-slot="pulse"]', '[data-mood-slot="sentiment"]', '[data-mood-slot="heatmap"]', '[data-mb-slot="cons"]', '.mkt-tables'].map(top); return order.every((t, i) => i === 0 || t >= order[i - 1] - 1); }), true, 'now first, reference data last');
  for (const w of [900]) { await page.setViewportSize({ width: w, height: 1000 }); await page.waitForTimeout(300); assert.deepEqual(await holes(), [], 'no gaps at ' + w); }
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => { const m = document.querySelector('#main-scroll'); return m.scrollWidth - m.clientWidth; }), 0, 'no sideways scroll');
  // Names stay readable beside the open chat panel, and in a narrow window.
  for (const open of [true, false]) {
    await page.evaluate(o => o ? Helios.panel.open() : Helios.panel.close(), open); await page.waitForTimeout(500);
    assert.deepEqual(await main.locator('.mr-n').evaluateAll(n => n.filter(e => e.scrollWidth > e.clientWidth && !/excluding/.test(e.textContent)).map(e => e.textContent)), [], open ? 'panel open' : 'panel closed');
  }
  await page.evaluate(() => Helios.panel.open());

  // Ticker lookup, at the top of the page, faked at the browser. Query 'older' answers late.
  const searched = [], results = { results: [{ symbol: 'AAPL', name: 'Apple Inc.', type: 'EQUITY', exchange: 'NMS' }, { symbol: 'APLE', name: 'Apple Hospitality REIT', type: 'EQUITY', exchange: 'NYQ' }] };
  await page.route('**/api/markets/search*', async r => { const q = new URL(r.request().url()).searchParams.get('q'); searched.push(q);
    if (q === 'o') await new Promise(ok => setTimeout(ok, 700));
    return r.fulfill({ json: q === 'zzq' ? { results: [] } : q === 'o' ? { results: [{ symbol: 'OLD', name: 'Older answer', type: 'ETF', exchange: 'PCX' }] } : q === 'or' ? { results: [{ symbol: 'ORCL', name: 'Oracle Corporation', type: 'EQUITY', exchange: 'NYQ' }] } : results }); });
  const input = main.locator('[data-mk-search-input]'), list = main.locator('[data-mk-results]'), options = list.locator('[role="option"]');
  const opened = sym => page.waitForFunction(p => Helios.current.page === p, 'quote:' + sym);   // set when the route runs, unlike the hash
  const home = async () => { await page.evaluate(() => Helios.navigate('briefing', 'markets')); await page.waitForFunction(() => Helios.current.page === 'markets'); await input.waitFor(); await list.waitFor({ state: 'hidden' }); searched.length = 0; };
  const fresh = async () => { await input.fill(''); await list.waitFor({ state: 'hidden' }); searched.length = 0; };
  assert.deepEqual(await main.locator('.page > *').first().evaluate(e => e.matches('[data-mk-search]')), true, 'the search box is at the top');
  assert.equal(await input.getAttribute('role'), 'combobox');

  // Blank text never fires.
  await input.pressSequentially('   '); await page.waitForTimeout(350); assert.deepEqual(searched, []); await fresh();

  // Typing shows ticker results and Enter opens the top one (debounced: one request for the whole word).
  await input.pressSequentially('aap', { delay: 30 }); await options.first().waitFor();
  assert.deepEqual(searched, ['aap']);
  assert.match(await options.first().innerText(), /AAPL[\s\S]*Apple Inc\.[\s\S]*Stock, NMS/);
  await input.press('Enter');
  await opened('AAPL'); assert.equal(await page.evaluate(() => location.hash), '#/briefing/quote%3AAAPL');
  await home(); assert.equal(await input.inputValue(), '', 'a new page starts empty');

  // Arrows move, Enter opens the highlighted one.
  await input.pressSequentially('aap'); await options.first().waitFor();
  await input.press('ArrowDown'); await input.press('ArrowDown'); await input.press('ArrowDown');
  assert.equal(await options.nth(0).getAttribute('aria-selected'), 'true', 'wraps past the end');
  await input.press('ArrowUp');
  assert.equal(await options.nth(1).getAttribute('aria-selected'), 'true');
  assert.equal(await input.getAttribute('aria-activedescendant'), await options.nth(1).getAttribute('id'));
  await input.press('Enter');
  await opened('APLE'); await home();

  // Enter pressed before the answer arrives opens the answer.
  await input.pressSequentially('aap'); await input.press('Enter');
  await opened('AAPL'); await home();

  // A slower older search never replaces a newer one.
  await input.pressSequentially('o'); await page.waitForFunction(() => document.querySelector('[data-mk-results]').textContent.includes('Searching'));
  await input.pressSequentially('r'); await list.getByText('ORCL').waitFor();
  await page.waitForTimeout(900);
  assert.deepEqual(searched, ['o', 'or']);
  assert.equal(await list.getByText('OLD').count(), 0);
  await list.getByText('ORCL').waitFor();

  // Esc closes results and keeps the text.
  await input.press('Escape'); await list.waitFor({ state: 'hidden' });
  assert.equal(await input.inputValue(), 'or');
  await input.press('ArrowDown'); await options.first().waitFor(); assert.equal(await input.inputValue(), 'or', 'Down brings them back');

  // Clicking outside closes them too; clicking a result opens it.
  await main.locator('.mkt-read').click(); await list.waitFor({ state: 'hidden' });
  await input.click(); await options.first().waitFor(); await options.first().click();
  await opened('ORCL'); await home();

  // Nothing matches: says so plainly.
  await input.pressSequentially('zzq'); await list.getByText('No tickers match “zzq”.').waitFor();
  await input.press('Enter'); assert.equal(await page.evaluate(() => location.hash), '#/briefing/markets');
  await fresh();

  // A failed search says so, and a poll or a data update doesn't take the box away.
  await page.route('**/api/markets/search*', r => r.fulfill({ status: 503, json: { error: 'Market data is unavailable right now' } }));
  await input.pressSequentially('msft'); await list.getByText('Search isn’t available right now.').waitFor();
  await page.evaluate(() => Helios.rerender()); await main.locator('[data-mk-search-input]').waitFor();
  assert.equal(await input.inputValue(), 'msft', 're-render keeps the text');
  assert.equal(await page.evaluate(() => document.activeElement.matches('[data-mk-search-input]')), true);
  await fresh();

  // each section page shows its groups and rows
  const section = async id => { await page.evaluate(i => Helios.navigate('briefing', i), id); await main.locator('.page-head h1', { hasText: titles[id] }).waitFor(); await main.locator('a.mr').first().waitFor(); };
  const flat = l => l.innerText().then(t => t.replace(/\s+/g, ' '));
  // a board that fails shows a plain message and the page still works
  boardDown = 'materials';
  await page.evaluate(() => Helios.navigate('briefing', 'materials'));
  await main.locator('.page-head h1', { hasText: 'Materials' }).waitFor();
  await main.getByText('Helios couldn’t reach Yahoo for Materials', { exact: false }).waitFor();
  assert.equal(await main.locator('a.mr').count(), 0);
  await input.pressSequentially('aap'); await options.first().waitFor(); await input.press('Escape'); await input.fill('');
  boardDown = null;
  await main.getByRole('button', { name: 'Try again' }).click();
  await main.locator('a.mr', { hasText: 'Copper' }).waitFor();

  // No supply figures: the oil page leaves that panel out.
  const noSupply = r => r.fulfill({ status: 503, json: { error: 'no' } });
  await page.route('**/api/markets', noSupply);
  await section('oil'); await page.waitForTimeout(200);
  assert.equal(await main.getByRole('heading', { name: 'US oil supply', exact: true }).count(), 0);
  await page.unroute('**/api/markets', noSupply);
  for (const id of Object.keys(boards)) {
    await section(id);
    for (const g of boards[id].groups) { await main.getByRole('heading', { name: g.title, exact: true }).waitFor(); for (const r of g.rows) await main.locator(`a.mr[href="${'#/briefing/' + encodeURIComponent('quote:' + r.symbol)}"]`).waitFor(); }
    assert.equal(await main.locator('a.mr').count(), boards[id].groups.flatMap(g => g.rows).length, id);
    assert.equal(await main.locator('.page > *').first().evaluate(e => e.matches('[data-mk-search]')), true, 'search box first on ' + id);
    // breadth reads "9 up, 3 down", once
    assert.match(await main.locator('.page-head .sub').textContent(), /^Mostly up today: 9 up, 3 down\./);
    assert.equal((await main.innerText()).match(/9 up, 3 down/g).length, 1, 'one breadth line on ' + id);
  }
  await section('domestic');
  assert.match(await flat(main.locator('a.mr', { hasText: 'Technology' })), /Technology XLK — — \$254\.10 \+1\.10%/, 'short history is a dash');
  assert.match(await flat(main.locator('a.mr', { hasText: 'S&P 500' })), /S&P 500 \^GSPC −20\.00% \+25\.00% 6,812\.40 \+0\.42%/, '1 and 3 month change from the points');
  assert.deepEqual(await main.locator('.mr-h').first().innerText().then(t => t.split(/\s+/).filter(Boolean)), ['1', 'mo', '3', 'mo', 'Price', 'Today']);
  // the number columns line up from group to group
  const edges = await main.locator('a.mr').evaluateAll(rows => rows.map(r => [...r.querySelectorAll('b.num, .delta')].map(e => Math.round(e.getBoundingClientRect().right))));
  assert.equal(new Set(edges.map(e => e.join())).size, 1, 'every row ends its price and change on the same x');
  // sort by today's change or name; the default is the listed order
  const order = () => main.locator('a.mr').evaluateAll(a => a.map(e => decodeURIComponent(e.getAttribute('href')).split(':')[1]));
  assert.deepEqual(await order(), ['^VIX', '^GSPC', 'XLE', 'XLK']);
  await main.locator('[data-mb-sort="change"]').click();
  assert.deepEqual(await order(), ['^GSPC', '^VIX', 'XLK', 'XLE'], 'biggest rise first, no change last');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.mbSort), 'change', 'the control keeps focus');
  await main.locator('[data-mb-sort="name"]').click();
  assert.deepEqual(await order(), ['^GSPC', '^VIX', 'XLE', 'XLK']);
  await main.locator('[data-mb-sort="listed"]').click();
  assert.deepEqual(await order(), ['^VIX', '^GSPC', 'XLE', 'XLK']);
  assert.deepEqual(await main.locator('.mr-x').first().isVisible(), true);
  await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => Helios.panel.close()); await page.waitForTimeout(300);
  assert.equal(await main.locator('.mr-x').first().isVisible(), false, 'the extra columns leave a phone');
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.evaluate(() => Helios.panel.open()); await page.waitForTimeout(300);
  assert.equal(await main.locator('a.mr', { hasText: 'Technology' }).locator('svg.spark polyline').count(), 1, 'sparkline from points');
  // A null price or change is a dash.
  assert.match(await flat(main.locator('a.mr', { hasText: 'Volatility index' })), /Volatility index \^VIX — —/);
  assert.doesNotMatch(await main.innerText(), /NaN|\$null|null/);
  // clicking a row opens quote:<symbol>; special characters survive the URL
  await main.locator('a.mr', { hasText: 'S&P 500' }).click(); await opened('^GSPC');
  await section('metals'); await main.locator('a.mr', { hasText: 'Gold' }).first().click(); await opened('GC=F');
  await section('crypto');
  assert.match(await flat(main.locator('a.mr', { hasText: 'Dogecoin' })), /\$0\.1834/);
  await main.locator('a.mr', { hasText: 'Bitcoin' }).click(); await opened('BTC-USD');
  // the page's search box works on a board
  await section('domestic'); await input.pressSequentially('aap'); await options.first().waitFor(); await input.press('Escape'); await input.fill('');

  // the oil page also shows US oil supply from /api/markets
  await section('oil');
  await main.getByRole('heading', { name: 'US oil supply', exact: true }).waitFor();
  assert.match(await rowText('Crude stocks'), /419\.2M bbl −1\.2M/);

  // a refresh every 60 seconds keeps the old rows up, and leaving stops it
  await page.evaluate(() => { const set = window.setInterval, clear = window.clearInterval; window.spied = { fn: null, id: null, cleared: false }; window.setInterval = (f, ms, ...a) => { const id = set(f, ms, ...a); if (ms === 60000) Object.assign(window.spied, { fn: f, id }); return id; }; window.clearInterval = id => { if (id === window.spied.id) window.spied.cleared = true; clear(id); }; });
  await section('crypto');
  boards.crypto.groups[0].rows[0].price = 99999.5;
  await page.evaluate(() => { window.spied.fn(); });
  assert.equal(await main.locator('a.mr', { hasText: 'Dogecoin' }).count(), 1, 'old rows stay while the new ones load');
  await main.locator('a.mr', { hasText: '$99,999.50' }).waitFor();
  await section('domestic');
  await page.waitForFunction(() => window.spied.cleared);

  // A later refresh that fails keeps the rows and says so.
  boardDown = 'metals';
  await page.evaluate(() => Helios.navigate('briefing', 'metals'));
  await main.getByText('Couldn’t update just now', { exact: false }).waitFor();
  assert.ok(await main.locator('a.mr').count() > 0);
  boardDown = null;
  await main.getByRole('button', { name: 'Try again' }).click();
  await main.getByText('Prices from Yahoo, checked at', { exact: false }).waitFor();
  boards.crypto.source = 'Coinbase';
  await page.evaluate(() => Helios.navigate('briefing', 'crypto'));
  await main.getByText('Prices from Coinbase, since Yahoo isn’t answering', { exact: false }).waitFor();
  assert.match(await main.locator('a.mr').first().getAttribute('data-ai') ?? 'From Coinbase', /Coinbase/);
  delete boards.crypto.source;

  // the overview shows one pulse card per section and each opens that section
  await home();
  const cards = main.locator('a.mb-pulse'); await cards.first().waitFor();
  assert.equal(await cards.count(), 6);
  assert.deepEqual(await cards.evaluateAll(n => n.map(e => e.getAttribute('href'))), Object.keys(titles).map(id => '#/briefing/' + id));
  assert.match(await flat(cards.first()), /Domestic markets 9 up, 3 down Best Energy \+3\.10% Worst Volatility index −4\.20%/);
  assert.match(await flat(cards.last()), /Crypto No data right now/);
  await cards.nth(2).click(); await page.waitForFunction(() => Helios.current.page === 'oil'); await home();

  // the overview consensus table shows rating, analysts, target and upside, and says the source
  const cons = main.locator('.mb-cons'); await cons.locator('tbody tr').first().waitFor();
  assert.deepEqual(await cons.locator('th').allInnerTexts(), ['Company', 'Rating', 'Analysts', 'Target', 'Upside']);
  assert.match(await flat(cons.locator('tbody tr').nth(0)), /AAPL Apple Strong buy 41 \$300\.50 \+12\.55%/);
  assert.match(await flat(cons.locator('tbody tr').nth(1)), /XOM Exxon Mobil Hold 20 \$110\.00 −6\.80%/);
  assert.match(await flat(cons.locator('tbody tr').nth(2)), /BRK-B Berkshire Hathaway No rating — — —/);
  await cons.getByText("Analyst opinions collected by Yahoo. Helios doesn't recommend trades.", { exact: true }).waitFor();
  assert.equal(await cons.locator('tbody a').nth(2).getAttribute('href'), '#/briefing/quote%3ABRK-B');
  const neutral = await cons.locator('tbody .delta').first().evaluate(e => [getComputedStyle(e).color, getComputedStyle(document.body).getPropertyValue('--ink-2').trim()]);
  assert.equal(await page.evaluate(([got, want]) => { const d = document.createElement('i'); d.style.color = want; document.body.append(d); const same = getComputedStyle(d).color === got; d.remove(); return same; }, neutral), true, 'upside stays neutral');
  await cons.locator('tbody a').first().click(); await opened('AAPL'); await home();

  // A rating word Yahoo might invent is shown as text but never handed to Helios.
  assert.doesNotMatch(await cons.locator('[data-ai]').evaluateAll(n => n.map(e => e.getAttribute('data-ai')).join('\n')), /ignore/i);
  assert.match(await cons.locator('tbody a').first().getAttribute('data-ai'), /^Apple\nStrong buy, 41 analysts/);

  // Yahoo's "none" is no rating too.
  assert.match(await flat(cons.locator('tbody tr').nth(3)), /LLY Eli Lilly No rating 3 \$1,000\.00 \+11\.11%/);

  // A pulse section with only a best or only a worst mover still draws, and the page keeps working.
  const international = pulse.sections[1], materials = pulse.sections[3];
  international.worst = null; materials.best = null;
  await section('domestic'); await home();
  await main.locator('a.mb-pulse', { hasText: 'International markets', hasNotText: 'Worst' }).filter({ hasText: 'Best' }).waitFor();
  await main.locator('a.mb-pulse', { hasText: 'Materials', hasNotText: 'Best' }).filter({ hasText: 'Worst' }).waitFor();
  international.worst = worst; materials.best = best;

  // /api/markets failing doesn't take the Yahoo panels down, and their poll still has somewhere to paint.
  for (const [stub, message] of [[r => r.fulfill({ status: 503, json: { error: 'Markets unavailable' } }), 'Helios couldn’t load market data'], [r => r.fulfill({ json: { rows: [], fetchedAt: null, need: [], failed: [], loading: false } }), 'Helios couldn’t reach FRED or EIA']]) {
    await section('domestic');
    await page.route('**/api/markets', stub);
    await home();
    await main.getByText(message, { exact: false }).waitFor();
    await cards.first().waitFor();
    assert.equal(await cards.count(), 6, message);
    assert.equal(await cons.locator('tbody tr').count(), consensus.rows.length, message);
    pulse.sections[0].up = 8;
    await page.evaluate(() => { window.spied.fn(); });
    await cards.first().filter({ hasText: '8 up, 3 down' }).waitFor();
    pulse.sections[0].up = 9;
    await page.unroute('**/api/markets', stub);
  }
  await section('domestic'); await home();

  // Nothing truncated or sideways beside the open chat panel, and on a phone.
  const tidy = async label => { const out = await page.evaluate(() => { const m = document.querySelector('#main-scroll'), right = m.getBoundingClientRect().right; return { scroll: m.scrollWidth - m.clientWidth, cut: [...m.querySelectorAll('.mr-n, .mb-pulse span, .mb-cons td')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.textContent), out: [...m.querySelectorAll('a.mr, a.mb-pulse, .mb-cons tr')].filter(e => e.getBoundingClientRect().right > right + 1).length }; }); assert.deepEqual(out, { scroll: 0, cut: [], out: 0 }, label); };
  for (const [w, h, open] of [[1440, 1000, true], [1280, 800, true], [900, 800, false], [390, 844, false]]) {
    await page.setViewportSize({ width: w, height: h }); await page.evaluate(o => o ? Helios.panel.open() : Helios.panel.close(), open); await page.waitForTimeout(400);
    for (const id of Object.keys(boards)) { await section(id); await tidy(`${id} at ${w}`); }
    await home(); await cards.first().waitFor(); await tidy(`overview at ${w}`);
    await page.evaluate(() => Helios.navigate('briefing', 'heatmap')); await main.locator('.mm-tile').first().waitFor(); await tidy(`heat map at ${w}`);
  }

  // On a phone the Helios button stays on Markets Overview, and stays out of the orb's way on Command center.
  await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => Helios.panel.close()); await page.waitForTimeout(400);
  await home();
  assert.equal(await page.locator('#orb-fab').isVisible(), true, 'Helios button on Markets Overview at 390');
  await page.evaluate(() => Helios.navigate('command', 'overview')); await page.locator('.sec-command.view-overview').waitFor(); await page.waitForTimeout(300);
  assert.equal(await page.locator('#orb-fab').isVisible(), false, 'no button on Command center Overview at 390');
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.evaluate(() => Helios.panel.open()); await home();

  // Sample mode: every page renders without a brain.
  const mock = await context.newPage(); mock.on('pageerror', e => errors.push(e.message));
  for (const id of ['markets', ...Object.keys(boards)]) {
    await mock.goto(`${pathToFileURL(join(app, 'dist/index.html')).href}#/briefing/${id}?mock=1`); await mock.locator('#main-scroll .page-head h1').waitFor();
    assert.ok(await mock.locator(id === 'markets' ? '#main-scroll a.mb-pulse' : '#main-scroll a.mr').count() > 0, id);
    if (id !== 'markets') await mock.locator('#main-scroll .page-head .sub', { hasText: /\d+ up, \d+ down/ }).waitFor();
  }
  assert.equal(await mock.locator('#main-scroll').innerText().then(t => /NaN|\$null/.test(t)), false);
  await mock.goto(`${pathToFileURL(join(app, 'dist/index.html')).href}#/briefing/today?mock=1`); await mock.locator('#main-scroll a.btn', { hasText: 'Open markets' }).waitFor();
  assert.deepEqual(await mock.locator('#main-scroll a.mk').evaluateAll(n => n.map(e => e.getAttribute('href'))), ['#/briefing/domestic', '#/briefing/domestic', '#/briefing/domestic', '#/briefing/metals'], 'Today market rows open their boards');
  assert.equal(await mock.locator('#main-scroll a.btn', { hasText: 'Open markets' }).getAttribute('href'), '#/briefing/markets');
  await mock.goto(`${pathToFileURL(join(app, 'dist/index.html')).href}#/briefing/markets?mock=1`); await mock.locator('.mkt-curve').waitFor();
  assert.match(await mock.locator('.mkt-morning').innerText(), / led, (up|down) /);
  assert.match(await mock.locator('.mkt-curve').innerText(), /The 10-year yields 0\.39 points more than the 2-year/);
  await mock.goto(`${pathToFileURL(join(app, 'dist/index.html')).href}#/briefing/heatmap?mock=1`); await mock.locator('.mm-mv').first().waitFor();
  assert.ok(await mock.locator('.mm-sectors tbody tr').count() >= 5);
  await mock.close();

  // Phone width: nothing runs off the side.
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400);
  const off = await page.evaluate(() => { const m = document.querySelector('#main-scroll'), right = m.getBoundingClientRect().right; return { scroll: m.scrollWidth - m.clientWidth, out: [...m.querySelectorAll('.seg button, [data-live-open], [data-mk-search-input]')].filter(e => e.getBoundingClientRect().right > right).length }; });
  assert.deepEqual(off, { scroll: 0, out: 0 });
  await page.setViewportSize({ width: 1440, height: 1000 });

  // US sentiment and the full weighted S&P 500 map, with no provider traffic in tests.
  await home();
  await main.locator('[data-mood-score]', { hasText: '41' }).waitFor();
  assert.match(await main.locator('.mm-score').innerText(), /Neutral/);
  const sentimentPanel = main.locator('[data-mood-slot="sentiment"]');
  assert.match(await sentimentPanel.innerText(), /Independent five-signal/);
  assert.match(await sentimentPanel.innerText(), /15 minutes/);
  assert.equal(await sentimentPanel.getByRole('link', { name: 'FearGreedChart' }).getAttribute('href'), 'https://feargreedchart.com/');
  assert.doesNotMatch(await sentimentPanel.innerText(), /CNN|Seven stock-market/);
  await page.evaluate(() => Helios.navigate('briefing', 'heatmap'));
  await main.locator('.mm-tile').first().waitFor();
  assert.equal(await main.locator('.mm-tile').count(), 503);
  assert.equal(await main.locator('.mm-tile img').count(), 0);
  assert.equal(await page.evaluate(() => { const [a, b] = ['heatmap', 'sentiment'].map(k => document.querySelector(`[data-mood-slot="${k}"]`)); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }), true, 'the map leads its own page');
  assert.deepEqual(await main.locator('.mm-panels').evaluate(n => [...new Set([...n.querySelectorAll('*')].filter(e => e.childNodes.length && [...e.childNodes].some(c => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11).map(e => e.className || e.tagName))]), [], 'nothing on the map is under the 11px floor');
  const apple = main.locator('.mm-tile[data-symbol="AAPL"]');
  assert.match(await apple.getAttribute('aria-label'), /-3.15%/);
  assert.equal(await main.locator('.mm-tile[data-symbol="BRK-B"]').getAttribute('data-tone'), 'missing');
  const sizes = await main.locator('.mm-tile').evaluateAll(nodes => nodes.slice(0, 2).map(n => n.clientWidth * n.clientHeight));
  assert.ok(sizes[0] > sizes[1] * 2, 'market cap controls tile area');
  await apple.focus(); assert.equal(await apple.evaluate(n => n === document.activeElement), true);
  await apple.press('Enter'); await page.waitForFunction(() => decodeURIComponent(location.hash).includes('quote:AAPL'));
  await page.evaluate(() => Helios.navigate('briefing', 'heatmap'));
  await main.locator('[data-map-sector]').selectOption('Energy');
  await page.waitForFunction(() => document.querySelectorAll('.mm-tile').length === 103);
  await main.locator('[data-map-sector]').selectOption('');
  // Tile tooltip: a styled card on hover and on focus, name escaped, and no slow native title.
  assert.equal(await apple.getAttribute('title'), null);
  const tip = main.locator('[data-map-tip]');
  await page.mouse.move(2, 500); assert.equal(await tip.isVisible(), false);
  await apple.hover(); await tip.waitFor();
  assert.match(await tip.innerText(), /AAPL[\s\S]*<img src=x onerror=alert\(1\)>[\s\S]*-3\.15%[\s\S]*Technology[\s\S]*Market cap/);
  assert.equal(await tip.locator('img').count(), 0);
  await page.mouse.move(2, 500); await tip.waitFor({ state: 'hidden' });
  await main.locator('.mm-tile[data-symbol="BRK-B"]').focus(); await tip.waitFor();
  assert.match(await tip.innerText(), /BRK-B[\s\S]*No change data/);
  assert.equal(await tip.evaluate(t => { const a = t.getBoundingClientRect(), b = t.parentElement.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1; }), true, 'the card stays inside the map');
  await main.locator('.mm-tile[data-symbol="BRK-B"]').blur(); await tip.waitFor({ state: 'hidden' });
  // Biggest movers: five each way from the loaded rows, each a link to its quote.
  const gain = main.locator('.mm-mv-col').nth(0).locator('a.mm-mv'), lose = main.locator('.mm-mv-col').nth(1).locator('a.mm-mv');
  assert.equal(await gain.count(), 5); assert.equal(await lose.count(), 5);
  assert.deepEqual(await gain.locator('.delta').allInnerTexts(), Array(5).fill('+1.50%'));
  assert.match(await flat(lose.first()), /^AAPL <img src=x onerror=alert\(1\)> −3\.15%$/);
  assert.match(await flat(lose.nth(1)), /−2\.00%$/);
  assert.equal(await lose.first().getAttribute('href'), '#/briefing/quote%3AAAPL');
  assert.equal(await main.locator('.mm-movers img').count(), 0);
  // Sectors: up, down and a cap-weighted average; a click filters the map and a second click clears it.
  const want = Object.fromEntries(['Technology', 'Financial', 'Energy'].map(n => { const r = mapRows.filter(x => x.sector === n && x.pct !== null), cap = r.reduce((a, x) => a + x.marketCap, 0); return [n, `${n} ${r.filter(x => x.pct > 0).length} ${r.filter(x => x.pct < 0).length} ${(r.reduce((a, x) => a + x.pct * x.marketCap, 0) / cap).toFixed(2).replace('-', '−').replace(/^(\d)/, '+$1')}%`]; }));
  for (const n of Object.keys(want)) assert.equal(await flat(main.locator(`tr:has([data-sector-pick="${n}"])`)), want[n], n);
  assert.deepEqual(await main.locator('.mm-sectors th').allInnerTexts(), ['Sector', 'Up', 'Down', 'Average change']);
  await main.locator('[data-sector-pick="Energy"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.mm-tile').length === 103);
  assert.equal(await main.locator('[data-map-sector]').inputValue(), 'Energy');
  assert.equal(await main.locator('[data-sector-pick="Energy"]').getAttribute('aria-pressed'), 'true');
  await main.locator('[data-sector-pick="Energy"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.mm-tile').length === 503);
  assert.equal(await main.locator('[data-map-sector]').inputValue(), '');
  // Fear & Greed sits beside the movers on a wide page, and under them on a phone.
  await page.evaluate(() => Helios.panel.close()); await page.setViewportSize({ width: 1440, height: 1000 }); await page.waitForTimeout(400);
  const tops = () => page.evaluate(() => ['sentiment', 'movers'].map(k => Math.round(document.querySelector(`[data-mood-slot="${k}"]`).getBoundingClientRect().top)));
  const [a1, b1] = await tops(); assert.ok(Math.abs(a1 - b1) <= 2, 'beside each other at 1440');
  await page.setViewportSize({ width: 390, height: 900 }); await page.waitForTimeout(400);
  const [a2, b2] = await tops(); assert.ok(b2 > a2 + 100, 'stacked on a phone');
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.evaluate(() => Helios.panel.open()); await page.waitForTimeout(300);
  for (const width of [1440, 900, 390]) {
    await page.setViewportSize({ width, height: 1000 }); await page.waitForTimeout(200);
    assert.equal(await main.evaluate(m => m.scrollWidth > m.clientWidth + 1), false, `map fits ${width}`);
    assert.equal(await main.locator('.mm-tile').count(), 503);
    const bounds = await main.locator('.mm-map').evaluate(n => { const b = n.getBoundingClientRect(); return [...n.querySelectorAll('.mm-tile')].every(t => { const a = t.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1; }); });
    assert.equal(bounds, true, `tiles fit ${width}`);
    assert.ok(await main.locator('.mm-sectors').evaluate(n => { const t = n.querySelector('table'); return t.offsetWidth - [...t.rows[1].cells].reduce((w, c) => w + c.offsetWidth, 0); }) <= 2, `sector table fills its panel at ${width}`);
  }
  mapStale = true; moodDown = true;
  await page.evaluate(() => Helios.navigate('briefing', 'domestic'));
  await page.evaluate(() => Helios.navigate('briefing', 'heatmap'));
  await main.getByText(/Couldn’t refresh.*last good/i).waitFor();
  await main.getByText(/FearGreedChart.*unavailable/i).waitFor();
  assert.equal(await main.locator('[data-mood-score]').count(), 0, 'no fake live score');
  await page.screenshot({ path: join(work, 'heatmap-phone.png') });

  // Simultaneous sentiment/map refreshes both run; leaving releases both timers.
  const refresh = await page.evaluate(async () => {
    const original = { call: Helios.call, interval: window.setInterval, clear: window.clearInterval };
    const timers = new Map(), calls = []; let id = 0;
    const root = document.createElement('div'); document.body.append(root); let stop;
    try {
      Helios.call = async (method, path) => { calls.push(path); return { status: 'unavailable', data: null }; };
      window.setInterval = (fn, ms) => { timers.set(++id, { fn, ms }); return id; };
      window.clearInterval = key => timers.delete(key);
      stop = Helios.mk.loadMood(root);
      await new Promise(ok => setTimeout(ok, 0)); calls.length = 0;
      const intervals = [...timers.values()].map(t => t.ms).sort((a, b) => a - b);
      for (const t of timers.values()) t.fn();
      await new Promise(ok => setTimeout(ok, 0));
      stop(); stop = null;
      return { intervals, calls: calls.sort(), remaining: timers.size };
    } finally { stop?.(); root.remove(); Helios.call = original.call; window.setInterval = original.interval; window.clearInterval = original.clear; }
  });
  assert.deepEqual(refresh, { intervals: [300000, 900000], calls: ['/api/markets/heatmap', '/api/markets/sentiment'], remaining: 0 });

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('markets-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
