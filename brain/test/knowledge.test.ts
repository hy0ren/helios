import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Knowledge } from '../src/knowledge.ts';
import { Vault } from '../src/vault.ts';
import catalog from '../../tools/knowledge/catalog.json' with { type: 'json' };

function database(path: string, title = 'Quantum title') {
  const db = new DatabaseSync(path);
  db.exec('CREATE VIRTUAL TABLE entries USING fts5(id UNINDEXED, title, body, ref UNINDEXED)');
  const insert = db.prepare('INSERT INTO entries VALUES (?, ?, ?, ?)');
  insert.run('1', title, 'A paper', 'https://arxiv.org/abs/1');
  insert.run('2', 'Other paper', 'Quantum research', 'https://arxiv.org/abs/2');
  insert.run('3', 'Third paper', 'Quantum physics', 'https://arxiv.org/abs/3'); db.close();
}
async function fixture(t: any, opts: object = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'knowledge-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const root = join(dir, 'libraries'); await mkdir(root);
  const knowledge = await Knowledge.create(vault, { root, fetch: async () => new Response('', { status: 500 }), ...opts });
  return { dir, vault, root, knowledge };
}
test('seven real registry rows persist with unknown metadata and absent status', async t => {
  const { knowledge, vault } = await fixture(t);
  const rows = await knowledge.registry();
  assert.deepEqual(rows.filter(r => !r.suggested).map(r => r.id), ['wikipedia', 'stackoverflow', 'wikimed', 'gutenberg', 'devdocs', 'papers', 'osm']);
  assert.ok(rows.every(r => r.sizeGB === null && r.updated === null && r.status === 'not installed'));
  assert.equal((await vault.read('System/Knowledge.md')).fm.libraries.length, rows.length);
});
test('weighted title FTS survives missing Kiwix and safely quotes punctuation', async t => {
  const { knowledge, root } = await fixture(t); database(join(root, 'papers.db'));
  await writeFile(join(root, 'wikipedia.zim'), 'ZIM\x04test');
  await writeFile(join(root, 'library.xml'), '<library><book path="wikipedia.zim" name="book"/></library>');
  const found = await knowledge.search('Quantum');
  assert.equal(found.results[0].t, 'Quantum title'); assert.ok(found.offline.includes('wikipedia'));
  assert.equal((await knowledge.search('"Quantum" OR *', { libs: ['papers'] })).results.length, 0);
});
test('RSS uses item titles, nested markup/entities, valid article refs and no fabricated score', async t => {
  const xml = '<rss><channel><title>Channel</title><item><title>Water &amp; life</title><link>/content/book/A/Water</link><description>Clean <b>water &amp; air</b> today.</description><book><title>Book title</title></book></item><item><title>Unsafe</title><link>https://evil.test/x</link></item><item><title>No snippet</title><link>http://127.0.0.1:4110/content/book/A/Other</link></item></channel></rss>';
  let url = '';
  const { knowledge, root } = await fixture(t, { fetch: async (u: string) => { url = String(u); return new Response(xml); } });
  await writeFile(join(root, 'wikipedia.zim'), 'ZIM\x04test');
  await writeFile(join(root, 'library.xml'), '<library><book path="wikipedia.zim" name="book"/></library>');
  const found = await knowledge.search('water', { libs: ['wikipedia'] });
  assert.equal(new URL(url).searchParams.get('books.name'), 'book');
  assert.deepEqual(found.results.map(r => [r.t, r.s, r.ref]), [['Water & life', 'Clean water & air today.', '/kiwix/content/book/A/Water'], ['No snippet', '', '/kiwix/content/book/A/Other']]);
});
test('update preserves old search until complete, verifies DB, serializes and cleans failures', async t => {
  let finish!: () => void; let started!: () => void;
  const ready = new Promise<void>(r => started = r); const gate = new Promise<void>(r => finish = r);
  const { knowledge, root } = await fixture(t, { download: async (_id: string, path: string) => { database(path, 'Quantum replacement'); started(); await gate; } });
  database(join(root, 'papers.db'));
  const updating = knowledge.update('papers'); await ready;
  assert.equal((await knowledge.search('Quantum', { libs: ['papers'] })).results[0].t, 'Quantum title');
  finish(); await updating;
  assert.equal((await knowledge.search('Quantum', { libs: ['papers'] })).results[0].t, 'Quantum replacement');
  const broken = await Knowledge.create((await fixture(t)).vault, { root, download: async (_id, path) => { await writeFile(path, 'partial'); throw new Error('failed download'); } });
  await assert.rejects(broken.update('papers'), /failed download/);
  assert.equal((await knowledge.search('Quantum', { libs: ['papers'] })).results[0].t, 'Quantum replacement');
});
test('registry rejects unsafe paths and realpath escapes', async t => {
  const { vault, root, dir } = await fixture(t);
  const note = await vault.read('System/Knowledge.md'); note.fm.libraries[0].file = '../escape.zim';
  await vault.write(note.path, note.fm, '');
  await assert.rejects(Knowledge.create(vault, { root }), /library path/i);
  note.fm.libraries[0].file = 'wikipedia.zim'; await vault.write(note.path, note.fm, '');
  await writeFile(join(dir, 'escape.zim'), 'outside'); await symlink(join(dir, 'escape.zim'), join(root, 'wikipedia.zim'));
  await assert.rejects(Knowledge.create(vault, { root }), /library path/i);
});

test('knowledge routes protect registry, query and update with full session guard', async t => {
  const { knowledge, vault, root, dir } = await fixture(t, { download: async (_id: string, path: string) => database(path) });
  const { EventLog } = await import('../src/log.ts'); const { Index } = await import('../src/index-db.ts');
  const { createPolicy } = await import('../src/policy.ts'); const { startServer } = await import('../src/server.ts');
  const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const log = new EventLog(vault); const index = new Index(join(dir, 'index.db'));
  const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'test');
  const server = await startServer({ vault, log, index, policy: createPolicy(log), appDir, knowledge, config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] } }); t.after(() => server.close());
  for (const path of ['/api/knowledge', '/api/knowledge?q=Quantum', '/api/knowledge/papers/update']) {
    const res = await fetch(server.url + path, { method: path.endsWith('update') ? 'POST' : 'GET', headers: { origin: server.url } }); assert.equal(res.status, 401);
  }
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`); await client.register(new Authenticator());
  assert.ok((await client.get('/api/knowledge')).body.filter((l: any) => !l.suggested).length === 7);
  assert.equal((await client.post('/api/knowledge/papers/update')).status, 200);
  assert.equal((await client.get('/api/knowledge?q=Quantum')).body.results[0].t, 'Quantum title');
  assert.equal((await client.post('/api/knowledge/nope/update')).status, 404);
  assert.equal((await client.get('/api/knowledge/papers/update')).status, 405);
  assert.equal((await fetch(server.url + '/api/knowledge', { headers: { cookie: client.cookie } })).status, 401);
});

test('failed verification preserves old DB and removes owned staging', async t => {
  const { knowledge, root } = await fixture(t, { download: async (_id: string, path: string) => writeFile(path, 'broken sqlite') });
  database(join(root, 'papers.db')); await assert.rejects(knowledge.update('papers'));
  assert.equal((await knowledge.search('Quantum', { libs: ['papers'] })).results[0].t, 'Quantum title');
  assert.deepEqual(await readdir(root), ['papers.db']);
});
test('ZIM refresh preserves other books, derives served name and replaces old entry', async t => {
  const { knowledge, root } = await fixture(t, {
    download: async (_id: string, path: string) => writeFile(path, Buffer.from([0x5a, 0x49, 0x4d, 0x04, 1])),
    command: async (exe: string, args: string[]) => {
      assert.equal(exe, 'kiwix-manage'); assert.equal(args[1], 'add');
      const old = await readFile(args[0], 'utf8'); assert.ok(!old.includes('old-book'));
      await writeFile(args[0], old.replace('</library>', '<book path="' + args[2] + '" name="new-book"/></library>'));
    }, fetch: async () => new Response('<rss><channel/></rss>'),
  });
  await writeFile(join(root, 'wikipedia.zim'), 'old');
  await writeFile(join(root, 'library.xml'), '<library><book path="wikipedia.zim" name="old-book"/><book path="gutenberg.zim" name="other-book"/></library>');
  await knowledge.update('wikipedia');
  const source = await readFile(join(root, 'library.xml'), 'utf8');
  assert.ok(source.includes('other-book') && source.includes('new-book') && !source.includes('.part-'));
  assert.equal((await knowledge.search('water', { libs: ['wikipedia'] })).offline.length, 0);
});

test('concurrent updates for one library run sequentially', async t => {
  let active = 0, peak = 0, calls = 0;
  const { knowledge } = await fixture(t, { download: async (_id: string, path: string) => {
    active++; peak = Math.max(active, peak); calls++;
    await new Promise(r => setTimeout(r, 10)); database(path); active--;
  } });
  await Promise.all([knowledge.update('papers'), knowledge.update('papers')]);
  assert.equal(calls, 2); assert.equal(peak, 1);
});

test('XML publication failure restores archive, XML and old search', async t => {
  let rootPath = '';
  const { knowledge, root } = await fixture(t, {
    download: async (_id: string, path: string) => writeFile(path, Buffer.from([0x5a, 0x49, 0x4d, 0x04, 2])),
    command: async (_exe: string, args: string[]) => writeFile(args[0], '<library><book path="' + args[2] + '" name="new-book"/></library>'),
    publish: async (source: string, destination: string) => {
      if (destination === join(rootPath, 'library.xml') && source.includes('.part-')) throw new Error('XML publication denied');
      await (await import('node:fs/promises')).rename(source, destination);
    },
    fetch: async (url: string) => {
      const book = new URL(url).searchParams.get('books.name');
      return new Response(book === 'old-book' ? '<rss><channel><item><title>Old result</title><link>/content/old-book/A/Old</link></item></channel></rss>' : '', { status: book === 'old-book' ? 200 : 500 });
    },
  }); rootPath = root;
  await writeFile(join(root, 'wikipedia.zim'), 'old archive');
  const oldXML = '<library><book path="wikipedia.zim" name="old-book"/></library>';
  await writeFile(join(root, 'library.xml'), oldXML);
  await assert.rejects(knowledge.update('wikipedia'), /XML publication denied/);
  assert.equal(await readFile(join(root, 'wikipedia.zim'), 'utf8'), 'old archive');
  assert.equal(await readFile(join(root, 'library.xml'), 'utf8'), oldXML);
  assert.equal((await knowledge.search('old', { libs: ['wikipedia'] })).results[0].t, 'Old result');
  assert.deepEqual((await readdir(root)).sort(), ['library.xml', 'wikipedia.zim']);
});
test('registry publication failure restores old database, persisted and in-memory metadata', async t => {
  const { knowledge, root, vault } = await fixture(t, { download: async (_id: string, path: string) => database(path, 'Quantum new') });
  database(join(root, 'papers.db'));
  const before = (await knowledge.registry()).find(l => l.id === 'papers');
  const registryPath = await vault.resolve('System/Knowledge.md'); const oldRegistry = await readFile(registryPath, 'utf8');
  vault.hooks.beforeRename = async path => { if (path === registryPath) throw new Error('Registry publication denied'); };
  await assert.rejects(knowledge.update('papers'), /Registry publication denied/);
  assert.equal((await knowledge.search('Quantum', { libs: ['papers'] })).results[0].t, 'Quantum title');
  assert.deepEqual((await knowledge.registry()).find(l => l.id === 'papers'), before);
  assert.equal(await readFile(registryPath, 'utf8'), oldRegistry);
  assert.deepEqual(await readdir(root), ['papers.db']);
});

test('failed rollback retains recovery backup rather than deleting old bytes', async t => {
  const { knowledge, root, vault } = await fixture(t, {
    download: async (_id: string, path: string) => database(path, 'Quantum new'),
    publish: async (source: string, destination: string) => {
      if (source.includes('.backup-')) throw new Error('Rollback denied');
      await (await import('node:fs/promises')).rename(source, destination);
    },
  });
  database(join(root, 'papers.db'));
  vault.hooks.beforeRename = async () => { throw new Error('Registry denied'); };
  await assert.rejects(knowledge.update('papers'), /rollback failed, recovery files retained/);
  const backup = (await readdir(root)).find(file => file.startsWith('papers.db.backup-'));
  assert.ok(backup);
  const db = new DatabaseSync(join(root, backup), { readOnly: true });
  try { assert.equal(db.prepare('SELECT title FROM entries WHERE id = ?').get('1')?.title, 'Quantum title'); }
  finally { db.close(); }
});
test('update crosses actual fetch.sh staged-output contract with fake acquisition executables', async t => {
  const { execFile } = await import('node:child_process'); const { promisify } = await import('node:util');
  const dir = await mkdtemp(join(tmpdir(), 'knowledge-cli-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'libraries'); const curl = join(dir, 'curl'); const manage = join(dir, 'kiwix-manage');
  await mkdir(root);
  await writeFile(curl, `#!${process.execPath}\nimport {writeFileSync} from 'node:fs'; const args=process.argv.slice(2); if(args.includes('--head')) console.log('HTTP/2 200\\r\\nContent-Length: 8\\r\\n'); else if(args.includes('--output')) writeFileSync(args[args.indexOf('--output')+1],Buffer.from([90,73,77,4,0,0,0,0])); else console.log('<a href="wikipedia_en_all_maxi_2026-10.zim">fixture</a>');\n`, { mode: 0o700 });
  await writeFile(manage, `#!${process.execPath}\nimport {writeFileSync,readFileSync,existsSync} from 'node:fs'; const args=process.argv.slice(2); const old=existsSync(args[0])?readFileSync(args[0],'utf8'):'<library></library>'; writeFileSync(args[0],old.replace('</library>','<book id="fixture" name="served-fixture" path="'+args[2]+'"/></library>'));\n`, { mode: 0o700 });
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const calls: string[][] = [];
  const knowledge = await Knowledge.create(vault, { root,
    command: async (executable, args) => {
      calls.push([executable, ...args]);
      await promisify(execFile)(executable === 'kiwix-manage' ? manage : executable, args, { env: { ...process.env, CURL: curl, KIWIX_MANAGE: manage, HELIOS_KNOWLEDGE_DIR: root } });
    },
    fetch: async (url: string) => {
      assert.equal(new URL(url).searchParams.get('books.name'), 'served-fixture');
      return new Response('<rss><channel><item><title>Fixture article</title><link>/content/served-fixture/A/Fixture</link></item></channel></rss>');
    },
  });
  await writeFile(join(root, 'wikipedia.zim'), 'old');
  await knowledge.update('wikipedia');
  assert.ok(calls[0][1].endsWith('/tools/knowledge/fetch.sh')); assert.equal(calls[0][3], '--output'); assert.equal(calls[0][5], '--yes');
  assert.deepEqual(await readFile(join(root, 'wikipedia.zim')), Buffer.from([90, 73, 77, 4, 0, 0, 0, 0]));
  assert.equal((await knowledge.search('fixture', { libs: ['wikipedia'] })).results[0].t, 'Fixture article');
  assert.ok((await readdir(root)).every(file => !file.includes('.part-') && !file.includes('.backup-')));
});

test('suggested libraries are offered with a reason and size, and stay out of search until added', async t => {
  const { knowledge, root } = await fixture(t);
  const rows = await knowledge.registry(), physics = rows.find(r => r.id === 'se-physics')!;
  assert.ok(rows.filter(r => r.suggested).length >= 25);
  assert.ok(physics.group && physics.why && physics.downloadGB > 0); assert.equal(physics.status, rows.find(r => r.id === 'wikipedia')!.status, 'not installed yet');
  const found = await knowledge.search('water');
  assert.ok(found.offline.includes('wikipedia'), 'a core library that is missing is still reported');
  assert.ok(!found.offline.includes('se-physics'), 'a suggestion you never added is not an outage');
  await writeFile(join(root, 'se-physics.zim'), 'ZIM\x04test');
  assert.ok((await knowledge.search('water')).offline.includes('se-physics'), 'once installed it is expected to answer');
});

test('the catalog only names downloadable stems and every id is safe as a file name', () => {
  for (const c of catalog) { assert.match(c.id, /^[a-z0-9-]+$/); assert.match(c.stem, /^[a-z0-9._-]+$/); assert.ok(c.why && c.group && c.sizeGB > 0); }
  assert.equal(new Set(catalog.map(c => c.id)).size, catalog.length);
});

test('a library too big for the disk says so before downloading anything', async t => {
  let downloads = 0;
  const { knowledge } = await fixture(t, { download: async () => { downloads++; }, command: async () => {} });
  const huge = catalog.find(c => c.id === 'wikisource')!, was = huge.sizeGB; huge.sizeGB = 1e9;
  t.after(() => { huge.sizeGB = was; });
  await assert.rejects(knowledge.update('wikisource'), (e: any) => /needs about 1000000000 GB/.test(e.say));
  assert.equal(downloads, 0);
});
