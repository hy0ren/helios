import { validateChatRequest, type ChatRequest, type ChatService } from '../chat.ts';
import type { Speech } from './speech.ts';
import { SentenceSplitter } from './sentences.ts';
// thinking: shown in the overlay while Helios works, never spoken (only 'text' reaches the speech queue).
export interface VoiceEvent { event: 'heard' | 'meta' | 'text' | 'thinking' | 'audio' | 'done' | 'error'; data: Record<string, unknown> }
export type VoiceInput = Omit<ChatRequest, 'text' | 'via'>;
function speechChunks(text: string): string[] {
  const chunks: string[] = [];
  while (text.length > 4000) {
    const at = text.lastIndexOf(' ', 4000);
    const cut = at > 0 ? at : 4000;
    chunks.push(text.slice(0, cut)); text = text.slice(cut).trimStart();
  }
  if (text) chunks.push(text);
  return chunks;
}
const BRIEF_ME = /^(?:hey,? )?(?:helios,? )?brief me[.!]?$/i;
const lines = async function* (text: string) { for (const line of text.split(/(?<=\n)/)) yield { event: 'text', data: { t: line } }; yield { event: 'done', data: {} }; };
// briefing: today's briefing body, or null when Herald hasn't written it ("Helios, brief me").
export function createVoiceTurn(deps: { speech: Pick<Speech, 'stt' | 'tts'>; chat: Pick<ChatService, 'stream'>; briefing?: () => Promise<string | null> }) {
  const active = new Set<AbortController>();
  let closed = false;
  async function* guarded(signal: AbortSignal, run: (local: AbortSignal, stop: () => void) => AsyncIterable<VoiceEvent>): AsyncIterable<VoiceEvent> {
    if (closed) throw new Error('Voice unavailable');
    const controller = new AbortController(); active.add(controller);
    const abort = () => controller.abort(); signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort();
    try { yield* run(controller.signal, abort); }
    catch { if (!controller.signal.aborted) yield { event: 'error', data: { message: 'Voice reply unavailable' } }; }
    finally { controller.abort(); signal.removeEventListener('abort', abort); active.delete(controller); }
  }
  // Chat events (or a note's lines) in, sentence audio out: at most two TTS requests in flight, order preserved.
  async function* speak(source: AsyncIterable<any>, local: AbortSignal, stop: () => void): AsyncIterable<VoiceEvent> {
    let nextChat: Promise<any> | undefined;
    const iterator = source[Symbol.asyncIterator]();
    const pending: Promise<VoiceEvent>[] = [];
    let seq = 0;
    try {
      const splitter = new SentenceSplitter();
      const enqueue = (sentence: string) => {
        const n = seq++;
        const task = deps.speech.tts(sentence, { signal: local }).then(b => ({ event: 'audio' as const, data: { seq: n, b64: b.toString('base64') } }));
        task.catch(() => {}); pending.push(task);
      };
      let ended = false;
      while (!local.aborted && (!ended || pending.length)) {
        if (!ended && !nextChat) nextChat = iterator.next().then(result => ({ kind: 'chat', result }));
        const winner = await Promise.race([...(nextChat ? [nextChat] : []), ...(pending.length ? [pending[0].then(event => ({ kind: 'audio', event }))] : [])]);
        if (local.aborted) return;
        if (winner.kind === 'audio') { pending.shift(); yield winner.event; continue; }
        nextChat = undefined;
        const { done, value } = winner.result;
        if (done) throw new Error('Voice source ended without a terminal event');
        if (value.event === 'done') {
          ended = true;
          for (const sentence of splitter.flush().flatMap(speechChunks)) { while (pending.length >= 2) { const event = await pending.shift()!; if (local.aborted) return; yield event; } enqueue(sentence); }
          continue;
        }
        yield value;
        if (value.event === 'error') { stop(); return; }
        if (value.event === 'text') {
          // Process each delta before pulling another; at most two sentence buffers are retained.
          const delta = String(value.data.t ?? '');
          if (delta.length > 64 * 1024) throw new Error('Voice text delta too large');
          const sentences = splitter.push(delta).flatMap(speechChunks);
          if (sentences.length > 64) throw new Error('Voice sentence queue too large');
          for (const sentence of sentences) {
            while (pending.length >= 2) { const event = await pending.shift()!; if (local.aborted) return; yield event; }
            enqueue(sentence);
          }
        }
      }
      if (!local.aborted) yield { event: 'done', data: {} };
    } catch { if (!local.aborted) yield { event: 'error', data: { message: 'Voice reply unavailable' } }; }
    finally {
      stop();
      await nextChat?.catch(() => {});
      await iterator.return?.();
      await Promise.allSettled(pending);
    }
  }
  // A note's body read aloud: nothing leaves the Mac (TTS is local), no chat turn, nothing saved.
  async function* aloud(text: string, local: AbortSignal, stop: () => void): AsyncIterable<VoiceEvent> {
    for await (const e of speak(lines(text), local, stop)) if (e.event !== 'text') yield e;
  }
  function stream(audio: Buffer, mime: string, input: VoiceInput, signal: AbortSignal): AsyncIterable<VoiceEvent> {
    return guarded(signal, async function* (local, stop) {
      let text: string;
      try { text = (await deps.speech.stt(audio, mime, { signal: local })).trim(); }
      catch { if (!local.aborted) yield { event: 'error', data: { message: 'Speech recognition is offline' } }; return; }
      if (local.aborted) return;
      yield { event: 'heard', data: { text } };
      if (!text) { yield { event: 'done', data: {} }; return; }
      if (deps.briefing && BRIEF_ME.test(text)) { yield* aloud(await deps.briefing() ?? 'Herald hasn’t written today’s briefing yet.', local, stop); return; }
      yield* speak(deps.chat.stream(validateChatRequest({ ...input, text, via: 'voice' }), local), local, stop);
    });
  }
  const read = (text: string, signal: AbortSignal) => guarded(signal, (local, stop) => aloud(text, local, stop));
  return { stream, read, close() { closed = true; for (const c of active) c.abort(); } };
}
export type VoiceTurn = ReturnType<typeof createVoiceTurn>;
