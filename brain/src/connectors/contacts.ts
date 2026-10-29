import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NeedsSignIn, type ConnectorDef } from './base.ts';

export interface Contact { contactId: string; name: string; birthday: string | null; groups: string[]; phones: string[]; emails: string[] }
interface Options { run?: (bin: string) => Promise<string>; binPath?: string }
// export.swift exits with this code when Contacts access is denied.
const DENIED = 3;
const strings = (v: unknown) => Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, ''), plus = raw.trim().startsWith('+');
  if (!digits) return '';
  if (plus) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return digits;
}
export const normalizeEmail = (raw: string) => raw.trim().toLowerCase();

export function createContacts(o: Options = {}) {
  const bin = o.binPath ?? join(process.env.HELIOS_BIN_DIR ?? join(homedir(), 'Helios', 'bin'), 'helios-contacts');
  const run = o.run ?? (async (file: string) => (await promisify(execFile)(file, [], { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 })).stdout);

  async function readContacts(): Promise<Contact[]> {
    let out: string;
    try { out = await run(bin); }
    catch (e) {
      const code = (e as NodeJS.ErrnoException & { code?: unknown }).code;
      if (code === 'ENOENT') throw new Error(`Contacts helper missing: run bash tools/contacts/build.sh`);
      if (code === DENIED) throw new NeedsSignIn({ need: 'Needs Contacts access: System Settings › Privacy & Security › Contacts › allow helios-contacts' });
      throw new Error('Contacts export failed');
    }
    let list: unknown; try { list = JSON.parse(out); } catch { list = null; }
    if (!Array.isArray(list)) throw new Error('Contacts export unreadable');
    return list.flatMap((c: any): Contact[] => {
      const name = typeof c?.name === 'string' ? c.name.trim() : '';
      if (!name || typeof c.contactId !== 'string' || !c.contactId) return [];
      const birthday = typeof c.birthday === 'string' && /^(\d{4}-)?\d{2}-\d{2}$/.test(c.birthday) ? c.birthday : null;
      return [{ contactId: c.contactId, name, birthday, groups: strings(c.groups),
        phones: [...new Set(strings(c.phones).map(normalizePhone).filter(Boolean))],
        emails: [...new Set(strings(c.emails).map(normalizeEmail).filter(Boolean))] }];
    });
  }
  // Placeholder: Task 7 replaces sync with the People merge (syncPeople).
  const definition: ConnectorDef = { id: 'contacts', name: 'Contacts', logo: 'contacts', what: 'People, birthdays and groups', pillars: ['Social'], tier: 'local', access: 'Read only', every: 'daily 04:30', sync: async () => {} };
  return { readContacts, definition };
}
