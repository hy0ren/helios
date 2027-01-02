import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Vault } from '../src/vault.ts';
import { annotateSearchNotes } from '../src/search-metadata.ts';

test('search metadata uses current strictest sensitivity and omits unreadable notes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'search-metadata-'));
  try {
    const vault = new Vault(dir); await vault.ensureLayout();
    await vault.write('Pillars/Financial/example.md', { id:'example', title:'Example', type:'note', sensitivity:'cloud', source:{kind:'user',ref:'fixture'} }, 'fixture');
    const notes = ['Pillars/Financial/example.md', 'missing.md'].map(path => ({path,title:'Example',folder:'',snippet:'fixture'}));
    const found = await annotateSearchNotes(notes, vault);
    assert.equal(found.length, 1); assert.equal(found[0].sensitivity, 'local');
  } finally { await rm(dir, {recursive:true,force:true}); }
});
