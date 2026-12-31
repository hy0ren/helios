import type { activityReport } from './activity.ts';
import type { createMemory } from './memory.ts';
import type { Meetings } from './meetings.ts';
import type { Mission } from './missions.ts';

export interface Found { id: string; type: 'Mission' | 'Task' | 'Decision' | 'Meeting' | 'Memory' | 'Agent work' | 'File' | 'Approval'; title: string; detail: string; why: string; at: string; href: string }
const WORK: Record<string, Found['type']> = { Job: 'Agent work', Team: 'Agent work', Run: 'Agent work', File: 'File', Approval: 'Approval' };

const FILLER = new Set('why did do we have had was were is are the to for on in of with choose chose chosen pick picked decide decided go use used instead'.split(' '));

/** Missions, tasks, decisions, memories and agent work holding every word, best match first, each saying where it matched.
 *  "Why" questions read as plain words, so "why did I choose postgres" finds the decision and its reason. */
export function searchRecords(query: string, d: { missions: Mission[]; memories: Awaited<ReturnType<ReturnType<typeof createMemory>['list']>>; activity: ReturnType<typeof activityReport>['rows'];
  meetings?: Awaited<ReturnType<Meetings['all']>> }, limit = 40): Found[] {
  const low = query.toLowerCase(), why = /^\s*why\b/.test(low);
  const words = low.match(/[\p{L}\p{N}]+/gu)?.filter(w => w.length > 1 && !(why && FILLER.has(w))) ?? [];
  if (!words.length) return [];
  const out: (Found & { score: number })[] = [];
  const add = (found: Omit<Found, 'why'>, fields: [string, string][]) => {
    const parts = fields.map(([name, value]) => [name, value.toLowerCase()] as const);
    if (!words.every(w => parts.some(([, value]) => value.includes(w)))) return;
    const hit = parts.filter(([, value]) => words.some(w => value.includes(w)));
    out.push({ ...found, detail: found.detail.replace(/\s+/g, ' ').trim().slice(0, 320), why: 'Matched ' + hit.map(([name]) => name).join(' and '),
      score: hit[0][0] === parts[0][0] ? (words.every(w => parts[0][1].includes(w)) ? 2 : 1) : 0 });
  };
  for (const m of d.missions) {
    const href = '#/command/missions?mission=' + encodeURIComponent(m.id);
    add({ id: m.id, type: 'Mission', title: m.title, detail: `${m.status}. ${m.objective || m.description}`, at: m.updatedAt, href }, [['title', m.title], ['goal', [m.objective, m.description, m.criteria].join(' ')]]);
    for (const t of m.tasks) add({ id: m.id + t.id, type: 'Task', title: t.title, detail: `${t.state} in ${m.title}${t.due ? ', due ' + t.due : ''}`, at: t.completedAt || m.updatedAt, href },
      [['title', t.title], ['details', [t.description, t.evidence, t.reason].join(' ')]]);
    for (const c of m.decisions) add({ id: c.id, type: 'Decision', title: c.text, detail: `${m.decisions.some(x => x.supersedes === c.id) ? 'Replaced later. ' : ''}${c.reason || 'No reason recorded'} (${m.title})`, at: c.at, href },
      [['decision', c.text], ['reason', c.reason], ['mission', m.title]]);
  }
  for (const m of d.meetings ?? []) add({ id: m.id, type: 'Meeting', title: m.title, detail: `${m.date}. ${m.summary || m.notes || 'No notes'}`, at: m.date + 'T12:00:00', href: '#/briefing/meetings?meeting=' + m.id },
    [['title', m.title], ['notes', [m.summary, m.notes, m.agenda].join(' ')]]);
  for (const m of d.memories) add({ id: m.id, type: 'Memory', title: m.topic, detail: m.text, at: String(m.updated), href: '#/settings/memory' }, [['topic', m.topic], ['text', m.text]]);
  d.activity.forEach((r, i) => { const type = WORK[r.kind]; if (type) add({ id: `${r.jobId ?? r.at}-${i}`, type, title: r.title, detail: [r.source, r.outcome, r.feedback].filter(Boolean).join(', '), at: r.at, href: r.href }, [['title', r.title], ['source', r.source], ['review', r.feedback ?? '']]); });
  return out.sort((a, b) => b.score - a.score || b.at.localeCompare(a.at)).slice(0, limit).map(({ score, ...found }) => found);
}
