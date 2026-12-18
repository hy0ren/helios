import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { startServer } from '../src/server.ts';
import { createPolicy } from '../src/policy.ts';
import { Client, Authenticator } from './helpers/authenticator.ts';

const fm = (id: string) => ({ id, title: 'A safe title', type: 'note', sensitivity: 'local' as const, source: { kind: 'user' as const, ref: 'test' } });
test('FTS indexes every vault markdown body, safely prefixes tokens and rebuilds a disposable cache', async (t) => {
  const work = await mkdtemp(join(tmpdir(), 'search-'));
  try {
    const vault = new Vault(join(work, 'vault')); await vault.ensureLayout();
    const log = new EventLog(vault), index = new Index(':memory:');
    for (let i = 0; i < 10; i++) await vault.write(`Pillars/Financial/${i}.md`, fm(String(i)), 'Treasury axolotl <script>unsafe</script> savings');
    await vault.write('System/Planning.md', { ...fm('system'), title: null }, 'Unique system mnemonic');
    await vault.write('System/Obsolete.md', { ...fm('obsolete'), title: null, name: 'Retired checklist' }, 'Document pending removal');
    const prepare = t.mock.method(DatabaseSync.prototype, 'prepare');
    await index.rebuild(vault, log);
    assert.equal(prepare.mock.calls.filter(call => /^DELETE FROM notes_fts WHERE\b/i.test(call.arguments[0])).length, 0);
    assert.equal(prepare.mock.calls.filter(call => /^INSERT INTO notes_fts\b/i.test(call.arguments[0])).length, 1);
    assert.equal(index.search('axolotl').length, 8);
    assert.equal(index.search('axolo')[0].folder, 'Pillars/Financial');
    assert.equal(index.search('axolo')[0].title, 'A safe title');
    assert.match(index.search('axolotl')[0].snippet, /axolotl/);
    assert.equal(index.search('system mnemonic')[0].path, 'System/Planning.md');
    assert.equal(index.search('system mnemonic')[0].title, 'Planning');
    assert.equal(index.search('retired checklist')[0].title, 'Retired checklist');
    await unlink(await vault.resolve('System/Obsolete.md'));
    await index.rebuild(vault, log);
    assert.equal(index.search('retired checklist').length, 0);
    assert.equal(index.search('system mnemonic').length, 1);
    for (const q of ['', 'a', '"', '***', 'NEAR(', '" OR *']) assert.doesNotThrow(() => index.search(q));
    assert.deepEqual(index.search('a'), []);
    const updated = await vault.write('System/Planning.md', fm('system'), 'Replaced with narwhal');
    index.upsert('notes', { id: 'system', provenance: { ref: updated.path } }, updated);
    assert.equal(index.search('mnemonic').length, 0); assert.equal(index.search('narwhal').length, 1);
    index.remove('notes', 'system'); assert.equal(index.search('narwhal').length, 0);
    await unlink(await vault.resolve('System/Planning.md'));
    await index.rebuild(vault, log); assert.equal(index.search('narwhal').length, 0);
    const fresh = new Index(':memory:'); await fresh.rebuild(vault, log);
    assert.deepEqual(fresh.search('axolotl'), index.search('axolotl'));
  } finally { await rm(work, { recursive: true, force: true }); }
});

test('FTS rebuild bounds concurrent reads and skips failed notes in traversal order', async (t) => {
  const work = await mkdtemp(join(tmpdir(), 'search-batch-'));
  try {
    const vault = new Vault(join(work, 'vault')); await vault.ensureLayout();
    const log = new EventLog(vault), index = new Index(':memory:');
    const first = 'System/00.md', second = 'System/01.md';
    for (let i = 0; i < 20; i++) {
      await vault.write(`System/${String(i).padStart(2, '0')}.md`, fm(String(i)), `Note number ${i}`);
    }
    const read = vault.read.bind(vault);
    const failed: string[] = [];
    let active = 0, peak = 0;
    t.mock.method(vault, 'read', async (path: string) => {
      peak = Math.max(peak, ++active);
      try {
        if (path === second) await Promise.resolve();
        else await new Promise<void>(resolve => setImmediate(resolve));
        if (path === first || path === second) {
          failed.push(path);
          throw new Error('Unreadable note');
        }
        return await read(path);
      } finally { active--; }
    });
    const append = t.mock.method(log, 'append');
    const { skipped } = await index.rebuild(vault, log, 0);
    assert.equal(peak, 16);
    assert.deepEqual(failed, [second, first]);
    assert.deepEqual(skipped, [first, second]);
    assert.deepEqual(append.mock.calls.map(call => call.arguments[0].title), [
      `Skipped unreadable note ${first}`, `Skipped unreadable note ${second}`,
    ]);
    assert.equal(index.search('number 0').length, 0);
    assert.equal(index.search('number 19')[0].path, 'System/19.md');
  } finally { await rm(work, { recursive: true, force: true }); }
});

test('search API is session protected, bounded, short-query empty and preserves notes on library failure', async () => {
  const work = await mkdtemp(join(tmpdir(), 'search-api-')); let server;
  try {
    const vault = new Vault(join(work, 'vault')); await vault.ensureLayout();
    const log = new EventLog(vault), index = new Index(':memory:');
    index.upsertNote(await vault.write('Pillars/Financial/a.md', fm('a'), 'axolotl savings'));
    let broken = false, calls = 0;
    server = await startServer({ config: { vault: work, root: vault.root, port: 0, dataDir: work, owner: '', hosts: [] }, vault, log, index, policy: createPolicy(log), appDir: resolve('app/dist'), knowledge: {
      registry: async () => [], update: async () => {}, search: async () => { calls++; if (broken) throw new Error('offline'); return { results: Array.from({ length: 12 }, (_, i) => ({ id: String(i), t: 'axolotl', s: 'public', lib: 'papers', ref: 'https://example.org' })), offline: [] }; }
    } });
    const client = new Client(server.url, `localhost:${new URL(server.url).port}`);
    assert.equal((await client.get('/api/search?q=axolotl')).status, 401);
    await client.register(new Authenticator());
    assert.equal((await client.get('/api/search?q=axolotl', { 'x-helios-session': '' })).status, 401);
    for (const q of ['', 'a']) assert.deepEqual((await client.get('/api/search?q=' + q)).body, { notes: [], knowledge: [] });
    assert.equal(calls, 0);
    const hit = await client.get('/api/search?q=axolotl'); assert.equal(hit.status, 200); assert.equal(hit.body.notes[0].path, 'Pillars/Financial/a.md'); assert.equal(hit.body.knowledge.length, 8);
    broken = true; const partial = await client.get('/api/search?q=axolotl'); assert.equal(partial.body.notes.length, 1); assert.deepEqual(partial.body.knowledge, []);
  } finally { await server?.close(); await rm(work, { recursive: true, force: true }); }
});
