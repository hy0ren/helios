import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { NeedsSignIn } from '../src/connectors/base.ts';
import { createAppleNotes, notesText } from '../src/connectors/apple-notes.ts';

async function fixture(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-notes-')); await chmod(dir, 0o700);
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  t.after(() => rm(dir, { recursive: true, force: true }));
  return vault;
}

test('notes HTML becomes plain text with bullets and decoded entities', () => {
  assert.equal(notesText('<div><h1>Trip</h1></div><div>Pack &amp; go&nbsp;now<br></div><ul><li>Tent</li><li>Stove &#x2615;</li></ul>'), 'Trip\n\nPack & go now\n\n- Tent\n- Stove ☕\n');
});

test('notes sync as local-only copies; only changed bodies are fetched; locked and removed notes go', async t => {
  const vault = await fixture(t);
  const seen: any[] = [];
  let list: any[] = [
    { id: 'x-coredata://1', folder: 'Ideas', title: 'Shop names', modified: '2026-11-20T10:00:00.000Z', locked: false, body: '<div>Solace</div>' },
    { id: 'x-coredata://2', folder: 'Private', title: 'Codes', modified: '2026-11-21T10:00:00.000Z', locked: true },
  ];
  const run = async (known: string) => { seen.push(JSON.parse(known)); return JSON.stringify(list.map(n => seen.at(-1)[n.id] === n.modified ? { ...n, body: undefined } : n)); };
  const notes = createAppleNotes({ run });
  await notes.definition.sync({ vault } as any);
  const [copy] = await vault.list('Apple Notes');
  assert.equal(copy.path, 'Apple Notes/Shop names.md'); assert.equal(copy.fm.sensitivity, 'local'); assert.equal(copy.fm.folder, 'Ideas');
  assert.equal(copy.body, 'Solace\n'); assert.equal((await vault.list('Apple Notes')).length, 1, 'a locked note is never copied');

  await notes.definition.sync({ vault } as any);
  assert.deepEqual(seen.at(-1), { 'x-coredata://1': '2026-11-20T10:00:00.000Z' }, 'the brain says what it already holds');
  assert.equal((await vault.read('Apple Notes/Shop names.md')).body, 'Solace\n', 'an unchanged note keeps its body without a fetch');

  list = [];
  await notes.definition.sync({ vault } as any);
  assert.deepEqual(await vault.list('Apple Notes'), []);
});

test('no Automation permission needs sign-in with how to grant it; other failures stay generic', async t => {
  const vault = await fixture(t);
  await assert.rejects(createAppleNotes({ run: async () => { throw Object.assign(new Error('exit 1'), { stderr: 'execution error: Not authorized to send Apple events to Notes. (-1743)' }); } }).definition.sync({ vault } as any),
    e => e instanceof NeedsSignIn && /^Needs Automation access/.test(e.need ?? ''));
  await assert.rejects(createAppleNotes({ run: async () => { throw new Error('boom /Users/x') ; } }).definition.sync({ vault } as any), /^Error: Apple Notes export failed$/);
  await assert.rejects(createAppleNotes({ run: async () => '{}' }).definition.sync({ vault } as any), /Apple Notes export unreadable/);
});
