# Crypto chart ranges

Daniel reported that crypto charts only work on Today and 90 days. The connector routed those two ranges to Coinbase while routing 5 days, 1 month, 1 year and 5 years to Yahoo, whose yfinance transport is blocked from this IP.

**As built:** all six ranges for the existing Coinbase crypto list now use Coinbase Exchange's public read-only endpoints. Yahoo remains the provider for market symbols and previously unlisted crypto symbols. No new dependencies, hosts, secrets or account access.

## Behavior

- Today: 5-minute candles; 5 days: 15-minute candles; 1 month: hourly candles; 90 days and 1 year: daily candles; 5 years: UTC Monday weekly OHLCV aggregated from daily candles.
- Explicit start/end windows respect Coinbase's maximum of 300 buckets per request. Pages are clipped to their bounds, deduplicated, sorted and filtered against future timestamps. Calendar-month/year starts clamp month ends. Partial current intervals and boundary weeks are retained; missing intervals are never synthesized.
- Recent pages refresh each minute for intraday series and each ten minutes for daily series. Archived pages cache for a day; daily pages are shared across 90-day, 1-year and 5-year views. Price stats still update every five seconds and amend only the current candle. Cached past candles are never rewritten with a current price.
- Page keys are bounded by symbol, interval and page number rather than accumulating a new key for every date. Known-good pages survive failed or empty refreshes. Empty archive windows with no prior data may predate a listing; those can remain empty. Existing one-minute failure backoff applies.
- Coinbase requests are paced at 250 ms apart per connector instance. Tests inject a zero gap and fake data. The board fallback shares the same live connector, price cache and daily pages.
- Existing input validation, session guards, read-only behavior and listed/unlisted provider boundary remain intact. A coin that Coinbase does not carry still cannot produce Coinbase history; no data is fabricated.

Coinbase documentation: https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles and https://docs.cdp.coinbase.com/exchange/rest-api/rate-limits. Public limits are 10 requests/second, up to 15 in bursts. Historical candles may have gaps and should not be frequently re-polled.

## Verification

The all-ranges and pagination regression tests failed before implementation. Unit fixtures now check all six ranges with Yahoo throwing, complete bounded windows, page overlap, future timestamps, weekly OHLCV, shared daily pages, live-price refresh without archive refetches, empty/failing refresh retention and backoff. Existing market, crypto precision and input tests remain in place.

Live Bitcoin verification succeeded with Yahoo explicitly disabled: 5 years 262 weekly candles; 1 year 366 daily candles; 90 days 91 daily candles; 1 month 745 hourly candles; 5 days 481 fifteen-minute candles; Today 289 five-minute candles. These counts include partial current intervals and depend on the calendar/window. All six returned `live`. Fourteen HTTP requests total loaded all six views, with both the year and 90-day selections reusing the five-year daily cache without an additional request. No Yahoo live request was made.

Full repo test results will be recorded below. Work remains on the current branch and will be staged only; Daniel commits.

## Final validation

- `node --test brain/test/live-prices.test.ts`: 21 passed.
- `npm test`: 742 tests, 741 passed, 1 skipped, 0 failed.
- `npm --prefix cli test`: 39 passed.
- App assembled through `assemble.py`; Markets overview `check.sh` prints `OK`.
- All 27 top-level browser suites ran one at a time and passed, including Markets overview, quote ranges and Real estate. The quote suite now exercises all six crypto range buttons, range-specific candle counts, period labels and live status.
- `node desktop/test.mjs` and `bash ops/test.sh`: passed.
- Four files changed for this fix, staged only. Existing staged Markets/Real estate/refactor/test-audit work preserved. No commit, push, new branch/worktree, dependency, real-vault/application-data access, repo `.env` access or live Yahoo request.
