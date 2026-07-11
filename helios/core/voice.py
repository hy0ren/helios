"""Voice I/O.

Output (TTS) uses the native macOS `say` command — no dependency, works out of
the box. Input (STT) is optional: if `sounddevice` + `faster-whisper` are
installed it transcribes the microphone; otherwise the text command bar is the
input and `Ears.available` is False.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import threading


# --- speech out -----------------------------------------------------------

def speak(text: str) -> None:
    """Speak text aloud without blocking (macOS `say`)."""
    text = (text or "").strip()
    if not text:
        return
    if sys.platform == "darwin" and shutil.which("say"):
        threading.Thread(
            target=lambda: subprocess.run(["say", "-v", "Daniel", text]),
            daemon=True,
        ).start()
    # On other platforms TTS is a no-op; text is always shown in the UI.


def tts_available() -> bool:
    return sys.platform == "darwin" and shutil.which("say") is not None


# --- speech in (optional) -------------------------------------------------

SAMPLE_RATE = 16_000


class Ears:
    """Push-to-talk microphone dictation. Lazily loads heavy deps so importing
    HELIOS never requires them."""

    def __init__(self, model: str = "base"):
        self._model_size = model
        self._model = None
        self._sd = None
        self._np = None
        self._stream = None
        self._chunks: list = []
        self._probe()

    def _probe(self) -> None:
        try:
            import numpy  # noqa: F401
            import sounddevice  # noqa: F401
            from faster_whisper import WhisperModel  # noqa: F401
            self.available = True
            self.reason = ""
        except Exception as e:  # pragma: no cover - depends on environment
            self.available = False
            self.reason = f"voice input needs extras (pip install .[voice]): {e}"

    def _ensure_loaded(self):
        if self._model is not None:
            return
        import numpy as np
        import sounddevice as sd
        from faster_whisper import WhisperModel
        self._np, self._sd = np, sd
        self._model = WhisperModel(self._model_size, device="auto", compute_type="auto")

    def start(self) -> None:
        if not self.available:
            return
        self._ensure_loaded()
        self._chunks = []

        def cb(indata, *_):
            self._chunks.append(indata.copy())

        self._stream = self._sd.InputStream(
            samplerate=SAMPLE_RATE, channels=1, dtype="float32", callback=cb
        )
        self._stream.start()

    def stop(self) -> str:
        """Stop recording and return the transcription (may be empty)."""
        if self._stream is None:
            return ""
        self._stream.stop()
        self._stream.close()
        self._stream = None
        if not self._chunks:
            return ""
        audio = self._np.concatenate(self._chunks)[:, 0]
        if len(audio) < SAMPLE_RATE * 0.3:      # under 0.3s
            return ""
        segments, _ = self._model.transcribe(audio, vad_filter=True, beam_size=1)
        return " ".join(s.text.strip() for s in segments).strip()
