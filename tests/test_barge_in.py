"""BargeInDetector: telling "the user cut in" from "we're hearing ourselves".

Run: python tests/test_barge_in.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.core.voice import BargeInDetector


def feed_many(det, mic, playback, n):
    """Feed n identical frames; return True if any tripped the detector."""
    return any(det.feed(mic, playback) for _ in range(n))


# -- the core discrimination -------------------------------------------------

def test_our_own_loud_speech_never_trips_it():
    # The mic hears our playback at full tilt. That is not a barge-in.
    det = BargeInDetector()
    assert not feed_many(det, mic=0.9, playback=0.9, n=200)


def test_user_talking_in_our_gaps_trips_it():
    # We're between words (playback quiet) but the mic is loud: that's a human.
    det = BargeInDetector()
    assert feed_many(det, mic=0.5, playback=0.0, n=60)


def test_room_silence_never_trips_it():
    det = BargeInDetector()
    assert not feed_many(det, mic=0.005, playback=0.0, n=200)


def test_quiet_room_noise_never_trips_it():
    det = BargeInDetector(mic_threshold=0.06)
    assert not feed_many(det, mic=0.03, playback=0.0, n=200)


# -- it has to be sustained --------------------------------------------------

def test_a_single_loud_frame_is_not_enough():
    # A door slam or a mic pop shouldn't cut HELIOS off mid-sentence.
    det = BargeInDetector(sustain_frames=8)
    assert not det.feed(0.9, 0.0)
    assert not feed_many(det, mic=0.9, playback=0.0, n=6)


def test_sustained_speech_eventually_trips():
    det = BargeInDetector(sustain_frames=8)
    assert feed_many(det, mic=0.9, playback=0.0, n=9)


def test_intermittent_noise_decays_instead_of_accumulating():
    # Alternating loud/quiet frames must not creep up to a trigger.
    det = BargeInDetector(sustain_frames=8)
    tripped = False
    for _ in range(100):
        tripped |= det.feed(0.9, 0.0)
        tripped |= det.feed(0.0, 0.0)
    assert not tripped


# -- lifecycle ---------------------------------------------------------------

def test_reset_clears_progress():
    det = BargeInDetector(sustain_frames=8)
    feed_many(det, mic=0.9, playback=0.0, n=6)
    det.reset()
    assert not feed_many(det, mic=0.9, playback=0.0, n=6)


def test_loud_playback_clears_progress():
    # Half-way to a trigger, then we get loud again: the mic reading is no
    # longer trustworthy, so progress must not simply resume where it left off.
    det = BargeInDetector(sustain_frames=8)
    feed_many(det, mic=0.9, playback=0.0, n=6)
    feed_many(det, mic=0.9, playback=0.9, n=10)
    assert not feed_many(det, mic=0.9, playback=0.0, n=6)


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for fn in fns:
        fn()
        print(f"  ok  {fn.__name__}")
    print(f"\n{len(fns)} passed")
