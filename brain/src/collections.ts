import type { Note } from './vault.ts';
import { eventRecord, proposalRecord } from './calendar.ts';
import { accountRecord, holdingRecord, cardRecord } from './finance.ts';
import { personRecord } from './people.ts';
import { agentRecord, agentRecords } from './agents.ts';
import { noteRecord, spaceRecords } from './spaces.ts';
import { localDay } from './dates.ts';

export interface Collection { folder: string | null; file?: string; toRecord(n: Note): object; toRecords?(n: Note): object[] }

// Models and offline libraries have dedicated registries, served directly rather than cached collections.
// Generic mapper; later phases swap in typed ones per collection.
const generic = (n: Note): object => ({
  ...n.fm, id: n.fm.id, createdAt: n.fm.created, updatedAt: n.fm.updated,
  provenance: { kind: n.fm.source?.kind, ref: n.path },
});
const c = (folder: string | null): Collection => ({ folder, toRecord: generic });

export function chatRecord(n: Note): object {
  const messages: { role: string; text: string; at: string; target?: string; reason?: string; sources?: object[] }[] = [];
  const pattern = /^### (Daniel|Helios) · ([^\n]+)\n\n([\s\S]*?)(?=^### (?:Daniel|Helios) · |$(?![\s\S]))/gm;
  let target = '';
  for (const m of n.body.matchAll(pattern)) {
    const [at, model] = m[2].split(' · '); if (model && m[1] === 'Helios') target = model;
    const turn = m[1] === 'Helios' && Array.isArray(n.fm.turns) ? n.fm.turns.find((t: any) => t && t.at === at) : undefined;
    const meta = turn ? {
      target: ['claude', 'codex', 'local-general', 'local-coder', 'free'].includes(turn.target) ? turn.target : undefined,
      reason: typeof turn.reason === 'string' ? turn.reason : undefined,
      sources: Array.isArray(turn.sources) ? turn.sources
        .filter((s: any) => s && typeof s.lib === 'string' && typeof s.t === 'string' && typeof s.ref === 'string')
        .map((s: any) => ({ lib: s.lib, t: s.t, ref: s.ref, ...(typeof s.s === 'string' ? { s: s.s } : {}) })) : [],
    } : {};
    messages.push({ ...meta, role: m[1] === 'Daniel' ? 'user' : 'assistant', text: m[3].trimEnd().replace(/^(\\*)\\#/gm, '$1#'), at });
  }
  return { ...generic(n), title: n.fm.title, sub: `${n.fm.created ? localDay(new Date(n.fm.created)) : ''} · ${target}`, messages,
    ...(n.fm.type==='harness' && n.fm.settled===true ? {settled:true} : {}) };
}

export interface ConnectorEntry {
  id: string; name: string; logo: string; what: string; pillars: string[]; tier: 'local'|'summary'|'cloud'; access: string;
  accountId?: string; itemId?: string; secretRef?: string; syncState?: Record<string, string | number | boolean | null>;
  err?: number[]; every: string; last?: string; next?: string; expiry?: string; need?: string; needKey?: string; errors?: Record<string, number>;
}
export function connectorRecord(entry: ConnectorEntry, note?: Note, now = new Date()) {
  const err = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now); d.setDate(d.getDate() - (6 - i));
    const key = localDay(d);
    const value = entry.errors?.[key]; return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
  });
  return { id: entry.id, name: entry.name, logo: entry.logo, what: entry.what, pillars: [...entry.pillars], tier: entry.tier, access: entry.access,
    last: entry.last ?? '', next: entry.next ?? '', expiry: entry.expiry ?? '', err, ...(entry.need ? { need: entry.need } : {}),
    createdAt: note?.fm.created ?? now.toISOString(), updatedAt: note?.fm.updated ?? now.toISOString(),
    provenance: { kind: 'vault', ref: 'System/Connectors.md' } };
}
export const connectorRecords = (n: Note): object[] => Array.isArray(n.fm.connectors)
  ? (n.fm.connectors as ConnectorEntry[]).map(entry => connectorRecord(entry, n)) : [];

export function mailRecord(n: Note): object {
  const f = n.fm, payload = f.payload as { body?: unknown; account?: unknown; to?: unknown; subject?: unknown } | null;
  return { id: f.id, from: f.from, when: f.when, subj: f.subj, sum: f.sum, due: typeof f.due === 'string' ? f.due : '', urgent: f.urgent,
    draft: typeof payload?.body === 'string' ? payload.body : '', hand: f.needsReply === true, version: f.version, status: f.status,
    // The exact account, recipient, subject and body the version authorizes (Reply-To may differ from From).
    send: payload && typeof payload.body === 'string' ? { account: payload.account, to: payload.to, subject: payload.subject, body: payload.body } : null,
    createdAt: f.created, updatedAt: f.updated, provenance: { kind: 'vault', ref: n.path } };
}
export const COLLECTIONS: Record<string, Collection> = {
  agents: { folder: 'Agents', toRecord: agentRecord, toRecords: agentRecords }, mail: { folder: 'Mail', toRecord: mailRecord, toRecords: n => n.fm.type === 'mail' ? [mailRecord(n)] : [] }, events: { folder: 'Calendar', toRecord: eventRecord, toRecords: n => n.fm.type === 'event' ? [eventRecord(n)] : [] },
  proposals: { folder: 'Calendar/Proposals', toRecord: proposalRecord, toRecords: n => n.fm.type === 'proposal' && n.fm.status !== 'approved' && n.fm.status !== 'dismissed' ? [proposalRecord(n)] : [] }, chats: { folder: 'Chats', toRecord: chatRecord },
  jobs: c(null), knowledge: c(null), connectors: { folder: null, file: 'System/Connectors.md', toRecord: generic, toRecords: connectorRecords },
  runs: c(null), // derived from the log (type 'run')
  people: { folder: 'People', toRecord: personRecord, toRecords: n => n.fm.type === 'person' ? [personRecord(n)] : [] }, tools: c(null), projects: c(null), training: c(null), // projects: one record per Projects/<Name>/ folder, refreshed by main.ts
  accounts: { folder: 'Pillars/Financial/Accounts', toRecord: accountRecord, toRecords: n => n.fm.type === 'account' && !n.fm.gone ? [accountRecord(n)] : [] },
  cards: { folder: 'Pillars/Financial/Cards', toRecord: cardRecord, toRecords: n => n.fm.type === 'card' && !n.fm.gone ? [cardRecord(n)] : [] },
  holdings: { folder: 'Pillars/Financial/Holdings', toRecord: holdingRecord, toRecords: n => n.fm.type === 'holding' && !n.fm.gone ? [holdingRecord(n)] : [] },
  transactions: c(null), // served from the Plaid cache (rebuildable from Plaid)
  notifications: c(null), // derived from the log (type 'notify' + 'notify.read')
  notes: { folder: 'Spaces', toRecord: noteRecord, toRecords: n => n.fm.type === 'page-note' ? [noteRecord(n)] : [] }, // the notes on pages without a view of their own
  spaces: { folder: null, file: 'System/Spaces.md', toRecord: generic, toRecords: spaceRecords },
};
