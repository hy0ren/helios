#!/usr/bin/env node
/* Map's layout and drawing on its own canvas, with made-up notes and no brain.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/map-graph.mjs */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadChromium, launchChrome } from './lib.mjs';
import { mockApp } from './fixtures/section-assets.mjs';

const app = resolve(import.meta.dirname, '..'), work = await mkdtemp(join(tmpdir(), 'helios-map-graph-'));
let browser, server;
async function open(options) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, ...options }), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.goto(`http://127.0.0.1:${server.address().port}/helios.html?mock=1`); await page.locator('#tb-search').waitFor();
  assert.equal(await page.evaluate(() => typeof window.d3), 'undefined');
  await page.addScriptTag({ url: await page.evaluate(() => Helios.sectionScripts.map) });
  await page.evaluate(() => {
    window.chain = (n, kind = () => 'note') => ({ nodes: Array.from({ length: n }, (_, i) => ({ path: `n${String(i).padStart(4, '0')}.md`, title: `Note ${i}`, kind: kind(i) })), links: Array.from({ length: n - 1 }, (_, i) => [i, i + 1, 'linked']) });
    window.all = { projects: true, people: true, chats: true, unconnected: false, limit: 500, focus: null, selected: null };
    window.start = (view, positions = new Map(), selected = null) => {
      document.querySelector('#test-map')?.remove();
      const canvas = document.createElement('canvas'); canvas.id = 'test-map'; canvas.style.cssText = 'position:fixed;inset:0;width:800px;height:600px;z-index:9999;touch-action:pan-y;font-family:var(--ui)'; document.body.append(canvas);
      window.picked = []; window.positions = positions; window.graph = Helios.mapGraph.mount(canvas, { positions, onSelect: n => picked.push(n) });
      graph.show(view, Helios.mapGraph.pick(view, all), selected);
    };
    /* where a note is drawn, from the saved view */
    window.where = path => { const [x, y] = positions.get(path), v = positions.view; return [400 + (x - v.x) * v.k, 300 + (y - v.y) * v.k]; };
    window.settled = () => graph.stats().settled;
  });
  return { page, errors, context };
}
try {
  const html = join(work, 'helios.html'), built = spawnSync('python3', [join(app, 'assemble.py'), '--out', html], { encoding: 'utf8' }); assert.equal(built.status, 0, built.stderr);
  server = await mockApp(html); browser = await launchChrome(await loadChromium());
  const { page, errors } = await open();
  assert.equal(await page.evaluate(() => typeof d3.forceSimulation), 'function');

  // What to show.
  const picks = await page.evaluate(() => {
    const { pick, neighbours } = Helios.mapGraph, out = {};
    const big = chain(800); for (let i = 300; i < 799; i++) big.links.push([i, i + 1, 'cited'], [0, i, 'mentions']);
    const top = pick(big, { ...all, limit: 500 });
    out.top = [top.nodes.length, top.nodes[0], top.connected, new Set(top.nodes).size, top.nodes.filter(n => n >= 300).length];
    const ties = { ...chain(6), links: [[0, 1, 'linked'], [2, 3, 'linked'], [4, 5, 'linked']] };
    out.ties = pick(ties, { ...all, limit: 3 }).nodes;
    const loose = chain(4); loose.links = [[0, 1, 'linked']];
    out.loose = [pick(loose, all).nodes, pick(loose, { ...all, unconnected: true }).nodes, pick(loose, { ...all, selected: 3 }).nodes];
    out.focus = pick(chain(5), { ...all, focus: 0 }).nodes;
    const people = chain(4, i => i === 1 || i === 2 ? 'person' : 'note');
    out.off = pick(people, { ...all, people: false, unconnected: true });
    out.kept = [pick(people, { ...all, people: false, unconnected: true, selected: 1 }), pick(people, { ...all, people: false, focus: 2 })].map(p => [p.nodes.slice().sort(), p.links.length]);
    out.one = pick({ ...chain(2), links: [[0, 1, 'mentions'], [1, 0, 'cited'], [0, 1, 'linked']] }, all).links;
    out.near = [...neighbours(chain(3)).get(1)];
    return out;
  });
  assert.deepEqual(picks.top, [500, 0, 800, 500, 499]);
  assert.deepEqual(picks.ties, [0, 1, 2]);
  assert.deepEqual(picks.loose, [[0, 1], [0, 1, 2, 3], [0, 1, 3]]);
  assert.deepEqual(picks.focus, [0, 1, 2]);
  assert.deepEqual([picks.off.nodes, picks.off.links], [[0, 3], []]);
  assert.deepEqual(picks.kept, [[[0, 1, 3], 1], [[2, 3], 1]]);
  assert.deepEqual(picks.one, [[0, 1, 'linked']]); assert.deepEqual(picks.near, [0, 2]);

  // The same notes land in the same places, and nothing runs once they have.
  const layout = async () => { await page.evaluate(() => start(chain(60))); await page.waitForFunction(() => settled()); return page.evaluate(() => JSON.stringify([...positions])); };
  assert.equal(await layout(), await layout());
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(100);   // the map draws once more when its font arrives
  const draws = await page.evaluate(() => graph.stats().draws); await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => graph.stats().draws), draws); assert.ok(draws > 2);
  const spots = () => page.evaluate(() => [...positions]);
  const before = await spots();
  await page.evaluate(() => { const view = chain(60); graph.show(view, Helios.mapGraph.pick(view, all), 4); }); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => settled()), true); assert.deepEqual(await spots(), before);
  await page.evaluate(() => { const view = chain(60); view.nodes.push({ path: 'new.md', title: 'New', kind: 'note' }); view.links.push([30, 60, 'linked']); graph.show(view, Helios.mapGraph.pick(view, all), 4); });
  await page.waitForFunction(() => settled() && positions.has('new.md'));
  const after = new Map(await spots()), furthest = Math.max(...before.map(([path, [x, y]]) => Math.hypot(after.get(path)[0] - x, after.get(path)[1] - y)));
  assert.ok(furthest < 3, 'one new note moved the others ' + furthest.toFixed(1));
  // Coming back to a settled map only draws it.
  assert.equal(await page.evaluate(() => { const kept = positions, view = chain(60); view.nodes.push({ path: 'new.md', title: 'New', kind: 'note' }); view.links.push([30, 60, 'linked']); graph.destroy(); start(view, kept); return settled(); }), true);

  // Mouse: click selects, drag pans, the wheel and buttons zoom.
  const view = () => page.evaluate(() => ({ ...positions.view }));
  const spot = path => page.evaluate(p => where(p), path);
  await page.waitForTimeout(100); await page.mouse.click(...await spot('n0010.md')); assert.deepEqual(await page.evaluate(() => picked), [10]);
  await page.mouse.click(790, 10); assert.equal(await page.evaluate(() => picked.length), 1);
  let was = await view(); await page.mouse.move(...await spot('n0010.md')); await page.mouse.down(); await page.mouse.move(500, 420, { steps: 5 }); await page.mouse.up();
  let is = await view(); assert.ok(is.x !== was.x && is.y !== was.y && is.k === was.k); assert.equal(await page.evaluate(() => picked.length), 1);
  await page.mouse.move(400, 300); await page.mouse.wheel(0, -200); await page.waitForFunction(k => positions.view.k > k, is.k);
  await page.evaluate(() => graph.center(20)); assert.deepEqual((await spot('n0020.md')).map(Math.round), [400, 300]);
  await page.evaluate(() => graph.fit()); is = await view(); assert.equal(is.moved, false); assert.ok(Math.abs(is.k - was.k) < .001);

  // Leaving mid-layout stops it and picks up from there; a title is only ever drawn.
  const left = await page.evaluate(async () => { graph.destroy(); start(chain(400)); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); graph.destroy(); const { draws, settled } = graph.stats(); await new Promise(r => setTimeout(r, 200)); return [settled, graph.stats().draws - draws, positions.alpha]; });
  assert.deepEqual(left.slice(0, 2), [false, 0]); assert.ok(left[2] > .001 && left[2] < 1);
  await page.evaluate(() => { const v = chain(3); v.nodes[1].title = '<img src=x onerror="window.attacked=true">'; start(v, new Map(), 1); }); await page.waitForFunction(() => settled());
  assert.deepEqual(await page.evaluate(() => [window.attacked, document.querySelectorAll('#test-map *').length]), [undefined, 0]);
  await page.evaluate(() => { graph.show({ nodes: [], links: [] }, { nodes: [], links: [], connected: 0 }, null); }); await page.waitForFunction(() => settled());
  assert.deepEqual(errors, []);

  // Reduced motion: the same work, drawn once at the end.
  const calm = await open({ reducedMotion: 'reduce' });
  assert.equal(await calm.page.evaluate(async () => { await document.fonts.ready; start(chain(200)); while (!settled()) await new Promise(r => setTimeout(r)); return graph.stats().draws; }), 1);
  assert.deepEqual(calm.errors, []);

  // Touch: near enough selects, one finger sideways pans, two zoom.
  const phone = await open({ hasTouch: true }), cdp = await phone.context.newCDPSession(phone.page);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await phone.page.evaluate(() => start(chain(4))); await phone.page.waitForFunction(() => settled());
  const [x, y] = await phone.page.evaluate(() => where('n0000.md'));
  const out = await phone.page.evaluate(() => { const [a, b] = [where('n0000.md'), where('n0001.md')], d = Math.hypot(a[0] - b[0], a[1] - b[1]); return [(a[0] - b[0]) / d * 18, (a[1] - b[1]) / d * 18]; });
  await phone.page.touchscreen.tap(x + out[0], y + out[1]); assert.deepEqual(await phone.page.evaluate(() => picked), [0]);
  const flat = await phone.page.evaluate(() => positions.view.x);
  await touch('touchStart', [300, 300]); for (const step of [340, 380, 420]) await touch('touchMove', [step, 300]); await touch('touchEnd');
  assert.notEqual(await phone.page.evaluate(() => positions.view.x), flat);
  const k = await phone.page.evaluate(() => positions.view.k);
  await touch('touchStart', [350, 300], [450, 300]); for (const wide of [20, 50, 90]) await touch('touchMove', [350 - wide, 300], [450 + wide, 300]); await touch('touchEnd');
  assert.ok(await phone.page.evaluate(() => positions.view.k) > k * 1.5); assert.deepEqual(await phone.page.evaluate(() => picked), [0]);
  assert.deepEqual(phone.errors, []);
  console.log('PASS map-graph: picking, a layout that settles and stays put, pointer and touch, reduced motion');
} finally { await browser?.close(); server?.close(); await rm(work, { recursive: true, force: true }); }
