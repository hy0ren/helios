import { join } from 'node:path';
import type { ToolAdapter, Master } from '../master.ts';
import { jsonServers, listSkills, readText, standard, toStandard, writeShared } from './files.ts';

// Claude Code: user-scope MCP servers in ~/.claude.json, skills in ~/.claude/skills, instructions in ~/.claude/CLAUDE.md.
const CONFIG = '.claude.json', SKILLS = '.claude/skills', INSTRUCTIONS = '.claude/CLAUDE.md';

export function claudeAdapter(home: string, master: Pick<Master, 'skill'>): ToolAdapter {
  const files = { skills: join(home, SKILLS), instructions: join(home, INSTRUCTIONS) }, mcp = jsonServers(join(home, CONFIG), 'mcpServers', standard, toStandard);
  return {
    id: 'claude',
    has: { skills: true, instructions: true }, paths: { mcp: `~/${CONFIG}`, skills: `~/${SKILLS}`, instructions: `~/${INSTRUCTIONS}` },
    async read() {
      const { mcp: servers, odd } = await mcp.read();
      const projects = JSON.parse(await readText(join(home, CONFIG)) ?? '{}').projects ?? {};
      const scoped = Object.values(projects).reduce((n: number, p: any) => n + Object.keys(p?.mcpServers ?? {}).length, 0);
      return { mcp: servers, skills: await listSkills(files.skills), instructions: await readText(files.instructions),
        untranslatable: [...odd.map(n => `MCP server ${n}`), ...(scoped ? [`${scoped} project-scoped MCP servers`] : [])] };
    },
    async write(state, only) { await mcp.write(state, only); await writeShared(files, master, state, only); },
    skill: name => readText(join(files.skills, name, 'SKILL.md')),
  };
}
