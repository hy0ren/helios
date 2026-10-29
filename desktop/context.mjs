import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execute = promisify(execFile);
const helper = fileURLToPath(new URL('../tools/desktop/bin/helios-context', import.meta.url));
const LIMIT = 60_000;

export function createContext({ run = execute, platform = process.platform, executable = helper } = {}) {
  async function invoke(args) {
    if (platform !== 'darwin') throw new Error('Foreground context is available on macOS only.');
    let stdout;
    try { ({ stdout } = await run(executable, args, { timeout: 20_000, maxBuffer: 512 * 1024, encoding: 'utf8' })); }
    catch (error) {
      if (error.code === 'ENOENT') throw new Error('Build desktop context with bash tools/desktop/build.sh.');
      // The helper emits fixed diagnostic codes only; never expose command output or OCR in errors.
      if (String(error.stderr || '').trim() === 'SCREEN_PERMISSION_REQUIRED') throw new Error('Allow Screen Recording for Helios in System Settings → Privacy & Security, then reopen Helios.');
      throw new Error('Could not read this window. Keep it open and try again.');
    }
    let value;
    try { value = JSON.parse(stdout); } catch { throw new Error('Desktop context returned an invalid response.'); }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Desktop context returned an invalid response.');
    return value;
  }
  return {
    async foreground() {
      const v = await invoke(['foreground']);
      if (typeof v.app !== 'string' || typeof v.title !== 'string' || !Number.isInteger(v.ownerPid) || v.ownerPid < 1 || v.ownerPid > 0x7fffffff || (v.windowId !== undefined && (!Number.isInteger(v.windowId) || v.windowId < 1 || v.windowId > 0xffffffff))) throw new Error('Desktop context returned an invalid response.');
      return { app: v.app.slice(0, 200), title: v.title.slice(0, 1000), ownerPid: v.ownerPid, ...(v.windowId ? { windowId: v.windowId } : {}) };
    },
    async capture(windowId, ownerPid) {
      if (!Number.isInteger(windowId) || windowId < 1 || windowId > 0xffffffff) throw new Error('Choose an open app window first.');
      if (!Number.isInteger(ownerPid) || ownerPid < 1 || ownerPid > 0x7fffffff) throw new Error('Choose an open app window first.');
      const v = await invoke(['capture', String(windowId), String(ownerPid)]);
      if (typeof v.text !== 'string' || typeof v.app !== 'string' || typeof v.title !== 'string') throw new Error('Desktop context returned an invalid response.');
      return { text: v.text.slice(0, LIMIT), app: v.app.slice(0, 200), title: v.title.slice(0, 1000) };
    },
  };
}

const context = createContext();
export const foreground = context.foreground;
export const capture = context.capture;
