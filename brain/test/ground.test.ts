import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGround } from '../src/ground.ts';

test('public library grounding ranks lexical relevance and returns three numbered passages', async () => {
  const ground = createGround({ search: async () => ({ offline: [], results: [
    { lib: 'Wikipedia', t: 'Quantum physics', s: 'Quantum physics studies matter', ref: '/kiwix/content/book/Quantum', m: '' },
    { lib: 'Books', t: 'Quantum physics principles', s: 'Matter and energy', ref: 'https://example.org/book', m: '' },
    { lib: 'Science', t: 'Quantum physics', s: 'Experiments', ref: '/kiwix/content/science/Q', m: '' },
    { lib: 'Other', t: 'Quantum physics notes', s: 'History', ref: '/kiwix/content/other/Q', m: '' },
    { lib: 'Vault', t: 'Quantum physics secret', s: 'secret', ref: 'Knowledge/private.md', m: '' },
    { lib: 'Birds', t: 'Birds', s: 'Wings', ref: '/kiwix/content/birds/B', m: '' },
  ] }) });
  const result = await ground('What is quantum physics?');
  assert.equal(result.passages.length, 3); assert.match(result.block, /^Sources\n\[1\] Wikipedia/);
  assert.doesNotMatch(result.block, /secret|Birds/); assert.match(result.block, /\[3\] Science/);
});
test('greetings avoid searches and irrelevant/no-library results give no grounding', async () => {
  let calls = 0;
  const ground = createGround({ search: async () => { calls++; return { offline: ['wiki'], results: [{ lib: 'Wiki', t: 'Birds', s: 'Wings', ref: '/kiwix/content/book/B', m: '' }] }; } });
  assert.deepEqual(await ground('hi'), { passages: [], block: '' }); assert.equal(calls, 0);
  assert.deepEqual(await ground('Explain quantum physics'), { passages: [], block: '' });
});

test('natural-language factual questions retrieve through real public FTS Knowledge', async t => {
  const { mkdtemp, mkdir, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { DatabaseSync } = await import('node:sqlite');
  const { Knowledge } = await import('../src/knowledge.ts'); const { Vault } = await import('../src/vault.ts');
  const dir = await mkdtemp(join(tmpdir(), 'ground-fts-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const root = join(dir, 'libraries'); await mkdir(root);
  const db = new DatabaseSync(join(root, 'papers.db'));
  db.exec('CREATE VIRTUAL TABLE entries USING fts5(id UNINDEXED, title, body, ref UNINDEXED)');
  db.prepare('INSERT INTO entries VALUES (?, ?, ?, ?)').run('quantum', 'Quantum physics', 'Quantum physics studies matter', 'https://example.org/paper'); db.close();
  const knowledge = await Knowledge.create(vault, { root });
  assert.equal((await knowledge.search('What is quantum physics?')).results.length, 0, 'raw question demonstrates AND-token retrieval mismatch');
  const result = await createGround(knowledge)('What is quantum physics?');
  assert.equal(result.passages.length, 1); assert.equal(result.passages[0].t, 'Quantum physics'); assert.match(result.block, /^Sources\n\[1\]/);
});
