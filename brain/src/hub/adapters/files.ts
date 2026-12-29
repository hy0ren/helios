import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { SKILL_NAME, type McpServer, type ToolState, type Master } from '../master.ts';
import { copySkill, inside, listSkillFiles } from '../skill-files.ts';
import { writeAtomic } from '../../write-atomic.ts';

// Shared by the five adapters: read a tool's files, and write back only what changed, atomically.
export const readText = (p: string) => readFile(p, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
export async function writeIfChanged(p: string, text: string): Promise<void> {
  if (await readText(p) === text) return;
  await mkdir(dirname(p), { recursive: true });
  // These can hold keys: a private file (~/.claude.json is 0600) stays private.
  const mode = await stat(p).then(s => s.mode & 0o777, (e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return undefined; throw e; });
  await writeAtomic(p, text, mode);
}

export async function listSkills(dir: string | null): Promise<string[]> {
  if (!dir) return [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const out: string[] = [];
  // A symlinked folder counts (`npx skills` and some CLIs link skills in); a dangling link has no SKILL.md and is skipped.
  for (const e of entries) if ((e.isDirectory() || e.isSymbolicLink()) && await readText(join(dir, e.name, 'SKILL.md')).catch(() => null) !== null) out.push(e.name);
  return out.sort();
}

// Skills copy their whole folder from the master (pruned to match only where the hub created it); instructions replace
// the tool's file. Nothing the master lacks is touched.
export async function writeShared(o: { skills: string | null; instructions: string | null }, master: Pick<Master, 'skillDir'>, state: ToolState, only: string[]) {
  for (const item of only) {
    if (item.startsWith('skill:') && o.skills && SKILL_NAME.test(item.slice(6))) {
      const name = item.slice(6), src = await master.skillDir(name), dest = join(o.skills, name);
      const want = state.skillFiles?.has(name) ? state.skillFiles.get(name)! : await listSkillFiles(src);
      if (src && want?.has('SKILL.md')) await copySkill(src, want, await listSkillFiles(dest), rel => inside(dest, rel), !!state.hubSkills?.includes(name));
    }
    if (item === 'instructions' && o.instructions && state.instructions !== null) await writeIfChanged(o.instructions, state.instructions);
  }
}

// JSON configs keyed by server name (Claude Code, Cursor, Antigravity, OpenCode). Unchanged servers keep their exact JSON.
export function jsonServers(file: string, key: string, from: (raw: any) => McpServer | null, to: (s: McpServer) => object) {
  async function load() { const t = await readText(file); return { text: t, obj: t === null ? {} : JSON.parse(t) }; }
  return {
    async read(): Promise<{ mcp: Record<string, McpServer>; odd: string[] }> {
      const servers = (await load()).obj[key] ?? {}, mcp: Record<string, McpServer> = {}, odd: string[] = [];
      for (const [name, raw] of Object.entries(servers)) { const s = from(raw); if (s) mcp[name] = s; else odd.push(name); }
      return { mcp, odd };
    },
    async write(state: ToolState, only: string[]): Promise<void> {
      const { text, obj } = await load(), servers = obj[key] ?? {};
      let changed = false;
      for (const name of only.filter(n => !n.startsWith('skill:') && n !== 'instructions')) {
        const want = state.mcp[name];
        if (!want) { if (name in servers) { delete servers[name]; changed = true; } continue; }
        if (servers[name] && isDeepStrictEqual(from(servers[name]), want)) continue;
        servers[name] = to(want); changed = true;
      }
      if (!changed) return;
      obj[key] = servers;
      const indent = /\n( +|\t)"/.exec(text ?? '')?.[1] ?? '  ';
      await writeIfChanged(file, JSON.stringify(obj, null, indent) + (text === null || text.endsWith('\n') ? '\n' : ''));
    },
  };
}

// The common Claude/Cursor/Antigravity shape: {command, args, env} or {url}.
export function standard(raw: any): McpServer | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.url === 'string') return { url: raw.url };
  if (typeof raw.command !== 'string') return null;
  return { command: raw.command, ...(Array.isArray(raw.args) ? { args: raw.args.map(String) } : {}), ...(raw.env && typeof raw.env === 'object' ? { env: raw.env } : {}) };
}
export const toStandard = (s: McpServer): object => s.url ? { url: s.url } : { command: s.command, ...(s.args ? { args: s.args } : {}), ...(s.env ? { env: s.env } : {}) };
