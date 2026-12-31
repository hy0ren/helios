import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { createNoteSearch, questionTerms } from '../src/note-search.ts';

async function setup(t: TestContext, notes: Record<string, string>) {
  const work = await mkdtemp(join(tmpdir(), 'note-search-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const vault = new Vault(join(work, 'vault')); await vault.ensureLayout();
  const index = new Index(':memory:');
  for (const [path, body] of Object.entries(notes)) {
    index.upsertNote(await vault.write(path, { id: path, type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'test' } }, body));
  }
  return { vault, index, search: createNoteSearch({ index, vault }) };
}
const refs = (r: { passages: { ref: string }[] }) => r.passages.map(p => p.ref);

test('a full question finds the note that answers it', async t => {
  const { search } = await setup(t, { 'Projects/Print shop.md': 'We decided to use Atlas Knit for the print shop tees.' });
  const r = await search('What did I decide about the print shop?', { local: false });
  assert.equal(r.passages[0].ref, 'Projects/Print shop.md');
  assert.match(r.passages[0].s, /Atlas Knit/);
  assert.deepEqual({ ...r.passages[0], s: '' }, { lib: 'Vault', t: 'Print shop', ref: 'Projects/Print shop.md', s: '', sensitivity: 'cloud' });
});

test('a private match is counted, never returned, unless the model is local', async t => {
  const { search } = await setup(t, { 'Pillars/Financial/Print shop.md': 'The print shop costs SECRET_AMOUNT.' });
  const cloud = await search('print shop costs', { local: false });
  assert.doesNotMatch(JSON.stringify(cloud.passages), /SECRET_AMOUNT|Financial/);
  assert.equal(cloud.private, 1);
  const local = await search('print shop costs', { local: true });
  assert.match(JSON.stringify(local.passages), /SECRET_AMOUNT/);
  assert.equal(local.private, 0);
});

test('filler and greetings search nothing', () => {
  for (const q of ['hi', 'thanks!', 'what is it', 'can you do that']) assert.deepEqual(questionTerms(q), []);
  assert.deepEqual(questionTerms('Print PRINT a café, cafe'), ['print', 'cafe']);
  assert.equal(questionTerms(Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ')).length, 16);
});

test('a note whose level cannot be read counts as private', async t => {
  const { index } = await setup(t, { 'Projects/Print shop.md': 'print shop' });
  const search = createNoteSearch({ index, vault: { read: async path => ({ path, fm: {} as never, body: 'print shop' }), folderLevels: async () => ({}), sensitivityFor: async () => { throw new Error('unreadable'); } } });
  assert.deepEqual(await search('print shop', { local: false }), { passages: [], private: 1 });
});

test('private notes do not use up the limit', async t => {
  const notes: Record<string, string> = { 'Projects/Open.md': 'print shop, plus a much longer tail so that it ranks below every private note here' };
  for (let i = 0; i < 40; i++) notes[`Pillars/Financial/${i}.md`] = 'print shop';
  const { search } = await setup(t, notes);
  const r = await search('print shop', { local: false, limit: 1 });
  assert.deepEqual(refs(r), ['Projects/Open.md']);
  assert.equal(r.private, 40);
});

test('exclude, folders, hidden folders, the half rule and limit', async t => {
  const { search, index } = await setup(t, {
    'Projects/a.md': 'alpha bravo', 'Projects-old/b.md': 'alpha bravo', 'System/s.md': 'alpha bravo',
    'Tools/t.md': 'alpha bravo', 'Agents/g.md': 'alpha bravo', 'Projects/one.md': 'alpha only',
  });
  assert.deepEqual(refs(await search('alpha bravo charlie delta', { local: true })).sort(), ['Projects-old/b.md', 'Projects/a.md']);
  assert.deepEqual(refs(await search('alpha bravo', { local: true, folders: ['projects'], exclude: ['Projects/one.md'] })), ['Projects/a.md']);
  assert.equal((await search('alpha', { local: true, limit: 2 })).passages.length, 2);
  assert.deepEqual(index.matches([]), []);
  assert.equal(index.matches(['alpha'], 1).length, 1);
});

test('the passage is the window holding the most terms, within chars', async t => {
  const { search } = await setup(t, { 'Projects/long.md': `alpha ${'x '.repeat(400)}the alpha bravo pair ${'y '.repeat(400)}` });
  const [p] = (await search('alpha bravo', { local: true, chars: 100 })).passages;
  assert.match(p.s, /alpha bravo pair/);
  assert.ok(p.s.length <= 100);
  assert.ok((await search('alpha bravo', { local: true })).passages[0].s.length <= 1200);
});

test('accents and punctuation agree with the index, and query syntax never throws', async t => {
  const { search } = await setup(t, { 'Projects/c.md': 'Café rénovation: the owner_name is Zoë. がっこう' });
  for (const q of ['cafe renovation', 'CAFÉ rénovation', 'owner_name zoe', 'がっこう']) {
    assert.deepEqual(refs(await search(q, { local: true })), ['Projects/c.md'], q);
  }
  for (const q of ['"', '***', 'NEAR(', '" OR *', 'cafe" NEAR(renovation*']) await search(q, { local: false });
});

test('a deleted private note in a cloud folder is never returned from the stale index', async t => {
  const { search, vault } = await setup(t, { 'Projects/gone.md': 'print shop SECRET' });
  await vault.write('Projects/gone.md', { id: 'g', type: 'note', sensitivity: 'local', source: { kind: 'user', ref: 'test' } }, 'print shop SECRET');
  await unlink(await vault.resolve('Projects/gone.md'));
  for (const local of [false, true]) assert.deepEqual(await search('print shop', { local }), { passages: [], private: 0 });
});

test('text, title and level come from the file, not the index', async t => {
  const { search, vault } = await setup(t, { 'Projects/a.md': 'print shop SECRET', 'Projects/b.md': 'print shop SECRET' });
  const fm = { id: 'a', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'test' } } as const;
  await vault.write('Projects/a.md', { ...fm, title: 'New name' }, 'print shop, redacted');
  await vault.write('Projects/b.md', fm, 'nothing relevant now');
  const r = await search('print shop', { local: false });
  assert.doesNotMatch(JSON.stringify(r), /SECRET/);
  assert.deepEqual([refs(r), r.passages[0].t, r.private], [['Projects/a.md'], 'New name', 0]);
});

test('a note that cannot be read is private to a cloud model and skipped by a local one', async t => {
  const { search, vault } = await setup(t, { 'Projects/a.md': 'print shop SECRET' });
  await writeFile(await vault.resolve('Projects/a.md'), 'no frontmatter, print shop SECRET');
  assert.deepEqual(await search('print shop', { local: false }), { passages: [], private: 1 });
  assert.deepEqual(await search('print shop', { local: true }), { passages: [], private: 0 });
});

test("the note's own level withholds it even when sensitivityFor says cloud", async t => {
  const { index } = await setup(t, { 'Projects/a.md': 'print shop' });
  const search = createNoteSearch({ index, vault: { read: async path => ({ path, fm: { sensitivity: 'local' } as never, body: 'print shop' }), folderLevels: async () => ({}), sensitivityFor: async () => 'cloud' } });
  assert.deepEqual(await search('print shop', { local: false }), { passages: [], private: 1 });
  assert.equal((await search('print shop', { local: true })).passages[0].sensitivity, 'local');
});

test('folders are filtered before the candidate limit, without wildcards', async t => {
  const notes: Record<string, string> = { 'Projects/A_b%/x.md': 'print shop, with a long tail so it ranks below all the others', 'Projects/Azbq/y.md': 'print shop' };
  for (let i = 0; i < 80; i++) notes[`Other/${i}.md`] = 'print shop';
  const { search, index } = await setup(t, notes);
  assert.deepEqual(index.matches(['print'], 1, ['projects/a_B%/']).map(n => n.path), ['Projects/A_b%/x.md']);
  assert.deepEqual(index.matches(['print'], 5, []), []);
  assert.deepEqual(refs(await search('print shop', { local: false, folders: ['Projects/A_b%'] })), ['Projects/A_b%/x.md']);
  assert.deepEqual(refs(await search('print shop', { local: false, folders: [] })), []);
});

test('a passage never cuts a surrogate pair', async t => {
  const { search } = await setup(t, { 'Projects/a.md': `${'😀'.repeat(100)} alpha ${'😀'.repeat(100)}`, 'Projects/b.md': `beta ${'😀'.repeat(100)}` });
  for (const chars of [20, 21, 22, 23]) {
    for (const q of ['alpha', 'beta']) {
      const [p] = (await search(q, { local: true, chars })).passages;
      assert.ok(p.s.isWellFormed() && p.s.length <= chars && p.s.includes(q), `${q} ${chars}`);
    }
  }
});

test('a private note cannot change the order of what a cloud model gets', async t => {
  const open = { 'Projects/a.md': 'oncology', 'Projects/b.md': 'qqzzx' };
  const without = await (await setup(t, open)).search('oncology qqzzx', { local: false });
  const withIt = await (await setup(t, { ...open, 'Pillars/Financial/p.md': 'oncology' })).search('oncology qqzzx', { local: false });
  assert.deepEqual(refs(withIt), refs(without));
});

test('rank is terms matched, then terms in the title, then hits for its length, then path, and limit comes after', async t => {
  const { search } = await setup(t, {
    'Projects/d.md': 'alpha charlie', 'Projects/c.md': 'alpha charlie', 'Projects/hits.md': 'alpha alpha alpha',
    'Projects/alpha.md': 'alpha', 'Projects/both.md': 'alpha bravo',
  });
  const order = ['Projects/both.md', 'Projects/alpha.md', 'Projects/hits.md', 'Projects/c.md', 'Projects/d.md'];
  for (const local of [false, true]) {
    assert.deepEqual(refs(await search('alpha bravo', { local })), order);
    assert.deepEqual(refs(await search('alpha bravo', { local, limit: 2 })), order.slice(0, 2));
  }
});

test('more private or deleted matches than the first look still reach the cloud note behind them', async t => {
  const notes: Record<string, string> = { 'Projects/Open.md': 'print shop, plus a much longer tail so that it ranks below every other note here' };
  for (let i = 0; i < 60; i++) notes[`Pillars/Financial/${i}.md`] = 'print shop';
  const { search, vault, index } = await setup(t, notes);
  const read = t.mock.method(vault, 'read');
  const r = await createNoteSearch({ index, vault })('print shop', { local: false });
  assert.deepEqual([refs(r), r.private], [['Projects/Open.md'], 60]);
  const paths = read.mock.calls.map(c => c.arguments[0]).filter(p => p === 'Pillars/Financial/0.md');
  assert.equal(paths.length, 2); // once by search, once inside sensitivityFor: never reread by the second look
  for (let i = 0; i < 60; i++) await unlink(await vault.resolve(`Pillars/Financial/${i}.md`));
  assert.deepEqual(refs(await search('print shop', { local: false })), ['Projects/Open.md']);
});

test('a long chat full of the word does not outrank a short note about it', async t => {
  const { search } = await setup(t, {
    'Chats/long.md': `${'alpha and then a great deal of other talk about something else entirely. '.repeat(50)}`,
    'Projects/short.md': 'alpha is the plan',
  });
  assert.deepEqual(refs(await search('alpha', { local: true })), ['Projects/short.md', 'Chats/long.md']);
});

test('a note with no level of its own, or in a Social folder, is private however it is found', async t => {
  const { vault, index, search } = await setup(t, { 'Pillars/Social/b.md': 'print shop SECRET', 'Social/c.md': 'print shop SECRET' });
  await writeFile(await vault.resolve('Projects/a.md'), '---\nid: a\ntype: note\n---\nprint shop SECRET');
  index.upsertNote(await vault.read('Projects/a.md'));
  assert.deepEqual(await search('print shop', { local: false }), { passages: [], private: 3 });
  assert.deepEqual((await search('print shop', { local: true })).passages.map(p => p.sensitivity), ['local', 'local', 'local']);
});

test('a long passage comes with the 1,200 characters around the match, wherever it is; a short one needs none', async t => {
  const pad = 'filler words here '.repeat(500);
  const { search } = await setup(t, { 'Projects/middle.md': `${pad}alpha bravo${pad}`, 'Projects/end.md': `${pad}alpha bravo` });
  const { passages } = await search('alpha bravo', { local: false, chars: 5000 });
  assert.equal(passages.length, 2);
  for (const p of passages) {
    assert.ok(p.s.length > 1200 && p.short!.length <= 1200 && p.s.includes(p.short!), p.ref);
    assert.match(p.short!, /alpha bravo/, p.ref);
  }
  assert.ok((await search('alpha bravo', { local: false })).passages.every(p => p.short === undefined));
});

test('folder levels are read once a batch, after every text in it, so a folder made private meanwhile is withheld', async t => {
  const { vault, index } = await setup(t, Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`Projects/n${i}.md`, 'print shop'])));
  const order: string[] = [];
  const watched = { read: async (p: string) => { const n = await vault.read(p); order.push('text'); return n; }, sensitivityFor: vault.sensitivityFor.bind(vault),
    folderLevels: async () => {
      order.push('levels');
      await vault.write('System/Sensitivity.md', { id: 'sensitivity', type: 'config', sensitivity: 'local', source: { kind: 'user', ref: 'test' }, folders: { Projects: 'local' } }, '');
      return vault.folderLevels();
    } };
  const r = await createNoteSearch({ index, vault: watched })('print shop', { local: false });
  assert.deepEqual(order, [...Array(16).fill('text'), 'levels', ...Array(4).fill('text'), 'levels']);
  assert.deepEqual(r, { passages: [], private: 20 });
});

test('folder levels that cannot be read keep every match private', async t => {
  const { vault, index } = await setup(t, { 'Projects/a.md': 'print shop' });
  const failing = { read: vault.read.bind(vault), sensitivityFor: vault.sensitivityFor.bind(vault), folderLevels: async () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); } };
  assert.deepEqual(await createNoteSearch({ index, vault: failing })('print shop', { local: false }), { passages: [], private: 1 });
});
