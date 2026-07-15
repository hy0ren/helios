"""Wisperflow integration.

HELIOS uses your Wisperflow project two ways:

1. Formatting — when you speak a command, HELIOS runs the raw transcript through
   Wisperflow's formatter (fillers removed, "new line"/"scratch that"/spoken
   emails, your custom dictionary) so voice commands come out clean.

2. Daemon — HELIOS can launch and stop the Wisperflow dictation app itself, so
   the hub controls your global push-to-talk dictation (type into any app).

Both degrade gracefully: if Wisperflow isn't importable / installed, formatting
falls back to the raw text and the daemon reports unavailable.
"""

from __future__ import annotations

import shutil
import subprocess
import sys


# --- formatting -----------------------------------------------------------

def formatter_available() -> bool:
    try:
        import wisperflow.formatter  # noqa: F401
        return True
    except Exception:
        return False


def format_transcript(text: str, dictionary: dict | None = None) -> str:
    """Clean a raw transcript with Wisperflow's formatter, if available."""
    if not text:
        return text
    try:
        from wisperflow.formatter import format_transcript as wf_format
        return wf_format(
            text, remove_fillers=True, spoken_commands=True,
            dictionary=dictionary or {},
        )
    except Exception:
        return text


# --- daemon (the Wisperflow dictation app) --------------------------------

def resolve_launch() -> list[str] | None:
    """How to start Wisperflow, or None if it isn't installed."""
    exe = shutil.which("wisperflow")
    if exe:
        return [exe]
    try:
        import wisperflow  # noqa: F401
        return [sys.executable, "-m", "wisperflow"]
    except Exception:
        return None


_AUTO = object()  # default sentinel: auto-detect; None means explicitly unavailable


class DictationDaemon:
    """Starts/stops the Wisperflow dictation process. Injectable launch command
    and spawner keep it testable without actually running Wisperflow."""

    def __init__(self, launch_cmd: list[str] | None = _AUTO, spawn=subprocess.Popen):
        self._launch = resolve_launch() if launch_cmd is _AUTO else launch_cmd
        self._spawn = spawn
        self._proc = None

    @property
    def available(self) -> bool:
        return self._launch is not None

    @property
    def running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def start(self) -> tuple[bool, str]:
        if not self.available:
            return False, "Wisperflow isn't installed. Run: pip install <path-to>/wisperflow"
        if self.running:
            return True, "Dictation is already running."
        try:
            self._proc = self._spawn(self._launch)
        except Exception as e:
            return False, f"Couldn't start Wisperflow: {e}"
        return True, "Wisperflow dictation started — hold its hotkey to type into any app."

    def stop(self) -> tuple[bool, str]:
        if not self.running:
            return False, "Dictation isn't running."
        try:
            self._proc.terminate()
        except Exception:
            pass
        self._proc = None
        return True, "Wisperflow dictation stopped."
