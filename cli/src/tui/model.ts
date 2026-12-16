// Folds the brain's ordered session events into what the transcript shows.
export interface WireEvent { seq: number; turnId: string; t: string; [k: string]: any }
export type Item = { turnId: string } & (
  | { kind: 'you'; text: string }
  | { kind: 'helios'; text: string }
  | { kind: 'tool'; id: string; name: string; input: any; ok?: boolean; summary?: string; diff?: string; started: number; ended?: number; sub?: string }
  | { kind: 'note'; text: string; tone: 'error' | 'info' });
export interface Permission { id: string; name: string; input: any; reason: string }
export interface View { items: Item[]; seq: number; state: string; permission: Permission | null; backend: string; backendSeq: number; reason: string; outcome?: string; context: number | null }
export const emptyView = (): View => ({ items: [], seq: 0, state: 'idle', permission: null, backend: '', backendSeq: 0, reason: '', context: null });

export function apply(view: View, e: WireEvent, now = Date.now()): View {
  if (e.t === 'context') return { ...view, context: e.percent };
  if (e.seq <= view.seq) return view;
  const v: View = { ...view, seq: e.seq, items: [...view.items] };
  const last = v.items.at(-1);
  // A subagent's own conversation (sub-tagged text and messages) belongs to its window in the app, not this transcript.
  if ((e.t === 'text' || e.t === 'user') && e.sub !== undefined) return v;
  switch (e.t) {
    case 'user': v.items.push({ kind: 'you', text: e.v, turnId:e.turnId }); v.outcome = undefined; break;
    case 'queue_state':
      if (e.paused) v.items.push({ kind: 'note', text: 'Queued messages paused. Use /resume queue to continue.', tone: 'info', turnId: e.turnId });
      break;
    case 'steer':
      if(e.queuedTurnId)v.items=v.items.filter(item=>item.kind!=='you'||item.turnId!==e.queuedTurnId);
      v.items.push({ kind:'you',text:e.v,turnId:e.turnId });
      break;
    case 'rewind': {
      const removed = new Set(e.removed);
      v.items = v.items.filter(item => !removed.has(item.turnId));
      v.outcome = undefined;
      v.permission = null;
      v.state = 'idle';
      break;
    }
    // Tied to the last turn it covers, so rewinding past that turn takes the note away too.
    case 'compacted':
      if (v.context !== null) v.context = Math.round(v.context * e.after / e.before);   // until the next reading
      v.items.push({ kind: 'note', text: `Earlier messages summarized, ${tokens(e.before)} to ${tokens(e.after)} tokens`, tone: 'info', turnId: e.through });
      break;
    case 'text': if (last?.kind === 'helios' && last.turnId === e.turnId) v.items[v.items.length - 1] = { ...last, text: last.text + e.v }; else v.items.push({ kind: 'helios', text: e.v, turnId:e.turnId }); break;
    // sub: the role of the subagent that ran this step; it renders under that subagent's task line.
    case 'tool_call': v.items.push({ kind: 'tool', id: e.id, turnId: e.turnId, name: e.name, input: e.input, started: now, ...(typeof e.sub === 'string' ? { sub: e.sub } : {}) }); break;
    case 'tool_result': {
      const index = v.items.findLastIndex(i => i.kind === 'tool' && i.turnId === e.turnId && i.id === e.id && i.ended === undefined);
      const item = v.items[index];
      if (item?.kind === 'tool') v.items[index] = { ...item, ok: e.ok, summary: e.summary, diff: e.diff, ended: now };
      break;
    }
    case 'permission': v.permission = { id: e.id, name: e.name, input: e.input, reason: e.reason }; break;
    case 'permission_resolved': if (v.permission?.id === e.id) v.permission = null; break;
    case 'status': v.state = e.state; if (e.state === 'idle') v.permission = null; break;
    case 'backend': v.backend = e.target; v.backendSeq = e.seq; v.reason = e.reason; break;
    // An outward action (send, publish, install) waits for Daniel in the app or on the phone; the terminal can't approve it.
    case 'approval': v.items.push({ kind: 'note', text: `Waiting for your approval in Helios: ${e.action} (${String(e.detail).slice(0, 120)})`, tone: 'info', turnId:e.turnId }); break;
    case 'error': v.items.push({ kind: 'note', text: e.message, tone: 'error', turnId:e.turnId }); break;
    case 'done': v.outcome = e.outcome; break;
  }
  return v;
}

export const tokens = (n: number) => n < 1000 ? String(n) : n < 999_500 ? `${Number((n / 1000).toFixed(1))}K` : `${Number((n / 1e6).toFixed(1))}M`;
// One-line tool labels: verb plus target, like the spec's transcript.
export function toolLine(name: string, input: any): [string, string] {
  const s = (x: unknown) => typeof x === 'string' ? x : '';
  switch (name) {
    case 'read_file': return ['read', s(input?.path)];
    case 'write_file': return ['write', s(input?.path)];
    case 'edit_file': return ['edit', s(input?.path)];
    case 'glob': return ['find', s(input?.pattern)];
    case 'grep': return ['search', `"${s(input?.pattern)}"${input?.path ? ` in ${s(input.path)}` : ''}`];
    case 'bash': return ['run', s(input?.command)];
    case 'task': return ['task', s(input?.role)];
    case 'knowledge_search': return ['library', s(input?.q)];
    case 'vault_search': return ['vault', s(input?.q)];
    default: return [name, JSON.stringify(input ?? {}).slice(0, 60)];
  }
}
export function diffCounts(diff = ''): string {
  let add = 0, del = 0;
  for (const line of diff.split('\n')) { if (/^\+(?!\+\+)/.test(line)) add++; else if (/^-(?!--)/.test(line)) del++; }
  return add || del ? `+${add} −${del}` : '';
}
export const elapsed = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
