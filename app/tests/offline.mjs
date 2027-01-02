// Losing the connection: what Daniel sends waits in its box and goes out once, a message lost on the way comes back, and the app reconnects by itself.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { settled } from './lib.mjs';
import { fixture } from './support/fixture.mjs';

const chat = 'chat-11111111-1111-4111-8111-111111111111';
await fixture(async ({ page, context, vault, errors }) => {
  const shots = process.env.OFFLINE_SHOTS;
  await page.waitForFunction(() => !Helios.booting && Helios.data.list('chats').length);
  // The brain is real; only the model's answer is stood in for, and every send is counted.
  const sent = []; let drop = false;
  await page.route('**/api/chat', async r => {
    if (drop) return r.abort('internetdisconnected');
    sent.push(r.request().postDataJSON());
    await r.fulfill({ contentType: 'text/event-stream', body: `event: error\ndata: {"message":"Stand-in answer"}\n\n` });
  });
  const away = async () => { const t = Date.now(); await context.setOffline(true); await page.waitForFunction(() => Helios.conn.readOnly); return Date.now() - t; };
  const back = async () => { await context.setOffline(false); await page.waitForFunction(() => !Helios.conn.readOnly); };
  const bar = root => root.getByText('Sends when your Mac is back'), count = (n, text) => assert.equal(sent.filter(x => x.text === text).length, n, `${text}: ${JSON.stringify(sent.map(x => x.text))}`);

  // A chat window.
  await page.evaluate(id => { location.hash = '/chats/' + id; }, chat); const win = page.locator('.ws-win.focus'), box = win.locator('textarea').first(); await box.waitFor();
  assert.ok(await away() < 4000, 'a device that knows it has no network says so at once');
  await page.locator('#conn-banner').getByText(/Messages you send now go out when it’s back/).waitFor();
  await box.fill('Held words'); await box.press('Enter'); await bar(win).waitFor(); assert.equal(await box.inputValue(), 'Held words', 'it stays in the box'); count(0, 'Held words');
  await page.locator('#conn-banner').getByText(/1 message goes out when it’s back/).waitFor();
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') }); await settled(page);
  assert.deepEqual(await page.evaluate(() => axe.run('.hold-bar', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => v.id))), []);
  for (const width of [390, 1440]) { await page.setViewportSize({ width, height: 900 }); await settled(page); assert.ok(await win.locator('.hold-bar').evaluate(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth && (innerWidth > 639 || b.querySelector('button').getBoundingClientRect().height >= 44); }), 'fits at ' + width); if (shots) await page.screenshot({ path: `${shots}/offline-${width}.png` }); }
  await back(); await bar(win).waitFor({ state: 'detached' }); await win.getByText('Stand-in answer').waitFor(); count(1, 'Held words'); assert.equal(await box.inputValue(), '');

  // Let go of it, by button or by editing: then nothing goes out.
  await away(); await box.fill('Never mind'); await box.press('Enter'); await win.getByRole('button', { name: 'Don’t send' }).click(); await bar(win).waitFor({ state: 'detached' });
  assert.ok(await box.evaluate(n => n === document.activeElement)); await box.press('Enter'); await bar(win).waitFor(); await box.press('End'); await box.pressSequentially('!'); await bar(win).waitFor({ state: 'detached' });
  await back(); await page.waitForTimeout(500); assert.equal(await box.inputValue(), 'Never mind!'); count(0, 'Never mind'); count(0, 'Never mind!');

  // Going out while Daniel is on another page, once however often the line drops.
  await away(); await box.fill('From elsewhere'); await box.press('Enter'); await bar(win).waitFor(); await page.evaluate(() => Helios.navigate('command', 'overview')); await back(); await page.waitForTimeout(300); await away(); await back(); await page.waitForTimeout(300); count(1, 'From elsewhere');

  // Lost on the way: back in the box, not sent again by itself. Words for local models only come back that way.
  await page.evaluate(id => { location.hash = '/chats/' + id; }, chat); await box.waitFor();
  drop = true; await box.fill('Lost words'); await box.press('Enter'); await page.waitForFunction(() => document.querySelector('.ws-win.focus textarea').value === 'Lost words'); await page.getByText('Your message is back in the box').waitFor();
  assert.equal(await win.locator('.entry.me', { hasText: 'Lost words' }).count(), 0); drop = false; await page.waitForTimeout(400); count(0, 'Lost words');
  await box.press('Enter'); await win.getByText('Lost words').waitFor(); count(1, 'Lost words');
  await page.evaluate(() => Helios.workspace.windows().find(w => w.focused).pane.forceLocal()); drop = true; await box.fill('Private words'); await box.press('Enter');
  await page.waitForFunction(() => document.querySelector('.ws-win.focus textarea').value === 'Private words'); assert.equal(await page.evaluate(() => Helios.workspace.windows().find(w => w.focused).pane.level()), 'local'); drop = false; await box.fill('');

  // The side panel holds too; its message belongs to its tab.
  await page.evaluate(() => { Helios.navigate('command', 'overview'); Helios.panel.open(); }); const side = page.locator('#hp-input'), wrap = page.locator('#panel-wrap'); await side.waitFor();
  await away(); await side.fill('Panel words'); await side.press('Enter'); await bar(wrap).waitFor(); await back(); await bar(wrap).waitFor({ state: 'detached' }); await wrap.getByText('Stand-in answer').waitFor(); count(1, 'Panel words');
  drop = true; await side.fill('Panel lost'); await side.press('Enter'); await page.waitForFunction(() => document.querySelector('#hp-input').value === 'Panel lost'); drop = false;

  // Invisible: closing the window ends a waiting message, and it is written nowhere in this browser.
  await page.evaluate(() => Helios.navigate('chats', 'start')); await page.waitForFunction(() => Helios.current.section === 'chats'); await page.evaluate(() => Helios.workspace.newInvisible('tab'));
  const ghost = page.locator('.ws-invisible textarea'); await ghost.waitFor(); await away(); await ghost.fill('Ghost words'); await ghost.press('Enter'); await bar(page.locator('.ws-win', { has: ghost })).waitFor();
  assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes('Ghost')), false);
  await page.evaluate(() => Helios.workspace.closeActiveTab()); await ghost.waitFor({ state: 'detached' }); await back(); await page.waitForTimeout(400); count(0, 'Ghost words');

  // Other saves say what is wrong in words.
  await context.setOffline(true); assert.match(await page.evaluate(() => Helios.call('GET', '/api/missions').catch(e => e.message)), /^Can’t reach the Mac Studio/); await back();

  // A phone that slept: its streams look open and are dead, so they are opened again.
  const streams = []; page.on('request', r => { if (r.url().endsWith('/api/stream')) streams.push(1); });
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 120000; document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForFunction(() => !Helios.conn.readOnly); await page.waitForTimeout(500); assert.equal(streams.length, 1);

  // A reload with the line down never costs the draft.
  await page.evaluate(id => { location.hash = '/chats/' + id; }, chat); await box.waitFor(); await away(); await box.fill('Still here'); await box.press('Enter'); await bar(win).waitFor(); await page.waitForTimeout(300); const url = page.url(); await page.goto('about:blank'); await context.setOffline(false); await page.goto(url);   // gone before the line is back, or it would rightly go out
  await page.waitForFunction(() => document.querySelector('.ws-win.focus textarea')?.value === 'Still here'); await page.waitForTimeout(500); count(0, 'Still here');
  assert.deepEqual(errors, []);
  console.log('offline: PASS');
}, async ({ vault }) => {
  await mkdir(join(vault, 'Helios/Chats'), { recursive: true });
  await writeFile(join(vault, 'Helios/Chats', chat + '.md'), `---\nid: ${chat}\ntype: chat\ntitle: Print plan\nsensitivity: cloud\nsource: {kind: user, ref: fixture}\ncreated: "2026-10-01T09:00:00Z"\nupdated: "2026-10-01T09:00:00Z"\n---\n### Daniel · 2026-10-01T09:00:00Z\n\nHello\n`);
});
