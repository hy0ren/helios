import { XMLParser } from 'fast-xml-parser';

export interface Headline { source: string; title: string; link: string; published: string }
export const FEEDS = [
  { source: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { source: 'NPR News', url: 'https://feeds.npr.org/1001/rss.xml' },
  { source: 'PBS NewsHour', url: 'https://www.pbs.org/newshour/feeds/rss/headlines' },
];
const parser = new XMLParser({ ignoreAttributes: true, processEntities: true, htmlEntities: true });
const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const text = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';

// One feed's items from RSS 2.0 XML. Anything that isn't RSS (an HTML error page) throws.
export function parseFeed(xml: string, source: string, since: number, now: number): Headline[] {
  if (/<!DOCTYPE|<html/i.test(xml.slice(0, 1000))) throw new Error('Not a feed');
  const items = parser.parse(xml)?.rss?.channel?.item;
  if (items === undefined) throw new Error('Not a feed');
  return (Array.isArray(items) ? items : [items]).slice(0, 100).flatMap((i: any) => {
    const title = text(i?.title), link = text(i?.link), when = Date.parse(text(i?.pubDate));
    if (!title || !/^https?:\/\//.test(link) || !Number.isFinite(when) || when < since || when > now + 5 * 60_000) return [];
    return [{ source, title: title.slice(0, 300), link, published: new Date(when).toISOString() }];
  });
}

// Last 24 hours from all three feeds; a dead feed is skipped, duplicates collapse to the first seen.
export async function headlines(o: { fetch?: typeof fetch; now?: number } = {}): Promise<Headline[]> {
  const now = o.now ?? Date.now(), since = now - 24 * 3600_000;
  const results = await Promise.allSettled(FEEDS.map(async f => {
    const r = await (o.fetch ?? fetch)(f.url, { redirect: 'follow', signal: AbortSignal.timeout(20_000) });
    const body = await r.text(); if (!r.ok || body.length > 2_000_000) throw new Error('Feed unavailable');
    return parseFeed(body, f.source, since, now);
  }));
  const seen = new Set<string>(), out: Headline[] = [];
  for (const item of results.flatMap(r => r.status === 'fulfilled' ? r.value : []).sort((a, b) => b.published.localeCompare(a.published))) {
    const key = norm(item.title); if (seen.has(key)) continue; seen.add(key); out.push(item);
  }
  return out;
}
