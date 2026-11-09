#!/usr/bin/env node
/* Mock data retired: every page in live mode against an empty vault shows no prototype name and no Sample badge, and the
   top bar has no "Sample data" chip. Names are ones only the prototype's sample content uses (not the seeded agents,
   buildings or starter projects, which are Daniel's real setup).
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/no-fixtures.mjs */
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

const work = await mkdtemp(join(tmpdir(), 'helios-nofix-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const put = async (rel, fm, body = '') => { await mkdir(dirname(join(vault, 'Helios', rel)), { recursive: true });
  await writeFile(join(vault, 'Helios', rel), `---\n${JSON.stringify({ id: rel, sensitivity: 'cloud', source: { kind: 'user', ref: rel }, created: '2026-10-01T00:00:00Z', updated: '2026-10-01T00:00:00Z', ...fm })}\n---\n${body}`); };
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

  await page.waitForFunction(() => Helios.data.list('projects').length === 12);
  const FIXTURE = ['Marcus Lee', 'Chris Novak', 'Fathom', 'Kestrel', 'Harbor & Pine', 'Lattice Pay', 'Halyard', 'Brightline', 'Northbeam', 'Chase Sapphire', 'Amex Gold',
    'Ally', 'Fidelity', 'Atlas Knit', 'Anthelios', 'Taylor Kim', 'Northline', 'Fernway', 'Coastline Mfg', 'Kiehl', 'CeraVe', 'Philadelphia', 'Sensodyne', 'FZROX'];
  const pages = await page.evaluate(() => Helios.sections.flatMap(s => Helios.listPages(s.id).map(p => [s.id, p.id])));
  const bad = [];
  for (const [section, id] of pages) {
    await page.evaluate(([s, p]) => Helios.navigate(s, p), [section, id]);
    await page.waitForTimeout(250);
    const text = await main.textContent(), sample = await main.locator('.page-sample').count();
    const hits = FIXTURE.filter(n => text.includes(n));
    if (hits.length || sample) bad.push(`${section}/${id}${sample ? ' [Sample]' : ''}${hits.length ? ': ' + hits.join(', ') : ''}`);
  }
  console.log(`${pages.length} pages checked`);
  assert.deepEqual(bad, [], 'pages still showing prototype content');
  assert.equal(await page.locator('.tb-sample').count(), 0, 'no Sample data chip in live mode');

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('no-fixtures: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
