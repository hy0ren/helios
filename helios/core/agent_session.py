"""Embedded agent sessions: run Claude Code / Cursor headless in a project.

A session spawns the agent CLI in print mode with a machine-readable output
stream, parses its events on a reader thread, and reports them through a
plain callback — Qt-free, so the core stays testable. The window bridges
callbacks to signals.

Safety: sessions run with each CLI's default permission mode. We never pass
--dangerously-skip-permissions or any equivalent bypass flag.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import threading
import time
from dataclasses import dataclass
from typing import Callable


def _claude_cmd(task: str, resume_id: str | None) -> list[str] | None:
    exe = shutil.which("claude")
    if not exe:
        return None
    cmd = [exe, "-p", task, "--output-format", "stream-json", "--verbose"]
    if resume_id:
        cmd += ["--resume", resume_id]
    # Delegated sessions must never leave a Claude co-author trailer on the
    # user's commits — HELIOS's whole git flow assumes Claude never appears
    # as a contributor.
    cmd += ["--settings", '{"includeCoAuthoredBy": false}']
    return cmd


def _cursor_cmd(task: str, resume_id: str | None) -> list[str] | None:
    exe = shutil.which("cursor-agent")
    if not exe:
        return None
    # Verified against `cursor-agent --help` in Task 5 Step 1; adjust flags
    # there if the installed version differs.
    cmd = [exe, "-p", task, "--output-format", "stream-json"]
    if resume_id:
        cmd += ["--resume", resume_id]
    return cmd


def _codex_cmd(task: str, resume_id: str | None) -> list[str] | None:
    return None      # slot: no codex CLI installed yet


def _describe_tool(block: dict) -> str:
    name = block.get("name", "tool")
    inp = block.get("input", {}) or {}
    detail = (inp.get("command") or inp.get("file_path") or inp.get("pattern")
              or inp.get("path") or "")
    detail = str(detail)
    if len(detail) > 80:
        detail = detail[:77] + "…"
    return f"{name}: {detail}" if detail else name


def _parse_stream_json(line: str) -> list[tuple[str, str]]:
    """Parse one line of claude-style stream-json into (kind, text) events.
    Non-JSON lines become plain text so unknown CLIs still show progress."""
    line = line.strip()
    if not line:
        return []
    try:
        data = json.loads(line)
    except json.JSONDecodeError:
        return [("text", line)]
    if not isinstance(data, dict):
        return [("text", line)]
    events: list[tuple[str, str]] = []
    if data.get("session_id"):
        events.append(("session", data["session_id"]))
    t = data.get("type")
    if t == "assistant":
        for block in (data.get("message", {}) or {}).get("content", []) or []:
            if block.get("type") == "tool_use":
                events.append(("step", _describe_tool(block)))
            elif block.get("type") == "text" and block.get("text"):
                events.append(("text", block["text"]))
    elif t == "result":
        events.append(("result", data.get("result") or data.get("error", "")))
    return events


@dataclass
class Provider:
    name: str
    build_cmd: Callable[[str, str | None], "list[str] | None"]
    parse_line: Callable[[str], "list[tuple[str, str]]"]


PROVIDERS: dict[str, Provider] = {
    "claude": Provider("claude", _claude_cmd, _parse_stream_json),
    "cursor": Provider("cursor", _cursor_cmd, _parse_stream_json),
    "codex": Provider("codex", _codex_cmd, _parse_stream_json),
}


class AgentSession:
    """One headless agent run in a project directory. start() spawns the CLI
    and streams parsed events to on_event(kind, text) from a reader thread.
    Terminal events: ("done", final_text) or ("error", message)."""

    def __init__(self, provider_name: str, task: str, cwd: str,
                 on_event: Callable[[str, str], None],
                 spawn=subprocess.Popen, resume_id: str | None = None):
        self.provider_name = provider_name
        self.task = task
        self.cwd = cwd
        self.on_event = on_event
        self.resume_id = resume_id
        self.session_id: str | None = resume_id
        self.started_at = 0.0
        self._spawn = spawn
        self._proc = None
        self._thread: threading.Thread | None = None
        self._stop_requested = False

    @property
    def running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def start(self) -> None:
        provider = PROVIDERS.get(self.provider_name)
        if provider is None:
            self.on_event("error", f"Unknown agent '{self.provider_name}'.")
            return
        cmd = provider.build_cmd(self.task, self.resume_id)
        if cmd is None:
            self.on_event("error",
                          f"The {self.provider_name} CLI isn't installed.")
            return
        self.started_at = time.monotonic()

        def reader():
            final = ""
            try:
                self._proc = self._spawn(
                    cmd, cwd=self.cwd, stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT, text=True, bufsize=1,
                )
            except Exception as e:
                self.on_event("error", f"Couldn't start {self.provider_name}: {e}")
                return
            if self._stop_requested:
                try:
                    self._proc.terminate()
                except Exception:
                    pass
            try:
                for line in self._proc.stdout:
                    for kind, text in provider.parse_line(line):
                        if kind == "session":
                            self.session_id = text
                            continue
                        if kind == "result":
                            final = text
                        self.on_event(kind, text)
                rc = self._proc.wait()
            except Exception as e:
                self.on_event("error", f"{self.provider_name} session failed: {e}")
                return
            if self._stop_requested and rc == -15:
                # We actually terminated it. (A natural success that raced the
                # stop click keeps rc 0 and still reports its real result.)
                self.on_event("stopped", "")
            elif rc not in (0, -15):
                self.on_event("error",
                              f"{self.provider_name} exited with code {rc}.")
            else:
                self.on_event("done", final)

        self._thread = threading.Thread(target=reader, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_requested = True
        proc = self._proc
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass
