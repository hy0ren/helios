#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2); const inputs = { arxiv: [], pubmed: [], places: [] }; let out;
for (let i = 0; i < args.length; i++) {
  const key = args[i].slice(2); const value = args[++i];
  if (!value || !args[i - 1].startsWith('--') || !(key in inputs || key === 'out')) throw new Error('Usage: build-papers.mjs [--arxiv JSONL[.gz]] [--pubmed XML.gz-or-directory]... [--places GeoJSONSeq] --out DB');
  if (key === 'out') out = resolve(value); else inputs[key].push(value);
}
if (!out || !Object.values(inputs).some(a => a.length)) throw new Error('Supply local arXiv JSONL(.gz) and/or PubMed XML.gz inputs, or --places GeoJSONSeq, and --out DB');
const plain = value => String(value ?? '').replace(/\s+/g, ' ').trim();
async function* lines(file) {
  const source = createReadStream(file); const stream = file.endsWith('.gz') ? source.pipe(createGunzip()) : source;
  source.on('error', error => stream.destroy(error));
  try { for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) { if (line.length > 16 * 1024 * 1024) throw new Error('Record exceeds 16 MiB'); if (line.trim()) yield line; } }
  finally { source.destroy(); stream.destroy(); }
}
// ElementTree iterparse retains only the current article; it never fetches the external PubMed DTD.
const pubmedParser = `import sys,gzip,json,xml.etree.ElementTree as ET
class Guard:
 def __init__(self,raw): self.raw=raw; self.tail=b''
 def read(self,n=-1):
  chunk=self.raw.read(n)
  if chunk:
   if b'<!entity' in (self.tail+chunk).lower(): raise ValueError('XML entity declarations are forbidden')
   self.tail=chunk[-16:]
  return chunk
f=gzip.open(sys.argv[1],'rb') if sys.argv[1].endswith('.gz') else open(sys.argv[1],'rb')
def text(e): return ' '.join(''.join(e.itertext()).split()) if e is not None else ''
with f:
 events=ET.iterparse(Guard(f),events=('start','end'))
 _,root=next(events)
 for event,e in events:
  if event!='end' or e.tag!='PubmedArticle': continue
  citation=e.find('MedlineCitation'); article=e.find('MedlineCitation/Article')
  if citation is None or article is None: raise ValueError('PubMed article missing MedlineCitation/Article')
  sections=[]
  for a in article.findall('Abstract/AbstractText'):
   content=text(a); label=a.get('Label','')
   if content: sections.append((label+': ' if label else '')+content)
  print(json.dumps({'id':text(citation.find('PMID')),'title':text(article.find('ArticleTitle')),'abstract':' '.join(sections)}),flush=True)
  root.clear()
`;
async function* pubmed(file) {
  const child = spawn(process.env.PYTHON || 'python3', ['-c', pubmedParser, file], { stdio: ['ignore', 'pipe', 'pipe'] });
  let error = ''; child.stderr.on('data', b => { error = (error + b).slice(-8192); });
  const done = new Promise((res, rej) => { child.once('error', rej); child.once('close', code => code === 0 ? res() : rej(new Error(`PubMed parse failed: ${error}`))); });
  done.catch(() => {});
  try { for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) yield JSON.parse(line); await done; }
  finally { child.kill(); }
}
await mkdir(dirname(out), { recursive: true });
const temp = `${out}.${randomUUID()}.part`; let db; let count = 0; let titleOnly = 0; let skipped = 0;
try {
  db = new DatabaseSync(temp);
  db.exec('CREATE VIRTUAL TABLE entries USING fts5(id UNINDEXED, title, body, ref UNINDEXED); BEGIN');
  const insert = db.prepare('INSERT INTO entries(id,title,body,ref) VALUES(?,?,?,?)');
  const add = (id, title, body, ref) => {
    title = plain(title); body = plain(body);
    if (!id || !title) throw new Error('Input schema requires a nonempty id and title');
    insert.run(id, title, body, ref); count++; if (!body) titleOnly++;
    if (count % 1000 === 0) db.exec('COMMIT; BEGIN');
  };
  for (const file of inputs.arxiv) for await (const line of lines(file)) {
    const row = JSON.parse(line);
    if (typeof row.id !== 'string' || !row.id.trim() || typeof row.title !== 'string' || typeof row.abstract !== 'string') throw new Error('arXiv JSONL schema requires string id, title, abstract');
    if (!plain(row.title)) { skipped++; continue; }
    add(`arxiv:${row.id}`, row.title, row.abstract, `https://arxiv.org/abs/${encodeURI(row.id)}`);
  }
  for (const path of inputs.pubmed) {
    const { stat } = await import('node:fs/promises');
    const files = (await stat(path)).isDirectory() ? (await readdir(path)).filter(f => f.endsWith('.xml.gz')).sort().map(f => join(path, f)) : [path];
    if (!files.length) throw new Error(`No PubMed .xml.gz files in ${path}`);
    for (const file of files) for await (const row of pubmed(file)) {
      if (!/^\d+$/.test(row.id)) throw new Error('PubMed article requires numeric PMID');
      if (!plain(row.title)) { skipped++; continue; }
      add(`pubmed:${row.id}`, row.title, row.abstract, `https://pubmed.ncbi.nlm.nih.gov/${row.id}/`);
    }
  }
  for (const file of inputs.places) for await (const line of lines(file)) {
    const feature = JSON.parse(line.replace(/^\x1e/, '')); const p = feature.properties || {}; const g = feature.geometry;
    const name = plain(p['name:en'] || p.name); const id = p['@id'];
    if (p['@type'] !== 'node' || !name || !p.place || g?.type !== 'Point') continue;
    if (!/^\d+$/.test(String(id)) || !Array.isArray(g.coordinates) || g.coordinates.length < 2 || !g.coordinates.slice(0, 2).every(Number.isFinite)) throw new Error('Invalid place node id/coordinates');
    add(`osm:node/${id}`, name, `${plain(p.place)} ${plain(p['addr:country'])} longitude ${g.coordinates[0]} latitude ${g.coordinates[1]} OpenStreetMap contributors (ODbL)`, `https://www.openstreetmap.org/node/${id}`);
  }
  if (!count) throw new Error('No indexable records; existing database preserved');
  db.exec('COMMIT');
  if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' || Number(db.prepare('SELECT count(*) AS n FROM entries').get().n) !== count) throw new Error('Database verification failed');
  db.exec("INSERT INTO entries(entries) VALUES('integrity-check')");
  db.prepare('SELECT title FROM entries WHERE entries MATCH ? LIMIT 1').all('"' + db.prepare('SELECT title FROM entries LIMIT 1').get().title.replaceAll('"', '""') + '"');
  db.close(); db = null; await rename(temp, out);
  console.log(`Published ${count} records (${titleOnly} title-only, ${skipped} skipped for empty titles) to ${out}`);
} finally { db?.close(); await rm(temp, { force: true }); }
