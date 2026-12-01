import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import webpush from 'web-push';
import type { Secrets } from './secrets.ts';
import type { HeliosEvent } from './log.ts';

export interface PushSubscription { endpoint: string; keys: { p256dh: string; auth: string } }
type Send = (sub: PushSubscription, payload: string, vapid: { publicKey: string; privateKey: string }) => Promise<number>;

// Things that need Daniel, finished jobs and warnings reach the phone; plain info waits in Notifications.
const PUSHED = new Set(['need', 'done', 'warn']);

const realSend = (subject: string): Send => async (sub, payload, vapid) => {
  try { return (await webpush.sendNotification(sub, payload, { vapidDetails: { subject, ...vapid }, TTL: 12 * 3600 })).statusCode; }
  catch (e) { return (e as { statusCode?: number }).statusCode ?? 0; }
};

function valid(s: any): s is PushSubscription {
  return !!s && typeof s === 'object' && !Array.isArray(s) && Object.keys(s).every(k => ['endpoint', 'keys', 'expirationTime'].includes(k))
    && typeof s.endpoint === 'string' && s.endpoint.length <= 1000 && /^https:\/\//.test(s.endpoint)
    && !!s.keys && typeof s.keys.p256dh === 'string' && typeof s.keys.auth === 'string' && s.keys.p256dh.length <= 200 && s.keys.auth.length <= 100;
}

export function createPush(d: { secrets: Secrets; dataDir: string; subject?: string; send?: Send }) {
  const file = join(d.dataDir, 'push.json'), send = d.send ?? realSend(d.subject ?? 'mailto:helios@localhost');
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const r = chain.then(fn); chain = r.catch(() => {}); return r; };

  // VAPID keys live in the repo's .env (VAPID), made on first use.
  // Memoized so two first calls can't each generate and save a different pair.
  let keys: Promise<{ publicKey: string; privateKey: string }> | undefined;
  const vapid = () => (keys ??= loadVapid().catch(e => { keys = undefined; throw e; }));
  async function loadVapid(): Promise<{ publicKey: string; privateKey: string }> {
    const saved = await d.secrets.get('vapid');
    if (saved) return JSON.parse(saved);
    const made = webpush.generateVAPIDKeys();
    await d.secrets.set('vapid', JSON.stringify(made));
    return made;
  }
  const load = async (): Promise<PushSubscription[]> => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return []; } };
  const save = async (subs: PushSubscription[]) => {
    const tmp = `${file}.tmp-${randomUUID()}`;
    try {
      await writeFile(tmp, JSON.stringify(subs), { flag: 'wx', mode: 0o600 });
      await rename(tmp, file);
    } catch (e) { await unlink(tmp).catch(() => {}); throw e; }
  };

  async function subscribe(s: unknown): Promise<void> {
    if (!valid(s)) throw new Error('Invalid push subscription');
    const sub = { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
    await serial(async () => { const subs = (await load()).filter(x => x.endpoint !== sub.endpoint); subs.push(sub); await save(subs); });
  }

  async function notify(e: HeliosEvent): Promise<void> {
    if (e.type !== 'notify' || !e.tone || !PUSHED.has(e.tone)) return;
    const payload = JSON.stringify({ title: e.title, body: e.detail ?? '', url: e.link ? `#/${e.link[0]}/${e.link[1]}` : '#/command/inbox' });
    const subs = await load();
    if (!subs.length) return;
    const keys = await vapid();
    const results = await Promise.all(subs.map(s => send(s, payload, keys)));
    // 404/410: that phone unsubscribed or the subscription expired. Drop it; the others are untouched.
    const gone = new Set(subs.filter((_, i) => results[i] === 404 || results[i] === 410).map(s => s.endpoint));
    if (gone.size) await serial(async () => save((await load()).filter(s => !gone.has(s.endpoint))));
  }

  return { publicKey: async () => (await vapid()).publicKey, subscribe, notify };
}
export type Push = ReturnType<typeof createPush>;
