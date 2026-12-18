"""Studio microphone listener: "Helios" wake word, then one spoken request posted to the brain.

The launch wrapper pipes the listener token to stdin. Audio stays in memory. The mic closes when wake is off.
"""
import io
import json
import re
import sys
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path

BRAIN = 'http://127.0.0.1:4100'
MODEL = Path(__file__).with_name('helios.onnx')
RATE = 16000
FRAME = 1280  # openWakeWord's native 80 ms step, shared with eval_wakeword.py
VAD_FRAME = 1440  # three of openWakeWord's 480-sample VAD frames
MAX_RECORDING_MS = 20000
POLL_S = 5
SPEECH = 0.5  # Silero VAD probability that counts as speech


def decode_token(raw):
    raw = raw.strip()
    if not re.fullmatch(r'[A-Za-z0-9_-]{20,200}', raw):
        raise ValueError('listener: missing or malformed listener token')
    return raw


class Endpoint:
    """Ends a recording after 900 ms of silence following speech, at 20 s, or drops it if no speech starts."""

    def __init__(self, silence_ms=900, max_ms=MAX_RECORDING_MS, onset_ms=3000):
        self.silence_ms, self.max_ms, self.onset_ms = silence_ms, max_ms, onset_ms
        self.total = self.quiet = 0
        self.heard = False

    def push(self, speech, ms):
        self.total += ms
        if speech:
            self.heard, self.quiet = True, 0
        else:
            self.quiet += ms
        if not self.heard:
            return 'drop' if self.total >= self.onset_ms else None
        if self.quiet >= self.silence_ms or self.total >= self.max_ms:
            return 'send'
        return None


def wav_bytes(frames):
    out = io.BytesIO()
    with wave.open(out, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b''.join(frames)[:RATE * 2 * MAX_RECORDING_MS // 1000])
    return out.getvalue()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())


def call(token, method, path, data=None, timeout=10):
    headers = {'Authorization': f'Bearer {token}'}
    if data is not None:
        headers['Content-Type'] = 'audio/wav'
    with opener.open(urllib.request.Request(BRAIN + path, data=data, headers=headers, method=method), timeout=timeout) as r:
        return json.loads(r.read())


def listener_state(token):
    try:
        s = call(token, 'GET', '/voice/listener-state', timeout=1)
        if isinstance(s, dict) and s.get('state') == 'listening':
            threshold = s.get('threshold')
            if type(threshold) in (int, float) and 0 < threshold <= 1:
                return 'listening', threshold
        return 'paused', 1.0
    except (OSError, ValueError, KeyError) as e:
        print(f'listener: brain unavailable ({type(e).__name__}); paused', file=sys.stderr, flush=True)
        return 'paused', 1.0


def chime(sd, np):
    t = np.arange(int(0.12 * 24000)) / 24000
    tone = 0.2 * np.sin(2 * np.pi * 880 * t) * np.minimum(1, np.minimum(t, t[::-1]) / 0.01)
    sd.play(tone.astype('float32'), 24000)
    sd.wait()


def listen(token, threshold, sd, np, wake, vad):
    """Returns one request's WAV, or None when the brain pauses listening."""
    wake.reset()
    next_poll = time.monotonic() + POLL_S

    def enabled():
        nonlocal next_poll, threshold
        now = time.monotonic()
        if now < next_poll:
            return True
        next_poll = now + POLL_S
        state, threshold = listener_state(token)
        return state == 'listening'

    with sd.RawInputStream(samplerate=RATE, channels=1, dtype='int16') as mic:
        while enabled():
            frame = bytes(mic.read(FRAME)[0])
            score = max(wake.predict(np.frombuffer(frame, dtype='<i2')).values(), default=0)
            if not threshold <= score <= 1:
                continue
            chime(sd, np)
            if mic.read_available:
                mic.read(mic.read_available)  # drop audio captured during the chime
            end, frames = Endpoint(), []
            vad.reset_states()
            while enabled():
                frame = bytes(mic.read(VAD_FRAME)[0])
                frames.append(frame)
                verdict = end.push(vad.predict(np.frombuffer(frame, dtype='<i2')) >= SPEECH, VAD_FRAME * 1000 // RATE)
                if verdict == 'send':
                    return wav_bytes(frames)
                if verdict == 'drop':
                    wake.reset()
                    break
            else:
                return None


def main():
    if not MODEL.is_file():
        sys.exit(f'listener: {MODEL.name} is missing; train the Helios wake word before enabling the listener')
    try:
        token = decode_token(sys.stdin.readline())
    except ValueError:
        sys.exit('listener: missing or malformed listener token')
    import numpy as np
    import sounddevice as sd
    from openwakeword.model import Model
    from openwakeword.vad import VAD
    wake, vad = Model(wakeword_models=[str(MODEL)], inference_framework='onnx'), VAD()
    while True:
        state, threshold = listener_state(token)
        if state != 'listening':
            time.sleep(POLL_S)
            continue
        audio = listen(token, threshold, sd, np, wake, vad)
        if audio is None:
            continue
        try:
            call(token, 'POST', '/voice/studio', audio, timeout=300)  # returns once the reply has played
        except urllib.error.HTTPError as e:
            print(f'listener: turn refused ({e.code})', file=sys.stderr, flush=True)
        except OSError as e:
            print(f'listener: turn failed ({type(e).__name__})', file=sys.stderr, flush=True)


if __name__ == '__main__':
    main()
