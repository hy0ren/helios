import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { FOLDERS, type Vault } from '../../vault.ts';
import type { HarnessConfig, HarnessContext } from '../session.ts';

const MEMORY = ['HELIOS.md', 'AGENTS.md', 'CLAUDE.md'], LIMIT = 64 * 1024;
// The composer inserts file paths as inline code. A filename can itself contain @note syntax.
const REFERENCES = /(?<!\x60)(\x60+)[ \t]*\.\/[^\r\n]*?\1(?!\x60)|(?:^|\s)@(note|project):([^\s]+)|(?:^|\s)@(briefing)\b/g;
async function bounded(path: string): Promise<string | null> {
  const info = await lstat(path).catch(() => null);
  if (!info?.isFile()) return null;
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { const buf = Buffer.alloc(LIMIT); const { bytesRead } = await handle.read(buf, 0, LIMIT, 0); return buf.subarray(0, bytesRead).toString('utf8'); }
  finally { await handle.close(); }
}

// Project memory and @mentions become prompt text only. A mentioned note raises the
// session's sensitivity before routing, so a local note can never reach a cloud model.
// files: filled with the memory files it read, for the Context panel's count.
export function createContext(o: { vault: Pick<Vault, 'list' | 'read' | 'sensitivityFor'> }) {
  return async (config: Readonly<HarnessConfig>, ctx: Pick<HarnessContext, 'updateSensitivity'>, text: string, files?: { name: string; text: string }[]): Promise<string> => {
    const parts: string[] = [];
    // The session stored cwd canonical; if it now resolves elsewhere it was swapped for a link: no memory from there.
    const cwd = await realpath(config.cwd).catch(() => null);
    if (cwd === config.cwd) for (const name of MEMORY) {
      const body = await bounded(join(cwd, name));
      if (!body?.trim()) continue;
      parts.push(`Project memory (${name}):\n${body}`);
      files?.push({ name, text: parts.at(-1)! });
    }
    const mentions = [...text.matchAll(REFERENCES)].filter(match=>!match[1]).slice(0,10);
    for (const m of mentions) {
      let path: string | undefined;
      if (m[4]) path = (await o.vault.list('Briefings/Daily', () => {}).catch(() => [])).map(n => n.path).sort().at(-1);
      else {
        const want = m[3].replace(/\.md$/i, '').toLowerCase();
        const folders = m[2] === 'project' ? ['Projects'] : Object.keys(FOLDERS);
        const notes = (await Promise.all(folders.map(f => o.vault.list(f, () => {}).catch(() => [])))).flat();
        path = notes.find(n => n.path.replace(/\.md$/i, '').split('/').at(-1)!.toLowerCase() === want || String(n.fm.title ?? '').toLowerCase() === want.replaceAll('-', ' '))?.path;
      }
      if (!path) { parts.push(`(${m[0].trim()} was not found in the vault.)`); continue; }
      await ctx.updateSensitivity(await o.vault.sensitivityFor(path));
      const note = await o.vault.read(path);
      parts.push(`Vault note ${path}:\n${note.body.slice(0, LIMIT)}`);
    }
    return parts.join('\n\n');
  };
}
