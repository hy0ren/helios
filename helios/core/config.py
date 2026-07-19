"""HELIOS configuration — a JSON file at ~/.config/helios/config.json."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, asdict, field, fields
from pathlib import Path

CONFIG_DIR = Path.home() / ".config" / "helios"
CONFIG_PATH = CONFIG_DIR / "config.json"


def default_pages() -> list[dict]:
    """The command center's initial pages.

    kind: command | workspace | agent_ops | connections. An optional "group"
    folds a page under a collapsible dock heading (e.g. the Fitness tracks).
    """
    return [
        {"slug": "command", "title": "COMMAND", "kind": "command"},
        # Fitness — a group of training tracks; add more with "+ add track".
        {"slug": "fitness-gym", "title": "GYM", "kind": "workspace", "group": "FITNESS"},
        {"slug": "fitness-triathlon", "title": "TRIATHLON", "kind": "workspace", "group": "FITNESS"},
        {"slug": "roblox", "title": "ROBLOX GAME COMMAND CENTER", "kind": "workspace"},
        {"slug": "software", "title": "SOFTWARE PROJECTS", "kind": "workspace"},
        {"slug": "career", "title": "CAREER", "kind": "workspace"},
        {"slug": "academics", "title": "ACADEMICS", "kind": "workspace"},
        {"slug": "clubs", "title": "CLUBS", "kind": "workspace"},
        {"slug": "research", "title": "RESEARCH", "kind": "workspace"},
        {"slug": "connections", "title": "FRIENDS & CONNECTIONS", "kind": "connections"},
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

    # Whisper model for dictation. Measured on this machine over clean speech:
    #   base  -> 6.2% word error, 0.34x realtime
    #   small ->   0% word error, 0.75x realtime
    # "small" is worth roughly +1.5s on a typical command; drop to "base" if
    # you'd rather have the speed back. "medium"/"large-v3" are far slower.
    whisper_model: str = "small"

    # CTranslate2 compute type. Not a knob to leave on "auto": auto picks int8
    # here, which runs *slower* than float32 on Apple Silicon (1.02x vs 0.75x
    # realtime) for identical accuracy.
    whisper_compute: str = "float32"

    # Beam width for dictation. Measured: beam 5 scores identically to beam 1
    # on this workload and takes 55% longer, so widening it is pure cost.
    whisper_beam: int = 1

    # Stream agent responses token-by-token into the log as they arrive.
    streaming: bool = True

    # Let the agent call project tools itself (inspect status, run tests, etc.)
    # in a reasoning loop, instead of just answering from a static snapshot.
    tools_enabled: bool = True

    # Always-listening wake word. When on, HELIOS listens continuously and
    # acts on commands that follow the wake phrase. Needs the voice extras.
    wake_word: bool = False
    wake_phrase: str = "helios"

    # Let speaking over HELIOS cut it off mid-sentence. Off by default: the
    # detector only fires during gaps in HELIOS's own speech, and its threshold
    # depends on your room, mic gain, and speaker volume. Turn it on and tune
    # barge_in_threshold — raise it if HELIOS interrupts itself, lower it if it
    # talks over you. Works best with headphones (no speaker bleed).
    barge_in: bool = False

    # Mic RMS (0..1) that counts as you talking, judged only while HELIOS is
    # between its own words.
    barge_in_threshold: float = 0.06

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

    # Left dock: whether it's minimized to a thin rail, and which page groups
    # (e.g. "FITNESS") are collapsed shut. Both persist so the dock reopens the
    # way you left it.
    dock_collapsed: bool = False
    dock_groups_collapsed: list = field(default_factory=list)

    # Saved sizes of the resizable panel dividers (QSplitter states), keyed by
    # a stable splitter name and stored base64 so a dragged layout survives a
    # restart. Written debounced as you drag.
    splitter_states: dict = field(default_factory=dict)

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
