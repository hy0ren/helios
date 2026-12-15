"""Play one WAV from stdin on the default output device. Nothing touches disk (Studio replies are never stored)."""
import io
import sys
import wave

MAX_BYTES = 24 * 1024 * 1024


def main():
    data = sys.stdin.buffer.read(MAX_BYTES + 1)
    if not data or len(data) > MAX_BYTES:
        sys.exit('play: expected one WAV on stdin')
    import numpy as np
    import sounddevice as sd
    with wave.open(io.BytesIO(data)) as w:
        if w.getsampwidth() != 2:
            sys.exit('play: only 16-bit PCM WAV')
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').reshape(-1, w.getnchannels())
        rate = w.getframerate()
    sd.play(pcm, rate)
    sd.wait()


if __name__ == '__main__':
    main()
