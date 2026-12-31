import { brain as defaultBrain, type createBrain } from './brain.ts';
import type { WireEvent } from './tui/model.ts';
import type { ContextReport } from '../../brain/src/harness/context-usage.ts';

export type Brain = ReturnType<typeof createBrain>;
export interface TeamDetail { name: string; when: string; orchestrator: { model: string }; members: { role: string; model: string; tools: string[]; review: string }[] }
// A team the brain can use, or why it can't (a broken note).
export type TeamSummary = { name: string; when: string; orchestrator: { model: string }; members: { role: string }[] } | { name: string; error: string };
export interface SessionSummary { id: string; cwd: string; dirs: string[]; backend: string; mode: string; effort?: string; team?: string; sensitivity: string; title: string; state: string; pendingPermissionId?: string; queuePaused?: boolean; updatedAt?: string }
export interface ModelChoices { choices: { claude: string; codex: string; antigravity?: string; general: string; coder: string }; claude: string[]; codex: string[]; antigravity?: string[]; local: { id: string; name: string; role: 'general' | 'coder'; loaded: boolean }[] }
type AddModel = { repo: string; file: string; role: string; name: string }
  | { runtime: 'omlx'; baseUrl: string; modelId: string; role: string; name: string; ctx: number };
const base = '/api/harness/sessions';

function sessionId(id: string): string {
  if (!id || id === '.' || id === '..' || /[\/\\?\x00-\x1f\x7f]/.test(id) || id.includes('..')) {
    throw new Error('Invalid session id');
  }
  return encodeURIComponent(id);
}

// Thin client for the brain's harness sessions; all authority stays in the brain.
export function sessions(brain: Brain = defaultBrain) {
  return {
    list: (): Promise<SessionSummary[]> => brain.get(base),
    get: (id: string): Promise<SessionSummary> => brain.get(`${base}/${sessionId(id)}`),
    create: (body: { cwd: string; backend: string; mode: string; dirs?: string[]; team?: string; noninteractive?: boolean }): Promise<{ id: string }> => brain.post(base, body),
    teams: (): Promise<TeamSummary[]> => brain.get('/api/harness/teams'),
    propose: (task: string, cwd: string): Promise<{ team: TeamDetail; why: string[] }> => brain.post('/api/harness/teams/propose', { task, cwd }),
    setTeamModel: (name: string, who: string, model: string): Promise<TeamDetail> => brain.post(`/api/harness/teams/${encodeURIComponent(name)}/model`, { who, model }),
    send: (id: string, text: string): Promise<{ turnId: string }> => brain.post(`${base}/${sessionId(id)}/messages`, { text }),
    config: (id: string, patch: { backend?: string; mode?: string; dirs?: string[]; effort?: string; team?: string }): Promise<SessionSummary> => brain.post(`${base}/${sessionId(id)}/config`, patch),
    // Daniel's saved model per provider, shared with the app's chat.
    choices: (): Promise<ModelChoices> => brain.get('/api/model-choices'),
    choose: (patch: Partial<ModelChoices['choices']>): Promise<ModelChoices> => brain.patch('/api/model-choices', patch),
    addModel: (body: AddModel): Promise<{ id: string; name: string; state: string }> => brain.post('/api/models', body),
    discoverOmlx: (baseUrl: string): Promise<{ models: { id: string; ctx?: number }[] }> => brain.post('/api/models/discover', { baseUrl }),
    resumeQueue: (id: string): Promise<SessionSummary> => brain.post(`${base}/${sessionId(id)}/resume-queue`, {}),
    context: (id: string): Promise<ContextReport> => brain.get(`${base}/${sessionId(id)}/context`),
    // No time limit: a local model can take minutes to write the summary, and Esc stops it.
    compact: (id: string): Promise<{ before: number; after: number }> => brain.post(`${base}/${sessionId(id)}/compact`, {}, 0),
    interrupt: (id: string) => brain.post(`${base}/${sessionId(id)}/interrupt`, {}),
    permission: (id: string, pid: string, decision: 'allow' | 'always' | 'deny') => brain.post(`${base}/${sessionId(id)}/permissions/${encodeURIComponent(pid)}`, { decision }),
    async *events(id: string, after = 0, signal?: AbortSignal, onOpen?: () => void): AsyncIterable<WireEvent> {
      // An event saved while the replay is read can arrive twice (replay, then live); seq makes it once.
      let seen = after;
      for await (const e of brain.stream(`${base}/${sessionId(id)}/events?after=${after}`, { method: 'GET', signal, onOpen })) {
        const event = e.data as WireEvent;
        // A live reading is never saved and repeats the last seq, so it neither counts as seen nor is skipped for it.
        if (event.t === 'context') { yield event; continue; }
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
