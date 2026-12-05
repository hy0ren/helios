#!/usr/bin/env node
/* Professional pages in live mode against a real brain on a temp vault: a role due soon shows in Answer by, classes give the
   projected GPA, and a LinkedIn export zip uploaded on Career adds a person to Professional network.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/professional-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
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

const work = await mkdtemp(join(tmpdir(), 'helios-pro-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const put = async (rel, fm, body = '') => { await mkdir(dirname(join(vault, 'Helios', rel)), { recursive: true });
  await writeFile(join(vault, 'Helios', rel), `---\n${JSON.stringify({ id: rel, sensitivity: 'cloud', source: { kind: 'user', ref: rel }, created: '2026-10-01T00:00:00Z', updated: '2026-10-01T00:00:00Z', ...fm })}\n---\n${body}`); };
const soon = new Date(Date.now() + 5 * 864e5), ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
await put('Pillars/Professional/Career/Roles/Harbor & Pine - Summer analyst.md', { type: 'role', stage: 'offer', deadline: ymd(soon) });
await put('Pillars/Professional/Academic/Classes/Algorithms.md', { type: 'class', credits: 4, grades: [{ item: 'All', weight: 1, score: 95 }] });
await put('Pillars/Professional/Academic/Classes/Stochastic processes.md', { type: 'class', credits: 3, grades: [{ item: 'Midterm', weight: 1, score: 88 }] });
const csv = join(work, 'export'); await mkdir(csv);
await writeFile(join(csv, 'Connections.csv'), 'First Name,Last Name,URL,Email Address,Company,Position,Connected On\nChris,Novak,https://www.linkedin.com/in/chris,,Kestrel Partners,Recruiter,19 Oct 2026\n');
await promisify(execFile)('zip', ['-q', join(work, 'export.zip'), 'Connections.csv'], { cwd: csv });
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

  await page.evaluate(() => Helios.navigate('pillars', 'professional:Career'));
  await main.getByText('Harbor & Pine - Summer analyst').first().waitFor();
  assert.match(await main.textContent(), /in 5 days/);
  assert.equal(await main.locator('.page-sample').count(), 0, 'Career is live');
  assert.ok(!/Fathom|Lattice Pay|Chris Novak is waiting/.test(await main.textContent()), 'no prototype roles');
  const stages = main.locator('[data-pillar-plot="career-stages"]');
  const offer = stages.getByRole('button', { name: 'Offer, 1 role' });
  await offer.click();
  assert.equal(await offer.getAttribute('aria-pressed'), 'true');
  assert.equal(await main.locator('[data-work-stage="offer"]').getAttribute('data-highlight'), 'true');
  await offer.press('ArrowLeft');
  assert.equal(await stages.getByRole('button', { name: 'Interviewing, 0 roles' }).evaluate(el => document.activeElement === el), true);
  await main.getByRole('button', { name: 'Move stage for Harbor & Pine - Summer analyst' }).click();
  const move = page.getByRole('dialog', { name: 'Move stage' });
  await move.locator('ui-select:defined ui-select-trigger:defined').waitFor();
  await move.locator('ui-select-trigger button').click();
  await move.getByRole('option', { name: 'Accepted', exact: true }).click();
  assert.equal(await move.locator('form').evaluate(form => new FormData(form).get('stage')), 'accepted');
  const moveResponse = page.waitForResponse(r => r.url().endsWith('/api/professional/stage'));
  await move.getByRole('button', { name: 'Move role' }).click();
  const moved = await moveResponse;
  assert.equal(moved.status(), 200, await moved.text());
  await main.locator('[data-work-stage="accepted"]').getByText('Harbor & Pine - Summer analyst').waitFor();
  assert.match(await readFile(join(vault, 'Helios/Pillars/Professional/Career/Roles/Harbor & Pine - Summer analyst.md'), 'utf8'), /stage: accepted/);
  await main.locator('[data-linkedin]').setInputFiles(join(work, 'export.zip'));
  await page.locator('.toast', { hasText: 'Imported LinkedIn: 1 new' }).waitFor();
  const chris = await readFile(join(vault, 'Helios/People/Chris Novak.md'), 'utf8');
  assert.match(chris, /Professional network/);

  await page.evaluate(() => Helios.navigate('pillars', 'professional:Academic'));
  await main.getByText('Projected term GPA is 3.70.', { exact: false }).waitFor();
  assert.match(await main.textContent(), /Stochastic processes is your lowest class/);
  await main.locator('[data-pillar-plot="academic-grades"]').getByRole('button', { name: 'Algorithms, 95%' }).click();

  await page.evaluate(() => Helios.navigate('pillars', 'professional'));
  await main.getByText('Answer by').first().waitFor();

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('professional-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true, maxRetries: 5 });
}
