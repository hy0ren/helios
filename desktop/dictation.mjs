// Local Whisper endpoint from the voice plan. Audio never goes through a model provider.
export async function transcribe(audio, fetcher = fetch) {
  if (!(audio instanceof Uint8Array) || audio.length < 44 || audio.length > 2_000_000) throw Error('Invalid dictation audio');
  const v = new DataView(audio.buffer, audio.byteOffset, audio.byteLength);
  const tag = n => String.fromCharCode(...audio.subarray(n, n + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || tag(12) !== 'fmt ' || tag(36) !== 'data' ||
    v.getUint32(16,true) !== 16 || v.getUint16(20,true) !== 1 || v.getUint16(22,true) !== 1 ||
    v.getUint32(24,true) !== 16000 || v.getUint16(34,true) !== 16 || v.getUint32(40,true) !== audio.length - 44) throw Error('Invalid dictation audio');
  const form = new FormData(); form.set('file', new Blob([audio], { type: 'audio/wav' }), 'dictation.wav'); form.set('response_format', 'json');
  let response;
  try { response = await fetcher('http://127.0.0.1:4120/inference', { method: 'POST', body: form, signal: AbortSignal.timeout(60000), redirect: 'error' }); }
  catch { throw Error('Start local whisper-server on 127.0.0.1:4120 to use dictation.'); }
  if (!response.ok) throw Error('Local transcription failed. Check whisper-server.');
  const text = await response.text();
  if (text.length > 250_000) throw Error('Invalid dictation transcript');
  let result; try { result = JSON.parse(text); } catch { throw Error('Invalid dictation transcript'); }
  if (typeof result.text !== 'string' || result.text.length > 200_000) throw Error('Invalid dictation transcript');
  return result.text.trim();
}
