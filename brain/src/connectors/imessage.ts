import { DatabaseSync } from 'node:sqlite';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NeedsSignIn, type ConnectorDef } from './base.ts';

export interface LastContact { at: string; fromMe: boolean; count90: number }
const DEFAULT = join(homedir(), 'Library', 'Messages', 'chat.db');
const EPOCH = Date.UTC(2001, 0, 1), DAY = 86_400_000;
export const FULL_DISK_ACCESS = 'Needs Full Disk Access: System Settings › Privacy & Security › Full Disk Access › add node';

// R4: phones to E.164 (default US), emails lowercased.
export function normalizeHandle(raw: string): string {
  const s = raw.trim();
  if (s.includes('@')) return s.toLowerCase();
  const digits = s.replace(/\D/g, '');
  if (s.startsWith('+')) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return digits;
}

// One-to-one chats only (R12). Selects handle id, date and direction; never message content.
const QUERY = `SELECT handle.id AS handle, message.date / 1000000 AS ms, message.is_from_me AS fromMe
  FROM chat_handle_join
  JOIN handle ON handle.ROWID = chat_handle_join.handle_id
  JOIN chat_message_join ON chat_message_join.chat_id = chat_handle_join.chat_id
  JOIN message ON message.ROWID = chat_message_join.message_id
  WHERE chat_handle_join.chat_id IN (SELECT chat_id FROM chat_handle_join GROUP BY chat_id HAVING COUNT(*) = 1)`;

export function lastContacts(dbPath = DEFAULT, now = Date.now()): Map<string, LastContact> {
  let db: DatabaseSync;
  // No chat.db at all (Messages never used) is not a permission problem; without Full Disk Access stat fails with EPERM.
  try { statSync(dbPath); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Messages database not found: open Messages on this Mac once'); throw new NeedsSignIn({ need: FULL_DISK_ACCESS }); }
  try { db = new DatabaseSync(dbPath, { readOnly: true }); }
  catch { throw new NeedsSignIn({ need: FULL_DISK_ACCESS }); }
  try {
    let rows: { handle: string; ms: number; fromMe: number }[];
    try { rows = db.prepare(QUERY).all() as typeof rows; }
    catch (e) { if (/unable to open|authoriz|not authorized|permission/i.test(String((e as Error).message))) throw new NeedsSignIn({ need: FULL_DISK_ACCESS }); throw e; }
    const out = new Map<string, LastContact & { t: number }>();
    for (const { handle, ms, fromMe } of rows) {
      const key = normalizeHandle(handle), t = EPOCH + Number(ms), recent = now - t <= 90 * DAY ? 1 : 0;
      const prev = out.get(key);
      if (!prev) out.set(key, { t, at: new Date(t).toISOString(), fromMe: !!fromMe, count90: recent });
      else {
        prev.count90 += recent;
        if (t > prev.t) Object.assign(prev, { t, at: new Date(t).toISOString(), fromMe: !!fromMe });
      }
    }
    return new Map([...out].map(([k, { at, fromMe, count90 }]) => [k, { at, fromMe, count90 }]));
  } finally { db.close(); }
}

export function createImessage(o: { dbPath?: string } = {}) {
  const read = () => lastContacts(o.dbPath);
  const definition: ConnectorDef = {
    id: 'imessage', name: 'iMessage', logo: 'imessage', what: 'Last-contacted dates from one-to-one chats (no message text)',
    pillars: ['Social'], tier: 'local', access: 'Read-only', every: 'every 1h',
    async sync() { read(); },
  };
  return { definition, read };
}
