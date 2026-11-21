# Effort controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each chat box and project window offers only the effort levels the selected model has, plus Ultra, Fast and Thinking toggles where the model supports them, and the brain sends each model only what it can take.

**Architecture:** A new `brain/src/capabilities.ts` asks Claude Code (one `initialize` control request) and reads Codex's models cache, caches the answer for 24 hours, and clamps a wanted level to what a model has. Chat, the harness and the agents dialog all read from it; `GET /api/models/capabilities` serves it to the app, whose one effort menu grows switch rows.

**Tech Stack:** Node 24 TypeScript (type stripping), `node:test`, vanilla JS app, Playwright browser suites.

**Spec:** `docs/superpowers/specs/2026-11-21-effort-controls-design.md`

## Global Constraints

- Node commands are prefixed `PATH=/opt/homebrew/opt/node@24/bin:$PATH`; erasable TypeScript only, `.ts` imports.
- Never call the Anthropic or OpenAI HTTP APIs. Claude and Codex only through their CLIs. The probe is `claude -p` with `--input-format stream-json`; it must make no model call.
- Levels, in order: `low`, `medium`, `high`, `xhigh`, `max`. App labels: Low, Medium, High, Extra high, Max (existing `EFFORT` map in `chat.ts`).
- Claude never gets Ultra. Claude Fast note: "Uses extra usage credits". Codex Fast note: the `priority` tier's own `description`.
- Free levels: low, medium, high, no toggles. Local: no levels, Thinking toggle, on by default.
- Auto shows Low through Max and no toggles; the brain clamps after routing.
- Cache lifetime 24 hours; probe timeout 10 s; on failure Claude falls back to low–max with no Fast, Codex to low/medium/high with no toggles.
- Git: stage only (`git add`), never commit. Where a step below says "Stage", that is the whole step.

## Review Focus

1. **Saved level above what the model has** (Max saved, Free picked): the box shows High and sends `high`; switching back shows Max. Pinned in Task 3 (brain) and Task 6 (app).
2. **A model with no effort at all** (Claude Haiku 4.5, `supportedEffortLevels: null`): no `--effort` flag, no level rows, the chip shows the model without a level. Pinned in Tasks 1 and 3.
3. **Probe failure** (claude missing, not signed in, hangs): capabilities still answer with the fallback within 10 s and chat still works. Pinned in Task 1.
4. **Stale app sends a toggle the model lacks** (`fast: true` to Sonnet, `ultra: true` to Claude): the brain drops it. Pinned in Task 3.
5. **Codex with no saved model**: uses the `model =` line of `~/.codex/config.toml`; a missing file means the fallback. Pinned in Task 1.

---

### Task 1: Capabilities module

**Files:**
- Create: `brain/src/capabilities.ts`
- Test: `brain/test/capabilities.test.ts`, fixture `brain/test/fixtures/claude-init.json` (a trimmed copy of a real `initialize` answer: `opus` with Fast, `sonnet` without, `claude-haiku-4-5-20251001` with null levels, `claude-opus-4-6` with low/medium/high/max)

**Interfaces:**
- Produces:
  ```ts
  export type Level = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  export const LEVELS: readonly Level[];
  export interface ModelCaps { levels: Level[]; fast: string | null; ultra: boolean }   // fast: the note to show, null when absent
  export interface Capabilities {
    claude: Record<string, ModelCaps>;            // keyed by the init answer's `value` (aliases and ids)
    codex: Record<string, ModelCaps>;             // keyed by slug
    codexDefault: string;                         // config.toml `model`, '' when unknown
  }
  export const CLAUDE_FALLBACK: ModelCaps;        // LEVELS, fast null, ultra false
  export const CODEX_FALLBACK: ModelCaps;         // low/medium/high, null, false
  export const FREE_CAPS: ModelCaps;              // low/medium/high, null, false
  export function parseClaudeInit(answer: unknown): Record<string, ModelCaps>;
  export function parseCodexCache(json: unknown): Record<string, ModelCaps>;
  export function clamp(levels: readonly Level[], wanted: Level): Level | undefined;
  export function createCapabilities(o?: { probe?: () => Promise<unknown>; home?: string; now?: () => number }): {
    all(): Promise<Capabilities>;
    claude(model: string): Promise<ModelCaps>;   // unknown model → CLAUDE_FALLBACK
    codex(model: string): Promise<ModelCaps>;    // '' → codexDefault; unknown → CODEX_FALLBACK
  };
  ```

- [ ] **Step 1: Write the failing tests** in `brain/test/capabilities.test.ts`:
  - `parseClaudeInit reads levels and fast per model`: from the fixture, `opus` → `{ levels: LEVELS, fast: 'Uses extra usage credits', ultra: false }`; `sonnet` → fast `null`; `claude-haiku-4-5-20251001` → levels `[]`; `claude-opus-4-6` → `['low','medium','high','max']`.
  - `parseCodexCache splits ultra out and reads the priority tier`: a sample with `{ slug: 'gpt-6.1-terra', visibility: 'list', supported_reasoning_levels: [low..max, ultra].map(effort => ({ effort })), service_tiers: [{ id: 'priority', name: 'Fast', description: '1.5x speed' }] }` → `{ levels: LEVELS, ultra: true, fast: '1.5x speed' }`; a `gpt-6-luna` without `ultra` and without tiers → `ultra: false, fast: null`; a `visibility: 'hide'` model is absent; unknown level names (`none`, `minimal`) are dropped.
  - `clamp takes the nearest level at or below`: `clamp(['low','medium','high'], 'max') === 'high'`; `clamp(LEVELS, 'xhigh') === 'xhigh'`; `clamp(['low','medium','high','max'], 'xhigh') === 'high'`; `clamp([], 'low') === undefined`.
  - `codex default comes from config.toml`: temp home with `.codex/config.toml` holding `model = "gpt-6.1-terra"` and a cache → `codex('')` returns the terra caps; with no config file → `CODEX_FALLBACK`.
  - `a failing probe falls back`: `probe` rejects → `claude('opus')` deep-equals `CLAUDE_FALLBACK`.
  - `answers are cached for 24 hours`: count probe calls; two calls at `t` and `t + 23h` probe once; at `t + 25h` twice. A failed probe is not cached (the next call probes again).
- [ ] **Step 2: Run** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/capabilities.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `brain/src/capabilities.ts`.** The real probe (the default for `o.probe`) spawns `claude` with `['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--setting-sources', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', '', '--disallowedTools', '*']`, writes `{"type":"control_request","request_id":"caps","request":{"subtype":"initialize"}}\n`, resolves with `response.response` of the first line whose `type` is `control_response`, then kills the child; rejects after 10 s or on exit without an answer. Codex reads `<home>/.codex/models_cache.json` and the `^model\s*=\s*"([^"]+)"` line of `<home>/.codex/config.toml`. Cache the whole `Capabilities` with its time; keep the Codex read inside the same cache.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Live check, no model call:** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node -e "import('./brain/src/capabilities.ts').then(async m => console.log(JSON.stringify(await m.createCapabilities().all()).slice(0, 400)))"`. Expected: `opus` with a Fast note and `gpt-6.1-terra` with `ultra: true`.
- [ ] **Step 6: Stage** both files and the fixture.

### Task 2: Runners take Fast, Ultra, Thinking and Free's level

**Files:**
- Modify: `brain/src/cli/claude.ts:4,53`, `brain/src/cli/codex.ts:4,37`, `brain/src/local-llm.ts:4-6`, `brain/src/harness/backends/local.ts:13-16`, `brain/src/harness/backends/cloud.ts:10`
- Test: `brain/test/cli.test.ts`, `brain/test/free.test.ts`

**Interfaces:**
- Consumes: `Level` from Task 1.
- Produces:
  - `runClaude(opts)`: `ClaudeOptions` gains `fast?: boolean`, `effort?: Level`.
  - `runCodex(opts: RunOptions & { model?: string; effort?: Level; ultra?: boolean; fast?: boolean })`.
  - `streamLocal(url, messages, signal, options: { maxTokens?; auth?; extra?: Extra })` and `completion(url, messages, tools, signal, auth?, extra?: Extra)`, with `export type Extra = { reasoning_effort?: 'low' | 'medium' | 'high'; chat_template_kwargs?: { enable_thinking: boolean } }` exported from `local-llm.ts`; `extra` is spread into the request body.
  - `Provider` opts gain `fast?: boolean; ultra?: boolean` and `effort?: Level`.

- [ ] **Step 1: Write the failing tests.** In `cli.test.ts`, using its existing argv capture: `runClaude({ ..., effort: 'max', fast: true })` argv contains `--effort=max` and the pair `--settings`, `{"fastMode":true}`; without `fast`, no `--settings`. `runCodex({ ..., effort: 'xhigh' })` has `-c model_reasoning_effort="xhigh"`; with `ultra: true` it has `model_reasoning_effort="ultra"` instead; with `fast: true` it adds `-c service_tier="priority"`. In `free.test.ts`, extend the two keyed-request tests: passing `extra: { reasoning_effort: 'low' }` puts `reasoning_effort: 'low'` in the parsed body; without `extra` the body has no such key.
- [ ] **Step 2: Run** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/cli.test.ts brain/test/free.test.ts`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement** the flags as listed. `--settings` is an explicit flag and is not affected by `--setting-sources ''`.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Stage.**

### Task 3: Chat clamps and sends per target

**Files:**
- Modify: `brain/src/chat.ts` (`ChatRequest`, `validateChatRequest`, `Dependencies`, the output branch at lines 117–132)
- Test: `brain/test/chat.test.ts`

**Interfaces:**
- Consumes: `createCapabilities`, `clamp`, `FREE_CAPS`, `LEVELS` (Task 1); runner options and `Extra` (Task 2).
- Produces: `ChatRequest` gains `fast?: boolean; ultra?: boolean; thinking?: boolean`. `Dependencies` gains `capabilities?: Pick<ReturnType<typeof createCapabilities>, 'claude' | 'codex'>`; absent means `CLAUDE_FALLBACK` / `CODEX_FALLBACK`.

- [ ] **Step 1: Write the failing tests** in `chat.test.ts`, using a fake `capabilities` (`claude: m => m === 'opus' ? {levels: LEVELS, fast: 'x', ultra: false} : m === 'haiku-old' ? {levels: [], fast: null, ultra: false} : {levels: LEVELS, fast: null, ultra: false}`, `codex: () => ({ levels: ['low','medium','high'], fast: 'f', ultra: true })`) and the existing fake runners recording their options:
  - `Codex gets the clamped level, Ultra and Fast`: effort `Max`, `ultra: true`, `fast: true` → codex opts `{ effort: 'high', ultra: true, fast: true }`.
  - `Claude without Fast drops it`: choice saved `sonnet`, `fast: true` → claude opts have no `fast`; with `opus` → `fast: true`. `ultra: true` never reaches Claude.
  - `Claude with no levels gets no effort`: saved model `haiku-old` → claude opts have no `effort`.
  - `Free gets reasoning_effort clamped to high`: effort `Max` on Free → the `local` fake receives `extra.reasoning_effort === 'high'`.
  - `Local gets Thinking`: `thinking: false` on Local general → `extra.chat_template_kwargs` deep-equals `{ enable_thinking: false }`; `thinking` omitted → `{ enable_thinking: true }`.
  - `toggles must be booleans`: `validateChatRequest({ ..., fast: 'yes' })` throws `Invalid chat request`.
- [ ] **Step 2: Run** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/chat.test.ts`. Expected: new cases FAIL.
- [ ] **Step 3: Implement.** After routing, look up caps for the picked target and model (`choices.claude`; `choices.codex`, `''` meaning Codex's default), compute `level = clamp(caps.levels, EFFORT[req.effort])`, pass `effort` only when defined, `fast` only when `caps.fast`, `ultra` only for Codex when `caps.ultra`. Free: `extra: { reasoning_effort: clamp(FREE_CAPS.levels, ...) }`. Local: `extra: { chat_template_kwargs: { enable_thinking: req.thinking !== false } }`. Keep `deep()` and the token budget as they are.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Stage.**

### Task 4: Route, agents dialog and wiring

**Files:**
- Modify: `brain/src/server.ts` (Deps, a route beside `/api/agent-models` at line 509), `brain/src/agents.ts:26-43` (`modelOptions`), `brain/src/main.ts` (create once, pass to server, chat and backend factory)
- Test: `brain/test/model-prefs.test.ts`, `brain/test/agents.test.ts`

**Interfaces:**
- Consumes: `createCapabilities` (Task 1).
- Produces: `Deps.capabilities?` (same shape as `createCapabilities()`'s return). `GET /api/models/capabilities` → `{ claude: { model, levels, fast }, codex: { model, levels, ultra, fast }, free: { levels: ['low','medium','high'] }, local: { levels: [], thinking: true } }`, where `model` is the saved choice (Codex: the resolved default when the choice is `''`). `modelOptions(home?, caps?)` builds Claude's list from `caps.all().claude` (falling back to today's `CLAUDE_MODELS` table when it's empty) and Codex's from `caps.all().codex`, each entry's `efforts` adding `'ultra'` for Codex models that have it, so the agents dialog keeps its shape.

- [ ] **Step 1: Write the failing tests.** In `model-prefs.test.ts`: the route needs a session (401 without); with a fake `capabilities` and saved choices `{ claude: 'opus', codex: '' }` it returns the shape above with `codex.model` equal to the fake's default; without `capabilities` in deps it returns the fallbacks. In `agents.test.ts`: `modelOptions` with a fake caps lists the fake Claude models and keeps `ultra` in a Codex model's `efforts`.
- [ ] **Step 2: Run** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/model-prefs.test.ts brain/test/agents.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, and in `main.ts` create `const capabilities = createCapabilities()` once and pass it to `startServer`, `createChatService` and the harness backend factory (used in Task 5).
- [ ] **Step 4: Run the tests, then** `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test`. Expected: PASS, 0 fail.
- [ ] **Step 5: Stage.**

### Task 5: Project windows take the full set

**Files:**
- Modify: `brain/src/harness/session.ts:22-41,304-321,710-712` (`Effort`, `HarnessConfig`, `validate`, `update`), `brain/src/harness/backends/index.ts:69-117`
- Test: `brain/test/harness-session.test.ts`, `brain/test/harness-backends.test.ts`

**Interfaces:**
- Consumes: `Level`, `clamp`, `FREE_CAPS` (Task 1); `Provider` opts and `completion(..., extra)` (Task 2); `capabilities` passed into the backend factory options as `o.capabilities` (Task 4).
- Produces: `export type Effort = Level`; `HarnessConfig` gains `fast?: boolean; ultra?: boolean; thinking?: boolean`, allowed in create and in `update` (the "safe mid-turn" set grows to `backend`, `effort`, `team`, `fast`, `ultra`, `thinking`); saved in the harness note like `effort`.

- [ ] **Step 1: Write the failing tests.** `harness-session.test.ts`: create with `effort: 'max', fast: true` is accepted and survives a reload of the note; `effort: 'ultra'` and `fast: 'yes'` are refused; `update(id, { ultra: true })` applies mid-turn. `harness-backends.test.ts`: a Codex turn with config `{ effort: 'max', ultra: true, fast: true }` and caps `{ levels: ['low','medium','high'], ultra: true, fast: 'f' }` calls the provider with `effort: 'high', ultra: true, fast: true`; a local turn with `thinking: false` sends `chat_template_kwargs: { enable_thinking: false }`; a Free turn with `effort: 'max'` sends `reasoning_effort: 'high'`.
- [ ] **Step 2: Run** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/harness-session.test.ts brain/test/harness-backends.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, with the same clamp-and-drop rules as Task 3.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Stage.**

### Task 6: The effort menu in chat boxes

**Files:**
- Modify: `app/shell/30-panel.js` (`popMenu` at 846, `H.prefs` at 420, `H.modelChip` / `H.paintModelChip` at 424–430, `H.modelMenu` / `H.effortMenu` at 999–1017, `request` at 276), and the `H.effortMenu` callers in `app/sections/chats-workspace-chat.js:105`, `app/sections/command.js:950`
- Test: `app/tests/chat.mjs`, `app/tests/settings-live.mjs`

**Interfaces:**
- Consumes: `GET /api/models/capabilities` (Task 4).
- Produces:
  - `popMenu` items may carry `toggle: true` (with `checked`): rendered as `role="menuitemcheckbox"`, `aria-checked`, a switch look from `app/DESIGN.md`; picking one doesn't close the menu.
  - `H.caps()`: returns the last capabilities (fetched on start and on `prefs` model changes; when `!H.live`, a built-in sample: Claude low–max with Fast, Codex low–max with Ultra and Fast "1.5x speed", Free low–high, local Thinking).
  - `H.effortView(model, effort)` → `{ levels: string[] /* app labels */, shown: string /* clamped label or '' */, toggles: [{ key: 'fast'|'ultra'|'thinking', label, note, on }] }`. Model `Auto` → all five labels, no toggles; `Local general` / `Local coder` → no levels, Thinking.
  - `H.prefs.flag(key)` / `H.prefs.set(key, '1' | '')` for `fast`, `ultra`, `thinking` (thinking defaults on).
  - `H.effortMenu(anchor, model, current, set)` (model added as the second argument; every caller updated).
  - The chip's level text is `shown` plus " · Fast", " · Ultra" or "Thinking off" for toggles that are on and offered; `request` adds `{ fast, ultra, thinking }` to the body for the toggles the current model offers.

- [ ] **Step 1: Write the failing tests** in `app/tests/chat.mjs` (mock capabilities through the server deps):
  - Claude picked → Effort menu items: Low, Medium, High, Extra high, Max, then a `menuitemcheckbox` named /^Fast/ with "Uses extra usage credits"; no Ultra.
  - Codex picked → a /^Ultra/ checkbox and a /^Fast/ checkbox noted "1.5x speed"; turning Ultra on shows "Max · Ultra" on the chip (effort Max) and the next `/api/chat` body has `ultra: true`.
  - Free picked with Max saved → menu shows Low, Medium, High only, chip shows "High"; picking Claude again shows "Max".
  - Local general picked → no level items, one /^Thinking/ checkbox, checked; unchecking shows "Thinking off" and the body has `thinking: false`.
  - Auto → the five levels and no checkboxes (the existing `settings-live.mjs` assertion at line 75 still holds).
- [ ] **Step 2: Run** `python3 app/assemble.py --out app/dist/index.html && PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/chat.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `chat.mjs`, `settings-live.mjs` and `bash app/check.sh app/dist/index.html '#/command/overview?mock=1'`. Expected: PASS and `OK`.
- [ ] **Step 5: Stage** the source files (not `app/dist/`).

### Task 7: The effort menu in project windows

**Files:**
- Modify: `app/sections/chats-workspace-project.js:1988-2003`
- Test: `app/tests/workspace.mjs`

**Interfaces:**
- Consumes: `H.effortView`, `H.effortMenu` (Task 6); window config fields (Task 5).

- [ ] **Step 1: Write the failing test** in `workspace.mjs`: a Codex window's Effort menu offers the five levels plus Ultra and Fast; picking Max sends `PATCH` config `{ effort: 'max' }` (not `high`); toggling Ultra sends `{ ultra: true }` and the chip reads "Max · Ultra". The existing "on its own" tools still show no Effort row (lines 782–793 keep passing).
- [ ] **Step 2: Run** `python3 app/assemble.py --out app/dist/index.html && PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/workspace.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement**: drop the low/medium/high squeeze, send the level as is, send toggles as their own config keys.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Stage.**

### Task 8: Full set and live check

- [ ] **Step 1:** Run the full set from `AGENTS.md`: `npm test`, every `app/tests/*.mjs`, `desktop/test.mjs`, `bash ops/test.sh`, `check.sh`. Expected: no failures (rerun a timing test once if the machine is under load, and say so).
- [ ] **Step 2:** On the running brain (Daniel restarts it), `curl` is not possible without a session; instead check in the app: Claude picked shows Fast on Opus and not on Sonnet; Codex shows Ultra and Fast; one Codex chat with Ultra on answers.
- [ ] **Step 3:** Stage everything changed; list the staged files for Daniel.
