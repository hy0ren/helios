# HELIOS Multi-Page Command Center Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reshape HELIOS into a multi-page command center — left dock navigation, workspace pages (Hardware/YouTube/Clothing/custom) with tasks/notes/links, an Agent Ops page scanning ~/.claude, and a speaking aura that pulses like a voice on every page.

**Architecture:** MainWindow becomes a thin shell (dock + QStackedWidget + shared command bar); today's mission-control content moves into a CommandPage container that reuses the window's existing builder methods; one data-driven WorkspacePage class powers all workspace pages; core stays Qt-free (workspace model, inventory scanner, brain routing).

**Tech Stack:** Python 3.10+ (venv 3.14), PySide6, pytest, stdlib only in `helios/core/*`.

**Spec:** `docs/superpowers/specs/2026-07-15-multipage-command-center-design.md`

## Global Constraints

- Repo `/Users/danielmastick/Documents/GitHub/helios`, branch `master`. Test command: `.venv/bin/python -m pytest tests/ -q` (59 passing at plan time).
- `helios/core/*` stays importable without PySide6 (stdlib only).
- No commit message contains a Co-Authored-By trailer.
- Page kinds: `command | workspace | agent_ops`. Default pages (exact slugs/titles): `command`/"COMMAND", `hardware`/"HARDWARE PROJECTS", `youtube`/"YOUTUBE CHANNEL", `clothing`/"CLOTHING LINE", `agent-ops`/"AGENT OPS".
- Workspace JSON lives at `~/.local/share/helios/pages/<slug>.json`; writes are atomic (tmp file + `os.replace`).
- The voice envelope engages ONLY in the `speaking` state.
- New config fields default so existing config.json files load unchanged.
- GUI verification pattern (used by several tasks): `.venv/bin/python -m helios > /tmp/helios-<task>.log 2>&1 &`, sleep ~10, log must be free of Qt errors, then `pkill -f "Python -m helios"`. If sandbox blocks with a cocoa plugin error, use the sandbox-escape option; if still blocked, note it and rely on tests.

---

### Task 1: Voice envelope in the reactor + compact mode

**Files:**
- Modify: `helios/ui/reactor.py`
- Test: `tests/test_reactor_envelope.py` (new)

**Interfaces:**
- Produces: `reactor.voice_envelope(t: float) -> float` (pure function, bounded 0.1..1.0, syllable-rate pulse); `Reactor(parent=None, compact=False)` — compact mode: 140px minimum, 80 filaments (Task 7's Orb uses it). Envelope modulates core intensity/size only while `_state == "speaking"`.

- [ ] **Step 1: Write the failing tests** (`tests/test_reactor_envelope.py`)

```python
"""voice_envelope: a syllable-rate speech pulse for the reactor core."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.ui.reactor import voice_envelope


def test_envelope_bounded():
    vals = [voice_envelope(t / 100) for t in range(0, 1000)]
    assert all(0.1 <= v <= 1.0 for v in vals)


def test_envelope_varies_like_speech():
    vals = [voice_envelope(t / 100) for t in range(0, 1000)]
    spread = max(vals) - min(vals)
    assert spread > 0.4          # pulses, not a steady glow
    # syllable rate: count local maxima over 10s — speech-ish, not a strobe
    peaks = sum(
        1 for i in range(1, len(vals) - 1)
        if vals[i] > vals[i - 1] and vals[i] > vals[i + 1]
    )
    assert 20 <= peaks <= 120     # ~2-12 peaks/sec over 10s


def test_envelope_deterministic():
    assert voice_envelope(1.234) == voice_envelope(1.234)
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_reactor_envelope.py -q`
Expected: FAIL — `ImportError: cannot import name 'voice_envelope'`

- [ ] **Step 3: Implement** — in `helios/ui/reactor.py`:

Add after the `STATES` dict:

```python
def voice_envelope(t: float) -> float:
    """Syllable-rate speech pulse in 0.1..1.0. Pure and deterministic so the
    core visibly 'talks' while the TTS speaks (macOS `say` exposes no
    amplitude, so the envelope is synthesized)."""
    raw = abs(math.sin(2 * math.pi * 2.6 * t) * math.sin(2 * math.pi * 0.9 * t + 1.3))
    jitter = 0.08 * math.sin(2 * math.pi * 7.3 * t + math.sin(t * 3.1))
    return max(0.1, min(1.0, 0.55 + 0.45 * raw + jitter))
```

Change `Reactor.__init__` (reactor.py:45-53) to support compact mode and track elapsed time:

```python
    def __init__(self, parent=None, compact=False):
        super().__init__(parent)
        self.setMinimumSize(140 if compact else 360, 140 if compact else 360)
        self._phase = 0.0
        self._elapsed = 0.0
        self._state = "idle"
        self._filaments = _seeded_filaments(80 if compact else 220)
        self._timer = QTimer(self)
        self._timer.timeout.connect(self._tick)
        self._timer.start(33)  # ~30fps
```

In `_tick` (reactor.py:59-62), add elapsed-time tracking:

```python
    def _tick(self):
        speed = STATES[self._state][0]
        self._phase += speed * 0.06
        self._elapsed += 0.033
        self.update()
```

In `paintEvent` (reactor.py:73), after `speed, intensity, ring_hex = STATES[self._state]` insert:

```python
        env = voice_envelope(self._elapsed) if self._state == "speaking" else 1.0
        intensity = intensity * env
```

and change the `_draw_core` call at the end of `paintEvent` to `self._draw_core(p, R, intensity, breath, env)`. Update `_draw_core`'s signature and radii (reactor.py:139-141):

```python
    def _draw_core(self, p, R, intensity, breath, env=1.0):
        core_r = R * (0.16 + 0.03 * breath) * (0.88 + 0.18 * env)
        glow_r = R * (0.42 + 0.06 * breath) * (0.90 + 0.15 * env)
```

(the rest of `_draw_core` is unchanged).

- [ ] **Step 4: Run the full suite**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: 62 passed (59 + 3 new).

- [ ] **Step 5: Commit**

```bash
git add helios/ui/reactor.py tests/test_reactor_envelope.py
git commit -m "feat(reactor): voice-envelope speaking pulse + compact mode"
```

---

### Task 2: Workspace model — `helios/core/workspace.py`

**Files:**
- Create: `helios/core/workspace.py`
- Test: `tests/test_workspace.py` (new)

**Interfaces:**
- Produces: `Workspace(slug: str, data_dir: str | Path | None = None)` with attributes `tasks: list[dict]` (`{"text": str, "done": bool}`), `notes: list[str]`, `links: list[dict]` (`{"url": str, "label": str}`); methods `add_task(text) -> int` (returns 1-based index), `set_done(n: int, done: bool) -> bool` (1-based; False if out of range), `remove_task(n: int) -> bool`, `add_note(text) -> int`, `remove_note(n: int) -> bool`, `add_link(url, label="") -> int`, `save() -> Path`, and module constant `DATA_DIR = Path.home() / ".local" / "share" / "helios" / "pages"`. All mutators call `save()` themselves. Loading a corrupt JSON starts empty and renames the bad file to `<slug>.json.bad`.

- [ ] **Step 1: Write the failing tests** (`tests/test_workspace.py`)

```python
"""Workspace model: per-page tasks/notes/links with atomic JSON persistence."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import tempfile

from helios.core.workspace import Workspace


def test_add_and_complete_tasks_persist():
    with tempfile.TemporaryDirectory() as tmp:
        w = Workspace("clothing", data_dir=tmp)
        assert w.add_task("order fabric samples") == 1
        assert w.add_task("mock up drop 2") == 2
        assert w.set_done(1, True)
        w2 = Workspace("clothing", data_dir=tmp)      # fresh load from disk
        assert [t["text"] for t in w2.tasks] == ["order fabric samples", "mock up drop 2"]
        assert w2.tasks[0]["done"] is True and w2.tasks[1]["done"] is False


def test_out_of_range_indices_are_safe():
    with tempfile.TemporaryDirectory() as tmp:
        w = Workspace("hw", data_dir=tmp)
        assert not w.set_done(1, True)
        assert not w.remove_task(0)
        w.add_task("solder header pins")
        assert not w.remove_task(2)
        assert w.remove_task(1)
        assert w.tasks == []


def test_notes_and_links():
    with tempfile.TemporaryDirectory() as tmp:
        w = Workspace("yt", data_dir=tmp)
        w.add_note("thumbnail style: high contrast")
        w.add_link("https://studio.youtube.com", "studio")
        w.add_link("https://example.com")
        w2 = Workspace("yt", data_dir=tmp)
        assert w2.notes == ["thumbnail style: high contrast"]
        assert w2.links[0] == {"url": "https://studio.youtube.com", "label": "studio"}
        assert w2.links[1]["label"] == ""
        assert w2.remove_note(1) and w2.notes == []


def test_corrupt_file_recovers_and_is_preserved():
    with tempfile.TemporaryDirectory() as tmp:
        bad = Path(tmp) / "clothing.json"
        bad.write_text("{not json!!")
        w = Workspace("clothing", data_dir=tmp)
        assert w.tasks == [] and w.notes == [] and w.links == []
        assert (Path(tmp) / "clothing.json.bad").exists()
        w.add_task("start fresh")
        assert json.loads((Path(tmp) / "clothing.json").read_text())["tasks"][0]["text"] == "start fresh"


def test_save_is_atomic_no_partial_file():
    with tempfile.TemporaryDirectory() as tmp:
        w = Workspace("hw", data_dir=tmp)
        w.add_task("x")
        leftovers = [p for p in Path(tmp).iterdir() if p.suffix not in (".json",)]
        assert leftovers == []          # no stray tmp files after save
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_workspace.py -q`
Expected: FAIL — `ModuleNotFoundError: No module named 'helios.core.workspace'`

- [ ] **Step 3: Implement** — create `helios/core/workspace.py`:

```python
"""Per-page workspace data: tasks, notes, links.

Each page persists to ~/.local/share/helios/pages/<slug>.json. Writes are
atomic (tmp + os.replace) so a crash can't leave a torn file; a corrupt file
is set aside as <slug>.json.bad and the page starts empty rather than
crashing the app. Stdlib only — no Qt.
"""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

DATA_DIR = Path.home() / ".local" / "share" / "helios" / "pages"


class Workspace:
    def __init__(self, slug: str, data_dir: str | Path | None = None):
        self.slug = slug
        self._dir = Path(data_dir) if data_dir else DATA_DIR
        self.tasks: list[dict] = []
        self.notes: list[str] = []
        self.links: list[dict] = []
        self._load()

    @property
    def path(self) -> Path:
        return self._dir / f"{self.slug}.json"

    def _load(self) -> None:
        if not self.path.exists():
            return
        try:
            raw = json.loads(self.path.read_text())
            self.tasks = [
                {"text": str(t.get("text", "")), "done": bool(t.get("done", False))}
                for t in raw.get("tasks", []) if isinstance(t, dict)
            ]
            self.notes = [str(n) for n in raw.get("notes", [])]
            self.links = [
                {"url": str(l.get("url", "")), "label": str(l.get("label", ""))}
                for l in raw.get("links", []) if isinstance(l, dict)
            ]
        except (json.JSONDecodeError, OSError):
            try:
                self.path.rename(self.path.with_suffix(".json.bad"))
            except OSError:
                pass

    def save(self) -> Path:
        self._dir.mkdir(parents=True, exist_ok=True)
        payload = json.dumps(
            {"tasks": self.tasks, "notes": self.notes, "links": self.links},
            indent=2,
        )
        fd, tmp = tempfile.mkstemp(dir=self._dir, suffix=".swap")
        try:
            with os.fdopen(fd, "w") as f:
                f.write(payload + "\n")
            os.replace(tmp, self.path)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        return self.path

    # -- tasks (1-based indices, matching what the UI displays) --------------
    def add_task(self, text: str) -> int:
        self.tasks.append({"text": text.strip(), "done": False})
        self.save()
        return len(self.tasks)

    def set_done(self, n: int, done: bool) -> bool:
        if not 1 <= n <= len(self.tasks):
            return False
        self.tasks[n - 1]["done"] = done
        self.save()
        return True

    def remove_task(self, n: int) -> bool:
        if not 1 <= n <= len(self.tasks):
            return False
        del self.tasks[n - 1]
        self.save()
        return True

    # -- notes / links --------------------------------------------------------
    def add_note(self, text: str) -> int:
        self.notes.append(text.strip())
        self.save()
        return len(self.notes)

    def remove_note(self, n: int) -> bool:
        if not 1 <= n <= len(self.notes):
            return False
        del self.notes[n - 1]
        self.save()
        return True

    def add_link(self, url: str, label: str = "") -> int:
        self.links.append({"url": url.strip(), "label": label.strip()})
        self.save()
        return len(self.links)
```

Note the corrupt-file test writes to `clothing.json` then expects `clothing.json.bad` — `Path.with_suffix(".json.bad")` on `clothing.json` yields `clothing.json.bad` because `with_suffix` replaces only the final suffix (`.json` → `.json.bad` requires care: `Path('clothing.json').with_suffix('.json.bad')` raises for multi-dot suffixes on some Python versions — instead use `self.path.rename(self.path.parent / (self.path.name + ".bad"))` producing `clothing.json.bad`). Use the rename-with-`.name + ".bad"` form.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add helios/core/workspace.py tests/test_workspace.py
git commit -m "feat(core): workspace model with atomic per-page persistence"
```

---

### Task 3: Page registry + navigation routing (config + brain)

**Files:**
- Modify: `helios/core/config.py` (Config dataclass + new module function)
- Modify: `helios/core/brain.py` (Action, matcher tuple, new `_cmd_pages`)
- Test: `tests/test_pages.py` (new)

**Interfaces:**
- Produces: `config.default_pages() -> list[dict]` (the five defaults, exact slugs/titles/kinds from Global Constraints); `Config.pages: list` (default from `default_pages()`), `Config.active_page: str = "command"`. `Action` gains kind `"page"` (`prompt` = target slug, `reply` = confirmation Reply) and kind `"page_created"` / `"page_deleted"` (`prompt` = slug, `reply` set). Brain methods: `page_for(slug) -> dict | None`, `_cmd_pages(text, low)` handling `go to <name>` / `page <name>` / `<name> page`, `create page <name>`, `delete page <name>` (requires trailing ` confirm`), `pages` (list them). Brain gains `self.workspaces: dict[str, object] = {}` and `workspace_for(slug)` returning a cached `Workspace`.
- Consumes: `Workspace` from Task 2.

- [ ] **Step 1: Write the failing tests** (`tests/test_pages.py`)

```python
"""Page registry + brain navigation routing."""

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.core.config import Config, default_pages
from helios.core.agents import Registry
from helios.core.brain import Brain


def _brain(tmp):
    cfg = Config(projects_dir=str(tmp), active_agent="echo")
    return Brain(cfg, Registry(cfg))


def test_default_pages_seeded():
    pages = default_pages()
    assert [p["slug"] for p in pages] == [
        "command", "hardware", "youtube", "clothing", "agent-ops"]
    kinds = {p["slug"]: p["kind"] for p in pages}
    assert kinds["command"] == "command"
    assert kinds["agent-ops"] == "agent_ops"
    assert kinds["clothing"] == "workspace"
    assert Config().pages == pages and Config().active_page == "command"


def test_go_to_switches_known_page_only(monkeypatch):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(tmp)
        a = b.dispatch("go to clothing")
        assert a.kind == "page" and a.prompt == "clothing"
        a = b.dispatch("page hardware")
        assert a.kind == "page" and a.prompt == "hardware"
        a = b.dispatch("youtube page")
        assert a.kind == "page" and a.prompt == "youtube"
        # unknown targets fall through (here: no project matches either -> error reply)
        a = b.dispatch("go to narnia")
        assert a.kind != "page"


def test_create_and_delete_page(monkeypatch):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(tmp)
        a = b.dispatch("create page Candle Business")
        assert a.kind == "page_created" and a.prompt == "candle-business"
        assert any(p["slug"] == "candle-business" and p["kind"] == "workspace"
                   for p in b.config.pages)
        # duplicate create is a friendly error
        a = b.dispatch("create page candle business")
        assert a.kind == "reply" and a.reply.level == "error"
        # delete needs confirm
        a = b.dispatch("delete page candle business")
        assert a.kind == "reply" and "confirm" in a.reply.text.lower()
        a = b.dispatch("delete page candle business confirm")
        assert a.kind == "page_deleted" and a.prompt == "candle-business"
        assert not any(p["slug"] == "candle-business" for p in b.config.pages)
        # command/agent-ops pages are protected
        a = b.dispatch("delete page command confirm")
        assert a.kind == "reply" and a.reply.level == "error"


def test_focus_still_wins_for_project_names(monkeypatch):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "demo").mkdir()
        b = _brain(tmp)
        b.refresh_projects()
        a = b.dispatch("go to demo")        # a real project, not a page
        assert a.kind == "reply" and "demo" in a.reply.text.lower()
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_pages.py -q`
Expected: FAIL — `ImportError: cannot import name 'default_pages'`

- [ ] **Step 3: Implement**

In `helios/core/config.py`, add above the Config dataclass:

```python
def default_pages() -> list[dict]:
    """The command center's initial pages. kind: command | workspace | agent_ops."""
    return [
        {"slug": "command", "title": "COMMAND", "kind": "command"},
        {"slug": "hardware", "title": "HARDWARE PROJECTS", "kind": "workspace"},
        {"slug": "youtube", "title": "YOUTUBE CHANNEL", "kind": "workspace"},
        {"slug": "clothing", "title": "CLOTHING LINE", "kind": "workspace"},
        {"slug": "agent-ops", "title": "AGENT OPS", "kind": "agent_ops"},
    ]
```

and inside the Config dataclass (after `dictionary`):

```python
    # Command-center pages. Each: {"slug", "title", "kind"} with kind one of
    # command | workspace | agent_ops. Users add workspace pages at runtime
    # ("create page <name>"); command and agent-ops are fixed.
    pages: list = field(default_factory=default_pages)

    # Which page is showing (persisted so HELIOS reopens where you left off).
    active_page: str = "command"
```

In `helios/core/brain.py`:

Add to imports: `from . import workspace as workspace_mod` and `from . import config as config_mod` (check: config is currently imported lazily inside `_cmd_voice` — add the module-level import and simplify nothing else).

Extend `Action`'s docstring kinds comment to include `"page" | "page_created" | "page_deleted"` (fields reused: `prompt` = slug, `reply` = confirmation).

In `Brain.__init__`, add:

```python
        self.workspaces: dict[str, workspace_mod.Workspace] = {}
```

Add helper methods (near `current_project`):

```python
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
```

Add `_slugify` as a module-level function:

```python
def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    return slug or "page"
```

Add page routing. IMPORTANT ORDER: page navigation must be checked BEFORE `_cmd_focus` (whose regex also matches `go to <x>`), but a known PROJECT name must still win for `go to <name>` per the last test — so `_cmd_pages` for the `go to` form must first check projects and defer. Implement `_cmd_pages` and insert it in the `_local` matcher tuple immediately BEFORE `self._cmd_focus`:

```python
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

        # navigation: "page <x>", "<x> page", "go to <x>" (projects win for go-to)
        m = (re.match(r"page\s+(.+)", low)
             or re.match(r"(?:go to|switch to|show)\s+(.+?)(?:\s+page)?$", low)
             or re.match(r"(.+?)\s+page$", low))
        if m:
            target = m.group(1).strip()
            if low.startswith("go to"):
                if not self.projects:
                    self.refresh_projects()
                if projects_mod.find(self.projects, target):
                    return None          # it's a project — let _cmd_focus take it
            page = self.page_for(target)
            if page:
                self.config.active_page = page["slug"]
                config_mod.save(self.config)
                return Action("page", prompt=page["slug"],
                              reply=Reply(f"{page['title']} page.", level="system", speak=False))
        return None
```

NOTE: `_cmd_pages` returns a mix of `Reply` and `Action` objects. `_local` expects `Reply | None`. Change `_local`'s loop to accept both: if a matcher returns an `Action`, return it from `dispatch` directly. Concretely, change `_local` to return `Reply | Action | None` (no other matcher is affected — they all return Reply/None), and in `dispatch()` where `reply = self._local(text)` is checked, use:

```python
        handled = self._local(text)
        if isinstance(handled, Action):
            return handled
        if handled is not None:
            return Action("reply", reply=handled)
```

Also in `handle()` (the synchronous test path), after `action = self.dispatch(text)`: page actions carry their reply — extend the early branch:

```python
        if action.kind in ("page", "page_created", "page_deleted"):
            return action.reply
```

(placed before the existing `action.kind.startswith("session")` check, which would otherwise not match these).

Also update `_cmd_help`'s text: append `" Pages: go to <page> · create page <name> · delete page <name> · pages."`

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass (existing suite must stay green — especially test_hub.py's focus/status tests).

- [ ] **Step 5: Commit**

```bash
git add helios/core/config.py helios/core/brain.py tests/test_pages.py
git commit -m "feat(pages): page registry, navigation routing, create/delete pages"
```

---

### Task 4: Workspace commands + page-scoped agent context (brain)

**Files:**
- Modify: `helios/core/brain.py`
- Test: `tests/test_pages.py` (append)

**Interfaces:**
- Consumes: `Brain.workspace_for(slug)`, `page_for`, `Config.active_page` (Task 3); `Workspace` API (Task 2).
- Produces: brain command handler `_cmd_workspace(text, low)` active only when the active page kind is `workspace`: `add task: <t>`, `done <n>`/`check <n>`, `undone <n>`, `remove task <n>`, `add note: <t>`, `add link: <url> [label]`, `tasks`. `_project_context()` returns page context (title + open tasks + notes) when the active page is a workspace.

- [ ] **Step 1: Write the failing tests** (append to `tests/test_pages.py`)

```python
def test_workspace_commands_route_to_active_page(monkeypatch, tmp_path):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    import helios.core.workspace as ws_mod
    monkeypatch.setattr(ws_mod, "DATA_DIR", tmp_path)
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(tmp)
        b.config.active_page = "clothing"
        r = b.handle("add task: order fabric samples")
        assert "1" in r.text and "order fabric samples" in r.text
        b.handle("add task: mock up drop 2")
        r = b.handle("done 1")
        assert "order fabric samples" in r.text
        r = b.handle("tasks")
        assert "mock up drop 2" in r.text
        r = b.handle("add note: keep palette monochrome")
        assert "note" in r.text.lower()
        r = b.handle("add link: https://supplier.com fabric supplier")
        assert "supplier" in r.text.lower()
        ws = b.workspace_for("clothing")
        assert ws.tasks[0]["done"] is True
        assert ws.links[0]["url"] == "https://supplier.com"
        assert ws.links[0]["label"] == "fabric supplier"
        r = b.handle("done 9")
        assert r.level == "error"


def test_workspace_commands_inactive_on_command_page(monkeypatch, tmp_path):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    import helios.core.workspace as ws_mod
    monkeypatch.setattr(ws_mod, "DATA_DIR", tmp_path)
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(tmp)
        b.config.active_page = "command"
        a = b.dispatch("add task: should not be handled")
        assert a.kind == "agent"          # falls through to the AI agent


def test_page_context_swaps_for_workspace_pages(monkeypatch, tmp_path):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    import helios.core.workspace as ws_mod
    monkeypatch.setattr(ws_mod, "DATA_DIR", tmp_path)
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(tmp)
        b.config.active_page = "clothing"
        b.handle("add task: order fabric samples")
        b.handle("add note: brand voice is minimal")
        ctx = b._project_context()
        assert "CLOTHING LINE" in ctx and "order fabric samples" in ctx
        assert "brand voice is minimal" in ctx
        b.config.active_page = "command"
        ctx = b._project_context()
        assert "CLOTHING" not in ctx
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_pages.py -q`
Expected: the three new tests FAIL (`add task:` falls to echo agent).

- [ ] **Step 3: Implement** — in `helios/core/brain.py`:

Add helper + handler; insert `self._cmd_workspace` in the `_local` matcher tuple immediately AFTER `self._cmd_pages` (so it runs before `_cmd_focus` etc. — note `done <n>` collides with nothing existing, but `check <n>` must not shadow `_cmd_test`'s `check <name>`: the workspace form only fires when the argument is an integer AND the active page is a workspace, otherwise return None so `check helios` still runs tests):

```python
    def _active_workspace(self):
        page = self.page_for(self.config.active_page or "command")
        if page and page["kind"] == "workspace":
            return page, self.workspace_for(page["slug"])
        return None, None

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
            ws.add_link(m.group(1), m.group(2) or "")
            return Reply(f"Link added to {page['title']}: {m.group(1)}.", level="system")
        if low == "tasks":
            if not ws.tasks:
                return Reply(f"No tasks on {page['title']} yet — say 'add task: …'.",
                             level="system")
            lines = [f"{i}. {'✓ ' if t['done'] else ''}{t['text']}"
                     for i, t in enumerate(ws.tasks, 1)]
            return Reply(f"{page['title']} tasks:\n" + "\n".join(lines), level="system")
        return None
```

Change `_project_context` to swap context on workspace pages — replace its body with:

```python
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
```

Update `_cmd_help` text: append `" On a workspace page: add task: <t> · done <n> · add note: <t> · add link: <url> · tasks."`

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass (`check helios` style commands in test_hub must stay green).

- [ ] **Step 5: Commit**

```bash
git add helios/core/brain.py tests/test_pages.py
git commit -m "feat(pages): workspace task/note/link commands + page-scoped agent context"
```

---

### Task 5: Agent inventory scanner — `helios/core/agent_inventory.py`

**Files:**
- Create: `helios/core/agent_inventory.py`
- Test: `tests/test_agent_inventory.py` (new)

**Interfaces:**
- Produces: `scan(home: str | Path | None = None) -> dict` with keys `skills`, `agents`, `workflows`, `mcps`, each a `list[dict]` of `{"name": str, "description": str}` sorted by name; every section `[]` when paths are missing. 60-second module cache keyed by home path: `_CACHE`, cleared in tests. `home` defaults to `Path.home()`.

- [ ] **Step 1: Write the failing tests** (`tests/test_agent_inventory.py`)

```python
"""Agent inventory scanner over a fake ~/.claude tree."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import helios.core.agent_inventory as inv


def _fake_home(tmp: Path) -> Path:
    plug = tmp / ".claude/plugins/cache/mkt/superpowers/1.0/skills/brainstorming"
    plug.mkdir(parents=True)
    (plug / "SKILL.md").write_text(
        "---\nname: brainstorming\ndescription: Refine ideas into designs\n---\nBody")
    user_skill = tmp / ".claude/skills/my-skill"
    user_skill.mkdir(parents=True)
    (user_skill / "SKILL.md").write_text(
        "---\nname: my-skill\ndescription: Personal skill\n---\n")
    agents = tmp / ".claude/agents"
    agents.mkdir(parents=True)
    (agents / "code-reviewer.md").write_text(
        "---\nname: code-reviewer\ndescription: Reviews diffs hard\n---\n")
    wf = tmp / ".claude/workflows"
    wf.mkdir(parents=True)
    (wf / "review-changes.md").write_text("# review-changes workflow")
    (tmp / ".claude.json").write_text(json.dumps(
        {"mcpServers": {"claude-in-chrome": {"command": "x"}, "gmail": {"url": "y"}}}))
    (tmp / ".claude/settings.json").write_text(json.dumps({"model": "whatever"}))
    return tmp


def setup_function(_fn):
    inv._CACHE.clear()


def test_scan_finds_all_sections(tmp_path):
    home = _fake_home(tmp_path)
    out = inv.scan(home=home)
    names = lambda k: [e["name"] for e in out[k]]
    assert "brainstorming" in names("skills") and "my-skill" in names("skills")
    assert names("agents") == ["code-reviewer"]
    assert out["agents"][0]["description"] == "Reviews diffs hard"
    assert names("workflows") == ["review-changes"]
    assert sorted(names("mcps")) == ["claude-in-chrome", "gmail"]


def test_scan_empty_home_degrades(tmp_path):
    out = inv.scan(home=tmp_path)
    assert out == {"skills": [], "agents": [], "workflows": [], "mcps": []}


def test_scan_is_cached(tmp_path, monkeypatch):
    home = _fake_home(tmp_path)
    inv.scan(home=home)
    calls = []
    monkeypatch.setattr(inv, "_scan_skills", lambda h: calls.append(1) or [])
    inv.scan(home=home)                 # cached — scanner not called again
    assert calls == []
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_agent_inventory.py -q`
Expected: FAIL — `ModuleNotFoundError`.

- [ ] **Step 3: Implement** — create `helios/core/agent_inventory.py`:

```python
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


def _entry(name: str, description: str) -> dict:
    return {"name": name, "description": description}


def _scan_skills(home: Path) -> list[dict]:
    found = {}
    roots = list((home / ".claude/plugins/cache").glob("*/*/*/skills/*/SKILL.md")) + \
        list((home / ".claude/skills").glob("*/SKILL.md"))
    for skill_md in roots:
        meta = _frontmatter(skill_md)
        name = meta.get("name") or skill_md.parent.name
        found[name] = _entry(name, meta.get("description", ""))
    return sorted(found.values(), key=lambda e: e["name"])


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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add helios/core/agent_inventory.py tests/test_agent_inventory.py
git commit -m "feat(core): agent inventory scanner (skills/agents/workflows/MCPs)"
```

---

### Task 6: `run <name> [in <repo>]` launch routing (brain)

**Files:**
- Modify: `helios/core/brain.py`
- Test: `tests/test_pages.py` (append)

**Interfaces:**
- Consumes: `agent_inventory.scan()` (Task 5); `Action("session", provider=..., prompt=...)` handling already in the window.
- Produces: `_cmd_run_ops(text, low)` — resolves `run <name> [<extra words>] [in <project>]` against inventory skills+workflows; on match returns `Action("session", provider="claude", prompt="/<name> <extra>")` with the project focused first; unknown names return None (fall through) unless close matches exist, in which case an error Reply naming them. `run tests …` phrasings are never touched.

- [ ] **Step 1: Write the failing tests** (append to `tests/test_pages.py`)

```python
def test_run_skill_launches_session(monkeypatch):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    import helios.core.agent_inventory as inv
    monkeypatch.setattr(inv, "scan", lambda home=None: {
        "skills": [{"name": "deep-research", "description": "d"}],
        "agents": [], "workflows": [{"name": "review-changes", "description": ""}],
        "mcps": []})
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "demo").mkdir()
        b = _brain(tmp)
        b.refresh_projects()
        a = b.dispatch("run deep-research on quantum radios in demo")
        assert a.kind == "session" and a.provider == "claude"
        assert a.prompt.startswith("/deep-research")
        assert "quantum radios" in a.prompt
        assert b.active == "demo"                      # repo got focused
        a = b.dispatch("run review-changes in demo")
        assert a.kind == "session" and a.prompt.strip() == "/review-changes"
        # unknown tool with no close match falls through to the chat agent
        a = b.dispatch("run the numbers for me")
        assert a.kind == "agent"
        # close-but-wrong name gets a helpful error
        a = b.dispatch("run deep-resarch in demo")
        assert a.kind == "reply" and "deep-research" in a.reply.text


def test_run_without_focus_or_repo_errors(monkeypatch):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    import helios.core.agent_inventory as inv
    monkeypatch.setattr(inv, "scan", lambda home=None: {
        "skills": [{"name": "deep-research", "description": "d"}],
        "agents": [], "workflows": [], "mcps": []})
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(tmp)
        a = b.dispatch("run deep-research on gravity")
        assert a.kind == "reply" and a.reply.level == "error"
        assert "focus" in a.reply.text.lower()
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_pages.py -q`
Expected: new tests FAIL (`run deep-research…` reaches the echo agent).

- [ ] **Step 3: Implement** — in `helios/core/brain.py`:

Imports: add `import difflib` and `from . import agent_inventory`.

Add the handler and register it in `_session_action`'s flow — concretely, call it at the TOP of `_session_action` (before the have/tell/ask matching) so both live in the session-routing pass of `dispatch()`:

```python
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
            if not proj:
                return Action("reply", reply=Reply(
                    f"No project matching '{target}'.", level="error"))
            self.active = proj.name
        if not self.current_project():
            return Action("reply", reply=Reply(
                "Focus a project first (say 'focus <name>' or add 'in <project>').",
                level="error"))
        prompt = f"/{name} {rest}".strip()
        return Action("session", provider="claude", prompt=prompt)
```

and at the top of `_session_action`:

```python
        ops = self._run_ops_action(text)
        if ops is not None:
            return ops
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/ -q`
Expected: all pass (test_hub's `run tests for/check` phrasings stay green).

- [ ] **Step 5: Commit**

```bash
git add helios/core/brain.py tests/test_pages.py
git commit -m "feat(agents): run <skill/workflow> in <repo> launches embedded sessions"
```

---

### Task 7: Shell refactor — dock, stacked pages, CommandPage

**Files:**
- Create: `helios/ui/pages/__init__.py` (empty docstring module)
- Create: `helios/ui/pages/command.py`
- Modify: `helios/ui/window.py` (`_build`, new `_build_dock`/`_show_page`/page-action handling in `submit`, `_set_state` fan-out)
- Test: `tests/test_agentic.py` (append import smoke), manual GUI verify

**Interfaces:**
- Consumes: Action kinds `page`/`page_created`/`page_deleted` (Task 3); `Reactor(compact=True)` (Task 1).
- Produces: `CommandPage(window)` — container widget building today's mission-control layout from the window's existing `_build_projects_panel/_build_reactor_panel/_build_agent_panel/_build_log_panel`; `MainWindow._show_page(slug)`, `MainWindow._rebuild_pages()` (dock + stack from `config.pages`), `MainWindow.page_widgets: dict[str, QWidget]`. Workspace/agent-ops slugs get placeholder `QLabel` pages this task (Tasks 8-9 replace them). All state changes fan out: `_set_state` also calls `set_state` on every page orb via `self._orbs: list`.

- [ ] **Step 1: Failing import test** (append to `tests/test_agentic.py`)

```python
def test_command_page_importable():
    import importlib
    mod = importlib.import_module("helios.ui.pages.command")
    assert hasattr(mod, "CommandPage")
```

Run: `.venv/bin/python -m pytest tests/test_agentic.py -q` — expected FAIL.

- [ ] **Step 2: Create `helios/ui/pages/__init__.py`**

```python
"""Command-center pages: each page is one focused widget on the shell's stack."""
```

- [ ] **Step 3: Create `helios/ui/pages/command.py`**

```python
"""The COMMAND page — the original mission-control layout, now one page
among several. It borrows the MainWindow's builder methods so all existing
attribute wiring (project_list, reactor, agent_panel, log) stays intact."""

from __future__ import annotations

from PySide6.QtWidgets import QHBoxLayout, QVBoxLayout, QWidget


class CommandPage(QWidget):
    def __init__(self, window):
        super().__init__()
        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(12)
        middle = QHBoxLayout()
        middle.setSpacing(12)
        middle.addWidget(window._build_projects_panel(), 3)
        middle.addWidget(window._build_reactor_panel(), 4)
        middle.addWidget(window._build_agent_panel(), 4)
        root.addLayout(middle, 3)
        root.addWidget(window._build_log_panel(), 1)
```

- [ ] **Step 4: Rework `helios/ui/window.py`**

Imports: add `from PySide6.QtWidgets import QStackedWidget` (extend the existing QtWidgets import list), `from PySide6.QtGui import QShortcut, QKeySequence` (extend existing QtGui import), `from .pages.command import CommandPage`, `from PySide6.QtWidgets import QLabel` already imported.

In `__init__`, after `self._badges ... = {}` add `self._orbs: list = []` and `self.page_widgets: dict = {}`.

Replace `_build` (currently builds topbar + middle row + log + command bar) with:

```python
    def _build(self):
        root = QVBoxLayout(self)
        root.setContentsMargins(18, 14, 18, 16)
        root.setSpacing(12)
        root.addLayout(self._build_topbar())

        body = QHBoxLayout()
        body.setSpacing(12)
        self.dock = QVBoxLayout()
        self.dock.setSpacing(6)
        dock_wrap = QWidget()
        dock_wrap.setLayout(self.dock)
        dock_wrap.setFixedWidth(150)
        body.addWidget(dock_wrap)

        self.stack = QStackedWidget()
        body.addWidget(self.stack, 1)
        root.addLayout(body, 1)

        root.addLayout(self._build_command_bar())
        self._rebuild_pages()
```

Add page management methods:

```python
    # -- pages ----------------------------------------------------------------
    def _rebuild_pages(self):
        """(Re)build the dock buttons and page stack from config.pages."""
        while self.dock.count():
            item = self.dock.takeAt(0)
            if item.widget():
                item.widget().deleteLater()
        while self.stack.count():
            w = self.stack.widget(0)
            self.stack.removeWidget(w)
            if w not in self.page_widgets.values():
                w.deleteLater()
        self._orbs.clear()
        self._dock_buttons = {}

        for i, page in enumerate(self.config.pages):
            slug = page["slug"]
            if slug not in self.page_widgets:
                self.page_widgets[slug] = self._make_page(page)
            self.stack.addWidget(self.page_widgets[slug])
            btn = QPushButton(page["title"])
            btn.setCheckable(True)
            btn.setStyleSheet(self._btn_css())
            btn.clicked.connect(lambda _=False, s=slug: self._show_page(s))
            self.dock.addWidget(btn)
            self._dock_buttons[slug] = btn
            if i < 9:
                QShortcut(QKeySequence(f"Ctrl+{i + 1}"), self,
                          activated=lambda s=slug: self._show_page(s))
        self.dock.addStretch()
        active = self.config.active_page or "command"
        if active not in self.page_widgets:
            active = "command"
        self._show_page(active)

    def _make_page(self, page: dict) -> QWidget:
        if page["kind"] == "command":
            return CommandPage(self)
        # Tasks 8-9 replace these placeholders with real pages.
        placeholder = QLabel(f"{page['title']} — page under construction")
        placeholder.setAlignment(Qt.AlignCenter)
        placeholder.setStyleSheet(f"color:{theme.TEXT_DIM};")
        return placeholder

    def _show_page(self, slug: str):
        widget = self.page_widgets.get(slug)
        if widget is None:
            return
        self.stack.setCurrentWidget(widget)
        self.config.active_page = slug
        for s, b in self._dock_buttons.items():
            b.setChecked(s == slug)
```

In `submit()`, add handling for the page action kinds BEFORE the session branches:

```python
        if action.kind == "page":
            self._on_reply(action.reply)
            self._show_page(action.prompt)
            return
        if action.kind in ("page_created", "page_deleted"):
            self._on_reply(action.reply)
            if action.kind == "page_deleted":
                self.page_widgets.pop(action.prompt, None)
            self._rebuild_pages()
            if action.kind == "page_created":
                self._show_page(action.prompt)
            return
```

In `_set_state`, after the existing reactor update, fan out to orbs:

```python
        for orb in self._orbs:
            orb.set_state(state)
```

(`self._orbs` is populated by workspace/agent-ops pages in Tasks 8-9; empty this task.)

- [ ] **Step 5: Verify**

Run: `.venv/bin/python -m pytest tests/ -q` — all pass.
GUI check (Global Constraints pattern, log `/tmp/helios-task7.log`): window shows the dock (COMMAND highlighted, four other page buttons), COMMAND page identical to before, placeholders on other pages, `go to clothing` switches and highlights, Ctrl(Cmd)+1 returns to COMMAND.

- [ ] **Step 6: Commit**

```bash
git add helios/ui/pages/__init__.py helios/ui/pages/command.py helios/ui/window.py tests/test_agentic.py
git commit -m "feat(ui): paged shell with left dock; command page extracted"
```

---

### Task 8: WorkspacePage widget

**Files:**
- Create: `helios/ui/pages/workspace_page.py`
- Modify: `helios/ui/window.py` (`_make_page` workspace branch; reply mirroring + refresh in `_on_reply`)
- Test: `tests/test_agentic.py` (append import smoke), manual GUI verify

**Interfaces:**
- Consumes: `Workspace` (Task 2) via `window.brain.workspace_for(slug)`; `Reactor(compact=True)` (Task 1).
- Produces: `WorkspacePage(window, page: dict)` with `refresh()` (reloads lists from the model) and `append_log(who, text, level)`; registers its orb in `window._orbs`.

- [ ] **Step 1: Failing import test** (append to `tests/test_agentic.py`)

```python
def test_workspace_page_importable():
    import importlib
    mod = importlib.import_module("helios.ui.pages.workspace_page")
    assert hasattr(mod, "WorkspacePage")
```

Run to confirm FAIL, then:

- [ ] **Step 2: Create `helios/ui/pages/workspace_page.py`**

```python
"""A workspace page: tasks, notes & links, page log — plus the live orb."""

from __future__ import annotations

import html

from PySide6.QtCore import Qt, QUrl
from PySide6.QtGui import QDesktopServices
from PySide6.QtWidgets import (
    QFrame, QHBoxLayout, QLabel, QListWidget, QListWidgetItem, QTextEdit,
    QVBoxLayout, QWidget,
)

from .. import theme
from ..reactor import Reactor


class WorkspacePage(QWidget):
    def __init__(self, window, page: dict):
        super().__init__()
        self.window = window
        self.page = page
        self.workspace = window.brain.workspace_for(page["slug"])

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(10)

        head = QHBoxLayout()
        title = QLabel(page["title"])
        title.setStyleSheet(f"color:{theme.EMBER}; font-size:18px; letter-spacing:4px;")
        head.addWidget(title)
        head.addStretch()
        self.orb = Reactor(compact=True)
        self.orb.setFixedSize(140, 140)
        head.addWidget(self.orb)
        root.addLayout(head)
        window._orbs.append(self.orb)

        cols = QHBoxLayout()
        cols.setSpacing(12)
        cols.addWidget(self._tasks_panel(), 1)
        cols.addWidget(self._notes_panel(), 1)
        root.addLayout(cols, 2)

        frame, lay = window._panel("PAGE LOG")
        self.log = QTextEdit()
        self.log.setReadOnly(True)
        self.log.setStyleSheet(
            f"QTextEdit{{background:transparent;border:none;font-size:12px;color:{theme.TEXT};}}")
        lay.addWidget(self.log, 1)
        root.addWidget(frame, 1)

        self.refresh()

    def _tasks_panel(self):
        frame, lay = self.window._panel("TASKS")
        hint = QLabel("add task: <text> · done <n> · remove task <n>")
        hint.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:10px;")
        self.task_list = QListWidget()
        self.task_list.setStyleSheet(
            "QListWidget{background:transparent;border:none;font-size:12px;}"
            "QListWidget::item{padding:5px 4px;}")
        self.task_list.itemChanged.connect(self._task_toggled)
        lay.addWidget(self.task_list, 1)
        lay.addWidget(hint)
        return frame

    def _notes_panel(self):
        frame, lay = self.window._panel("NOTES & LINKS")
        hint = QLabel("add note: <text> · add link: <url> [label]")
        hint.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:10px;")
        self.notes_list = QListWidget()
        self.notes_list.setWordWrap(True)
        self.notes_list.setStyleSheet(
            "QListWidget{background:transparent;border:none;font-size:12px;}"
            "QListWidget::item{padding:5px 4px;}")
        self.notes_list.itemActivated.connect(self._open_link)
        lay.addWidget(self.notes_list, 1)
        lay.addWidget(hint)
        return frame

    # -- data <-> widgets ------------------------------------------------------
    def refresh(self):
        self.task_list.blockSignals(True)
        self.task_list.clear()
        for t in self.workspace.tasks:
            item = QListWidgetItem(t["text"])
            item.setFlags(item.flags() | Qt.ItemIsUserCheckable)
            item.setCheckState(Qt.Checked if t["done"] else Qt.Unchecked)
            if t["done"]:
                item.setForeground(theme.c(theme.TEXT_DIM))
            self.task_list.addItem(item)
        self.task_list.blockSignals(False)

        self.notes_list.clear()
        for n in self.workspace.notes:
            self.notes_list.addItem(QListWidgetItem(f"• {n}"))
        for l in self.workspace.links:
            label = l["label"] or l["url"]
            item = QListWidgetItem(f"↗ {label}")
            item.setData(Qt.UserRole, l["url"])
            item.setForeground(theme.c(theme.EMBER))
            item.setToolTip(l["url"])
            self.notes_list.addItem(item)

    def _task_toggled(self, item):
        n = self.task_list.row(item) + 1
        self.workspace.set_done(n, item.checkState() == Qt.Checked)
        self.refresh()

    def _open_link(self, item):
        url = item.data(Qt.UserRole)
        if url:
            QDesktopServices.openUrl(QUrl(url))

    def append_log(self, who, text, level):
        colors = {"you": theme.TEXT_DIM, "assistant": theme.TEXT,
                  "system": theme.EMBER_DIM, "error": theme.ALERT}
        safe = html.escape(text).replace("\n", "<br>")
        self.log.append(
            f'<span style="color:{theme.TEXT_DIM};font-size:10px;">{who} </span>'
            f'<span style="color:{colors.get(level, theme.TEXT)};">{safe}</span>')
```

- [ ] **Step 3: Wire into the window** — in `helios/ui/window.py`:

Import: `from .pages.workspace_page import WorkspacePage`.

`_make_page`: replace the placeholder branch for workspace kind:

```python
        if page["kind"] == "workspace":
            return WorkspacePage(self, page)
```

(keep the placeholder for `agent_ops` until Task 9).

In `_log`, mirror onto the active workspace page and refresh it after workspace-changing replies — append at the end of `_log`:

```python
        page_widget = self.page_widgets.get(self.config.active_page)
        if isinstance(page_widget, WorkspacePage):
            page_widget.append_log(who, text, level)
            page_widget.refresh()
```

- [ ] **Step 4: Verify**

Run: `.venv/bin/python -m pytest tests/ -q` — all pass.
GUI check (log `/tmp/helios-task8.log`): `go to clothing`, `add task: order fabric samples` shows the task with a checkbox; clicking the checkbox persists (restart shows it done); `add link: https://example.com demo` shows `↗ demo`, double-click opens the browser; the orb animates top-right and pulses when HELIOS speaks.

- [ ] **Step 5: Commit**

```bash
git add helios/ui/pages/workspace_page.py helios/ui/window.py tests/test_agentic.py
git commit -m "feat(ui): workspace pages with tasks, notes, links and live orb"
```

---

### Task 9: AgentOpsPage

**Files:**
- Create: `helios/ui/pages/agent_ops.py`
- Modify: `helios/ui/window.py` (`_make_page` agent_ops branch)
- Test: `tests/test_agentic.py` (append import smoke), manual GUI verify

**Interfaces:**
- Consumes: `agent_inventory.scan()` (Task 5); `Reactor(compact=True)`.
- Produces: `AgentOpsPage(window)` — four columns (SKILLS/AGENTS/WORKFLOWS/MCP SERVERS) with counts in headers, tooltips carry descriptions; rescans on `showEvent` via a background thread + `window.signals.replied`-safe pattern (its own signal).

- [ ] **Step 1: Failing import test** (append to `tests/test_agentic.py`)

```python
def test_agent_ops_page_importable():
    import importlib
    mod = importlib.import_module("helios.ui.pages.agent_ops")
    assert hasattr(mod, "AgentOpsPage")
```

- [ ] **Step 2: Create `helios/ui/pages/agent_ops.py`**

```python
"""Agent Ops — the live inventory of the user's Claude arsenal.

Scans ~/.claude on show (off the UI thread; the scanner caches for 60s) and
lists skills, agents, workflows and MCP servers. Launching happens through
the command bar: `run <skill> in <repo>` (handled by the brain)."""

from __future__ import annotations

import threading

from PySide6.QtCore import QObject, Signal
from PySide6.QtWidgets import (
    QHBoxLayout, QLabel, QListWidget, QListWidgetItem, QVBoxLayout, QWidget,
)

from .. import theme
from ..reactor import Reactor
from ...core import agent_inventory


class _OpsSignals(QObject):
    scanned = Signal(object)      # inventory dict


class AgentOpsPage(QWidget):
    def __init__(self, window):
        super().__init__()
        self.window = window
        self._signals = _OpsSignals()
        self._signals.scanned.connect(self._render)

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(10)

        head = QHBoxLayout()
        title = QLabel("AGENT OPS")
        title.setStyleSheet(f"color:{theme.EMBER}; font-size:18px; letter-spacing:4px;")
        head.addWidget(title)
        head.addStretch()
        self.orb = Reactor(compact=True)
        self.orb.setFixedSize(140, 140)
        head.addWidget(self.orb)
        root.addLayout(head)
        window._orbs.append(self.orb)

        hint = QLabel("Launch: run <skill-or-workflow> [args] in <repo> — output "
                      "streams to the COMMAND page's agent panel.")
        hint.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:11px;")
        root.addWidget(hint)

        cols = QHBoxLayout()
        cols.setSpacing(12)
        self._lists = {}
        for key, label in (("skills", "SKILLS"), ("agents", "AGENTS"),
                           ("workflows", "WORKFLOWS"), ("mcps", "MCP SERVERS")):
            frame, lay = window._panel(label)
            lst = QListWidget()
            lst.setStyleSheet(
                "QListWidget{background:transparent;border:none;font-size:11px;}"
                "QListWidget::item{padding:4px 3px;}")
            lay.addWidget(lst, 1)
            cols.addWidget(frame, 1)
            self._lists[key] = (frame, lay.itemAt(0).widget(), lst)  # (frame, header, list)
        root.addLayout(cols, 1)

    def showEvent(self, event):
        super().showEvent(event)
        threading.Thread(
            target=lambda: self._signals.scanned.emit(agent_inventory.scan()),
            daemon=True).start()

    def _render(self, inventory: dict):
        labels = {"skills": "SKILLS", "agents": "AGENTS",
                  "workflows": "WORKFLOWS", "mcps": "MCP SERVERS"}
        for key, (_frame, header, lst) in self._lists.items():
            entries = inventory.get(key, [])
            header.setText(f"{labels[key]} ({len(entries)})")
            lst.clear()
            for e in entries:
                item = QListWidgetItem(f"• {e['name']}")
                if e.get("description"):
                    item.setToolTip(e["description"])
                lst.addItem(item)
```

- [ ] **Step 3: Wire into the window** — import `from .pages.agent_ops import AgentOpsPage`; in `_make_page` replace the remaining placeholder branch:

```python
        if page["kind"] == "agent_ops":
            return AgentOpsPage(self)
        placeholder = QLabel(...)      # keep only as final fallback for unknown kinds
```

- [ ] **Step 4: Verify**

Run: `.venv/bin/python -m pytest tests/ -q` — all pass.
GUI check (log `/tmp/helios-task9.log`): `go to agent ops` shows four columns with real counts from this machine (~30+ skills); hover shows descriptions; `run brainstorming in helios` starts a session (visible on COMMAND page's agent panel).

- [ ] **Step 5: Commit**

```bash
git add helios/ui/pages/agent_ops.py helios/ui/window.py tests/test_agentic.py
git commit -m "feat(ui): agent ops page with live ~/.claude inventory"
```

---

### Task 10: Docs + final verification

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update README.md** — add to *What it does*:

```markdown
- **A command center for your whole life** — pages, not just repos: HARDWARE PROJECTS, YOUTUBE CHANNEL, CLOTHING LINE (each with voice-managed tasks, notes, links and its own log — the agent gets that page's context), an AGENT OPS page listing your real Claude skills/agents/workflows/MCP servers (`run deep-research in helios` fires one), and `create page <name>` for anything new. The reactor rides along on every page and pulses like a voice while HELIOS speaks.
```

and to the Commands table:

```markdown
| `go to <page>` / `pages` / `create page <name>` / `delete page <name>` | Navigate and manage command-center pages |
| `add task: <t>` / `done <n>` / `add note: <t>` / `add link: <url>` / `tasks` | Manage the current workspace page |
| `run <skill-or-workflow> [args] in <repo>` | Launch a Claude skill/workflow as an embedded session |
```

- [ ] **Step 2: Full verification**

Run: `.venv/bin/python -m pytest tests/ -q` — expected ~75 passing, 0 failures.
GUI (log `/tmp/helios-task10.log`): full walkthrough — dock navigation, workspace add/check/link, agent-ops counts, `create page candles` adds a dock button live, speaking pulse visible during the greeting.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: multi-page command center"
```
