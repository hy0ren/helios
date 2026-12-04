import { relative } from 'node:path';
import { realpath } from 'node:fs/promises';
import { inside, resolve, roots } from '../scope.ts';
import { readTool } from './read.ts';
import { writeTool } from './write.ts';
import { editTool } from './edit.ts';
import { globTool } from './glob.ts';
import { grepTool } from './grep.ts';
import { bashTool } from './bash.ts';
import { knowledgeTool } from './knowledge.ts';
import type { KnowledgeBroker } from './knowledge.ts';
import { vaultTool } from './vault.ts';
import { readLinkedProjectHistoryTool, readProjectHistoryTool } from './history.ts';
import type { VaultBroker, SearchIndex } from './vault.ts';
import type { ToolContext, Sensitivity } from './types.ts';
export type { Tool, ToolContext, ToolResult, Sensitivity } from './types.ts';
export interface ToolOptions { vault?: VaultBroker; index?: SearchIndex; knowledge?: KnowledgeBroker; protectedPaths?: string[] }
export function createTools(options: ToolOptions = {}) {
 const context = (ctx: ToolContext): ToolContext => ({
  ...ctx, protectedPaths: [...(ctx.protectedPaths ?? []), ...(options.protectedPaths ?? [])],
 });
 const projectTools = [readTool, writeTool, editTool, globTool, grepTool, bashTool, knowledgeTool(options.knowledge), vaultTool(options.vault, options.index)].map(tool => ({
  ...tool,
  preflight: (input: unknown, ctx: ToolContext) => tool.preflight(input, context(ctx)),
  async run(input: any, supplied: ToolContext) {
   const ctx = context(supplied);
   try {
    await tool.preflight(input, ctx);
    let sensitivity: Sensitivity = 'cloud';
    if (options.vault && !tool.name.endsWith('_search')) {
     const root = await realpath(options.vault.root);
     // Kernel confinement prevents scope escape, but a concurrent in-scope rename
     // can change a note's classification. Vault-overlapping filesystem authority
     // therefore becomes local before any worker or shell reads bytes.
     if ((await roots(ctx)).some(scope => inside(scope, root) || inside(root, scope))) sensitivity = 'local';
     if (input.path) {
      const path = await resolve(input.path, ctx, tool.risk === 'write');
      if (inside(root, path)) {
       await options.vault.resolve(relative(root, path));
       await options.vault.sensitivityFor(relative(root, path));
      }
     }
     await ctx.onSensitivity?.(sensitivity);
    }
    const result = await tool.run(input, ctx);
    return { ...result, sensitivity: result.sensitivity ?? sensitivity };
   } catch (e) { return { ok: false, output: (e as Error).message }; }
  },
 }));
 return [...projectTools,readProjectHistoryTool,readLinkedProjectHistoryTool];
}
