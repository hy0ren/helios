# Phase 2: Offline Core Implementation Plan

## As built (checked Nov 9, 2026)

**Status: built.** Rulings and limits are in [phase-2-decisions.md](../../phase-2-decisions.md); setup is in [phase-2-setup.md](../../phase-2-setup.md).

Changed from this plan:
- **Models chosen:** Huihui Qwen3.5-122B-A10B abliterated (Q4_K, 74.2 GB) and Unsloth Qwen3-Coder-Next (Q4_K_M, 48.5 GB), starting at a 32,768 context. Both were later replaced: Helios General became Qwen3.8-Flash-Next (Nov 19) and the coder was dropped (Dec 4), so Helios General is the only local model (spec §10, "Local models").
- A chat stays at the strictest sensitivity of everything in it, including earlier turns. Inline assist context is classified on the server.
- Chat adapters explicitly turn off tools and inherited MCP servers.
- An explicit Local general or Local coder choice is kept offline. Offline fallback applies only to Auto and cloud choices.
- Knowledge search returns `{results, offline, libraries}`; the unqueried registry stays an array.

**Not verified:** real model speed and memory, library downloads and an internet-off demonstration on the Studio.
**Deferred:** five small UI items (recovered polling alert, poll lag, search keyboard reset, duplicate note reader, unreachable subtitle wording).

This note is the status record; the step checkboxes below were never ticked. Full log, local and not in git: `.superpowers/sdd/2026-10-24-phase-2-offline-core/progress.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Helios answers in the panel with the internet off: local models, a model router that enforces data sensitivity, Claude/Codex through their CLIs when online, chats saved to the vault, offline knowledge and ⌘K search.

**Architecture:** The brain manages `llama-server` processes (one per loaded model) and talks to them over their OpenAI-compatible HTTP API. Cloud models run as headless `claude -p` / `codex exec` child processes. A router picks the target per request from sensitivity (§7b), connectivity, usage caps and the composer's choice. `kiwix-serve` hosts the ZIM libraries; papers and map places are SQLite FTS5 files. Chats are markdown notes.

**Tech Stack:** llama.cpp (`llama-server`, Homebrew), Hugging Face CLI (`hf`), Claude Code CLI, Codex CLI, kiwix-tools, osmium-tool, `fast-xml-parser`, `node:sqlite` FTS5.

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md` (§3 model access, §4 model routing and offline knowledge, §7b, §8 subscription caps). Shared decisions: `2026-10-24-phases-overview.md`. Builds on Phase 1.

## Global Constraints

All of the overview's Global constraints, plus:
- Claude and Codex only via `claude` and `codex` CLIs signed in with Daniel's subscriptions. No `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` is ever set for these processes; the spawn env removes both.
- Local-only data (Financial, Wellness, People, Romantic, and any note marked `sensitivity: local`) is processed only by local models (§7b).
- Email and calendar content reaches a cloud model only as a local model's task summary (§7b).
- When Claude or Codex hits a usage cap, fall back to local; a request that explicitly needs Claude or Codex waits and says "Waiting on limit" (§8).
- Model names shown in the UI keep the prototype's labels: Auto, Claude, Codex, Local general, Local coder.

## Review Focus

- A chat that @-mentions a Financial note while the composer is forced to Claude must run locally and say why, never send the note. (Task 3)
- The internet dropping in the middle of a Claude reply must end the reply with a clear error and a "Retry locally" action, and the chat note must still be valid markdown. (Task 5)
- Loading a model that doesn't fit in free memory must be refused before spawning, with the memory numbers in the message. (Task 1)
- `kiwix-serve` being down must leave search working on the other libraries, with that library marked offline. (Task 7)
- A Claude usage-limit error must flip later Auto requests to local until the reset time, labelled in the reply header. (Task 4)

---

### Task 1: Local model manager

**Files:**
- Create: `brain/src/models.ts`, `brain/test/models.test.ts`, `tools/models/download.sh`
- Modify: `brain/src/collections.ts` (no new collection; Local models data comes from `/api/models`), `brain/src/server.ts`

**Interfaces:**
- Consumes: `Vault`, `EventLog`.
- Produces:
  - Model registry note `Helios/System/Models.md`, frontmatter `models: [{ id, name, role: 'general'|'coder', repo, file, sizeGB, ctx, port, offlineDefaultFor: string[] }]`. Shipped with the two §10 picks; `name` is what the UI shows (for example "Helios General").
  - `class ModelManager { status(): ModelStatus[]; load(id: string): Promise<void>; unload(id: string): Promise<void>; url(role: 'general'|'coder'): string | null }`, `ModelStatus = { id, name, role, loaded: boolean, port, memGB, sizeGB }`.
  - `GET /api/models`, `POST /api/models/:id/load|unload` (session required), events `system` on load/unload.
  - `tools/models/download.sh <repo> <file>` → `hf download` into `~/Helios/Models`.

- [ ] **Step 1:** Tests (with a fake `llama-server` script on PATH that listens on the given port and answers `/health`): `load` spawns `llama-server -m <path> --port <port> -c <ctx> --jinja` and resolves when `/health` returns 200; `load` when `sizeGB * 1.1 > os.freemem()` rejects with `Not enough memory: needs X GB, Y GB free`; `unload` kills the process; a crashed process shows `loaded: false` and logs a `warn` event.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Processes are children of the brain; on brain start, load every model whose `offlineDefaultFor` is non-empty.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 2: Cloud CLI adapters

**Files:**
- Create: `brain/src/cli/claude.ts`, `brain/src/cli/codex.ts`, `brain/src/cli/stream.ts`, `brain/test/cli.test.ts`, `brain/test/fixtures/claude-stream.jsonl`, `brain/test/fixtures/codex-exec.jsonl`

**Interfaces:**
- Produces:
  - `type Delta = { kind: 'text'; text: string } | { kind: 'done'; sessionId?: string } | { kind: 'error'; message: string; cap?: { resetsAt?: string } }`
  - `runClaude(opts: { prompt: string; cwd: string; model?: 'opus'|'sonnet'|'haiku'; resume?: string; signal: AbortSignal }): AsyncIterable<Delta>` spawning `claude -p <prompt> --output-format stream-json --verbose [--model] [--resume]`.
  - `runCodex(opts: { prompt: string; cwd: string; signal: AbortSignal }): AsyncIterable<Delta>` spawning `codex exec --json --skip-git-repo-check -C <cwd> <prompt>`.
  - Both strip `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` from the child env.

Chat runs in an empty per-chat directory under `<dataDir>/chat-cwd/<chatId>` with no permission tool configured, so headless mode denies any tool needing permission. Agent jobs (phase 5) use these adapters with real workspaces.

- [ ] **Step 1:** Tests feed the fixture JSONL through a fake `claude`/`codex` script: text deltas come out in order; the final `result` line yields `done` with the session id; a usage-limit result yields `error` with `cap`; aborting the signal kills the child within 1 s; the child env has no API key variables even when the parent has them.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Record real fixture lines by running each CLI once by hand and saving its output (trim personal content).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 3: Router with sensitivity enforcement

**Files:**
- Create: `brain/src/router.ts`, `brain/test/router.test.ts`

**Interfaces:**
- Consumes: `ModelManager.url`, cap state (Task 4).
- Produces:
  - `type Target = 'claude'|'codex'|'local-general'|'local-coder'`
  - `route(r: { kind: 'chat'|'code'|'summarize'; choice: 'Auto'|'Claude'|'Codex'|'Local general'|'Local coder'; sensitivity: Sensitivity; internet: boolean; caps: Caps }): { target: Target; reason: string; summarizeFirst: boolean } | { wait: true; reason: string }`
  - `sensitivityOf(contextNotes: Note[], forceLocal: boolean): Sensitivity` = strictest of the notes' levels; `forceLocal` → `local`.

- [ ] **Step 1:** Tests (table-driven):
  - `local` + choice `Claude` → `local-general`, reason contains `stays on the Studio`.
  - `summary` + `Claude` + internet → `claude` with `summarizeFirst: true`.
  - `cloud` + `Auto` + kind `code` + internet → `codex`; kind `chat` → `claude`.
  - Any + `internet: false` → local (`local-coder` for `code`).
  - `Auto` + Claude capped → `local-general`, reason `Claude is at its limit`; explicit `Claude` + capped → `{wait:true, reason:'Waiting on limit'}`.
  - `summarize` → always `local-general`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement as a pure function.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** both files.

### Task 4: Usage caps

**Files:**
- Create: `brain/src/caps.ts`, `brain/test/caps.test.ts`

**Interfaces:**
- Produces: `class Caps { capped(t: 'claude'|'codex'): boolean; hit(t, resetsAt?: string): void; snapshot(): Record<'claude'|'codex', {capped: boolean; resetsAt: string | null}> }`, persisted to `<dataDir>/caps.json`. Without a reset time, a cap lasts 1 hour.

- [ ] **Step 1:** Tests: `hit` then `capped` → true; after `resetsAt` (fake clock) → false; survives a restart via the file.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** both files.

### Task 5: Chat service and Chats in the vault

**Files:**
- Create: `brain/src/chat.ts`, `brain/src/local-llm.ts`, `brain/test/chat.test.ts`
- Modify: `brain/src/collections.ts` (`chats` mapper), `brain/src/server.ts`

**Interfaces:**
- Consumes: router, adapters, `ModelManager`, `Vault`, `EventLog`, knowledge `ground()` (Task 8; until then a stub returning `[]`).
- Produces:
  - `streamLocal(url: string, messages: {role, content}[], signal): AsyncIterable<Delta>` (OpenAI `/v1/chat/completions` with `stream: true`).
  - `POST /api/chat` body `{ chatId?: string; text: string; choice; effort: 'Low'|'Medium'|'High'; context: string[] /* note paths */; forceLocal?: boolean }` → SSE: `meta {chatId, target, reason}`, `text {t}`, `done`, `error {message, retryLocal: boolean}`.
  - Chat note `Chats/<YYYY-MM-DD>-<slug>.md`: frontmatter `{type:'chat', title, sensitivity, sessions: {claude?: string}}`; body is `### Daniel · <time>` / `### Helios · <time> · <target>` blocks.
  - `chats` record: `{ id, title, sub: '<date> · <target>', messages: [{role, text, at}] }`.
  - Effort → Claude model: Low `haiku`, Medium `sonnet`, High `opus`; local: High adds "think step by step" and doubles max tokens.
  - Title: after the first reply, `local-general` summarizes the first message into ≤ 6 words.

- [ ] **Step 1:** Tests (fake adapters): a new chat creates one note with both messages; a second message appends and resumes the Claude session id; a mid-stream `error` leaves the note with the user message and a `> Reply interrupted` line and parseable frontmatter; `summarizeFirst` sends only the local summary to the cloud adapter (assert the cloud prompt doesn't contain the note body).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 6: Panel and Chats section on the brain

**Files:**
- Modify: `app/shell/30-panel.js` (send → `POST /api/chat`; render streamed text; reply header shows target and reason; "Retry locally" on error; "Force local" toggle in the composer; model and effort pickers send `choice`/`effort`), `app/sections/command.js` (chat views render `chat.messages` as escaped text when present), `app/shell/30-panel.js` `RECENT` → newest 5 from the `chats` collection, `app/shell/40-assist.js` (right-click "Ask" and the mini chat send `POST /api/chat` with the item's `data-ai` text as context and the sensitivity of the section it came from: Social, Romantic, Financial and Wellness items are `local`)
- Create: `app/tests/chat.mjs`

**Interfaces:**
- Consumes: Task 5 API; `H.data.list('chats')`.

- [ ] **Step 1:** Write `app/tests/chat.mjs` against a brain with fake adapters: typing in the panel and sending shows streamed text; the chat appears under the Chats rail section; the reply header reads `Local general · stays on the Studio` for a forced-local message; an injected error shows "Retry locally"; right-click "Ask" on a Financial item sends a request the fake brain sees with `forceLocal: true`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `bash app/check.sh` on `#/chats` → OK.
- [ ] **Step 5: Stage** the files.

### Task 7: Offline libraries

**Files:**
- Create: `tools/knowledge/fetch.sh`, `tools/knowledge/build-papers.mjs`, `tools/knowledge/build-places.sh`, `ops/com.helios.kiwix.plist`, `brain/src/knowledge.ts`, `brain/test/knowledge.test.ts`
- Modify: `brain/src/server.ts`, `brain/src/collections.ts` (`knowledge` mapper)

**Interfaces:**
- Produces:
  - Registry note `Helios/System/Knowledge.md`: `libraries: [{ id: 'wikipedia'|'stackoverflow'|'wikimed'|'gutenberg'|'devdocs'|'papers'|'osm', name, kind: 'zim'|'fts', file, sizeGB, updated }]`. ZIMs: `wikipedia_en_all_maxi`, `stackoverflow.com_en_all`, `mdwiki_en_all` (WikiMed), `gutenberg_en_all`, `devdocs_en_*`. Papers: arXiv metadata snapshot + PubMed baseline abstracts → `papers.db`. OSM: North America extract → named places → `places.db`.
  - `kiwix-serve --port 4110 --library <library.xml>` under launchd.
  - `search(q: string, opts?: { libs?: string[]; limit?: number }): Promise<{ lib, t, s, m, ref }[]>` (the `Knowledge` wire shape plus `ref`), merging kiwix (`/search?books.name=<book>&pattern=<q>&format=xml`) and FTS5 hits.
  - `GET /api/knowledge?q=`, `POST /api/knowledge/:id/update` (download new file beside the old; swap on finish, so "search keeps working on the old copy").

- [ ] **Step 1:** Tests: FTS search over a 3-row fixture `papers.db` ranks the title match first; kiwix returning 500 → results from FTS only plus `{offline: ['wikipedia', ...]}`; `update` swaps files only after the download completes (fake download).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. `fetch.sh` prints each library's size before downloading and asks to continue.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 8: Grounding answers in the libraries

**Files:**
- Create: `brain/src/ground.ts`, `brain/test/ground.test.ts`
- Modify: `brain/src/chat.ts`

**Interfaces:**
- Produces: `ground(q: string): Promise<{ passages: { lib, t, s, ref }[]; block: string }>`: top 3 results above the FTS/kiwix score threshold, formatted as a numbered `Sources` block prepended to the system prompt. The reply UI shows the sources as links (kiwix article URLs open through the brain at `/kiwix/...`).

- [ ] **Step 1:** Tests: a factual question returns ≤ 3 passages and a block naming each library; a greeting ("hi") returns none; results never include vault notes (only the libraries).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Proxy `/kiwix/*` to port 4110 behind the session guard.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 9: ⌘K search over the vault

**Files:**
- Modify: `brain/src/index-db.ts` (FTS5 table `notes_fts(path, title, body)` filled during `rebuild` and `upsert`), `brain/src/server.ts`, `app/shell/45-search.js`
- Create: `brain/test/search.test.ts`

**Interfaces:**
- Produces: `GET /api/search?q=` → `{ notes: {path, title, folder, snippet}[]; knowledge: Knowledge[] }`, max 8 each. The palette keeps its current page/command results and adds these two groups below them.

- [ ] **Step 1:** Tests: a word in a note body is found with a snippet; a `local` note is found (search is on the Studio) but its snippet is never sent to any model; an empty or 1-character query returns nothing.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; existing `app/tests/contracts-search-policy.mjs` with `?mock=1` → PASS.
- [ ] **Step 5: Stage** the files.

### Task 10: Command center pages on real data

**Files:**
- Modify: `app/sections/command.js` (Local models from `/api/models` with load/unload; Offline knowledge from the registry and `/api/knowledge`; Studio health from `/api/health`, chip temperature shown as "—" when null)
- Create: `app/tests/command-live.mjs`

- [ ] **Step 1:** Write the test: Local models lists the registry entries with Load/Unload that call the API; Offline knowledge search shows results grouped by library; Studio health shows real memory and disk numbers.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. Turn Wi-Fi off on the Studio and ask the panel a question → it answers from Local general, and the status chip says Offline.
- [ ] **Step 5: Stage** the files.
