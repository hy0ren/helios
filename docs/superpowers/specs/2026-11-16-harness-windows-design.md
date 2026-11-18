# Every harness in a window (design)

Date: 2026-11-16. Phase 2 of the chat workspace (`2026-11-12-chat-workspace-design.md`). Lines marked **(call)** are the designer's choices; Daniel can overrule any of them.

## Why

Phase 1 gave project windows on Claude, Codex and local models. Daniel wants every harness he uses in a window: cursor-agent, opencode, Hermes and Antigravity, working directly in project folders he picks. Today those tools run only as background agent jobs inside a private workspace.

## What Daniel decided

- **Nov 12 (option 2):** these tools may be granted write access to project folders he picks, and their edits skip Helios's Allow / Deny prompt.
- **Nov 16:** in a granted folder they may also run shell commands (tests, builds, git) without asking.
- **Nov 16:** Antigravity is included if it can be driven from a terminal. It can: the `agy` CLI has a headless print mode (`agy -p`, documented at antigravity.google/docs/cli/headless).

This reverses part of the sandbox rulings in the phase 5 and CLI harness logs (agents only inside their own workspace; every edit and command asks). It applies only to the four harnesses below, only in granted folders. Claude, Codex and local project windows keep Ask first.

## Goals

- Pick Cursor, OpenCode, Hermes or Antigravity as the model of a project window and work with it turn by turn, with its steps and replies in the window's log.
- A folder grant that only Daniel can make, outside the app.
- Nothing local-only can reach these tools.

## Non-goals

- Helios tools (vault, approvals, other windows) inside these tools. That is phases 3 and 4.
- Allow / Deny prompts for these tools. By Daniel's decision they act on their own inside the folder.
- Installing or signing in to the tools. Daniel does that as `helios-agent` with the existing `ops/cursor-agent.sh` and `ops/hermes.sh`, and the same pattern for opencode and agy.
- Subagents and teams on these harnesses.

## Anti-goals

- A grant that can be made from the app, a request body, or anything an agent can write.
- These tools reading Daniel's home, the vault, brain data, or any folder not granted.
- Anthropic or OpenAI models reached through opencode (its providers stay disabled).

## How it works

### Folder grants (ops, Daniel's step)

`sudo bash ops/grant-folder.sh grant <folder>` and `revoke <folder>`, `list`.

- Refuses a folder that is not a real directory owned by Daniel, is his home itself, is the vault or brain data folder, contains either, or is inside either. Paths are resolved (realpath) first.
- Gives `helios-agent` an inheritable read/write ACL on the folder, and search-only (traverse, no listing) on each parent up to and including Daniel's home, which is otherwise `0700`.
- Gives Daniel's own user an inheritable ACL too, so files a tool creates stay editable by him.
- Marks the folder a git `safe.directory` for `helios-agent`.
- Records the resolved path in `/Users/Shared/Helios/grants`, owned by root, mode 644. The brain reads this list; nothing running as Daniel or as an agent can add to it.
- `revoke` removes the ACLs and the line. Parent search ACLs are removed only when no remaining grant needs them.
- `helios-agent-local` gets nothing: local agents hold local-only data and stay in their workspaces.

### Brain

- **Choices:** the harness session `backend` gains `Cursor`, `OpenCode`, `Hermes`, `Antigravity`.
- **Gate at create and at every turn:** an external harness needs `cwd` to be inside a granted folder (resolved path, read from the grants file each time) and `dirs` empty. Otherwise the brain answers: "Helios can't use <tool> here yet. Grant the folder first: sudo bash ops/grant-folder.sh grant <folder>". The gate also runs when `/config` switches a session to an external harness.
- **Sensitivity:** an external turn runs only when the session is `cloud` level. If it is `summary` or `local`, the turn is refused: "This project has local-only context. Use a local model." External turns get no vault context, no project memory from the vault and no `@note` content **(call)**: the prompt is Daniel's text only.
- **Backend** (`brain/src/harness/backends/external.ts`): one turn spawns the tool as `helios-agent` through `sudo -n -u helios-agent -H`, working directory the project folder, and turns its output into the existing harness events: `backend` ("Cursor selected"), one `tool_call` + `tool_result` pair per step, `text`, `error`, then done. It reuses `parseEvent` from `brain/src/jobs/launch.ts`. No `permission` events. Stop kills the process group.
- **Commands per tool:**
  - Cursor: `cursor-agent -p --output-format stream-json --workspace <cwd> --sandbox enabled --force`.
  - OpenCode: `opencode run --format json` with a per-session config: `disabled_providers: ['anthropic','openai']`, `permission: { edit: 'allow', bash: 'allow', webfetch: 'allow', external_directory: 'deny' }`.
  - Hermes: `hermes chat -q`, prompt pointed at a task file as jobs do.
  - Antigravity: `agy -p --dangerously-skip-permissions` with plain text output (its stream format can't be checked on this Mac, so the window shows its reply without step rows), stdin closed (a GitHub issue reports print mode hanging without a terminal on some builds; the turn has a start timeout of 60s with a clear error) **(call)**.
  - The prompt is never in argv for Hermes (task file); for the others it follows the tool's own interface, as jobs do today.
- **Environment:** `PATH`, `LANG` and, for OpenCode, `OPENCODE_CONFIG_CONTENT` (the per-session config inline: it outranks the folder's `opencode.json`, `.opencode/` and helios-agent's global config) and `OPENCODE_DISABLE_PROJECT_CONFIG=1`. No job token, no Helios URL, no API keys.
- **Conversation memory (call):** Cursor and OpenCode report a session id; the brain keeps it with the session and passes the tool's resume flag on later turns. Hermes and Antigravity get the recent transcript (last 20,000 characters) prepended to the prompt. Flags are to be checked against the installed versions when Daniel installs them.
- **Model and effort:** the tool's own default model. Effort and mode do not apply; `/config` ignores them for these sessions **(call)**.
- **Log:** every external turn writes the tool, the folder and the outcome to the daily event log, like other harness turns.

### App

- New project dialog and the project window's model menu list the four tools under a "Works on its own" heading, after the existing choices.
- Picking one shows one line in the dialog: "Edits and commands in this folder run without asking." The mode choice is hidden.
- The window header shows the tool name, no effort, and "On its own" in place of the mode chip.
- The brain's refusal text (grant needed, local-only context, tool not installed) is shown as is.
- "Send to…" treats these windows as cloud targets: local-only replies are refused, as for any cloud project window.

### AGENTS.md

One paragraph under Security invariants recording Daniel's Nov 12 and Nov 16 decisions, the four tools, the grants file, and what stays true (never the vault or brain data, never local-only content, opencode providers disabled, grant only by the ops script).

## What this costs (so it is said once)

- Inside a granted folder these tools can change or delete anything, and run any command as `helios-agent`, without a prompt.
- OpenCode, Hermes and Antigravity have no network sandbox, so a command could send the folder's contents out. Don't grant a folder that holds secrets (`.env` files included: they are readable in a granted folder).
- Git history in the folder is writable. `helios-agent` has none of Daniel's credentials, so it cannot push as him.

## Tests

- **Brain (unit, fake CLIs, temp folders, no sudo):** the gate refuses an ungranted folder, a folder that only shares a prefix with a granted one, a symlink out of a granted folder, and `dirs` on an external session; a non-cloud session refuses the turn and never spawns; each tool's argv and env (no token, no keys, providers disabled for OpenCode); events map to tool rows and text; Stop ends the process; the resume id is kept and passed; the start timeout reports an error.
- **Ops (`ops/test.sh`, offline):** `grant-folder.sh check <folder>` (validation only, no changes) refuses home, the vault path, a parent of the vault, a file, a missing folder; prints the ACL plan for a good folder.
- **App (`app/tests/workspace.mjs`, fake backend):** the dialog offers the four tools and shows the "without asking" line; a project on Cursor renders steps and reply with no prompt; the grant-needed error shows as is; "Send to…" from a local-only chat is refused.
- Plus the full AGENTS.md set before staging.

## What can't be checked on this Mac

The MacBook has no `helios-agent` user and only `cursor-agent` installed. Everything is tested with fake CLIs; the real tools, the ACLs and the resume flags get their first real run when Daniel runs the grant script on the Studio.
