import { dirname, posix } from 'node:path';
import type { Note } from './vault.ts';
import type { Index } from './index-db.ts';
import type { MapFixes } from './map-fixes.ts';

export type Reason = 'linked' | 'cited' | 'added' | 'mentions';
export interface NoteLink { kind: 'linked' | 'cited'; target: string; wiki: boolean }   // as written; resolved in buildMap
export interface MapNode { path: string; title: string; kind: 'project' | 'person' | 'chat' | 'note'; id?: string; record?: 'Event' | 'Mission' | 'Decision' | 'Meeting' }
export interface MapView { nodes: MapNode[]; links: [from: number, to: number, why: Reason][]; hidden: [number, number][] }   // numbers index into nodes

const KIND = { projects: 'project', people: 'person', chats: 'chat' } as const;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

function withoutCode(body: string): string {
  let fence = '';
  return body.split('\n').map(line => {
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length)) fence = '';
      return '';
    }
    if (mark) { fence = mark; return ''; }
    return line.replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, ' ');
  }).join('\n');
}

/** What a note points at: wiki links, Markdown links to notes, and the vault notes a chat's answers cited. */
export function linksIn(note: Note): NoteLink[] {
  const found = new Map<string, NoteLink>();
  const add = (kind: NoteLink['kind'], target: string, wiki = false) => { if (target) found.set(`${kind} ${wiki} ${target}`, { kind, target, wiki }); };
  const body = withoutCode(note.body);
  for (const m of body.matchAll(/\[\[([^[\]\n]+)\]\]/g)) add('linked', m[1].split(/\\?\||[#^]/)[0].trim(), true);
  for (const m of body.matchAll(/\]\(\s*(?:<([^<>\n]*)>|([^\s()<>]+(?:\([^\s()]*\)[^\s()<>]*)*))(?:\s+["'(][^\n]*?)?\s*\)/g)) {
    const url = m[1] ?? m[2];
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url)) continue;
    try {
      const target = decodeURIComponent(url.split(/[#?]/)[0]);
      if (/^\.?$|\.md$/i.test(posix.extname(target))) add('linked', target);
    } catch { /* a bad % escape points nowhere */ }
  }
  for (const turn of Array.isArray(note.fm.turns) ? note.fm.turns : []) {
    for (const s of Array.isArray(turn?.sources) ? turn.sources : []) if (s?.lib === 'Vault' && typeof s.ref === 'string') add('cited', s.ref);
  }
  return [...found.values()];
}

const key = (path: string) => path.normalize('NFC').toLowerCase();
const byPath = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** Every note, and what joins them. Titles and connections only: this goes to Daniel's own screen, never to a model. */
export function buildMap(index: Pick<Index, 'mapRows' | 'mentioning'>, fixes: MapFixes = { hidden: [], added: [] }): MapView {
  const rows = index.mapRows(), records = new Map(rows.records.map(r => [r.ref, r]));
  const nodes: MapNode[] = rows.notes.map(({ path, title }) => {
    const r = records.get(path);
    return r ? { path, title: r.name || title, kind: KIND[r.type], id: r.id } : { path, title, kind: 'note' as const };
  }).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const at = new Map(nodes.map((n, i) => [n.path, i]));

  const files = new Map<string, string>(), names = new Map<string, string[]>(), titles = new Map<string, string[]>();
  const push = (map: Map<string, string[]>, k: string, path: string) => { const list = map.get(k); if (list) list.push(path); else map.set(k, [path]); };
  for (const { path, title } of nodes) {
    if (!files.has(key(path))) files.set(key(path), path);
    push(names, posix.basename(key(path)).replace(/\.md$/, ''), path);
    push(titles, title, path);
  }
  const nearest = (paths: string[] | undefined, from: string) => paths?.length
    ? [...paths].sort((a, b) => Number(dirname(b) === dirname(from)) - Number(dirname(a) === dirname(from)) || byPath(a, b))[0] : undefined;
  const wiki = (target: string, from: string) => {
    const want = key(target).replace(/^\/+|\.md$/g, '');
    const same = names.get(posix.basename(want));
    return nearest(want.includes('/') ? same?.filter(p => `/${key(p)}`.endsWith(`/${want}.md`)) : same, from) ?? nearest(titles.get(target), from);
  };
  const file = (path: string) => { const k = key(posix.normalize(path)).replace(/^\/+/, ''); return files.get(k) ?? files.get(`${k}.md`); };
  const markdown = (target: string, from: string) => file(posix.join(dirname(from), target)) ?? file(target);

  const links = new Map<string, MapView['links'][number]>();
  const join = (from: string, to: string | undefined, why: Reason) => {
    const a = at.get(from), b = to === undefined ? undefined : at.get(to);
    if (a !== undefined && b !== undefined && a !== b) links.set(`${a} ${b} ${why}`, [a, b, why]);
  };
  for (const l of rows.links) join(l.source, l.kind === 'cited' ? file(l.target) : l.wiki ? wiki(l.target, l.source) : markdown(l.target, l.source), l.kind);
  for (const [a, b] of fixes.added) join(a, b, 'added');
  const pair = (a: string, b: string) => a < b ? `${a}\n${b}` : `${b}\n${a}`, wrong = new Set(fixes.hidden.map(([a, b]) => pair(a, b))), hidden = new Map<string, [number, number]>();
  for (const r of rows.records) {
    if (r.type === 'chats' || !at.has(r.ref)) continue;
    for (const path of index.mentioning(r.name)) {
      if (!wrong.has(pair(path, r.ref))) join(path, r.ref, 'mentions');
      else if (at.has(path)) hidden.set(pair(path, r.ref), [at.get(path)!, at.get(r.ref)!]);
    }
  }
  return { nodes, links: [...links.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1)), hidden: [...hidden.values()] };
}
