# HELIOS Multi-Page Command Center — Design

**Date:** 2026-07-15
**Status:** Approved by user (all four sections)

## Goal

Turn HELIOS from a single mission-control screen into a multi-page command
center for the user's whole life — code, hardware, YouTube, clothing line,
and their AI-agent arsenal — with the speaking aura present on every page,
animated like a voice while HELIOS talks.

## Decisions (user-approved)

| Decision | Choice |
|---|---|
| Non-CS page content | Mission workspace: tasks, notes, links, page log, page-scoped agent context |
| Navigation | Slim left dock (click) + voice ("go to clothing") + Cmd+1..N |
| Aura | Big reactor on Command page; compact live orb (~140px) top-right on every other page; same state machine |
| Talking animation | Synthesized voice envelope (syllable-rate pulse) while `speaking`; starts/stops with real TTS completion |
| Agent Ops page | Live inventory scanned from ~/.claude + launch via embedded Claude session engine |
| Custom pages | `create page <name>` adds a workspace page at runtime; persisted; `delete page <name>` with confirmation |
| Initial pages | COMMAND, HARDWARE PROJECTS, YOUTUBE CHANNEL, CLOTHING LINE, AGENT OPS |

## 1. Shell & navigation

`MainWindow` becomes a thin shell:

- **Left dock** — vertical strip of page buttons (label, active highlight).
  Order: COMMAND, then workspace pages (config order), then AGENT OPS.
- **Center** — `QStackedWidget`; one widget per page.
- **Bottom (shared, fixed on all pages)** — command bar (with history + mic)
  and telemetry strip. Top bar (DICTATE/CONVERSE/WAKE/SETTINGS) unchanged.
- Existing mission-control content moves into `CommandPage`
  (`helios/ui/pages/command.py`) with no visual change.
- Brain gains `active_page: str` (config-persisted). Commands:
  `go to <page>` / `page <name>` / `open <name> page` switch; Cmd+1..N
  keyboard shortcuts; `create page <name>` (new workspace page),
  `delete page <name>` (requires typing `delete page <name> confirm`).
- Page registry: `Config.pages: list[dict]` — `{"slug", "title", "kind"}`
  where kind ∈ `command | workspace | agent_ops`. Defaults seed the five
  initial pages on first run; command/agent_ops entries are fixed.

## 2. Aura & talking animation

- `Reactor` gains a synthesized **voice envelope**: while state is
  `speaking`, core intensity and radius are modulated by
  `env(t) = 0.55 + 0.45 · |sin(2π·2.6·t) · sin(2π·0.9·t + 1.3)|` plus a
  small deterministic jitter — a syllable-like pulse (~4–6 peaks/sec), not
  a steady glow. Implemented in the existing `_tick`/paint path; pure
  function `voice_envelope(phase) -> float` lives in `reactor.py` and is
  unit-testable (bounded 0.1..1.0, non-constant).
- Envelope engages ONLY in `speaking`; other states keep current behavior.
  Because `Speaker` already reports real completion, the pulse starts and
  stops exactly with audible speech.
- **Orb**: `helios/ui/orb.py` — a compact widget reusing the same painter
  logic at ~140px (reduced filament count for cost), same `set_state` API.
  The shell fans state changes out to the big reactor and every page orb.

## 3. Workspace pages (Hardware, YouTube, Clothing, custom)

- **Model** — `helios/core/workspace.py`:
  `Workspace(slug)` with `tasks: list[{text, done}]`, `notes: list[str]`,
  `links: list[{url, label}]`. Persisted to
  `~/.local/share/helios/pages/<slug>.json` (atomic write: temp + rename).
  API: `add_task`, `set_done(index, done)`, `remove_task(index)`,
  `add_note`, `remove_note(index)`, `add_link(url, label)`, `load`, `save`.
- **UI** — `helios/ui/pages/workspace.py`: header (title + orb), TASKS
  column (checkboxes toggle done, persisted), NOTES & LINKS column (links
  open in browser on click), page log (its own QTextEdit) under the
  columns. Add via command bar or small + buttons.
- **Commands (route to the ACTIVE page's workspace)** —
  `add task: <text>`, `done <n>`/`check <n>`, `undone <n>`,
  `remove task <n>`, `add note: <text>`, `add link: <url> [label]`,
  `tasks` (read them out). Numbering is 1-based as displayed.
- **Agent context** — on a workspace page, free-form prompts get that
  page's title, open tasks, and notes as context (instead of the repo
  list). Replies land in the page log (and telemetry). On COMMAND and
  AGENT OPS pages, context stays as today (projects).

## 4. Agent Ops page

- **Scanner** — `helios/core/agent_inventory.py` (stdlib only, injectable
  roots for tests): 
  - skills: `~/.claude/plugins/cache/*/*/*/skills/*/SKILL.md` +
    `~/.claude/skills/*/SKILL.md` (name + first-line description from
    frontmatter),
  - agents: `~/.claude/agents/*.md` (frontmatter name/description),
  - workflows: `~/.claude/workflows/*`,
  - MCP servers: `mcpServers` keys in `~/.claude.json` and
    `~/.claude/settings.json`.
  Returns `{skills: [...], agents: [...], workflows: [...], mcps: [...]}`
  of `{name, description}`; every section degrades to `[]` on missing
  paths. Cached 60s; refreshed when the page is shown.
- **UI** — `helios/ui/pages/agent_ops.py`: four columns with counts, each
  a list with tooltips for full descriptions; header orb.
- **Launch** — `run <name> in <repo>` (or `run <name>` using the focused
  project): brain resolves `<name>` against the inventory; skills launch
  through the existing `AgentSession` as
  `claude -p "/<skill-name> …"`; the reply notes that session output
  streams to the COMMAND page's agent panel. Unknown names get a clear
  error listing close matches.

## 5. Testing

- Qt-free: workspace model (add/done/persist/atomic/corrupt-file
  recovery), inventory scanner on a fake ~/.claude tree, brain page
  routing (`go to`, task/note/link commands, `create page`, launch
  resolution), `voice_envelope` bounds/variation.
- UI: import smoke tests per page module; manual launch verification.

## Out of scope (this round)

Real audio-amplitude tap for the envelope · drag-reorder of tasks ·
rich-text notes · per-page wallpapers/icons · launching MCP servers ·
editing skills/agents from the UI · page deletion of COMMAND/AGENT OPS.
