import { createHash, randomBytes } from 'node:crypto';
import type { Secrets } from '../secrets.ts';
import { writeMetrics } from '../projects.ts';
import { NeedsSignIn, timeoutSignal, type ConnectorDef } from './base.ts';

// Etsy Open API v3, read only (shops_r transactions_r): orders and revenue for the last 30 days onto the print shop's
// project. The app keystring is Daniel's, in .env as ETSY_CLIENT ({"keystring"}); tokens as ETSY_TOKENS.
const SCOPE = 'shops_r transactions_r', API = 'https://openapi.etsy.com/v3/application';
export class EtsyError extends Error { status: number; constructor(m: string, status = 400) { super(m); this.status = status; } }

export function createEtsy(o: { secrets: Secrets; fetch?: typeof fetch; redirectUri: string; now?: () => number }) {
  const get = o.fetch ?? fetch, now = o.now ?? Date.now;
  const pending = new Map<string, { verifier: string; expires: number }>();
  async function keystring() {
    const raw = await o.secrets.get('etsy-client'), k = raw ? JSON.parse(raw).keystring : null;
    if (typeof k !== 'string' || !k) throw new NeedsSignIn({ need: 'Needs the Etsy app keystring in the Helios .env as ETSY_CLIENT' });
    return k as string;
  }
  async function exchange(params: Record<string, string>) {
    const r = await get('https://api.etsy.com/v3/public/oauth/token', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: await keystring(), ...params }).toString() });
    const j: any = await r.json().catch(() => null);
    if (r.status === 400 || r.status === 401) throw new NeedsSignIn();
    if (!r.ok || typeof j?.access_token !== 'string' || typeof j?.refresh_token !== 'string' || !Number.isFinite(j?.expires_in)) throw new Error('Etsy sign-in failed');
    const t = { access: j.access_token as string, refresh: j.refresh_token as string, expires: now() + j.expires_in * 1000 };
    await o.secrets.set('etsy-tokens', JSON.stringify(t));
    return t;
  }
  async function token() {
    const raw = await o.secrets.get('etsy-tokens'), t = raw ? JSON.parse(raw) : null;
    if (!t?.refresh) throw new NeedsSignIn({ need: 'Connect Etsy in Connectors' });
    return now() < t.expires - 60_000 ? t.access as string : (await exchange({ grant_type: 'refresh_token', refresh_token: t.refresh })).access;
  }
  return {
    async connect(): Promise<string> {
      const state = randomBytes(24).toString('base64url'), verifier = randomBytes(32).toString('base64url');
      for (const [s, p] of pending) if (p.expires <= now()) pending.delete(s);
      pending.set(state, { verifier, expires: now() + 10 * 60_000 });
      const url = new URL('https://www.etsy.com/oauth/connect');
      url.search = new URLSearchParams({ response_type: 'code', client_id: await keystring(), redirect_uri: o.redirectUri, scope: SCOPE, state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }).toString();
      return url.href;
    },
    async callback(params: URLSearchParams): Promise<void> {
      const state = params.get('state') ?? '', p = pending.get(state); pending.delete(state);
      if (!p || p.expires <= now() || params.has('error') || !params.get('code')) throw new EtsyError('Invalid Etsy callback');
      await exchange({ grant_type: 'authorization_code', redirect_uri: o.redirectUri, code: params.get('code')!, code_verifier: p.verifier });
    },
    definition: {
      id: 'etsy', name: 'Etsy', logo: 'Et', what: 'Print shop orders and revenue', pillars: ['Projects'], tier: 'cloud', access: 'Read only', every: 'daily 06:30',
      async sync({ vault, signal }) {
        const headers = { 'x-api-key': await keystring(), authorization: `Bearer ${await token()}` };
        const call = async (path: string) => {
          const r = await get(`${API}${path}`, { signal: timeoutSignal(signal, 30_000), redirect: 'error', headers });
          if (r.status === 401 || r.status === 403) throw new NeedsSignIn();
          if (!r.ok) throw new Error(`Etsy answered ${r.status}`);
          return r.json() as Promise<any>;
        };
        const me = await call('/users/me');
        if (!Number.isFinite(me?.shop_id)) throw new NeedsSignIn({ need: 'This Etsy account has no shop' });
        const since = Math.floor((now() - 30 * 864e5) / 1000), list: any[] = [];
        let count = 0;
        // ponytail: 20 pages of 100 is 2,000 orders in 30 days; raise the cap if the shop ever gets there.
        for (let page = 0; page < 20; page++) {
          const receipts = await call(`/shops/${me.shop_id}/receipts?min_created=${since}&limit=100&offset=${page * 100}`);
          const results = Array.isArray(receipts?.results) ? receipts.results : [];
          count = Number(receipts?.count) || 0;
          list.push(...results);
          if (!results.length || list.length >= count) break;
        }
        const revenue = list.reduce((s: number, r: any) => s + (Number(r?.grandtotal?.amount) || 0) / (Number(r?.grandtotal?.divisor) || 100), 0);
        await writeMetrics(vault, 'etsy', { orders30d: count || list.length, revenue30d: Math.round(revenue * 100) / 100 });
      },
    } satisfies ConnectorDef,
  };
}
export type Etsy = ReturnType<typeof createEtsy>;
