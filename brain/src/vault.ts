import type { Versions } from './versions.ts';
import { lstat, mkdir, readFile, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parse, stringify } from 'yaml';

export type Sensitivity = 'local' | 'summary' | 'cloud';
export interface Frontmatter {
  id: string;
  type: string;
  created: string;
  updated: string;
  source: { kind: 'vault' | 'service' | 'user'; ref: string };
  sensitivity: Sensitivity;
  [k: string]: unknown;
}
export interface Note { path: string; fm: Frontmatter; body: string }

export const FOLDERS: Record<string, Sensitivity> = {
  'Chats': 'cloud',
  'Briefings/Daily': 'cloud',
  'Briefings/Weekly': 'cloud',
  'Briefings/Yearly': 'cloud',
  'Calendar': 'summary',
  'People': 'local',
  'Pillars/Professional': 'cloud',
  'Pillars/Financial': 'local',
  'Pillars/Wellness': 'local',
  'Pillars/Romantic': 'local',
  'Pillars/Social': 'local',
  'Projects': 'cloud',
  'Spaces': 'local',
  'Reminders': 'summary',
  'Todoist': 'summary',
  'Apple Notes': 'local',
  'Google Drive': 'local',
  'Agents': 'cloud',
  'Knowledge': 'cloud',
  'Watches': 'cloud',
  'System/Log': 'cloud',
  'System/Missions': 'local',
  'System/Decisions': 'local',
  'System/Intelligence': 'local',
  'System/Meetings': 'local',
  'System/Scenarios': 'local',
  'System/Continuity': 'local',
  'System/Monitoring': 'local',
};

const LEVELS = ['local', 'summary', 'cloud'];
let counter = 0;
// Deleted projects wait here, outside search and every collection, until Daniel restores or empties them.
export const TRASH = '.trash';
const enoent = (e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e; return undefined; };

// Real path of the nearest existing ancestor (or of p itself); a dangling symlink is refused.
async function realOf(p: string, afterMissingRealpath?: (abs: string) => Promise<void>): Promise<string> {
  for (let cur = p; ; cur = dirname(cur)) {
    try {
      return await realpath(cur);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      await afterMissingRealpath?.(cur);
      const appeared = await lstat(cur).catch(enoent);
      if (appeared?.isSymbolicLink()) throw new Error('Outside Helios folder');
      if (appeared) return await realpath(cur);
      if (dirname(cur) === cur) throw e;
    }
  }
}

// The vault stays on this Mac: never inside a git repository (a commit could publish it) or a cloud-synced folder.
export function vaultProblem(path: string): string | null {
  let dir = resolve(path);
  try { dir = realpathSync(dir); } catch { /* not created yet: check the path as given */ }
  if (/\/Library\/(Mobile Documents|CloudStorage)\//.test(`${dir}/`)) return `${dir} is in a cloud-synced folder`;
  for (let cur = dir; ; cur = dirname(cur)) {
    if (existsSync(join(cur, '.git'))) return `${dir} is inside the git repository at ${cur}`;
    if (dirname(cur) === cur) return null;
  }
}

export class Vault {
  root: string;
  // hooks: test-only seams for filesystem races and the tmp-write path
  hooks: { tmpName?: (abs: string) => string; beforeRename?: (abs: string) => Promise<void>; afterMissingRealpath?: (abs: string) => Promise<void> };
  versions?: Versions;   // set by the server: what Daniel writes keeps its earlier words
  constructor(root: string, hooks: Vault['hooks'] = {}) { this.root = resolve(root); this.hooks = hooks; }

  async resolve(rel: string): Promise<string> {
    if (isAbsolute(rel)) throw new Error('Outside Helios folder');
    const abs = resolve(this.root, rel);
    const r = relative(this.root, abs);
    if (r === '..' || r.startsWith('..' + sep) || isAbsolute(r)) throw new Error('Outside Helios folder');
    const realRoot = await realOf(this.root, this.hooks.afterMissingRealpath);
    const real = await realOf(abs, this.hooks.afterMissingRealpath);
    if (real !== realRoot && !real.startsWith(realRoot + sep)) throw new Error('Outside Helios folder');
    return abs;
  }

  async read(rel: string): Promise<Note> {
    const abs = await this.resolve(rel);
    const text = await readFile(abs, 'utf8');
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
    let fm: unknown;
    try {
      if (!m) throw new Error('missing frontmatter block');
      fm = parse(m[1]);
    } catch (e) {
      throw new Error(`Invalid frontmatter: ${rel}: ${(e as Error).message}`);
    }
    if (fm === null || typeof fm !== 'object' || Array.isArray(fm)) throw new Error(`Invalid frontmatter: ${rel}`);
    return { path: rel, fm: fm as Frontmatter, body: m![2] };
  }

  async write(rel: string, fm: Omit<Frontmatter, 'created' | 'updated'> & Partial<Frontmatter>, body: string): Promise<Note> {
    const abs = await this.resolve(rel);
    const bad = !fm.id ? 'id' : !fm.type ? 'type' : !fm.sensitivity || !LEVELS.includes(fm.sensitivity) ? 'sensitivity'
      : !fm.source || !fm.source.kind || !fm.source.ref ? 'source' : '';
    if (bad) throw new Error(`Invalid frontmatter: ${bad}`);
    const now = new Date().toISOString();
    const prev = await this.read(rel).catch(enoent);
    // A copy that can't be kept never costs Daniel the save itself.
    if (prev) await this.versions?.keep(prev, { fm, body }).catch((e) => console.error('helios: earlier version not kept', (e as NodeJS.ErrnoException).code ?? 'error'));
    const full = { ...fm, created: prev?.fm.created ?? fm.created ?? now, updated: now } as Frontmatter;
    await mkdir(dirname(abs), { recursive: true });
    const tmp = this.hooks.tmpName?.(abs) ?? `${abs}.tmp-${process.pid}-${counter++}-${randomUUID()}`;
    try {
      await writeFile(tmp, `---\n${stringify(full)}---\n${body}`, { flag: 'wx' });
      await this.hooks.beforeRename?.(abs);
      await rename(tmp, abs);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') await unlink(tmp).catch(() => {}); // EEXIST: not ours
      throw e;
    }
    return { path: rel, fm: full, body };
  }

  // Deletes one note (connectors remove the notes they own, e.g. a cancelled event). Missing is fine.
  async remove(rel: string): Promise<void> {
    if (!rel.toLowerCase().endsWith('.md')) throw new Error('Only notes can be removed');
    await unlink(await this.resolve(rel)).catch(enoent);
  }

  // With onBad, an unreadable note (Daniel edits these by hand) is named and stepped over instead of failing the folder. Without it the
  // list is all or nothing: a sync that compares against it must not mistake a broken note for a missing one.
  async list(folder: string, onBad?: (path: string, error: Error) => void): Promise<Note[]> {
    const dir = await this.resolve(folder);
    const names = await readdir(dir, { withFileTypes: true }).catch((e) => {
      if (e.code === 'ENOENT') return [];
      throw e;
    });
    const files = names.filter((d) => d.isFile() && d.name.endsWith('.md')).map((d) => join(folder, d.name)).sort();
    const notes = await Promise.all(files.map((f) => this.read(f).catch((e) => {
      if (e.code === 'ENOENT') return null;   // removed since the folder was read
      if (!onBad) throw e;
      onBad(f, e); return null;
    })));
    return notes.filter((n): n is Note => n !== null);
  }

  async ensureLayout(): Promise<void> {
    for (const f of Object.keys(FOLDERS)) await mkdir(await this.resolve(f), { recursive: true });
  }

  // Strictest of the note's own level and its folder level (local > summary > cloud). A note with no level of its own is local;
  // one that doesn't exist takes its folder's level.
  /** A note's frontmatter for its level: missing is undefined, unparseable is local. */
  async #levels(rel: string): Promise<Partial<Frontmatter> | undefined> {
    return this.read(rel).then((n) => n.fm, (e) => {
      if (e.code === 'ENOENT') return undefined;
      if (String(e.message).startsWith('Invalid frontmatter')) return { sensitivity: 'local', folders: {} } as Partial<Frontmatter>;
      throw e;
    });
  }

  /** Daniel's folder overrides, or 'local' if their file can't be parsed. */
  async folderLevels(): Promise<Record<string, unknown> | 'local'> {
    const cfg = await this.#levels('System/Sensitivity.md');
    if (cfg?.id === undefined && cfg?.sensitivity === 'local') return 'local'; // unparseable override file: fail protective
    return (cfg?.folders ?? {}) as Record<string, unknown>;
  }

  /** folders: folderLevels() for a caller checking many notes. Read it after their text, never before. */
  async sensitivityFor(rel: string, folders?: ReturnType<Vault['folderLevels']>): Promise<Sensitivity> {
    const canon = relative(this.root, await this.resolve(rel));
    const level = (v: unknown): Sensitivity | undefined => (LEVELS.includes(v as string) ? (v as Sensitivity) : undefined);
    const note = await this.#levels(canon);
    const over = await (folders ?? this.folderLevels());
    if (over === 'local') return 'local';
    let folder: Sensitivity = 'cloud';
    // APFS is case-insensitive: match folders case-insensitively (stricter on case-sensitive disks)
    const lc = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v]));
    const overL = lc(over);
    const defL = lc(FOLDERS) as Record<string, Sensitivity>;
    const parts = canon.split(sep).slice(0, -1);
    for (let i = parts.length; i > 0; i--) {
      const dir = parts.slice(0, i).join('/').toLowerCase();
      const l = level(overL[dir]) ?? defL[dir];
      if (l) { folder = l; break; }
    }
    const own: Sensitivity = note ? level(note.sensitivity) ?? 'local' : folder;
    return LEVELS.indexOf(own) < LEVELS.indexOf(folder) ? own : folder;
  }
}
