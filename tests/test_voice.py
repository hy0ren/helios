"""Voice turn-taking tests — no real audio.

Covers the completion-aware Speaker (superseded utterances cancel their old
callback) and the back-and-forth ConversationController with fake speaker/ears.
Run: python tests/test_voice.py
"""

import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.core.voice import Speaker
from helios.core.converse import ConversationController


# -- Speaker: on_done fires once; a superseding speak cancels the old one -----

def test_speaker_calls_on_done():
    sp = Speaker()
    sp.available = False               # use the timed non-mac path (no `say`)
    done = threading.Event()
    sp.speak("hello there", on_done=done.set)
    assert done.wait(3.0), "on_done should fire when speech finishes"


def test_speaker_stop_cancels_pending_callback():
    sp = Speaker()
    sp.available = False
    fired = []
    sp.speak("a fairly long sentence to speak", on_done=lambda: fired.append(1))
    time.sleep(0.05)
    sp.stop()                          # supersede before it finishes
    time.sleep(0.6)
    assert not fired, "stopped utterance must not fire its on_done"


# -- ConversationController: speak -> listen -> hand back --------------------

class FakeSpeaker:
    available = True

    def __init__(self):
        self.spoken = []

    def speak(self, text, on_done=None):
        self.spoken.append(text)
        if on_done:
            on_done()                  # synchronous "speech finished"

    def stop(self):
        pass


class FakeEars:
    def __init__(self, scripted):
        self.available = True
        self._scripted = list(scripted)
        self.calls = 0

    def listen_for(self, seconds):
        self.calls += 1
        return self._scripted.pop(0) if self._scripted else ""


def _controller(scripted, on_user=None, on_end=None):
    sp, ears = FakeSpeaker(), FakeEars(scripted)
    states = []
    ctl = ConversationController(
        sp, ears,
        on_state=states.append,
        on_user=on_user or (lambda t: None),
        on_end=on_end,
    )
    return ctl, sp, ears, states


def test_conversation_speaks_then_listens():
    heard = []
    ctl, sp, ears, states = _controller(["open aloud"], on_user=heard.append)
    ctl.start()
    ctl.deliver("Which project?")
    assert sp.spoken == ["Which project?"], "should speak the reply first"
    assert ears.calls == 1, "should listen after speaking"
    assert heard == ["open aloud"], "user's turn handed back to the app"
    assert "listening" in states


def test_conversation_stop_phrase_ends():
    heard, ended = [], []
    ctl, sp, ears, states = _controller(["goodbye"], on_user=heard.append,
                                        on_end=lambda: ended.append(1))
    ctl.start()
    ctl.deliver("Anything else?")
    assert heard == [], "stop phrase must not be treated as a command"
    assert ended == [1], "on_end fires"
    assert not ctl.active


def test_conversation_silence_ends():
    ended = []
    ctl, sp, ears, states = _controller([""], on_end=lambda: ended.append(1))
    ctl.start()
    ctl.deliver("Still there?")
    assert ended == [1] and not ctl.active, "silence ends the conversation"


def test_conversation_unavailable_without_mic():
    class NoEars:
        available = False
    ctl = ConversationController(FakeSpeaker(), NoEars(),
                                 on_state=lambda s: None, on_user=lambda t: None)
    assert not ctl.available
    assert ctl.start() is False


def test_prompt_turn_listens_without_speaking():
    heard = []
    ctl, sp, ears, states = _controller(["status of helios"], on_user=heard.append)
    ctl.start()
    ctl.prompt_turn()
    for _ in range(50):
        if heard:
            break
        time.sleep(0.02)
    assert sp.spoken == [], "prompt_turn should not speak"
    assert heard == ["status of helios"]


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
