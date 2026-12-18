import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import wave

spec = importlib.util.spec_from_file_location('eval_wakeword', Path(__file__).with_name('eval_wakeword.py'))
ev = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ev)

assert ev.accepted([0.1, 0.5, 0.2], 0.5)
assert not ev.accepted([0.1, 0.49], 0.5)

# one long trigger inside the refractory window counts once; a later one counts again
assert ev.false_accepts([0.9, 0.9, 0.9, 0, 0, 0.9], 0.5, 3) == 2
assert ev.false_accepts([0.9, 0, 0.9, 0, 0.9], 0.5, 1) == 3
assert ev.false_accepts([0.4] * 10, 0.5, 3) == 0

# 9 of 10 positives accepted; 1 hour of negatives (45000 frames of 80 ms) with 2 debounced triggers
positives = [[0.9]] * 9 + [[0.1]]
hour = [0.0] * 45000
hour[100] = hour[101] = hour[30000] = 0.8
rate, fa = ev.evaluate(positives, [hour], 0.5)
assert rate == 0.9 and abs(fa - 2.0) < 1e-9, (rate, fa)
# split across two half-hour files gives the same rate per hour
rate, fa = ev.evaluate(positives, [hour[:22500], hour[22500:]], 0.5)
assert abs(fa - 2.0) < 1e-9, fa
# above every score: nothing accepted, nothing false
assert ev.evaluate(positives, [hour], 0.95) == (0.0, 0.0)

print('eval_wakeword self-check OK')


class AcceptanceTests(unittest.TestCase):
    def test_invalid_prediction_invalidates_the_evaluation(self):
        for invalid in (float('nan'), float('inf'), -0.1, 1.1):
            for positive, negative in (([1.0], [invalid]), ([invalid], [0.0])):
                with self.assertRaisesRegex(ValueError, 'invalid wake score'):
                    ev.evaluate([positive], [negative], 0.5)

    def test_short_dataset_cannot_pass_acceptance(self):
        with tempfile.TemporaryDirectory() as tmp:
            positive, negative = Path(tmp, 'positive'), Path(tmp, 'negative')
            positive.mkdir()
            negative.mkdir()
            for folder in (positive, negative):
                with wave.open(str(folder / 'take.wav'), 'wb') as wav:
                    wav.setparams((1, 2, 16000, 0, 'NONE', ''))
                    wav.writeframes(b'\0\0' * 16000)
            result = subprocess.run(
                [sys.executable, spec.origin, 'unused.onnx', str(positive), str(negative)],
                capture_output=True, text=True, timeout=5,
            )
        self.assertEqual(result.returncode, 2)
        self.assertIn('at least 30 positive clips and 3 hours', result.stderr)
        self.assertNotIn('PASS', result.stdout)


if __name__ == '__main__':
    unittest.main()
