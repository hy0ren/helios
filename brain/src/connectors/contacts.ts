import type { ConnectorDef } from './base.ts';
import { createHelper, type HelperOptions } from './helper.ts';

export interface Contact { contactId: string; name: string; birthday: string | null; groups: string[]; phones: string[]; emails: string[] }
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

export function createContacts(o: HelperOptions = {}) {
  const run = createHelper('Contacts', o);

  async function readContacts(): Promise<Contact[]> {
    const out = await run();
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
