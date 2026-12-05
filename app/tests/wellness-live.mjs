#!/usr/bin/env node
/* Wellness in live mode against a real brain on a temp vault: a health ingest token minted with a passkey step-up, Health
   Auto Export's JSON pushed with it (as the phone would), shown on Health; a routine step checked and a mood set from the
   pages land on today's note. No phone, no network.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/wellness-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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

const work = await mkdtemp(join(tmpdir(), 'helios-wel-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const put = async (rel, fm, body = '') => { await mkdir(dirname(join(vault, 'Helios', rel)), { recursive: true });
  await writeFile(join(vault, 'Helios', rel), `---\n${JSON.stringify({ id: rel, sensitivity: 'cloud', source: { kind: 'user', ref: rel }, created: '2026-10-01T00:00:00Z', updated: '2026-10-01T00:00:00Z', ...fm })}\n---\n${body}`); };
await put('Pillars/Wellness/Appearance/Routines.md', { type: 'routines', sensitivity: 'local', morning: ['Cleanse', 'Sunscreen'], night: ['Floss'] });
const today = new Date(), ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fixture = JSON.parse(await readFile(join(repo, 'brain/test/fixtures/health-auto-export.json'), 'utf8'));
// The fixture's nights, moved to last night and this morning so they fall in the last 30 days.
const y = new Date(today); y.setDate(y.getDate() - 1);
const shift = JSON.parse(JSON.stringify(fixture).replaceAll('2026-10-19', ymd(y)).replaceAll('2026-10-20', ymd(today)));
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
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
  await page.waitForFunction(() => Helios.current.section && Helios.agents.list().length === 14);
  const main = page.locator('#main-scroll');

  // The phone's token: minted in the browser with a passkey step-up, then used bare, as Health Auto Export would.
  const { token } = await page.evaluate(async () => {
    const r = await fetch('/api/ingest-tokens', { method: 'POST', credentials: 'same-origin', headers: Object.assign({ 'content-type': 'application/json', 'X-Helios-StepUp': await Helios.auth.stepUp() }, Helios.auth.headers()), body: JSON.stringify({ scope: 'health' }) });
    return r.json();
  });
  const push = await fetch(`http://localhost:${port}/api/ingest/health`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(shift) });
  assert.equal(push.status, 200);
  assert.equal((await fetch(`http://localhost:${port}/api/people`, { headers: { authorization: `Bearer ${token}` } })).status, 401);

  await page.evaluate(() => Helios.navigate('pillars', 'wellness:Health'));
  await main.getByText('7h 06m').first().waitFor();
  assert.equal(await main.locator('.page-sample').count(), 0, 'Health is live');
  const health = main.locator('[data-pillar-plot="health-days"]');
  await health.getByRole('button', { name: '30 days' }).click();
  assert.equal(await health.locator('[data-pillar-point]').count(), 30);
  await health.locator(`[data-pillar-point="${ymd(today)}"]`).click();
  await health.getByRole('button', { name: 'Write check-in' }).click();
  const checkin = page.getByRole('dialog', { name: 'Write check-in' });
  await checkin.getByRole('textbox', { name: 'Note' }).fill('Earlier bedtime helped.');
  await checkin.getByRole('button', { name: 'Save check-in' }).click();
  await health.getByText('Earlier bedtime helped.', { exact: true }).waitFor();

  await page.evaluate(() => Helios.navigate('pillars', 'wellness:Appearance'));
  await main.locator('[data-wl-check="morning"][data-step="Sunscreen"]').check();
  await page.waitForFunction(() => document.querySelector('#main-scroll').textContent.includes('Morning 1 of 2'));
  assert.match(await readFile(join(vault, `Helios/Pillars/Wellness/Daily/${ymd(today)}.md`), 'utf8'), /morning:Sunscreen/);

  await page.evaluate(() => Helios.navigate('pillars', 'wellness:Mental'));
  await main.locator('[data-wl-setmood="4"]').click();
  await main.getByText('Today: Good.').waitFor();
  const daily = await readFile(join(vault, `Helios/Pillars/Wellness/Daily/${ymd(today)}.md`), 'utf8');
  assert.match(daily, /mood: 4/);
  assert.match(daily, /health: Earlier bedtime helped\./);

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('wellness-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
