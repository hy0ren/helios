# Helios build: phases overview

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md` (§7 build order). This file holds the decisions every phase plan shares, so the phase plans don't repeat them. Read it first, then the phase plan.

| Phase | Plan | Delivers | Done when |
|---|---|---|---|
| 1 | [Foundation](2026-10-24-phase-1-foundation.md) | Brain service, vault layout, event log, permission engine, passkey sign-in, Electron app serving the ported UI | The app opens on real (empty) data, writes to the vault, and the status chip reflects the real Studio |
| 2 | [Offline core](2026-10-24-phase-2-offline-core.md) | Local models, model router, chat in the panel, Chats section, offline knowledge, ⌘K search | Helios answers with the internet off |
| 3 | [Briefing](2026-10-24-phase-3-briefing.md) | Scheduler, Google OAuth, Gmail, Calendar (two-way), Plaid (read-only), markets, news, Connectors section, daily/weekly/yearly briefings | A real briefing is in the vault at 5:30 AM |
| 4 | [Social](2026-10-24-phase-4-social.md) | Apple Contacts and iMessage import, People notes, cadence and drifting, Social and Romantic pillars | Drifting friends are found without typing anything |
| 5 | [Agents](2026-10-24-phase-5-agents.md) | Agent definitions and realms, job runner for Claude Code / Codex / local coder, approvals (passkey step-up on TCP, native dialog on the desktop), Helios MCP for agents, Jobs, Notifications, Activity log, web push, phone access, tool hub | An agent works overnight, asks on the phone, and the log shows exactly what it did |
| 6 | [Everything else](2026-10-24-phase-6-pillars-projects-city.md) | Agent city on real agents, Hermes Agent, Professional, Financial, Wellness pillars, Projects | Every rail section runs on real data |
| 7 | [Voice](2026-10-24-phase-7-voice.md) | Local speech-to-text and text-to-speech, push to talk through the orb (wake word dropped Nov 9) | A spoken back-and-forth works at the desk and on the phone |

**Two tracks share one brain.** Phases 1–7 build the brain plus the app (the Electron window on the Mac and the phone web app). The `helios` CLI is a separate track with its own two parts, building a third client on the same brain, so each part waits for the brain pieces it needs:

| CLI part | Plan | Delivers | Can start after |
|---|---|---|---|
| A | [CLI harness](2026-10-26-cli-harness.md) | `helios` in the terminal: a Claude Code-style agent (read, edit, run, search, permission prompts) on local models, Claude or Codex; sessions survive closing the terminal | Phase 2 (router, local models, chat) |
| B | [CLI harness](2026-10-26-cli-harness.md) | Subagents, saved teams, team proposals, background team runs, hub skills and MCP servers, approvals for outward actions | Phase 5 (agents user, jobs, approvals, tool hub) |

Phases run in order. Each one leaves Helios usable. Agents can't touch anything real until phase 5, when approvals and permissions exist.

## Where things stand (Nov 9, 2026)

All seven phases and both CLI parts are built and tested on temporary data. Each plan opens with an **As built** note: what changed from the plan, what isn't verified, what was deferred.

| What's left | Who |
|---|---|
| Run `ops/install.sh`, `ops/agent-user.sh` and `ops/hermes.sh`; register the passkey | Daniel, on the Studio |
| Download models and libraries; connect real accounts; pair the iPhone; grant microphone and screen permissions | Daniel, on the Studio |
| Check everything marked "Not verified" against real hardware and data | Daniel, on the Studio |
| Wire `sendDraft` so an approved agent can send new email | Build (Phase 5 gap) |
| Commit the staged work | Daniel |

**Staged since Phase 7, no phase plan:** Settings, the Usage page and button, Spaces (sections, pillars and notes added in the app), Trash, the real Chats list, and `cursor-agent` and `opencode` as agent tools. See spec §5.11.

## Before each phase (decisions from spec §8 / §10)

- **Phase 2:** pick the local general and coder models (done; recorded in §10).
- **Phase 3:** create a Google Cloud OAuth desktop client and a Plaid account (read-only products only, §7a). Pick nothing else: market and news sources are decided below.
- **Phase 5:** confirm the §8 calls "tool hub takeover" and "subscription caps".
- **Phase 6:** confirm the §8 call "Health Auto Export".

## Shared decisions (spec §9 leaves these to the builder)

- **Repo layout** (repo root):
  - `brain/`: the always-on service. TypeScript, run directly by Node (type stripping), ES modules.
  - `app/`: the UI. The prototype moves here unchanged in style: vanilla JS, `shell/` + `sections/`, assembled by `assemble.py` into `app/dist/index.html`.
  - `desktop/`: Electron: the main window and the desktop companion, both reaching the brain over the owner-only socket.
  - `cli/`: the `helios` terminal client.
  - `ops/`: launchd plists, setup scripts, `tailscale serve` config.
  - `tools/`: the small non-Node helpers (Python, Swift, shell) for models, voice, Garmin, Contacts and desktop context.
- **Runtime:** Node ≥ 24 (type stripping on by default, `node:sqlite`, `node:test`). Python ≥ 3.12 only inside `tools/`.
- **Dependencies:** add a package only when a task names it. Named across all phases: `yaml`, `fast-xml-parser`, `smol-toml`, `@simplewebauthn/server` + `@simplewebauthn/browser`, `web-push`, `@modelcontextprotocol/sdk`, `electron`, `diff`, and `ink` with `react` for the CLI. No web framework: `node:http` and Server-Sent Events.
- **Tests:** `node --test brain/test/` for the brain; the prototype's Playwright checks (`app/tests/*.mjs`, `app/check.sh`) for the UI.
- **Process model:** the brain runs under launchd (`ops/com.helios.brain.plist`), binds `127.0.0.1:4100`, and serves both the API and `app/dist`. Electron loads the app through a `helios://` scheme proxied to the owner-only socket. The phone reaches it through `tailscale serve` (HTTPS on the tailnet). Nothing listens on a public interface.
- **Vault:** `HELIOS_VAULT` (default `~/Helios/Vault`). Helios writes only under `<vault>/Helios/` (§8 "existing Obsidian vault"). Every note Helios writes has frontmatter `id`, `type`, `created`, `updated`, `source` (`vault|service|user` + ref) and `sensitivity` (`local|summary|cloud`, §7b).
- **Source of truth:** the vault. The SQLite file at `~/Library/Application Support/Helios/index.db` is a cache rebuilt from the vault and the event log; deleting it loses nothing (resilience principle, §1).
- **Event log:** every action, run, notification and approval is appended as one JSON line to `<vault>/Helios/System/Log/YYYY-MM-DD.jsonl`. The Activity log, Notifications and the audit trail are views of it.
- **API shape:** `GET /api/<collection>` returns the records the UI's `Helios.data.load(type, source)` already expects (`app/DATA-CONTRACTS.md`, `app/models.d.ts`), for the 19 collections: agents, mail, events, proposals, chats, jobs, knowledge, connectors, runs, people, tools, projects, training, accounts, cards, holdings, transactions, notifications, notes. `GET /api/stream` is the SSE channel that tells the UI which collection changed.
- **Secrets:** macOS Keychain through the `security` CLI, service name `helios`. Never in the vault, the repo or the index.
- **Who can act:** the desktop app reaches the brain over an owner-only Unix socket (`<dataDir>/brain.sock`, dir 0700, socket 0600): macOS proves the caller is Daniel's user, so no passkey is needed there. Browsers and the phone use TCP with a passkey session (Face ID on the phone). Every approval needs a fresh check: a passkey step-up over TCP, or a native confirm dialog owned by Electron's main process on the socket. Agents run as separate macOS users (`helios-agent` for cloud tools, `helios-agent-local` for local models), with no read access to Daniel's home (vault, Helios data dir, Messages); they can still reach `127.0.0.1:4100`, so a request without a passkey-backed session can never read or approve anything (phase 1 builds this; phase 5 creates the users).

## Global constraints (every phase)

- Assistant name: **Helios**, never "Jarvis" (§2).
- Model access: Claude and OpenAI only through Daniel's subscriptions: the Claude Code CLI and Codex CLI, signed in, run headless. Never API keys (§3).
- Finances are read-only. No agent may purchase, pay, move money or trade, even with approval (§7a, §7d). `purchase` and `money.move` are always `deny`.
- Every outward action (send, post, apply, install) becomes a "Needs you" item (§4).
- Data sensitivity is enforced by the model router: local-only data never reaches Claude or Codex; email and calendar are summarized locally first (§7b).
- Nothing exposed to the public internet (§4).
- Visual direction stays the prototype's: flight deck with a touch of precision instrument; never brutalist, never generic AI-startup (§6, `app/DESIGN.md`).
- Git: **stage only** (`git add`). Daniel commits and pushes. Every plan's "Stage" step stops at `git add`.
