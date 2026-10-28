import type { Delta } from './cli/stream.ts';
export interface Message { role: 'system' | 'user' | 'assistant'; content: string }
export async function* streamLocal(url: string, messages: Message[], signal: AbortSignal, options: { maxTokens?: number } = {}): AsyncIterable<Delta> {
  const response = await fetch(new URL('/v1/chat/completions', url), { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages, stream: true, max_tokens: options.maxTokens ?? 2048 }) });
  if (!response.ok || !response.body) throw new Error('Local model unavailable');
  const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read(); buffer += decoder.decode(value, { stream: !done });
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') { yield { kind: 'done' }; return; }
        const event = JSON.parse(data);
        if (event.error) throw new Error('Local model request failed');
        const text = event.choices?.[0]?.delta?.content;
        if (typeof text === 'string') yield { kind: 'text', text };
      }
      if (buffer.length > 1024 * 1024) throw new Error('Local model event exceeds size limit');
      if (done) throw new Error('Local model ended without a result');
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
