// Vault watcher: an edit in Obsidian (or anywhere) re-reads that note into the index, which fires onChange -> SSE.
import { watch } from 'node:fs';
import { sep } from 'node:path';
import type { Vault } from './vault.ts';
import type { Index } from './index-db.ts';
import { COLLECTIONS } from './collections.ts';

// ready: syncs wait for it (main passes the startup rebuild, which would otherwise overwrite them); events that
// arrive meanwhile are queued and replayed once it settles.
export function watchVault(vault: Vault, index: Index, delayMs = 300, watchFn: typeof watch = watch, ready: Promise<unknown> = Promise.resolve()): { close(): void } {
  const timers = new Map<string, NodeJS.Timeout>();
  const typeOf = (rel: string) => Object.entries(COLLECTIONS).find(([, c]) => c.folder && rel.startsWith(c.folder + sep))?.[0];

  async function sync(rel: string, type: string) {
    try {
      try {
        const rec = COLLECTIONS[type].toRecord(await vault.read(rel)) as { id?: unknown };
        if (typeof rec.id === 'string' && rec.id) index.upsert(type, rec);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return; // half-written or invalid: the next save retries
        const gone = (index.list(type) as { id: string; provenance?: { ref?: string } }[]).find((r) => r.provenance?.ref === rel);
        if (gone) index.remove(type, gone.id);
      }
    } catch (e) { console.error('helios: vault watch sync failed', rel, e); }
  }

  const w = watchFn(vault.root, { recursive: true }, (_ev, name) => {
    const rel = name?.toString();
    const type = rel?.endsWith('.md') && typeOf(rel);
    if (!rel || !type) return;
    clearTimeout(timers.get(rel));
    timers.set(rel, setTimeout(() => { timers.delete(rel); void ready.then(() => sync(rel, type), () => sync(rel, type)); }, delayMs));
  });
  const close = () => { w.close(); timers.forEach(clearTimeout); };
  // EMFILE/ENOSPC/root removed: log and stop watching; the index stays valid and a restart rebuilds it.
  w.on('error', (e) => { console.error('helios: vault watcher stopped', e); close(); });
  return { close };
}
