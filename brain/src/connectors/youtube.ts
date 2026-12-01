import { writeMetrics } from '../projects.ts';
import { NeedsSignIn, timeoutSignal, type ConnectorDef } from './base.ts';

// YouTube Data + Analytics, read only, through the Phase 3 Google sign-in (its optional YouTube scopes).
const NEED = { need: 'Reconnect Google in Connectors to allow YouTube Analytics' };
export function createYoutube(o: { token: () => Promise<string>; fetch?: typeof fetch; now?: () => Date }) {
  const get = o.fetch ?? fetch;
  const definition: ConnectorDef = {
    id: 'youtube', name: 'YouTube Analytics', logo: 'YT', what: 'Channel views and subscribers', pillars: ['Projects'], tier: 'cloud', access: 'Read only', every: 'daily 06:45',
    async sync({ vault, signal }) {
      const headers = { authorization: `Bearer ${await o.token()}` };
      const call = async (url: string) => {
        const r = await get(url, { signal: timeoutSignal(signal, 30_000), redirect: 'error', headers });
        if (r.status === 401 || r.status === 403) throw new NeedsSignIn(NEED);
        if (!r.ok) throw new Error(`YouTube answered ${r.status}`);
        return r.json() as Promise<any>;
      };
      const stats = (await call('https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true')).items?.[0]?.statistics;
      if (!stats) throw new NeedsSignIn({ need: 'This Google account has no YouTube channel' });
      const end = o.now?.() ?? new Date(), start = new Date(+end - 29 * 864e5), d = (x: Date) => x.toISOString().slice(0, 10);
      const report = await call(`https://youtubeanalytics.googleapis.com/v2/reports?ids=channel%3D%3DMINE&startDate=${d(start)}&endDate=${d(end)}&metrics=views`);
      await writeMetrics(vault, 'youtube', { subscribers: Number(stats.subscriberCount) || 0, views: Number(stats.viewCount) || 0, views30d: Number(report?.rows?.[0]?.[0]) || 0 });
    },
  };
  return { definition };
}
