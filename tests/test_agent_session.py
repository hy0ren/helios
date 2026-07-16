import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import helios.core.agent_session as ag


def test_claude_build_cmd_and_resume():
    p = ag.PROVIDERS["claude"]
    cmd = p.build_cmd("fix the tests", None)
    assert cmd[0].endswith("claude") and "-p" in cmd and "fix the tests" in cmd
    assert "stream-json" in " ".join(cmd)
    assert "--dangerously-skip-permissions" not in " ".join(cmd)
    assert "--settings" in cmd
    assert '{"includeCoAuthoredBy": false}' in cmd
    resumed = p.build_cmd("keep going", "sess-123")
    assert "--resume" in resumed and "sess-123" in resumed


def test_codex_provider_reports_unavailable():
    assert ag.PROVIDERS["codex"].build_cmd("x", None) is None


def test_claude_parse_stream_events():
    p = ag.PROVIDERS["claude"]
    init = json.dumps({"type": "system", "subtype": "init", "session_id": "s-1"})
    assert ("session", "s-1") in p.parse_line(init)
    tool = json.dumps({"type": "assistant", "message": {"content": [
        {"type": "tool_use", "name": "Bash", "input": {"command": "npm test"}}]}})
    kinds = p.parse_line(tool)
    assert kinds and kinds[0][0] == "step" and "Bash" in kinds[0][1]
    text = json.dumps({"type": "assistant", "message": {"content": [
        {"type": "text", "text": "Done — two files changed."}]}})
    assert ("text", "Done — two files changed.") in p.parse_line(text)
    result = json.dumps({"type": "result", "subtype": "success",
                         "result": "All tests pass.", "session_id": "s-1"})
    events = p.parse_line(result)
    assert ("result", "All tests pass.") in events and ("session", "s-1") in events
    assert p.parse_line("not json at all") == [("text", "not json at all")]


class FakeProc:
    def __init__(self, lines):
        import io
        self.stdout = io.StringIO("".join(l + "\n" for l in lines))
        self._rc = 0
    def poll(self):
        return self._rc
    def wait(self, timeout=None):
        return self._rc
    def terminate(self):
        self._rc = -15


def test_session_lifecycle_with_fake_process():
    lines = [
        json.dumps({"type": "system", "subtype": "init", "session_id": "abc"}),
        json.dumps({"type": "assistant", "message": {"content": [
            {"type": "tool_use", "name": "Edit", "input": {"file_path": "a.py"}}]}}),
        json.dumps({"type": "result", "subtype": "success",
                    "result": "done", "session_id": "abc"}),
    ]
    events = []
    s = ag.AgentSession("claude", "fix it", cwd="/tmp",
                        on_event=lambda k, t: events.append((k, t)),
                        spawn=lambda cmd, **kw: FakeProc(lines))
    s.start()
    for _ in range(100):
        if not s.running:
            break
        time.sleep(0.02)
    kinds = [k for k, _ in events]
    assert "step" in kinds and "done" in kinds
    assert s.session_id == "abc"


def test_session_unavailable_provider_errors_immediately():
    events = []
    s = ag.AgentSession("codex", "x", cwd="/tmp",
                        on_event=lambda k, t: events.append((k, t)))
    s.start()
    time.sleep(0.05)
    assert events and events[0][0] == "error"


class SlowFakeProc(FakeProc):
    def __init__(self, lines):
        super().__init__(lines)
        self.terminated = False

    def terminate(self):
        self.terminated = True
        super().terminate()


def test_stop_during_startup_still_kills_process():
    """Regression: stop() called before the reader thread reaches spawn()
    must still terminate the process once it exists, instead of silently
    doing nothing while the process runs unsupervised."""
    lines = [json.dumps({"type": "result", "subtype": "success",
                          "result": "done", "session_id": "abc"})]
    proc_holder = {}

    def slow_spawn(cmd, **kw):
        time.sleep(0.1)
        proc = SlowFakeProc(lines)
        proc_holder["proc"] = proc
        return proc

    events = []
    s = ag.AgentSession("claude", "fix it", cwd="/tmp",
                        on_event=lambda k, t: events.append((k, t)),
                        spawn=slow_spawn)
    s.start()
    s.stop()
    for _ in range(200):
        if not s.running:
            break
        time.sleep(0.02)
    assert not s.running
    assert proc_holder.get("proc") is not None
    assert proc_holder["proc"].terminated
    # A stop-requested session must report ("stopped", "") and never a "done"
    # event, even though the fake process still streamed a result line before
    # exiting — the stop request wins over the terminal outcome.
    kinds = [k for k, _ in events]
    assert ("stopped", "") in events
    assert "done" not in kinds


def test_stop_racing_natural_success_keeps_result():
    """If a stop request is set while the agent is already exiting successfully
    (rc 0, we never actually terminated it), the real result must still be
    reported — not silently swallowed as ('stopped', '')."""
    lines = [json.dumps({"type": "result", "subtype": "success",
                         "result": "the real answer", "session_id": "abc"})]
    events = []
    s = ag.AgentSession("claude", "fix it", cwd="/tmp",
                        on_event=lambda k, t: events.append((k, t)))

    class RacingProc(FakeProc):
        # wait() is the last thing the reader calls before the terminal
        # decision — flip the stop intent there so _stop_requested is True
        # with rc still 0 at exactly the moment the outcome is chosen.
        def wait(self, timeout=None):
            s._stop_requested = True
            return self._rc          # 0 — we never terminated it

    s._spawn = lambda cmd, **kw: RacingProc(lines)
    s.start()
    for _ in range(100):
        if not s.running:
            break
        time.sleep(0.02)
    assert ("done", "the real answer") in events
    assert "stopped" not in [k for k, _ in events]
