import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { createSpeech } from '../src/voice/speech.ts';

test('speech sends both browser MIME formats through the converter and uses local settings', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-speech-'));
  const requests: { path: string; body: Buffer }[] = [];
  const server = createServer(async (req, res) => {
    const parts = []; for await (const part of req) parts.push(part);
    const body = Buffer.concat(parts); requests.push({ path: req.url!, body });
    if (req.url === '/inference') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ text: requests.length === 1 ? ' hello ' : '' })); }
    else { res.setHeader('Content-Type', 'audio/wav'); res.end(Buffer.from('RIFFfakeWAVE')); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const vault = new Vault(dir);
    await vault.write('System/Voice.md', { id: 'voice', type: 'settings', sensitivity: 'local', source: { kind: 'user', ref: 'test' }, voice: 'am_adam', speed: 1.2 }, '');
    const converter = join(dir, 'ffmpeg');
    const argumentsFile = join(dir, 'arguments');
    await writeFile(converter, `#!/bin/sh\nprintf '%s\\n' "$@" > '${argumentsFile}'\ncat >/dev/null\nprintf RIFFconvertedWAVE\n`, { mode: 0o700 });
    const url = `http://127.0.0.1:${(server.address() as any).port}`;
    const speech = createSpeech({ vault, sttUrl: url, ttsUrl: url, ffmpegPath: converter });
    assert.equal(await speech.stt(Buffer.from('synthetic webm'), 'audio/webm;codecs=opus'), 'hello');
    assert.equal(await speech.stt(Buffer.from('synthetic mp4'), 'audio/mp4'), '');
    const args = (await readFile(argumentsFile, 'utf8')).trim().split('\n');
    assert.deepEqual(args, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'pipe', '-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1']);
    for (const req of requests) { assert.match(req.body.toString(), /RIFFconvertedWAVE/); assert.match(req.body.toString(), /name="response_format"\r\n\r\njson/); }
    assert.equal((await speech.tts(' ')).length, 0);
    assert.equal(requests.length, 2);
    await speech.tts('Hello');
    assert.deepEqual(JSON.parse(requests[2].body.toString()), { text: 'Hello', voice: 'am_adam', speed: 1.2 });
    assert.deepEqual(await speech.settings(), { voice: 'am_adam', speed: 1.2, wakeWord: false, wakeThreshold: 0.5 });
    await assert.rejects(speech.saveSettings({ speed: 0 }), /Invalid/);
    assert.equal((await speech.saveSettings({ speed: 1.5 })).speed, 1.5);
    for (const patch of [{ wakeWord: 'true' }, { wakeThreshold: 0 }, { wakeThreshold: 1.1 }, { wakeThreshold: NaN }, { token: 'invalid' }]) {
      await assert.rejects(speech.saveSettings(patch as never), /Invalid voice settings/);
    }
    await assert.rejects(speech.stt(Buffer.from('a'), 'text/plain'), /Unsupported/);
    await assert.rejects(speech.tts('a'.repeat(8001)), /large/);
    await assert.rejects(speech.tts('hi', { signal: AbortSignal.abort() }));
    assert.throws(() => createSpeech({ vault, sttUrl: 'https://example.com' }), /loopback/);
  } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); await rm(dir, { recursive: true, force: true }); }
});

test('voicebox mode uses its transcribe and streaming generate endpoints', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-speech-'));
  const requests: { path: string; type: string; body: Buffer }[] = [];
  const server = createServer(async (req, res) => {
    const parts = []; for await (const part of req) parts.push(part);
    requests.push({ path: req.url!, type: req.headers['content-type'] ?? '', body: Buffer.concat(parts) });
    if (req.url === '/transcribe') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ text: ' hi there ', duration: 1 })); }
    else { res.setHeader('Content-Type', 'application/octet-stream'); res.end(Buffer.from('RIFFfakeWAVE')); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const vault = new Vault(dir);
    const converter = join(dir, 'ffmpeg');
    await writeFile(converter, `#!/bin/sh\ncat >/dev/null\nprintf RIFFconvertedWAVE\n`, { mode: 0o700 });
    const url = `http://127.0.0.1:${(server.address() as any).port}`;
    const speech = createSpeech({ vault, sttUrl: url, ttsUrl: url, ffmpegPath: converter, voicebox: { profile: 'p-1' } });
    assert.equal(await speech.stt(Buffer.from('webm'), 'audio/webm'), 'hi there');
    assert.match(requests[0].body.toString(), /name="file"; filename="speech.wav"\r\nContent-Type: audio\/wav\r\n\r\nRIFFconvertedWAVE/);
    assert.equal((await speech.tts('Hello')).toString(), 'RIFFfakeWAVE');
    assert.equal(requests[1].path, '/generate/stream');
    assert.deepEqual(JSON.parse(requests[1].body.toString()), { profile_id: 'p-1', text: 'Hello' });
  } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); await rm(dir, { recursive: true, force: true }); }
});

test('missing settings use the defaults', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-speech-'));
  try { assert.deepEqual(await createSpeech({ vault: new Vault(dir) }).settings(), { voice: 'af_heart', speed: 1, wakeWord: false, wakeThreshold: 0.5 }); }
  finally { await rm(dir, { recursive: true, force: true }); }
});

test('speech bounds responses and cancels pending local requests', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-speech-'));
  const server = createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'audio/wav' }); res.write('RIFFfakeWAVE'); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const speech = createSpeech({ vault: new Vault(dir), ttsUrl: `http://127.0.0.1:${(server.address() as any).port}`, timeoutMs: 40 });
    await assert.rejects(speech.tts('hello'), /abort|timeout/i);
    const controller = new AbortController();
    const waiting = speech.tts('hello', { signal: controller.signal });
    controller.abort();
    await assert.rejects(waiting);
  } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); await rm(dir, { recursive: true, force: true }); }
});

test('ffmpeg decodes WebM/Opus and fragmented MP4/AAC to mono 16 kHz WAV', { skip: !process.env.HELIOS_TEST_FFMPEG }, async t => {
  const { execFileSync } = await import('node:child_process');
  const ffmpeg = process.env.HELIOS_TEST_FFMPEG!;
  const dir = await mkdtemp(join(tmpdir(), 'helios-real-codec-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const wavs: Buffer[] = [];
  const server = createServer(async (req, res) => {
    try {
      const parts = []; for await (const part of req) parts.push(part);
      const form = await new Response(Buffer.concat(parts), { headers: { 'content-type': req.headers['content-type']! } }).formData();
      const file = form.get('file') as File;
      wavs.push(Buffer.from(await file.arrayBuffer()));
      res.end(JSON.stringify({ text: 'decoded' }));
    } catch { res.writeHead(400).end(); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const speech = createSpeech({ vault: new Vault(dir), sttUrl: `http://127.0.0.1:${(server.address() as any).port}`, ffmpegPath: ffmpeg });
  for (const [type, format, codec, extra] of [
    ['audio/webm;codecs=opus', 'webm', 'libopus', []],
    ['audio/mp4', 'mp4', 'aac', ['-movflags', 'frag_keyframe+empty_moov']],
  ] as const) {
    const encoded = execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=0.2', '-c:a', codec, ...extra, '-f', format, 'pipe:1'], { timeout: 10000 });
    assert.equal(await speech.stt(encoded, type), 'decoded');
  }
  assert.equal(wavs.length, 2);
  for (const wav of wavs) {
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
    assert.equal(wav.readUInt16LE(20), 1, 'PCM');
    assert.equal(wav.readUInt16LE(22), 1, 'mono');
    assert.equal(wav.readUInt32LE(24), 16000);
    assert.equal(wav.readUInt16LE(34), 16);
    assert.ok(wav.length > 6000, 'contains decoded samples');
  }
});

test('concurrent voice settings changes keep both edits', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-voice-settings-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const speech = createSpeech({ vault: new Vault(dir) });
  await Promise.all([speech.saveSettings({ voice: 'am_adam' }), speech.saveSettings({ speed: 1.2 })]);
  assert.deepEqual(await speech.settings(), { voice: 'am_adam', speed: 1.2, wakeWord: false, wakeThreshold: 0.5 });
});

test('diagnostics probe configured loopback services without sending content or following redirects', async t=>{
  const seen: string[] = [];
  const server = createServer((req,res)=>{
    seen.push(req.method+' '+req.url);
    res.writeHead(302,{location:'/unexpected'}).end();
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const url = 'http://127.0.0.1:'+(server.address() as {port:number}).port;
  const speech = createSpeech({vault:{} as Vault,sttUrl:url,ttsUrl:url,ffmpegPath:process.execPath});
  assert.deepEqual(await speech.diagnostics!(),{input:true,output:true,converter:true});
  assert.deepEqual(seen,['HEAD /']);
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  assert.deepEqual(await speech.diagnostics!(),{input:false,output:false,converter:true});
});
