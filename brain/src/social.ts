type Person = { id: string; name: string; last: string; cadence: number; bday?: string | null };
type Rhythm = { status: 'ok' | 'due' | 'drifting'; days: number };

const DAY = 86400000;
const utc = (d: string) => Date.parse(d + 'T00:00:00Z');
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const fmt = (d: string) => new Date(utc(d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function rhythm(p: Person, today: string): Rhythm {
  if (!p.last) return { status: 'drifting', days: Infinity };
  const days = Math.round((utc(today) - utc(p.last)) / DAY);
  return { status: days >= 2 * p.cadence ? 'drifting' : days >= p.cadence ? 'due' : 'ok', days };
}

export function upcomingBirthdays(people: Person[], today: string, within = 7) {
  const now = utc(today), year = Number(today.slice(0, 4));
  const out: { id: string; name: string; date: string; turns?: number }[] = [];
  for (const p of people) {
    const m = p.bday?.match(/^(?:(\d{4})-)?(\d{2})-(\d{2})$/);
    if (!m) continue;
    for (const y of [year, year + 1]) {
      const day = m[2] === '02' && m[3] === '29' && !leap(y) ? '28' : m[3];
      const date = `${y}-${m[2]}-${day}`, ahead = (utc(date) - now) / DAY;
      if (ahead < 0) continue;
      if (ahead <= within) out.push({ id: p.id, name: p.name, date, ...(m[1] ? { turns: y - Number(m[1]) } : {}) });
      break;
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function reachOut(people: Person[], today: string): { id: string; name: string; why: string }[] {
  const out = upcomingBirthdays(people, today).map(b => ({
    id: b.id, name: b.name,
    why: b.date === today ? 'Birthday today' : `Birthday ${fmt(b.date)}${b.turns ? `, turns ${b.turns}` : ''}`,
  }));
  const seen = new Set(out.map(b => b.id));
  // Never-contacted people (Infinity) go after known drifters so fresh imports don't crowd them out.
  const drifting = people
    .filter(p => !seen.has(p.id))
    .map(p => ({ p, r: rhythm(p, today) }))
    .filter(x => x.r.status === 'drifting')
    .map(x => ({ ...x, over: x.r.days === Infinity ? -1 : x.r.days - x.p.cadence }))
    .sort((a, b) => b.over - a.over);
  for (const { p, r } of drifting)
    out.push({ id: p.id, name: p.name, why: r.days === Infinity ? 'No contact yet' : `${r.days} days since you talked` });
  return out.slice(0, 5);
}
