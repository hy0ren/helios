#!/usr/bin/env node
// Scrolling the terminal back keeps its place when new output lands before the browser reports the scroll.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchChrome, loadChromium } from './lib.mjs';

const file = name => readFile(new URL('../../desktop/terminal/' + name, import.meta.url), 'utf8');
const browser = await launchChrome(await loadChromium());
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 500 } });
  await page.setContent((await file('index.html')).replace(/<script.*?<\/script>|<link[^>]*>|<meta[^>]*http-equiv[^>]*>/g, ''));
  await page.addStyleTag({ content: await file('style.css') });
  await page.addScriptTag({ content: await file('pane.js') });
  await page.evaluate(() => {
    const plain = { fg: -1, bg: -1 }, get = name => document.querySelector(`[data-terminal="${name}"]`);
    let content = get('screen');
    while (!content.contains(get('pane-title')) || !content.contains(get('cell-size'))) content = content.parentElement;
    for (let el = content; el; el = el.parentElement) el.hidden = false;
    let next = 240;
    const control = async (action, value) => action === 'history'
      ? { ok: true, page: { first: value.from, rows: Array.from({ length: Math.min(value.count, next - value.from) }, (_, i) => [[`history-${value.from + i}`, plain]]) } }
      : { ok: true };
    const pane = window.createTerminalPane(content, new Map(), () => {}, () => {}, { control });
    window.output = (lines = 0) => {
      next += lines;
      pane.render({ tab: 't', handle: 'h', generation: 1, name: 'Shell', status: 'Shell running', text: '', focused: true, readOnly: false,
        screen: { lines: [[['live', plain]]], history: { first: 0, next }, cursor: null, alternate: false, mouseMode: 0 } });
    };
    window.row = () => Math.round(get('screen').scrollTop / get('cell-size').getBoundingClientRect().height);
    window.scrollToRow = row => { get('screen').scrollTop = row * get('cell-size').getBoundingClientRect().height; };
    window.output();
  });
  const shows = text => page.waitForFunction(text => document.querySelector('[data-terminal="history-rows"]').textContent.includes(text), text);
  await page.waitForFunction(() => row() === 240);

  await page.evaluate(() => scrollToRow(0));
  await shows('history-10');
  await page.evaluate(() => { scrollToRow(100); output(1); });
  assert.equal(await page.evaluate(() => row()), 100, 'new output keeps a scroll that was just made');
  await shows('history-104');

  await page.locator('[data-terminal="live-output"]').click();
  await page.evaluate(() => output(5));
  assert.equal(await page.evaluate(() => row()), 246, 'the live view follows new output');
  await page.evaluate(() => {
    const screen = document.querySelector('[data-terminal="screen"]');
    screen.style.flex = 'none'; screen.style.height = screen.clientHeight + 90 + 'px';
    output(1);
  });
  assert.equal(await page.evaluate(() => row()), 247, 'and still follows it while the panel grows');
  assert.equal(await page.locator('[data-terminal="live-output"]').isHidden(), true);
  console.log('terminal-scroll: PASS');
} finally { await browser.close(); }
