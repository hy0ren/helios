import { randomUUID } from 'node:crypto';
import type { EventLog, Action } from './log.ts';
import type { Approval } from './policy.ts';
import type { Agents } from './agents.ts';

// rememberable: a saved limit means exactly what this prompt asks. Only a plain in-realm policy prompt does; realm, tool and question prompts don't.
export interface ApprovalRequest { agent: string; action: Action; detail: string; why: string; jobId?: string; rememberable?: boolean; projectSessionId?: string }
export type ApprovalResult = { approval: Approval; note?: string } | 'denied' | 'expired';
export interface PendingApproval { id: string; agent: string; by: string; action: Action; detail: string; why: string; jobId?: string; at: string; rememberable?: boolean }
interface JobControl { isRunning(id: string): boolean; mark(id: string, state: 'need' | 'run', detail?: string): Promise<void>; fail(id: string, detail: string): Promise<void> }

const WAIT_MS = 12 * 3_600_000;
// Saved limits can never relax these (policy.ts enforces the same ceilings at decision time).
const protectedAction = (action: Action) => ['install', 'purchase', 'money.move', 'send'].includes(action);

export function createApprovals(d: { log: EventLog; agents: Pick<Agents, 'get' | 'patch'>; jobs?: JobControl; now?: () => number }) {
  const now = d.now ?? Date.now;
  const pending = new Map<string, PendingApproval & { settle(r: ApprovalResult): void; timer: ReturnType<typeof setTimeout> }>();
  let chain: Promise<unknown> = Promise.resolve();
  const mutate = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn);
    chain = next.catch(() => {});
    return next;
  };
  const ended = (jobId?: string) => !!(jobId && d.jobs && !d.jobs.isRunning(jobId));

  // Resolves once the request is recorded and pending (its id is then safe to hand to the agent); `result` waits for Daniel.
  const ask = (r: ApprovalRequest): Promise<{ id: string; result: Promise<ApprovalResult> }> => mutate(async () => {
    const id = randomUUID(), by = d.agents.get(r.agent)?.n ?? r.agent;
    if (ended(r.jobId)) return { id, result: Promise.resolve('denied') };
    let settle!: (x: ApprovalResult) => void;
    const result = new Promise<ApprovalResult>(ok => { settle = ok; });
    // Recorded before anyone can act on it; the approval id rides in `approvalId`, never `detail` (policy replays detail as used ids).
    await d.log.append({ type: 'approval', agent: r.agent, action: r.action, outcome: 'need', title: `${by} asks to ${r.action}`, detail: r.detail, jobId: r.jobId, approvalId: id });
    if (!ended(r.jobId)) {
      const project = r.projectSessionId && /^chat-[a-f0-9-]{36}$/.test(r.projectSessionId) ? r.projectSessionId : undefined;
      await d.log.append({ type: 'notify', tone: 'need', source: 'agent', ...(project ? {
        by: 'Helios', title: 'Project turn needs approval', detail: 'Open Helios to review the request.', link: ['chats', project]
      } : {
        by, title: `${by} needs you`, detail: `${r.why} (${r.action}: ${r.detail})`, link: ['command', 'jobs']
      }) });
      if (r.jobId) await d.jobs?.mark(r.jobId, 'need', `${r.action}: ${r.detail}`);
    }
    const timer = setTimeout(() => {
      void mutate(() => expire(id)).catch(() => console.error('helios: could not expire approval', id));
    }, WAIT_MS);
    timer.unref?.();
    pending.set(id, { id, agent: r.agent, by, action: r.action, detail: r.detail, why: r.why, jobId: r.jobId, at: new Date(now()).toISOString(), rememberable: !!r.rememberable && !protectedAction(r.action), settle, timer });
    if (ended(r.jobId)) await close(id, 'fail', 'denied', `${by}'s job ended before a decision`, true);
    return { id, result };
  });
  const request = async (r: ApprovalRequest): Promise<ApprovalResult> => (await ask(r)).result;

  async function close(id: string, outcome: 'done' | 'fail', result: ApprovalResult, title: string, force = false) {
    const p = pending.get(id);
    if (!p) return;
    try {
      await d.log.append({ type: 'approval', agent: p.agent, action: p.action, outcome, title, detail: p.detail, jobId: p.jobId, approvalId: id });
    } catch (error) {
      if (!force) throw error;
      console.error('helios: could not record the end of approval', id);
    }
    pending.delete(id); clearTimeout(p.timer);
    const jobEnded = ended(p.jobId);
    p.settle(jobEnded && typeof result === 'object' ? 'denied' : result);
    return jobEnded;
  }

  async function expire(id: string) {
    const p = pending.get(id);
    if (!p) return;
    await close(id, 'fail', 'expired', `No answer for ${p.by}`, true);
    if (p.jobId) await d.jobs?.fail(p.jobId, 'No answer in 12 hours');
  }

  // Called only after the server verified a passkey step-up (TCP) or the main-process marker, set after its native dialog (socket).
  const decide = (id: string, o: { decision: 'approve' | 'deny'; remember?: boolean; note?: string }): Promise<'ok' | 'unknown' | 'ended'> => mutate(async () => {
    const p = pending.get(id);
    if (!p) return 'unknown';
    if (ended(p.jobId)) { await close(id, 'fail', 'denied', `${p.by}'s job ended before a decision`, true); return 'ended'; }
    if (o.decision === 'deny') {
      await close(id, 'fail', 'denied', `Denied: ${p.by} ${p.action}`);
    } else {
      if (o.remember && p.rememberable) {
        const limits = { ...(d.agents.get(p.agent)?.limits ?? {}), [p.action]: 'allow' };
        await d.agents.patch(p.agent, { limits });
      }
      const approval: Approval = { id, agent: p.agent, action: p.action, detail: p.detail, at: new Date(now()).toISOString(), by: 'passkey' };
      if (await close(id, 'done', { approval, ...(o.note ? { note: o.note } : {}) }, `Approved: ${p.by} ${p.action}`)) return 'ended';
    }
    if (p.jobId) {
      const remaining = [...pending.values()].findLast(a => a.jobId === p.jobId);
      if (remaining) await d.jobs?.mark(p.jobId, 'need', `${remaining.action}: ${remaining.detail}`);
      else await d.jobs?.mark(p.jobId, 'run');
    }
    return 'ok';
  });

  // A job that ends takes its open questions with it.
  const dropJob = (jobId: string) => mutate(async () => {
    for (const p of pending.values()) if (p.jobId === jobId) await close(p.id, 'fail', 'denied', `${p.by}'s job ended before a decision`, true);
  });

  return { ask, request, decide, dropJob, pending: (): PendingApproval[] => [...pending.values()].map(({ settle, timer, ...p }) => p) };
}
export type Approvals = ReturnType<typeof createApprovals>;
