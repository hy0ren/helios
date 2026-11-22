import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import type { Vault } from '../vault.ts';
import type { Index } from '../index-db.ts';
import { peopleNotes, personRecord } from '../people.ts';
import { normalizeEmail } from './contacts.ts';

const MAX = 50 * 1024 * 1024;
const bad = () => new Error('Not a LinkedIn export: no Connections.csv in the zip');

// The one file we need from the export zip, read straight from the central directory (stored or deflated).
function connectionsCsv(zip: Buffer): string {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw bad();
  let p = zip.readUInt32LE(eocd + 16);
  for (let n = zip.readUInt16LE(eocd + 10); n > 0 && p + 46 <= zip.length; n--) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw bad();
    const method = zip.readUInt16LE(p + 10), size = zip.readUInt32LE(p + 20), full = zip.readUInt32LE(p + 24), nameLen = zip.readUInt16LE(p + 28);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen), local = zip.readUInt32LE(p + 42);
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
    if (!/(^|\/)Connections\.csv$/i.test(name)) continue;
    if (full > MAX || zip.readUInt32LE(local) !== 0x04034b50) throw bad();
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28), data = zip.subarray(start, start + size);
    if (method === 0) return data.toString('utf8');
    if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX }).toString('utf8');
    throw bad();
  }
  throw bad();
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; continue; }
    if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const safeName = (s: string) => s.replace(/[/\\:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+/, '').trim().slice(0, 100) || 'Person';

// Connections become People: a match (email, else full name) is left as Daniel has it; anyone new joins Professional network.
export async function importLinkedIn(d: { vault: Vault; index: Pick<Index, 'upsert'> }, zip: Buffer): Promise<{ created: number; matched: number }> {
  const rows = parseCsv(connectionsCsv(zip));
  const at = rows.findIndex(r => r[0]?.trim() === 'First Name');
  if (at < 0) throw bad();
  const col = Object.fromEntries(rows[at].map((h, i) => [h.trim(), i]));
  const { notes, paths } = await peopleNotes(d.vault);
  const people = notes.filter(n => n.fm.type === 'person');
  const taken = new Set(paths.map(p => p.toLowerCase()));
  let created = 0, matched = 0;
  for (const r of rows.slice(at + 1)) {
    const get = (k: string) => (r[col[k]] ?? '').trim();
    const name = `${get('First Name')} ${get('Last Name')}`.trim(), email = normalizeEmail(get('Email Address'));
    if (!name) continue;
    const hit = (email && people.find(n => Array.isArray(n.fm.handles) && n.fm.handles.includes(email)))
      || people.find(n => typeof n.fm.name === 'string' && n.fm.name.toLowerCase() === name.toLowerCase());
    if (hit) { matched++; continue; }
    let rel = `People/${safeName(name)}.md`;
    for (let i = 2; taken.has(rel.toLowerCase()); i++) rel = `People/${safeName(name)} (${i}).md`;
    taken.add(rel.toLowerCase());
    const url = get('URL');
    const note = await d.vault.write(rel, { id: `person-${hash(`linkedin:${url || name}`).slice(0, 16)}`, type: 'person', sensitivity: 'local', source: { kind: 'service', ref: `linkedin:${hash(url || name).slice(0, 12)}` },
      name, circle: 'Professional network', cadence: 60, bring: [], log: [], updates: [], line: '', handles: email ? [email] : [],
      linkedin: { company: get('Company'), position: get('Position'), url, since: get('Connected On') } } as never, '');
    d.index.upsert('people', personRecord(note), note);
    people.push(note); created++;
  }
  return { created, matched };
}
