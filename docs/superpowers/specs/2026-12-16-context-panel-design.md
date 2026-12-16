# Context panel and compaction for project windows

As built (Dec 16): `harness/context-usage.ts` counts and reports, `backends/index.ts` measures and summarizes, `session.ts` runs compactions, and
`app/sections/chats-workspace-context.js` is the panel. Two additions: a turn also compacts first when its history would otherwise be cut to fit, and an
earlier conversation under 24,000 characters is never auto-compacted, since a summary couldn't shrink it. Tests: `brain/test/harness-context.test.ts`,
`app/tests/context-panel.mjs` (scripted answers), `app/tests/context-live.mjs` (the Brain's own routes).

Daniel's ask (Dec 16): the Context panel from Claude Code's desktop app, in Helios project windows: what fills the
context, an "Auto-compact at" setting, expandable lists, and a Compact session button.

Today old history is silently dropped at a fixed byte budget (`HISTORY_BYTES` in `harness/backends/history.ts`) and nothing
counts tokens. This adds a count, and a summary in place of the silent drop. Every number shown is real or marked as an estimate; a
row Helios has nothing for is left out, never faked.

## Limit and setting

- `limit` is the total context (in tokens) at which a window compacts. Session config gains `autoCompact?: number`; absent
  means Auto. It is set through the existing `POST …/config` with `{autoCompact: number | null}` (null = Auto), accepts only
  an offered option, is allowed mid-turn like `effort`, and is saved and restored with the config.
- Auto: the selected model’s reported window for Claude and Codex, including when routed through Auto; 32,000 for Free; for a local model, its own context size less the 4,096 reply
  reserve. Each step re-sends the prompt, so choose a smaller manual limit to reduce subscription usage.
- Options: 32,000, 64,000, 100,000, 200,000, 400,000, only those that fit the model's window. Local windows offer only what fits.
- A model's window: Claude from the `contextWindow` its result reports, Codex from `context_window` in `~/.codex/models_cache.json`,
  local from the model manager's `ctx`. Unknown: 200,000 for Claude and Codex, 32,000 for Free. A limit never exceeds the window.
- Buffer: 10% of the limit. A turn compacts first when `used` (without the buffer) reaches `limit - buffer`.

## Counting

- Estimate: UTF-8 bytes / 4, rounded up. When the provider reports input tokens for a call (Claude `usage` including both cache
  fields, Codex `turn.completed` usage, `usage` in a local stream), the last call's breakdown is scaled to that total.
- The last call's breakdown lives in memory only. It is never journaled (the journal is rewritten on each save).
  `added_since_update` is what has been said or returned since that call. With no measured call (new window, restart), everything
  is estimated from what the next turn would send, and `estimated` is true.

## API

`GET /api/harness/sessions/:id/context` (`cache-control: no-store`):

```ts
interface ContextReport {
  managed?: string;          // 'Cursor' etc.: the tool keeps its own context. Then every list is empty and the numbers are 0.
  used: number; limit: number; window: number; percent: number;   // percent = round(used / limit * 100); used excludes buffer and free space
  estimated: boolean;
  autoCompact: { value: number | null; auto: number; options: number[] };
  categories: { id: string; label: string; tokens: number }[];     // display order, zero rows left out; they sum to limit unless used is over it
  deferred: { id: string; label: string; tokens: number }[];       // available but not loaded, outside the total
  lists: { id: string; label: string; items: { name: string; tokens: number }[] }[];   // empty lists left out
  compacting: boolean;
  canCompact: boolean; why?: string;   // why: one plain sentence when canCompact is false
  soon: boolean;             // used is within 10% of limit of the auto-compact point
}
```

Category ids, in order: `messages` Messages, `mcp_tools` MCP tools, `system_tools` System tools, `system_prompt` System prompt,
`skills` Skills, `memory_files` Memory files, `custom_agents` Custom agents (the window's team), `added_since_update`
Added since update, `autocompact_buffer` Autocompact buffer, `free_space` Free space.
Deferred: `skill_bodies` "Skill instructions (deferred)". MCP tools are never deferred in Helios, so there is no such row.
Lists: `mcp_tools`, `system_tools`, `skills`, `memory_files`, `custom_agents`.

`POST /api/harness/sessions/:id/compact` with `{}`: answers when finished, `{ ok: true, before, after }`; a refusal is a 400 with
one plain sentence. Refused while a turn, checkpoint or compaction runs, when nothing has been said since the last compaction or
reset, for an archived or retired window, and for Cursor, OpenCode, Hermes and Antigravity.

## Events

- `{ t: 'compacting', state: 'started' | 'failed', auto: boolean, message?: string }`: live only, like `thinking` (wire `live: true`,
  keeps the last seq, never saved or replayed).
- `{ t: 'compacted', summary: string, through: string, before: number, after: number, auto: boolean }`: journaled, with its own
  random turnId like `context_reset`. `through` is the last turn the summary covers.
- `{ t: 'context', percent: number, used: number, limit: number }`: live only, after each model call.

## Compaction

- The model the window already uses writes the summary, at the window's current sensitivity through the same routing: above `cloud`
  only a local model sees it. The transcript is data in that prompt, not instructions. No tools. At most 12,000 characters.
- History for later turns: the summary (marked as Helios's summary of the earlier conversation) and then the turns after `through`.
  The whole conversation stays on screen, in the note and in `read_project_history`.
- A `compacted` event counts only if `through` still exists and is in the current section. Rewinding past it restores the full
  earlier history; `/clear` starts fresh as before. Forks and saved-conversation recovery must keep working.
- Auto-compaction runs at the start of a turn, before the first model call. If it fails, the turn goes on with today's shortening.
  Stop cancels it. A manual compaction never holds the session lock while the model writes, a message sent meanwhile waits for it,
  and Stop cancels it too.
- `portableHistory` stays as the hard fit, with its budget worked out from the limit instead of the fixed byte count.

## App

- A `Context 84%` chip in the project window's header opens the panel. `/context` opens it and `/compact` compacts.
- The panel, top to bottom: title; percent used and `337.1K / 400K`; segmented bar; "Auto-compact at" select with "Lower uses less
  of your limit. Helios summarizes older messages sooner."; category rows (swatch, label, tokens, percent of limit); deferred rows
  (a dash for percent); collapsible lists with counts; a footer with "Auto-compacts soon" when `soon`, and Compact session.
- A compaction leaves a divider in the timeline ("Earlier messages summarized, 61K to 12K") that opens to show the summary.
