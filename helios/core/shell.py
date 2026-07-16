"""Shell execution — the terminal surface.

`run()` executes a command string (with pipes, &&, etc.) in a working
directory and returns its output. `is_dangerous()` flags catastrophic commands;
it gates the *agent-driven* path (an LLM shouldn't be able to `rm -rf /`), while
commands you type yourself run unrestricted — it's your terminal.
"""

from __future__ import annotations

import subprocess
import time

# Catastrophic patterns we refuse to run on the agent's behalf.
_DANGEROUS = [
    (r"rm\s+(-[a-z]*\s+)*(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\s+(/|~|\*|\$HOME|\.)(\s|$)", "recursive force-delete of a top-level path"),
    (r"\bmkfs(\.\w+)?\b", "filesystem format"),
    (r"\bdd\b.*\bof=/dev/", "raw disk write"),
    (r":\(\)\s*\{.*\|.*&\s*\}", "fork bomb"),
    (r">\s*/dev/(sd|disk|nvme)", "overwrite a block device"),
    (r"\bshutdown\b|\breboot\b|\bhalt\b", "power/reset the machine"),
    (r"\bsudo\b", "privilege escalation"),
    (r"\bchmod\s+-R\s+0*00\b", "strip all permissions recursively"),
    (r"(curl|wget)\s+[^|]*\|\s*(sudo\s+)?(sh|bash|zsh)\b", "pipe a remote script straight into a shell"),
    (r"\bgit\s+push\b", "push — HELIOS never pushes; push from GitHub Desktop"),
]

import re as _re
_DANGEROUS = [(_re.compile(p, _re.IGNORECASE), why) for p, why in _DANGEROUS]


def is_dangerous(cmd: str) -> str | None:
    """Return a reason string if the command looks catastrophic, else None."""
    for pattern, why in _DANGEROUS:
        if pattern.search(cmd):
            return why
    return None


def run(cmd: str, cwd: str | None = None, timeout: int = 60) -> tuple[int, str, float]:
    """Run a shell command. Returns (exit_code, combined_output, seconds)."""
    start = time.monotonic()
    try:
        p = subprocess.run(
            cmd, shell=True, cwd=cwd, capture_output=True, text=True, timeout=timeout,
        )
        out = (p.stdout or "") + (p.stderr or "")
        return p.returncode, out.strip(), time.monotonic() - start
    except subprocess.TimeoutExpired:
        return 124, f"(timed out after {timeout}s)", time.monotonic() - start
    except Exception as e:
        return 1, f"(failed to run: {e})", time.monotonic() - start


def summarize(code: int, out: str, seconds: float, max_lines: int = 20) -> str:
    """Format command output for the log: exit status + a trimmed tail."""
    lines = out.splitlines()
    trimmed = "\n".join(lines[-max_lines:])
    if len(lines) > max_lines:
        trimmed = f"… ({len(lines) - max_lines} earlier lines)\n" + trimmed
    status = "ok" if code == 0 else f"exit {code}"
    head = f"[{status}, {seconds:.1f}s]"
    return f"{head}\n{trimmed}" if trimmed else head
