// Published regional benchmarks, never individual listings or financial accounts.
import { parseCsv } from './linkedin.ts';

type Geo = 'city' | 'county' | 'metro';
type Key = 'home' | 'condo' | 'rent' | 'apartmentRent';
export interface Point { date: string; value: number }
interface Region { id: string; name: string; geo: Geo; regionId: string; match: string; state: string; scope: string }
export const REGIONS: Region[] = [
  { id: 'irvine', name: 'Irvine', geo: 'city', regionId: '52650', match: 'Irvine', state: 'CA', scope: 'Irvine city, California' },
  { id: 'orange-county', name: 'Orange County', geo: 'county', regionId: '1286', match: 'Orange County', state: 'CA', scope: 'Orange County, California; includes Irvine' },
  { id: 'new-york', name: 'New York', geo: 'metro', regionId: '394913', match: 'New York, NY', state: 'NY', scope: 'New York–Newark–Jersey City metro, NY–NJ–PA' },
  { id: 'los-angeles', name: 'Los Angeles', geo: 'metro', regionId: '753899', match: 'Los Angeles, CA', state: 'CA', scope: 'Los Angeles–Long Beach–Anaheim metro; includes Orange County' },
  { id: 'san-francisco', name: 'San Francisco', geo: 'metro', regionId: '395057', match: 'San Francisco, CA', state: 'CA', scope: 'San Francisco metro, California' },
  { id: 'silicon-valley', name: 'Silicon Valley', geo: 'metro', regionId: '395059', match: 'San Jose, CA', state: 'CA', scope: 'San Jose–Sunnyvale–Santa Clara metro proxy; excludes the Peninsula in the San Francisco metro' },
  { id: 'austin', name: 'Greater Austin', geo: 'metro', regionId: '394355', match: 'Austin, TX', state: 'TX', scope: 'Austin metro, Texas; includes Round Rock and San Marcos' },
  { id: 'seattle', name: 'Greater Seattle', geo: 'metro', regionId: '395078', match: 'Seattle, WA', state: 'WA', scope: 'Seattle–Tacoma–Bellevue metro, Washington' },
];
const BASE = 'https://files.zillowstatic.com/research/public_csvs/', DAY = 86400e3;
const kinds: Record<Key, string> = { home: 'Typical home value', condo: 'Typical condo/co-op value', rent: 'All rental types', apartmentRent: 'Multifamily apartment asking rent' };
export const FILES = (['metro', 'county', 'city'] as const).flatMap(geo => (['home', 'condo', 'rent', ...(geo === 'metro' ? ['apartmentRent'] as const : [])] as Key[]).map(key => {
  const prefix = geo[0].toUpperCase() + geo.slice(1), tail = key === 'home' ? 'zhvi_uc_sfrcondo_tier_0.33_0.67_sm_sa_month' : key === 'condo' ? 'zhvi_uc_condo_tier_0.33_0.67_sm_sa_month' : key === 'rent' ? 'zori_uc_sfrcondomfr_sm_month' : 'zori_uc_mfr_sm_month';
  return { id: geo + ({ home: 'Homes', condo: 'Condos', rent: 'Rent', apartmentRent: 'Apartments' }[key]), geo, key, url: `${BASE}${key === 'home' || key === 'condo' ? 'zhvi' : 'zori'}/${prefix}_${tail}.csv` };
}));
type File = typeof FILES[number];
const month = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
export function summarize(points: Point[]) {
  const last = points.at(-1), at = (ago: number) => last ? points.find(p => month(p.date) === month(last.date) - ago)?.value : undefined;
  const change = (before: number | undefined) => last && before ? (last.value / before - 1) * 100 : null;
  return { value: last?.value ?? null, date: last?.date ?? null, mom: change(at(1)), yoy: change(at(12)), points };
}

export function createRealEstate(d: { fetch?: typeof fetch; now?: () => number } = {}) {
  const get = d.fetch ?? fetch, now = d.now ?? Date.now;
  const cache = new Map<string, { next: number; rows: Map<string, { points: Point[]; fetchedAt: string }>; failed: Set<string> }>();
  let pending: Promise<ReturnType<typeof result>> | undefined;
  async function read(file: File, deadline: AbortSignal) {
    const targets = REGIONS.filter(r => r.geo === file.geo), found = new Map<string, Point[]>();
    const r = await get(file.url, { headers: { 'user-agent': 'Helios/1.0 (regional housing dashboard)' }, redirect: 'error', signal: AbortSignal.any([deadline, AbortSignal.timeout(15000)]) });
    if (!r.ok || !r.body) throw new Error('Housing data unavailable');
    const reader = r.body.getReader(), decoder = new TextDecoder();
    let buffer = '', bytes = 0, header: string[] | undefined, dates: { date: string; i: number }[] = [];
    const consume = (line: string) => {
      const row = parseCsv(line)[0]; if (!row?.length) return;
      if (!header) {
        header = row; header[0] = header[0].replace(/^\uFEFF/, '');
        if (!['RegionID', 'RegionName', 'RegionType', 'StateName'].every(k => header!.includes(k))) throw new Error('Housing schema changed');
        dates = header.flatMap((date, i) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date ? [{ date, i }] : []);
        if (!dates.length || new Set(dates.map(x => x.date.slice(0, 7))).size !== dates.length) throw new Error('Housing dates changed');
        return;
      }
      const target = targets.find(t => t.regionId === row[header!.indexOf('RegionID')]); if (!target) return;
      if (row.length !== header.length || row[header.indexOf('RegionName')] !== target.match || row[header.indexOf('StateName')] !== target.state || row[header.indexOf('RegionType')] !== (target.geo === 'metro' ? 'msa' : target.geo) || found.has(target.id)) throw new Error('Housing region changed');
      const points = dates.flatMap(({ date, i }) => { const value = row[i]?.trim() ? Number(row[i]) : NaN; return Number.isFinite(value) && value > 0 && Date.parse(date) <= now() ? [{ date, value }] : []; }).sort((a, b) => a.date.localeCompare(b.date));
      if (points.length) found.set(target.id, points);
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) { buffer += decoder.decode(); if (buffer) consume(buffer); break; }
        bytes += value.length; if (bytes > 64 * 1024 * 1024) throw new Error('Housing file too large');
        buffer += decoder.decode(value, { stream: true });
        let at; while ((at = buffer.indexOf('\n')) >= 0) { consume(buffer.slice(0, at)); buffer = buffer.slice(at + 1); if (found.size === targets.length) return found; }
        if (buffer.length > 256 * 1024) throw new Error('Housing record too large');
      }
      if (!header) throw new Error('Housing data unavailable'); return found;
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }
  async function load(file: File, deadline: AbortSignal) {
    let hit = cache.get(file.id);
    if (hit && now() < hit.next) return;
    if (!hit) { hit = { next: 0, rows: new Map(), failed: new Set() }; cache.set(file.id, hit); }
    const targets = REGIONS.filter(r => r.geo === file.geo); hit.failed = new Set(targets.map(r => r.id));
    try {
      const rows = await read(file, deadline);
      for (const [id, points] of rows) {
        const old = hit.rows.get(id); if (old && points.at(-1)!.date < old.points.at(-1)!.date) continue;
        hit.rows.set(id, { points, fetchedAt: new Date(now()).toISOString() }); hit.failed.delete(id);
      }
    } catch { /* the selected last-good rows remain available */ }
    hit.next = now() + (hit.failed.size ? 3600e3 : DAY);
  }
  function metric(region: Region, key: Key) {
    const file = FILES.find(f => f.geo === region.geo && f.key === key); if (!file) return null;
    const hit = cache.get(file.id), kept = hit?.rows.get(region.id), values = summarize(kept?.points ?? []);
    return { ...values, kind: kinds[key], source: 'Zillow Research', url: file.url, status: kept ? hit?.failed.has(region.id) ? 'stale' : 'ok' : 'unavailable', fetchedAt: kept?.fetchedAt ?? null, outdated: !!values.date && now() - Date.parse(values.date) > 120 * DAY };
  }
  function result() {
    return { source: 'Zillow Research', checkedAt: new Date(now()).toISOString(), regions: REGIONS.map(r => ({ id: r.id, name: r.name, geography: r.geo, scope: r.scope, home: metric(r, 'home')!, condo: metric(r, 'condo')!, rent: metric(r, 'rent')!, apartmentRent: metric(r, 'apartmentRent') })) };
  }
  return { view() {
    if (pending) return pending;
    const work = async () => { let i = 0; const deadline = AbortSignal.timeout(30000); await Promise.all([0, 1].map(async () => { while (i < FILES.length) await load(FILES[i++], deadline); })); return result(); };
    pending = work().finally(() => { pending = undefined; }); return pending;
  } };
}
