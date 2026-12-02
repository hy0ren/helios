import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import type { Vault } from './vault.ts';
import type { AgentDef, Agents } from './agents.ts';
import type { JobContext } from './agent-api.ts';
import type { Runner, JobEnd } from './jobs/runner.ts';

// Comms (spec 2026-11-22-comms-design.md): Slack for Daniel and his agents. Channels and DMs live in the vault under
// System/Comms; a DM or an @mention starts a job for that agent and its answer posts back. Agents post and spawn
// subagents through job tools. Every rule lives here: hops, subagent limits, and which messages a cloud agent may read.
export type Level = 'local' | 'cloud';
export interface Channel { id: string; name: string; topic: string; kind: 'channel' | 'dm'; agent?: string; members?: string[]; created: string; archived?: boolean }
export interface Message { id: string; ts: string; channel: string; from: string; name?: string; text: string; thread?: string; job?: string; sub?: string; hop: number; level: Level; deleted?: boolean; edited?: string; pinned?: boolean; reactions?: Record<string, string[]> }
interface Work { job: string; agent: AgentDef; channel: string; thread?: string; hop: number; sub: boolean; subs: number; since: string; parent?: string }

export const MAX_HOPS = 3, MAX_SUBS = 4, CONTEXT = 20;
const DIR = 'System/Comms', CHANNELS = `${DIR}/channels.json`;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/, MSG = /^m-[0-9a-f-]{36}$/, EVERYONE = /(?<![\w@])@(channel|here)(?![\w-])/i;
export const REACTIONS = ['👍', '✅', '👀', '❤️', '🎉', '❓'];
const isLocal = (a: AgentDef) => a.tool === 'local-coder' || a.tool === 'local-general';
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function createComms(d: { vault: Vault; agents: Pick<Agents, 'list' | 'get' | 'load'>; runner: Pick<Runner, 'startDef' | 'waitEnd' | 'cancelJob'>; now?: () => Date }) {
  const now = d.now ?? (() => new Date());
  const work = new Map<string, Work>(), subDefs = new Map<string, AgentDef>(), listeners: (() => void)[] = [];
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const r = chain.then(fn); chain = r.catch(() => {}); return r; };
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
    for (const a of d.agents.list()) want.push({ id: `dm-${a.id}`, name: a.n, topic: a.role, kind: 'dm', agent: a.id, created: '' });
    return [...saved, ...want.filter(w => !saved.some(s => s.id === w.id))];
  }
  async function writeChannels(list: Channel[]) {
    const file = await d.vault.resolve(CHANNELS), tmp = `${file}.tmp-${randomUUID()}`;
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(tmp, JSON.stringify(list, null, 2), { flag: 'wx' });
    await rename(tmp, file);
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
      const file = await d.vault.resolve(`${DIR}/${channelId}.jsonl`), tmp = `${file}.tmp-${randomUUID()}`;
      await writeFile(tmp, list.map(x => JSON.stringify(x) + '\n').join(''), { flag: 'wx' });
      await rename(tmp, file);
      return m;
    });
    changed();
    return hit;
  }

  const agentOf = (id: string) => d.agents.get(id) ?? subDefs.get(id);
  function mentioned(text: string): AgentDef[] {
    const names = new Set([...text.matchAll(/@([a-z0-9][\w-]*)/gi)].map(m => m[1].toLowerCase()));
    return d.agents.list().filter(a => names.has(a.id.toLowerCase()) || names.has(a.n.toLowerCase().replace(/\s+/g, '')));
  }
  // What an agent reads: a cloud agent (and every walled one) never sees a message a local-model agent wrote.
  const readable = (a: AgentDef, list: Message[]) => list.filter(m => !m.deleted && (isLocal(a) || m.level === 'cloud'));
  const who = (m: Message) => m.from === 'daniel' ? 'Daniel' : m.from === 'helios' ? 'Helios' : m.name ?? agentOf(m.from)?.n ?? m.from;

  function brief(a: AgentDef, c: Channel, context: Message[], pinned: Message[], sub = false) {
    const where = c.kind === 'dm' ? `a direct message with Daniel` : `the #${c.name} channel`;
    const lines = context.map(m => `[${who(m)}] ${m.text}`).join('\n\n');
    const pins = pinned.length ? `Pinned in this channel:\n\n${pinned.map(m => `[${who(m)}] ${m.text.slice(0, 500)}`).join('\n\n')}\n\n` : '';
    return `You are ${a.n} in Helios Comms, in ${where}. Your final answer is posted there as your reply, so write it as a chat message: short, plain, no preamble.\n`
      + (sub ? '' : `Helios tools: comms_post sends a message to a channel (mention @name to bring another agent in), comms_read reads a channel, comms_spawn starts a subagent for a piece of the work and waits for its answer.\n`)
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
      await d.runner.startDef(a, brief(a, c, context, pinned), { onCreate: id => { job = id; ended = d.runner.waitEnd(id); work.set(id, { job: id, agent: a, channel: c.id, thread, hop: m.hop + 1, sub: false, subs: 0, since: now().toISOString() }); changed(); } });
    } catch (e) {
      work.delete(job); changed();
      await append({ channel: c.id, from: 'helios', text: `${a.n} couldn't start: ${(e as Error).message}`, thread, hop: m.hop, level: 'cloud' });
      return;
    }
    void ended!.then(() => track(settle(job, ended!, a, c.id, thread, m.hop + 1)), () => {});
  }
  async function settle(job: string, ended: Promise<JobEnd>, a: AgentDef, channelId: string, thread: string | undefined, hop: number, sub?: string) {
    const end = await ended;
    work.delete(job); changed();
    const text = end.outcome === 'done' ? end.text?.trim() || '(no answer)' : end.outcome === 'cancel' ? 'Stopped.' : `Couldn't finish: ${end.detail ?? 'the job failed'}`;
    const msg = await append({ channel: channelId, from: a.id, name: a.n, text, thread, job, ...(sub ? { sub } : {}), hop, level: isLocal(a) ? 'local' : 'cloud' });
    if (!sub && end.outcome === 'done') await route(msg);
    return end;
  }
  // Who a new message wakes: Daniel's DM wakes that agent; any @mention wakes the named agents, up to MAX_HOPS deep.
  async function route(m: Message) {
    if (m.hop >= MAX_HOPS) return;
    const c = await channel(m.channel);
    const targets = new Map<string, AgentDef>();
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
    for (const id of ids) if (!d.agents.get(id)) throw new Error(`No agent named ${id}`);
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
        agents: d.agents.list().map(a => ({ id: a.id, n: a.n, role: a.role, tool: a.tool, paused: a.paused })),
        working: [...work.values()].map(w => ({ job: w.job, agent: w.agent.id, name: w.agent.n, channel: w.channel, thread: w.thread ?? null, sub: w.sub, since: w.since, parent: w.parent ?? null })),
      };
    },
    messages: (id: string) => messages(id).then(ms => ms.slice(-500)),
    async createChannel(input: { name?: unknown; topic?: unknown; members?: unknown }) {
      const name = typeof input?.name === 'string' ? slug(input.name) : '';
      if (!name || name.startsWith('dm-')) throw new Error('Give the channel a name');
      const topic = typeof input.topic === 'string' ? input.topic.trim().slice(0, 200) : '';
      return serial(async () => {
        const list = await readChannels();
        if (list.some(c => c.id === name)) throw new Error(`#${name} already exists`);
        const c: Channel = { id: name, name, topic, kind: 'channel', created: now().toISOString() };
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
    async post(channelId: string, input: { text?: unknown; thread?: unknown }) {
      const ch = await channel(channelId);
      if (ch.archived) throw new Error('This channel is archived');
      const thread = await threadOf(channelId, input?.thread);
      const dmAgent = ch.kind === 'dm' && ch.agent ? d.agents.get(ch.agent) : undefined;
      const threadLocal = thread ? (await messages(channelId)).some(x => (x.id === thread || x.thread === thread) && x.level === 'local') : false;
      const level: Level = (dmAgent && isLocal(dmAgent)) || threadLocal ? 'local' : 'cloud';
      const m = await append({ channel: channelId, from: 'daniel', text: text(input?.text), thread, hop: 0, level });
      track(route(m));
      return m;
    },
    stop: (job: string) => work.has(job) ? d.runner.cancelJob(job) : Promise.resolve(false),
    // Job tools (agent-api.ts): any agent may use Comms; the job must be one Comms started, or one of the agent's own.
    async agentPost(c: JobContext, a: any) {
      try {
        const w = work.get(c.jobId);
        if (w?.sub || subDefs.has(c.agent.id)) return { status: 'error', reason: 'A subagent can\'t post in Comms' };
        const ch = await channel(String(a?.channel ?? w?.channel ?? ''));
        if (ch.archived) return { status: 'error', reason: 'This channel is archived' };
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
        const ch = await channel(String(a?.channel ?? ''));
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
        await d.runner.startDef(def, a.task, { parent: c.jobId, onCreate: x => { id = x; ended = d.runner.waitEnd(x); work.set(x, { job: x, agent: def, channel: w.channel, thread: w.thread, hop: w.hop, sub: true, subs: 0, since: now().toISOString(), parent: c.jobId }); changed(); } });
        begun();
        const end = await settle(id, ended!, def, w.channel, w.thread, w.hop, def.id);
        return end.outcome === 'done' ? { status: 'ok', answer: end.text ?? '(no answer)' } : { status: 'error', reason: end.detail ?? `${role} stopped` };
      } catch (e) { if (id) { work.delete(id); changed(); } return { status: 'error', reason: (e as Error).message }; }
      finally { begun(); subDefs.delete(def.id); }
    },
  };
}
export type Comms = ReturnType<typeof createComms>;
