import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse, stringify } from 'smol-toml';
import type { McpServer, ToolAdapter, Master } from '../master.ts';
import { listSkills, readText, writeIfChanged, writeShared } from './files.ts';

// Codex: [mcp_servers.<name>] tables in ~/.codex/config.toml, skills in ~/.codex/skills, instructions in ~/.codex/AGENTS.md.
const CONFIG = '.codex/config.toml', SKILLS = '.codex/skills', INSTRUCTIONS = '.codex/AGENTS.md';

function from(raw: any): McpServer | null {
  if (typeof raw?.url === 'string') return { url: raw.url };
  if (typeof raw?.command !== 'string') return null;
  return { command: raw.command, ...(Array.isArray(raw.args) ? { args: raw.args.map(String) } : {}), ...(raw.env && typeof raw.env === 'object' ? { env: { ...raw.env } } : {}) };
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// TOML is edited as text, one server's tables at a time, so comments and unrelated tables survive (a parse/stringify would drop them).
function replaceServer(text: string, name: string, server: McpServer | undefined): string {
  const key = /^[A-Za-z0-9_-]+$/.test(name) ? name : JSON.stringify(name);
  const own = new RegExp(`^\\[mcp_servers\\.${esc(key)}(\\.[^\\]]+)?\\]\\s*$`);
  const lines = text.split('\n'), start = lines.findIndex(l => own.test(l));
  let end = start;
  if (start >= 0) {
    end = start + 1;
    while (end < lines.length && !(/^\s*\[/.test(lines[end]) && !own.test(lines[end]))) end++;
    while (end > start + 1 && lines[end - 1].trim() === '' ) end--; // keep the blank line before the next table
  }
  const block = server ? stringify({ mcp_servers: { [name]: server } }).trim().split('\n') : [];
  if (start < 0) return server ? text.replace(/\n*$/, '\n\n') + block.join('\n') + '\n' : text;
  return [...lines.slice(0, start), ...block, ...lines.slice(end)].join('\n');
}

export function codexAdapter(home: string, master: Pick<Master, 'skillDir'>): ToolAdapter {
  const file = join(home, CONFIG), files = { skills: join(home, SKILLS), instructions: join(home, INSTRUCTIONS) };
  return {
    id: 'codex',
    has: { skills: true, instructions: true }, paths: { mcp: `~/${CONFIG}`, skills: `~/${SKILLS}`, instructions: `~/${INSTRUCTIONS}` },
    async read() {
      const toml = parse(await readText(file) ?? '') as any, mcp: Record<string, McpServer> = {}, odd: string[] = [];
      for (const [name, raw] of Object.entries(toml.mcp_servers ?? {})) { const s = from(raw); if (s) mcp[name] = s; else odd.push(`MCP server ${name}`); }
      return { mcp, skills: await listSkills(files.skills), instructions: await readText(files.instructions), untranslatable: odd };
    },
    async write(state, only) {
      let text = await readText(file) ?? '';
      const current = (parse(text) as any).mcp_servers ?? {};
      for (const name of only.filter(n => !n.startsWith('skill:') && n !== 'instructions')) {
        if (isDeepStrictEqual(current[name] ? from(current[name]) : undefined, state.mcp[name])) continue;
        text = replaceServer(text, name, state.mcp[name]);
      }
      await writeIfChanged(file, text);
      await writeShared(files, master, state, only);
    },
    skill: name => readText(join(files.skills, name, 'SKILL.md')),
    skillDir: async name => join(files.skills, name),
  };
}
