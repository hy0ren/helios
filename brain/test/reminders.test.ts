import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { NeedsSignIn } from '../src/connectors/base.ts';
import { createReminders } from '../src/connectors/reminders.ts';

async function fixture(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-reminders-')); await chmod(dir, 0o700);
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  t.after(() => rm(dir, { recursive: true, force: true }));
  return vault;
}
const exported = (lists: any[], reminders: any[]) => JSON.stringify({ lists, reminders });

test('each list becomes one read-only note: open first by due date, then done this week', async t => {
  const vault = await fixture(t);
  let out = exported([{ id: 'L1', name: 'Errands' }, { id: 'L2', name: 'Race/prep' }], [
    { listId: 'L1', title: 'Pick up bib', due: '2026-12-02T09:00', completed: false, priority: 1, notes: 'Bring ID\nand waiver' },
    { listId: 'L1', title: 'Buy gels', due: '2026-11-30', completed: false, priority: 0, notes: '' },
    { listId: 'L1', title: 'Call Mom', completed: true, completedAt: '2026-11-27T18:00', priority: 0 },
    { listId: 'L1', title: 'Undated but done', completed: true, priority: 0 },
    { listId: 'gone', title: 'Orphan' }, { listId: 'L1', title: '  ' }]);
  const r = createReminders({ run: async () => out });
  await r.definition.sync({ vault } as any);
  const errands = await vault.read('Reminders/Errands.md');
  assert.equal(errands.fm.sensitivity, 'summary'); assert.equal(errands.fm.open, 2); assert.equal(errands.fm.source.ref, 'reminders:L1');
  assert.match(errands.body, /- \[ \] Buy gels \(due 2026-11-30\)\n- \[ \] Pick up bib \(due 2026-12-02 09:00, high\)\n  Bring ID\n  and waiver/);
  assert.match(errands.body, /## Done this week\n\n- \[x\] Call Mom \(done 2026-11-27\)\n- \[x\] Undated but done\n/);
  assert.match((await vault.read('Reminders/Race-prep.md')).body, /Nothing open\./, 'a slash in a list name never makes a folder');

  // Unchanged lists are not rewritten; a deleted list's note goes; Daniel's own note in the folder stays.
  await vault.write('Reminders/Mine.md', { id: 'mine', type: 'note', sensitivity: 'summary', source: { kind: 'user', ref: 'mine' } }, 'my own\n');
  const before = errands.fm.updated;
  out = exported([{ id: 'L1', name: 'Errands' }], JSON.parse(out).reminders);
  await new Promise(r => setTimeout(r, 5)); await r.definition.sync({ vault } as any);
  assert.equal((await vault.read('Reminders/Errands.md')).fm.updated, before);
  assert.deepEqual((await vault.list('Reminders')).map(n => n.path).sort(), ['Reminders/Errands.md', 'Reminders/Mine.md']);
});

test('a list named like one of Daniel\'s notes gets its own file instead of overwriting it', async t => {
  const vault = await fixture(t);
  await vault.write('Reminders/Errands.md', { id: 'mine', type: 'note', sensitivity: 'summary', source: { kind: 'user', ref: 'mine' } }, 'my own\n');
  await createReminders({ run: async () => exported([{ id: 'L1', name: 'Errands' }], []) }).definition.sync({ vault } as any);
  assert.equal((await vault.read('Reminders/Errands.md')).body, 'my own\n');
  assert.equal((await vault.list('Reminders')).length, 2);
});

test('missing helper names the build script; denied access says how to grant it; bad output is rejected', async () => {
  await assert.rejects(createReminders({ run: async () => { throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }); } }).read(), /tools\/reminders\/build\.sh/);
  await assert.rejects(createReminders({ run: async () => { throw Object.assign(new Error('exit 3'), { code: 3 }); } }).read(),
    e => e instanceof NeedsSignIn && /^Needs Reminders access: System Settings › Privacy & Security › Reminders/.test(e.need ?? ''));
  await assert.rejects(createReminders({ run: async () => '[]' }).read(), /Reminders export unreadable/);
});
