import { open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Level } from '../capabilities.ts';
import { stream, failure, count, type Delta, type Event, type RunOptions } from './stream.ts';
export type { Delta } from './stream.ts';

export async function* runCodex(opts: RunOptions & { model?: string; effort?: Level; ultra?: boolean; fast?: boolean; image?: string; images?: string[] }): AsyncIterable<Delta> {
  let sessionId: string | undefined, startupDiagnostic = false, textStarted = false;
  function parse(event: Event): Delta[] {
    if (event.type === 'thread.started' && typeof event.thread_id === 'string') sessionId = event.thread_id;
    if (['item.started', 'item.updated', 'item.completed'].includes(event.type)) {
      const item = event.item;
      if (!item || typeof item.type !== 'string') throw new Error('Invalid Codex item');
      if (!startupDiagnostic && !textStarted && event.type === 'item.completed' && item.type === 'error' &&
        item.message === 'Code Mode is unavailable because code-mode host is disabled. Code mode will fail closed; enable `features.code_mode_host` and install `codex-code-mode-host`.') {
        startupDiagnostic = true;
        return [];
      }
      if (!['agent_message', 'reasoning', 'todo_list'].includes(item.type)) throw new Error('Codex tool use is unsupported');
      if (event.type === 'item.completed' && item.type === 'reasoning' && typeof item.text === 'string' && item.text) return [{ kind: 'thinking', text: item.text + '\n\n' }];
      if (event.type === 'item.completed' && item.type === 'agent_message' && typeof item.text === 'string') {
        // Each agent_message is a whole message; keep them apart so a later one starts on its own line.
        const text = (textStarted ? '\n\n' : '') + item.text;
        textStarted = true;
        return [{ kind: 'text', text }];
      }
    }
    if (event.type === 'turn.completed') {
      const input = count(event.usage?.input_tokens);   // cached tokens are already in it
      return [{ kind: 'done', ...(sessionId ? { sessionId } : {}), ...(input ? { usage: { input } } : {}) }];
    }
    if (event.type === 'turn.failed' || event.type === 'error') return [failure(typeof event.error?.message === 'string' ? event.error.message : typeof event.message === 'string' ? event.message : 'Codex request failed', event.error?.resets_at)];
    return [];
  }
  const settings = ['features.shell_tool=false', 'features.unified_exec=false', 'features.shell_snapshot=false',
    'features.apps=false', 'features.plugins=false', 'features.view_image=false', 'features.browser_use=false',
    'features.computer_use=false', 'features.image_generation=false', 'features.in_app_browser=false',
    'features.skill_search=false', 'features.workspace_dependencies=false', 'features.sleep_tool=false',
    'features.tool_suggest=false', 'features.code_mode_host=false', 'features.hooks=false', 'features.remote_plugin=false', 'features.memories=false',
    'features.multi_agent=false', 'features.goals=false', 'features.code_mode.enabled=false', 'agents.enabled=false',
    'apps._default.enabled=false', 'analytics.enabled=false', 'web_search="disabled"', 'project_doc_max_bytes=0', 'history.persistence="none"'];
  const images = opts.images ?? (opts.image ? [opts.image] : []);
  const imagePaths = images.map(() => join(opts.cwd, `image-${randomUUID()}.jpg`));
  const args = ['--no-daemon', '-a', 'never', 'exec', '--json', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules',
    '--ephemeral', '--sandbox', 'read-only', '--strict-config', '-C', opts.cwd, ...(opts.model ? ['-m', opts.model] : []),
    ...[...settings, ...(opts.ultra ? ['model_reasoning_effort="ultra"'] : opts.effort ? [`model_reasoning_effort="${opts.effort}"`] : []), ...(opts.fast ? ['service_tier="priority"'] : [])].flatMap(s => ['-c', s]), ...(imagePaths.length ? [...imagePaths.flatMap(path => ['--image', path]), '--'] : []), '-']; // '-': read the prompt from stdin
  const written: string[] = [];
  try {
    for (let i = 0; i < imagePaths.length; i++) {
      const file = await open(imagePaths[i], 'wx', 0o600);
      written.push(imagePaths[i]);
      try { await file.writeFile(Buffer.from(images[i], 'base64')); }
      finally { await file.close(); }
    }
    yield* stream('codex', args, opts, parse);
  } finally { await Promise.all(written.map(path => rm(path, { force: true }))); }
}
