# Effort controls: design

Nov 21, 2026. Daniel's calls: the effort menu shows only what the selected model offers; Ultra and Fast are toggles; Ultra is hidden for Claude; Helios asks the tools rather than keeping a table; Free gets Low/Medium/High and local models get a Thinking toggle.

## Problem

Every chat box offers the same five levels (Low, Medium, High, Extra high, Max) whatever the model. Codex's runner is typed for low/medium/high but chat passes `xhigh` and `max` through anyway; Free and local models only turn the level into "Think step by step" and a token budget. Project windows offer just low/medium/high. Ultra (a Codex level) and Fast (Claude fast mode, Codex's priority tier) aren't reachable at all.

## Where the facts come from

`brain/src/agents.ts` `modelOptions()` already reads Codex's cache for the agents Model dialog. It grows into the one source, cached in memory for 24 hours and refreshed on a miss:

- **Claude:** run `claude -p --input-format stream-json --output-format stream-json` and send one `initialize` control request (no model call, no usage). Each model in the answer has `value` (alias or id), `displayName`, `supportedEffortLevels` (null when the model has no effort) and `supportsFastMode`. If the probe fails or times out (10 s), fall back to today's fixed list with low–max and no Fast.
- **Codex:** `~/.codex/models_cache.json`, models with `visibility: "list"`: `supported_reasoning_levels[].effort` and `service_tiers` (Fast is the tier with id `priority`; its `description`, such as "2x speed, increased usage", is shown as is). The default model when Daniel hasn't picked one is the `model =` line in `~/.codex/config.toml`.
- **Free:** fixed: low, medium, high. No toggles.
- **Local:** no levels; one Thinking toggle.

Served at `GET /api/models/capabilities` as `{ claude: {...}, codex: {...}, free: {...}, local: {...} }`. Each one says, for the model Daniel has picked for that provider (`models.choices()`): `levels`, `fast` (null or a note), `ultra` (Codex only), `thinking` (local only). The agents dialog keeps its current shape from the same data.

## What each box shows

The model chip's Effort row opens a menu:

| Selected | Levels | Toggles |
|---|---|---|
| Claude | the model's `supportedEffortLevels`; none for models like Haiku 4.5 | Fast, when `supportsFastMode`, noted "Uses extra usage credits". No Ultra. |
| Codex | the model's levels minus `ultra` | Ultra, when the model lists `ultra`; Fast, when it has the `priority` tier, noted with Codex's own description |
| Free | Low, Medium, High | none |
| Local general / coder | none | Thinking (on by default) |
| Auto | Low through Max | none |

- Toggles are switch rows at the bottom of the same menu, so the chip stays one control. The chip shows them as a suffix: "High · Fast", "Max · Ultra", "Thinking off".
- One saved effort pref (as today) plus saved `fast`, `ultra` and `thinking` prefs. A box shows and sends the nearest level the model has at or below the saved one (Max saved, Free shows High); switching back restores Max. Toggles the model lacks are hidden and not sent.
- Project windows get the same menu for Claude, Codex and local; their stored `effort` widens from low/medium/high to the full set plus the three toggles. Cursor, OpenCode, Hermes and Antigravity keep no Effort row (unchanged).

## What the brain sends

Chat requests and window configs gain `fast?`, `ultra?`, `thinking?` (booleans). The brain clamps again on its side, using the same capabilities, so a stale app never sends a model something it can't take:

- **Claude:** `--effort=<level>` (skipped when the model has none); Fast adds `--settings '{"fastMode":true}'`.
- **Codex:** `-c model_reasoning_effort="<level>"`, `"ultra"` when Ultra is on; Fast adds `-c service_tier="priority"`. `runCodex` and the cloud `Provider` type widen to the real level list.
- **Free:** `reasoning_effort` in the request body; providers that don't know it ignore it. "Think step by step" and the token budget stay as they are.
- **Local:** `chat_template_kwargs: { enable_thinking }` from the Thinking toggle.
- **Auto:** after routing, the level is clamped for the target that was picked; no toggles are sent.

Background agents (`jobs/launch.ts`) are unchanged: their model and effort are set in the agents dialog, which already uses `modelOptions()`.

## Not doing

- No Ultra for Claude. Claude Code's "ultracode" is its multi-agent Workflow tool, which can't run under Helios's `--tools ''`.
- No per-model saved effort; one pref, clamped per box.
- No CLI flags for this yet (`helios --effort` can come later on the same request fields).

## Tests

- Brain: the capability parser on a recorded `initialize` answer and a cache sample (including a model with null levels, a model without Fast, a Codex model without Ultra); the probe fallback; the clamp; the flags each runner builds for fast/ultra/thinking/level; chat refusing unknown toggle fields.
- App: the menu for each model kind (levels, which toggles show, the chip suffix), the clamp on switching, and project windows saving the wider effort.
