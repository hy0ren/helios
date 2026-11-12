import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResearch, validSymbol, BOARDS } from '../src/connectors/research.ts';

const row = (symbol: string, pct: number | null) => ({ symbol, name: symbol, price: 10, change: 1, pct, currency: null, points: [] });
function harness(handler: (args: string[], stdin?: string) => any) {
  const calls: string[][] = []; let clock = Date.parse('2026-11-10T15:00:00Z');
  const r = createResearch({ now: () => clock, run: async (args, stdin) => { calls.push(args); const v = handler(args, stdin); if (v instanceof Error) throw v; return JSON.stringify(v); } });
  return { r, calls, tick: (ms: number) => { clock += ms; } };
}
const boardOut = (args: string[]) => ({ rows: args[1].split(',').map((s, i) => row(s.split('|')[0], i % 3 === 0 ? 1.5 : i % 3 === 1 ? -2 : 0)) });

const coinView = (id: string, closes: number[]) => ({ id, name: id, kind: 'crypto', range: '90d', status: 'live', price: closes.at(-1)!, pct: 3, candles: closes.map((c, t) => ({ t, o: c, h: c, l: c, c })), updatedAt: null }) as any;
function coinHarness(handler: (args: string[]) => any, coin: (id: string) => Promise<any>, cryptoWait?: number) {
  const calls: string[][] = [], asked: string[] = [];
  const r = createResearch({ now: () => Date.parse('2026-11-10T15:00:00Z'), cryptoWait, coin: id => { asked.push(id); return coin(id); }, run: async args => { calls.push(args); const v = handler(args); if (v instanceof Error) throw v; if (v === 'hang') return new Promise<string>(() => {}); return JSON.stringify(v); } });
  return { r, calls, asked };
}

test('the crypto board uses Yahoo when it answers, with no source note and no Coinbase calls', async () => {
  const h = coinHarness(boardOut, async id => coinView(id, [100, 110]));
  const b = (await h.r.board('crypto'))! as any;
  assert.equal(h.asked.length, 0); assert.equal(b.source, undefined); assert.equal(b.groups[0].rows.length, 11);
});

test('the crypto board falls back to Coinbase when Yahoo fails, using daily closes for the move', async () => {
  const h = coinHarness(() => new Error('blocked'), async id => id === 'DOGE-USD' ? { ...coinView(id, []), status: 'unavailable', price: null } : coinView(id, [90, 100, 125]));
  const b = (await h.r.board('crypto'))! as any, btc = b.groups[0].rows[0];
  assert.equal(b.source, 'Coinbase');
  assert.deepEqual(btc, { symbol: 'BTC-USD', name: 'Bitcoin', price: 125, change: 25, pct: 25, currency: null, points: [90, 100, 125] });
  assert.equal(b.groups[0].rows.length, 10, 'a coin Coinbase has no answer for is left out');
  assert.deepEqual(b.breadth, { up: 10, down: 0, flat: 0 });
});

test('a hung Yahoo does not hold the crypto board past the wait', async () => {
  const h = coinHarness(() => 'hang', async id => coinView(id, [100, 110]), 5);
  assert.equal(((await h.r.board('crypto'))! as any).source, 'Coinbase');
});

test('Yahoo and Coinbase both down still fails the board, and other boards never ask Coinbase', async () => {
  const h = coinHarness(() => new Error('blocked'), async () => { throw new Error('down'); });
  await assert.rejects(h.r.board('crypto'));
  await assert.rejects(h.r.board('oil')); assert.equal(h.asked.filter(s => !s.endsWith('-USD')).length, 0); assert.equal(h.asked.length, 11);
});

test('validSymbol accepts ^GSPC GC=F BTC-USD BRK-B 000001.SS and rejects lowercase, -rf, spaces, $( )', () => {
  for (const s of ['^GSPC', 'GC=F', 'BTC-USD', 'BRK-B', '000001.SS']) assert.ok(validSymbol(s), s);
  for (const s of ['aapl', '-rf', 'A B', '$(id)', '', 'A'.repeat(21)]) assert.ok(!validSymbol(s), s);
});

test('board caches for 3 minutes and fetches one process however many ask', async () => {
  const h = harness(boardOut);
  await Promise.all([h.r.board('oil'), h.r.board('oil'), h.r.board('oil')]); assert.equal(h.calls.length, 1);
  h.tick(179_000); await h.r.board('oil'); assert.equal(h.calls.length, 1);
  h.tick(2_000); await h.r.board('oil'); assert.equal(h.calls.length, 2);
  assert.equal(await h.r.board('nope'), null);
});

test('board groups rows, drops missing symbols and counts breadth', async () => {
  const h = harness(() => ({ rows: [row('^GSPC', 1), row('^DJI', -1), row('^VIX', null)] }));
  const b = (await h.r.board('domestic'))!;
  assert.deepEqual(b.groups.map(g => g.rows.length), [3, 0]); assert.deepEqual(b.breadth, { up: 1, down: 1, flat: 1 }); assert.match(b.asOf, /^2026-11-10T/);
});

test('pulse counts up, down, flat and picks best and worst from every board', async () => {
  const h = harness(boardOut); const p = await h.r.pulse();
  assert.equal(p.sections.length, BOARDS.length);
  const s = p.sections.find(x => x.id === 'metals')!;
  assert.equal(s.up + s.down + s.flat, 9); assert.equal(s.best!.pct, 1.5); assert.equal(s.worst!.pct, -2);
});

test('a failed board serves last good data, and throws only with none', async () => {
  let down = false; const h = harness(a => down ? new Error('blocked') : boardOut(a));
  await h.r.board('oil'); down = true; h.tick(4 * 60_000);
  assert.ok((await h.r.board('oil'))!.groups.length);
  await assert.rejects(h.r.board('metals'));
  const p = await h.r.pulse(); const bad = p.sections.find(x => x.id === 'crypto')!;
  assert.deepEqual([bad.up, bad.down, bad.flat, bad.best, bad.worst], [0, 0, 0, null, null]); assert.ok(p.sections.find(x => x.id === 'oil')!.up > 0);
});

test('unknown profile is null and invalid symbols never reach run', async () => {
  const h = harness(() => Object.assign(new Error('x'), { code: 3 }));
  assert.equal(await h.r.profile('ZZZZZZ'), null); assert.equal(await h.r.profile('$(id)'), null); assert.equal(await h.r.profile('-rf'), null);
  assert.deepEqual(h.calls, [['profile', 'ZZZZZZ']]);
  const bad = harness(() => Object.assign(new Error('x'), { code: 1 })); await assert.rejects(bad.r.profile('AAPL'));
});

test('search trims, caps text at 64 characters and returns [] for nothing', async () => {
  const seen: (string | undefined)[] = []; const h = harness((_, stdin) => { seen.push(stdin); return { results: [{ symbol: 'AAPL', name: 'Apple', type: 'EQUITY', exchange: 'NMS' }] }; });
  assert.deepEqual(await h.r.search('   '), { results: [] }); assert.equal(h.calls.length, 0);
  await h.r.search('  ' + 'a'.repeat(100)); assert.equal(seen[0]!.length, 64);
});

const consensusOut = (args: string[], n = 12) => ({ rows: args[1].split(',').slice(0, n).map(p => ({ symbol: p.split('|')[0], name: p.split('|')[1], rating: null })) });

test('a whole consensus caches for 6 hours', async () => {
  const h = harness(a => consensusOut(a));
  await h.r.consensus(); h.tick(5 * 3600e3); await h.r.consensus(); assert.equal(h.calls.length, 1);
  h.tick(2 * 3600e3); const c = await h.r.consensus(); assert.equal(h.calls.length, 2); assert.equal(c.rows.length, 12);
  assert.equal(h.calls[0][1].split(',').length, 12);
});

test('the consensus list carries our own names, so Yahoo company names never reach the page', async () => {
  const h = harness(a => consensusOut(a)); await h.r.consensus();
  const named = h.calls[0][1].split(',');
  assert.ok(named.every(p => /^[A-Z-]+\|[A-Z]/i.test(p)), named.join()); assert.ok(named.includes('AAPL|Apple'));
});

test('a partial consensus is asked again in 10 minutes', async () => {
  const h = harness(a => consensusOut(a, 3));
  assert.equal((await h.r.consensus()).rows.length, 3);
  h.tick(9 * 60_000); await h.r.consensus(); assert.equal(h.calls.length, 1);
  h.tick(2 * 60_000); await h.r.consensus(); assert.equal(h.calls.length, 2);
});

test('an empty consensus is a failure, and a short one never replaces a longer one', async () => {
  let n = 0; const h = harness(a => consensusOut(a, n));
  await assert.rejects(h.r.consensus());
  n = 12; h.tick(61_000); assert.equal((await h.r.consensus()).rows.length, 12);
  n = 3; h.tick(7 * 3600e3); assert.equal((await h.r.consensus()).rows.length, 12);
  n = 0; h.tick(61_000); assert.equal((await h.r.consensus()).rows.length, 12);
});

test('an empty board keeps the last good one, and is a failure with none', async () => {
  let blank = false; const h = harness(a => blank ? { rows: [] } : boardOut(a));
  await h.r.board('oil'); blank = true; h.tick(4 * 60_000);
  assert.ok((await h.r.board('oil'))!.groups.some(g => g.rows.length));
  await assert.rejects(h.r.board('metals'));
  assert.ok((await h.r.pulse()).sections.find(x => x.id === 'oil')!.up > 0);
});

test('a failed board waits a minute before another process', async () => {
  const h = harness(() => new Error('blocked'));
  await assert.rejects(h.r.board('oil')); h.tick(30_000); await assert.rejects(h.r.board('oil')); assert.equal(h.calls.length, 1);
  h.tick(31_000); await assert.rejects(h.r.board('oil')); assert.equal(h.calls.length, 2);
});

test('an unknown symbol is asked about again after 2 minutes, not 30', async () => {
  const h = harness(() => Object.assign(new Error('x'), { code: 3 }));
  assert.equal(await h.r.profile('ZZZZZZ'), null); h.tick(100_000); await h.r.profile('ZZZZZZ'); assert.equal(h.calls.length, 1);
  h.tick(30_000); assert.equal(await h.r.profile('ZZZZZZ'), null); assert.equal(h.calls.length, 2);
});

test('a good profile is not replaced by a Yahoo answer that reads as unknown', async () => {
  let gone = false; const h = harness(() => gone ? Object.assign(new Error('x'), { code: 3 }) : { symbol: 'AAPL', name: 'Apple Inc.' });
  await h.r.profile('AAPL'); gone = true; h.tick(31 * 60_000);
  assert.deepEqual(await h.r.profile('AAPL'), { symbol: 'AAPL', name: 'Apple Inc.' });
});
