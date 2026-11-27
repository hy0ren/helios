import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { createInstructions, INSTRUCTIONS_MAX } from '../src/instructions.ts';

test('custom instructions live in System/Instructions.md, trimmed, cloud-level, and validated', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'instructions-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const ins = createInstructions(vault);
  assert.deepEqual(await ins.get(), { text: '' }, 'none yet');
  assert.deepEqual(await ins.set('  Call me Dan. Keep answers short.  '), { text: 'Call me Dan. Keep answers short.' });
  const note = await vault.read('System/Instructions.md');
  assert.equal(note.body.trim(), 'Call me Dan. Keep answers short.'); assert.equal(note.fm.sensitivity, 'cloud');
  assert.deepEqual(await ins.get(), { text: 'Call me Dan. Keep answers short.' });
  await assert.rejects(ins.set(42 as any)); await assert.rejects(ins.set('x'.repeat(INSTRUCTIONS_MAX + 1)));
  assert.deepEqual(await ins.set(''), { text: '' }, 'clearing works');
});
