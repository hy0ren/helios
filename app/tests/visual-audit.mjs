#!/usr/bin/env node
// --all-sizes extends the sweep to small phones, tablets, landscape and wide desktop.
// HELIOS_SHOTS=/tmp/helios-shots saves the full sweep. Use --update-snapshots only after reviewing changes.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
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

const PROTOTYPE_NAMES = ['Marcus Lee', 'Chris Novak', 'Fathom', 'Kestrel', 'Harbor & Pine', 'Lattice Pay', 'Halyard', 'Brightline', 'Northbeam', 'Chase Sapphire', 'Amex Gold',
  'Ally', 'Fidelity', 'Atlas Knit', 'Anthelios', 'Taylor Kim', 'Northline', 'Fernway', 'Coastline Mfg', 'Kiehl', 'CeraVe', 'Philadelphia', 'Sensodyne', 'FZROX'];
const work = await mkdtemp(join(tmpdir(), 'helios-visual-'));
const shots = process.env.HELIOS_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home, HELIOS_JOBS_DIR: join(work, 'jobs') };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.route(/^https:\/\//, r => r.abort());
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => !Helios.booting && ['agents','projects','notifications','runs','chats'].every(type => Helios.data.status(type).status === 'ready'));
  // Comms adds a page per agent a moment later; listing pages before that would skip them all.
  await page.waitForFunction(() => Helios.listPages('comms').some(p => p.id.startsWith('dm-')));
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  // With no conversations yet, Chats and Comms still have a landing page.
  const routes = await page.evaluate(() => Helios.sections.flatMap(s => {
    const pages = Helios.listPages(s.id);
    return (pages.length ? pages : [{ id: s.def }]).map(p => [s.id, p.id]);
  }));
  assert(routes.length >= 120, 'live page directory is incomplete');
  assert(routes.some(([s,p]) => s === 'briefing' && p === 'overnight'));
  await page.evaluate(() => Helios.navigate('settings', 'appearance'));
  await page.getByRole('button', { name: 'AMOLED' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'amoled');
  await page.getByRole('button', { name: 'Compact' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.density), 'compact');
  await page.reload();
  await page.waitForFunction(() => !Helios.booting);
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  assert.equal(await page.evaluate(() => HeliosTheme.get()), 'amoled');
  assert.equal(await page.evaluate(() => HeliosTheme.getDensity()), 'compact');
  await page.evaluate(() => Helios.navigate('connectors', 'recommended'));
  await page.locator('#main-scroll .lrow').first().waitFor();
  const rowHeight = () => page.locator('#main-scroll .lrow').first().evaluate(n => n.getBoundingClientRect().height);
  const compactHeight = await rowHeight();
  await page.evaluate(() => HeliosTheme.setDensity('spacious'));
  assert(await rowHeight() > compactHeight, 'density changes list spacing');
  await page.evaluate(() => { HeliosTheme.set('helios'); HeliosTheme.setDensity('comfortable'); });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#tb-side[aria-label="Hide sidebar"]').waitFor();   // the phone's label stays until the wider layout applies
  await page.locator('#main-scroll').focus();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main-scroll');
  const sidebarLabel = await page.locator('#tb-side').getAttribute('aria-label');
  await page.keyboard.press('Meta+b');
  assert.notEqual(await page.locator('#tb-side').getAttribute('aria-label'), sidebarLabel, 'sidebar shortcut works from the scroll region');
  await page.keyboard.press('Meta+b');
  assert.equal(await page.locator('#tb-side').getAttribute('aria-label'), sidebarLabel);
  assert.equal(await page.evaluate(() => {
    const button = document.createElement('button');
    button.dataset.fx = 'busy'; document.body.append(button);
    const animation = getComputedStyle(button, '::after').animationName;
    button.remove(); return animation;
  }), 'none', 'busy feedback respects reduced motion');
  const issues = [];
  async function scan(name) {
    // A ui-sdk component loads the first time a page uses it; until then its label isn't tied to its field.
    await page.waitForFunction(() => !document.querySelector(':not(:defined)'));
    await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok()))));
    const result = await page.evaluate(async () => {
      const main = document.querySelector('.settings-dlg[open] .set-main') || document.getElementById('main-scroll');
      const report = await axe.run({ runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice'] } });
      return {
        overflow: main.scrollWidth - main.clientWidth,
        violations: report.violations.flatMap(v => v.nodes.map(n => [v.id, ...n.target, n.failureSummary]))
      };
    });
    if (result.overflow > 1 || result.violations.length) {
      issues.push({ name, ...result });
      console.error(name, result.overflow, result.violations.map(v => v[0]));
    }
    if (shots) await page.screenshot({ path: join(shots, name + '.png'), animations: 'disabled' });
  }
  // With reduced motion every colour change still takes one frame, so wait for those too.
  const settled = () => page.waitForFunction(() => !document.documentElement.classList.contains('theme-fade') && !document.getAnimations().some(a => a instanceof CSSTransition));
  // The connection label in the title bar has a colour for each state; here only one of them ever shows by itself.
  async function scanConnection(name) {
    const chip = page.locator('#tb-conn'), before = await chip.getAttribute('data-conn');
    for (const state of ['nominal', 'syncing', 'unreachable', 'offline']) {
      await chip.evaluate((n, s) => { n.dataset.conn = s; }, state);
      await settled();
      const bad = await page.evaluate(async () => (await axe.run('#tb-conn', { runOnly: ['color-contrast'] })).violations.flatMap(v => v.nodes.map(n => n.failureSummary)));
      if (bad.length) { issues.push({ name: name + '-' + state, bad }); console.error(name, state, bad.length); }
    }
    await chip.evaluate((n, s) => { n.dataset.conn = s; }, before);
    await settled();
  }
  const sizes = [[390,844],[1440,1000]];
  if (process.argv.includes('--all-sizes')) sizes.push([320,568],[430,932],[768,1024],[844,390],[1024,768],[1920,1080]);
  for (const [width,height] of sizes) {
    await page.setViewportSize({ width, height });
    if (width === 1440) await page.evaluate(() => Helios.panel.open());
    else await page.evaluate(() => Helios.panel.close());
    for (const route of routes) {
      const name = width + '-' + route.join('-').replace(/[^a-z0-9-]/gi, '_');
      if (width === 390 && route.join('/') === 'command/overview') await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await page.evaluate(([s,p]) => Helios.navigate(s,p), route);
      await page.waitForFunction(([s,p]) => !Helios.booting && Helios.current.section === s && Helios.current.page === p, route);
      await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok()))));
      // Capture the loaded view so an empty placeholder cannot pass an accessibility check.
      const ready = {
        'command/about':'[data-build-label] strong',
        'command/missions':'[data-ms-root] > *',
        'command/timeline':'[data-history-status]:not(:empty)',
        'agents/control':'[data-ac-counts] > *',
        'briefing/meetings':'[data-meet-body] form',
        'briefing/scenarios':'[data-plan-form] input'
      }[route.join('/')];
      if (ready) await page.locator(ready).first().waitFor({state:'visible'});
      if (route.join('/') === 'briefing/overnight') await page.locator('.night-form [data-schedule-task]:enabled').waitFor();
      if (route.join('/') === 'command/overview') {
        // The route can be ready before the responsive dial has settled after resize.
        const waitForDial = () => page.waitForFunction(() => {
          if (document.querySelector('.page-ghost') || !document.querySelector('.ov-stage')) return false;
          const rect = selector => document.querySelector(selector).getBoundingClientRect();
          const readouts = [...document.querySelectorAll('.ov-ro')].map(n => n.getBoundingClientRect());
          const dial = rect('.ov-stage'), status = rect('.ov-word');
          const ring = rect('.ov-rings .out');
          return Math.abs(ring.y + ring.height / 2 - dial.y - dial.height / 2) < 2 && readouts.length === 6 && readouts.every(r => r.top > status.bottom)
            && Math.abs(ring.x + ring.width / 2 - dial.x - dial.width / 2) < 2
            && Math.abs(rect('.ov-console').y + rect('.ov-console').height / 2 - dial.y - dial.height / 2 - 18) < 2;
        }, undefined, { timeout: 5000 });
        await waitForDial();
        if (width === 390) {
          assert.match(await page.locator('.ov-hint').innerText(), /Tap to talk/);
          await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
        }
        if (width === 1440) {   // the orb is sized from the window: a taller one grows it, and it never reaches the displays beside it
          const ring = () => page.evaluate(() => { const o = document.querySelector('.ov-rings .out').getBoundingClientRect(), l = document.querySelector('.ov-left').getBoundingClientRect(), r = document.querySelector('.ov-right').getBoundingClientRect(); return { size: o.width, clear: Math.min(o.left - l.right, r.left - o.right) }; });
          const sizes = [];
          for (const [w, hh] of [[1280, 720], [1440, 1000], [2560, 1440]]) {
            await page.setViewportSize({ width: w, height: hh });
            await waitForDial();
            const r = await ring();
            assert(r.clear >= 12, `the ring clears the displays at ${w}x${hh}, ${r.clear}`);
            assert.equal(await page.locator('.ov-clock b').evaluate(n => getComputedStyle(n).fontSize), '32px');
            sizes.push(r.size);
          }
          assert(sizes[0] < sizes[1] && sizes[1] < sizes[2], 'the orb grows with the window: ' + sizes);
          await page.setViewportSize({ width, height: 1000 });
          await waitForDial();
        }
      }
      if (route.join('/') === 'settings/general') {
        const thumb = page.locator('.settings-dlg .set-pref-switch [data-slot="switch-thumb"]').first();
        await thumb.waitFor();
        assert(await thumb.evaluate(n => {
          const track = n.closest('ui-switch').getBoundingClientRect(), knob = n.getBoundingClientRect();
          return knob.left >= track.left && knob.right <= track.right;
        }), 'preference switch thumb stays inside its track');
      }
      if (route.join('/') === 'settings/models' && width === 390) {
        const toggle = page.locator('.settings-dlg .set-pref-switch').first();
        await toggle.waitFor();
        assert(await toggle.evaluate(n => n.offsetWidth >= 44 && n.offsetHeight >= 26 &&
          n.getBoundingClientRect().top < n.closest('.lrow').querySelector('.lrow-main').getBoundingClientRect().bottom),
          'phone switches are large and beside their labels');
      }
      // Daniel's call, Dec 16: displays, lists, charts and readouts are type on the page, never a box.
      const boxed = await page.evaluate(() => [...document.querySelectorAll('#main-scroll :is(.mfd,.lgroup-body,.stat-card,.pillar-plot),.settings-dlg[open] .lgroup-body')].filter(n => {
        const c = getComputedStyle(n);
        return !/, 0\)$/.test(c.backgroundColor) || ['Top', 'Right', 'Bottom', 'Left'].some(s => parseFloat(c[`border${s}Width`]) > 0);
      }).map(n => n.className));
      assert.deepEqual(boxed, [], name + ' draws a box');
      // Mock data is retired: an empty vault shows no prototype name and no Sample badge.
      const stale = await page.evaluate(names => { const main = document.getElementById('main-scroll'); return [...names.filter(n => main.textContent.includes(n)), ...(main.querySelector('.page-sample') ? ['[Sample badge]'] : [])]; }, PROTOTYPE_NAMES);
      assert.deepEqual(stale, [], name + ' still shows prototype content');
      await scan(name);
      if (route.join('/') === 'connectors/recommended') {
        for (const theme of ['helios', 'luna', 'amoled', 'apollo']) {
          await page.evaluate(id => HeliosTheme.set(id), theme);
          await settled();
          if (width === 1440) await scanConnection(name + '-' + theme);
          if (theme !== 'helios') await scan(name + '-' + theme);
          const row = page.locator('.sec-connectors .lgroup-body .lrow').first();
          const shot = await row.screenshot({ animations: 'disabled' });
          if ([390,1440].includes(width) && theme !== 'amoled') await compare(page, width + '-' + theme, shot);
        }
        await page.evaluate(() => HeliosTheme.set('helios'));
      }
    }
    console.log('Scanned ' + routes.length + ' live pages at ' + width + 'px');
  }
  if (shots) await writeFile(join(shots, 'issues.json'), JSON.stringify(issues, null, 2));
  assert.equal(await page.locator('.tb-sample').count(), 0, 'no Sample data chip in live mode');
  assert.deepEqual(errors, []);
  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.equal(issues.length, 0, JSON.stringify(issues.slice(0, 4), null, 2));
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true, maxRetries: 5 });
}

// A static recommendation row includes the icon, title, description, privacy label and action.
// Downsample in Chromium to tolerate differences in font antialiasing between machines.
async function compare(page, name, actual) {
  // Macs draw text a little differently, so each other system has references of its own.
  const directory = join(app, 'tests/fixtures/visual', process.platform === 'darwin' ? '' : process.platform), path = join(directory, name + '.png');
  if (process.argv.includes('--update-snapshots')) {
    await mkdir(directory, { recursive: true });
    await writeFile(path, actual);
    return;
  }
  const reference = await readFile(path);
  const difference = await page.evaluate(async images => {
    async function sample(data) {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(img.width / 4);
      canvas.height = Math.ceil(img.height / 4);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return { w: img.width, h: img.height, pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
    }
    const [a,b] = await Promise.all(images.map(sample));
    if (a.w !== b.w || a.h !== b.h) return 'size changed from ' + a.w + '×' + a.h + ' to ' + b.w + '×' + b.h;
    const changed = a.pixels.reduce((n, v, i) => n + (Math.abs(v - b.pixels[i]) > 16), 0);
    return changed / (a.w / 4 * (a.h / 4) * 3);
  }, [reference, actual].map(b => b.toString('base64')));
  assert(difference < 0.025, name + ' visual regression, ' + difference + '. Inspect with HELIOS_SHOTS before updating.');
}
