import { lstat, opendir, realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { inside, protectedRoots } from './scope.ts';

export async function listLocalCheckouts(root: string | undefined, protectedPaths: string[]) {
  const checkouts: { name: string; path: string }[] = [];
  if (!root) return checkouts;
  const entry = await lstat(root).catch(() => null);
  if (!entry?.isDirectory() && !entry?.isSymbolicLink()) return checkouts;
  const folder = await realpath(root).catch(() => null);
  if (!folder) return checkouts;
  // The repo's unsync script moves GitHub next door and leaves this one symlink behind.
  if (entry.isSymbolicLink() && folder !== join(await realpath(dirname(root)), basename(root)+'.nosync')) return checkouts;
  const blocked = await protectedRoots({ cwd: folder, dirs: [], protectedPaths });
  const contains = (a: string, b: string) => process.platform === 'darwin' ? inside(a.toLowerCase(), b.toLowerCase()) : inside(a,b);
  if (blocked.some(path => contains(path, folder))) return checkouts;
  const directory = await opendir(folder).catch(() => null);
  if (!directory) return checkouts;
  let scanned = 0;
  for await (const entry of directory) {
    if (++scanned > 512 || checkouts.length >= 128) break;
    if (!entry.isDirectory() || entry.name.startsWith('.') || /[\x00-\x1f\x7f]/.test(entry.name)) continue;
    const path = join(folder,entry.name);
    if (blocked.some(protectedPath => contains(protectedPath,path) || contains(path,protectedPath))) continue;
    if (await realpath(path).catch(() => null) !== path) continue;
    const git = await lstat(join(path,'.git')).catch(() => null);
    if (git?.isDirectory() || git?.isFile()) checkouts.push({ name: entry.name, path });
  }
  return checkouts.sort((a,b) => a.name.localeCompare(b.name));
}
