import { execFile } from 'node:child_process';
import { lstat, opendir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { inside } from './scope.ts';
import { deniedByPolicy, protectionPolicy } from './protected.ts';

type Entry = { name: string; path: string; real: string };
export type FolderIndex = ReturnType<typeof createFolderIndex>;

const exec = promisify(execFile);
const packagedIndexer = fileURLToPath(new URL('../../../tools/folder-index/bin/helios-folder-index', import.meta.url));

// Every folder under home as [path, real] pairs, from the Rust helper (tools/folder-index, built by its build.sh).
// Built on first use and again in the background once a minute old; without the helper, search walks as before.
export function createFolderIndex(home: string, protectedPaths: string[], bin = packagedIndexer) {
  let current: { folders: [string, string][]; at: number } | null = null, building: Promise<void> | null = null;
  const build = () => building ??= (async () => {
    const info = await lstat(bin).catch(() => null);
    if (!info?.isFile() || info.mode & 0o022 || !(info.mode & 0o100) || process.getuid && info.uid !== process.getuid()) return;
    const { stdout } = await exec(bin, [resolve(home), ...protectedPaths.flatMap(p => ['--skip', p]), '--limit', '300000'],
      { env: { PATH: '/usr/bin:/bin' }, timeout: 120_000, killSignal: 'SIGKILL', maxBuffer: 128 * 1024 * 1024 });
    current = { folders: JSON.parse(stdout).folders, at: Date.now() };
  })().catch(() => {}).finally(() => { building = null; });
  const fresh = () => { if (!current || Date.now() - current.at > 60_000) build(); };
  return { warm: fresh, folders: async () => { if (!current) await build(); fresh(); return current?.folders ?? null; } };
}

// The folder picker's view of the Brain's Mac: folders only, inside home, never Helios data.
// `path` keeps link names as Daniel sees them (Documents/GitHub); `real` is where it lands, and the only thing checked or chosen.
export async function browseFolders(home: string, protectedPaths: string[], path?: unknown, query?: unknown, index?: FolderIndex) {
  const root = await realpath(home), homeLex = resolve(home);
  const blocked = await Promise.all(protectedPaths.map(p => realpath(p).catch(() => p)));
  const policy = protectionPolicy(root);
  const within = (a: string, b: string) => process.platform === 'darwin' ? inside(a.toLowerCase(), b.toLowerCase()) : inside(a, b);
  const hidden = (p: string) => !within(root, p) || blocked.some(b => within(b, p)) || deniedByPolicy(p, policy);

  if (path !== undefined && path !== '' && (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0') || path.length > 4096)) throw Error('Enter an absolute folder path');
  const lex = resolve((path as string) || homeLex);
  const folder = await realpath(lex).catch(() => { throw Error('That folder does not exist'); });
  if (!(await stat(folder)).isDirectory()) throw Error('That is not a folder');
  if (hidden(folder)) throw Error('That folder is not available here');
  const base = within(homeLex, lex) ? homeLex : root, shown = base === homeLex ? lex : folder;

  // Each child folder, links followed only when they land inside home.
  const children = async (dir: string, real: string, limit: number) => {
    const out: Entry[] = [];
    const entries = await opendir(real).catch(() => null);
    if (!entries) return out;
    let scanned = 0;
    for await (const entry of entries) {
      if (++scanned > 4000 || out.length >= limit) break;
      const name = entry.name;
      if (name.startsWith('.') || /[\x00-\x1f\x7f]/.test(name) || name === 'node_modules' || real === root && name === 'Library') continue;
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const target = entry.isDirectory() ? join(real, name) : await realpath(join(real, name)).catch(() => '');
      if (!target || hidden(target) || entry.isSymbolicLink() && !(await stat(target).catch(() => null))?.isDirectory()) continue;
      out.push({ name, path: join(dir, name), real: target });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  const withGit = (list: Entry[]) => Promise.all(list.map(async f => ({ ...f, git: !!(await lstat(join(f.real, '.git')).catch(() => null)) })));

  const view = { path: shown, real: folder, name: shown === base ? 'Home' : basename(shown), parent: shown === base ? null : dirname(shown), home: base };
  const q = typeof query === 'string' ? query.trim().toLowerCase().slice(0, 100) : '';
  if (!q) { index?.warm(); return { ...view, folders: await withGit(await children(shown, folder, 500)), truncated: false }; }
  const rank = (f: Entry) => f.name.toLowerCase() === q ? 0 : f.name.toLowerCase().startsWith(q) ? 1 : 2;
  const ranked = (list: Entry[]) => list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

  // Every match below the folder in view, named as reached from it; one per real folder.
  const indexed = await index?.folders();
  if (indexed) {
    const found = new Map<string, Entry>();
    for (const [p, r] of indexed) {
      const name = basename(p);
      if (!name.toLowerCase().includes(q) || found.has(r) || hidden(r)) continue;
      const at = p !== shown && within(shown, p) ? p : r !== folder && within(folder, r) ? shown + r.slice(folder.length) : '';
      if (at) found.set(r, { name, path: at, real: r });
    }
    const all = ranked([...found.values()]);
    return { ...view, folders: await withGit(all.slice(0, 60)), truncated: all.length > 60, query: q };
  }

  // Without the index: breadth-first name match with fixed budgets.
  const found: Entry[] = [], seen = new Set([folder]), deadline = Date.now() + 2500;
  let queue: Entry[] = [{ name: '', path: shown, real: folder }], depth = 0, truncated = false;
  while (queue.length && depth++ < 6) {
    const next: Entry[] = [];
    for (const dir of queue) {
      if (Date.now() > deadline || seen.size > 20000) { truncated = true; break; }
      for (const child of await children(dir.path, dir.real, 4000)) {
        if (child.name.toLowerCase().includes(q) && !found.some(f => f.real === child.real)) found.push(child);
        if (seen.has(child.real)) continue;
        seen.add(child.real);
        next.push(child);
      }
      if (found.length >= 60) { truncated = true; break; }
    }
    if (truncated) break;
    queue = next;
  }
  return { ...view, folders: await withGit(ranked(found.slice(0, 60))), truncated, query: q };
}
