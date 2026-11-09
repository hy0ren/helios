# Phase 5: Agents, Approvals and Phone Implementation Plan

## As built (checked Nov 9, 2026)

**Status: built.** Task 1 is written as `ops/agent-user.sh`, but running it on the Studio is Daniel's step, and agents can't run until then.

Changed from this plan:
- **Two agent users:** cloud agents run as `helios-agent` and local-model agents as `helios-agent-local`, so a cloud agent can't read local agents' data through the operating system.
- **Asks block:** realm and policy asks wait up to 12 hours for Daniel, replacing the plan's `{status:'needs-you'}` return.
- Sensitivity is checked before the realm: a cloud agent is refused local notes even inside its realm.
- Prompts go over stdin or a job file, and tokens through the environment, never argv.
- Job configs and the MCP server live in `/Users/Shared/Helios`, because the agent users can't read Daniel's home.
- **Touch ID removed (Nov 2):** desktop approvals use the native dialog in `desktop/approve.mjs`.
- Add phone shows a one-time link with the code in the URL fragment, not a QR code.
- Agents may also run on `cursor-agent` and `opencode` on those tools' own sign-ins (Nov 7). Both are walled off from local-only notes.

**Open gap:** an approved agent `send_email` fails with "not connected yet", because nothing passes `sendDraft` to the agent API.
**Not verified:** iPhone pairing and push, tool-hub config paths on a real machine, and OpenCode's permission config.
**Deferred:** the "remember" option is too broad on some prompts, Deny can race a slow "remember" save, push bodies can exceed about 4 KB, hub writes don't keep the file mode, and Resume only sees today and yesterday.

This note is the status record; the step checkboxes below were never ticked. Full log, local and not in git: `.superpowers/sdd/2026-10-24-phase-5-agents/progress.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents defined in the vault run jobs on Claude Code, Codex or the local coder, keep going overnight, stop and ask on Daniel's phone before anything outward-facing, and every step lands in the Activity log; the tool hub keeps skills, MCP servers and instructions in sync across his five coding tools.

**Architecture:** Agents run as a separate macOS user, `helios-agent`, that owns the agent workspaces and has no read access to the vault, Messages or Daniel's home. The only way an agent reaches personal data or the outside world is the Helios MCP server, which calls the brain with a per-job token; the brain runs every call through the permission engine and turns "ask" into a "Needs you" approval that only a passkey-backed session can grant. The UI's Jobs, Notifications and Activity log are views of the event log. Web push reaches the phone's home-screen app over Tailscale.

**Tech Stack:** Claude Code CLI (`--permission-prompt-tool`, `--mcp-config`, sandboxed bash), Codex CLI (`exec --sandbox workspace-write`), OpenCode (`opencode run`) with the local coder model, `@modelcontextprotocol/sdk`, `web-push`, `smol-toml`, `sudo` with a narrow sudoers rule, Tailscale.

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md` (§1 job 1, §4 tool hub and approvals, §5.1, §5.6 permissions, §5.8, §7d, §8 tool hub takeover and subscription caps). Shared decisions: `2026-10-24-phases-overview.md`. Builds on Phases 1–4.

## Global Constraints

All of the overview's Global constraints, plus:
- Inside its realm an agent works freely (files in its workspace, shell, packages, its tools, research). Outside its realm it stops and asks (§7d), verbatim list: opening bank or brokerage documents, reading or writing email (including drafts), messaging anyone, reading another agent's workspace or local-only vault folders, deleting files outside its workspace, changing system settings.
- A one-time brief can become a standing permission for that agent, except protected ceilings (installs always ask; money never; Recruiter never sends).
- Subscription caps: round-the-clock agents default to local models; a job that explicitly needs Claude or Codex waits as "Waiting on limit" (§8).
- Tool hub sync is a merge: never deletes or overwrites anything it didn't create without a diff and approval; untranslatable items stay and are listed as "only in <tool>" (§8).
- MCP secrets stay in the Keychain; tool configs reference them, never contain them (§4).

## Review Focus

- An agent's shell calling `POST /api/approvals/:id` (with or without its job token) must get 401/403; agents can never approve themselves. (Task 5)
- An agent reading `<vault>/Helios/Pillars/Financial/...` directly must fail with a filesystem permission error, and through MCP must become a "Needs you" request. (Tasks 1, 4)
- Approving a request after its job was cancelled or timed out must run nothing and say so. (Task 5)
- The brain restarting mid-job must mark the job "Interrupted" with a Resume action and leave no orphaned agent processes. (Task 3)
- A web push subscription that returns 404/410 must be dropped without affecting other devices. (Task 9)

---

### Task 1: The agent user and workspaces

**Files:**
- Create: `ops/agent-user.sh`, `ops/sudoers.helios-agent`, `ops/test-agent-user.sh`

**Interfaces:**
- Produces: macOS user `helios-agent` (no admin, no login shell UI), workspaces at `/Users/Shared/Helios/Workspaces/<agentId>` owned by `helios-agent` mode 700; `<vault>` and `~/Library/Messages` stay unreadable to it (Daniel's home is 700). Daniel's home is set to mode 700 (macOS defaults to 750 with group staff) and `helios-agent` is in no group that can read it; `~/Library/Application Support/Helios` is 700. Before agents first run, the brain refuses passkey bootstrap entirely once a passkey exists and requires a one-time setup code (printed in the brain log) for a first passkey, covering the bootstrap race and its TOCTOU. Sudoers lets Daniel's user run exactly `claude`, `codex`, `opencode` and `/usr/bin/env` as `helios-agent` without a password (`NOPASSWD`, full paths). Claude Code and Codex are signed in once as `helios-agent` (`ops/README.md` step).

- [ ] **Step 1:** Write `ops/test-agent-user.sh`: as `helios-agent`, `cat <vault>/Helios/People/*` fails with `Permission denied`; `touch` in its own workspace succeeds; `touch` in another agent's workspace fails; `sudo -n -u helios-agent /bin/sh` is refused.
- [ ] **Step 2:** Run → FAIL (no user).
- [ ] **Step 3:** Implement `agent-user.sh` (`sysadminctl -addUser`, `dscl` to hide it, `visudo -c` check on the sudoers file).
- [ ] **Step 4:** Run on the Studio → PASS.
- [ ] **Step 5: Stage** the files.

### Task 2: Agent definitions

**Files:**
- Create: `brain/src/agents.ts`, `brain/test/agents.test.ts`, `brain/seed/agents/*.md` (the 13 canon agents)
- Modify: `brain/src/collections.ts` (`agents` mapper), `brain/src/policy.ts` (limits read from agent notes)

**Interfaces:**
- Produces:
  - Note `Agents/<id>.md`, frontmatter: `n, b /* building id */, fl, role, tool: 'claude'|'codex'|'local-coder'|'local-general', realm: { workspace: string; folders: string[] /* vault folders it may read via MCP */; tools: string[] /* MCP tools allowed */ }, cadence: string /* scheduler syntax | 'ask' | 'always' */, grp: 'always'|'sched'|'ask', builtin: boolean, limits: {...}, paused: boolean`. Body: the standing brief.
  - Seeds, created only if missing: Scout, Ledger, Sketch (VYCE / Solace); Builder, Lister (Photography); Recruiter, Tailor (Career office); Reader, Scribe (Research lab); Herald, Librarian, Sync, Triage (Helios HQ), with the roles from the prototype's `app/shell/11-fixtures.js`. Herald's cadence is the existing `daily 05:30` job.
  - `getAgent(id): AgentDef | undefined`, `PATCH /api/agents/:id` (session; `paused`, `limits`, `realm`, `cadence`, brief).

- [ ] **Step 1:** Tests: seeding twice creates 13 notes once; Ledger's seeded `realm.folders` include `Pillars/Financial` read-only and its `limits['money.move']` is ignored (still `deny`); an agent note with an unknown `tool` is skipped with a `warn` event; pausing via PATCH sets `paused` and appends a `run` event with outcome `pause`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 3: Job runner

**Files:**
- Create: `brain/src/jobs/runner.ts`, `brain/src/jobs/launch.ts`, `brain/src/jobs/store.ts`, `brain/test/jobs.test.ts`
- Modify: `brain/src/collections.ts` (`jobs`, `runs` mappers), `brain/src/main.ts` (schedule each agent's cadence)

**Interfaces:**
- Consumes: `getAgent`, `runClaude`/`runCodex` stream parsing (Phase 2), router + `Caps`, `EventLog`.
- Produces:
  - `createJob({ agent, task, project? , needs?: 'claude'|'codex' }): Promise<Job>`; `cancelJob(id)`; `resumeJob(id)`.
  - Job lifecycle as events: `run` with `outcome` `run` → (`need` ↔ `run`)* → `done|fail|cancel`; each tool use from the CLI stream appends a step `[time, summary]` and files touched. `jobs` and `runs` records are folded from these events (`Job` and `AgentRun` wire shapes).
  - `launch(agent, task, token): ChildProcess` builds per tool:
    - claude: `sudo -n -u helios-agent claude -p <brief + task> --output-format stream-json --verbose --mcp-config <job>/mcp.json --permission-prompt-tool mcp__helios__approve --settings <job>/settings.json`, cwd = workspace; `settings.json` enables the bash sandbox with write access only to the workspace.
    - codex: `sudo -n -u helios-agent codex exec --json --sandbox workspace-write -C <workspace> -c mcp_servers.helios.command=... <task>`.
    - local-coder: `sudo -n -u helios-agent opencode run --model helios/local-coder <task>` with an OpenCode config pointing at the coder `llama-server` and the Helios MCP.
  - Target choice: `grp: 'always'` agents → local; a job with `needs` set waits while capped (`prog: 'Waiting on limit'`); otherwise router fallback.
  - On brain start: jobs with no terminal event → `fail` with `x: 'Interrupted when Helios restarted'` and a Resume action; any leftover `helios-agent` process from a previous brain is killed (`pkill -u helios-agent`).

- [ ] **Step 1:** Tests (fake CLIs that emit fixture streams): a job emits start, steps and `done`; cancel kills the child and records `cancel`; a capped `needs: 'claude'` job stays `Waiting on limit` until the cap clears, then runs; a restart with an open job records `Interrupted`; the spawned argv for claude contains `--permission-prompt-tool mcp__helios__approve` and runs under `sudo -n -u helios-agent`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 4: Helios MCP server for agents

**Files:**
- Create: `brain/src/mcp/server.ts` (stdio entry `brain/bin/helios-mcp.ts`), `brain/src/agent-api.ts`, `brain/test/mcp.test.ts`

**Interfaces:**
- Consumes: policy `execute`, realm, approvals (Task 5).
- Produces:
  - The MCP server reads `HELIOS_JOB_TOKEN` and `HELIOS_URL` from env and forwards each tool call to `POST /api/agent/<tool>` with `Authorization: Job <token>`.
  - Tools: `approve` (Claude's permission prompt: `{tool_name, input}` → `{behavior: 'allow'|'deny', message?}`), `vault_read(path)`, `vault_write(path, body)`, `propose_event(ev, why)`, `draft_email(to, subject, body)`, `send_email(draftId)`, `notify(title, detail)`, `ask_daniel(question)`.
  - Realm check in `agent-api.ts`: `vault_read` inside `realm.folders` → `read` action; outside → `ask` with the §7d reason. File paths outside the workspace in `approve` → `ask`. `send_email` → `send` (`ask`, or `deny` for Recruiter). Any `purchase`/`money.move` mapping → `deny`.
  - Job tokens: random 32 bytes per job, valid only while the job runs, scoped to that agent; they can never call `/api/approvals/*` or any session endpoint.

- [ ] **Step 1:** Tests: `vault_read('Pillars/Financial/Accounts/x.md')` as Scout → returns `{status:'needs-you', approvalId}` and creates a pending approval; as Ledger (in realm) → returns content and logs a `read`; an expired token → 401; `approve` for `Write` to `/etc/hosts` → pending approval; `send_email` as Recruiter → `deny` without creating an approval.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement on `@modelcontextprotocol/sdk` stdio server.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 5: Approvals ("Needs you")

> **Desktop-app approvals (added Oct 26, from the socket security review).** The desktop app talks to the brain over the owner-only socket and has no passkey session, so on the socket the step-up is owned by Electron's main process, never the renderer (which shows agent-written content, so an XSS there must not become self-approval): main fetches the approval details itself, shows them in a native dialog, and only after Daniel confirms there posts the decision with an `x-helios-*` marker header. The proxy already strips every `x-helios-*` header from renderer requests, so only main can set it. The brain rejects socket approval POSTs without that marker; `/api/auth/*` stays 404 on the socket. Every later action endpoint on the socket (send, install, hub apply) needs the same main-process dialog. (Touch ID was dropped on Nov 2: the native dialog alone is the desktop check.) Agents (`helios-mcp`, running as `helios-agent`) must use the TCP URL with job tokens, never the socket; add a test that `helios-agent` gets EACCES connecting to `brain.sock`. Also check in ops/test.sh that `tailscale serve` only ever targets port 4100, never the socket.

**Files:**
- Create: `brain/src/approvals.ts`, `brain/test/approvals.test.ts`
- Modify: `brain/src/server.ts`

**Interfaces:**
- Produces:
  - `request({ agent, action, detail, why, jobId }): Promise<Approval | 'denied' | 'expired'>`: appends `approval` event `{state:'pending'}` and a `notify` (tone `need`), marks the job `need`, waits (default 12 h, then `expired`).
  - `POST /api/approvals/:id` body `{ decision: 'approve'|'deny', remember?: boolean, note?: string }`: requires session + step-up (`requireStepUp`); `remember` writes the action into the agent's `limits` as `allow` unless protected; `note` is passed back to the agent as Daniel's instructions.
  - A decision for a job that is no longer running → `409 {"error":"That job already ended"}` and nothing runs.
  - `GET /api/approvals?state=pending`.

- [ ] **Step 1:** Tests: job-token or no-session POST → 401; session without step-up → 403; approve → the waiting call resolves and the action runs once; `remember: true` for `install` doesn't change limits (still `ask`); decision after cancel → 409; expiry after 12 h (fake clock) → job `need` becomes `fail` with "No answer in 12 hours".
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 6: Jobs page and composer commands

**Files:**
- Modify: `app/sections/command.js` (Jobs list/filters/inline Approve and Review from `jobs` + pending approvals; Approve calls `H.auth.stepUp()` then the approval API), `app/shell/30-panel.js` (the existing "run <skill/workflow> in <repo>" and "ask <agent> to …" phrasing → `POST /api/jobs`), `brain/src/server.ts` (`POST /api/jobs`, `POST /api/jobs/:id/cancel|resume`)
- Create: `app/tests/jobs-live.mjs`

- [ ] **Step 1:** Write the test: a job created from the panel appears in Jobs as Running with live progress; Approve on a waiting job prompts the passkey (stubbed) and the job resumes; Cancel moves it to finished as Cancelled.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 7: Notifications and Activity log on the event log

**Files:**
- Modify: `app/shell/25-notify.js` (`H.notify` reads the `notifications` collection; `markRead` → `POST /api/notifications/read`; toasts stay local, recorded as read), `app/sections/log.js` (entries from `runs`; "Open result" uses `go`; "Ask Helios why" opens a panel chat with the run's steps as context), `brain/src/server.ts`
- Create: `app/tests/notify-log-live.mjs`

**Interfaces:**
- Produces: `POST /api/notifications/read` `{ ids?: string[] }` (session) → one `notify.read` event.

- [ ] **Step 1:** Write the test: a `notify` event appears in Notifications and lights the bell; Mark all read clears it after reload; a finished fake job appears in the Activity log with its steps; the Overnight strip counts runs between 11 PM and 7 AM from real events.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 8: Phone access

**Files:**
- Create: `app/manifest.webmanifest`, `app/icons/` (180/192/512 px from the orb), `app/sw.js`
- Modify: `app/shell.html` (manifest link), `brain/src/server.ts` (serve them), `brain/src/auth.ts` (pair a phone passkey), `ops/install.sh` (`tailscale serve --bg --https=443 4100`), `ops/README.md`

**Interfaces:**
- Produces: on the Mac, Settings › "Add phone" (session + step-up) shows a one-time pairing URL as a QR code valid 10 minutes; opening it on the phone over the tailnet registers the phone's passkey for the `HELIOS_TS_HOST` RP ID. The home-screen app opens straight into Command center.

- [ ] **Step 1:** Extend `brain/test/auth.test.ts`: a pairing URL works once and not after 10 minutes; registering without a pairing code from a Tailscale request → 403.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. On the iPhone: open the tailnet URL, pair, Add to Home Screen, sign in with Face ID.
- [ ] **Step 5: Stage** the files.

### Task 9: Web push

**Files:**
- Create: `brain/src/push.ts`, `brain/test/push.test.ts`
- Modify: `app/sw.js` (push + notificationclick → open the link), `app/shell/25-notify.js` (ask permission after the phone is paired), `package.json` (`web-push`)

**Interfaces:**
- Produces: VAPID keys in Keychain `vapid`; subscriptions in `<dataDir>/push.json`; `POST /api/push/subscribe` (session). Every `notify` event with tone `need`, `done` (job finished) or `warn` is pushed with `{ title, body: detail, url: '#/<section>/<page>' }`; `info` is not pushed.

- [ ] **Step 1:** Tests with a fake push service: a `need` event sends to every subscription; `info` sends nothing; a 410 response removes that subscription and the others still receive.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. On the phone: approve a test request from the push notification.
- [ ] **Step 5: Stage** the files.

### Task 10: Tool hub: adapters and import

**Files:**
- Create: `brain/src/hub/adapters/{claude,codex,cursor,antigravity,opencode}.ts`, `brain/src/hub/master.ts`, `brain/test/hub-adapters.test.ts`, `brain/test/fixtures/hub/<tool>/...`, `tools/secret-exec/helios-secret-exec.sh`
- Modify: `package.json` (`smol-toml`)

**Interfaces:**
- Produces:
  - Master set in the vault: `Helios/Tools/mcp.json` (servers; secret values written as `"keychain:<name>"`), `Helios/Tools/skills/<name>/SKILL.md`, `Helios/Tools/AGENTS.md`.
  - `interface ToolAdapter { id; read(): Promise<ToolState>; write(state: ToolState, only: string[]): Promise<void> }`, `ToolState = { mcp: Record<string, McpServer>; skills: string[]; instructions: string | null; untranslatable: string[] }`. Each adapter's config paths are constants at the top of its file; Step 3 confirms each on the Studio before writing it (Claude Code `~/.claude.json` + `~/.claude/skills`, Codex `~/.codex/config.toml` + `~/.codex/AGENTS.md`, Cursor `~/.cursor/mcp.json`, Antigravity and OpenCode their current config files).
  - Secrets: synced servers run as `helios-secret-exec <names…> -- <command>`, which reads the Keychain at launch and sets env; tool configs never hold the value.
  - `importAll(): Promise<{ added: string[]; differ: string[]; onlyIn: Record<string,string[]> }>`: the §8 takeover. Adds items missing from the master; an item that exists in two tools with different content is listed as `differ`, nothing overwritten.

- [ ] **Step 1:** Tests on fixtures: each adapter round-trips its fixture unchanged when writing the same state; Codex TOML keeps comments and unrelated tables; import of the same server with different args in two tools → `differ`; a literal secret found in a tool config is moved to Keychain (fake) and replaced by `keychain:` in the master.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 11: Tool hub: sync, diff and the Plugins section

**Files:**
- Create: `brain/src/hub/sync.ts`, `brain/test/hub-sync.test.ts`
- Modify: `brain/src/collections.ts` (`tools` mapper), `app/sections/plugins.js`, `app/shell/13-policy.js` (install requests call the brain approval API instead of the local dialog)

**Interfaces:**
- Produces:
  - `plan(): { tool, item, change: 'add'|'update'|'remove', diff: string, createdByHub: boolean }[]`; removals and updates of items the hub didn't create are always listed for approval, never automatic.
  - `POST /api/hub/apply` `{ items }` → one approval request (`agent: 'sync'`, action `install`, detail = the diff); on approve, writes only those items and appends a `run` event per tool.
  - `tools` records with `st: ok|diff|miss|wait` per tool (the prototype's shape).
  - Sync agent's daily check (8:00 AM) runs `plan()` and notifies "N differences across the 5 coding tools" when non-empty.

- [ ] **Step 1:** Tests: an item missing in Cursor → `add`; an item Daniel added only in Codex and not in the master → listed under "only in Codex", not removed; apply without approval writes nothing; with approval writes exactly the listed items.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Plugins pages read `tools`; "Sync" opens the diff then the passkey approval.
- [ ] **Step 4:** Run → PASS; `bash app/check.sh` on `#/plugins/overview` → OK.
- [ ] **Step 5: Stage** the files.
