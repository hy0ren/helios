import type { Tool } from '../tools/index.ts';
import type { Extra } from '../../local-llm.ts';
import type { Level } from '../../capabilities.ts';
import { routedVia, type FreeAuth } from '../../free.ts';
import { count, type Usage } from '../../cli/stream.ts';
import { omlxCompletion, omlxUsage, type LocalEndpoint } from '../../omlx.ts';
import { tokensOf } from '../context-usage.ts';
import type { HarnessContext, HarnessEvent } from '../session.ts';
import { HISTORY_BYTES, historyNotice, historyLine, portableHistory } from './history.ts';

export const MAX_STEPS = 40;
type Call = { id: string; name: string; arguments: string };
type ToolSchema = Pick<Tool, 'name' | 'description' | 'schema'>;
export type LocalMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; reasoning_content?: string; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string };

// One streamed completion: text deltas as they arrive, tool calls assembled from fragments.
export async function* completion(url: LocalEndpoint, messages: LocalMessage[], tools: ToolSchema[], signal: AbortSignal, auth?: FreeAuth, extra?: Extra, counted?: (promptTokens: number) => void, maxTokens = 4096, onDone?: (usage: Usage | undefined, truncated: boolean) => void):
  AsyncGenerator<{ text: string } | { thinking: string }, Call[]> {
  const body = { messages, stream: true, ...(!auth && { stream_options: { include_usage: true } }), max_tokens: maxTokens, ...extra, tools: tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })) };
  const response = typeof url === 'string' ? await fetch(auth ? `${url.replace(/\/$/, '')}/chat/completions` : new URL('/v1/chat/completions', url), { method: 'POST', signal, redirect: 'error', headers: { 'content-type': 'application/json', ...(auth && { authorization: `Bearer ${auth.key}` }) },
    body: JSON.stringify({ ...(auth && { model: auth.model }), ...body }) }) : await omlxCompletion(url, body, signal);
  if (!response.ok || !response.body) throw Object.assign(new Error('Local model unavailable'), { status: response.status, retryAfter: response.headers.get('retry-after') });
  auth?.via?.(routedVia(response.headers));
  const decoder = new TextDecoder(), calls: Call[] = []; let buffer = '', size = 0, usage: Usage | undefined, truncated = false;
  for await (const chunk of response.body) {
    size += chunk.length; if (size > 8 * 1024 * 1024) throw new Error('Local model output too large');
    buffer += decoder.decode(chunk, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') { onDone?.(usage, truncated); return calls.filter(Boolean); }
      let event; try { event = JSON.parse(data); } catch { throw new Error('Invalid local model event'); }
      if (event.error) throw new Error('Local model request failed');
      const prompt = count(event.usage?.prompt_tokens);   // llama.cpp is asked for it above; a Free provider's is read when it offers one
      if (prompt) counted?.(prompt);
      if (typeof url !== 'string' && event.usage) usage = omlxUsage(event.usage);
      if (event.choices?.[0]?.finish_reason === 'length') truncated = true;
      const delta = event.choices?.[0]?.delta ?? {};
      const thought = delta.reasoning_content ?? delta.reasoning;   // llama.cpp, vLLM, Groq and OpenRouter name it either way
      if (typeof thought === 'string' && thought) yield { thinking: thought };
      if (typeof delta.content === 'string' && delta.content) yield { text: delta.content };
      for (const part of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
        const i = Number.isInteger(part?.index) ? part.index : calls.length;
        if (i < 0 || i > 15) throw new Error('Too many tool calls');
        const call = calls[i] ??= { id: '', name: '', arguments: '' };
        if (typeof part.id === 'string') call.id = part.id;
        if (typeof part.function?.name === 'string') call.name += part.function.name;
        if (typeof part.function?.arguments === 'string') call.arguments += part.function.arguments;
      }
    }
  }
  throw new Error('Local model ended without a result');
}

// Local models have no effort levels (effort spec): a deep saved effort adds the step-by-step line and twice the reply budget, as chat has it.
export const localEffort = (effort: Level | undefined) => effort === 'high' || effort === 'xhigh' || effort === 'max'
  ? { step: '\n\nThink step by step.', maxTokens: 4096 } : { step: '', maxTokens: 2048 };

export function localHistory(ctx: HarnessContext, system: string, text: string, budget = HISTORY_BYTES.local): LocalMessage[] {
  const retained = portableHistory(ctx.history, budget);
  const content = retained.shortened ? system+'\n\n'+historyNotice(!!ctx.readProjectHistory) : system;
  const messages: LocalMessage[] = [{ role: 'system', content }];
  for (const line of retained.lines) {
    if (line.role === 'user') messages.push({ role: 'user', content: line.text });
    else {
      const text = line.role === 'tool' ? historyLine(line) : line.text;
      const previous = messages.at(-1);
      if (previous?.role === 'assistant') previous.content += '\n\n'+text;
      else messages.push({ role: 'assistant', content: text });
    }
  }
  messages.push({ role: 'user', content: text });
  return messages;
}

// The conversation's part of a local prompt; the system message is counted with the base.
export const messageTokens = (messages: LocalMessage[]) => messages.reduce((n, m) => n + (m.role === 'system' ? 0 : tokensOf(m.content + ('tool_calls' in m && m.tool_calls ? JSON.stringify(m.tool_calls) : ''))), 0);
// History may now fill most of a local model's context, so this turn's older tool output gives way when a step would overflow it.
const TRIMMED = 1500;
export function fitTools(messages: LocalMessage[], room: number): LocalMessage[] {
  let over = messageTokens(messages) - room;
  const newest = messages.findLastIndex(m => m.role === 'tool');
  return over <= 0 ? messages : messages.map((m, i) => {
    if (over <= 0 || m.role !== 'tool' || i === newest || m.content.length <= TRIMMED) return m;
    const content = m.content.slice(0, TRIMMED) + `\n[${m.content.length - TRIMMED} more characters trimmed; run the tool again if you need them]`;
    over -= tokensOf(m.content) - tokensOf(content);
    return { ...m, content };
  });
}

// Helios's own loop: the model proposes, the dispatcher (ctx.runTool) decides and runs.
export type Complete = (messages: LocalMessage[], tools: ToolSchema[], signal: AbortSignal) => AsyncGenerator<{ text: string } | { thinking: string }, Call[]>;
export async function* localTurn(complete: Complete, tools: ToolSchema[], messages: LocalMessage[], ctx: Pick<HarnessContext, 'signal' | 'runTool' | 'takeSteering'>, steps = { used: 0 }, guard?: () => void, preserveReasoning = false): AsyncIterable<HarnessEvent> {
  while (true) {
    guard?.();
    const before = await ctx.takeSteering?.();
    if (before) messages.push({role:'user',content:before});
    const stream = complete(messages, tools, ctx.signal); let text = '', reasoning = '', next;
    try {
      while (!(next = await stream.next()).done) {
        if ('thinking' in next.value) {
          if (preserveReasoning) reasoning += next.value.thinking;
          yield { t: 'thinking', v: next.value.thinking };
        } else { text += next.value.text; yield { t: 'text', v: next.value.text }; }
      }
    } finally { if (!next?.done) await stream.return([]); }
    const calls = next.value;
    const steering = await ctx.takeSteering?.(!calls.length);
    if (steering) {
      if (text) messages.push({role:'assistant',content:text});
      messages.push({role:'user',content:steering});
      continue;
    }
    if (!calls.length) return;
    messages.push({ role: 'assistant', content: text, ...(reasoning && { reasoning_content: reasoning }), tool_calls: calls.map((c, i) => ({ id: c.id || `local-${i}`, type: 'function', function: { name: c.name, arguments: c.arguments } })) });
    for (const [i, call] of calls.entries()) {
      if (steps.used++ >= MAX_STEPS) throw new Error('Step limit reached');
      let input: unknown; try { input = JSON.parse(call.arguments || '{}'); } catch { input = undefined; }
      const result = input === undefined ? { ok: false, output: 'Invalid tool arguments' } : await ctx.runTool(call.name, input) as { ok: boolean; output: string };
      messages.push({ role: 'tool', tool_call_id: call.id || `local-${i}`, content: result.output });
    }
  }
}
