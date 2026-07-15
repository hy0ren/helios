"""Read-only GitHub intel via the `gh` CLI (already authenticated).

Everything degrades to empty strings when gh is missing, the repo has no
GitHub remote, or the network is down — the hub must never break offline.
Results are cached briefly so rail refreshes don't hammer the API.
"""

from __future__ import annotations

import json
import time

from .projects import _run

_CACHE: dict[tuple[str, str], tuple[float, str]] = {}
_TTL = 60.0


def _cached(kind: str, path: str, compute) -> str:
    key = (kind, str(path))
    now = time.monotonic()
    hit = _CACHE.get(key)
    if hit and now - hit[0] < _TTL:
        return hit[1]
    value = compute()
    _CACHE[key] = (now, value)
    return value


def _gh_json(args: list[str], path: str, runner) -> list | None:
    run = runner or _run
    code, out = run(["gh", *args], cwd=path, timeout=15)
    if code != 0:
        return None
    try:
        data = json.loads(out)
        return data if isinstance(data, list) else None
    except json.JSONDecodeError:
        return None


def pr_summary(path: str, runner=None) -> str:
    def compute():
        prs = _gh_json(["pr", "list", "--json", "number,title", "--limit", "10"],
                       path, runner)
        if prs is None:
            return ""
        if not prs:
            return "No open PRs."
        items = ", ".join(f"#{p['number']} {p['title']}" for p in prs[:5])
        return f"{len(prs)} open PR{'s' if len(prs) != 1 else ''}: {items}"
    return _cached("prs", path, compute)


def ci_summary(path: str, runner=None) -> str:
    def compute():
        runs = _gh_json(["run", "list", "--limit", "1",
                         "--json", "conclusion,displayTitle,headBranch"],
                        path, runner)
        if not runs:
            return ""
        c = runs[0].get("conclusion") or "in progress"
        word = {"success": "passing", "failure": "failing"}.get(c, c)
        return f"Latest CI ({runs[0].get('displayTitle', 'run')}): {word}."
    return _cached("ci", path, compute)


def badge(path: str, runner=None) -> str:
    def compute():
        bits = []
        prs = _gh_json(["pr", "list", "--json", "number", "--limit", "20"],
                       path, runner)
        if prs:
            bits.append(f"△{len(prs)}")
        runs = _gh_json(["run", "list", "--limit", "1", "--json", "conclusion"],
                        path, runner)
        if runs:
            mark = {"success": "✓", "failure": "✗"}.get(runs[0].get("conclusion"))
            if mark:
                bits.append(mark)
        return "·".join(bits)
    return _cached("badge", path, compute)
