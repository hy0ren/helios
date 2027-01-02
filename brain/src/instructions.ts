import type { Vault } from './vault.ts';
import { HttpError } from './auth.ts';
import { createQueue } from './queue.ts';

// Custom instructions: Daniel's own words, added to every chat reply on every model, so they are cloud-level by design.
export const INSTRUCTIONS_MAX = 8000;
const PATH = 'System/Instructions.md';

export function createInstructions(vault: Vault) {
  const read = () => vault.read(PATH).then(n => n.body.trim(), (e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw e; });
  const serial = createQueue();
  return {
    get: async () => ({ text: await read() }),
    text: read,
    /** `was` is the text this edit started from. If something else is saved by now, nothing is written and the error carries it. */
    set(text: string, was?: string): Promise<{ text: string }> {
      if (typeof text !== 'string' || was !== undefined && typeof was !== 'string' || text.length > INSTRUCTIONS_MAX) return Promise.reject(new Error('Invalid instructions'));
      return serial(async () => {
        if (was !== undefined) { const now = await read(); if (now !== was.trim() && now !== text.trim()) throw new HttpError(409, 'Your instructions changed somewhere else after you opened them.', { text: now }); }
        const prev = await vault.read(PATH).catch(() => undefined);
        await vault.write(PATH, { ...(prev?.fm ?? { id: 'instructions', type: 'settings', source: { kind: 'user', ref: 'instructions' } }), sensitivity: 'cloud' }, text.trim() + '\n');
        return { text: text.trim() };
      });
    },
  };
}
export type Instructions = ReturnType<typeof createInstructions>;
