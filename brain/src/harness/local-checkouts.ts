import { lstat, opendir, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { inside, protectedRoots, roots } from './scope.ts';
import { deniedByPolicy, protectionPolicy } from './protected.ts';

const contains = (a: string, b: string) => process.platform === 'darwin' ? inside(a.toLowerCase(), b.toLowerCase()) : inside(a,b);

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

export async function discoverProjectRepositories(folder: unknown, protectedPaths: string[]) {
  if (typeof folder !== 'string' || !isAbsolute(folder) || folder.length > 4096 || /[\x00-\x1f\x7f]/.test(folder)) {
    throw Error('Enter an absolute project folder path');
  }
  const policy = protectionPolicy();
  if (deniedByPolicy(folder, policy)) throw Error('This project folder is unavailable for discovery');
  const cwd = await realpath(folder).catch(() => { throw Error('This project folder is unavailable for discovery'); });
  const scope = {cwd, dirs:[], protectedPaths};
  const blocked = await protectedRoots(scope);
  if (blocked.some(path => contains(path,cwd)) || !await roots(scope).catch(() => null)) {
    throw Error('This project folder is unavailable for discovery');
  }

  const repositories: string[] = [], parents: string[] = [cwd];
  let scanned = 0, truncated = false;
  const deadline = Date.now() + 1500;
  for (const parent of parents) {
    if (truncated) break;
    if (await realpath(parent).catch(() => null) !== parent) continue;
    const dir = await opendir(parent).catch(() => null);
    if (!dir) continue;
    for await (const entry of dir) {
      if (++scanned > 512 || Date.now() > deadline) { truncated = true; break; }
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules' || /[\x00-\x1f\x7f]/.test(entry.name)) continue;
      const path = join(parent, entry.name);
      if (blocked.some(root => contains(root,path) || contains(path,root)) || deniedByPolicy(path,policy)) continue;
      if (await realpath(path).catch(() => null) !== path) continue;
      const git = await lstat(join(path,'.git')).catch(() => null);
      if (git?.isDirectory()) {
        if (repositories.length >= 32) { truncated = true; break; }
        repositories.push(path);
      } else if (!git && parent === cwd) parents.push(path);
    }
  }
  repositories.sort((a,b) => a.localeCompare(b));
  return {repositories,truncated};
}
