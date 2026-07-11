"""Core logic tests — no GUI, no network. Run: python tests/test_core.py"""

import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.core import projects as pj
from helios.core.config import Config
from helios.core.agents import Registry, EchoAgent
from helios.core.brain import Brain


def _make_repo(root: Path, name: str, git: bool, dirty: bool = False):
    d = root / name
    d.mkdir()
    if git:
        subprocess.run(["git", "init", "-q"], cwd=d)
        subprocess.run(["git", "config", "user.email", "t@t.co"], cwd=d)
        subprocess.run(["git", "config", "user.name", "t"], cwd=d)
        (d / "a.txt").write_text("hi")
        subprocess.run(["git", "add", "-A"], cwd=d)
        subprocess.run(["git", "commit", "-qm", "init"], cwd=d)
        if dirty:
            (d / "a.txt").write_text("changed")
    return d


def test_scan_and_status():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _make_repo(root, "alpha", git=True)
        _make_repo(root, "beta", git=True, dirty=True)
        (root / "plain").mkdir()
        found = pj.scan(str(root))
        names = [p.name for p in found]
        assert names == ["alpha", "beta", "plain"], names
        beta = pj.find(found, "beta")
        assert beta.is_git and beta.dirty, "beta should be dirty"
        assert not pj.find(found, "plain").is_git
        # fuzzy match
        assert pj.find(found, "alp").name == "alpha"
        assert pj.find(found, "nope") is None


def test_echo_agent():
    a = EchoAgent()
    assert a.available()
    assert "heard" in a.ask("do a thing").lower()


def test_registry_switch():
    cfg = Config(gemini_key="", anthropic_key="")
    reg = Registry(cfg)
    assert reg.active == "echo"
    ok, _ = reg.switch("gemini")          # no key -> refused
    assert not ok and reg.active == "echo"
    ok, _ = reg.switch("nonsense")
    assert not ok
    ok, _ = reg.switch("echo")
    assert ok


def test_brain_builtin_commands():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _make_repo(root, "alpha", git=True)
        _make_repo(root, "beta", git=True, dirty=True)
        cfg = Config(projects_dir=str(root))
        brain = Brain(cfg, Registry(cfg))
        brain.refresh_projects()

        r = brain.handle("list projects")
        assert "2 projects" in r.text and "1 with uncommitted" in r.text, r.text

        r = brain.handle("status of beta")
        assert "beta" in r.text.lower()

        r = brain.handle("what time is it")
        assert ":" in r.text

        r = brain.handle("help")
        assert r.level == "system"

        r = brain.handle("use claude")            # no key
        assert r.level == "error"

        r = brain.handle("open nonexistentproject")
        assert r.level == "error"


def test_brain_forwards_to_agent():
    cfg = Config(projects_dir="/nonexistent-dir-xyz")
    brain = Brain(cfg, Registry(cfg))
    r = brain.handle("tell me a joke")            # falls through to echo agent
    assert "heard" in r.text.lower()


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
