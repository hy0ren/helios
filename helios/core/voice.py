"""Voice I/O.

Output (TTS) uses the native macOS `say` command — no dependency, works out of
the box. Input (STT) is optional: if `sounddevice` + `faster-whisper` are
installed it transcribes the microphone; otherwise the text command bar is the
input and `Ears.available` is False.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
import threading
import time
from dataclasses import dataclass


# --- speech out -----------------------------------------------------------

def tts_available() -> bool:
    return sys.platform == "darwin" and shutil.which("say") is not None


@dataclass
class Voice:
    name: str
    lang: str
    quality: str          # "premium" | "enhanced" | "compact"


_QUALITY_RANK = {"premium": 2, "enhanced": 1, "compact": 0}


def parse_voices(raw: str) -> list[Voice]:
    """Parse `say -v ?` output into Voice entries."""
    out: list[Voice] = []
    for line in raw.splitlines():
        m = re.match(r"(.+?)\s{2,}([a-z]{2}_[A-Z]{2})\s+#", line)
        if not m:
            continue
        name = m.group(1).strip()
        low = name.lower()
        quality = ("premium" if "premium" in low
                   else "enhanced" if "enhanced" in low else "compact")
        out.append(Voice(name=name, lang=m.group(2), quality=quality))
    return out


def installed_voices() -> list[Voice]:
    if not tts_available():
        return []
    try:
        p = subprocess.run(["say", "-v", "?"], capture_output=True, text=True, timeout=10)
        return parse_voices(p.stdout)
    except Exception:
        return []


def best_voice(voices: list[Voice]) -> str:
    """Best installed voice: premium > enhanced > compact; prefer en_US; keep
    Daniel as the compact-tier default so the classic voice never regresses."""
    english = [v for v in voices if v.lang.startswith("en")]
    pool = english or list(voices)
    if not pool:
        return "Daniel"
    pool.sort(key=lambda v: (-_QUALITY_RANK[v.quality], v.lang != "en_US", v.name))
    if _QUALITY_RANK[pool[0].quality] == 0 and any(v.name == "Daniel" for v in pool):
        return "Daniel"
    return pool[0].name


def speak(text: str, on_done=None, voice: str = "Daniel") -> None:
    """Speak text aloud without blocking; call on_done() when finished.

    Fire-and-forget convenience (e.g. the boot greeting). For interruptible,
    turn-taking speech use the Speaker class below.
    """
    text = (text or "").strip()
    if not text:
        if on_done:
            on_done()
        return

    def run():
        try:
            if tts_available():
                subprocess.run(["say", "-v", voice, text])
            else:
                # Estimate on non-mac so completion timing still works downstream.
                time.sleep(min(8.0, 0.4 + len(text) * 0.05))
        finally:
            if on_done:
                on_done()

    threading.Thread(target=run, daemon=True).start()


class Speaker:
    """Completion-aware, interruptible TTS — the basis for turn-taking voice.

    speak() returns immediately and calls on_done() exactly once when speech
    actually finishes (or is superseded/stopped, in which case the *old*
    on_done is cancelled so it can't trigger a stale listen). stop() cuts off
    the current utterance — the hook a barge-in mode will use later.
    """

    def __init__(self, voice: str = "Daniel", rate: int = 0):
        self.voice = voice
        self.rate = rate
        self.available = tts_available()
        self._proc = None
        self._token = 0
        self._lock = threading.Lock()

    @property
    def is_speaking(self) -> bool:
        with self._lock:
            return self._proc is not None and self._proc.poll() is None

    def speak(self, text: str, on_done=None) -> None:
        text = (text or "").strip()
        with self._lock:
            self._token += 1
            mine = self._token
        self._kill_current()
        if not text:
            if on_done:
                on_done()
            return

        def run():
            try:
                if self.available:
                    cmd = ["say", "-v", self.voice]
                    if self.rate:
                        cmd += ["-r", str(self.rate)]
                    proc = subprocess.Popen(cmd + [text])
                    with self._lock:
                        # Only own the slot if we're still the current utterance.
                        if self._token == mine:
                            self._proc = proc
                        else:
                            proc.terminate()
                            return
                    proc.wait()
                else:
                    time.sleep(min(8.0, 0.4 + len(text) * 0.05))
            finally:
                with self._lock:
                    current = self._token == mine
                    if current:
                        self._proc = None
                # Fire on_done only if this utterance wasn't superseded/stopped.
                if current and on_done:
                    on_done()

        threading.Thread(target=run, daemon=True).start()

    def stop(self) -> None:
        """Interrupt current speech and cancel its pending on_done."""
        with self._lock:
            self._token += 1          # invalidates any in-flight on_done
        self._kill_current()

    def _kill_current(self) -> None:
        with self._lock:
            proc = self._proc
            self._proc = None
        if proc and proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass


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
        self._model_lock = threading.Lock()
        # Loudness of the most recent capture (0.0 = pure silence). The UI reads
        # this to tell "no audio reached us" (mic permission/device problem)
        # apart from "audio arrived but held no words".
        self.last_peak: float = 0.0
        self._probe()

    def input_device_name(self) -> str | None:
        """Name of the current default input device, for diagnostics."""
        try:
            import sounddevice as sd
            return sd.query_devices(kind="input")["name"]
        except Exception:
            return None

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

    def _ensure_audio(self):
        """Load the lightweight audio deps (fast). Needed to capture."""
        if self._sd is None:
            import numpy as np
            import sounddevice as sd
            self._np, self._sd = np, sd

    def _ensure_model(self):
        """Load the Whisper model (slow, and a download the very first time).
        Idempotent and thread-safe so start()'s background warm-up and stop()'s
        transcription can't load it twice."""
        if self._model is not None:
            return
        with self._model_lock:
            if self._model is None:
                from faster_whisper import WhisperModel
                self._model = WhisperModel(
                    self._model_size, device="auto", compute_type="auto")

    def preload(self) -> None:
        """Warm the audio deps + model in the background so the first mic press
        is instant instead of stalling several seconds while the model loads."""
        if not self.available:
            return
        def work():
            try:
                self._ensure_audio()
                self._ensure_model()
            except Exception:
                pass
        threading.Thread(target=work, daemon=True).start()

    def start(self) -> None:
        if not self.available:
            return
        # Start capturing immediately — the model isn't needed until stop(), so
        # loading it here would silently drop the first seconds of speech.
        self._ensure_audio()
        self._chunks = []

        def cb(indata, *_):
            self._chunks.append(indata.copy())

        self._stream = self._sd.InputStream(
            samplerate=SAMPLE_RATE, channels=1, dtype="float32", callback=cb
        )
        self._stream.start()
        if self._model is None:
            threading.Thread(target=self._ensure_model, daemon=True).start()

    def stop(self) -> str:
        """Stop recording and return the transcription (may be empty)."""
        self.last_peak = 0.0
        if self._stream is None:
            return ""
        self._stream.stop()
        self._stream.close()
        self._stream = None
        if not self._chunks:
            return ""
        audio = self._np.concatenate(self._chunks)[:, 0]
        self.last_peak = float(self._np.abs(audio).max()) if len(audio) else 0.0
        if len(audio) < SAMPLE_RATE * 0.3:      # under 0.3s
            return ""
        self._ensure_model()      # ready now unless capture beat the warm-up
        segments, _ = self._model.transcribe(audio, vad_filter=True, beam_size=1)
        return " ".join(s.text.strip() for s in segments).strip()

    def listen_for(self, seconds: float) -> str:
        """Record a fixed window and transcribe it (used by the wake loop)."""
        if not self.available:
            return ""
        self._ensure_audio()
        self._ensure_model()
        audio = self._sd.rec(
            int(seconds * SAMPLE_RATE), samplerate=SAMPLE_RATE,
            channels=1, dtype="float32",
        )
        self._sd.wait()
        audio = audio[:, 0]
        if len(audio) < SAMPLE_RATE * 0.3:
            return ""
        segments, _ = self._model.transcribe(audio, vad_filter=True, beam_size=1)
        return " ".join(s.text.strip() for s in segments).strip()


class WakeListener:
    """Always-listening loop: waits for a wake phrase, then captures the command.

    Deliberately simple and dependency-light — it re-transcribes short windows
    with the same Whisper model rather than using a dedicated wake-word engine.
    Runs on a background thread; start()/stop() toggle it.
    """

    def __init__(self, ears: "Ears", phrase: str, on_state, on_command):
        self.ears = ears
        self.phrase = phrase.lower().strip()
        self.on_state = on_state          # (state_str) -> None
        self.on_command = on_command      # (command_str) -> None
        self._running = False
        self._thread: threading.Thread | None = None

    @property
    def available(self) -> bool:
        return getattr(self.ears, "available", False)

    def start(self):
        if self._running or not self.available:
            return
        self._running = True
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def stop(self):
        self._running = False

    def _loop(self):
        while self._running:
            heard = self.ears.listen_for(2.5).lower()
            if not self._running:
                break
            if self.phrase in heard:
                # Strip the wake word; a command may follow it in the same breath.
                tail = heard.split(self.phrase, 1)[1].strip(" ,.")
                if len(tail) > 2:
                    self.on_command(tail)
                    continue
                self.on_state("listening")
                command = self.ears.listen_for(5.0)
                if command.strip():
                    self.on_command(command.strip())
            time.sleep(0.05)
