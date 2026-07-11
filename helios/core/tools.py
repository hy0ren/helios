"""Tools the agent can call to inspect and act on projects.

Each tool is a small function over the brain's project inventory. They're used
two ways: directly by the built-in command router, and by the agent tool-use
loop (see core/loop.py), which lets a model decide to call them itself.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

from . import projects as pj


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
