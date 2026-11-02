import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

// The only door from an agent to Daniel's data and the outside world. It holds no data and no policy:
// every call goes to the brain with this job's token, and the brain decides.
export function createHeliosMcp(env: { HELIOS_JOB_TOKEN?: string; HELIOS_URL?: string }) {
  const token = env.HELIOS_JOB_TOKEN, url = env.HELIOS_URL;
  if (!token || !url) throw new Error('HELIOS_JOB_TOKEN and HELIOS_URL are required');
  const server = new McpServer({ name: 'helios', version: '1.0.0' });
  const call = async (tool: string, args: unknown) => {
    const r = await fetch(`${url}/api/agent/${tool}`, { method: 'POST', headers: { authorization: `Job ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(args ?? {}) });
    const body = await r.json().catch(() => ({ error: `Helios answered ${r.status}` }));
    return { content: [{ type: 'text' as const, text: JSON.stringify(r.ok ? body : { status: 'error', reason: body.error ?? `Helios answered ${r.status}` }) }], isError: !r.ok };
  };
  const tool = (name: string, description: string, inputSchema: Record<string, z.ZodType>) =>
    server.registerTool(name, { description, inputSchema }, async (args: unknown) => call(name, args));

  tool('approve', 'Permission prompt for Claude Code: decides whether a tool call may run.', { tool_name: z.string(), input: z.record(z.string(), z.unknown()) });
  tool('vault_read', 'Read a note from Daniel\'s vault (path relative to the Helios folder). Outside your realm this asks Daniel first.', { path: z.string() });
  tool('vault_write', 'Write a note in your realm of the vault.', { path: z.string(), body: z.string() });
  tool('propose_event', 'Propose a calendar event. Daniel approves it before it reaches his calendar.', {
    ev: z.object({ date: z.string(), s: z.number().nullable(), e: z.number().nullable(), allDay: z.boolean(), title: z.string(), cal: z.string(), loc: z.string(), notes: z.string(), repeat: z.string() }),
    why: z.string(),
  });
  tool('draft_email', 'Draft an email for Daniel to review. Nothing is sent.', { to: z.string(), subject: z.string(), body: z.string() });
  tool('send_email', 'Ask to send a drafted email. Always needs Daniel.', { draftId: z.string() });
  tool('notify', 'Tell Daniel something in Notifications.', { title: z.string(), detail: z.string().optional() });
  tool('ask_daniel', 'Ask Daniel a question and wait for his answer.', { question: z.string() });
  tool('delegate', 'In a team run: hand a part of the work to a team member by its role. Waits for the member and returns its answer.', { role: z.string(), prompt: z.string() });
  return server;
}
