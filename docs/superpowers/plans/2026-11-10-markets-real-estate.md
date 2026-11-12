# Markets real estate

Daniel requested a Real estate tab in Markets to follow apartment rent versus buy costs, housing/condo valuations and rents in Orange County/Irvine, New York, Los Angeles, San Francisco, Silicon Valley, greater Austin and greater Seattle.

**As built:** Zillow Research coverage verified for all eight regions through September 2026. Local Irvine and Orange County rents are the broader all-rental series; metro apartment rents are multifamily-only. The tab and read-only API are implemented; validation results follow below.

## Implementation scope

- Eight named regions: Irvine city; Orange County, CA; New York metro; Los Angeles metro; San Francisco metro; San Jose metro (a Silicon Valley proxy); Austin metro; Seattle metro. Metro boundaries are labeled, including the overlap of LA/Orange County and the limits of the San Jose proxy.
- Zillow Research public monthly CSVs: ZHVI all-home values and condo/co-op values; ZORI multifamily asking rents for metros, and all-rental asking rents for Irvine/Orange County where the available local series is broader. Never relabel a metro or broader rental series as local apartment-only data. No listing scraping, keys, dependencies or Yahoo calls.
- Shared daily cache of selected rows only, in-flight deduplication, bounded streaming reads and timeouts. Retain last good figures and original fetch/publication dates on individual dataset failures, with backoff. Missing data is null, never zero or substituted across geographies. Monthly lag is visible.
- GET `/api/markets/real-estate` under the existing session guard and connectors-disabled switch. No vault or system data access and no transaction actions.
- UI: regional comparison rows; housing versus condo/apartment mode; selected-region price/rent trends with monthly/yearly changes and 1/3/5-year ranges; adjustable rent-versus-buy monthly cash-flow scenario.
- Purchase/rent inputs default to regional benchmarks, explicitly not matched units. Financing/ownership inputs are editable assumptions: down payment, mortgage rate and term, property tax, HOA, insurance, maintenance and PMI. Show principal separately. No buy/sell verdict, forecast or claimed investment breakeven; closing/selling costs, opportunity cost and appreciation are excluded and labeled.
- Tests first: fixture CSVs cover region identity, quoted CSV, missing months, exact year-over-year comparisons, staleness/backoff and partial failures. Browser tests use a temp brain and fake data, covering navigation, selection, charts, assumptions, errors and phone layout. Full repo checks before staging; no commits or pushes.

Source definitions: https://www.zillow.com/research/data/ (ZHVI and ZORI definitions, property types and publication cadence). Coverage evidence and validation will be recorded below.

## Source and coverage verification

Ten public CSVs were checked: metro all-home ZHVI, condo/co-op ZHVI, all-rental ZORI and multifamily ZORI; county and city all-home ZHVI, condo/co-op ZHVI and all-rental ZORI. Regions are matched by numeric RegionID plus name, state and geographic type, not text search or city-name coincidence. Verified IDs: Irvine 52650, Orange County CA 1286, New York 394913, Los Angeles 753899, San Francisco 395057, San Jose 395059, Austin 394355 and Seattle 395078.

The production connector fetched all ten selected datasets with a maximum of two concurrent requests in about four seconds. All 30 available region/metric combinations were populated with September 30, 2026 observations. An immediate second view made no additional network requests. Full large files are not cached: streaming reads stop after the selected regions and only their histories are retained. The source request budget is 30 seconds overall with 15 seconds per request, a 64 MiB transfer cap and a 256 KiB record cap.

Live values sampled: Irvine condo/co-op typical value $1,153,348 and all-rental asking rent $3,604/month; greater Austin condo/co-op typical value $339,426 and multifamily asking rent $1,446/month. These are separate regional populations, not matched comparable units. Precise inputs and source URLs remain in the connector and its tests; no personal housing or financial data was used.

Tests confirmed missing-month comparisons stay null, regressed source dates cannot replace newer cached observations, a numeric ID with the wrong state fails closed, and publication age remains separate from fetch time. New backend, route and browser tests were observed failing before implementation. The browser scenario independently checks $500,000 price / 20% down / 6% / 30 years: P&I $2,398.20; all-in monthly cash outflow $3,756.54 with the fixture's tax/HOA/insurance/maintenance assumptions. Zero-rate, full-down-payment and empty-input cases are covered.

## Final validation

- `npm test`: 735 tests, 734 passed, 1 skipped, 0 failed. Ten new connector/route tests also passed in isolation.
- `npm --prefix cli test`: 39 passed.
- App built only through `python3 app/assemble.py --out app/dist/index.html`; overview and real-estate `check.sh` checks print `OK`.
- All 27 top-level `app/tests/*.mjs` suites ran sequentially. Projects live passed its assertions but initially failed deleting its temporary home directory (`ENOTEMPTY`); it passed completely when rerun alone. Every other browser suite passed, including Real estate and both existing Markets suites.
- `node desktop/test.mjs` and `bash ops/test.sh`: passed.
- Visual QA: desktop with chat panel, 900px and 390px layouts, plus rendered phone trend panels. Comparison cells and overall page bounds are checked; the chat drawer is explicitly closed for phone checks. A cramped comparison header found during visual inspection was fixed and rechecked.
- The scenario test independently validates the amortization/cost result, zero interest, 100% down payment, invalid/empty inputs, region/mode defaults and preserved editable fields. Keyboard history sliders and pointer readouts use real dates; missing months break the line rather than invent interpolated observations.
- Current branch retained; only this feature's eleven files are staged. Concurrent staged Markets sentiment, test-audit and refactor work remain intact. No commits, pushes, added dependencies, real-vault/application-data reads or repo `.env` reads.
