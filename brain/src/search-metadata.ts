import type { Index } from './index-db.ts';
import type { Vault } from './vault.ts';
import { sensitivityOf, strictest } from './router.ts';

// Sensitivity comes from the current note and folder, never the rebuildable index.
export async function annotateSearchNotes(notes: ReturnType<Index['search']>, vault: Pick<Vault, 'read' | 'sensitivityFor'>) {
  const annotated = await Promise.all(notes.map(async note => {
    try {
      const current = await vault.read(note.path);
      return { ...note, sensitivity: strictest(await vault.sensitivityFor(note.path), sensitivityOf([current])) };
    } catch { return null; }
  }));
  return annotated.filter(row => row !== null);
}
