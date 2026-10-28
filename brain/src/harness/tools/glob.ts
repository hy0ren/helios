import { filesystem } from './filesystem.ts';
import { resolve } from '../scope.ts';
import { tool } from './types.ts';
export const globTool = tool('glob', 'read', { properties: { pattern: { type: 'string' } }, required: ['pattern'] }, async (input, ctx) => {
 if (input.pattern.startsWith('/') || input.pattern.split('/').includes('..')) throw new Error('Outside the working folder');
 await resolve('.', ctx);
}, (input, ctx) => filesystem('glob', input, ctx));
