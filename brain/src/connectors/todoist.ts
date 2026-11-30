import { NeedsSignIn, type ConnectorDef } from './base.ts';
import { mirror } from './mirror.ts';
import { remindersNotes, type ReminderList } from './reminders.ts';

const API = 'https://api.todoist.com/api/v1/';
const str = (v: unknown, max = 2000) => typeof v === 'string' ? v.trim().slice(0, max) : '';
// Todoist p1 (4) to p3 (2) onto the EventKit scale remindersNotes reads: high, medium, low.
const PRIORITY: Record<number, number> = { 4: 1, 3: 5, 2: 9 };

// Read only: open tasks, one note per project. A personal API token (Todoist › Settings › Integrations › Developer) in .env as TODOIST.
export function createTodoist(o: { fetch?: typeof fetch } = {}) {
  const get = o.fetch ?? fetch;
  const definition: ConnectorDef = {
    id: 'todoist', name: 'Todoist', logo: 'todoist', what: 'Open tasks, one note per project', pillars: ['Briefing', 'Projects'], tier: 'summary', access: 'Read only', every: 'every 15m',
    async sync({ vault, secrets, signal }) {
      const token = await secrets.get('todoist');
      if (!token) throw new NeedsSignIn({ need: 'Needs a Todoist API token: add it to the Helios .env as TODOIST' });
      const all = async (path: string) => {
        const out: any[] = [];
        for (let cursor: string | null = null, pages = 0; pages < 50; pages++) {
          const r = await get(`${API}${path}?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { signal, redirect: 'error', headers: { authorization: `Bearer ${token}` } });
          if (r.status === 401 || r.status === 403) throw new NeedsSignIn({ need: 'Todoist refused the token: replace TODOIST in the Helios .env' });
          if (!r.ok) throw new Error(`Todoist answered ${r.status}`);
          const page = await r.json() as { results?: unknown; next_cursor?: unknown };
          if (!Array.isArray(page?.results)) throw new Error('Todoist answer unreadable');
          out.push(...page.results);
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
        const due = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?/.exec(str(t.due?.date))?.[0] ?? null;
        list.reminders.push({ listId: list.id, title, notes: str(t.description), due, done: null, priority: PRIORITY[t.priority] ?? 0 });
      }
      await mirror(vault, { folder: 'Todoist', ref: 'todoist', type: 'todoist', sensitivity: 'summary' }, remindersNotes([...lists.values()], 'Todoist'));
    },
  };
  return { definition };
}
