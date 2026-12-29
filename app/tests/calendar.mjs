#!/usr/bin/env node
/**
 * Real-browser checks for Briefings > Calendar: add -> syncing -> synced, delete -> undo, approve a proposal,
 * and no horizontal page overflow at phone width.
 * Run: node .superpowers/brainstorm/33920-1792503359/build/tests/calendar.mjs   (needs Playwright, like agent-city.mjs)
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChrome } from './lib.mjs';

const build = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let chromium;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }),
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(resolve(c)).href)); if (chromium) break; } catch { /* next */ }
}
assert(chromium, 'Playwright is unavailable');

const html = join(await mkdtemp(join(tmpdir(), 'helios-cal-')), 'helios.html');
const asm = spawnSync('python3', [join(build, 'assemble.py'), '--out', html], { encoding: 'utf8' });
assert.equal(asm.status, 0, asm.stderr);
const browser = await launchChrome(chromium);
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(5000); page.setDefaultNavigationTimeout(30000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(pathToFileURL(html).href + '#/briefing/calendar');
  await page.locator('.view-calendar .cal-wk').waitFor();
  assert.equal(await page.locator('.t-row, [href="#/briefing/calendar"]').filter({ hasText: 'Calendar' }).count() > 0, true, 'Calendar is in the tree');
  const sync = page.locator('[data-cal-sync]');
  assert.match(await sync.textContent(), /Synced with Google Calendar/);
  assert.equal(await page.locator('.view-calendar [data-ev][data-ai-kind="event"]').count(), await page.locator('.view-calendar [data-ev]').count(), 'every event has data-ai-kind=event');

  // add: dialog -> appears with a syncing mark -> settles to synced
  await page.locator('[data-c="new"]').click();
  const dlg = page.locator('dialog.cal-dlg[open]');
  await dlg.locator('[name="title"]').fill('Coffee with Marcus');
  await dlg.locator('[name="date"]').fill('2026-10-22');
  await dlg.locator('[name="s"]').fill('16:00');
  await dlg.locator('[name="e"]').fill('16:30');
  await dlg.locator('[data-pick="cal"][data-value="social"]').click();
  await dlg.locator('button[type="submit"]').click();
  const added = page.locator('.cal-col[data-slot="2026-10-22"] .cal-ev', { hasText: 'Coffee with Marcus' });
  await added.waitFor();
  assert.match(await sync.textContent(), /Syncing/, 'readout flips to Syncing');
  assert.equal(await added.evaluate(n => n.classList.contains('syncing')), true, 'new event shows the syncing mark');
  await page.waitForFunction(() => /Synced/.test(document.querySelector('[data-cal-sync]').textContent), null, { timeout: 2500 });
  assert.equal(await added.evaluate(n => n.classList.contains('syncing')), false, 'syncing mark clears');

  // delete -> undo restores
  await added.click();
  await page.locator('.cal-pop [data-p="delete"]').click();
  assert.equal(await added.count(), 0, 'deleted');
  await page.locator('.toast', { hasText: 'Deleted Coffee with Marcus' }).getByRole('button', { name: 'Undo' }).click();
  await added.waitFor();

  // an event can end at midnight, and still be edited afterwards
  await page.locator('[data-c="new"]').click();
  await dlg.locator('[name="title"]').fill('Late show');
  await dlg.locator('[name="date"]').fill('2026-10-23');
  await dlg.locator('[name="s"]').fill('22:00');
  await dlg.locator('[name="e"]').fill('00:00');
  await dlg.locator('button[type="submit"]').click();
  const late = page.locator('.cal-col[data-slot="2026-10-23"] .cal-ev', { hasText: 'Late show' });
  await late.waitFor();
  await late.click();
  await page.locator('.cal-pop [data-p="edit"]').click();
  assert.equal(await dlg.locator('[name="e"]').inputValue(), '00:00');
  await dlg.locator('[name="title"]').fill('Late show, moved');
  await dlg.locator('button[type="submit"]').click();
  await page.locator('.cal-ev', { hasText: 'Late show, moved' }).waitFor();
  assert.equal(await page.evaluate(() => Helios.data.list('events').find(e => e.title === 'Late show, moved').e), 1440);

  // approve a proposal -> becomes a normal event
  const prop = page.locator('.cal-ev.prop', { hasText: 'Long run, 19 mi' });
  assert.equal(await prop.count(), 1, 'proposal shows dashed in the grid');
  await page.locator('.cal-prop [data-c="approve"]').first().click();
  const lr = page.locator('.cal-col[data-slot="2026-10-24"] .cal-ev', { hasText: 'Long run, 19 mi' });
  await lr.waitFor();
  assert.equal(await lr.evaluate(n => n.classList.contains('prop')), false, 'approved event is a normal event');
  assert.equal(await page.locator('.cal-prop').count(), 1, 'one proposal left');

  // month view and phone width: no horizontal page overflow, month collapses to the agenda
  await page.locator('[data-c="view"][data-view="month"]').click();
  await page.locator('.cal-mo').waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.cal-agenda').isVisible(), true, 'agenda shows at narrow width');
  const over = await page.evaluate(() => { const m = document.querySelector('#main-scroll'); return m.scrollWidth - m.clientWidth; });
  assert.ok(over <= 1, `no horizontal overflow in the canvas (${over}px)`);

  // Live writes can overlap. Finishing one must leave the other visible as syncing.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => /Synced/.test(document.querySelector('[data-cal-sync]').textContent));
  await page.evaluate(() => {
    Helios.live = true;
    window.calendarWrites = {};
    Helios.call = (method, path, data) => new Promise((resolve, reject) => { window.calendarWrites[data.title] = { resolve, reject }; });
  });
  for (const title of ['First live save', 'Second live save']) {
    await page.locator('[data-c="new"]').click();
    await dlg.locator('[name="title"]').fill(title);
    await dlg.locator('button[type="submit"]').click();
    await dlg.waitFor({ state: 'detached' });
  }
  assert.match(await sync.textContent(), /Syncing/);
  await page.evaluate(() => window.calendarWrites['First live save'].resolve());
  await page.getByText('Added First live save to Google Calendar.', { exact: true }).waitFor();
  assert.match(await sync.textContent(), /Syncing/);
  await page.evaluate(() => window.calendarWrites['Second live save'].reject(new Error('Calendar unavailable')));
  await page.getByText('Changes couldn’t sync with Google Calendar.', { exact: true }).waitFor();

  assert.deepEqual(errors, []);
  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  // a repeating event shows on the days the brain worked out; sample events still step by day or week
  assert.deepEqual(await page.evaluate(() => Helios.eventsBetween([
    { id: 'a', date: '2026-11-02', repeat: 'weekly', on: ['2026-11-02', '2026-11-04', '2026-11-09'] }, { id: 'b', date: '2026-11-01', repeat: 'weekly' }, { id: 'c', date: '2026-11-05', repeat: 'none' },
  ], '2026-11-04', '2026-11-08').map(e => [e.id, e.date])), [['a', '2026-11-04'], ['b', '2026-11-08'], ['c', '2026-11-05']]);
  console.log('calendar: all checks passed');
} finally { await browser.close(); }
