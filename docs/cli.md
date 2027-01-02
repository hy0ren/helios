# Helios CLI

The CLI requires Node 24 and a running brain. The operator install script creates `~/.local/bin/helios` pointing to the repository shim; installation is a manual system change and was not run during implementation. The shim always uses `/opt/homebrew/opt/node@24/bin/node`, including through symlinks.

The CLI uses the owner-only brain socket. An explicit `HELIOS_SOCKET` can select a temporary fixture socket during development. Always set it for automated or manual tests; HOME alone does not select a safe socket. Never test against personal vault/session data.

## Using it

```sh
helios                      # open a session in this folder
helios updates              # inspect the local brain, UI and helper versions
helios missions             # list progress, deadlines and IDs
helios missions <id>        # show the plan, blockers and next action
helios briefing             # read the latest daily note and commitments
helios open                 # open project setup for this folder in the Mac app
helios open ../my-repo      # open project setup for a different folder
helios -c                   # continue the newest session here
helios --resume <id>        # reopen a session
helios attach <id>          # rejoin a running session, including an open permission prompt
helios -p "fix the failing test" --mode acceptEdits --output json
git diff | helios -p "review this"          # piped input is appended to the task
```

`helios open` uses the local macOS app at `~/Applications/Helios.app`. Review the selected folder and choose **Create** in Helios to start the project chat. Use `helios open -- -folder` for a relative folder name that starts with a hyphen.

Flags: `--model Auto|Claude|Codex|"Local general"|"Local coder"`, `--mode default|acceptEdits|plan`, `--plain` (no color or box drawing; `NO_COLOR` does the same), `--theme apollo` (light terminals; detected from `COLORFGBG` otherwise). `HELIOS_REDUCED_MOTION=1` stops the core glyph breathing.

In the session: Enter sends, a trailing `\` starts a new line, ↑/↓ walk history, Ctrl+R finds an earlier prompt, Tab completes `/commands` and `@files`, Esc interrupts the turn or a `/compact`, Shift+Tab cycles the mode, Ctrl+C clears the input (twice leaves; the session keeps running in the brain). A permission card takes `y` (allow once), `a` (always, when a safe rule exists) or `n` (deny).

Switching models: `/model claude`, `/model codex`, `/model local` (Local coder), `/model general` or `/model auto`; Tab completes the name, and `/model` alone shows the current one. A switch works mid-turn and applies from the next turn; the new model sees the whole session so far. `--model` takes the same names. Mode and folder changes (`/mode`, Shift+Tab, `/add-dir`) wait until the turn ends or you press Esc, because they change what a running turn may do.

How turns run: Claude and Codex keep their own tools off; each model call returns a JSON reply that can batch up to 8 tool calls with a one-line note, and Helios runs every call through its permission check and sandbox. Older tool output is trimmed in later calls (the newest six results stay whole) so long tasks stay fast. Prompts go to the CLIs over stdin. Every model gets the same brief: work in this folder, look before changing, make small matching edits, run the tests, never work around a refusal, and finish with what changed and what was checked. In plan mode the brief asks for a plan instead of changes.

Commands: `/model`, `/mode`, `/add-dir`, `/clear`, `/context` (what fills the context, and when Helios summarizes it), `/compact` (summarize older messages now), `/resume`, `/status`, `/init` (drafts `HELIOS.md`), `/copy`, `/help`, `/exit`. `!<command>` runs a shell command yourself; its output stays in the transcript and is not sent to the model.

The status line's `context` gauge is the same percentage `/context` gives. It updates after each model call and is measured again when a turn ends; a narrow terminal shows only the number, and `—` means there is no reading (Cursor, OpenCode, Hermes and Antigravity keep their own context).

Project memory: `HELIOS.md`, `AGENTS.md` and `CLAUDE.md` in the folder are added to every turn's system prompt. `@note:<name>`, `@briefing` and `@project:<name>` pull vault notes in; a private note switches the session to local models before any cloud call.

Print mode (`-p`) never prompts: anything that would ask is refused. Exit codes: 0 done, 1 error or interrupted, 3 a needed permission was refused (the tool is named on stderr and in JSON `deniedTools`).

## Permission rules

Modes are `default` (ask before edits/commands), `acceptEdits` (edits allowed, commands asked) and `plan` (read only). Deny rules win; allow rules cannot relax mode ceilings, scope or protected-path restrictions.

Global rules are in the vault note `Helios/System/CLI.md`. Keep its normal frontmatter, and put a JSON object in a fenced `json` body block:

```json
{"permissions":{"allow":["bash(git status*)","edit_file(src/**)"],"deny":["edit_file(src/private/**)"]}}
```

Project rules use `<cwd>/.helios/settings.json`:

```json
{"permissions":{"allow":["bash(git status*)"],"deny":["edit_file(src/private/**)"]}}
```

Top-level `allow`/`deny` arrays are also accepted. Missing files mean no saved grants; malformed settings fail closed. YAML frontmatter permission keys are not interpreted. The trusted Always action preserves unrelated project settings and saves only conservative supported rules. For example, `git status --short` saves `bash(git status*)`; a compound command cannot inherit that grant. Unsupported prefixes require allow-once. Model file and shell tools cannot write permission settings.

See [Harness decisions](cli-harness-decisions.md) for confinement, sensitivity and the subscription-provider tool boundary. Part B teams, background agent jobs, MCP/skills and CLI outward approvals wait for Phase 5.
