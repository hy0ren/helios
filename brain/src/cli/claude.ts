import { stream, failure, type Delta, type Event, type RunOptions } from './stream.ts';
export type { Delta } from './stream.ts';
// model: an alias (opus, sonnet, haiku) or a full name, validated by the model manager; effort is passed through as is.
interface ClaudeOptions extends RunOptions { model?: string; effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'; resume?: string }

export function runClaude(opts: ClaudeOptions): AsyncIterable<Delta> {
  let partial = false, sessionId: string | undefined;
  function parse(event: Event): Delta[] {
    if (typeof event.session_id === 'string') sessionId = event.session_id;
    if (event.type === 'system' && event.subtype === 'init' &&
      ((event.tools?.length ?? 0) || (event.mcp_servers?.length ?? 0))) throw new Error('Claude exposed unsupported tools');
    if (event.type === 'stream_event') {
      const e = event.event;
      if (e?.type === 'content_block_start' && e.content_block?.type === 'tool_use') throw new Error('Claude tool use is unsupported');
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
      if (event.is_error || event.subtype !== 'success') return [failure(typeof event.result === 'string' ? event.result : 'Claude request failed', event.resets_at)];
      if (event.permission_denials?.length) return [failure('Claude attempted unsupported tool use')];
      return [{ kind: 'done', ...(sessionId ? { sessionId } : {}) }];
    }
    if (event.type === 'error') return [failure(typeof event.error?.message === 'string' ? event.error.message : 'Claude request failed', event.error?.resets_at)];
    return [];
  }
  const args = ['-p', '--safe-mode', '--restricted', '--tools', '', '--disallowedTools', '*',
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--setting-sources', '', '--disable-slash-commands',
    '--no-chrome', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
  if (opts.model) args.push(`--model=${opts.model}`);
  if (opts.effort) args.push(`--effort=${opts.effort}`);
  if (opts.resume) args.push(`--resume=${opts.resume}`);
  // No prompt argument: claude -p reads it from stdin (see stream.ts).
  return stream('claude', args, opts, parse);
}
