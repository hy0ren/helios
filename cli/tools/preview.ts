// Design preview: renders the TUI with scripted sessions in full color and writes an HTML page that
// shows each frame as a terminal would. Run: FORCE_COLOR=3 node cli/tools/preview.ts <out.html>
import { writeFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { render } from 'ink-testing-library';
import { App } from '../src/tui/App.ts';
import { createTheme } from '../src/tui/theme.ts';

const diff = 'Index: src/components/BookingForm.tsx\n===\n--- src/components/BookingForm.tsx\n+++ src/components/BookingForm.tsx\n@@ -12,6 +12,9 @@\n import { useState } from "react";\n-export function Form() {\n+export function BookingForm({ onSubmit }) {\n+  const [name, setName] = useState("");\n+  const [date, setDate] = useState("");\n   return (\n';
const t = 'turn';
const scenes: Record<string, any[]> = {
  'Working, with a permission request': [
    { t: 'user', v: 'add a booking form under the portfolio grid' },
    { t: 'status', state: 'thinking' },
    { t: 'backend', target: 'local-coder', reason: 'Local model selected' },
    { t: 'text', v: "I'll add the form as its own component and post it to the existing\ncontact route." },
    { t: 'tool_call', id: 'a', name: 'read_file', input: { path: 'src/components/PortfolioGrid.tsx' }, risk: 'read' },
    { t: 'tool_result', id: 'a', ok: true, summary: '142 lines' },
    { t: 'tool_call', id: 'b', name: 'grep', input: { pattern: 'contact', path: 'src/' }, risk: 'read' },
    { t: 'tool_result', id: 'b', ok: true, summary: '6 matches' },
    { t: 'tool_call', id: 'c', name: 'edit_file', input: { path: 'src/components/BookingForm.tsx' }, risk: 'write' },
    { t: 'tool_result', id: 'c', ok: true, summary: 'edited', diff },
    { t: 'tool_call', id: 'd', name: 'bash', input: { command: 'npm test' }, risk: 'exec' },
    { t: 'tool_result', id: 'd', ok: true, summary: 'passed' },
    { t: 'permission', id: 'p1', name: 'bash', input: { command: 'npm install react-hook-form' }, reason: 'Adds a dependency to package.json and package-lock.json.' },
    { t: 'status', state: 'waiting' },
  ],
  'Thinking, before any output': [
    { t: 'user', v: 'why does the checkout test fail on CI but not locally?' },
    { t: 'status', state: 'thinking' },
    { t: 'backend', target: 'claude', reason: 'Auto selected Claude' },
  ],
  'Finished, with markdown, a failure and a note': [
    { t: 'user', v: 'run the tests and summarize' },
    { t: 'status', state: 'thinking' },
    { t: 'backend', target: 'codex', reason: 'Codex selected' },
    { t: 'tool_call', id: 'x', name: 'bash', input: { command: 'npm test -- --reporter=dot' }, risk: 'exec' },
    { t: 'tool_result', id: 'x', ok: false, summary: '2 failing: checkout total, coupon expiry' },
    { t: 'text', v: '## Results\nTwo tests fail, both in **checkout**:\n- `checkout total` rounds before tax\n- `coupon expiry` uses the server clock\n\n```js\nconst total = round(subtotal) * (1 + tax);\n```\nFix the rounding first; the clock one needs a fake timer.' },
    { t: 'done', outcome: 'success' },
    { t: 'status', state: 'idle' },
    { t: 'error', message: 'Codex is at its limit. Switched to Local coder for the next turn.' },
  ],
};
const api = (events: any[]) => ({ async *events(_i: string, _a: number, signal: AbortSignal) { let seq = 0; for (const e of events) yield { seq: ++seq, turnId: t, ...e }; await new Promise(r => signal.addEventListener('abort', r)); } });

const ansi = (s: string) => {
  let html = '', open = 0;
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  for (const part of s.split(/(\x1b\[[0-9;]*m)/)) {
    const m = /^\x1b\[([0-9;]*)m$/.exec(part);
    if (!m) { html += esc(part); continue; }
    const codes = m[1].split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 0 || c === 39 || c === 22) { if (open) { html += '</span>'.repeat(open); open = 0; } }
      else if (c === 38 && codes[i + 1] === 2) { html += `<span style="color:rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})">`; open++; i += 4; }
      else if (c === 1) { html += '<span style="font-weight:700">'; open++; }
      else if (c === 2) { html += '<span style="opacity:.62">'; open++; }
    }
  }
  return html + '</span>'.repeat(open);
};
const frames: string[] = [];
for (const [title, events] of Object.entries(scenes)) for (const [label, args, first] of [['80 columns', [], title.startsWith('Working')], ['plain', ['--plain'], false]] as const) {
  if (label === 'plain' && !title.startsWith('Working')) continue;
  const r = render(h(App, { api: api(events), id: 'chat-1', cwd: `${process.env.HOME}/code/portfolio`, theme: createTheme([...args], { ...process.env, NO_COLOR: undefined }), first, branch: 'main',
    files: async () => [], mode: 'default', backend: 'Auto', online: true, columns: 80 } as any));
  await new Promise(res => setTimeout(res, 150));
  frames.push(`<h2>${title} <small>${label}</small></h2><pre>${ansi(r.lastFrame()!)}</pre>`); r.unmount();
}
writeFileSync(process.argv[2], `<!doctype html><meta charset="utf-8"><title>helios TUI preview</title><style>
body{background:#0E1217;color:#EAF0F5;font:10.5px/1.3 "SF Mono",Menlo,monospace;margin:24px}h2{font:600 13px system-ui;color:#93A1AE;margin:28px 0 8px}small{font-weight:400;opacity:.7}
pre{background:#11161C;border:1px solid #1E2630;border-radius:10px;padding:14px 10px;width:82ch;margin:0;white-space:pre;overflow:hidden}</style>${frames.join('\n')}`);
process.exit(0);
