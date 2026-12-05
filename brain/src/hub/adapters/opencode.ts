import { join } from 'node:path';
import type { McpServer, ToolAdapter, Master } from '../master.ts';
import { jsonServers, listSkills, readText, writeShared } from './files.ts';

// OpenCode: `mcp` in ~/.config/opencode/opencode.json (command arrays, `environment`), skills and AGENTS.md beside it.
const CONFIG = '.config/opencode/opencode.json', SKILLS = '.config/opencode/skills', INSTRUCTIONS = '.config/opencode/AGENTS.md';

function from(raw: any): McpServer | null {
  if (raw?.type === 'remote' && typeof raw.url === 'string') return { url: raw.url };
  if (raw?.type !== 'local' || !Array.isArray(raw.command) || typeof raw.command[0] !== 'string') return null;
  const [command, ...args] = raw.command.map(String);
  return { command, ...(args.length ? { args } : {}), ...(raw.environment && typeof raw.environment === 'object' ? { env: raw.environment } : {}) };
}
const to = (s: McpServer): object => s.url ? { type: 'remote', url: s.url, enabled: true }
  : { type: 'local', command: [s.command, ...(s.args ?? [])], ...(s.env ? { environment: s.env } : {}), enabled: true };

export function opencodeAdapter(home: string, master: Pick<Master, 'skillDir'>): ToolAdapter {
  const files = { skills: join(home, SKILLS), instructions: join(home, INSTRUCTIONS) }, mcp = jsonServers(join(home, CONFIG), 'mcp', from, to);
  return {
    id: 'opencode',
    has: { skills: true, instructions: true }, paths: { mcp: `~/${CONFIG}`, skills: `~/${SKILLS}`, instructions: `~/${INSTRUCTIONS}` },
    async read() {
      const { mcp: servers, odd } = await mcp.read();
      return { mcp: servers, skills: await listSkills(files.skills), instructions: await readText(files.instructions), untranslatable: odd.map(n => `MCP server ${n}`) };
    },
    async write(state, only) { await mcp.write(state, only); await writeShared(files, master, state, only); },
    skill: name => readText(join(files.skills, name, 'SKILL.md')),
    skillDir: async name => join(files.skills, name),
  };
}
