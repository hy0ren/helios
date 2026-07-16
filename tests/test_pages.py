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


def test_projects_win_over_pages_for_ambiguous_verbs(monkeypatch):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "hardware").mkdir()          # a real repo shadowing a page slug
        b = _brain(tmp)
        b.refresh_projects()
        a = b.dispatch("switch to hardware")
        assert a.kind == "reply" and "working in hardware" in a.reply.text.lower()
        a = b.dispatch("show hardware")
        assert a.kind == "reply" and "working in hardware" in a.reply.text.lower()
        # explicit "page" phrasing always wins, even with the colliding repo
        a = b.dispatch("hardware page")
        assert a.kind == "page" and a.prompt == "hardware"
        a = b.dispatch("page hardware")
        assert a.kind == "page" and a.prompt == "hardware"
