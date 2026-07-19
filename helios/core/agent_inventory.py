"""Scan the user's real Claude Code setup: skills, agents, workflows, MCPs.

Read-only, stdlib-only, and defensive: every section degrades to an empty
list when paths are missing or unreadable, so the Agent Ops page can never
break the app. Results are cached briefly (a scan touches many files).
"""

from __future__ import annotations

import json
import re
import time
from pathlib import Path

_CACHE: dict[str, tuple[float, dict]] = {}
_TTL = 60.0


def _frontmatter(path: Path) -> dict:
    """name/description from a ----fenced frontmatter block; tolerant."""
    out = {}
    try:
        text = path.read_text(errors="replace")
    except OSError:
        return out
    m = re.match(r"\s*---\s*\n(.*?)\n---", text, re.S)
    if not m:
        return out
    for line in m.group(1).splitlines():
        km = re.match(r"(name|description)\s*:\s*(.+)", line.strip())
        if km:
            out[km.group(1)] = km.group(2).strip()
    return out


def _entry(name: str, description: str, group: str = "") -> dict:
    return {"name": name, "description": description, "group": group}


def _scan_skills(home: Path) -> list[dict]:
    """Skills tagged with their source so the UI can fold them into folders.

    `group` is the plugin a skill shipped in (e.g. "vercel", "superpowers"),
    or "personal" for loose skills under ~/.claude/skills. Grouping by source
    is what lets a 28-skill plugin collapse to one clickable folder.
    """
    found = {}
    for skill_md in (home / ".claude/plugins/cache").glob("*/*/*/skills/*/SKILL.md"):
        # cache/<marketplace>/<plugin>/<version>/skills/<skill>/SKILL.md
        plugin = skill_md.relative_to(home / ".claude/plugins/cache").parts[1]
        meta = _frontmatter(skill_md)
        name = meta.get("name") or skill_md.parent.name
        found[name] = _entry(name, meta.get("description", ""), group=plugin)
    for skill_md in (home / ".claude/skills").glob("*/SKILL.md"):
        meta = _frontmatter(skill_md)
        name = meta.get("name") or skill_md.parent.name
        found[name] = _entry(name, meta.get("description", ""), group="personal")
    return sorted(found.values(), key=lambda e: (e["group"], e["name"]))


def _scan_agents(home: Path) -> list[dict]:
    found = {}
    for md in (home / ".claude/agents").glob("*.md"):
        meta = _frontmatter(md)
        name = meta.get("name") or md.stem
        found[name] = _entry(name, meta.get("description", ""))
    return sorted(found.values(), key=lambda e: e["name"])


def _scan_workflows(home: Path) -> list[dict]:
    root = home / ".claude/workflows"
    if not root.is_dir():
        return []
    out = []
    for p in sorted(root.iterdir()):
        if p.name.startswith("."):
            continue
        out.append(_entry(p.stem, ""))
    return out


def _scan_mcps(home: Path) -> list[dict]:
    servers: dict[str, dict] = {}
    for cfg in (home / ".claude.json", home / ".claude/settings.json"):
        try:
            raw = json.loads(cfg.read_text())
        except (OSError, json.JSONDecodeError):
            continue
        for name in (raw.get("mcpServers") or {}):
            servers[name] = _entry(name, "MCP server")
    return sorted(servers.values(), key=lambda e: e["name"])


def scan(home: str | Path | None = None) -> dict:
    root = Path(home) if home else Path.home()
    key = str(root)
    now = time.monotonic()
    hit = _CACHE.get(key)
    if hit and now - hit[0] < _TTL:
        return hit[1]
    result = {
        "skills": _scan_skills(root),
        "agents": _scan_agents(root),
        "workflows": _scan_workflows(root),
        "mcps": _scan_mcps(root),
    }
    _CACHE[key] = (now, result)
    return result
