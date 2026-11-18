# Free backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A model choice "Free" that rotates through free OpenAI-format providers, and is Auto's fallback when Claude/Codex are capped and no local model is loaded.

**Architecture:** `brain/src/free.ts` owns the provider list, Keychain keys and rotation. The existing OpenAI-format streamers (`completion` in `harness/backends/local.ts`, `streamLocal` in `local-llm.ts`) gain an optional `auth` so they serve both local and Free. The router gains target `'free'`; chat and project windows route to it.

**Tech Stack:** Node 24 TypeScript (type stripping, `.ts` imports), `node:test`, vanilla JS app.

**Spec:** `docs/superpowers/specs/2026-11-18-free-backend-design.md`

## Global Constraints

- Prefix Node commands: `PATH=/opt/homebrew/opt/node@24/bin:$PATH`. Erasable TS only.
- Stage only: `git add`, never `git commit`/`git push`. The "Commit" step in each task means `git add` the listed files.
- Local-level context never reaches Free. Free gets cloud-level context; summary-level context is summarized locally first (same as Claude).
- Keys only in Keychain (service `helios`, accounts `free-groq`, `free-axforge`, `free-gemini`, `free-openrouter`), sent only in `Authorization: Bearer`. Never in logs, URLs, argv or error text. Keyed requests use `redirect: 'error'`.
- Never call the Anthropic or OpenAI HTTP APIs.
- Background agents (`jobs/`) and team orchestrators (`harness/teams.ts` `MODELS`) do not get Free.
- UI copy: sentence case, the choice is named exactly `Free`.

## Review Focus

1. A provider that fails before streaming anything (429, 401, 5xx, network error) should be skipped and the next provider tried, invisibly to Daniel → Task 1 test `rotates past a failing provider`.
2. A provider that fails after text has started should end the turn with an error, not restart on another provider and duplicate text → Task 1 test `mid-stream failure does not rotate`.
3. No keys at all should give a clear message, not a stack trace or "Reply interrupted" → Task 1 test `no keys gives FREE_NONE`, Task 3 test `Free with no keys surfaces FREE_NONE`.
4. A tool result that raises a project window's sensitivity above cloud must stop sending to Free → Task 4 test `raised sensitivity hands Free off`.
5. Stopping a turn (abort) must not mark the provider limited → Task 1 test `abort does not mark limited`.

---

### Task 1: Keyed requests and `free.ts`

**Files:**
- Create: `brain/src/free.ts`
- Modify: `brain/src/harness/backends/local.ts` (`completion`), `brain/src/local-llm.ts` (`streamLocal`)
- Test: `brain/test/free.test.ts`

**Interfaces:**
- Produces:
  - `completion(url, messages, tools, signal, auth?: { model: string; key: string })`. With `auth`, it POSTs to `${url.replace(/\/$/, '')}/chat/completions` with `model` in the body, `authorization: Bearer <key>` and `redirect: 'error'`. Without it, unchanged.
  - `streamLocal(url, messages, signal, options: { maxTokens?: number; auth?: { model: string; key: string } })`: same rule.
  - On a non-OK response both throw `Object.assign(new Error('Local model unavailable'), { status: response.status, retryAfter: response.headers.get('retry-after') })`. The message stays fixed and never includes the key.
  - In `free.ts`:
    ```ts
    export interface FreeProvider { name: string; base: string; model: string; account: string }
    export interface FreeEndpoint extends FreeProvider { key: string }
    export const FREE_PROVIDERS: readonly FreeProvider[];
    export const FREE_NONE = 'Free has no provider available. Add a key or wait for limits to reset.';
    export interface Free { stream<T, R>(attempt: (e: FreeEndpoint) => AsyncGenerator<T, R>, picked?: (name: string) => void | Promise<void>): AsyncGenerator<T, R> }
    export function createFree(o: { secrets: Pick<Secrets, 'get'>; providers?: readonly FreeProvider[]; now?: () => number }): Free;
    ```
  - `FREE_PROVIDERS`, in order:
    1. `Groq`, `https://api.groq.com/openai/v1`, `openai/gpt-oss-120b`, `free-groq`
    2. `AxForge`, `https://api.axforge.ai/v1`, `qwen3.8-27b`, `free-axforge`
    3. `Gemini`, `https://generativelanguage.googleapis.com/v1beta/openai`, `gemini-2.5-flash`, `free-gemini`
    4. `OpenRouter`, `https://openrouter.ai/api/v1`, `openrouter/free`, `free-openrouter`

- [ ] **Step 1: Write the failing tests** in `brain/test/free.test.ts`, using fake `secrets` and fake `attempt` generators (no network):
  - `skips providers without a key`: only `free-axforge` has a key, so `attempt` is called once, with `name === 'AxForge'` and `key` set, and `picked` gets `'AxForge'`.
  - `rotates past a failing provider`: the first attempt throws `{ status: 429 }` before yielding, the second yields `'hi'` and returns `[]`. The stream yields `['hi']`, returns `[]`, and `picked` is called once, with the second provider's name.
  - `limited provider is skipped until Retry-After`: the first throws `{ status: 429, retryAfter: '120' }`. A second `stream()` call at `now + 60s` skips it; at `now + 121s` it tries it again.
  - `mid-stream failure does not rotate`: the first attempt yields `'a'` and then throws. The stream rejects after yielding `'a'`, and the second attempt is never called.
  - `abort does not mark limited`: the first attempt throws a `DOMException('', 'AbortError')`. The stream rejects with it, and the next `stream()` call tries the first provider again.
  - `no keys gives FREE_NONE`: no keys at all, so the stream rejects with message `FREE_NONE`.
  - `keyed completion sends bearer and model`: stub `globalThis.fetch` and call `completion('https://x.test/v1', [], [], signal, { model: 'm', key: 'k' })`. The URL is `https://x.test/v1/chat/completions`, the header is `authorization: Bearer k`, the body's `model` is `'m'` and `redirect` is `'error'`. Then a 429 response throws an error with `status === 429`, and its message doesn't contain `'k'`.

- [ ] **Step 2: Run and see the tests fail**
  Run: `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/free.test.ts`
  Expected: FAIL, can't resolve `../src/free.ts`.

- [ ] **Step 3: Implement.** Add `auth` to both streamers as above. Write `createFree` with an in-memory `Map<name, until>` and this rotation:
  ```ts
  for (const p of providers) {
    if ((limited.get(p.name) ?? 0) > now()) continue;
    const key = await o.secrets.get(p.account).catch(() => null); if (!key) continue;
    const it = attempt({ ...p, key }); let first;
    try { first = await it.next(); }
    catch (e) { if ((e as Error)?.name === 'AbortError') throw e; limited.set(p.name, now() + wait(e)); continue; }
    await picked?.(p.name);
    if (first.done) return first.value;
    yield first.value;
    return yield* it;
  }
  throw new Error(FREE_NONE);
  ```
  `wait(e)` is `Retry-After` in seconds when it's a positive number (capped at 86 400), otherwise 60 s. Add a `// ponytail:` note on the list: it's a constant, and moves to `System/Models.md` if Daniel edits it often.

- [ ] **Step 4: Run** the same command again. Expected: PASS. Also run `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test`: everything passes, since local behaviour is unchanged.

- [ ] **Step 5: Stage** `git add brain/src/free.ts brain/src/harness/backends/local.ts brain/src/local-llm.ts brain/test/free.test.ts`

### Task 2: Router target `free`

**Files:**
- Modify: `brain/src/router.ts`
- Test: `brain/test/router.test.ts`

**Interfaces:**
- Produces: `Target` adds `'free'`; `RouteRequest.choice` adds `'Free'`; `RouteRequest` adds `localReady?: boolean`. A missing value counts as `true`, so existing callers keep their behaviour.

- [ ] **Step 1: Add cases** to the `cases` table in `router.test.ts`:
  - `Auto Claude cap with no local goes Free`: `{ caps: { capped: t => t === 'claude' }, localReady: false }`, target `'free'`, reason `'Claude is at its limit'`
  - `Auto Codex cap with no local goes Free`: `{ kind: 'code', caps: { capped: t => t === 'codex' }, localReady: false }`, target `'free'`
  - `Auto cap with local loaded stays local`: `{ caps: { capped: t => t === 'claude' }, localReady: true }`, target `'local-general'`
  - `explicit Free`: `{ choice: 'Free' }`, target `'free'`, reason `'Free selected'`
  - `Free with summary context summarizes first`: `{ choice: 'Free', sensitivity: 'summary' }`, target `'free'`, `summarizeFirst: true`
  - `private context never goes Free`: `{ choice: 'Free', sensitivity: 'local' }`, target `'local-general'`
  - `Free offline stays local`: `{ choice: 'Free', internet: false }`, target `'local-general'`
- [ ] **Step 2: Run** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/router.test.ts`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement** in `route()`. Local sensitivity and offline keep their branches ahead of Free. `choice === 'Free'` returns `free` with `summarizeFirst` set when sensitivity is `summary`. In the Auto cap branch, use `localReady === false ? 'free' : local` and keep the same reason.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Stage** `git add brain/src/router.ts brain/test/router.test.ts`

### Task 3: Chat on Free

**Files:**
- Modify: `brain/src/chat.ts`, `brain/src/main.ts`
- Test: `brain/test/chat.test.ts`

**Interfaces:**
- Consumes: `Free`, `FREE_NONE` from Task 1; `route` with `localReady` from Task 2.
- Produces: `Dependencies.free?: Pick<Free, 'stream'>`. `validateChatRequest` accepts `'Free'`.

- [ ] **Step 1: Write the failing tests** in `chat.test.ts`, with `deps.free` a fake whose `stream` calls `attempt` with a fixed endpoint and records it, and `deps.local` a fake streamer:
  - `explicit Free streams from the provider`: with `choice: 'Free'`, the meta event has `target: 'free'`, the reply text comes from the fake, the fake local streamer got `options.auth` equal to `{ model, key }` from the endpoint, and the saved chat note's Helios block ends in `· Free · <name>`.
  - `Auto falls to Free when capped and nothing is loaded`: `caps.capped` is true for Claude and `models.url` returns null. The meta target is `'free'`.
  - `Free with no keys surfaces FREE_NONE`: the fake `stream` throws `new Error(FREE_NONE)`. The error event's message is exactly `FREE_NONE`.
- [ ] **Step 2: Run** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/chat.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Pass `localReady: !!deps.models.url('general')` to `route`. Add a `target === 'free'` branch next to the local one: `output = deps.free.stream(e => local(e.base, messages, signal, { maxTokens, auth: { model: e.model, key: e.key } }), n => { provider = n; })`, then save the block's target as `Free · ${provider}`. If `deps.free` is missing, throw `FREE_NONE`. Add `FREE_NONE` to the messages passed through in the `catch` (next to `NOT_LOADED`). In `main.ts`, move `const secrets = createSecrets()` above the chat service, create `const free = createFree({ secrets })`, and pass `free` to `createChatService`.
- [ ] **Step 4: Run** the same command, then `npm test`. Expected: PASS.
- [ ] **Step 5: Stage** `git add brain/src/chat.ts brain/src/main.ts brain/test/chat.test.ts`

### Task 4: Project windows on Free

**Files:**
- Modify: `brain/src/harness/backends/local.ts` (`localTurn`), `brain/src/harness/backends/index.ts`, `brain/src/harness/session.ts` (`choices`), `brain/src/harness/tools/task.ts` (`CHOICES`), `brain/src/harness/tools/sessions.ts` (`HARNESSES`), `brain/src/mcp/server.ts` (`harnesses`), `brain/src/main.ts`
- Test: `brain/test/harness-backends.test.ts`

**Interfaces:**
- Consumes: `completion(..., auth)`, `Free` (Task 1); `route` (Task 2).
- Produces:
  - `export type Complete = (messages: LocalMessage[], tools: Pick<Tool, 'name' | 'description' | 'schema'>[], signal: AbortSignal) => AsyncGenerator<{ text: string }, Call[]>`
  - `localTurn(complete: Complete, tools, messages, ctx, steps?, guard?: () => void)`. It calls `guard?.()` before each completion. Its existing caller wraps `completion(url, ...)` and still throws `'Local model unavailable'` when no URL is set.
  - `BackendOptions.free?: Pick<Free, 'stream'>`

- [ ] **Step 1: Write the failing tests** in `harness-backends.test.ts`. Pass a fake `free` into `createBackendFactory`, whose `stream` runs `attempt` against a stubbed `fetch` that serves OpenAI-format SSE:
  - `Free runs Helios tools`: a session with `backend: 'Free'`. The first completion asks for a tool call, the second answers with text. The tool runs through `ctx.runTool`, the text arrives, and there's a `backend` event with `target: 'free'` and reason `Free · <name>`.
  - `Auto caps to Free with no local model`: `caps` reports Claude and Codex capped and `models.url` returns null. The turn's first `backend` event has target `'free'`.
  - `raised sensitivity hands Free off`: the tool's result raises the session to `local`. No second request reaches the fake Free provider, and the turn continues on local, or ends with `'Local model unavailable'` when no URL is set.
- [ ] **Step 2: Run** `PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/harness-backends.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Refactor `localTurn` to take `Complete`. In `createBackendFactory`, pass `localReady: !!o.models.url('general')` to `route`. Free gets its own branch for both `r.target === 'free'` and the cap fallback when `!o.models.url('general')`. It runs `localTurn((m, t, s) => o.free!.stream(e => completion(e.base, m, t, s, { model: e.model, key: e.key }), n => scoped.emit({ t: 'backend', target: 'free', reason: \`Free · ${n}\` })), ..., guard)`, where `guard` throws `SensitivityRaised` when `ctx.getSensitivity() !== 'cloud'`. Catch `SensitivityRaised` the same way the cloud branch does (switch to `local('general', [CONTINUE])`). If `o.free` is missing, throw `FREE_NONE`. Add `'Free'` to `choices` in `session.ts`, `CHOICES` in `task.ts`, `HARNESSES` in `sessions.ts` and `harnesses` in `mcp/server.ts`. Don't add it to `LOCAL_MODELS` or to `teams.ts`. In `main.ts`, pass `free` to `createBackendFactory`.
- [ ] **Step 4: Run** the same command, then `npm test`. Expected: PASS.
- [ ] **Step 5: Stage** the modified files and the test.

### Task 5: Pickers, CLI and the invariants note

**Files:**
- Modify: `app/shell/30-panel.js` (`MODELS`, the target label map at line 216), `cli/src/commands.ts` (`CHOICES`, the aliases), `AGENTS.md` (security invariants)
- Test: `app/tests/chat.mjs` (existing), `bash app/check.sh`

- [ ] **Step 1: Edit.** Add `['Free', 'Free cloud models, the last backup']` after `Local coder` in `MODELS`. This one array drives both the chat picker and the project-window picker. Add `free: 'Free'` to the label map. Add `'Free'` to `CHOICES` in the CLI, and alias `free: 'Free'`. In `AGENTS.md` under **Model access**, add: "Free (`brain/src/free.ts`, Daniel's call Nov 18): free OpenAI-format providers as the last fallback. Cloud-level context only, keys in Keychain (`free-<provider>`) sent only as a Bearer header, never local-level notes, never background agents."
- [ ] **Step 2: Build and check**
  Run: `python3 app/assemble.py --out app/dist/index.html && bash app/check.sh app/dist/index.html '#/command/overview?mock=1'`
  Expected: prints `OK`.
- [ ] **Step 3: Full set.** Run `npm test`, the browser suites loop from `AGENTS.md`, `node desktop/test.mjs` and `bash ops/test.sh`, all with the Node 24 prefix. Expected: no `FAIL` lines. Report any failure that was already there before this work.
- [ ] **Step 4: Stage** `git add app/shell/30-panel.js cli/src/commands.ts AGENTS.md docs/superpowers/specs/2026-11-18-free-backend-design.md docs/superpowers/plans/2026-11-18-free-backend.md`
