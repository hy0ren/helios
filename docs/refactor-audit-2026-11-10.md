# Refactor audit — November 10, 2026

A review of brain, app, desktop and CLI source found a few mechanical improvements worth making now. Most backend files already have a narrow purpose. The largest maintenance opportunities are in the frontend controllers and server routing; those need focused work rather than broad extraction during a cleanup pass.

## Implemented

### Share identical local date and time helpers

`brain/src/dates.ts` replaces twelve copies of local calendar-date formatting, three copies of clock formatting and three copies of local-midnight calculation. Callers include log/index records, jobs, scheduling, calendars, weekly reviews, routines, training and connector health. The old `routines.ts` export of `localDay` remains available.

This is a maintenance improvement: the same rule now has one implementation. Existing formatting, timezone interpretation, date arithmetic, file paths and timestamps are preserved. UTC-based calculations remain separate. Locale-based formatting and policy replay were left alone to keep this change mechanical and avoid touching permission behavior.

### Give the shared market cache its own module

Moved `createMemo` from `connectors/live-prices.ts` into `connectors/memo.ts`, where both the live-price and research connectors import it. Its implementation is unchanged, including cache lifetimes, request coalescing, last-good fallback and one-minute failure backoff. This gives an already-shared component a file that describes its responsibility; it does not add another caching abstraction.

### Remove an unused export

Removed `people.ts`'s `undismiss` function. Repository reference checks found no consumers, including tests and executable entry points. Existing contact deletion and restoration paths remain unchanged and covered by the spaces, people and browser suites.

## Other findings

| Opportunity | Why it was left for focused work |
| --- | --- |
| `app/sections/agents.js` (about 1,600 lines) and `app/shell/30-panel.js` (about 1,200) | These mix rendering, dialogs, event handling and state. Extracting cohesive features could help, but moving closures without understanding their state and cleanup ownership risks regressions. |
| `brain/src/server.ts` (about 885 lines) | Route groups could move into separate modules. The order of guards, methods and routes matters, so a generic route framework would be a larger and riskier change than this audit warrants. |
| Browser test startup repeated across many scripts | A shared isolated-brain/browser fixture could reduce maintenance substantially. This changes test infrastructure across many files and should be its own pass, with per-suite overrides preserved. |
| Similar connector request/cache code | Providers differ in authentication, allowed hosts, redaction, retries, stale-data rules and backoff. A universal connector wrapper would introduce policy knobs and could conceal important differences. |
| Dense one-line functions | Expand them when changing the relevant feature. Repository-wide formatting would create a large review diff without improving behavior. |

No new dependencies or user-facing behavior were introduced. No runtime speedup is claimed for this cleanup.

## Verification

- Existing targeted suites: 126 cases passed before and after the refactor.
- One-off old/new helper comparisons: 120,060 passed across UTC, Asia/Tokyo, America/New_York and Australia/Adelaide, spanning leap years and daylight-saving transitions; invalid dates were included.
- The moved cache implementation was compared directly with its original source and is identical.
- Full brain suite: 725 cases, 724 passed and one optional ffmpeg test skipped. The case count includes separate Markets test additions present during the run.
- All 26 browser scripts passed, including two isolated reruns described below; all 39 CLI cases passed.
- All seven desktop scripts, the separate real-process restart integration, offline ops checks, Python voice test, app build and headless app check passed.
- `git diff --check` passed. The operator-only real-account/sudo checks remain outside the permitted automated test set.

Two browser checks needed reruns. `live-source.mjs` detected source modifications during its initial run and correctly reported that the brain needed restarting; it passed with source files stable. `projects-live.mjs` initially observed a checked project step in the API response while its file still contained `false`; its isolated rerun passed. That API/file-state timing mismatch merits a focused follow-up rather than changing persistence behavior during this refactor.

All runs use disposable data. Separate Markets edits appearing during this audit are outside this refactor and were left untouched.
