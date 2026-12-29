import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { request } from 'node:http';

// fetch gives up after five minutes without an answer, and an approval or a crew can take hours. node:http doesn't.
const post = (url: string, token: string, body: string) => new Promise<{ status: number; text: string }>((ok, no) => {
  const q = request(url, { method: 'POST', headers: { authorization: `Job ${token}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, r => {
    let text = '';
    r.setEncoding('utf8').on('data', chunk => { text += chunk; }).on('end', () => ok({ status: r.statusCode ?? 0, text })).on('error', no);
  });
  q.on('error', no).end(body);
});

// The only door from an agent to Daniel's data and the outside world. It holds no data and no policy:
// every call goes to the brain with this job's token, and the brain decides.
export function createHeliosMcp(env: { HELIOS_JOB_TOKEN?: string; HELIOS_URL?: string }) {
  const token = env.HELIOS_JOB_TOKEN, url = env.HELIOS_URL;
  if (!token || !url) throw new Error('HELIOS_JOB_TOKEN and HELIOS_URL are required');
  const server = new McpServer({ name: 'helios', version: '1.0.0' });
  const call = async (tool: string, args: unknown) => {
    const r = await post(`${url}/api/agent/${tool}`, token, JSON.stringify(args ?? {})), ok = r.status >= 200 && r.status < 300;
    let body: any;
    try { body = JSON.parse(r.text); } catch { body = { error: `Helios answered ${r.status}` }; }
    return { content: [{ type: 'text' as const, text: JSON.stringify(ok ? body : { status: 'error', reason: body.error ?? `Helios answered ${r.status}` }) }], isError: !ok };
  };
  const tool = (name: string, description: string, inputSchema: Record<string, z.ZodType>) =>
    server.registerTool(name, { description, inputSchema }, async (args: unknown) => call(name, args));

  // A window token (a Hermes turn in a project window, agent-api.ts) opens only the window tools; a job token never does.
  if (token.startsWith('win-')) {
    const harnesses = ['Auto', 'Claude', 'Codex', 'Local general', 'Local coder', 'Free', 'Cursor', 'OpenCode', 'Hermes', 'Antigravity'] as const;
    tool('list_sessions', 'You are a dispatcher: you plan and direct, and other project windows do the work. List the project windows: id, title, folder, model and whether each is busy.', {});
    tool('open_session', 'Open a new project window on a harness, in a folder Helios already knows (a granted folder or a project folder), and give it a task it can do on its own. Returns { session, title } at once, so up to four can work in parallel. Then follow them with wait_session or read_session.', { harness: z.enum(harnesses), folder: z.string(), task: z.string() });
    tool('wait_session', 'Wait for a window you opened to finish its current turn. Returns its answer and the files it touched.', { session: z.string() });
    tool('read_session', 'Look at a window you opened without waiting: its state (working, waiting on Daniel, idle), its last answer and its last ten steps.', { session: z.string() });
    tool('stop_session', 'Stop the current turn of a window you opened.', { session: z.string() });
    tool('ask_session', 'Send any project window a message and wait for its answer.', { session: z.string(), message: z.string() });
    return server;
  }
  tool('approve', 'Permission prompt for Claude Code: decides whether a tool call may run.', { tool_name: z.string(), input: z.record(z.string(), z.unknown()) });
  tool('vault_read', 'Read a note from Daniel\'s vault (path relative to the Helios folder). Outside your realm this asks Daniel first.', { path: z.string() });
  tool('vault_search', 'Search the notes in your folders of the vault. Returns up to 8 paths, titles and snippets; read one with vault_read.', { q: z.string() });
  tool('vault_write', 'Write a note in your realm of the vault.', { path: z.string(), body: z.string() });
  tool('propose_event', 'Propose a calendar event. Daniel approves it before it reaches his calendar.', {
    ev: z.object({ date: z.string(), s: z.number().nullable(), e: z.number().nullable(), allDay: z.boolean(), title: z.string(), cal: z.string(), loc: z.string(), notes: z.string(), repeat: z.string() }),
    why: z.string(),
  });
  tool('draft_email', 'Draft an email for Daniel to review. Nothing is sent.', { to: z.string(), subject: z.string(), body: z.string() });
  tool('send_email', 'Ask to send a drafted email. Always needs Daniel.', { draftId: z.string() });
  tool('notify', 'Tell Daniel something in Notifications.', { title: z.string(), detail: z.string().optional() });
  tool('ask_daniel', 'Ask Daniel a question and wait for his answer.', { question: z.string() });
  tool('comms_post', 'Post a message in Helios Comms (a channel id like general, or dm-<agent>). Mention @name to bring another agent in. thread is the id of the message to reply under.', { channel: z.string(), text: z.string(), thread: z.string().optional() });
  tool('comms_read', 'Read the last messages of a Helios Comms channel.', { channel: z.string() });
  tool('comms_spawn', 'In a Comms conversation: start a subagent for one piece of the work, with a role and a task. Waits for it and returns its answer; up to four per job.', { role: z.string(), task: z.string() });
  tool('comms_crew', 'In a Comms conversation, hand work one level down: Hermes to the orchestrator, the orchestrator to the lead (one task each), the lead to its agents, an agent to its subagents. Tasks in one call run at the same time. Waits for all of them and returns their answers.', { tasks: z.array(z.object({ role: z.string(), task: z.string(), tool: z.enum(['claude', 'codex']).optional() })) });
  tool('delegate', 'In a team run: hand a part of the work to a team member by its role. Waits for the member and returns its answer.', { role: z.string(), prompt: z.string() });
  return server;
}
