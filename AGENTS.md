# Helios: instructions for coding agents

Helios is Daniel's personal AI hub: a Node brain service on his Mac, a vanilla-JS app shown in an Electron window and on his phone, and a `helios` CLI. Read this whole file before changing anything.

## Branch workflow preference

- Always implement, build, and test in the currently checked-out branch.
- Do not create or switch to a feature branch or separate worktree unless Daniel explicitly requests it.
- This preference applies to future tasks across projects.

## Git: stage only

- Never run `git commit`, `git push`, `gh pr create`, `git push --tags`, or anything else that writes history or a remote. Daniel reviews and commits himself.
- When work is ready, `git add` the files you changed and stop. New files: `git add` them too.
- Never run `git reset`, `git checkout -- <file>`, `git stash`, `git clean` or `git rebase` on work you didn't make in this session.
- Other agents (Claude) may have staged work in the index. Don't unstage or rewrite it.

## Toolchain

- Node 24 is required, and it is not the default `node` (that is 22). Prefix every Node command:
  `PATH=/opt/homebrew/opt/node@24/bin:$PATH`
- TypeScript runs directly through Node's type stripping: erasable syntax only (no enums, namespaces or parameter properties), import with `.ts` extensions, no build step for `brain/`.
- Python 3 runs `app/assemble.py`. Playwright is not a project dependency; UI tests find a bundled copy themselves.
- Add a dependency only when the plan task names it.
- The repo sits in `~/Documents`, which iCloud can evict. A file flagged `dataless` (`ls -lO`) blocks any read until it downloads, so keep wide scans out of `.superpowers/` and bound anything that must read there.

## Layout

- `brain/`: the service (`brain/src/main.ts`). It serves the API on `127.0.0.1:4100` (passkey sessions) and an owner-only Unix socket `~/Library/Application Support/Helios/brain.sock` (the desktop app).
- `app/`: the UI. Edit `app/shell/` and `app/sections/`, never `app/dist/` (generated). `app/shell/07-webauthn.js` is a vendored library: don't edit it.
- `desktop/`: Electron (`desktop/main.mjs`, plain JS: Electron doesn't strip types).
- `cli/`: the `helios` terminal client (Ink), a third client of the same brain.
- `ops/`: launchd plists, install and backup scripts.
- `.superpowers/brainstorm/.../build/`: the frozen design prototype. Read it for reference; never edit it.

## Commands

```
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test                       # brain unit tests
python3 app/assemble.py --out app/dist/index.html                       # build the app
bash app/check.sh app/dist/index.html '#/command/overview?mock=1'       # must print OK
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/live-source.mjs # live app against a real brain
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/voice-live.mjs # voice on a real brain, Chrome's fake mic, fake speech services
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/contracts-search-policy.mjs
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/agent-city.mjs
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/calendar.mjs
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/settings-live.mjs # settings, usage, chat thinking levels, Chats list
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/perf.mjs        # startup and API latency budgets on a 3,000-note vault
for f in app/tests/*.mjs; do PATH=/opt/homebrew/opt/node@24/bin:$PATH node "$f" || echo "FAIL $f"; done # every browser suite, part of the full set
PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/test.mjs          # Electron window
bash ops/test.sh                                                        # ops scripts (offline)
```

Run the tests that cover what you changed, and the full set before you stage. Tests use temp folders; never point them at real data.

## Never touch real data or the system

- Don't read or write `~/Helios/` (the real vault) or `~/Library/Application Support/Helios/` (sessions, passkeys, index, socket).
- Don't run `ops/install.sh`, `launchctl`, `tailscale`, `restic`, `security add-generic-password`, `sysadminctl` or `sudo`. Those are Daniel's steps.
- Don't register passkeys or sign in on Daniel's behalf.

## Plans and past decisions

- Design spec (the authority): `docs/superpowers/specs/2026-10-22-helios-design.md`.
- Shared decisions and phase order: `docs/superpowers/plans/2026-10-24-phases-overview.md`. Phases 1–7 build the brain and app; the CLI is a separate track (`docs/superpowers/plans/2026-10-26-cli-harness.md`, Part A after Phase 2, Part B after Phase 5).
- Per-phase plans: `docs/superpowers/plans/2026-10-24-phase-<n>-*.md`. Work one task at a time, in order: write the failing test, implement, make it pass, stage. Each plan opens with an "As built" note; where it disagrees with the steps below it, the note is right.
- Phases 1–7 and both CLI parts are built. Full decision logs are local, not in git: `.superpowers/sdd/<plan>/progress.md`. Read the lines starting `- Ruling:` and `Phase 5` in the Phase 1 log before changing auth, the socket, the vault or the permission engine, and don't reverse a ruling without telling Daniel.
- If the plan and the code disagree, the spec decides. If you can't tell, stop and ask.

## Security invariants (never loosen these)

- **Money:** finances are read-only. `purchase` and `money.move` are always `deny` in `brain/src/policy.ts`, even with approval or saved limits. No payment, transfer or trading API, ever.
- **Model access:** Claude and OpenAI only through the `claude` and `codex` CLIs on Daniel's subscriptions. Never call the Anthropic or OpenAI HTTP APIs, and never set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`. Agents may also run on `cursor-agent` and `opencode` on those tools' own sign-ins (Daniel's choice, Nov 7): both are walled off from local-only notes like Hermes, and OpenCode has the Anthropic and OpenAI providers disabled.
- **Data sensitivity:** notes marked `local` (Financial, Wellness, People, Romantic by default) are processed only by local models; email and calendar reach a cloud model only as a local summary. The strictest of the note's and its folder's level wins.
- **Vault location:** the brain refuses to start on a vault inside a git repository or a cloud-synced folder (`vaultProblem`). Don't loosen this.
- **Vault paths:** every vault path goes through `Vault.resolve` (realpath inside `<vault>/Helios/`, case-insensitive folder matching). Writes are atomic (tmp file with `wx`, then rename).
- **Who can read or act:**
  - Every `/api/*` route on TCP needs a passkey session: cookie plus `X-Helios-Session` header. The exceptions are `/api/auth/*` and the cookie-only `/api/stream`.
  - The Unix socket is trusted only because its folder is `0700` and owned by Daniel. Keep the ownership checks in `brain/src/server.ts` (`prepareSocket`) and `desktop/main.mjs` (`ownSocket`).
  - Never expose the socket over the network.
- **Approvals:** single-use, scoped to agent, action and detail, valid 10 minutes, recorded in the log before the action runs. They are minted only from a fresh passkey step-up (TCP) or a native confirm dialog owned by Electron's main process (socket). Never mint them from a request body or from page content.
- **Network:** bind `127.0.0.1` only. Nothing listens publicly. The phone reaches the brain only through `tailscale serve` to the TCP port, set up by `ops/install.sh` when `HELIOS_TS_HOST` is set.
- **Secrets:** macOS Keychain only (service `helios`). Never in the vault, the repo, logs, URLs or process arguments. One exception, Daniel's call on Nov 9: the FRED and EIA keys go in the request URL because those services accept them nowhere else, only over HTTPS to `api.stlouisfed.org` and `api.eia.gov` from `brain/src/connectors/markets.ts`, and never in logs or error text. Those two keys may also live in the gitignored `.env` at the repo root (`FRED_API_KEY`, `EIA_API_KEY`); only `markets.ts` reads them, and the file is never loaded into the process environment, so agents can't inherit it. Daniel's call on Nov 12: the OpenWeather key lives only there (`OPENWEATHER_API_KEY`), read the same way only by `brain/src/weather.ts` and sent only in the `x-api-key` header to `api.openweathermap.org`; the app never asks for it or accepts it.
- **Resilience:** the SQLite index is a cache. Deleting it must lose nothing; the vault and the daily event log are the truth.

## Style

- Match the surrounding code: small files with one job, few comments, no new abstractions without a second use.
- UI follows `app/DESIGN.md`: flight-deck dark, rounded controls, ember for Helios and things needing Daniel, arc blue for machines working, sentence case. Never brutalist, never generic AI-startup. The assistant is always called "Helios".
