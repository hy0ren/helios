# Markets analysis tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Markets work like a stock analysis tool: click into anything, look up any ticker, see market consensus, and browse sections for domestic and international markets, oil, materials, precious metals and crypto.

**Architecture:** Python tools in `tools/markets/` call yfinance and print JSON. `brain/src/connectors/research.ts` runs them with caching and serves session-guarded `/api/markets/*` routes. A new Markets section in the app has an overview, six section boards and a `quote:<symbol>` page.

**Tech Stack:** yfinance 1.8.0 (already in `tools/markets/.venv`), Node 24 type stripping, vanilla JS sections, `node:test`, Playwright.

**Spec:** Daniel's request, Nov 10, 2026: "click into each of these... as functional as a stock market analysis tool... look up the ticker of things... see overall the market consensus on things... sections for oil, materials, precious metals, crypto, international markets, and domestic markets." Design rules: `app/DESIGN.md`.

**As built (Nov 10, 2026):** all tasks done and reviewed. Every board symbol returned real data on the first full run, so none were replaced. Not verified on live data: the wick clipping and concurrent profile fetch added in the final fix pass, because Yahoo began refusing yfinance connections from this IP before they could be rechecked.

## Global Constraints

- Finances stay read-only: no orders, trading, or brokerage actions. Nothing here adds any.
- Helios shows analyst opinions as data and never tells Daniel what to buy or sell. Consensus is labeled as Yahoo's analyst data.
- Never `git commit` or push. Implementers leave changes unstaged; the main session stages them.
- Node commands need `PATH=/opt/homebrew/opt/node@24/bin:$PATH`. TypeScript is erasable syntax only, imports use `.ts`.
- Edit `app/shell/` and `app/sections/`, never `app/dist/`. No new npm or pip dependency.
- Tests never touch the network or real data. Python tests use a fake `yfinance` module; browser tests stub `/api/markets/*`.
- Symbols must match `^[A-Z0-9^][A-Z0-9^=.\-]{0,19}$` before reaching a process. `execFile` only, never a shell. Search text goes on stdin, 64 characters at most.
- All new `/api/*` routes are GET and use the existing session guard. Yahoo text (news, summaries) is always escaped; news links must be `https:`.
- UI: flight-deck rules from `app/DESIGN.md`, sentence case, responsive with `@container main`. One bold element per page (the chart). Up/down use `.delta`.
- Another session is editing `brain/src/main.ts`, `brain/src/server.ts`, `app/shell/10-core.js` and desktop files. Keep edits there minimal and never revert lines you didn't write.

## Review Focus

1. A ticker that doesn't exist (`ZZZZZZ`): a clear "couldn't find" page, not a blank or a crash. Pinned in Tasks 2 and 5.
2. Symbols with special characters (`^GSPC`, `GC=F`, `BTC-USD`, `BRK-B`) survive the URL round trip into the quote page. Pinned in Task 5.
3. Assets with no analysts (ETF, future, index, crypto): Consensus explains that instead of an empty box. Pinned in Task 5.
4. Yahoo blocks or times out: last good figures stay up, or a plain message; a stuck Python process is killed. Pinned in Task 2.
5. Fast typing in search: slower older results never replace newer ones, and Esc closes the list and keeps the text. Pinned in Task 3.

## API contract (Tasks 2 to 5 all rely on this)

```
Row      { symbol, name, price, change, pct, currency, points: number[] }   // nulls allowed for price/change/pct
GET /api/markets/search?q=         { results: [{ symbol, name, type, exchange }] }     // q trimmed; empty q returns []
GET /api/markets/board?section=    { id, title, groups: [{ title, rows: Row[] }], breadth: { up, down, flat }, asOf }    // 404 unknown section
GET /api/markets/pulse             { sections: [{ id, title, up, down, flat, best: Row|null, worst: Row|null }], asOf }
GET /api/markets/consensus         { rows: [{ symbol, name, price, rating, ratingMean, analysts, targetMean, upsidePct }], asOf }
GET /api/markets/profile?symbol=   Profile, 400 bad symbol, 404 unknown symbol
GET /api/markets/live?id=&range=   LiveView; id is any valid symbol; range is day|5d|1mo|90d|1y|5y; candles may carry v (volume)

Profile { symbol, name, type, currency, exchange, sector, industry, summary,
  stats: { marketCap, pe, forwardPe, eps, dividendYield, beta, high52, low52, avgVolume, volume, open, prevClose, dayHigh, dayLow, totalAssets },
  consensus: null | { rating, ratingMean, analysts, targetMean, targetMedian, targetHigh, targetLow, price, upsidePct, counts: { strongBuy, buy, hold, sell, strongSell } },
  actions: [{ date, firm, action, from, to, target }],     // newest first, at most 12
  estimates: [{ period, avg, low, high, analysts, growth }],
  calendar: { earningsDate, exDividend, dividendDate },
  financials: [{ year, revenue, netIncome, eps }],          // newest first, at most 4
  news: [{ title, publisher, url, date }] }                 // at most 8
```

`type` is Yahoo's `quoteType` (`EQUITY`, `ETF`, `FUTURE`, `INDEX`, `CRYPTOCURRENCY`, `CURRENCY`). Every field not available is `null`, or `[]` for lists. `dividendYield` is a percent number (Yahoo's `dividendYield` already is).

## Boards (in `brain/src/connectors/research.ts`)

| id | title | groups and symbols |
|---|---|---|
| `domestic` | Domestic markets | Indexes: `^GSPC ^DJI ^IXIC ^RUT ^VIX`. Sectors: `XLK XLF XLE XLV XLY XLP XLI XLB XLU XLRE XLC` |
| `international` | International markets | Europe: `^FTSE ^GDAXI ^FCHI ^STOXX50E`. Asia-Pacific: `^N225 ^HSI 000001.SS ^KS11 ^BSESN ^AXJO`. Americas: `^GSPTSE ^BVSP` |
| `oil` | Oil and energy | Prices: `CL=F BZ=F NG=F RB=F HO=F`. Companies: `XOM CVX COP SLB`. Fund: `XLE` |
| `materials` | Materials | Industrial: `HG=F ALI=F HRC=F LBR=F`. Agriculture: `ZC=F ZW=F ZS=F KC=F`. Companies: `FCX NUE LIN`. Fund: `XLB` |
| `metals` | Precious metals | Metals: `GC=F SI=F PL=F PA=F`. Funds: `GLD SLV`. Miners: `GDX NEM AEM` |
| `crypto` | Crypto | Largest coins: `BTC-USD ETH-USD BNB-USD SOL-USD XRP-USD DOGE-USD ADA-USD AVAX-USD LINK-USD LTC-USD BCH-USD` |

Consensus list: `AAPL MSFT NVDA GOOGL AMZN META TSLA BRK-B JPM XOM UNH LLY`. These are large companies by size, not recommendations. Task 1 drops any symbol Yahoo doesn't return and the board still renders.

---

### Task 1: yfinance tools

**Files:**
- Create: `tools/markets/research.py`, `brain/test/research-tool.test.ts`
- Modify: `tools/markets/fetch.py`

**Interfaces:**
- Produces: `research.py search` (query on stdin), `research.py board SYM,SYM`, `research.py profile SYM`, `research.py consensus SYM,SYM`, each printing the contract JSON (board prints `{ rows: Row[] }`). `fetch.py SYMBOL RANGE` accepts `day|5d|1mo|90d|1y|5y` and adds `v` to candles.

- [ ] **Step 1: Write failing tests.** In `research-tool.test.ts`, write a fake `yfinance.py` into a temp dir and spawn `tools/markets/.venv/bin/python` with `PYTHONPATH` set to it (skip when the venv is absent). Tests: `search returns symbol, name, type, exchange`; `board gives price, change, pct and points oldest first and skips a symbol with no data`; `profile maps analyst counts from the 0m row, computes upsidePct, and caps actions at 12`; `profile of a fund has consensus null`; `profile of a symbol with an empty info exits with code 3`; `fetch maps 1y to daily candles and carries v`.
- [ ] **Step 2: Run them.** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/research-tool.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Board: one `yf.download(symbols, period="3mo", interval="1d", group_by="ticker", threads=True, progress=False)`. Names come from a short built-in map when the caller passes `SYM|Name` pairs. Profile: `Ticker.info`, `recommendations_summary`, `analyst_price_targets`, `upgrades_downgrades`, `earnings_estimate`, `calendar`, `income_stmt`, `news`; wrap each optional part so one failure leaves that field empty. News items may be nested under `content`. Range mapping: `day` 5d/5m last session, `5d` 5d/15m, `1mo` 1mo/1h, `90d` 6mo/1d last 90, `1y` 1y/1d, `5y` 5y/1wk. Convert NaN to null before `json.dumps`.
- [ ] **Step 4: Run tests.** Expected: PASS.

### Task 2: Brain research connector and routes

**Files:**
- Create: `brain/src/connectors/research.ts`, `brain/test/research.test.ts`
- Modify: `brain/src/connectors/live-prices.ts`, `brain/test/live-prices.test.ts`, `brain/src/server.ts`, `brain/src/main.ts`

**Interfaces:**
- Consumes: Task 1's commands.
- Produces: `createResearch(d: { run?: (args: string[], stdin?: string) => Promise<string>; now?: () => number })` returning `{ search(q), board(id), pulse(), consensus(), profile(symbol) }`; `validSymbol(s: string): boolean`; `BOARDS`. `profile` returns `null` for an unknown symbol. `LiveRange` becomes `'day'|'5d'|'1mo'|'90d'|'1y'|'5y'`; `live.view` accepts any valid symbol.

- [ ] **Step 1: Write failing tests** (`run` faked): `validSymbol accepts ^GSPC GC=F BTC-USD BRK-B 000001.SS and rejects lowercase, -rf, spaces, $( )`; `board caches for 3 minutes and fetches one process however many ask`; `pulse counts up, down, flat and picks best and worst from every board`; `a failed board serves last good data, and throws only with none`; `unknown profile is null and invalid symbols never reach run`; `consensus caches for 6 hours`; in `live-prices.test.ts`, replace the listed-only test with `only well-formed symbols reach yfinance`, add `an unlisted symbol uses its own symbol as the name`, `crypto uses Coinbase for day and 90d and Yahoo for the other ranges`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** TTLs: search 10 min, board 3 min, profile 30 min, consensus 6 h. Reuse a local `memo` (fresh value, one in-flight fetch, last good on failure). Default `run` uses `execFile` on `tools/markets/.venv/bin/python` with a 60 s timeout and writes stdin. Exit code 3 from `profile` means unknown. Routes in the contract, added next to `/api/markets/live`; a missing dependency returns 503, connectors-disabled runs leave `research` undefined. Fall back to `markets` name lookups only through `LIVE_SYMBOLS`.
- [ ] **Step 4: Run** `node --test brain/test/research.test.ts brain/test/live-prices.test.ts`, then `npm test`. Expected: PASS.

### Task 3: Markets section, shared chart and ticker lookup

**Files:**
- Create: `app/sections/markets-chart.js`, `app/sections/markets-search.js`
- Modify: `app/sections/markets.js`, `app/sections/markets.css`, `app/shell/10-core.js`, `app/tests/markets-live.mjs`

**Interfaces:**
- Consumes: the contract.
- Produces: `H.mk.chart(candles, range, opts)` returning HTML (candles, volume bars, optional 50 and 200 period averages), `H.mk.wireChart(root, getCandles, range)` for the hover readout, `H.mk.fmt` number helpers, `H.mk.go(symbol)`, `H.mk.searchBox()` and `H.mk.wireSearch(root)`.

- [ ] **Step 1: Write failing browser tests** in `markets-live.mjs`: `the rail has a Markets section with Overview, Domestic, International, Oil and energy, Materials, Precious metals and Crypto`; `#/briefing/markets redirects to #/markets/overview`; `typing shows ticker results and Enter opens the top one`; `a slower older search never replaces a newer one`; `Esc closes results and keeps the text`.
- [ ] **Step 2: Run** `node app/tests/markets-live.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add the section from `markets.js` by inserting into `H.sections` after `briefing` (`id: 'markets'`, `label: 'Markets'`, `icon: 'chart'`, `def: 'overview'`), remove the `markets` leaf from Briefings, add `'briefing/markets': ['markets', 'overview']` to `MOVED`. Move the candle code into `markets-chart.js`. The overview keeps the Live chart and FRED/EIA panels, with the search box at the top. Every Live tab gets an "Open" link to its quote page. Load `frontend-design` before designing.
- [ ] **Step 4: Run.** Expected: PASS.

### Task 4: Section boards, overview pulse and consensus

**Files:**
- Create: `app/sections/markets-boards.js`
- Modify: `app/sections/markets.js`, `app/sections/markets.css`, `app/sections/command.js`, `app/tests/markets-live.mjs`

**Interfaces:**
- Consumes: `H.mk.*`, `/api/markets/board|pulse|consensus`.
- Produces: views `domestic`, `international`, `oil`, `materials`, `metals`, `crypto` in section `markets`.

- [ ] **Step 1: Write failing browser tests:** `each section page shows its groups and rows`; `clicking a row opens quote:<symbol>`; `breadth reads "9 up, 3 down"`; `the oil page also shows US oil supply from /api/markets`; `the overview shows one pulse card per section and each opens that section`; `the overview consensus table shows rating, analysts, target and upside, and says the source`; `a board that fails shows a plain message and the page still works`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Rows are real links or buttons, keyboard reachable. Make the overview tiles on Command center and any FRED row with a Yahoo equivalent (`SP500`→`^GSPC`, `NASDAQCOM`→`^IXIC`, `DJIA`→`^DJI`, `NIKKEI225`→`^N225`, the four coins) open the quote page. Consensus caption: "Analyst opinions collected by Yahoo. Helios doesn't recommend trades."
- [ ] **Step 4: Run.** Expected: PASS.

### Task 5: Ticker page

**Files:**
- Create: `app/sections/markets-quote.js`, `app/tests/markets-quote-live.mjs`
- Modify: `app/sections/markets.css`

**Interfaces:**
- Consumes: `H.mk.*`, `/api/markets/profile`, `/api/markets/live`.
- Produces: view `quote` in section `markets`, reached at `#/markets/quote:<symbol>`.

- [ ] **Step 1: Write failing browser tests:** `a stock shows price, chart, stats, about, consensus, analyst actions, estimates, financials and news`; `all six ranges load`; `^GSPC, GC=F, BTC-USD and BRK-B open from their encoded URLs`; `a fund explains there are no analyst ratings`; `an unknown ticker shows "Helios couldn't find ZZZZZZ" with the search box`; `a failed profile still shows the chart`; `news links open externally and script in a title is shown as text`; `no sideways scroll at 390 px and beside the chat panel`.
- [ ] **Step 2: Run** `node app/tests/markets-quote-live.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Layout: price header, chart with range control (the page's bold element), then stats, consensus (rating bar from `counts`, target range with current price marked), actions, estimates and calendar, financials, about, news. Poll `live` every 5 seconds while visible, and clear it on leave. Long-range charts show 50 and 200 period averages.
- [ ] **Step 4: Run.** Expected: PASS.

### Task 6: Verify everything

- [ ] **Step 1:** Run every suite: `npm test`, `npm --prefix cli test`, `app/check.sh`, every `app/tests/*.mjs`, `desktop/test.mjs`, `ops/test.sh`. Expected: all pass.
- [ ] **Step 2:** Run a real brain on a temp vault with real yfinance. Open each section and one stock, fund, future, index and coin. Replace any board symbol Yahoo doesn't serve, and note it in this plan.
- [ ] **Step 3:** Add `tools/markets` setup and the new test to `AGENTS.md` only if commands changed. Main session stages only this plan's files.
