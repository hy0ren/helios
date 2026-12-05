import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { EventLog } from '../log.ts';
import type { createPolicy } from '../policy.ts';
import type { Approvals } from '../approvals.ts';
import { SECRET, SKILL_NAME, type McpServer, type ToolAdapter, type ToolState, type Master } from './master.ts';
import { copySkill, fileChanges, inside, listSkillFiles, LIMIT_TEXT, TooLarge } from './skill-files.ts';

export interface Change { key: string; tool: string; item: string; change: 'add' | 'update' | 'remove'; diff: string; createdByHub: boolean }
const NAMES: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', antigravity: 'Antigravity', opencode: 'OpenCode' };
// Diffs reach the event log, Notifications, the phone and the API: a literal secret in a tool's config is never shown.
const shown = (v: unknown) => (v && typeof v === 'object' && (v as McpServer).env
  ? { ...(v as McpServer), env: Object.fromEntries(Object.entries((v as McpServer).env!).map(([k, x]) => [k, SECRET.test(k) && !x.startsWith('keychain:') ? '(hidden)' : x])) } : v);
const lines = (v: unknown) => (v === undefined || v === null ? [] : (typeof v === 'string' ? v.replace(/\n$/, '') : JSON.stringify(v, null, 2)).split('\n'));
const diffOf = (head: string, before: unknown, after: unknown) => [head, ...lines(shown(before)).map(l => '- ' + l), ...lines(shown(after)).map(l => '+ ' + l)].join('\n');

// Secrets reach a tool only as secret item names (values in .env): helios-secret-exec reads them when the server starts. Shared with
// the CLI harness, which launches the same servers.
export function secretForm(s: McpServer, secretExec: string): McpServer {
  const secret = Object.entries(s.env ?? {}).filter(([, v]) => v.startsWith('keychain:'));
  if (!secret.length || !s.command) return s;
  const env = Object.fromEntries(Object.entries(s.env!).filter(([, v]) => !v.startsWith('keychain:')));
  return { command: secretExec, args: [...secret.map(([k, v]) => `${k}=${v.slice(9)}`), '--', s.command, ...(s.args ?? [])], ...(Object.keys(env).length ? { env } : {}) };
}

export function createHub(d: { adapters: ToolAdapter[]; master: Master; log: EventLog; approvals: Approvals; policy: ReturnType<typeof createPolicy>; secretExec: string }) {
  const waiting = new Map<string, number>();
  let writes: Promise<unknown> = Promise.resolve();
  function markWaiting(chosen: Change[], delta: number) {
    for (const { key } of chosen) {
      const count = (waiting.get(key) ?? 0) + delta;
      if (count > 0) waiting.set(key, count);
      else waiting.delete(key);
    }
  }

  const toolForm = (s: McpServer) => secretForm(s, d.secretExec);

  async function plan() {
    const m = await d.master.read(), created = await d.master.created(), states = await Promise.all(d.adapters.map(a => a.read()));
    const skillBodies = new Map(await Promise.all(m.skills.map(async name => [name, await d.master.skill(name)] as const)));
    // Whole folders, compared file by file. A master skill over the size limit (edited by hand) is left alone, and said so.
    const large = (e: unknown) => { if (e instanceof TooLarge) return 'large' as const; throw e; };
    const listed = new Map(await Promise.all(m.skills.map(async name => [name, await listSkillFiles(await d.master.skillDir(name)).catch(large)] as const)));
    const skillFiles = new Map([...listed].map(([n, l]) => [n, l === 'large' ? null : l]));
    const tooLarge = new Set([...listed].filter(([, l]) => l === 'large').map(([n]) => n));
    const changes: Change[] = [], onlyIn: Record<string, string[]> = {};
    const push = (tool: string, item: string, change: Change['change'], diff: string) =>
      changes.push({ key: `${tool}:${item}`, tool, item, change, diff, createdByHub: (created[tool] ?? []).includes(item) });
    for (const [i, a] of d.adapters.entries()) {
      const s = states[i], mine = created[a.id] ?? [], own: string[] = [...s.untranslatable];
      for (const [name, server] of Object.entries(m.mcp)) {
        const want = toolForm(server), have = s.mcp[name];
        if (!have) push(a.id, name, 'add', diffOf(`${a.id}: add ${name}`, undefined, want));
        else if (!isDeepStrictEqual(have, want)) push(a.id, name, 'update', diffOf(`${a.id}: update ${name}`, have, want));
      }
      // Never removed unless the hub put it there; everything else is the tool's own and only listed.
      for (const name of Object.keys(s.mcp)) if (!m.mcp[name]) (mine.includes(name) ? push(a.id, name, 'remove', diffOf(`${a.id}: remove ${name}`, s.mcp[name], undefined)) : own.push(name));
      if (a.has.skills) {
        for (const [name, want] of skillBodies) {
          const files = skillFiles.get(name);
          if (want === null || !files) continue;
          const haveFiles = s.skills.includes(name) ? await listSkillFiles(await a.skillDir(name)).catch(large) : null;
          if (haveFiles === 'large') continue;
          const have = haveFiles ? await a.skill(name) : null;
          // Extra files are part of the difference only in a folder the hub created: only there may a sync remove them.
          const extra = fileChanges(haveFiles, files, mine.includes(`skill:${name}`)), tail = extra.length ? `\nFiles:\n${extra.join('\n')}` : '';
          if (have === null) push(a.id, `skill:${name}`, 'add', diffOf(`${a.id}: add skill ${name}`, undefined, want) + tail);
          else if (have !== want || extra.length) push(a.id, `skill:${name}`, 'update', diffOf(`${a.id}: update skill ${name}`, have === want ? undefined : have, have === want ? undefined : want) + tail);
        }
        for (const name of s.skills) if (!m.skills.includes(name) && !mine.includes(`skill:${name}`)) own.push(`skill:${name}`);
      }
      if (a.has.instructions && m.instructions !== null && s.instructions !== m.instructions)
        push(a.id, 'instructions', s.instructions === null ? 'add' : 'update', diffOf(`${a.id}: ${s.instructions === null ? 'add' : 'update'} instructions`, s.instructions, m.instructions));
      if (own.length) onlyIn[a.id] = own;
    }
    return { changes, onlyIn, states, m, created, skillBodies, skillFiles, tooLarge };
  }

  async function write(approved: Change[]) {
    const { changes, states, m, created, skillFiles } = await plan();
    // Only what Daniel saw: a change whose diff moved since the approval is skipped, never written blind.
    const now = changes.filter(c => approved.some(a => a.key === c.key && a.diff === c.diff));
    for (const [i, a] of d.adapters.entries()) {
      const mine = now.filter(c => c.tool === a.id);
      if (!mine.length) continue;
      const state: ToolState = { ...states[i], mcp: { ...states[i].mcp }, instructions: m.instructions, skillFiles,
        hubSkills: (created[a.id] ?? []).filter(k => k.startsWith('skill:')).map(k => k.slice(6)) };
      for (const c of mine) if (!c.item.startsWith('skill:') && c.item !== 'instructions') { if (c.change === 'remove') delete state.mcp[c.item]; else state.mcp[c.item] = toolForm(m.mcp[c.item]); }
      await a.write(state, mine.map(c => c.item));
      const set = new Set(created[a.id] ?? []);
      // Updating a tool's own skill folder doesn't make it the hub's: its extra files stay safe from later prunes.
      for (const c of mine) (c.change === 'remove' ? set.delete(c.item) : c.change === 'add' || !c.item.startsWith('skill:') ? set.add(c.item) : null);
      created[a.id] = [...set].sort();
      await d.master.setCreated(created);
      await d.log.append({ type: 'run', agent: 'sync', tool: a.id, outcome: 'done', title: `Synced ${mine.length} ${mine.length === 1 ? 'item' : 'items'} to ${NAMES[a.id]}`,
        steps: mine.map(c => [c.change, c.item] as [string, string]), touched: [a.paths.mcp] });
    }
  }

  // One approval for the whole set (install always asks); the tools are written only after it, under the policy.
  async function apply(keys: string[]): Promise<{ approvalId: string }> {
    const { changes } = await plan(), chosen = changes.filter(c => keys.includes(c.key));
    if (!keys.length || chosen.length !== new Set(keys).size) throw new Error('Some changes are out of date. Reload and try again.');
    const detail = chosen.map(c => c.diff).join('\n\n').slice(0, 20_000);
    const tools = [...new Set(chosen.map(c => NAMES[c.tool]))];
    markWaiting(chosen, 1);
    const { id, result } = await d.approvals.ask({ agent: 'sync', action: 'install', detail, why: `Sync ${chosen.length} ${chosen.length === 1 ? 'change' : 'changes'} to ${tools.join(', ')}` })
      .catch(error => { markWaiting(chosen, -1); throw error; });
    void result.then(async r => {
      try {
        if (typeof r !== 'object') return;
        const work = writes.then(() => d.policy.execute('sync', 'install', { approval: r.approval, detail }, () => write(chosen)));
        writes = work.catch(() => {});
        await work;
      }
      catch (e) { await d.log.append({ type: 'warn', agent: 'sync', title: 'Tool sync failed', detail: (e as Error).message }); }
      finally { markWaiting(chosen, -1); }
    });
    return { approvalId: id };
  }

// Extract a short one-line purpose from a SKILL.md (YAML frontmatter `description:` first, else first prose line).
function skillDesc(body: string | null | undefined): string {
  if (!body) return 'A skill in the hub.';
  const fm = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(body);
  if (fm) {
    const lines = fm[1].split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^description:\s*(.*)$/.exec(lines[i]);
      if (!m) continue;
      let val = m[1].trim();
      if (!val || /^[>|][+-]?$/.test(val)) {
        const next: string[] = [];
        for (let j = i + 1; j < lines.length && /^[ \t]+/.test(lines[j]); j++) next.push(lines[j].trim());
        val = next.join(' ').trim();
      } else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1).trim();
      }
      if (val) return val.length > 160 ? val.slice(0, 157).trimEnd() + '…' : val;
    }
  }
  const rest = fm ? body.slice(fm[0].length) : body;
  for (const raw of rest.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('```') || line.startsWith('<!--') || /^[-*_]{3,}$/.test(line)) continue;
    const clean = line.replace(/^[-*+]\s+/, '').replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').trim();
    if (clean) return clean.length > 160 ? clean.slice(0, 157).trimEnd() + '…' : clean;
  }
  return 'A skill in the hub.';
}

// Non-secret display metadata for an MCP server (never includes secret values, only env key names).
function mcpMeta(s: McpServer | undefined) {
  if (!s) return { tr: 'Local command', run: '', sec: null as string | null };
  const secKeys = Object.entries(s.env ?? {}).filter(([k, v]) => SECRET.test(k) || v.startsWith('keychain:')).map(([k]) => k);
  return {
    tr: s.url ? 'Remote URL' : 'Local command',
    run: s.url ?? [s.command, ...(s.args ?? [])].filter(Boolean).join(' '),
    sec: secKeys.length ? secKeys.join(', ') : null,
  };
}

  // The prototype's Tool rows: one per hub item, a state per tool (ok, diff, miss, wait).
  async function records() {
    const { changes, m, states, skillBodies, tooLarge } = await plan(), at = new Date().toISOString();
    const st = (item: string) => d.adapters.map(a => {
      const c = changes.find(x => x.key === `${a.id}:${item}`);
      if (waiting.has(`${a.id}:${item}`)) return 'wait';
      if (!c) return 'ok'; // in sync, or a kind this tool doesn't keep
      return c.change === 'add' ? 'miss' : 'diff';
    });
    // The package a skill or MCP server came with (plugin or installer pack), grouped in the UI; '' when it came with none.
    const family = (key: string) => states.map(s => s.plugins?.[key] ?? s.packs?.[key]).find(Boolean) ?? '';
    const base = (id: string) => ({ id, upd: 'Now', createdAt: at, updatedAt: at, provenance: { kind: 'vault', ref: id.startsWith('skill:') ? 'Tools/skills' : id === 'instructions' ? 'Tools/AGENTS.md' : 'Tools/mcp.json' } });
    return [
      ...(m.instructions !== null ? [{ ...base('instructions'), g: 'Instruction files', name: 'AGENTS.md', sub: 'Global', kind: 'Instructions', st: st('instructions'), what: 'Your global instructions for every coding tool.' }] : []),
      ...m.skills.map(n => ({ ...base(`skill:${n}`), g: 'Skills', name: n, sub: 'Skill', kind: 'Skill', st: st(`skill:${n}`), what: tooLarge.has(n) ? `Over the skill limit (${LIMIT_TEXT}), so Sync leaves it alone.` : skillDesc(skillBodies.get(n)), family: family(`skill:${n}`) })),
      ...Object.entries(m.mcp).map(([n, s]) => ({ ...base(`mcp:${n}`), g: 'MCP servers', name: n, sub: s.url ? 'Remote' : 'Local', kind: 'MCP server',
        st: st(n), what: s.url ? `Connects to ${s.url}` : `Runs ${[s.command, ...(s.args ?? [])].join(' ')}`, meta: mcpMeta(s), family: family(n) })),
      ...outside(states, 'skill:', s => s.skills.filter(n => !m.skills.includes(n))),
      ...outside(states, '', s => Object.keys(s.mcp).filter(n => !m.mcp[n])),
    ];
    // What a tool has that the hub doesn't (its own items, Claude plugins'): listed so Helios shows everything, never synced.
    function outside(states: ToolState[], prefix: string, names: (s: ToolState) => string[]) {
      const found = states.map(names), all = [...new Set(found.flat())].sort(), skill = prefix === 'skill:';
      return all.map(n => {
        const where = d.adapters.filter((_, i) => found[i].includes(n)).map(a => NAMES[a.id]);
        const plugin = states.map(s => s.plugins?.[prefix + n]).find(Boolean), from = plugin ? `${plugin} plugin` : where.join(', ');
        const server = skill ? undefined : states.find(s => s.mcp[n])?.mcp[n];
        return { ...base(skill ? `skill:${n}` : `mcp:${n}`), provenance: { kind: 'service', ref: from },
          g: skill ? 'Skills' : 'MCP servers', name: n, sub: plugin ? from : server ? (server.url ? 'Remote' : 'Local') : 'Not in the hub', kind: skill ? 'Skill' : 'MCP server', outside: true, from, family: family(prefix + n),
          ...(server ? { meta: mcpMeta(server) } : {}),
          st: found.map(f => (f.includes(n) ? 'ok' : 'off')),
          what: `Only in ${where.join(', ')}${plugin ? `, from the ${plugin} plugin` : ''}. Not in the hub, so Helios shows it but doesn't sync it.` };
      });
    }
  }

  // Sync's daily check: report differences, change nothing.
  async function check() {
    const { changes } = await plan();
    if (changes.length) await d.log.append({ type: 'notify', tone: 'need', source: 'agent', by: 'Sync', title: `${changes.length} ${changes.length === 1 ? 'difference' : 'differences'} across the 5 coding tools`, link: ['plugins', 'overview'] });
    return changes.length;
  }

  return { plan: async () => { const { changes, onlyIn, states } = await plan();
    return { changes, onlyIn, plugins: Object.fromEntries(d.adapters.flatMap((a, i) => (states[i].plugins ? [[a.id, states[i].plugins]] : [])) as [string, Record<string, string>][]) }; }, apply, records, check };
}
export type Hub = ReturnType<typeof createHub>;

// Hermes reads skills only from its external dir (read-only to it, Daniel's): exactly the hub skills its realm links
// (`skill:<name>` in realm.tools). Nothing from a skill marketplace ever lands here.
// Each is the whole folder, matched to the master exactly; one over the size limit is left out.
export async function linkHermesSkills(d: { master: Pick<Master, 'skillDir'>; dir: string; linked: string[] }) {
  await mkdir(d.dir, { recursive: true, mode: 0o755 });
  const keep = new Set<string>();
  for (const name of d.linked) {
    const src = SKILL_NAME.test(name) ? await d.master.skillDir(name) : null, want = await listSkillFiles(src).catch(() => null);
    if (!src || !want?.has('SKILL.md')) continue;
    const dest = join(d.dir, name);
    await copySkill(src, want, await listSkillFiles(dest).catch(() => null), rel => inside(dest, rel), true);
    keep.add(name);
  }
  for (const e of await readdir(d.dir)) if (!keep.has(e)) await rm(join(d.dir, e), { recursive: true, force: true });
}
