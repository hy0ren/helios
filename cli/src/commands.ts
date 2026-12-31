import { spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { latestFor, type Sessions, type SessionSummary, type TeamDetail } from './session.ts';
import { MODES } from './tui/theme.ts';
import { tokens } from './tui/model.ts';

// What each command does, shown as you type it.
export const DESCRIBE: Record<string, string> = {
  '/model': 'Choose a model', '/effort': 'Change how hard Helios thinks', '/team': 'Work with a team of agents', '/skill': 'Use a skill',
  '/mode': 'Choose what needs your OK', '/add-dir': 'Let Helios work in another folder', '/clear': 'Start a new chat', '/context': 'Show what fills the context', '/compact': 'Summarize older messages to free space', '/resume': 'Resume a chat or paused queue',
  '/status': 'Show this chat and its model', '/init': 'Write HELIOS.md for this project', '/copy': 'Copy the last reply', '/help': 'List every command', '/exit': 'Leave. The chat keeps running',
};
export const COMMANDS = Object.keys(DESCRIBE);
// Short names people actually type: /model claude, /model local, /model coder.
const ALIASES: Record<string, string> = { auto: 'Auto', claude: 'Claude', sonnet: 'Claude', anthropic: 'Claude', codex: 'Codex', gpt: 'Codex', openai: 'Codex',
  antigravity: 'Antigravity', agy: 'Antigravity', gemini: 'Antigravity',
  free: 'Free', local: 'Local coder', coder: 'Local coder', 'local coder': 'Local coder', general: 'Local general', 'local general': 'Local general' };
export const choiceFor = (raw: string): string | undefined => ALIASES[raw.trim().toLowerCase().replace(/\s+/g, ' ')];
export interface CommandContext {
  api: Sessions; id: string; cwd: string;
  say(text: string, tone?: 'info' | 'error'): void;
  switchTo(session: Pick<SessionSummary, 'id' | 'mode' | 'backend'>): void; exit(): void;
  configured?(s: SessionSummary): void;
  lastReply(): string; send(text: string): Promise<void>;
  copy?: (text: string) => Promise<void>; shell?: (command: string, cwd: string) => Promise<string>;
}
const OMLX_DEFAULT = 'http://127.0.0.1:8000';
const OMLX_USAGE = '/model omlx list [address], /model omlx add <address|default> <model-id> <general|coder> <context> [name]';
export const HELP = `Commands: /model [claude [opus|sonnet|haiku]|codex [name]|antigravity [gemini-model]|local <id>|general|free|auto], /model add <repo> <file> <general|coder> [name], ${OMLX_USAGE}, /effort <low|medium|high>, /team [name|off|propose <task>|set <role> <model>], /skill <name>, /mode <default|acceptEdits|plan|review|auto|turbo>, /add-dir <path>, /clear, /context, /compact, /resume [id|queue], /status, /init, /copy, /exit. !<command> runs a shell command yourself.`;
const INIT = 'Read this project (its layout, package files, scripts and any existing README or AGENTS.md) and write HELIOS.md in the project root: what the project is, how to build and test it, its layout, and conventions to follow. Keep it short and factual.';

// User-run shell command: bounded output, never sent to the model.
export function runShell(command: string, cwd: string, timeoutMs = 30_000): Promise<string> {
  return new Promise(ok => {
    const child = spawn('/bin/sh', ['-c', command], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', timedOut = false;
    const take = (c: Buffer) => { if (out.length < 30_000) out += c.toString(); };
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 1500).unref(); }, timeoutMs);
    timer.unref();
    child.stdout.on('data', take); child.stderr.on('data', take);
    child.on('close', code => { clearTimeout(timer); ok(out.slice(0, 30_000) + (timedOut ? '\n(timed out)' : code ? `\n(exit ${code})` : '')); });
    child.on('error', e => { clearTimeout(timer); ok(e.message); });
  });
}
const pbcopy = (text: string) => new Promise<void>((ok, bad) => { const c = spawn('pbcopy'); c.on('error', bad); c.stdin.on('error', () => {}); c.on('close', () => ok()); c.stdin.end(text); });

export async function runCommand(input: string, c: CommandContext): Promise<void> {
  if (input.startsWith('!')) { const out = await (c.shell ?? runShell)(input.slice(1), c.cwd); c.say(`$ ${input.slice(1)}\n${out.trimEnd()}`); return; }
  const [name, ...rest] = input.trim().split(/\s+/), arg = rest.join(' ');
  try {
    switch (name) {
      case '/model': {
        if (!arg) {
          const [s, v] = await Promise.all([c.api.get(c.id), c.api.choices()]), name = (id: string) => v.local.find(m => m.id === id)?.name ?? id;
          return c.say(`Model: ${s.backend}\nClaude: ${v.choices.claude}\nCodex: ${v.choices.codex || 'Codex default'}\nAntigravity: ${v.choices.antigravity || 'Antigravity default'}\nLocal: ${name(v.choices.general)}${v.local.some(m => m.role === 'coder') ? `\nLocal coder: ${name(v.choices.coder)}` : ''}`
            + `\nSwitch with /model claude [opus|sonnet|haiku], /model codex [name], /model antigravity [gemini-model], /model local <id> (${v.local.map(m => m.id).join(', ')}), /model general or /model auto.\n${OMLX_USAGE}`);
        }
        if (rest[0].toLowerCase() === 'omlx') {
          const [, action, address = 'default', modelId, role, context, ...displayName] = rest;
          const baseUrl = address === 'default' ? OMLX_DEFAULT : address;
          if (action === 'list' && !modelId) {
            const { models } = await c.api.discoverOmlx(baseUrl);
            return c.say(models.map(m => m.ctx ? `${m.id} (${m.ctx} tokens)` : m.id).join('\n') || 'oMLX reports no models.');
          }
          const ctx = Number(context);
          if (action !== 'add' || !modelId || !['general', 'coder'].includes(role) || !Number.isSafeInteger(ctx) || ctx < 1)
            return c.say(`Usage: ${OMLX_USAGE}`, 'error');
          const name = displayName.join(' ') || modelId.split('/').pop() || modelId;
          const m = await c.api.addModel({ runtime: 'omlx', baseUrl, modelId, role, name, ctx });
          return c.say(`Added ${m.name}. Select it with /model local ${m.id}.`);
        }
        if (/^add(\s|$)/i.test(arg)) {
          // /model add <repo> <file> <general|coder> [name]: the brain checks it on Hugging Face and downloads it in the background.
          const [, repo, file, role, ...name] = arg.split(/\s+/);
          if (!repo || !file || !['general', 'coder'].includes(role)) return c.say('Usage: /model add <repo> <file.gguf> <general|coder> [name]', 'error');
          const m = await c.api.addModel({ repo, file, role, name: name.join(' ') || file.split('/').pop()!.replace(/\.gguf$/i, '') });
          return c.say(`Downloading ${m.name}. When it's in, switch to it with /model local ${m.id}.`);
        }
        // A name after the provider is saved as that provider's model (shared with the app), then the session switches to it.
        let choice = choiceFor(arg);
        const [provider, ...modelWords] = rest, named = choice ? '' : modelWords.join(' '), p = provider.toLowerCase();
        if (named && (p === 'claude' || p === 'codex')) { await c.api.choose({ [p]: named }); choice = p === 'claude' ? 'Claude' : 'Codex'; }
        else if (named && (p === 'antigravity' || p === 'agy' || p === 'gemini')) { await c.api.choose({ antigravity: named }); choice = 'Antigravity'; }
        else if (named && p === 'local') {
          const m = (await c.api.choices()).local.find(x => x.id === named);
          if (!m) return c.say(`No local model "${named}". See /model for the list.`, 'error');
          await c.api.choose({ [m.role]: m.id }); choice = m.role === 'general' ? 'Local general' : 'Local coder';
        }
        if (!choice) return c.say(`No model called "${arg}". Choose claude, codex, antigravity (gemini), local (coder), general, free or auto.`, 'error');
        const s = await c.api.config(c.id, { backend: choice }); c.configured?.(s);
        return c.say(`Model: ${s.backend}${named ? ` (${named})` : ''}${(await c.api.get(c.id)).state !== 'idle' ? ', from the next turn' : ''}.`);
      }
      case '/team': {
        if (!arg) { const teams = await c.api.teams(); return c.say(teams.length ? teams.map(t => 'error' in t ? `${t.name}: ${t.error}` : `${t.name}: ${t.when} (${t.members.map(m => m.role).join(', ')})`).join('\n') + '\nUse one with /team <name>, stop with /team off.' : 'No teams yet. Add notes to Helios/Teams.'); }
        if (arg === 'off') { const s = await c.api.config(c.id, { team: '' }); c.configured?.(s); return c.say('No team'); }
        const shown = (t: TeamDetail) => `Led by ${t.orchestrator.model}\n${t.members.map(m => `  ${m.role}: ${m.model} (${m.tools.join(', ')}; review ${m.review})`).join('\n')}`;
        if (/^propose\s+\S/.test(arg)) {
          // A proposal is saved as the team "proposal": change members with /team set, then use it.
          const p = await c.api.propose(arg.replace(/^propose\s+/, ''), c.cwd);
          return c.say(`${shown(p.team)}\nWhy:\n${p.why.map(w => `- ${w}`).join('\n')}\nUse it with /team proposal. Change a member first with /team set <role|orchestrator> <model>.`);
        }
        if (/^set\s/.test(arg)) {
          const [, who, ...model] = arg.split(/\s+/), name = choiceFor(model.join(' '));
          if (!who || !name) return c.say('Usage: /team set <role|orchestrator> <claude|codex|general|coder|auto>', 'error');
          return c.say(shown(await c.api.setTeamModel('proposal', who, name)));
        }
        const team = (await c.api.teams()).find(t => t.name === arg);
        if (!team) return c.say(`No team called ${arg}. See /team for the list.`, 'error');
        if ('error' in team) return c.say(team.error, 'error');
        // The orchestrator runs on the team's model; members bring their own when it hands them work.
        const s = await c.api.config(c.id, { team: team.name, backend: team.orchestrator.model }); c.configured?.(s);
        return c.say(`Team: ${team.name}, led by ${team.orchestrator.model}`);
      }
      case '/skill': {
        if (!/^[A-Za-z0-9][\w.-]{0,60}$/.test(arg)) return c.say('Usage: /skill <name> (the hub skills in Helios/Tools/skills)', 'error');
        return c.send(`Use the ${arg} skill for this: load it with load_skill (name "${arg}"), then follow it.`);
      }
      case '/effort': {
        if (!['low', 'medium', 'high'].includes(arg)) return c.say('Choose one of: low, medium, high', 'error');
        const s = await c.api.config(c.id, { effort: arg }); return c.say(`Effort: ${s.effort}`);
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
        return c.switchTo({ id, mode: current.mode, backend: current.backend });
      }
      case '/context': {
        const r = await c.api.context(c.id);
        if (r.managed) return c.say(`${r.managed} keeps its own context.`);
        const share = (n: number) => { const p = n / r.limit * 100; return p < 0.1 ? '<0.1%' : `${p.toFixed(1)}%`; };
        const count = (id: string) => { const n = r.lists.find(l => l.id === id)?.items.length; return n ? ` (${n})` : ''; };
        const rows = [...r.categories.map(x => [x.label + count(x.id), tokens(x.tokens), share(x.tokens)]), ...r.deferred.map(x => [x.label, tokens(x.tokens), 'not counted'])];
        const [wide, size] = [0, 1].map(i => Math.max(...rows.map(x => x[i].length)));
        return c.say([`Context: ${r.percent}% used, ${tokens(r.used)} of ${tokens(r.limit)} tokens${r.estimated ? ' (estimated until the next reply)' : ''}`,
          ...rows.map(([label, n, part]) => `${label.padEnd(wide)}  ${n.padStart(size)}  ${part.padStart(5)}`),
          `Auto-compacts at ${tokens(r.limit)}${r.autoCompact.value === null ? ' (auto)' : ''}${r.soon ? ', soon' : ''}. ${r.compacting ? 'Helios is summarizing older messages now.' : r.canCompact ? 'Summarize older messages now with /compact.' : r.why ?? ''}`.trimEnd()].join('\n'));
      }
      case '/compact': {
        if (arg) return c.say('/compact takes no options', 'error');
        c.say('Summarizing older messages. Esc stops it.');
        await c.api.compact(c.id); return;   // the brain's compacted event adds the result to the transcript
      }
      case '/resume': {
        if (arg === 'queue') {
          const s = await c.api.resumeQueue(c.id);
          return c.say(s.queuePaused ? 'Queued messages remain paused.' : 'Queued messages resumed.');
        }
        const list = (await c.api.list()).filter(s => s.cwd === c.cwd);
        if (arg) { const s = list.find(s => s.id === arg); if (!s) return c.say('No session with that id in this folder', 'error'); return c.switchTo(s); }
        return c.say(list.length ? list.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).map(s => `${s.id}  ${s.title}`).join('\n') + '\nResume with /resume <id>' : 'No sessions in this folder yet');
      }
      case '/status': { const s = await c.api.get(c.id); return c.say(`Session ${s.id}\nFolder ${s.cwd}${s.dirs.length ? ' + ' + s.dirs.join(', ') : ''}\nModel ${s.backend}  mode ${s.mode}  data ${s.sensitivity}${s.queuePaused ? "\nQueued messages paused. Use /resume queue to continue." : ""}`); }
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

// Flag value: undefined when the flag is absent; throws when it is present with no value (or another flag in its place).
export function value(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  if (i < 0) return undefined;
  const next = args[i + 1];
  if (next === undefined || next.startsWith('-')) throw new Error(`${flag} needs a value`);
  return next;
}

// The -p task written inline; a following flag is never taken as the task.
export function inlineTask(args: string[]): string {
  const i = args.indexOf('-p'), next = i >= 0 ? args[i + 1] : undefined;
  return next && !next.startsWith('-') ? next : '';
}

// helios run: the task is every word that is not a flag or a flag's value, by position (so "--dry-run the tests" survives).
export function runTask(args: string[]): string {
  const skip = new Set<number>([0]);
  args.forEach((a, i) => {
    if (['--team', '--model', '--mode', '--output'].includes(a)) { skip.add(i); skip.add(i + 1); }
    else if (a === '--bg') skip.add(i);
  });
  return args.filter((_, i) => !skip.has(i)).join(' ');
}
