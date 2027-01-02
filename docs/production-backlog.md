# Helios production backlog

Updated Dec 17, 2026. Tick each item off (`- [x]`) as it lands, in the same change.

Sections run from most to least urgent. Items that need a new dependency, CI minutes or the Mac Studio say so, because AGENTS.md makes those Daniel's call. Daniel also keeps a copy as a Claude Doc ("Helios production backlog"); this file is the one agents read and update.

## Done on Dec 7

- [x] **Desktop test no longer takes the keyboard.** In test runs, `desktop/main.mjs` sets the `prohibited` activation policy, so the test's Electron windows never become the active app and typing elsewhere can't land in them.
- [x] **App page gzipped and revalidated.** `serveStatic` in `brain/src/server.ts` gzips text over the network (4.9 MB to 2.3 MB), sends an ETag with `no-cache`, and answers 304 when unchanged. The desktop socket gets it plain.
- [x] **Dependency vulnerabilities fixed.** `npm audit fix` moved 8 packages within their ranges (`cross-spawn`, `ws`, `hono`, `@hono/node-server`, `fast-xml-parser` and 3 others); `npm audit` reports 0.
- [x] **Backups checked nightly.** `ops/backup.sh` runs `restic check --read-data-subset=2%` after each backup.
- [x] **Logs trimmed nightly.** `ops/backup.sh` empties any `~/Library/Logs/Helios/*.log` past 10 MB, keeping one older copy as `.log.1` (`--rotate-logs` does only that).
- [x] **Uncaught app errors shown.** The error trap in `app/shell.html` shows a toast ("Something went wrong on this page…"), at most every 10 seconds.

## Engineering safety nets

GitHub Actions runs the full suite on macOS. The local commit hook is optional.

- [x] **One command for the whole test set.** `npm run check` (`tools/check.mjs`) runs the Rust helper tests and builds, typecheck, brain tests, app build, smoke check, the CLI tests, every browser suite, desktop and ops; `npm run check:fast` is the commit-time subset.
- [ ] **Pre-commit hook.** Run the fast part (brain tests, build, smoke check) before each commit, since commits are made by hand. `.githooks/pre-commit` is written and runs `npm run check:fast`; it takes effect once Daniel enables it with `git config core.hooksPath .githooks`.
- [x] **CI on GitHub.** The Helios checks workflow runs `npm run check` on macOS for pushes, pull requests and manual runs.
- [x] **Typecheck.** `tsconfig.json` plus `typescript` as a dev dependency; `npm run typecheck` (`tsc --noEmit`) checks `brain/src` and `cli/src`.
- [x] **Browser lint.** Both check commands run `npm run lint`. The pinned TypeScript compiler checks JavaScript syntax, unused locals, unreachable code and undeclared names. The vendored WebAuthn script is excluded.
- [x] **Notification cleanup.** The live test disables external probes and stops the fixture process group before deleting its temporary home.
- [x] **Pull request watch state.** Discard stale responses when the linked request changes. The workspace test delays a refresh until after unlink and checks the button state.
- [x] **Studio voice tests.** `brain/src/voice/studio.ts` exists and `brain/test/studio-voice.test.ts` includes a Python listener test against the live fixture server.
- [x] **Split oversized Git and chat modules.** Checkout validation, attachments, diffs, files, hosted reviews and history have separate modules. Each of the five original files is under 2,000 lines.

## Operations

Backups and logs now look after themselves nightly; what remains is proving a restore works and seeing crashes without opening log files.

- [ ] **Real restore drill.** Follow `ops/README.md` on the Studio and record the snapshot ID and comparison counts. The offline suite verifies snapshot selection, byte comparisons, missing files and linked paths with test fixtures.
- [x] **Brain restarts shown in the app.** Uncaught brain crashes land in `~/Library/Logs/Helios/brain.err.log` and launchd restarts the brain silently. Show the last restart time and reason on Studio health, so a crash loop is visible.
- [x] **Backup failures shown in the app.** `/api/health` carries `backup` and Settings shows its state and last time ("Backup verified", "Backup failed", "Backup overdue").
- [ ] **Dependency upkeep.** Run `npm audit` and `npm outdated` monthly. Jan 1 audit fixed the CLI dependency `ws` at 8.23.4. Both lock files then reported zero known vulnerabilities. Repeat monthly. Dec 29 history: `semver` (desktop), `@modelcontextprotocol/sdk`, `fast-xml-parser` and `typescript` updated within their ranges, 0 vulnerabilities in both lock files. Still open: majors `ink` 6 to 8 (CLI), `web-push` 3 to 4 and `diff` 9 to 10; Electron 45.0.0 to 45.8.3 (test the window on the Mac); `@ui-sdk/web` beta 24 to 26; `@simplewebauthn/server` 14.0.3 to 14.2.1 (pinned on purpose: bump with its tests).
- [x] **Team runs leave workspaces behind.** Team workspaces and staged tars are never cleaned up, and a brain restart in the middle of a run marks it failed without collecting its patch (CLI harness Task 12 ledger).

## Performance on the phone

The original 4.9 MB page is now split into the initial shell and lazy section bundles. See [current phone measurements](upgrade/performance.md).

- [x] **Move the inline images out.** `app/assemble.py` writes the city WebPs to `dist/assets/` and the page references them; the built page is 2.1 MB, down from 4.9 MB.
- [x] **Load section code on demand.** `assemble.py` emits `Helios.sectionScripts`; `route()` in `app/shell/10-core.js` loads a section's bundle the first time that section opens.
- [x] **Simulated phone startup.** At 390 px and 4 Mbps, `app/tests/perf.mjs` checks a cold authenticated Overview with agents, projects, runs and notifications ready in under 5 seconds. A separate fixture checks first content under 4 seconds, Overview under 5 seconds and compressed HTML under 800 KB.

## UI and UX

The browser audit uses a temporary vault and simulated desktop and phone viewports. Voice and touch acceptance on physical devices remain separate.

- [x] **Desktop and phone screenshot sweep.** `app/tests/visual-audit.mjs` checks over 100 live routes at 1440 and 390 px with fixture data, including baseline comparisons for Helios, Luna and Apollo on recommended connectors.
- [x] **Phone layouts.** Checked connectors, inbox, log, settings, usage, pillars, plots, wellness and real estate at 390 px. Settings switches have 44 px tap targets.
- [x] **Automated accessibility scan.** `axe-core` is a dev dependency; `app/tests/visual-audit.mjs` runs it (WCAG 2.0/2.1 A and AA plus best practice) over registered pages at both widths, with extra palette coverage on Recommended.
- [x] **Connectors on the utility layout.** `connectors.js` renders `h.group` rows (spec `docs/superpowers/specs/2026-11-22-utility-pages-cleanup.md`).
- [x] **Calendar feed names.** Long feed names wrap in full. The connector contract test checks for clipping.
- [x] **Agent City inputs.** Checked 28 px desktop and 40 px phone select controls.
- [x] **Density and actions.** Verified the Overview clock, connector plurals and full feed labels. Removed duplicate primary Reconnect actions.
- [x] **Codex effort levels.** `CODEX_LEVELS` in `brain/src/agents.ts` includes `none` and `minimal`, and the agents dialog offers whatever `/api/agent-models` reports.
- [x] **Cited answers.** A chat turn gets up to 5 numbered passages from your notes to cite, `/research` searches them in rounds and answers with citations, and agents' `vault_search` uses the same search. A cloud model only gets cloud-level notes.
- [x] **Map.** A section after Chats draws your notes, people, projects and chats as a graph of links, citations and mentions, with search, filters and every connection as a list. Titles only, for your screen: no model or agent can open it.
- [x] **Suggested memories.** Each night Helios reads what you wrote in the last day's chats and suggests lasting facts in Settings, Memory. Nothing is remembered until you accept it. Accepted ones stay with local models unless you tick "Use with Claude and Codex", which only a shareable chat offers.
- [x] **Standing watches.** Briefings, Watches (or `/watch` in chat) keeps checking a page or a question, at most hourly, and tells you once when there is news. A page is judged by Claude, or by a local model if the watch is private. A question goes to an agent that can only look: Claude and Codex agents get the web and none of your notes, local ones your notes and no web.

## Voice and local models

- [x] **Studio voice listener (`brain/src/voice/studio.ts`).** The wake word gate (paused until `Voice.md` enables it), a listener token that opens only the studio routes, refusal of sessions, wrong tokens and the socket on those routes, and in-order reply playback with voice states. `brain/test/studio-voice.test.ts` covers all of it; only real-hardware acceptance remains.
- [x] **Local hand-off when Free is chosen.** With a coder-only local model, Free picked explicitly and the sensitivity raised, the hand-off throws "Local model unavailable" instead of continuing (parked in the Free backend ledger until the Studio has models). Fixed: `local()` uses whichever role is loaded, in either direction, so a coder-only model answers the general hand-off (and a `Local general` window) instead of throwing; `brain/test/harness-backends.test.ts` covers both.
- [x] **Local answers follow the saved effort.** Local still gets the deep step-by-step prompt and a 4,096-token budget from the saved effort, so its answers run longer than expected (effort-controls ledger, Minor 7). Fixed: `localEffort` in `harness/backends/local.ts` gives Low/Medium 2,048 tokens and no step-by-step line, High and above 4,096 with it; Free keeps its own budget.

## Needs the Mac Studio or Daniel's own steps

These can't be done from code: they need the hardware, an install, or a real account.

- [ ] **Voice on real hardware.** Install ffmpeg, Whisper, Kokoro and a trained wake model, then run the operator acceptance from the Phase 7 plan (Studio, iPhone).
- [ ] **Markets live-data recheck.** Yahoo refused connections from this IP on Nov 10, so wick clipping and the profile thread pool were never checked on live data.
- [ ] **Run one backup by hand.** The nightly job runs `ops/backup.sh` straight from the repo, so the new `restic check` and log trim apply by themselves; one run by hand (`bash ops/backup.sh`) confirms the check passes on the real repository.
- [ ] **Old `.env` copy in iCloud.** Since the Dec 5 move out of iCloud, an older cloud copy of `.env` may remain there until it is deleted.

"Ledger" means the local decision log in `.superpowers/sdd/<plan>/progress.md` (not in git).
