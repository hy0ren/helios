# Windows talk to each other: implementation plan

> **For agentic workers:** implement task by task. Failing test first, then code, then stage with `git add` (never commit).

**Goal:** project windows can message each other, and Daniel can talk to a subagent in its window.

**Architecture:** two new harness tools (`list_sessions`, `ask_session`) that drive another session's turn through the harness itself, and a kept per-role conversation inside the task tool with a route to send it messages. The app renders the new events and gives the subagent window a composer.

**Tech stack:** Node 24 TypeScript with type stripping (brain), vanilla JS (app). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-17-windows-talk-design.md` (read it first; it decides).

## Global constraints

- AGENTS.md rules are binding: stage only; Node 24 PATH prefix; never touch `~/Helios/`, `~/Library/Application Support/Helios/` or `/Users/Shared/Helios`; no sudo; tests use temp folders and fake backends.
- Policy, auth, approvals, the socket and the grants gate are not touched. Outward actions still need approvals as today.
- Local-only content never reaches a cloud model: the two sensitivity rules in the spec are tested, not assumed.
- Exact copy: "This window has local-only context. Ask a window on a local model."; "<title> is busy. Try again when it finishes."; "<title> was stopped."; "<title> hasn't answered yet."; "That subagent isn't running any more."; "Daniel talked to <role> directly: <answer>"; "Tell <role>…"; "Queued, <role> will read this after its current step"; "From <title>"; "Asked <title>".
- Don't edit `app/sections/weather*`, `brain/src/weather.ts`, `app/dist/`, `app/shell/07-webauthn.js`, `.superpowers/`.

## Review focus

1. Two sessions asking each other at the same moment: neither deadlocks; one hop only. Test in Task 1.
2. A target that raises its own sensitivity mid-answer: the sender's level rises before its model sees the answer. Test in Task 1.
3. The sender is stopped while the target waits on a permission prompt: the target's turn is interrupted and its prompt is cleared. Test in Task 1.
4. A message to a subagent that finishes at the same moment: delivered exactly once, never dropped or doubled. Test in Task 1.
5. A sub-tagged `text` or `user` event replayed to an old client or saved in the transcript and recovered after restart: the session still loads (see `validRecoveredEvent` in `session.ts`) and the parent's context is unchanged. Test in Task 1.

## Shared interface (wire)

- `user` event gains optional `from: { id: string; title: string }`.
- `text` and `user` events may carry `sub: <role>`; a queued message to a subagent is a `user` event with `sub` and `queued: true`, followed by the same message without `queued` when delivered.
- `tool_call` for `ask_session` has `input: { session, message }` and the brain adds the target's title to the event as `title` (so the app never looks it up).
- `POST /api/harness/sessions/<id>/subs/<role>/messages {text}` → 202 `{queued: boolean}`; 404 with the copy above.
- `GET /api/harness/sessions/<id>` summary gains `subs: string[]` (roles that can take a message now).

## Task 1: brain

**Files:** create `brain/src/harness/tools/sessions.ts` (the two tools), `brain/test/harness-talk.test.ts`; modify `brain/src/harness/tools/task.ts`, `brain/src/harness/session.ts`, `brain/src/harness/events.ts`, `brain/src/harness/http.ts`, `brain/src/harness/dispatch.ts` only if needed, `brain/src/main.ts` (wiring only), `AGENTS.md` only if a ruling line is needed.

- [ ] Write `brain/test/harness-talk.test.ts` covering the spec's brain test list and Review focus 1-5. Run; it fails.
- [ ] `ask_session` / `list_sessions` in `tools/sessions.ts`, built from a small interface the harness provides (list, send-and-wait, interrupt), bound late in `main.ts` the way the task tool is.
- [ ] `session.ts`: the `from` field, the "answering an ask" flag, the busy check, the stop links, the log line, sub-tagged text and user events accepted in recovery and kept out of the parent's model history.
- [ ] `task.ts`: keep each role's conversation and its narrowed config for the life of the parent session; emit its text; follow-up turns; the queue; the parent note.
- [ ] `http.ts`: the subs route and the summary field.
- [ ] `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test` passes in full. Stage.

## Task 2: app

**Files:** modify `app/sections/chats-workspace-project.js`, `app/sections/chats-workspace.css`, `app/tests/workspace.mjs`.

- [ ] Tests first in `workspace.mjs` per the spec's app list.
- [ ] Project log: "From <title>" turns; the "Asked <title>" row that focuses or opens the target; sub-tagged text and user events stay out of the parent log except through the existing subagent row.
- [ ] Sub window: composer when the summary lists the role, the queued line, replies, back to watch-only on 404; `appendDraft` so "Send to…" can target it; `takesLocal()` from the subagent's model.
- [ ] Assemble, `check.sh` OK, `workspace.mjs`, `chat.mjs`, `settings-live.mjs` pass. Stage.

## Task 3: full set (orchestrator)

`npm test`; assemble + `check.sh`; every `app/tests/*.mjs`; `desktop/test.mjs`; `bash ops/test.sh`. Stage the spec and this plan.
