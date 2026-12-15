import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { commitments } from '../src/briefing/commitments.ts';

test('open commitments are sourced, ordered by due date and limited to the checklist line', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'h-commitments-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout();
  const write = (folder: string, body: string) => vault.write(folder + '/Work.md', {
    id: folder, type: folder.toLowerCase(), sensitivity: 'local', source: { kind: 'service', ref: folder.toLowerCase() + ':a' },
  }, body);
  await write('Reminders', '- [ ] Call Alex (due 2026-09-02 15:25, high)\n  private detail\n  - [ ] quoted example\n- [x] Already done');
  await write('Todoist', '- [ ] Send draft (due 2026-09-01)\n- [ ] Someday');
  const result = await commitments(vault, [{ title: 'Lab notes', body: '- [ ] I promised Jess slides\n- [x] Old promise', provenance: { ref: 'Spaces/Lab/Notes.md' } }]);
  assert.deepEqual(result.items.map(r => r.title), ['Send draft', 'Call Alex', 'I promised Jess slides', 'Someday']);
  assert.equal(result.items[1].due, '2026-09-02 15:25');
  assert.equal(result.items[1].path, 'Reminders/Work.md');
  assert.doesNotMatch(JSON.stringify(result), /private detail|Already done|quoted example|Old promise/);
  await write('Todoist', '- [x] Send draft');
  assert.deepEqual((await commitments(vault, [])).items.map(r => r.title), ['Call Alex']);
});

test('a failed source is marked unavailable, without exposing internal error details', async () => {
  const result = await commitments({ list: async folder => { if (folder === 'Reminders') throw Error('private path'); return []; } }, []);
  assert.deepEqual(result, { items: [], unavailable: ['Reminders'] });
});
