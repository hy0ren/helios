"""The reactor — HELIOS's signature element.

A breathing amber core inside counter-rotating instrument rings, wrapped in a
procedural filament network reminiscent of the reference image. It reacts to
state: idle, listening, thinking, speaking. All hand-painted with QPainter so
the glow, alpha, and antialiasing are real (not achievable in Tkinter).
"""

from __future__ import annotations

import math

from PySide6.QtCore import Qt, QTimer, QPointF, QRectF
from PySide6.QtGui import QPainter, QPen, QRadialGradient, QColor
from PySide6.QtWidgets import QWidget

from . import theme

# Per-state tuning: (rotation speed, core intensity 0-1, corona/ring color).
# The ring colour is the state's wavelength (see theme.STATE_ACCENT): the
# corona shifts hue with activity while the gold core stays constant, the way
# an AIA frame recolours the corona but never the photosphere.
STATES = {
    "idle":       (0.15, 0.45, theme.EMBER_DIM),
    "listening":  (0.35, 0.80, theme.WAVE_131),
    "thinking":   (0.90, 0.70, theme.WAVE_211),
    "speaking":   (0.45, 1.00, theme.EMBER_BRIGHT),
    "delegating": (0.70, 0.85, theme.OK),
}


def voice_envelope(t: float) -> float:
    """Syllable-rate speech pulse in 0.1..1.0. Pure and deterministic.

    The fallback for when real amplitude isn't available (no audio stack, or a
    platform without `say`). When Speaker is playing through sounddevice the
    reactor reads its live level instead — see set_level_source.
    """
    raw = abs(math.sin(2 * math.pi * 2.6 * t) * math.sin(2 * math.pi * 0.9 * t + 1.3))
    jitter = 0.08 * math.sin(2 * math.pi * 7.3 * t + math.sin(t * 3.1))
    return max(0.1, min(1.0, 0.55 + 0.45 * raw + jitter))


# Meter ballistics: jump to a loud syllable almost immediately, fall away
# slowly. Symmetric smoothing either strobes on consonants or smears the
# core into a flat glow; this is what makes it read as speech.
ATTACK = 0.55
RELEASE = 0.12

# Above this, real sound is playing. Sits over the noise floor of a silent
# buffer but under the quietest real syllable.
AUDIO_GATE = 0.02


def smooth_level(current: float, target: float,
                 attack: float = ATTACK, release: float = RELEASE) -> float:
    """One frame of meter ballistics toward target."""
    k = attack if target > current else release
    return current + (target - current) * k


def _seeded_filaments(n: int) -> list[tuple[float, float, float]]:
    """Deterministic 'network' points: (angle, radius_frac, phase)."""
    pts = []
    a = 12.9898
    for i in range(n):
        # cheap deterministic hash -> pseudo-random but stable across frames
        s = math.sin((i + 1) * a) * 43758.5453
        frac = s - math.floor(s)
        angle = (i * 137.508) % 360                      # golden-angle spread
        radius = 0.42 + frac * 0.5                        # 0.42 .. 0.92 of R
        phase = (frac * 6.283)
        pts.append((math.radians(angle), radius, phase))
    return pts


class Reactor(QWidget):
    def __init__(self, parent=None, compact=False):
        super().__init__(parent)
        self.setMinimumSize(140 if compact else 360, 140 if compact else 360)
        self._phase = 0.0
        self._elapsed = 0.0
        self._state = "idle"
        self._filaments = _seeded_filaments(80 if compact else 220)
        self._level_source = None
        self._level = 0.0
        self._heard_audio = False
        self._timer = QTimer(self)
        self._timer.timeout.connect(self._tick)
        self._timer.start(33)  # ~30fps

    def set_state(self, state: str) -> None:
        if state not in STATES:
            return
        if state != self._state:
            # Each utterance re-arms the handoff: the core pulses on the
            # synthesized envelope until real sound arrives, then tracks it.
            self._heard_audio = False
        self._state = state

    def set_level_source(self, fn) -> None:
        """Feed the core real speech amplitude: fn() -> float in 0..1.

        Pass None (the default) and the core falls back to voice_envelope. Only
        wire this up when the source really is live audio — a source that's
        always 0 would flatten the core instead of making it talk.
        """
        self._level_source = fn

    def _tick(self):
        speed = STATES[self._state][0]
        self._phase += speed * 0.06
        self._elapsed += 0.033
        if self._level_source is not None:
            try:
                target = float(self._level_source())
            except Exception:
                target = 0.0
            target = max(0.0, min(1.0, target))
            if target > AUDIO_GATE:
                self._heard_audio = True
            self._level = smooth_level(self._level, target)
        self.update()

    # -- painting -----------------------------------------------------------
    def paintEvent(self, _event):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing, True)
        w, h = self.width(), self.height()
        cx, cy = w / 2, h / 2
        R = min(w, h) / 2 - 12
        p.translate(cx, cy)

        speed, intensity, ring_hex = STATES[self._state]
        breath = 0.5 + 0.5 * math.sin(self._phase * 1.3)
        # env=None means "not speaking": the core must render exactly as it
        # does at rest (no size or intensity change).
        env = self._speech_env() if self._state == "speaking" else None
        if env is not None:
            intensity = intensity * env

        self._draw_outer_frame(p, R, ring_hex)
        self._draw_filaments(p, R, intensity, breath)
        self._draw_rings(p, R, ring_hex)
        self._draw_scan(p, R, ring_hex)
        self._draw_core(p, R, intensity, breath, env)

    def _speech_env(self) -> float:
        """Core drive while speaking, in 0.1..1.0.

        Real amplitude once sound is actually playing, otherwise the
        synthesized syllable pulse. The floor keeps the core lit through the
        gaps between words instead of blinking out.

        `say` needs roughly a second to render before the first sample exists.
        Sitting at the floor through that gap reads as a dead core, so until
        audio arrives the envelope carries the core — it only ever fills a
        silence, never fights the real signal.
        """
        if self._level_source is not None and self._heard_audio:
            return max(0.1, min(1.0, 0.12 + 0.88 * self._level))
        return voice_envelope(self._elapsed)

    def _draw_outer_frame(self, p, R, accent):
        # faint containment circle + tick marks, like an instrument bezel. The
        # major ticks (every 30°) carry the state accent so the bezel reads the
        # wavelength too, not just the rotating rings.
        p.setPen(QPen(theme.c(theme.EMBER_FAINT, 150), 1))
        p.drawEllipse(QPointF(0, 0), R, R)
        for i in range(72):
            ang = math.radians(i * 5)
            major = i % 6 == 0
            outer = R
            inner = R - (7 if major else 3)
            p.setPen(QPen(theme.c(accent if major else theme.EMBER_DIM,
                                  150 if major else 110), 1))
            p.drawLine(
                QPointF(math.cos(ang) * inner, math.sin(ang) * inner),
                QPointF(math.cos(ang) * outer, math.sin(ang) * outer),
            )

    def _draw_filaments(self, p, R, intensity, breath):
        p.setPen(Qt.NoPen)
        base = theme.EMBER
        for ang, rfrac, phase in self._filaments:
            r = rfrac * R
            # slow drift so the network shimmers
            twist = ang + math.sin(self._phase * 0.3 + phase) * 0.05
            x = math.cos(twist) * r
            y = math.sin(twist) * r
            pulse = 0.4 + 0.6 * (0.5 + 0.5 * math.sin(self._phase + phase * 3))
            alpha = int(min(255, 40 + pulse * 150 * (0.6 + intensity * 0.4)))
            size = 0.7 + pulse * 1.6
            p.setBrush(theme.c(theme.EMBER_BRIGHT if pulse > 0.85 else base, alpha))
            p.drawEllipse(QPointF(x, y), size, size)

    def _draw_rings(self, p, R, ring_hex):
        p.setBrush(Qt.NoBrush)
        # three arc rings at different radii, counter-rotating
        specs = [
            (0.92, 1.0, 110, 2.0, 200),
            (0.72, -1.6, 70, 1.5, 160),
            (0.55, 2.2, 150, 1.2, 130),
        ]
        for rfrac, dir_, extent_deg, width, alpha in specs:
            r = rfrac * R
            rect = QRectF(-r, -r, 2 * r, 2 * r)
            start = (self._phase * 40 * dir_) % 360
            p.setPen(QPen(theme.c(ring_hex, alpha), width))
            # Qt angles are in 1/16 degree, measured CCW from 3 o'clock
            p.drawArc(rect, int(start * 16), int(extent_deg * 16))
            # a short bright leading segment for a "read head" feel
            p.setPen(QPen(theme.c(theme.EMBER_BRIGHT, 220), width + 0.5))
            p.drawArc(rect, int((start + extent_deg - 14) * 16), int(14 * 16))

    def _draw_scan(self, p, R, accent):
        # a sweeping radial line with a fading trail, tinted to the state so the
        # sweep reads as the active wavelength passing over the disc
        ang = self._phase * 0.9
        for k in range(10):
            a = ang - k * 0.06
            alpha = int(90 * (1 - k / 10))
            p.setPen(QPen(theme.c(accent, alpha), 1))
            p.drawLine(QPointF(0, 0), QPointF(math.cos(a) * R * 0.9, math.sin(a) * R * 0.9))

    def _draw_core(self, p, R, intensity, breath, env=None):
        size_core = (0.88 + 0.18 * env) if env is not None else 1.0
        size_glow = (0.90 + 0.15 * env) if env is not None else 1.0
        core_r = R * (0.16 + 0.03 * breath) * size_core
        glow_r = R * (0.42 + 0.06 * breath) * size_glow
        grad = QRadialGradient(QPointF(0, 0), glow_r)
        grad.setColorAt(0.0, theme.c(theme.EMBER_BRIGHT, int(230 * intensity)))
        grad.setColorAt(0.25, theme.c(theme.EMBER, int(150 * intensity)))
        grad.setColorAt(0.6, theme.c(theme.EMBER_DIM, int(60 * intensity)))
        grad.setColorAt(1.0, theme.c(theme.EMBER_DIM, 0))
        p.setPen(Qt.NoPen)
        p.setBrush(grad)
        p.drawEllipse(QPointF(0, 0), glow_r, glow_r)
        # bright center
        p.setBrush(theme.c(theme.EMBER_BRIGHT, int(255 * (0.7 + 0.3 * breath))))
        p.drawEllipse(QPointF(0, 0), core_r, core_r)
