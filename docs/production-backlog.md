# Helios production backlog

Dec 7, 2026. Helios works, but its safety nets are thin: nothing runs the tests automatically, types are never checked, and several pages were never checked on a phone. Every item below was checked against the repo on Dec 7. Tick each one off (`- [x]`) as it lands, in the same change.

Sections run from most to least urgent. Items that need a new dependency, CI minutes or the Mac Studio say so, because AGENTS.md makes those Daniel's call. Daniel also keeps a copy as a Claude Doc ("Helios production backlog"); this file is the one agents read and update.

## Done on Dec 7

Staged, not committed.

- [x] **Desktop test no longer takes the keyboard.** In test runs, `desktop/main.mjs` sets the `prohibited` activation policy, so the test's Electron windows never become the active app and typing elsewhere can't land in them.
- [x] **App page gzipped and revalidated.** `serveStatic` in `brain/src/server.ts` gzips text over the network (4.9 MB to 2.3 MB), sends an ETag with `no-cache`, and answers 304 when unchanged. The desktop socket gets it plain.
- [x] **Dependency vulnerabilities fixed.** `npm audit fix` moved 8 packages within their ranges (`cross-spawn`, `ws`, `hono`, `@hono/node-server`, `fast-xml-parser` and 3 others); `npm audit` reports 0.
- [x] **Backups checked nightly.** `ops/backup.sh` runs `restic check --read-data-subset=2%` after each backup.
- [x] **Logs trimmed nightly.** `ops/backup.sh` empties any `~/Library/Logs/Helios/*.log` past 10 MB, keeping one older copy as `.log.1` (`--rotate-logs` does only that).
- [x] **Uncaught app errors shown.** The error trap in `app/shell.html` shows a toast ("Something went wrong on this page…"), at most every 10 seconds.

## Engineering safety nets

The tests are good, but nothing runs them unless someone remembers to.

- [x] **One command for the whole test set.** `npm run check` (`tools/check.mjs`) runs the Rust helper tests and builds, typecheck, brain tests, app build, smoke check, the CLI tests, every browser suite, desktop and ops; `npm run check:fast` is the commit-time subset.
- [ ] **Pre-commit hook.** Run the fast part (brain tests, build, smoke check) before each commit, since commits are made by hand. `.githooks/pre-commit` is written and runs `npm run check:fast`; it takes effect once Daniel enables it with `git config core.hooksPath .githooks`.
- [ ] **CI on GitHub (Daniel's call).** The repo has no `.github/` folder. The brain and app suites run on Linux; the desktop test needs a macOS runner, which costs more minutes.
- [x] **Typecheck.** `tsconfig.json` plus `typescript` as a dev dependency; `npm run typecheck` (`tsc --noEmit`) checks `brain/src` and `cli/src`.
- [ ] **Linter (Daniel's call: adds a dev dependency).** No ESLint or Biome. Catches unused variables, unreachable code and accidental globals in the app's plain JavaScript.
- [ ] **Flaky suite: `notify-log-live`.** The test passes, then cleanup crashes with `ENOTEMPTY` on `home/.gemini/antigravity-cli`: something still writes there when the temp folder is removed. Fails about one run in two.
- [ ] **Flaky suite: `workspace`.** After the merged pull request step, the "Watch pull request" button sometimes stays disabled (`app/tests/workspace.mjs` around line 3041). Likely a race between the watch state load and the dialog opening.
- [x] **Studio voice tests are skipped.** `brain/src/voice/studio.ts` exists and `brain/test/studio-voice.test.ts` runs 8 tests, none skipped.
- [ ] **Split files over 2,000 lines when next touched:** `chats-workspace-project.js` (2,678), `chats-workspace-project-window.js` (2,283), `git-review.ts` (2,276), `chats-workspace.js` (2,142), `chats-workspace-project-review.js` (2,005). AGENTS.md asks for small files with one job; split only as part of other work there.

## Operations

Backups and logs now look after themselves nightly; what remains is proving a restore works and seeing crashes without opening log files.

- [ ] **Restore drill.** Restore one snapshot to a temp folder and diff a few notes against the vault, then write the steps in `ops/README.md`. A nightly `restic check` proves the repository is readable, not that a restore gives back the right files.
- [x] **Brain restarts shown in the app.** Uncaught brain crashes land in `~/Library/Logs/Helios/brain.err.log` and launchd restarts the brain silently. Show the last restart time and reason on Studio health, so a crash loop is visible.
- [x] **Backup failures shown in the app.** `/api/health` carries `backup` and Settings shows its state and last time ("Backup verified", "Backup failed", "Backup overdue").
- [ ] **Dependency upkeep.** Run `npm audit` and `npm outdated` monthly. Open majors as of Dec 7: `ink` 6 to 8 (CLI), `web-push` 3 to 4, `@simplewebauthn/server` 14.0.3 to 14.1.0 (pinned on purpose: bump with its tests).
- [x] **Team runs leave workspaces behind.** Team workspaces and staged tars are never cleaned up, and a brain restart in the middle of a run marks it failed without collecting its patch (CLI harness Task 12 ledger).

## Performance on the phone

The app is one 4.9 MB page; gzip now sends it as 2.3 MB and an unchanged page as an empty 304, but the first load over cellular is still heavy.

- [x] **Move the inline images out.** `app/assemble.py` writes the city WebPs to `dist/assets/` and the page references them; the built page is 2.1 MB, down from 4.9 MB.
- [x] **Load section code on demand.** `assemble.py` emits `Helios.sectionScripts`; `route()` in `app/shell/10-core.js` loads a section's bundle the first time that section opens.
- [x] **Measure it on the phone.** `app/tests/perf.mjs` has a 390 px, 4 Mbps phone budget (first content under 4 s, Overview ready under 5 s) that fails the test on a regression.

## UI and UX

The biggest gap is that nobody has looked at every page at phone width since the Dec 5 concentric-corners rule; these items come from the code, not yet from screenshots.

- [ ] **Screenshot sweep of every page.** Capture all 56 live pages at 1440 px and 390 px with the built-in browser and check them against `app/DESIGN.md`: concentric corners, sentence case, one primary button per page, ember only for Helios and things needing Daniel.
- [ ] **Phone layouts for 9 sections.** These stylesheets have no phone breakpoint: connectors, inbox, log, settings, usage, pillars, pillars-plot, wellness, markets-real-estate. Utility pages may be fine in their one 780 px column; check each at 390 px.
- [x] **Automated accessibility scan.** `axe-core` is a dev dependency; `app/tests/visual-audit.mjs` runs it (WCAG 2.0/2.1 A and AA plus best practice) over every page at both widths and in all three themes.
- [x] **Connectors on the utility layout.** `connectors.js` renders `h.group` rows (spec `docs/superpowers/specs/2026-11-22-utility-pages-cleanup.md`).
- [ ] **Connectors: Google Calendar tag cut mid-word.** The third tag reads "Professi" after the no-wrap fix; an overflow chip (+1) would fix it.
- [ ] **Agent city inputs at 30 px.** `.ac-who` and `.bd-sel` inputs in `agents.css` are 30 px; the rest of the app moved to 28 px.
- [ ] **Minor polish from the density pass:** `--t-2xl` at 1360 px and below also shrinks the Overview clock; "needs attention" plural; the +N chip has no ARIA role; some tool pages show two primary buttons.
- [x] **Codex effort levels.** `CODEX_LEVELS` in `brain/src/agents.ts` includes `none` and `minimal`, and the agents dialog offers whatever `/api/agent-models` reports.

## Features not yet built

The Studio voice listener is the one feature in the design spec still missing from the code.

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
