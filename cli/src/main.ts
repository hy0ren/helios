import { execFile } from 'node:child_process';
import { access, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brain, BrainUnavailable } from './brain.ts';
import { sessions } from './session.ts';
import { runPrint, readStdin } from './print.ts';
import { choiceFor, value, runTask, inlineTask } from './commands.ts';
import { startBackground, listJobs, followJob } from './jobs.ts';
import { MODES } from './tui/theme.ts';

function choice(raw: string | undefined, fallback: string): string {
  if (raw === undefined) return fallback;
  const found = choiceFor(raw); if (!found) throw new Error(`--model must be one of: claude, codex, local, coder, general, free, auto`); return found;
}

async function withAbort<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController(), abort = () => controller.abort();
  process.once('SIGINT', abort); process.once('SIGTERM', abort);
  try { return await fn(controller.signal); }
  finally { process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort); }
}

async function main(args: string[]): Promise<void> {
  if (args[0] === 'open') {
    const paths = args[1] === '--' ? args.slice(2) : args.slice(1);
    if (paths.length > 1 || (args[1] !== '--' && paths[0]?.startsWith('-'))) throw Error('Usage: helios open [--] [folder]');
    if (process.platform !== 'darwin') throw Error('Helios desktop runs on macOS.');
    const path = await realpath(paths[0] ?? process.cwd()).catch(() => null);
    if (!path || /[\r\n]/.test(path) || !(await stat(path)).isDirectory()) throw Error('Choose an existing project folder without a line break in its name.');
    const app = join(homedir(), 'Applications/Helios.app');
    await access(join(app,'Contents/MacOS/Helios')).catch(() => { throw Error('Helios.app is missing. Run npm run desktop from the Helios checkout.'); });
    await promisify(execFile)('/usr/bin/open', ['-a', app, path]);
    return;
  }
  if (args[0] === 'status' && args.length === 1) {
    const [health, models, caps] = await Promise.all([brain.get('/api/health'), brain.get('/api/models'), brain.get('/api/caps')]);
    const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
    console.log(`Helios ${health.version} · Internet: ${health.internet ? 'online' : 'offline'}`);
    console.log(`Memory: ${gib(health.studio.memUsed)} / ${gib(health.studio.memTotal)} GiB`);
    console.log('Models:');
    for (const model of models) console.log(`  ${model.name}: ${model.loaded ? 'loaded' : 'unloaded'}`);
    if (!models.length) console.log('  None');
    console.log('Caps:');
    for (const target of ['claude', 'codex']) {
      const cap = caps[target]; console.log(`  ${target}: ${cap.capped ? `capped (resets ${cap.resetsAt})` : 'not capped'}`);
    }
    return;
  }
  if (args[0] === 'ask' && args.length === 2 && args[1].trim()) {
    const controller = new AbortController(), abort = () => controller.abort();
    process.once('SIGINT', abort); process.once('SIGTERM', abort);
    let chatId = '';
    try {
      let done = false;
      for await (const event of brain.stream('/api/chat', { method: 'POST', body: { text: args[1], choice: 'Auto', effort: 'Medium', context: [] }, signal: controller.signal })) {
        if (event.event === 'meta' && typeof event.data.chatId === 'string') chatId = event.data.chatId;
        if (event.event === 'text') {
          if (typeof event.data.t !== 'string') throw new Error('Invalid Helios text event');
          process.stdout.write(event.data.t);
        } else if (event.event === 'error') throw new Error(typeof event.data.message === 'string' ? event.data.message : 'Helios reply failed');
        else if (event.event === 'done') { done = true; break; }
      }
      if (!done) throw new Error('Helios reply ended before completion');
      process.stdout.write('\n');
    } finally {
      process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort);
      if (controller.signal.aborted && chatId) await brain.post('/api/chat/stop', { chatId }).catch(() => {});   /* once saved, a reply runs on unless stopped */
    }
    return;
  }
  // helios run --team <name> "<task>": one-shot like -p, with a team leading on its orchestrator model.
  if (args[0] === 'run') {
    const team = value(args, '--team'), task = runTask(args);
    if (!team || !task.trim()) throw new Error('Usage: helios run [--bg] --team <name> "<task>" [--mode <mode>] [--model <name>] [--output text|json|stream-json]');
    // --bg: a background team run as an agent user in its own workspace (Task 12); this folder is never touched.
    if (args.includes('--bg')) { console.log(await startBackground(brain, { team, task, cwd: await realpath(process.cwd()) })); return; }
    const runMode = value(args, '--mode') ?? 'default', output = value(args, '--output') ?? 'text';
    if (!(MODES as readonly string[]).includes(runMode)) throw new Error(`--mode must be one of: ${MODES.join(', ')}`);
    if (!['text', 'json', 'stream-json'].includes(output)) throw new Error('--output must be text, json or stream-json');
    const api = sessions(), found = (await api.teams()).find(t => t.name === team);
    if (found && 'error' in found) throw new Error(found.error);
    const runCwd = await realpath(process.cwd());
    process.exitCode = await withAbort(signal => runPrint(api, { task, cwd: runCwd, mode: runMode, team, backend: choice(value(args, '--model'), found?.orchestrator.model ?? 'Auto'), output: output as any },
      { out: s => process.stdout.write(s), err: s => process.stderr.write(s) }, signal));
    return;
  }
  if (args[0] === 'jobs' && args.length === 1) { console.log(await listJobs(brain)); return; }
  if (args[0] === 'attach' && /^job-/.test(args[1] ?? '') && args.length === 2) {
    process.exitCode = await withAbort(signal => followJob(brain, args[1], line => console.log(line), { signal }));
    return;
  }
  const mode = value(args, '--mode') ?? 'default';
  if (!(MODES as readonly string[]).includes(mode)) throw new Error(`--mode must be one of: ${MODES.join(', ')}`);
  const backend = choice(value(args, '--model'), 'Auto'), cwd = await realpath(process.cwd());
  if (args.includes('-p')) {
    const output = value(args, '--output') ?? 'text';
    if (!['text', 'json', 'stream-json'].includes(output)) throw new Error('--output must be text, json or stream-json');
    const piped = await readStdin(process.stdin), task = [inlineTask(args), piped].filter(s => s.trim()).join('\n\n');
    if (!task.trim()) throw new Error('Usage: helios -p "<task>"');
    process.exitCode = await withAbort(signal => runPrint(sessions(), { task, cwd, mode, backend, output: output as any }, { out: s => process.stdout.write(s), err: s => process.stderr.write(s) }, signal));
    return;
  }
  const takesValue = new Set(['--resume', 'attach', '--theme', '--model', '--mode']);
  const known = new Set(['-c', '--plain', ...takesValue]);
  if (args.some((a, i) => a.startsWith('-') && !known.has(a) || (!a.startsWith('-') && !takesValue.has(args[i - 1]) && a !== 'attach')))
    throw new Error('Usage: helios [-c | --resume <id> | attach <id>] [--model <name>] [--mode <mode>] [--plain] [--theme apollo]\n       helios -p "<task>" [--mode review|default|acceptEdits|auto|turbo|plan] [--model <name>] [--output text|json|stream-json]\n       helios status | helios ask "<question>" | helios open [folder]');
  for (const f of takesValue) value(args, f);
  const { interactive } = await import('./interactive.ts');
  await interactive({ args, cwd, mode, backend, resume: value(args, '--resume') ?? value(args, 'attach'), continue: args.includes('-c') });
}

try { await main(process.argv.slice(2)); }
catch (error) {
  console.error(error instanceof Error ? error.message : 'Helios request failed');
  process.exitCode = error instanceof BrainUnavailable ? 2 : 1;
}
