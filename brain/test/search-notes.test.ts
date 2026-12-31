import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, unlink, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { searchFilter, searchNotes } from '../src/search-notes.ts';
import { searchRecords } from '../src/search-records.ts';

const params = (s: string) => new URLSearchParams(s);

test('notes are filtered by who they are about, their real level and the file’s own date', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'search-notes-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')), index = new Index(':memory:'); await vault.ensureLayout();
  const put = (path: string, sensitivity: 'local' | 'summary' | 'cloud', body: string, more = {}) => vault.write(path, { id: path.split('/').at(-1)!.slice(0, -3), type: 'note', sensitivity, source: { kind: 'user', ref: 'fixture' }, ...more }, body);
  await put('People/mira.md', 'local', 'Met at the print shop', { type: 'person', name: 'Mira Vale', circle: 'Friends', cadence: 14 });
  await put('Knowledge/a.md', 'cloud', 'Mira Vale runs the print shop');
  await put('Knowledge/b.md', 'cloud', 'The print shop on Main Street');
  await put('Pillars/Financial/c.md', 'cloud', 'Mira Vale paid the print shop');   // the folder is stricter than the note
  await put('Projects/Atlas/Project.md', 'cloud', 'Plan', { type: 'project', name: 'Atlas' });
  await put('Projects/Atlas/Notes/paper.md', 'cloud', 'Paper weights');
  await put('Projects/Atlas two/Project.md', 'cloud', 'Another plan', { type: 'project', name: 'Atlas two' });
  await put('Knowledge/gone.md', 'cloud', 'print shop, deleted since');
  for (let i = 0; i < 20; i++) await put(`Pillars/Wellness/${i}.md`, 'local', 'print shop print shop print shop');
  await index.rebuild(vault, new EventLog(vault));
  await unlink(await vault.resolve('Knowledge/gone.md'));
  await utimes(await vault.resolve('Knowledge/b.md'), new Date(2026, 0, 2), new Date(2026, 0, 2));
  const d = { index, vault }, paths = async (q: string, s: string, fixes?: any) => (await searchNotes(q, searchFilter(params(s), index)!, { ...d, fixes })).map(n => n.path).sort();
  const mira = 'about=person:mira';
  assert.deepEqual(await paths('print shop', 'level=cloud'), ['Knowledge/a.md', 'Knowledge/b.md'], 'found past twenty better matches; a private folder wins; a missing note never passes');
  assert.deepEqual(await paths('print shop', mira), ['Knowledge/a.md', 'People/mira.md', 'Pillars/Financial/c.md']);
  assert.deepEqual(await paths('', mira + '&level=local'), ['People/mira.md', 'Pillars/Financial/c.md']);
  assert.deepEqual(await paths('print shop', 'level=cloud&since=' + new Date(2026, 0, 3).toISOString()), ['Knowledge/a.md']);
  assert.deepEqual(await paths('', mira, { hidden: [['Knowledge/a.md', 'People/mira.md']], added: [['Knowledge/b.md', 'People/mira.md']] }), ['Knowledge/b.md', 'People/mira.md', 'Pillars/Financial/c.md'], 'corrections on the Map count here');
  const atlas = { kind: 'project' as const, id: 'atlas', name: 'Atlas', path: 'Projects/Atlas/Project.md' };
  assert.deepEqual((await searchNotes('', { about: atlas }, d)).map(n => n.path).sort(), ['Projects/Atlas/Notes/paper.md', 'Projects/Atlas/Project.md'], 'a project is its folder');
  assert.equal(searchFilter(params('q=x'), index), undefined);
  for (const bad of ['about=person:nobody', 'about=chat:x', 'level=secret', 'since=soon']) assert.throws(() => searchFilter(params(bad), index), { status: 400 });
});

test('records follow the same filters, and a linked mission brings its tasks', () => {
  const at = '2026-10-01T09:00:00Z', mission = (id: string, title: string, links: object[]) => ({ id, title, status: 'active', objective: '', description: '', criteria: '', updatedAt: at, links,
    tasks: [{ id: 't', title: 'Order paper', description: '', evidence: '', reason: '', state: 'todo', due: '' }], decisions: [] });
  const d = { missions: [mission('m1', 'Print run', [{ type: 'project', ref: 'atlas' }]), mission('m2', 'Will power', [])] as any, memories: [{ id: 'k', topic: 'Will', text: 'Likes tea', updated: '2026-12-01T09:00:00Z', sensitivity: 'cloud' }] as any,
    activity: [{ at, kind: 'Job', title: 'Ask if Willow will come', source: 'Reader / Atlas', href: '#/x', jobId: 'job-1' }], logLevel: 'cloud' as const };
  const atlas = { kind: 'project' as const, id: 'atlas', name: 'Atlas', path: 'Projects/atlas.md' }, will = { kind: 'person' as const, id: 'will', name: 'Will', path: 'People/will.md' };
  const got = (q: string, f: object) => searchRecords(q, d, 40, f).map(r => `${r.type}: ${r.title}`).sort();
  assert.deepEqual(got('', { about: atlas }), ['Agent work: Ask if Willow will come', 'Mission: Print run', 'Task: Order paper']);
  assert.deepEqual(got('paper', { about: atlas }), ['Task: Order paper']);
  assert.deepEqual(got('', { about: will }), ['Memory: Will', 'Mission: Will power'], 'a name is a whole word, written as a name');
  assert.deepEqual(got('', { about: atlas, level: 'cloud' }), ['Agent work: Ask if Willow will come']);
  assert.deepEqual(got('will', { since: Date.parse('2026-11-01') }), ['Memory: Will']);
  assert.deepEqual(got('', {}), []);
});
