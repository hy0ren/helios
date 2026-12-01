import { spawn } from 'node:child_process';
import { copyFile, link, mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { createReadStream, rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import catalog from './catalog.json' with { type: 'json' };
const here = dirname(fileURLToPath(import.meta.url));
const families = {
  wikipedia: ['wikipedia', /^wikipedia_en_all_maxi_\d{4}-\d{2}\.zim$/],
  stackoverflow: ['stack_exchange', /^stackoverflow.com_en_all_\d{4}-\d{2}\.zim$/],
  wikimed: ['other', /^mdwiki_en_all_\d{4}-\d{2}\.zim$/],
  gutenberg: ['gutenberg', /^gutenberg_en_all_\d{4}-\d{2}\.zim$/],
  devdocs: ['devdocs', /^devdocs_en_[a-z0-9_.+-]+_\d{4}-\d{2}\.zim$/],
};
for (const c of catalog) families[c.id] = [c.dir, new RegExp(`^${c.stem.replaceAll('.', '\\.')}_\\d{4}-\\d{2}\\.zim$`)];
const args = process.argv.slice(2); const id = args.shift(); let output; let yes = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--yes') yes = true;
  else if (args[i] === '--output' && args[i + 1]) output = resolve(args[++i]);
  else throw new Error('Usage: fetch.sh <library-id> [--output staged-file] [--yes]');
}
if (!(id in families || id === 'papers' || id === 'osm')) throw new Error('Unknown library id');
const root = resolve(process.env.HELIOS_KNOWLEDGE_DIR || join(homedir(), 'Helios/Knowledge'));
const destination = output || join(root, `${id === 'osm' ? 'places' : id}.${id in families ? 'zim' : 'db'}`);
let activeChild = null;
function command(executable, args, capture = true) {
  return new Promise((res, rej) => {
    const child = spawn(executable, args, { stdio: ['ignore', capture ? 'pipe' : 'inherit', 'pipe'] }); let result = ''; let error = '';
    activeChild = child;
    child.stdout?.on('data', b => { result += b; if (result.length > 16 * 1024 * 1024) { child.kill(); rej(new Error('Discovery output exceeds 16 MiB')); } });
    child.stderr.on('data', b => { error = (error + b).slice(-8192); });
    child.once('error', e => { if (activeChild === child) activeChild = null; rej(e); });
    child.once('close', code => { if (activeChild === child) activeChild = null; code === 0 ? res(result) : rej(new Error(`${executable} failed (${code}): ${error}`)); });
  });
}
const curl = args => command(process.env.CURL || 'curl', ['--fail', '--location', '--proto', '=https', '--proto-redir', '=https', '--connect-timeout', '30', ...args]);
const plan = []; let local = [];
if (id in families) {
  const [directory, pattern] = families[id]; const listingURL = `https://download.kiwix.org/zim/${directory}/`;
  const listing = await curl([listingURL]); const choices = [];
  for (const match of listing.matchAll(/href=["']([^"']+)["']/g)) {
    const url = new URL(match[1].replaceAll('&amp;', '&'), listingURL); const name = url.pathname.split('/').pop();
    if (url.protocol === 'https:' && url.hostname === 'download.kiwix.org' && pattern.test(name)) choices.push({ url: url.href, name });
  }
  choices.sort((a, b) => b.name.match(/\d{4}-\d{2}/)[0].localeCompare(a.name.match(/\d{4}-\d{2}/)[0]) || a.name.localeCompare(b.name));
  if (!choices.length) throw new Error(`No complete ${id} archive discovered at ${listingURL}; check current upstream catalog`);
  plan.push(choices[0]);
} else if (id === 'osm') plan.push({ url: 'https://download.geofabrik.de/north-america-latest.osm.pbf', name: 'north-america-latest.osm.pbf' });
else {
  const source = join(root, 'sources'); let names;
  try { names = await readdir(source); } catch { names = []; }
  const arxiv = names.filter(n => /^arxiv.*\.json(l)?(\.gz)?$/.test(n)).sort();
  const pubmed = names.filter(n => n.endsWith('.xml.gz')).sort();
  if (!arxiv.length || !pubmed.length) throw new Error(`Missing papers inputs in ${source}: provide an operator-acquired arXiv JSONL(.gz) snapshot AND PubMed baseline .xml.gz files. See tools/knowledge/README.md; Kaggle access is an operator step.`);
  local = [{ flag: '--arxiv', path: join(source, arxiv.at(-1)) }, ...pubmed.map(n => ({ flag: '--pubmed', path: join(source, n) }))];
  for (const input of local) console.log(`${input.path}: ${(await stat(input.path)).size} bytes (local input)`);
}
for (const item of plan) {
  const headers = await curl(['--head', item.url]);
  const blocks = headers.trim().split(/\r?\n\r?\n/).filter(b => /^HTTP\//.test(b));
  const value = blocks.at(-1)?.match(/^content-length:\s*(\d+)\s*$/im)?.[1];
  item.bytes = value && Number.isSafeInteger(Number(value)) ? Number(value) : null;
  console.log(`${item.url}\n${item.bytes === null ? 'unknown' : item.bytes} bytes`);
}
console.log(`Total known transfer: ${plan.reduce((sum, p) => sum + (p.bytes ?? 0), 0)} bytes${plan.some(p => p.bytes === null) ? ' (plus unknown-size downloads)' : ''}`);
console.log('Disk space must also cover source files, intermediates, the new database/archive and the existing copy.');
if (id === 'osm') console.log('Named place nodes only; polygons/relations omitted. © OpenStreetMap contributors, ODbL: https://www.openstreetmap.org/copyright');
if (!yes) {
  if (!process.stdin.isTTY) throw new Error('Confirmation required: run interactively or explicitly pass --yes. No archive body downloaded.');
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  process.stdout.write('Continue? Type yes: '); const answer = await new Promise(res => reader.once('line', res)); reader.close();
  if (answer.trim().toLowerCase() !== 'yes') throw new Error('Cancelled; no archive body downloaded');
}
await mkdir(dirname(destination), { recursive: true });
const lock = `${destination}.lock`; const handle = await open(lock, 'wx');
let xmlLock; let recoveryFailed = false;
const token = randomUUID(); const stagedManifest = join(root, `${id}.manifest.json.${token}.part`); const backup = `${destination}.${token}.old`; const oldXml = `${destination}.${token}.old.xml`; const temp = `${destination}.${token}.part`; const xml = `${destination}.${token}.xml`; const sourcePbf = `${destination}.${token}.pbf`;
const cleanupSync = () => {
  if (!recoveryFailed) {
    for (const p of [temp, xml, sourcePbf, backup, oldXml, stagedManifest]) {
      try { rmSync(p, { force: true }); } catch {}
    }
  }
  try { rmSync(lock, { force: true }); } catch {}
  if (xmlLock) { try { rmSync(join(root, 'library.xml.lock'), { force: true }); } catch {} }
};
const onSignal = sig => {
  activeChild?.kill('SIGTERM');
  cleanupSync();
  process.exit(sig === 'SIGINT' ? 130 : 143);
};
process.once('SIGINT', onSignal);
process.once('SIGTERM', onSignal);
try {
  if (!output && id in families) xmlLock = await open(join(root, 'library.xml.lock'), 'wx');
  if (id === 'papers') await command(process.execPath, [join(here, 'build-papers.mjs'), ...local.flatMap(p => [p.flag, p.path]), '--out', temp], false);
  else {
    const download = id === 'osm' ? sourcePbf : temp;
    await curl(['--output', download, plan[0].url]);
    const size = (await stat(download)).size;
    if (!size || (plan[0].bytes !== null && size !== plan[0].bytes)) throw new Error('Incomplete download: byte count differs from HEAD');
    if (id === 'osm') await command('bash', [join(here, 'build-places.sh'), sourcePbf, temp], false);
    else {
      const magic = await open(temp, 'r'); const bytes = Buffer.alloc(4); try { await magic.read(bytes, 0, 4, 0); } finally { await magic.close(); }
      if (!bytes.equals(Buffer.from([0x5a, 0x49, 0x4d, 0x04]))) throw new Error('Download is not a ZIM archive');
      if (!output) { try { await copyFile(join(root, 'library.xml'), xml); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
      await command(process.env.KIWIX_MANAGE || 'kiwix-manage', [xml, 'add', temp]);
      await command(process.env.PYTHON || 'python3', ['-c', `import sys,os,xml.etree.ElementTree as E
p,staged,target=sys.argv[1:]; tree=E.parse(p); root=tree.getroot()
if root.tag!='library': raise ValueError('kiwix-manage did not create a library XML (check installed XML compatibility)')
books=root.findall('book'); new=[b for b in books if b.get('path')==staged]
if not new or not all(b.get('id') and b.get('name') for b in new): raise ValueError('Missing usable installed book metadata')
for b in books:
 if b not in new and b.get('path') and os.path.realpath(os.path.join(os.path.dirname(p),b.get('path')))==os.path.realpath(target): root.remove(b)
for b in new: b.set('path',target)
tree.write(p,encoding='utf-8',xml_declaration=True)`, xml, temp, destination]);
    }
  }
  const hash = createHash('sha256'); for await (const chunk of createReadStream(temp)) hash.update(chunk);
  const metadata = { id, source: plan[0]?.url || local.map(p => p.path), bytes: (await stat(temp)).size, sha256: hash.digest('hex'), acquired: new Date().toISOString(), archive: plan[0]?.name || null, sourceDate: plan[0]?.name.match(/\d{4}-\d{2}/)?.[0] || null };
  const manifest = join(root, `${id}.manifest.json`);
  if (!output) await writeFile(stagedManifest, JSON.stringify(metadata, null, 2) + '\n');
  let hadOld = false; let hadXml = false; let published = false; let xmlPublished = false;
  try {
    try { await link(destination, backup); hadOld = true; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (!output && id in families) {
      try { await link(join(root, 'library.xml'), oldXml); hadXml = true; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    await rename(temp, destination); published = true;
    if (!output) {
      if (id in families) { await rename(xml, join(root, 'library.xml')); xmlPublished = true; }
      await rename(stagedManifest, manifest);
    }
  } catch (error) {
    const failures = [];
    if (published) {
      try { if (hadOld) await rename(backup, destination); else await rm(destination, { force: true }); }
      catch (restoreError) { failures.push(restoreError); }
    }
    if (xmlPublished) {
      try { if (hadXml) await rename(oldXml, join(root, 'library.xml')); else await rm(join(root, 'library.xml'), { force: true }); }
      catch (restoreError) { failures.push(restoreError); }
    }
    if (failures.length) {
      recoveryFailed = true;
      throw new AggregateError([error, ...failures], `Library publication failed; rollback failed. Recovery/staging files retained at remaining locations: ${[backup, oldXml, temp, xml, sourcePbf, stagedManifest].join(', ')}`);
    }
    throw error;
  } finally { if (!recoveryFailed) await rm(stagedManifest, { force: true }); }
  console.log(`Ready: ${destination}`);
} finally {
  process.off('SIGINT', onSignal);
  process.off('SIGTERM', onSignal);
  await handle.close();
  if (!recoveryFailed) await Promise.all([temp, xml, sourcePbf, backup, oldXml, stagedManifest].map(path => rm(path, { force: true })));
  await rm(lock, { force: true });
  if (xmlLock) { await xmlLock.close(); await rm(join(root, 'library.xml.lock'), { force: true }); }
}
