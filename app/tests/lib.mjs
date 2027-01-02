// Setup the browser suites share: find Playwright, launch Chrome, pick a free port, add a virtual passkey.
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);

export async function loadChromium() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }),
    join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean);
  for (const c of candidates) {
    try { const { chromium } = await import(pathToFileURL(c).href); if (chromium) return chromium; } catch {}
  }
  assert.fail('Playwright required');
}

export const launchChrome = chromium => chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });

export const freePort = () => new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

export async function addPasskey(cdp) {
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
}

/** Theme and layout changes fade, even with reduced motion: wait for them before measuring. */
export const settled = page => page.evaluate(async () => {
  await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
  await Promise.all(document.getAnimations().filter(a => a.playState !== 'paused' && Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a => a.finished.catch(() => {})));
});

/* Wait for an async check in the page. waitForFunction takes an async function's promise as true, so it never really waits. */
export async function until(page, check, arg, timeout = 12000) {
  const end = Date.now() + timeout;
  while (!await page.evaluate(check, arg)) {
    if (Date.now() > end) throw new Error('Timed out waiting for ' + check);
    await page.waitForTimeout(100);
  }
}
