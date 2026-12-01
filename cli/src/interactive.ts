import { createElement as h } from 'react';
import { render } from 'ink';
import { spawn } from 'node:child_process';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { brain } from './brain.ts';
import { sessions } from './session.ts';
import { pickSession } from './commands.ts';
import { createTheme } from './tui/theme.ts';
import { App } from './tui/App.ts';

// @ completion: existing files under the folder only, never outside it.
export async function completeFiles(cwd: string, prefix: string): Promise<string[]> {
  if (prefix.startsWith('/') || prefix.split('/').includes('..')) return [];
  const dir = prefix.includes('/') ? prefix.slice(0, prefix.lastIndexOf('/') + 1) : '', base = prefix.slice(dir.length);
  const root = await realpath(cwd).catch(() => null);
  if (!root) return [];
  const target = await realpath(join(root, dir)).catch(() => null);
  if (!target || (target !== root && !target.startsWith(root + sep))) return [];
  const entries = await readdir(target, { withFileTypes: true }).catch(() => []);
  return entries.filter(e => e.name.startsWith(base) && (base.startsWith('.') || !e.name.startsWith('.')))
    .map(e => dir + e.name + (e.isDirectory() ? '/' : '')).sort().slice(0, 50);
}
// The branch for the header, read straight from .git/HEAD (no git process); none outside a repo.
export async function branchOf(cwd: string): Promise<string | undefined> {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const dotGit = join(dir, '.git');
    let gitDir = dotGit;
    const pointer = await readFile(dotGit, 'utf8').catch(() => null);
    if (pointer !== null) {
      const match = /^gitdir:\s*(.+)$/m.exec(pointer);
      if (match) gitDir = resolve(dir, match[1].trim());
    }
    const head = await readFile(join(gitDir, 'HEAD'), 'utf8').catch(() => null);
    if (head !== null) return /^ref: refs\/heads\/(.+)$/m.exec(head)?.[1] ?? head.trim().slice(0, 7);
    if (dirname(dir) === dir) return undefined;
  }
}
// Everything the TUI does in a folder (header, ! commands, @ completion) uses the session's own folder, never the
// one helios was launched from: attach and --resume can pick a session made elsewhere.
export async function folderProps(session: { cwd?: string }, launched: string) {
  const cwd = session.cwd ?? launched;
  return { cwd, first: true, branch: await branchOf(cwd), files: (p: string) => completeFiles(cwd, p) };
}

export async function interactive(o: { args: string[]; cwd: string; mode: string; backend: string; resume?: string; continue: boolean }) {
  const api = sessions(), theme = createTheme(o.args);
  const session = await pickSession(api, o.cwd, { resume: o.resume, continue: o.continue, backend: o.backend, mode: o.mode });
  const summary = 'cwd' in session ? session : await api.get(session.id);
  const [health, caps] = await Promise.all([brain.get('/api/health').catch(() => null), brain.get('/api/caps').catch(() => null)]);
  const capped = ['claude', 'codex'].filter(t => caps?.[t]?.capped).map(t => `${t} at its limit`).join('  ');
  // Focus reporting, so a long turn that ends unseen can ring and notify.
  let focused = true;
  const onData = (d: Buffer) => { const s = d.toString(); if (s.includes('\x1b[I')) focused = true; if (s.includes('\x1b[O')) focused = false; };
  if (process.stdout.isTTY) { process.stdout.write('\x1b[?1004h'); process.stdin.on('data', onData); }
  const onTurnEnd = (ms: number) => {
    if (ms < 30_000 || focused) return;
    process.stdout.write('\x07');
    spawn('osascript', ['-e', 'display notification "Helios finished a turn" with title "Helios"'], { stdio: 'ignore' }).on('error', () => {});
  };
  const app = render(h(App, { api, id: summary.id, theme, ...await folderProps(summary, o.cwd),
    online: health ? !!health.internet : null, caps: capped, mode: summary.mode, backend: summary.backend, onTurnEnd }), { exitOnCtrlC: false });
  try { await app.waitUntilExit(); }
  finally { if (process.stdout.isTTY) process.stdout.write('\x1b[?1004l'); process.stdin.off('data', onData); }
  console.log(`Session ${summary.id} keeps running. Rejoin with: helios attach ${summary.id}`);
}
