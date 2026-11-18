# Chat workspace: many windows, many harnesses (design)

Date: 2026-11-12. Agreed with Daniel in a brainstorm on this date. Lines marked **(call)** are the designer's choices, not things Daniel said; he can overrule any of them.

## Why

Daniel wants Helios to be an orchestration hub: several chats and coding sessions visible and usable at once, each on its own harness and model, able to hand work to each other, and later directed by Hermes. Today the app shows one conversation at a time (one tab in the Helios side panel, or one chat per page in Chats), and the brain's project sessions (a folder, tools, permissions, subagents) are reachable only from the `helios` terminal client.

## The shape Daniel chose

- **Helios is the main brain and control plane.** It owns policy, approvals, sensitivity routing, the log and every window. This never moves into an agent.
- **Hermes becomes the orchestrator inside Helios** (phase 4): it can hand subtasks to Claude, Codex, opencode, cursor-agent, Antigravity and local models, or do the work itself. Everything it starts goes through the brain and shows up as a window or subagent row.
- **Daniel can always go direct:** open a window on any harness himself, or open any subagent's window.
- **Layout: tiles** (mockup A). Windows split right or down, up to 4 columns and 4 rows (16 windows), with draggable dividers. ⌘-click or right-click a chat in the list to open it beside or below.
- **Two kinds of work:** quick chats, and project work pointed at a folder so Helios can edit code, like the Claude Code desktop app.
- **Every harness in a window, editing his folders directly** (his "option 2"): cursor-agent, opencode and Hermes may be granted write access to project folders he picks, accepting that their edits skip Helios's Allow / Deny prompt. This is phase 2 and changes the security posture; see "Later phases".

## Phases

1. **Workspace (this spec, build now).** Tiled Chats page; chat windows; project windows on Claude, Codex and local models; subagent rows; "Send to…" handoff; saved layout.
2. **Every harness in a window.** cursor-agent, opencode, Hermes and Antigravity as project-window harnesses on granted folders.
3. **Windows talk to each other.** A window can message another or wait on its answer; talking to a subagent directly.
4. **Hermes as dispatcher.** Hermes gets Helios tools to open, direct and read windows.

Each phase ships and gets used before the next. Phases 2–4 get their own spec and plan.

## Phase 1: what gets built

### Goals

- See and use several conversations at once on the Chats page.
- Use the brain's existing project sessions from the app, including permission prompts and subagents.
- Move a reply from one window to another in two clicks.

### Non-goals (phase 1)

- No new harnesses, no brain changes to routing, policy, auth or the harness. **(call)** Phase 1 is app-only: it uses `/api/chat`, `/api/chats/*` and `/api/harness/*` as they are. If something truly needs a brain change, stop and ask.
- Windows do not message each other on their own. Handoff is always Daniel pressing send.
- Talking to a subagent directly. A subagent is an in-memory child turn of its parent session (CLI harness ruling, Task 9), so its window is watch-only; replies go to the parent window.
- The Helios side panel and its tabs stay as they are. It is still tucked away while Chats is open, as today.
- Mock mode (`?mock=1`, no brain) keeps today's single-chat pages. **(call)** The workspace is live-only.

### Anti-goals

- Anything that sends local-only content to a cloud model through a handoff.
- A second conversation renderer that drifts from the panel's: reuse `H.chat.*`, `H.modelChip`, `H.modelMenu`, `H.popMenu`, `H.openDialog`.
- Chat bubbles, glow, tinted badges, or any other DESIGN.md "never".

### The workspace

The live Chats section renders one view, the workspace, for every page id. `#/chats/<id>` means "this conversation is in the focused window".

- **Layout model:** a binary tree. A leaf is a window `{ kind: 'chat' | 'project' | 'sub', id, role? }`; a branch is `{ dir: 'row' | 'col', ratio, a, b }`. One leaf has focus.
- **Opening:** click a row in the left list opens it in the focused window. ⌘-click opens to the right of the focused window; ⌥⌘-click opens below. Right-click (two-finger click) on a row shows a menu: Open to the right, Open below, Open in this window, Move to Trash. A conversation already open is focused instead of opened twice.
- **Each window:** a header (status dot, title, model chip or folder name, split-right and split-down buttons, close), a scrolling log, and its own composer. Sharp 2px corners like every display; the focused window carries a thin arc border **(call)**.
- **Splitting** (Nov 18, Daniel wants 16 chats at once): a run of same-direction splits is one row (or column). Split right adds an equal column to that row, split down an equal row to that column: the whole run is rebalanced to equal shares instead of halving the focused window. Every split makes a new empty window (several can be open). Up to 4 columns and 4 rows; a fifth is refused with a toast ("Four columns is the most that fit", "Four rows is the most that fit"), and so is a split whose equal shares would go under the minimum ("No room to split here").
- **Minimum window size: 240px wide, 180px tall** (was 280x200). A 4x4 grid needs a 978x738 canvas; on Daniel's MacBook Pro (1512x982, Chats list open, Helios panel tucked away) the canvas is 1224x910, which leaves room for the Electron title bar, menu bar and Dock. At that size a project window's folder and chips move to a second header line; the composer's chips wrap.
- **Dividers:** drag to resize; ratio clamps so no window goes under the minimum.
- **Closing** a window never deletes anything; the conversation stays in the list, and a chat reply still running carries on in the brain and is saved (Stop is the only way to end one early). The rest of its row or column share the space equally again. Closing the last window leaves one empty "New chat" window.
- **Saved layout:** tree, focus and ratios in `localStorage` (`helios.workspace`). Restored on load; entries whose conversation no longer exists are dropped. **(call)** Per-device, not synced.
- **Narrow screens** (phone layout or a canvas under 600px): only the focused window shows; the others stay open and are reachable from the list.
- **Streams survive** navigation and re-renders: window DOM and state live in the module, not in the rendered HTML, and are re-attached on mount. Several windows can stream at once (the brain allows one running reply per chat id).
- **Replies outlive the window** (Nov 18): once a chat turn is saved, its reply belongs to the brain. A reload, a closed window or a closed app doesn't stop it; it finishes and is saved, and a window that comes back shows it from the record. Stop posts `/api/chat/stop`. Every reply is cut off after 30 minutes (saved as interrupted), client or not. All windows follow their replies over one stream (`/api/chat/events`) and project events over another (`/api/harness/events`): a browser holds only six connections to the brain.

### Chat windows

Today's chat, per window: transcript from the `chats` record, replies through `H.chat.reply`, its own model, effort and Force local, `@` for a note and `/` commands. Model and effort start from `H.prefs` and are remembered per window in the saved layout. Rename and Move to Trash stay available from the window header menu **(call)**.

### Project windows

A project window is a brain harness session (`/api/harness/sessions`).

- **New project** (button in the Chats list and `/project` in a composer **(call)**): a dialog asks for the folder (absolute path, with recently used folders offered), the model (Auto, Claude, Codex, Local general, Local coder) and the mode (Ask first, Accept edits, Plan only). The brain validates the folder; its error text is shown as is.
- **List:** project sessions appear in the left list under "Projects", above "Recent". Their notes also live in the vault's Chats folder, so anything whose id is in the harness session list is shown only under Projects, never as a chat.
- **Log:** replay then follow `/api/harness/sessions/<id>/events?after=<seq>` (fetch stream with the session header, like `H.chat.request`). Render: Daniel's messages; Helios text; one quiet row per tool call (name, short argument, result summary; a diff folds open); backend lines ("Running on Local coder: Claude is at its limit"); errors.
- **Permission prompts:** a `permission` event shows the tool, its input and the reason with Allow, Always allow and Deny. The window is "needs you" (ember dot and border) until answered. Answers post to `/permissions/<id>`. `approval` events (outward actions) show a line pointing to Helios's approval queue; they are never answered from the window.
- **Header:** folder name, model chip (changes post to `/config`), mode menu, Stop (posts `/interrupt`) while a turn runs.
- **Subagents:** events carrying `sub: <role>` are grouped into one live row per role inside the parent log: arc dot while it runs, its latest step, then done. "Open" puts that role's steps in a watch-only window (`kind: 'sub'`) to the right.

### Send to…

Every Helios reply in a workspace window gets a "Send to…" action listing the other open windows. Picking one appends the reply to that window's composer draft as quoted text with a "From <title>:" line and focuses it. Nothing is sent until Daniel presses send.

**Sensitivity guard:** if the source conversation is not `cloud` level (its record's sensitivity, or the reply came from a forced-local turn), then a receiving chat window is switched to Force local, and a receiving project window must be on a local model; otherwise the handoff is refused with a toast saying to pick a window on a local model. Project sessions carry their own sensitivity in their summary and follow the same rule as a source.

### Files

- New: `app/sections/chats-workspace.js`, `app/sections/chats-workspace.css` (selectors scoped under the chats section's page classes), `app/tests/workspace.mjs`.
- Touched as little as possible: `app/shell/18-chats.js` (list groups, click modifiers, context menu), `app/sections/command.js` (the live chat view yields to the workspace), `app/shell/10-core.js` only if the tree needs a hook.
- Not touched: `brain/`, `app/sections/weather*`, `app/shell/07-webauthn.js`, `app/dist/`.

### Tests (`app/tests/workspace.mjs`, real brain on temp folders, fake models, fake harness backend)

1. ⌘-click a second chat: two windows side by side; right-click → Open below makes a third.
2. Two windows stream replies at the same time and both finish.
3. Reload: the same windows come back in the same places.
4. New project on a temp folder: send a message, the fake backend asks permission, Allow resolves it, the tool row and the reply render.
5. A subagent's steps group into one row; Open shows them in a watch-only window.
6. Send to… puts the quoted reply in the other composer and sends nothing.
7. A reply from a local-only chat forces local on a chat target and is refused for a cloud project target.
8. Model text is rendered as text (no HTML injection) in every window kind.
9. Closing a window keeps the chat in the list; narrow viewport shows one window.

Plus the full AGENTS.md test set before staging.

## Later phases (notes, not built now)

**Phase 2, every harness.** A harness backend that runs cursor-agent, opencode, Hermes and Antigravity turn by turn in a granted project folder as `helios-agent`, with resume. Daniel's decision on Nov 12: these tools may edit granted folders directly and their edits skip the Allow / Deny prompt. Guards that stay: a granted folder is never the vault or inside it, never brain data; local-only notes stay unreachable; Claude and OpenAI providers stay disabled in opencode; the grant itself is an `ops/` script Daniel runs (it needs sudo). This reverses part of the sandbox rulings in the phase 5 and CLI logs, so it gets its own spec and a line in AGENTS.md.

**Phase 3, windows talk.** A brain-side "send to session" and "wait for session" tool, every exchange written to both transcripts and the log; subagents become attachable sessions so Daniel can talk to them (this revisits the Task 9 ruling).

**Phase 4, Hermes as dispatcher.** Hermes gets MCP tools to open a window on a harness in a folder with a task, read a window, and stop it. All go through policy; outward actions still need approvals minted only by passkey or the native dialog.
