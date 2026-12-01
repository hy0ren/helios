import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { NeedsSignIn, type ConnectorDef } from './base.ts';
import { mirror } from './mirror.ts';

interface Options { run?: (known: string) => Promise<string> }
const FOLDER = 'Apple Notes', REF = 'apple-notes';
// Notes has no public API: osascript (JXA) reads it. A body is fetched only when the note changed since the copy Helios
// holds (argv[0] maps note id to modified time). Images are dropped; locked notes and Recently Deleted are skipped.
const SCRIPT = `function run(argv) {
  const known = JSON.parse(argv[0] || '{}'), Notes = Application('Notes'), out = [], seen = {};
  const walk = folders => { for (const f of folders) {
    const folder = f.name(); if (folder === 'Recently Deleted') continue;
    const n = f.notes, ids = n.id(), names = n.name(), mods = n.modificationDate(), locked = n.passwordProtected();
    for (let i = 0; i < ids.length; i++) {
      if (seen[ids[i]]) continue; seen[ids[i]] = 1;
      const item = { id: ids[i], folder, title: names[i], modified: mods[i].toISOString(), locked: locked[i] };
      if (!locked[i] && known[ids[i]] !== item.modified) item.body = String(Notes.notes.byId(ids[i]).body()).replace(/<img[^>]*>/gi, '');
      out.push(item);
    }
    walk(f.folders());
  } };
  walk(Notes.folders());
  return JSON.stringify(out);
}`;
const DENIED = 'Needs Automation access: System Settings › Privacy & Security › Automation › let node control Notes';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
// Notes' HTML to plain text with list bullets; good enough for search and chat, not a faithful render.
export function notesText(html: string): string {
  return html.replace(/<br\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<\/(div|p|h\d|li|tr|ul|ol)>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isInteger(cp) && cp >= 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 500_000) + '\n';
}

export function createAppleNotes(o: Options = {}) {
  const run = o.run ?? (async (known: string) => (await promisify(execFile)('osascript', ['-l', 'JavaScript', '-e', SCRIPT, known], { maxBuffer: 256 * 1024 * 1024, timeout: 600_000 })).stdout);
  const definition: ConnectorDef = {
    id: 'apple-notes', name: 'Apple Notes', logo: 'notes', what: 'Your notes as plain text, one vault note each (locked notes skipped)',
    pillars: ['Projects'], tier: 'local', access: 'Read only', every: 'every 1h',
    async sync(c) {
      const held = new Map((await c.vault.list(FOLDER)).filter(n => (n.fm.source as any)?.kind === 'service' && String((n.fm.source as any).ref).startsWith(REF + ':'))
        .map(n => [String((n.fm.source as any).ref).slice(REF.length + 1), n]));
      let out: string;
      try { out = await run(JSON.stringify(Object.fromEntries([...held].map(([id, n]) => [id, n.fm.modified])))); }
      catch (e) {
        if (/-1743|not authori[sz]ed/i.test(String((e as { stderr?: string }).stderr ?? (e as Error).message))) throw new NeedsSignIn({ need: DENIED });
        throw new Error('Apple Notes export failed');
      }
      let list: unknown; try { list = JSON.parse(out); } catch { list = null; }
      if (!Array.isArray(list)) throw new Error('Apple Notes export unreadable');
      const items = list.flatMap((n: any) => {
        if (!n || typeof n.id !== 'string' || !n.id || n.locked === true || typeof n.modified !== 'string') return [];
        const body = typeof n.body === 'string' ? notesText(n.body) : held.get(n.id)?.body;
        if (body === undefined) return [];
        return [{ key: n.id, title: String(n.title ?? '').slice(0, 200), fm: { folder: String(n.folder ?? '').slice(0, 200), modified: n.modified }, body }];
      });
      await mirror(c.vault, { folder: FOLDER, ref: REF, type: 'apple-note', sensitivity: 'local' }, items);
    },
  };
  return { definition };
}
