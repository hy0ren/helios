import type { Vault } from './vault.ts';
import { HttpError } from './auth.ts';
import { createQueue } from './queue.ts';

/** Daniel's own corrections to the Map, by note path: connections found by name that are wrong, and ones no note spells out. */
export interface MapFixes { hidden: [string, string][]; added: [string, string][] }
const path = 'System/Intelligence/map-corrections.md', MAX = 2000;
const pairs = (v: unknown): [string, string][] => Array.isArray(v) ? v.filter(p => Array.isArray(p) && p.length === 2 && p.every(x => typeof x === 'string')) : [];
const same = (a: string, b: string) => (p: [string, string]) => p[0] === a && p[1] === b || p[0] === b && p[1] === a;

export function createMapFixes(vault: Vault) {
  const serial = createQueue();
  async function read(): Promise<MapFixes> {
    const note = await vault.read(path).catch(e => { if (e?.code === 'ENOENT') return null; throw e; });
    return { hidden: pairs(note?.fm.hidden), added: pairs(note?.fm.added) };
  }
  async function change(v: any): Promise<void> {
    const { action, from, to } = v ?? {};
    if (![from, to].every(p => typeof p === 'string' && p.endsWith('.md') && p.length <= 1000) || from === to) throw new HttpError(400, 'Choose two different notes.');
    const fixes = await read(), key = action === 'hide' || action === 'show' ? 'hidden' : 'added';
    const rest = fixes[key].filter(p => !same(from, to)(p));
    if (action === 'hide' || action === 'join') {
      for (const p of [from, to]) await vault.read(p).catch(() => { throw new HttpError(404, 'One of those notes is gone.'); });
      if (rest.length >= MAX) throw new HttpError(409, 'The Map holds 2,000 corrections of each kind. Undo one first.');
      rest.push([from, to]);
    } else if (action !== 'show' && action !== 'part') throw new HttpError(400, 'Invalid change to the Map.');
    fixes[key] = rest;
    await vault.write(path, { id: 'map-corrections', type: 'map-corrections', sensitivity: 'local', source: { kind: 'user', ref: 'map-corrections' }, ...fixes }, 'Connections Daniel corrected on the Map.');
  }
  return { read, act: (v: unknown) => serial(() => change(v)) };
}
export type MapFixStore = ReturnType<typeof createMapFixes>;
