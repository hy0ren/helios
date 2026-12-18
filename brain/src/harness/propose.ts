import type { Member, Team } from './teams.ts';

// Team proposals (Task 11): a scored heuristic, not a model call. The task's kind picks the teams that fit; how each
// team did on that kind over the last 30 days ranks them; sensitivity, connectivity and caps then move members off
// cloud models. Every adjustment is a line in `why`.
export type Kind = 'code' | 'review' | 'research' | 'writing';
export interface TeamRun { team: string; kind: Kind; outcome: 'success' | 'error' | 'interrupted' | 'permission_denied'; at: string; capHit?: boolean }
interface Ctx { cwd: string; sensitivity: 'cloud' | 'summary' | 'local'; internet: boolean; caps: { capped(target: string): boolean } }

const KINDS: [Kind, RegExp][] = [
  ['review', /\b(review|audit|critique|look over)/i],
  ['code', /\b(fix|bug|test|refactor|implement|build|component|function|api|css|html|page|site|web|app|form|deploy|compile|lint|code)|\.(ts|tsx|js|jsx|py|rs|go|css|html|json|swift)\b/i],
  ['research', /\b(research|find(ing)? out|compar|sources|look(ing)? up|summari[sz]|what is|how does)/i],
  ['writing', /\b(draft|paper|report|essay|article|blog|write-?up|writ)/i],
];
export const inferredTaskKind = (text: string) => KINDS.find(([, re]) => re.test(text))?.[0];
export const taskKind = (text: string): Kind => inferredTaskKind(text) ?? 'code';
const DAY = 864e5, WINDOW = 30;

export function proposeTeam(task: string, ctx: Ctx, teams: Team[], runs: TeamRun[], now = new Date()): { team: Team; why: string[] } {
  if (!teams.length) throw new Error('No teams yet. Add notes to Helios/Teams.');
  const kind = taskKind(task), why: string[] = [];
  const recent = runs.filter(r => r.kind === kind && +now - Date.parse(r.at) <= WINDOW * DAY);
  const score = (t: Team) => (taskKind(`${t.name} ${t.when}`) === kind ? 3 : 0)
    + recent.filter(r => r.team === t.name).reduce((s, r) => s + (r.outcome === 'success' ? 0.5 : r.outcome === 'error' ? -1 : 0) - (r.capHit ? 0.5 : 0), 0);
  const ranked = teams.map((t, i) => ({ t, i, s: score(t) })).sort((a, b) => b.s - a.s || a.i - b.i), best = ranked[0].t;
  why.push(`${kind[0].toUpperCase() + kind.slice(1)} task: ${best.name} fits${best.when ? ` (${best.when})` : ''}`);
  for (const { t } of ranked) {
    const failed = recent.filter(r => r.team === t.name && r.outcome === 'error').length;
    if (failed) why.push(`${t.name} failed ${failed} time${failed === 1 ? '' : 's'} on ${kind} tasks this month`);
  }

  // Cloud models only where the task allows them, they're reachable and not at their limit.
  const blocked = ctx.sensitivity === 'local' ? 'This task touches local data: every member stays on the Studio'
    : !ctx.internet ? "Offline: every member runs on the Studio's models" : '';
  if (blocked) why.push(blocked);
  const local = (tools: string[]) => tools.some(n => /write|edit|bash/.test(n)) ? 'Local coder' as const : 'Local general' as const;
  const place = (model: Member['model'], tools: string[], who: string): Member['model'] => {
    if (model.startsWith('Local')) return model;
    if (blocked) return local(tools);
    if ((model === 'Claude' || model === 'Codex') && ctx.caps.capped(model.toLowerCase())) {
      const to = local(tools); why.push(`${model} is at its limit: ${who} moves to ${to}`); return to;
    }
    return model;
  };
  const leadTools = kind === 'code' || kind === 'review' ? ['bash'] : [];
  return { why, team: { ...best,
    orchestrator: { model: place(best.orchestrator.model, leadTools, 'the orchestrator') },
    members: best.members.map(m => ({ ...m, model: place(m.model, m.tools, m.role) })) } };
}
