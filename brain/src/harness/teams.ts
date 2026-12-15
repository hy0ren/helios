import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import type { Vault } from '../vault.ts';
import { VALID_MODES, type Mode } from './session-model.ts';

// A team (Helios/Teams/<name>.md): an orchestrator model and members, each with a model, tools, a mode and a review
// level. The orchestrator hands work to members with the task tool; `review: full` has a fresh reviewer check it.
export const MODELS = ['Auto', 'Claude', 'Codex', 'Local general', 'Local coder'] as const;
const MODES = VALID_MODES, REVIEWS = ['none', 'light', 'full'];
export interface Member { role: string; model: typeof MODELS[number]; tools: string[]; mode: Mode; review: 'none' | 'light' | 'full' }
export interface Team { name: string; when: string; orchestrator: { model: typeof MODELS[number] }; members: Member[] }
const SEEDS = fileURLToPath(new URL('../../seed/teams/', import.meta.url));
const SEEDED = 'System/Seeded.md', NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;

export function parseTeam(name: string, fm: any, tools: string[]): Team {
  const bad = (why: string) => new Error(`Team ${name}: ${why}`);
  if (!fm || typeof fm !== 'object') throw bad('not a team note');
  if (!MODELS.includes(fm.orchestrator?.model)) throw bad(`orchestrator model is one of ${MODELS.join(', ')}`);
  if (!Array.isArray(fm.members) || fm.members.length > 12) throw bad('members is a list of up to 12');
  const roles = new Set<string>();
  const members = fm.members.map((m: any, i: number) => {
    const role = typeof m?.role === 'string' ? m.role.trim() : '';
    if (!role || role.length > 60 || roles.has(role)) throw bad(`member ${i + 1} needs its own role`);
    roles.add(role);
    if (!MODELS.includes(m.model)) throw bad(`${role}'s model is one of ${MODELS.join(', ')}`);
    if (!Array.isArray(m.tools) || !m.tools.length) throw bad(`${role} needs a list of tools`);
    for (const t of m.tools) if (typeof t !== 'string' || !tools.includes(t)) throw bad(`${role} has no tool "${t}"`);
    if (!MODES.includes(m.mode ?? 'default')) throw bad(`${role}'s mode is one of ${MODES.join(', ')}`);
    if (!REVIEWS.includes(m.review ?? 'none')) throw bad(`${role}'s review is none, light or full`);
    return { role, model: m.model, tools: [...m.tools], mode: m.mode ?? 'default', review: m.review ?? 'none' };
  });
  return { name, when: typeof fm.when === 'string' ? fm.when : '', orchestrator: { model: fm.orchestrator.model }, members };
}

export const teamLines = (team: Team) => team.members.map(m => [m.role, `- ${m.role}: ${m.model}; tools ${m.tools.join(', ')}; mode ${m.mode}; review: ${m.review}`] as const);
export function teamPrompt(team: Team): string {
  return `You lead the ${team.name} team${team.when ? ` (${team.when})` : ''}. Plan the work, then hand each part to a member with the task tool, using the member's role exactly; it brings that member's model, tools and mode. Members don't see this conversation, so give each one everything it needs.
Members:
${teamLines(team).map(([, line]) => line).join('\n')}
Review: light means you check the member's answer yourself before using it; full means Helios has a fresh reviewer check it and adds the review to the answer. Finish with what the team did and what is left.`;
}

export function createTeams(o: { vault: Vault; tools: () => string[]; seedDir?: string }) {
  const get = async (name: string): Promise<Team> => {
    if (!NAME.test(name)) throw new Error(`No team called ${name}`);
    const note = await o.vault.read(`Teams/${name}.md`).catch(() => { throw new Error(`No team called ${name}`); });
    return parseTeam(name, note.fm, o.tools());
  };
  return {
    get,
    // Every team, or why one can't be used.
    async list(): Promise<(Team | { name: string; error: string })[]> {
      const files = (await readdir(await o.vault.resolve('Teams')).catch(() => [] as string[])).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3)).filter(n => NAME.test(n)).sort();
      return Promise.all(files.map(name => get(name).catch(e => ({ name, error: (e as Error).message }))));
    },
    // A team written by Helios (a proposal); it is validated like any team note.
    async save(team: Team, body = ''): Promise<Team> {
      if (!NAME.test(team.name)) throw new Error(`No team called ${team.name}`);
      const fm = { id: `team-${team.name}`, type: 'team', sensitivity: 'cloud', source: { kind: 'service', ref: 'helios:teams' }, when: team.when, orchestrator: team.orchestrator, members: team.members };
      const valid = parseTeam(team.name, fm, o.tools());
      await o.vault.write(`Teams/${team.name}.md`, fm as never, body); return valid;
    },
    // Daniel changes one member's model (or the orchestrator's) before running.
    async setModel(name: string, who: string, model: string): Promise<Team> {
      const note = await o.vault.read(`Teams/${name}.md`).catch(() => { throw new Error(`No team called ${name}`); });
      const fm = structuredClone(note.fm) as any;
      if (who === 'orchestrator') fm.orchestrator = { ...fm.orchestrator, model };
      else { const m = Array.isArray(fm.members) ? fm.members.find((x: any) => x?.role === who) : undefined; if (!m) throw new Error(`No member ${who} in ${name}`); m.model = model; }
      const valid = parseTeam(name, fm, o.tools());
      await o.vault.write(note.path, fm, note.body); return valid;
    },
    // The starter teams, once (System/Seeded.md records it); a starter Daniel deleted or edited stays that way.
    async seed(): Promise<number> {
      const marker = await o.vault.read(SEEDED).catch(() => null);
      if (marker?.fm.teams === true) return 0;
      let n = 0;
      for (const file of (await readdir(o.seedDir ?? SEEDS)).filter(f => f.endsWith('.md')).sort()) {
        const rel = `Teams/${file}`;
        if (await o.vault.read(rel).then(() => true, () => false)) continue;
        const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(await readFile(join(o.seedDir ?? SEEDS, file), 'utf8'));
        if (!m) throw new Error(`Invalid team seed: ${file}`);
        await o.vault.write(rel, parse(m[1]), m[2]); n++;
      }
      const now = await o.vault.read(SEEDED).catch(() => null);
      await o.vault.write(SEEDED, { ...now?.fm, id: 'seeded', type: 'seeded', sensitivity: 'cloud', source: { kind: 'vault', ref: SEEDED }, teams: true } as never, 'What Helios has seeded once, so it never seeds it again.\n');
      return n;
    },
  };
}
export type Teams = ReturnType<typeof createTeams>;
