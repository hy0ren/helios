# Phase 1: Foundation Implementation Plan

## As built (checked Nov 9, 2026)

**Status: built.** Running `ops/install.sh` and registering the first passkey are Daniel's steps.

Changed from this plan:
- **Desktop sign-in (Oct 26):** the Electron app reaches the brain through an owner-only Unix socket and a `helios://` scheme, because unsigned Electron can't use passkeys. Browsers and the phone keep passkeys over TCP.
- **Touch ID removed (Nov 2):** desktop approvals and Add phone use a native dialog owned by Electron's main process, marked `x-helios-approver: desktop`. Every "Touch ID" step below is out of date.
- **All API reads need a session,** not only POSTs. A second token in `X-Helios-Session` backs the cookie, because cookies aren't isolated by port.
- `Vault.resolve` is async. A note's effective sensitivity is the strictest of its own level and its folder's.
- An index rebuild drops anything not backed by the vault or log, so durable data must live there.
- Agents run as separate macOS users (see Phase 5), not as Daniel.
- UI tests sign in with a virtual WebAuthn authenticator. The brain has no test bypass.

This note is the status record; the step checkboxes below were never ticked. Full log, local and not in git: `.superpowers/sdd/2026-10-24-phase-1-foundation/progress.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A brain service on the Studio that owns the vault, the event log and the permission engine, serving the ported prototype UI to an Electron window, signed in with a passkey.

**Architecture:** `brain/` is a Node 24 TypeScript service on `127.0.0.1:4100` under launchd. It reads and writes markdown notes under `<vault>/Helios/`, appends every event to a daily JSONL log in the vault, and keeps a rebuildable SQLite index. It serves `app/dist/index.html` (the prototype, moved to `app/`) and a JSON API that matches the prototype's `Helios.data.load` contract. Electron is a thin window.

**Tech Stack:** Node ≥ 24 (`node:http`, `node:sqlite`, `node:test`), `yaml`, `@simplewebauthn/server` + `@simplewebauthn/browser`, Electron, launchd, restic.

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md` (§1 resilience, §4 architecture, §7d permissions). Shared decisions: `docs/superpowers/plans/2026-10-24-phases-overview.md`.

## Global Constraints

All of the overview's Global constraints, plus:
- Helios writes only under `<vault>/Helios/` (§8).
- The SQLite index must be deletable at any time with no data loss (§1).
- Protected permission ceilings, verbatim from `build/DATA-CONTRACTS.md`: installs always require approval; `purchase` and `money.move` are always `deny`; Recruiter never sends. Unknown agents and actions fail closed.
- No public listener: bind `127.0.0.1` only.

## Review Focus

- A note path containing `..`, an absolute path, or a symlink pointing outside `<vault>/Helios/` must be refused, never read or written. (Task 3)
- A request from any local process without a passkey session (an agent running `curl`) must get 401 on every write and approval endpoint. (Task 8)
- A request whose `Host` is not an allowed name (DNS rebinding) must get 421 before routing. (Task 7)
- A note Daniel edits in Obsidian into invalid YAML must be skipped and logged as a warning, not crash a list or the index rebuild. (Task 5)
- The brain stopping while the app is open must show "Studio unreachable" and recover on its own when the brain returns. (Task 9)

---

### Task 1: Repo scaffold and the UI moved to `app/`

**Files:**
- Create: `package.json`, `brain/tsconfig.json`, `brain/src/main.ts`, `brain/test/smoke.test.ts`
- Create: `app/` by copying `.superpowers/brainstorm/33920-1792503359/build/{shell,sections,style,tests,shell.html,assemble.py,check.sh,shot.sh,DESIGN.md,DATA-CONTRACTS.md,models.d.ts}`
- Modify: `.gitignore` (add `app/dist/`, `node_modules/`), `.claude/launch.json` (add a `helios-brain` config: `node brain/src/main.ts`, port 4100)

**Interfaces:**
- Produces: `npm test` → `node --test brain/test/`; `npm run build:app` → `python3 app/assemble.py --out app/dist/index.html`; `npm start` → `node brain/src/main.ts`.

The prototype directory stays as the frozen visual reference. `app/` is the living copy.

- [ ] **Step 1:** Write `brain/test/smoke.test.ts`: `test('node has type stripping and sqlite', async () => { const { DatabaseSync } = await import('node:sqlite'); assert.ok(new DatabaseSync(':memory:')); })`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL (no package.json).
- [ ] **Step 3:** Create `package.json` (`"type": "module"`, `"engines": {"node": ">=24"}`, the three scripts above) and copy the prototype into `app/`. `brain/src/main.ts` logs `helios brain` and exits.
- [ ] **Step 4:** Run `npm test` → PASS. Run `npm run build:app && bash app/check.sh app/dist/index.html '#/command/overview'` → `OK`.
- [ ] **Step 5: Stage:** `git add package.json brain app .gitignore .claude/launch.json`

### Task 2: Config

**Files:**
- Create: `brain/src/config.ts`, `brain/test/config.test.ts`

**Interfaces:**
- Produces: `loadConfig(env: NodeJS.ProcessEnv): Config` where `Config = { vault: string; root: string /* <vault>/Helios */; port: number; dataDir: string; owner: string; hosts: string[] }`.

- [ ] **Step 1:** Tests: defaults are `vault = ~/Helios/Vault`, `root = vault + '/Helios'`, `port = 4100`, `dataDir = ~/Library/Application Support/Helios`, `hosts = ['127.0.0.1:4100','localhost:4100']`; `HELIOS_VAULT`, `HELIOS_PORT`, `HELIOS_OWNER`, `HELIOS_TS_HOST` override (the last is appended to `hosts`); a non-numeric port throws `Invalid HELIOS_PORT`.
- [ ] **Step 2:** Run `node --test brain/test/config.test.ts` → FAIL.
- [ ] **Step 3:** Implement `loadConfig`. `owner` is Daniel's Tailscale login (used in Task 8).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** `brain/src/config.ts brain/test/config.test.ts`

### Task 3: Vault notes

**Files:**
- Create: `brain/src/vault.ts`, `brain/test/vault.test.ts`
- Modify: `package.json` (add `yaml`)

**Interfaces:**
- Produces:
  - `type Sensitivity = 'local' | 'summary' | 'cloud'`
  - `interface Note { path: string /* relative to root */; fm: Frontmatter; body: string }`
  - `interface Frontmatter { id: string; type: string; created: string; updated: string; source: { kind: 'vault'|'service'|'user'; ref: string }; sensitivity: Sensitivity; [k: string]: unknown }`
  - `class Vault { constructor(root: string); resolve(rel: string): string; read(rel: string): Promise<Note>; write(rel: string, fm: Omit<Frontmatter,'created'|'updated'> & Partial<Frontmatter>, body: string): Promise<Note>; list(folder: string): Promise<Note[]>; ensureLayout(): Promise<void> }`
  - `FOLDERS` constant: `Chats, Briefings/Daily, Briefings/Weekly, Briefings/Yearly, Calendar, People, Pillars/Professional, Pillars/Financial, Pillars/Wellness, Projects, Agents, Knowledge, System/Log` with default sensitivity `Pillars/Financial`, `Pillars/Wellness`, `People` = `local`; `Calendar` = `summary`; everything else `cloud` (§7b).
  - `sensitivityFor(rel: string): Sensitivity`: the note's own `sensitivity`, else the nearest folder override in `Helios/System/Sensitivity.md` (`folders: { '<folder>': level }`, edited by Daniel, §7b "Daniel can change the level per folder"), else the `FOLDERS` default.

- [ ] **Step 1:** Tests:
  - `write` then `read` round-trips frontmatter and body; `created` is kept on rewrite, `updated` changes.
  - `resolve('../x.md')`, `resolve('/etc/passwd')` and a symlink inside root pointing at `/tmp` all throw `Outside Helios folder`.
  - A note missing `id`/`type`/`sensitivity` throws `Invalid frontmatter: <field>` on `write`.
  - `ensureLayout()` creates every `FOLDERS` entry and is idempotent.
  - Two concurrent `write`s to one path leave a file equal to one of the two inputs, byte for byte.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Writes go to `<file>.tmp-<pid>-<n>` then `rename` (atomic). `resolve` uses `realpath` on the parent and checks the prefix. Markdown format: `---\n<yaml>\n---\n<body>`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** `brain/src/vault.ts brain/test/vault.test.ts package.json package-lock.json`

### Task 4: Event log

**Files:**
- Create: `brain/src/log.ts`, `brain/test/log.test.ts`

**Interfaces:**
- Consumes: `Vault` (Task 3).
- Produces:
  - `interface HeliosEvent { id: string; at: string; type: 'run'|'action'|'approval'|'notify'|'notify.read'|'system'|'warn'; agent?: string; action?: Action; tool?: string; outcome?: 'run'|'done'|'fail'|'need'|'cancel'|'pause'; title: string; detail?: string; steps?: [string,string][]; touched?: string[]; link?: [string,string]; tone?: 'need'|'done'|'warn'|'info' }`
  - `class EventLog { constructor(vault: Vault); append(e: Omit<HeliosEvent,'id'|'at'>): Promise<HeliosEvent>; day(date: string): Promise<HeliosEvent[]>; on(fn: (e: HeliosEvent) => void): void }`
  - `Action` type copied from `app/models.d.ts`.

- [ ] **Step 1:** Tests: `append` writes one line to `System/Log/<YYYY-MM-DD>.jsonl` (local date) and returns it with a UUID `id`; 100 parallel `append`s produce 100 parseable lines; `day()` skips a corrupt line and still returns the rest; `on` listeners get every appended event.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement with one promise chain so appends are serialized; `appendFile` per event.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** `brain/src/log.ts brain/test/log.test.ts`

### Task 5: Index and collections

**Files:**
- Create: `brain/src/index-db.ts`, `brain/src/collections.ts`, `brain/test/collections.test.ts`

**Interfaces:**
- Consumes: `Vault`, `EventLog`.
- Produces:
  - `COLLECTIONS`: the 19 names from the overview, each mapped to `{ folder: string | null; toRecord(n: Note): object }`. In this phase every mapping is the generic one: `{...fm, id: fm.id, createdAt: fm.created, updatedAt: fm.updated, provenance: {kind: fm.source.kind, ref: n.path}}`. `notifications` and `runs` have `folder: null` and are derived from the event log (`type === 'notify'` / `type === 'run'`), with `notify.read` events applied as `read: true`.
  - `class Index { constructor(file: string); rebuild(vault: Vault, log: EventLog, days?: number): Promise<{records: number; skipped: string[]}>; list(type: string): object[]; upsert(type: string, rec: object): void }`
  - Later phases replace a collection's `toRecord` with a typed mapper; nothing else changes.

- [ ] **Step 1:** Tests: `rebuild` over a temp vault with two `People` notes returns 2 people; a note with broken YAML is listed in `skipped` and a `warn` event is appended; deleting the `.db` file and rebuilding gives the same `list` output; `list('notifications')` reflects a `notify.read` event; `list('unknown')` throws `Unknown collection`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement on `node:sqlite` with one table `records(type, id, json, updated, PRIMARY KEY(type,id))`. `rebuild` reads the last 30 days of log by default.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the three files.

### Task 6: Permission engine (server side)

**Files:**
- Create: `brain/src/policy.ts`, `brain/test/policy.test.ts`

**Interfaces:**
- Consumes: `EventLog`.
- Produces:
  - `decision(agent: AgentPolicy | undefined, action: Action): 'allow'|'ask'|'deny'` where `AgentPolicy = { id: string; builtin: boolean; limits: Partial<Record<Action,'allow'|'ask'|'deny'>> }`
  - `setAgentLookup(fn: (id: string) => AgentPolicy | undefined): void`: Phase 1's default knows the 13 built-in ids (`scout, ledger, sketch, builder, lister, recruiter, tailor, reader, scribe, herald, librarian, sync, triage`) with empty limits; Phase 5 replaces it with the agent notes.
  - `execute(agentId: string, action, opts: { approval?: Approval; detail: string }, run: () => Promise<T>): Promise<{ok: true; value: T} | {ok: false; decision: string; reason: string}>`
  - `Approval = { id: string; agent: string; action: Action; detail: string; at: string; by: 'passkey' }`; an approval is valid only for the same agent, action and detail, within 10 minutes, once.

The rules are the prototype's `app/shell/13-policy.js`, now authoritative here.

- [ ] **Step 1:** Tests:
  - `decision(undefined, 'read') === 'deny'`; unknown action → `deny`.
  - `purchase` and `money.move` → `deny` for every agent, even with `limits` set to `allow` and with a valid approval.
  - `install` is `ask` even with `limits.install = 'allow'`.
  - `recruiter` + `send` → `deny`.
  - Built-in agent: `read`, `draft`, `local.write` → `allow`; everything else `ask`. Custom agent (`builtin: false`): everything `ask` unless limited.
  - `execute` with `ask` and no approval → `{ok:false}` and `run` never called; with a matching approval → runs once; reusing that approval → refused; approval for a different `detail` → refused.
  - Every `execute` appends an `action` event with agent, action, decision and result.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Keep used approval ids in memory and in the log (`approval` events), so a restart can't replay one.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** both files.

### Task 7: HTTP server, API and live stream

**Files:**
- Create: `brain/src/server.ts`, `brain/src/health.ts`, `brain/test/server.test.ts`
- Modify: `brain/src/main.ts` (wire config → vault → log → index → server)

**Interfaces:**
- Consumes: Tasks 2–6.
- Produces:
  - `startServer(deps): Promise<{ url: string; close(): Promise<void> }>`
  - `GET /` and static files → `app/dist/`.
  - `GET /api/:collection` → `Index.list` as JSON.
  - `GET /api/stream` → SSE; on each log event or upsert sends `event: data\ndata: {"type":"<collection>"}`; heartbeat comment every 15 s.
  - `GET /api/health` → `{ studio: {memUsed, memTotal, diskUsed, diskTotal, uptime, chipTempC: null}, internet: boolean, brainStartedAt, version }`. `internet` is a HEAD to `https://www.apple.com/library/test/success.html` cached for 30 s.

- [ ] **Step 1:** Tests (start on port 0 with a temp vault):
  - `GET /api/people` → `200 []` on an empty vault, then `[ {...} ]` after a note is written and `upsert` runs.
  - `Host: evil.example` → `421` on every path.
  - `GET /api/nope` → `404 {"error":"Unknown collection"}`.
  - The SSE stream receives `{"type":"notifications"}` within 1 s of a `notify` event.
  - `GET /` returns the built `index.html` with `Content-Security-Policy: default-src 'self'; ...` that still allows the Google Fonts the UI uses.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Disk numbers from `fs.statfs('/')`; memory from `os`.
- [ ] **Step 4:** Run → PASS. Run `npm start`, open `http://127.0.0.1:4100` → the prototype loads.
- [ ] **Step 5: Stage** the four files.

### Task 8: Passkey sign-in, sessions and step-up

**Files:**
- Create: `brain/src/auth.ts`, `brain/test/auth.test.ts`, `app/shell/08-signin.js`, `app/shell/08-signin.css`
- Modify: `brain/src/server.ts` (guard), `package.json` (`@simplewebauthn/server`; the browser bundle is vendored into `app/shell/07-webauthn.js`)

**Interfaces:**
- Produces:
  - `POST /api/auth/register/options|verify`: only when no passkey exists yet, and only from a request with no `Tailscale-User-Login` header (the Mac itself). Adding a second passkey (the phone) needs a signed-in session plus a fresh assertion.
  - `POST /api/auth/login/options|verify` → sets `helios_session` (HttpOnly, SameSite=Strict, Secure on HTTPS, 30-day sliding expiry).
  - `POST /api/auth/stepup/options|verify` → returns `{ stepUpToken }` valid 60 s, once.
  - `requireSession(req): Session` (401 otherwise) and `requireStepUp(req): void` (403 otherwise).
  - Requests arriving through `tailscale serve` carry `Tailscale-User-Login`; if it isn't `config.owner`, 403.
  - RP IDs: `localhost` for Electron and the `HELIOS_TS_HOST` name for the phone; passkeys are stored per RP ID in `<dataDir>/passkeys.json`.
  - Front end: `H.auth = { signIn(): Promise<void>, stepUp(): Promise<string> }`; a sign-in screen in the flight-deck style shown before the shell renders.

- [ ] **Step 1:** Tests (WebAuthn responses produced with a software authenticator helper in the test):
  - Every `POST` under `/api/` except the auth endpoints → 401 without a session.
  - Registration from a request carrying `Tailscale-User-Login` with no session → 403.
  - `Tailscale-User-Login: someone@else` → 403 everywhere.
  - A step-up token works once, and not after 60 s (fake clock).
  - A session cookie copied without the passkey still can't produce a step-up token.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. Manually: register with Touch ID in Electron (Task 10), sign out, sign in.
- [ ] **Step 5: Stage** the files.

### Task 9: UI on real data

**Files:**
- Create: `app/shell/11-source.js`, `app/tests/live-source.mjs`
- Modify: `app/shell/12-conn.js` (driven by the brain), `app/sections/command.js` (Studio health reads `/api/health`; the static "Tailscale connected / All systems nominal" rows read `H.conn`)

**Interfaces:**
- Consumes: `/api/:collection`, `/api/stream`, `/api/health`; the existing `H.data.load(type, source)` and `H.conn.set(state)`.
- Produces:
  - Mock mode: `?mock=1` keeps the fixtures (design work and the existing Playwright tests run in it).
  - Live mode (default): on start, `H.data.load(type, brainSource)` for all 19 collections; on SSE `data` events, reload that collection.
  - `H.conn`: SSE open + health ok → `nominal`; `internet:false` → `offline`; SSE closed or health failing for 10 s → `unreachable`; on reconnect, reload every collection.

- [ ] **Step 1:** Write `app/tests/live-source.mjs` (Playwright, as `app/tests/contracts-search-policy.mjs` does) against a brain on a temp vault: every section renders its empty state with no `#helios-errors` text; writing a People note makes it appear without reload; killing the brain shows the unreachable banner within 15 s; restarting clears it.
- [ ] **Step 2:** Run `node app/tests/live-source.mjs` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. Run the three existing tests with `?mock=1` → PASS.
- [ ] **Step 5: Stage** the files.

### Task 10: Electron window

**Files:**
- Create: `desktop/main.ts`, `desktop/package.json`

**Interfaces:**
- Consumes: the brain at `http://127.0.0.1:4100`.
- Produces: `npm run desktop` opens one window (1440×900, dark background `#0A0E13`, hidden title bar matching the prototype's traffic lights) on that URL. `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no preload. Navigation away from the brain origin opens in the default browser instead. Single instance.

- [ ] **Step 1:** Write `desktop/test.mjs`: launches Electron via Playwright's `_electron`, asserts the window URL is the brain origin and that `window.require` is undefined.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. If the brain isn't up, show a local "Starting Helios…" page and retry every 2 s.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** `desktop/`

### Task 11: Always on, backed up

**Files:**
- Create: `ops/com.helios.brain.plist`, `ops/com.helios.backup.plist`, `ops/install.sh`, `ops/backup.sh`, `ops/README.md`

**Interfaces:**
- Produces:
  - Brain under launchd with `KeepAlive` and `RunAtLoad`, logs in `~/Library/Logs/Helios/`.
  - Nightly 3:00 AM `restic backup <vault>` to the repository in Keychain item `helios restic-repo`, password in `helios restic-password` (§4: encrypted, key only Daniel holds). Time Machine is set up by Daniel, documented in the README.
  - `ops/install.sh` copies plists to `~/Library/LaunchAgents`, `launchctl bootstrap`s them, and runs `tailscale serve --bg 4100` when `tailscale` exists.

- [ ] **Step 1:** Write `ops/test.sh`: `plutil -lint` both plists; `bash -n` both scripts; `backup.sh --dry-run` prints the restic command and exits 0 without a repo.
- [ ] **Step 2:** Run `bash ops/test.sh` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. On the Studio: `bash ops/install.sh`, reboot, confirm `curl -s 127.0.0.1:4100/api/health` answers.
- [ ] **Step 5: Stage** `ops/`
