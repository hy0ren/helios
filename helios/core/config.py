"""HELIOS configuration — a JSON file at ~/.config/helios/config.json."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, asdict, field, fields
from pathlib import Path

CONFIG_DIR = Path.home() / ".config" / "helios"
CONFIG_PATH = CONFIG_DIR / "config.json"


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
