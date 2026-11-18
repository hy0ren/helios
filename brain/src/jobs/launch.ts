import { failure, type Event } from '../cli/stream.ts';
import type { AgentDef, AgentTool } from '../agents.ts';

export interface McpCommand { command: string; args: string[] }
export interface LaunchSpec { cmd: string; args: string[]; env: NodeJS.ProcessEnv; cwd: string; input: string; files: Record<string, string> }
export type Parsed = { steps: [string, string[]][]; end?: { ok: true } | { ok: false; message: string; cap?: { resetsAt?: string } }; text?: string };

// Agents on Claude or Codex run as helios-agent; agents on local models as helios-agent-local, whose workspaces (holding
// local-only data) and job tokens the cloud agents' user can't read. The token and URL travel in the environment
// (sudo --preserve-env), never in argv.
export const agentUser = (agent: AgentDef) => (agent.tool === 'local-coder' || agent.tool === 'local-general' ? 'helios-agent-local' : 'helios-agent');
export const AGENT_USERS = ['helios-agent', 'helios-agent-local'];
const WAIT_MS = 12 * 3_600_000; // a tool call may wait as long as an approval does

export function launchSpec(agent: AgentDef, target: AgentTool, task: string,
  o: { jobDir: string; token: string; url: string; mcp: McpCommand; localUrl?: string | null; user?: string }): LaunchSpec {
  const input = `${agent.brief}\n\nTask: ${task}\n`;
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, LANG: process.env.LANG ?? 'en_US.UTF-8', HELIOS_JOB_TOKEN: o.token, HELIOS_URL: o.url };
  const keep = ['HELIOS_JOB_TOKEN', 'HELIOS_URL'];
  // A team run picks the user for the whole team (CLI Task 12); otherwise the agent's model decides.
  const SUDO = ['-n', '-u', o.user ?? agentUser(agent), '-H'];
  const cwd = agent.realm.workspace;
  // Only on the agent's own tool: a capped Claude agent falling back to the local coder can't take a Claude model name.
  const model = target === agent.tool ? agent.model : undefined, effort = target === agent.tool ? agent.effort : undefined;
  if (target === 'claude') {
    const files = {
      'mcp.json': JSON.stringify({ mcpServers: { helios: { command: o.mcp.command, args: o.mcp.args } } }),
      // The bash sandbox writes only inside the working directory, the agent's workspace.
      'settings.json': JSON.stringify({ sandbox: { enabled: true, autoAllowBashIfSandboxed: true } }),
    };
    // --setting-sources '': user and project settings (a .claude/settings.json the agent wrote) never apply; only --settings does.
    return { cmd: 'sudo', cwd, env: { ...env, MCP_TOOL_TIMEOUT: String(WAIT_MS) }, input, files, args: [...SUDO, `--preserve-env=${[...keep, 'MCP_TOOL_TIMEOUT']}`, 'claude', '-p', '--output-format', 'stream-json', '--verbose',
      '--setting-sources', '', '--strict-mcp-config', '--mcp-config', `${o.jobDir}/mcp.json`, '--permission-prompt-tool', 'mcp__helios__approve', '--settings', `${o.jobDir}/settings.json`,
      ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])] };
  }
  if (target === 'hermes') {
    // Its config (model, the helios MCP server, no skills hub) is ops/hermes.sh's, in helios-agent's ~/.hermes. The prompt
    // is a job file, so argv (visible in ps) holds only a pointer to it.
    return { cmd: 'sudo', cwd, env, input: '', files: { 'task.md': input }, args: [...SUDO, `--preserve-env=${keep}`, 'hermes', 'chat', '-q',
      `Your brief and task are in ${o.jobDir}/task.md. Read it and do the task. Use only the helios tools for the vault and to ask Daniel.`] };
  }
  if (target === 'cursor') {
    // Its Helios MCP server is ops/cursor-agent.sh's, in helios-agent's ~/.cursor. --force only auto-runs inside the OS sandbox.
    return { cmd: 'sudo', cwd, env, input: '', files: { 'task.md': input }, args: [...SUDO, `--preserve-env=${keep}`, 'cursor-agent', '-p', '--output-format', 'stream-json',
      '--workspace', cwd, '--sandbox', 'enabled', '--force', '--approve-mcps', ...(model ? ['--model', model] : []), `Your brief and task are in ${o.jobDir}/task.md. Read it and do the task. Use only the helios tools for the vault and to ask Daniel.`] };
  }
  if (target === 'codex') {
    return { cmd: 'sudo', cwd, env, input, files: {}, args: [...SUDO, `--preserve-env=${keep}`, 'codex', 'exec', '--json', '--sandbox', 'workspace-write',
      '--skip-git-repo-check', '-C', cwd, ...(model ? ['-m', model] : []), ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : []), '-c', `mcp_servers.helios.command=${JSON.stringify(o.mcp.command)}`,
      '-c', `mcp_servers.helios.args=${JSON.stringify(o.mcp.args)}`, '-c', `mcp_servers.helios.env_vars=${JSON.stringify(keep)}`,
      '-c', `mcp_servers.helios.tool_timeout_sec=${WAIT_MS / 1000}`, '-'] };
  }
  const own = target === 'opencode';   // its own model on helios-agent's sign-in; Claude and OpenAI stay behind their own CLIs
  // Inline, with the workspace's own opencode.json switched off: a project config outranks OPENCODE_CONFIG, and the agent can write its workspace.
  const config = JSON.stringify({
    ...(own ? { disabled_providers: ['anthropic', 'openai'] } : { provider: { helios: { npm: '@ai-sdk/openai-compatible', options: { baseURL: `${o.localUrl ?? 'http://127.0.0.1:0'}/v1` }, models: { [target]: {} } } } }),
    mcp: { helios: { type: 'local', command: [o.mcp.command, ...o.mcp.args], environment: { HELIOS_JOB_TOKEN: '{env:HELIOS_JOB_TOKEN}', HELIOS_URL: '{env:HELIOS_URL}' } } },
    // OpenCode has no OS sandbox here: local agents hold local-only data, so no shell, no web, nothing outside the workspace.
    // Everything outward goes through the Helios MCP tools, which ask Daniel.
    permission: { edit: 'allow', bash: 'deny', webfetch: 'deny', external_directory: 'deny' },
  });
  return { cmd: 'sudo', cwd, input, files: {}, env: { ...env, OPENCODE_CONFIG_CONTENT: config, OPENCODE_DISABLE_PROJECT_CONFIG: '1' },
    args: [...SUDO, `--preserve-env=${[...keep, 'OPENCODE_CONFIG_CONTENT', 'OPENCODE_DISABLE_PROJECT_CONFIG']}`, 'opencode', 'run', '--format', 'json', ...(own ? [...(model ? ['--model', model] : []), ...(effort ? ['--variant', effort] : [])] : ['--model', `helios/${target}`])] };
}

const short = (s: string) => (s.length > 120 ? s.slice(0, 117) + '…' : s);
function step(name: string, input: any): [string, string[]] {
  const path = typeof input?.file_path === 'string' ? input.file_path : typeof input?.filePath === 'string' ? input.filePath : typeof input?.path === 'string' ? input.path : undefined;
  const arg = path ?? [input?.command, input?.pattern, input?.url, input?.query].find(v => typeof v === 'string') ?? '';
  return [short(`${name} ${arg}`.trim()), path && /^(Edit|Write|MultiEdit|NotebookEdit|edit|write|patch)$/.test(name) ? [path] : []];
}

// One line of a tool's JSON stream → the steps it shows and, at the end, how the run finished.
export function parseEvent(target: AgentTool, e: Event): Parsed {
  if (target === 'claude') {
    if (e.type === 'assistant' && Array.isArray(e.message?.content))
      return { steps: e.message.content.filter((b: any) => b.type === 'tool_use').map((b: any) => step(b.name, b.input)) };
    if (e.type === 'result') {
      if (e.is_error || e.subtype !== 'success') {
        const f = failure(typeof e.result === 'string' ? e.result : 'Claude stopped with an error', e.resets_at);
        return { steps: [], end: { ok: false, message: (f as any).message, ...((f as any).cap ? { cap: (f as any).cap } : {}) } };
      }
      return { steps: [], end: { ok: true }, ...(typeof e.result === 'string' ? { text: e.result } : {}) };
    }
    return { steps: [] };
  }
  if (target === 'codex') {
    const item = e.item;
    if (e.type === 'item.completed' && item) {
      if (item.type === 'command_execution') return { steps: [[short(`Ran ${item.command ?? ''}`), []]] };
      if (item.type === 'file_change') { const paths = (item.changes ?? []).map((c: any) => c.path).filter((p: unknown) => typeof p === 'string'); return { steps: [[short(`Edited ${paths.join(', ')}`), paths]] }; }
      if (item.type === 'mcp_tool_call') return { steps: [[`${item.server}.${item.tool}`, []]] };
      if (item.type === 'web_search') return { steps: [[short(`Searched ${item.query ?? 'the web'}`), []]] };
      if (item.type === 'agent_message' && typeof item.text === 'string') return { steps: [], text: item.text };
    }
    if (e.type === 'turn.completed') return { steps: [], end: { ok: true } };
    if (e.type === 'turn.failed' || e.type === 'error') {
      const f = failure(e.error?.message ?? e.message ?? 'Codex stopped with an error', e.error?.resets_at) as any;
      return { steps: [], end: { ok: false, message: f.message, ...(f.cap ? { cap: f.cap } : {}) } };
    }
    return { steps: [] };
  }
  if (target === 'hermes') return { steps: [] }; // plain text out; the run ends with its exit code
  if (target === 'cursor') {
    if (e.type === 'tool_call' && e.subtype === 'started') { const [kind, call] = Object.entries(e.tool_call ?? {})[0] ?? ['tool', {}]; return { steps: [step(String(kind).replace(/ToolCall$/, ''), (call as any)?.args)] }; }
    if (e.type === 'result') {
      if (e.is_error || e.subtype !== 'success') return { steps: [], end: { ok: false, message: typeof e.result === 'string' ? e.result : 'Cursor stopped with an error' } };
      return { steps: [], end: { ok: true }, ...(typeof e.result === 'string' ? { text: e.result } : {}) };
    }
    return { steps: [] };
  }
  if (e.type === 'tool_use' && e.part) return { steps: [step(String(e.part.tool ?? 'tool'), e.part.state?.input)] };
  if (e.type === 'text' && typeof e.part?.text === 'string') return { steps: [], text: e.part.text };
  if (e.type === 'error') return { steps: [], end: { ok: false, message: String(e.error?.data?.message ?? e.error?.message ?? 'OpenCode stopped with an error') } };
  return { steps: [] };
}
