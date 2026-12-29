import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createQueue } from './queue.ts';
import type { Secrets } from './secrets.ts';
import type { Vault } from './vault.ts';
import { writeAtomic } from './write-atomic.ts';

// Assistants that live outside this Mac (spec 2026-12-24-crew-design.md): Daniel's Muse, through useapi.net, and his Dot,
// through Slack. They are people to message, not agents: no job, token, workspace or vault access. comms.ts sends them only
// what Daniel typed to them.
export interface Turn { state: Record<string, string>; save(state: Record<string, string>): Promise<void>; say(text: string): Promise<void>; signal: AbortSignal }
export interface Outside { id: string; n: string; role: string; tool: string; setup: string; ready(): Promise<boolean>; send(text: string, turn: Turn): Promise<void> }
interface Deps { secrets: Pick<Secrets, 'get'>; fetch?: typeof fetch; wait?: (ms: number, signal: AbortSignal) => Promise<void>; now?: () => number }

const MAX_REPLY = 20_000, MAX_BODY = 8_000_000;
const sleep = (ms: number, signal: AbortSignal) => delay(ms, undefined, { signal });
const cut = (s: string) => s.length <= MAX_REPLY ? s : `${s.slice(0, MAX_REPLY)}\n[Cut here: the rest is in the app itself]`;
const str = (v: unknown) => typeof v === 'string' ? v : '';

interface Answer { status: number; json: any; retryAfter: number }
async function call(get: typeof fetch, url: string, token: string, signal: AbortSignal, body?: object): Promise<Answer> {
  const r = await get(url, { method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
    headers: { accept: 'application/json', authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json; charset=utf-8' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const raw = await r.text();
  let json: any = null;
  if (raw.length <= MAX_BODY) try { json = JSON.parse(raw); } catch { /* an answer that isn't JSON reads as none */ }
  return { status: r.status, json, retryAfter: Number(r.headers.get('retry-after')) || 0 };
}
// Reading again is free, so a dropped connection or a busy service is read again at the next poll. Sending never repeats.
const readAgain = (e: unknown, signal: AbortSignal) => { if (signal.aborted) throw signal.reason ?? e; return null; };

const MUSE = 'https://api.useapi.net/v1/muse/';
const MUSE_ERRORS: Record<number, string> = {
  401: 'useapi.net refused the token: replace USEAPI_TOKEN in the Helios .env', 402: 'The useapi.net subscription has lapsed', 404: 'useapi.net doesn’t know this Muse account or chat',
  412: 'This week’s Muse allowance is used up', 429: 'Muse is busy. Try again in a minute', 596: 'The Muse account needs attention at useapi.net (a Meta security check or a changed password)',
};
export function createMuse(d: Deps): Outside {
  const get = d.fetch ?? fetch, wait = d.wait ?? sleep, now = d.now ?? Date.now;
  const keys = async () => ({ token: await d.secrets.get('useapi-token'), email: await d.secrets.get('muse-email') });
  return {
    id: 'muse', n: 'Muse', role: 'Meta’s assistant', tool: 'muse.ai', setup: 'Add USEAPI_TOKEN and MUSE_EMAIL to the Helios .env.',
    async ready() { const k = await keys(); return !!(k.token && k.email); },
    async send(text, { state, save, say, signal }) {
      const { token, email } = await keys();
      if (!token || !email) throw new Error('Muse isn’t set up');
      const post = async (path: string, body: object) => {
        const r = await call(get, MUSE + path, token, signal, body).catch(e => { readAgain(e, signal); throw new Error('No answer from useapi.net. The message may have arrived, so Helios didn’t send it twice'); });
        if (r.status === 404 && state.chat) return null;   // the chat was deleted in Muse
        if (r.status < 200 || r.status > 299) throw new Error(MUSE_ERRORS[r.status] ?? `useapi.net answered ${r.status}`);
        return r.json ?? {};
      };
      let chat = state.chat ?? '', last = state.last ?? '';
      if (!chat || !await post(`chats/${encodeURIComponent(chat)}/messages`, { message: text })) {
        delete state.chat; last = '';
        chat = str((await post('chats', { message: text, email }))?.chatId);
        if (!chat) throw new Error('useapi.net’s answer was unreadable');
        await save({ chat, last });
      }
      const until = now() + 30 * 60_000, asked = new Set<string>();
      let failed = 0;
      while (now() < until) {
        await wait(5_000, signal);
        const r = await call(get, `${MUSE}chats/${encodeURIComponent(chat)}`, token, signal).catch(e => readAgain(e, signal));
        if (!r || r.status === 429 || r.status >= 500 && r.status !== 596) { if (r?.retryAfter) await wait(Math.min(r.retryAfter, 120) * 1000, signal); continue; }
        if (r.status !== 200) throw new Error(MUSE_ERRORS[r.status] ?? `useapi.net answered ${r.status}`);
        // Muse asks before it acts on a site or app. Helios never answers for Daniel.
        const pending = Array.isArray(r.json?.pendingApprovals) ? r.json.pendingApprovals : [];
        for (const a of pending) if (str(a?.approvalId) && !asked.has(a.approvalId)) { asked.add(a.approvalId); await say(`I need your permission: ${cut(str(a.title) || str(a.question) || 'an action')}. Answer it in the Muse app and I’ll carry on.`); }
        const all: any[] = Array.isArray(r.json?.messages) ? r.json.messages : [], at = last ? all.findIndex(m => m?.messageId === last) : -1;
        if (pending.length || !['completed', 'interrupted', 'failed'].includes(r.json?.status)) continue;
        const fresh = all.slice(at + 1).filter(m => m?.role === 'assistant');
        // Right after a follow-up the chat can still read as finished with the last turn's answer.
        if (all.at(-1)?.role !== 'assistant' || !fresh.length) { if (r.json.status === 'failed' && ++failed > 2) throw new Error('Muse couldn’t answer'); continue; }
        const files = fresh.reduce((n, m) => n + (Array.isArray(m.files) ? m.files.length : 0), 0);
        const answer = fresh.map(m => str(m.text).trim()).filter(Boolean).join('\n\n');
        await save({ chat, last: str(all.at(-1).messageId) });
        await say(cut([answer, files ? `(${files} ${files === 1 ? 'file' : 'files'} in the Muse app)` : ''].filter(Boolean).join('\n\n') || '(no answer)'));
        return;
      }
      throw new Error('Muse hasn’t answered in 30 minutes. A late answer will be in the Muse app');
    },
  };
}

const SLACK = 'https://slack.com/api/';
const slackOut = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');   // so no typed text pings a channel
const slackIn = (s: string) => s.replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2 ($1)').replace(/<(https?:[^>]+)>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const SLACK_ERRORS: Record<string, string> = {
  invalid_auth: 'Slack refused the token: replace DOT_SLACK_TOKEN in the Helios .env', token_revoked: 'The Slack token was revoked: replace DOT_SLACK_TOKEN in the Helios .env',
  missing_scope: 'The Slack app is missing a permission. ops/README.md lists them', channel_not_found: 'Slack can’t find that channel: check DOT_SLACK_CHANNEL', not_in_channel: 'The Slack app isn’t in that channel: add it there',
  user_not_found: 'Slack can’t find Dot: check DOT_SLACK_USER', cannot_dm_bot: 'This Slack token can’t message Dot directly: use a user token, or set DOT_SLACK_CHANNEL',
};
// With DOT_SLACK_CHANNEL, Helios mentions Dot in that channel and one thread holds the conversation; without it, a direct message.
export function createDot(d: Deps): Outside {
  const get = d.fetch ?? fetch, wait = d.wait ?? sleep, now = d.now ?? Date.now;
  const keys = async () => ({ token: await d.secrets.get('dot-slack-token'), user: await d.secrets.get('dot-slack-user'), channel: await d.secrets.get('dot-slack-channel') });
  return {
    id: 'dot', n: 'Dot', role: 'OpenAI’s assistant', tool: 'Slack', setup: 'Add DOT_SLACK_TOKEN and DOT_SLACK_USER to the Helios .env.',
    async ready() { const k = await keys(); return !!(k.token && k.user); },
    async send(text, { state, save, say, signal }) {
      const { token, user, channel: room } = await keys();
      if (!token || !user) throw new Error('Dot isn’t set up');
      if (!/^[UW][A-Z0-9]{4,20}$/.test(user) || (room && !/^[CG][A-Z0-9]{4,20}$/.test(room))) throw new Error('Slack ids look like U012ABCDEF for Dot and C012ABCDEF for the channel');
      const ok = (r: Answer) => { if (r.json?.ok !== true) throw new Error(SLACK_ERRORS[str(r.json?.error)] ?? `Slack answered ${str(r.json?.error).replace(/[^a-z_]/g, '').slice(0, 40) || r.status}`); return r.json; };
      const post = async (method: string, body: object) => ok(await call(get, SLACK + method, token, signal, body).catch(e => { readAgain(e, signal); throw new Error('No answer from Slack. The message may have arrived, so Helios didn’t send it twice'); }));
      const channel = room || str((await post('conversations.open', { users: user })).channel?.id);
      let thread = room && state.room === room ? state.thread : undefined;
      const write = () => post('chat.postMessage', { channel, text: room ? `<@${user}> ${slackOut(text)}` : slackOut(text), unfurl_links: false, ...(thread ? { thread_ts: thread } : {}) });
      // Slack refused it because the thread was deleted, so nothing was sent: start a new one.
      const sent = str((await write().catch(e => { if (!thread || !(e as Error).message.endsWith('thread_not_found')) throw e; thread = undefined; return write(); })).ts);
      if (!sent) throw new Error('Slack’s answer was unreadable');
      if (room && !thread) await save({ room, thread: sent });
      // Dot can answer in the thread or beside the message, in several messages, and edit one while it writes. A message is
      // read once it has stayed the same for a poll; the turn ends 90 seconds after the last one.
      const q = (o: Record<string, string>) => new URLSearchParams({ channel, limit: '100', ...o });
      const seen = new Map<string, string>(), said = new Map<string, string>(), until = now() + 15 * 60_000;
      let quiet = 0;
      while (now() < until) {
        await wait(5_000, signal);
        const lists: any[] = [];
        let late = 0;
        for (const url of [`conversations.replies?${q({ ts: thread ?? sent, oldest: sent })}`, ...(room ? [] : [`conversations.history?${q({ oldest: sent })}`])]) {
          const r = await call(get, SLACK + url, token, signal).catch(e => readAgain(e, signal));
          if (!r || r.status === 429 || r.status >= 500) { late = Math.max(late, r?.retryAfter ?? 0); continue; }
          if (r.json?.error === 'thread_not_found') {
            if (!thread) continue;
            await save({ room: room! });
            throw new Error('That Slack thread was deleted, so Dot may not have seen this. Your next message starts a new thread');
          }
          lists.push(...(Array.isArray(ok(r).messages) ? r.json.messages : []));
        }
        if (late) await wait(Math.min(late, 120) * 1000, signal);
        const fresh = lists.filter(m => m?.user === user && Number(m.ts) > Number(sent) && str(m.text).trim()).sort((a, b) => Number(a.ts) - Number(b.ts));
        for (const m of fresh) {
          if (said.get(m.ts) === m.text) continue;
          quiet = now();
          if (seen.get(m.ts) !== m.text) { seen.set(m.ts, m.text); continue; }
          const edited = said.has(m.ts);
          said.set(m.ts, m.text);
          await say(cut(`${edited ? 'Edited: ' : ''}${slackIn(m.text)}`));
        }
        if (said.size && [...seen].every(([ts, v]) => said.get(ts) === v) && now() - quiet > 90_000) return;
      }
      if (!said.size) throw new Error('Dot hasn’t answered in 15 minutes. A late answer will be in Slack');
    },
  };
}

// Which Muse chat or Slack thread continues each Helios conversation. Only ids; the words are in the Comms files.
export function createOutsideState(vault: Pick<Vault, 'resolve'>) {
  const FILE = 'System/Comms/outside.json';
  const serial = createQueue();
  const read = async (): Promise<Record<string, Record<string, string>>> => {
    const raw = await readFile(await vault.resolve(FILE), 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw e; });
    try { const v = raw ? JSON.parse(raw) : {}; return v && typeof v === 'object' ? v : {}; } catch { return {}; }
  };
  return {
    get: async (key: string) => ({ ...(await read())[key] }),
    set: (key: string, value: Record<string, string>) => serial(async () => {
      const all = await read(), file = await vault.resolve(FILE);
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await writeAtomic(file, JSON.stringify({ ...all, [key]: value }, null, 2));
    }),
  };
}
