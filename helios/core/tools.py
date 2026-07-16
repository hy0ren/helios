"""Tools the agent can call to inspect and act on projects.

Each tool is a small function over the brain's project inventory. They're used
two ways: directly by the built-in command router, and by the agent tool-use
loop (see core/loop.py), which lets a model decide to call them itself.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

from . import projects as pj
from . import shell as shell_mod


@dataclass
class Tool:
    name: str
    description: str
    args: dict            # arg_name -> description
    fn: Callable          # (brain, args: dict) -> str


def _need_project(brain, args) -> pj.Project | None:
    name = (args or {}).get("project", "")
    if not brain.projects:
        brain.refresh_projects()
    return pj.find(brain.projects, name)


def _list_projects(brain, args):
    if not brain.projects:
        brain.refresh_projects()
    if not brain.projects:
        return "No projects found."
    return "\n".join(f"{p.name} [{p.status_label}]" for p in brain.projects)


def _status(brain, args):
    p = _need_project(brain, args)
    return pj.status(p) if p else f"No project matching '{args.get('project','')}'."


def _run_tests(brain, args):
    p = _need_project(brain, args)
    return pj.run_tests(p) if p else f"No project matching '{args.get('project','')}'."


def _open(brain, args):
    p = _need_project(brain, args)
    return pj.open_in_editor(p) if p else f"No project matching '{args.get('project','')}'."


def _reveal(brain, args):
    p = _need_project(brain, args)
    return pj.reveal(p) if p else f"No project matching '{args.get('project','')}'."


def _run_command(brain, args):
    cmd = (args or {}).get("command", "").strip()
    if not cmd:
        return "No command given."
    if not getattr(brain.config, "agent_shell", True):
        return "Shell access is disabled for the agent (config: agent_shell)."
    danger = shell_mod.is_dangerous(cmd)
    if danger:
        return f"Refused — that command looks destructive ({danger}). Ask the user to run it themselves."
    proj = pj.find(brain.projects, args["project"]) if args.get("project") else brain.current_project()
    cwd = str(proj.path) if proj else brain.current_cwd()
    code, out, secs = shell_mod.run(cmd, cwd=cwd, timeout=getattr(brain.config, "shell_timeout", 60))
    return shell_mod.summarize(code, out, secs)


def _git(brain, args):
    op = (args or {}).get("op", "").strip().lower()
    proj = _need_project(brain, args) if args.get("project") else brain.current_project()
    if not proj:
        return "No project in focus. Set one first."
    if op == "commit":
        return pj.commit(proj, args.get("message", "update"))
    if op == "push":
        return "HELIOS never pushes — open GitHub Desktop (say 'push it')."
    fn = {"pull": pj.pull, "log": pj.log,
          "diff": pj.diff, "branches": pj.branches, "status": pj.status}.get(op)
    return fn(proj) if fn else f"Unknown git op '{op}'."


def _read_file(brain, args):
    proj = _need_project(brain, args)
    if not proj:
        return f"No project matching '{args.get('project','')}'."
    return pj.read_file(proj, args.get("path", ""))


def _search(brain, args):
    query = (args or {}).get("query", "")
    if not query:
        return "No search query."
    proj = pj.find(brain.projects, args["project"]) if args.get("project") else brain.current_project()
    cwd = str(proj.path) if proj else brain.current_cwd()
    # ripgrep if available, else grep -rn; cap the output.
    import shutil as _sh
    tool = "rg -n --max-count 3" if _sh.which("rg") else "grep -rn"
    code, out, secs = shell_mod.run(f"{tool} {query!r} .", cwd=cwd, timeout=20)
    lines = out.splitlines()[:30]
    return "\n".join(lines) if lines else "No matches."


TOOLS: dict[str, Tool] = {
    "list_projects": Tool(
        "list_projects", "List all projects and their git status.", {}, _list_projects),
    "status": Tool(
        "status", "Show git status for one project.",
        {"project": "project name"}, _status),
    "run_tests": Tool(
        "run_tests", "Detect and run a project's test suite.",
        {"project": "project name"}, _run_tests),
    "open": Tool(
        "open", "Open a project in the editor.",
        {"project": "project name"}, _open),
    "reveal": Tool(
        "reveal", "Reveal a project in the file browser.",
        {"project": "project name"}, _reveal),
    "run_command": Tool(
        "run_command", "Run a shell command in the active (or named) project. "
        "Catastrophic commands are refused.",
        {"command": "shell command", "project": "optional project name"}, _run_command),
    "git": Tool(
        "git", "Run a git operation on the active/named project. "
        "push is refused and redirected to GitHub Desktop.",
        {"op": "pull|push (refused)|commit|log|diff|branches|status",
         "project": "optional project name", "message": "commit message (for commit)"}, _git),
    "read_file": Tool(
        "read_file", "Read a file inside a project.",
        {"project": "project name", "path": "path within the project"}, _read_file),
    "search": Tool(
        "search", "Search a project's code for a string.",
        {"query": "text to find", "project": "optional project name"}, _search),
}


def describe() -> str:
    """Human/model-readable tool catalog for the loop's system prompt."""
    lines = []
    for t in TOOLS.values():
        args = ", ".join(f'"{a}"' for a in t.args) or "none"
        lines.append(f'- {t.name}({args}): {t.description}')
    return "\n".join(lines)


def execute(name: str, args: dict, brain) -> str:
    tool = TOOLS.get(name)
    if not tool:
        return f"Unknown tool '{name}'. Available: {', '.join(TOOLS)}."
    try:
        return tool.fn(brain, args or {})
    except Exception as e:            # a tool failing shouldn't kill the loop
        return f"Tool '{name}' failed: {e}"
