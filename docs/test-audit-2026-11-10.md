# Test audit — November 10, 2026

The suite has some duplication, but the audit did not justify a broad purge. Most retained cases exercise distinct outcomes: invalid inputs, recovery after restart, failed persistence, concurrent requests, privacy routing, or the connection between a client and the brain. Similar assertions at a unit boundary and a real client boundary are not automatically redundant.

## Scope and method

Inventoried brain, CLI, browser, desktop, ops and Python voice tests; reviewed case names across the inventory and inspected implementations and overlapping coverage for removal candidates. This was a risk-based review, not a mutation-testing measurement of every assertion's fault-detection value. No production code changed.

The baseline brain runner reported **727 cases** across 80 files. There were **27 browser scripts**, five CLI test files, seven desktop test scripts and a separate desktop restart integration script, two ops scripts, and one Python voice test file. Browser and shell scripts contain many assertions, so their file counts cannot be added to the brain case count as if they were individual cases.

## Cuts and retained protection

| Removed case or script | Reason and remaining protection |
| --- | --- |
| `brain/test/smoke.test.ts` | Only instantiated Node's in-memory SQLite. The actual index, search and connector tests already require working SQLite and TypeScript stripping. |
| `collections.test.ts`: “has the 20 collections” | Checked a literal registry size without checking behavior. Rebuild, mapping, lookup, unknown-key and API tests remain. |
| `imessage.test.ts`: Apple timestamp/local-date case | Recreated the same fixture as the preceding test and checked a weaker consequence of the exact timestamp equality already asserted there. |
| `plaid.test.ts`: forbidden product source scan | Combined with the existing finance source scan. Kept Plaid's broader forbidden-word check and finance's endpoint check; finance legitimately classifies historical transfer transactions. Policy execution tests remain. |
| `review-fixes.test.ts`: Hermes terminal/toolset case | Combined the terminal assertion with `hermes.test.ts`'s existing config test, avoiding a second subprocess and YAML parse. |
| `app/tests/no-fixtures.mjs` | Repeated empty-vault brain startup, browser startup, passkey setup and a whole-app page sweep. Moved its prototype-name and Sample-badge checks into `live-source.mjs`; that sweep now uses the same section/page enumeration as the deleted script. |

Result: **722 brain cases across 79 files**, **26 browser scripts**. Three removed brain cases were consolidated or already covered by stronger assertions; two were low-value checks of the runtime or a literal count. The remaining tests have not been certified equally valuable, but there was insufficient evidence to remove more without weakening meaningful protection.

## What stays

- Privacy, approvals, read-only finance, socket ownership and path confinement checks. Different denial paths and race conditions protect different ways these guarantees can fail.
- Connector unit tests plus client integration tests. Correct provider mapping does not prove the UI sends the correct request, displays failures, or refreshes after an event.
- Voice unit and browser tests. Synthetic media tests cover cancellation races; the live fake-microphone suite covers actual encoding, decoding and playback.
- Agent City mock and live scripts. The mock script additionally covers drag/drop, undo after floor removal, renumbering, layout and corrupt saved state.
- The performance suite. It measures startup and request latency on a 3,000-note fixture rather than asserting implementation details.
- Watcher tests, despite intermittent timeouts during the audit. Losing edits from an open vault is a real failure; deleting a flaky regression test would hide the problem.

## Validation

- Final brain run: 722 cases; 721 passed, zero failed, one optional ffmpeg test skipped (it requires `HELIOS_TEST_FFMPEG`).
- CLI: all 39 cases passed.
- All 26 browser scripts passed, including the consolidated empty-vault sweep and the performance budgets.
- All seven desktop scripts and the separate real-process restart integration passed, including packaging and companion checks.
- App assembly and the headless app check passed (`OK`).
- Offline ops checks and the Python voice cancellation test passed.
- `git diff --check` passed.

The unmodified baseline had a watcher timeout, and targeted reruns also showed watcher timeouts. All five watcher cases passed in the final full brain run. This remains a reliability concern, not a reason to remove their coverage. The operator-only `ops/test-agent-user.sh` was inspected but not executed: it requires real accounts, sudo and the real vault/socket, which this project's agent instructions prohibit.

Tests used disposable data. No production code, real vault, installed service, credentials or remote history was changed by this audit.
