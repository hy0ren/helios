"""Exercise the installed listener against the test brain without a microphone or model."""
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tools' / 'voice'))
import listener

listener.BRAIN = sys.argv[1]
token = listener.decode_token(sys.stdin.readline())
state, threshold = listener.listener_state(token)
assert state == 'listening' and threshold == 0.7


class Mic:
    read_available = 0
    closed = False

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.closed = True

    def read(self, count):
        return b'\x01\x00' * count, False


mic = Mic()
scores = iter([float('nan'), float('inf'), 0.69, 0.7])
predictions = []


def predict(_):
    predictions.append(next(scores))
    return {'helios': predictions[-1]}


wake = SimpleNamespace(reset=lambda: None, predict=predict)
vad = SimpleNamespace(reset_states=lambda: None, predict=lambda _: 0.9)
sd = SimpleNamespace(RawInputStream=lambda **kwargs: mic)
np = SimpleNamespace(frombuffer=lambda frame, **kwargs: frame)
listener.chime = lambda *_: None
audio = listener.listen(token, threshold, sd, np, wake, vad)
assert mic.closed and len(predictions) == 4, 'invalid or below-threshold wake score started a recording'
assert len(audio) == 44 + 20 * 16000 * 2
assert listener.call(token, 'POST', '/voice/studio', audio) == {'ok': True}
