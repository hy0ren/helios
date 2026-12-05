import type { ToolAdapter, Master } from '../master.ts';
import { claudeAdapter } from './claude.ts';
import { codexAdapter } from './codex.ts';
import { cursorAdapter } from './cursor.ts';
import { antigravityAdapter } from './antigravity.ts';
import { opencodeAdapter } from './opencode.ts';

// The five coding tools, in the order the Plugins section shows them.
export const createAdapters = (o: { home: string; master: Pick<Master, 'skillDir'> }): ToolAdapter[] =>
  [claudeAdapter, codexAdapter, cursorAdapter, antigravityAdapter, opencodeAdapter].map(make => make(o.home, o.master));
