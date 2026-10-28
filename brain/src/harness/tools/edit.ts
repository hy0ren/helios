import { filesystem } from './filesystem.ts';
import { resolve } from '../scope.ts';
import { tool, pathSchema } from './types.ts';
export const editTool = tool('edit_file', 'write', {
 properties: { ...pathSchema, old: { type: 'string' }, new: { type: 'string' }, all: { type: 'boolean' } }, required: ['path', 'old', 'new'],
}, async (input, ctx) => {
 await resolve(input.path, ctx, true);
 if (!input.old) throw new Error('old must not be empty');
 if (input.old.length + input.new.length > 2_000_000) throw new Error('Edit exceeds 2000000-character budget');
}, (input, ctx) => filesystem('edit_file', input, ctx));
