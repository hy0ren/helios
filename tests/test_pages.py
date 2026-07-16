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


def test_add_link_strips_dictated_trailing_punctuation(monkeypatch, tmp_path):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    import helios.core.workspace as ws_mod
    monkeypatch.setattr(ws_mod, "DATA_DIR", tmp_path)
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(tmp)
        b.config.active_page = "clothing"
        b.handle("add link: https://supplier.com.")
        assert b.workspace_for("clothing").links[0]["url"] == "https://supplier.com"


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


def test_run_keeps_topic_ending_in_word_when_not_a_repo(monkeypatch):
    monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
    import helios.core.agent_inventory as inv
    monkeypatch.setattr(inv, "scan", lambda home=None: {
        "skills": [{"name": "deep-research", "description": "d"}],
        "agents": [], "workflows": [], "mcps": []})
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "demo").mkdir()
        b = _brain(tmp)
        b.refresh_projects()
        b.active = "demo"
        a = b.dispatch("run deep-research on trends in fashion")
        assert a.kind == "session"
        assert "trends in fashion" in a.prompt      # topic survived intact
