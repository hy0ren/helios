import base64
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location('listener', Path(__file__).with_name('listener.py'))
listener = importlib.util.module_from_spec(spec)
spec.loader.exec_module(listener)


def run(pattern, ms=90):
    end = listener.Endpoint()
    for i, speech in enumerate(pattern):
        verdict = end.push(speech, ms)
        if verdict:
            return verdict, (i + 1) * ms
    return None, len(pattern) * ms


class EndpointTests(unittest.TestCase):
    def test_sends_after_900ms_of_silence_following_speech(self):
        self.assertEqual(run([True] * 5 + [False] * 9 + [True]), (None, 1350))
        self.assertEqual(run([True] * 5 + [False] * 10), ('send', 1350))

    def test_stops_at_twenty_seconds_of_speech(self):
        self.assertEqual(run([True] * 300, ms=100), ('send', 20000))

    def test_drops_when_nobody_speaks_after_the_chime(self):
        self.assertEqual(run([False] * 40, ms=100), ('drop', 3000))


class TokenTests(unittest.TestCase):
    def test_reads_the_keychain_envelope_and_plain_tokens(self):
        token = 'a' * 43
        self.assertEqual(listener.decode_token('helios-secret:v1:' + base64.b64encode(token.encode()).decode() + '\n'), token)
        self.assertEqual(listener.decode_token(token), token)
        for bad in ['', 'short', 'has space ' + token, 'helios-secret:v1:!!']:
            with self.assertRaises(ValueError):
                listener.decode_token(bad)


class ListenTests(unittest.TestCase):
    def test_pausing_during_capture_discards_audio_and_closes_the_mic(self):
        class Mic:
            read_available = 0
            now = 0
            closed = False

            def __enter__(self):
                return self

            def __exit__(self, *_):
                self.closed = True

            def read(self, frames):
                self.now += frames / listener.RATE
                return (b'\x00\x00' * frames, False)

        mic = Mic()
        wake = SimpleNamespace(reset=lambda: None, predict=lambda _frame: {'helios': 0.9})
        vad = SimpleNamespace(reset_states=lambda: None, predict=lambda _frame: 0.9)
        sd = SimpleNamespace(RawInputStream=lambda **_options: mic)
        np = SimpleNamespace(frombuffer=lambda frame, **_options: frame)
        with patch.object(listener.time, 'monotonic', lambda: mic.now), \
                patch.object(listener, 'chime'), \
                patch.object(listener, 'listener_state', return_value=('paused', 1.0)) as poll:
            self.assertIsNone(listener.listen('x' * 32, 0.5, sd, np, wake, vad))
        poll.assert_called_once()
        self.assertTrue(mic.closed)
        self.assertLess(mic.now, listener.POLL_S + 0.2)


if __name__ == '__main__':
    unittest.main()
