import type { ScopeContext } from '../scope.ts';
export type Sensitivity = 'cloud' | 'summary' | 'local';
export interface ToolContext extends ScopeContext {
 signal: AbortSignal;
 onSensitivity?: (level: Sensitivity) => void | Promise<void>;
 // Trusted test seam; never accepted from model tool input.
 beforeIO?: () => void | Promise<void>;
 // The running turn (set by the dispatcher, never by a model): the task tool starts subagents from it.
 harness?: unknown;
 readOnlyCheckout?: true;
}
export type ToolFileChange = {path:string;diff?:string;status?:'A'|'D';observed?:true|'provider'|'provider-worktree'};
export interface ToolResult { ok: boolean; output: string; exitCode?: number; diff?: string; changes?: ToolFileChange[]; touched?: string[]; sensitivity?: Sensitivity; sources?: unknown[]; session?: string }
export interface Tool {
 name: string; description: string; schema: Record<string, unknown>; risk: 'read' | 'write' | 'exec';
 // An outward MCP tool (send, publish, install): it asks Daniel in Helios itself, so the dispatcher doesn't ask in the terminal.
 outward?: 'send' | 'publish' | 'install';
 preflight: (input: unknown, ctx: ToolContext) => Promise<void>;
 run: (input: unknown, ctx: ToolContext) => Promise<ToolResult>;
}
export function tool(name: string, risk: Tool['risk'], schema: Record<string, unknown>, validate: (input: any, ctx: ToolContext) => Promise<void>, execute: (input: any, ctx: ToolContext) => Promise<ToolResult>): Tool {
 const preflight = async (input: unknown, ctx: ToolContext) => {
  if (ctx.signal.aborted) throw new Error('Aborted');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid tool input');
  const props = (schema.properties ?? {}) as Record<string, any>;
  for (const key of Object.keys(input)) if (!(key in props)) throw new Error('Invalid tool input: ' + key);
  for (const key of schema.required as string[] ?? []) if (!(key in input)) throw new Error('Missing ' + key);
  for (const [key, value] of Object.entries(input)) {
   const property = props[key];
   if (typeof value !== property.type
    || property.minimum !== undefined && (value as number) < property.minimum
    || property.maximum !== undefined && (value as number) > property.maximum
    || property.type === 'number' && !Number.isInteger(value)) throw new Error('Invalid ' + key);
  }
  await validate(input, ctx);
 };
 return {
  name, description: name.replaceAll('_', ' '), risk,
  schema: { type: 'object', additionalProperties: false, ...schema }, preflight,
  async run(input, ctx) {
   try { await preflight(input, ctx); return await execute(input, ctx); }
   catch (e) { return { ok: false, output: (e as Error).message }; }
  },
 };
}
export const pathSchema = { path: { type: 'string' } };
