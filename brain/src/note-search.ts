import { noteTitle, type Index } from './index-db.ts';
import type { Vault, Note, Sensitivity } from './vault.ts';
import { sensitivityOf, strictest } from './router.ts';

// short: the part of a longer `s` to show and save.
export interface Passage { lib: 'Vault'; t: string; ref: string; s: string; short?: string; sensitivity: Sensitivity }
export interface SearchOptions { local: boolean; exclude?: string[]; folders?: string[]; limit?: number; chars?: number }

const filler = new Set(('about after all also am an and any anything are as ask at be been before being but by can could did didn do does doesn doing don ' +
  'evening explain find for from get give good had has have he hello her here hey hi him his how if in into is isn it its just know let like ll ' +
  'me morning afternoon my no not note notes of ok okay on one or our out over please re say search she should show so some something ' +
  'tell than thank thanks that the their them then there these they thing this those to up us ve was wasn we were what when where which ' +
  'who whom why will with would yes you your').split(' '));

// Folds as FTS5's unicode61 tokenizer does: Latin accents go, everything but letters and digits splits.
function fold(s: string): string {
  const low = s.toLowerCase();
  return /[^\x00-\x7f]/.test(low) ? low.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC') : low;
}
const tokens = (s: string): string[] => fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];

export function questionTerms(q: string): string[] {
  return [...new Set(tokens(q))].filter(w => w.length > 1 && !filler.has(w)).slice(0, 16);
}

/** How often each term starts a word in the text. */
function counts(text: string, terms: string[]): number[] {
  const folded = fold(text);
  return terms.map(term => {
    let n = 0;
    for (let at = folded.indexOf(term); at >= 0; at = folded.indexOf(term, at + 1)) {
      if (!/[\p{L}\p{N}]$/u.test(folded.slice(Math.max(0, at - 2), at))) n++;
    }
    return n;
  });
}
const distinct = (c: number[]) => c.filter(Boolean).length;
const halfHeld = (c: number[]) => c.length > 0 && distinct(c) * 2 >= c.length;

// ponytail: words match by prefix, so "decided" doesn't find "decide". Add FTS5's porter tokenizer if real questions miss.
function hitsIn(text: string, terms: string[]): { term: string; at: number; end: number }[] {
  const hits = [];
  for (const m of text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    for (const word of tokens(m[0])) {
      for (const term of terms) if (word.startsWith(term)) hits.push({ term, at: m.index, end: m.index + m[0].length });
    }
  }
  return hits;
}

/** The `chars` of body holding the most distinct terms, with them near the middle. */
function window(body: string, hits: ReturnType<typeof hitsIn>, chars: number): string {
  const count = new Map<string, number>();
  let best = 0, from = 0, to = 0;
  for (let i = 0, j = 0; i < hits.length; i++) {
    count.set(hits[i].term, (count.get(hits[i].term) ?? 0) + 1);
    for (; j < i && hits[i].end - hits[j].at > chars; j++) {
      const left = count.get(hits[j].term)! - 1;
      if (left) count.set(hits[j].term, left); else count.delete(hits[j].term);
    }
    if (count.size > best) { best = count.size; from = hits[j].at; to = hits[i].end; }
  }
  const start = Math.max(0, Math.min(from - Math.max(0, Math.floor((chars - (to - from)) / 2)), body.length - chars));
  // Don't cut a surrogate pair at either end.
  const from16 = /^[\udc00-\udfff]/.test(body.charAt(start)) && /[\ud800-\udbff]/.test(body.charAt(start - 1)) ? start + 1 : start;
  return body.slice(from16, start + chars).replace(/[\ud800-\udbff]$/, '');
}

// ponytail: bm25 only picks candidates, never the order: it weighs words by private notes too. 50 are looked at, and up
// to 200 when too few of those may be shown. Both cuts still lean on bm25 (accepted), and `private` counts only what
// was looked at. Page through if a vault outgrows it.
const CANDIDATES = 50;
const MOST = 200;
const BATCH = 16;
const SHOWN = 1200;

export function createNoteSearch(d: { index: Pick<Index, 'matches'>; vault: Pick<Vault, 'read' | 'sensitivityFor' | 'folderLevels'> }) {
  // The index only says where to look: text and level come from the file, the levels read after the texts.
  const missing = (e: NodeJS.ErrnoException) => e.code === 'ENOENT' ? 'gone' as const : 'unreadable' as const;
  async function fresh(paths: string[]) {
    const notes = await Promise.all(paths.map(p => d.vault.read(p).catch(missing)));
    const folders = d.vault.folderLevels();
    folders.catch(() => {});   // each note below reports it
    // The rule for attached notes too: a note with no level of its own is local.
    return Promise.all(notes.map(async note => typeof note === 'string' ? note
      : d.vault.sensitivityFor(note.path, folders).then(s => ({ note, sensitivity: strictest(s, sensitivityOf([note])) }), missing)));
  }

  return async function search(q: string, o: SearchOptions): Promise<{ passages: Passage[]; private: number }> {
    const terms = questionTerms(q), passages: Passage[] = [], limit = o.limit ?? 5;
    let withheld = 0;
    const permitted: { note: Note; title: string; sensitivity: Sensitivity; rank: number[] }[] = [];
    async function look(candidates: ReturnType<Index['matches']>) {
      const found = candidates.filter(n => !o.exclude?.includes(n.path) && halfHeld(counts(`${n.title}\n${n.body}`, terms)));
      for (let i = 0; i < found.length; i += BATCH) {
        for (const r of await fresh(found.slice(i, i + BATCH).map(n => n.path))) {
          if (r === 'gone') continue;
          if (r === 'unreadable') { if (!o.local) withheld++; continue; }
          const { note, sensitivity } = r, title = noteTitle(note), all = counts(`${title}\n${note.body}`, terms);
          if (!halfHeld(all)) continue;
          if (!o.local && sensitivity !== 'cloud') { withheld++; continue; }
          // Hits for its length, so a long transcript doesn't beat a short note on the subject.
          const density = all.reduce((a, b) => a + b) / (title.length + note.body.length);
          permitted.push({ note, title, sensitivity, rank: [distinct(all), distinct(counts(title, terms)), density] });
        }
      }
    }
    const first = d.index.matches(terms, CANDIDATES, o.folders);
    await look(first);
    if (permitted.length < limit && first.length === CANDIDATES) {
      const seen = new Set(first.map(n => n.path));
      await look(d.index.matches(terms, MOST, o.folders).filter(n => !seen.has(n.path)));
    }
    permitted.sort((a, b) => b.rank[0] - a.rank[0] || b.rank[1] - a.rank[1] || b.rank[2] - a.rank[2] || (a.note.path < b.note.path ? -1 : 1));
    for (const { note, title, sensitivity } of permitted.slice(0, limit)) {
      const s = window(note.body, hitsIn(note.body, terms), o.chars ?? SHOWN);
      passages.push({ lib: 'Vault', t: title, ref: note.path, s, ...(s.length > SHOWN ? { short: window(s, hitsIn(s, terms), SHOWN) } : {}), sensitivity });
    }
    return { passages, private: withheld };
  };
}
export type NoteSearch = ReturnType<typeof createNoteSearch>;
