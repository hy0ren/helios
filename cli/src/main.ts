import { realpath } from 'node:fs/promises';
import { brain, BrainUnavailable } from './brain.ts';
import { sessions } from './session.ts';
import { runPrint, readStdin } from './print.ts';
import { choiceFor } from './commands.ts';
import { startBackground, listJobs, followJob } from './jobs.ts';
import { MODES } from './tui/theme.ts';

const value = (args: string[], flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
function choice(raw: string | undefined, fallback: string): string {
  if (raw === undefined) return fallback;
  const found = choiceFor(raw); if (!found) throw new Error(`--model must be one of: claude, codex, local, coder, general, free, auto`); return found;
}

async function main(args: string[]): Promise<void> {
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
    const team = value(args, '--team'), task = args.filter((a, i) => i > 0 && !a.startsWith('--') && !['--team', '--model', '--mode', '--output'].includes(args[i - 1])).join(' ');
    if (!team || !task.trim()) throw new Error('Usage: helios run [--bg] --team <name> "<task>" [--mode <mode>] [--model <name>] [--output text|json|stream-json]');
    // --bg: a background team run as an agent user in its own workspace (Task 12); this folder is never touched.
    if (args.includes('--bg')) { console.log(await startBackground(brain, { team, task, cwd: await realpath(process.cwd()) })); return; }
    const runMode = value(args, '--mode') ?? 'default', output = value(args, '--output') ?? 'text';
    if (!(MODES as readonly string[]).includes(runMode)) throw new Error(`--mode must be one of: ${MODES.join(', ')}`);
    if (!['text', 'json', 'stream-json'].includes(output)) throw new Error('--output must be text, json or stream-json');
    const api = sessions(), found = (await api.teams()).find(t => t.name === team);
    if (found && 'error' in found) throw new Error(found.error);
    const controller = new AbortController(); process.once('SIGINT', () => controller.abort());
    process.exitCode = await runPrint(api, { task, cwd: await realpath(process.cwd()), mode: runMode, team, backend: choice(value(args, '--model'), found?.orchestrator.model ?? 'Auto'), output: output as any },
      { out: s => process.stdout.write(s), err: s => process.stderr.write(s) }, controller.signal);
    return;
  }
  if (args[0] === 'jobs' && args.length === 1) { console.log(await listJobs(brain)); return; }
  if (args[0] === 'attach' && /^job-/.test(args[1] ?? '') && args.length === 2) {
    const controller = new AbortController(); process.once('SIGINT', () => controller.abort());
    process.exitCode = await followJob(brain, args[1], line => console.log(line), { signal: controller.signal });
    return;
  }
  const mode = value(args, '--mode') ?? 'default';
  if (!(MODES as readonly string[]).includes(mode)) throw new Error(`--mode must be one of: ${MODES.join(', ')}`);
  const backend = choice(value(args, '--model'), 'Auto'), cwd = await realpath(process.cwd());
  if (args.includes('-p')) {
    const output = value(args, '--output') ?? 'text';
    if (!['text', 'json', 'stream-json'].includes(output)) throw new Error('--output must be text, json or stream-json');
    const piped = await readStdin(process.stdin), task = [value(args, '-p') ?? '', piped].filter(s => s.trim()).join('\n\n');
    if (!task.trim()) throw new Error('Usage: helios -p "<task>"');
    const controller = new AbortController(); process.once('SIGINT', () => controller.abort());
    process.exitCode = await runPrint(sessions(), { task, cwd, mode, backend, output: output as any }, { out: s => process.stdout.write(s), err: s => process.stderr.write(s) }, controller.signal);
    return;
  }
  const known = new Set(['-c', '--resume', 'attach', '--plain', '--theme', '--model', '--mode']);
  if (args.some((a, i) => a.startsWith('-') && !known.has(a) || (!a.startsWith('-') && !known.has(args[i - 1]) && a !== 'attach')))
    throw new Error('Usage: helios [-c | --resume <id> | attach <id>] [--model <name>] [--mode <mode>] [--plain] [--theme apollo]\n       helios -p "<task>" [--mode plan|acceptEdits] [--model <name>] [--output text|json|stream-json]\n       helios status | helios ask "<question>"');
  if (['--resume', 'attach'].some(f => { const v = value(args, f); return args.includes(f) && (!v || v.startsWith('-')); })) throw new Error('Usage: helios [--resume <id> | attach <id>]');
  const { interactive } = await import('./interactive.ts');
  await interactive({ args, cwd, mode, backend, resume: value(args, '--resume') ?? value(args, 'attach'), continue: args.includes('-c') });
}

try { await main(process.argv.slice(2)); }
catch (error) {
  console.error(error instanceof Error ? error.message : 'Helios request failed');
  process.exitCode = error instanceof BrainUnavailable ? 2 : 1;
}
