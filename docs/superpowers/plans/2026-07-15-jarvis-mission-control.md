# HELIOS Mission Control Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn HELIOS into a Jarvis-style mission control: embedded Claude Code / Cursor agent sessions, commit-local/push-via-GitHub-Desktop git flow, PR/CI intel via `gh`, Apple Premium voice picker, and a four-panel mission-control layout.

**Architecture:** Core stays Qt-free (stdlib + threads + callbacks, same pattern as `Speaker`/`DictationDaemon`); the window bridges callbacks to Qt signals. Agent sessions are headless CLI subprocesses (`claude -p --output-format stream-json`, `cursor-agent`) parsed by a provider table. GitHub data is read-only through the already-authenticated `gh` CLI.

**Tech Stack:** Python 3.10+ (venv is 3.14), PySide6, pytest, macOS `say`, `claude` CLI 2.1.210, `cursor-agent`, `gh`.

**Spec:** `docs/superpowers/specs/2026-07-15-jarvis-mission-control-design.md`

## Global Constraints

- Repo: `/Users/danielmastick/Documents/GitHub/helios`, branch `master`. Test command: `.venv/bin/python -m pytest tests/ -q`.
- `helios/core/*` must remain importable without PySide6 (stdlib only; threads + callbacks, no Qt).
- Never pass `--dangerously-skip-permissions` (or any equivalent) to an agent CLI.
- HELIOS never runs `git push` in any code path. "push" opens GitHub Desktop.
- No commit message may contain a `Co-Authored-By` trailer (the user's contributor history must stay clean). This applies to commits HELIOS makes at runtime AND to the commits you, the implementer, make for this plan.
- All `gh` usage is read-only (`gh pr list`, `gh run list` only).
- One live agent session at a time (v1).
- New config fields must default so existing config.json files load unchanged.

---

### Task 1: Voice inventory + Speaker voice/rate (core)

**Files:**
- Modify: `helios/core/voice.py` (add after `tts_available`, ~line 22)
- Modify: `helios/core/config.py` (Config dataclass, after `anthropic_model` ~line 29)
- Test: `tests/test_voice.py` (append)

**Interfaces:**
- Produces: `voice.Voice` dataclass (`name: str, lang: str, quality: str`), `voice.parse_voices(raw: str) -> list[Voice]`, `voice.installed_voices() -> list[Voice]`, `voice.best_voice(voices: list[Voice]) -> str`, `Speaker(voice="Daniel", rate=0)` with `.voice`/`.rate` attributes; `Config.tts_voice: str = "auto"`, `Config.tts_rate: int = 0`.

- [ ] **Step 1: Write the failing tests** (append to `tests/test_voice.py`)

```python
SAY_V_SAMPLE = (
    "Ava (Premium)       en_US    # Hello! My name is Ava.\n"
    "Evan (Enhanced)     en_US    # Hello! My name is Evan.\n"
    "Albert              en_US    # Hello! My name is Albert.\n"
    "Daniel              en_GB    # Hello! My name is Daniel.\n"
    "Eddy (English (UK)) en_GB    # Hello! My name is Eddy.\n"
)


def test_parse_voices_reads_name_lang_quality():
    voices = voice_mod.parse_voices(SAY_V_SAMPLE)
    names = [v.name for v in voices]
    assert "Ava (Premium)" in names and "Daniel" in names
    ava = next(v for v in voices if v.name == "Ava (Premium)")
    assert ava.lang == "en_US" and ava.quality == "premium"
    evan = next(v for v in voices if v.name == "Evan (Enhanced)")
    assert evan.quality == "enhanced"
    albert = next(v for v in voices if v.name == "Albert")
    assert albert.quality == "compact"


def test_best_voice_prefers_premium_then_enhanced():
    voices = voice_mod.parse_voices(SAY_V_SAMPLE)
    assert voice_mod.best_voice(voices) == "Ava (Premium)"
    no_premium = [v for v in voices if v.quality != "premium"]
    assert voice_mod.best_voice(no_premium) == "Evan (Enhanced)"


def test_best_voice_compact_fallback_keeps_daniel():
    compacts = [v for v in voice_mod.parse_voices(SAY_V_SAMPLE) if v.quality == "compact"]
    assert voice_mod.best_voice(compacts) == "Daniel"
    assert voice_mod.best_voice([]) == "Daniel"


def test_speaker_carries_voice_and_rate():
    s = voice_mod.Speaker(voice="Ava (Premium)", rate=190)
    assert s.voice == "Ava (Premium)" and s.rate == 190
    assert voice_mod.Speaker().rate == 0
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_voice.py -q`
Expected: FAIL — `AttributeError: module 'helios.core.voice' has no attribute 'parse_voices'`

- [ ] **Step 3: Implement** — in `helios/core/voice.py` add below `tts_available()`:

```python
import re
from dataclasses import dataclass


@dataclass
class Voice:
    name: str
    lang: str
    quality: str          # "premium" | "enhanced" | "compact"


_QUALITY_RANK = {"premium": 2, "enhanced": 1, "compact": 0}


def parse_voices(raw: str) -> list[Voice]:
    """Parse `say -v ?` output into Voice entries."""
    out: list[Voice] = []
    for line in raw.splitlines():
        m = re.match(r"(.+?)\s{2,}([a-z]{2}_[A-Z]{2})\s+#", line)
        if not m:
            continue
        name = m.group(1).strip()
        low = name.lower()
        quality = ("premium" if "premium" in low
                   else "enhanced" if "enhanced" in low else "compact")
        out.append(Voice(name=name, lang=m.group(2), quality=quality))
    return out


def installed_voices() -> list[Voice]:
    if not tts_available():
        return []
    try:
        p = subprocess.run(["say", "-v", "?"], capture_output=True, text=True, timeout=10)
        return parse_voices(p.stdout)
    except Exception:
        return []


def best_voice(voices: list[Voice]) -> str:
    """Best installed voice: premium > enhanced > compact; prefer en_US; keep
    Daniel as the compact-tier default so the classic voice never regresses."""
    english = [v for v in voices if v.lang.startswith("en")]
    pool = english or list(voices)
    if not pool:
        return "Daniel"
    pool.sort(key=lambda v: (-_QUALITY_RANK[v.quality], v.lang != "en_US", v.name))
    if _QUALITY_RANK[pool[0].quality] == 0 and any(v.name == "Daniel" for v in pool):
        return "Daniel"
    return pool[0].name
```

Then update `Speaker.__init__` and its `say` invocation:

```python
    def __init__(self, voice: str = "Daniel", rate: int = 0):
        self.voice = voice
        self.rate = rate
        self.available = tts_available()
        self._proc = None
        self._token = 0
        self._lock = threading.Lock()
```

and inside `Speaker.speak`'s `run()`, replace the Popen line:

```python
                    cmd = ["say", "-v", self.voice]
                    if self.rate:
                        cmd += ["-r", str(self.rate)]
                    proc = subprocess.Popen(cmd + [text])
```

In `helios/core/config.py`, add to the Config dataclass after `anthropic_model`:

```python
    # TTS voice: "auto" picks the best installed macOS voice (Premium >
    # Enhanced > compact). Download premium voices in System Settings →
    # Accessibility → Spoken Content → Manage Voices, e.g. "Ava (Premium)".
    tts_voice: str = "auto"

    # Speech rate in words/minute (0 = system default, ~175).
    tts_rate: int = 0
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass (28 existing + 4 new)

- [ ] **Step 5: Commit**

```bash
git add helios/core/voice.py helios/core/config.py tests/test_voice.py
git commit -m "feat(voice): voice inventory, premium ranking, Speaker voice/rate"
```

---

### Task 2: Voice wiring — brain command, window, settings picker

**Files:**
- Modify: `helios/core/brain.py` (matcher list ~line 69; new method after `_cmd_switch`)
- Modify: `helios/ui/window.py:58` (Speaker construction)
- Modify: `helios/ui/settings.py` (form + `_save`)
- Test: `tests/test_hub.py` (append)

**Interfaces:**
- Consumes: `voice.installed_voices()`, `voice.best_voice()`, `Config.tts_voice`, `Config.tts_rate` (Task 1).
- Produces: brain command `use voice <name>` → `Reply`; `MainWindow._resolve_voice() -> str`.

- [ ] **Step 1: Write the failing test** (append to `tests/test_hub.py`; use the existing `_brain(...)` helper in that file)

```python
def test_use_voice_command_sets_config(monkeypatch):
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        import helios.core.voice as voice_mod2
        monkeypatch.setattr(
            voice_mod2, "installed_voices",
            lambda: voice_mod2.parse_voices(
                "Ava (Premium)       en_US    # Hello! My name is Ava.\n"
                "Daniel              en_GB    # Hello! My name is Daniel.\n"),
        )
        monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
        r = b.handle("use voice ava")
        assert "Ava (Premium)" in r.text
        assert b.config.tts_voice == "Ava (Premium)"
        r = b.handle("use voice robotron")
        assert r.level == "error"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/python -m pytest tests/test_hub.py -q`
Expected: FAIL — "use voice ava" falls through to the echo agent, no config change.

- [ ] **Step 3: Implement** — in `helios/core/brain.py` add `self._cmd_voice` to the matcher tuple in `_local` (before `self._cmd_switch`), and add the method after `_cmd_switch`:

```python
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
```

In `helios/ui/window.py` replace line 58 `self.speaker = voice_mod.Speaker()` with:

```python
        self.speaker = voice_mod.Speaker(voice=self._resolve_voice(),
                                         rate=config.tts_rate)
```

and add the helper method (near `_voice_reply`):

```python
    def _resolve_voice(self) -> str:
        if self.config.tts_voice and self.config.tts_voice != "auto":
            return self.config.tts_voice
        return voice_mod.best_voice(voice_mod.installed_voices())
```

Also in `__init__`, after `self._log("HELIOS", "online.", "system")`, add the one-time premium nudge:

```python
        voices = voice_mod.installed_voices()
        if voices and all(v.quality == "compact" for v in voices):
            self._log("HELIOS", "Tip: download a Premium voice (System Settings → "
                      "Accessibility → Spoken Content → Manage Voices, e.g. 'Ava "
                      "(Premium)') and I'll use it automatically.", "system")
```

In `helios/ui/settings.py` `_build()`, after the `anthropic_model` row:

```python
        from ..core import voice as voice_mod
        self.tts_voice = QComboBox()
        self.tts_voice.addItem("auto")
        for v in voice_mod.installed_voices():
            if v.lang.startswith("en"):
                self.tts_voice.addItem(v.name)
        self.tts_voice.setCurrentText(self.config.tts_voice or "auto")
        form.addRow("Voice", self.tts_voice)

        self.tts_rate = QLineEdit(str(self.config.tts_rate or 0))
        self.tts_rate.setPlaceholderText("words/min, 0 = default")
        form.addRow("Speech rate", self.tts_rate)
```

and in `_save()` before `config_mod.save`:

```python
        self.config.tts_voice = self.tts_voice.currentText() or "auto"
        try:
            self.config.tts_rate = max(0, int(self.tts_rate.text().strip() or "0"))
        except ValueError:
            self.config.tts_rate = 0
```

- [ ] **Step 4: Run tests, then launch to verify**

Run: `.venv/bin/python -m pytest tests/ -q` — expected: all pass.
Run: `.venv/bin/python -m helios` (background, check log) — expected: starts clean; telemetry shows the premium-voice tip (this machine has only compact voices); Settings dialog shows Voice + Speech rate rows. Quit the app.

- [ ] **Step 5: Commit**

```bash
git add helios/core/brain.py helios/ui/window.py helios/ui/settings.py tests/test_hub.py
git commit -m "feat(voice): use-voice command, auto premium voice, settings picker"
```

---

### Task 3: Git flow — push opens GitHub Desktop; commit stays clean

**Files:**
- Modify: `helios/core/projects.py` (replace `push`, add `open_github_desktop`)
- Modify: `helios/core/brain.py` (`_cmd_git` ~line 190, help text)
- Test: `tests/test_hub.py` (append)

**Interfaces:**
- Produces: `projects.open_github_desktop(project, runner=None) -> str`; brain commands `push` / `push it` / `open desktop` → open GitHub Desktop; `projects.push` is DELETED (grep confirms only `brain.py` referenced it).

- [ ] **Step 1: Write the failing tests** (append to `tests/test_hub.py`)

```python
def test_commit_has_no_coauthor_and_local_author():
    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(tmp) / "demo"
        repo.mkdir()
        subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
        subprocess.run(["git", "config", "user.name", "Akiho"], cwd=repo, check=True)
        subprocess.run(["git", "config", "user.email", "a@example.com"], cwd=repo, check=True)
        (repo / "x.txt").write_text("hi")
        proj = projects_mod.Project(name="demo", path=repo, is_git=True)
        out = projects_mod.commit(proj, "first pass")
        assert "committed" in out
        show = subprocess.run(["git", "log", "-1", "--format=%an|%B"], cwd=repo,
                              capture_output=True, text=True).stdout
        assert show.startswith("Akiho|")
        assert "Co-Authored-By" not in show


def test_push_opens_github_desktop_not_git_push():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        (Path(tmp) / "demo").mkdir()
        b.refresh_projects()
        b.active = "demo"
        calls = []
        import helios.core.projects as projects_mod2
        orig = projects_mod2.open_github_desktop
        projects_mod2.open_github_desktop = (
            lambda proj, runner=None: calls.append(proj.name) or "GitHub Desktop opened on demo — push when ready.")
        try:
            r = b.handle("push it")
            assert calls == ["demo"]
            assert "GitHub Desktop" in r.text
            assert b.handle("push").text == r.text and calls == ["demo", "demo"]
        finally:
            projects_mod2.open_github_desktop = orig
```

(`test_hub.py` already imports `subprocess`, `tempfile`, `Path`, and `_brain`; add `from helios.core import projects as projects_mod` to its imports for these tests.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_hub.py -q`
Expected: `test_push_opens_github_desktop_not_git_push` FAILS (`open_github_desktop` doesn't exist); the commit test may already pass — that's fine, it pins the no-co-author guarantee.

- [ ] **Step 3: Implement** — in `helios/core/projects.py` replace the `push` function with:

```python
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
```

In `helios/core/brain.py` `_cmd_git`, replace the pull/push regex block: change the pattern to
`r"(?:git\s+)?(pull|diff|branches?|log)(?:\s+(.+))?$"` (drop `push`), remove `"push": projects_mod.push` from the `fn` map, and add ABOVE that block:

```python
        if low in ("push", "push it", "open desktop", "open github desktop"):
            proj = self.current_project()
            if not proj:
                return Reply("Focus a project first (say 'focus <name>').", level="error")
            return Reply(projects_mod.open_github_desktop(proj), level="system")
```

Update `_cmd_help`'s text: change "pull · push · commit <msg>" to "pull · commit <msg> · push (opens GitHub Desktop)".

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add helios/core/projects.py helios/core/brain.py tests/test_hub.py
git commit -m "feat(git): push opens GitHub Desktop; pin clean commit authorship"
```

---

### Task 4: GitHub intel — `helios/core/hub_github.py` + prs/checks commands

**Files:**
- Create: `helios/core/hub_github.py`
- Modify: `helios/core/brain.py` (matcher list + new `_cmd_github` after `_cmd_git`)
- Test: `tests/test_hub_github.py` (new)

**Interfaces:**
- Produces: `hub_github.pr_summary(path, runner=None) -> str` ("2 open PRs: #12 Fix reactor…, #9 …" or "no open PRs" or "" on failure), `hub_github.ci_summary(path, runner=None) -> str`, `hub_github.badge(path, runner=None) -> str` ("△2" / "△2·✓" / "✓" / "✗" / ""), all cached 60s per path. `runner` signature matches `projects._run`: `runner(args, cwd=None, timeout=8) -> (code, output)`.
- Consumes: nothing new.

- [ ] **Step 1: Write the failing tests** (`tests/test_hub_github.py`)

```python
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import helios.core.hub_github as gh_mod


def fake_runner(responses):
    calls = []
    def run(args, cwd=None, timeout=8):
        calls.append(args)
        for key, (code, out) in responses.items():
            if key in " ".join(args):
                return code, out
        return 1, "no match"
    return run, calls


def setup_function(_fn):
    gh_mod._CACHE.clear()


def test_pr_summary_lists_open_prs():
    run, _ = fake_runner({
        "pr list": (0, '[{"number":12,"title":"Fix reactor glow"},{"number":9,"title":"Add badges"}]'),
    })
    s = gh_mod.pr_summary("/tmp/x", runner=run)
    assert "2 open" in s and "#12" in s and "Fix reactor glow" in s


def test_pr_summary_handles_none_and_errors():
    run, _ = fake_runner({"pr list": (0, "[]")})
    assert "no open" in gh_mod.pr_summary("/tmp/x", runner=run).lower()
    bad, _ = fake_runner({})
    assert gh_mod.pr_summary("/tmp/y", runner=bad) == ""


def test_ci_summary_reads_latest_run():
    run, _ = fake_runner({
        "run list": (0, '[{"conclusion":"success","displayTitle":"CI","headBranch":"main"}]'),
    })
    assert "passing" in gh_mod.ci_summary("/tmp/x", runner=run).lower()
    fail, _ = fake_runner({
        "run list": (0, '[{"conclusion":"failure","displayTitle":"CI","headBranch":"main"}]'),
    })
    assert "failing" in gh_mod.ci_summary("/tmp/z", runner=fail).lower()


def test_badge_combines_prs_and_ci():
    run, _ = fake_runner({
        "pr list": (0, '[{"number":1,"title":"t"}]'),
        "run list": (0, '[{"conclusion":"success"}]'),
    })
    assert gh_mod.badge("/tmp/x", runner=run) == "△1·✓"
    empty, _ = fake_runner({"pr list": (0, "[]"), "run list": (0, "[]")})
    assert gh_mod.badge("/tmp/y", runner=empty) == ""


def test_results_are_cached_per_path():
    run, calls = fake_runner({"pr list": (0, "[]")})
    gh_mod.pr_summary("/tmp/x", runner=run)
    gh_mod.pr_summary("/tmp/x", runner=run)
    assert len(calls) == 1
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_hub_github.py -q`
Expected: FAIL — `ModuleNotFoundError: No module named 'helios.core.hub_github'`

- [ ] **Step 3: Implement** — create `helios/core/hub_github.py`:

```python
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
```

In `helios/core/brain.py`: add `from . import hub_github` to the imports, add `self._cmd_github` to the `_local` matcher tuple (after `self._cmd_git`), and add:

```python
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add helios/core/hub_github.py helios/core/brain.py tests/test_hub_github.py
git commit -m "feat(github): read-only PR/CI intel via gh with prs/checks commands"
```

---

### Task 5: Agent engine — `helios/core/agent_session.py`

**Files:**
- Create: `helios/core/agent_session.py`
- Test: `tests/test_agent_session.py` (new)

**Interfaces:**
- Produces:
  - `PROVIDERS: dict[str, Provider]` with keys `"claude"`, `"cursor"`, `"codex"`; `Provider.build_cmd(task: str, resume_id: str | None) -> list[str] | None` (None ⇒ CLI not installed), `Provider.parse_line(line: str) -> list[tuple[str, str]]` where kind ∈ `"step" | "text" | "result" | "session"` (`"session"` payload = session id).
  - `AgentSession(provider_name, task, cwd, on_event, spawn=subprocess.Popen, resume_id=None)` — `.start()`, `.stop()`, `.running: bool`, `.session_id: str | None`, `.provider_name`, `.task`, `.started_at: float`. `on_event(kind, text)` is called from a reader thread with the kinds above plus terminal `"done"` (payload = final result text) and `"error"`.
- Consumes: nothing from other tasks (core-only).

- [ ] **Step 1: Check the real CLI flags** (no code yet)

Run: `claude --help 2>&1 | grep -E "output-format|resume|print" | head` and `cursor-agent --help 2>&1 | head -40`.
Expected: `claude` supports `-p`, `--output-format stream-json`, `--verbose`, `--resume <id>`. Note cursor-agent's actual print-mode/output flags; if cursor-agent lacks stream-json, use its closest streaming/plain output and rely on the fallback parser (below) which turns raw non-JSON lines into `("text", line)` events. Adjust the cursor `build_cmd` in Step 4 to what the help actually shows — that is the only permitted deviation from this plan.

- [ ] **Step 2: Write the failing tests** (`tests/test_agent_session.py`)

```python
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import helios.core.agent_session as ag


def test_claude_build_cmd_and_resume():
    p = ag.PROVIDERS["claude"]
    cmd = p.build_cmd("fix the tests", None)
    assert cmd[0].endswith("claude") and "-p" in cmd and "fix the tests" in cmd
    assert "stream-json" in " ".join(cmd)
    assert "--dangerously-skip-permissions" not in " ".join(cmd)
    resumed = p.build_cmd("keep going", "sess-123")
    assert "--resume" in resumed and "sess-123" in resumed


def test_codex_provider_reports_unavailable():
    assert ag.PROVIDERS["codex"].build_cmd("x", None) is None


def test_claude_parse_stream_events():
    p = ag.PROVIDERS["claude"]
    init = json.dumps({"type": "system", "subtype": "init", "session_id": "s-1"})
    assert ("session", "s-1") in p.parse_line(init)
    tool = json.dumps({"type": "assistant", "message": {"content": [
        {"type": "tool_use", "name": "Bash", "input": {"command": "npm test"}}]}})
    kinds = p.parse_line(tool)
    assert kinds and kinds[0][0] == "step" and "Bash" in kinds[0][1]
    text = json.dumps({"type": "assistant", "message": {"content": [
        {"type": "text", "text": "Done — two files changed."}]}})
    assert ("text", "Done — two files changed.") in p.parse_line(text)
    result = json.dumps({"type": "result", "subtype": "success",
                         "result": "All tests pass.", "session_id": "s-1"})
    events = p.parse_line(result)
    assert ("result", "All tests pass.") in events and ("session", "s-1") in events
    assert p.parse_line("not json at all") == [("text", "not json at all")]


class FakeProc:
    def __init__(self, lines):
        import io
        self.stdout = io.StringIO("".join(l + "\n" for l in lines))
        self._rc = 0
    def poll(self):
        return self._rc
    def wait(self, timeout=None):
        return self._rc
    def terminate(self):
        self._rc = -15


def test_session_lifecycle_with_fake_process():
    lines = [
        json.dumps({"type": "system", "subtype": "init", "session_id": "abc"}),
        json.dumps({"type": "assistant", "message": {"content": [
            {"type": "tool_use", "name": "Edit", "input": {"file_path": "a.py"}}]}}),
        json.dumps({"type": "result", "subtype": "success",
                    "result": "done", "session_id": "abc"}),
    ]
    events = []
    s = ag.AgentSession("claude", "fix it", cwd="/tmp",
                        on_event=lambda k, t: events.append((k, t)),
                        spawn=lambda cmd, **kw: FakeProc(lines))
    s.start()
    for _ in range(100):
        if not s.running:
            break
        time.sleep(0.02)
    kinds = [k for k, _ in events]
    assert "step" in kinds and "done" in kinds
    assert s.session_id == "abc"


def test_session_unavailable_provider_errors_immediately():
    events = []
    s = ag.AgentSession("codex", "x", cwd="/tmp",
                        on_event=lambda k, t: events.append((k, t)))
    s.start()
    time.sleep(0.05)
    assert events and events[0][0] == "error"
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_agent_session.py -q`
Expected: FAIL — `ModuleNotFoundError: No module named 'helios.core.agent_session'`

- [ ] **Step 4: Implement** — create `helios/core/agent_session.py`:

```python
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
            if rc not in (0, -15):        # -15 = we terminated it (stop())
                self.on_event("error",
                              f"{self.provider_name} exited with code {rc}.")
            else:
                self.on_event("done", final)

        self._thread = threading.Thread(target=reader, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        proc = self._proc
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass
```

(Note for the fake-process test: `FakeProc.stdout` iteration ends naturally; `spawn` receives keyword args it ignores via `**kw`.)

- [ ] **Step 5: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add helios/core/agent_session.py tests/test_agent_session.py
git commit -m "feat(agents): headless agent sessions with provider table and stream parsing"
```

---

### Task 6: Brain routing for agent tasks

**Files:**
- Modify: `helios/core/brain.py` (Action dataclass ~line 28, matcher list, new `_cmd_agent_task` after `_cmd_dictation`, `handle()` fallback)
- Test: `tests/test_hub.py` (append)

**Interfaces:**
- Consumes: provider names from Task 5 (`claude`, `cursor`, `codex`).
- Produces: `Action` gains `provider: str = ""` and new kinds `"session"` (fields: provider, prompt=task), `"session_continue"` (prompt=instruction), `"session_stop"`, `"session_status"`. `Brain.dispatch` returns these; `Brain.handle` answers them with a static Reply (sessions need the window).

- [ ] **Step 1: Write the failing tests** (append to `tests/test_hub.py`)

```python
def test_have_claude_dispatches_session():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        (Path(tmp) / "demo").mkdir()
        b.refresh_projects()
        b.active = "demo"
        a = b.dispatch("have claude fix the flaky test")
        assert a.kind == "session" and a.provider == "claude"
        assert a.prompt == "fix the flaky test"
        a = b.dispatch("tell cursor to add types")
        assert a.kind == "session" and a.provider == "cursor" and a.prompt == "add types"


def test_agent_task_requires_focus():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        a = b.dispatch("have claude fix everything")
        assert a.kind == "reply" and a.reply.level == "error"


def test_session_control_commands():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        assert b.dispatch("stop agent").kind == "session_stop"
        assert b.dispatch("agent status").kind == "session_status"
        a = b.dispatch("continue also update the docs")
        assert a.kind == "session_continue" and a.prompt == "also update the docs"
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_hub.py -q`
Expected: FAIL — these dispatch to the echo agent (`kind == "agent"`), no `provider` attribute.

- [ ] **Step 3: Implement** — in `helios/core/brain.py`:

Extend `Action`:

```python
@dataclass
class Action:
    """What to do with a command: answer locally, hand to the chat agent, or
    run an embedded agent session (handled by the window)."""
    kind: str      # "reply" | "agent" | "session" | "session_continue" | "session_stop" | "session_status"
    reply: "Reply | None" = None
    prompt: str = ""
    context: str = ""
    agent: object = None
    provider: str = ""
```

In `dispatch()`, after the `self._local(text)` check returns None, insert BEFORE the final agent fallback:

```python
        session = self._session_action(text)
        if session is not None:
            return session
```

Add the method (after `_cmd_dictation`):

```python
    # -- embedded agent sessions (executed by the window) --------------------
    def _session_action(self, text: str) -> "Action | None":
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
```

In `handle()`, after the `action.kind == "reply"` branch add:

```python
        if action.kind.startswith("session"):
            return Reply("Agent sessions run inside the HELIOS window.",
                         level="system", speak=False)
```

Update `_cmd_help` text: append " Agents at work: have claude/cursor <task> · continue <instruction> · stop agent · agent status."

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add helios/core/brain.py tests/test_hub.py
git commit -m "feat(agents): brain routes have-claude/cursor tasks to session actions"
```

---

### Task 7: Mission-control UI — AgentPanel, layout, delegating reactor

**Files:**
- Create: `helios/ui/agent_panel.py`
- Modify: `helios/ui/reactor.py:20-25` (STATES)
- Modify: `helios/ui/window.py` (`Signals` ~line 33, `_build` ~line 106, `submit` ~line 288, new `_run_session` methods)
- Test: `tests/test_agentic.py` (append import smoke test); manual launch

**Interfaces:**
- Consumes: `AgentSession`, `PROVIDERS` (Task 5); `Action` kinds (Task 6); `Reactor.set_state("delegating")`.
- Produces: `AgentPanel` widget with methods `begin(provider: str, project: str, task: str)`, `add_step(text: str)`, `add_text(text: str)`, `finish(summary: str)`, `fail(message: str)`, `set_idle()`; Qt signals on it: `stop_clicked`, `diff_clicked`, `continue_clicked`.

- [ ] **Step 1: Add reactor state + failing import test**

In `helios/ui/reactor.py` STATES dict add:

```python
    "delegating": (0.70, 0.85, theme.OK),
```

Append to `tests/test_agentic.py`:

```python
def test_agent_panel_importable_without_display():
    # Import only — constructing widgets needs a QApplication/display.
    import importlib
    mod = importlib.import_module("helios.ui.agent_panel")
    assert hasattr(mod, "AgentPanel")
```

Run: `.venv/bin/python -m pytest tests/test_agentic.py -q` — expected FAIL (module missing).

- [ ] **Step 2: Create `helios/ui/agent_panel.py`**

```python
"""The agent session panel — watch an embedded agent work, step by step."""

from __future__ import annotations

import time

from PySide6.QtCore import Qt, QTimer, Signal
from PySide6.QtWidgets import (
    QFrame, QHBoxLayout, QLabel, QListWidget, QListWidgetItem, QPushButton,
    QVBoxLayout,
)

from . import theme


class AgentPanel(QFrame):
    stop_clicked = Signal()
    diff_clicked = Signal()
    continue_clicked = Signal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setStyleSheet(
            f"QFrame{{background:{theme.PANEL};border:1px solid {theme.PANEL_EDGE};"
            f"border-radius:4px;}}"
        )
        self._started = 0.0
        lay = QVBoxLayout(self)
        lay.setContentsMargins(14, 12, 14, 14)
        lay.setSpacing(8)

        head = QLabel("AGENT")
        head.setStyleSheet(f"color:{theme.TEXT_DIM};font-size:10px;letter-spacing:3px;")
        lay.addWidget(head)

        self.title = QLabel("no session")
        self.title.setStyleSheet(f"color:{theme.EMBER};font-size:12px;")
        self.title.setWordWrap(True)
        lay.addWidget(self.title)

        self.elapsed = QLabel("")
        self.elapsed.setStyleSheet(f"color:{theme.TEXT_DIM};font-size:10px;")
        lay.addWidget(self.elapsed)

        self.steps = QListWidget()
        self.steps.setWordWrap(True)
        self.steps.setStyleSheet(
            "QListWidget{background:transparent;border:none;font-size:11px;}"
            "QListWidget::item{padding:3px 2px;}"
        )
        lay.addWidget(self.steps, 1)

        row = QHBoxLayout()
        self.diff_btn = QPushButton("DIFF")
        self.cont_btn = QPushButton("CONTINUE")
        self.stop_btn = QPushButton("STOP")
        for b in (self.diff_btn, self.cont_btn, self.stop_btn):
            b.setStyleSheet(
                f"QPushButton{{background:transparent;border:1px solid {theme.EMBER_DIM};"
                f"border-radius:3px;padding:6px 10px;color:{theme.EMBER};font-size:10px;}}"
                f"QPushButton:hover{{background:{theme.EMBER_FAINT};}}"
                f"QPushButton:disabled{{color:{theme.TEXT_DIM};border-color:{theme.PANEL_EDGE};}}"
            )
            row.addWidget(b)
        lay.addLayout(row)
        self.diff_btn.clicked.connect(self.diff_clicked.emit)
        self.cont_btn.clicked.connect(self.continue_clicked.emit)
        self.stop_btn.clicked.connect(self.stop_clicked.emit)
        self.set_idle()

        self._clock = QTimer(self)
        self._clock.timeout.connect(self._tick)

    # -- session lifecycle ---------------------------------------------------
    def begin(self, provider: str, project: str, task: str) -> None:
        self._started = time.monotonic()
        self.title.setText(f"{provider} · {project} — {task}")
        self.steps.clear()
        self.add_step(f"session started ({provider})")
        for b in (self.diff_btn, self.cont_btn, self.stop_btn):
            b.setEnabled(True)
        self._clock.start(1000)
        self._tick()

    def add_step(self, text: str) -> None:
        item = QListWidgetItem(f"⚙ {text}")
        self.steps.addItem(item)
        self.steps.scrollToBottom()

    def add_text(self, text: str) -> None:
        item = QListWidgetItem(text.strip())
        item.setForeground(Qt.GlobalColor.lightGray)
        self.steps.addItem(item)
        self.steps.scrollToBottom()

    def finish(self, summary: str) -> None:
        self.add_step("✓ finished")
        if summary.strip():
            self.add_text(summary.strip())
        self._clock.stop()
        self.stop_btn.setEnabled(False)

    def fail(self, message: str) -> None:
        self.add_step(f"✗ {message}")
        self._clock.stop()
        self.stop_btn.setEnabled(False)

    def set_idle(self) -> None:
        self.title.setText("no session — try: have claude <task>")
        self.elapsed.setText("")
        for b in (self.diff_btn, self.cont_btn, self.stop_btn):
            b.setEnabled(False)

    def _tick(self) -> None:
        secs = int(time.monotonic() - self._started)
        self.elapsed.setText(f"{secs // 60}:{secs % 60:02d} elapsed")
```

- [ ] **Step 3: Wire the window** — in `helios/ui/window.py`:

Imports: add `from .agent_panel import AgentPanel` and `from ..core.agent_session import AgentSession`.

`Signals` class: add `agent_event = Signal(str, str)`.

`__init__`: after `self._converse_on = False` add `self.session = None`.

`_build()`: replace the middle/log layout so telemetry becomes a bottom strip:

```python
        middle = QHBoxLayout()
        middle.setSpacing(12)
        middle.addWidget(self._build_projects_panel(), 3)
        middle.addWidget(self._build_reactor_panel(), 4)
        middle.addWidget(self._build_agent_panel(), 4)
        root.addLayout(middle, 3)
        root.addWidget(self._build_log_panel(), 1)
        root.addLayout(self._build_command_bar())
```

Add builder:

```python
    def _build_agent_panel(self):
        self.agent_panel = AgentPanel()
        self.agent_panel.stop_clicked.connect(self._stop_session)
        self.agent_panel.diff_clicked.connect(self._session_diff)
        self.agent_panel.continue_clicked.connect(
            lambda: (self.command.setFocus(), self.command.setText("continue ")))
        return self.agent_panel
```

`_connect()`: add `self.signals.agent_event.connect(self._on_agent_event)`.

`submit()`: it currently branches on `action.kind`; add before the `"agent"` handling:

```python
        if action.kind == "session":
            self._start_session(action.provider, action.prompt)
            return
        if action.kind == "session_continue":
            self._continue_session(action.prompt)
            return
        if action.kind == "session_stop":
            self._stop_session()
            return
        if action.kind == "session_status":
            self._session_status()
            return
```

Session methods (add near `_agent_turn`):

```python
    # -- embedded agent sessions ---------------------------------------------
    def _start_session(self, provider: str, task: str, resume_id: str | None = None):
        if self.session and self.session.running:
            self._log("HELIOS", "An agent is already working — say 'stop agent' "
                      "first, or 'continue <instruction>' to add to it.", "error")
            return
        project = self.brain.active or "?"
        self.session = AgentSession(
            provider, task, cwd=self.brain.current_cwd(),
            on_event=self.signals.agent_event.emit, resume_id=resume_id)
        self.agent_panel.begin(provider, project, task)
        self._log("HELIOS", f"Delegating to {provider} in {project}: {task}", "system")
        self._set_state("delegating")
        self.session.start()

    def _continue_session(self, instruction: str):
        if not self.session or not self.session.session_id:
            self._log("HELIOS", "No session to continue — start one with "
                      "'have claude <task>'.", "error")
            return
        if self.session.running:
            self._log("HELIOS", "The agent is still working — let it finish "
                      "or say 'stop agent'.", "error")
            return
        self._start_session(self.session.provider_name, instruction,
                            resume_id=self.session.session_id)

    def _stop_session(self):
        if self.session and self.session.running:
            self.session.stop()
            self._log("HELIOS", "Agent session stopped.", "system")
        self._set_state("idle")

    def _session_status(self):
        if self.session and self.session.running:
            mins = int(time.monotonic() - self.session.started_at) // 60
            self._log("HELIOS", f"{self.session.provider_name} is working on "
                      f"'{self.session.task}' ({mins}m in).", "system")
        else:
            self._log("HELIOS", "No agent session running.", "system")

    def _session_diff(self):
        code, out, _secs = shell_mod.run("git diff --stat",
                                         cwd=self.brain.current_cwd(), timeout=15)
        self._log("HELIOS", out or "No changes in the working tree.", "system")

    def _on_agent_event(self, kind: str, text: str):
        if kind == "step":
            self.agent_panel.add_step(text)
        elif kind == "text":
            self.agent_panel.add_text(text)
        elif kind == "done":
            self.agent_panel.finish(text)
            self._set_state("idle")
            summary = text.strip() or "Agent finished."
            first = summary.split("\n")[0][:200]
            self._log(self.session.provider_name if self.session else "agent",
                      summary, "assistant")
            self._voice_reply(first)
        elif kind == "error":
            self.agent_panel.fail(text)
            self._set_state("idle")
            self._log("HELIOS", text, "error")
```

Window needs `import time` and `from ..core import shell as shell_mod` if not present (check the imports at the top of window.py; add what's missing). Also widen the default window: change `self.resize(1160, 760)` to `self.resize(1380, 800)`.

- [ ] **Step 4: Verify**

Run: `.venv/bin/python -m pytest tests/ -q` — expected: all pass.
Launch: `.venv/bin/python -m helios` (background, tail the log; the venv-unhide fix must keep working). Expected: window shows four zones (projects / reactor / agent panel / telemetry strip). Type `focus helios`, then `have claude say hello and stop` — the agent panel starts, steps appear, reactor turns delegating (green ring), result lands in telemetry and is spoken. Then quit.

- [ ] **Step 5: Commit**

```bash
git add helios/ui/agent_panel.py helios/ui/reactor.py helios/ui/window.py tests/test_agentic.py
git commit -m "feat(ui): mission-control layout with live agent session panel"
```

---

### Task 8: Project rail badges (PRs / CI)

**Files:**
- Modify: `helios/ui/window.py` (`_scan_work` ~line 399, `_on_projects` ~line 402, `Signals`)
- Test: manual (network feature); logic already covered by `tests/test_hub_github.py`

**Interfaces:**
- Consumes: `hub_github.badge(path)` (Task 4).
- Produces: rail items render `name  status  badge`.

- [ ] **Step 1: Implement** — in `helios/ui/window.py`:

`Signals`: add `badge_ready = Signal(str, str)` (project name, badge).

Import: `from ..core import hub_github`.

In `__init__` add `self._badges: dict[str, str] = {}`.

Extend `_scan_work` (runs on a background thread) — after it emits the project list, fetch badges progressively:

```python
        for p in found:
            if not p.is_git:
                continue
            b = hub_github.badge(str(p.path))
            if b:
                self.signals.badge_ready.emit(p.name, b)
```

`_connect()`: add `self.signals.badge_ready.connect(self._on_badge)`.

`_on_projects` currently builds each item as `QListWidgetItem(f"{marker}{dot}  {p.name}")` (window.py:411) and already sets `Qt.UserRole` to the name. Store the base label and re-apply any known badge when the rail rebuilds — replace lines 411-414 with:

```python
            base = f"{marker}{dot}  {p.name}"
            badge = self._badges.get(p.name, "")
            item = QListWidgetItem(f"{base}  {badge}" if badge else base)
            item.setData(Qt.UserRole, p.name)
            item.setData(Qt.UserRole + 1, base)
            item.setForeground(theme.c(theme.EMBER_BRIGHT if p.name == self.brain.active else color))
            item.setToolTip(p.status_label)
```

Add:

```python
    def _on_badge(self, name: str, badge: str):
        self._badges[name] = badge
        for i in range(self.project_list.count()):
            item = self.project_list.item(i)
            if item.data(Qt.UserRole) == name:
                item.setText(f"{item.data(Qt.UserRole + 1)}  {badge}")
```

- [ ] **Step 2: Verify**

Run: `.venv/bin/python -m pytest tests/ -q` — all pass.
Launch the app: repos with open PRs on GitHub show `△N` (and `✓`/`✗`) beside their status within a few seconds of the scan; offline, nothing appears and nothing errors.

- [ ] **Step 3: Commit**

```bash
git add helios/ui/window.py
git commit -m "feat(ui): live PR/CI badges in the project rail"
```

---

### Task 9: Docs + final verification

**Files:**
- Modify: `README.md` (Commands table + What-it-does bullets)
- Test: full suite + launch

- [ ] **Step 1: Update README.md** — add to the Commands table:

```markdown
| `have claude <task>` / `have cursor <task>` | Delegate a coding task to an embedded agent session in the focused project |
| `continue <instruction>` / `stop agent` / `agent status` | Steer the running agent session |
| `push` / `push it` | Open GitHub Desktop on the focused repo to push yourself |
| `prs` / `checks` | Open PRs and latest CI for the focused project (via `gh`) |
| `use voice <name>` / `voices` | Pick the macOS voice HELIOS speaks with |
```

and a bullet under *What it does*:

```markdown
- **Embedded coding agents** — delegate real work: `have claude fix the failing tests` runs a headless Claude Code session in the focused repo, streams its steps into the agent panel (with DIFF / CONTINUE / STOP), and reads you the result. Cursor's CLI agent works the same way. Commits stay yours: HELIOS never pushes — `push` opens GitHub Desktop.
```

- [ ] **Step 2: Full verification**

Run: `.venv/bin/python -m pytest tests/ -q` — expected: all pass (~45 tests).
Launch `.venv/bin/python -m helios`: clean log, four-zone layout, `help` lists the new commands, `have claude …` works end-to-end in a focused repo.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: mission-control commands and embedded agent sessions"
```
