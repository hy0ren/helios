"""Voice I/O.

Output (TTS) uses the native macOS `say` command — no dependency, works out of
the box. Input (STT) is optional: if `sounddevice` + `faster-whisper` are
installed it transcribes the microphone; otherwise the text command bar is the
input and `Ears.available` is False.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import wave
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


# RMS of `say` output at a normal speaking peak. Measured, not guessed: a
# sample utterance tops out near 0.19, so this maps a loud syllable to level
# 1.0 and leaves a little headroom.
SPEECH_RMS_REF = 0.2

# `say` writes AIFF by default; ask for little-endian 16-bit PCM in a RIFF
# container so the stdlib `wave` module can read it with no extra dependency.
_WAV_FORMAT = "--data-format=LEI16@22050"

# Shorter than this and a chunk isn't worth its own `say` launch (~0.15s of
# process startup), so it rides along with the sentence after it.
_MIN_CHUNK_CHARS = 8


def split_sentences(text: str, min_chars: int = _MIN_CHUNK_CHARS) -> list[str]:
    """Split text into speakable chunks at sentence boundaries.

    Speech starts as soon as the *first* chunk renders rather than after the
    whole reply synthesizes, which is what keeps a long answer from stalling.
    Fragments shorter than min_chars merge into the following sentence so a
    bare "Done." doesn't cost a whole process launch to speak one word.
    """
    parts = re.split(r"(?<=[.!?])\s+", (text or "").strip())
    chunks: list[str] = []
    for part in parts:
        if not part:
            continue
        if chunks and len(chunks[-1]) < min_chars:
            chunks[-1] = f"{chunks[-1]} {part}"
        else:
            chunks.append(part)
    return chunks


class Speaker:
    """Completion-aware, interruptible TTS with a live amplitude signal.

    Speech is rendered to PCM by `say` and played through sounddevice one block
    at a time. That buys three things a bare `say` subprocess can't: `level`
    carries the real amplitude of what's playing right now (the reactor reads
    it, so the glow tracks actual speech instead of a synthesized guess),
    stop() cuts sound at the next block boundary rather than waiting on process
    teardown, and chunked synthesis overlaps with playback so long replies
    start speaking almost immediately.

    speak() returns immediately and calls on_done() exactly once when speech
    actually finishes. If the utterance is superseded or stopped, its on_done
    is cancelled so it can't trigger a stale listen.

    Falls back to plain `say` when the audio stack is missing, and to a timed
    sleep when `say` itself is absent, so callers see identical timing
    semantics everywhere.
    """

    def __init__(self, voice: str = "Daniel", rate: int = 0):
        self.voice = voice
        self.rate = rate
        self.available = tts_available()
        # Live playback amplitude, 0.0..1.0. Read by the UI every frame.
        self.level = 0.0
        self._token = 0
        self._speaking = False
        self._proc = None
        self._lock = threading.Lock()
        self._stop_evt = threading.Event()
        self._np = None
        self._sd = None
        self._audio_ok: bool | None = None

    @property
    def is_speaking(self) -> bool:
        return self._speaking

    @property
    def has_live_level(self) -> bool:
        """True when `level` carries real amplitude rather than staying at 0.

        The UI checks this before reading level: on the fallback paths there's
        no signal to read, and a source pinned at 0 would flatten the reactor
        core instead of animating it.
        """
        return self.available and self._audio_ready()

    def _audio_ready(self) -> bool:
        """Lazily import the playback stack; remember failure so we probe once."""
        if self._audio_ok is None:
            try:
                import numpy as np
                import sounddevice as sd
                self._np, self._sd = np, sd
                self._audio_ok = True
            except Exception:
                self._audio_ok = False
        return self._audio_ok

    # -- public API ----------------------------------------------------------
    def speak(self, text: str, on_done=None) -> None:
        text = (text or "").strip()
        with self._lock:
            self._token += 1
            mine = self._token
        self._stop_evt.set()          # cut whatever is playing now
        if not text:
            if on_done:
                on_done()
            return
        threading.Thread(target=self._run, args=(text, mine, on_done),
                         daemon=True).start()

    def stop(self) -> None:
        """Interrupt current speech and cancel its pending on_done."""
        with self._lock:
            self._token += 1          # invalidates any in-flight on_done
        self._stop_evt.set()

    # -- playback ------------------------------------------------------------
    def _run(self, text: str, mine: int, on_done) -> None:
        self._stop_evt.clear()
        self._speaking = True
        try:
            if self.available and self._audio_ready():
                finished = self._speak_chunked(text, mine)
            else:
                finished = self._speak_fallback(text, mine)
        except Exception:
            finished = self._speak_fallback(text, mine)
        finally:
            self._speaking = False
            self.level = 0.0
        if finished and not self._superseded(mine) and on_done:
            on_done()

    def _superseded(self, mine: int) -> bool:
        if self._stop_evt.is_set():
            return True
        with self._lock:
            return self._token != mine

    def _speak_chunked(self, text: str, mine: int) -> bool:
        """Play sentence chunks, synthesizing the next while the current plays."""
        chunks = split_sentences(text)
        clip = None
        for i, chunk in enumerate(chunks):
            if self._superseded(mine):
                return False
            if clip is None:
                clip = self._synth(chunk)
            if clip is None:                      # synthesis failed
                return self._speak_fallback(" ".join(chunks[i:]), mine)

            ahead: dict = {}
            worker = None
            if i + 1 < len(chunks):
                nxt = chunks[i + 1]
                worker = threading.Thread(
                    target=lambda: ahead.update(clip=self._synth(nxt)), daemon=True)
                worker.start()

            played = self._play(clip, mine)
            if worker:
                worker.join()
            if not played:
                return False
            clip = ahead.get("clip")
        return True

    def _synth(self, text: str):
        """Render text to (float32 mono samples, samplerate); None on failure."""
        path = None
        try:
            fd, path = tempfile.mkstemp(suffix=".wav")
            os.close(fd)
            cmd = ["say", "-v", self.voice]
            if self.rate:
                cmd += ["-r", str(self.rate)]
            cmd += [_WAV_FORMAT, "-o", path, text]
            subprocess.run(cmd, check=True, capture_output=True, timeout=30)
            with wave.open(path, "rb") as w:
                rate = w.getframerate()
                raw = w.readframes(w.getnframes())
            samples = (self._np.frombuffer(raw, dtype=self._np.int16)
                       .astype(self._np.float32) / 32768.0)
            return (samples, rate) if len(samples) else None
        except Exception:
            return None
        finally:
            if path:
                try:
                    os.unlink(path)
                except OSError:
                    pass

    def _play(self, clip, mine: int) -> bool:
        """Stream one clip, publishing amplitude per block. False if cut short."""
        samples, rate = clip
        np = self._np
        block = max(1, rate // 30)                # one block per UI frame
        stream = self._sd.OutputStream(samplerate=rate, channels=1, dtype="float32")
        stream.start()
        try:
            for i in range(0, len(samples), block):
                if self._superseded(mine):
                    return False
                buf = samples[i:i + block]
                rms = float(np.sqrt(float((buf ** 2).mean()))) if len(buf) else 0.0
                self.level = min(1.0, rms / SPEECH_RMS_REF)
                stream.write(buf.reshape(-1, 1))
            return True
        finally:
            self.level = 0.0
            try:
                stream.stop()
                stream.close()
            except Exception:
                pass

    def _speak_fallback(self, text: str, mine: int) -> bool:
        """No audio stack: shell out to `say`, or time it out when `say` is absent.

        `level` stays at 0 here, and the reactor falls back to its synthesized
        envelope so the core still visibly talks.
        """
        if self.available:
            cmd = ["say", "-v", self.voice]
            if self.rate:
                cmd += ["-r", str(self.rate)]
            try:
                proc = subprocess.Popen(cmd + [text])
            except Exception:
                return True
            self._proc = proc
            try:
                while proc.poll() is None:
                    if self._superseded(mine):
                        proc.terminate()
                        return False
                    time.sleep(0.03)
                return True
            finally:
                self._proc = None
        deadline = time.time() + min(8.0, 0.4 + len(text) * 0.05)
        while time.time() < deadline:
            if self._superseded(mine):
                return False
            time.sleep(0.02)
        return True


# --- barge-in -------------------------------------------------------------

class BargeInDetector:
    """Decide whether the human has started talking over HELIOS.

    The hard part is echo: the mic hears our own playback, so raw energy can't
    separate "the user is talking" from "we are loud". Cancelling the echo
    properly needs an adaptive filter and a known capture/playback delay, which
    is a lot of machinery to get wrong.

    The shortcut is that speech is gappy. Between our own words our playback
    level drops to near zero, and in those gaps the mic should go quiet too —
    unless someone else is talking. So we only judge during our own silences,
    and only trust energy that persists across several frames, which rules out
    a door slam or a mic pop. It costs a few hundred milliseconds of the user's
    first word to notice, and it can't hear anyone who talks strictly underneath
    us without ever landing in a gap.

    Feed it one frame per UI tick. Thresholds are in RMS, 0..1.
    """

    def __init__(self, mic_threshold: float = 0.06, quiet_gate: float = 0.15,
                 sustain_frames: int = 8):
        self.mic_threshold = mic_threshold
        self.quiet_gate = quiet_gate
        self.sustain_frames = sustain_frames
        self._hits = 0

    def reset(self) -> None:
        self._hits = 0

    def feed(self, mic_rms: float, playback_level: float) -> bool:
        """One frame in; True the moment a barge-in is confirmed."""
        if playback_level > self.quiet_gate:
            # We're loud — the mic is mostly us. Can't tell, so don't guess.
            self._hits = 0
            return False
        if mic_rms > self.mic_threshold:
            self._hits += 1
        else:
            # Decay rather than reset: real speech dips between syllables.
            self._hits = max(0, self._hits - 1)
        return self._hits >= self.sustain_frames


class BargeInWatcher:
    """Listens during speech and cuts HELIOS off when the user starts talking.

    Off by default (config.barge_in). The detector's thresholds depend on your
    room, mic gain, and how loud the speakers are — they can only be tuned
    against real acoustics, so the shipped defaults are conservative guesses.
    If HELIOS interrupts itself, raise barge_in_threshold; if it ignores you,
    lower it.

    Headphones make this strictly better: no speaker bleed, so any mic energy
    really is you.
    """

    def __init__(self, speaker: "Speaker", on_trigger, threshold: float = 0.06):
        self.speaker = speaker
        self.on_trigger = on_trigger
        self.detector = BargeInDetector(mic_threshold=threshold)
        self._running = False
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._running:
            return
        self._running = True
        self.detector.reset()
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._running = False

    def _loop(self) -> None:
        try:
            import numpy as np
            import sounddevice as sd
        except Exception:
            return
        block = SAMPLE_RATE // 30
        try:
            with sd.InputStream(samplerate=SAMPLE_RATE, channels=1,
                                dtype="float32", blocksize=block) as stream:
                while self._running and self.speaker.is_speaking:
                    buf, _ = stream.read(block)
                    rms = float(np.sqrt(float((buf[:, 0] ** 2).mean())))
                    if self.detector.feed(rms, self.speaker.level):
                        self.speaker.stop()
                        self.on_trigger()
                        return
        except Exception:
            return          # mic busy or permission denied: just don't barge in
        finally:
            self._running = False


# --- speech in (optional) -------------------------------------------------

SAMPLE_RATE = 16_000


class Ears:
    """Push-to-talk microphone dictation. Lazily loads heavy deps so importing
    HELIOS never requires them."""

    def __init__(self, model: str = "small", compute: str = "float32",
                 beam: int = 1, language: str = "en"):
        self._model_size = model
        self._compute = compute
        self._beam = beam
        self._language = language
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
                    self._model_size, device="auto", compute_type=self._compute)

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
        return self._transcribe(audio)

    def _transcribe(self, audio) -> str:
        """Decode captured audio with the configured model settings.

        Pinning the language matters: left to auto-detect, Whisper spends time
        on detection and can mis-fire on a short command, transcribing it as
        another language entirely.
        """
        segments, _ = self._model.transcribe(
            audio, vad_filter=True, beam_size=self._beam, language=self._language)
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
        return self._transcribe(audio)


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
