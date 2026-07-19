"""Connections store — a small people knowledgebase per page.

Run: python tests/test_connections.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.core.connections import Connections


def _store(tmp):
    return Connections("connections", data_dir=tmp)


def test_starts_empty(tmp_path):
    assert _store(tmp_path).people == []


def test_add_returns_person_and_persists(tmp_path):
    c = _store(tmp_path)
    p = c.add_person("Alex Chen")
    assert p["name"] == "Alex Chen"
    # every field exists so the detail view never KeyErrors
    assert set(p) == {"name", "met", "context", "notes", "links"}
    # a fresh store reads it back
    assert _store(tmp_path).people[0]["name"] == "Alex Chen"


def test_blank_name_is_rejected(tmp_path):
    c = _store(tmp_path)
    assert c.add_person("   ") is None
    assert c.people == []


def test_update_fields(tmp_path):
    c = _store(tmp_path)
    c.add_person("Sam Rivera")
    assert c.update_person(0, met="robotics club", notes="great with motors")
    assert c.people[0]["met"] == "robotics club"
    assert c.people[0]["notes"] == "great with motors"
    # persisted
    assert _store(tmp_path).people[0]["met"] == "robotics club"


def test_update_out_of_range_is_safe(tmp_path):
    c = _store(tmp_path)
    assert not c.update_person(5, met="x")


def test_update_ignores_unknown_fields(tmp_path):
    c = _store(tmp_path)
    c.add_person("Jo")
    c.update_person(0, name="Jo Kim", bogus="nope")
    assert c.people[0]["name"] == "Jo Kim"
    assert "bogus" not in c.people[0]


def test_remove(tmp_path):
    c = _store(tmp_path)
    c.add_person("A"); c.add_person("B")
    assert c.remove_person(0)
    assert [p["name"] for p in c.people] == ["B"]


def test_corrupt_file_starts_empty(tmp_path):
    c = _store(tmp_path)
    c.add_person("A")
    c.path.write_text("{ not json")
    fresh = _store(tmp_path)
    assert fresh.people == []
    assert (c.path.parent / (c.path.name + ".bad")).exists()


if __name__ == "__main__":
    import tempfile
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for fn in fns:
        with tempfile.TemporaryDirectory() as d:
            fn(Path(d))
        print(f"  ok  {fn.__name__}")
    print(f"\n{len(fns)} passed")
