import { spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { latestFor, type Sessions, type SessionSummary } from './session.ts';
import { MODES } from './tui/theme.ts';

export const COMMANDS = ['/model', '/mode', '/add-dir', '/clear', '/resume', '/status', '/init', '/copy', '/help', '/exit'];
export const CHOICES = ['Auto', 'Claude', 'Codex', 'Local general', 'Local coder'];
// Short names people actually type: /model claude, /model local, /model coder.
const ALIASES: Record<string, string> = { auto: 'Auto', claude: 'Claude', sonnet: 'Claude', anthropic: 'Claude', codex: 'Codex', gpt: 'Codex', openai: 'Codex',
  local: 'Local coder', coder: 'Local coder', 'local coder': 'Local coder', general: 'Local general', 'local general': 'Local general' };
export const choiceFor = (raw: string): string | undefined => ALIASES[raw.trim().toLowerCase().replace(/\s+/g, ' ')];
export interface CommandContext {
  api: Sessions; id: string; cwd: string;
  say(text: string, tone?: 'info' | 'error'): void;
  switchTo(id: string): void; exit(): void;
  configured?(s: SessionSummary): void;
  lastReply(): string; send(text: string): Promise<void>;
  copy?: (text: string) => Promise<void>; shell?: (command: string, cwd: string) => Promise<string>;
}
export const HELP = 'Commands: /model [claude|codex|local|general|auto], /mode <default|acceptEdits|plan>, /add-dir <path>, /clear, /resume [id], /status, /init, /copy, /exit. !<command> runs a shell command yourself.';
const INIT = 'Read this project (its layout, package files, scripts and any existing README or AGENTS.md) and write HELIOS.md in the project root: what the project is, how to build and test it, its layout, and conventions to follow. Keep it short and factual.';

// User-run shell command: bounded output, never sent to the model.
export function runShell(command: string, cwd: string): Promise<string> {
  return new Promise(ok => {
    const child = spawn('/bin/sh', ['-c', command], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; const take = (c: Buffer) => { if (out.length < 30_000) out += c.toString(); };
    child.stdout.on('data', take); child.stderr.on('data', take);
    child.on('close', code => ok(out.slice(0, 30_000) + (code ? `\n(exit ${code})` : '')));
    child.on('error', e => ok(e.message));
  });
}
const pbcopy = (text: string) => new Promise<void>((ok, bad) => { const c = spawn('pbcopy'); c.on('error', bad); c.on('close', () => ok()); c.stdin.end(text); });

export async function runCommand(input: string, c: CommandContext): Promise<void> {
  if (input.startsWith('!')) { const out = await (c.shell ?? runShell)(input.slice(1), c.cwd); c.say(`$ ${input.slice(1)}\n${out.trimEnd()}`); return; }
  const [name, ...rest] = input.trim().split(/\s+/), arg = rest.join(' ');
  try {
    switch (name) {
      case '/model': {
        if (!arg) { const s = await c.api.get(c.id); return c.say(`Model: ${s.backend}. Switch with /model claude, codex, local, general or auto.`); }
        const choice = choiceFor(arg);
        if (!choice) return c.say(`No model called "${arg}". Choose claude, codex, local (coder), general or auto.`, 'error');
        const s = await c.api.config(c.id, { backend: choice }); c.configured?.(s);
        return c.say(`Model: ${s.backend}${(await c.api.get(c.id)).state !== 'idle' ? ', from the next turn' : ''}.`);
      }
      case '/mode': {
        if (!(MODES as readonly string[]).includes(arg)) return c.say(`Choose one of: ${MODES.join(', ')}`, 'error');
        const s = await c.api.config(c.id, { mode: arg }); c.configured?.(s); return c.say(`Mode: ${s.mode}`);
      }
      case '/add-dir': {
        if (!arg) return c.say('Usage: /add-dir <path>', 'error');
        const current = await c.api.get(c.id), dir = await realpath(resolve(c.cwd, arg));
        const s = await c.api.config(c.id, { dirs: [...current.dirs, dir] }); return c.say(`Folders: ${[s.cwd, ...s.dirs].join(', ')}`);
      }
      case '/clear': {
        const current = await c.api.get(c.id);
        const { id } = await c.api.create({ cwd: current.cwd, backend: current.backend, mode: current.mode, dirs: current.dirs });
        return c.switchTo(id);
      }
      case '/resume': {
        const list = (await c.api.list()).filter(s => s.cwd === c.cwd);
        if (arg) { if (!list.some(s => s.id === arg)) return c.say('No session with that id in this folder', 'error'); return c.switchTo(arg); }
        return c.say(list.length ? list.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).map(s => `${s.id}  ${s.title}`).join('\n') + '\nResume with /resume <id>' : 'No sessions in this folder yet');
      }
      case '/status': { const s = await c.api.get(c.id); return c.say(`Session ${s.id}\nFolder ${s.cwd}${s.dirs.length ? ' + ' + s.dirs.join(', ') : ''}\nModel ${s.backend}  mode ${s.mode}  data ${s.sensitivity}`); }
      case '/init': return c.send(INIT);
      case '/copy': { const text = c.lastReply(); if (!text) return c.say('Nothing to copy yet', 'error'); await (c.copy ?? pbcopy)(text); return c.say('Copied the last reply'); }
      case '/help': return c.say(HELP);
      case '/exit': return c.exit();
      default: return c.say(`Unknown command ${name}. ${HELP}`, 'error');
    }
  } catch (e) { c.say((e as Error).message, 'error'); }
}

export async function pickSession(api: Sessions, cwd: string, o: { continue?: boolean; resume?: string; backend: string; mode: string }): Promise<SessionSummary | { id: string }> {
  if (o.resume) return api.get(o.resume);
  if (o.continue) { const latest = latestFor(await api.list(), cwd); if (latest) return latest; }
  return api.create({ cwd, backend: o.backend, mode: o.mode });
}
