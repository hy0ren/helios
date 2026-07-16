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
            if not isinstance(raw, dict):
                raise json.JSONDecodeError("top level is not an object", "", 0)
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
                self.path.rename(self.path.parent / (self.path.name + ".bad"))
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
