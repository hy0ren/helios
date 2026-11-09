# `helios` CLI: Agentic Harness Implementation Plan

## As built (checked Nov 9, 2026)

**Status: Parts A and B built,** plus Tasks 14 and 15 (model choice, added by Daniel). Usage is in [cli.md](../../cli.md) and authority rules in [cli-harness-decisions.md](../../cli-harness-decisions.md).

Changed from this plan:
- **Cloud models get no native tools.** Claude and Codex run tool-free and propose calls through a Helios-owned, validated loop, because native execution couldn't prove its permission limits.
- `bash` runs in a default-deny macOS sandbox, with no network, Keychain or IPC.
- A subagent is an in-memory child turn of its parent session, not a saved session.
- Outward actions go to the approvals queue instead of a Touch ID helper. A hub entry declares which tools are outward or read-only; a server's own hint is never trusted.
- **Background team runs (Task 12):** the project goes in as a tar of git-listed files and the result comes out as a patch in `<dataDir>/team-runs/<jobId>.patch`. The original folder is never written.
- MCP results count as cloud data unless the session is local.

**Not verified:** Codex model and effort flags, and `hf` on the Studio.
**Deferred:** a brain restart mid-run collects no patch, and team workspaces and tars are never cleaned up.

This note is the status record; the step checkboxes below were never ticked. Full log, local and not in git: `.superpowers/sdd/2026-10-26-cli-harness/progress.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `helios` terminal command that works like Claude Code (a streaming agent that reads, edits, runs and searches in a project folder, asking before risky steps) and grows into an orchestrator that splits work across subagents on the best model for each part, with reusable teams.

**Architecture:** The agent loop lives in the brain as a *harness session*, so it survives the terminal closing and the app can show the same session. The CLI is a thin Ink (React for terminals) client that talks to the brain over the owner-only Unix socket. Each session has one *backend*: Helios's own tool loop over a local model (OpenAI-compatible tool calling on `llama-server`), or a headless Claude Code / Codex session whose events and permission prompts are translated into the same event stream. Subagents (`task` tool) are child sessions; teams are vault notes describing which backend and tools each role uses.

**Tech Stack:** Node 24 (brain and CLI), `ink` + `react` (TUI), `diff` (edit previews), `@modelcontextprotocol/sdk` (client, Part B), Claude Code CLI (`--input-format stream-json`), Codex CLI (`exec --json`, `exec resume`), ripgrep (`rg`) when installed.

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md` §5.10 (this feature), §3, §4, §7b, §7d. Shared decisions: `2026-10-24-phases-overview.md`.

**When:** the CLI is its own track (Parts A and B), separate from the app's Phases 1–7, but it runs on the same brain. Part A (Tasks 1–8) can start once Phase 2 has built the router, model manager, CLI adapters, caps, chat notes and knowledge search. Part B (Tasks 9–13) can start once Phase 5 has built the agents user, job runner, Helios MCP, approvals and tool hub.

## Global Constraints

All of the overview's Global constraints, plus:
- Claude and OpenAI are reached only through the `claude` and `codex` CLIs on Daniel's subscriptions; the harness never calls the Anthropic or OpenAI HTTP APIs and never sets `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` (§3).
- Sensitivity (§7b) applies per session: once a session has read a `local` note or file under a `local` vault folder, every later turn and subagent in it runs on a local model.
- Interactive tools act as Daniel inside the working folder plus folders he adds (`/add-dir`); anything outside is refused, not asked. Outward actions (send, install, publish) go through `policy.execute` and wait for an approval Daniel gives in the app or on the phone; `purchase` / `money.move` are always denied (§7a, §7d).
- Permission modes are exactly `default` (ask before edits and commands), `acceptEdits` (edits allowed, commands asked) and `plan` (read-only); there is no "skip all permissions" mode.
- The CLI reaches the brain only over the owner-only socket (`<dataDir>/brain.sock`), never TCP; background agent work still runs as `helios-agent` (Phase 5).
- Look and feel exactly as spec §5.10 "Look and feel": the app's tokens (ember `#FF8A1F`, arc `#3FA9FF`, ink `#EAF0F5`, ink 2 `#93A1AE`, tick `#3A4856`, go `#3DDC97`, stop `#FF5C5C`), the core glyph as the only animation, permission cards as the only boxed element, readouts separated by spacing (no dots or pipes), sentence case, works at 80 columns, Apollo palette on light terminals, `NO_COLOR` / `--plain` support.

## Review Focus

- A model asking `bash` to run `rm -rf ~` (or writing outside the working folder through `../` or a symlink) must be refused without a prompt, and the refusal shown. (Tasks 3, 4)
- Pressing Esc mid-turn must stop the model and kill any running command within 1 s, leaving the session resumable. (Tasks 2, 6)
- A Claude-backed session whose context includes a `local` note must switch to the local model before the next turn, never sending the note. (Task 5)
- Closing the terminal mid-task must not stop the session; `helios attach` must show what happened meanwhile, including a pending permission prompt. (Tasks 2, 7)
- A subagent must not get more tools or a weaker permission mode than its parent session. (Task 9)

---

## Part A: the harness (after Phase 2)

### Task 1: CLI package and one-shot commands

**Files:**
- Create: `cli/package.json` (bin `helios`), `cli/src/main.ts`, `cli/src/brain.ts`, `cli/test/brain.test.ts`
- Modify: root `package.json` (workspace script `cli`), `ops/install.sh` (symlink `~/.local/bin/helios` → `cli/bin/helios`, a shell shim running Node 24)

**Interfaces:**
- Produces: `brain.get(path)`, `brain.post(path, body)`, `brain.stream(path): AsyncIterable<{event, data}>` over `HELIOS_SOCKET || <dataDir>/brain.sock` with the same ownership check as `desktop/main.mjs` `ownSocket()`. Commands: `helios status` (health + loaded models + caps), `helios ask "<q>"` (streams `/api/chat`, prints the reply, exits). Exit code 2 and "Helios brain is not running" when the socket is missing.

- [ ] **Step 1:** Tests against a brain on a temp socket: `status` prints memory and models; `ask` streams text to stdout; a socket owned by another uid or in a 0755 folder is refused.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS. **Step 5: Stage.**

### Task 2: Harness sessions in the brain

**Files:**
- Create: `brain/src/harness/session.ts`, `brain/src/harness/events.ts`, `brain/test/harness-session.test.ts`
- Modify: `brain/src/server.ts` (routes below, socket and passkey-TCP only)

**Interfaces:**
- Produces:
  - `type HarnessEvent = {t:'text',v} | {t:'tool_call',id,name,input,risk} | {t:'tool_result',id,ok,summary,diff?} | {t:'permission',id,name,input,reason} | {t:'status',state:'thinking'|'running'|'waiting'|'idle'} | {t:'backend',target,reason} | {t:'error',message} | {t:'done'}`
  - `POST /api/harness/sessions {cwd, backend: Choice, mode}` → `{id}`; `POST /api/harness/sessions/:id/messages {text}`; `POST /api/harness/sessions/:id/permissions/:pid {decision:'allow'|'always'|'deny'}`; `POST /api/harness/sessions/:id/interrupt`; `GET /api/harness/sessions/:id/events?after=<n>` (SSE, replays from event `n`); `GET /api/harness/sessions` (list with cwd, title, state).
  - Sessions persist as chat notes (`Chats/`, `type: 'harness'`, `cwd`, `backend`) with tool calls summarized in the body; the full event list is kept in the index for replay. Tool steps also append `run` events so the Activity log shows CLI work.
  - A session holds one in-flight turn; messages sent meanwhile are queued.

- [ ] **Step 1:** Tests (fake backend emitting scripted events): replay `after=0` returns every event; interrupt during a turn emits `status: idle` within 1 s and kills the backend's child processes; a permission event blocks the turn until answered; a session survives a client disconnect and keeps emitting.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 3: Tools

**Files:**
- Create: `brain/src/harness/tools/{read,write,edit,glob,grep,bash,knowledge,vault}.ts`, `brain/src/harness/tools/index.ts`, `brain/src/harness/scope.ts`, `brain/test/harness-tools.test.ts`

**Interfaces:**
- Produces: `interface Tool { name; description; schema /* JSON Schema for the model */; risk: 'read'|'write'|'exec'; run(input, ctx: {cwd, dirs, signal}): Promise<{ok, output: string, diff?: string, touched?: string[]}> }`.
  - `read_file {path, offset?, limit?}` (2,000 lines max, line numbers), `write_file {path, content}`, `edit_file {path, old, new, all?}` (exact match; non-unique `old` without `all` fails with the match count; returns a unified diff via `diff`), `glob {pattern}`, `grep {pattern, path?, glob?}` (`rg` when present, else a Node walk; 200 matches max), `bash {command, timeout_s ≤ 600}` (spawned in `cwd`, process-group kill on interrupt or timeout, output capped at 30,000 chars), `knowledge_search {q}` (Phase 2 `search`), `vault_search {q}` (`/api/search`, results carry their sensitivity).
  - `scope.resolve(path, ctx)`: realpath inside `cwd` or an added dir, else throws `Outside the working folder` (no prompt).
  - `bash` refuses before running, without a prompt: commands touching paths outside scope that `scope` can detect lexically (`rm`, `mv`, `cp`, `>` targets), `sudo`, and `curl|wget … | sh`. Everything else is `exec` risk and goes to permissions.

- [ ] **Step 1:** Tests: `edit_file` with two matches and no `all` → fails "2 matches"; `read_file('../x')` and a symlink out of `cwd` → `Outside the working folder`; `bash` timeout kills a `sleep 100` child group; `bash` output over the cap is truncated with a marker; `rm -rf ~` is refused without running.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 4: Permissions for interactive sessions

**Files:**
- Create: `brain/src/harness/permissions.ts`, `brain/test/harness-permissions.test.ts`

**Interfaces:**
- Produces:
  - `check(tool, input, ctx: {mode, rules}): 'allow'|'ask'|'deny'`: `plan` → only `read` risk allowed, others `deny`; `acceptEdits` → `write` allowed, `exec` asked; `default` → `write` and `exec` asked. Rules come from `Helios/System/CLI.md` (global) and `<cwd>/.helios/settings.json` (project): `allow`/`deny` lists like `"bash(git status*)"`, `"edit_file(src/**)"`, deny wins.
  - "Always" on a prompt appends an allow rule to the project file (the exact command prefix up to the first argument that varies, never a bare `bash(*)`).
  - Outward tools (Part B) never use these rules: they go to `policy.execute` and the approvals queue.

- [ ] **Step 1:** Tests: `plan` denies `write_file`; `acceptEdits` allows `edit_file` and asks for `bash`; a deny rule beats an allow rule; "always" for `git status --short` stores `bash(git status*)`.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 5: Backends

**Files:**
- Create: `brain/src/harness/backends/local.ts`, `brain/src/harness/backends/claude.ts`, `brain/src/harness/backends/codex.ts`, `brain/test/harness-backends.test.ts`, fixtures under `brain/test/fixtures/harness/`

**Interfaces:**
- Consumes: Phase 2 `route`, `ModelManager.url`, `Caps`, `sensitivityOf`, CLI spawn helpers (`runClaude`/`runCodex` env stripping).
- Produces: `interface Backend { turn(history, text, ctx): AsyncIterable<HarnessEvent>; close(): void }`.
  - **local:** Helios's loop: `POST /v1/chat/completions` with `tools` (each Tool's schema), `stream: true`; on `tool_calls`, run permissions then the tool, append the result, continue; 40 tool steps per turn max; system prompt names Helios and the working folder.
  - **claude:** one long-lived `claude -p --input-format stream-json --output-format stream-json --verbose --permission-mode <default|acceptEdits|plan> --permission-prompt-tool mcp__helios__approve --mcp-config <session>/mcp.json` in `cwd` per session. Its `tool_use`/`tool_result` blocks become `tool_call`/`tool_result` events; its permission requests reach Helios's `approve` tool (a session-scoped MCP endpoint) and become `permission` events answered by Daniel.
  - **codex:** `codex exec --json --sandbox <workspace-write|read-only> -C <cwd> <text>` for the first turn, `codex exec resume <id> --json …` after. Codex exec can't ask mid-turn, so `default` mode runs with `read-only` until Daniel allows writes for the session (one prompt, shown before the turn).
  - Before every turn: `sensitivityOf(notes read in this session)`; `local` → switch the backend to local and emit `{t:'backend', target:'local-general', reason:'stays on the Studio'}`.

- [ ] **Step 1:** Tests with fake servers/CLIs: a local tool-call round trip produces call → result → final text; the claude fixture's tool blocks map to events and a permission request waits for an answer; a session that read a `local` note emits a `backend` switch and the next turn never spawns `claude`; 40 steps → stops with "Step limit reached".
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 6: The terminal UI

**Files:**
- Create: `cli/src/tui/{App,Transcript,ToolBlock,Diff,Prompt,PermissionPrompt,StatusLine}.tsx`, `cli/src/tui/theme.ts`, `cli/test/tui.test.tsx` (with `ink-testing-library`)
- Modify: `cli/package.json` (`ink`, `react`, dev `ink-testing-library`)

**Interfaces:**
- Produces: `helios` with no arguments opens the session UI in the current folder.
  - Transcript: streamed text with light markdown (headings, bold, code spans and blocks), tool calls as one-line blocks (`Read src/app.ts`, `Bash: npm test`) that expand to show output, edits as colored diffs.
  - Prompt: multiline input (Shift+Enter or `\` newline), history (↑/↓), `@` file completion from `glob`, `/` command completion.
  - Permission prompt: the tool and input, then `y` allow once, `a` always (shows the rule it will save), `n` deny with an optional note to the model.
  - Keys: Esc interrupts the turn; Ctrl+C clears input, twice exits (the session keeps running in the brain); Shift+Tab cycles `default → acceptEdits → plan`.
  - Status line: folder, backend and model, mode, context use, caps.
- Theme (`theme.ts`): the tokens in Global Constraints, 24-bit with 256-color fallback; Apollo tokens when the terminal reports a light background (OSC 11 query, else `COLORFGBG`) or `--theme apollo`; `NO_COLOR` / `--plain` remove color and box drawing.
  - The core glyph (braille cell in the 7-character gutter): ember breathing at ~1 Hz while thinking, arc steady while a tool runs, tick color when idle; static when `--plain` or reduced motion (`HELIOS_REDUCED_MOTION=1`).
  - Tool lines hang off a hairline rail with right-aligned readouts; the latest step stays expanded while running, finished steps collapse to one line; diffs fold after 20 lines.
  - Permission card: the only boxed element, ember border, titled "Needs you", keys on the last line.
  - Status strip: `studio`, `model`, mode (`edits ask first` / `edits allowed` / `read only`), context gauge `▮▯` × 8 with percent, caps warning when Claude or Codex is near its limit.
  - Header: the three-row block HELIOS wordmark on the first launch in a folder (state in `<cwd>/.helios/`), a one-line header after that.
  - At 80 columns readouts drop from the right (time, then counts) instead of wrapping.

- [ ] **Step 1:** Tests: a scripted event stream renders text, a tool block and a diff; `y` on a permission prompt posts `allow`; Esc posts `interrupt`; Shift+Tab cycles modes; `@src/a` completes to existing files only; at 80 columns no line wraps; with `NO_COLOR` the output has no escape codes; the frame snapshot for the spec's example transcript matches (`cli/test/__snapshots__/`).
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.** Then use it for a real task in a scratch repo.

### Task 7: Commands, project memory, resume and attach

**Files:**
- Create: `cli/src/commands.ts`, `cli/test/commands.test.ts`

**Interfaces:**
- Produces: `/model <Auto|Claude|Codex|Local general|Local coder>`, `/mode <default|acceptEdits|plan>`, `/add-dir <path>`, `/clear` (new session, same folder), `/resume` (picker of this folder's sessions), `/status`, `/init` (drafts `HELIOS.md` from the project), `/copy` (last reply to the clipboard), `/help`, `/exit`; `!<command>` runs a shell command directly (shown in the transcript, not sent to the model unless Daniel says so); Ctrl+R searches prompt history.
  - Project memory: `HELIOS.md` in the folder (and any `AGENTS.md` / `CLAUDE.md` there) is added to the system prompt of every session in that folder.
  - Helios context in prompts: `@note:<title>`, `@briefing`, `@project:<name>` resolve through the brain; a `local` note switches the session to local models (Task 5 rule).
  - Finished-turn alert: when a turn longer than 30 s ends and the terminal isn't focused (focus reporting, `CSI ?1004h`), ring the bell and post a macOS notification via `osascript`. Flags: `helios -c` (continue the latest session here), `helios --resume <id>`, `helios attach <id>` (rejoin a session still running, replaying events and any open permission prompt).

- [ ] **Step 1:** Tests: `/model Claude` on a session with local sensitivity is refused with the reason; `-c` picks the newest session for the cwd; `attach` to a session with a pending permission shows the prompt; `HELIOS.md` content reaches the backend's system prompt; `!ls` runs without a model call; `@note:` on a Financial note flips the session to local.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 8: Non-interactive mode

**Files:**
- Modify: `cli/src/main.ts`; Create: `cli/test/print.test.ts`

**Interfaces:**
- Produces: `helios -p "<task>" [--mode plan|acceptEdits] [--model …] [--output text|json|stream-json]`. Anything that would need a permission prompt is denied and reported (no interaction); exit code 0 on `done`, 1 on error, 3 if a needed permission was denied. `json` prints `{result, tools:[…], backend, sessionId}`.

- [ ] **Step 1:** Tests: `-p` with `--mode plan` that tries to edit exits 3 and names the tool; `--output json` parses; stdin piped in is appended to the task.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

## Part B: orchestration and teams (after Phase 5)

> **Model choice (added Nov 2, Daniel).** Daniel picks the exact model for each provider, and adds local models, from the app's chat panel and from the CLI. Tasks 14 and 15 run first: subagents (Task 9) and teams (Task 10) name models with the same vocabulary.

### Task 14: Model choice in the app chat and the CLI

**Files:**
- Create: `brain/src/model-prefs.ts`, `brain/test/model-prefs.test.ts`
- Modify: `brain/src/models.ts` (`url(role)` serves the chosen model), `brain/src/cli/claude.ts` (`effort`), `brain/src/cli/codex.ts` (`model`, `effort`), `brain/src/chat.ts`, `brain/src/harness/backends/index.ts`, `brain/src/harness/session.ts` (session `effort`), `brain/src/server.ts`, `app/shell/30-panel.js`, `cli/src/commands.ts`

**Interfaces:**
- Produces:
  - Saved choices in `System/Models.md` frontmatter `choices: {claude: string, codex: string, general: string, coder: string}`. Claude: an alias (`opus`, `sonnet`, `haiku`) or a full name `claude-…`. Codex: `''` (Codex's own default) or a model name. general/coder: a local model id from the registry with that role. Validated: `^[\w.:-]{1,80}$`; unknown local ids and wrong roles refused.
  - `GET /api/model-choices` → `{choices, claude: ['opus','sonnet','haiku'], codex: [names used before], local: ModelStatus[]}`; `PATCH /api/model-choices` (session; socket for the CLI) merges and saves. Choosing a local model that isn't loaded loads it.
  - Effort (Low, Medium, High) is per request in the app and per session in the CLI (`/effort`). It is passed through, never used to swap the model: Claude `--effort <low|medium|high>`, Codex `-c model_reasoning_effort="<…>"`, local models ignore it.
  - Claude runs with `--model=<choice>`, Codex with `-m <choice>` when set. Chat and harness sessions both read the saved choice at the start of each turn.
  - App: the panel's model menu shows each provider with its chosen model and a submenu to change it (Claude: the three aliases and "Other…"; Codex: "Codex default", names used before and "Other…"; Local: every registry model with its role and loaded state).
  - CLI: `/model` shows backend and every choice; `/model claude opus`, `/model codex <name>`, `/model local <id>` switch the backend and save the choice; `/effort <low|medium|high>`.

- [ ] **Step 1:** Tests: a saved `claude: opus` makes a chat and a harness turn spawn `claude --model=opus` with `--effort high` for High effort; Codex gets `-m` and the reasoning effort; `general: <id>` makes `url('general')` serve that model when loaded; a coder id for `general` and a name with spaces are refused; the CLI `/model claude haiku` saves the choice and switches the backend.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 15: Adding a local model from chat

**Files:**
- Modify: `brain/src/models.ts` (`add`, download status), `tools/models/download.sh` (optional pinned revision), `brain/src/server.ts`, `app/shell/30-panel.js`, `cli/src/commands.ts`
- Create: `brain/test/models-add.test.ts`

**Interfaces:**
- Produces: `POST /api/models` `{repo, file, name, role}` (session; socket for the CLI). The brain asks Hugging Face (`https://huggingface.co/api/models/<repo>` for the commit, `/tree/<commit>` for shard sizes) and refuses a missing file. It appends `{id, name, role, repo, file, revision: <commit>, sizeGB: <sum of shards>, ctx: 32768, port: <next free from 4113>, offlineDefaultFor: []}` to the registry (validated as today) and starts `tools/models/download.sh <repo> <file> <commit>` in the background. `GET /api/models` adds `state: 'downloading'|'ready'|'failed'` and a failure line; the app and CLI show it. The weights are never loaded until the download finished.
  - App: "Add a local model" in the Local submenu (repo, file, name, role). CLI: `/model add <repo> <file> <general|coder> [name]`.
  - No `hf` on the Mac: the add fails before writing the registry, saying "Install the Hugging Face CLI (hf) first".

- [ ] **Step 1:** Tests (fake Hugging Face and a fake download script): an added model lands in `System/Models.md` with the commit, summed shard size and a free port, its download runs with that commit, and it can't load until the download finishes; a repo with `..`, a non-gguf file or a file missing on Hugging Face is refused and nothing is written; a failed download shows `failed` with its first error line.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 9: Subagents (`task` tool)

**Files:**
- Create: `brain/src/harness/tools/task.ts`, `brain/test/harness-task.test.ts`

**Interfaces:**
- Produces: tool `task {role, prompt, model?, tools?, mode?}` → runs a child session (any backend) in the parent's folder and returns its final text plus files touched. Children inherit the parent's sensitivity, scope and rules; `tools` and `mode` can only narrow (a child of a `plan` parent is `plan`). Up to 4 children in parallel; depth 2. Child events appear nested under the parent's tool block in the TUI.

- [ ] **Step 1:** Tests: a child asking for `bash` when the parent passed `tools: ['read_file','grep']` is refused; a child of a `local`-sensitivity parent can't use Claude; 5 parallel tasks run 4 at once; depth 3 is refused.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 10: Teams

**Files:**
- Create: `brain/src/harness/teams.ts`, `brain/seed/teams/{web-build,research,code-review,paper-draft}.md`, `brain/test/teams.test.ts`
- Modify: `cli/src/commands.ts` (`/team`), `cli/src/main.ts` (`helios run --team <name> "<task>"`)

**Interfaces:**
- Produces: note `Helios/Teams/<name>.md`, frontmatter `orchestrator: {model}`, `members: [{role, model, tools, mode, review: 'none'|'light'|'full'}]`, `when: string` (what it's for). The orchestrator session gets the `task` tool and a system prompt listing the members; `review: full` makes the orchestrator run a fresh reviewer child on that member's output before accepting it.

- [ ] **Step 1:** Tests: the seeded `web-build` team loads; a team whose member uses a model that isn't loaded falls back per the router and says so; an unknown tool name in a team note fails validation with the member and tool named.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 11: Team proposals

**Files:**
- Create: `brain/src/harness/propose.ts`, `brain/test/propose.test.ts`

**Interfaces:**
- Produces: `proposeTeam(task: string, ctx: {cwd, sensitivity, internet, caps}): {team: Team; why: string[]}`. A scored heuristic, not a model call: the task's kind (code, research, writing, review; keyword and file-type based), sensitivity, connectivity and caps, plus past outcomes from `runs` (per team and model: finished vs failed, turns used, cap hits over the last 30 days). The CLI shows the proposal and lets Daniel edit members before running.

- [ ] **Step 1:** Tests: offline → every member local; a team with 3 recent failures for "code" ranks below one with none; a `local`-sensitivity task never proposes Claude or Codex.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 12: Background team runs

> **Design (Nov 2, Daniel chose it).** Needs Phase 5 Task 1 (`ops/agent-user.sh`). The project crosses into the agent's workspace as a tar of its tracked and untracked (not ignored) files, written to the job folder Daniel owns and agents can read, and unpacked there by the agent user, which commits it as the base. The result crosses back as a patch the brain reads from `git diff` run as the agent user; it lands in `<dataDir>/team-runs/<jobId>.patch` for Daniel to apply. Nothing is ever written into the original folder. Members run as their own jobs, started through a new Helios MCP tool, `delegate`.

**Files:**
- Create: `brain/src/jobs/team-run.ts`, `brain/test/team-jobs.test.ts`
- Modify: `brain/src/jobs/runner.ts` (run a given definition, as a given user, with a parent; capture the final answer; cancelling a job cancels its children), `brain/src/jobs/launch.ts`, `brain/src/agent-api.ts` + `brain/src/mcp/server.ts` (`delegate`), `brain/src/server.ts` (`POST /api/team-jobs`), `cli/src/main.ts` (`helios run --bg`, `helios jobs`, `helios attach <job>`)

**Interfaces:**
- Produces: `POST /api/team-jobs {team, task, cwd}` (session or socket) → `{jobId}`. The folder must be a git repository. A team whose models are all local runs as `helios-agent-local`, any other as `helios-agent`; a folder whose data is local-only refuses a team with Claude or Codex. The orchestrator is a job (its brief: the team prompt plus "hand work to members with delegate"); `delegate {role, prompt}` starts the member as a child job in the same workspace and returns its final answer. Permission prompts are the agents' usual approvals ("Needs you", phone push); every step is in the Activity log. When the orchestrator ends, the brain saves the patch and the finish notice says how to apply it. `helios run --bg --team <name> "<task>"` starts one; `helios jobs` lists jobs; `helios attach <job-id>` follows one until it ends.

- [ ] **Step 1:** Tests: a `--bg` run creates a job owned by `helios-agent` and never touches the original folder; a permission inside it becomes a pending approval; cancelling the job kills every member process; the finished run's patch is saved.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**

### Task 13: Skills, MCP servers and outward approvals in the CLI

**Files:**
- Create: `brain/src/harness/mcp-client.ts`, `brain/src/harness/skills.ts`, `brain/test/harness-mcp.test.ts`
- Modify: `brain/src/harness/backends/*.ts`, `cli/src/tui/PermissionPrompt.tsx`

**Interfaces:**
- Produces:
  - The tool hub's MCP servers (Phase 5 master set, launched through `helios-secret-exec`) become tools in the local loop via the MCP client, named `mcp__<server>__<tool>`, risk `exec` unless the hub marks them read-only; Claude and Codex backends get the same servers in their config.
  - Skills: `Helios/Tools/skills/*/SKILL.md` are listed to the model by name and description and loaded on demand (`/skill <name>` or the model calling `load_skill`).
  - Outward actions (send, install, publish) become normal approvals (Phase 5 Task 5): the CLI shows "Waiting for your approval in Helios" and runs the action only once Daniel approves it in the desktop app's native dialog or with a passkey step-up on the phone. The CLI never posts an approval itself (it can't set the main-process marker).

- [ ] **Step 1:** Tests: a fake MCP server's tool appears and runs under permissions; an install action never runs until its approval is decided, and the CLI can't approve it; a skill's body isn't in the context until loaded.
- [ ] **Step 2–5:** FAIL → implement → PASS → **Stage.**
