#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
for (const candidate of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(name => {
  try { return require.resolve(name); } catch { return null; }
}), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(resolve(candidate)).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
const work = await mkdtemp(join(tmpdir(), 'helios-button-motion-'));
const html = join(work, 'index.html');
const app = pathToFileURL(html);
app.hash = '/command/overview?mock=1';
const companion = new URL('../../desktop/companion/index.html', import.meta.url);
const feedback = (page, selector, property, value) => page.waitForFunction(
  ({ selector, property, value }) => getComputedStyle(document.querySelector(selector))[property] === value,
  { selector, property, value }
);

let browser;
try {
  execFileSync('python3', [fileURLToPath(new URL('../assemble.py', import.meta.url)), '--out', html]);
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(3000);
  await page.route(/^https:\/\/fonts\./, route => route.abort());
  await page.goto(app.href);

  // Include controls inserted after startup, as happens in menus and section views.
  await page.locator('body').evaluate(body => {
    const fixture = document.createElement('div');
    fixture.style = 'position:fixed;top:50px;left:100px;z-index:9999;background:#111;padding:12px';
    fixture.innerHTML = '<button class="btn btn-primary" id="motion-button">Confirm</button> ' +
      '<a class="btn on-hover" id="motion-link" href="#test">Open</a> ' +
      '<span class="token" role="button" id="motion-role" tabindex="0">Details</span> ' +
      '<button class="btn" id="motion-disabled" disabled>Disabled</button> ' +
      '<button class="btn" id="motion-aria-disabled" aria-disabled="true">Unavailable</button>';
    body.append(fixture);
    fixture.querySelector('button').addEventListener('click', () => { fixture.dataset.clicked = 'true'; });
  });

  for (const selector of ['#tb-search', '#motion-button', '#motion-link', '#motion-role']) {
    await page.locator(selector).hover();
    await feedback(page, selector, 'filter', 'brightness(1.12)');
    assert.ok(await page.locator(selector).evaluate(el => getComputedStyle(el).transitionProperty.includes('filter')));
    await page.mouse.move(0, 0);
    await feedback(page, selector, 'filter', 'none');
  }

  const button = page.locator('#motion-button');
  await button.hover();
  await page.mouse.down();
  await feedback(page, '#motion-button', 'scale', '0.97');
  await page.mouse.up();
  assert.equal(await button.evaluate(el => el.parentElement.dataset.clicked), 'true');
  await feedback(page, '#motion-button', 'scale', 'none');

  await button.focus();
  await page.keyboard.down('Space');
  await feedback(page, '#motion-button', 'scale', '0.97');
  await page.keyboard.up('Space');
  await feedback(page, '#motion-button', 'scale', 'none');

  for (const selector of ['#motion-disabled', '#motion-aria-disabled']) {
    await page.locator(selector).hover({ force: true });
    await page.mouse.down();
    assert.deepEqual(await page.locator(selector).evaluate(el => {
      const style = getComputedStyle(el);
      return [style.filter, style.scale, style.transform];
    }), ['none', 'none', 'none']);
    await page.mouse.up();
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await button.hover();
  await page.mouse.down();
  assert.deepEqual(await button.evaluate(el => {
    const style = getComputedStyle(el);
    return [style.scale, style.transform];
  }), ['none', 'none']);
  await page.mouse.up();
  await button.evaluate(el => el.parentElement.remove());

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => {
    window.viewAnimations = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      if (this.matches('#hp-thread')) window.viewAnimations.push({ view: this.id, from: frames[0], duration: options.duration });
      else if (this.matches('.page-ghost')) window.viewAnimations.push({ view: 'ghost', to: frames[1], duration: options.duration });
      else if (this.closest('#main-scroll > .page')) window.viewAnimations.push({ view: this.matches('path,polyline') ? 'line' : this.matches('.meter>i,.prog>i,.br-bar>i,.segbar') ? 'bar' : 'tile',
        from: frames[0], delay: options.delay, duration: options.duration });
      return animate.call(this, frames, options);
    };
  });
  const viewAnimations = () => page.evaluate(() => window.viewAnimations.splice(0));
  await page.evaluate(() => Helios.navigate('briefing', 'today'));
  await page.waitForFunction(() => Helios.current.section === 'briefing' && Helios.current.page === 'today');
  await viewAnimations();
  // Keep the entrance clock independent of runner latency and Playwright round trips.
  await page.evaluate(() => {
    const start = performance.now();
    performance.now = () => start;
  });
  await page.locator('#tree a[data-page="jobs"]').click();
  await page.locator('#main-scroll > .view-jobs').waitFor();
  const navigation = await viewAnimations();
  const ghost = navigation.find(a => a.view === 'ghost'), arriving = navigation.filter(a => a.view === 'tile');
  assert.ok(ghost && ghost.duration <= 160 && ghost.to.opacity === 0 && !ghost.to.filter, 'the old page fades without a blur pass');
  assert.ok(arriving.length >= 2, 'the new page arrives display by display');
  assert.ok(arriving.every(a => a.duration <= 320 && a.delay <= 120 && !a.from.filter && Math.abs(parseFloat(a.from.translate.split(' ')[1])) <= 8), 'the entrance stays short');
  await page.waitForFunction(() => !document.querySelector('.page-ghost'));
  await viewAnimations();
  await page.evaluate(() => {
    const midway = performance.now() + 180;
    performance.now = () => midway;
    try { Helios.rerender(); } finally { delete performance.now; }
  });
  const carried = (await viewAnimations()).filter(a => a.view === 'tile');
  assert.ok(carried.length && carried.some(a => a.delay < 0), 'data landing mid-entrance carries the entrance on instead of snapping');
  await page.waitForTimeout(950);
  await page.evaluate(() => {
    Helios.rerender();
    Helios.navigate('command', 'jobs');
    location.hash = '#/command/jobs?motion-test=1';
  });
  await page.waitForFunction(() => Helios.query['motion-test'] === '1');
  assert.deepEqual(await viewAnimations(), [], 'same-page updates do not replay navigation');
  const ink = page.locator('#rail-secs .rail-ink');
  await page.locator('#rail-secs [data-sec="pillars"]').click();
  await page.waitForFunction(() => Helios.current.section === 'pillars');
  const down = (await viewAnimations()).filter(a => a.view === 'tile');
  assert.ok(down.length && parseFloat(String(down[0].from.translate).split(' ')[1]) > 0, 'moving down the rail, the new page rises from below');
  assert.equal(await ink.evaluate(el => el.style.translate), await page.locator('#rail-secs [data-sec="pillars"]').evaluate(b => `${b.offsetLeft}px ${b.offsetTop}px`), 'the rail selection slides to the section picked');
  // Dashboards: columns grow, readouts run up to their value, and fresh data runs a readout from its old value.
  await page.evaluate(() => Helios.navigate('briefing', 'week'));
  await page.waitForFunction(() => Helios.current.page === 'week');
  const miles = page.locator('#main-scroll .stat-value').first(), value = async () => parseInt(await miles.textContent());
  const early = await value();
  assert.ok((await viewAnimations()).some(a => a.view === 'bar' && a.from.scale === '1 0'), 'chart columns grow up from their baseline');
  await page.waitForTimeout(1300);
  assert.ok(early < await value(), 'a readout runs up to its value as its display lands');
  assert.equal(await value(), 42, 'and ends on the real value');
  await miles.evaluate(el => { el.firstChild.nodeValue = '30 '; });
  await page.evaluate(() => Helios.rerender());
  await page.waitForTimeout(120);
  const running = await value();
  assert.ok(running >= 30 && running < 42, 'fresh data runs a readout from its old value');
  // A view that fills in after it mounts still lands with the entrance, and its sparklines draw in.
  await viewAnimations();
  await page.evaluate(() => Helios.navigate('briefing', 'domestic'));
  await page.locator('#main-scroll .spark-line').first().waitFor();
  await page.waitForTimeout(100);
  const markets = await viewAnimations();
  assert.ok(markets.filter(a => a.view === 'tile').length >= 3, 'blocks added after mount land too');
  assert.ok(markets.some(a => a.view === 'line'), 'chart lines draw in');

  const tabs = page.locator('#hp-tabs-list');
  const selected = tabs.locator('[role="tab"][aria-selected="true"]');
  const firstTab = await selected.getAttribute('id');
  await page.locator('#hp-input').fill('A draft in the original tab');
  await selected.press('ArrowRight');
  assert.notEqual(await selected.getAttribute('id'), firstTab);
  const [nextTab] = await viewAnimations();
  await selected.press('ArrowLeft');
  assert.equal(await selected.getAttribute('id'), firstTab);
  assert.equal(await page.locator('#hp-input').inputValue(), 'A draft in the original tab');
  const [previousTab] = await viewAnimations();
  assert.deepEqual([nextTab.view, previousTab.view], ['hp-thread', 'hp-thread']);
  assert.ok(nextTab.duration <= 200 && previousTab.duration <= 200);
  assert.ok(parseFloat(nextTab.from.translate) > 0 && parseFloat(previousTab.from.translate) < 0, 'tab motion follows the tab order');

  // Settings reuses the same native dialog. A completed exit must not keep it transparent.
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => Helios.navigate('settings', 'general'));
    const settings = page.locator('dialog.settings-dlg[open]');
    await settings.waitFor();
    assert.equal(await settings.evaluate(d => getComputedStyle(d).opacity), '1', 'Settings remains visible when reopened');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog.settings-dlg[open]') && Helios.current.section !== 'settings');
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await selected.press('ArrowRight');
  await page.evaluate(() => Helios.navigate('command', 'overview'));
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'overview');
  await viewAnimations();
  await page.locator('#tree a[data-page="overview"]').click();
  await page.locator('#main-scroll > .view-overview').waitFor();
  assert.deepEqual(await viewAnimations(), [], 'reduced motion switches views immediately');

  const sidebarDivider = page.getByRole('separator',{name:'Resize sidebar',exact:true});
  const sidebarWidth = () => page.locator('#side').evaluate(el=>el.offsetWidth);
  const dividerCoversMain = () => page.locator('#main-sheet').evaluate(el => {
    const { left, top } = el.getBoundingClientRect();
    return document.elementFromPoint(left + 1, top + 50)?.id === 'sidebar-divider';
  });
  const startResize = async () => {
    const box = await sidebarDivider.boundingBox();
    assert.ok(box?.width);
    const x=box.x+box.width/2, y=box.y+50;
    await page.mouse.move(x,y);
    await page.mouse.down();
    return {x,y};
  };
  const initialWidth=await sidebarWidth();
  assert.equal(await dividerCoversMain(),false,'the divider leaves the main pane edge clickable');
  let from=await startResize();
  await page.mouse.move(from.x+64,from.y,{steps:5});
  assert.equal(await sidebarWidth(),initialWidth+64,'the sidebar follows the divider during a drag');
  await page.mouse.up();
  assert.equal(await page.evaluate(()=>localStorage.getItem('helios.sidebarWidth')),String(initialWidth+64));
  await page.reload();
  await page.waitForFunction(width=>document.getElementById('side').offsetWidth===width,initialWidth+64);
  from=await startResize();
  await page.mouse.move(from.x+48,from.y);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForFunction(width=>document.getElementById('side').offsetWidth===width,initialWidth+64);
  from=await startResize();
  await page.mouse.move(from.x-160,from.y,{steps:5});
  await page.mouse.up();
  await page.waitForFunction(()=>document.getElementById('side').offsetWidth===0);
  assert.equal(await page.locator('#tb-side').getAttribute('aria-label'),'Show sidebar');
  await page.reload();
  await page.waitForFunction(()=>document.getElementById('side').offsetWidth===0);
  assert.equal(await dividerCoversMain(),false,'the collapsed divider leaves the main pane edge clickable');
  from=await startResize();
  await page.mouse.move(from.x+192,from.y,{steps:5});
  await page.mouse.up();
  await page.waitForFunction(()=>document.getElementById('side').offsetWidth===192);
  await sidebarDivider.press('ArrowRight');
  await page.waitForFunction(()=>document.getElementById('side').offsetWidth===208);
  await sidebarDivider.press('Home');
  await page.waitForFunction(()=>document.getElementById('side').offsetWidth===0);
  await sidebarDivider.press('Enter');
  await page.waitForFunction(()=>document.getElementById('side').offsetWidth===208);

  const phone = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  phone.setDefaultTimeout(5000);
  await phone.route(/^https:\/\/fonts\./, route => route.abort());
  await phone.goto(app.href);
  assert.equal(await phone.locator('#sidebar-divider').isVisible(),false);
  assert.equal(await phone.evaluate(() => matchMedia('(hover:hover)').matches), false);
  const search = phone.locator('#tb-search');
  await search.tap();
  await phone.locator('#global-search-input').waitFor({ state: 'visible' });
  await phone.locator('.search-close').tap();
  const alerts = phone.locator('.ph-tab[data-tab="inbox"]');
  await alerts.tap();
  await phone.locator('#main-scroll > .view-inbox').waitFor();
  assert.equal(await alerts.getAttribute('aria-current'), 'page');

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(companion.href);
  const launcher = page.locator('#launcher');
  await launcher.hover();
  await feedback(page, '#launcher', 'filter', 'brightness(1.12)');
  await page.mouse.down();
  await feedback(page, '#launcher', 'scale', '0.97');
  await page.mouse.up();
  await feedback(page, '#launcher', 'scale', '1.04');
  console.log('PASS motion: buttons, page navigation, chat tabs, reduced motion, touch, and companion');
} finally {
  await browser?.close();
  await rm(work, { recursive: true, force: true });
}
