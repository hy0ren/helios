# Markets sentiment and S&P 500 heat map

Daniel requested an automatically updating Fear & Greed index and a red/green S&P 500 map like the supplied stock-map screenshot. This extends the completed Markets analysis plan; its deferred M1–M9 and Stooq benchmark are outside this change.

## Scope and contract

- US stock Fear & Greed, from CNN; never silently substitute crypto sentiment. Show score / 100, category, source timestamp and previous close/week/month/year.
- S&P 500 treemap, from Finviz's public map hierarchy and daily performance feed, with company market capitalization determining area. Group by sector and industry, encode daily percent change in red/green, gray for missing change. This explicitly requested chart uses colored tiles; other displays keep the existing flight-deck styling.
- Markets overview includes both panels; Markets > Heat map expands the map and offers a sector filter. Company tiles are keyboard-accessible links to existing quote pages. Responsive layout supports phone, desktop and the chat panel.
- GET `/api/markets/sentiment` and `/api/markets/heatmap`, under the existing session guard. No writes, secrets, new dependencies or Yahoo requests.
- Response: `{source, status: 'ok'|'stale'|'unavailable', fetchedAt, data}`. Sentiment data: `{score,rating,asOf,previousClose,week,month,year}`. Map data: `{rows:[{symbol,name,sector,industry,marketCap,pct}]}`; marketCap in USD, pct nullable.
- Shared on-demand cache for five minutes; one in-flight load per panel; fifteen-minute backoff on failures. Map structure refreshes daily. Keep last good snapshots and original timestamps in memory. UI polls every five minutes while visible and stops on leave. No polling if nobody asks.
- Finviz quotes can be delayed; fetch time is labeled as fetch time rather than trade time. Company market cap is distinguished from official index weights. Reject maps below 450 valid constituents or 90% daily-change coverage, retaining last good data.
- External text is escaped, never executed or included as free-text `data-ai` context. Finviz's versioned module is parsed strictly as a JSON-compatible object literal. Asset paths are restricted to Finviz's fixed asset directory. Requests have timeouts, no redirects and bounded bodies.

## As built

Backend unit tests and route tests were written and failed before implementation. Browser assertions failed waiting for the missing score before UI implementation. No auth, vault, permission or socket ownership implementation changed.

Live verification: canonical Finviz map, versioned hierarchy and performance endpoints returned 200; connector produced 500 constituents across 11 sectors. CNN graphdata returned HTTP 418 (bot rejection); CNN's public page has no embedded numeric reading. The sentiment integration is implemented and covered with fake data, but a live CNN score remains unverified/unavailable from this machine. No Yahoo probe was made for this extension.

Validation results are recorded below after the full run. Work stays on the existing branch and is staged only; Daniel commits.

## Validation

- `npm test`: 727 tests, 726 passed, 1 skipped, 0 failed. Nine new connector/route tests also passed in isolation after the canonical-URL assertion was added.
- `npm --prefix cli test`: 39 passed.
- App rebuilt with `assemble.py`; overview and heat-map `check.sh` checks print `OK`.
- All 27 top-level `app/tests/*.mjs` suites run one at a time. Agent City live initially failed a floor-name persistence assertion under load; it passed when rerun alone. All other suites, including both Markets suites and Social, passed on the full run.
- `node desktop/test.mjs` and `bash ops/test.sh`: passed.
- Visual inspection: desktop with chat panel and a Playwright-rendered 390px phone. Browser checks cover 503 synthetic constituents, proportional areas, daily-change labels, no-data styling, keyboard ticker navigation, sector filtering, stale/unavailable snapshots, escaped names, and tile bounds at 1440/900/390px. The real Finviz feed currently returns 500 constituents; fixtures intentionally use 503 to avoid hardcoding a count.
- No real vault, application data, Keychain or repo `.env` read; no dependency, install, commit, push or branch change. Existing staged Markets, Weather and desktop work retained.
