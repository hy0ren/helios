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


def test_skills_carry_their_source_group(tmp_path):
    home = _fake_home(tmp_path)
    out = inv.scan(home=home)
    by_name = {e["name"]: e for e in out["skills"]}
    # a plugin skill is tagged with its plugin; a loose skill is "personal"
    assert by_name["brainstorming"]["group"] == "superpowers"
    assert by_name["my-skill"]["group"] == "personal"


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
