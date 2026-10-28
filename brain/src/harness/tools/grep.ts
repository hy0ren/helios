import { filesystem } from './filesystem.ts';
import { resolve } from '../scope.ts';
import { tool } from './types.ts';
export const grepTool = tool('grep', 'read', {
 properties: { pattern: { type: 'string' }, path: { type: 'string' }, glob: { type: 'string' } }, required: ['pattern'],
}, async (input, ctx) => {
 await resolve(input.path ?? '.', ctx); new RegExp(input.pattern);
 if (input.glob && (input.glob.startsWith('/') || input.glob.split('/').includes('..'))) throw new Error('Outside the working folder');
}, (input, ctx) => filesystem('grep', input, ctx));
