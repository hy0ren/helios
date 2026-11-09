import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const python = resolve('tools/markets/.venv/bin/python');
const fake = `
import json, os, threading
import pandas as pd

_gate = threading.Barrier(2, timeout=3)

def _log(**kw):
    if os.environ.get("FAKE_LOG"):
        open(os.environ["FAKE_LOG"], "a").write(json.dumps(kw) + "\\n")

def _part(name):
    _log(part=name)
    if os.environ.get("FAKE_RAISE") == name:
        raise RuntimeError(name)
    if os.environ.get("FAKE_TOGETHER") and name in ("earnings_estimate", "income_stmt"):
        _gate.wait()

class Search:
    def __init__(self, q, max_results=8, news_count=0):
        _log(search=q)
        self.quotes = [{"symbol": "AAPL", "shortname": "Apple Inc.", "longname": "Apple Inc.", "quoteType": "EQUITY", "exchDisp": "NASDAQ"}, {"symbol": "ZZ", "quoteType": "ETF"}]

def download(symbols, period=None, interval=None, group_by=None, threads=None, progress=None):
    idx = pd.date_range("2026-10-01", periods=3)
    cols = {}
    for s in symbols if isinstance(symbols, list) else symbols.split(","):
        closes = [float("nan")] * 3 if s == "NODATA" else [10.0, 11.0, 12.0]
        cols[(s, "Close")] = closes
    return pd.DataFrame(cols, index=idx)

INFOS = {
    "AAPL": {"quoteType": "EQUITY", "longName": "Apple Inc.", "currency": "USD", "exchange": "NMS", "sector": "Technology", "industry": "Consumer Electronics",
             "currentPrice": 100.0, "marketCap": 3e12, "trailingPE": 30.5, "forwardPE": 28.0, "trailingEps": 6.5, "dividendYield": 0.45, "beta": 1.2,
             "fiftyTwoWeekHigh": 120.0, "fiftyTwoWeekLow": 80.0, "averageVolume": 5e7, "volume": 4e7, "open": 99.0, "previousClose": 98.0, "dayHigh": 101.0, "dayLow": 98.5,
             "recommendationKey": "buy", "recommendationMean": 1.9, "numberOfAnalystOpinions": 40, "targetMeanPrice": 125.0, "targetMedian": 120.0, "longBusinessSummary": "Makes phones."},
    "SPY": {"quoteType": "ETF", "longName": "SPDR S&P 500", "currency": "USD", "regularMarketPrice": 500.0, "totalAssets": 5e11, "recommendationKey": None},
    "NOCOV": {"quoteType": "EQUITY", "longName": "Nobody Co", "currentPrice": 5.0, "recommendationKey": "none", "targetMeanPrice": 6.0},
    "RATEDFUND": {"quoteType": "ETF", "longName": "Rated fund", "regularMarketPrice": 50.0, "recommendationKey": "buy"},
    "EMPTY": {},
}

class Ticker:
    def __init__(self, sym):
        self.sym = sym
    @property
    def info(self):
        if self.sym == "BOOM":
            raise RuntimeError("Too Many Requests")
        return INFOS.get(self.sym, {})
    @property
    def recommendations_summary(self):
        _part("recommendations_summary")
        return pd.DataFrame({"period": ["0m", "-1m"], "strongBuy": [10, 9], "buy": [20, 19], "hold": [8, 7], "sell": [1, 1], "strongSell": [0, 0]})
    @property
    def analyst_price_targets(self):
        _part("analyst_price_targets")
        return {"current": 100.0, "high": 150.0, "low": 90.0, "mean": 125.0, "median": 120.0}
    @property
    def upgrades_downgrades(self):
        _part("upgrades_downgrades")
        n = 15
        idx = pd.date_range("2026-10-01", periods=n, name="GradeDate")
        return pd.DataFrame({"Firm": [f"F{i}" for i in range(n)], "ToGrade": ["Buy"] * n, "FromGrade": ["Hold"] * n, "Action": ["up"] * n, "currentPriceTarget": [130.0] * n}, index=idx).sort_index(ascending=False)
    @property
    def earnings_estimate(self):
        _part("earnings_estimate")
        return pd.DataFrame({"avg": [1.5], "low": [1.2], "high": [1.8], "numberOfAnalysts": [30], "growth": [0.1]}, index=pd.Index(["0q"], name="period"))
    @property
    def calendar(self):
        _part("calendar")
        import datetime
        return {"Earnings Date": [datetime.date(2026, 11, 20)], "Ex-Dividend Date": datetime.date(2026, 11, 8), "Dividend Date": datetime.date(2026, 11, 14)}
    @property
    def income_stmt(self):
        _part("income_stmt")
        cols = pd.to_datetime(["2025-09-30", "2024-09-30", "2023-09-30", "2022-09-30", "2021-09-30"])
        return pd.DataFrame({c: [100.0 + i, 20.0 + i, 3.0 + i] for i, c in enumerate(cols)}, index=["Total Revenue", "Net Income", "Diluted EPS"])
    @property
    def news(self):
        _part("news")
        return [{"content": {"title": f"N{i}", "pubDate": "2026-11-01T10:00:00Z", "provider": {"displayName": "Wire"}, "canonicalUrl": {"url": "https://x.test/%d" % i}}} for i in range(10)]
    def history(self, period=None, interval=None, auto_adjust=None):
        _log(history=[period, interval])
        if os.environ.get("FAKE_BARS"):
            bars = json.loads(os.environ["FAKE_BARS"])
            idx = pd.date_range("2026-11-09 14:30", periods=len(bars), freq="5min", tz="UTC")
            return pd.DataFrame([b + [100] for b in bars], columns=["Open", "High", "Low", "Close", "Volume"], index=idx)
        idx = pd.date_range("2026-01-01", periods=4, freq="D", tz="UTC")
        return pd.DataFrame({"Open": [1.0] * 4, "High": [2.0] * 4, "Low": [0.5] * 4, "Close": [1.5, 1.6, 1.7, 1.8], "Volume": [100, 200, 300, 400]}, index=idx)
`;

async function run(t: any, script: string, args: string[], input = '', extra: Record<string, string> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'research-tool-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'yfinance.py'), fake);
  const log = join(dir, 'log');
  const result = spawnSync(python, [resolve('tools/markets', script), ...args], { encoding: 'utf8', input, env: { ...process.env, PYTHONPATH: dir, FAKE_LOG: log, ...extra } });
  return { result, log };
}
const opts = { skip: !existsSync(python) && 'no markets venv' };

test('search returns symbol, name, type, exchange', opts, async t => {
  const { result } = await run(t, 'research.py', ['search'], 'apple');
  assert.equal(result.status, 0, result.stderr);
  const { results } = JSON.parse(result.stdout);
  assert.deepEqual(results[0], { symbol: 'AAPL', name: 'Apple Inc.', type: 'EQUITY', exchange: 'NASDAQ' });
  assert.equal(results[1].name, 'ZZ');
});

test('board gives price, change, pct and points oldest first and skips a symbol with no data', opts, async t => {
  const { result } = await run(t, 'research.py', ['board', '^GSPC|S&P 500,NODATA|Nothing,GC=F']);
  assert.equal(result.status, 0, result.stderr);
  const { rows } = JSON.parse(result.stdout);
  assert.deepEqual(rows.map((r: any) => r.symbol), ['^GSPC', 'GC=F']);
  assert.equal(rows[0].name, 'S&P 500');
  assert.equal(rows[1].name, 'GC=F');
  assert.equal(rows[0].price, 12);
  assert.equal(rows[0].change, 1);
  assert.ok(Math.abs(rows[0].pct - (1 / 11) * 100) < 1e-9);
  assert.deepEqual(rows[0].points, [10, 11, 12]);
});

test('profile maps analyst counts from the 0m row, computes upsidePct, and caps actions at 12', opts, async t => {
  const { result } = await run(t, 'research.py', ['profile', 'AAPL']);
  assert.equal(result.status, 0, result.stderr);
  const p = JSON.parse(result.stdout);
  assert.equal(p.name, 'Apple Inc.');
  assert.equal(p.type, 'EQUITY');
  assert.equal(p.stats.pe, 30.5);
  assert.equal(p.stats.dividendYield, 0.45);
  assert.deepEqual(p.consensus.counts, { strongBuy: 10, buy: 20, hold: 8, sell: 1, strongSell: 0 });
  assert.equal(p.consensus.upsidePct, 25);
  assert.equal(p.consensus.rating, 'buy');
  assert.equal(p.consensus.targetHigh, 150);
  assert.equal(p.actions.length, 12);
  assert.deepEqual(p.actions[0], { date: '2026-10-15', firm: 'F14', action: 'up', from: 'Hold', to: 'Buy', target: 130 });
  assert.deepEqual(p.estimates[0], { period: '0q', avg: 1.5, low: 1.2, high: 1.8, analysts: 30, growth: 0.1 });
  assert.deepEqual(p.calendar, { earningsDate: '2026-11-20', exDividend: '2026-11-08', dividendDate: '2026-11-14' });
  assert.equal(p.financials.length, 4);
  assert.deepEqual(p.financials[0], { year: 2025, revenue: 100, netIncome: 20, eps: 3 });
  assert.equal(p.news.length, 8);
  assert.deepEqual(p.news[0], { title: 'N0', publisher: 'Wire', url: 'https://x.test/0', date: '2026-11-01T10:00:00Z' });
});

test('profile of a fund has consensus null', opts, async t => {
  const { result } = await run(t, 'research.py', ['profile', 'SPY']);
  assert.equal(result.status, 0, result.stderr);
  const p = JSON.parse(result.stdout);
  assert.equal(p.consensus, null);
  assert.equal(p.stats.totalAssets, 5e11);
  assert.equal(p.stats.marketCap, null);
});

test('profile of a symbol with an empty info exits with code 3', opts, async t => {
  const { result } = await run(t, 'research.py', ['profile', 'EMPTY']);
  assert.equal(result.status, 3);
});

test('consensus lists rating, analysts, target and upside, dropping symbols without data', opts, async t => {
  const { result } = await run(t, 'research.py', ['consensus', 'AAPL|Apple,EMPTY']);
  assert.equal(result.status, 0, result.stderr);
  const { rows } = JSON.parse(result.stdout);
  assert.deepEqual(rows, [{ symbol: 'AAPL', name: 'Apple', price: 100, rating: 'buy', ratingMean: 1.9, analysts: 40, targetMean: 125, upsidePct: 25 }]);
});

test('fetch maps 1y to daily candles and carries v', opts, async t => {
  const { result, log } = await run(t, 'fetch.py', ['AAPL', '1y']);
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.equal(out.candles.length, 4);
  assert.deepEqual(out.candles.map((c: any) => c.v), [100, 200, 300, 400]);
  assert.equal(out.prior, 1);
  assert.deepEqual(JSON.parse((await readFile(log, 'utf8')).trim()).history, ['1y', '1d']);
});

test('fetch day keeps the previous session close as prior', opts, async t => {
  const { result } = await run(t, 'fetch.py', ['AAPL', 'day']);
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.equal(out.candles.length, 1);
  assert.equal(out.prior, 1.7);
});

test('profile exits 1 when fetching info fails', opts, async t => {
  const { result } = await run(t, 'research.py', ['profile', 'BOOM']);
  assert.equal(result.status, 1);
});

test('consensus exits 1 when every info fails, drops only the failed rows otherwise', opts, async t => {
  assert.equal((await run(t, 'research.py', ['consensus', 'BOOM'])).result.status, 1);
  const { result } = await run(t, 'research.py', ['consensus', 'BOOM,AAPL']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).rows.map((r: any) => r.symbol), ['AAPL']);
});

test('a recommendationKey of none counts as no coverage', opts, async t => {
  const { result } = await run(t, 'research.py', ['profile', 'NOCOV']);
  assert.equal(JSON.parse(result.stdout).consensus, null);
  const c = await run(t, 'research.py', ['consensus', 'NOCOV']);
  const [row] = JSON.parse(c.result.stdout).rows;
  assert.equal(row.symbol, 'NOCOV');
  assert.equal(row.rating, null);
});

const parts = async (log: string) => (await readFile(log, 'utf8')).trim().split('\n').map(l => JSON.parse(l).part).filter(Boolean);

test('assets that are not stocks never touch an analyst call, and still get news', opts, async t => {
  for (const symbol of ['SPY', 'RATEDFUND']) {
    const { result, log } = await run(t, 'research.py', ['profile', symbol]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(await parts(log), ['news'], symbol);
    const p = JSON.parse(result.stdout);
    assert.deepEqual([p.consensus, p.actions, p.estimates, p.financials], [null, [], [], []], symbol);
    assert.deepEqual(p.calendar, { earningsDate: null, exDividend: null, dividendDate: null }, symbol);
    assert.equal(p.news.length, 8, symbol);
  }
});

test('a stock fetches its parts at the same time', opts, async t => {
  const { result } = await run(t, 'research.py', ['profile', 'AAPL'], '', { FAKE_TOGETHER: '1' });
  assert.equal(result.status, 0, result.stderr);
  const p = JSON.parse(result.stdout);
  assert.equal(p.estimates.length, 1); assert.equal(p.financials.length, 4);
});

test('one part raising leaves only that field empty', opts, async t => {
  const whole = JSON.parse((await run(t, 'research.py', ['profile', 'AAPL'])).result.stdout);
  const blanks: Record<string, (p: any) => void> = {
    analyst_price_targets: p => Object.assign(p.consensus, { targetMedian: null, targetHigh: null, targetLow: null }),
    recommendations_summary: p => { p.consensus.counts = { strongBuy: null, buy: null, hold: null, sell: null, strongSell: null }; },
    upgrades_downgrades: p => { p.actions = []; },
    earnings_estimate: p => { p.estimates = []; },
    calendar: p => { p.calendar = { earningsDate: null, exDividend: null, dividendDate: null }; },
    income_stmt: p => { p.financials = []; },
    news: p => { p.news = []; },
  };
  for (const [part, blank] of Object.entries(blanks)) {
    const { result } = await run(t, 'research.py', ['profile', 'AAPL'], '', { FAKE_RAISE: part });
    assert.equal(result.status, 0, result.stderr);
    const want = structuredClone(whole); blank(want);
    assert.deepEqual(JSON.parse(result.stdout), want, part);
  }
});

const calm = Array.from({ length: 40 }, () => [100, 100.4, 99.6, 100.1]);
const barsOf = (out: any) => out.candles.map((c: any) => [c.o, c.h, c.l, c.c]);
async function candlesFor(t: any, symbol: string, span: string, bars: number[][]) {
  const { result } = await run(t, 'fetch.py', [symbol, span], '', { FAKE_BARS: JSON.stringify(bars) });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('a bad tick far outside the bars around it loses only its wick', opts, async t => {
  for (const span of ['day', '5d', '1mo']) {
    const bars = calm.map(b => [...b]); bars[20] = [100, 100.4, 90, 100.1]; bars[25] = [100, 112, 99.6, 99.9];
    const got = barsOf(await candlesFor(t, 'AAPL', span, bars));
    assert.deepEqual(got[20], [100, 100.4, 100, 100.1], span);
    assert.deepEqual(got[25], [100, 100, 99.6, 99.9], span);
    assert.deepEqual(got[10], calm[10], span);
  }
});

test('a genuine large candle stays whole', opts, async t => {
  const bars = calm.map(b => [...b]); bars[20] = [100, 108.3, 99.8, 108]; bars[21] = [108, 108.4, 107.6, 108.1];
  const got = barsOf(await candlesFor(t, 'AAPL', 'day', bars));
  assert.deepEqual(got[20], bars[20]); assert.deepEqual(got[21], bars[21]);
});

test('a long wick in a wild stretch stays, because the bars around it are wild too', opts, async t => {
  const bars = Array.from({ length: 40 }, () => [100, 103, 97, 100.5]); bars[20] = [100, 103, 86, 100.5];
  assert.deepEqual(barsOf(await candlesFor(t, 'AAPL', 'day', bars))[20], bars[20]);
});

test('a small wick on a dead quiet stretch stays', opts, async t => {
  const bars = Array.from({ length: 40 }, () => [100, 100, 100, 100]); bars[20] = [100, 100.3, 99.7, 100];
  assert.deepEqual(barsOf(await candlesFor(t, 'AAPL', 'day', bars))[20], bars[20]);
});

test('daily candles are never clipped', opts, async t => {
  const bars = calm.map(b => [...b]); bars[20] = [100, 100.4, 90, 100.1];
  assert.deepEqual(barsOf(await candlesFor(t, 'AAPL', '1y', bars))[20], bars[20]);
});

test('a coin today is the last 24 hours, measured from where they began', opts, async t => {
  const bars = Array.from({ length: 300 }, (_, i) => [10 + i, 10.5 + i, 9.5 + i, 10.2 + i]);
  const out = await candlesFor(t, 'DOGE-USD', 'day', bars);
  assert.equal(out.candles.length, 288); assert.equal(out.candles[0].o, 22); assert.equal(out.prior, 22);
  const stock = await candlesFor(t, 'AAPL', 'day', bars);
  assert.ok(stock.candles.length < 288, 'a stock still means the latest session');
});
