import type { Vault } from './vault.ts';
import { peopleNotes } from './people.ts';

type Item = { id: string; title: string; kind: string; date?: string };

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const count = (n: number, unit: string) => `${WORDS[n] ?? n} ${unit}${n === 1 ? '' : 's'}`;
const two = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const plusDays = (date: string, n: number) => { const [y, m, d] = date.split('-').map(Number); return localDate(new Date(y, m - 1, d + n)); };

// `since` is 'YYYY-MM'; whole months elapsed from its first day to `today` ('YYYY-MM-DD').
export function together(since: string, today: string): string {
  const [sy, sm] = since.split('-').map(Number), [ty, tm] = today.split('-').map(Number);
  const total = (ty - sy) * 12 + (tm - sm);
  if (total < 1) return 'less than a month';
  const y = Math.floor(total / 12), m = total % 12;
  return [y && count(y, 'year'), m && count(m, 'month')].filter(Boolean).join(' and ');
}

export async function romanticView(vault: Vault, today: string) {
  const alex = (await peopleNotes(vault)).notes.find(n => n.fm.type === 'person' && n.fm.romantic === true);
  const items: Item[] = (await vault.list('Pillars/Romantic')).map(n => ({
    id: n.fm.id, title: String(n.fm.title ?? n.path.split('/').pop()!.replace(/\.md$/, '')), kind: String(n.fm.kind),
    ...(typeof n.fm.date === 'string' ? { date: n.fm.date } : {}),
  }));
  const until = plusDays(today, 30);
  const undated = (kind: string) => items.filter(i => !i.date && i.kind === kind);
  const since = typeof alex?.fm.since === 'string' ? alex.fm.since : null;
  return {
    person: alex ? { id: alex.fm.id, name: String(alex.fm.name) } : null,
    since,
    together: since ? together(since, today) : '',
    upcoming: items.filter(i => i.date && i.date >= today && i.date <= until).sort((a, b) => a.date!.localeCompare(b.date!)),
    ideas: undated('idea'), gifts: undated('gift'), remember: undated('remember'),
  };
}

export const createRomantic = (vault: Vault, now = Date.now) => ({ view: () => romanticView(vault, localDate(new Date(now()))) });
