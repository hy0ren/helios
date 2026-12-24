import type { Vault } from './vault.ts';
import { randomUUID } from 'node:crypto';
import { peopleNotes } from './people.ts';
import { localDay } from './dates.ts';

type Item = { id: string; title: string; kind: string; date?: string; note?: string };
const ROOT = 'Pillars/Romantic';
const validDate = (date: unknown): date is string => {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date + 'T12:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date;
};

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const count = (n: number, unit: string) => `${WORDS[n] ?? n} ${unit}${n === 1 ? '' : 's'}`;
const plusDays = (date: string, n: number) => { const [y, m, d] = date.split('-').map(Number); return localDay(new Date(y, m - 1, d + n)); };

// `since` is 'YYYY-MM'; whole months elapsed from its first day to `today` ('YYYY-MM-DD').
export function together(since: string, today: string): string {
  const [sy, sm] = since.split('-').map(Number), [ty, tm] = today.split('-').map(Number);
  const total = (ty - sy) * 12 + (tm - sm);
  if (total < 1) return 'less than a month';
  const y = Math.floor(total / 12), m = total % 12;
  return [y && count(y, 'year'), m && count(m, 'month')].filter(Boolean).join(' and ');
}

// Every partner (a person with romantic: true), and one partner's page: notes in Pillars/Romantic belong to every
// partner unless they name one with `partner: <person id>`.
export async function romanticView(vault: Vault, today: string, personId?: string) {
  const partners = (await peopleNotes(vault)).notes.filter(n => n.fm.type === 'person' && n.fm.romantic === true)
    .map(n => ({ id: String(n.fm.id), name: String(n.fm.name), since: typeof n.fm.since === 'string' ? n.fm.since : null, relation: typeof n.fm.relation === 'string' ? n.fm.relation : '' }));
  const person = personId ? partners.find(p => p.id === personId) ?? null : partners[0] ?? null;
  const items: Item[] = (await vault.list(ROOT, () => {})).filter(n => typeof n.fm.partner !== 'string' || n.fm.partner === person?.id).map(n => ({
    id: n.fm.id, title: String(n.fm.title ?? n.path.split('/').pop()!.replace(/\.md$/, '')), kind: String(n.fm.kind),
    ...(validDate(n.fm.date) ? { date: n.fm.date } : {}),
    ...(n.fm.kind === 'memory' || n.fm.kind === 'date' ? { note: n.body.trim().slice(0, 2000) } : {}),
  }));
  const until = plusDays(today, 30);
  const undated = (kind: string) => items.filter(i => !i.date && i.kind === kind);
  const since = person?.since ?? null;
  return {
    partners,
    person: person ? { id: person.id, name: person.name, relation: person.relation } : null,
    since,
    together: since ? together(since, today) : '',
    upcoming: items.filter(i => i.kind !== 'memory' && i.date && i.date >= today && i.date <= until).sort((a, b) => a.date!.localeCompare(b.date!)),
    memories: items.filter(i => i.date && (i.kind === 'memory' && i.date <= today || i.kind === 'date' && i.date < today))
      .sort((a, b) => b.date!.localeCompare(a.date!)).slice(0, 30),
    ideas: undated('idea'), gifts: undated('gift'), remember: undated('remember'),
  };
}

export async function saveRomantic(vault: Vault, value: unknown, today = localDay()) {
  if (!value || typeof value !== 'object') return 'invalid';
  const { person, kind, title, date, note } = value as Record<string, unknown>;
  if (typeof person !== 'string' || !person || typeof title !== 'string' || !title.trim() || title.length > 120 ||
    (kind !== 'memory' && kind !== 'idea') ||
    (kind === 'memory' && (!validDate(date) || date > today || typeof note !== 'string' || note.length > 2000))) return 'invalid';
  const matches = (await peopleNotes(vault)).notes.filter(n => n.fm.type === 'person' && n.fm.romantic === true && n.fm.id === person);
  if (matches.length !== 1) return 'missing';
  const id = randomUUID(), path = `${ROOT}/${kind}-${id}.md`;
  const memory = kind === 'memory' && typeof note === 'string';
  await vault.write(path, {
    id, type: 'romantic', kind, partner: person, title: title.trim(), sensitivity: 'local',
    source: { kind: 'user', ref: path }, ...(memory ? { date } : {})
  }, memory ? note.trim() : '');
  return { id, path };
}

export const createRomantic = (vault: Vault, now = Date.now) => ({ view: (personId?: string) => romanticView(vault, localDay(new Date(now())), personId) });
