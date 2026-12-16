import { createHash, randomBytes } from 'node:crypto';
import type { Secrets } from '../secrets.ts';
import { NeedsSignIn } from '../connectors/base.ts';
export { NeedsSignIn } from '../connectors/base.ts';

export const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/calendar.events'];
// Asked for at sign-in but never required: without them only the YouTube Analytics connector needs a reconnect.
export const YOUTUBE_SCOPES = ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'];
// Also optional: without it Calendar still syncs, but the calendar picker asks for a reconnect.
export const CALENDAR_LIST_SCOPES = ['https://www.googleapis.com/auth/calendar.calendarlist.readonly'];
// Optional Drive reads and access to files Helios creates for Slides.
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive.file'];
export class OAuthError extends Error {
  status: number;
  constructor(message = 'Google OAuth unavailable', status = 503) { super(message); this.name = 'OAuthError'; this.status = status; }
}
interface Options { secrets: Secrets; fetch?: typeof fetch; now?: () => number; redirectUri?: string; enabled?: boolean }
interface Pending { verifier: string; expires: number; binding: string; client: { id: string; secret: string }; exchanging?: boolean }
const unavailable = () => new OAuthError();
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 16_384 && !/[\x00-\x1f\x7f]/.test(value);

export function createGoogleOAuth(options: Options) {
  const now = options.now ?? Date.now, fetcher = options.fetch ?? fetch;
  const redirectUri = options.redirectUri ?? 'http://127.0.0.1:4100/oauth/google/callback';
  const redirect = new URL(redirectUri);
  if (redirect.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(redirect.hostname) || redirect.pathname !== '/oauth/google/callback' || redirect.search || redirect.hash || redirect.username || redirect.password) throw new OAuthError('Invalid Google redirect URI');
  const pending = new Map<string, Pending>();
  const controllers = new Set<AbortController>();
  let cached: { token: string; expires: number } | undefined;
  let refreshing: { generation: number; promise: Promise<void> } | undefined, generation = 0, closed = false;
  let mutations: Promise<unknown> = Promise.resolve();
  const enabled = () => { if (closed || options.enabled === false) throw unavailable(); };
  const secretGet = async (key: string) => { enabled(); try { const value = await options.secrets.get(key); enabled(); return value; } catch { throw unavailable(); } };
  const client = async () => {
    try {
      const raw = await secretGet('google-client');
      if (!raw) throw new Error();
      const json = JSON.parse(raw), entry = json.installed ?? json.web;
      if (!entry || !text(entry.client_id) || !text(entry.client_secret)) throw new Error();
      return { id: entry.client_id as string, secret: entry.client_secret as string };
    } catch { throw new OAuthError('Google client configuration unavailable'); }
  };
  const exchange = async (body: URLSearchParams, requireScopes: boolean) => {
    const controller = new AbortController(); controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 15_000); timeout.unref();
    try {
      const response = await fetcher('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal: controller.signal, redirect: 'error' });
      let size = 0; const chunks: Uint8Array[] = [];
      if (!response.body) throw unavailable();
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.length; if (size > 65_536) { controller.abort(); void reader.cancel().catch(() => {}); throw unavailable(); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!response.ok) { if (json?.error === 'invalid_grant') throw new NeedsSignIn(); throw unavailable(); }
      if (!text(json.access_token) || json.token_type !== 'Bearer' || !Number.isFinite(json.expires_in) || json.expires_in <= 60 || json.expires_in > 31_536_000) throw unavailable();
      if (requireScopes || json.scope !== undefined) {
        if (typeof json.scope !== 'string' || !GOOGLE_SCOPES.every(scope => json.scope.split(' ').includes(scope))) throw new OAuthError('Google permissions incomplete', 409);
      }
      if (json.refresh_token !== undefined && !text(json.refresh_token)) throw unavailable();
      return { token: json.access_token as string, expires: now() + json.expires_in * 1000, refresh: json.refresh_token as string | undefined };
    } catch (e) { if (e instanceof OAuthError || e instanceof NeedsSignIn) throw e; throw unavailable(); }
    finally { clearTimeout(timeout); controllers.delete(controller); }
  };
  const save = (result: Awaited<ReturnType<typeof exchange>>, refreshGeneration?: number, checkFlow?: () => void) => {
    const work = mutations.then(async () => {
      enabled();
      checkFlow?.();
      if (refreshGeneration !== undefined && refreshGeneration !== generation) return;
      const publishing = refreshGeneration ?? ++generation;
      if (refreshGeneration === undefined) cached = undefined;
      if (result.refresh) {
        try { await options.secrets.set('google-refresh', result.refresh); } catch { throw unavailable(); }
      }
      enabled();
      if (publishing !== generation) return;
      cached = { token: result.token, expires: result.expires };
    });
    mutations = work.catch(() => {});
    return work;
  };
  return {
    redirectUri,
    async connect(binding: string): Promise<string> {
      enabled(); if (!binding) throw new OAuthError('Invalid Google initiation', 400);
      const credentials = await client(); enabled();
      for (const [state, flow] of pending) if (flow.binding === binding || (!flow.exchanging && flow.expires <= now())) pending.delete(state);
      if (pending.size >= 32) throw new OAuthError('Too many Google sign-in attempts', 429);
      const state = randomBytes(32).toString('base64url'), verifier = randomBytes(32).toString('base64url');
      pending.set(state, { verifier, expires: now() + 10 * 60_000, binding, client: credentials });
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search = new URLSearchParams({ client_id: credentials.id, redirect_uri: redirectUri, response_type: 'code', scope: [...GOOGLE_SCOPES, ...YOUTUBE_SCOPES, ...CALENDAR_LIST_SCOPES, ...DRIVE_SCOPES].join(' '), access_type: 'offline', prompt: 'consent', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }).toString();
      return url.href;
    },
    async callback(params: URLSearchParams): Promise<void> {
      enabled(); const state = params.get('state') ?? '', flow = pending.get(state);
      if (!flow || flow.exchanging) throw new OAuthError('Invalid Google callback', 400);
      flow.exchanging = true;
      try {
        if (flow.expires <= now() || params.getAll('state').length !== 1 || params.getAll('code').length !== 1 || params.has('error') || !text(params.get('code'))) throw new OAuthError('Invalid Google callback', 400);
        const result = await exchange(new URLSearchParams({ client_id: flow.client.id, client_secret: flow.client.secret, code: params.get('code')!, code_verifier: flow.verifier, redirect_uri: redirectUri, grant_type: 'authorization_code' }), true);
        enabled(); if (!result.refresh) throw new NeedsSignIn();
        await save(result, undefined, () => {
          if (pending.get(state) !== flow) throw new OAuthError('Google sign-in superseded', 409);
        });
      } finally { pending.delete(state); }
    },
    async googleToken(): Promise<string> {
      while (true) {
        enabled(); if (cached && now() < cached.expires - 60_000) return cached.token;
        if (!refreshing || refreshing.generation !== generation) {
          const attempt = { generation, promise: Promise.resolve() };
          attempt.promise = (async () => {
            await mutations; enabled(); if (attempt.generation !== generation) return;
            const refresh = await secretGet('google-refresh');
            if (attempt.generation !== generation) return;
            if (!refresh) throw new NeedsSignIn();
            const credentials = await client(); enabled(); if (attempt.generation !== generation) return;
            await save(await exchange(new URLSearchParams({ client_id: credentials.id, client_secret: credentials.secret, refresh_token: refresh, grant_type: 'refresh_token' }), false), attempt.generation);
          })().finally(() => { if (refreshing === attempt) refreshing = undefined; });
          refreshing = attempt;
        }
        const attempt = refreshing;
        try { await attempt.promise; } catch (e) { enabled(); if (attempt.generation === generation) throw e; }
      }
    },
    invalidate() { generation++; cached = undefined; },
    close() { closed = true; generation++; pending.clear(); cached = undefined; for (const controller of controllers) controller.abort(); },
  };
}
export type GoogleOAuth = ReturnType<typeof createGoogleOAuth>;
