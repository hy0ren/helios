import { randomUUID } from 'node:crypto';
import type { Tool, ToolContext } from './tools/index.ts';
import type { HarnessContext } from './session.ts';
import type { createPermissions } from './permissions.ts';

export interface ToolOutcome { ok: boolean; output: string; exitCode?: number }
const MAX_OUTPUT = 30_000;

// The one gate every backend's tool use passes through. Risk, scope, mode and
// ids come from Helios, never from model output.
export function createDispatcher(o: { tools: Tool[]; permissions: Pick<ReturnType<typeof createPermissions>, 'check'>; protectedPaths?: string[] }) {
  return async function run(name: string, input: unknown, ctx: HarnessContext, options?: {projectCheck: true}): Promise<ToolOutcome> {
    if (options?.projectCheck && name !== 'bash') throw Error('A project check can only use bash');
    // Looked up on each call: MCP tools join the list once their servers start.
    const tool = o.tools.find(t => t.name === name);
    if (!tool) return { ok: false, output: `Unknown tool: ${String(name).slice(0, 80)}` };
    const config = ctx.session;
    const toolCtx: ToolContext = { cwd: config.cwd, dirs: [...config.dirs], protectedPaths: [...(o.protectedPaths ?? [])], signal: ctx.signal,
      ...(options?.projectCheck ? {readOnlyCheckout:true} : {}),
      onSensitivity: level => ctx.updateSensitivity(level), harness: ctx };
    const permissionConfig = { cwd: config.cwd, dirs: config.dirs, mode: config.mode, protectedPaths: o.protectedPaths };
    const id = `call-${randomUUID()}`;
    // A refused call still shows in the transcript, as a failed call with its reason.
    const refuse = async (output: string) => {
      await ctx.emit({ t: 'tool_call', id, name, input, risk: tool.risk });
      await ctx.emit({ t: 'tool_result', id, ok: false, summary: output.slice(0, 200) });
      return { ok: false, output };
    };
    let decision: 'allow' | 'ask' | 'deny';
    try { decision = await o.permissions.check(tool, input, permissionConfig); }
    catch (e) { return refuse((e as Error).message); }
    if (decision === 'ask' && tool.outward) decision = 'allow';   // its own approval, in Helios, is the ask
    if (decision === 'ask' || decision === 'allow' && options?.projectCheck) {
      const answer = await ctx.waitPermission({ id, name, input, reason: options?.projectCheck ? 'Run this check once in the read-only checkout' : `${tool.risk === 'exec' ? 'Run' : 'Change'}: ${name}`,
        ...(options?.projectCheck ? {once:true} : {}) });
      // A late answer cannot outlive a deny rule or path change made while waiting.
      decision = answer === 'deny' ? 'deny' : await o.permissions.check(tool, input, permissionConfig).then(d => d === 'deny' ? 'deny' : 'allow', () => 'deny' as const);
    }
    if (decision === 'deny') { ctx.denied(name); return refuse(`Permission denied: ${name}`); }
    ctx.signal.throwIfAborted();
    await ctx.emit({ t: 'tool_call', id, name, input, risk: tool.risk });
    const result = await tool.run(input, toolCtx);
    if (result.sensitivity) await ctx.updateSensitivity(result.sensitivity);
    const output = result.output.length > MAX_OUTPUT ? result.output.slice(0, MAX_OUTPUT) + '\n[output truncated]' : result.output;
    await ctx.emit({ t: 'tool_result', id, ok: result.ok, summary: output.split('\n')[0].slice(0, 200),
      ...(result.diff ? { diff: result.diff } : {}), ...(result.changes?.length ? {changes:result.changes} : {}),
      ...(result.session ? { session: result.session } : {}) });
    return { ok: result.ok, output, ...(options?.projectCheck && result.exitCode !== undefined ? {exitCode:result.exitCode} : {}) };
  };
}
