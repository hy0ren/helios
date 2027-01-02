import { access, constants } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import type { Vault } from '../vault.ts';
import { createQueue } from '../queue.ts';
import { readBounded } from '../read-bounded.ts';

export interface VoiceSettings { voice: string; speed: number; wakeWord: boolean; wakeThreshold: number }
export interface SpeechOptions { signal?: AbortSignal }
export interface Speech {
  diagnostics?(): Promise<{input:boolean;output:boolean;converter:boolean}>;
  stt(audio: Buffer, mime: string, options?: SpeechOptions): Promise<string>;
  tts(text: string, options?: SpeechOptions): Promise<Buffer>;
  settings(): Promise<VoiceSettings>;
  saveSettings(patch: Partial<VoiceSettings>): Promise<VoiceSettings>;
}
export interface SpeechConfig { vault: Vault; sttUrl?: string; ttsUrl?: string; ffmpegPath?: string; timeoutMs?: number; voicebox?: { profile: string; engine?: string } }
const DEFAULT_VOICE_SETTINGS: Readonly<VoiceSettings> = Object.freeze({ voice: 'af_heart', speed: 1, wakeWord: false, wakeThreshold: 0.5 });
const validThreshold = (value: unknown): value is number => typeof value === 'number' && value > 0 && value <= 1;
export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const MAX_WAV_BYTES = 24 * 1024 * 1024;
const MAX_TEXT = 8000;

function localUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Speech service must use HTTP loopback 127.0.0.1');
  return url;
}
async function bytes(response: Response, limit: number): Promise<Buffer> {
  if (!response.ok) { await response.body?.cancel(); throw new Error(`Speech service returned ${response.status}`); }
  if (!response.body) throw new Error('Empty speech service response');
  return readBounded(response.body, limit, () => new Error('Speech response too large'));
}
function convert(audio: Buffer, executable: string, signal: AbortSignal): Promise<Buffer> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'pipe', '-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'], { signal, stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks: Buffer[] = []; let size = 0; let failure: Error | undefined;
    child.stdout.on('data', (chunk: Buffer) => { size += chunk.length; if (size > MAX_WAV_BYTES) { failure = new Error('Converted audio too large'); child.kill('SIGKILL'); } else chunks.push(chunk); });
    child.stderr.resume();
    child.on('error', reject);
    child.stdin.on('error', () => {});
    child.on('close', code => { if (failure) reject(failure); else if (signal.aborted) reject(signal.reason); else if (code !== 0) reject(new Error('Audio conversion failed')); else resolve(Buffer.concat(chunks)); });
    child.stdin.end(audio);
  });
}
export function createSpeech(config: SpeechConfig): Speech {
  const box = config.voicebox; // Voicebox (github.com/jamiepine/voicebox) serves both on one loopback port
  const sttUrl = localUrl(config.sttUrl ?? (box ? 'http://127.0.0.1:17493' : 'http://127.0.0.1:4120'));
  const ttsUrl = localUrl(config.ttsUrl ?? (box ? 'http://127.0.0.1:17493' : 'http://127.0.0.1:4121'));
  const timeout = config.timeoutMs ?? 60_000;
  if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 300_000) throw new Error('Invalid speech timeout');
  const signalFor = (options: SpeechOptions) => options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout);
  const readSettings = () => config.vault.read('System/Voice.md').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return undefined; throw e; });
  const settings = async () => values((await readSettings())?.fm);
  const serial = createQueue();
  function values(fm: Record<string, unknown> = {}): VoiceSettings {
    return {
      voice: typeof fm.voice === 'string' && /^[abefhijpz][fm]_[a-z0-9_]{1,48}$/.test(fm.voice) ? fm.voice : DEFAULT_VOICE_SETTINGS.voice,
      wakeWord: fm.wakeWord === true && (fm.wakeThreshold === undefined || validThreshold(fm.wakeThreshold)),
      wakeThreshold: validThreshold(fm.wakeThreshold) ? fm.wakeThreshold : DEFAULT_VOICE_SETTINGS.wakeThreshold,
      speed: typeof fm.speed === 'number' && Number.isFinite(fm.speed) && fm.speed >= 0.5 && fm.speed <= 2 ? fm.speed : 1,
    };
  }
  return {
    async diagnostics() {
      // A response proves reachability only. Never send a sample, token or transcript.
      const reach = (url: URL) => fetch(url,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(1500)})
        .then(() => true, () => false);
      const mic = reach(sttUrl);
      const [input,output,converter] = await Promise.all([mic,sttUrl.href===ttsUrl.href ? mic : reach(ttsUrl),
        access(config.ffmpegPath ?? '/opt/homebrew/bin/ffmpeg', constants.X_OK).then(()=>true,()=>false)]);
      return {input,output,converter};
    },
    settings,
    async saveSettings(patch) {
      const keys = Object.keys(patch);
      if (keys.some(key => !['voice', 'speed', 'wakeWord', 'wakeThreshold'].includes(key)) ||
          ('wakeWord' in patch && typeof patch.wakeWord !== 'boolean') ||
          ('wakeThreshold' in patch && !validThreshold(patch.wakeThreshold)) ||
          (patch.voice !== undefined && (typeof patch.voice !== 'string' || !/^[abefhijpz][fm]_[a-z0-9_]{1,48}$/.test(patch.voice))) ||
          (patch.speed !== undefined && (typeof patch.speed !== 'number' || !Number.isFinite(patch.speed) || patch.speed < 0.5 || patch.speed > 2))) throw new Error('Invalid voice settings');
      return serial(async () => {
        const previous = await readSettings();
        const next = { ...values(previous?.fm), ...patch };
        await config.vault.write('System/Voice.md', { ...(previous?.fm ?? { id: 'voice', type: 'settings', source: { kind: 'user' as const, ref: 'voice-settings' } }), sensitivity: 'local', ...next }, previous?.body ?? '');
        return next;
      });
    },
    async stt(audio, mime, options = {}) {
      const signal = signalFor(options); signal.throwIfAborted();
      if (!/^audio\/(webm|mp4|mpeg|ogg|wav|x-wav)(;.*)?$/i.test(mime)) throw new Error('Unsupported audio type');
      if (audio.length > MAX_AUDIO_BYTES) throw new Error('Audio too large');
      if (!audio.length) return '';
      const wav = await convert(audio, config.ffmpegPath ?? '/opt/homebrew/bin/ffmpeg', signal);
      const form = new FormData(); form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'speech.wav'); if (!box) form.append('response_format', 'json');
      const body = await bytes(await fetch(new URL(box ? '/transcribe' : '/inference', sttUrl), { method: 'POST', body: form, signal, redirect: 'error' }), 1024 * 1024);
      const result = JSON.parse(body.toString());
      if (typeof result.text !== 'string') throw new Error('Invalid transcription response');
      return result.text.trim();
    },
    async tts(text, options = {}) {
      const signal = signalFor(options); signal.throwIfAborted();
      if (text.length > MAX_TEXT) throw new Error('Speech text too large');
      if (!text.trim()) return Buffer.alloc(0);
      const { voice, speed } = await settings(); signal.throwIfAborted();
      const request = box ? { profile_id: box.profile, text, ...(box.engine ? { engine: box.engine } : {}) } : { text, voice, speed }; // no engine: the profile's own
      const response = await fetch(new URL(box ? '/generate/stream' : '/speak', ttsUrl), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal, redirect: 'error' });
      if (response.ok && !box && !/^audio\/wav(?:;|$)/i.test(response.headers.get('Content-Type') ?? '')) { await response.body?.cancel(); throw new Error('Invalid speech audio response'); }
      const audio = await bytes(response, MAX_WAV_BYTES);
      if (audio.toString('ascii', 0, 4) !== 'RIFF' || audio.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Invalid speech WAV');
      return audio;
    },
  };
}
