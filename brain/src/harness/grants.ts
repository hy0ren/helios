import { lstat, readFile, realpath } from 'node:fs/promises';

// Written only by ops/grant-folder.sh (root). One resolved folder per line.
export const GRANTS_FILE = '/Users/Shared/Helios/grants';

// uid: the file's owner (root); tests pass their own.
export function createGrants(o: { file?: string; uid?: number } = {}) {
  const file = o.file ?? GRANTS_FILE, uid = o.uid ?? 0;
  async function lines(): Promise<string[]> {
    // A file anyone but its owner could have written (or a link to another file) grants nothing.
    const s = await lstat(file).catch(() => null);
    if (!s || !s.isFile() || s.uid !== uid || s.mode & 0o022 || s.nlink !== 1) return [];
    return (await readFile(file, 'utf8')).split('\n').map(l => l.trim()).filter(l => l.startsWith('/'));
  }
  return {
    async covers(cwd: string): Promise<boolean> {
      const [granted, real] = await Promise.all([lines().catch(() => []), realpath(cwd).catch(() => null)]);
      return !!real && granted.some(g => real === g || real.startsWith(g + '/'));
    },
  };
}
export type Grants = ReturnType<typeof createGrants>;
