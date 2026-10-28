import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { startServer } from '../src/server.ts';
import { createPolicy } from '../src/policy.ts';
import { Client, Authenticator } from './helpers/authenticator.ts';

const fm = (id: string) => ({ id, title: 'A safe title', type: 'note', sensitivity: 'local' as const, source: { kind: 'user' as const, ref: 'test' } });
test('FTS indexes every vault markdown body, safely prefixes tokens and rebuilds a disposable cache', async () => {
  const work = await mkdtemp(join(tmpdir(), 'search-'));
  try {
    const vault = new Vault(join(work, 'vault')); await vault.ensureLayout();
    const log = new EventLog(vault), index = new Index(':memory:');
    for (let i = 0; i < 10; i++) await vault.write(`Pillars/Financial/${i}.md`, fm(String(i)), 'Treasury axolotl <script>unsafe</script> savings');
    await vault.write('System/Planning.md', fm('system'), 'Unique system mnemonic');
    await index.rebuild(vault, log);
    assert.equal(index.search('axolotl').length, 8);
    assert.equal(index.search('axolo')[0].folder, 'Pillars/Financial');
    assert.match(index.search('axolotl')[0].snippet, /axolotl/);
    assert.equal(index.search('system mnemonic')[0].path, 'System/Planning.md');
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
