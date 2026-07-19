"""The brain: turn a spoken/typed command into an action.

Built-in commands (list/open/status/test projects, switch agents, time, help)
are handled locally and instantly. Anything else is forwarded to the active AI
agent, with a compact snapshot of your projects as context.
"""

from __future__ import annotations

import difflib
import os
import re
import sys
import time
from dataclasses import dataclass

from . import agent_inventory
from . import projects as projects_mod
from . import shell as shell_mod
from . import dictation as dictation_mod
from . import hub_github
from . import workspace as workspace_mod
from . import connections as connections_mod
from . import config as config_mod


@dataclass
class Reply:
    text: str
    level: str = "assistant"   # "assistant" | "system" | "error"
    speak: bool = True


@dataclass
class Action:
    """What to do with a command: answer locally, hand to the chat agent, or
    run an embedded agent session (handled by the window)."""
    kind: str      # "reply" | "agent" | "session" | "session_continue" | "session_stop" |
                   # "session_status" | "page" | "page_created" | "page_deleted"
    reply: "Reply | None" = None
    prompt: str = ""
    context: str = ""
    agent: object = None
    provider: str = ""


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    return slug or "page"


class Brain:
    def __init__(self, config, registry):
        self.config = config
        self.registry = registry
        self.projects: list[projects_mod.Project] = []
        self.active = config.active_project or ""      # active project name
        self.dictation = dictation_mod.DictationDaemon()
        self.workspaces: dict[str, workspace_mod.Workspace] = {}
        self.connections: dict[str, connections_mod.Connections] = {}

    def refresh_projects(self) -> list[projects_mod.Project]:
        self.projects = projects_mod.scan(self.config.projects_dir)
        return self.projects

    # -- active project / working directory ---------------------------------
    def current_project(self) -> projects_mod.Project | None:
        if not self.active:
            return None
        if not self.projects:
            self.refresh_projects()
        return projects_mod.find(self.projects, self.active)

    def current_cwd(self) -> str:
        proj = self.current_project()
        if proj:
            return str(proj.path)
        base = os.path.expanduser(self.config.projects_dir)
        return base if os.path.isdir(base) else os.path.expanduser("~")

    # -- pages ----------------------------------------------------------------
    def page_for(self, slug_or_name: str) -> dict | None:
        want = slug_or_name.strip().lower()
        for p in self.config.pages:
            if p["slug"] == want or p["title"].lower() == want:
                return p
        for p in self.config.pages:      # prefix/substring fallback
            if p["title"].lower().startswith(want) or want in p["slug"]:
                return p
        return None

    def workspace_for(self, slug: str) -> workspace_mod.Workspace:
        if slug not in self.workspaces:
            self.workspaces[slug] = workspace_mod.Workspace(slug)
        return self.workspaces[slug]

    def connections_for(self, slug: str) -> connections_mod.Connections:
        if slug not in self.connections:
            self.connections[slug] = connections_mod.Connections(slug)
        return self.connections[slug]

    def _active_workspace(self):
        page = self.page_for(self.config.active_page or "command")
        if page and page["kind"] == "workspace":
            return page, self.workspace_for(page["slug"])
        return None, None

    # -- routing ------------------------------------------------------------
    def _local(self, text: str) -> "Reply | Action | None":
        """Return a Reply (or Action) for a built-in command, or None to forward
        to the agent."""
        low = text.lower()
        for matcher in (
            self._cmd_help, self._cmd_time, self._cmd_agents, self._cmd_voice, self._cmd_switch,
            self._cmd_pages, self._cmd_workspace, self._cmd_focus, self._cmd_where, self._cmd_dictation,
            self._cmd_terminal, self._cmd_shell, self._cmd_test, self._cmd_git, self._cmd_github,
            self._cmd_list, self._cmd_open, self._cmd_reveal, self._cmd_status,
            self._cmd_refresh,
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
        handled = self._local(text)
        if isinstance(handled, Action):
            return handled
        if handled is not None:
            return Action("reply", reply=handled)
        session = self._session_action(text)
        if session is not None:
            return session
        return Action("agent", prompt=text, context=self._project_context(),
                      agent=self.registry.current())

    def handle(self, text: str) -> Reply:
        """Synchronous convenience path (used by tests and non-streaming callers)."""
        action = self.dispatch(text)
        if action.kind == "reply":
            return action.reply
        if action.kind in ("page", "page_created", "page_deleted"):
            return action.reply
        if action.kind.startswith("session"):
            return Reply("Agent sessions run inside the HELIOS window.",
                         level="system", speak=False)
        try:
            return Reply(action.agent.ask(action.prompt, action.context))
        except Exception as e:
            return Reply(f"{self.registry.active} agent failed: {e}", level="error")

    # -- built-in commands --------------------------------------------------
    def _cmd_help(self, text, low):
        if low in ("help", "commands", "what can you do", "what can you do?"):
            return Reply(
                "Projects: list projects · focus <name> · status/test/open/reveal "
                "<name>. Terminal: '$ <command>' runs in the focused project · "
                "pull · commit <msg> · push (opens GitHub Desktop) · log · diff · branches · open "
                "terminal. Dictation: start/stop dictation (Wisperflow). Agents: "
                "use gemini/claude/echo. Anything else goes to the active agent, "
                "which can run tools itself. Agents at work: have claude/cursor <task> · continue <instruction> · stop agent · agent status."
                " Pages: go to <page> · create page <name> · delete page <name> · pages."
                " On a workspace page: add task: <t> · done <n> · add note: <t> · add link: <url> · tasks.",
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
        # Agent switching only — project focus uses distinct verbs (see _cmd_focus).
        m = re.match(r"(?:use|switch to|connect to|activate)\s+(echo|gemini|claude)\b", low)
        if m:
            ok, msg = self.registry.switch(m.group(1))
            return Reply(msg, level="system" if ok else "error")
        return None

    def _cmd_voice(self, text, low):
        m = re.match(r"(?:use|set)\s+voice\s+(.+)", low)
        if m is None:
            if low in ("voices", "list voices"):
                from . import voice as voice_mod
                names = [v.name for v in voice_mod.installed_voices()
                         if v.lang.startswith("en")]
                return Reply("Installed voices: " + (", ".join(names) or "none found")
                             + ". Premium voices download in System Settings → "
                             "Accessibility → Spoken Content.", level="system")
            return None
        from . import config as config_mod
        from . import voice as voice_mod
        want = m.group(1).strip().lower()
        for v in voice_mod.installed_voices():
            if want in v.name.lower():
                self.config.tts_voice = v.name
                config_mod.save(self.config)
                return Reply(f"Voice set to {v.name}.", level="system")
        return Reply(f"No installed voice matching '{want}'. Say 'voices' to list them.",
                     level="error")

    def create_page(self, title: str, kind: str = "workspace",
                    group: str | None = None) -> tuple[str | None, str]:
        """Add a page to the dock. Returns (slug, "") on success or (None, error).

        Shared by the 'create page' command and the dock's in-group add button,
        so slug generation and the duplicate check live in one place.
        """
        title = title.strip()
        if not title:
            return None, "A page needs a name."
        slug = _slugify(title)
        if self.page_for(slug) or self.page_for(title):
            return None, f"There's already a page called '{title}'."
        page = {"slug": slug, "title": title.upper(), "kind": kind}
        if group:
            page["group"] = group
        self.config.pages.append(page)
        config_mod.save(self.config)
        return slug, ""

    # -- pages ----------------------------------------------------------------
    def _cmd_pages(self, text, low):
        if low in ("pages", "list pages"):
            names = ", ".join(p["title"] for p in self.config.pages)
            return Reply(f"Pages: {names}.", level="system")

        m = re.match(r"create\s+page\s+(.+)", text, re.I)
        if m:
            title = m.group(1).strip()
            slug = _slugify(title)
            if self.page_for(slug) or self.page_for(title):
                return Reply(f"There's already a page called '{title}'.", level="error")
            self.config.pages.append(
                {"slug": slug, "title": title.upper(), "kind": "workspace"})
            config_mod.save(self.config)
            return Action("page_created", prompt=slug,
                          reply=Reply(f"Created the {title} page.", level="system"))

        m = re.match(r"delete\s+page\s+(.+?)(\s+confirm)?$", text, re.I)
        if m:
            page = self.page_for(m.group(1))
            if not page:
                return Reply(f"No page matching '{m.group(1).strip()}'.", level="error")
            if page["kind"] != "workspace":
                return Reply(f"{page['title']} is a built-in page — it can't be deleted.",
                             level="error")
            if not m.group(2):
                return Reply(f"That deletes the {page['title']} page and its dock entry "
                             f"(its saved tasks stay on disk). Say 'delete page "
                             f"{page['title'].lower()} confirm' to proceed.", level="system")
            self.config.pages = [p for p in self.config.pages if p["slug"] != page["slug"]]
            if self.config.active_page == page["slug"]:
                self.config.active_page = "command"
            config_mod.save(self.config)
            return Action("page_deleted", prompt=page["slug"],
                          reply=Reply(f"Deleted the {page['title']} page.", level="system"))

        # navigation: "page <x>", "<x> page", "go to <x>". When the phrasing
        # names "page" explicitly, the page always wins; for the ambiguous
        # verbs (go to / switch to / show), a real project of that name wins
        # so pages can't shadow repos like ~/GitHub/hardware.
        explicit = low.startswith("page ") or low.endswith(" page")
        m = (re.match(r"page\s+(.+)", low)
             or re.match(r"(?:go to|switch to|show)\s+(.+?)(?:\s+page)?$", low)
             or re.match(r"(.+?)\s+page$", low))
        if m:
            target = m.group(1).strip()
            if not explicit:
                if not self.projects:
                    self.refresh_projects()
                proj = projects_mod.find(self.projects, target)
                if proj:
                    if low.startswith("go to"):
                        return None      # _cmd_focus handles go-to natively
                    # switch to / show: no downstream matcher takes these
                    # verbs, so focus the project right here.
                    self.active = proj.name
                    return Reply(f"Now working in {proj.name} ({proj.status_label}).",
                                 level="system")
            page = self.page_for(target)
            if page:
                self.config.active_page = page["slug"]
                config_mod.save(self.config)
                return Action("page", prompt=page["slug"],
                              reply=Reply(f"{page['title']} page.", level="system", speak=False))
        return None

    def _cmd_workspace(self, text, low):
        page, ws = self._active_workspace()
        if ws is None:
            return None

        m = re.match(r"add\s+task[:,]?\s+(.+)", text, re.I)
        if m:
            n = ws.add_task(m.group(1))
            return Reply(f"Task {n}: {m.group(1).strip()} — added to {page['title']}.",
                         level="system")
        m = re.match(r"(?:done|check|complete)\s+(\d+)$", low)
        if m:
            n = int(m.group(1))
            if not ws.set_done(n, True):
                return Reply(f"There's no task {n} on {page['title']}.", level="error")
            return Reply(f"Done: {ws.tasks[n - 1]['text']}.", level="system")
        m = re.match(r"(?:undone|uncheck|reopen)\s+(\d+)$", low)
        if m:
            n = int(m.group(1))
            if not ws.set_done(n, False):
                return Reply(f"There's no task {n} on {page['title']}.", level="error")
            return Reply(f"Reopened: {ws.tasks[n - 1]['text']}.", level="system")
        m = re.match(r"remove\s+task\s+(\d+)$", low)
        if m:
            n = int(m.group(1))
            if not ws.remove_task(n):
                return Reply(f"There's no task {n} on {page['title']}.", level="error")
            return Reply(f"Removed task {n}.", level="system")
        m = re.match(r"add\s+note[:,]?\s+(.+)", text, re.I)
        if m:
            ws.add_note(m.group(1))
            return Reply(f"Note added to {page['title']}.", level="system")
        m = re.match(r"add\s+link[:,]?\s+(\S+)(?:\s+(.+))?", text, re.I)
        if m:
            # Voice dictation ends sentences with punctuation — don't let a
            # trailing "." ride into the URL.
            url = m.group(1).rstrip(".,;")
            ws.add_link(url, m.group(2) or "")
            return Reply(f"Link added to {page['title']}: {url}.", level="system")
        if low == "tasks":
            if not ws.tasks:
                return Reply(f"No tasks on {page['title']} yet — say 'add task: …'.",
                             level="system")
            lines = [f"{i}. {'✓ ' if t['done'] else ''}{t['text']}"
                     for i, t in enumerate(ws.tasks, 1)]
            return Reply(f"{page['title']} tasks:\n" + "\n".join(lines), level="system")
        return None

    # -- hub: active project ------------------------------------------------
    def _cmd_focus(self, text, low):
        m = re.match(r"(?:focus(?: on)?|cd|work on|go to)\s+(.+)", low)
        if not m:
            return None
        if not self.projects:
            self.refresh_projects()
        proj = projects_mod.find(self.projects, m.group(1))
        if not proj:
            return Reply(f"No project matching '{m.group(1).strip()}'.", level="error")
        self.active = proj.name
        return Reply(f"Now working in {proj.name} ({proj.status_label}).", level="system")

    def _cmd_where(self, text, low):
        if low in ("where", "where am i", "pwd", "current project", "what am i working on"):
            proj = self.current_project()
            if proj:
                return Reply(f"You're in {proj.name} — {self.current_cwd()}.", level="system")
            return Reply("No active project. Say 'focus <name>' to set one.", level="system")
        return None

    # -- hub: shell / terminal ----------------------------------------------
    def _cmd_shell(self, text, low):
        m = re.match(r"^\s*[$>]\s*(.+)", text) or re.match(r"^(?:exec|shell|sh)\s+(.+)", text, re.I)
        if not m:
            return None
        cmd = m.group(1).strip()
        code, out, secs = shell_mod.run(cmd, cwd=self.current_cwd(), timeout=self.config.shell_timeout)
        where = self.active or "projects folder"
        body = shell_mod.summarize(code, out, secs)
        return Reply(f"$ {cmd}   ({where})\n{body}", level="system", speak=False)

    def _cmd_terminal(self, text, low):
        if low in ("open terminal", "terminal", "terminal here", "open a terminal"):
            cwd = self.current_cwd()
            if sys.platform == "darwin":
                shell_mod.run(f"open -a Terminal {cwd!r}")
                return Reply(f"Opened Terminal in {cwd}.", level="system")
            return Reply("Opening a terminal is only wired up for macOS right now.", level="system")
        return None

    # -- hub: git shortcuts (operate on the active project) -----------------
    def _cmd_git(self, text, low):
        m = re.match(r"(?:commit|save)\s+(.+)", text, re.I)
        if m:
            proj = self.current_project()
            if not proj:
                return Reply("Focus a project first (say 'focus <name>').", level="error")
            return Reply(projects_mod.commit(proj, m.group(1).strip()), level="system", speak=False)

        if low in ("push", "push it", "open desktop", "open github desktop"):
            proj = self.current_project()
            if not proj:
                return Reply("Focus a project first (say 'focus <name>').", level="error")
            return Reply(projects_mod.open_github_desktop(proj), level="system")

        m = re.match(r"(?:git\s+)?(pull|diff|branches?|log)(?:\s+(.+))?$", low)
        if m:
            op, target = m.group(1), m.group(2)
            # For log/diff/branches without context, let the agent handle it.
            if not target and not self.active and op in ("log", "diff", "branch", "branches"):
                return None
            proj = projects_mod.find(self.projects, target) if target else self.current_project()
            if not proj:
                return Reply("Focus a project first (say 'focus <name>').", level="error")
            fn = {"pull": projects_mod.pull,
                  "diff": projects_mod.diff, "log": projects_mod.log,
                  "branch": projects_mod.branches, "branches": projects_mod.branches}[op]
            return Reply(fn(proj), level="system", speak=False)
        return None

    def _cmd_github(self, text, low):
        if low in ("prs", "pull requests", "open prs", "any prs"):
            proj = self.current_project()
            if not proj:
                return Reply("Focus a project first (say 'focus <name>').", level="error")
            s = hub_github.pr_summary(str(proj.path))
            return Reply(s or f"Couldn't reach GitHub for {proj.name}.", level="system")
        if low in ("checks", "ci", "ci status", "build status"):
            proj = self.current_project()
            if not proj:
                return Reply("Focus a project first (say 'focus <name>').", level="error")
            s = hub_github.ci_summary(str(proj.path))
            return Reply(s or f"No CI runs found for {proj.name}.", level="system")
        return None

    # -- hub: Wisperflow dictation daemon -----------------------------------
    def _cmd_dictation(self, text, low):
        if low in ("start dictation", "dictate", "begin dictation", "start wisperflow"):
            ok, msg = self.dictation.start()
            return Reply(msg, level="system" if ok else "error")
        if low in ("stop dictation", "end dictation", "stop wisperflow"):
            ok, msg = self.dictation.stop()
            return Reply(msg, level="system")
        return None

    # -- embedded agent sessions (executed by the window) --------------------
    def _run_ops_action(self, text: str) -> "Action | None":
        m = re.match(r"run\s+(?!tests?\b)([\w:-]+)(.*)$", text.strip(), re.I)
        if not m:
            return None
        name, rest = m.group(1), (m.group(2) or "").strip()
        target = None
        pm = re.match(r"(.*?)\s*\bin\s+([\w.-]+)$", rest)
        if pm:
            rest, target = pm.group(1).strip(), pm.group(2)
        inventory = agent_inventory.scan()
        known = [e["name"] for e in inventory["skills"] + inventory["workflows"]]
        if name not in known:
            close = difflib.get_close_matches(name, known, n=3, cutoff=0.75)
            if close:
                return Action("reply", reply=Reply(
                    f"No tool called '{name}'. Did you mean: {', '.join(close)}?",
                    level="error"))
            return None                      # not an ops launch — fall through
        if target:
            if not self.projects:
                self.refresh_projects()
            proj = projects_mod.find(self.projects, target)
            if proj:
                self.active = proj.name
            else:
                # "in <word>" didn't name a repo — it was part of the topic
                # ("…trends in fashion"). Keep it in the prompt instead.
                rest = f"{rest} in {target}".strip()
        if not self.current_project():
            return Action("reply", reply=Reply(
                "Focus a project first (say 'focus <name>' or add 'in <project>').",
                level="error"))
        prompt = f"/{name} {rest}".strip()
        return Action("session", provider="claude", prompt=prompt)

    def _session_action(self, text: str) -> "Action | None":
        ops = self._run_ops_action(text)
        if ops is not None:
            return ops
        low = text.lower().strip()
        if low in ("stop agent", "stop the agent", "cancel agent"):
            return Action("session_stop")
        if low in ("agent status", "session status", "what's the agent doing",
                   "whats the agent doing"):
            return Action("session_status")
        m = re.match(r"continue[,:]?\s+(.+)", text, re.I)
        if m:
            return Action("session_continue", prompt=m.group(1).strip())
        m = re.match(
            r"(?:have|tell|ask|get)\s+(claude|cursor|codex)\s+(?:to\s+)?(.+)",
            text, re.I)
        if m:
            if not self.current_project():
                return Action("reply", reply=Reply(
                    "Focus a project first so the agent knows where to work "
                    "(say 'focus <name>').", level="error"))
            return Action("session", provider=m.group(1).lower(),
                          prompt=m.group(2).strip())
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
        if m and m.group(1).lower() not in ("agent", "session"):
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
        page, ws = self._active_workspace()
        if ws is not None:
            open_tasks = [t["text"] for t in ws.tasks if not t["done"]]
            parts = [f"The user is on their {page['title']} page (a non-coding "
                     f"personal project workspace). Help with THIS project."]
            if open_tasks:
                parts.append("Open tasks:\n" + "\n".join(f"- {t}" for t in open_tasks))
            if ws.notes:
                parts.append("Notes:\n" + "\n".join(f"- {n}" for n in ws.notes))
            return "\n\n".join(parts)
        parts = []
        if self.active:
            parts.append(f"Active project: {self.active} (working dir: {self.current_cwd()}).")
        if self.projects:
            lines = [f"- {p.name} [{p.status_label}]" for p in self.projects[:30]]
            parts.append("The developer's projects:\n" + "\n".join(lines))
        return "\n\n".join(parts)
