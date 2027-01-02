import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import type { Vault } from './vault.ts';
import type { AgentDef, Agents } from './agents.ts';
import type { JobContext } from './agent-api.ts';
import type { Runner, JobEnd } from './jobs/runner.ts';
import type { EventLog } from './log.ts';
import type { AgentControl } from './agent-control.ts';
import { NEXT, LIMITS, createSlots, crewProblem, crewTasks, startRank, trimAnswer, type CrewTask, type Rank, type Tree } from './crew.ts';
import { createOutsideState, type Outside } from './outside.ts';
import { createQueue } from './queue.ts';
import { writeAtomic } from './write-atomic.ts';

// Comms (spec 2026-11-22-comms-design.md): Slack for Daniel and his agents. Channels and DMs live in the vault under
// System/Comms; a DM or an @mention starts a job for that agent and its answer posts back. Agents post and spawn
// subagents through job tools. Every rule lives here: hops, subagent limits, and which messages a cloud agent may read.
export type Level = 'local' | 'cloud';
export interface Channel { id: string; name: string; topic: string; kind: 'channel' | 'dm'; agent?: string; members?: string[]; created: string; archived?: boolean }
export interface Message { id: string; ts: string; channel: string; from: string; name?: string; text: string; thread?: string; job?: string; sub?: string; hop: number; level: Level; scope?: string; replyTo?: string; deleted?: boolean; edited?: string; pinned?: boolean; reactions?: Record<string, string[]> }
interface Work { job: string; agent: AgentDef; channel: string; thread?: string; hop: number; sub: boolean; subs: number; since: string; parent?: string;
  // A crew job (crew.ts): its rank, the request it belongs to, whether it holds one of the running places, and how many hand-offs it waits on.
  rank?: Rank; tree?: Tree; held?: boolean; waits?: number; stop?: AbortController }

export const MAX_HOPS = 3, MAX_SUBS = 4, CONTEXT = 20;
const DIR = 'System/Comms', CHANNELS = `${DIR}/channels.json`;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/, MSG = /^m-[0-9a-f-]{36}$/, EVERYONE = /(?<![\w@])@(channel|here)(?![\w-])/i;
export const REACTIONS = ['👍', '✅', '👀', '❤️', '🎉', '❓'];
const isLocal = (a: AgentDef) => a.tool === 'local-coder' || a.tool === 'local-general';
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function createComms(d: { vault: Vault; agents: Pick<Agents, 'list' | 'get' | 'load'>; runner: Pick<Runner, 'startDef' | 'waitEnd' | 'cancelJob'>; now?: () => Date;
  outside?: Outside[]; log?: Pick<EventLog, 'append'>; agentControl?: AgentControl; helios?: (text: string, channel: string, local: boolean, context: { history: { role: 'user' | 'assistant'; text: string }[]; scope?: string; previousOwnerText?: string; thread?: string }) => Promise<string> }) {
  const now = d.now ?? (() => new Date());
  const slots = createSlots(() => d.agentControl?.limits().crew ?? LIMITS.running), outsideState = createOutsideState(d.vault);
  d.agentControl?.onLimits(slots.sweep);
  // An agent of Daniel's with the same id wins.
  const outsiders = () => (d.outside ?? []).filter(o => !d.agents.get(o.id));
  const work = new Map<string, Work>(), subDefs = new Map<string, AgentDef>(), listeners: (() => void)[] = [];
  const serial = createQueue(), heliosTurns = new Map<string, Promise<void>>();
  // Routing and posting already under way (a job still running is not waited for); idle() settles on it.
  const pending = new Set<Promise<unknown>>();
  const track = (p: Promise<unknown>) => { const q: Promise<unknown> = p.catch(() => {}).finally(() => pending.delete(q)); pending.add(q); };
  const changed = () => { for (const fn of listeners) { try { fn(); } catch { /* a listener never fails a post */ } } };

  async function readChannels(): Promise<Channel[]> {
    const raw = await readFile(await d.vault.resolve(CHANNELS), 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw e; });
    const saved: Channel[] = raw ? JSON.parse(raw) : [];
    // #general and one DM per agent always exist; made on first read, never written until something changes.
    const want: Channel[] = [{ id: 'general', name: 'general', topic: 'Everyone, every agent', kind: 'channel', created: '' }];
    await d.agents.load();
    if (d.helios) {
      want.push({ id: 'dm-helios', name: 'Helios', topic: 'Personal orchestrator', kind: 'dm', agent: 'helios', created: '' });
      want.push({ id: 'dm-duet', name: 'Duet', topic: 'Claude Duet — not connected', kind: 'dm', agent: 'duet', created: '' });
    }
    for (const a of d.agents.list()) want.push({ id: `dm-${a.id}`, name: a.n, topic: a.role, kind: 'dm', agent: a.id, created: '' });
    for (const o of outsiders()) want.push({ id: `dm-${o.id}`, name: o.n, topic: o.role, kind: 'dm', agent: o.id, created: '' });
    return [...saved, ...want.filter(w => !saved.some(s => s.id === w.id))];
  }
  async function writeChannels(list: Channel[]) {
    const file = await d.vault.resolve(CHANNELS);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeAtomic(file, JSON.stringify(list, null, 2));
  }
  // Edits keep every saved channel; a seeded one (#general) is saved the first time it changes.
  async function editChannels(fn: (list: Channel[]) => Channel) {
    return serial(async () => {
      const list = await readChannels(), c = fn(list);
      c.created ||= now().toISOString();
      await writeChannels(list.filter(x => x.created));
      changed();
      return c;
    });
  }
  async function channel(id: string): Promise<Channel> {
    const c = ID.test(id) ? (await readChannels()).find(x => x.id === id) : undefined;
    if (!c) throw new Error('No such channel');
    return c;
  }
  // Agents know channels by name. A live one wins over an archived one that had the name before.
  async function named(v: unknown): Promise<Channel> {
    const list = (await readChannels()).filter(c => !c.archived);
    return list.find(c => c.id === v) ?? list.find(c => c.kind === 'channel' && c.name === v) ?? channel(String(v ?? ''));
  }
  // ponytail: reads the whole channel file on every call; a per-channel cache when channels reach tens of thousands of lines.
  async function messages(id: string): Promise<Message[]> {
    await channel(id);
    const raw = await readFile(await d.vault.resolve(`${DIR}/${id}.jsonl`), 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw e; });
    return raw.split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l) as Message]; } catch { return []; } });
  }
  async function append(m: Omit<Message, 'id' | 'ts'>): Promise<Message> {
    const msg: Message = { id: `m-${randomUUID()}`, ts: now().toISOString(), ...m };
    await serial(async () => {
      const file = await d.vault.resolve(`${DIR}/${m.channel}.jsonl`);
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await appendFile(file, JSON.stringify(msg) + '\n');
    });
    changed();
    return msg;
  }

  // Every change to one stored message (delete, Daniel's edit, pin, reaction): an atomic rewrite under the write lock.
  async function rewrite(channelId: string, id: string, fn: (m: Message) => void): Promise<Message> {
    await channel(channelId);
    if (!MSG.test(id)) throw new Error('No such message');
    const hit = await serial(async () => {
      const list = await messages(channelId), m = list.find(x => x.id === id);
      if (!m) throw new Error('No such message');
      fn(m);
      await writeAtomic(await d.vault.resolve(`${DIR}/${channelId}.jsonl`), list.map(x => JSON.stringify(x) + '\n').join(''));
      return m;
    });
    changed();
    return hit;
  }

  const agentOf = (id: string) => d.agents.get(id) ?? subDefs.get(id);
  const namesIn = (text: string) => new Set([...text.matchAll(/@([a-z0-9][\w-]*)/gi)].map(m => m[1].toLowerCase()));
  function mentioned(text: string): AgentDef[] {
    const names = namesIn(text);
    return d.agents.list().filter(a => names.has(a.id.toLowerCase()) || names.has(a.n.toLowerCase().replace(/\s+/g, '')));
  }
  // What an agent reads: a cloud agent (and every walled one) never sees a message a local-model agent wrote.
  const readable = (a: AgentDef, list: Message[]) => list.filter(m => !m.deleted && (isLocal(a) || m.level === 'cloud'));
  const who = (m: Message) => m.from === 'daniel' ? 'Daniel' : m.from === 'helios' ? 'Helios' : m.name ?? agentOf(m.from)?.n ?? m.from;
  const crewLine = (rank: Rank | undefined) => rank === 'front' ? 'For work bigger than you can do yourself, hand it to the orchestrator with comms_crew: one task with the goal, the limits and what done looks like. It runs a lead with a crew of agents and returns the result.\n'
    : rank === 'orchestrator' ? 'comms_crew hands one task to the lead, waits, and returns its answer.\n'
    : rank === 'lead' ? `comms_crew hands tasks to agents that work at the same time, up to ${LIMITS.agents} for the whole request, waits for all of them and returns their answers. Set tool to claude or codex per task, or leave it out. Put every task that can run now in one call.\n`
    : rank === 'agent' ? `comms_crew hands parts of your task to up to ${LIMITS.helpers} subagents that work at the same time, and returns their answers. Use it only when the parts are truly separate.\n` : '';

  function brief(a: AgentDef, c: Channel, context: Message[], pinned: Message[], sub = false) {
    const where = c.kind === 'dm' ? `a direct message with Daniel` : `the #${c.name} channel`;
    const lines = context.map(m => `[${who(m)}] ${m.text}`).join('\n\n');
    const pins = pinned.length ? `Pinned in this channel:\n\n${pinned.map(m => `[${who(m)}] ${m.text.slice(0, 500)}`).join('\n\n')}\n\n` : '';
    return `You are ${a.n} in Helios Comms, in ${where}. Your final answer is posted there as your reply, so write it as a chat message: short, plain, no preamble.\n`
      + (sub ? '' : `Helios tools: comms_post sends a message to a channel (mention @name to bring another agent in), comms_read reads a channel, comms_spawn starts a subagent for a piece of the work and waits for its answer.\n${crewLine(startRank(a.id))}`)
      + `\n${pins}The conversation so far:\n\n${lines}`;
  }

  // Start a job for an agent that was messaged; its answer posts back in the same place.
  async function wake(a: AgentDef, c: Channel, m: Message) {
    const thread = m.thread ?? (c.kind === 'dm' ? undefined : m.id);
    if (a.paused) { await append({ channel: c.id, from: 'helios', text: `${a.n} is paused.`, thread, hop: m.hop, level: 'cloud' }); return; }
    const all = await messages(c.id), here = all.filter(x => thread ? x.id === thread || x.thread === thread : !x.thread);
    const context = readable(a, here).slice(-CONTEXT), pinned = readable(a, all).filter(x => x.pinned).slice(-10);
    let job = '', ended: Promise<JobEnd> | undefined;
    try {
      // The wait is registered before the job starts, so even a job that ends at once is heard.
      await d.runner.startDef(a, brief(a, c, context, pinned), { origin: 'comms', title: 'Comms request', requester: who(m), requestedByJob: m.job,
        onCreate: id => { job = id; ended = d.runner.waitEnd(id); work.set(id, { job: id, agent: a, channel: c.id, thread, hop: m.hop + 1, sub: false, subs: 0, since: now().toISOString(), rank: startRank(a.id) }); changed(); } });
    } catch (e) {
      work.delete(job); changed();
      await append({ channel: c.id, from: 'helios', text: `${a.n} couldn't start: ${(e as Error).message}`, thread, hop: m.hop, level: 'cloud' });
      return;
    }
    void ended!.then(() => track(settle(job, ended!, a, c.id, thread, m.hop + 1)), () => {});
  }
  async function settle(job: string, ended: Promise<JobEnd>, a: AgentDef, channelId: string, thread: string | undefined, hop: number, sub?: string) {
    const end = await ended;
    release(job);
    const text = end.outcome === 'done' ? end.text?.trim() || '(no answer)' : end.outcome === 'cancel' ? 'Stopped.' : `Couldn't finish: ${end.detail ?? 'the job failed'}`;
    const msg = await append({ channel: channelId, from: a.id, name: a.n, text, thread, job, ...(sub ? { sub } : {}), hop, level: isLocal(a) ? 'local' : 'cloud' });
    if (!sub && end.outcome === 'done') await route(msg);
    return end;
  }
  // A job is over: its running place goes to the next one, and queued work under it is dropped.
  function release(job: string) {
    const w = work.get(job);
    work.delete(job);
    d.agentControl?.waiting(job, false);
    if (w?.held) { w.held = false; slots.give(); } else slots.sweep();
    changed();
  }

  // One crew job: waits for a running place, runs, and hands its answer back to the job that asked.
  async function crewJob(c: JobContext, w: Work, next: Rank, t: CrewTask): Promise<Record<string, unknown>> {
    const failed = (reason: string) => ({ role: t.role, status: 'error', reason }), alive = () => work.has(c.jobId);
    const tree = w.tree!;
    let def: AgentDef;
    if (next === 'orchestrator' || next === 'lead') {
      const a = d.agents.get(next);
      if (!a) return failed(`There is no ${next} agent. Daniel can restore it in Agents`);
      if (a.paused) return failed(`${a.n} is paused`);
      // A local model's answer may hold local-only words, and whoever asked runs in the cloud or is walled off.
      if (isLocal(a)) return failed(`${a.n} runs on a local model, so its answers stay with Daniel`);
      def = a;
    } else {
      // The lead's realm and limits, never wider. Another tool drops the model and effort, which belong to the lead's own.
      const { model, effort, ...base } = w.agent, tool = t.tool ?? w.agent.tool, top = w.agent.n.split(' › ')[0];
      def = { ...base, ...(tool === w.agent.tool ? { ...(model ? { model } : {}), ...(effort ? { effort } : {}) } : {}), tool,
        id: `${w.agent.id.split('-crew-')[0]}-crew-${slug(t.role) || 'agent'}-${randomUUID().slice(0, 6)}`, n: next === 'helper' ? `${w.agent.n} › ${t.role}` : `${top} › ${t.role}`, role: t.role, path: '',
        brief: `You are ${t.role}, ${next === 'helper' ? `a subagent of ${w.agent.n}` : 'an agent on the lead’s crew'}. Other agents share this workspace: write only in the folder you were given, or make one named after your role. Do the task, then answer with what you did, where it is and what is unfinished.`,
        realm: { ...w.agent.realm, tools: w.agent.realm.tools.filter(x => !x.startsWith('comms_')) } };
      subDefs.set(def.id, def);
    }
    let id = '', ended: Promise<JobEnd> | undefined;
    const temporary = def.path === '';
    try {
      const group = crewRoot(w);
      let got = false;
      const take = async (live: () => boolean) => {
        if (!await slots.take(() => alive() && live(), false, group)) return false;
        if (!alive() || !live()) { slots.give(); return false; }
        got = true;
        const child = work.get(id);
        if (child) child.held = true;
        return true;
      };
      if (!d.agentControl && !await take(alive)) return failed('The request was stopped');
      try {
        await d.runner.startDef(def, `${t.task}\n\nYour final answer goes back to ${w.agent.n}, not to Daniel.\n${crewLine(next)}`, { parent: c.jobId, origin: 'crew',
          title: t.role, requester: w.agent.n, ...(d.agentControl ? { beforeStart: take } : {}),
          onCreate: x => { id = x; ended = d.runner.waitEnd(x);
            work.set(x, { job: x, agent: def, channel: w.channel, thread: w.thread, hop: w.hop, sub: true, subs: 0, since: now().toISOString(), parent: c.jobId, rank: next, tree, held: got }); changed(); } });
      } catch (e) { if (id) release(id); else if (got) slots.give(); return failed((e as Error).message); }
      const end = temporary ? await ended!.then(e => { release(id); return e; }) : await settle(id, ended!, def, w.channel, w.thread, w.hop, def.id);
      return end.outcome === 'done' ? { role: t.role, status: 'ok', answer: end.text?.trim() || '(no answer)' } : failed(end.detail ?? 'Stopped');
    } finally { if (temporary) subDefs.delete(def.id); }
  }

  function crewRoot(w: Work) {
    while (w.parent && work.has(w.parent)) w = work.get(w.parent)!;
    return w.job;
  }

  // Daniel's words, and only his, go out to Muse or Dot. An answer is read by Daniel and never wakes an agent.
  async function sendOut(o: Outside, c: Channel, m: Message) {
    const thread = m.thread ?? (c.kind === 'dm' ? undefined : m.id);
    const note = (text: string) => append({ channel: c.id, from: 'helios', text, thread, hop: m.hop, level: 'cloud' });
    if (m.level === 'local') return void await note(`This thread holds local-only messages, so it wasn’t sent to ${o.n}.`);
    if (!await o.ready()) return void await note(`${o.n} isn’t set up. ${o.setup}`);
    if ([...work.values()].some(w => w.agent.id === o.id && w.channel === c.id && w.thread === thread)) return void await note(`${o.n} is still answering. Send this again when it’s done.`);
    const job = `job-${randomUUID()}`, stop = new AbortController(), key = `${o.id}:${c.id}:${thread ?? ''}`;
    const as = { id: o.id, n: o.n, role: o.role } as AgentDef;
    work.set(job, { job, agent: as, channel: c.id, thread, hop: m.hop, sub: false, subs: 0, since: now().toISOString(), stop }); changed();
    const say = async (text: string) => { await append({ channel: c.id, from: o.id, name: o.n, text, thread, hop: MAX_HOPS, level: 'cloud' }); };
    // The channel and time only: what Daniel wrote is in the Comms file.
    const record = (outcome: 'done' | 'fail') => d.log?.append({ type: 'action', agent: o.id, action: 'send', outcome, tone: outcome === 'done' ? 'done' : 'warn', title: outcome === 'done' ? `Messaged ${o.n}` : `${o.n} didn’t answer` }).catch(() => {});
    void (async () => {
      try {
        await o.send(m.text, { state: await outsideState.get(key), save: s => outsideState.set(key, s), say, signal: stop.signal });
        await record('done');
      } catch (e) {
        if (!stop.signal.aborted) await record('fail');
        await note(stop.signal.aborted ? `Stopped waiting for ${o.n}. It may still be working.` : `${o.n}: ${(e as Error).message}`);
      } finally { work.delete(job); changed(); }
    })().catch(() => console.error('helios: could not save a reply from', o.id));
  }
  // Who a new message wakes: Daniel's DM wakes that agent; any @mention wakes the named agents, up to MAX_HOPS deep.
  async function route(m: Message) {
    if (m.hop >= MAX_HOPS) return;
    const c = await channel(m.channel);
    const targets = new Map<string, AgentDef>();
    if (c.id === 'dm-duet' && d.helios) return;
    if (c.id === 'dm-helios') {
      if (m.from !== 'daniel' || !d.helios) return;
      const key = m.thread ?? '', previous = heliosTurns.get(key) ?? Promise.resolve();
      const turn = previous.then(async () => {
        const all = await messages(c.id), at = all.findIndex(x => x.id === m.id);
        if (at < 0 || all[at].deleted) return;
        const owners = all.slice(0, at).filter(x => (x.thread ?? '') === key && x.from === 'daniel' && !x.deleted);
        const owner = owners.at(-1);
        const previousOwnerText = owner && owner.scope === m.scope ? owner.text : undefined;
        const history: { role: 'user' | 'assistant'; text: string }[] = [];
        const replies = new Map(all.filter(y => y.from === 'helios' && y.replyTo && !y.deleted).map(y => [y.replyTo, y]));
        for (const x of owners.slice(-12)) {
          if (x.scope !== m.scope || /\b(remember|forget|memory|memories|recall|correct)\b/i.test(x.text)) continue;
          history.push({ role: 'user', text: x.text });
          const reply = replies.get(x.id);
          if (reply && reply.scope === x.scope && !reply.text.includes('Memory supplied · ')) history.push({ role: 'assistant', text: reply.text });
        }
        try {
          const answer = await d.helios!(m.text, c.id, true, { history: history.slice(-12), ...(m.scope ? { scope: m.scope } : {}), ...(previousOwnerText ? { previousOwnerText } : {}), ...(m.thread ? { thread: m.thread } : {}) });
          await append({ channel: c.id, from: 'helios', text: answer, thread: m.thread, hop: MAX_HOPS, level: 'local', replyTo: m.id, ...(m.scope ? { scope: m.scope } : {}) });
        } catch {
          await append({ channel: c.id, from: 'helios', text: 'Helios could not answer. Please try again.', thread: m.thread, hop: MAX_HOPS, level: 'local', replyTo: m.id, ...(m.scope ? { scope: m.scope } : {}) });
        }
      });
      heliosTurns.set(key, turn);
      try { await turn; } finally { if (heliosTurns.get(key) === turn) heliosTurns.delete(key); }
      return;
    }
    // Muse and Dot hear only Daniel, by name: an agent's mention or an @channel never leaves this Mac.
    if (m.from === 'daniel') {
      const names = namesIn(m.text);
      for (const o of outsiders()) if (c.agent === o.id || names.has(o.id)) await sendOut(o, c, m);
    }
    if (c.kind === 'dm' && m.from === 'daniel' && c.agent) { const a = d.agents.get(c.agent); if (a) targets.set(a.id, a); }
    // Daniel's @channel or @here wakes the channel's members (every agent without a list); paused agents are skipped silently.
    if (c.kind === 'channel' && m.from === 'daniel' && EVERYONE.test(m.text)) for (const a of d.agents.list()) if (!a.paused && (!c.members || c.members.includes(a.id))) targets.set(a.id, a);
    for (const a of mentioned(m.text)) targets.set(a.id, a);
    targets.delete(m.from);
    for (const a of targets.values()) await wake(a, c, m);
  }

  const text = (t: unknown) => { if (typeof t !== 'string' || !t.trim() || t.length > 20_000) throw new Error('Write a message'); return t.trim(); };
  // Channel members are known agent ids; none (or an empty list) means every agent.
  const memberIds = (v: unknown): string[] | undefined => {
    if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) throw new Error('Members are agent ids');
    const ids = [...new Set(v as string[])];
    for (const id of ids) if (!d.agents.get(id) && !outsiders().some(o => o.id === id)) throw new Error(`No agent named ${id}`);
    return ids.length ? ids : undefined;
  };
  // Daniel edits his own message; an edit never re-routes, so it wakes nobody.
  async function editMessage(channelId: string, id: string, v: unknown) {
    const t = text(v);
    return rewrite(channelId, id, m => {
      if (m.from !== 'daniel') throw new Error('Only your own messages can be edited');
      if (m.deleted) throw new Error('That message was deleted');
      m.text = t; m.edited = now().toISOString();
    });
  }
  // Any message can be pinned; agents read the pins in their briefing.
  async function pinMessage(channelId: string, id: string, pinned: boolean) {
    return rewrite(channelId, id, m => {
      if (m.deleted) throw new Error('That message was deleted');
      if (pinned) m.pinned = true; else delete m.pinned;
    });
  }
  async function threadOf(channelId: string, t: unknown): Promise<string | undefined> {
    if (t === undefined || t === null || t === '') return undefined;
    if (typeof t !== 'string' || !MSG.test(t)) throw new Error('No such thread');
    const root = (await messages(channelId)).find(m => m.id === t);
    if (!root) throw new Error('No such thread');
    return root.thread ?? root.id;
  }

  return {
    onChange(fn: () => void) { listeners.push(fn); },
    async idle() { for (;;) { await new Promise(r => setImmediate(r)); if (!pending.size) return; await Promise.allSettled([...pending]); } },
    agent: (id: string) => subDefs.get(id),
    async overview() {
      const list = (await readChannels()).filter(c => !c.archived);
      const channels = await Promise.all(list.map(async c => { const ms = await messages(c.id); const last = ms.at(-1); return { ...c, count: ms.length, last: last ? { ts: last.ts, from: last.from, text: last.text.slice(0, 140) } : null }; }));
      return {
        channels,
        agents: [...(d.helios ? [{ id: 'helios', n: 'Helios', role: 'Personal orchestrator', tool: 'Helios', paused: false, main: true }, { id: 'duet', n: 'Duet', role: 'Claude Duet — not connected', tool: 'Unavailable', paused: false, main: true, outside: true, ready: false }] : []), ...d.agents.list().map(a => ({ id: a.id, n: a.n, role: a.role, tool: a.tool as string, paused: a.paused, ...(a.id === 'hermes' ? { main: true } : {}) })),
          ...await Promise.all(outsiders().map(async o => ({ id: o.id, n: o.n, role: o.role, tool: o.tool, paused: false, main: true, outside: true, ready: await o.ready().catch(() => false) })))],
        working: [...work.values()].map(w => ({ job: w.job, agent: w.agent.id, name: w.agent.n, channel: w.channel, thread: w.thread ?? null, sub: w.sub, since: w.since, parent: w.parent ?? null, rank: w.rank ?? null })),
      };
    },
    messages: (id: string) => messages(id).then(ms => ms.slice(-500)),
    async remind(item: { text: string; thread?: string }) {
      if (!d.helios) throw new Error('Helios is unavailable');
      const thread = await threadOf('dm-helios', item.thread);
      return append({ channel: 'dm-helios', from: 'helios', text: text(item.text), thread, hop: MAX_HOPS, level: 'local' });
    },
    async createChannel(input: { name?: unknown; topic?: unknown; members?: unknown }) {
      const name = typeof input?.name === 'string' ? slug(input.name) : '';
      if (!name || name.startsWith('dm-')) throw new Error('Give the channel a name');
      const topic = typeof input.topic === 'string' ? input.topic.trim().slice(0, 200) : '';
      return serial(async () => {
        const list = await readChannels();
        if (list.some(c => !c.archived && (c.id === name || c.name === name))) throw new Error(`#${name} already exists`);
        // An archived channel keeps its id and its messages, so a new one with its name gets another id.
        let id = name;
        for (let n = 2; list.some(c => c.id === id); n++) id = `${name.slice(0, 36)}-${n}`;
        const c: Channel = { id, name, topic, kind: 'channel', created: now().toISOString() };
        const members = input.members === undefined ? undefined : memberIds(input.members);
        if (members) c.members = members;
        await writeChannels([...list.filter(x => x.created), c]);
        changed();
        return c;
      });
    },
    async updateChannel(id: string, input: { name?: unknown; topic?: unknown; members?: unknown }) {
      if (!input || typeof input !== 'object') throw new Error('Give a name or a topic');
      return editChannels(list => {
        const c = list.find(x => x.id === id && !x.archived);
        if (!c) throw new Error('No such channel');
        if (input.name !== undefined) {
          if (c.kind === 'dm') throw new Error('A direct message keeps its agent’s name');
          const name = typeof input.name === 'string' ? slug(input.name) : '';
          if (!name) throw new Error('Give the channel a name');
          c.name = name;   // the id stays, so links and files keep working
        }
        if (input.topic !== undefined) {
          if (typeof input.topic !== 'string') throw new Error('Give a topic');
          c.topic = input.topic.trim().slice(0, 200);
        }
        if (input.members !== undefined) {
          if (c.kind === 'dm') throw new Error('A direct message has one agent');
          if (c.id === 'general') throw new Error('#general has every agent');
          const members = memberIds(input.members);
          if (members) c.members = members; else delete c.members;
        }
        return c;
      });
    },
    // Archived, never deleted: its messages stay in the vault.
    async archiveChannel(id: string) {
      return editChannels(list => {
        const c = list.find(x => x.id === id && !x.archived);
        if (!c) throw new Error('No such channel');
        if (c.kind === 'dm' || c.id === 'general') throw new Error(`#${c.name} can’t be archived`);
        c.archived = true;
        return c;
      });
    },
    // Daniel removes his own message; it leaves a marker so a thread under it still reads.
    async deleteMessage(channelId: string, id: string) {
      await rewrite(channelId, id, m => {
        if (m.from !== 'daniel') throw new Error('Only your own messages can be deleted');
        m.text = ''; m.deleted = true;
      });
      return { ok: true };
    },
    // PATCH body: { text } edits Daniel's message; { pinned } pins or unpins any message. Never both.
    async updateMessage(channelId: string, id: string, input: { text?: unknown; pinned?: unknown }) {
      const keys = input && typeof input === 'object' ? Object.keys(input) : [];
      if (keys.includes('text') && keys.includes('pinned')) throw new Error('Send text or pinned, not both');
      if (keys.includes('pinned')) {
        if (typeof input.pinned !== 'boolean') throw new Error('Pin or unpin');
        return pinMessage(channelId, id, input.pinned);
      }
      if (keys.includes('text')) return editMessage(channelId, id, input.text);
      throw new Error('Send text or pinned');
    },
    // Toggles Daniel's reaction; an emoji outside REACTIONS is refused.
    async react(channelId: string, id: string, emoji: unknown) {
      if (typeof emoji !== 'string' || !REACTIONS.includes(emoji)) throw new Error('Pick a reaction');
      const key = emoji;
      return rewrite(channelId, id, m => {
        if (m.deleted) throw new Error('That message was deleted');
        const reactions = { ...m.reactions }, users = reactions[key] ?? [];
        const next = users.includes('daniel') ? users.filter(x => x !== 'daniel') : [...users, 'daniel'];
        if (next.length) reactions[key] = next; else delete reactions[key];
        if (Object.keys(reactions).length) m.reactions = reactions; else delete m.reactions;
      });
    },
    // ponytail: a full scan of every channel; an index when Comms holds more than a few thousand messages.
    async search(q: unknown) {
      const needle = typeof q === 'string' ? q.trim().toLowerCase().slice(0, 200) : '';
      if (needle.length < 2) return [];
      const hits: (Message & { channelName: string })[] = [];
      for (const c of (await readChannels()).filter(c => !c.archived))
        for (const m of await messages(c.id)) if (!m.deleted && m.text.toLowerCase().includes(needle)) hits.push({ ...m, name: who(m), channelName: c.name });
      return hits.sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 50);
    },
    // Daniel posts.
    async post(channelId: string, input: { text?: unknown; thread?: unknown; scope?: unknown }) {
      const ch = await channel(channelId);
      if (channelId === 'dm-duet' && d.helios) throw new Error('Claude Duet is not connected');
      if (ch.archived) throw new Error('This channel is archived');
      const thread = await threadOf(channelId, input?.thread);
      if (input?.scope !== undefined && (channelId !== 'dm-helios' || typeof input.scope !== 'string' || !/^project:[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(input.scope))) throw new Error('Invalid project scope');
      const dmAgent = ch.kind === 'dm' && ch.agent ? d.agents.get(ch.agent) : undefined;
      const threadLocal = thread ? (await messages(channelId)).some(x => (x.id === thread || x.thread === thread) && x.level === 'local') : false;
      const level: Level = ch.id === 'dm-helios' || (dmAgent && isLocal(dmAgent)) || threadLocal ? 'local' : 'cloud';
      const m = await append({ channel: channelId, from: 'daniel', text: text(input?.text), thread, hop: 0, level, ...(input.scope ? { scope: input.scope as string } : {}) });
      track(route(m));
      return m;
    },
    // Stopping a job stops everything under it (runner.ts), and drops what was still waiting for a place.
    async stop(job: string) {
      const w = work.get(job);
      if (!w) return false;
      if (w.stop) { w.stop.abort(new Error('Stopped')); return true; }
      return d.runner.cancelJob(job);
    },
    // Hands work one level down the crew, runs it all at once, and answers when every part is in.
    async crew(c: JobContext, a: any): Promise<Record<string, unknown>> {
      const refuse = (reason: string) => ({ status: 'error', reason }), w = work.get(c.jobId);
      if (!w) return refuse('comms_crew works only in a Comms conversation');
      const next = w.rank && NEXT[w.rank];
      if (!next) return refuse(w.rank === 'helper' ? 'A subagent can\'t start its own subagents' : 'Only Hermes, the orchestrator, the lead and its agents can use comms_crew. Use comms_spawn');
      // It may have read local-only notes, and a task carries its words to a cloud model.
      if (isLocal(w.agent)) return refuse(`${w.agent.n} runs on a local model, so it can't hand work to a crew`);
      const tasks = crewTasks(a?.tasks);
      if (typeof tasks === 'string') return refuse(tasks);
      w.tree ??= { jobs: 0, agents: 0 };
      const problem = crewProblem(next, tasks.length, w.tree, w.subs);
      if (problem) return refuse(problem);
      w.tree.jobs += tasks.length; w.subs += tasks.length;
      if (next === 'agent') w.tree.agents += tasks.length;
      if (next !== 'helper') await append({ channel: w.channel, from: w.agent.id, name: w.agent.n, thread: w.thread, sub: w.agent.id, hop: w.hop, level: isLocal(w.agent) ? 'local' : 'cloud', job: c.jobId,
        text: next === 'agent' ? `Started ${tasks.length} ${tasks.length === 1 ? 'agent' : 'agents'}: ${tasks.map(t => t.role).join(', ')}` : `Handed this to the ${next}: ${tasks[0].role}` });
      // While it waits it needs no running place; it gets one back before it reads the answers.
      const counted = w.sub;
      w.waits = (w.waits ?? 0) + 1;
      d.agentControl?.waiting(c.jobId, true);
      if (w.held) { w.held = false; slots.give(); }
      const answers = await Promise.all(tasks.map(t => crewJob(c, w, next, t).catch(e => ({ role: t.role, status: 'error', reason: (e as Error).message }))));
      w.waits--;
      const needs = () => work.get(c.jobId) === w && !w.waits && !w.held;
      if (counted && needs() && await slots.take(needs, true, crewRoot(w))) { if (needs()) w.held = true; else slots.give(); }
      if (!w.waits) d.agentControl?.waiting(c.jobId, false);
      return { status: 'ok', answers: answers.map(x => 'answer' in x ? { ...x, answer: trimAnswer(String(x.answer), tasks.length) } : x) };
    },
    // Job tools (agent-api.ts): any agent may use Comms; the job must be one Comms started, or one of the agent's own.
    async agentPost(c: JobContext, a: any) {
      try {
        const w = work.get(c.jobId);
        if (w?.sub || subDefs.has(c.agent.id)) return { status: 'error', reason: 'A subagent can\'t post in Comms' };
        const ch = await named(a?.channel ?? w?.channel);
        if (ch.archived) return { status: 'error', reason: 'This channel is archived' };
        if (ch.id === 'dm-helios' || ch.id === 'dm-duet') return { status: 'error', reason: 'That direct message belongs to Daniel' };
        if (ch.kind === 'dm' && ch.agent !== c.agent.id) return { status: 'error', reason: 'That direct message belongs to another agent' };
        const m = await append({ channel: ch.id, from: c.agent.id, name: c.agent.n, text: text(a?.text), thread: await threadOf(ch.id, a?.thread), hop: (w?.hop ?? 0) + 1, level: isLocal(c.agent) ? 'local' : 'cloud', job: c.jobId });
        track(route(m));
        return { status: 'ok', id: m.id };
      } catch (e) { return { status: 'error', reason: (e as Error).message }; }
    },
    async agentRead(c: JobContext, a: any) {
      try {
        const w = work.get(c.jobId);
        if (w?.sub || subDefs.has(c.agent.id)) return { status: 'error', reason: 'A subagent can\'t read Comms' };
        const ch = await named(a?.channel);
        if (ch.kind === 'dm' && ch.agent !== c.agent.id) return { status: 'error', reason: 'That direct message belongs to another agent' };
        return { status: 'ok', messages: readable(c.agent, await messages(ch.id)).slice(-30).map(m => ({ id: m.id, from: who(m), text: m.text, thread: m.thread })) };
      }
      catch (e) { return { status: 'error', reason: (e as Error).message }; }
    },
    async spawn(c: JobContext, a: any) {
      const w = work.get(c.jobId);
      if (!w) return { status: 'error', reason: 'comms_spawn works only in a Comms conversation' };
      if (w.sub || subDefs.has(c.agent.id)) return { status: 'error', reason: 'A subagent can\'t start its own subagents' };
      if (w.subs >= MAX_SUBS) return { status: 'error', reason: `At most ${MAX_SUBS} subagents per job` };
      const role = typeof a?.role === 'string' ? a.role.trim().slice(0, 60) : '';
      if (!role || typeof a?.task !== 'string' || !a.task.trim() || a.task.length > 50_000) return { status: 'error', reason: 'Give the subagent a role and a task' };
      w.subs++;
      // Same tool, realm and limits as its parent, never wider; it can't post, read or spawn in Comms.
      const def: AgentDef = { ...w.agent, id: `${w.agent.id}-sub-${slug(role) || 'helper'}-${randomUUID().slice(0, 6)}`, n: `${w.agent.n} › ${role}`, role, builtin: false, path: '',
        brief: `${w.agent.brief}\n\nYou are a subagent of ${w.agent.n}, working as its ${role}. Do the task, then answer with what you found or did.`,
        realm: { ...w.agent.realm, tools: w.agent.realm.tools.filter(t => !t.startsWith('comms_')) } };
      subDefs.set(def.id, def);
      let id = '', ended: Promise<JobEnd> | undefined, begun = () => {};
      track(new Promise<void>(r => { begun = r; }));   // idle() waits for the subagent to start, not for its answer
      try {
        await append({ channel: w.channel, from: w.agent.id, name: w.agent.n, text: `Started a subagent: ${role}`, thread: w.thread, sub: def.id, hop: w.hop, level: isLocal(w.agent) ? 'local' : 'cloud', job: c.jobId });
        await d.runner.startDef(def, a.task, { parent: c.jobId, origin: 'comms', requester: w.agent.n,
          onCreate: x => { id = x; ended = d.runner.waitEnd(x); work.set(x, { job: x, agent: def, channel: w.channel, thread: w.thread, hop: w.hop, sub: true, subs: 0, since: now().toISOString(), parent: c.jobId }); changed(); } });
        begun();
        const end = await settle(id, ended!, def, w.channel, w.thread, w.hop, def.id);
        return end.outcome === 'done' ? { status: 'ok', answer: end.text ?? '(no answer)' } : { status: 'error', reason: end.detail ?? `${role} stopped` };
      } catch (e) { if (id) { work.delete(id); changed(); } return { status: 'error', reason: (e as Error).message }; }
      finally { begun(); subDefs.delete(def.id); }
    },
  };
}
export type Comms = ReturnType<typeof createComms>;
