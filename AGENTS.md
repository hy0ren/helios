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
- Rust (Daniel's call Dec 4): a new standalone helper whose speed, memory or safety clearly matters (a file indexer, a git or diff engine, a sandbox or process helper) may be written in Rust, once the need is measured, not guessed. Each one is a single binary the brain runs as a separate process, like `claude` or `restic`: its own folder with a `Cargo.toml`, its own `cargo test`, built by its own `tools/<name>/build.sh` into a git-ignored `bin/` and listed in `ops/README.md` (no build step added to `brain/` or the app; the brain keeps working without the binary). The first is `tools/folder-index`, passing data as JSON over stdin/stdout or arguments. The second, `tools/file-search` (agents' grep, glob and project search, crate `regex` only), is a port Daniel chose on Dec 4: it runs under the same sandbox profile as the Node worker, hands anything it can't match exactly back to the worker (exit 3), and `brain/test/harness-file-search.test.ts` keeps the two answering the same. Secrets never go in its arguments, and every security rule below still applies to it. Existing TypeScript and JavaScript stay as they are, the brain stays TypeScript and the app stays JavaScript: don't port working code to Rust, and don't add Rust to the brain as a native addon or to the app as WebAssembly.
- The repo is out of iCloud (Daniel's call Dec 5): it lives at `~/Documents/GitHub/helios.nosync`, with `helios` a link to it, so keep using the `helios` path. Never rename it back or move it into a synced folder: iCloud evicts files (flag `dataless` in `ls -lO`), and a read of one blocks until it downloads, which is what once held the brain's startup up for minutes.

## Code graph

- For every coding task, follow the `code-graph` skill (Daniel's call Dec 24): `.agents/skills/code-graph/SKILL.md`, linked at `.claude/skills/code-graph`. Applies to every agent and subagent.
- Run `tools/code-graph/graph.sh explore "<symbol or question>"` before grep or reading whole files, and `tools/code-graph/graph.sh impact <symbol>` before changing a shared function. It updates its local index on each call; use grep for CSS, HTML, docs and plain strings.
- The index is `.codegraph/` (git-ignored, safe to delete). CodeGraph is pinned in `tools/code-graph/`, never in the root `package.json`: `ops/install.sh` copies the root `node_modules`, and its runtime is 300 MB.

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
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/invisible-chat.mjs # invisible chats leave nothing behind
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/perf.mjs        # startup and API latency budgets on a 3,000-note vault
for f in app/tests/*.mjs; do PATH=/opt/homebrew/opt/node@24/bin:$PATH node "$f" || echo "FAIL $f"; done # every browser suite, part of the full set
PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/test.mjs          # Electron window
bash ops/test.sh                                                        # ops scripts (offline)
```

Run the tests that cover what you changed, and the full set before you stage. Tests use temp folders; never point them at real data.

## Never touch real data or the system

- Don't read or write `~/Helios/` (the real vault) or `~/Library/Application Support/Helios/` (sessions, passkeys, index, socket).
- Don't run `ops/install.sh`, `ops/grant-folder.sh`, `launchctl`, `tailscale`, `restic`, `sysadminctl` or `sudo`. Those are Daniel's steps.
- Don't register passkeys or sign in on Daniel's behalf.

## Plans and past decisions

- Design spec (the authority): `docs/superpowers/specs/2026-10-22-helios-design.md`.
- Shared decisions and phase order: `docs/superpowers/plans/2026-10-24-phases-overview.md`. Phases 1–7 build the brain and app; the CLI is a separate track (`docs/superpowers/plans/2026-10-26-cli-harness.md`, Part A after Phase 2, Part B after Phase 5).
- Per-phase plans: `docs/superpowers/plans/2026-10-24-phase-<n>-*.md`. Work one task at a time, in order: write the failing test, implement, make it pass, stage. Each plan opens with an "As built" note; where it disagrees with the steps below it, the note is right.
- Phases 1–7 and both CLI parts are built. Full decision logs are local, not in git: `.superpowers/sdd/<plan>/progress.md`. Read the lines starting `- Ruling:` and `Phase 5` in the Phase 1 log before changing auth, the socket, the vault or the permission engine, and don't reverse a ruling without telling Daniel.
- If the plan and the code disagree, the spec decides. If you can't tell, stop and ask.
- Open work beyond the phases (safety nets, ops, phone performance, UI and UX, unbuilt features): `docs/production-backlog.md`. Pick from it when asked what to do next, and tick an item (`- [x]`) in the same change that finishes it.

## Security invariants (never loosen these)

- **Money:** finances are read-only. `purchase` and `money.move` are always `deny` in `brain/src/policy.ts`, even with approval or saved limits. No payment, transfer or trading API, ever.
- **Model access:** Claude and OpenAI only through the `claude` and `codex` CLIs on Daniel's subscriptions. Never call the Anthropic or OpenAI HTTP APIs, and never set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`. Agents may also run on `cursor-agent` and `opencode` on those tools' own sign-ins (Daniel's choice, Nov 7): both are walled off from local-only notes like Hermes, and OpenCode has the Anthropic and OpenAI providers disabled.
- **Free:** (`brain/src/free.ts`, Daniel's call Nov 18) free OpenAI-format providers as the last fallback. Cloud-level context only, keys in `.env` (`GROQ_API_KEY` and so on) sent only as a Bearer header, never local-level notes, never background agents. Daniel's call Nov 19: FreeLLMAPI (a local router, `127.0.0.1` only) comes first and holds the provider keys in its own encrypted store; Helios keeps only its unified key (`FREELLMAPI_API_KEY`). Never expose it beyond loopback.
- **Harnesses in granted folders:** Daniel's calls on Nov 12 and Nov 16 (spec `2026-11-16-harness-windows-design.md`) reverse the sandbox rulings for four project-window harnesses only: Cursor, OpenCode, Hermes and Antigravity. In a folder Daniel granted, they run as `helios-agent` and edit files and run commands without asking. A grant is made only by Daniel with `sudo bash ops/grant-folder.sh grant <folder>`, recorded in the root-owned `/Users/Shared/Helios/grants`; the brain reads it on every create, `/config` change and turn (`brain/src/harness/grants.ts`) and never writes it. What stays true: never the vault, brain data or Daniel's home itself; no added folders; a turn runs only at `cloud` sensitivity with Daniel's text alone (no vault context, project memory, Helios tools, skills or job token; Hermes's window token, below, is the one exception); OpenCode keeps `anthropic` and `openai` disabled. Claude, Codex and local project windows keep Ask first.
- **Granted folders never widen permissions:** allow rules in a granted folder's `.helios/` are ignored (deny rules still apply) and Always allow there is kept in brain data (`permissions.ts`); OpenCode runs with its config inline and project config off; a window above the asker's level is named `(local-only window)` in anything a model reads.
- **Dispatchers:** Daniel's calls on Nov 17 (spec `2026-11-17-dispatcher-design.md`): a project window on Claude, Codex, a local model or Hermes may open other windows without a prompt, but only in a known folder (a granted folder or a live project's folder, or inside one, resolved first; never the vault, brain data or a folder holding either), at most 4 working and 12 over its life, refused in Plan, never in a looser mode than its own, and only on local models once it is above `cloud`. A window it opened can't open or ask windows; wait, read and stop reach only windows it opened. All of these rules live in the harness (`brain/src/harness/session.ts`), shared by the harness tools and the agent routes. A Hermes turn gets a window token (`createWindowTokens` in `brain/src/agent-api.ts`): made per turn, bound to that window, dead when the turn ends, passed only in its environment, never in argv, logs, URLs or events. It runs the six window tools and nothing else: every other agent route (vault, approvals, email, calendar, delegate) refuses it. An answer or read above `cloud` is withheld from Hermes. The grant gate above still decides where Cursor, OpenCode, Hermes and Antigravity may run.
- **Crew:** Daniel's calls on Dec 24 (spec `2026-12-24-crew-design.md`): in Comms, Hermes hands work to the orchestrator, it to the lead, the lead to at most 30 agents, and each agent to at most 4 subagents, with 12 crew jobs running at once and 160 per request. Only `comms_crew` does this, one level at a time (`brain/src/crew.ts`); `comms_spawn` keeps its own limits. Crew agents never get more than the lead's realm and permissions, and an orchestrator or lead on a local model is refused.
- **Muse and Dot:** Daniel's calls on Dec 24: his muse.ai agent through useapi.net (a third party) and his OpenAI Dot through Slack (`brain/src/outside.ts`). They get only the message Daniel typed to them: never context, vault content, an agent's words or anything from a thread with a `local` message. Their answers never wake an agent, and Helios never answers Muse's permission requests. Keys are `.env` lines (`USEAPI_TOKEN`, `MUSE_EMAIL`, `DOT_SLACK_*`), sent only to `api.useapi.net` and `slack.com`.
- **Invisible chats:** Daniel's call on Dec 25 (spec `2026-12-25-invisible-design.md`): a turn with `invisible: true` writes nothing (vault, index, log, title, chat folder, CLI session, browser storage), and is never held for following. Anything new that records chats must skip them. Their sensitivity level still carries from turn to turn. Hiding from screen sharing only asks macOS; never call it guaranteed, and never disguise the app or evade monitoring software.
- **Data sensitivity:** notes marked `local` (Financial, Wellness, People, Romantic and, Daniel's call Dec 24, Social by default) are processed only by local models; email and calendar reach a cloud model only as a local summary. The strictest of the note's and its folder's level wins. One exception, Daniel's call Dec 24: a memory accepted from a cloud chat's suggestion with "Use with Claude and Codex" ticked goes to those two through `memory.recall` only, and only while that chat is still cloud. Its note stays `local`.
- **Vault location:** the brain refuses to start on a vault inside a git repository or a cloud-synced folder (`vaultProblem`). Don't loosen this.
- **Vault paths:** every vault path goes through `Vault.resolve` (realpath inside `<vault>/Helios/`, case-insensitive folder matching). Writes are atomic (tmp file with `wx`, then rename).
- **Who can read or act:**
  - Every `/api/*` route on TCP needs a passkey session: cookie plus `X-Helios-Session` header. The exceptions are `/api/auth/*` and the cookie-only `/api/stream`.
  - The Unix socket is trusted only because its folder is `0700` and owned by Daniel. Keep the ownership checks in `brain/src/server.ts` (`prepareSocket`) and `desktop/main.mjs` (`ownSocket`).
  - Never expose the socket over the network.
- **Approvals:** single-use, scoped to agent, action and detail, valid 10 minutes, recorded in the log before the action runs. They are minted only from a fresh passkey step-up (TCP) or a native confirm dialog owned by Electron's main process (socket). Never mint them from a request body or from page content.
- **Network:** bind `127.0.0.1` only. Nothing listens publicly. The phone reaches the brain only through `tailscale serve` to the TCP port, set up by `ops/install.sh` when `HELIOS_TS_HOST` is set.
- **Secrets:** Daniel's call Nov 19: every secret lives in the gitignored `.env` at the repo root (mode `0600`), not the Keychain. `brain/src/secrets.ts` is the only reader and writer in the brain (item `plaid-abc` is the line `PLAID_ABC=`, written as a base64 envelope, atomically); `tools/secret-exec/helios-secret-exec.sh` reads it for MCP servers and `ops/backup.sh`. The file is parsed on each use and never loaded into the process environment, so agents can't inherit it, and the harness keeps every agent's file tools off `.env` (`harness/protected.ts`). Daniel's call Dec 1: one secret does reach agents. `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) goes in the environment of `helios-agent`'s Claude jobs only, never `helios-agent-local`'s, and the runner redacts it from what a job reports. Never commit it, and never put a secret in the vault, the repo's tracked files, logs, URLs or process arguments. The repo is excluded from iCloud (`helios.nosync`, Dec 5), so `.env` no longer syncs; an older cloud copy may remain in iCloud until Daniel deletes it. One exception, Daniel's call on Nov 9: the FRED and EIA keys go in the request URL because those services accept them nowhere else, only over HTTPS to `api.stlouisfed.org` and `api.eia.gov` from `brain/src/connectors/markets.ts`, and never in logs or error text. The OpenWeather key (`OPENWEATHER_API_KEY`, Nov 12) is sent only in the `x-api-key` header to `api.openweathermap.org`; the app never asks for it or accepts it.
- **Resilience:** the SQLite index is a cache. Deleting it must lose nothing; the vault and the daily event log are the truth.

## Style

- Match the surrounding code: small files with one job, few comments, no new abstractions without a second use.
- UI follows `app/DESIGN.md`: flight-deck dark, rounded controls, ember for Helios and things needing Daniel, arc blue for machines working, sentence case. Never brutalist, never generic AI-startup. The assistant is always called "Helios".
- Corners are concentric (Daniel's call, Dec 5, `app/DESIGN.md` "Concentric corners"): a rounded element nested in another takes the outer radius minus the gap between their edges, written from the parent's token (`max(0px, calc(var(--r-float) - 6px))`). Check it on every new or changed surface, in every section.
- UI behavior follows the `ui-sdk` skill (Daniel's call Dec 4): `.agents/skills/ui-sdk/`, linked at `.claude/skills/ui-sdk`, copied from `vercel-labs/ui` (`packages/core/skills/ui-sdk`, Apache-2.0). Read it before building or changing an interactive control: keyboard, focus, selection, dismissal, popups, ARIA, names on every control, agent-ready UI, its tests. Use its web components (`<ui-select>`, `<ui-switch>`, `<ui-dialog>`…) instead of hand-rolling a listbox, menu, dialog, tabs or switch. Look still comes from `app/DESIGN.md`; `app/shell/17-ui-sdk.css` maps its `--ui-*` tokens onto Helios colours, and section CSS styles parts by `data-slot` and state attributes.
- ui-sdk is the npm package `@ui-sdk/web`, pinned in `package.json`. `assemble.py` copies its browser build (`node_modules/@ui-sdk/web/browser/`) to `dist/ui-sdk/`, and `shell.html` loads it from the brain. Its loader imports each component's module the first time its tag appears, so app code just writes the markup. Docs for the installed version are in `node_modules/@ui-sdk/web/docs/` (start at `llms.txt`). The app loads it only from the brain, never from `ui-sdk.dev`. To update, bump it with npm, then run `app/tests/ui-sdk.mjs` and `desktop/test.mjs`. The `check.sh` smoke test opens the page as a file, where module scripts don't load, so ui-sdk only works in tests that go through a brain.
