#!/usr/bin/env node
/* Built-in Pillars routes at desktop and phone widths, using the app's existing mock fixtures. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
for (const path of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(name => {
  try { return require.resolve(name); } catch { return null; }
}), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(path).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
const pages = [
  'overview', 'professional', 'professional:Career', 'professional:Academic', 'professional:Clubs',
  'professional:Research', 'professional:Personal projects', 'social', 'social:Friendship', 'social:Family',
  'social:Professional network', 'social:Mentorship', 'romantic', 'romantic:Alex', 'financial',
  'financial:Credit cards', 'financial:HYSA', 'financial:Checking', 'financial:Brokerage', 'financial:Retirement',
  'wellness', 'wellness:Health', 'wellness:Fitness', 'wellness:Appearance', 'wellness:Mental'
];
const tmp = await mkdtemp(join(tmpdir(), 'helios-pillars-preview-'));
let browser;
try {
  const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const html = join(tmp, 'index.html');
  execFileSync('python3', [join(app, 'assemble.py'), '--out', html]);
  const base = pathToFileURL(html).href;
  browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  for (const viewport of [{ width: 1440, height: 960 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce', hasTouch: viewport.width < 500 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    for (const id of pages) {
      await page.goto(base + '#/pillars/' + encodeURIComponent(id) + '?mock=1&noagent=1');
      const main = page.locator('#main-scroll');
      const plot = main.locator('[data-pillar-plot]').first();
      await plot.waitFor();
      const marks = plot.locator('[data-pillar-point]');
      assert.ok(await marks.count(), `${id} should have fixture marks`);
      const first = marks.first(), last = marks.last();
      const idOf = async mark => mark.getAttribute('data-pillar-point');
      const reading = () => plot.locator('[data-pillar-current]').getAttribute('data-pillar-current');
      if (viewport.width > 500) {
        await last.hover();
        assert.equal(await reading(), await idOf(last), `${id} hover`);
        await last.focus();
        await last.press('Home');
        assert.equal(await reading(), await idOf(first), `${id} keyboard`);
        await first.press('Enter');
      } else {
        await first.tap();
      }
      assert.equal(await first.getAttribute('aria-pressed'), 'true', `${id} selection`);
      assert.equal(await main.evaluate(el => el.scrollWidth <= el.clientWidth + 2), true, `${id} layout at ${viewport.width}px`);
      assert.equal((await page.locator('#helios-errors').textContent()).trim(), '', id);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('pillars: PASS, all 25 built-in routes at desktop and phone widths');
} finally {
  await browser?.close();
  await rm(tmp, { recursive: true, force: true });
}
