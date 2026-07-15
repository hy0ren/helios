# HELIOS Mission Control — Jarvis Upgrade Design

**Date:** 2026-07-15
**Status:** Approved by user (all four sections)

## Goal

Evolve HELIOS from a voice command hub into a Jarvis-style mission control: a
desktop app where the user tasks real coding agents (Claude Code, Cursor) on
their GitHub projects by voice or text, watches them work, commits results as
themselves, and pushes through GitHub Desktop.

## Decisions (user-approved)

| Decision | Choice |
|---|---|
| Agent interaction | Embedded headless sessions inside HELIOS (not launcher-only) |
| Engine | CLI subprocess + `--output-format stream-json` (provider-agnostic) |
| Git flow | HELIOS commits locally as the user; GitHub Desktop opens for pushes |
| GitHub data | Read-only via already-authenticated `gh` CLI (no new token) |
| TTS | macOS `say` with Apple Premium voice picker; auto-prefer premium |
| STT | Keep local faster-whisper (Groq optional later) |
| UI scope | Full mission-control layout rework |

Environment facts: `claude` CLI 2.1.210 and `cursor-agent` are installed;
`codex` is not (design leaves a slot). `gh` is authenticated as `hy0ren`
with repo scope. GitHub Desktop.app and Cursor.app are installed. Only
compact (robotic) Apple voices are currently installed.

## 1. Agent engine — `helios/core/agent_session.py` (new)

- `PROVIDERS` table: name → `{build_cmd(task, resume_id), parse_event(json)}`.
  - `claude`: `claude -p <task> --output-format stream-json --verbose`
    (+ `--resume <id>` for follow-ups), cwd = focused project.
  - `cursor`: `cursor-agent -p <task> --output-format stream-json`.
  - `codex`: stub that reports "not installed" until the CLI exists.
- `AgentSession(QProcess)` lifecycle: `spawn(task)` → emits Qt signals
  `step(kind, text)` (tool_use/text), `finished(result_text, session_id)`,
  `failed(error)`. Tracks elapsed time and last session_id for resume.
- One live session at a time per HELIOS instance (v1 simplification).
- Permissions: Claude's default permission mode. Never
  `--dangerously-skip-permissions`. STOP button / "stop agent" kills the
  process group.
- Brain commands: `have claude <task>`, `have cursor <task>`,
  `continue <instruction>` (resume), `stop agent`, `agent status`.
- Non-Qt fallback: core logic testable with injected fake process (same
  pattern as `DictationDaemon`).

## 2. Git & GitHub flow — `core/shell.py` additions + `core/hub_github.py` (new)

- `commit <msg>`: `git add -A && git commit -m <msg>` in the focused repo,
  authored as the user's git identity. Never adds a Claude co-author
  trailer, never pushes.
- `push it` / `open desktop`: `open -a "GitHub Desktop" <repo path>`; the
  user clicks Push there (keeps contributor history clean).
- `hub_github.py`: read-only `gh` wrappers — `pr_count(repo)`,
  `latest_ci(repo)` via `gh pr list --json`, `gh run list --json`. Results
  cached ~60s; fetched on a background thread during project scans; shown
  as rail badges (`△2` open PRs, `✓`/`✗` CI) and via `prs` / `checks`
  commands. Degrades silently when offline / not a GitHub repo.

## 3. Voice — `core/voice.py` + settings

- `list_voices()`: parse `say -v ?`; rank Premium > Enhanced > compact.
- Config gains `tts_voice: str = "auto"` ("auto" = best installed) and
  `tts_rate: int = 0` (0 = default wpm).
- `Mouth.speak` passes `-v <voice>` / `-r <rate>`.
- Settings panel: voice dropdown (with a "premium voices" hint when none
  installed — System Settings → Accessibility → Spoken Content → Manage
  Voices), rate slider. Voice command: `use voice <name>`.
- One-time nudge in telemetry if only compact voices exist.

## 4. Mission-control UI — `ui/window.py` rework + `ui/agent_panel.py` (new)

Layout: top bar (title, agent chips, voice state) · left project rail with
PR/CI badges · center reactor · right agent panel · bottom telemetry log ·
command bar with mic.

- `AgentPanel`: header (agent name, project, elapsed), scrolling step list
  (`⚙ running npm test`, `✓ 2 files changed`), footer buttons: DIFF (show
  `git diff --stat` of the repo in telemetry), CONTINUE (focus command bar
  in resume mode), STOP.
- Reactor gains a `delegating` state (agent working) with its own color/
  motion, alongside idle/listening/thinking/speaking.
- Existing theme and reactor painting stay; this is layout + one new panel.

## 5. Testing

- `tests/test_agent_session.py`: provider command construction; stream-json
  event parsing (canned fixtures); session lifecycle with fake process;
  resume id plumbing.
- `tests/test_hub_github.py` / git flow: temp-repo commit test (author =
  user, no co-author trailer); `gh` wrappers with injected runner.
- UI: launch verification (app starts clean, panel renders).

## Out of scope (this round)

Codex CLI support (slot only) · Groq STT · ElevenLabs/edge-tts · multiple
concurrent agent sessions · web search APIs · embedded PTY terminal.
