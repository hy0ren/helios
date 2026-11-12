# Markets sentiment and S&P 500 heat map

Daniel requested an automatically updating Fear & Greed index and a red/green S&P 500 map like the supplied stock-map screenshot. This extends the completed Markets analysis plan; its deferred M1–M9 and Stooq benchmark are outside this change.

**As built (Nov 10, provider switch):** Daniel chose FearGreedChart’s independent US stock index after CNN blocked automated access. The current connector uses its documented no-key API and 15-minute cache. The S&P 500 map continues to use Finviz at five-minute intervals. The initial CNN implementation below is superseded.

## Scope and contract

- US stock Fear & Greed from FearGreedChart, explicitly labeled as an independent five-signal index. Show score / 100, its own category boundaries (20/40/60/80), provider snapshot timestamp and previous close/week/month/year. History comparisons use the latest trading date on or before each target, with a seven-day maximum gap; previous close excludes the snapshot day. Month/year targets clamp calendar ends. Missing history stays null.
- S&P 500 treemap, from Finviz's public map hierarchy and daily performance feed, with company market capitalization determining area. Group by sector and industry, encode daily percent change in red/green, gray for missing change. This explicitly requested chart uses colored tiles; other displays keep the existing flight-deck styling.
- Markets overview includes both panels; Markets > Heat map expands the map and offers a sector filter. Company tiles are keyboard-accessible links to existing quote pages. Responsive layout supports phone, desktop and the chat panel.
- GET `/api/markets/sentiment` and `/api/markets/heatmap`, under the existing session guard. No writes, secrets, new dependencies or Yahoo requests.
- Response: `{source, status: 'ok'|'stale'|'unavailable', fetchedAt, data}`. Sentiment data: `{score,rating,asOf,previousClose,week,month,year}`. Map data: `{rows:[{symbol,name,sector,industry,marketCap,pct}]}`; marketCap in USD, pct nullable.
- Shared on-demand cache for fifteen minutes for sentiment and five minutes for the map; one in-flight load per panel; fifteen-minute backoff on failures. Map structure refreshes daily. Keep last good snapshots and original timestamps in memory. UI polls sentiment every fifteen minutes and the map every five minutes while visible, stopping both on leave. No polling if nobody asks.
- Finviz quotes can be delayed; fetch time is labeled as fetch time rather than trade time. Company market cap is distinguished from official index weights. Reject maps below 450 valid constituents or 90% daily-change coverage, retaining last good data.
- External text is escaped, never executed or included as free-text `data-ai` context. Finviz's versioned module is parsed strictly as a JSON-compatible object literal. Asset paths are restricted to Finviz's fixed asset directory. Requests have timeouts, no redirects and bounded bodies.

## Initial implementation

Backend unit tests and route tests were written and failed before implementation. Browser assertions failed waiting for the missing score before UI implementation. No auth, vault, permission or socket ownership implementation changed.

Live verification: canonical Finviz map, versioned hierarchy and performance endpoints returned 200; connector produced 500 constituents across 11 sectors. CNN graphdata returned HTTP 418 (bot rejection); CNN's public page has no embedded numeric reading. The initial CNN integration was covered with fake data, but a live CNN score was unavailable from this machine. Daniel subsequently chose the independent feed instead (see the as-built note). No Yahoo probe was made for this extension.

Validation results are recorded below after the full run. Work stays on the existing branch and is staged only; Daniel commits.

## Initial validation

- `npm test`: 727 tests, 726 passed, 1 skipped, 0 failed. Nine new connector/route tests also passed in isolation after the canonical-URL assertion was added.
- `npm --prefix cli test`: 39 passed.
- App rebuilt with `assemble.py`; overview and heat-map `check.sh` checks print `OK`.
- All 27 top-level `app/tests/*.mjs` suites run one at a time. Agent City live initially failed a floor-name persistence assertion under load; it passed when rerun alone. All other suites, including both Markets suites and Social, passed on the full run.
- `node desktop/test.mjs` and `bash ops/test.sh`: passed.
- Visual inspection: desktop with chat panel and a Playwright-rendered 390px phone. Browser checks cover 503 synthetic constituents, proportional areas, daily-change labels, no-data styling, keyboard ticker navigation, sector filtering, stale/unavailable snapshots, escaped names, and tile bounds at 1440/900/390px. The real Finviz feed currently returns 500 constituents; fixtures intentionally use 503 to avoid hardcoding a count.
- No real vault, application data, Keychain or repo `.env` read; no dependency, install, commit, push or branch change. Existing staged Markets, Weather and desktop work retained.

## Independent-feed follow-up

- Source documentation: https://feargreedchart.com/api-docs and https://feargreedchart.com/methodology. GET `https://feargreedchart.com/api/?action=all` returns `score.score`, a millisecond provider timestamp `ts`, and daily history `recent`. No API key or added dependency.
- Live request returned HTTP 200. The captured response passed through the new connector: score 40, category Fear, previous close 22, week 32, month 63, year 54. Only one source request was made; the adapter was verified against that captured response without a second network call.
- CNN URLs and claims removed from the panel, sample data, aria labels and assist context. FearGreedChart is attributed and linked. The provider snapshot timestamp is distinguished from Helios's fetch timestamp.
- Red first: five backend assertions failed against the CNN adapter; the browser assertion failed on the old CNN attribution and five-minute interval. Tests cover independent category boundaries, valid zero, historical gaps, missing/invalid history, calendar ends and separate cache intervals.
- Separate UI timers use per-panel pending requests: simultaneous five- and fifteen-minute ticks both run; duplicate requests for the same panel are suppressed. A browser regression test failed with the shared pending flag and now verifies both refresh calls and timer cleanup.
- Final validation recorded below after the required run. Concurrent unrelated repo changes are left untouched.

### Follow-up validation

- `npm test`: 725 tests, 724 passed, 1 skipped, 0 failed. The 12 connector/route tests also pass in isolation.
- `npm --prefix cli test`: 39 passed.
- App assembled through `assemble.py`; overview and heat-map `check.sh` checks print `OK`.
- Every current top-level `app/tests/*.mjs` suite ran sequentially. The added simultaneous-refresh regression failed as expected with the shared pending flag; after the fix, `markets-live.mjs` and `markets-quote-live.mjs` both passed again. Every other browser suite passed in the full run.
- `node desktop/test.mjs` and `bash ops/test.sh`: passed.
- Five files changed for this provider switch; no dependencies, secrets, real application data, CNN requests or Yahoo requests. Stage only; no commit or push.
