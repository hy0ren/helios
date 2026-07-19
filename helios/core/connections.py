"""A per-page people knowledgebase: friends and connections with structured
fields you can look up later.

Sibling to workspace.py and it borrows the same durability rules: atomic
writes (tmp + os.replace) so a crash can't tear the file, and a corrupt file
is set aside as <slug>.connections.json.bad rather than crashing the app.
Stdlib only — no Qt.
"""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

from .workspace import DATA_DIR

# The fields every person carries. Fixed so the detail view can render each
# one without guarding for missing keys.
FIELDS = ("met", "context", "notes")


def _blank(name: str) -> dict:
    return {"name": name, "met": "", "context": "", "notes": "", "links": []}


class Connections:
    def __init__(self, slug: str, data_dir: str | Path | None = None):
        self.slug = slug
        self._dir = Path(data_dir) if data_dir else DATA_DIR
        self.people: list[dict] = []
        self._load()

    @property
    def path(self) -> Path:
        return self._dir / f"{self.slug}.connections.json"

    def _load(self) -> None:
        if not self.path.exists():
            return
        try:
            raw = json.loads(self.path.read_text())
            if not isinstance(raw, dict):
                raise json.JSONDecodeError("top level is not an object", "", 0)
            for p in raw.get("people", []):
                if not isinstance(p, dict):
                    continue
                person = _blank(str(p.get("name", "")))
                for f in FIELDS:
                    person[f] = str(p.get(f, ""))
                person["links"] = [str(l) for l in p.get("links", [])]
                self.people.append(person)
        except (json.JSONDecodeError, OSError):
            try:
                self.path.rename(self.path.parent / (self.path.name + ".bad"))
            except OSError:
                pass
            self.people = []

    def save(self) -> Path:
        self._dir.mkdir(parents=True, exist_ok=True)
        payload = json.dumps({"people": self.people}, indent=2)
        fd, tmp = tempfile.mkstemp(dir=self._dir, suffix=".swap")
        try:
            with os.fdopen(fd, "w") as f:
                f.write(payload + "\n")
            os.replace(tmp, self.path)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        return self.path

    # -- people (0-based indices, matching the list rows) --------------------
    def add_person(self, name: str) -> dict | None:
        name = name.strip()
        if not name:
            return None
        person = _blank(name)
        self.people.append(person)
        self.save()
        return person

    def update_person(self, i: int, **fields) -> bool:
        if not 0 <= i < len(self.people):
            return False
        allowed = ("name",) + FIELDS + ("links",)
        for key, val in fields.items():
            if key in allowed:
                self.people[i][key] = val
        self.save()
        return True

    def remove_person(self, i: int) -> bool:
        if not 0 <= i < len(self.people):
            return False
        del self.people[i]
        self.save()
        return True
