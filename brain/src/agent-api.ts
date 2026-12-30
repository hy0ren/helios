import { WALLED } from './agents.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import type { Vault } from './vault.ts';
import type { EventLog, Action } from './log.ts';
import type { Approval, createPolicy } from './policy.ts';
import type { Approvals } from './approvals.ts';
import type { AgentDef, AgentTool } from './agents.ts';
import { validEvent } from './calendar.ts';
import { MailError, outgoing } from './connectors/gmail.ts';
import type { HarnessContext } from './harness/session.ts';
import type { Comms } from './comms.ts';
import type { NoteSearch } from './note-search.ts';

export interface JobContext { jobId: string; agent: AgentDef; target: AgentTool; watch?: boolean }   // watch: a standing watch's check, which may only look
type Result = Record<string, unknown>;

// Hermes runs on a local model but is sandboxed like a cloud agent (§7e): no local-only folders, ever.
const CLOUD = new Set(['claude', 'codex', ...WALLED]);
const ACTION_OF: Record<string, Action> = { vault_read: 'read', vault_search: 'read', vault_write: 'local.write', draft_email: 'draft', send_email: 'send', propose_event: 'calendar.write' };
// §7d: outside its realm an agent stops and asks.
const OUTSIDE = 'reading another agent\'s workspace or local-only vault folders needs you';
// Files that would change how the next run behaves (its permissions, hooks, MCP servers, instructions) always ask.
const CONFIG = /(^|\/)(\.claude(\/|$)|\.mcp\.json$|CLAUDE\.md$|AGENTS\.md$|\.git\/hooks(\/|$)|\.codex(\/|$)|\.cursor(\/|$)|opencode\.json$)/i;
const safePath = (p: unknown): p is string => typeof p === 'string' && p.length <= 500 && /\.md$/i.test(p) && !p.startsWith('/') && !p.split(/[\\/]/).some(s => s === '..' || s === '');

function realPath(p: string): string {
  const tail: string[] = [];
  let cur = resolvePath(p);
  for (let depth = 0; depth < 32;) {
    try { return tail.length ? join(realpathSync(cur), ...tail.reverse()) : realpathSync(cur); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return resolvePath(p);
      try { if (lstatSync(cur).isSymbolicLink()) { cur = resolvePath(dirname(cur), readlinkSync(cur)); depth++; continue; } } catch {}
      const parent = dirname(cur);
      if (parent === cur) return resolvePath(p);
      tail.push(cur.slice(parent.length).replace(/^\/+/, ''));
      cur = parent;
    }
  }
  return resolvePath(p);
}

export function createAgentApi(d: { vault: Vault; log: EventLog; policy: ReturnType<typeof createPolicy>; approvals: Approvals; sendDraft?: (draftId: string, version: string) => Promise<void>;
  delegate?: (c: JobContext, a: unknown) => Promise<Result>; comms?: Pick<Comms, 'agentPost' | 'agentRead' | 'spawn' | 'crew'> & Partial<Pick<Comms, 'agent'>>; notes?: NoteSearch }) {
  // The agent stops and asks (spec §7d), and waits: a CLI turn can't come back later for an answer.
  async function ask(c: JobContext, action: Action, detail: string, why: string, rememberable = false): Promise<Approval | Result> {
    const r = await d.approvals.request({ agent: c.agent.id, action, detail, why, jobId: c.jobId, rememberable });
    return typeof r === 'object' ? r.approval : { status: r === 'expired' ? 'expired' : 'denied', reason: r === 'expired' ? 'Daniel did not answer in time.' : 'Daniel said no.' };
  }
  const isApproval = (x: Approval | Result): x is Approval => (x as Approval).by === 'passkey';

  // Policy decides; "ask" waits for Daniel. One approval covers both a realm check and the policy (same agent, action, detail).
  async function act<T>(c: JobContext, action: Action, detail: string, why: string, run: () => Promise<T>, approval?: Approval): Promise<Result> {
    if (!approval && d.policy.decision(c.agent, action) === 'ask') {
      const got = await ask(c, action, detail, why, true);
      if (!isApproval(got)) return got;
      approval = got;
    }
    const r = await d.policy.execute(c.agent.id, action, { approval, detail }, run);
    if (r.ok) return { status: 'ok', ...(r.value as Result ?? {}) };
    return { status: 'denied', reason: r.reason };
  }

  const inRealm = (c: JobContext, path: string) => c.agent.realm.folders.some(f => path.toLowerCase().startsWith(f.toLowerCase().replace(/\/$/, '') + '/'));
  const inWorkspace = (c: JobContext, p: string) => {
    const ws = realPath(c.agent.realm.workspace).replace(/\/$/, ''), abs = realPath(resolvePath(ws, p));
    const cmp = (s: string) => process.platform === 'darwin' ? s.toLowerCase() : s;
    return cmp(abs) === cmp(ws) || cmp(abs).startsWith(cmp(ws) + '/');
  };

  // A cloud agent is refused even on its local fallback: its workspace and next run are Claude's or Codex's.
  const isCloud = (c: JobContext) => CLOUD.has(c.target) || CLOUD.has(c.agent.tool);

  const tools: Record<string, (c: JobContext, a: any) => Promise<Result>> = {
    // Claude Code's --permission-prompt-tool: anything touching a path outside the workspace, or unsandboxed Bash, waits for Daniel.
    async approve(c, a) {
      const name = String(a?.tool_name ?? ''), input = a?.input && typeof a.input === 'object' ? a.input : {};
      const path = [input.file_path, input.notebook_path, input.path].find(v => typeof v === 'string') as string | undefined;
      const resolved = path !== undefined ? realPath(resolvePath(c.agent.realm.workspace, path)) : undefined;
      const risky = name === 'Bash' || (path !== undefined && (!inWorkspace(c, path) || CONFIG.test(path) || CONFIG.test(resolved!)));
      if (!risky) return { behavior: 'allow', updatedInput: input };
      const detail = `${name} ${path ?? String(input.command ?? '')}`.trim().slice(0, 500);
      const r = await ask(c, 'local.write', detail, `${c.agent.n} wants to use ${name} ${path && inWorkspace(c, path) ? 'on its own configuration' : 'outside its workspace'}`);
      return isApproval(r) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: String(r.reason) };
    },
    async vault_read(c, a) {
      if (!safePath(a?.path)) return { status: 'error', reason: 'Give a vault-relative path to a note, like Projects/VYCE.md' };
      // Local-only data stays on the Studio: a Claude or Codex run is refused before any approval could send it out,
      // and again once the note is read, since it can turn private while Daniel is deciding.
      const refuse = async (): Promise<Result | undefined> => {
        if (!isCloud(c) || await d.vault.sensitivityFor(a.path) === 'cloud') return;
        // Logged by folder only: a note's name can be a person's.
        await d.log.append({ type: 'action', agent: c.agent.id, action: 'read', outcome: 'fail', tone: 'warn', title: `${c.agent.id} read: deny → denied (local-only)`, detail: `${a.path.split('/')[0]}/…` });
        return { status: 'denied', reason: `Local-only notes are never sent to ${WALLED.has(c.agent.tool) ? c.agent.tool === 'hermes' ? 'Hermes' : 'third-party agents' : 'Claude or Codex'}.` };
      };
      let refused = await refuse(), approval: Approval | undefined;
      if (refused) return refused;
      if (!inRealm(c, a.path)) { const r = await ask(c, 'read', a.path, `${c.agent.n} wants to read ${a.path}, outside its realm (${OUTSIDE})`); if (!isApproval(r)) return r; approval = r; }
      try {
        return await act(c, 'read', a.path, `${c.agent.n} wants to read ${a.path}`, async () => {
          const n = await d.vault.read(a.path);
          if (refused = await refuse()) throw new Error('Local-only');   // thrown so the log never says it was read
          return { title: n.fm.title ?? n.path, body: n.body };
        }, approval);
      } catch (e) { if (refused) return refused; throw e; }
    },
    // Only what vault_read would hand over without asking. The query can be private, so it is never logged.
    async vault_search(c, a) {
      if (!d.notes) return { status: 'error', reason: 'Search is off' };
      if (typeof a?.q !== 'string' || a.q.length > 2000) return { status: 'error', reason: 'Give a query of up to 2,000 characters' };
      const notes = d.notes;
      return act(c, 'read', 'search in its folders', `${c.agent.n} wants to search its folders`, async () => {
        const { passages } = await notes(a.q, { local: !isCloud(c), folders: c.agent.realm.folders, limit: 8, chars: 300 });
        // note-search reads each note fresh, so a gone or unreadable one never comes back; these two are vault_read's own path rules.
        return { notes: passages.filter(p => safePath(p.ref) && inRealm(c, p.ref)).map(p => ({ path: p.ref, title: p.t, snippet: p.s })) };
      });
    },
    async vault_write(c, a) {
      if (!safePath(a?.path) || typeof a?.body !== 'string' || a.body.length > 200_000) return { status: 'error', reason: 'Give a vault-relative note path and a body' };
      // §7e: Hermes never touches local-only folders, reading or writing, whatever its realm or limits say.
      if (WALLED.has(c.agent.tool) && await d.vault.sensitivityFor(a.path) !== 'cloud') {
        await d.log.append({ type: 'action', agent: c.agent.id, action: 'local.write', outcome: 'fail', tone: 'warn', title: `${c.agent.id} local.write: deny → denied (local-only)`, detail: `${a.path.split('/')[0]}/…` });
        return { status: 'denied', reason: `${c.agent.tool === 'hermes' ? 'Hermes' : 'Third-party agents'} never write local-only notes.` };
      }
      let approval: Approval | undefined;
      if (!inRealm(c, a.path)) { const r = await ask(c, 'local.write', a.path, `${c.agent.n} wants to write ${a.path}, outside its realm`); if (!isApproval(r)) return r; approval = r; }
      return act(c, 'local.write', a.path, `${c.agent.n} wants to write ${a.path}`, async () => {
        const prev = await d.vault.read(a.path).catch(() => undefined);
        const fm = prev?.fm ?? { id: `note-${randomUUID()}`, type: 'note', sensitivity: await d.vault.sensitivityFor(a.path), source: { kind: 'service', ref: `agent:${c.agent.id}` } };
        await d.vault.write(a.path, fm as never, a.body);
        return { path: a.path };
      }, approval);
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
      // A hard refusal (Recruiter) answers with the policy's own reason, before the draft is read.
      if (d.policy.decision(c.agent, 'send') === 'deny') return act(c, 'send', a.draftId, '', async () => ({}));
      if (!d.sendDraft) return { status: 'error', reason: 'Gmail isn\'t connected, so new email can\'t go out yet' };
      const sendDraft = d.sendDraft;
      let draft: ReturnType<typeof outgoing>;
      try { draft = outgoing(await d.vault.read(`Mail/Drafts/${a.draftId}.md`)); }
      catch { return { status: 'error', reason: 'That draft is missing, already sent, or not one address with a subject and a body' }; }
      const detail = `Email to ${draft.to}: ${draft.subject}`.slice(0, 500);
      const more = draft.body.length > 1000 ? ` … and ${draft.body.length - 1000} more characters, in Mail/Drafts/${a.draftId}.md` : '';
      // §4: every outward action is a "Needs you" item, so a send asks each time, even with a saved limit.
      const got = await ask(c, 'send', detail, `${c.agent.n} wants to email ${draft.to}. Subject: ${draft.subject}. Message: ${draft.body.slice(0, 1000)}${more}`);
      if (!isApproval(got)) return got;
      return act(c, 'send', detail, '', async () => { await sendDraft(a.draftId, draft.version); return { sent: a.draftId }; }, got)
        .catch(e => ({ status: 'error', reason: e instanceof MailError ? e.message : 'Sending failed' }));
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
    // Comms (spec 2026-11-22): every agent may talk there; comms.ts holds the hop, subagent and local-only rules.
    async comms_post(c, a) { return d.comms ? d.comms.agentPost(c, a) : { status: 'error', reason: 'Comms is off' }; },
    async comms_read(c, a) { return d.comms ? d.comms.agentRead(c, a) : { status: 'error', reason: 'Comms is off' }; },
    async comms_crew(c, a) { return d.comms ? d.comms.crew(c, a) : { status: 'error', reason: 'Comms is off' }; },
    async comms_spawn(c, a) { return d.comms ? d.comms.spawn(c, a) : { status: 'error', reason: 'Comms is off' }; },
  };

  // A standing watch reads pages anyone may have written, with nobody there to ask. So it gets the web or its notes, never both, and
  // everything else is refused, not asked: a cloud agent has web search, a local one has the notes in its own folders.
  function watchRefuses(tool: string, a: any, c: JobContext): Result | undefined {
    if (tool === 'approve') return ['WebSearch', 'WebFetch'].includes(a?.tool_name) && !c.target.startsWith('local-') ? undefined : { behavior: 'deny', message: 'A watch can only look.' };
    const reads = (tool === 'vault_read' && safePath(a?.path) && inRealm(c, a.path)) || tool === 'vault_search';
    if (reads && c.target.startsWith('local-') && !isCloud(c) && d.policy.decision(c.agent, 'read') === 'allow') return;
    return { status: 'denied', reason: 'A watch can only look, inside its own folders.' };
  }

  async function handle(tool: string, input: unknown, c: JobContext): Promise<Result | null> {
    const fn = tools[tool];
    if (!fn) return null;
    if (c.watch) {
      const refused = watchRefuses(tool, input as any, c);
      if (refused) return refused;
    }
    // A protected ceiling (money, Recruiter sending) answers with its own reason and is logged by the policy.
    const action = ACTION_OF[tool];
    const isSub = !!d.comms?.agent?.(c.agent.id);
    // comms_crew checks the caller's rank itself: an agent on a crew may start helpers.
    if (tool.startsWith('comms_') && tool !== 'comms_crew' && isSub)
      return { status: 'denied', reason: `${tool} isn't one of ${c.agent.n}'s tools` };
    if (tool !== 'approve' && !tool.startsWith('comms_') && !c.agent.realm.tools.includes(tool === 'vault_search' ? 'vault_read' : tool) && !(action && d.policy.decision(c.agent, action) === 'deny'))
      return { status: 'denied', reason: `${tool} isn't one of ${c.agent.n}'s tools` };
    return fn(c, input);
  }
  return { handle };
}

// A Hermes turn in a project window (dispatcher spec, Nov 17): its token, made for that turn and dead when it ends, runs
// these six tools as that window, through the same harness rules as Helios's own windows. Nothing else: server.ts
// refuses it on every other agent route. It reaches Hermes only in the turn's environment (backends/external.ts).
const WINDOW_TOOLS = ['list_sessions', 'ask_session', 'open_session', 'wait_session', 'read_session', 'stop_session'];
export function createWindowTokens() {
  const live = new Map<string, HarnessContext>();
  return {
    issue(ctx: HarnessContext) { const token = `win-${randomBytes(32).toString('hex')}`; live.set(token, ctx); return { token, revoke: () => { live.delete(token); } }; },
    byToken(token: string) { const ctx = live.get(token); return ctx && !ctx.signal.aborted ? ctx : undefined; },
    async handle(ctx: HarnessContext, tool: string, input: unknown): Promise<Result | null> {
      if (!WINDOW_TOOLS.includes(tool)) return null;
      const r = await ctx.runTool(tool, input).catch((e: Error) => ({ ok: false, output: e.message })) as { ok: boolean; output: string };
      return r.ok ? { status: 'ok', output: r.output } : { status: 'error', reason: r.output };
    },
  };
}
export type WindowTokens = ReturnType<typeof createWindowTokens>;
