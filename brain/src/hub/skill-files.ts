import { createHash, randomUUID } from 'node:crypto';
import { constants, type FileHandle } from 'node:fs';
import { chmod, lstat, mkdir, open, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// A skill is its whole folder: SKILL.md plus the references, scripts and assets beside it (Daniel's call, Dec 5). Every
// regular file is copied byte for byte, 0644 or 0755 as the source was user-executable. Links, devices and Finder litter
// never are, so a copy never reaches outside the folder. Over the limits a skill is refused whole, never copied in part.
export const MAX_BYTES = 64 * 1024 * 1024, MAX_FILES = 5000, LIMIT_TEXT = '64 MB, 5,000 files';
export interface SkillFile { size: number; hash: string; exec: boolean }
export type Listing = Map<string, SkillFile>;
export class TooLarge extends Error { constructor(dir: string) { super(`over the skill limit (${LIMIT_TEXT}): ${dir}`); } }

const SKIP = new Set(['.DS_Store']);
const openPlain = (p: string) => open(p, constants.O_RDONLY | constants.O_NOFOLLOW);

// Relative path to file, read through no link inside the folder (the folder itself may be one: installers link skills in).
// null when there's no folder (a skill is one that holds SKILL.md: callers check). hash: false skips reading contents (a listing for display).
// ponytail: hashes every file on each call (~0.3 s for a 40 MB skill); cache by inode, size and mtime if Sync gets slow.
export async function listSkillFiles(dir: string | null, o: { hash?: boolean } = {}): Promise<Listing | null> {
  const root = dir && await realpath(dir).catch(() => null);
  if (!root) return null;
  const out: Listing = new Map();
  let bytes = 0;
  async function walk(rel: string) {
    for (const e of (await readdir(join(root!, rel), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (SKIP.has(e.name)) continue;
      if (e.isDirectory()) { await walk(r); continue; }
      if (!e.isFile()) continue;
      const fh = await openPlain(join(root!, r)).catch(() => null); // swapped for a link since readdir: skipped
      if (!fh) continue;
      try {
        const st = await fh.stat();
        if (!st.isFile()) continue;
        bytes += st.size;
        if (out.size >= MAX_FILES || bytes > MAX_BYTES) throw new TooLarge(dir!);
        out.set(r, { size: st.size, exec: (st.mode & 0o100) !== 0, hash: o.hash === false ? '' : sha(await fh.readFile()) });
      } finally { await fh.close(); }
    }
  }
  await walk('');
  return out;
}
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const same = (a: SkillFile | undefined, b: SkillFile) => !!a && a.hash === b.hash && a.exec === b.exec;

// One digest for a whole folder: any file's content, mode, addition or removal changes it.
export const fingerprint = (l: Listing) => sha([...l].map(([r, f]) => `${r}\0${f.hash}\0${f.exec}`).sort().join('\n'));

// What a sync changes besides SKILL.md's text (shown in full elsewhere): one line per file, then a digest of the whole set,
// so a file edited after Daniel approved changes the diff and isn't written. Long lists are cut; the digest still covers them.
export function fileChanges(have: Listing | null, want: Listing, prune: boolean): string[] {
  const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
  const line = (mark: string, r: string, f: SkillFile) => `${mark} ${r} (${kb(f.size)}, ${f.hash.slice(0, 8)}${f.exec ? ', executable' : ''})`;
  const all: string[] = [];
  for (const [r, f] of want) if (r !== 'SKILL.md' && !same(have?.get(r), f)) all.push(line(have?.has(r) ? '~' : '+', r, f));
  if (prune && have) for (const r of have.keys()) if (!want.has(r)) all.push(`- ${r}`);
  if (!all.length) return [];
  const size = [...want.values()].reduce((n, f) => n + f.size, 0);
  return [...all.slice(0, 40), ...(all.length > 40 ? [`… and ${all.length - 40} more`] : []),
    `= ${want.size} files, ${kb(size)}, ${sha(all.join('\n') + fingerprint(want)).slice(0, 12)}`];
}

// The path to write `rel` at under `root`, making folders as needed and refusing a link or file in the way.
export async function inside(root: string, rel: string): Promise<string> {
  await mkdir(root, { recursive: true, mode: 0o755 });
  let p = root;
  for (const part of rel.split('/').slice(0, -1)) {
    p = join(p, part);
    const st = await lstat(p).catch(() => null);
    if (!st) await mkdir(p, { mode: 0o755 });
    else if (!st.isDirectory()) throw new Error(`${rel}: something other than a folder is in the way`);
  }
  return join(p, rel.split('/').pop()!);
}

// Atomic like every hub write: tmp file with wx, then rename (which replaces a link at the target, never follows it).
export async function writeAtomic(abs: string, data: Buffer | string, mode = 0o644) {
  const tmp = `${abs}.tmp-${process.pid}-${randomUUID()}`;
  try { await writeFile(tmp, data, { flag: 'wx' }); await chmod(tmp, mode); await rename(tmp, abs); }
  catch (e) { await unlink(tmp).catch(() => {}); throw e; }
}

// Makes `dest` hold `want`, read from `src`: only changed files are written. With prune, files `have` holds and `want` lacks
// are removed (only for a folder the hub created). `to` maps a relative path to where it's written (vault paths go through
// Vault.resolve). A source file that no longer matches what was planned is refused: never written blind.
export async function copySkill(src: string, want: Listing, have: Listing | null, to: (rel: string) => Promise<string>, prune = false) {
  const root = await realpath(src);
  for (const [r, f] of want) {
    if (same(have?.get(r), f)) continue;
    let fh: FileHandle | undefined, data: Buffer;
    try { fh = await openPlain(join(root, r)); data = await fh.readFile(); } finally { await fh?.close(); }
    if (sha(data) !== f.hash) throw new Error(`${r} changed since Sync planned it`);
    await writeAtomic(await to(r), data, f.exec ? 0o755 : 0o644);
  }
  if (prune && have) for (const r of have.keys()) if (!want.has(r)) await unlink(await to(r)).catch(() => {});
}
