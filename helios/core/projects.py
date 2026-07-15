"""Project inventory: scan the projects directory, read git status, act on them.

Everything here is plain subprocess/filesystem work so it's testable without a
GUI and has no third-party dependencies.
"""

from __future__ import annotations

import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path


@dataclass
class Project:
    name: str
    path: Path
    is_git: bool
    branch: str = ""
    dirty: bool = False        # uncommitted changes present
    ahead: int = 0             # commits ahead of upstream
    error: str = ""

    @property
    def status_label(self) -> str:
        if not self.is_git:
            return "no-git"
        if self.error:
            return "error"
        bits = [self.branch or "?"]
        if self.dirty:
            bits.append("●")       # dirty marker
        if self.ahead:
            bits.append(f"↑{self.ahead}")
        return " ".join(bits)


def _run(args, cwd=None, timeout=8) -> tuple[int, str]:
    try:
        p = subprocess.run(
            args, cwd=cwd, capture_output=True, text=True, timeout=timeout
        )
        return p.returncode, (p.stdout + p.stderr).strip()
    except (subprocess.TimeoutExpired, FileNotFoundError) as e:
        return 1, str(e)


def scan(projects_dir: str) -> list[Project]:
    root = Path(projects_dir).expanduser()
    if not root.is_dir():
        return []
    out: list[Project] = []
    for entry in sorted(root.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_dir() or entry.name.startswith("."):
            continue
        out.append(_inspect(entry))
    return out


def _inspect(path: Path) -> Project:
    is_git = (path / ".git").exists()
    proj = Project(name=path.name, path=path, is_git=is_git)
    if not is_git:
        return proj
    code, branch = _run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=path)
    if code != 0:
        proj.error = "git error"
        return proj
    proj.branch = branch
    _, status = _run(["git", "status", "--porcelain"], cwd=path)
    proj.dirty = bool(status.strip())
    _, ahead = _run(
        ["git", "rev-list", "--count", "@{upstream}..HEAD"], cwd=path
    )
    proj.ahead = int(ahead) if ahead.isdigit() else 0
    return proj


def find(projects: list[Project], name: str) -> Project | None:
    """Fuzzy-match a project by name (case-insensitive, substring)."""
    name = name.strip().lower()
    if not name:
        return None
    for p in projects:                      # exact first
        if p.name.lower() == name:
            return p
    matches = [p for p in projects if name in p.name.lower()]
    return matches[0] if len(matches) == 1 else (matches[0] if matches else None)


# --- actions --------------------------------------------------------------

def status(project: Project) -> str:
    if not project.is_git:
        return f"{project.name} is not a git repository."
    _, out = _run(["git", "status", "--short", "--branch"], cwd=project.path)
    if not out:
        return f"{project.name}: clean working tree."
    return f"{project.name}:\n{out}"


def open_in_editor(project: Project) -> str:
    # Prefer VS Code if present, else reveal in the OS file browser.
    if _run(["code", str(project.path)])[0] == 0:
        return f"Opening {project.name} in your editor."
    return reveal(project)


def reveal(project: Project) -> str:
    opener = "open" if sys.platform == "darwin" else "xdg-open"
    _run([opener, str(project.path)])
    return f"Revealing {project.name}."


def git(project: Project, argv: list[str], timeout: int = 60) -> str:
    if not project.is_git:
        return f"{project.name} is not a git repository."
    code, out = _run(["git", *argv], cwd=project.path, timeout=timeout)
    label = f"{project.name}: git {' '.join(argv)}"
    body = out.strip() or ("(ok)" if code == 0 else f"(exit {code})")
    return f"{label}\n{body}"


def pull(project: Project) -> str:
    return git(project, ["pull", "--ff-only"])


def open_github_desktop(project: Project, runner=None) -> str:
    """Open GitHub Desktop on this repo so the user pushes it themselves.
    HELIOS never runs `git push` — pushes stay under the user's identity."""
    if sys.platform != "darwin":
        return "Opening GitHub Desktop is only wired up for macOS."
    run = runner or _run
    code, _ = run(["open", "-a", "GitHub Desktop", str(project.path)])
    if code != 0:
        return "Couldn't open GitHub Desktop — is it installed?"
    return f"GitHub Desktop opened on {project.name} — push when ready."


def commit(project: Project, message: str) -> str:
    if not project.is_git:
        return f"{project.name} is not a git repository."
    _run(["git", "add", "-A"], cwd=project.path)
    code, out = _run(["git", "commit", "-m", message], cwd=project.path)
    if code != 0 and "nothing to commit" in out.lower():
        return f"{project.name}: nothing to commit."
    return f"{project.name}: committed.\n{out.strip()}"


def log(project: Project, n: int = 10) -> str:
    return git(project, ["log", "--oneline", "-n", str(n)])


def diff(project: Project) -> str:
    return git(project, ["diff", "--stat"])


def branches(project: Project) -> str:
    return git(project, ["branch", "-vv"])


def read_file(project: Project, relpath: str, max_chars: int = 4000) -> str:
    """Read a file inside a project, confined to the project directory."""
    from pathlib import Path
    base = project.path.resolve()
    target = (base / relpath).resolve()
    if not (target == base or base in target.parents):
        return f"Refused: '{relpath}' is outside {project.name}."
    if not target.is_file():
        return f"No file '{relpath}' in {project.name}."
    try:
        text = target.read_text(errors="replace")
    except Exception as e:
        return f"Couldn't read '{relpath}': {e}"
    if len(text) > max_chars:
        text = text[:max_chars] + f"\n… (truncated, {len(text)} chars total)"
    return f"{project.name}/{relpath}:\n{text}"


def run_tests(project: Project) -> str:
    """Detect the project type and run its tests. Returns a short outcome."""
    p = project.path
    if (p / "package.json").exists():
        cmd = ["npm", "test", "--silent"]
    elif (p / "pyproject.toml").exists() or (p / "tests").is_dir():
        cmd = [sys.executable, "-m", "pytest", "-q"]
    else:
        return f"Couldn't detect a test setup for {project.name}."
    code, out = _run(cmd, cwd=p, timeout=180)
    tail = "\n".join(out.splitlines()[-12:])
    verdict = "passed" if code == 0 else "failed"
    return f"Tests for {project.name} {verdict}.\n{tail}"
