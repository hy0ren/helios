// Version history end to end: page notes, meeting notes, memories and custom instructions, on a real brain in a temp folder.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { settled } from './lib.mjs';
import { fixture } from './support/fixture.mjs';

await fixture(async ({ page, main, vault }) => {
  const shots = process.env.VERSIONS_SHOTS, axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
  const call = (method, path, body) => page.evaluate(([m, p, b]) => Helios.call(m, p, b), [method, path, body]);
  const history = page.getByRole('dialog', { name: /^History of/ }), pick = history.getByLabel('Version replaced'), text = history.getByRole('region', { name: 'Text of this version' });
  const shows = async want => { await text.filter({ hasText: want }).waitFor(); };
  const restore = async () => {
    await history.getByRole('button', { name: 'Restore this version' }).click();
    await history.getByText('The text it replaces stays in history.', { exact: false }).waitFor();
    await history.getByRole('button', { name: 'Restore', exact: true }).click(); await history.waitFor({ state: 'detached' });
  };

  await page.addScriptTag({ path: axe });

  // Page notes
  const note = await call('POST', '/api/notes', { folder: 'projects/print', title: 'Shop plan', body: 'First words' });
  await call('PATCH', '/api/notes/' + note.id, { body: 'Second words' });
  await page.waitForFunction(id => Helios.data.list('notes').some(n => n.id === id && n.body === 'Second words'), note.id);
  const openNote = () => page.evaluate(id => { const n = Helios.data.list('notes').find(x => x.id === id); Helios.spaces.note(n.folder, n); }, note.id);
  await openNote(); const editor = page.getByRole('dialog', { name: 'Edit note' });
  await editor.getByLabel('Note').fill('Not saved yet'); await editor.getByRole('button', { name: 'History' }).click();
  await page.getByText('Save your changes first, then open History.').waitFor(); assert.equal(await history.count(), 0, 'unsaved words are never replaced');
  await editor.getByLabel('Note').fill('Second words'); await editor.getByRole('button', { name: 'History' }).click(); await shows('First words');
  await history.getByRole('button', { name: 'Restore this version' }).click(); await history.getByRole('button', { name: 'Cancel' }).click(); await shows('First words');
  assert.equal((await call('GET', '/api/versions/' + note.id)).versions.length, 1, 'cancelling changes nothing');
  await restore(); await editor.waitFor({ state: 'detached' });
  await page.waitForFunction(id => Helios.data.list('notes').find(n => n.id === id)?.body === 'First words', note.id);
  await openNote(); await editor.getByRole('button', { name: 'History' }).click(); await shows('Second words');
  assert.equal(await pick.locator('option').count(), 2, 'the replaced text is there to go back to');
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 }); await settled(page);
    assert.ok(await history.evaluate(d => d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= innerWidth), 'history overflows at ' + width);
    if (width < 640) assert.deepEqual(await history.locator('button,select').evaluateAll(all => all.filter(x => x.getBoundingClientRect().height < 44).map(x => x.textContent)), []);
    assert.deepEqual(await page.evaluate(() => axe.run('.version-history', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].html))), []);
    if (shots) await page.screenshot({ path: `${shots}/versions-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  await history.getByRole('button', { name: 'Delete history' }).click(); await history.getByText('This can’t be undone.', { exact: false }).waitFor();
  await history.getByRole('button', { name: 'Delete history' }).click(); await history.getByText('No earlier versions.', { exact: false }).waitFor();
  await page.keyboard.press('Escape'); await history.waitFor({ state: 'detached' }); await page.keyboard.press('Escape'); await editor.waitFor({ state: 'detached' });

  // Meeting notes
  let { meeting } = await call('POST', '/api/meetings', { action: 'open', title: 'Print review', date: '2027-01-05' });
  for (const notes of ['Paper first', 'Ink first']) ({ meeting } = await call('POST', '/api/meetings', { action: 'save', id: meeting.id, revision: meeting.revision, agenda: 'Budget', notes }));
  await page.evaluate(id => { location.hash = '/briefing/meetings?meeting=' + id; }, meeting.id);
  await main.getByRole('button', { name: 'History' }).click(); await shows('Agenda: Budget'); await shows('Paper first'); await restore();
  await page.waitForFunction(() => document.querySelector('#main-scroll [name=notes]')?.value.trim() === 'Paper first');

  // Memories: forgetting one takes its history too
  const [memory] = await call('POST', '/api/memory', { action: 'add', topic: 'Paper', text: 'Likes matte', cloud: false });
  await call('POST', '/api/memory', { action: 'edit', id: memory.id, revision: memory.revision, topic: 'Paper', text: 'Likes gloss', cloud: false });
  await page.evaluate(() => Helios.openSettings('memory')); await page.getByRole('button', { name: 'History Paper' }).click(); await shows('Likes matte'); await restore();
  await page.locator('.mem-value').filter({ hasText: 'Likes matte' }).waitFor();
  const now = (await call('GET', '/api/memory'))[0]; await call('POST', '/api/memory', { action: 'forget', id: now.id, revision: now.revision });
  assert.deepEqual((await call('GET', '/api/versions/' + now.id)).versions, []);

  // Custom instructions
  for (const text of ['Be brief', 'Be long']) await call('POST', '/api/settings/instructions', { text });
  await page.reload(); await page.waitForFunction(() => window.Helios && !Helios.booting && Helios.current.section);
  await page.evaluate(() => Helios.openSettings('personalization')); const area = page.locator('[data-instructions]'); await area.waitFor(); await page.locator('[data-set-act=instructions-history]').click(); await shows('Be brief'); await restore();
  await page.waitForFunction(() => document.querySelector('[data-instructions]')?.value.trim() === 'Be brief');
  console.log('versions: PASS');
});
