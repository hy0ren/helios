import type { EventLog, HeliosEvent, Action } from './log.ts';

export type Verdict = 'allow' | 'ask' | 'deny';
export interface AgentPolicy { id: string; builtin: boolean; limits: Partial<Record<Action, Verdict>> }
export interface Approval { id: string; agent: string; action: Action; detail: string; at: string; by: 'passkey' }
export type ExecResult<T> = { ok: true; value: T } | { ok: false; decision: string; reason: string };

const ACTIONS = new Set<string>(['read', 'draft', 'local.write', 'send', 'calendar.write', 'install', 'purchase', 'money.move', 'delete', 'publish']);
const AUTO = new Set<string>(['read', 'draft', 'local.write']);
const MONEY = new Set<string>(['purchase', 'money.move']);
const BUILTINS = ['scout', 'ledger', 'sketch', 'builder', 'lister', 'recruiter', 'tailor', 'reader', 'scribe', 'herald', 'librarian', 'sync', 'triage'];
const TTL = 10 * 60_000;
const isRecruiter = (id: string) => id === 'recruiter' || id.startsWith('recruiter-sub-');

export function decision(agent: AgentPolicy | undefined, action: Action): Verdict {
  if (!agent || !ACTIONS.has(action)) return 'deny';
  // Protected ceilings first: saved limits and approvals can never relax these.
  if (MONEY.has(action) || (isRecruiter(agent.id) && action === 'send')) return 'deny';
  const limits = agent.limits ?? {};
  const o = Object.hasOwn(limits, action) ? limits[action] : undefined;
  if (action === 'install') return o === 'deny' ? 'deny' : 'ask';
  if (o === 'allow' || o === 'ask' || o === 'deny') return o;
  return agent.builtin === true && AUTO.has(action) ? 'allow' : 'ask';
}

function reason(agentId: string, action: string, verdict: Verdict): string {
  if (!ACTIONS.has(action)) return 'Unknown agent or action.';
  if (MONEY.has(action)) return 'Finances are read-only. No agent can buy, pay, move money or trade.';
  if (isRecruiter(agentId) && action === 'send') return 'Recruiter drafts applications and messages, but never sends them.';
  return verdict === 'deny' ? 'This action is forbidden by the agent’s permissions.' : 'Your explicit approval is required for this action.';
}

export function createPolicy(log: EventLog, opts: { now?: () => number } = {}) {
  const now = opts.now ?? Date.now;
  const builtins = new Map<string, AgentPolicy>(BUILTINS.map((id) => [id, { id, builtin: true, limits: {} }]));
  let lookup: (id: string) => AgentPolicy | undefined = (id) => builtins.get(id);
  const used = new Set<string>();

  const valid = (a: Approval | undefined, agent: string, action: Action, detail: string): a is Approval => {
    if (!a || typeof a.id !== 'string' || a.id === '' || a.by !== 'passkey' || a.agent !== agent || a.action !== action || a.detail !== detail || used.has(a.id)) return false;
    const age = now() - Date.parse(a.at); // NaN fails both comparisons
    return age >= 0 && age <= TTL;
  };

  async function execute<T>(agentId: string, action: Action, o: { approval?: Approval; detail: string }, run: () => Promise<T>): Promise<ExecResult<T>> {
    const agent = lookup(agentId);
    const verdict = decision(agent, action);
    const rec = (result: 'done' | 'fail' | 'denied' | 'needs approval') => log.append({
      type: 'action', agent: agentId, action,
      outcome: result === 'done' ? 'done' : result === 'needs approval' ? 'need' : 'fail',
      tone: result === 'done' ? 'done' : result === 'needs approval' ? 'need' : 'warn',
      title: `${agentId} ${action}: ${verdict} → ${result}`, detail: o.detail,
    });
    let approval: Approval | undefined;
    if (verdict === 'deny') {
      await rec('denied');
      return { ok: false, decision: verdict, reason: agent ? reason(agentId, action, verdict) : 'Unknown agent or action.' };
    }
    if (verdict === 'ask') {
      if (!valid(o.approval, agentId, action, o.detail)) {
        await rec('needs approval');
        return { ok: false, decision: verdict, reason: reason(agentId, action, verdict) };
      }
      approval = o.approval;
      used.add(approval.id); // consume in memory first so concurrent calls can't reuse it
      // Durably consume before running: if this append fails, run never happens.
      await log.append({ type: 'approval', agent: agentId, action, outcome: 'done', title: `approval used: ${agentId} ${action}`, detail: approval.id });
    }
    let value: T;
    try { value = await run(); } catch (err) { await rec('fail'); throw err; }
    await rec('done');
    return { ok: true, value };
  }

  async function replayUsed(days = 2): Promise<void> {
    for (let i = 0; i < days; i++) {
      const n = new Date(now()), d = new Date(n.getFullYear(), n.getMonth(), n.getDate() - i);
      const p = (n: number) => String(n).padStart(2, '0');
      const evs: HeliosEvent[] = await log.day(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
      for (const e of evs) if (e.type === 'approval' && e.detail) used.add(e.detail);
    }
  }

  return { decision, execute, replayUsed, setAgentLookup(fn: (id: string) => AgentPolicy | undefined) { lookup = fn; } };
}
