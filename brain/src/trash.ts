import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { TRASH, type Vault } from './vault.ts';

// Deleting from the UI moves a note or folder to <vault>/Helios/.trash/<top folder>/ with a .json sidecar saying where
// it came from. Nothing is erased until Daniel empties it; search, collections and off-site backups all skip it.
export interface TrashEntry { id: string; name: string; kind: string; from: string; at: string | null }
interface Sidecar { name: string; from: string; at: string; extra?: Record<string, unknown> }
const KIND: Record<string, string> = { Projects: 'Project', Spaces: 'Page or section', People: 'Person', Agents: 'Agent', Watches: 'Watch' };
const missing = (e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e; return null; };
const stamped = (entry: string) => { const ext = extname(entry), stem = basename(entry, ext), m = /^(.*) (\d{13,})$/.exec(stem); return { name: m?.[1] ?? stem, ext, ms: m ? Number(m[2]) : null }; };

export async function notesUnder(vault: Vault, rel: string): Promise<string[]> {
  const abs = await vault.resolve(rel);
  if ((await lstat(abs)).isFile()) return rel.toLowerCase().endsWith('.md') ? [rel] : [];
  return (await readdir(abs, { recursive: true })).filter(f => f.toLowerCase().endsWith('.md')).map(f => `${rel}/${f}`);
}

// Moves rel into the trash; returns the note paths that left the vault proper.
export async function moveToTrash(vault: Vault, rel: string, name: string, extra?: Record<string, unknown>): Promise<string[]> {
  const paths = await notesUnder(vault, rel), top = rel.split('/')[0], ext = extname(rel), stem = basename(rel, ext);
  await mkdir(await vault.resolve(`${TRASH}/${top}`), { recursive: true });
  let at = Date.now(), dest = await vault.resolve(`${TRASH}/${top}/${stem} ${at}${ext}`);
  while (await lstat(dest).catch(missing)) dest = await vault.resolve(`${TRASH}/${top}/${stem} ${++at}${ext}`);
  await rename(await vault.resolve(rel), dest);
  const side: Sidecar = { name, from: rel, at: new Date().toISOString(), ...(extra ? { extra } : {}) };
  await writeFile(`${dest}.json`, JSON.stringify(side));
  return paths;
}

const encode = (rel: string) => Buffer.from(rel).toString('base64url');
function decode(id: string): string | null {
  const rel = Buffer.from(id, 'base64url').toString();
  return /^[^/\\]+\/[^/\\]+$/.test(rel) && !rel.split('/').some(s => s === '.' || s === '..') && !rel.endsWith('.json') ? rel : null;
}
async function sidecar(vault: Vault, rel: string): Promise<Sidecar> {
  const [top, entry] = rel.split('/'), { name, ext } = stamped(entry);
  const raw = await readFile(`${await vault.resolve(`${TRASH}/${rel}`)}.json`, 'utf8').catch(missing);
  return raw ? JSON.parse(raw) : { name, from: `${top}/${name}${ext}`, at: '' };
}

export async function listTrash(vault: Vault): Promise<TrashEntry[]> {
  const out: TrashEntry[] = [], root = await vault.resolve(TRASH);
  for (const top of (await readdir(root, { withFileTypes: true }).catch(missing)) ?? []) {
    if (!top.isDirectory()) continue;
    for (const entry of (await readdir(join(root, top.name))).filter(e => !e.endsWith('.json') && !e.startsWith('.'))) {
      const rel = `${top.name}/${entry}`, side = await sidecar(vault, rel).catch(() => null), ms = stamped(entry).ms;
      if (side) out.push({ id: encode(rel), name: side.name, kind: KIND[top.name] ?? 'Item', from: side.from, at: side.at || (ms ? new Date(ms).toISOString() : null) });
    }
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export async function restoreFromTrash(vault: Vault, id: string): Promise<{ paths: string[]; from: string; extra?: Record<string, unknown> } | 'gone' | 'taken'> {
  const rel = decode(id);
  if (!rel) return 'gone';
  const abs = await vault.resolve(`${TRASH}/${rel}`);
  if (!await lstat(abs).catch(missing)) return 'gone';
  const side = await sidecar(vault, rel), target = await vault.resolve(side.from);
  if (await lstat(target).catch(missing)) return 'taken';
  await mkdir(dirname(target), { recursive: true });
  await rename(abs, target);
  await rm(`${abs}.json`, { force: true });
  return { paths: await notesUnder(vault, side.from), from: side.from, extra: side.extra };
}

// The ids of the notes at an absolute path, read as text so a note with broken frontmatter still counts.
async function idsUnder(abs: string): Promise<string[]> {
  const stat = await lstat(abs).catch(missing);
  if (!stat) return [];
  const files = stat.isDirectory() ? (await readdir(abs, { recursive: true, withFileTypes: true })).filter(f => f.isFile()).map(f => join(f.parentPath, f.name)) : stat.isFile() ? [abs] : [];
  const ids = await Promise.all(files.filter(f => f.toLowerCase().endsWith('.md')).map(async f => /^id:\s*["']?([\w-]+)/m.exec(await readFile(f, 'utf8').catch(() => ''))?.[1]));
  return ids.filter(id => id !== undefined);
}

export async function purgeFromTrash(vault: Vault, id: string): Promise<boolean> {
  const rel = decode(id);
  if (!rel) return false;
  const abs = await vault.resolve(`${TRASH}/${rel}`);
  if (!await lstat(abs).catch(missing)) return false;
  const ids = vault.versions ? await idsUnder(abs) : [];
  await rm(abs, { recursive: true, force: true });
  await rm(`${abs}.json`, { force: true });
  await vault.versions?.erase(ids);
  return true;
}

export async function emptyTrash(vault: Vault) {
  const abs = await vault.resolve(TRASH), ids = vault.versions ? await idsUnder(abs) : [];
  await rm(abs, { recursive: true, force: true });
  await vault.versions?.erase(ids);
}
