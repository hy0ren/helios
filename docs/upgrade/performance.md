# Synthetic performance evaluation

Run from the repository root with Node 24:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH node tools/benchmark/workloads.mjs
```

The script creates and removes a temporary fixture, uses an in-memory index, and
never reads the real vault or a project. It takes one warm-up and three timed
samples and prints sorted samples and their median as JSON. Existing helpers are
used only when their local binaries are present. File search is compared through
the real sandboxed worker on macOS; helper and fallback results must agree.
Activity filtering also checks helper and fallback results for equality. Run the
individual helpers' normal test suites for their wider compatibility and failure
coverage. No production data or system installation is required.

## Reference run

Measured on an Apple M3 Pro, macOS arm64, Node v24.22.1, with built helper
binaries and a warm filesystem cache. Numbers are elapsed milliseconds, medians
of three; they are not cold-start, memory, battery, or phone measurements.
Concurrent system activity and fixture size affect the result.

| Workload | Median ms | Interpretation |
| --- | ---: | --- |
| Git diff, 100,000 synthetic lines | 28.23 | Existing Git is already fast on this fixture. |
| Parse 10,000 synthetic Git history records | 1.68 | NUL-separated IDs, dates and subjects validated with the project commit ID pattern. |
| Index 3,000 small synthetic notes | 1,487.07 | Bulk indexing is the largest measured operation; profile rebuild and transaction costs before choosing an optimization. |
| Retrieve one indexed query | 0.18 | SQLite FTS is already fast on this fixture. |
| Select 200 FTS candidates | 5.82 | This measures candidate selection, not model or semantic ranking. |
| Build graph, 3,000 notes and links | 8.24 | No new helper justified by this fixture. |
| Filter sparse activity, Rust plus Node validation | 4.59 | Same result as fallback; approximately 2.5× faster here. |
| Filter sparse activity, Node fallback | 11.26 | Existing fallback remains necessary. |
| Compress synthetic log with Node gzip | 4.35 | Compression proxy only; not an application log-compression pipeline. |
| Hash 400 synthetic files | 6.14 | Duplicate-detection proxy, not a complete duplicate finder. |
| Build 10,000-edge adjacency map | 0.70 | Dependency-analysis proxy; no repository parser or analysis is measured. |
| Folder picker, bounded Node walk | 3.89 | Small fixture; the fallback has different traversal limits. |
| Build folder index, fresh Rust process | 7.36 | Startup dominates this small fixture. |
| Folder picker, warm Rust index | 1.75 | Reuse amortizes the index build; approximately 2.2× faster than the bounded walk here. |
| Project content search, Rust helper | 11.36 | Same result as the fallback on this fixture; approximately 4.7× faster. |
| Project content search, Node worker | 53.76 | Existing fallback remains necessary. |

These measurements support retaining the three existing helpers, not adding a
new one. No application optimization or new Rust helper was introduced on this
evidence. The indexing result warrants profiling against realistic synthetic
vaults before changing the code. The duplicate and dependency figures are
building-block proxies and do not demonstrate a product feature or an
end-to-end speedup. The search benchmark measures SQLite candidate selection,
not the downstream relevance ranking or semantic search. The graph fixture has
no person or project mention lookups and does not measure rendering.

The history proxy times parsing only. It excludes walking an actual Git repository.
The benchmark creates no Git history. It does not measure cold-cache disk behavior,
peak memory, malformed input, cancellation or recovery. File search tests separately
exercise invalid patterns and encodings, missing helpers, cancellation and recovery. The existing `app/tests/perf.mjs` measures app startup and API
latency on a separate 3,000-note fixture; run it for those budgets. Before
proposing another Rust helper, measure the actual hot path and compare matching
outputs, sandbox behavior, startup cost and the existing fallback on realistic
fixtures.

## Integrated client and brain

The baseline is the pre-upgrade checkout at 43a6515. This comparison uses
`node app/tests/perf.mjs` with the same 3,000-note fixture and Chrome's
4 Mbps network profile. The first three columns are individual runs. The last column gives
medians of three additional runs on the final code, including medians of
the individual p95s. Small changes can reflect other work on the Mac.

| Measurement | Before | First integration | Concurrent full suite | Final median |
|---|---:|---:|---:|---:|
| Brain startup | 1,009 ms | 791 ms | 1,260 ms | 874 ms |
| Signed-in phone overview | 2,020 ms | 2,013 ms | 1,990 ms | 2,013 ms |
| Compressed initial document | 619,896 B | 601,989 B | 603,566 B | 603,567 B |
| First content on fixture phone | 392 ms | 316 ms | 320 ms | 320 ms |
| Ready fixture overview | 1,518 ms | 1,449 ms | 1,463 ms | 1,466 ms |
| Health p95 | 251.2 ms | 109.4 ms | 103.0 ms | 85.5 ms |
| Owner search p95 | 10.9 ms | 18.2 ms | 17.4 ms | 16.6 ms |

The concurrent suite ran alongside other fixture checks. The three further startup measurements were 874, 949 and 859 ms. Startup varies enough that a consistent
speedup is unproven. Search now checks the current note and its sensitivity.
It was slower but within the 200 ms budget. The new Map started drawing
at 131 ms and settled at 836 ms, with a slowest work slice of 9.9 ms.
The earlier checkout had no comparable Map.

A separate lookup test, `node tools/benchmark/handoff.mjs`, used 3,000
synthetic chats. Resolving the last saved chat by scanning all records took
25.284 ms at the median. Its indexed path lookup took 0.010 ms. Both returned
the same path. This measurement excludes authorization and vault reads.

The responsiveness fixture navigated six times on a 390 px viewport. It saw
152 frames with a 16.7 ms p95 interval, none over 50 ms, and no transition
overlays left behind. The DOM went from 802 nodes to 805. Concurrent health
polls made one request instead of twelve. Hidden tabs stop their polling
timer and refresh on return. The gzip cache is bounded at 64 entries.
The concurrent full run saw 146 frames, a 16.8 ms p95 interval and one
interval over 50 ms. These checks do not measure power draw or guarantee
long-session stability.

## Repeated navigation and timeline rendering

Run `node tools/benchmark/navigation.mjs` in a fixture environment. Chrome
cycles through About, Missions, Time Machine and Overview 60 times at 390 px
with reduced motion. It collects garbage before recording each sample.
The first test failed. The idle orb loop retained disconnected canvases,
their particles and entire Overview pages. It now drops detached entries
and unregisters the observer even when the microphone is idle.

| Chrome counter | Before, 40 visits | Before, 240 | After, 40 | After, 240 |
|---|---:|---:|---:|---:|
| DOM nodes | 4,078 | 18,478 | 1,198 | 1,198 |
| JS listeners | 268 | 568 | 208 | 208 |
| JS heap used, bytes | 11,454,876 | 35,125,596 | 6,785,040 | 7,140,352 |

This exercise checks retained browser objects over repeated navigation. It
does not predict whole-process memory over several days. In a separate
480-event test, Time Machine kept at most 80 event rows mounted after
pagination. The test crosses unmounted blocks with Tab and Shift+Tab and
checks that unsent review text survives.

## Final staged checkout

A separate full verification on the staged runtime measured startup at 742 ms,
health p95 at 203.9 ms and owner search p95 at 12.6 ms. Signed-in phone
readiness took 2,005 ms. The fixture document was 603,567 compressed bytes,
first content took 320 ms and the fixture overview was ready in 1,477 ms.
The transition sample saw 151 frames with a 16.7 ms p95 gap, none over
50 ms and no retained transition overlays. The three-run median above
remains the comparison point.
