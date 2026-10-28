import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { render } from 'ink-testing-library';
import { runCommand, pickSession, type CommandContext } from '../src/commands.ts';
import { latestFor, sessions } from '../src/session.ts';
import { App } from '../src/tui/App.ts';
import { createTheme } from '../src/tui/theme.ts';

function context(api: any = {}) {
  const said: [string, string][] = [], sent: string[] = [];
  const c: CommandContext = { api, id: 'chat-1', cwd: '/w', say: (t, tone = 'info') => { said.push([t, tone]); }, switchTo: () => {}, exit: () => {}, lastReply: () => 'last', send: async t => { sent.push(t); } };
  return { c, said, sent };
}

test('/model Claude on a local session is refused with the brain reason', async () => {
  const { c, said } = context({ config: async () => { throw new Error('Local session cannot use cloud backend'); } });
  await runCommand('/model claude', c); assert.deepEqual(said.at(-1), ['Local session cannot use cloud backend', 'error']);
  await runCommand('/model gpt', c); assert.equal(said.at(-1)![1], 'error');
});

test('-c picks the newest session for this folder', async () => {
  const list = [{ id: 'old', cwd: '/w', updatedAt: '2026-10-01' }, { id: 'new', cwd: '/w', updatedAt: '2026-10-27' }, { id: 'other', cwd: '/x', updatedAt: '2026-10-28' }] as any;
  assert.equal(latestFor(list, '/w')?.id, 'new');
  let created = false; const api = { list: async () => list, create: async () => { created = true; return { id: 'fresh' }; } } as any;
  assert.equal((await pickSession(api, '/w', { continue: true, backend: 'Auto', mode: 'default' })).id, 'new'); assert.equal(created, false);
  assert.equal((await pickSession(api, '/empty', { continue: true, backend: 'Auto', mode: 'default' })).id, 'fresh');
});

test('!command runs without a model call; /init asks the session to draft HELIOS.md', async () => {
  const { c, said, sent } = context(); c.shell = async (cmd, cwd) => `ran ${cmd} in ${cwd}`;
  await runCommand('!ls', c); assert.deepEqual(sent, []); assert.match(said.at(-1)![0], /ran ls in \/w/);
  await runCommand('/init', c); assert.match(sent[0], /HELIOS\.md/);
  let copied = ''; c.copy = async t => { copied = t; }; await runCommand('/copy', c); assert.equal(copied, 'last');
});

test('attach replays a session with a pending permission and shows the prompt', async t => {
  const events = [{ seq: 1, turnId: 't', t: 'user', v: 'go' }, { seq: 2, turnId: 't', t: 'permission', id: 'p', name: 'bash', input: { command: 'npm test' }, reason: 'Run: bash' }, { seq: 3, turnId: 't', t: 'status', state: 'waiting' }];
  let after = -1;
  const api = { async *events(_id: string, a: number, signal: AbortSignal) { after = a; for (const e of events) yield e; await new Promise(r => signal.addEventListener('abort', r)); } } as any;
  const r = render(h(App, { api, id: 'chat-1', cwd: '/w', theme: createTheme(['--plain'], {}), first: false, files: async () => [], columns: 80 }));
  t.after(() => r.unmount());
  for (const end = Date.now() + 10_000; !r.lastFrame()?.includes('Run  npm test') && Date.now() < end;) await new Promise(res => setTimeout(res, 10));
  assert.equal(after, 0); assert.match(r.lastFrame()!, /Needs you/); assert.match(r.lastFrame()!, /Run  npm test/);
});

test('a repeated event from replay and live stream is delivered once', async () => {
  const brain = { async *stream() { for (const seq of [1, 2, 2, 3, 1]) yield { event: 'data', data: { seq, turnId: 't', t: 'text', v: String(seq) } }; } } as any;
  const got = []; for await (const e of sessions(brain).events('chat-1')) got.push(e.seq);
  assert.deepEqual(got, [1, 2, 3]);
});

test('/model takes short names, reports the current model, and updates the strip at once', async () => {
  const patches: any[] = []; let configured: any;
  const api = { config: async (_id: string, p: any) => { patches.push(p); return { backend: p.backend, mode: 'default' }; }, get: async () => ({ backend: 'Claude', state: 'running' }) };
  const { c, said } = context(api); c.configured = s => { configured = s; };
  await runCommand('/model codex', c); assert.deepEqual(patches.at(-1), { backend: 'Codex' }); assert.equal(configured.backend, 'Codex'); assert.match(said.at(-1)![0], /Codex, from the next turn/);
  await runCommand('/model local', c); assert.deepEqual(patches.at(-1), { backend: 'Local coder' });
  await runCommand('/model Local General', c); assert.deepEqual(patches.at(-1), { backend: 'Local general' });
  await runCommand('/model', c); assert.match(said.at(-1)![0], /^Model: Claude\. Switch with/);
  await runCommand('/model gpt-9000', c); assert.equal(said.at(-1)![1], 'error'); assert.equal(patches.length, 3);
});
