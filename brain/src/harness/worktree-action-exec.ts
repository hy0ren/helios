import { dirname } from 'node:path';
import { roots, protectedRoots, protection } from './scope.ts';
import { profile, runSandboxed } from './tools/sandbox.ts';

export async function runWorktreeAction({ cwd, project, command, protectedPaths, signal }: {
 cwd: string; project: string; command: string; protectedPaths: string[]; signal: AbortSignal;
}): Promise<{ ok: boolean; output: string }> {
 if (process.platform !== 'darwin') return { ok: false, output: 'Worktree actions require macOS sandbox-exec' };
 if (signal.aborted) return { ok: false, output: 'Aborted' };
 try {
  const scope = { cwd, dirs: [], protectedPaths };
  const config = await profile(await roots(scope), null, await protectedRoots(scope), undefined, await protection(scope));
  const { ok, output } = await runSandboxed({
   args: ['-p', config.source, '/bin/zsh', '-f'], cwd, input: command, signal, timeoutMs: 600_000, limit: 29950,
   env: { PATH: [dirname(config.node), ...config.bin, '/usr/bin:/bin:/usr/sbin:/sbin'].join(':'),
    HOME: cwd, TMPDIR: cwd, LANG: 'en_US.UTF-8', OPENSSL_CONF: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', T3CODE_PROJECT_ROOT: project },
  });
  return { ok, output };
 } catch (error) { return { ok: false, output: 'Sandbox setup failed: ' + (error as Error).message }; }
}
