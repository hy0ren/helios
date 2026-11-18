# Windows talk to each other (design)

Date: 2026-11-17. Phase 3 of the chat workspace (`2026-11-12-chat-workspace-design.md`). Lines marked **(call)** are the designer's choices; Daniel can overrule any of them.

## Why

Daniel can see many windows at once, but each works alone: the only link is "Send to…", which he presses himself, and a subagent's window is watch-only. He wants Helios in one window to hand work to another and read its answer, and to talk to a subagent directly.

## What Daniel decided (Nov 17)

- A message from one window to another **follows the sending window's mode**: Ask first shows Allow / Always allow / Deny; Accept edits, or an earlier Always allow, sends without asking. The receiving window still asks for its own edits and commands under its own mode.
- A message typed to a subagent that is still working is **delivered after its current step**: it is queued, and the subagent reads it when its current answer finishes.

## Goals

- Helios in a project window can list the other project sessions, send one a message and wait for its answer.
- Every exchange is visible in both windows and in the daily log.
- Daniel can type to a subagent in its window, during or after its task.
- Local-only content never reaches a cloud model through either path.

## Non-goals

- Chat windows (the quick chats) sending or receiving: they have no tools. "Send to…" stays the way to move text between them **(call)**.
- Cursor, OpenCode, Hermes and Antigravity sending messages: they get no Helios tools until phase 4. They can receive **(call)**.
- A window opening new windows or new sessions. That is phase 4.
- ~~Subagent conversations surviving a brain restart~~: reversed by Daniel on Nov 18. Each role's kept conversation and its narrowed config (model, mode, allowed tools, sensitivity level) are saved as one `subs` line in the parent session's own record file (`System/Harness/<id>.jsonl`, rewritten atomically with every save) and restored on startup, never wider than saved: window tools are dropped, and the session's current sensitivity still applies. An entry that fails validation is dropped; the session still loads.

## Anti-goals

- Two windows setting each other to work in a loop.
- A message that skips the receiving window's own permission prompts.
- An answer from a local-only window landing in a cloud model's context.

## Part 1: one window messages another

Two new tools for project sessions on Claude, Codex and local models:

- `list_sessions` (read): the other project sessions: id, title, folder, model, whether it is busy.
- `ask_session` (exec, so the dispatcher's existing permission rules apply as Daniel chose): `{ session, message }`. Sends the message to that session as a turn, waits for the turn to finish, and returns its final answer and the files it touched.

Rules:

- **Sensitivity out:** if the sender is not at `cloud` level, the target must be on a local model (`Local general` or `Local coder`); otherwise refused: "This window has local-only context. Ask a window on a local model."
- **Sensitivity back:** the answer raises the sender's level to the target's level before the sender's model sees it. If that would put local-only content into a cloud turn, the existing fallback applies (the turn continues on a local model).
- **Busy target:** refused with "<title> is busy. Try again when it finishes." No queueing **(call)**.
- **Loops:** a session can't ask itself, and a session that is currently answering an `ask_session` can't call `ask_session` or `task` **(call)**: one hop only. This makes a cycle impossible.
- **Plan mode** sender: refused like any exec tool.
- **Stop:** stopping the sender stops the wait and interrupts the target's turn. Stopping the target ends the sender's tool call with "<title> was stopped."
- **Wait limit:** 30 minutes, then the tool returns "<title> hasn't answered yet." and the target keeps working **(call)**. A target waiting on a permission prompt counts as working; the sender's window says which window is waiting on Daniel.
- **Subagents** can't call either tool **(call)**.
- **Titles out:** in every line that goes back into the sender's model (tool results, refusals, errors), a target above the sender's level is named `(local-only window)` instead of `<title>`, as `list_sessions` already shows it. Only Daniel's rows keep the real title.

What Daniel sees:

- Sender's log: a tool row "Asked <title>" with the message, then the answer as its result. Clicking the row focuses that window (or opens it to the right).
- Target's log: the message appears as a turn labelled "From <sender title>", not "You". The wire event is the existing `user` event with a new optional `from: { id, title }` field.
- Daily log: one line per exchange with both session ids and the outcome.

## Part 2: talking to a subagent

This revisits the CLI harness Task 9 ruling (a subagent is an in-memory child turn). It stays in memory and under the parent's rules; what changes is that it keeps its conversation and can take more messages.

- A subagent's conversation (its prompt, its answers, follow-ups) is kept with the parent session, keyed by role, and survives a brain restart (see Non-goals).
- `POST /api/harness/sessions/<id>/subs/<role>/messages {text}` sends Daniel's message to that subagent.
  - **Idle** (its task is done): a new child turn runs with its kept conversation plus the message, under the same narrowed tools, mode and model it had. The parent session shows as running while it does.
  - **Working:** the message is queued and delivered when its current answer finishes, as a follow-up turn, before its result returns to the parent. So the parent receives the answer that already includes Daniel's steer.
  - **Not delivered:** if the subagent's turn ends in an error, or is stopped (Daniel stops the parent), before it reads a queued message, each such message is reported once as `{ t: 'user', v, sub, undelivered: 'stopped' | 'error' }` on the turn it was queued in. No new subagent turn starts by itself after Stop; the subagent still takes new messages.
  - Unknown role: 404 "That subagent isn't running any more."
- Events: the subagent's own text and Daniel's messages to it are now emitted, tagged `sub: <role>` (today only its tool steps are). The parent's model context is unchanged by these events, except: after a follow-up on an idle subagent, a short note is added to the parent's history ("Daniel talked to <role> directly: <its answer>") so the orchestrator knows **(call)**.
- Permission prompts and sensitivity work as today: prompts show in the parent's log labelled with the role, and a rise in sensitivity rises the parent too.
- Limits: the same four-at-once and two-levels rules. Follow-ups on a subagent of a subagent are allowed the same way.

App:

- The subagent window gets a composer ("Tell <role>…") in place of the watch-only line while its conversation exists; it shows Daniel's messages ("You") and the subagent's replies, and "Queued, <role> will read this after its current step" under a queued message.
- A queued message that is reported undelivered loses its "Queued…" line and shows "Not delivered, <role> stopped" (or "…ran into an error"); its text goes back into the window's composer if that is empty.
- Once the brain answers 404, the window goes back to watch-only with its line.
- "Send to…" can target a subagent window (it now has a draft box); it counts as local-capable only if the subagent runs on a local model.

## Tests

- **Brain (unit, fake backends):** `ask_session` round trip with both transcripts and the log line; prompt in Ask first, none in Accept edits, refused in Plan; refused: self, busy target, non-cloud sender to cloud target, a session answering an ask calling `ask_session` or `task`, a subagent calling either tool; sensitivity raised on the way back; stop on either side; the wait limit (short in tests). Subagent: follow-up while idle reuses its conversation and narrowed tools; follow-up while working is delivered after the current answer and before the result returns to the parent; unknown role 404; the parent note; sub-tagged text events don't enter the parent's model context.
- **App (`workspace.mjs`, fake backend):** an asked window shows "From <title>"; the sender's row focuses the target; the subagent window sends a message, shows it queued, then the reply; 404 returns it to watch-only; no HTML injection in any of the new text.
- Plus the full AGENTS.md set.
