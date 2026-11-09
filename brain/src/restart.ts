import { spawn } from 'node:child_process';
import type { EventEmitter } from 'node:events';

type Runtime = Pick<NodeJS.Process, 'execPath' | 'execArgv' | 'argv' | 'env' | 'cwd'> & { exit(code: number): void };
type Launch = (file: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; detached: boolean; stdio: 'ignore' }) => EventEmitter & { unref(): void };

export function createRestart(stop: () => Promise<void>, runtime: Runtime = process, launch: Launch = spawn) {
  let restarting: Promise<void> | undefined;
  return () => restarting ??= (async () => {
    await stop();
    // KeepAlive owns installed services; manual npm starts need their own replacement.
    if (runtime.env.XPC_SERVICE_NAME !== 'com.helios.brain') {
      const child = launch(runtime.execPath, [...runtime.execArgv, ...runtime.argv.slice(1)], {
        cwd: runtime.cwd(), env: runtime.env, detached: true, stdio: 'ignore',
      });
      await new Promise<void>((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      child.unref();
    }
    runtime.exit(0);
  })();
}
