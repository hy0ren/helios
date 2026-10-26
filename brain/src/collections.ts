import type { Note } from './vault.ts';

export interface Collection { folder: string | null; toRecord(n: Note): object }

// Generic mapper; later phases swap in typed ones per collection.
const generic = (n: Note): object => ({
  ...n.fm, id: n.fm.id, createdAt: n.fm.created, updatedAt: n.fm.updated,
  provenance: { kind: n.fm.source?.kind, ref: n.path },
});
const c = (folder: string | null): Collection => ({ folder, toRecord: generic });

export const COLLECTIONS: Record<string, Collection> = {
  agents: c('Agents'), mail: c(null), events: c('Calendar'), proposals: c(null), chats: c('Chats'),
  jobs: c(null), knowledge: c(null), connectors: c(null),
  runs: c(null), // derived from the log (type 'run')
  people: c('People'), tools: c(null), projects: c('Projects'), training: c(null), accounts: c(null),
  cards: c(null), holdings: c(null), transactions: c(null),
  notifications: c(null), // derived from the log (type 'notify' + 'notify.read')
  notes: c('Knowledge'),
};
