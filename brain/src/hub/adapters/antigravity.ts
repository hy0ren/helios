import { join } from 'node:path';
import type { ToolAdapter, Master } from '../master.ts';
import { jsonServers, readText, standard, toStandard, writeShared } from './files.ts';

// Antigravity: MCP servers in ~/.gemini/antigravity/mcp_config.json, instructions in ~/.gemini/GEMINI.md.
const CONFIG = '.gemini/antigravity/mcp_config.json', INSTRUCTIONS = '.gemini/GEMINI.md';

export function antigravityAdapter(home: string, master: Pick<Master, 'skillDir'>): ToolAdapter {
  const files = { skills: null, instructions: join(home, INSTRUCTIONS) }, mcp = jsonServers(join(home, CONFIG), 'mcpServers', standard, toStandard);
  return {
    id: 'antigravity',
    has: { skills: false, instructions: true }, paths: { mcp: `~/${CONFIG}`, instructions: `~/${INSTRUCTIONS}` },
    async read() {
      const { mcp: servers, odd } = await mcp.read();
      return { mcp: servers, skills: [], instructions: await readText(files.instructions), untranslatable: odd.map(n => `MCP server ${n}`) };
    },
    async write(state, only) { await mcp.write(state, only); await writeShared(files, master, state, only); },
    skill: async () => null, skillDir: async () => null,
  };
}
