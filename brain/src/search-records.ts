import type { activityReport } from './activity.ts';
import type { createMemory } from './memory.ts';
import type { Meetings } from './meetings.ts';
import type { Mission } from './missions.ts';
import type { SearchFilter } from './search-notes.ts';
import type { Sensitivity } from './vault.ts';

export interface Found { id: string; type: 'Mission' | 'Task' | 'Decision' | 'Meeting' | 'Memory' | 'Agent work' | 'File' | 'Approval'; title: string; detail: string; why: string; at: string; href: string; level: Sensitivity }
const WORK: Record<string, Found['type']> = { Job: 'Agent work', Team: 'Agent work', Run: 'Agent work', File: 'File', Approval: 'Approval' };

const FILLER = new Set('why did do we have had was were is are the to for on in of with choose chose chosen pick picked decide decided go use used instead'.split(' '));

/** Missions, tasks, decisions, memories and agent work holding every word, best match first, each saying where it matched.
 *  "Why" questions read as plain words, so "why did I choose postgres" finds the decision and its reason. */
export function searchRecords(query: string, d: { missions: Mission[]; memories: Awaited<ReturnType<ReturnType<typeof createMemory>['list']>>; activity: ReturnType<typeof activityReport>['rows'];
  meetings?: Awaited<ReturnType<Meetings['all']>>; logLevel?: Sensitivity }, limit = 40, f: SearchFilter = {}): Found[] {
  const low = query.toLowerCase(), why = /^\s*why\b/.test(low);
  const words = low.match(/[\p{L}\p{N}]+/gu)?.filter(w => w.length > 1 && !(why && FILLER.has(w))) ?? [];
  const about = f.about;
  if (!words.length && !(about && !query.trim())) return [];
  // One word is matched as written ("Will" is a person, "will" isn't), as the Map does.
  const named = about && new RegExp(`(?<![\\p{L}\\p{N}])${about.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, /\s/.test(about.name.trim()) ? 'iu' : 'u');
  const tied = (m: Mission) => !!about && m.links.some(l => about.kind === 'project' && l.type === 'project' ? l.ref === about.id : l.type === 'note' && l.ref === about.path);
  const out: (Found & { score: number })[] = [];
  const add = (found: Omit<Found, 'why'>, fields: [string, string][], linked = false) => {
    if (f.level && found.level !== f.level || f.since !== undefined && !(Date.parse(found.at) >= f.since)) return;
    if (named && !linked && !fields.some(([, value]) => named.test(value))) return;
    const parts = fields.map(([name, value]) => [name, value.toLowerCase()] as const);
    if (!words.every(w => parts.some(([, value]) => value.includes(w)))) return;
    const hit = parts.filter(([, value]) => words.some(w => value.includes(w)));
    out.push({ ...found, detail: found.detail.replace(/\s+/g, ' ').trim().slice(0, 320), why: hit.length ? 'Matched ' + hit.map(([name]) => name).join(' and ') : linked ? 'Linked to ' + about!.name : 'Mentions ' + about!.name,
      score: hit[0]?.[0] === parts[0][0] ? (words.every(w => parts[0][1].includes(w)) ? 2 : 1) : 0 });
  };
  for (const m of d.missions) {
    const linked = tied(m), level = 'local' as const, href = '#/command/missions?mission=' + encodeURIComponent(m.id);
    add({ id: m.id, type: 'Mission', title: m.title, detail: `${m.status}. ${m.objective || m.description}`, at: m.updatedAt, href, level }, [['title', m.title], ['goal', [m.objective, m.description, m.criteria].join(' ')]], linked);
    for (const t of m.tasks) add({ id: m.id + t.id, type: 'Task', title: t.title, detail: `${t.state} in ${m.title}${t.due ? ', due ' + t.due : ''}`, at: t.completedAt || m.updatedAt, href, level },
      [['title', t.title], ['details', [t.description, t.evidence, t.reason].join(' ')]], linked);
    for (const c of m.decisions) add({ id: c.id, type: 'Decision', title: c.text, detail: `${m.decisions.some(x => x.supersedes === c.id) ? 'Replaced later. ' : ''}${c.reason || 'No reason recorded'} (${m.title})`, at: c.at, href, level },
      [['decision', c.text], ['reason', c.reason], ['mission', m.title]], linked);
  }
  for (const m of d.meetings ?? []) add({ id: m.id, type: 'Meeting', title: m.title, detail: `${m.date}. ${m.summary || m.notes || 'No notes'}`, at: m.date + 'T12:00:00', href: '#/briefing/meetings?meeting=' + m.id, level: 'local' },
    [['title', m.title], ['notes', [m.summary, m.notes, m.agenda].join(' ')]]);
  for (const m of d.memories) add({ id: m.id, type: 'Memory', title: m.topic, detail: m.text, at: String(m.updated), href: '#/settings/memory', level: m.sensitivity === 'cloud' ? 'cloud' : 'local' }, [['topic', m.topic], ['text', m.text]]);
  d.activity.forEach((r, i) => { const type = WORK[r.kind]; if (type) add({ id: `${r.jobId ?? r.at}-${i}`, type, title: r.title, detail: [r.source, r.outcome, r.feedback].filter(Boolean).join(', '), at: r.at, href: r.href, level: d.logLevel ?? 'local' }, [['title', r.title], ['source', r.source], ['review', r.feedback ?? '']]); });
  return out.sort((a, b) => b.score - a.score || b.at.localeCompare(a.at)).slice(0, limit).map(({ score, ...found }) => found);
}
