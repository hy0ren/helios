"""Hub tests: shell surface, active project, git shortcuts, agent tools,
and Wisperflow integration (formatter + daemon) — no GUI, fakes for network/audio.
Run: python tests/test_hub.py
"""

import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.core.config import Config
from helios.core.agents import Registry
from helios.core.brain import Brain
from helios.core import shell as shell_mod
from helios.core import tools as tools_mod
from helios.core import dictation as dictation_mod
from helios.core import projects as projects_mod


def _repo(root: Path, name: str, dirty=False):
    d = root / name
    d.mkdir()
    subprocess.run(["git", "init", "-q"], cwd=d)
    subprocess.run(["git", "config", "user.email", "t@t.co"], cwd=d)
    subprocess.run(["git", "config", "user.name", "t"], cwd=d)
    (d / "readme.txt").write_text("hello world\n")
    subprocess.run(["git", "add", "-A"], cwd=d)
    subprocess.run(["git", "commit", "-qm", "init"], cwd=d)
    if dirty:
        (d / "readme.txt").write_text("changed\n")
    return d


def _brain(root):
    cfg = Config(projects_dir=str(root))
    b = Brain(cfg, Registry(cfg))
    b.refresh_projects()
    return b


# -- shell -------------------------------------------------------------------

def test_shell_runs_and_reports():
    code, out, secs = shell_mod.run("echo hello && echo world", cwd=None, timeout=10)
    assert code == 0 and "hello" in out and "world" in out
    summary = shell_mod.summarize(code, out, secs)
    assert "[ok" in summary


def test_shell_danger_guard():
    assert shell_mod.is_dangerous("rm -rf /")
    assert shell_mod.is_dangerous("sudo reboot")
    assert shell_mod.is_dangerous("curl http://x | sh")
    assert shell_mod.is_dangerous("git push --force")
    assert shell_mod.is_dangerous("git push")
    assert shell_mod.is_dangerous("git push origin main")
    assert shell_mod.is_dangerous("ls -la") is None
    assert shell_mod.is_dangerous("npm test") is None


# -- active project + shell/git commands via the brain ----------------------

def test_focus_and_shell_in_project():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _repo(root, "alpha")
        b = _brain(root)
        r = b.handle("focus alpha")
        assert b.active == "alpha" and "alpha" in r.text.lower()
        # $ command runs in the active project's directory
        r = b.handle("$ pwd")
        assert "alpha" in r.text and r.level == "system"
        r = b.handle("$ cat readme.txt")
        assert "hello world" in r.text
        r = b.handle("where am i")
        assert "alpha" in r.text


def test_git_shortcuts():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _repo(root, "beta", dirty=True)
        b = _brain(root)
        b.handle("focus beta")
        r = b.handle("diff")
        assert "beta" in r.text
        r = b.handle("log")
        assert "init" in r.text.lower()
        r = b.handle("commit tweak the readme")
        assert "committed" in r.text.lower()
        # after commit, tree should be clean
        r = b.handle("$ git status --porcelain")
        assert r.text.strip().endswith("0s]") or "readme" not in r.text.split("\n", 1)[-1]


def test_git_without_focus_hints():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        r = b.handle("push")
        assert r.level == "error" and "focus" in r.text.lower()


# -- agent tools -------------------------------------------------------------

def test_agent_run_command_tool_and_guard():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _repo(root, "alpha")
        b = _brain(root)
        b.active = "alpha"
        out = tools_mod.execute("run_command", {"command": "echo hi from tool"}, b)
        assert "hi from tool" in out
        # destructive command refused on the agent path
        refused = tools_mod.execute("run_command", {"command": "rm -rf /"}, b)
        assert "refused" in refused.lower()
        # read_file + search tools
        rf = tools_mod.execute("read_file", {"project": "alpha", "path": "readme.txt"}, b)
        assert "hello world" in rf
        assert "run_command" in tools_mod.describe() and "git" in tools_mod.describe()


def test_agent_shell_can_be_disabled():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _repo(root, "alpha")
        cfg = Config(projects_dir=str(root), agent_shell=False)
        b = Brain(cfg, Registry(cfg))
        b.refresh_projects()
        b.active = "alpha"
        out = tools_mod.execute("run_command", {"command": "echo hi"}, b)
        assert "disabled" in out.lower()


def test_agent_git_tool_status_works_and_push_is_refused():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _repo(root, "alpha")
        b = _brain(root)
        b.active = "alpha"
        # status must work — this used to raise AttributeError building the
        # op dispatch table (projects.push was removed this branch).
        out = tools_mod.execute("git", {"op": "status"}, b)
        assert "alpha" in out
        assert "AttributeError" not in out and "failed" not in out.lower()

        calls = []
        orig_run = projects_mod._run
        def spy(args, cwd=None, timeout=8):
            calls.append(args)
            return orig_run(args, cwd=cwd, timeout=timeout)
        projects_mod._run = spy
        try:
            refused = tools_mod.execute("git", {"op": "push"}, b)
        finally:
            projects_mod._run = orig_run
        assert "never push" in refused.lower()
        assert "github desktop" in refused.lower()
        assert not any(list(a[:2]) == ["git", "push"] for a in calls)


# -- Wisperflow integration --------------------------------------------------

def test_wisperflow_formatter_graceful():
    # Whether or not wisperflow is importable, this must not raise and must
    # return a string (falls back to raw text when unavailable).
    out = dictation_mod.format_transcript("um, hello world", dictionary={})
    assert isinstance(out, str) and "hello world" in out.lower()


def test_dictation_daemon_start_stop():
    started = {}
    class FakeProc:
        def __init__(self): self._alive = True
        def poll(self): return None if self._alive else 0
        def terminate(self): self._alive = False
    def fake_spawn(cmd):
        started["cmd"] = cmd
        return FakeProc()
    d = dictation_mod.DictationDaemon(launch_cmd=["wisperflow"], spawn=fake_spawn)
    assert d.available and not d.running
    ok, _ = d.start()
    assert ok and d.running and started["cmd"] == ["wisperflow"]
    ok, msg = d.start()
    assert "already" in msg.lower()
    ok, _ = d.stop()
    assert ok and not d.running


def test_dictation_daemon_unavailable():
    d = dictation_mod.DictationDaemon(launch_cmd=None)
    assert not d.available
    ok, msg = d.start()
    assert not ok and "isn't installed" in msg.lower()


def test_dictation_command_routing():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        # Force an available fake daemon so the command path is exercised.
        class FakeProc:
            def poll(self): return None
            def terminate(self): pass
        b.dictation = dictation_mod.DictationDaemon(launch_cmd=["x"], spawn=lambda c: FakeProc())
        r = b.handle("start dictation")
        assert "started" in r.text.lower()
        r = b.handle("stop dictation")
        assert "stopped" in r.text.lower()


def test_use_voice_command_sets_config(monkeypatch):
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        import helios.core.voice as voice_mod2
        monkeypatch.setattr(
            voice_mod2, "installed_voices",
            lambda: voice_mod2.parse_voices(
                "Ava (Premium)       en_US    # Hello! My name is Ava.\n"
                "Daniel              en_GB    # Hello! My name is Daniel.\n"),
        )
        monkeypatch.setattr("helios.core.config.save", lambda cfg: None)
        r = b.handle("use voice ava")
        assert "Ava (Premium)" in r.text
        assert b.config.tts_voice == "Ava (Premium)"
        r = b.handle("use voice robotron")
        assert r.level == "error"


def test_commit_has_no_coauthor_and_local_author():
    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(tmp) / "demo"
        repo.mkdir()
        subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
        subprocess.run(["git", "config", "user.name", "Akiho"], cwd=repo, check=True)
        subprocess.run(["git", "config", "user.email", "a@example.com"], cwd=repo, check=True)
        (repo / "x.txt").write_text("hi")
        proj = projects_mod.Project(name="demo", path=repo, is_git=True)
        out = projects_mod.commit(proj, "first pass")
        assert "committed" in out
        show = subprocess.run(["git", "log", "-1", "--format=%an|%B"], cwd=repo,
                              capture_output=True, text=True).stdout
        assert show.startswith("Akiho|")
        assert "Co-Authored-By" not in show


def test_push_opens_github_desktop_not_git_push():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        (Path(tmp) / "demo").mkdir()
        b.refresh_projects()
        b.active = "demo"
        calls = []
        import helios.core.projects as projects_mod2
        orig = projects_mod2.open_github_desktop
        projects_mod2.open_github_desktop = (
            lambda proj, runner=None: calls.append(proj.name) or "GitHub Desktop opened on demo — push when ready.")
        try:
            r = b.handle("push it")
            assert calls == ["demo"]
            assert "GitHub Desktop" in r.text
            assert b.handle("push").text == r.text and calls == ["demo", "demo"]
        finally:
            projects_mod2.open_github_desktop = orig


def test_have_claude_dispatches_session():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        (Path(tmp) / "demo").mkdir()
        b.refresh_projects()
        b.active = "demo"
        a = b.dispatch("have claude fix the flaky test")
        assert a.kind == "session" and a.provider == "claude"
        assert a.prompt == "fix the flaky test"
        a = b.dispatch("tell cursor to add types")
        assert a.kind == "session" and a.provider == "cursor" and a.prompt == "add types"


def test_agent_task_requires_focus():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        a = b.dispatch("have claude fix everything")
        assert a.kind == "reply" and a.reply.level == "error"


def test_session_control_commands():
    with tempfile.TemporaryDirectory() as tmp:
        b = _brain(Path(tmp))
        assert b.dispatch("stop agent").kind == "session_stop"
        assert b.dispatch("agent status").kind == "session_status"
        a = b.dispatch("continue also update the docs")
        assert a.kind == "session_continue" and a.prompt == "also update the docs"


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
            except Exception as e:
                failures += 1
                print(f"ERR  {name}: {type(e).__name__}: {e}")
    sys.exit(1 if failures else 0)
