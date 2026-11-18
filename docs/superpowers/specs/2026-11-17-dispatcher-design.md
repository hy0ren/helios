# Dispatcher: a window that opens and directs other windows (design)

Date: 2026-11-17. Phase 4 of the chat workspace (`2026-11-12-chat-workspace-design.md`). Lines marked **(call)** are the designer's choices; Daniel can overrule any of them.

## Why

After phase 3 a window can message windows that already exist. Daniel's picture is an orchestrator: he gives one window a goal, and it opens the windows it needs, on the harness that suits each part, directs them and reads their results, while he watches all of it and can step into any window.

## What Daniel decided (Nov 17)

- **Opening is free in known folders.** No prompt when the folder is one he has already granted or already has a project in. A folder new to Helios is refused. Up to 4 opened windows working at once.
- **Hermes and Helios's own windows can dispatch.** Hermes gets the tools, and so do project windows on Claude, Codex and local models, with the same tools and rules.

## Goals

- A dispatcher can open a window on a harness in a known folder with a task, wait for it, read it, message it and stop it.
- Everything a dispatcher starts is a normal window: in the list under its folder, with its own log, prompts and Stop.
- Helios stays the control plane: the tools go through the brain, which applies the folder, sensitivity and mode rules. Outward actions still need approvals minted only by passkey or the native dialog.

## Non-goals

- Cursor, OpenCode and Antigravity as dispatchers. They can be opened and directed **(call)**.
- A dispatcher choosing folders new to Helios, changing grants, or changing another window's model or mode.
- Windows opened by a dispatcher dispatching in turn: one level **(call)**.
- Hermes getting vault tools in a project window. The window token allows only the window tools below **(call)**.

## Anti-goals

- A dispatcher widening its own reach (new folders, looser modes, more than its limits).
- Local-only content reaching Hermes or a cloud model through a read.
- A runaway: windows opening windows, or an unbounded number of them.

## The tools

For Claude, Codex and local project windows these are harness tools beside `list_sessions` and `ask_session`. For a Hermes window they are the same operations exposed through the Helios MCP server.

- `open_session { harness, folder, task }`: creates a project session and sends `task` as its first message, labelled "From <dispatcher title>". Returns at once with `{ session, title }`, so several can be opened and work in parallel.
- `wait_session { session }`: waits for that window's current turn to finish and returns its answer and the files it touched. Same 30-minute limit and stop behaviour as `ask_session`.
- `read_session { session }`: no waiting. Returns its state (working, waiting on Daniel, idle), its last answer and its last ten steps.
- `stop_session { session }`: interrupts its current turn.
- `list_sessions`, `ask_session`: as in phase 3.

Rules:

- **Known folder:** the resolved folder is a granted folder or inside one, or is the folder of an existing project session or inside one. Anything else: "Helios hasn't worked in <folder> before. Daniel can start a project there first." The vault and brain data are never known folders. Cursor, OpenCode, Hermes and Antigravity still need a granted folder (the phase 2 gate is unchanged).
- **Limits:** at most 4 windows opened by one dispatcher working at once, and at most 12 opened over the dispatcher's life **(call)**: "Four windows are already working. Wait for one to finish." / "This window has opened 12 windows. Daniel can start a new dispatcher."
- **One level (call):** a window opened by a dispatcher can't use `open_session` or `ask_session`. It may still start its own subagents with `task`, since those stay inside it.
- **Whose windows:** `wait_session`, `read_session` and `stop_session` work only on windows this dispatcher opened. `ask_session` keeps its phase 3 rules for any window.
- **Mode:** `open_session` needs no prompt (Daniel's decision) but is refused in Plan only. The opened window starts in Ask first when the dispatcher is in Ask first or is Hermes, and in Accept edits when the dispatcher is in Accept edits: never looser than its dispatcher **(call)**. Its own prompts show in its own window, and the list marks it "Needs you".
- **Sensitivity out:** a dispatcher that is not at `cloud` level can open only a local-model window, and the opened window starts at the dispatcher's level.
- **Sensitivity back:** for Helios's own windows, an answer or read raises the dispatcher's level first, as in phase 3. For Hermes, which can only run at `cloud` level, an answer from a window above `cloud` is withheld: "<title> answered, but its answer is local-only. Daniel can read it in that window." Since that window is above Hermes's level, `<title>` is `(local-only window)` there, as in every result, refusal and error that names a window above the dispatcher's level (phase 3 "Titles out"): "Stopped (local-only window).", "(local-only window) isn't working.", "(local-only window) hasn't answered yet."
- **Stop:** stopping the dispatcher stops its waits but leaves opened windows running **(call)**; Daniel stops those from their own windows or tells the dispatcher to.

## Hermes

- A Hermes window is a phase 2 external session in a granted folder. In this phase its turns receive a window token and the brain's URL in the environment, which its existing config already hands to the Helios MCP server.
- The token is made per turn, bound to that session, dies when the turn ends, and authorises only the six window tools. Every other agent API call with it is refused.
- The MCP server gains the six tools. Their descriptions tell Hermes what a dispatcher is for.
- Hermes's own config is unchanged: local general model, no terminal. So Hermes plans and directs; the windows it opens do the commands.
- This replaces the phase 2 rule "no token for these tools" for Hermes only; AGENTS.md records it.

## What Daniel sees

- Dispatcher log rows: "Opened <title>" (harness and folder beside it), "Waited for <title>", "Read <title>", "Stopped <title>", "Asked <title>". Clicking any focuses that window or opens it to the right.
- The opened window's first turn reads "From <dispatcher title>". It appears in the list under its folder, with Working or Needs you.
- Opened windows are not put into the layout automatically **(call)**: the layout is Daniel's. The rows and the list are how he gets to them.
- Daily log: one line per open, stop and exchange.

## Tests

- **Brain (unit, fake backends):** open in a granted folder and in an existing project's folder; refused: a new folder, the vault, a parent of a known folder, a symlink out, Plan mode, the fifth working window, the thirteenth window, an opened window opening or asking, wait/read/stop on a window someone else opened; the opened window's mode never looser; sensitivity out and back for both kinds of dispatcher; stop leaves opened windows running; the window token: only the six tools, only its session, dead after the turn, refused on every other agent route; Hermes turn env carries the token and nothing else new.
- **App (`workspace.mjs`):** the five row kinds with click-to-focus; the opened window under its folder with its "From" turn; no HTML injection.
- Plus the full AGENTS.md set and the CLI tests.
