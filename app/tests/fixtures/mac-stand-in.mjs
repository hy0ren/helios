/* Lets a suite that needs macOS tools run on Linux. Import it first. On a Mac it does nothing.
   Elsewhere it restarts the suite with the Mac-only calls in the brain's own files swapped as they load, in memory only.
   There is no confinement here: these suites check the screens, and the sandbox itself is only ever tested on a Mac. */
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const brain = new URL('../../../brain/src/', import.meta.url).href, sandbox = fileURLToPath(new URL('sandbox-exec.sh', import.meta.url));
// Each swap must still match its file, so a rename there fails here instead of quietly testing nothing.
const SWAPS = {
  'harness/tools/sandbox.ts': [['export function developerDir(): Promise<string | null> {', "export function developerDir(): Promise<string | null> { return Promise.resolve('/');"],
    ['async function findRuntime(): Promise<Runtime> {', 'async function findRuntime(): Promise<Runtime> { return { node: process.execPath, paths: [] };']],
  'harness/git-directory.ts': [["fcntl.fcntl(parent_fd, fcntl.F_GETPATH, b'\\0' * 1024).split(b'\\0', 1)[0]", "os.fsencode(os.readlink('/proc/self/fd/%d' % parent_fd))"],
    ['.renameatx_np', '.renameat2'], ['rename_exclusive = 4', 'rename_exclusive = 1']],
  'debate-files.ts': [["'/usr/sbin/cupsfilter', [", "'/bin/sh', ['-c', 'printf %%PDF-; cat', "], ["'/usr/bin/textutil', [", "'/bin/sh', ['-c', 'printf PK; cat', "]],
};
const RESTARTED = 'HELIOS_TEST_MAC_STAND_IN';

if (process.platform !== 'darwin') {
  if (process.env[RESTARTED] !== String(process.ppid)) {
    console.log('macOS tools are stand-ins here: nothing in this run is sandboxed');
    const run = spawnSync(process.execPath, ['--import', import.meta.url, ...process.execArgv, ...process.argv.slice(1)],
      { stdio: 'inherit', env: { ...process.env, [RESTARTED]: String(process.pid) } });
    process.exit(run.status ?? 1);
  }
  registerHooks({ load(url, context, next) {
    const loaded = next(url, context);
    if (!url.startsWith(brain)) return loaded;
    const file = url.slice(brain.length);
    let source = String(loaded.source);
    for (const [from, to] of SWAPS[file] ?? []) {
      if (source.split(from).length !== 2) throw new Error(`mac-stand-in: ${file} no longer has "${from}"`);
      source = source.replace(from, () => to);
    }
    if (file.startsWith('harness/')) source = source.replaceAll('process.platform', "('darwin' as string)").replaceAll("'/usr/bin/sandbox-exec'", JSON.stringify(sandbox));
    return { ...loaded, source };
  } });
}
