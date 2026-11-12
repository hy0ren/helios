import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(process.env.HELIOS_AUDIO_TEST_SOURCE || new URL('./companion/audio.js', import.meta.url), 'utf8');
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture({ media, decode, transcript } = {}) {
  const tracks = [{ stops: 0, stop() { this.stops++; } }], recorders = [], timers = new Set(), calls = { done: [], failed: [], stopped: 0, transcribe: 0, closed: 0 };
  const stream = { getTracks: () => tracks };
  class Recorder {
    constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; recorders.push(this); }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; }
  }
  const decoded = { duration: 0.01 };
  class Context {
    async decodeAudioData() { return decode ? await decode.promise : decoded; }
    async close() { calls.closed++; }
  }
  class OfflineContext {
    constructor(_channels, length) { this.length = length; }
    createBufferSource() { return { connect() {}, start() {} }; }
    async startRendering() { return { getChannelData: () => new Float32Array(this.length) }; }
  }
  const sandbox = { window: {}, navigator: { mediaDevices: { getUserMedia: async () => media ? await media.promise : stream } }, MediaRecorder: Recorder, AudioContext: Context, OfflineAudioContext: OfflineContext, Blob, Uint8Array, DataView,
    setTimeout: fn => { const token = { fn }; timers.add(token); return token; }, clearTimeout: token => timers.delete(token) };
  vm.runInNewContext(source, sandbox);
  const audio = sandbox.window.HeliosAudio({ transcribe: async bytes => { calls.transcribe++; assert.equal(bytes.length > 44, true); return transcript ? await transcript.promise : 'Fixture words'; } });
  const start = () => audio.start(value => calls.done.push(value), error => calls.failed.push(error.message), () => { calls.stopped++; });
  return { audio, start, tracks, stream, recorders, timers, calls, decoded };
}

test('repeated cancellation safely handles the queued MediaRecorder stop event', async () => {
  const f = fixture(); await f.start();
  f.audio.cancel(); f.audio.cancel(); await f.recorders[0].onstop();
  assert(f.tracks[0].stops > 0); assert.equal(f.timers.size, 0);
  assert.deepEqual(f.calls.done, []); assert.deepEqual(f.calls.failed, []); assert.equal(f.calls.transcribe, 0);
});

test('cancelled pending microphone acquisition stops late tracks without disturbing the next session', async () => {
  const media = deferred(), f = fixture({ media }); const first = f.start();
  f.audio.cancel(); media.resolve(f.stream); await first;
  assert(f.tracks[0].stops > 0); assert.equal(f.recorders.length, 0); assert.equal(f.timers.size, 0);
  await f.start(); assert.equal(f.recorders.length, 1); f.audio.cancel(); await f.recorders[0].onstop();
  assert.deepEqual(f.calls.done, []); assert.deepEqual(f.calls.failed, []);
});

test('stopping before microphone access resolves ends the turn without recording', async () => {
  const media = deferred(), f = fixture({ media }); const pending = f.start();
  f.audio.stop(); media.resolve(f.stream); await pending;
  assert(f.tracks[0].stops > 0); assert.equal(f.recorders.length, 0);
  assert.equal(f.calls.stopped, 1); assert.deepEqual(f.calls.done, ['']); assert.equal(f.calls.transcribe, 0);
});

test('cancelling while decoding never submits audio or appends a late transcript', async () => {
  const decode = deferred(), f = fixture({ decode }); await f.start(); f.audio.stop();
  const ending = f.recorders[0].onstop(); await tick(); f.audio.cancel(); decode.resolve(f.decoded); await ending;
  assert(f.tracks[0].stops > 0); assert.equal(f.calls.closed, 1); assert.equal(f.calls.transcribe, 0);
  assert.deepEqual(f.calls.done, []); assert.deepEqual(f.calls.failed, []); assert.equal(f.timers.size, 0);
});

test('cancelling pending local transcription ignores its result and preserves the new session', async () => {
  const transcript = deferred(), f = fixture({ transcript }); await f.start(); f.audio.stop();
  const ending = f.recorders[0].onstop(); await tick(); assert.equal(f.calls.transcribe, 1);
  f.audio.cancel(); await f.start(); assert.equal(f.recorders.length, 2);
  transcript.resolve('Cancelled words'); await ending;
  assert.deepEqual(f.calls.done, []); assert.deepEqual(f.calls.failed, []); assert.equal(f.recorders[1].state, 'recording');
  f.audio.cancel(); await f.recorders[1].onstop(); assert.equal(f.timers.size, 0);
});

test('normal stop closes microphone before transcription and reports the transcript once', async () => {
  const f = fixture(); await f.start(); f.audio.stop(); await f.recorders[0].onstop();
  assert(f.tracks[0].stops > 0); assert.equal(f.timers.size, 0); assert.equal(f.calls.closed, 1);
  assert.equal(f.calls.transcribe, 1); assert.equal(f.calls.stopped, 1); assert.deepEqual(f.calls.done, ['Fixture words']); assert.deepEqual(f.calls.failed, []);
});
