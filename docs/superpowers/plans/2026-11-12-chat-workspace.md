# Chat workspace (phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The live Chats page becomes a tiled workspace of chat windows and project windows (brain harness sessions), with subagent rows, a "Send to…" handoff and a saved layout.

**Architecture:** App-only. A new sections unit owns a binary split tree of windows and renders it for every live Chats page. Each window hosts a pane made by a registered factory per kind (`chat`, `project`, `sub`). Panes keep their DOM and streams in module state so re-renders and navigation never drop a running reply. Chat panes reuse `H.chat.*`; project panes talk to `/api/harness/sessions/*`.

**Tech Stack:** Vanilla JS and CSS assembled by `python3 app/assemble.py`; Playwright browser tests against a real brain on temp folders (pattern: `app/tests/chat.mjs`).

**Spec:** `docs/superpowers/specs/2026-11-12-chat-workspace-design.md`. Read it with `AGENTS.md` and `app/DESIGN.md` before any task.

## Global Constraints

- Stage only: `git add` your own files; never commit, push, reset, stash or touch other staged work.
- Prefix every Node command with `PATH=/opt/homebrew/opt/node@24/bin:$PATH`.
- No changes under `brain/`, `app/sections/weather*`, `app/shell/07-webauthn.js`, `app/dist/`. No new dependencies.
- Never read or write `~/Helios` or `~/Library/Application Support/Helios`. Tests use temp folders.
- No recursive scans that reach `.superpowers/` (cloud-evicted files block).
- DESIGN.md: 2px corners on windows (`--r-display`), 5px controls, 10px floating menus; ember only for "needs you" and the primary button; arc for running and focus; no bubbles, glow, gradients, tinted badges, ALL CAPS, middle dots, arrows on buttons; sentence case; the assistant is "Helios". Type sizes from the DESIGN.md roles only (13px body, 12px meta and buttons, 11px readouts).
- Every CSS selector starts with `.sec-chats`.
- All model, tool and user text is inserted with `textContent` (or `esc`), never as HTML.
- Minimum window size 280px wide, 200px tall. Layout key `helios.workspace` in `localStorage`.
- Workspace is live-only (`H.live`); mock mode keeps today's chat pages.

## Review Focus

1. A chat moved to Trash (here or elsewhere) while open in a window: the window closes, nothing throws, focus moves to a neighbour. (Task 1 test)
2. `helios.workspace` holds invalid JSON or a tree naming unknown ids: the workspace opens one empty New chat window. (Task 1 test)
3. A project window's event stream ends (brain restart, network): it reconnects from the last `seq` with backoff and shows no duplicate rows. (Task 2 test: abort the stream once, send again, assert one row per event)
4. Very long unbroken text or a wide diff: it wraps or scrolls inside its window and never widens the layout. (Task 2 test: 400-character token and a 300-column diff line, assert `scrollWidth <= clientWidth` on the workspace root)
5. Send pressed in a window whose reply is still running: chat windows ignore it (button is Stop); project windows queue it in the brain. Neither loses the draft. (Task 1 test for chat)

---

## File structure

| File | Job |
|---|---|
| `app/sections/chats-workspace.js` | Layout tree, windows, focus, dividers, saved layout, the Chats view, list integration, pane registry (`H.workspace`) |
| `app/sections/chats-workspace-chat.js` | `chat` pane |
| `app/sections/chats-workspace-project.js` | `project` and `sub` panes, New project dialog, Projects list |
| `app/sections/chats-workspace.css` | All workspace styles |
| `app/shell/18-chats.js` | Projects group in the tree; yields trash handling as is |
| `app/sections/command.js:1173` | Live chat views yield to the workspace |
| `app/tests/workspace.mjs` | Browser tests |

(Units assemble alphabetically, so `chats-workspace` loads before `-chat`, `-project` and `command`.)

### Shared interface (`H.workspace`, defined in Task 1, used by all)

```js
// leaf: { kind: 'chat'|'project'|'sub', id: string, role?: string }   id '' = a new, unsaved chat
// key(leaf) = kind + ':' + id + (role ? ':' + role : '')
H.workspace = {
  register(kind, factory),          // factory(leaf, win) -> pane
  open(leaf, where),                // where: 'focus' | 'right' | 'down'; focuses an already-open leaf instead
  close(key),
  windows(),                        // [{ key, leaf, pane, focused }] in reading order
  rekey(oldKey, leaf),              // a new chat got its id
  view,                             // the H.addViews view object
};
// pane (what a factory returns):
// { node: HTMLElement,             // fills the window body: log + composer
//   title(): string,
//   state(): '' | 'run' | 'you' | 'warn',     // header dot
//   headHtml?(): string,           // extra header controls (model chip, folder), already escaped
//   onHead?(event): void,          // clicks inside headHtml
//   menu?(): [{ label, run }],     // header overflow menu
//   appendDraft(text): void,       // add text to the composer and focus it
//   level(): 'cloud'|'summary'|'local',   // sensitivity of what this window holds
//   takesLocal(): boolean,         // true if a local-level handoff may land here (after forceLocal if offered)
//   forceLocal?(): void,
//   save?(): object, restore?(saved): void,   // per-window prefs kept in the layout
//   destroy(): void }
// win (passed to the factory): { leaf, refresh(), focus(), close(), rekey(leaf) }
```

Message actions: a pane marks each Helios reply element with `data-ws-reply` and the workspace (Task 3) adds the "Send to…" control to those.

---

### Task 1: Workspace core and chat windows

**Files:** Create `app/sections/chats-workspace.js`, `chats-workspace-chat.js`, `chats-workspace.css`, `app/tests/workspace.mjs`. Modify `app/sections/command.js:1173`, `app/shell/18-chats.js`.

**Interfaces:** Produces `H.workspace` exactly as above.

- [ ] **Step 1: Write `app/tests/workspace.mjs`** with the setup copied from `app/tests/chat.mjs` (temp vault, fake `local` model that streams two chunks 180ms apart, virtual authenticator sign-in, `pageerror` collection asserted empty at the end). Seed three chats by writing chat notes through `vault.write('Chats/…', { id: 'chat-<uuid>', type: 'chat', title, sensitivity: 'cloud', source: {kind:'user',ref:id} }, '### Daniel · <iso>\n\nhi\n\n### Helios · <iso> · local-general\n\nhello\n\n')` then `index.rebuild`. Tests (helper `wins = () => page.locator('.ws-win')`):
  - `navigate #/chats/<A>`: one `.ws-win`, its `.ws-title` is A's title, log shows "hello".
  - ⌘-click B's tree row (`click({ modifiers: ['Meta'] })`): two windows, B's `boundingBox().x` greater than A's, same `y`; URL hash still names a chat; no new browser page opened.
  - Right-click C's row, choose "Open below": three windows, C's `y` greater than B's and same `x` as B (it splits the focused window, B).
  - Click A's row again: still three windows, A's has `.focus`.
  - Type in A and B and send in both within 50ms: both get a reply containing `complete`; while streaming both headers show `data-s="run"`.
  - While A streams, press Enter again with new text: no second request for A; the text stays in A's box.
  - Drag the divider between A and B by 120px: A's width grows by about 120 (±4); dragging far left stops at 280.
  - Split-right button pressed until refused: a toast "No room to split here" and the count stops growing.
  - Reload: same three ids in the same positions (compare rounded boxes), same focus.
  - Close B (header ✕): two windows; B's row still in the tree.
  - Move C to Trash from the tree: C's window closes, no page error.
  - `localStorage.setItem('helios.workspace','{bad')` then reload: exactly one window with the New chat empty state.
  - Viewport 500×900: exactly one visible `.ws-win` (the focused one).
  - A model reply containing `<img src=x onerror=alert(1)>` renders as text: `page.locator('.ws-win img').count() === 0`.
- [ ] **Step 2: Run it** — `PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/workspace.mjs` — expect failure at the first `.ws-win` wait.
- [ ] **Step 3: Implement the layout** in `chats-workspace.js`: tree `{ dir:'row'|'col', ratio, a, b } | leaf`; functions `split(key, leaf, dir)`, `remove(key)`, `focus(key)`, `load()`, `save()` (debounced, includes each pane's `save()`), `paint()` building nested flex containers with `.ws-div` dividers (pointer capture drag; clamp by measuring both sides against 280/200). Window chrome: `.ws-win[data-s][.focus]` > `.ws-head` (dot, `.ws-title`, `headHtml`, split-right, split-down, menu, close; icon buttons with `aria-label` and `data-tip`) + pane `node`. Pane objects live in a module `Map` by key and are re-attached, never rebuilt, on `paint()`.
- [ ] **Step 4: The view.** `H.workspace.view = { live: true, render, mount }`: `render` returns one `<div class="ws-root">`; `mount` paints into it, opens `{kind, id}` for the current page in the focused window if not already open (`start` page: nothing), keeps the side-panel tuck-away behaviour from `command.js:954` and its restore at `:1042-1047`, and returns a cleanup that detaches (not destroys) panes. Focusing a window calls `H.navigate('chats', id)` only if the page differs, guarded against loops. On `H.on('data')` for `chats`: register `H.workspace.view` under every chat id and `start`; close windows whose chat is gone; refresh titles.
- [ ] **Step 5: List integration.** In `command.js:1173` make the live registration yield: `if (type==='chats' && !(H.live && H.workspace)) …`. In `chats-workspace.js` add capture listeners on `#tree` for the Chats section only: `click` with `metaKey||ctrlKey` → `preventDefault`, `open(leaf, altKey ? 'down' : 'right')`; `contextmenu` on a `.t-row` → `preventDefault`, `H.popMenu(row, [Open to the right, Open below, Open in this window, Move to Trash], …)` (Trash calls `H.trashChat`). `18-chats.js`: no behaviour change needed in this task beyond what the listeners require.
- [ ] **Step 6: Chat pane** in `chats-workspace-chat.js`, registered as `chat`. Log from the record's `messages` (same markup as `command.js:920`, replies get `data-ws-reply`); composer markup as the Chats page composer (`command.js:921-928`) with ids made unique per window; `H.chat.reply(state, request, host, scroll)` for sends, `H.chat.controls` for Send/Stop, `H.chat.bindNotes`/`bindCommands` (include `newChat: () => H.workspace.open({kind:'chat',id:''},'right')`), `H.modelMenu` on the chip. Own `model`, `effort`, `forceLocal` (from `H.prefs`, kept via `save/restore`). After a reply finishes, drop the live nodes once the record contains them (reuse the reconcile idea at `command.js:891-907`). New chat (`id ''`): empty state line "Ask anything, or type @ to bring in a note."; on the `meta` event call `win.rekey({kind:'chat', id: data.chatId})`. `level()` = record `sensitivity` or `'cloud'`, raised to `'local'` when `forceLocal`; `takesLocal()` true; `forceLocal()` sets the chip. `state()`: `'run'` while busy.
- [ ] **Step 7: Styles** in `chats-workspace.css` per Global Constraints: windows on `--display`, 6px gaps on `--void`, focused window `1px` border at arc 35% alpha, `.ws-win[data-s="you"]` ember-tinted border, dividers 6px hit area with a 1px `--line` on hover, logs scroll inside the window (`min-height:0; overflow:auto; overflow-wrap:anywhere`), root fills the canvas height (`.sec-chats.page` padding trimmed so the workspace is edge to edge **within** the page padding rules). Narrow (`@container main (max-width: 600px)`): only `.ws-win.focus` shown, dividers hidden.
- [ ] **Step 8: Run** `workspace.mjs`, then `app/tests/chat.mjs`, `chat-trash.mjs`, `settings-live.mjs`, `live-source.mjs` and `bash app/check.sh app/dist/index.html '#/command/overview?mock=1'`. All pass; fix any existing assertion that depended on the old live chat page by driving the same behaviour in a workspace window (keep the assertion's intent).
- [ ] **Step 9: Stage** the files this task created or changed.

### Task 2: Project windows and subagents

**Files:** Create `app/sections/chats-workspace-project.js`. Modify `chats-workspace.css`, `app/shell/18-chats.js`, `app/tests/workspace.mjs`.

**Interfaces:** Consumes `H.workspace.register/open/windows`, `win.refresh()`. Produces panes `project` and `sub`; `H.workspace.projects()` → last fetched session summaries.

- [ ] **Step 1: Extend the test setup** with a real harness: `createHarness` wired as in `brain/test/harness-session.test.ts` (read it and `harness-task.test.ts` for the fake `backendFactory` and `runTool` shape) and pass `harness` to `startServer`. The fake backend, per user text: `plain` → text events then done; `edit` → a `tool_call` (name `write_file`, risk `write`) that goes through the session's permission path so a `permission` event is emitted and the turn waits; after Allow, a `tool_result` with `diff` and a text reply; `team` → events tagged `sub: 'Builder'` (a tool_call, tool_result, text) then parent text; `wide` → text with a 400-character token and a tool_result whose diff has a 300-column line. Tests:
  - "New project" button → dialog; an invalid folder shows the brain's error in the dialog and creates nothing; a temp folder with model Local coder and mode Ask first creates a window whose header shows the folder's base name.
  - The session appears under a "Projects" tree group and not under "Recent".
  - Send `plain`: Daniel's line and the reply render; header dot goes `run` then clears.
  - Send `edit`: window gets `data-s="you"`, shows tool name, input and reason with buttons Allow, Always allow, Deny; Allow → prompt gone, tool row with summary, `<details>` diff, reply text.
  - Send `team`: one `.ws-sub` row labelled Builder with its latest step; "Open" → a third window titled "Builder" with those steps and no composer.
  - Stream drop: `page.evaluate` aborts the pane's stream (`H.workspace.windows()[i].pane.reconnect()` exposed for tests), send `plain` again: each event rendered once.
  - Send `wide`: `.ws-root` `scrollWidth <= clientWidth`.
  - Reload: the project window returns and replays its log.
  - HTML in tool input and model text renders as text.
- [ ] **Step 2: Run** — expect failure at the New project button.
- [ ] **Step 3: API helpers** (private): `api(method, path, body)` via `H.call`; `follow(id, after, onEvent, signal)` reading the SSE body with the frame parser shape of `H.chat.request` (`30-panel.js:275-297`), tracking `seq`, reconnecting with 1s, 2s, 5s backoff until `destroy()`.
- [ ] **Step 4: Project pane.** `GET /api/harness/sessions/<id>` for the summary, then follow events from 0. Render per event type (`brain/src/harness/events.ts`): `user` → `.entry.me`; `text` → appended to the current turn's `.entry.ai[data-ws-reply]`; `tool_call` → `.ws-tool` row (name, short argument: `file_path|path|command|pattern|query`, cut at 120 chars); `tool_result` → fills the row's summary, adds `<details class="ws-diff"><summary>Changes</summary><pre>` when `diff`; `permission` → `.ws-ask` block with the three buttons posting `{decision}` to `/permissions/<id>`; `permission_resolved` → removes the block; `approval` → a line "Waiting for your approval in Helios" with a button that navigates to the approvals queue (`command`, `overview`); `backend` → meta line `Running on <target>: <reason>`; `error` → `.faint` line; `status` → pane state (`waiting` with a pending permission = `'you'`, `thinking|running` = `'run'`); `done` → close the turn. Composer: textarea + Send (always enabled: the brain queues) + Stop while running (`POST /interrupt`). Header: folder base name with full path in `data-tip`, model chip (menu of the five choices → `POST /config {backend}`), mode menu (Ask first `default`, Accept edits `acceptEdits`, Plan only `plan`; brain refusal shown as toast). `level()` = summary `sensitivity`; `takesLocal()` = backend starts with `Local`.
- [ ] **Step 5: Subagents.** Events with `sub` do not render inline; they update one `.ws-sub` row per role inside the current turn (arc dot while the parent's `task` tool_call for that role is unresolved, role, latest step text, "Open"). `sub` pane (`{kind:'sub', id: <session>, role}`): watch-only log of that role's events fed by the parent pane (if the parent window is closed, it follows the session itself and filters); no composer, a line "Replies go to <parent title>".
- [ ] **Step 6: New project and list.** Dialog via `H.openDialog` (fields: Folder with a `<datalist>` of distinct `cwd`s from the session list, Model select, Mode select; submit "Create"; on brain error return the message so the dialog stays open). Entry points: a "New project" button in the Chats start view and tree (`18-chats.js`: add group `Projects` above `Recent`, items from `H.workspace.projects()` with icon `folder`, and filter those ids out of Recent), and `/project` in chat composers. Refresh the session list on boot, after create, and on `chats` data events. Project ids get `H.workspace.view` registered like chat ids.
- [ ] **Step 7: Styles** for `.ws-tool`, `.ws-ask` (ember-tinted 1px border, one `btn-primary` Allow; the other two secondary), `.ws-sub`, `.ws-diff pre` (`overflow:auto; max-height:240px`), `overflow-wrap:anywhere` on logs.
- [ ] **Step 8: Run** `workspace.mjs`, `chat.mjs`, `live-source.mjs`, `check.sh`. All pass.
- [ ] **Step 9: Stage** this task's files.

### Task 3: Send to… with the sensitivity guard

**Files:** Modify `chats-workspace.js`, `chats-workspace.css`, `app/tests/workspace.mjs`.

**Interfaces:** Consumes pane `title/level/takesLocal/forceLocal/appendDraft`, `[data-ws-reply]`.

- [ ] **Step 1: Tests.** With chat A, chat B and a project window P (backend Local coder) open, plus a chat L whose note has `sensitivity: 'local'`:
  - Hover A's reply → "Send to…" button; its menu lists B's and P's titles, not A.
  - Pick B: B's textarea value is `From <A title>:\n> hello\n\n` (each reply line prefixed `> `), B focused, no `/api/chat` request made.
  - From L pick B: B's Force local chip is pressed.
  - Switch P to Claude; from L pick P: toast "This came from local-only data. Send it to a window on a local model." and P's box unchanged.
  - With one window open the button's menu shows a disabled "No other windows open".
- [ ] **Step 2: Run** — expect failure at the Send to… button.
- [ ] **Step 3: Implement** in `chats-workspace.js`: a delegated control on `[data-ws-reply]` (hover or focus-within, like `.msg-acts` in the panel), `H.popMenu` of other windows, then the guard: `source.level() !== 'cloud'` → target must `takesLocal()` (call `forceLocal()` first when present) else toast and stop; then `target.appendDraft(quote)` and focus the target window.
- [ ] **Step 4: Run** `workspace.mjs`. Pass.
- [ ] **Step 5: Stage.**

### Task 4: Full verification and stage (orchestrator)

- [ ] `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test`
- [ ] `python3 app/assemble.py --out app/dist/index.html` and `bash app/check.sh app/dist/index.html '#/command/overview?mock=1'` prints OK
- [ ] `for f in app/tests/*.mjs; do PATH=/opt/homebrew/opt/node@24/bin:$PATH node "$f" || echo "FAIL $f"; done` — no FAIL lines (a failure in a file another session is changing is reported, not fixed)
- [ ] `PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/test.mjs` and `bash ops/test.sh`
- [ ] Look at the workspace in a browser at 1440 and 500 wide against DESIGN.md; fix what's off.
- [ ] `git add` only this plan's files, the spec and the plan. Do not commit.

## Settled details (from the design review)

- **Chat sensitivity:** the `chats` record carries the note's front matter, so `record.sensitivity` is there (`brain/src/collections.ts` `generic`), and the brain rewrites it every turn. No brain change needed.
- **Project list:** module state in `chats-workspace-project.js`, fetched from `GET /api/harness/sessions` on boot, after create and on `chats` data events. No polling. The list shows no per-session status; the window does.
- **Project sensitivity can rise mid-turn:** the pane re-reads its summary on every `done` and `backend` event and the guard uses the latest value. A model switch the brain refuses (local session to a cloud model) shows the brain's message as a toast.
- **Subagent events:** only what the child emits through its context carries `sub` (tool calls, tool results, permission prompts); the child's text is returned as the parent's `task` tool result. A sub row starts at the parent's `task` tool_call (role and prompt from its input) and ends at that call's tool_result (its summary is the answer). A permission prompt from a subagent shows in the parent log, labelled with the role, because the parent session answers it; the watch-only window shows it as a plain line. The watch-only window shows the prompt, the sub-tagged steps and the answer.
- **Project chip:** model and effort (Low, Medium, High → `effort` in `/config`). No Force local on project windows.
- **Connections:** closing a window destroys its pane and ends its stream. Windows hidden on a narrow screen stay connected.
- **Replay:** `seq` is saved with the session, so replay from 0 is safe across restarts. A session that answers 404 is dropped from the layout, like a missing chat.
- **Mock mode** keeps every existing Chats page, including `start`. In live mode `start` is the workspace too.

## Later phases

Phases 2–4 (every harness on granted folders, windows that talk, Hermes as dispatcher) are described in the spec and get their own plans.
