# HELIOS

An agentic voice command center for your projects — a Jarvis-style desktop OS interface you could run your dev day from. Speak or type; HELIOS focuses a project, runs shell and git commands there, controls your dictation tool, and hands anything else to an AI agent that can operate your projects itself. Built as a **native desktop app** with Qt (PySide6) — a real compiled GUI with a hand-painted reactor, **not** a web app, Electron, or Tauri.

![HELIOS](docs/helios.png)

## What it does

- **Living reactor HUD** — a breathing amber core inside rotating instrument rings and a filament network, hand-painted with Qt so the glow and motion are real. It reacts to state: **idle → listening → thinking → speaking**.
- **A terminal you can talk to** — focus a project (`focus helios`) to set the working directory, then run any shell command with `$ npm test`, or git shortcuts by voice/text: `pull`, `push`, `commit <msg>`, `log`, `diff`, `branches`, `open terminal`. Output lands in the telemetry log. The focused project is marked ▸ in the rail and shown in the status strip.
- **Project command center** — scans your projects folder and shows every repo with live git status (clean / uncommitted / ahead). Click to focus, double-click to open; or by voice: open, reveal, status, test.
- **Pluggable AI agents** — talk to an offline `echo` agent (zero config), **Gemini** (free tier), or **Claude**. Switch with "use gemini". Free-form questions get your projects (and the focused one) as context.
- **Agent that operates your projects** — with tools enabled, the agent can *act*: run shell commands (catastrophic ones refused), do git, read files, and search code — in a reasoning loop you watch step by step (`→ run_command(command=npm test)`) before it answers. Provider-agnostic — one code path for Echo, Gemini, and Claude.
- **Wisperflow built in** — HELIOS reuses your [Wisperflow](https://github.com/hy0ren/wisperflow) project two ways: it cleans your spoken commands through Wisperflow's formatter (fillers, "new line"/"scratch that", spoken emails, your dictionary), and the **DICTATE** button launches/stops the Wisperflow dictation daemon so the hub controls your global push-to-talk typing.
- **Streaming responses** — answers stream token-by-token into the log as the model produces them.
- **Voice, both directions** — native macOS text-to-speech; optional push-to-talk dictation (Whisper); an **always-listening wake word** ("HELIOS …"); and a **back-and-forth conversation mode** where HELIOS speaks a reply and then opens the mic for your next turn automatically — a hands-free exchange. Speech is completion-aware, so it never starts listening until it has actually finished talking (and so never transcribes its own voice).
- **Embedded coding agents** — delegate real work: `have claude fix the failing tests` runs a headless Claude Code session in the focused repo, streams its steps into the agent panel (with DIFF / CONTINUE / STOP), and reads you the result. Cursor's CLI agent works the same way. Commits stay yours: HELIOS never pushes — `push` opens GitHub Desktop — and delegated Claude sessions run with `includeCoAuthoredBy` off, so their commits carry no Claude co-author trailer.
- **In-app settings** — a settings panel (keys, active agent, models, and every toggle) that writes your local config and applies live.
- **A command center for your whole life** — pages, not just repos: HARDWARE PROJECTS, YOUTUBE CHANNEL, CLOTHING LINE (each with voice-managed tasks, notes, links and its own log — the agent gets that page's context), an AGENT OPS page listing your real Claude skills/agents/workflows/MCP servers (`run deep-research in helios` fires one), and `create page <name>` for anything new. The reactor rides along on every page and pulses like a voice while HELIOS speaks.

## Commands

Say or type:

| Command | Does |
|---|---|
| `list projects` | Inventory + how many have uncommitted changes |
| `focus <name>` / `cd <name>` | Set the working project (shell/git run here) |
| `$ <command>` | Run a shell command in the focused project |
| `pull` / `commit <msg>` / `log` / `diff` / `branches` | Git on the focused project |
| `open terminal` | Open a terminal in the focused project (macOS) |
| `open <name>` / `reveal <name>` / `status of <name>` / `test <name>` | Per-project actions |
| `have claude <task>` / `have cursor <task>` | Delegate a coding task to an embedded agent session in the focused project |
| `continue <instruction>` / `stop agent` / `agent status` | Steer the running agent session |
| `push` / `push it` | Open GitHub Desktop on the focused repo to push yourself |
| `prs` / `checks` | Open PRs and latest CI for the focused project (via `gh`) |
| `use voice <name>` / `voices` | Pick the macOS voice HELIOS speaks with |
| `start dictation` / `stop dictation` | Launch/stop Wisperflow dictation |
| `use gemini` / `use claude` / `use echo` | Switch the active agent |
| `go to <page>` / `pages` / `create page <name>` / `delete page <name>` | Navigate and manage command-center pages |
| `add task: <t>` / `done <n>` / `add note: <t>` / `add link: <url>` / `tasks` | Manage the current workspace page |
| `run <skill-or-workflow> [args] in <repo>` | Launch a Claude skill/workflow as an embedded session |
| `where am i`, `help`, `rescan`, `what time is it` | Utilities |
| anything else | Goes to the active AI agent, which can run tools itself |

Click a project in the rail to focus it; double-click to open it.

## Install & run

Requires Python 3.10+.

```bash
git clone https://github.com/hy0ren/helios
cd helios
pip install -r requirements.txt      # PySide6
python -m helios
```

Optional add-ons:

```bash
pip install ".[voice]"               # microphone input: sounddevice + faster-whisper
pip install <path-to>/wisperflow     # enables the Wisperflow formatter + DICTATE button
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
  "conversation": false,
  "active_project": "",
  "agent_shell": true,
  "wisperflow_format": true
}
```

Gemini's free tier (`gemini-flash-latest`) is the cheapest way in. Keys are stored locally and gitignored — they never leave your machine except on the requests you send. Settings saved in-app apply live (agent, keys, streaming, tools); microphone/wake changes take effect on restart.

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
    shell.py            # the terminal surface: run commands + catastrophic-command guard
    tools.py            # tools the agent may call (run_command, git, read_file, search, …)
    loop.py             # provider-agnostic tool-use loop (JSON protocol)
    voice.py            # completion-aware Speaker (TTS) + Whisper mic + wake listener
    converse.py         # back-and-forth conversation controller (speak → listen → repeat)
    dictation.py        # Wisperflow integration: formatter reuse + daemon control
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
python tests/test_hub.py
```

`test_hub` covers the shell surface + catastrophic-command guard, project focus and the `$`/git commands, the agent's `run_command`/`read_file`/`search` tools (including the guard and the `agent_shell` off switch), and the Wisperflow integration (formatter fallback + daemon start/stop with a fake process).

`test_core` covers project scanning + git status, the agent registry, and the command router. `test_agentic` covers the tools, the tool-use loop (driven by a scripted fake agent so it runs offline), and streaming. `test_voice` covers the completion-aware `Speaker` (a superseded utterance cancels its old callback) and the back-and-forth conversation loop, using a fake speaker/ears so it runs without audio. The GUI is verified by launching offscreen and rendering the reactor + full window across every state and code path (streaming display, tool-loop trace, conversation wiring, settings dialog); a real interactive run needs a display, a mic, and (optionally) an API key.

## Roadmap

Shipped: in-app settings, wake word, streaming, the agent tool-use loop (0.2); back-and-forth voice conversation (0.3); and the hub layer — a talk-to terminal (focus + `$` shell + git), agent shell/file/search tools, and Wisperflow integration (0.4). Natural next steps: **barge-in** (interrupt HELIOS mid-sentence — the `Speaker.stop()` hook is already there), streaming shell output into the log, per-project agents, multi-turn memory, and a proper wake-word engine (Porcupine).

## License

MIT
