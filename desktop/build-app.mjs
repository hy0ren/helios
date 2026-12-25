import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const repo = fileURLToPath(new URL('../', import.meta.url));
const dist = join(await realpath(homedir()), 'Applications');
const output = join(dist, 'Helios.app');
const executable = join(output, 'Contents/MacOS/Helios');
const args = process.argv.slice(2);
const open = args.includes('--open');
if (process.platform !== 'darwin') throw Error('Helios.app can only be built on macOS.');
if (args.some(arg => arg !== '--open')) throw Error('Usage: node desktop/build-app.mjs [--open]');

async function exists(path) {
  try { return await lstat(path); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function ownedOutput() {
  const stat = await exists(output);
  if (!stat) return false;
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('Refusing to replace a non-directory or symlink at ' + output);
  const marker = join(output, 'Contents/Resources/app/package.json');
  if (!(await exists(marker))?.isFile()) throw Error('Refusing to replace an app without the Helios build marker.');
  const value = JSON.parse(await readFile(marker, 'utf8'));
  if (value.heliosBuild !== true || value.name !== 'helios-desktop-app') throw Error('Refusing to replace an app without the Helios build marker.');
  return true;
}
async function running() {
  const { stdout } = await run('/bin/ps', ['-axo', 'comm=']);
  return stdout.split('\n').some(command => command.trim() === executable);
}
async function plist(path, key, type, value) {
  try { await run('/usr/libexec/PlistBuddy', ['-c', `Set :${key} ${value}`, path]); }
  catch { await run('/usr/libexec/PlistBuddy', ['-c', `Add :${key} ${type} ${value}`, path]); }
}

await mkdir(dist, { recursive: true });
if (!(await lstat(dist)).isDirectory() || (await lstat(dist)).isSymbolicLink()) throw Error('Refusing a symlink or non-directory ~/Applications.');
const lock = join(dist, '.helios-build.lock');
await mkdir(lock).catch(error => { if (error.code === 'EEXIST') throw Error('Another Helios.app build is in progress.'); throw error; });
let work;
try {
  await ownedOutput();
  if (await running()) {
    if (!open) throw Error('Quit the generated Helios.app before rebuilding it.');
    await run('/usr/bin/open', [output]);
    console.log('Opened the running Helios.app. Quit Helios and rerun this command to build the latest changes.');
  } else {
    await run('python3', [join(repo, 'app/assemble.py'), '--out', join(repo, 'app/dist/index.html')], { cwd: repo });
    const developerTools = await run('/usr/bin/xcode-select', ['-p']).catch(() => null);
    if (developerTools) {
      await run('/bin/bash', [join(repo,'tools/pdf-preview/build.sh')], { cwd: repo, timeout:30_000 })
        .catch(() => { console.warn('Could not build the PDF page renderer. The first-page preview is still available.'); });
    }
    work = await mkdtemp(join(dist, '.helios-build-'));
    const bundle = join(work, 'Helios.app');
    const vendor = join(repo, 'desktop/node_modules/electron/dist/Electron.app');
    await mkdir(bundle);
    // A fresh root avoids cloning the vendor app's File Provider identity and its synthetic FinderInfo.
    await run('/usr/bin/ditto', [join(vendor, 'Contents'), join(bundle, 'Contents')]);
    const quarantine = await run('/usr/bin/xattr', ['-px', 'com.apple.quarantine', vendor]).catch(() => null);
    if (quarantine) await run('/usr/bin/xattr', ['-wx', 'com.apple.quarantine', quarantine.stdout.trim(), bundle]);
    const resources = join(bundle, 'Contents/Resources');
    for (const name of ['LICENSE', 'LICENSES.chromium.html']) {
      const license = join(repo, 'desktop/node_modules/electron/dist', name);
      if ((await exists(license))?.isFile()) await cp(license, join(resources, name));
    }
    const app = join(resources, 'app');
    await mkdir(join(app, 'desktop'), { recursive: true });
    for (const name of ['main.mjs', 'menu.mjs', 'restart.mjs', 'preload.cjs', 'approve.mjs', 'companion.mjs', 'context.mjs', 'dictation.mjs', 'companion', 'native-view.mjs', 'preview-picker.mjs', 'project-preview.mjs', 'project-terminal.mjs', 'remote-brains.mjs', 'startup.mjs', 'startup', 'terminal', 'workspace-import.mjs', 'invisible.mjs']) {
      await cp(join(repo, 'desktop', name), join(app, 'desktop', name), { recursive: true });
    }
    await cp(join(repo, 'app/brand'), join(app, 'app/brand'), { recursive: true });
    await mkdir(join(app, 'app/shell'), { recursive: true });
    for (const name of ['20-orb.js', '29-composer-keys.js', '43-remote-brains.js', '06-themes.css']) await cp(join(repo, 'app/shell', name), join(app, 'app/shell', name));
    await writeFile(join(app, 'package.json'), JSON.stringify({ name: 'helios-desktop-app', version: '0.0.0', type: 'module', main: 'desktop/main.mjs', heliosBuild: true }, null, 2) + '\n');
    const helper = join(repo, 'tools/desktop/bin/helios-context');
    const helperStat = await exists(helper);
    if (helperStat?.isFile() && !helperStat.isSymbolicLink()) {
      const destination = join(app, 'tools/desktop/bin/helios-context');
      await mkdir(join(app, 'tools/desktop/bin'), { recursive: true });
      await cp(helper, destination);
      await run('/usr/bin/codesign', ['--force', '--sign', '-', destination]);
    }
    await rename(join(bundle, 'Contents/MacOS/Electron'), join(bundle, 'Contents/MacOS/Helios'));
    const info = join(bundle, 'Contents/Info.plist');
    for (const [key, type, value] of [
      ['CFBundleName', 'string', 'Helios'], ['CFBundleDisplayName', 'string', 'Helios'], ['CFBundleExecutable', 'string', 'Helios'],
      ['CFBundleIdentifier', 'string', 'com.helios.desktop'], ['CFBundleIconFile', 'string', 'helios.icns'],
      ['CFBundleVersion', 'string', '1.0.0'], ['CFBundleShortVersionString', 'string', '0.0.0'],
      ['LSUIElement', 'bool', 'false'], ['LSBackgroundOnly', 'bool', 'false'],
      ['NSMicrophoneUsageDescription', 'string', 'Helios uses the microphone only when you start dictation.'],
      ['NSLocationUsageDescription', 'string', 'Helios uses your location to show the weather where you are.'],
      ['NSLocationWhenInUseUsageDescription', 'string', 'Helios uses your location to show the weather where you are.'],
    ]) await plist(info, key, type, value);
    await plist(info,'CFBundleDocumentTypes','array','');
    await plist(info,'CFBundleDocumentTypes:0','dict','');
    await plist(info,'CFBundleDocumentTypes:0:CFBundleTypeName','string','Project folder');
    await plist(info,'CFBundleDocumentTypes:0:CFBundleTypeRole','string','Viewer');
    await plist(info,'CFBundleDocumentTypes:0:LSHandlerRank','string','Alternate');
    await plist(info,'CFBundleDocumentTypes:0:LSItemContentTypes','array','');
    await plist(info,'CFBundleDocumentTypes:0:LSItemContentTypes:0','string','public.folder');
    await cp(join(repo, 'app/brand/helios.icns'), join(resources, 'helios.icns'));
    for (const name of ['com.apple.FinderInfo', 'com.apple.ResourceFork']) await run('/usr/bin/xattr', ['-r', '-d', name, bundle]).catch(() => {});
    for (const name of ['com.apple.FinderInfo', 'com.apple.ResourceFork']) await run('/usr/bin/xattr', ['-d', name, bundle]).catch(() => {});
    await run('/usr/bin/codesign', ['--force', '--deep', '--strip-disallowed-xattrs', '--sign', '-', bundle]);
    for (const name of ['com.apple.FinderInfo', 'com.apple.ResourceFork']) await run('/usr/bin/xattr', ['-d', name, bundle]).catch(() => {});
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
    if (await running()) throw Error('Quit the generated Helios.app before rebuilding it.');
    const previous = join(work, 'previous.app');
    const replace = await ownedOutput();
    if (replace) await rename(output, previous);
    try { await rename(bundle, output); }
    catch (error) { if (replace) await rename(previous, output); throw error; }
    console.log('Built ' + output);
    if (open) await run('/usr/bin/open', [output]);
  }
} finally {
  if (work) await rm(work, { recursive: true, force: true });
  await rm(lock, { recursive: true, force: true });
}
