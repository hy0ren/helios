"""The reactor core driven by real speech amplitude.

Covers the meter ballistics and the fallback to the synthesized envelope when
no live level is available. No Qt widget is constructed — smooth_level is pure,
and _speech_env is exercised on a bare instance.

Run: python tests/test_reactor_level.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.ui.reactor import Reactor, smooth_level, voice_envelope


class FakeReactor:
    """Just enough of a Reactor to call _speech_env without a QApplication."""

    _speech_env = Reactor._speech_env

    def __init__(self, source=None, level=0.0, elapsed=1.0, heard=True):
        self._level_source = source
        self._level = level
        self._elapsed = elapsed
        self._heard_audio = heard


# -- ballistics --------------------------------------------------------------

def test_attack_is_faster_than_release():
    rise = smooth_level(0.0, 1.0)
    fall = 1.0 - smooth_level(1.0, 0.0)
    assert rise > fall, "a loud syllable should land faster than it decays"


def test_level_converges_to_target():
    v = 0.0
    for _ in range(60):
        v = smooth_level(v, 0.8)
    assert abs(v - 0.8) < 0.01


def test_level_never_overshoots():
    v = 0.0
    for _ in range(60):
        v = smooth_level(v, 1.0)
        assert v <= 1.0


# -- env selection -----------------------------------------------------------

def test_env_uses_real_level_when_sourced():
    quiet = FakeReactor(source=lambda: 0.0, level=0.0)._speech_env()
    loud = FakeReactor(source=lambda: 1.0, level=1.0)._speech_env()
    assert loud > quiet, "the core must track real amplitude"
    assert abs(loud - 1.0) < 0.01


def test_env_keeps_a_floor_through_silence():
    # Between words the level hits 0; the core should dim, not blink out.
    assert FakeReactor(source=lambda: 0.0, level=0.0)._speech_env() >= 0.1


def test_env_falls_back_to_synth_envelope_without_source():
    r = FakeReactor(source=None, elapsed=2.5)
    assert r._speech_env() == voice_envelope(2.5)


def test_env_uses_envelope_until_audio_arrives():
    # `say` renders for ~1s before the first sample exists. The core must keep
    # pulsing through that gap rather than sitting at the floor looking dead.
    r = FakeReactor(source=lambda: 0.0, level=0.0, elapsed=2.5, heard=False)
    assert r._speech_env() == voice_envelope(2.5)
    assert r._speech_env() > 0.3, "a priming core should be clearly lit"


def test_real_signal_wins_once_audio_starts():
    quiet = FakeReactor(source=lambda: 0.0, level=0.0, heard=True)._speech_env()
    priming = FakeReactor(source=lambda: 0.0, level=0.0, heard=False)._speech_env()
    assert quiet < priming, "real silence must read quieter than a priming pulse"


def test_env_stays_in_range_across_levels():
    for i in range(101):
        env = FakeReactor(source=lambda: i / 100, level=i / 100)._speech_env()
        assert 0.1 <= env <= 1.0


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for fn in fns:
        fn()
        print(f"  ok  {fn.__name__}")
    print(f"\n{len(fns)} passed")
