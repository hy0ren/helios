import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// macOS Unix socket names must fit in 104 bytes, including the fixture's HOME.
if (process.platform === 'darwin') process.env.TMPDIR = '/private/tmp';
const fast = process.argv.includes('--fast');
const failed = [];
function check(command, ...args) {
  const name = [command, ...args].join(' ');
  console.log('\n→', name);
  const isolated = command === 'npm' && args[0] === 'test';
  const home = isolated ? mkdtempSync(join(tmpdir(), 'helios-check-')) : undefined;
  const env = { ...process.env, HELIOS_TEST_NO_EXTERNAL: '1' };
  if (home) {
    env.HOME = home;
    env.CARGO_HOME ||= join(homedir(), '.cargo');
    env.RUSTUP_HOME ||= join(homedir(), '.rustup');
    env.PLAYWRIGHT_MODULE ||= join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
  }
  if (existsSync('/opt/homebrew/bin/ffmpeg')) env.HELIOS_TEST_FFMPEG ||= '/opt/homebrew/bin/ffmpeg';
  const result = spawnSync(command, args, { stdio: 'inherit', env });
  if (home) rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  if (result.error) console.error(result.error.message);
  if (result.signal === 'SIGINT' || result.signal === 'SIGTERM') process.exit(1);
  if (result.status !== 0) failed.push(name);
}

if (!fast) {
  for (const dir of readdirSync('tools').sort()) {
    const manifest = 'tools/' + dir + '/Cargo.toml';
    if (!existsSync(manifest)) continue;
    check('cargo', 'test', '--locked', '--manifest-path', manifest);
    check('bash', 'tools/' + dir + '/build.sh');
  }
}
check('npm', 'run', 'typecheck');
check('npm', 'run', 'lint');
check('npm', 'run', 'build:app');
check('npm', 'test');
check('bash', 'app/check.sh', 'app/dist/index.html', '#/command/overview?mock=1');
if (!fast) {
  check('npm', 'test', '--workspace', '@helios/cli');
  for (const file of readdirSync('app/tests').sort()) {
    if (file.endsWith('.mjs')) check(process.execPath, 'app/tests/' + file);
  }
  // Electron downloads on first require. Finish that before parallel package tests read the bundle.
  check(process.execPath, '-e', "require('./desktop/node_modules/electron')");
  check(process.execPath, '--test', 'desktop/*.test.mjs');
  check(process.execPath, 'desktop/test.mjs');
  check('bash', 'ops/test.sh');
  check('python3', '-m', 'unittest', 'discover', '-s', 'tools/voice');
}
if (failed.length) {
  console.error('\nFailed checks:\n' + failed.join('\n'));
  process.exitCode = 1;
} else console.log('\nAll checks passed');
