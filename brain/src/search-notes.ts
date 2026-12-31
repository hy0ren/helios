import { stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { buildMap } from './map.ts';
import { HttpError } from './auth.ts';
import type { Index } from './index-db.ts';
import type { MapFixes } from './map-fixes.ts';
import type { Sensitivity, Vault } from './vault.ts';

export interface About { kind: 'person' | 'project'; id: string; name: string; path: string }
export interface SearchFilter { about?: About; level?: Sensitivity; since?: number }
const COLLECTION = { person: 'people', project: 'projects' } as const;

/** The filters in a search address, or undefined when there are none. */
export function searchFilter(params: URLSearchParams, index: Pick<Index, 'list'>): SearchFilter | undefined {
  const about = params.get('about'), level = params.get('level'), since = params.get('since'), f: SearchFilter = {};
  if (about) {
    const [, kind, id] = /^(person|project):(.+)$/.exec(about) ?? [];
    const found = (kind ? index.list(COLLECTION[kind as About['kind']]) : []).find(r => (r as { id?: string }).id === id) as { name?: string; provenance?: { ref?: string } } | undefined;
    if (!found?.name || !found.provenance?.ref) throw new HttpError(400, 'Choose a person or project that’s still in Helios.');
    f.about = { kind: kind as About['kind'], id, name: found.name, path: found.provenance.ref };
  }
  if (level) {
    if (level !== 'local' && level !== 'summary' && level !== 'cloud') throw new HttpError(400, 'Unknown privacy level');
    f.level = level;
  }
  if (since) {
    f.since = Date.parse(since);
    if (!Number.isFinite(f.since)) throw new HttpError(400, 'Unknown date');
  }
  return about || level || since ? f : undefined;
}

/** Notes that pass every filter, for Daniel's own screen only. "About" is the person's or project's own note, the notes in a project's folder,
 *  and every note the Map joins to it, so his corrections there count here; the level is the one models are held to; the date is the file's own. */
export async function searchNotes(q: string, f: SearchFilter, d: { index: Pick<Index, 'search' | 'mapRows' | 'mentioning'>; vault: Pick<Vault, 'resolve' | 'sensitivityFor' | 'folderLevels'>; fixes?: MapFixes }, limit = 30) {
  let near: Map<string, string> | undefined;
  if (f.about) {
    const map = buildMap(d.index, d.fixes), own = map.nodes.findIndex(n => n.path === f.about!.path), ids = new Set([own]);
    for (const [a, b] of map.links) if (a === own) ids.add(b); else if (b === own) ids.add(a);
    if (f.about.kind === 'project') map.nodes.forEach((n, i) => { if (n.path.startsWith(dirname(f.about!.path) + '/')) ids.add(i); });
    near = new Map([...ids].filter(i => i >= 0).map(i => [map.nodes[i].path, map.nodes[i].title]));
  }
  const found = q.trim().length >= 2 ? d.index.search(q, 500).filter(n => !near || near.has(n.path))
    : [...near ?? []].map(([path, title]) => ({ path, title, folder: '', snippet: '' }));
  const folders = d.vault.folderLevels();
  folders.catch(() => {});   // each note below reports it
  const checked = await Promise.all(found.map(async n => {
    // Unreadable or gone: its level is unknown, so it can't be shown as passing.
    const [level, file] = await Promise.all([d.vault.sensitivityFor(n.path, folders), d.vault.resolve(n.path).then(p => stat(p))]).catch(() => []);
    return level && file ? { ...n, level, updated: file.mtime.toISOString() } : null;
  }));
  const kept = checked.filter(n => n !== null).filter(n => (!f.level || n.level === f.level) && (f.since === undefined || Date.parse(n.updated) >= f.since));
  if (q.trim().length < 2) kept.sort((a, b) => b.updated.localeCompare(a.updated));
  return kept.slice(0, limit);
}
