# Every harness in a window: implementation plan

> **For agentic workers:** implement task by task; steps use checkbox syntax. Failing test first, then code, then stage with `git add` (never commit).

**Goal:** Cursor, OpenCode, Hermes and Antigravity as project-window harnesses on folders Daniel grants.

**Architecture:** An ops script records grants in a root-owned file and sets ACLs. The brain reads that file, gates external sessions on it, and runs each turn by spawning the tool as `helios-agent` in the project folder, mapping its output to existing harness events. The app only adds the four choices and their labels.

**Tech stack:** bash (ops), Node 24 TypeScript with type stripping (brain), vanilla JS (app). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-16-harness-windows-design.md` (read it first; it decides).

## Global constraints

- AGENTS.md rules are binding: stage only; Node 24 PATH prefix; never touch `~/Helios/` or `~/Library/Application Support/Helios/`; never run sudo, `ops/install.sh`, `launchctl`, `sysadminctl`; tests use temp folders and fake CLIs.
- Never set or pass `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, the job token or the Helios URL to these tools.
- OpenCode config always has `disabled_providers: ['anthropic','openai']`.
- External turns run only at `cloud` sensitivity and get Daniel's text only.
- A grant is made only by `ops/grant-folder.sh`; the brain never writes the grants file.
- Exact copy: "Helios can't use <tool> here yet. Grant the folder first: sudo bash ops/grant-folder.sh grant <folder>"; "This project has local-only context. Use a local model."; "Edits and commands in this folder run without asking."; "On its own"; "Works on its own".
- Don't edit `app/sections/weather*`, `brain/src/weather.ts`, `app/dist/`, `app/shell/07-webauthn.js`, `.superpowers/`.

## Review focus

1. A folder that shares a prefix with a granted one (`/a/proj` granted, `/a/proj2` asked): refused. Test in Task 2.
2. A symlink inside a granted folder pointing out, used as `cwd`: refused (realpath first). Test in Task 2.
3. A session switched to an external harness through `/config` on an ungranted folder or with `dirs`: refused. Test in Task 2.
4. A session whose sensitivity rose to `local` mid-conversation: next external turn refused, nothing spawned. Test in Task 2.
5. A tool that isn't installed or never starts: a clear error line, the window returns to idle. Test in Task 2.

## Shared interface

```ts
// brain/src/harness/grants.ts
export const GRANTS_FILE = '/Users/Shared/Helios/grants';          // one resolved path per line
export function createGrants(o?: { file?: string }): { covers(cwd: string): Promise<boolean> };  // reads the file on every call; realpath(cwd) equals a line or is under line + '/'

// brain/src/harness/backends/external.ts
export type External = 'Cursor' | 'OpenCode' | 'Hermes' | 'Antigravity';
export const isExternal: (choice: string) => choice is External;
export function externalSpec(tool: External, o: { cwd: string; text: string; dir: string; resume?: string; transcript?: string }): LaunchSpec;  // LaunchSpec from jobs/launch.ts; dir holds task.md / opencode.json
export function refusal(config: Readonly<HarnessConfig>, grants: { covers(cwd: string): Promise<boolean> }): Promise<string | null>;  // grant-needed text, or null
export function createExternalBackend(o: { grants; spawn?: typeof import('node:child_process').spawn; dir(sessionId: string): Promise<string>; startTimeoutMs?: number }): (config: Readonly<HarnessConfig>) => Backend;
```

`Choice` in `brain/src/harness/session.ts` gains the four names. The session calls `refusal` at create, on `/config` changes to `backend` or `dirs`, and at the start of each turn; `createBackendFactory` hands external choices to `createExternalBackend`.

## Task 1: grant script (ops)

**Files:** create `ops/grant-folder.sh`; modify `ops/test.sh`, `ops/README.md`.

- [ ] Add to `ops/test.sh` (offline, no sudo): `bash ops/grant-folder.sh check <folder>` with `HELIOS_VAULT` and `HELIOS_DATA` pointing at temp folders refuses: the home folder, the vault, a parent of the vault, a folder inside the vault, the data folder, a file, a missing folder, a symlink to the vault; and for a good temp folder prints the plan (the `chmod +a` lines for the folder, each parent up to home, and the grants line). Run it; it fails.
- [ ] Write `ops/grant-folder.sh` with `check|grant|revoke|list`, in the style of `ops/agent-user.sh` (`set -euo pipefail`, `need_root` for grant and revoke, owner from `SUDO_USER`). `check` validates and prints the plan without changing anything; `grant` runs the same validation, then: inheritable read/write ACL for `helios-agent` and for the owner on the folder (`chmod -R +a` with `file_inherit,directory_inherit`), `search`-only ACL for `helios-agent` on each parent up to and including the owner's home, `sudo -u helios-agent -H git config --global --add safe.directory <folder>`, and the resolved path appended once to `/Users/Shared/Helios/grants` (root:wheel 644). `revoke` undoes each; a parent's search ACL stays while another grant needs it. Vault and data paths default to `~owner/Helios` and `~owner/Library/Application Support/Helios`, overridable by env for tests only in `check`.
- [ ] `bash ops/test.sh` passes. Add a short section to `ops/README.md`. Stage.

## Task 2: brain

**Files:** create `brain/src/harness/grants.ts`, `brain/src/harness/backends/external.ts`, `brain/test/harness-external.test.ts`; modify `brain/src/harness/session.ts`, `brain/src/harness/backends/index.ts`, `brain/src/main.ts` (wiring only; another session has staged edits in this file, keep them), `AGENTS.md`.

- [ ] Write `brain/test/harness-external.test.ts` (node:test, temp folders, a fake `spawn` or fake CLI scripts on a temp PATH, in the style of the existing harness and jobs tests) covering the spec's brain test list and Review focus 1-5. Run; it fails.
- [ ] `grants.ts` as in the interface.
- [ ] `external.ts`: `externalSpec` per the spec's "Commands per tool" (reuse the cursor, hermes and opencode shapes from `jobs/launch.ts` without the Helios MCP server, token or URL; env is `PATH`, `LANG`, plus `OPENCODE_CONFIG`). The backend: refuse non-cloud sensitivity; spawn; parse stdout lines with `parseEvent` (Antigravity and Hermes: plain text); emit `backend`, `tool_call` + `tool_result` per step (risk `write` when the step names files, else `exec`), `text`, and throw on failure; abort kills the process group; no output within `startTimeoutMs` (default 60000) is an error "<tool> didn't start. Check it is installed and signed in for helios-agent."; keep the tool's session id (Cursor `session_id`, OpenCode `sessionID`) per harness session and pass `--resume <id>` / `--session <id>`; Hermes and Antigravity get the last 20,000 characters of the transcript prepended.
- [ ] `session.ts` and `backends/index.ts`: the four choices, the three `refusal` call sites, effort and mode ignored for external sessions, `dirs` must be empty.
- [ ] `main.ts`: build grants and the external backend and pass them in. The session `dir` is under `/Users/Shared/Helios/Jobs` as the job runner does it (read `brain/src/jobs/runner.ts`); tests inject a temp folder.
- [ ] `AGENTS.md`: one paragraph under Security invariants (Daniel's calls of Nov 12 and Nov 16; the four tools; the grants file; what stays true), and `ops/grant-folder.sh` added to the list of Daniel-only commands.
- [ ] `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test` passes. Stage.

## Task 3: app

**Files:** modify `app/sections/chats-workspace-project.js`, `app/sections/chats-workspace.css` if needed, `app/tests/workspace.mjs`.

- [ ] Tests first in `workspace.mjs` (its fake backend answers for `Cursor`; inject a fake grants object): the dialog lists the four tools under "Works on its own", picking one shows "Edits and commands in this folder run without asking." and hides the mode choice; a Cursor project renders a step row and a reply with no prompt, header shows "Cursor" and "On its own" and no effort; an ungranted folder shows the brain's text as is; "Send to…" from the local-only chat to that window shows the refusal toast.
- [ ] Implement in the dialog, the model menu and the header. `takesLocal()` stays false for these.
- [ ] Assemble, `check.sh` OK, `workspace.mjs`, `chat.mjs`, `settings-live.mjs` pass. Stage.

## Task 4: full set (orchestrator)

`npm test`; assemble + `check.sh`; every `app/tests/*.mjs`; `desktop/test.mjs`; `bash ops/test.sh`. Stage the spec and this plan.
