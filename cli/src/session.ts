import { brain as defaultBrain, type createBrain } from './brain.ts';
import type { WireEvent } from './tui/model.ts';

export type Brain = ReturnType<typeof createBrain>;
export interface SessionSummary { id: string; cwd: string; dirs: string[]; backend: string; mode: string; sensitivity: string; title: string; state: string; pendingPermissionId?: string; updatedAt?: string }
const base = '/api/harness/sessions';

// Thin client for the brain's harness sessions; all authority stays in the brain.
export function sessions(brain: Brain = defaultBrain) {
  return {
    list: (): Promise<SessionSummary[]> => brain.get(base),
    get: (id: string): Promise<SessionSummary> => brain.get(`${base}/${id}`),
    create: (body: { cwd: string; backend: string; mode: string; dirs?: string[]; noninteractive?: boolean }): Promise<{ id: string }> => brain.post(base, body),
    send: (id: string, text: string): Promise<{ turnId: string }> => brain.post(`${base}/${id}/messages`, { text }),
    config: (id: string, patch: { backend?: string; mode?: string; dirs?: string[] }): Promise<SessionSummary> => brain.post(`${base}/${id}/config`, patch),
    interrupt: (id: string) => brain.post(`${base}/${id}/interrupt`, {}),
    permission: (id: string, pid: string, decision: 'allow' | 'always' | 'deny') => brain.post(`${base}/${id}/permissions/${encodeURIComponent(pid)}`, { decision }),
    async *events(id: string, after = 0, signal?: AbortSignal): AsyncIterable<WireEvent> {
      // An event saved while the replay is read can arrive twice (replay, then live); seq makes it once.
      let seen = after;
      for await (const e of brain.stream(`${base}/${id}/events?after=${after}`, { method: 'GET', signal })) {
        const event = e.data as WireEvent;
        if (event.seq <= seen) continue;
        seen = event.seq; yield event;
      }
    },
  };
}
export type Sessions = ReturnType<typeof sessions>;

// Newest session whose folder is this one.
export function latestFor(list: SessionSummary[], cwd: string): SessionSummary | undefined {
  return list.filter(s => s.cwd === cwd).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).at(0);
}
