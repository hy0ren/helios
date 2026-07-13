# HELIOS

An agentic voice command center for your projects — a Jarvis-style desktop OS interface. Speak or type a command; HELIOS runs project actions locally and routes everything else to your AI agents. Built as a **native desktop app** with Qt (PySide6) — a real compiled GUI with a hand-painted reactor, **not** a web app, Electron, or Tauri.

![HELIOS](docs/helios.png)

## What it does

- **Living reactor HUD** — a breathing amber core inside rotating instrument rings and a filament network, hand-painted with Qt so the glow and motion are real. It reacts to state: **idle → listening → thinking → speaking**.
- **Project command center** — scans your projects folder and shows every repo with live git status (clean / uncommitted / ahead). Open, reveal, check status, or run tests by voice or text.
- **Pluggable AI agents** — talk to an offline `echo` agent (zero config), **Gemini** (free tier), or **Claude**. Switch with "use gemini". Free-form questions get your project list as context.
- **Agent tool-use loop** — with tools enabled, the agent can *act*: it decides to call project tools (status, run tests, open, reveal) in a reasoning loop and you watch each step (`→ status(project=helios)`) in the telemetry log before it answers. Provider-agnostic — one code path for Echo, Gemini, and Claude.
- **Streaming responses** — answers stream token-by-token into the log as the model produces them.
- **Voice, both directions** — native macOS text-to-speech; optional push-to-talk dictation (Whisper); an **always-listening wake word** ("HELIOS …"); and a **back-and-forth conversation mode** where HELIOS speaks a reply and then opens the mic for your next turn automatically — a hands-free exchange. Speech is completion-aware, so it never starts listening until it has actually finished talking (and so never transcribes its own voice).
- **In-app settings** — a settings panel (keys, active agent, models, and every toggle) that writes your local config and applies live.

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

On first run, HELIOS writes `~/.config/helios/config.json` and starts on the offline `echo` agent so it works immediately. Open **SETTINGS** in the top bar (or edit the file) to add a key and switch agents:

```json
{
  "active_agent": "gemini",
  "gemini_key": "your-free-key-from-aistudio.google.com/apikey",
  "anthropic_key": "",
  "anthropic_model": "claude-opus-4-8",
  "streaming": true,
  "tools_enabled": true,
  "wake_word": false,
  "wake_phrase": "helios",
  "conversation": false
}
```

Gemini's free tier (`gemini-2.5-flash`) is the cheapest way in. Keys are stored locally and gitignored — they never leave your machine except on the requests you send. Settings saved in-app apply live (agent, keys, streaming, tools); microphone/wake changes take effect on restart.

### Modes

- **Streaming** (`streaming`) — stream answers live vs. show them all at once.
- **Tools** (`tools_enabled`) — let the agent call project tools itself in a loop. Turn it off for plain Q&A.
- **Wake word** (`wake_word`) — always-listening mode. Toggle it with the **WAKE** button (needs the voice extras + a mic). Say the wake phrase followed by a command.
- **Conversation** (`conversation`) — hands-free back-and-forth. Toggle it with the **CONVERSE** button: HELIOS speaks each reply, then listens for your next turn, and keeps going until you say a stop phrase ("stop", "goodbye", "that's all", …) or fall silent. Needs TTS + the voice extras + a mic. Mutually exclusive with the wake word (one mic user at a time).

The telemetry strip shows which modes are active (`TOOLS`, `STREAM`, `WAKE`, `CONVERSE`).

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
    agents.py           # Echo / Gemini / Claude backends (stdlib HTTP + SSE streaming)
    brain.py            # router: built-ins locally, else dispatch to the agent
    tools.py            # the tools the agent may call (status, run_tests, open, …)
    loop.py             # provider-agnostic tool-use loop (JSON protocol)
    voice.py            # completion-aware Speaker (TTS) + Whisper mic + wake listener
    converse.py         # back-and-forth conversation controller (speak → listen → repeat)
  ui/                   # Qt (PySide6)
    theme.py            # palette, fonts, stylesheet
    reactor.py          # the hand-painted animated reactor (QPainter)
    settings.py         # in-app settings dialog
    window.py           # layout, threading, streaming/tool-loop/wake/conversation wiring
  __main__.py           # entry point
tests/
  test_core.py          # projects, agents, registry, brain — no GUI/network
  test_agentic.py       # tools, the tool-use loop (scripted agent), streaming
  test_voice.py         # completion-aware TTS + the conversation loop (fake speaker/ears)
```

- **Nothing blocks the UI.** Agent calls, git, and transcription run on worker threads and report back through Qt signals, so the reactor keeps breathing at 30fps.
- **The API key never touches the UI or network layer casually** — agents read it from local config; all HTTP is stdlib `urllib`, no third-party client.
- **Extending it** — add an agent by subclassing `core.agents.Agent` and registering it; add a command by adding a matcher to `core.brain.Brain`.

## Design

The visual language is derived from a reference HUD, not a template: warm-black void, ember-gold signature, bright filament highlights. Boldness is spent entirely on the reactor; every panel around it is quiet hairline instrument chrome. Motion is purposeful — the reactor breathes and its rings counter-rotate, reacting to what HELIOS is doing, while the panels stay still.

## Tests

```bash
python tests/test_core.py
python tests/test_agentic.py
python tests/test_voice.py
```

`test_core` covers project scanning + git status, the agent registry, and the command router. `test_agentic` covers the tools, the tool-use loop (driven by a scripted fake agent so it runs offline), and streaming. `test_voice` covers the completion-aware `Speaker` (a superseded utterance cancels its old callback) and the back-and-forth conversation loop, using a fake speaker/ears so it runs without audio. The GUI is verified by launching offscreen and rendering the reactor + full window across every state and code path (streaming display, tool-loop trace, conversation wiring, settings dialog); a real interactive run needs a display, a mic, and (optionally) an API key.

## Roadmap

Shipped: in-app settings, wake word, streaming, the agent tool-use loop (0.2), and back-and-forth voice conversation (0.3). Natural next steps: **barge-in** (interrupt HELIOS mid-sentence — the `Speaker.stop()` hook is already in place for it), a proper wake-word engine (Porcupine) in place of the Whisper-window approach, per-project agents, a richer tool set (git commit/push, file edits), and multi-turn memory.

## License

MIT
