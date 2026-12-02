import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { roots, protectedRoots, protection } from './scope.ts';
import { profile } from './tools/sandbox.ts';

export async function runWorktreeAction({ cwd, project, command, protectedPaths, signal }: {
 cwd: string; project: string; command: string; protectedPaths: string[]; signal: AbortSignal;
}): Promise<{ ok: boolean; output: string }> {
 if (process.platform !== 'darwin') return { ok: false, output: 'Worktree actions require macOS sandbox-exec' };
 if (signal.aborted) return { ok: false, output: 'Aborted' };
 try {
  const scope = { cwd, dirs: [], protectedPaths };
  const config = await profile(await roots(scope), null, await protectedRoots(scope), undefined, await protection(scope));
  return await new Promise(resolve => {
   let output = '', truncated = false, stopped = '', finished = false;
   let killTimer: ReturnType<typeof setTimeout> | undefined;
   const child = spawn('/usr/bin/sandbox-exec', ['-p', config.source, '/bin/zsh', '-f'], {
    cwd, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { PATH: [dirname(config.node), ...config.bin, '/usr/bin:/bin:/usr/sbin:/sbin'].join(':'),
     HOME: cwd, TMPDIR: cwd, LANG: 'en_US.UTF-8', OPENSSL_CONF: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', T3CODE_PROJECT_ROOT: project },
   });
   const stop = (reason: string) => {
    if (stopped) return;
    stopped = reason;
    try { process.kill(-child.pid!, 'SIGTERM'); } catch {}
    killTimer = setTimeout(() => { try { process.kill(-child.pid!, 'SIGKILL'); } catch {} }, 150);
   };
   const abort = () => stop('Aborted');
   signal.addEventListener('abort', abort, { once: true });
   if (signal.aborted) abort();
   const timer = setTimeout(() => stop('Timed out'), 600_000);
   const append = (chunk: Buffer) => {
    const value = chunk.toString();
    if (output.length + value.length > 29950) truncated = true;
    output = (output + value).slice(0, 29950);
   };
   child.stdout.on('data', append); child.stderr.on('data', append);
   child.stdin.on('error', () => {});
   child.stdin.end(command);
   const finish = (ok: boolean, error = '') => {
    if (finished) return;
    finished = true; clearTimeout(timer); signal.removeEventListener('abort', abort);
    if (!stopped && killTimer) clearTimeout(killTimer);
    resolve({ ok: ok && !stopped, output: (output + (truncated ? '\n[output truncated]' : '') + (stopped ? '\n' + stopped : '') + error).slice(0, 30000) });
   };
   child.on('error', error => finish(false, '\nSandbox startup failed: ' + error.message));
   child.on('close', code => finish(code === 0));
  });
 } catch (error) { return { ok: false, output: 'Sandbox setup failed: ' + (error as Error).message }; }
}
