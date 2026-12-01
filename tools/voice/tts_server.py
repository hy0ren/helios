#!/usr/bin/env python3
"""Local Kokoro service. Provision models/dependencies separately before starting."""
import io
import json
import math
import multiprocessing
import select
import socket
import time
import importlib.util
import os
import re
import wave
from http.server import BaseHTTPRequestHandler, HTTPServer

MAX_REQUEST = 40000
MAX_SAMPLES = 24000 * 300


def synthesize(model, text, voice, speed):
    import numpy as np
    chunks = []
    size = 0
    for result in model.generate(text=text, voice=voice, speed=speed, lang_code=voice[0]):
        if result.sample_rate != 24000:
            raise ValueError('Expected 24 kHz model')
        audio = np.asarray(result.audio, dtype=np.float32).reshape(-1)
        size += len(audio)
        if size > MAX_SAMPLES:
            raise ValueError('Audio too large')
        chunks.append(audio)
    samples = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)
    output = io.BytesIO()
    with wave.open(output, 'wb') as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(24000)
        wav.writeframes((np.clip(samples, -1, 1) * 32767).astype('<i2').tobytes())
    return output.getvalue()



class SpeechCancelled(Exception):
    pass


def synthesis_worker(model_path, connection):
    from mlx_audio.tts.utils import load_model
    model = load_model(model_path)
    while True:
        try:
            request = connection.recv()
        except EOFError:
            return
        try:
            audio = synthesize(model, **request)
            connection.send_bytes(audio)
        except Exception:
            connection.send_bytes(b'')


class SynthesisWorker:
    # A persistent spawned process owns MLX. Closing it on disconnect or timeout
    # prevents a stalled native model call from blocking the next utterance.
    def __init__(self, model_path, target=synthesis_worker):
        self.model_path, self.target = model_path, target
        self.process = self.connection = None
        self.timeout = 60

    def close(self):
        if self.connection is not None:
            self.connection.close()
            self.connection = None
        if self.process is not None:
            self.process.terminate()
            self.process.join(1)
            if self.process.is_alive():
                self.process.kill()
                self.process.join(1)
            self.process = None

    def wait(self, deadline, cancelled):
        while True:
            if cancelled():
                raise SpeechCancelled()
            if time.monotonic() >= deadline or not self.process.is_alive():
                raise RuntimeError('Speech generation unavailable')
            if self.connection.poll(.05):
                return self.connection.recv_bytes(MAX_SAMPLES * 2 + 4096)

    def run(self, text, voice, speed, cancelled):
        if cancelled():
            raise SpeechCancelled()
        if self.process is None or not self.process.is_alive():
            self.close()
            context = multiprocessing.get_context('spawn')
            self.connection, child = context.Pipe()
            self.process = context.Process(target=self.target, args=(self.model_path, child), daemon=True)
            self.process.start()
            child.close()
        deadline = time.monotonic() + self.timeout
        try:
            self.connection.send(dict(text=text, voice=voice, speed=speed))
            audio = self.wait(deadline, cancelled)
        except BaseException:
            self.close()
            raise
        if not audio:
            raise RuntimeError('Speech generation failed')
        return audio


def disconnected(connection):
    try:
        return bool(select.select([connection], [], [], 0)[0]) and connection.recv(1, socket.MSG_PEEK) == b''
    except (OSError, ValueError):
        return True


def handler_for(worker):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass  # Never log text, settings, or request bodies.

        def setup(self):
            super().setup()
            self.connection.settimeout(15)

        def do_POST(self):
            if self.path != '/speak':
                self.send_error(404)
                return
            try:
                if self.headers.get('Transfer-Encoding'):
                    raise ValueError('Chunked requests unsupported')
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= MAX_REQUEST:
                    raise ValueError('Invalid request size')
                if self.headers.get_content_type() != 'application/json':
                    raise ValueError('Expected JSON')
                raw = self.rfile.read(length)
                if len(raw) != length:
                    raise ValueError('Incomplete request')
                body = json.loads(raw)
                text, voice, speed = body.get('text'), body.get('voice', 'af_heart'), body.get('speed', 1)
                if not isinstance(text, str) or len(text) > 8000:
                    raise ValueError('Invalid text')
                if not isinstance(voice, str) or not re.fullmatch(r'[abefhijpz][fm]_[a-z0-9_]{1,48}', voice):
                    raise ValueError('Invalid voice')
                if isinstance(speed, bool) or not isinstance(speed, (int, float)) or not math.isfinite(speed) or not 0.5 <= speed <= 2:
                    raise ValueError('Invalid speed')
            except (ValueError, TypeError, AttributeError, TimeoutError):
                self.send_error(400, 'Invalid speech request')
                return
            try:
                audio = worker.run(text, voice, speed, lambda: disconnected(self.connection))
            except SpeechCancelled:
                return
            except Exception:
                self.send_error(503, 'Speech generation failed')
                return
            try:
                self.send_response(200)
                self.send_header('Content-Type', 'audio/wav')
                self.send_header('Content-Length', str(len(audio)))
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(audio)
            except (BrokenPipeError, ConnectionResetError, TimeoutError):
                pass
    return Handler


def main():
    # Reject missing local model paths; service startup never downloads weights.
    model_path = os.environ.get('HELIOS_TTS_MODEL', os.path.expanduser('~/Helios/Models/Kokoro-82M'))
    if not os.path.isdir(model_path):
        raise SystemExit('Provision the local Kokoro-82M model before starting TTS')
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'
    # Misaki otherwise downloads this spaCy model on the first utterance.
    for package in ('misaki.en', 'misaki.espeak', 'en_core_web_sm'):
        try:
            present = importlib.util.find_spec(package) is not None
        except ModuleNotFoundError:
            present = False
        if not present:
            raise SystemExit('Provision Misaki and en_core_web_sm locally before starting TTS')
    worker = SynthesisWorker(model_path)
    try:
        HTTPServer(('127.0.0.1', 4121), handler_for(worker)).serve_forever()
    finally:
        worker.close()


if __name__ == '__main__':
    main()
