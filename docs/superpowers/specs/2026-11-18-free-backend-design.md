# Free: the backup of last resort

Short design. Approved approach: Helios rotates through a list of free providers.

## Why

There's no local model on the MacBook yet, so when Claude and Codex hit their limits Helios has nothing to fall back to. Free fills that gap now, standing in for local. Once the Studio arrives it moves behind local and stays as the last fallback.

## Goals

- A new model choice, **Free**, next to Auto, Claude, Codex, Local general and Local coder, in chat and in project windows.
- Auto falls back like this: Claude or Codex, then local (if a model is loaded), then Free. While nothing is loaded, Free takes local's place.
- Free goes through an ordered list of providers that use the OpenAI chat format. If a provider hits its limit or fails before it has streamed anything, Helios tries the next one. Each answer says which provider gave it.
- Free sees what Claude sees (Daniel's call): notes marked cloud, project memory and Helios tools. Notes marked summary are summarized locally first, just as they are for Claude.

## Non-goals (for now)

- Background agents (`jobs/launch.ts`). They keep falling back to local.
- Auto falling back into Cursor, Antigravity, OpenCode or Hermes. Those stay choices Daniel makes himself.
- A settings screen for keys or for the provider list.

## Anti-goals (never)

- Anything marked local reaching Free. Local-level context stays on local models, and if none is loaded the turn waits or refuses. It never goes to Free.
- Calling the Anthropic or OpenAI HTTP APIs. Groq hosting OpenAI's open-weight `gpt-oss` doesn't count, because that request goes to Groq.
- Keys in the vault, the repo, logs, URLs or process arguments.

## Approaches considered

1. **Helios rotates providers (picked).** An ordered list, each provider's key in Keychain, and the next provider takes over when one is limited. It survives any single provider's daily cap and reuses the existing OpenAI-format code.
2. **One gateway (OpenRouter's free router).** One key, but 50 requests a day in total, and no say over which provider, possibly one that logs, sees the context.
3. **Point the local address at a free API.** Smallest change, but local-only context would leak to the cloud. Rejected.

## Design

- **`brain/src/free.ts` (new).** Holds the provider list as a constant (ponytail: move it into `System/Models.md` if Daniel starts editing it often). Each entry has a name, an HTTPS base URL, a model that supports tool calls, and a Keychain account. Default order, putting the ones that say they don't train on prompts first:
  0. **Added Nov 19 (Daniel's call):** [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi), a router Daniel runs on this Mac. It holds the provider keys in its own encrypted store and rotates across 87 providers. Helios keeps only its unified key (Keychain account `free-freellmapi`) and calls model `auto`, first on the macOS app at `http://127.0.0.1:31415/v1`, then on Docker at `http://127.0.0.1:3001/v1`; whichever isn't running fails fast and is skipped for a minute. Loopback only. The direct providers below remain the backup.
  1. Groq: `https://api.groq.com/openai/v1`, `openai/gpt-oss-120b`, account `free-groq`
  2. AxForge: `https://api.axforge.ai/v1`, `qwen3.8-27b`, account `free-axforge`
  3. Gemini: `https://generativelanguage.googleapis.com/v1beta/openai`, `gemini-2.5-flash`, account `free-gemini`
  4. OpenRouter: `https://openrouter.ai/api/v1`, `openrouter/free`, account `free-openrouter`

  Providers with no key in Keychain are skipped. A provider that fails in any way (429, 401/403, 5xx, another 4xx or a network error) before it has streamed any output, other than Daniel stopping the turn, is marked limited in memory until its `Retry-After`, or for 60 seconds if there isn't one, and the next provider is tried. A failure after output has started ends the turn with an error, so nothing gets duplicated. If no provider is usable, the turn says so: "Free has no provider available. Add a key or wait for limits to reset."
- **Requests.** `completion()` in `harness/backends/local.ts` and `streamLocal()` in `local-llm.ts` gain optional `model` and `headers` arguments, so the same streaming code serves local and Free. The key goes in the `Authorization: Bearer` header only.
- **Router (`router.ts`).** `Target` gains `'free'` and `choice` gains `'Free'`. `RouteRequest` gains `localReady`. Local sensitivity always goes local. If Claude or Codex is capped in Auto, the turn goes local when `localReady`, otherwise Free. Offline still goes local (Free needs internet). Choosing Free with summary-level context sets `summarizeFirst`, as Claude does.
- **Chat (`chat.ts`).** Accepts `'Free'`. A Free target streams through `streamLocal` against the provider `free.ts` picks.
- **Project windows (`harness/backends/index.ts`).** A Free target runs `localTurn` against the chosen provider. After each tool result, if the session's sensitivity is no longer `cloud`, Free stops and the turn continues on local (or ends with an explanation if no local model is loaded), mirroring `SensitivityRaised`. The `backend` event reads "Free · Groq" and so on.
- **Choice lists.** Add `'Free'` wherever the model choices are listed: `harness/session.ts`, `harness/teams.ts`, `harness/tools/task.ts`, `harness/tools/sessions.ts`, `mcp/server.ts`, `cli/src/commands.ts`, and the app picker and target labels in `app/shell/30-panel.js`.
- **Keys.** Daniel adds each one himself: `security add-generic-password -s helios -a free-groq -w`. Agents never run this.

## Tests

- Router: capped in Auto with no local model goes to Free; with local loaded goes local; local sensitivity never goes to Free.
- `free.ts` with a fake fetch: skips providers without keys, moves on after a 429, errors on a mid-stream failure, never puts the key in an error message.
- Chat and harness: choosing Free streams from the fake provider, and a raised sensitivity hands the turn off Free.

## Left to the builder

- Wording of the app labels, following `app/DESIGN.md`.
