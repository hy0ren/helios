# HELIOS

An agentic voice command center for your projects — a Jarvis-style desktop OS interface. Speak or type a command; HELIOS runs project actions locally and routes everything else to your AI agents. Built as a **native desktop app** with Qt (PySide6) — a real compiled GUI with a hand-painted reactor, **not** a web app, Electron, or Tauri.

![HELIOS](docs/helios.png)

## What it does

- **Living reactor HUD** — a breathing amber core inside rotating instrument rings and a filament network, hand-painted with Qt so the glow and motion are real. It reacts to state: **idle → listening → thinking → speaking**.
- **Project command center** — scans your projects folder and shows every repo with live git status (clean / uncommitted / ahead). Open, reveal, check status, or run tests by voice or text.
- **Pluggable AI agents** — talk to an offline `echo` agent (zero config), **Gemini** (free tier), or **Claude**. Switch with "use gemini". Free-form questions get your project list as context.
- **Voice** — native macOS text-to-speech out of the box; optional push-to-talk microphone dictation (Whisper) that degrades gracefully to the text bar.

## Commands

Say or type:

| Command | Does |
|---|---|
| `list projects` | Inventory + how many have uncommitted changes |
| `open <name>` | Open a project in your editor (or file browser) |
| `reveal <name>` | Show it in Finder |
| `status of <name>` | Git status |
| `test <name>` | Detect and run the project's tests |
| `use gemini` / `use claude` / `use echo` | Switch the active agent |
| `what time is it`, `help`, `rescan` | Utilities |
| anything else | Goes to the active AI agent, with your projects as context |

Double-click a project in the rail to open it.

## Install & run

Requires Python 3.10+.

```bash
git clone https://github.com/hy0ren/helios
cd helios
pip install -r requirements.txt      # PySide6
python -m helios
```

Optional voice input (microphone dictation):

```bash
pip install ".[voice]"               # sounddevice + faster-whisper
```

### Connect your agents

On first run, HELIOS writes `~/.config/helios/config.json`. It starts on the offline `echo` agent so it works immediately. To connect a real model, add a key there:

```json
{
  "active_agent": "gemini",
  "gemini_key": "your-free-key-from-aistudio.google.com/apikey",
  "anthropic_key": "",
  "anthropic_model": "claude-opus-4-8"
}
```

Gemini's free tier (`gemini-2.5-flash`) is the cheapest way in. Keys are stored locally and gitignored — they never leave your machine except on the requests you send.

### macOS notes

- **Text-to-speech** works out of the box (`say`).
- **Microphone** dictation (optional extras) needs Microphone permission for your terminal.

## Architecture

The logic is fully separated from the GUI, so the whole engine is testable without a display:

```
helios/
  core/                 # pure Python — no Qt, no GUI
    config.py           # JSON config at ~/.config/helios/
    projects.py         # scan + git status + open/reveal/test actions
    agents.py           # Echo / Gemini / Claude backends (stdlib HTTP), registry
    brain.py            # command router: built-ins locally, else forward to agent
    voice.py            # macOS TTS + optional Whisper mic input
  ui/                   # Qt (PySide6)
    theme.py            # palette, fonts, stylesheet
    reactor.py          # the hand-painted animated reactor (QPainter)
    window.py           # layout, threading, signal wiring
  __main__.py           # entry point
tests/
  test_core.py          # projects, agents, registry, brain — no GUI/network
```

- **Nothing blocks the UI.** Agent calls, git, and transcription run on worker threads and report back through Qt signals, so the reactor keeps breathing at 30fps.
- **The API key never touches the UI or network layer casually** — agents read it from local config; all HTTP is stdlib `urllib`, no third-party client.
- **Extending it** — add an agent by subclassing `core.agents.Agent` and registering it; add a command by adding a matcher to `core.brain.Brain`.

## Design

The visual language is derived from a reference HUD, not a template: warm-black void, ember-gold signature, bright filament highlights. Boldness is spent entirely on the reactor; every panel around it is quiet hairline instrument chrome. Motion is purposeful — the reactor breathes and its rings counter-rotate, reacting to what HELIOS is doing, while the panels stay still.

## Tests

```bash
python tests/test_core.py
```

Covers project scanning + git status, the agent registry and switching, and the full command router (built-in commands and agent fallback). The GUI itself is verified by launching offscreen and rendering the reactor + window (see the project's development notes); a real run needs a display.

## Roadmap

This is a foundation. Natural next steps: a settings panel in-app, wake-word ("Hey HELIOS") always-listening mode, streaming agent responses, per-project agents, and a tool-use loop so agents can run project actions themselves.

## License

MIT
