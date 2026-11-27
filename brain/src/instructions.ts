import type { Vault } from './vault.ts';

// Custom instructions: Daniel's own words, added to every chat reply on every model, so they are cloud-level by design.
export const INSTRUCTIONS_MAX = 8000;
const PATH = 'System/Instructions.md';

export function createInstructions(vault: Vault) {
  const read = () => vault.read(PATH).then(n => n.body.trim(), (e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw e; });
  let saving: Promise<unknown> = Promise.resolve();
  return {
    get: async () => ({ text: await read() }),
    text: read,
    set(text: string) {
      if (typeof text !== 'string' || text.length > INSTRUCTIONS_MAX) return Promise.reject(new Error('Invalid instructions'));
      const next = saving.then(async () => {
        const prev = await vault.read(PATH).catch(() => undefined);
        await vault.write(PATH, { ...(prev?.fm ?? { id: 'instructions', type: 'settings', source: { kind: 'user', ref: 'instructions' } }), sensitivity: 'cloud' }, text.trim() + '\n');
        return { text: text.trim() };
      });
      saving = next.catch(() => {});
      return next;
    },
  };
}
export type Instructions = ReturnType<typeof createInstructions>;
