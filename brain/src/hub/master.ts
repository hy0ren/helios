import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Vault } from '../vault.ts';
import type { Secrets } from '../secrets.ts';

export interface McpServer { command?: string; args?: string[]; env?: Record<string, string>; url?: string }
export interface ToolState { mcp: Record<string, McpServer>; skills: string[]; instructions: string | null; untranslatable: string[]; skillBodies?: ReadonlyMap<string, string | null>;
  /** Items a plugin installed (item key, as in `only`, to the plugin name): read-only, imported only when picked. */ plugins?: Record<string, string>;
  /** Skills an installer (`npx skills`, ~/.agents/.skill-lock.json) brought in from one source repo (item key to repo name). */ packs?: Record<string, string> }
/** `only` names what to write: MCP server names, `skill:<name>`, `instructions`. Everything else in the tool's files is left as is. */
export interface ToolAdapter {
  id: string; has: { skills: boolean; instructions: boolean }; paths: { mcp: string; skills?: string; instructions?: string };
  read(): Promise<ToolState>; write(state: ToolState, only: string[]): Promise<void>; skill(name: string): Promise<string | null>;
}

// The master set lives in the vault (Helios/Tools): the hub's source of truth. It never holds a secret value.
const MCP = 'Tools/mcp.json', SKILLS = 'Tools/skills', AGENTS = 'Tools/AGENTS.md', STATE = 'Tools/hub-state.json';
export const SECRET = /(KEY|TOKEN|SECRET|PASSWORD|PASS|AUTH|CREDENTIAL)/i;

export function createMaster(d: { vault: Vault; secrets: Secrets }) {
  const text = async (rel: string) => readFile(await d.vault.resolve(rel), 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
  // Atomic like every vault write: tmp file with wx, then rename.
  async function put(rel: string, body: string) {
    const abs = await d.vault.resolve(rel), tmp = `${abs}.tmp-${process.pid}-${randomUUID()}`;
    await mkdir(dirname(abs), { recursive: true });
    try { await writeFile(tmp, body, { flag: 'wx' }); await rename(tmp, abs); } catch (e) { await unlink(tmp).catch(() => {}); throw e; }
  }
  async function read(): Promise<{ mcp: Record<string, McpServer>; skills: string[]; instructions: string | null }> {
    const mcp = JSON.parse(await text(MCP) ?? '{"mcpServers":{}}').mcpServers ?? {};
    const dir = await d.vault.resolve(SKILLS);
    const skills = (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory()).map(e => e.name).sort();
    return { mcp, skills, instructions: await text(AGENTS) };
  }
  return {
    read,
    skill: (name: string) => text(`${SKILLS}/${name}/SKILL.md`),
    writeMcp: (mcp: Record<string, McpServer>) => put(MCP, JSON.stringify({ mcpServers: mcp }, null, 2) + '\n'),
    writeSkill: (name: string, body: string) => put(`${SKILLS}/${name}/SKILL.md`, body),
    writeInstructions: (body: string) => put(AGENTS, body),
    // What the hub itself wrote into each tool: only those copies may ever be removed by a sync.
    created: async (): Promise<Record<string, string[]>> => JSON.parse(await text(STATE) ?? '{}'),
    setCreated: (s: Record<string, string[]>) => put(STATE, JSON.stringify(s, null, 2) + '\n'),
    // A literal secret in a server's env becomes a .env line (secrets.ts); the master keeps `keychain:<name>` (a legacy name for any secret item) in its place.
    async secretize(name: string, s: McpServer, store: boolean): Promise<McpServer> {
      if (!s.env) return s;
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(s.env)) {
        if (!SECRET.test(k) || !v || v.startsWith('keychain:')) { env[k] = v; continue; }
        const item = `mcp-${name}-${k}`;
        if (store) await d.secrets.set(item, v);
        env[k] = `keychain:${item}`;
      }
      return { ...s, env };
    },
  };
}
export type Master = ReturnType<typeof createMaster>;

// The §8 takeover: adds what the tools agree on and the master lacks; lists what they disagree on. Writes no tool.
// A plugin's items come in only when picked (`items`, keys as in a plan); picking limits the import to those.
export async function importAll(adapters: ToolAdapter[], master: Master, items?: string[]): Promise<{ added: string[]; differ: string[]; onlyIn: Record<string, string[]> }> {
  const states = await Promise.all(adapters.map(a => a.read())), m = await master.read();
  const take = (key: string) => (items ? items.includes(key) : !states.some(s => s.plugins?.[key]));
  const added: string[] = [], differ: string[] = [], onlyIn: Record<string, string[]> = {};
  adapters.forEach((a, i) => { if (states[i].untranslatable.length) onlyIn[a.id] = states[i].untranslatable; });

  const names = [...new Set(states.flatMap(s => Object.keys(s.mcp)))].sort();
  const mcp = { ...m.mcp };
  for (const name of names) {
    if (m.mcp[name] || !take(name)) continue;
    const versions = await Promise.all(states.filter(s => s.mcp[name]).map(s => master.secretize(name, s.mcp[name], false)));
    if (versions.some(v => !isDeepStrictEqual(v, versions[0]))) { differ.push(name); continue; }
    mcp[name] = await master.secretize(name, states.find(s => s.mcp[name])!.mcp[name], true);
    added.push(name);
  }
  if (added.length) await master.writeMcp(mcp);

  for (const skill of [...new Set(states.flatMap(s => s.skills))].sort()) {
    if (m.skills.includes(skill) || !take(`skill:${skill}`)) continue;
    const texts = (await Promise.all(adapters.map((a, i) => (states[i].skills.includes(skill) ? a.skill(skill) : null)))).filter((t): t is string => t !== null);
    if (texts.some(t => t !== texts[0])) { differ.push(`skill:${skill}`); continue; }
    await master.writeSkill(skill, texts[0]);
    added.push(`skill:${skill}`);
  }

  if (m.instructions === null && take('instructions')) {
    const all = states.map(s => s.instructions).filter((t): t is string => t !== null);
    if (all.length && all.every(t => t === all[0])) { await master.writeInstructions(all[0]); added.push('instructions'); }
    else if (all.length) differ.push('instructions');
  }
  return { added, differ: differ.sort(), onlyIn };
}
