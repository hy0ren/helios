import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { buildMap, linksIn, type MapView } from '../src/map.ts';
import { createMapFixes } from '../src/map-fixes.ts';
import { syncNote } from '../src/watch.ts';
import { projectRecords } from '../src/projects.ts';

const fm = (id: string, extra: object = {}) => ({ id, title: id, type: 'note', sensitivity: 'cloud' as const, source: { kind: 'user' as const, ref: 'test' }, ...extra });
async function setup(run: (v: { vault: Vault; index: Index; log: EventLog; save(path: string, body: string, extra?: object): Promise<void>; fresh(): Promise<MapView> }) => Promise<void>) {
  const work = await mkdtemp(join(tmpdir(), 'map-'));
  try {
    const vault = new Vault(join(work, 'vault')); await vault.ensureLayout();
    const index = new Index(':memory:'), log = new EventLog(vault);
    const projects = async (into: Index) => { for (const r of await projectRecords(vault)) into.upsert('projects', r); };   // main.ts keeps these
    await run({
      vault, index, log,
      async save(path, body, extra = {}) {
        await vault.write(path, fm(path.split('/').at(-1)!.replace('.md', ''), extra) as never, body);
        await syncNote(vault, index, path);
        if (path.startsWith('Projects/')) await projects(index);
      },
      async fresh() { const other = new Index(':memory:'); await other.rebuild(vault, log); await projects(other); return buildMap(other); },
    });
  } finally { await rm(work, { recursive: true, force: true }); }
}
const why = (map: MapView, from: string, to: string) => map.links.filter(l => map.nodes[l[0]].path === from && map.nodes[l[1]].path === to).map(l => l[2]);
const person = (name: string) => ({ type: 'person', name, title: undefined });
const project = (name: string) => ({ type: 'project', name, title: undefined, status: 'active' });

test('each kind of connection is found, with its reason', () => setup(async ({ index, save, fresh }) => {
  await save('Knowledge/Fabric.md', 'See [[Print shop costs|costs]] and [quotes](../Projects/Print%20shop/Quotes.md). Ask Marcus Lee.');
  await save('Knowledge/Print shop costs.md', 'Costs');
  await save('Projects/Print shop/Project.md', '', project('Print shop'));
  await save('Projects/Print shop/Quotes.md', 'Quotes');
  await save('People/Marcus Lee.md', '', person('Marcus Lee'));
  await save('Chats/a.md', '### Daniel · x\n\nHi', { title: 'Fabric chat', turns: [{ at: 'x', sources: [{ lib: 'Vault', t: 'Fabric', ref: 'Knowledge/Fabric.md' }] }] });
  const map = buildMap(index);
  assert.deepEqual(why(map, 'Knowledge/Fabric.md', 'Knowledge/Print shop costs.md'), ['linked']);
  assert.deepEqual(why(map, 'Knowledge/Fabric.md', 'Projects/Print shop/Quotes.md'), ['linked']);
  assert.deepEqual(why(map, 'Knowledge/Fabric.md', 'People/Marcus Lee.md'), ['mentions']);
  assert.deepEqual(why(map, 'Chats/a.md', 'Knowledge/Fabric.md'), ['cited']);
  assert.deepEqual(map, await fresh());
  // Each opens with the id its page uses.
  const node = (path: string) => map.nodes.find(n => n.path === path);
  assert.deepEqual(node('Chats/a.md'), { path: 'Chats/a.md', title: 'Fabric chat', kind: 'chat', id: 'a' });
  assert.deepEqual(node('People/Marcus Lee.md'), { path: 'People/Marcus Lee.md', title: 'Marcus Lee', kind: 'person', id: 'Marcus Lee' });
  assert.deepEqual(node('Projects/Print shop/Project.md'), { path: 'Projects/Print shop/Project.md', title: 'Print shop', kind: 'project', id: 'Project' });
  assert.deepEqual(node('Projects/Print shop/Quotes.md'), { path: 'Projects/Print shop/Quotes.md', title: 'Quotes', kind: 'note' });
}));

test('edits, late arrivals and deletes match a rebuilt cache', () => setup(async ({ vault, index, save, fresh }) => {
  await save('Knowledge/A.md', 'To [[B]] and [[C]], with Ana Ruiz and Ana Diaz.');
  await save('Knowledge/C.md', 'Back to [[A]]', { title: 'Deleted note' });
  await save('People/Ana.md', '', person('Ana Ruiz'));
  assert.deepEqual(why(buildMap(index), 'Knowledge/A.md', 'Knowledge/C.md'), ['linked']);
  await save('Knowledge/B.md', 'I came later');
  assert.deepEqual(why(buildMap(index), 'Knowledge/A.md', 'Knowledge/B.md'), ['linked'], 'a link written before its note connects when the note appears');
  await save('Knowledge/A.md', 'Only [[B]] now, and Ana Diaz.');
  await unlink(await vault.resolve('Knowledge/C.md')); await syncNote(vault, index, 'Knowledge/C.md');
  assert.deepEqual(why(buildMap(index), 'Knowledge/A.md', 'People/Ana.md'), []);
  await save('People/Ana.md', '', person('Ana Diaz'));
  const map = buildMap(index);
  assert.deepEqual(why(map, 'Knowledge/A.md', 'People/Ana.md'), ['mentions'], 'a renamed person is found by the new name');
  assert.equal(map.links.length, 2);
  assert.deepEqual(map, await fresh());
  assert.doesNotMatch(JSON.stringify(map), /Deleted note/);
}));

test('names match whole words only', () => setup(async ({ index, save }) => {
  await save('People/Marcus.md', '', person('Marcus Lee'));
  await save('Projects/Drone/Project.md', '', project('Drone'));
  await save('Knowledge/no.md', 'Marcus Leeds, then Marcus and Lee. The drone hummed while Drones flew.');
  await save('Knowledge/yes.md', 'marcus lee shot the Drone footage');
  const map = buildMap(index);
  assert.deepEqual(why(map, 'Knowledge/yes.md', 'People/Marcus.md'), ['mentions']);
  assert.deepEqual(why(map, 'Knowledge/yes.md', 'Projects/Drone/Project.md'), ['mentions']);
  assert.equal(map.links.length, 2, 'nothing else matched');
}));

test('chat headings are not mentions of Daniel or Helios', () => setup(async ({ index, save }) => {
  await save('People/Daniel.md', '', person('Daniel'));
  await save('People/Helios.md', '', person('Helios'));
  await save('Chats/a.md', '### Daniel · now\n\nHi\n\n### Helios · now\n\nHello');
  assert.equal(buildMap(index).links.filter(l => l[2] === 'mentions').length, 0);
}));

test('the map holds titles and connections, never text', () => setup(async ({ index, save }) => {
  await save('Knowledge/A.md', 'SECRET_BODY [[B|SECRET_BODY]] about Ana Ruiz');
  await save('Knowledge/B.md', 'SECRET_BODY');
  await save('People/Ana.md', 'SECRET_BODY', person('Ana Ruiz'));
  const map = buildMap(index);
  assert.equal(map.links.length, 2);
  assert.doesNotMatch(JSON.stringify(map), /SECRET_BODY/);
  assert.deepEqual([...new Set(map.nodes.flatMap(n => Object.keys(n)))].sort(), ['id', 'kind', 'path', 'title']);
}));

test('links are read as Obsidian writes them, and anything else is dropped', () => setup(async ({ index, save }) => {
  const targets = ['Heading', 'Block', 'Embed', 'Deep', 'Coded', 'Spanned', 'Angle', 'Parens (2)', 'Titled', 'Root', 'Plain'];
  for (const t of targets) await save(`Knowledge/Sub/${t}.md`, '');
  await save('Projects/Print shop/Project.md', '', project('Print shop'));
  await save('System/Hidden.md', '[[Heading]]'); await save('Tools/T.md', ''); await save('Agents/X.md', '[[Heading]]');
  await save('Knowledge/Sub/Me.md', [
    '[[Heading#Part]] [[Block^b1]] ![[Embed]] [[Sub/Deep]] [[Heading]] [[Print shop]] [[Me]] [[#Part]] [[Hidden]] [[Nobody]]',
    '```md', '[[Coded]]', '```', 'and `[[Spanned]]` too',
    '[a](<Angle.md>) [b](Parens%20(2).md) [c](Titled.md "A title") [d](Knowledge/Sub/Root.md) [e](Plain)',
    '[f](https://x.test/Coded.md) [g](mailto:a@b.c) [h](#heading) [i](Bad%ZZ.md) [j](../../../outside.md) [k](pic.png)',
  ].join('\n'));
  const map = buildMap(index), to = map.links.filter(l => map.nodes[l[0]].path === 'Knowledge/Sub/Me.md' && l[2] === 'linked').map(l => map.nodes[l[1]].title).sort();
  assert.deepEqual(to, ['Angle', 'Block', 'Deep', 'Embed', 'Heading', 'Parens (2)', 'Plain', 'Print shop', 'Root', 'Titled']);
  assert.equal(map.links.length, to.length + 1, 'only the project is joined twice (it is also named), and twins count once');
  assert.ok(!map.nodes.some(n => /^(System|Tools|Agents)\//.test(n.path)));
}));

test('a wiki link prefers its own folder, then the shortest path', () => setup(async ({ index, save }) => {
  await save('Knowledge/Plan.md', ''); await save('Projects/Print shop/Plan.md', ''); await save('Projects/Print shop/Notes.md', '[[plan]]');
  await save('Briefings/Daily/d.md', '[[Plan]] and [[Print shop/Plan]]');
  const map = buildMap(index);
  assert.deepEqual(why(map, 'Projects/Print shop/Notes.md', 'Projects/Print shop/Plan.md'), ['linked']);
  assert.deepEqual(why(map, 'Briefings/Daily/d.md', 'Knowledge/Plan.md'), ['linked']);
  assert.deepEqual(why(map, 'Briefings/Daily/d.md', 'Projects/Print shop/Plan.md'), ['linked']);
}));

test('odd names and malformed citations never break the map', () => setup(async ({ index, save }) => {
  for (const [i, name] of ['Al "Ace" Diaz', '*', '🙂', 'C++ (x', '', '"', 'NEAR('].entries()) await save(`People/p${i}.md`, '', person(name));
  await save('Knowledge/A.md', 'Al "Ace" Diaz said *hi* 🙂 "');
  const cite = (id: string, turns: unknown) => save(`Chats/${id}.md`, '', { turns });
  await cite('a', 'no'); await cite('b', [null, { sources: 'x' }, { sources: [null, { lib: 'Wikipedia', t: 'A', ref: 'Knowledge/A.md' }, { lib: 'Vault', ref: 5 }] }]);
  const map = buildMap(index);
  assert.deepEqual(map.links.map(l => [map.nodes[l[0]].path, map.nodes[l[1]].path, l[2]]), [['Knowledge/A.md', 'People/p0.md', 'mentions']]);
}));

test('a note full of brackets and backticks is read quickly', () => {
  const start = performance.now();
  for (const text of ['`'.repeat(50_000), '['.repeat(50_000), '[a]('.repeat(20_000), '` `` '.repeat(10_000), '](a(b'.repeat(10_000), '[[a'.repeat(20_000)]) linksIn({ path: 'a.md', fm: {} as never, body: text });
  assert.ok(performance.now() - start < 1500, `took ${Math.round(performance.now() - start)} ms`);
});

test('corrections hide a wrong mention, join two notes, undo, and live in the vault', () => setup(async ({ vault, index, save }) => {
  await save('People/Marcus Lee.md', '', person('Marcus Lee')); await save('Knowledge/A.md', 'Lunch with Marcus Lee.'); await save('Knowledge/B.md', '');
  const fixes = createMapFixes(vault), map = async () => buildMap(index, await fixes.read());
  const has = (m: MapView, why: string) => m.links.filter(l => l[2] === why).map(l => [m.nodes[l[0]].path, m.nodes[l[1]].path]);
  assert.deepEqual(has(await map(), 'mentions'), [['Knowledge/A.md', 'People/Marcus Lee.md']]);
  await fixes.act({ action: 'hide', from: 'People/Marcus Lee.md', to: 'Knowledge/A.md' }); await fixes.act({ action: 'join', from: 'Knowledge/A.md', to: 'Knowledge/B.md' });
  const m = await map(); assert.deepEqual(has(m, 'mentions'), []); assert.equal(m.hidden.length, 1); assert.deepEqual(has(m, 'added'), [['Knowledge/A.md', 'Knowledge/B.md']]);
  assert.equal((await vault.read('System/Intelligence/map-corrections.md')).fm.sensitivity, 'local');
  await fixes.act({ action: 'show', from: 'Knowledge/A.md', to: 'People/Marcus Lee.md' }); await fixes.act({ action: 'part', from: 'Knowledge/B.md', to: 'Knowledge/A.md' });
  const back = await map(); assert.equal(has(back, 'mentions').length, 1); assert.equal(has(back, 'added').length, 0);
  await assert.rejects(fixes.act({ action: 'join', from: 'Knowledge/A.md', to: 'Knowledge/Gone.md' }), /gone/); await assert.rejects(fixes.act({ action: 'join', from: '../x.md', to: 'Knowledge/A.md' }));
}));
