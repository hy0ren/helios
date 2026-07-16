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


def test_valid_json_wrong_shape_recovers_like_corrupt():
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "hw.json").write_text("[1, 2, 3]")      # valid JSON, not a dict
        w = Workspace("hw", data_dir=tmp)
        assert w.tasks == [] and w.notes == [] and w.links == []
        assert (Path(tmp) / "hw.json.bad").exists()
