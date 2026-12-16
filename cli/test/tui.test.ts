import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { render } from 'ink-testing-library';
import { App } from '../src/tui/App.ts';
import { createTheme } from '../src/tui/theme.ts';
import { completeFiles, folderProps } from '../src/interactive.ts';
import { Header, row, StatusLine } from '../src/tui/components.ts';
import { apply, emptyView } from '../src/tui/model.ts';

// Wait for a condition, not a fixed delay: the suite must hold up on a busy machine.
async function until(check: () => unknown, what: string, ms = 10_000) {
  const end = Date.now() + ms;
  while (true) {
    try { if (check()) return; } catch {}
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 10));
  }
}
const last = (calls: any[], want: any[]) => () => JSON.stringify(calls.at(-1)) === JSON.stringify(want);
// A fake brain session: replays scripted events, records every call.
function fakeApi(events: any[]) {
  const calls: any[] = [];
  return { calls, api: {
    async *events(_id: string, _after: number, signal: AbortSignal) { for (const e of events) yield e; await new Promise(r => signal.addEventListener('abort', r)); },
    send: async (id: string, text: string) => { calls.push(['send', text]); return { turnId: 't2' }; },
    permission: async (_id: string, pid: string, decision: string) => { calls.push(['permission', pid, decision]); },
    interrupt: async () => { calls.push(['interrupt']); },
    config: async (_id: string, patch: any) => { calls.push(['config', patch]); return { mode: patch.mode, backend: 'Auto' }; },
    context: async () => { throw new Error('An older brain has no such route'); },
    get: async () => ({}), list: async () => [], create: async () => ({ id: 'x' }),
  } as any };
}
const diff = 'Index: src/BookingForm.tsx\n===\n--- src/BookingForm.tsx\n+++ src/BookingForm.tsx\n@@ -0,0 +1,2 @@\n+export function BookingForm() {\n+}\n';
// The spec's example transcript, as brain events.
const example = [
  { seq: 1, turnId: 't', t: 'user', v: 'add a booking form under the portfolio grid' },
  { seq: 2, turnId: 't', t: 'status', state: 'thinking' },
  { seq: 3, turnId: 't', t: 'backend', target: 'local-coder', reason: 'Local model selected' },
  { seq: 4, turnId: 't', t: 'text', v: "I'll add the form as its own component and post it to the existing\ncontact route." },
  { seq: 5, turnId: 't', t: 'tool_call', id: 'a', name: 'read_file', input: { path: 'src/components/PortfolioGrid.tsx' }, risk: 'read' },
  { seq: 6, turnId: 't', t: 'tool_result', id: 'a', ok: true, summary: '142 lines' },
  { seq: 7, turnId: 't', t: 'tool_call', id: 'b', name: 'edit_file', input: { path: 'src/components/BookingForm.tsx' }, risk: 'write' },
  { seq: 8, turnId: 't', t: 'tool_result', id: 'b', ok: true, summary: 'edited', diff },
  { seq: 9, turnId: 't', t: 'permission', id: 'p1', name: 'bash', input: { command: 'npm install react-hook-form' }, reason: 'Adds a dependency to package.json and package-lock.json.' },
  { seq: 10, turnId: 't', t: 'status', state: 'waiting' },
];
const app = (t: any, api: any, o: { plain?: boolean; columns?: number; files?: (q: string) => Promise<string[]> } = {}) => { const r = render(h(App, {
  api, id: 'chat-1', cwd: '/Users/daniel/code/portfolio', theme: createTheme(o.plain ? ['--plain'] : [], {}), first: false,
  files: o.files ?? (async () => []), mode: 'default', backend: 'Auto', online: true, columns: o.columns ?? 80,
})); t.after(() => r.unmount()); return r; };
const rendered = (r: any, text: string) => () => r.lastFrame()?.includes(text);

test('scripted events render text, tool lines, a diff and the Needs you card', async t => {
  const { api } = fakeApi(example); const r = app(t, api, { plain: true }); await until(rendered(r, 'n  deny'), 'the permission card');
  const frame = r.lastFrame()!;
  for (const s of ['you', 'add a booking form', 'contact route.', 'read', 'src/components/PortfolioGrid.tsx', '142 lines', 'edit', '+2 −0', '  1 + export function BookingForm() {', 'Needs you', 'Run  npm install react-hook-form', 'y  allow once', 'n  deny', 'model local coder', 'edits ask first', 'context —'])
    assert.ok(frame.includes(s), s);
  // Only commands report passed; reads stay quiet. No "always" key when no safe rule exists.
  assert.ok(!/PortfolioGrid\.tsx.*passed/.test(frame)); assert.ok(!frame.includes('always'));
});

test('y allows, Esc interrupts, Shift+Tab cycles the mode', async t => {
  const f = fakeApi(example); const r = app(t, f.api); await until(rendered(r, 'Needs you'), 'the permission card');
  r.stdin.write('y'); await until(last(f.calls, ['permission', 'p1', 'allow']), 'allow');
  r.stdin.write('\x1b'); await until(last(f.calls, ['interrupt']), 'interrupt');
  r.stdin.write('\x1b[Z'); await until(last(f.calls, ['config', { mode: 'acceptEdits' }]), 'acceptEdits');
  r.stdin.write('\x1b[Z'); await until(last(f.calls, ['config', { mode: 'plan' }]), 'plan');
});

test('a shortcut waits for an earlier mode command before choosing the next mode', async t => {
  const f = fakeApi([]);
  let acknowledge: () => void = () => {};
  f.api.config = async (_id: string, patch: { mode: string }) => {
    f.calls.push(patch.mode);
    if (f.calls.length === 1) await new Promise<void>(resolve => { acknowledge = resolve; });
    return { mode: patch.mode, backend: 'Auto' };
  };
  const r = app(t, f.api, { plain: true });
  r.stdin.write('/mode acceptEdits'); r.stdin.write('\r');
  await until(() => f.calls.length === 1, 'the mode command');
  r.stdin.write('\x1b[Z');
  acknowledge();
  await until(() => f.calls.length === 2, 'the queued shortcut');
  assert.deepEqual(f.calls, ['acceptEdits', 'plan']);
  await until(rendered(r, 'read only'), 'the confirmed mode');
});

test('a queued shortcut cycles from the confirmed mode after a failed request', async t => {
  const f = fakeApi([]);
  let fail: (error: Error) => void = () => {};
  f.api.config = async (_id: string, patch: { mode: string }) => {
    f.calls.push(patch.mode);
    if (f.calls.length === 1) await new Promise<void>((_, reject) => { fail = reject; });
    return { mode: patch.mode, backend: 'Auto' };
  };
  const r = app(t, f.api, { plain: true });
  r.stdin.write('\x1b[Z');
  await until(() => f.calls.length === 1, 'the first shortcut');
  r.stdin.write('\x1b[Z');
  fail(Error('Mode update failed'));
  await until(() => f.calls.length === 2, 'the next shortcut');
  assert.deepEqual(f.calls, ['acceptEdits', 'acceptEdits']);
  await until(rendered(r, 'edits allowed'), 'the confirmed mode');
});

test('the first screen spells HELIOS in large block letters; a narrow terminal gets the short header', t => {
  const header = (width: number) => { const r = render(h(Header, { theme: createTheme([], {}), cwd: '/x', first: true, width })); t.after(() => r.unmount()); return r.lastFrame()!; };
  const big = header(80).split('\n');
  assert.ok(big[0].includes('██╗  ██╗███████╗██╗     ██╗ ██████╗ ███████╗'));
  assert.ok(big[5].includes('╚═╝  ╚═╝╚══════╝╚══════╝╚═╝ ╚═════╝ ╚══════╝'));
  const narrow = header(40); assert.ok(!narrow.includes('██╗')); assert.ok(narrow.includes('helios'));
});

test('/ and @ preview what they do; Esc hides the preview, keeps the text and interrupts nothing', async t => {
  const f = fakeApi([]); const r = app(t, f.api, { files: async q => ['src/app.ts', 'docs/plan.md'].filter(x => x.startsWith(q)) });
  await until(rendered(r, '›'), 'the prompt');
  r.stdin.write('/mo'); await until(rendered(r, 'Choose a model'), 'the command preview');
  r.stdin.write('\x1b'); await until(() => !r.lastFrame()!.includes('Choose a model'), 'Esc hides it');
  assert.ok(r.lastFrame()!.includes('› /mo'), 'the text stays'); assert.deepEqual(f.calls, []);
  r.stdin.write('d'); await until(rendered(r, '› /mod'), 'more typing'); assert.ok(!r.lastFrame()!.includes('Choose a model'), 'hidden until the word is gone');
  for (let i = 0; i < 4; i++) r.stdin.write('\x7f');
  await until(() => !r.lastFrame()!.includes('/m'), 'cleared');
  r.stdin.write('see @sr'); await until(rendered(r, '@src/app.ts'), 'the file preview');
  assert.ok(!r.lastFrame()!.includes('docs/plan.md'));
});

test('typing and Enter sends; a trailing backslash starts a new line; keys faster than a render are kept', async t => {
  const f = fakeApi([]); const r = app(t, f.api); await until(rendered(r, '›'), 'the prompt');
  r.stdin.write('first\\'); r.stdin.write('\r'); r.stdin.write('second'); r.stdin.write('\r');
  await until(last(f.calls, ['send', 'first\nsecond']), 'the multiline send');
  r.stdin.write('sec'); await until(rendered(r, '› sec'), 'typed text'); r.stdin.write('\x12'); await until(rendered(r, '› first'), 'Ctrl+R recall'); r.stdin.write('\r');
  await until(() => f.calls.filter(c => c[0] === 'send').length === 2, 'the second send');
  assert.deepEqual(f.calls.at(-1), ['send', 'first\nsecond']);
});

test('a file completion cannot overwrite text entered while it was looking up matches', async t => {
  const f = fakeApi([]);
  let calls = 0, finish: (matches: string[]) => void = () => {};
  const r = app(t, f.api, { files: q => q === 'src' && ++calls === 2 ? new Promise(resolve => { finish = resolve; }) : Promise.resolve([]) });
  r.stdin.write('@src'); await until(() => calls === 1, 'the preview lookup');
  r.stdin.write('\t'); await until(() => calls === 2, 'the completion lookup');
  r.stdin.write('draft'); await until(rendered(r, '@srcdraft'), 'the updated prompt');
  finish(['src/app.ts']); await new Promise(resolve => setImmediate(resolve));
  r.stdin.write('\r'); await until(() => f.calls.some(c => c[0] === 'send'), 'the sent prompt');
  assert.deepEqual(f.calls.at(-1), ['send', '@srcdraft']);
});

test('resuming another session replaces its mode and model, and stale events cannot reach its transcript', async t => {
  const f = fakeApi([]);
  let finish: () => void = () => {};
  f.api.list = async () => [{ id: 'other', cwd: '/Users/daniel/code/portfolio', mode: 'plan', backend: 'Codex' }];
  f.api.events = async function* (id: string, _after: number, signal: AbortSignal) {
    if (id === 'chat-1') {
      yield { seq: 1, turnId: 'a', t: 'status', state: 'thinking' };
      await new Promise<void>(resolve => { finish = resolve; });
      yield { seq: 50, turnId: 'a', t: 'text', v: 'Stale reply' };
      return;
    }
    yield { seq: 1, turnId: 'b', t: 'text', v: 'Resumed transcript' };
    await new Promise(resolve => signal.addEventListener('abort', resolve));
  };
  const r = app(t, f.api, { plain: true });
  await until(rendered(r, 'thinking'), 'the original turn');
  r.stdin.write('/resume other'); r.stdin.write('\r');
  await until(rendered(r, 'Resumed transcript'), 'the resumed session');
  finish(); await new Promise(resolve => setTimeout(resolve, 30));
  assert.match(r.lastFrame()!, /model codex.*read only/);
  assert.doesNotMatch(r.lastFrame()!, /Stale reply/);
  r.stdin.write('\x1b[Z');
  await until(last(f.calls, ['config', { mode: 'review' }]), 'cycle from the resumed mode');
  await until(rendered(r, 'request review'), 'review status label');
  r.stdin.write('\x1b[Z');
  await until(last(f.calls, ['config', { mode: 'auto' }]), 'cycle to auto');
  await until(rendered(r, 'auto'), 'auto status label');
  r.stdin.write('\x1b[Z');
  await until(last(f.calls, ['config', { mode: 'turbo' }]), 'cycle to turbo');
  await until(rendered(r, 'turbo'), 'turbo status label');
  r.stdin.write('\x1b[Z');
  await until(last(f.calls, ['config', { mode: 'default' }]), 'cycle back to default');
});

test('a closed event stream resumes after the last displayed event', async t => {
  const f = fakeApi([]), offsets: number[] = [];
  f.api.events = async function* (_id: string, after: number, signal: AbortSignal) {
    offsets.push(after);
    if (!after) { yield { seq: 1, turnId: 't', t: 'text', v: 'First words' }; return; }
    yield { seq: 2, turnId: 't', t: 'text', v: ' and the rest' };
    await new Promise(resolve => signal.addEventListener('abort', resolve));
  };
  const r = app(t, f.api, { plain: true });
  await until(rendered(r, 'and the rest'), 'the resumed event stream', 2500);
  assert.deepEqual(offsets, [0, 1]);
  assert.equal(r.lastFrame()!.split('First words').length, 2);
});

test('tool results update only the call in the matching turn', () => {
  const items = [
    { seq: 1, turnId: 'a', t: 'tool_call', id: 'call', name: 'read_file' },
    { seq: 2, turnId: 'a', t: 'tool_result', id: 'call', ok: true, summary: 'first' },
    { seq: 3, turnId: 'b', t: 'tool_call', id: 'call', name: 'read_file' },
    { seq: 4, turnId: 'b', t: 'tool_result', id: 'call', ok: false, summary: 'second' },
  ].reduce((view, event) => apply(view, event), emptyView()).items;
  assert.deepEqual(items.map(i => i.kind === 'tool' && [i.ok, i.summary]), [[true, 'first'], [false, 'second']]);
});

test('@ completion offers existing files in the folder only', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-tui-')); t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'src')); await writeFile(join(dir, 'src/app.ts'), ''); await writeFile(join(dir, 'src/api.ts'), ''); await writeFile(join(dir, 'src/b.ts'), '');
  assert.deepEqual(await completeFiles(dir, 'src/a'), ['src/api.ts', 'src/app.ts']);
  assert.deepEqual(await completeFiles(dir, 'src/missing'), []);
  assert.deepEqual(await completeFiles(dir, '../'), []); assert.deepEqual(await completeFiles(dir, '/etc/'), []);
});

test('thinking before any output shows the core and the model; a failed step keeps its reason', async t => {
  const r = app(t, fakeApi([{ seq: 1, turnId: 't', t: 'user', v: 'hi' }, { seq: 2, turnId: 't', t: 'status', state: 'thinking' }, { seq: 3, turnId: 't', t: 'backend', target: 'claude', reason: 'x' }]).api, { plain: true });
  await until(rendered(r, 'thinking on claude'), 'the thinking line'); assert.match(r.lastFrame()!, /esc to interrupt/);
  const failed = app(t, fakeApi([{ seq: 1, turnId: 't', t: 'tool_call', id: 'x', name: 'bash', input: { command: 'npm test' }, risk: 'exec' }, { seq: 2, turnId: 't', t: 'tool_result', id: 'x', ok: false, summary: '2 failing: checkout total' }, { seq: 3, turnId: 't', t: 'text', v: 'Two fail.' }]).api, { plain: true });
  await until(rendered(failed, 'Two fail.'), 'the reply'); assert.match(failed.lastFrame()!, /failed/); assert.match(failed.lastFrame()!, /2 failing: checkout total/);
});

test('at 80 columns no line is wider than the terminal; readouts drop from the right', async t => {
  const long = [...example.slice(0, 4), { seq: 5, turnId: 't', t: 'tool_call', id: 'x', name: 'bash', input: { command: 'npm test -- --reporter=spec --run-a-very-long-command-line-that-goes-on' }, risk: 'exec' },
    { seq: 6, turnId: 't', t: 'tool_result', id: 'x', ok: true, summary: 'passed' }];
  const r = app(t, fakeApi(long).api, { plain: true, columns: 80 }); await until(rendered(r, 'passed'), 'the tool line');
  for (const line of r.lastFrame()!.split('\n')) assert.ok(line.length <= 80, `${line.length}: ${line}`);
  const options = [['12 lines', '0:04', 'passed'], ['12 lines', 'passed'], ['passed']];
  assert.equal(row('left', options, 30), 'left    12 lines  0:04  passed');
  assert.equal(row('left', options, 26), 'left      12 lines  passed'); assert.equal(row('left', options, 14), 'left    passed');
});

test('NO_COLOR output has no escape codes; the example frame matches its snapshot', async t => {
  assert.equal(createTheme([], { NO_COLOR: '1' }).color, null);
  const r = app(t, fakeApi(example).api, { plain: true }); await until(rendered(r, 'n  deny'), 'the full frame');
  const frame = r.lastFrame()!; assert.ok(!frame.includes('\x1b'));
  const file = new URL('./__snapshots__/example-transcript.txt', import.meta.url);
  const saved = await readFile(file, 'utf8').catch(() => null);
  if (saved === null) { await mkdir(new URL('./__snapshots__/', import.meta.url), { recursive: true }); await writeFile(file, frame); }
  else assert.equal(frame, saved);
});

test("attach from another folder uses the session's folder for the header, ! commands and @ completion", async t => {
  const root = await mkdtemp(join(tmpdir(), 'helios-attach-')); t.after(() => rm(root, { recursive: true, force: true }));
  const a = join(root, 'a'), b = join(root, 'b'); await mkdir(a); await mkdir(b); await writeFile(join(a, 'only-in-a.txt'), ''); await writeFile(join(b, 'only-in-b.txt'), '');
  const p = await folderProps({ cwd: a }, b);
  assert.equal(p.cwd, a);
  assert.deepEqual(await p.files('only'), ['only-in-a.txt']);
});

test('a subagent shows as one task line, and its own steps sit indented under it with its role', async t => {
  const events = [
    { seq: 1, turnId: 't', t: 'user', v: 'review the form' },
    { seq: 2, turnId: 't', t: 'tool_call', id: 'k', name: 'task', input: { role: 'reviewer', prompt: 'Review src/Form.tsx for bugs' }, risk: 'read' },
    { seq: 3, turnId: 't', t: 'tool_call', id: 'c1', name: 'read_file', input: { path: 'src/Form.tsx' }, risk: 'read', sub: 'reviewer' },
    { seq: 4, turnId: 't', t: 'tool_result', id: 'c1', ok: true, summary: '40 lines', sub: 'reviewer' },
    { seq: 5, turnId: 't', t: 'tool_result', id: 'k', ok: true, summary: 'Two bugs found' },
  ];
  const r = app(t, fakeApi(events).api, { plain: true }); await until(rendered(r, 'src/Form.tsx'), 'the child step');
  const lines = r.lastFrame()!.split('\n');
  const task = lines.find((l: string) => /task\s+reviewer/.test(l)), step = lines.find((l: string) => l.includes('src/Form.tsx') && !/task/.test(l));
  assert.ok(task, 'task line names the role'); assert.ok(step);
  assert.ok(step!.indexOf('read') > task!.indexOf('task'), 'the child step is indented under the task');
  assert.match(step!, /reviewer/);
});

test('an outward action shows that it is waiting for approval in Helios, not a terminal prompt', async t => {
  const events = [
    { seq: 1, turnId: 't', t: 'user', v: 'post the update' },
    { seq: 2, turnId: 't', t: 'tool_call', id: 'm', name: 'mcp__slack__send_message', input: { text: 'hi' }, risk: 'exec' },
    { seq: 3, turnId: 't', t: 'approval', id: 'a1', action: 'send', detail: 'mcp__slack__send_message {"text":"hi"}' },
  ];
  const r = app(t, fakeApi(events).api, { plain: true }); await until(rendered(r, 'Waiting for your approval in Helios'), 'the waiting line');
  assert.match(r.lastFrame()!, /Waiting for your approval in Helios: send/); assert.ok(!r.lastFrame()!.includes('n  deny'));
});

test('a subagent’s own text and Daniel’s messages to it stay out of the transcript; unknown fields are ignored', () => {
  const events = [
    { seq: 1, turnId: 't', t: 'user', v: 'go', from: { id: 'chat-x', title: 'Other window' } },
    { seq: 2, turnId: 't', t: 'text', v: 'thinking ', sub: 'tester' },
    { seq: 3, turnId: 't', t: 'user', v: 'shorter', sub: 'tester', queued: true },
    { seq: 4, turnId: 't', t: 'text', v: 'done' },
  ];
  const view = events.reduce((v, e) => apply(v, e, 0), emptyView());
  assert.deepEqual(view.items, [{ kind: 'you', text: 'go', turnId: 't' }, { kind: 'helios', text: 'done', turnId: 't' }]);
  assert.equal(view.seq, 4);
});

test('a queued steer replaces only the prompt it consumed', () => {
  const events = [
    { seq: 1, turnId: 'active', t: 'user', v: 'Start here' },
    { seq: 2, turnId: 'consumed', t: 'user', v: 'Change direction' },
    { seq: 3, turnId: 'waiting', t: 'user', v: 'Change direction' },
    { seq: 4, turnId: 'active', t: 'steer', v: 'Change direction', queuedTurnId: 'consumed' },
    { seq: 5, turnId: 'active', t: 'text', v: 'Changed' },
  ];
  const view = events.reduce((current, event) => apply(current, event, 0), emptyView());
  assert.deepEqual(view.items, [
    { kind: 'you', text: 'Start here', turnId: 'active' },
    { kind: 'you', text: 'Change direction', turnId: 'waiting' },
    { kind: 'you', text: 'Change direction', turnId: 'active' },
    { kind: 'helios', text: 'Changed', turnId: 'active' },
  ]);
});

test('rewind removes the archived turn and its streamed reply from the CLI', () => {
  const events = [
    { seq: 1, turnId: 'kept', t: 'user', v: 'Kept' },
    { seq: 2, turnId: 'kept', t: 'text', v: 'First reply' },
    { seq: 3, turnId: 'edited', t: 'user', v: 'Original' },
    { seq: 4, turnId: 'edited', t: 'text', v: 'Original reply' },
    { seq: 5, turnId: 'edited', t: 'rewind', removed: ['edited'] },
    { seq: 6, turnId: 'replacement', t: 'user', v: 'Revised' },
  ];
  const view = events.reduce((current, event) => apply(current, event, 0), emptyView());
  assert.deepEqual(view.items.map(item=>item.turnId),['kept','kept','replacement']);
  assert.equal(view.seq,6);
});

test('a compaction leaves a note, and rewinding past it takes the note away', () => {
  let v = apply(emptyView(), { seq: 1, turnId: 'a', t: 'user', v: 'go' });
  v = apply(v, { seq: 2, turnId: 'job', t: 'compacted', through: 'a', summary: 'S', before: 16_400, after: 2_100, auto: true });
  assert.deepEqual(v.items.at(-1), { kind: 'note', text: 'Earlier messages summarized, 16.4K to 2.1K tokens', tone: 'info', turnId: 'a' });
  assert.deepEqual(apply(v, { seq: 3, turnId: 'a', t: 'rewind', removed: ['a'] }).items, []);
});

test('Esc stops a compaction, and does nothing once it is over', async t => {
  const { api, calls } = fakeApi([]); let stop!: (e: Error) => void;
  api.compact = () => new Promise((_, bad) => { stop = bad; });
  const r = app(t, api, { plain: true }); await until(rendered(r, 'context —'), 'the prompt');
  r.stdin.write('/compact'); await until(rendered(r, '› /compact'), 'the command'); r.stdin.write('\r');
  await until(rendered(r, 'Summarizing older messages'), 'the note');
  r.stdin.write('\x1b'); await until(last(calls, ['interrupt']), 'the interrupt');
  stop(new Error('Compaction stopped.')); await until(rendered(r, 'Compaction stopped.'), 'the reason');
  r.stdin.write('\x1b'); await new Promise(res => setTimeout(res, 100)); assert.equal(calls.length, 1);
});

test('every line of a note lines up', async t => {
  const { api } = fakeApi([{ seq: 1, turnId: 't', t: 'error', message: 'first\nsecond' }]); const r = app(t, api, { plain: true });
  await until(rendered(r, 'second'), 'the note'); const at = (w: string) => r.lastFrame()!.split('\n').find(l => l.includes(w))!.indexOf(w);
  assert.ok(at('first') > 0); assert.equal(at('second'), at('first'));
});

test('the status line shows the context at 80 columns, follows each model call, and asks again once the turn ends', async t => {
  const f = fakeApi([]); let percent = 12, push!: (e: any) => void;
  f.api.context = async () => ({ percent });
  f.api.events = async function* (_id: string, _after: number, signal: AbortSignal) {
    while (!signal.aborted) yield await new Promise<any>(r => { push = r; signal.addEventListener('abort', r); });
  };
  const r = app(t, f.api, { plain: true }); await until(rendered(r, 'context ▮▯▯▯▯▯▯▯ 12%'), 'the first reading');
  push({ seq: 1, turnId: 't', t: 'status', state: 'thinking' }); await until(rendered(r, 'thinking'), 'the turn');
  // Live events carry the last seq, so this one repeats seq 1.
  push({ seq: 1, turnId: 't', t: 'context', percent: 53, used: 34_000, limit: 64_000, live: true });
  await until(rendered(r, '▮▮▮▮▯▯▯▯ 53%'), 'the model call');
  percent = 61; push({ seq: 2, turnId: 't', t: 'status', state: 'idle' });
  await until(rendered(r, '▮▮▮▮▮▯▯▯ 61%'), 'the reading after the turn');
});

test('switching the model measures again; a tool that keeps its own context shows no percentage', async t => {
  const f = fakeApi([]); let report: any = { percent: 40 };
  f.api.context = async () => report;
  f.api.config = async () => { report = { managed: 'Cursor', percent: 0 }; return { mode: 'default', backend: 'Codex' }; };
  const r = app(t, f.api, { plain: true }); await until(rendered(r, '40%'), 'the first reading');
  r.stdin.write('/model codex'); r.stdin.write('\r');
  await until(rendered(r, 'context —'), 'no percentage');
});

test('a compaction lowers the percentage at once', () => {
  const v = apply({ ...emptyView(), context: 90 }, { seq: 1, turnId: 'job', t: 'compacted', through: 'a', summary: 'S', before: 57_600, after: 6_400, auto: true });
  assert.equal(v.context, 10);
});

test('a status line too narrow for the bar keeps the number', t => {
  const line = (width: number) => { const r = render(h(StatusLine, { theme: createTheme(['--plain'], {}), width, online: true, model: 'local coder', mode: 'default', context: 53, caps: '' })); t.after(() => r.unmount()); return r.lastFrame()!; };
  assert.match(line(80), /context ▮▮▮▮▯▯▯▯ 53%$/);
  assert.match(line(72), /context 53%$/);
  assert.doesNotMatch(line(60), /context/);
});
