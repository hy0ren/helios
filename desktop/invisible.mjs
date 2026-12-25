// "Hide from screen sharing": asks the OS to leave every Helios window out of captures, and keeps Helios out of the
// Dock and Mission Control. macOS decides what honours that: apps recording through ScreenCaptureKit still see the windows.
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

export function createInvisible({ app, windows, file, platform = process.platform, dock = () => {} }) {
  let on = false;
  try { on = JSON.parse(readFileSync(file, 'utf8')).on === true; } catch { /* first run, or an unreadable setting: visible */ }
  const listeners = new Set();
  const cover = window => {
    if (window.isDestroyed()) return;
    window.setContentProtection(on);
    if (platform === 'darwin') window.setHiddenInMissionControl(on);
  };
  // Every window from now on, before it is first shown.
  app.on('browser-window-created', (_event, window) => { if (on) cover(window); });
  function save() {
    const draft = file + '.' + randomUUID();
    try { writeFileSync(draft, JSON.stringify({ on }), { mode: 0o600, flag: 'wx' }); renameSync(draft, file); }
    catch (error) { rmSync(draft, { force: true }); console.error('helios: could not save the screen sharing setting', error.message); }
  }
  return {
    get on() { return on; },
    set(next) {
      if (next === on) return;
      on = next === true;
      windows().forEach(cover);
      save(); dock();
      listeners.forEach(fn => fn(on));
    },
    toggle() { this.set(!on); },
    onChange(fn) { listeners.add(fn); },
  };
}
