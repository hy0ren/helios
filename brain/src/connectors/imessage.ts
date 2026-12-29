import { DatabaseSync } from 'node:sqlite';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NeedsSignIn, type ConnectorDef } from './base.ts';
import { normalizeEmail, normalizePhone } from './contacts.ts';

export interface LastContact { at: string }
const DEFAULT = join(homedir(), 'Library', 'Messages', 'chat.db');
const EPOCH = Date.UTC(2001, 0, 1);
const FULL_DISK_ACCESS = 'Needs Full Disk Access: System Settings › Privacy & Security › Full Disk Access › add node';

// R4: phones to E.164 (default US), emails lowercased.
const normalizeHandle = (raw: string) => raw.includes('@') ? normalizeEmail(raw) : normalizePhone(raw);

// One-to-one chats only (R12). Selects handle id and date; never message content.
const QUERY = `SELECT handle.id AS handle, CASE WHEN message.date > 1000000000000 THEN message.date / 1000000 ELSE message.date * 1000 END AS ms
  FROM chat_handle_join
  JOIN handle ON handle.ROWID = chat_handle_join.handle_id
  JOIN chat_message_join ON chat_message_join.chat_id = chat_handle_join.chat_id
  JOIN message ON message.ROWID = chat_message_join.message_id
  WHERE chat_handle_join.chat_id IN (SELECT chat_id FROM chat_handle_join GROUP BY chat_id HAVING COUNT(*) = 1)`;

export function lastContacts(dbPath = DEFAULT): Map<string, LastContact> {
  let db: DatabaseSync;
  // No chat.db at all (Messages never used) is not a permission problem; without Full Disk Access stat fails with EPERM.
  try { statSync(dbPath); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Messages database not found: open Messages on this Mac once'); throw new NeedsSignIn({ need: FULL_DISK_ACCESS }); }
  try { db = new DatabaseSync(dbPath, { readOnly: true }); }
  catch { throw new NeedsSignIn({ need: FULL_DISK_ACCESS }); }
  try {
    let rows: { handle: string; ms: number }[];
    try { rows = db.prepare(QUERY).all() as typeof rows; }
    catch (e) { if (/unable to open|authoriz|not authorized|permission/i.test(String((e as Error).message))) throw new NeedsSignIn({ need: FULL_DISK_ACCESS }); throw e; }
    const out = new Map<string, number>();
    for (const { handle, ms } of rows) { const key = normalizeHandle(handle); out.set(key, Math.max(out.get(key) ?? -Infinity, EPOCH + Number(ms))); }
    return new Map([...out].map(([k, t]) => [k, { at: new Date(t).toISOString() }]));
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
