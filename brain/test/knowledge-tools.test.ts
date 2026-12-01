import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

const builder = resolve('tools/knowledge/build-papers.mjs');
const run = (args: string[], env = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, ...env } });
async function fixture(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'knowledge-tools-'));
  t.after(() => rm(dir, { recursive: true, force: true })); return dir;
}
test('papers streams gzip JSONL and mixed PubMed XML; invalid rebuild preserves old DB', async t => {
  const dir = await fixture(t); const arxiv = join(dir, 'arxiv.json.gz'); const pubmed = join(dir, 'pubmed.xml.gz'); const out = join(dir, 'papers.db');
  await writeFile(arxiv, gzipSync('{"id":"astro-ph/123","title":" Star  light ","abstract":"A star"}\n'));
  await writeFile(pubmed, gzipSync('<?xml version="1.0"?><PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>42</PMID><Article><ArticleTitle>Cell <i>science</i></ArticleTitle><Abstract><AbstractText Label="METHODS">Mixed <b>bold</b> &amp; clear.</AbstractText><AbstractText>Next part.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'));
  let result = run([builder, '--arxiv', arxiv, '--pubmed', pubmed, '--out', out]);
  assert.equal(result.status, 0, result.stderr);
  const db = new DatabaseSync(out, { readOnly: true });
  const rows = db.prepare('SELECT * FROM entries ORDER BY id').all(); db.close();
  assert.equal(rows.length, 2); assert.equal(rows[0].id, 'arxiv:astro-ph/123'); assert.equal(rows[0].title, 'Star light');
  assert.equal(rows[1].body, 'METHODS: Mixed bold & clear. Next part.');
  assert.equal(rows[1].ref, 'https://pubmed.ncbi.nlm.nih.gov/42/');
  const before = await readFile(out); await writeFile(arxiv, gzipSync('{bad}\n'));
  result = run([builder, '--arxiv', arxiv, '--out', out]); assert.notEqual(result.status, 0); assert.deepEqual(await readFile(out), before);
});
test('places uses node-only osmium filtering and GeoJSONSeq; rejects unnamed/non-node features', async t => {
  const dir = await fixture(t); const osmium = join(dir, 'osmium'); const out = join(dir, 'places.db');
  await writeFile(osmium, `#!/bin/sh\nif [ "$1" = tags-filter ]; then\n echo "$*" > '${dir}/args'\n exit 0\nfi\nprintf '\\036%s\\n' '{"type":"Feature","properties":{"@type":"node","@id":7,"name":"Seoul","place":"city"},"geometry":{"type":"Point","coordinates":[127,37]}}' '{"type":"Feature","properties":{"@type":"way","@id":8,"name":"Elsewhere"},"geometry":{"type":"Point","coordinates":[1,2]}}'\n`, { mode: 0o700 });
  const result = spawnSync('bash', ['tools/knowledge/build-places.sh', join(dir, 'input.pbf'), out], { encoding: 'utf8', env: { ...process.env, OSMIUM: osmium } });
  assert.equal(result.status, 0, result.stderr); assert.match(await readFile(join(dir, 'args'), 'utf8'), /tags-filter -R .* -- .* n\/place/);
  const db = new DatabaseSync(out, { readOnly: true }); const rows = db.prepare('SELECT * FROM entries').all(); db.close();
  assert.equal(rows.length, 1); assert.equal(rows[0].id, 'osm:node/7'); assert.match(String(rows[0].body), /127/);
});
test('fetch discovers latest exact family, prints final HEAD size, refuses consent without body; partial download preserves old', async t => {
  const dir = await fixture(t); const curl = join(dir, 'curl'); const root = join(dir, 'root'); await mkdir(root);
  await writeFile(join(root, 'wikipedia.zim'), 'old');
  await writeFile(curl, `#!${process.execPath}\nimport {appendFileSync,writeFileSync} from 'node:fs';\nconst a=process.argv.slice(2);appendFileSync(${JSON.stringify(join(dir, 'calls'))},JSON.stringify(a)+'\\n');\nif(a.includes('--head')) console.log('HTTP/1.1 302 Found\\r\\nContent-Length: 0\\r\\n\\r\\nHTTP/2 200\\r\\nContent-Length: 123\\r\\n');\nelse if(a.includes('--output')) {writeFileSync(a[a.indexOf('--output')+1],'partial');process.exit(22);}\nelse console.log('<a href="wikipedia_en_all_maxi_2025-01.zim">old</a><a href="wikipedia_en_all_maxi_2026-10.zim">new</a><a href="wikipedia_en_all_mini_2026-11.zim">wrong</a>');\n`, { mode: 0o700 });
  const args = ['tools/knowledge/fetch.sh', 'wikipedia']; const env = { ...process.env, CURL: curl, HELIOS_KNOWLEDGE_DIR: root };
  let result = spawnSync('bash', args, { encoding: 'utf8', env, input: 'no\n' });
  assert.notEqual(result.status, 0); assert.match(result.stdout, /2026-10.zim/); assert.match(result.stdout, /123 bytes/);
  assert.doesNotMatch(await readFile(join(dir, 'calls'), 'utf8'), /--output/);
  result = spawnSync('bash', [...args, '--yes'], { encoding: 'utf8', env });
  assert.notEqual(result.status, 0); assert.equal(await readFile(join(root, 'wikipedia.zim'), 'utf8'), 'old');
});
test('WikiMed is looked up in the folder Kiwix serves it from', async t => {
  const dir = await fixture(t), curl = join(dir, 'curl');
  await writeFile(curl, `#!${process.execPath}\nconst a=process.argv.slice(2);\nif(a.includes('--head')) console.log('HTTP/2 200\\r\\nContent-Length: 5\\r\\n');\nelse if(a.at(-1).endsWith('/zim/other/')) console.log('<a href="mdwiki_en_all_2025-11.zim">new</a>');\nelse process.exit(22);\n`, { mode: 0o700 });
  const result = spawnSync('bash', ['tools/knowledge/fetch.sh', 'wikimed'], { encoding: 'utf8', input: 'no\n', env: { ...process.env, CURL: curl, HELIOS_KNOWLEDGE_DIR: dir } });
  assert.match(result.stdout, /zim\/other\/mdwiki_en_all_2025-11\.zim/, result.stderr);
});
test('successful staged ZIM validates kiwix XML without publishing; invalid XML preserves installed archive', async t => {
  const dir = await fixture(t); const root = join(dir, 'root'); await mkdir(root); const curl = join(dir, 'curl'); const manage = join(dir, 'kiwix-manage');
  const initialXml = '<library version="1.0"><book id="stale" name="stale-book" path="wikipedia.zim"/></library>';
  await writeFile(join(root, 'wikipedia.zim'), 'old'); await writeFile(join(root, 'library.xml'), initialXml);
  await writeFile(curl, `#!${process.execPath}\nimport {writeFileSync} from 'node:fs'; const a=process.argv.slice(2); if(a.includes('--head')) console.log('HTTP/2 200\\r\\nContent-Length: 8\\r\\n'); else if(a.includes('--output')) writeFileSync(a[a.indexOf('--output')+1],Buffer.from([90,73,77,4,0,0,0,0])); else console.log('<a href="wikipedia_en_all_maxi_2026-10.zim">zim</a>');\n`, { mode: 0o700 });
  await writeFile(manage, `#!${process.execPath}\nimport {writeFileSync,readFileSync,existsSync} from 'node:fs'; const a=process.argv.slice(2); const old=existsSync(a[0]) ? readFileSync(a[0],'utf8') : '<library version="1.0"></library>'; writeFileSync(a[0],process.env.BAD_XML ? '<bad/>' : old.replace('</library>','<book id="uuid" name="served-book" path="'+a[2]+'"/></library>'));\n`, { mode: 0o700 });
  const env = { ...process.env, CURL: curl, KIWIX_MANAGE: manage, HELIOS_KNOWLEDGE_DIR: root };
  const staged = join(dir, 'staged');
  let result = spawnSync('bash', ['tools/knowledge/fetch.sh', 'wikipedia', '--output', staged, '--yes'], { encoding: 'utf8', env });
  assert.equal(result.status, 0, result.stderr); assert.equal((await readFile(staged)).length, 8);
  assert.equal(await readFile(join(root, 'wikipedia.zim'), 'utf8'), 'old'); assert.equal(await readFile(join(root, 'library.xml'), 'utf8'), initialXml);
  result = spawnSync('bash', ['tools/knowledge/fetch.sh', 'wikipedia', '--yes'], { encoding: 'utf8', env: { ...env, BAD_XML: '1' } });
  assert.notEqual(result.status, 0); assert.equal(await readFile(join(root, 'wikipedia.zim'), 'utf8'), 'old');
  result = spawnSync('bash', ['tools/knowledge/fetch.sh', 'wikipedia', '--yes'], { encoding: 'utf8', env });
  assert.equal(result.status, 0, result.stderr); assert.match(await readFile(join(root, 'library.xml'), 'utf8'), /served-book/);
  assert.doesNotMatch(await readFile(join(root, 'library.xml'), 'utf8'), /\.part/);
  assert.doesNotMatch(await readFile(join(root, 'library.xml'), 'utf8'), /stale-book/);
  const installed = await readFile(join(root, 'wikipedia.zim')); const library = await readFile(join(root, 'library.xml'));
  await rm(join(root, 'wikipedia.manifest.json')); await mkdir(join(root, 'wikipedia.manifest.json'));
  result = spawnSync('bash', ['tools/knowledge/fetch.sh', 'wikipedia', '--yes'], { encoding: 'utf8', env });
  assert.notEqual(result.status, 0); assert.deepEqual(await readFile(join(root, 'wikipedia.zim')), installed);
  assert.deepEqual(await readFile(join(root, 'library.xml')), library);
});
test('papers acquisition honestly requires both operator inputs', async t => {
  const dir = await fixture(t);
  const result = spawnSync('bash', ['tools/knowledge/fetch.sh', 'papers', '--yes'], { encoding: 'utf8', env: { ...process.env, HELIOS_KNOWLEDGE_DIR: dir } });
  assert.notEqual(result.status, 0); assert.match(result.stderr, /operator-acquired arXiv/);
});
test('failed publication attempts both rollbacks and retains recovery files when restores are denied', async t => {
  const dir = await fixture(t); const root = join(dir, 'root'); await mkdir(root);
  const curl = join(dir, 'curl'); const manage = join(dir, 'kiwix-manage'); const preload = join(dir, 'faults.mjs'); const attempts = join(dir, 'rollback-attempts');
  const initialXml = '<library version="1.0"><book id="old-id" name="old-book" path="wikipedia.zim"/></library>';
  await writeFile(join(root, 'wikipedia.zim'), 'old archive bytes'); await writeFile(join(root, 'library.xml'), initialXml);
  await writeFile(curl, `#!${process.execPath}\nimport {writeFileSync} from 'node:fs'; const a=process.argv.slice(2); if(a.includes('--head')) console.log('HTTP/2 200\\r\\nContent-Length: 8\\r\\n'); else if(a.includes('--output')) writeFileSync(a[a.indexOf('--output')+1],Buffer.from([90,73,77,4,0,0,0,0])); else console.log('<a href="wikipedia_en_all_maxi_2026-10.zim">zim</a>');\n`, { mode: 0o700 });
  await writeFile(manage, `#!${process.execPath}\nimport {writeFileSync} from 'node:fs'; const a=process.argv.slice(2); writeFileSync(a[0],'<library version="1.0"><book id="new-id" name="new-book" path="'+a[2]+'"/></library>');\n`, { mode: 0o700 });
  await writeFile(preload, `import fs from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const rename = fs.rename;
fs.rename = async (from, to) => {
  if (to === ${JSON.stringify(join(root, 'wikipedia.manifest.json'))}) throw new Error('injected publication failure');
  if (String(from).endsWith('.old') || String(from).endsWith('.old.xml')) {
    appendFileSync(${JSON.stringify(attempts)}, String(from) + '\\n');
    throw new Error('injected rollback denial: ' + from);
  }
  return rename(from, to);
};
syncBuiltinESMExports();
`);
  const result = spawnSync('bash', ['tools/knowledge/fetch.sh', 'wikipedia', '--yes'], { encoding: 'utf8', env: { ...process.env, CURL: curl, KIWIX_MANAGE: manage, HELIOS_KNOWLEDGE_DIR: root, NODE_OPTIONS: `--import=${preload}` } });
  assert.notEqual(result.status, 0); const attempted = (await readFile(attempts, 'utf8')).trim().split('\n');
  assert.equal(attempted.length, 2, 'archive and XML rollback must both be attempted');
  const oldArchive = attempted.find(p => p.endsWith('.old'))!; const oldXml = attempted.find(p => p.endsWith('.old.xml'))!;
  assert.equal(await readFile(oldArchive, 'utf8'), 'old archive bytes'); assert.equal(await readFile(oldXml, 'utf8'), initialXml);
  assert.match(result.stderr, /AggregateError/); assert.match(result.stderr, /injected publication failure/); assert.match(result.stderr, /recovery/i);
  assert.ok(result.stderr.includes(oldArchive)); assert.ok(result.stderr.includes(oldXml));
  const { readdir } = await import('node:fs/promises');
  assert.ok((await readdir(root)).some(n => n.startsWith('wikipedia.manifest.json.') && n.endsWith('.part')), 'remaining staging metadata must be retained');
});
