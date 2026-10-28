import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuotes, quotes } from '../src/connectors/markets.ts';
import { headlines, FEEDS } from '../src/connectors/news.ts';

const CSV = 'Symbol,Date,Time,Open,High,Low,Close,Prev\n^SPX,2026-10-27,22:00:00,5800,5850,5790,5843.2,5800\nXAUUSD,2026-10-27,22:00:00,2700,2710,2690,2716.2,2700\nFOO.US,N/D,N/D,N/D,N/D,N/D,N/D,N/D\n';

test('a quote row marked N/D is skipped; percentages use the previous close', async () => {
  const q = parseQuotes(CSV, '2026-10-28');
  assert.deepEqual(q.map(x => [x.sym, x.pct]), [['^spx', 0.74], ['xauusd', 0.6]]);
  let url = ''; await quotes(['VTI.us'], { fetch: async u => { url = String(u); return new Response(CSV, { headers: { 'content-type': 'text/csv' } }); }, today: '2026-10-28' });
  assert.match(url, /s=%5Espx,%5Endq,%5Edji,xauusd,vti\.us&f=sd2t2ohlcp&h&e=csv/);
});

test("Stooq's HTML bot check is unavailable data, never a 0% move", async () => {
  await assert.rejects(quotes([], { fetch: async () => new Response('<html>verify you are human</html>', { headers: { 'content-type': 'text/html' } }) }), /Quotes unavailable/);
  assert.throws(() => parseQuotes('<!DOCTYPE html>', '2026-10-28'), /Quotes unavailable/);
});

const now = Date.parse('2026-10-28T12:00:00Z');
const rss = (items: [string, string][]) => `<?xml version="1.0"?><rss><channel>${items.map(([t, d]) => `<item><title>${t}</title><link>https://example.test/${encodeURIComponent(t)}</link><pubDate>${d}</pubDate></item>`).join('')}</channel></rss>`;

test('an HTML feed is skipped and the others still return; duplicates across feeds collapse', async () => {
  const bodies: Record<string, string> = {
    [FEEDS[0].url]: rss([['Summit ends in agreement', 'Tue, 28 Oct 2026 09:00:00 GMT'], ['Old story', 'Sat, 25 Oct 2026 09:00:00 GMT']]),
    [FEEDS[1].url]: '<!DOCTYPE html><html><body>Service unavailable</body></html>',
    [FEEDS[2].url]: rss([['Summit Ends in Agreement!', 'Tue, 28 Oct 2026 08:00:00 GMT'], ['Storm reaches coast', 'Tue, 28 Oct 2026 07:00:00 GMT']]),
  };
  const items = await headlines({ now, fetch: async u => new Response(bodies[String(u)]) });
  assert.deepEqual(items.map(i => [i.source, i.title]), [['BBC World', 'Summit ends in agreement'], ['PBS NewsHour', 'Storm reaches coast']]);
});
