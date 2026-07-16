"""Tests for the tool loop, tools, and streaming — no GUI, no network.

Uses a scripted fake agent so the ReAct-lite loop is exercised deterministically.
Run: python tests/test_agentic.py
"""

import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.core.config import Config
from helios.core.agents import Registry, EchoAgent
from helios.core.brain import Brain
from helios.core import tools as tools_mod
from helios.core import loop as loop_mod


def _repo(root: Path, name: str, dirty=False):
    d = root / name
    d.mkdir()
    subprocess.run(["git", "init", "-q"], cwd=d)
    subprocess.run(["git", "config", "user.email", "t@t.co"], cwd=d)
    subprocess.run(["git", "config", "user.name", "t"], cwd=d)
    (d / "a.txt").write_text("hi")
    subprocess.run(["git", "add", "-A"], cwd=d)
    subprocess.run(["git", "commit", "-qm", "i"], cwd=d)
    if dirty:
        (d / "a.txt").write_text("changed")
    return d


class ScriptedAgent:
    """Returns pre-scripted replies in order — simulates a model deciding to
    call a tool, then answering."""
    name = "scripted"

    def __init__(self, replies):
        self.replies = list(replies)
        self.i = 0
        self.prompts = []

    def available(self):
        return True

    def ask(self, prompt, context=""):
        self.prompts.append(prompt)
        r = self.replies[min(self.i, len(self.replies) - 1)]
        self.i += 1
        return r


def _brain(root):
    cfg = Config(projects_dir=str(root))
    b = Brain(cfg, Registry(cfg))
    b.refresh_projects()
    return b


def test_tools_execute():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _repo(root, "alpha", dirty=True)
        b = _brain(root)
        out = tools_mod.execute("list_projects", {}, b)
        assert "alpha" in out
        st = tools_mod.execute("status", {"project": "alpha"}, b)
        assert "alpha" in st
        bad = tools_mod.execute("nope", {}, b)
        assert "Unknown tool" in bad
        # describe() lists tool names for the prompt
        assert "list_projects" in tools_mod.describe()


def test_loop_calls_tool_then_answers():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _repo(root, "alpha", dirty=True)
        b = _brain(root)
        agent = ScriptedAgent([
            '{"tool": "status", "args": {"project": "alpha"}}',
            "Alpha has uncommitted changes on master.",
        ])
        events = []
        final = loop_mod.run(agent, b, "how is alpha doing?",
                             emit=lambda k, p: events.append((k, p)))
        kinds = [k for k, _ in events]
        assert "tool" in kinds, kinds
        assert "observation" in kinds, kinds
        assert kinds[-1] == "final"
        assert "Alpha" in final
        # the observation actually ran the real git tool
        obs = next(p for k, p in events if k == "observation")
        assert "alpha" in obs


def test_loop_direct_answer_no_tool():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        agent = ScriptedAgent(["Just a plain answer."])
        events = []
        final = loop_mod.run(agent, b, "hi", emit=lambda k, p: events.append((k, p)))
        assert final == "Just a plain answer."
        assert [k for k, _ in events] == ["final"]


def test_echo_streaming():
    chunks = list(EchoAgent().stream("do a thing"))
    assert len(chunks) > 1, "echo should stream multiple chunks"
    assert "heard" in "".join(chunks).lower()


def test_dispatch_routing():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _repo(root, "alpha")
        b = _brain(root)
        a1 = b.dispatch("list projects")
        assert a1.kind == "reply"
        a2 = b.dispatch("write me a haiku about alpha")
        assert a2.kind == "agent" and a2.agent is not None and a2.prompt


def test_agent_panel_importable_without_display():
    # Import only — constructing widgets needs a QApplication/display.
    import importlib
    mod = importlib.import_module("helios.ui.agent_panel")
    assert hasattr(mod, "AgentPanel")


def test_command_page_importable():
    import importlib
    mod = importlib.import_module("helios.ui.pages.command")
    assert hasattr(mod, "CommandPage")


def test_workspace_page_importable():
    import importlib
    mod = importlib.import_module("helios.ui.pages.workspace_page")
    assert hasattr(mod, "WorkspacePage")


def test_agent_ops_page_importable():
    import importlib
    mod = importlib.import_module("helios.ui.pages.agent_ops")
    assert hasattr(mod, "AgentOpsPage")


if __name__ == "__main__":
    failures = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print(f"OK   {name}")
            except AssertionError as e:
                failures += 1
                print(f"FAIL {name}: {e}")
    sys.exit(1 if failures else 0)
