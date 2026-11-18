# Dispatcher: implementation plan

> **For agentic workers:** implement task by task. Failing test first, then code, then stage with `git add` (never commit).

**Goal:** a project window (Claude, Codex, local, or Hermes) can open, wait for, read, message and stop other windows in known folders.

**Architecture:** four new operations beside `ask_session` in `brain/src/harness/tools/sessions.ts`, enforced in one place and exposed twice: as harness tools, and through the agent API and Helios MCP server for Hermes with a per-turn window token.

**Tech stack:** Node 24 TypeScript (brain), vanilla JS (app). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-17-dispatcher-design.md` (read it first; it decides).

## Global constraints

- AGENTS.md rules are binding: stage only; Node 24 PATH prefix; never touch `~/Helios/`, `~/Library/Application Support/Helios/` or `/Users/Shared/Helios`; no sudo; tests use temp folders, fake backends and fake CLIs.
- Policy, auth, approvals, the socket, the grants gate and Hermes's ops config are not changed. The window token never authorises vault, approval, email, calendar or delegate routes.
- The token travels only in the environment (as the job token does), never in argv, logs, URLs or events.
- Every rule lives in one function used by both the harness tools and the agent API: no second copy.
- Exact copy is in the spec; use it verbatim.
- Don't edit `app/sections/weather*`, `brain/src/weather.ts`, `app/dist/`, `app/shell/07-webauthn.js`, `.superpowers/`, `ops/hermes.sh`.

## Review focus

1. A dispatcher opening five windows in one burst of parallel tool calls: exactly four start. Test in Task 1.
2. A known-folder check racing a session being trashed, or a folder given as a symlink or with `..`: resolved first, refused when it leaves known ground. Test in Task 1.
3. A window token used after its turn ended, or for another session's windows: refused. Test in Task 1.
4. An opened window that rises to local-only while Hermes waits on it: the answer is withheld with the spec's line. Test in Task 1.
5. Brain restart: who opened what is kept with the sessions (so limits, one-level and whose-windows rules still hold) or, if not kept, everything fails closed. Test in Task 1.

## Shared interface (wire)

- Session summary gains `openedBy?: string` (the dispatcher's session id).
- `tool_call` events for `open_session`, `wait_session`, `read_session`, `stop_session` carry `title` (the target's title) like `ask_session`; `open_session` also carries `session` (the new id) on its `tool_result`.
- Agent API: `POST /api/agent/<tool>` with `authorization: Job <window token>` for the six tools.

## Task 1: brain

**Files:** modify `brain/src/harness/tools/sessions.ts`, `brain/src/harness/session.ts`, `brain/src/harness/backends/external.ts`, `brain/src/agent-api.ts`, `brain/src/mcp/server.ts`, `brain/src/main.ts` (wiring only), `AGENTS.md`; create `brain/test/harness-dispatch.test.ts`. Touch `brain/src/harness/permissions.ts` and `cli/` only if needed.

- [ ] Write `brain/test/harness-dispatch.test.ts` covering the spec's brain list and Review focus 1-5. Run; it fails.
- [ ] The four operations and their rules in `tools/sessions.ts`; `openedBy` kept with the session.
- [ ] The window token (made per Hermes turn, bound to the session, revoked when the turn ends) and the six agent routes in `agent-api.ts`; the six tools in `mcp/server.ts`; `external.ts` passes the token and URL to Hermes only.
- [ ] `AGENTS.md`: one paragraph (Daniel's Nov 17 decisions; the window token and what it can't do).
- [ ] `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test` and `cd cli && npm test` pass. Stage.

## Task 2: app

**Files:** modify `app/sections/chats-workspace-project.js`, `app/sections/chats-workspace.css` if needed, `app/tests/workspace.mjs`.

- [ ] Tests first per the spec's app list.
- [ ] The four new row kinds, sharing the "Asked" row's code and click behaviour.
- [ ] Assemble, `check.sh` OK, `workspace.mjs`, `chat.mjs`, `settings-live.mjs` pass. Stage.

## Task 3: full set (orchestrator)

`npm test`; `cd cli && npm test`; assemble + `check.sh`; every `app/tests/*.mjs`; `desktop/test.mjs`; `bash ops/test.sh`. Stage the spec and this plan.
