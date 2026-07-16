"""HELIOS configuration — a JSON file at ~/.config/helios/config.json."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, asdict, field, fields
from pathlib import Path

CONFIG_DIR = Path.home() / ".config" / "helios"
CONFIG_PATH = CONFIG_DIR / "config.json"


def default_pages() -> list[dict]:
    """The command center's initial pages. kind: command | workspace | agent_ops."""
    return [
        {"slug": "command", "title": "COMMAND", "kind": "command"},
        {"slug": "hardware", "title": "HARDWARE PROJECTS", "kind": "workspace"},
        {"slug": "youtube", "title": "YOUTUBE CHANNEL", "kind": "workspace"},
        {"slug": "clothing", "title": "CLOTHING LINE", "kind": "workspace"},
        {"slug": "agent-ops", "title": "AGENT OPS", "kind": "agent_ops"},
    ]


@dataclass
class Config:
    # Where your projects live. Each subdirectory is treated as a project;
    # git repos get live status.
    projects_dir: str = str(Path.home() / "Documents" / "GitHub")

    # Which agent handles free-form commands: "echo" (offline, no key),
    # "gemini" (free tier), or "claude".
    active_agent: str = "echo"

    # API keys (stored locally). Leave blank to use the offline echo agent.
    gemini_key: str = ""
    anthropic_key: str = ""

    gemini_model: str = "gemini-flash-latest"
    anthropic_model: str = "claude-opus-4-8"

    # TTS voice: "auto" picks the best installed macOS voice (Premium >
    # Enhanced > compact). Download premium voices in System Settings →
    # Accessibility → Spoken Content → Manage Voices, e.g. "Ava (Premium)".
    tts_voice: str = "auto"

    # Speech rate in words/minute (0 = system default, ~175).
    tts_rate: int = 0

    # Speak responses aloud (macOS `say`). Text always shows regardless.
    tts: bool = True

    # Enable microphone dictation (needs the optional voice extras installed).
    voice_input: bool = True

    # Stream agent responses token-by-token into the log as they arrive.
    streaming: bool = True

    # Let the agent call project tools itself (inspect status, run tests, etc.)
    # in a reasoning loop, instead of just answering from a static snapshot.
    tools_enabled: bool = True

    # Always-listening wake word. When on, HELIOS listens continuously and
    # acts on commands that follow the wake phrase. Needs the voice extras.
    wake_word: bool = False
    wake_phrase: str = "helios"

    # Back-and-forth voice conversation: after HELIOS speaks a reply it opens
    # the mic for your next turn automatically. Say a stop phrase to end it.
    # Needs both TTS and the voice extras.
    conversation: bool = False

    # The project you're currently working in (its name). Shell and git
    # commands run here. Set it by voice/text: "focus <project>".
    active_project: str = ""

    # Seconds before a shell command is killed.
    shell_timeout: int = 60

    # Allow the AI agent to run shell commands itself (via its run_command
    # tool). Catastrophic commands are always refused; set False to forbid the
    # agent all shell access. Commands you type yourself are never restricted.
    agent_shell: bool = True

    # Clean spoken commands through your Wisperflow formatter when available.
    wisperflow_format: bool = True

    # Custom dictionary passed to the Wisperflow formatter (fix mis-heard words).
    dictionary: dict = field(default_factory=dict)

    # Command-center pages. Each: {"slug", "title", "kind"} with kind one of
    # command | workspace | agent_ops. Users add workspace pages at runtime
    # ("create page <name>"); command and agent-ops are fixed.
    pages: list = field(default_factory=default_pages)

    # Which page is showing (persisted so HELIOS reopens where you left off).
    active_page: str = "command"

    def path_for(self, name: str) -> str:
        return str(Path(self.projects_dir).expanduser() / name)


def load() -> Config:
    if CONFIG_PATH.exists():
        raw = json.loads(CONFIG_PATH.read_text())
        known = {f.name for f in fields(Config)}
        return Config(**{k: v for k, v in raw.items() if k in known})
    return Config()


def save(config: Config) -> Path:
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    CONFIG_PATH.write_text(json.dumps(asdict(config), indent=2) + "\n")
    return CONFIG_PATH
