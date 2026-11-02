import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import type { Vault } from './vault.ts';
import type { EventLog, Action } from './log.ts';
import type { Approval, createPolicy } from './policy.ts';
import type { Approvals } from './approvals.ts';
import type { AgentDef, AgentTool } from './agents.ts';
import { validEvent } from './calendar.ts';

export interface JobContext { jobId: string; agent: AgentDef; target: AgentTool }
export const AGENT_TOOLS = ['approve', 'vault_read', 'vault_write', 'propose_event', 'draft_email', 'send_email', 'notify', 'ask_daniel', 'delegate'] as const;
type Result = Record<string, unknown>;

// Hermes runs on a local model but is sandboxed like a cloud agent (§7e): no local-only folders, ever.
const CLOUD = new Set(['claude', 'codex', 'hermes']);
const ACTION_OF: Record<string, Action> = { vault_read: 'read', vault_write: 'local.write', draft_email: 'draft', send_email: 'send', propose_event: 'calendar.write' };
// §7d: outside its realm an agent stops and asks.
const OUTSIDE = 'reading another agent\'s workspace or local-only vault folders needs you';
// Files that would change how the next run behaves (its permissions, hooks, MCP servers, instructions) always ask.
const CONFIG = /(^|\/)(\.claude(\/|$)|\.mcp\.json$|CLAUDE\.md$|AGENTS\.md$|\.git\/hooks(\/|$)|\.codex(\/|$)|opencode\.json$)/;
const safePath = (p: unknown): p is string => typeof p === 'string' && p.length <= 500 && /\.md$/i.test(p) && !p.startsWith('/') && !p.split(/[\\/]/).some(s => s === '..' || s === '');

export function createAgentApi(d: { vault: Vault; log: EventLog; policy: ReturnType<typeof createPolicy>; approvals: Approvals; sendDraft?: (draft: Result) => Promise<void>;
  delegate?: (c: JobContext, a: unknown) => Promise<Result> }) {
  // The agent stops and asks (spec §7d), and waits: a CLI turn can't come back later for an answer.
  async function ask(c: JobContext, action: Action, detail: string, why: string): Promise<Approval | Result> {
    const r = await d.approvals.request({ agent: c.agent.id, action, detail, why, jobId: c.jobId });
    return typeof r === 'object' ? r.approval : { status: r === 'expired' ? 'expired' : 'denied', reason: r === 'expired' ? 'Daniel did not answer in time.' : 'Daniel said no.' };
  }
  const isApproval = (x: Approval | Result): x is Approval => (x as Approval).by === 'passkey';

  // Policy decides; "ask" waits for Daniel. One approval covers both a realm check and the policy (same agent, action, detail).
  async function act<T>(c: JobContext, action: Action, detail: string, why: string, run: () => Promise<T>, approval?: Approval): Promise<Result> {
    if (!approval && d.policy.decision(c.agent, action) === 'ask') {
      const got = await ask(c, action, detail, why);
      if (!isApproval(got)) return got;
      approval = got;
    }
    const r = await d.policy.execute(c.agent.id, action, { approval, detail }, run);
    if (r.ok) return { status: 'ok', ...(r.value as Result ?? {}) };
    return { status: 'denied', reason: r.reason };
  }

  const inRealm = (c: JobContext, path: string) => c.agent.realm.folders.some(f => path.toLowerCase().startsWith(f.toLowerCase().replace(/\/$/, '') + '/'));
  const inWorkspace = (c: JobContext, p: string) => { const ws = c.agent.realm.workspace.replace(/\/$/, ''), abs = resolvePath(ws, p); return abs === ws || abs.startsWith(ws + '/'); };

  const tools: Record<string, (c: JobContext, a: any) => Promise<Result>> = {
    // Claude Code's --permission-prompt-tool: anything touching a path outside the workspace, or unsandboxed Bash, waits for Daniel.
    async approve(c, a) {
      const name = String(a?.tool_name ?? ''), input = a?.input && typeof a.input === 'object' ? a.input : {};
      const path = [input.file_path, input.notebook_path, input.path].find(v => typeof v === 'string') as string | undefined;
      const risky = name === 'Bash' || (path !== undefined && (!inWorkspace(c, path) || CONFIG.test(path)));
      if (!risky) return { behavior: 'allow', updatedInput: input };
      const detail = `${name} ${path ?? String(input.command ?? '')}`.trim().slice(0, 500);
      const r = await ask(c, 'local.write', detail, `${c.agent.n} wants to use ${name} ${path && inWorkspace(c, path) ? 'on its own configuration' : 'outside its workspace'}`);
      return isApproval(r) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: String(r.reason) };
    },
    async vault_read(c, a) {
      if (!safePath(a?.path)) return { status: 'error', reason: 'Give a vault-relative path to a note, like Projects/VYCE.md' };
      // Local-only data stays on the Studio: a Claude or Codex run is refused before any approval could send it out.
      // A cloud agent is refused even on its local fallback: its workspace and next run are Claude's or Codex's.
      if ((CLOUD.has(c.target) || CLOUD.has(c.agent.tool)) && await d.vault.sensitivityFor(a.path) !== 'cloud') {
        // Logged by folder only: a note's name can be a person's.
        await d.log.append({ type: 'action', agent: c.agent.id, action: 'read', outcome: 'fail', tone: 'warn', title: `${c.agent.id} read: deny → denied (local-only)`, detail: `${a.path.split('/')[0]}/…` });
        return { status: 'denied', reason: `Local-only notes are never sent to ${c.agent.tool === 'hermes' ? 'Hermes' : 'Claude or Codex'}.` };
      }
      let approval: Approval | undefined;
      if (!inRealm(c, a.path)) { const r = await ask(c, 'read', a.path, `${c.agent.n} wants to read ${a.path}, outside its realm (${OUTSIDE})`); if (!isApproval(r)) return r; approval = r; }
      return act(c, 'read', a.path, `${c.agent.n} wants to read ${a.path}`, async () => { const n = await d.vault.read(a.path); return { title: n.fm.title ?? n.path, body: n.body }; }, approval);
    },
    async vault_write(c, a) {
      if (!safePath(a?.path) || typeof a?.body !== 'string' || a.body.length > 200_000) return { status: 'error', reason: 'Give a vault-relative note path and a body' };
      // §7e: Hermes never touches local-only folders, reading or writing, whatever its realm or limits say.
      if (c.agent.tool === 'hermes' && await d.vault.sensitivityFor(a.path) !== 'cloud') {
        await d.log.append({ type: 'action', agent: c.agent.id, action: 'local.write', outcome: 'fail', tone: 'warn', title: `${c.agent.id} local.write: deny → denied (local-only)`, detail: `${a.path.split('/')[0]}/…` });
        return { status: 'denied', reason: 'Hermes never writes local-only notes.' };
      }
      let approval: Approval | undefined;
      if (!inRealm(c, a.path)) { const r = await ask(c, 'local.write', a.path, `${c.agent.n} wants to write ${a.path}, outside its realm`); if (!isApproval(r)) return r; approval = r; }
      return act(c, 'local.write', a.path, `${c.agent.n} wants to write ${a.path}`, async () => {
        const prev = await d.vault.read(a.path).catch(() => undefined);
        const fm = prev?.fm ?? { id: `note-${randomUUID()}`, type: 'note', sensitivity: await d.vault.sensitivityFor(a.path), source: { kind: 'service', ref: `agent:${c.agent.id}` } };
        await d.vault.write(a.path, fm as never, a.body);
        return { path: a.path };
      });
    },
    // A proposal is only a suggestion: it reaches the calendar when Daniel approves it with a passkey (gcal.ts).
    async propose_event(c, a) {
      if (!validEvent(a?.ev) || typeof a?.why !== 'string') return { status: 'error', reason: 'Give an event (date, title, cal, times) and why' };
      const id = `prop-${randomUUID()}`;
      await d.vault.write(`Calendar/Proposals/${id}.md`, { id, type: 'proposal', sensitivity: 'summary', source: { kind: 'service', ref: `agent:${c.agent.id}` }, agent: c.agent.id, why: a.why.slice(0, 2000), ev: a.ev } as never, '');
      await d.log.append({ type: 'notify', tone: 'need', source: 'agent', by: c.agent.n, title: `${c.agent.n} proposed ${a.ev.title}`, detail: a.why.slice(0, 500), link: ['calendar', 'week'] });
      return { status: 'proposed', id };
    },
    async draft_email(c, a) {
      if (![a?.to, a?.subject, a?.body].every(v => typeof v === 'string') || a.body.length > 100_000) return { status: 'error', reason: 'Give to, subject and body' };
      const id = `draft-${randomUUID()}`;
      return act(c, 'draft', `Email to ${a.to}: ${a.subject}`.slice(0, 500), '', async () => {
        await d.vault.write(`Mail/Drafts/${id}.md`, { id, type: 'draft', sensitivity: 'summary', source: { kind: 'service', ref: `agent:${c.agent.id}` }, to: a.to, subject: a.subject } as never, a.body);
        return { draftId: id };
      });
    },
    async send_email(c, a) {
      if (typeof a?.draftId !== 'string' || !/^draft-[0-9a-f-]{36}$|^draft-[\w-]{1,40}$/.test(a.draftId)) return { status: 'error', reason: 'Give the draftId from draft_email' };
      return act(c, 'send', a.draftId, `${c.agent.n} wants to send ${a.draftId}`, async () => {
        const n = await d.vault.read(`Mail/Drafts/${a.draftId}.md`);
        if (!d.sendDraft) throw new Error('Sending new email is not connected yet');
        await d.sendDraft({ ...n.fm, body: n.body });
        return { sent: a.draftId };
      });
    },
    async notify(c, a) {
      if (typeof a?.title !== 'string') return { status: 'error', reason: 'Give a title' };
      await d.log.append({ type: 'notify', tone: 'info', source: 'agent', by: c.agent.n, title: a.title.slice(0, 200), ...(typeof a.detail === 'string' ? { detail: a.detail.slice(0, 2000) } : {}) });
      return { status: 'ok' };
    },
    // A question waits for Daniel's answer: Approve with a note answers it, Deny declines.
    async ask_daniel(c, a) {
      if (typeof a?.question !== 'string') return { status: 'error', reason: 'Give a question' };
      const q = a.question.slice(0, 2000);
      const { result } = await d.approvals.ask({ agent: c.agent.id, action: 'read', detail: q, why: `${c.agent.n} asks: ${q}`, jobId: c.jobId });
      const r = await result;
      return typeof r === 'object' ? { status: 'answered', answer: r.note ?? 'Yes' } : { status: r };
    },
    // A team run's orchestrator hands work to a member, which runs as its own job (CLI Task 12).
    async delegate(c, a) { return d.delegate ? d.delegate(c, a) : { status: 'error', reason: 'delegate works only in a team run' }; },
  };

  async function handle(tool: string, input: unknown, c: JobContext): Promise<Result | null> {
    const fn = tools[tool];
    if (!fn) return null;
    // A protected ceiling (money, Recruiter sending) answers with its own reason and is logged by the policy.
    const action = ACTION_OF[tool];
    if (tool !== 'approve' && !c.agent.realm.tools.includes(tool) && !(action && d.policy.decision(c.agent, action) === 'deny'))
      return { status: 'denied', reason: `${tool} isn't one of ${c.agent.n}'s tools` };
    return fn(c, input);
  }
  return { handle };
}
export type AgentApi = ReturnType<typeof createAgentApi>;
