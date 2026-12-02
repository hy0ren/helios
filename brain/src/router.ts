import { FOLDERS } from './vault.ts';
import type { Note, Sensitivity } from './vault.ts';

export type Target = 'claude' | 'codex' | 'gemini' | 'local-general' | 'local-coder' | 'free';
export interface Caps { capped(target: 'claude' | 'codex'): boolean }
export interface RouteRequest {
  kind: 'chat' | 'code' | 'summarize';
  choice: 'Auto' | 'Claude' | 'Codex' | 'Antigravity' | 'Local general' | 'Local coder' | 'Free';
  sensitivity: Sensitivity;
  internet: boolean;
  caps: Caps;
  localReady?: boolean;
}
export type RouteResult = { target: Target; reason: string; summarizeFirst: boolean } | { wait: true; reason: string };

export function route(r: RouteRequest): RouteResult {
  const local = r.kind === 'code' ? 'local-coder' : 'local-general';
  const chosenLocal = r.choice === 'Local general' ? 'local-general' : r.choice === 'Local coder' ? 'local-coder' : undefined;
  const result = (target: Target, reason: string, summarizeFirst = false): RouteResult => ({ target, reason, summarizeFirst });
  if (r.kind === 'summarize') return result('local-general', 'Summarization stays on the Studio');
  if (r.sensitivity === 'local') return result(chosenLocal ?? local, 'Private context stays on the Studio');
  if (chosenLocal) return result(chosenLocal, 'Local model selected');
  if (!r.internet) return result(local, 'Offline: stays on the Studio');
  if (r.choice === 'Free') return result('free', 'Free selected', r.sensitivity === 'summary');
  if (r.choice === 'Antigravity') return result('gemini', 'Antigravity selected', r.sensitivity === 'summary');
  const target = r.choice === 'Claude' ? 'claude' : r.choice === 'Codex' ? 'codex' : r.kind === 'code' ? 'codex' : 'claude';
  if (r.caps.capped(target)) {
    if (r.choice !== 'Auto') return { wait: true, reason: 'Waiting on limit' };
    const free = r.localReady === false;
    return result(free ? 'free' : local, `${target === 'claude' ? 'Claude' : 'Codex'} is at its limit`, free && r.sensitivity === 'summary');
  }
  return result(target, r.choice === 'Auto' ? `Auto selected ${target === 'claude' ? 'Claude' : 'Codex'}` : `${r.choice} selected`, r.sensitivity === 'summary');
}

const folderLevels: Record<string, Sensitivity> = { ...FOLDERS };
for (const name of ['People', 'Social', 'Romantic', 'Financial', 'Wellness']) {
  folderLevels[name] = 'local';
  folderLevels[`Pillars/${name}`] = 'local';
}
const folders = Object.entries(folderLevels).map(([path, level]) => [path.toLowerCase(), level] as const);
const rank: Record<Sensitivity, number> = { cloud: 0, summary: 1, local: 2 };
function strictest(a: Sensitivity, b: Sensitivity): Sensitivity { return rank[a] >= rank[b] ? a : b; }

export function sensitivityOf(contextNotes: Note[], forceLocal: boolean): Sensitivity {
  if (forceLocal) return 'local';
  let level: Sensitivity = 'cloud';
  for (const note of contextNotes) {
    const own = note.fm.sensitivity;
    level = strictest(level, own === 'cloud' || own === 'summary' || own === 'local' ? own : 'local');
    const path = note.path.toLowerCase();
    for (const [folder, sensitivity] of folders) {
      if (path.startsWith(`${folder}/`)) level = strictest(level, sensitivity);
    }
  }
  return level;
}
