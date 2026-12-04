import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { Tool } from './tools/types.ts';
import type { HarnessContext } from './session.ts';
import type { Approvals } from '../approvals.ts';
import type { createPolicy } from '../policy.ts';
import type { McpServer } from '../hub/master.ts';
import { secretForm } from '../hub/sync.ts';

// The tool hub's MCP servers (Helios/Tools/mcp.json) as harness tools, named mcp__<server>__<tool>. Each is `exec` (asked
// first) unless the hub entry marks it read-only; a server's own hints are never trusted for that. A hub entry can mark a
// tool outward (send, publish, install): it then runs only after Daniel approves it in the app or on the phone, never on
// a terminal y/n, and through the policy like any agent action. Purchases and money moves can't be marked.
export interface HubServer extends McpServer { readOnly?: boolean | string[]; actions?: Record<string, string> }
const OUTWARD = ['send', 'publish', 'install'] as const;
type Outward = typeof OUTWARD[number];
const clean = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40);

export function createMcpTools(o: {
  servers: () => Promise<Record<string, HubServer>>; secretExec: string;
  approvals: Pick<Approvals, 'ask'>; policy: Pick<ReturnType<typeof createPolicy>, 'execute'>;
}) {
  const clients = new Map<string, Client>();
  const close = async () => { await Promise.all([...clients.values()].map(c => c.close().catch(() => {}))); clients.clear(); };

  async function connect(s: HubServer): Promise<Client> {
    if (!s.command) throw new Error('only command (stdio) servers run in the CLI');
    const f = secretForm(s, o.secretExec), client = new Client({ name: 'helios', version: '1.0.0' });
    await client.connect(new StdioClientTransport({ command: f.command!, args: f.args ?? [], env: { ...getDefaultEnvironment(), ...(f.env ?? {}) }, stderr: 'ignore' }));
    return client;
  }

  function wrap(server: string, s: HubServer, t: { name: string; description?: string; inputSchema?: object }, client: Client): Tool {
    const name = `mcp__${clean(server)}__${clean(t.name)}`, action = s.actions?.[t.name];
    const outward = (OUTWARD as readonly string[]).includes(action ?? '') ? action as Outward : undefined;
    const readOnly = !outward && (s.readOnly === true || (Array.isArray(s.readOnly) && s.readOnly.includes(t.name)));
    const preflight = async (input: unknown) => { if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid tool input'); };
    const call = async (input: unknown) => {
      const r = await client.callTool({ name: t.name, arguments: input as Record<string, unknown> });
      const text = (Array.isArray(r.content) ? r.content : []).filter((c: any) => c?.type === 'text').map((c: any) => String(c.text)).join('\n');
      return { ok: !r.isError, output: text.slice(0, 100_000) || '(no output)' };
    };
    return { name, description: String(t.description ?? t.name).slice(0, 500), risk: readOnly ? 'read' : 'exec', schema: (t.inputSchema ?? { type: 'object' }) as Record<string, unknown>,
      ...(outward ? { outward } : {}), preflight,
      async run(input, ctx) {
        try {
          await preflight(input);
          if (!outward) return await call(input);
          const h = ctx.harness as HarnessContext | undefined;
          if (!h) throw new Error('Outward actions run only in a Helios session');
          const detail = `${name} ${JSON.stringify(input).slice(0, 500)}`;
          const { id, result } = await o.approvals.ask({ agent: 'helios', action: outward, detail, projectSessionId: h.session.id, why: `Your Helios session in ${h.session.cwd} wants to ${outward} with ${server}` });
          await h.emit({ t: 'approval', id, action: outward, detail });
          const answer = await Promise.race([result, new Promise<'interrupted'>(ok => ctx.signal.addEventListener('abort', () => ok('interrupted'), { once: true }))]);
          if (typeof answer !== 'object') return { ok: false, output: `Not approved in Helios: ${outward}` };
          const done = await o.policy.execute('helios', outward, { approval: answer.approval, detail }, () => call(input));
          return done.ok ? done.value : { ok: false, output: done.reason };
        } catch (e) { return { ok: false, output: (e as Error).message }; }
      } };
  }

  return {
    close,
    // (Re)connects every hub server and replaces the mcp__ tools in `into` (the harness's shared tool list).
    // Returns one line per server that couldn't start.
    async refresh(into: Tool[]): Promise<string[]> {
      await close();
      for (let i = into.length - 1; i >= 0; i--) if (into[i].name.startsWith('mcp__')) into.splice(i, 1);
      const problems: string[] = [];
      for (const [server, s] of Object.entries(await o.servers())) {
        try {
          const client = await connect(s); clients.set(server, client);
          for (const t of (await client.listTools()).tools) into.push(wrap(server, s, t, client));
        } catch (e) { problems.push(`${server}: ${(e as Error).message}`); }
      }
      return problems;
    },
  };
}
