import type { Level } from '../capabilities.ts';
import { stream, failure, count, type Delta, type Event, type RunOptions, type Usage } from './stream.ts';
export type { Delta } from './stream.ts';
// model: an alias (opus, sonnet, haiku) or a full name, validated by the model manager; effort is passed through as is.
interface ClaudeOptions extends RunOptions { model?: string; effort?: Level; fast?: boolean; resume?: string; image?: string; images?: string[]; ephemeral?: boolean }
export const CLAUDE_LOGIN_REQUIRED = 'Claude is not signed in. Run claude auth login in Terminal on the Mac, then retry.';
const needsLogin = (message: string) => /not logged in|please (?:run )?\/login|authentication_(?:failed|error)|invalid authentication credentials|oauth token (?:has expired|is invalid)/i.test(message);

function usageOf(event: Event): Usage | undefined {
  const u = event.usage, input = count(u?.input_tokens) + count(u?.cache_creation_input_tokens) + count(u?.cache_read_input_tokens);
  if (!input) return;
  // Claude Code may call a small model on the side; the one that read the most is the one that was asked.
  const read = (m: any) => count(m?.inputTokens) + count(m?.cacheCreationInputTokens) + count(m?.cacheReadInputTokens);
  const main = (event.modelUsage && typeof event.modelUsage === 'object' ? Object.values(event.modelUsage) as any[] : []).sort((a, b) => read(b) - read(a))[0];
  const window = count(main?.contextWindow);
  return { input, ...(window ? { window } : {}) };
}

export function runClaude(opts: ClaudeOptions): AsyncIterable<Delta> {
  let partial = false, loginRequired = false, sessionId: string | undefined;
  function parse(event: Event): Delta[] {
    if (typeof event.session_id === 'string') sessionId = event.session_id;
    if (event.type === 'assistant' && (event.is_api_error_message || event.isApiErrorMessage) &&
      (needsLogin(String(event.error ?? '')) || event.message?.content?.some((b: { type: string; text?: unknown }) => b.type === 'text' && needsLogin(String(b.text))))) {
      loginRequired = true;
      return [failure(CLAUDE_LOGIN_REQUIRED)];
    }
    if (event.type === 'system' && event.subtype === 'init' &&
      ((event.tools?.length ?? 0) || (event.mcp_servers?.length ?? 0))) throw new Error('Claude exposed unsupported tools');
    if (event.type === 'stream_event') {
      const e = event.event;
      if (e?.type === 'content_block_start' && e.content_block?.type === 'tool_use') throw new Error('Claude tool use is unsupported');
      if (e?.type === 'content_block_delta' && e.delta?.type === 'thinking_delta' && typeof e.delta.thinking === 'string' && e.delta.thinking) return [{ kind: 'thinking', text: e.delta.thinking }];
      if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta' && typeof e.delta.text === 'string') {
        partial = true;
        return [{ kind: 'text', text: e.delta.text }];
      }
    }
    if (event.type === 'assistant') {
      const content = event.message?.content;
      if (!Array.isArray(content)) throw new Error('Invalid Claude assistant message');
      if (content.some(b => b.type === 'tool_use' || b.type === 'server_tool_use')) throw new Error('Claude tool use is unsupported');
      const deltas: Delta[] = partial ? [] : content.filter(b => b.type === 'text' && typeof b.text === 'string').map(b => ({ kind: 'text', text: b.text }));
      partial = false;
      return deltas;
    }
    if (event.type === 'result') {
      if (event.is_error || event.subtype !== 'success') {
        const message = typeof event.result === 'string' ? event.result : 'Claude request failed';
        return [failure(loginRequired || needsLogin(message) || (Array.isArray(event.errors) && event.errors.some(e => typeof e === 'string' && needsLogin(e))) ? CLAUDE_LOGIN_REQUIRED : message, event.resets_at)];
      }
      if (event.permission_denials?.length) return [failure('Claude attempted unsupported tool use')];
      const usage = usageOf(event);
      return [{ kind: 'done', ...(sessionId ? { sessionId } : {}), ...(usage ? { usage } : {}) }];
    }
    if (event.type === 'error') {
      const message = typeof event.error?.message === 'string' ? event.error.message : 'Claude request failed';
      return [failure(needsLogin(message) ? CLAUDE_LOGIN_REQUIRED : message, event.error?.resets_at)];
    }
    return [];
  }
  const args = ['-p', '--safe-mode', '--restricted', '--tools', '', '--disallowedTools', '*',
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--setting-sources', '', '--disable-slash-commands',
    '--no-chrome', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--thinking-display', 'summarized'];   // -p omits thinking text by default; summaries let Helios show what Claude is weighing
  if (opts.model) args.push(`--model=${opts.model}`);
  if (opts.effort) args.push(`--effort=${opts.effort}`);
  if (opts.fast) args.push('--settings', '{"fastMode":true}');
  const images = opts.images ?? (opts.image ? [opts.image] : []);
  if (opts.resume && !images.length) args.push(`--resume=${opts.resume}`);
  if (images.length) args.push('--input-format', 'stream-json');
  if (images.length || opts.ephemeral) args.push('--no-session-persistence');
  const input = images.length ? { ...opts, prompt: JSON.stringify({
    type: 'user', parent_tool_use_id: null,
    message: { role: 'user', content: [
      ...images.map(data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
      { type: 'text', text: opts.prompt },
    ] },
  }) + '\n' } : opts;
  // No prompt argument: claude -p reads it from stdin (see stream.ts).
  return stream('claude', args, input, parse);
}
