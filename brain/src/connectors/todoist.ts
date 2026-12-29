import { NeedsSignIn, timeoutSignal, type ConnectorDef } from './base.ts';
import { mirror } from './mirror.ts';
import { remindersNotes, type ReminderList } from './reminders.ts';
import { localDay } from '../dates.ts';

const API = 'https://api.todoist.com/api/v1/';
const str = (v: unknown, max = 2000) => typeof v === 'string' ? v.trim().slice(0, max) : '';
// Todoist p1 (4) to p3 (2) onto the EventKit scale remindersNotes reads: high, medium, low.
// A moment in UTC (…Z) as local date and time; a floating one is already local.
const local = (v: string) => { const d = new Date(v); return /T.*Z$/.test(v) && Number.isFinite(+d) ? `${localDay(d)}T${d.toTimeString().slice(0, 5)}` : v; };
const PRIORITY: Record<number, number> = { 4: 1, 3: 5, 2: 9 };

// Read only: open tasks and the last week of completed ones, one note per project. A personal API token (Todoist › Settings › Integrations › Developer) in .env as TODOIST.
export function createTodoist(o: { fetch?: typeof fetch; now?: () => Date } = {}) {
  const get = o.fetch ?? fetch, now = o.now ?? (() => new Date());
  const definition: ConnectorDef = {
    id: 'todoist', name: 'Todoist', logo: 'todoist', what: 'Open tasks and the last week of done ones, one note per project', pillars: ['Briefing', 'Projects'], tier: 'summary', access: 'Read only', every: 'every 15m',
    async sync({ vault, secrets, signal }) {
      const token = await secrets.get('todoist');
      if (!token) throw new NeedsSignIn({ need: 'Needs a Todoist API token: add it to the Helios .env as TODOIST' });
      const all = async (path: string, query = '') => {
        const out: any[] = [];
        for (let cursor: string | null = null, pages = 0; pages < 50; pages++) {
          const r = await get(`${API}${path}?limit=200${query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { signal: timeoutSignal(signal, 30_000), redirect: 'error', headers: { authorization: `Bearer ${token}` } });
          if (r.status === 401 || r.status === 403) throw new NeedsSignIn({ need: 'Todoist refused the token: replace TODOIST in the Helios .env' });
          if (!r.ok) throw new Error(`Todoist answered ${r.status}`);
          // The completed-tasks list may come back as items rather than results; either is read.
          const page = await r.json() as { results?: unknown; items?: unknown; next_cursor?: unknown }, list = page?.results ?? page?.items;
          if (!Array.isArray(list)) throw new Error('Todoist answer unreadable');
          out.push(...list);
          cursor = typeof page.next_cursor === 'string' && page.next_cursor ? page.next_cursor : null;
          if (!cursor) return out;
        }
        throw new Error('Todoist has more than 10,000 items here; not copied');
      };
      const lists = new Map<string, ReminderList>();
      for (const p of await all('projects')) if (str(p?.id) && str(p?.name)) lists.set(p.id, { id: p.id, name: str(p.name, 200), reminders: [] });
      for (const t of await all('tasks')) {
        const list = lists.get(t?.project_id), title = str(t?.content, 500).replace(/\s*\n\s*/g, ' ');
        if (!list || !title) continue;
        const due = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?/.exec(local(str(t.due?.date)))?.[0] ?? null;
        list.reminders.push({ listId: list.id, title, notes: str(t.description), due, done: null, priority: PRIORITY[t.priority] ?? 0 });
      }
      const until = now(), since = new Date(until.getTime() - 7 * 86_400_000);
      for (const t of await all('tasks/completed/by_completion_date', `&since=${encodeURIComponent(since.toISOString())}&until=${encodeURIComponent(until.toISOString())}`)) {
        const list = lists.get(t?.project_id), title = str(t?.content, 500).replace(/\s*\n\s*/g, ' ');
        if (!list || !title) continue;
        const done = /^\d{4}-\d{2}-\d{2}/.exec(local(str(t.completed_at)))?.[0] ?? '';
        list.reminders.push({ listId: list.id, title, notes: str(t.description), due: null, done, priority: 0 });
      }
      await mirror(vault, { folder: 'Todoist', ref: 'todoist', type: 'todoist', sensitivity: 'summary' }, remindersNotes([...lists.values()], 'Todoist'));
    },
  };
  return { definition };
}
