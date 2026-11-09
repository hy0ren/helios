#!/usr/bin/env node
/* Performance budgets on a real brain with a temp 3,000-note vault, over the desktop socket.
   Budgets are loose on purpose: they catch an accidental full rescan, not a few milliseconds.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/perf.mjs */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), NOTES = 3000;
const work = await mkdtemp(join(tmpdir(), 'hp-')), vault = join(work, 'v'), home = join(work, 'h'), socket = join(home, 'b/brain.sock');
await mkdir(join(vault, 'Helios/Perf'), { recursive: true }); await mkdir(join(home, 'b'), { recursive: true, mode: 0o700 });
for (let i = 0; i < NOTES; i++) await writeFile(join(vault, `Helios/Perf/n${i}.md`),
  `---\nid: n${i}\ntype: note\ncreated: "2026-01-01T00:00:00Z"\nupdated: "2026-01-01T00:00:00Z"\nsource: {kind: user, ref: perf}\nsensitivity: cloud\n---\nNote ${i} about lactate threshold training, tutoring prices and orbit ${i % 50}.\n`);

const call = (method, path, body) => new Promise((ok, bad) => {
  const r = http.request({ socketPath: socket, method, path, headers: body ? { 'content-type': 'application/json' } : {} }, res => {
    let s = ''; res.on('data', d => { s += d; }); res.on('end', () => ok({ status: res.statusCode, text: s }));
  });
  r.on('error', bad); r.end(body ? JSON.stringify(body) : undefined);
});
async function p95(label, budget, run, n = 40) {
  const times = [];
  for (let i = 0; i < n; i++) { const t = performance.now(); const r = await run(i); times.push(performance.now() - t); assert.ok(r.status < 300, `${label}: ${r.status} ${r.text.slice(0, 120)}`); }
  const v = times.sort((a, b) => a - b)[Math.ceil(n * .95) - 1];
  console.log(`${label}: p95 ${v.toFixed(1)} ms (budget ${budget})`);
  assert.ok(v <= budget, `${label} took ${v.toFixed(1)} ms`);
}

const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const started = performance.now();
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, HOME: home, HELIOS_VAULT: vault, HELIOS_SOCKET: socket, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_KNOWLEDGE_DIR: join(work, 'k'), HELIOS_PORT: String(port) } });
try {
  let err = '';
  brain.stderr.on('data', d => { err += d; });
  await new Promise((ok, bad) => { brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error(`brain exited ${c}\n${err}`))); });
  const boot = performance.now() - started;
  console.log(`startup with ${NOTES} notes: ${boot.toFixed(0)} ms (budget 20000)`);
  assert.ok(boot <= 20000);

  await p95('health', 800, () => call('GET', '/api/health'), 10);
  await p95('agents list', 150, () => call('GET', '/api/agents'));
  await p95('projects list', 150, () => call('GET', '/api/projects'));
  await p95('search', 200, i => call('GET', `/api/search?q=${encodeURIComponent('lactate orbit ' + i)}`));
  await p95('agent models', 100, () => call('GET', '/api/agent-models'));
  const space = JSON.parse((await call('POST', '/api/spaces', { kind: 'section', label: 'Perf' })).text);
  await p95('create note', 300, i => call('POST', '/api/notes', { folder: `${space.id}/${space.pages[0].id}`, title: `Perf ${i}`, body: 'Body' }));
  await p95('trash list', 150, () => call('GET', '/api/trash'));
  console.log('perf: PASS');
} finally {
  brain.removeAllListeners('exit');
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
