import type { Note } from './vault.ts';

// Wire records for the Plaid-backed finance notes (Pillars/Financial/...).
const meta = (n: Note) => ({ createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: 'service', ref: n.path } });
const generic = (n: Note): object => { const { created, updated, source, sensitivity, type, ...rest } = n.fm as any; return { ...rest, ...meta(n) }; };
export const accountRecord = (n: Note): object => ({ id: n.fm.id, name: n.fm.name, currency: 'USD', cash: n.fm.cash ?? 0, ...meta(n) });
// "Entered by you" wins: a basisOverride Daniel typed replaces Plaid's reported basis.
export const holdingRecord = (n: Note): object => {
  const f = n.fm as any;
  return { id: f.id, t: f.t, n: f.n, sh: f.sh, px: f.px, d: f.d ?? 0, plaid: Array.isArray(f.basisOverride) ? f.basisOverride : f.plaid ?? null, ...meta(n) };
};
export const cardRecord = generic;

