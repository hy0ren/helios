import { stripVTControlCharacters } from 'node:util';
import type { Mission } from '../../brain/src/missions.ts';
import type { Brain } from './session.ts';

type ReadBrain = Pick<Brain, 'get'>;
type Build = { version: string; number: number | null; latest: number; source?: string; revision?: string | null };
type ReleaseStatus = {
  running?: Build | null; ui?: Build | null; available: Build; pending: string[];
  helpers: { name: string; state: string }[];
};
type Commitment = { title: string; due: string; source: string };
type DailyNote = { title?: string; body: string };

function terminalText(value: string) {
  return stripVTControlCharacters(value).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '').trim();
}
const line = (value: string) => terminalText(value).replace(/\s+/g, ' ');

function missionTitle(mission: Mission) {
  const { status, priority, deadline, summary } = mission;
  return line(mission.title) + ' · ' + line(status) + ' · ' + summary.done + '/' + summary.total + ' complete' +
    (priority === 'high' ? ' · high priority' : '') + (deadline ? ' · due ' + line(deadline) : '');
}

export async function showMissions(api: ReadBrain, id: string | undefined, signal: AbortSignal) {
  const { missions, unreadable } = await api.get('/api/missions', signal) as { missions: Mission[]; unreadable: number };
  const warning = unreadable ? '\nUnreadable mission records: ' + unreadable : '';
  if (!id) return (missions.map(mission => mission.id + '  ' + missionTitle(mission)).join('\n') || 'No missions yet.') + warning;
  const mission = missions.find(m => m.id === id);
  if (!mission) throw Error('Mission not found. Run helios missions for available mission IDs.');
  const rows = [missionTitle(mission)];
  if (mission.objective !== mission.title) rows.push(line(mission.objective));
  if (mission.summary.next) rows.push('Next: ' + line(mission.summary.next));
  if (mission.summary.reason) rows.push(line(mission.summary.reason));
  if (mission.origin) rows.push('Conversation: ' + line(mission.origin.channel) + (mission.origin.thread ? ' / ' + line(mission.origin.thread) : ''));
  const attempts = mission.tasks.reduce((sum, task) => sum + task.assignments.length, 0);
  rows.push('Assignments: ' + attempts + (mission.budget?.maxRuns ? ' / ' + mission.budget.maxRuns : ' (no run limit)'));
  if (mission.budget?.deadlineAt) rows.push('Stop after: ' + line(mission.budget.deadlineAt));
  if (mission.budget?.maxCostUsd !== undefined) rows.push('Cost ceiling: $' + mission.budget.maxCostUsd + ' (provider cannot enforce; assignments blocked)');
  rows.push('', 'Work plan', ...(mission.tasks.length ? mission.tasks.map(task =>
    '  '.repeat(1 + Math.min(4, Math.max(0, task.depth))) + '- ' + line(task.title) + ' · ' + line(task.state) +
    (task.due ? ' · due ' + line(task.due) : '') + task.assignments.map(a => ' · ' + line(a.agent) + ': ' + line(a.state)).join('')) : ['  No work items.']));
  return rows.join('\n') + warning;
}

function buildLabel(build: Build | null | undefined) {
  return build ? 'Helios ' + line(build.version) + ' · ' + (build.number ? 'Release #' + build.number :
    'Development after #' + build.latest) + ' · Build: ' + line(build.source?.slice(0, 12) || 'unknown') +
    ' · Revision: ' + line(build.revision?.slice(0, 12) || 'unknown') : 'Build information unavailable';
}

export async function showUpdates(api: ReadBrain, signal: AbortSignal) {
  const { running, ui, available, pending, helpers } = await api.get('/api/releases', signal) as ReleaseStatus;
  return [
    'Brain: ' + buildLabel(running),
    'Web UI: ' + buildLabel(ui),
    'Available: ' + buildLabel(available),
    'Pending: ' + (pending.map(line).join(', ') || 'none'),
    ...helpers.map(helper => line(helper.name) + ': ' + line(helper.state))
  ].join('\n');
}

export async function showBriefing(api: ReadBrain, signal: AbortSignal) {
  const [notes, commitments] = await Promise.all([
    api.get('/api/notes?folder=Briefings/Daily', signal) as Promise<DailyNote[]>,
    api.get('/api/briefing/commitments', signal) as Promise<{ items: Commitment[]; unavailable: string[] }>
  ]);
  const note = notes[0];
  const rows = note ? [line(note.title || 'Daily briefing'), '', terminalText(note.body)] : ['No saved daily briefing.'];
  rows.push('', 'Open commitments', ...(commitments.items.length ? commitments.items.map(item =>
    '  ' + (item.due ? line(item.due) : 'No due date') + ' · ' + line(item.title) + ' (' + line(item.source) + ')') :
    ['  None shown.']));
  if (commitments.unavailable.length) rows.push('Sources unavailable: ' + commitments.unavailable.map(line).join(', '));
  return rows.join('\n');
}
