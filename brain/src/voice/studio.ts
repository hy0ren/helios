import { spawn } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Speech } from './speech.ts';
import type { VoiceTurn } from './turn.ts';

export type StudioState = 'listening' | 'thinking' | 'speaking' | 'standing-by';
export type Play = (wav: Buffer, signal: AbortSignal) => Promise<void>;
export const MAX_STUDIO_AUDIO_BYTES = 44 + 20 * 16000 * 2;
const sha = (s: string) => createHash('sha256').update(s).digest();

// Audio is never stored: each sentence's WAV goes over stdin to a sounddevice helper (tools/voice/play.py).
export function pipePlayer(python: string, script: string): Play {
  return (wav, signal) => new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const child = spawn(python, [script], { signal, stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject); child.stdin.on('error', () => {});
    child.on('close', code => code === 0 ? resolve() : reject(new Error('Studio playback failed')));
    child.stdin.end(wav);
  });
}

// The Studio microphone listener (tools/voice/listener.py): its bearer token opens only the two studio routes.
export function createStudio(deps: { voice: Pick<VoiceTurn, 'stream'>; speech: Pick<Speech, 'settings'>; token: () => Promise<string | null>; play: Play }) {
  let current: AbortController | undefined;
  return {
    async authorized(req: IncomingMessage): Promise<boolean> {
      const given = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(String(req.headers.authorization ?? ''))?.[1];
      const expected = given && await deps.token().catch(() => null);
      return !!expected && timingSafeEqual(sha(given), sha(expected));
    },
    stop() { current?.abort(); },
    async state() {
      const s = await deps.speech.settings();
      return s.wakeWord ? { state: 'listening', threshold: s.wakeThreshold } : { state: 'paused' };
    },
    // One turn at a time; resolves after the reply has finished playing so the listener doesn't hear itself.
    async turn(audio: Buffer, emit: (state: StudioState, text: string) => void, signal: AbortSignal) {
      if (current) return 'busy' as const;
      const controller = new AbortController(), local = AbortSignal.any([signal, controller.signal]);
      current = controller;
      let reply = '', error = '', active = false, spoke = false, playing = Promise.resolve();
      try {
        if (!(await deps.speech.settings()).wakeWord) return 'paused' as const;
        local.throwIfAborted();
        active = true;
        emit('listening', '');
        for await (const e of deps.voice.stream(audio, 'audio/wav', { choice: 'Auto', effort: 'Medium', context: [] }, local)) {
          local.throwIfAborted();
          if (e.event === 'heard' && e.data.text) emit('thinking', String(e.data.text));
          else if (e.event === 'text') reply += String(e.data.t ?? '');
          else if (e.event === 'error') { error = 'Voice reply unavailable'; break; }
          else if (e.event === 'audio') {
            await playing;
            local.throwIfAborted();
            const wav = Buffer.from(String(e.data.b64), 'base64');
            if (!spoke) { spoke = true; emit('speaking', reply); }
            playing = deps.play(wav, local);
            playing.catch(() => controller.abort());
          }
        }
        if (!error) await playing;
        local.throwIfAborted();
      } catch { error ||= 'Studio playback failed'; }
      finally {
        controller.abort();
        await playing.catch(() => {});
        current = undefined;
        if (active) emit('standing-by', '');
      }
      return error ? { error } : { ok: true };
    },
  };
}
export type Studio = ReturnType<typeof createStudio>;
