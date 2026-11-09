import { DatabaseSync } from 'node:sqlite';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { lstat, realpath, stat, statfs, readFile, writeFile, mkdir, rename, unlink, open, link } from 'node:fs/promises';
import { dirname, resolve, relative, isAbsolute, sep, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { XMLParser, XMLValidator, XMLBuilder } from 'fast-xml-parser';
import type { Vault } from './vault.ts';
import catalog from '../../tools/knowledge/catalog.json' with { type: 'json' };

export interface KnowledgeHit { lib: string; t: string; s: string; m: string; ref: string }
export interface Library { id: string; name: string; kind: 'zim' | 'fts'; file: string; sizeGB: number | null; updated: string | null; book?: string }
interface Options {
  root?: string; fetch?: typeof fetch;
  download?: (id: string, output: string) => Promise<void>;
  publish?: (source: string, destination: string) => Promise<void>;
  command?: (executable: string, args: string[]) => Promise<void>;
}
const DEFAULTS: Library[] = [
  ['wikipedia', 'Wikipedia', 'zim', 'wikipedia.zim'], ['stackoverflow', 'Stack Overflow', 'zim', 'stackoverflow.zim'],
  ['wikimed', 'WikiMed', 'zim', 'wikimed.zim'], ['gutenberg', 'Project Gutenberg', 'zim', 'gutenberg.zim'],
  ['devdocs', 'DevDocs', 'zim', 'devdocs.zim'], ['papers', 'Research papers', 'fts', 'papers.db'], ['osm', 'OpenStreetMap places', 'fts', 'places.db'],
  ...catalog.map(c => [c.id, c.name, 'zim', `${c.id}.zim`]),   // suggested: listed for download, not searched until installed
].map(([id, name, kind, file]) => ({ id, name, kind: kind as Library['kind'], file, sizeGB: null, updated: null }));
const SUGGESTED = new Map(catalog.map(c => [c.id, c]));
const xml = new XMLParser({ ignoreAttributes: false, processEntities: true, htmlEntities: true, parseTagValue: false });
const orderedXML = new XMLParser({ preserveOrder: true, processEntities: true, htmlEntities: true, parseTagValue: false, trimValues: false });
const array = <T>(v: T | T[] | undefined): T[] => v === undefined ? [] : Array.isArray(v) ? v : [v];
function text(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return v.map(text).join('');
  return Object.entries(v).filter(([k]) => !k.startsWith('@_')).map(([, child]) => array(child).map(text).join(' ')).join(' ');
}
const plain = (v: unknown) => text(v).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const inside = (root: string, file: string) => { const r = relative(root, file); return r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r); };
async function ancestor(path: string): Promise<string> {
  try { return await realpath(path); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    if (await lstat(path).then(() => true, () => false)) throw new Error('Unsafe library path');
    if (dirname(path) === path) throw e;
    return resolve(await ancestor(dirname(path)), path.slice(dirname(path).length + 1));
  }
}
function parseXML(source: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source) || XMLValidator.validate(source) !== true) throw new Error('Invalid library XML');
  return xml.parse(source);
}
function articleRef(link: string): string | null {
  try {
    if (!link || link.startsWith('//') || link.includes('\\')) return null;
    const u = new URL(link, 'http://127.0.0.1:4110');
    if (u.origin !== 'http://127.0.0.1:4110' || u.username || u.password || !u.pathname.startsWith('/content/')) return null;
    return '/kiwix' + u.pathname + u.search + u.hash;
  } catch { return null; }
}
export class Knowledge {
  private vault: Vault; private root: string; private options: Options; private libraries: Library[];
  private updates = new Map<string, Promise<void>>();
  private constructor(vault: Vault, root: string, libraries: Library[], options: Options) { this.vault = vault; this.root = root; this.libraries = libraries; this.options = options; }
  static async create(vault: Vault, options: Options = {}) {
    const root = resolve(options.root ?? process.env.HELIOS_KNOWLEDGE_DIR ?? join(homedir(), 'Helios/Knowledge'));
    if (inside(resolve(vault.root), root) || inside(await ancestor(resolve(vault.root)), await ancestor(root))) throw new Error('Library root must be outside the vault');
    let libraries: Library[];
    try {
      const saved = (await vault.read('System/Knowledge.md')).fm.libraries;
      if (!Array.isArray(saved)) throw new Error('Invalid knowledge registry');
      if (new Set(saved.map(l => l.id)).size !== saved.length) throw new Error('Invalid knowledge registry');
      libraries = DEFAULTS.map(d => {
        const row = saved.find(l => l.id === d.id); if (!row) return { ...d };
        if (row.kind !== d.kind || typeof row.file !== 'string' || typeof row.name !== 'string' || (row.book !== undefined && typeof row.book !== 'string')) throw new Error('Invalid knowledge registry');
        return { ...d, ...row, sizeGB: typeof row.sizeGB === 'number' && row.sizeGB >= 0 ? row.sizeGB : null, updated: typeof row.updated === 'string' ? row.updated : null };
      });
      if (saved.some(l => !DEFAULTS.some(d => d.id === l.id))) throw new Error('Invalid knowledge registry');
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; libraries = DEFAULTS.map(d => ({ ...d })); }
    const instance = new Knowledge(vault, root, libraries, options);
    for (const library of libraries) await instance.path(library.file);
    await instance.persist(); return instance;
  }
  private async path(file: string) {
    const path = resolve(this.root, file);
    if (isAbsolute(file) || !file || !inside(this.root, path) || path === this.root || !inside(await ancestor(this.root), await ancestor(path))) throw new Error('Unsafe library path');
    return path;
  }
  private async persist() {
    await this.vault.write('System/Knowledge.md', { id: 'knowledge', type: 'knowledge', sensitivity: 'local', source: { kind: 'service', ref: 'knowledge' }, libraries: this.libraries }, 'Offline library registry. Large archives live outside the vault.\n');
  }
  async registry() {
    return Promise.all(this.libraries.map(async l => {
      const s = await stat(await this.path(l.file)).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
      return { ...l, lib: l.id, t: l.name, s: s?.isFile() ? 'Installed offline library' : 'Library not installed', m: l.kind === 'zim' ? 'Kiwix archive' : 'Local full-text index', sizeGB: s?.isFile() ? s.size / 1e9 : null, ...(SUGGESTED.has(l.id) ? { suggested: true, group: SUGGESTED.get(l.id)!.group, why: SUGGESTED.get(l.id)!.why, downloadGB: SUGGESTED.get(l.id)!.sizeGB } : {}), status: s?.isFile() ? 'installed' : 'not installed' };
    }));
  }
  private async book(library: Library) {
    if (library.book) return library.book;
    const source = await readFile(await this.path('library.xml'), 'utf8');
    const books = array<any>(parseXML(source).library?.book);
    const match = books.find(b => typeof b['@_path'] === 'string' && resolve(this.root, b['@_path']) === resolve(this.root, library.file));
    if (!match?.['@_name']) throw new Error('Library is not served'); return match['@_name'];
  }
  async search(q: string, opts: { libs?: string[]; limit?: number } = {}) {
    const limit = Math.max(1, Math.min(100, Math.floor(opts.limit ?? 10) || 10));
    if (!q.trim()) return { results: [] as KnowledgeHit[], offline: [] as string[] };
    if (q.length > 2000) throw new Error('Query too long');
    const parts = await Promise.all(this.libraries.filter(l => !opts.libs || opts.libs.includes(l.id)).map(async l => {
      try {
        const file = await this.path(l.file); if (!(await stat(file)).isFile()) throw new Error('Missing library');
        if (l.kind === 'fts') {
          const db = new DatabaseSync(file, { readOnly: true });
          try {
            const tokens = q.match(/[\p{L}\p{N}_]+/gu) ?? [];
            if (!tokens.length) return { results: [] as KnowledgeHit[] };
            const query = tokens.map(t => '"' + t + '"').join(' AND ');
            const rows = db.prepare('SELECT title, body, ref FROM entries WHERE entries MATCH ? ORDER BY bm25(entries, 0, 10, 1, 0) LIMIT ?').all(query, limit);
            return { results: rows.map(r => ({ lib: l.id, t: String(r.title), s: String(r.body).slice(0, 500), m: l.name, ref: String(r.ref) })) };
          } finally { db.close(); }
        }
        const params = new URLSearchParams({ 'books.name': await this.book(l), pattern: q, format: 'xml', pageLength: String(limit), start: '0' });
        const response = await (this.options.fetch ?? fetch)('http://127.0.0.1:4110/search?' + params, { signal: AbortSignal.timeout(5000), redirect: 'error' });
        if (!response.ok) throw new Error('Kiwix unavailable');
        const source = await response.text();
        const rss = parseXML(source); if (!rss.rss || !Object.hasOwn(rss.rss, 'channel')) throw new Error('Invalid RSS');
        const ordered = orderedXML.parse(source);
        const channel = ordered.find((n: any) => n.rss)?.rss?.find((n: any) => n.channel)?.channel ?? [];
        const items = channel.filter((n: any) => n.item).map((n: any) => n.item);
        const results: KnowledgeHit[] = [];
        for (const item of items) {
          const field = (key: string) => text(item.find((n: any) => key in n)?.[key]);
          const ref = articleRef(field('link')); if (ref) results.push({ lib: l.id, t: plain(field('title')), s: plain(field('description')), m: l.name, ref });
        }
        return { results: results.slice(0, limit) };
      } catch {
        const notAdded = SUGGESTED.has(l.id) && !(await stat(await this.path(l.file)).catch(() => null));
        return { results: [] as KnowledgeHit[], ...(notAdded ? {} : { offline: l.id }) };
      }
    }));
    // Interleave libraries so one large corpus cannot hide every other source.
    const results: KnowledgeHit[] = [];
    for (let i = 0; i < limit; i++) for (const part of parts) if (part.results[i] && results.length < limit) results.push(part.results[i]);
    return { results, offline: parts.flatMap(p => p.offline ? [p.offline] : []) };
  }
  async update(id: string): Promise<void> {
    const library = this.libraries.find(l => l.id === id); if (!library) throw new Error('Unknown library');
    const key = library.kind === 'zim' ? 'zim' : id;
    const previous = this.updates.get(key) ?? Promise.resolve();
    const updating = previous.catch(() => {}).then(() => this.replace(library));
    this.updates.set(key, updating);
    try { await updating; } finally { if (this.updates.get(key) === updating) this.updates.delete(key); }
  }
  private async replace(library: Library) {
    const file = await this.path(library.file); await mkdir(dirname(file), { recursive: true });
    // Fail before a multi-gigabyte download, not after it.
    if (library.kind === 'zim' && !this.options.command) await promisify(execFile)('kiwix-manage', ['--version']).catch(e => { if (e.code === 'ENOENT') throw Object.assign(new Error('install'), { say: 'The Kiwix tools aren’t installed yet, so Helios can’t add libraries. See docs/phase-2-setup.md' }); });
    const need = SUGGESTED.get(library.id)?.sizeGB;
    if (need) { const { bavail, bsize } = await statfs(dirname(file)), free = bavail * bsize / 1e9; if (free < need * 1.1 + 2) throw Object.assign(new Error('disk'), { say: `${library.name} needs about ${need} GB and this Mac has ${free.toFixed(1)} GB free` }); }
    const staged = file + '.part-' + randomUUID(); const libraryXML = await this.path('library.xml'); const stagedXML = libraryXML + '.part-' + randomUUID();
    const command = this.options.command ?? (async (exe: string, args: string[]) => { await promisify(execFile)(exe, args, { env: { ...process.env, HELIOS_KNOWLEDGE_DIR: this.root }, maxBuffer: 1024 * 1024 }); });
    const publish = this.options.publish ?? rename;
    const backup = file + '.backup-' + randomUUID(); const backupXML = libraryXML + '.backup-' + randomUUID();
    const metadata = { sizeGB: library.sizeGB, updated: library.updated, book: library.book };
    let savedFile = false, savedXML = false, publishedFile = false, publishedXML = false, recoveryFailed = false;
    const save = async (source: string, destination: string) => {
      try { await link(source, destination); return true; }
      catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false; throw e; }
    };
    try {
      if (this.options.download) await this.options.download(library.id, staged);
      else await command('bash', [fileURLToPath(new URL('../../tools/knowledge/fetch.sh', import.meta.url)), library.id, '--output', staged, '--yes']);
      if (!(await stat(staged)).isFile() || !(await stat(staged)).size) throw new Error('Incomplete library download');
      if (library.kind === 'fts') {
        const db = new DatabaseSync(staged, { readOnly: true });
        try { if (Object.values(db.prepare('PRAGMA integrity_check').get()!)[0] !== 'ok') throw new Error('Invalid library database'); db.prepare('SELECT title, body, ref FROM entries LIMIT 1').all(); db.prepare('SELECT rowid FROM entries WHERE entries MATCH ? LIMIT 1').all('"helios"'); }
        finally { db.close(); }
      } else {
        const handle = await open(staged, 'r'); const prefix = Buffer.alloc(4);
        try { await handle.read(prefix, 0, 4, 0); } finally { await handle.close(); }
        if (!prefix.equals(Buffer.from([0x5a, 0x49, 0x4d, 0x04]))) throw new Error('Invalid ZIM download');
        const existing = await readFile(libraryXML, 'utf8').catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
        if (existing) {
          const document = parseXML(existing);
          if (!document.library) throw new Error('Invalid library XML');
          document.library.book = array<any>(document.library.book).filter(b => typeof b['@_path'] !== 'string' || resolve(this.root, b['@_path']) !== file);
          await writeFile(stagedXML, new XMLBuilder({ ignoreAttributes: false }).build(document), { flag: 'wx' });
        }
        await command('kiwix-manage', [stagedXML, 'add', staged]);
        let source = await readFile(stagedXML, 'utf8'); const document = parseXML(source);
        if (!array<any>(document.library?.book).some(b => b['@_path'] === staged && typeof b['@_name'] === 'string' && b['@_name'])) throw new Error('Updated ZIM missing from library XML');
        const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        source = source.replaceAll(escape(staged), escape(file));
        await writeFile(stagedXML, source);
      }
      await this.path(library.file);
      savedFile = await save(file, backup);
      if (library.kind === 'zim') savedXML = await save(libraryXML, backupXML);
      await publish(staged, file); publishedFile = true;
      if (library.kind === 'zim') { await publish(stagedXML, libraryXML); publishedXML = true; delete library.book; }
      library.sizeGB = (await stat(file)).size / 1e9; library.updated = new Date().toISOString(); await this.persist();
    } catch (error) {
      library.sizeGB = metadata.sizeGB; library.updated = metadata.updated;
      if (metadata.book === undefined) delete library.book; else library.book = metadata.book;
      const failures: unknown[] = [];
      const restore = async (published: boolean, saved: boolean, backupPath: string, path: string) => {
        if (!published) return;
        try { if (saved) await publish(backupPath, path); else await unlink(path); }
        catch (e) { failures.push(e); }
      };
      await restore(publishedFile, savedFile, backup, file);
      await restore(publishedXML, savedXML, backupXML, libraryXML);
      if (failures.length) {
        recoveryFailed = true;
        throw new AggregateError([error, ...failures], 'Library update failed; rollback failed, recovery files retained beside the library');
      }
      throw error;
    } finally {
      if (!recoveryFailed) for (const path of [staged, stagedXML, backup, backupXML]) await unlink(path).catch(() => {});
    }
  }
}
