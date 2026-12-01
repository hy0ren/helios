import { randomBytes } from 'node:crypto';
import type { Secrets } from '../secrets.ts';
import type { ConnectorCache } from '../connector-cache.ts';
import type { Activity, Sport } from '../training.ts';
import { NeedsSignIn, timeoutSignal, type ConnectorDef } from './base.ts';

// Strava, read only (activity:read_all). The app's client id/secret are Daniel's, in .env as STRAVA_CLIENT
// ({"client_id","client_secret"}); the OAuth tokens as `strava-tokens`. Never in the vault, logs or URLs we keep.
const SCOPE = 'activity:read_all', PAGES = 5;
const SPORT: Record<string, Sport> = { Run: 'Run', TrailRun: 'Run', VirtualRun: 'Run', Ride: 'Bike', VirtualRide: 'Bike', GravelRide: 'Bike', MountainBikeRide: 'Bike', EBikeRide: 'Bike', Swim: 'Swim' };
export class StravaError extends Error { status: number; constructor(m: string, status = 400) { super(m); this.status = status; } }

export function createStrava(o: { secrets: Secrets; cache: Pick<ConnectorCache, 'putActivities'>; fetch?: typeof fetch; redirectUri: string; now?: () => number }) {
  const get = o.fetch ?? fetch, now = o.now ?? Date.now;
  const pending = new Map<string, number>();
  async function client() {
    const raw = await o.secrets.get('strava-client');
    const c = raw ? JSON.parse(raw) : null;
    if (!c || typeof c.client_id !== 'string' && typeof c.client_id !== 'number' || typeof c.client_secret !== 'string') throw new NeedsSignIn({ need: 'Needs the Strava app’s client id and secret in the Helios .env as STRAVA_CLIENT' });
    return { id: String(c.client_id), secret: c.client_secret as string };
  }
  async function exchange(params: Record<string, string>) {
    const c = await client();
    const r = await get('https://www.strava.com/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'error', signal: AbortSignal.timeout(30_000),
      body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...params }).toString() });
    const j: any = await r.json().catch(() => null);
    if (r.status === 400 || r.status === 401) throw new NeedsSignIn();
    if (!r.ok || typeof j?.access_token !== 'string' || typeof j?.refresh_token !== 'string' || !Number.isFinite(j?.expires_at)) throw new Error('Strava sign-in failed');
    const t = { access: j.access_token as string, refresh: j.refresh_token as string, expires: j.expires_at * 1000 };
    await o.secrets.set('strava-tokens', JSON.stringify(t));
    return t;
  }
  async function token(): Promise<string> {
    const raw = await o.secrets.get('strava-tokens'), t = raw ? JSON.parse(raw) : null;
    if (!t?.refresh) throw new NeedsSignIn({ need: 'Connect Strava in Connectors' });
    return now() < t.expires - 60_000 ? t.access : (await exchange({ grant_type: 'refresh_token', refresh_token: t.refresh })).access;
  }

  return {
    async connect(): Promise<string> {
      const c = await client(), state = randomBytes(24).toString('base64url');
      for (const [s, exp] of pending) if (exp <= now()) pending.delete(s);
      pending.set(state, now() + 10 * 60_000);
      const url = new URL('https://www.strava.com/oauth/authorize');
      url.search = new URLSearchParams({ client_id: c.id, redirect_uri: o.redirectUri, response_type: 'code', approval_prompt: 'auto', scope: SCOPE, state }).toString();
      return url.href;
    },
    async callback(params: URLSearchParams): Promise<void> {
      const state = params.get('state') ?? '', exp = pending.get(state); pending.delete(state);
      if (!exp || exp <= now() || params.has('error') || !params.get('code')) throw new StravaError('Invalid Strava callback');
      if (!(params.get('scope') ?? '').split(',').includes(SCOPE)) throw new StravaError('Strava needs “View data about your private activities” to read your activities', 409);
      await exchange({ grant_type: 'authorization_code', code: params.get('code')! });
    },
    definition: {
      id: 'strava', name: 'Strava', logo: 'St', what: 'Runs, rides and swims, and kudos', pillars: ['Wellness'], tier: 'local', access: 'Read only', every: 'every 1h',
      async sync({ signal }) {
        const at = await token(), after = Math.floor((now() - 365 * 864e5) / 1000), rows: Activity[] = [];
        for (let page = 1; page <= PAGES; page++) {
          const r = await get(`https://www.strava.com/api/v3/athlete/activities?per_page=100&page=${page}&after=${after}`, { signal: timeoutSignal(signal, 30_000), redirect: 'error', headers: { authorization: `Bearer ${at}` } });
          if (r.status === 401 || r.status === 403) throw new NeedsSignIn();
          if (!r.ok) throw new Error(`Strava answered ${r.status}`);
          const list = await r.json() as any[];
          if (!Array.isArray(list) || !list.length) break;
          for (const a of list) if (Number.isFinite(a?.id) && typeof a.start_date === 'string')
            rows.push({ id: String(a.id), source: 'strava', sport: SPORT[a.sport_type ?? a.type] ?? 'Other', start: a.start_date, distM: Number(a.distance) || 0, durS: Number(a.moving_time) || 0, kudos: Number(a.kudos_count) || 0 });
        }
        o.cache.putActivities('strava', rows);
      },
    } satisfies ConnectorDef,
  };
}
export type Strava = ReturnType<typeof createStrava>;
