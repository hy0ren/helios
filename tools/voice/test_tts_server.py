import importlib.util
from pathlib import Path
import threading
import time
import unittest

spec = importlib.util.spec_from_file_location('tts_server', Path(__file__).with_name('tts_server.py'))
tts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tts)


def fake_worker(_path, connection):
    while True:
        try:
            request = connection.recv()
        except EOFError:
            return
        if request['text'] == 'hang':
            time.sleep(20)
        connection.send_bytes(request['text'].encode())


class CancellationTests(unittest.TestCase):
    def cancel_during(self, worker, text):
        # Cancels on the worker's third poll: run() sends the request before its first wait poll, so the hang is in flight.
        polls = []
        errors = []
        def cancelled():
            polls.append(1)
            return len(polls) > 3
        def first():
            try:
                worker.run(text, 'af_heart', 1, cancelled)
            except tts.SpeechCancelled:
                errors.append('cancelled')
        thread = threading.Thread(target=first)
        thread.start()
        thread.join(10)
        self.assertFalse(thread.is_alive())
        self.assertEqual(errors, ['cancelled'])

    def test_cancel_terminates_hung_worker_and_next_request_can_speak(self):
        worker = tts.SynthesisWorker('fake-model', target=fake_worker)
        try:
            worker.run('warm', 'af_heart', 1, lambda: False)
            process = worker.process
            self.cancel_during(worker, 'hang')
            self.assertFalse(process.is_alive())
            self.assertEqual(worker.run('next', 'af_heart', 1, lambda: False), b'next')
            self.assertIsNot(worker.process, process)
        finally:
            worker.close()

    def test_disconnected_handles_reset_or_closed_socket(self):
        class ResetSocket:
            def fileno(self):
                raise OSError('closed')
        self.assertTrue(tts.disconnected(ResetSocket()))


if __name__ == '__main__':
    unittest.main()
