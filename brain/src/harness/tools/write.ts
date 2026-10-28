import { filesystem } from './filesystem.ts';
import { resolve } from '../scope.ts';
import { tool, pathSchema } from './types.ts';
export const writeTool = tool('write_file', 'write', {
 properties: { ...pathSchema, content: { type: 'string' } }, required: ['path', 'content'],
}, async (input, ctx) => {
 await resolve(input.path, ctx, true);
 if (input.content.length > 2_000_000) throw new Error('Write content exceeds 2000000-character budget');
}, (input, ctx) => filesystem('write_file', input, ctx));
