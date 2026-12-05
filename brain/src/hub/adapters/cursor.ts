import { join } from 'node:path';
import type { ToolAdapter, Master } from '../master.ts';
import { jsonServers, standard, toStandard, writeShared } from './files.ts';

// Cursor: MCP servers in ~/.cursor/mcp.json. Its rules live in Cursor's own settings, not a file the hub can sync.
const CONFIG = '.cursor/mcp.json';

export function cursorAdapter(home: string, master: Pick<Master, 'skillDir'>): ToolAdapter {
  const mcp = jsonServers(join(home, CONFIG), 'mcpServers', standard, toStandard);
  return {
    id: 'cursor',
    has: { skills: false, instructions: false }, paths: { mcp: `~/${CONFIG}` },
    async read() {
      const { mcp: servers, odd } = await mcp.read();
      return { mcp: servers, skills: [], instructions: null, untranslatable: [...odd.map(n => `MCP server ${n}`), 'Cursor rules (set in Cursor Settings)'] };
    },
    async write(state, only) { await mcp.write(state, only); await writeShared({ skills: null, instructions: null }, master, state, only); },
    skill: async () => null, skillDir: async () => null,
  };
}
