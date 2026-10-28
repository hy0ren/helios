import { filesystem } from './filesystem.ts';
import { resolve } from '../scope.ts';
import { tool, pathSchema } from './types.ts';
export const readTool = tool('read_file', 'read', {
 properties: { ...pathSchema, offset: { type: 'number', minimum: 1 }, limit: { type: 'number', minimum: 1, maximum: 2000 } }, required: ['path'],
}, async (input, ctx) => { await resolve(input.path, ctx); }, (input, ctx) => filesystem('read_file', input, ctx));
