import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NeedsSignIn, type ConnectorDef } from './base.ts';
import { mirror, type Mirrored } from './mirror.ts';

export interface Reminder { listId: string; title: string; notes: string; due: string | null; done: string | null; priority: number }
export interface ReminderList { id: string; name: string; reminders: Reminder[] }
interface Options { run?: (bin: string) => Promise<string>; binPath?: string }
// export.swift exits with this code when Reminders access is denied.
const DENIED = 3;
const str = (v: unknown, max = 2000) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const date = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v) ? v : null;
// EventKit priority: 1-4 high, 5 medium, 6-9 low, 0 none.
const PRIORITY = (p: number) => p >= 1 && p <= 4 ? 'high' : p === 5 ? 'medium' : p >= 6 && p <= 9 ? 'low' : '';

export function remindersNotes(lists: ReminderList[], app = 'Apple Reminders'): Mirrored[] {
  return lists.map(list => {
    const open = list.reminders.filter(r => r.done === null).sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title));
    const done = list.reminders.filter(r => r.done !== null).sort((a, b) => b.done!.localeCompare(a.done!));
    const line = (r: Reminder) => {
      const tags = r.done !== null ? [r.done && `done ${r.done.slice(0, 10)}`].filter(Boolean) : [r.due && `due ${r.due.replace('T', ' ')}`, PRIORITY(r.priority)].filter(Boolean);
      return `- [${r.done !== null ? 'x' : ' '}] ${r.title}${tags.length ? ` (${tags.join(', ')})` : ''}` + (r.notes ? '\n' + r.notes.split('\n').map(l => `  ${l}`).join('\n') : '');
    };
    const body = `Read-only copy of the ${list.name} list in ${app}. Helios rewrites it on every sync.\n\n` +
      (open.length ? open.map(line).join('\n') : 'Nothing open.') + (done.length ? `\n\n## Done this week\n\n${done.map(line).join('\n')}` : '') + '\n';
    return { key: list.id, title: list.name, fm: { list: list.name, open: open.length }, body };
  });
}

export function createReminders(o: Options = {}) {
  const bin = o.binPath ?? join(process.env.HELIOS_BIN_DIR ?? join(homedir(), 'Helios', 'bin'), 'helios-reminders');
  const run = o.run ?? (async (file: string) => (await promisify(execFile)(file, [], { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 })).stdout);

  async function read(): Promise<ReminderList[]> {
    let out: string;
    try { out = await run(bin); }
    catch (e) {
      const code = (e as { code?: unknown }).code;
      if (code === 'ENOENT') throw new Error('Reminders helper missing: run bash tools/reminders/build.sh');
      if (code === DENIED) throw new NeedsSignIn({ need: 'Needs Reminders access: System Settings › Privacy & Security › Reminders › allow helios-reminders' });
      throw new Error('Reminders export failed');
    }
    let json: any; try { json = JSON.parse(out); } catch { json = null; }
    if (!Array.isArray(json?.lists) || !Array.isArray(json?.reminders)) throw new Error('Reminders export unreadable');
    const lists = new Map<string, ReminderList>();
    for (const l of json.lists) if (str(l?.id) && str(l?.name)) lists.set(l.id, { id: l.id, name: str(l.name, 200), reminders: [] });
    for (const r of json.reminders) {
      const list = lists.get(r?.listId), title = str(r?.title, 500).replace(/\s*\n\s*/g, ' ');
      if (!list || !title) continue;
      list.reminders.push({ listId: list.id, title, notes: str(r.notes), due: date(r.due), done: r.completed === true ? date(r.completedAt) ?? '' : null, priority: Number.isInteger(r.priority) ? r.priority : 0 });
    }
    return [...lists.values()];
  }
  const definition: ConnectorDef = {
    id: 'reminders', name: 'Apple Reminders', logo: 'reminders', what: 'Open to-dos and the last week of done ones, one note per list',
    pillars: ['Briefing', 'Projects'], tier: 'summary', access: 'Read only', every: 'every 15m',
    sync: async c => mirror(c.vault, { folder: 'Reminders', ref: 'reminders', type: 'reminders', sensitivity: 'summary' }, remindersNotes(await read())),
  };
  return { read, definition };
}
