import type { Delta } from './cli/stream.ts';
import { routedVia, type FreeAuth } from './free.ts';
export type Extra = { reasoning_effort?: 'low' | 'medium' | 'high'; chat_template_kwargs?: { enable_thinking: boolean } };
export interface Message { role: 'system' | 'user' | 'assistant'; content: string }
export async function* streamLocal(url: string, messages: Message[], signal: AbortSignal, options: { maxTokens?: number; auth?: FreeAuth; extra?: Extra } = {}): AsyncGenerator<Delta> {
  const { auth } = options;
  const response = await fetch(auth ? `${url.replace(/\/$/, '')}/chat/completions` : new URL('/v1/chat/completions', url), { method: 'POST', signal, redirect: 'error', headers: { 'content-type': 'application/json', ...(auth && { authorization: `Bearer ${auth.key}` }) }, body: JSON.stringify({ ...(auth && { model: auth.model }), messages, stream: true, max_tokens: options.maxTokens ?? 2048, ...options.extra }) });
  if (!response.ok || !response.body) throw Object.assign(new Error('Local model unavailable'), { status: response.status, retryAfter: response.headers.get('retry-after') });
  auth?.via?.(routedVia(response.headers));
  const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '', truncated = false;
  try {
    while (true) {
      const { value, done } = await reader.read(); buffer += decoder.decode(value, { stream: !done });
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') { yield { kind: 'done', ...(truncated ? { truncated } : {}) }; return; }
        const event = JSON.parse(data);
        if (event.error) throw new Error('Local model request failed');
        if (event.choices?.[0]?.finish_reason === 'length') truncated = true;
        const delta = event.choices?.[0]?.delta, text = delta?.content, thought = delta?.reasoning_content ?? delta?.reasoning;   // llama.cpp, vLLM, Groq and OpenRouter name it either way
        if (typeof thought === 'string' && thought) yield { kind: 'thinking', text: thought };
        if (typeof text === 'string' && text) yield { kind: 'text', text };
      }
      if (buffer.length > 1024 * 1024) throw new Error('Local model event exceeds size limit');
      if (done) throw new Error('Local model ended without a result');
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
