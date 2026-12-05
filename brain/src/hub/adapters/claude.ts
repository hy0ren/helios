import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { ToolAdapter, Master, McpServer } from '../master.ts';
import { jsonServers, listSkills, readText, standard, toStandard, writeShared } from './files.ts';

// Claude Code: user-scope MCP servers in ~/.claude.json, skills in ~/.claude/skills, instructions in ~/.claude/CLAUDE.md.
// Enabled plugins (~/.claude/plugins/installed_plugins.json) add skills and MCP servers; the hub only reads them.
const CONFIG = '.claude.json', SKILLS = '.claude/skills', INSTRUCTIONS = '.claude/CLAUDE.md';
const json = async (p: string) => { try { return JSON.parse(await readText(p) ?? 'null'); } catch { return null; } };

const expand = (v: any, root: string): any => typeof v === 'string' ? v.replaceAll('${CLAUDE_PLUGIN_ROOT}', root)
  : Array.isArray(v) ? v.map(x => expand(x, root)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, expand(x, root)])) : v;

// ponytail: only the default skills/ dir and .mcp.json or inline plugin.json mcpServers; custom paths in plugin.json are skipped.
async function plugins(home: string) {
  const installed = (await json(join(home, '.claude/plugins/installed_plugins.json')))?.plugins ?? {};
  const enabled = (await json(join(home, '.claude/settings.json')))?.enabledPlugins ?? {};
  const skills = new Map<string, { plugin: string; file: string }>(), mcp: Record<string, McpServer> = {}, from: Record<string, string> = {}, odd: string[] = [];
  for (const key of Object.keys(installed).sort()) {
    const root = installed[key]?.find?.((x: any) => typeof x?.installPath === 'string')?.installPath, plugin = key.split('@')[0];
    if (!root || enabled[key] === false) continue;
    for (const name of await listSkills(join(root, 'skills'))) if (!skills.has(name)) skills.set(name, { plugin, file: join(root, 'skills', name, 'SKILL.md') });
    const inline = (await json(join(root, '.claude-plugin/plugin.json')))?.mcpServers;
    const file = await json(join(root, '.mcp.json')) ?? {};
    const servers = { ...(typeof inline === 'object' && inline ? inline : {}), ...(file.mcpServers ?? file) };
    for (const [name, raw] of Object.entries(servers)) {
      // Headers (usually auth) don't translate to the other tools: listed, never imported without them.
      const s = (raw as any)?.headers ? null : standard(expand(raw, root));
      if (!s) odd.push(`MCP server ${name} (${plugin} plugin)`);
      else if (!mcp[name]) { mcp[name] = s; from[name] = plugin; }
    }
  }
  return { skills, mcp, from, odd };
}

export function claudeAdapter(home: string, master: Pick<Master, 'skillDir'>): ToolAdapter {
  const files = { skills: join(home, SKILLS), instructions: join(home, INSTRUCTIONS) }, mcp = jsonServers(join(home, CONFIG), 'mcpServers', standard, toStandard);
  const ownSkill = (name: string) => readText(join(files.skills, name, 'SKILL.md'));
  return {
    id: 'claude',
    has: { skills: true, instructions: true }, paths: { mcp: `~/${CONFIG}`, skills: `~/${SKILLS}`, instructions: `~/${INSTRUCTIONS}` },
    async read() {
      const { mcp: servers, odd } = await mcp.read(), p = await plugins(home), own = await listSkills(files.skills);
      const projects = JSON.parse(await readText(join(home, CONFIG)) ?? '{}').projects ?? {};
      const scoped = Object.values(projects).reduce((n: number, p: any) => n + Object.keys(p?.mcpServers ?? {}).length, 0);
      // Your own copy wins a name clash with a plugin's.
      const from: Record<string, string> = {};
      for (const [name, { plugin }] of p.skills) if (!own.includes(name)) from[`skill:${name}`] = plugin;
      for (const name of Object.keys(p.mcp)) if (!servers[name] && !odd.includes(name)) { servers[name] = p.mcp[name]; from[name] = p.from[name]; }
      const skills = [...new Set([...own, ...p.skills.keys()])].sort(), lock = await json(join(home, '.agents/.skill-lock.json'));
      const packs: Record<string, string> = {};
      for (const name of skills) { const source = lock?.skills?.[name]?.source; if (typeof source === 'string') packs[`skill:${name}`] = source.split('/').pop()!; }
      return { mcp: servers, skills, instructions: await readText(files.instructions), plugins: from, packs,
        untranslatable: [...odd.map(n => `MCP server ${n}`), ...(scoped ? [`${scoped} project-scoped MCP servers`] : []), ...p.odd] };
    },
    async write(state, only) {
      // A plugin's own item, unchanged, is never copied into your files; a different hub version goes in as your own copy.
      const p = await plugins(home), own = (await mcp.read()).mcp;
      only = only.filter(i => !(p.mcp[i] && !own[i] && isDeepStrictEqual(state.mcp[i], p.mcp[i])));
      await mcp.write(state, only); await writeShared(files, master, state, only);
    },
    async skill(name) { const file = (await plugins(home)).skills.get(name)?.file; return await ownSkill(name) ?? (file ? readText(file) : null); },
    async skillDir(name) { if (await ownSkill(name) !== null) return join(files.skills, name); const file = (await plugins(home)).skills.get(name)?.file; return file ? dirname(file) : null; },
  };
}
