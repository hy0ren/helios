// Two devices, one thing open on both: a save that started from older text is refused, both texts stay, and nothing typed is lost.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { settled, until } from './lib.mjs';
import { fixture } from './support/fixture.mjs';

await fixture(async ({ page, context, main, errors }) => {
  const shots = process.env.NEWER_SHOTS, axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
  const call = (method, path, body) => page.evaluate(([m, p, b]) => Helios.call(m, p, b), [method, path, body]);   // the other device
  await page.addScriptTag({ path: axe });
  const refused = root => root.getByRole('alert').filter({ hasText: 'this changed somewhere else' });

  // A page note
  let note = await call('POST', '/api/notes', { folder: 'projects/print', title: 'Shop plan', body: 'First' });
  const has = body => until(page, ([id, b]) => Helios.data.list('notes').some(n => n.id === id && n.body === b), [note.id, body]); await has('First');
  const open = () => page.evaluate(id => { const n = Helios.data.list('notes').find(x => x.id === id); Helios.spaces.note(n.folder, n); }, note.id);
  const saved = async () => (await call('GET', '/api/notes')).find(n => n.id === note.id).body;
  const editor = page.getByRole('dialog', { name: 'Edit note' }), box = editor.locator('[name=body]'), save = editor.getByRole('button', { name: 'Save note' });
  await open(); await box.fill('Mine'); await call('PATCH', '/api/notes/' + note.id, { body: 'From the phone\n' + 'A long line of newer text. '.repeat(40) }); const theirs = await saved();
  await save.click(); await refused(editor).waitFor();
  assert.equal(await box.inputValue(), 'Mine'); assert.equal(await saved(), theirs, 'the newer text is untouched'); assert.equal(await editor.getByText('Newer title').count(), 0, 'only what differs is shown');
  const region = editor.getByRole('region', { name: 'Newer note' }); assert.match(await region.textContent(), /^From the phone/);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 }); await settled(page);
    assert.ok(await editor.evaluate(d => d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= innerWidth), 'overflows at ' + width);
    if (width < 640) assert.ok(await editor.getByRole('button', { name: 'Swap note' }).evaluate(b => b.getBoundingClientRect().height >= 44));
    assert.deepEqual(await page.evaluate(() => axe.run('.newer', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].html))), []);
    if (shots) await page.screenshot({ path: `${shots}/newer-${width}.png` });
  }
  await editor.getByRole('button', { name: 'Swap note' }).click(); assert.match(await box.inputValue(), /^From the phone/); assert.equal(await editor.getByRole('region', { name: 'Your note' }).textContent(), 'Mine');
  await editor.getByRole('button', { name: 'Swap note' }).click(); assert.equal(await box.inputValue(), 'Mine');
  await save.click(); await editor.waitFor({ state: 'detached' }); assert.equal(await saved(), 'Mine');
  assert.equal((await call('GET', `/api/versions/${note.id}`)).versions[0].text.slice(0, 14), 'From the phone', 'what it replaced is in history');

  // No connection, then deleted elsewhere: the dialog keeps the words.
  await has('Mine'); await open(); await box.fill('Typed offline'); await context.setOffline(true); await save.click(); await editor.getByText('Can’t reach the Mac Studio', { exact: false }).waitFor(); assert.equal(await box.inputValue(), 'Typed offline');
  await context.setOffline(false); await until(page, () => !Helios.conn.readOnly); await call('DELETE', '/api/notes/' + note.id); await save.click(); await editor.getByText('This note was deleted somewhere else.', { exact: false }).waitFor(); assert.equal(await box.inputValue(), 'Typed offline');
  await page.keyboard.press('Escape'); await editor.waitFor({ state: 'detached' });

  // A meeting, left before it could be saved
  let { meeting } = await call('POST', '/api/meetings', { action: 'open', title: 'Print review', date: '2027-01-05' });
  const phone = async more => { ({ meeting } = await call('GET', '/api/meetings?id=' + meeting.id)); ({ meeting } = await call('POST', '/api/meetings', { id: meeting.id, revision: meeting.revision, ...more })); };
  const go = hash => page.evaluate(h => { location.hash = h; }, hash), at = '/briefing/meetings?meeting=' + meeting.id, notes = main.locator('[name=notes]');
  await go(at); await notes.fill('Mac notes'); await phone({ action: 'summary', summary: 'Short' }); await main.getByRole('button', { name: 'Save', exact: true }).click(); await main.getByText('Saved.', { exact: true }).waitFor();
  await notes.fill('Mac notes, more'); await phone({ action: 'save', agenda: meeting.agenda, notes: 'Phone notes' }); await go('/briefing/meetings'); await page.getByText('Your meeting notes aren’t saved yet.', { exact: false }).waitFor();
  await go(at); await refused(main).waitFor(); assert.equal(await notes.inputValue(), 'Mac notes, more'); assert.equal((await main.getByRole('region', { name: 'Newer notes' }).textContent()).trim(), 'Phone notes');
  await main.getByRole('button', { name: 'Save', exact: true }).click(); await main.getByText('Saved.', { exact: true }).waitFor(); assert.equal(await main.locator('.newer').count(), 0);
  assert.equal((await call('GET', '/api/meetings?id=' + meeting.id)).meeting.notes.trim(), 'Mac notes, more');

  // Custom instructions, through a redraw
  await page.evaluate(() => Helios.openSettings('personalization')); const area = page.locator('[data-instructions]'), keep = page.locator('[data-set-act=instructions]'); await area.waitFor();
  await area.fill('Mine'); await call('POST', '/api/settings/instructions', { text: 'Phone' }); await keep.click(); const settings = page.locator('[data-settings-body]'); await refused(settings).waitFor(); assert.equal(await area.inputValue(), 'Mine');
  await settings.getByRole('button', { name: 'Swap instructions' }).click(); await page.evaluate(() => Helios.rerender()); assert.equal(await area.inputValue(), 'Phone'); assert.equal(await settings.getByRole('region', { name: 'Your instructions' }).textContent(), 'Mine');
  await settings.getByRole('button', { name: 'Swap instructions' }).click(); await keep.click(); await refused(settings).waitFor({ state: 'detached' }); assert.equal((await call('GET', '/api/settings/instructions')).text, 'Mine');
  await page.evaluate(() => Helios.closeSettings());

  // Short fields: what he left alone takes the newer value, and only the same field asks.
  const merge = (...a) => page.evaluate(x => Helios.newer.merge(...x), a), was = { title: 'Gym', s: 600, e: 660, notes: '' };
  assert.deepEqual(await merge(was, { ...was, s: 540, e: 600 }, { ...was, title: 'Run' }, [['title'], ['s', 'e'], ['notes']]), { value: { title: 'Run', s: 540, e: 600, notes: '' }, clash: [] });
  assert.deepEqual((await merge(was, { ...was, s: 540 }, { ...was, e: 700 }, [['title'], ['s', 'e'], ['notes']])).clash, ['s']);
  assert.deepEqual((await merge(was, { ...was, title: 'Run' }, { ...was, title: 'Run' }, [['title']])).clash, []);
  const project = await call('POST', '/api/projects', { name: 'Poster' }); await until(page, id => Helios.data.list('projects').some(p => p.id === id), project.id);
  await go('/projects/' + project.id); await main.locator('[data-pj=edit]').first().click(); const form = page.getByRole('dialog', { name: 'Edit project' });
  await form.locator('[name=line]').fill('A2 print'); await call('PATCH', '/api/projects/' + project.id, { next: 'Order paper' }); await until(page, id => Helios.data.list('projects').find(p => p.id === id).next === 'Order paper', project.id);
  await form.getByRole('button', { name: 'Save' }).click(); await form.waitFor({ state: 'detached' }); await until(page, id => { const p = Helios.data.list('projects').find(x => x.id === id); return p.line === 'A2 print' && p.next === 'Order paper'; }, project.id);

  // A calendar event. Google is stood in for; the page's own copy of the event is real.
  const day = new Date().toLocaleDateString('en-CA'), ev = { id: 'ev-' + 'a'.repeat(32), title: 'Gym', date: day, s: 600, e: 660, allDay: false, cal: 'personal', loc: '', notes: 'Legs\r\n', repeat: 'none', createdAt: '2026-10-01T09:00:00Z', updatedAt: '2026-10-01T09:00:00Z', provenance: { kind: 'vault', ref: 'x' } };
  const patches = []; let google = 200;
  await page.route('**/api/events**', async r => { if (r.request().method() === 'GET') return r.fulfill({ json: [ev] }); patches.push(r.request().postDataJSON()); await r.fulfill({ status: google, json: google === 200 ? ev : { error: 'Google said no' } }); });
  const sync = async more => { Object.assign(ev, more); await page.evaluate(() => Helios.data.load('events', { list: async () => (await fetch('/api/events')).json() })); await until(page, t => Helios.state.calendar?.events.find(e => e.id.startsWith('ev-'))?.[t[0]] === t[1], Object.entries(more)[0]); };
  await go('/briefing/calendar'); await page.waitForFunction(() => Helios.state.calendar); await sync({ title: 'Gym' });
  const edit = page.getByRole('dialog', { name: 'Edit event' }), openEvent = async () => { const button = page.locator('[data-p=edit]');
    for (let i = 0; i < 20 && !await edit.isVisible(); i++) { await main.getByText('Gym', { exact: true }).first().click(); await button.click({ timeout: 500 }).catch(() => {}); }   // fresh data closes the popover
    await edit.waitFor(); }, submit = edit.getByRole('button', { name: 'Save changes' });
  await openEvent(); await edit.locator('[name=loc]').fill('Main hall'); await sync({ s: 540, e: 600 }); await submit.click(); await edit.waitFor({ state: 'detached' });
  assert.deepEqual([patches[0].loc, patches[0].s, patches[0].e], ['Main hall', 540, 600], 'the time moved on the phone is kept');
  await openEvent(); await edit.locator('[name=notes]').fill('Arms'); await sync({ notes: 'Back' }); await submit.click(); await edit.getByText('The notes changed somewhere else after you opened this. It is now: Back.', { exact: false }).waitFor(); assert.equal(patches.length, 1);
  google = 502; await submit.click(); await page.locator('.toast', { hasText: 'Google said no' }).getByRole('button', { name: 'Edit again' }).click(); await edit.waitFor(); assert.equal(await edit.locator('[name=notes]').inputValue(), 'Arms', 'a failed save can be picked up again');
  google = 200; await submit.click(); await edit.waitFor({ state: 'detached' }); assert.equal(patches.at(-1).notes, 'Arms');
  assert.deepEqual(errors, []);
  console.log('newer: PASS');
});
