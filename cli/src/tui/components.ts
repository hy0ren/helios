import { createElement as h, type ReactNode } from 'react';
import { Box, Text } from 'ink';
import { tint, glow, CORE_GLYPH, GUTTER, WORDMARK, WORDMARK_WIDTH, modeLabel, gauge, type Theme, type Core } from './theme.ts';
import { toolLine, diffCounts, elapsed, type Item, type Permission } from './model.ts';

// Three levels carry the hierarchy: ink for content, ink 2 for labels and readouts, tick for structure.
const fit = (s: string, n: number) => s.length <= n ? s : s.slice(0, Math.max(0, n - 1)) + '…';
// Left text plus right-aligned readouts. Each option is tried in order, so callers list
// what to drop first (time, then counts); the left text is cut only as a last resort.
export function row(left: string, options: string[][], width: number): string {
  for (const readouts of options) {
    const right = readouts.filter(Boolean).join('  ');
    if (!right) return fit(left, width);
    if (left.length + 2 + right.length <= width) return left + ' '.repeat(width - left.length - right.length) + right;
  }
  const right = options.at(-1)!.filter(Boolean).join('  ');
  return right ? fit(left, width - right.length - 2) + '  ' + right : fit(left, width);
}
const glyph = (theme: Theme, c: Core) => h(Text, { color: c.color, dimColor: c.dim }, CORE_GLYPH);
// Tool steps hang off a hairline rail at the start of the text column.
const RAIL = ' '.repeat(GUTTER);
const rail = (theme: Theme, color: 'tick' | 'arc' = 'tick') => h(Text, { color: tint(theme, color) }, theme.plain ? RAIL + '  ' : RAIL + '│ ');
const INDENT = GUTTER + 2;

export function Header(p: { theme: Theme; cwd: string; branch?: string; first: boolean; width: number }) {
  const folder = p.cwd.replace(process.env.HOME ?? '\0', '~');
  const where = fit(folder, p.width - 12 - (p.branch ? p.branch.length + 2 : 0)) + (p.branch ? '  ' : '');
  const place = [h(Text, { key: 'f', color: tint(p.theme, 'ink2') }, where), ...(p.branch ? [h(Text, { key: 'b', color: tint(p.theme, 'ink') }, p.branch)] : [])];
  if (p.first && !p.theme.plain && p.width > WORDMARK_WIDTH + 1) return h(Box, { flexDirection: 'column' },
    // Four columns to a shade: smooth enough, and a handful of spans per row.
    ...WORDMARK.map((line, i) => h(Text, { key: i }, ' ', ...(line.match(/.{1,4}/g) ?? []).map((part, j) => h(Text, { key: j, color: glow(p.theme, j * 4 / WORDMARK_WIDTH) }, part)))),
    h(Text, {}, ' ', ...place));
  const gap = Math.max(2, p.width - 10 - where.length - (p.branch?.length ?? 0));
  // Plain output (logs, screen readers) names Helios instead of drawing the glyph.
  return h(Text, {}, ' ', h(Text, { color: tint(p.theme, 'ember') }, p.theme.plain ? 'helios  ' : `${CORE_GLYPH} helios`), ' '.repeat(gap), ...place);
}

function Markdown(p: { text: string; theme: Theme; width: number }) {
  let code = false;
  const out: ReactNode[] = [];
  p.text.split('\n').forEach((line, i) => {
    // Code sits indented in arc; the fences themselves are not drawn.
    if (/^\s*```/.test(line)) { code = !code; if (p.theme.plain) out.push(h(Text, { key: i }, line)); return; }
    if (code) { out.push(h(Text, { key: i, color: tint(p.theme, 'arc') }, '  ' + fit(line, p.width - 2))); return; }
    if (!line.trim()) { out.push(h(Text, { key: i }, ' ')); return; } // keep paragraph breaks
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) { out.push(h(Text, { key: i, bold: !p.theme.plain, color: tint(p.theme, 'ink') }, heading[1])); return; }
    const bullet = /^(\s*)[-*]\s+(.*)$/.exec(line);
    const body = bullet ? bullet[2] : line;
    const parts = body.split(/(\*\*[^*]+\*\*|`[^`]+`)/).filter(Boolean).map((part, j) =>
      part.startsWith('**') ? h(Text, { key: j, bold: !p.theme.plain }, part.slice(2, -2))
        : part.startsWith('`') ? h(Text, { key: j, color: tint(p.theme, 'arc') }, part.slice(1, -1)) : part);
    out.push(bullet
      ? h(Box, { key: i }, h(Text, { color: tint(p.theme, 'tick') }, bullet[1] + (p.theme.plain ? '- ' : '· ')), h(Text, { color: tint(p.theme, 'ink'), wrap: 'wrap' }, ...parts))
      : h(Text, { key: i, color: tint(p.theme, 'ink'), wrap: 'wrap' }, ...parts));
  });
  return h(Box, { flexDirection: 'column' }, ...out);
}

// Unified diff with new-file line numbers; additions in go and removals in stop, at reduced brightness.
export function Diff(p: { diff: string; theme: Theme; width: number; full?: boolean }) {
  const rows: { n: string; sign: string; text: string }[] = [];
  let oldN = 0, newN = 0;
  for (const l of p.diff.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(l);
    if (hunk) { oldN = Number(hunk[1]); newN = Number(hunk[2]); continue; }
    if (/^(Index:|===|---|\+\+\+|\\)/.test(l) || l === '') continue;
    if (l.startsWith('+')) rows.push({ n: String(newN++), sign: '+', text: l.slice(1) });
    else if (l.startsWith('-')) rows.push({ n: String(oldN++), sign: '-', text: l.slice(1) });
    else { rows.push({ n: String(newN++), sign: ' ', text: l.slice(1) }); oldN++; }
  }
  const shown = p.full ? rows : rows.slice(0, 20), w = Math.max(3, ...shown.map(r => r.n.length));
  const room = p.width - INDENT - w - 3;
  return h(Box, { flexDirection: 'column' }, ...shown.map((r, i) => h(Text, { key: i },
    rail(p.theme), h(Text, { color: tint(p.theme, 'tick') }, r.n.padStart(w) + ' '),
    h(Text, { dimColor: !p.theme.plain && r.sign !== ' ', color: r.sign === '+' ? tint(p.theme, 'go') : r.sign === '-' ? tint(p.theme, 'stop') : tint(p.theme, 'ink2') }, r.sign + ' ' + fit(r.text, room)))),
    ...(rows.length > shown.length ? [h(Text, { key: 'more' }, rail(p.theme), h(Text, { color: tint(p.theme, 'ink2') }, `${rows.length - shown.length} more lines`))] : []));
}

export function ToolBlock(p: { item: Extract<Item, { kind: 'tool' }>; theme: Theme; width: number; latest: boolean; now: number }) {
  const [verb, target] = toolLine(p.item.name, p.item.input), running = p.item.ok === undefined, command = p.item.name === 'bash';
  // Commands report passed or failed; other steps speak up only when they fail.
  const status = running ? '' : !p.item.ok ? 'failed' : command ? 'passed' : '';
  const time = command ? elapsed((p.item.ended ?? p.now) - p.item.started) : '';
  const counts = diffCounts(p.item.diff) || (p.item.summary && /^\d+ (lines?|matches|files?)\b/.test(p.item.summary) ? p.item.summary.split(' ').slice(0, 2).join(' ') : '');
  // A subagent's own steps sit two columns in, after its role.
  const sub = p.item.sub ? `  ${p.item.sub}  ` : '';
  const dot = status && !p.theme.plain ? 2 : 0, width = p.width - INDENT - dot;
  const line = row(sub + verb.padEnd(8) + target, [[counts, time, status], [counts, status], [status]], width);
  const at = status ? line.lastIndexOf(status) : line.length;
  const body = running ? tint(p.theme, 'arc') : tint(p.theme, 'ink2');
  return h(Box, { flexDirection: 'column' },
    h(Text, {}, rail(p.theme, running ? 'arc' : 'tick'), h(Text, { color: body }, line.slice(0, at)),
      ...(status ? [h(Text, { key: 's', color: p.item.ok ? tint(p.theme, 'ink2') : tint(p.theme, 'stop') }, status), ...(dot ? [h(Text, { key: 'd', color: p.item.ok ? tint(p.theme, 'go') : tint(p.theme, 'stop') }, ' ●')] : [])] : [])),
    // A failure keeps its one-line reason; the latest edit shows its diff.
    ...(p.item.ok === false && p.item.summary ? [h(Text, { key: 'r' }, rail(p.theme), h(Text, { color: tint(p.theme, 'ink2') }, '        ' + fit(p.item.summary, p.width - INDENT - 8)))] : []),
    ...(p.item.diff && (p.latest || running) ? [h(Diff, { key: 'd', diff: p.item.diff, theme: p.theme, width: p.width })] : []));
}

export function Transcript(p: { items: Item[]; theme: Theme; width: number; core: Core; busy: boolean; thinking: boolean; on: string; now: number }) {
  const out: ReactNode[] = [];
  // Plain output spells "helios" in the gutter, so it widens to the tool lines' indent.
  const gut = p.theme.plain ? INDENT : GUTTER;
  const speaker = (key: number, label: ReactNode, body: ReactNode) => out.push(h(Box, { key, marginTop: 1 }, h(Box, { width: gut, flexShrink: 0 }, label), h(Box, { width: p.width - gut }, body)));
  const lastHelios = p.items.map(i => i.kind).lastIndexOf('helios');
  p.items.forEach((item, i) => {
    const latest = i === p.items.length - 1;
    if (item.kind === 'you') speaker(i, h(Text, { color: tint(p.theme, 'ink2') }, ' you'), h(Text, { color: tint(p.theme, 'ink'), wrap: 'wrap' }, item.text));
    else if (item.kind === 'helios') speaker(i, p.theme.plain ? h(Text, {}, ' helios') : h(Text, {}, ' ', i === lastHelios && p.busy ? glyph(p.theme, p.core) : glyph(p.theme, { color: tint(p.theme, 'tick'), dim: false })), h(Markdown, { text: item.text, theme: p.theme, width: p.width - gut }));
    else if (item.kind === 'tool') out.push(h(ToolBlock, { key: i, item, theme: p.theme, width: p.width, latest, now: p.now }));
    else out.push(h(Box, { key: i, marginTop: 1, paddingLeft: gut }, h(Text, { color: item.tone === 'error' ? tint(p.theme, 'stop') : tint(p.theme, 'ink2'), wrap: 'wrap' }, item.text)));
  });
  // Working but nothing to show yet: the core gets its own line, with the model it runs on.
  const last = p.items.at(-1);
  if (p.thinking && last?.kind !== 'helios') out.push(h(Box, { key: 'core', marginTop: last?.kind === 'tool' ? 0 : 1 },
    h(Box, { width: gut, flexShrink: 0 }, h(Text, {}, ' ', p.theme.plain ? '' : glyph(p.theme, p.core))),
    h(Text, { color: tint(p.theme, 'ink2') }, p.on ? `thinking on ${p.on}` : 'thinking')));
  return h(Box, { flexDirection: 'column' }, ...out);
}

export function describe(p: Permission): [string, string] {
  const i = p.input ?? {};
  if (p.name === 'bash') return ['Run', String(i.command ?? '')];
  if (p.name === 'write_file') return ['Write', String(i.path ?? '')];
  if (p.name === 'edit_file') return ['Edit', String(i.path ?? '')];
  return [p.name, JSON.stringify(i).slice(0, 200)];
}
// The only boxed element on screen: ember, titled "Needs you", keys on the last line.
export function PermissionCard(p: { permission: Permission; theme: Theme; width: number; rule: string | null }) {
  const [verb, target] = describe(p.permission);
  const keys: [string, string][] = [['y', 'allow once'], ...(p.rule ? [['a', `always allow ${p.rule}`] as [string, string]] : []), ['n', 'deny']];
  if (p.theme.plain) return h(Box, { flexDirection: 'column', marginTop: 1 }, h(Text, {}, ' Needs you'), h(Text, {}, ` ${verb}  ${target}`), h(Text, {}, ` ${p.permission.reason}`), h(Text, {}, ' ' + keys.map(([k, l]) => `${k}  ${l}`).join('      ')));
  const ember = tint(p.theme, 'ember'), inner = Math.min(p.width - 3, 78), text = inner - 2;
  const side = (key: string, ...content: ReactNode[]) => h(Text, { key }, h(Text, { color: ember }, ' │ '), ...content, h(Text, { color: ember }, ' │'));
  const fill = (used: number) => ' '.repeat(Math.max(0, text - used));
  const what = fit(`${verb}  ${target}`, text), why = fit(p.permission.reason, text);
  let used = 0; const keyParts: ReactNode[] = [];
  keys.forEach(([k, l], i) => {
    const label = fit(l, Math.max(4, text - used - 8));
    keyParts.push(h(Text, { key: k, color: ember, bold: true }, k), h(Text, { key: k + 'l', color: tint(p.theme, 'ink2') }, '  ' + label + (i < keys.length - 1 ? '      ' : '')));
    used += k.length + 2 + label.length + (i < keys.length - 1 ? 6 : 0);
  });
  return h(Box, { flexDirection: 'column', marginTop: 1 },
    h(Text, { color: ember }, ' ╭ ', h(Text, { bold: true }, 'Needs you'), ' ' + '─'.repeat(Math.max(0, inner - 11)) + '╮'),
    side('w', h(Text, { color: tint(p.theme, 'ink2') }, what.slice(0, verb.length)), h(Text, { color: tint(p.theme, 'ink') }, what.slice(verb.length) + fill(what.length))),
    side('y', h(Text, { color: tint(p.theme, 'ink2') }, why + fill(why.length))),
    side('b', fill(0)),
    side('k', ...keyParts, fill(used)),
    h(Text, { color: ember }, ' ╰' + '─'.repeat(inner) + '╯'));
}

export function StatusLine(p: { theme: Theme; width: number; online: boolean | null; model: string; mode: keyof typeof modeLabel; context: number | null; caps: string }) {
  const cells: [string, string, 'ink' | 'ember'][] = [['studio', p.online === null ? 'unknown' : p.online ? 'online' : 'offline', 'ink'], ['model', p.model || 'auto', 'ink'], ['', modeLabel[p.mode] ?? p.mode, 'ink'], ['context', gauge(p.context), 'ink']];
  if (p.caps) cells.push(['', p.caps, 'ember']);
  const parts: ReactNode[] = []; let used = 1;
  for (let [label, value, tone] of cells) {
    const name = (parts.length ? '    ' : '') + (label && label + ' ');
    // Too narrow for the bar: keep the number.
    if (label === 'context' && used + name.length + value.length > p.width) value = value.split(' ').at(-1)!;
    if (used + name.length + value.length > p.width) break; used += name.length + value.length;
    parts.push(h(Text, { key: label + value, color: tint(p.theme, tone) }, h(Text, { color: tint(p.theme, 'ink2') }, name), value));
  }
  return h(Box, { marginTop: 1 }, h(Text, {}, ' '), ...parts);
}

// What / or @ would do, under the prompt while the word is being typed.
export function Suggestions(p: { theme: Theme; options: [string, string][]; width: number }) {
  const widest = Math.max(...p.options.map(([name]) => name.length));
  return h(Box, { flexDirection: 'column' }, ...p.options.slice(0, 6).map(([name, what], i) => h(Text, { key: i }, '   ',
    h(Text, { color: tint(p.theme, i ? 'ink2' : 'ember') }, name.padEnd(widest)), h(Text, { color: tint(p.theme, 'ink2') }, what ? '  ' + fit(what, Math.max(1, p.width - widest - 5)) : ''))));
}

export function Prompt(p: { theme: Theme; lines: string[]; hint: string; width: number; busy: boolean }) {
  // While a turn runs, the one key that matters sits quietly at the right of the prompt.
  const aside = p.busy && !p.hint ? 'esc to interrupt' : '';
  return h(Box, { flexDirection: 'column', marginTop: 1 },
    ...p.lines.map((l, i) => {
      const text = fit(l, p.width - 3 - (i === 0 && aside ? aside.length + 2 : 0));
      return h(Text, { key: i }, h(Text, { color: tint(p.theme, 'ember') }, i === 0 ? ' › ' : '   '), h(Text, { color: tint(p.theme, 'ink') }, text),
        ...(i === 0 && aside ? [h(Text, { key: 'a', color: tint(p.theme, 'tick') }, ' '.repeat(Math.max(2, p.width - 3 - text.length - aside.length)) + aside)] : []));
    }),
    ...(p.hint ? [h(Text, { key: 'hint', color: tint(p.theme, 'ink2') }, '   ' + fit(p.hint, p.width - 3))] : []));
}
