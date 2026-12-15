import type { Vault } from '../vault.ts';

interface Commitment { title: string; due: string; path: string; source: string; snippet: string }

// Read checklists, never infer an outstanding promise from a conversation or a checked-off item.
export async function commitments(vault: Pick<Vault, 'list'>, pages: object[]) {
  const items: Commitment[] = [], unavailable: string[] = [];
  function read(path: string, source: string, body: string) {
    let fence = '';
    for (const line of body.split(/\r?\n/)) {
      const marker = /^\s*(```|~~~)/.exec(line)?.[1];
      if (marker) { if (!fence || fence === marker) fence = fence ? '' : marker; continue; }
      if (fence || !/^[-*] \[ \] \S/.test(line)) continue;
      const text = line.slice(6).trim();
      const tag = / \((?:due (\d{4}-\d\d-\d\d(?: \d\d:\d\d)?)(?:, )?)?(?:high|medium|low)?\)$/.exec(text);
      const title = (tag ? text.slice(0, tag.index) : text).trim().slice(0, 240);
      if (title) items.push({ title, due: tag?.[1] ?? '', source, path, snippet: line.slice(0, 320) });
    }
  }
  for (const folder of ['Reminders', 'Todoist']) {
    const notes = await vault.list(folder).catch(() => { unavailable.push(folder); return []; });
    for (const n of notes) {
      if (n.fm.type !== folder.toLowerCase() || n.fm.source?.kind !== 'service' || !n.fm.source.ref.startsWith(folder.toLowerCase() + ':')) continue;
      read(n.path, folder, n.body);
    }
  }
  for (const page of pages) {
    const { body, provenance } = page as { body?: string; provenance?: { ref?: string } };
    if (typeof body === 'string' && provenance?.ref?.startsWith('Spaces/')) read(provenance.ref, 'Notes', body);
  }
  items.sort((a,b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title));
  return { items: items.slice(0, 30), unavailable };
}
