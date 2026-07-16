"""The Whisper model must load exactly once even under concurrent access —
start()'s background warm-up and stop()'s transcription can race."""

import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import helios.core.voice as voice_mod


def test_ensure_model_loads_once_under_concurrency(monkeypatch):
    ears = voice_mod.Ears()
    if not ears.available:
        import pytest
        pytest.skip("voice extras not installed")

    constructions = []

    class FakeWhisper:
        def __init__(self, *a, **k):
            time.sleep(0.02)          # widen the race window
            constructions.append(1)

    import faster_whisper
    monkeypatch.setattr(faster_whisper, "WhisperModel", FakeWhisper)

    barrier = threading.Barrier(8)

    def race():
        barrier.wait()
        ears._ensure_model()

    threads = [threading.Thread(target=race) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert len(constructions) == 1          # the lock held; no double-load
    assert ears._model is not None


def test_preload_is_safe_when_unavailable():
    ears = voice_mod.Ears()
    ears.available = False
    ears.preload()          # must not raise or spawn work
