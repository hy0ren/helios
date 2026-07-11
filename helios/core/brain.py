"""The brain: turn a spoken/typed command into an action.

Built-in commands (list/open/status/test projects, switch agents, time, help)
are handled locally and instantly. Anything else is forwarded to the active AI
agent, with a compact snapshot of your projects as context.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass

from . import projects as projects_mod


@dataclass
class Reply:
    text: str
    level: str = "assistant"   # "assistant" | "system" | "error"
    speak: bool = True


@dataclass
class Action:
    """What to do with a command: answer locally, or hand off to the agent."""
    kind: str                  # "reply" | "agent"
    reply: "Reply | None" = None
    prompt: str = ""
    context: str = ""
    agent: object = None


class Brain:
    def __init__(self, config, registry):
        self.config = config
        self.registry = registry
        self.projects: list[projects_mod.Project] = []

    def refresh_projects(self) -> list[projects_mod.Project]:
        self.projects = projects_mod.scan(self.config.projects_dir)
        return self.projects

    # -- routing ------------------------------------------------------------
    def _local(self, text: str) -> Reply | None:
        """Return a Reply for a built-in command, or None to forward to the agent."""
        low = text.lower()
        for matcher in (
            self._cmd_help, self._cmd_time, self._cmd_agents, self._cmd_switch,
            self._cmd_list, self._cmd_open, self._cmd_reveal, self._cmd_status,
            self._cmd_test, self._cmd_refresh,
        ):
            reply = matcher(text, low)
            if reply is not None:
                return reply
        return None

    def dispatch(self, text: str) -> Action:
        """Decide how to handle a command without executing the agent path.

        The UI uses this so it can stream or run the tool loop; local commands
        come back already answered.
        """
        text = (text or "").strip()
        if not text:
            return Action("reply", reply=Reply("", level="system", speak=False))
        reply = self._local(text)
        if reply is not None:
            return Action("reply", reply=reply)
        return Action("agent", prompt=text, context=self._project_context(),
                      agent=self.registry.current())

    def handle(self, text: str) -> Reply:
        """Synchronous convenience path (used by tests and non-streaming callers)."""
        action = self.dispatch(text)
        if action.kind == "reply":
            return action.reply
        try:
            return Reply(action.agent.ask(action.prompt, action.context))
        except Exception as e:
            return Reply(f"{self.registry.active} agent failed: {e}", level="error")

    # -- built-in commands --------------------------------------------------
    def _cmd_help(self, text, low):
        if low in ("help", "commands", "what can you do", "what can you do?"):
            return Reply(
                "Say: list projects · open <name> · reveal <name> · status of "
                "<name> · test <name> · use gemini/claude/echo · what time is "
                "it. Anything else goes to the active agent.",
                level="system",
            )
        return None

    def _cmd_time(self, text, low):
        if re.search(r"\b(what.?s the time|what time|the time)\b", low):
            return Reply(f"It's {time.strftime('%-I:%M %p')}.")
        return None

    def _cmd_agents(self, text, low):
        if low in ("agents", "list agents", "which agents"):
            names = ", ".join(self.registry.names())
            return Reply(f"Active agent is {self.registry.active}. Available: {names}.",
                         level="system")
        return None

    def _cmd_switch(self, text, low):
        m = re.match(r"(?:use|switch to|connect to|activate)\s+(\w+)", low)
        if m:
            ok, msg = self.registry.switch(m.group(1))
            return Reply(msg, level="system" if ok else "error")
        return None

    def _cmd_list(self, text, low):
        if re.search(r"\b(list|show|what)\b.*\bprojects?\b", low) or low in ("projects", "list projects"):
            if not self.projects:
                self.refresh_projects()
            if not self.projects:
                return Reply("No projects found in your projects folder.", level="system")
            dirty = sum(1 for p in self.projects if p.dirty)
            names = ", ".join(p.name for p in self.projects[:12])
            more = "" if len(self.projects) <= 12 else f" and {len(self.projects) - 12} more"
            return Reply(
                f"{len(self.projects)} projects, {dirty} with uncommitted changes. "
                f"{names}{more}.",
                level="system",
            )
        return None

    def _cmd_open(self, text, low):
        m = re.match(r"(?:open|launch|edit)\s+(.+)", low)
        if m:
            return self._on_project(m.group(1), projects_mod.open_in_editor)
        return None

    def _cmd_reveal(self, text, low):
        m = re.match(r"(?:reveal|show me|find)\s+(.+?)(?:\s+in finder)?$", low)
        if m and "project" not in m.group(1):
            return self._on_project(m.group(1), projects_mod.reveal)
        return None

    def _cmd_status(self, text, low):
        m = re.search(r"(?:status of|status for|state of)\s+(.+)", low) \
            or re.match(r"(.+?)\s+status$", low)
        if m:
            return self._on_project(m.group(1), projects_mod.status, level="system")
        return None

    def _cmd_test(self, text, low):
        m = re.match(r"(?:test|run tests? (?:for|on)|check)\s+(.+)", low)
        if m:
            return self._on_project(m.group(1), projects_mod.run_tests, level="system")
        return None

    def _cmd_refresh(self, text, low):
        if low in ("refresh", "rescan", "reload projects", "scan"):
            self.refresh_projects()
            return Reply(f"Rescanned — {len(self.projects)} projects.", level="system")
        return None

    # -- helpers ------------------------------------------------------------
    def _on_project(self, name, action, level="assistant"):
        if not self.projects:
            self.refresh_projects()
        proj = projects_mod.find(self.projects, name)
        if not proj:
            return Reply(f"I couldn't find a project matching '{name.strip()}'.", level="error")
        return Reply(action(proj), level=level)

    def _project_context(self) -> str:
        if not self.projects:
            return ""
        lines = [f"- {p.name} [{p.status_label}]" for p in self.projects[:30]]
        return "The developer's projects:\n" + "\n".join(lines)
