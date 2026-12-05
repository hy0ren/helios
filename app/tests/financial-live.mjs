#!/usr/bin/env node
/* Financial pages in live mode against a real brain on a temp vault with Plaid-shaped notes: the overview totals the accounts,
   and a cost basis entered on Brokerage is saved by the brain and shows "entered by you". No Plaid, no network.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/financial-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { ConnectorCache } from '../../brain/src/connector-cache.ts';
import { localDay } from '../../brain/src/dates.ts';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
let chromium;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(c).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

const work = await mkdtemp(join(tmpdir(), 'helios-fin-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const put = async (rel, fm, body = '') => { await mkdir(dirname(join(vault, 'Helios', rel)), { recursive: true });
  await writeFile(join(vault, 'Helios', rel), `---\n${JSON.stringify({ id: rel, sensitivity: 'cloud', source: { kind: 'user', ref: rel }, created: '2026-10-01T00:00:00Z', updated: '2026-10-01T00:00:00Z', ...fm })}\n---\n${body}`); };
const svc = ref => ({ sensitivity: 'local', source: { kind: 'service', ref } });
await put('Pillars/Financial/Accounts/chk.md', { type: 'account', ...svc('plaid:chk'), name: 'Checking', mask: '2290', kind: 'depository', sub: 'checking', cash: 3380.55, current: 3380.55 });
await put('Pillars/Financial/Accounts/sav.md', { type: 'account', ...svc('plaid:sav'), name: 'Ally HYSA', mask: '', kind: 'depository', sub: 'savings', cash: 11240, current: 11240 });
await put('Pillars/Financial/Holdings/vti.md', { type: 'holding', ...svc('plaid:vti'), id: 'hold-vti', t: 'VTI', n: 'Vanguard Total', sh: 10, px: 250, d: 0, plaid: [{ sh: 10, px: 200, date: '2026-10-27' }] });
const dataDir = join(home, 'Library', 'Application Support', 'Helios');
await mkdir(dataDir, { recursive: true, mode: 0o700 });
const cache = new ConnectorCache(join(dataDir, 'index.db'));
const transactions = [24, 0].map((hours, i) => ({
  id: 'tx-review-' + i, item: 'fixture', account: 'chk', date: localDay(new Date(Date.now() - hours * 3600000)),
  merchant: 'Trail Supply', amount: -48, currency: 'USD', category: 'GENERAL_MERCHANDISE'
}));
cache.putTransactions(transactions, []);
cache.close();
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  await page.route('**/api/transactions', route => route.fulfill({ json: transactions.map(t => ({
    ...t, createdAt: t.date, updatedAt: t.date, provenance: { kind: 'service', ref: t.id }
  })) }));
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.agents.list().length === 14);
  const main = page.locator('#main-scroll');

  await page.evaluate(() => Helios.navigate('pillars', 'financial'));
  await main.getByText('$14,621 in cash', { exact: false }).waitFor();
  assert.equal(await main.locator('.page-sample').count(), 0, 'Financial is live');
  assert.ok(!/Chase Sapphire|Amex Gold|Fidelity/.test(await main.textContent()), 'no prototype accounts');
  const balances = main.locator('[data-pillar-plot="account-balances"]');
  const savings = balances.getByRole('button', { name: 'Ally HYSA, $11,240.00' });
  await savings.click();
  assert.equal(await savings.getAttribute('aria-pressed'), 'true');

  await page.evaluate(() => Helios.navigate('pillars', 'financial:Checking'));
  const spending = main.locator('[data-pillar-plot="monthly-spending"]');
  await spending.getByRole('button', { name: /\$48\.00/ }).first().click();
  await spending.getByText('Trail Supply · $48.00', { exact: true }).waitFor();
  await main.getByRole('button', { name: 'Needs review (1)' }).click();
  await main.getByRole('button', { name: 'Mark reviewed' }).click();
  await main.getByText('No flagged entries left to review.').waitFor();

  await page.evaluate(() => Helios.navigate('pillars', 'financial:Brokerage'));
  await main.getByText('from Plaid').first().waitFor();
  await main.locator('[data-basis="VTI"]').click();
  const dlg = page.locator('dialog.wm-dlg');
  await dlg.locator('[name=px]').fill('180');
  await dlg.locator('[name=date]').fill('2024-01-02');
  await dlg.getByRole('button', { name: 'Save cost basis' }).click();
  await page.locator('.toast', { hasText: 'Saved the VTI cost basis' }).waitFor();
  await main.getByText('entered by you').first().waitFor();
  assert.match(await readFile(join(vault, 'Helios/Pillars/Financial/Holdings/vti.md'), 'utf8'), /basisOverride/);

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('financial-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true, maxRetries: 5 });
}
