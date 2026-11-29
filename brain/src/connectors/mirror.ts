import { createHash } from 'node:crypto';
import type { Vault, Sensitivity } from '../vault.ts';

export interface Mirrored { key: string; title: string; fm: Record<string, unknown>; body: string }
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
// A file name from a title: no path, wiki-link or control characters, and short.
export const fileName = (title: string) => title.replace(/[\x00-\x1f\x7f/\\:*?"<>|#^[\]]/g, '-').replace(/^[.\s-]+|[.\s]+$/g, '').slice(0, 80) || 'Untitled';

// Read-only copies a connector owns in one vault folder: changed ones are rewritten, gone ones removed, the rest untouched.
// Owned means source { kind: 'service', ref: '<ref>:<key>' }; anything else in the folder is Daniel's and never touched.
export async function mirror(vault: Vault, o: { folder: string; ref: string; type: string; sensitivity: Sensitivity }, items: Mirrored[]) {
  const all = await vault.list(o.folder), owns = (n: { fm: any }) => n.fm.source?.kind === 'service' && String(n.fm.source.ref).startsWith(o.ref + ':');
  const existing = new Map(all.filter(owns).map(n => [String(n.fm.source.ref), n]));
  const used = new Set(all.filter(n => !owns(n)).map(n => n.path.toLowerCase())), keep = new Set<string>();
  for (const item of [...items].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) {
    const ref = `${o.ref}:${item.key}`, prior = existing.get(ref);
    let path = `${o.folder}/${fileName(item.title)}.md`;
    if (used.has(path.toLowerCase())) path = `${o.folder}/${fileName(item.title).slice(0, 72)} ${hash(item.key).slice(0, 6)}.md`;
    used.add(path.toLowerCase()); keep.add(path.toLowerCase());
    const same = prior && prior.path === path && prior.body === item.body && Object.entries(item.fm).every(([k, v]) => JSON.stringify(prior.fm[k]) === JSON.stringify(v));
    if (same) continue;
    if (prior && prior.path !== path) await vault.remove(prior.path);
    await vault.write(path, { id: `${o.ref}-${hash(item.key).slice(0, 16)}`, type: o.type, sensitivity: o.sensitivity, source: { kind: 'service', ref }, ...item.fm }, item.body);
  }
  for (const n of existing.values()) if (!keep.has(n.path.toLowerCase())) await vault.remove(n.path);
}
