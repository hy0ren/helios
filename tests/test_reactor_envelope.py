"""voice_envelope: a syllable-rate speech pulse for the reactor core."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.ui.reactor import voice_envelope


def test_envelope_bounded():
    vals = [voice_envelope(t / 100) for t in range(0, 1000)]
    assert all(0.1 <= v <= 1.0 for v in vals)


def test_envelope_varies_like_speech():
    vals = [voice_envelope(t / 100) for t in range(0, 1000)]
    spread = max(vals) - min(vals)
    assert spread > 0.4          # pulses, not a steady glow
    # syllable rate: count local maxima over 10s — speech-ish, not a strobe
    peaks = sum(
        1 for i in range(1, len(vals) - 1)
        if vals[i] > vals[i - 1] and vals[i] > vals[i + 1]
    )
    assert 20 <= peaks <= 120     # ~2-12 peaks/sec over 10s


def test_envelope_deterministic():
    assert voice_envelope(1.234) == voice_envelope(1.234)
