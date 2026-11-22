// Vault watcher: an edit in Obsidian (or anywhere) re-reads that note into the index, which fires onChange -> SSE.
import { watch } from 'node:fs';
import { sep } from 'node:path';
import { TRASH, type Vault } from './vault.ts';
import type { Index } from './index-db.ts';
import { COLLECTIONS } from './collections.ts';

// ready: syncs wait for it (main passes the startup rebuild, which would otherwise overwrite them); events that
// arrive meanwhile are queued and replayed once it settles.
// Longest folder wins, so Calendar/Proposals is not mistaken for Calendar.
const typeOf = (rel: string) => Object.entries(COLLECTIONS).sort(([, a], [, b]) => (b.folder?.length ?? 0) - (a.folder?.length ?? 0)).find(([, c]) => c.file === rel || c.folder && rel.startsWith(c.folder + sep))?.[0];

// Brings one note's index entries in line with the file: re-read if it's there, dropped if it's gone.
export async function syncNote(vault: Vault, index: Index, rel: string) {
  const type = typeOf(rel);
  try {
    try {
      const note = await vault.read(rel);
      if (type) {
        const collection = COLLECTIONS[type];
        const records = (collection.toRecords ? collection.toRecords(note) : [collection.toRecord(note)]) as { id?: unknown }[];
        // File collections own all their records; folder collections only those that point at this note.
        for (const old of index.list(type) as { id: string; provenance?: { ref?: string } }[]) {
          if (!records.some(r => r.id === old.id) && (collection.file || old.provenance?.ref === rel)) index.remove(type, old.id);
        }
        for (const rec of records) if (typeof rec.id === 'string' && rec.id) index.upsert(type, rec);
      }
      index.upsertNote(note);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return; // half-written or invalid: the next save retries
      index.removeNote(rel);
      if (!type) return;
      const gone = (index.list(type) as { id: string; provenance?: { ref?: string } }[]).filter((r) => r.provenance?.ref === rel);
      for (const record of gone) index.remove(type, record.id);
    }
  } catch (e) { console.error('helios: vault sync failed', rel, e); }
}

export function watchVault(vault: Vault, index: Index, delayMs = 300, watchFn: typeof watch = watch, ready: Promise<unknown> = Promise.resolve()): { close(): void } {
  const timers = new Map<string, NodeJS.Timeout>();
  let closed = false;

  const w = watchFn(vault.root, { recursive: true }, (_ev, name) => {
    const rel = name?.toString();
    if (closed || !rel || !rel.toLowerCase().endsWith('.md') || rel.startsWith(TRASH + sep)) return;
    clearTimeout(timers.get(rel));
    timers.set(rel, setTimeout(() => {
      timers.delete(rel);
      const sync = () => { if (!closed) return syncNote(vault, index, rel); };
      void ready.then(sync, sync);
    }, delayMs));
  });
  const close = () => {
    if (closed) return;
    closed = true;
    w.close(); timers.forEach(clearTimeout); timers.clear();
  };
  // EMFILE/ENOSPC/root removed: log and stop watching; the index stays valid and a restart rebuilds it.
  w.on('error', (e) => { console.error('helios: vault watcher stopped', e); close(); });
  return { close };
}
