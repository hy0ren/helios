import type { HistoryMessage } from '../session-model.ts';
import { PROJECT_HISTORY_TOOL } from '../tools/history.ts';

export const HISTORY_NOTICE = 'Earlier project history was shortened to fit. The complete conversation is still available in Helios.';
export const historyNotice = (canLookUp: boolean) => canLookUp
  ? HISTORY_NOTICE + ` Use ${PROJECT_HISTORY_TOOL} to find an earlier message in this chat.`
  : HISTORY_NOTICE;
export const HISTORY_BYTES = { cloud: 64_000, local: 24_000, external: 20_000 };
const TOOL_RESULT_BYTES = 1024;
const SUFFIX = ' … [shortened]';

type Line = Pick<HistoryMessage, 'role' | 'text' | 'name' | 'summary'>;

export function historyLine(line: Line) {
  if (line.role === 'tool') return `Earlier tool result${line.name ? ' ('+line.name+')' : ''}: ${line.text}`;
  return `${line.role === 'user' ? 'Daniel' : 'Helios'}: ${line.text}`;
}

function shorten(text: string, limit: number) {
  const bytes = Buffer.from(text);
  if (bytes.length <= limit) return text;
  let end = limit - Buffer.byteLength(SUFFIX);
  if (end <= 0) return '';
  while ((bytes[end] & 0xc0) === 0x80) end--;
  return bytes.toString('utf8',0,end) + SUFFIX;
}

export function portableHistory(history: readonly Readonly<HistoryMessage>[], budget: number, toolResults = true) {
  let shortened = false;
  const lines: Line[] = [];
  for (const item of history) {
    if (!item.text || item.toolCall || (item.role === 'tool' && !toolResults)) continue;
    const text = item.role === 'tool' ? shorten(item.text, TOOL_RESULT_BYTES) : item.text;
    shortened ||= text !== item.text;
    lines.push({ role: item.role, text, ...(item.role === 'tool' && item.name ? { name: item.name } : {}), ...(item.summary ? { summary: item.summary } : {}) });
  }

  // Allow for both attributed text and message wrappers without relying on a provider tokenizer.
  const cost = (line: Line) => Buffer.byteLength(historyLine(line)) + 32;
  const sizes = lines.map(cost);
  const available = shortened ? budget - Buffer.byteLength(historyNotice(true)) - 32 : budget;
  if (sizes.reduce((sum, size) => sum + size, 0) <= available) return { lines, shortened };

  let remaining = budget - Buffer.byteLength(historyNotice(true)) - 32;
  const kept = new Map<number, Line>();
  function keep(index: number, limit: number) {
    const line = lines[index];
    if (!line || kept.has(index)) return;
    const room = Math.min(remaining,limit);
    const text = sizes[index] <= room ? line.text : shorten(line.text,room - cost({ ...line, text: '' }));
    if (!text) return;
    const selected = { ...line, text };
    kept.set(index,selected);
    remaining -= cost(selected);
  }
  // A compaction's summary stands for everything before it, so it goes in before anything else.
  const summary = lines.findIndex(line => line.summary);
  if (summary >= 0) keep(summary,Math.floor(remaining/2));
  // Preserve the original request and the latest request before spending the rest on recent work.
  const first = lines.findIndex(line => line.role === 'user');
  const latest = lines.findLastIndex(line => line.role === 'user');
  if (first !== latest) keep(first,Math.floor(remaining/4));
  keep(latest,Math.floor(remaining/2));
  for (let i = lines.length-1; i >= 0 && remaining > 32; i--) keep(i,remaining);
  return { lines: lines.flatMap((_,i) => kept.has(i) ? [kept.get(i)!] : []), shortened: true };
}
