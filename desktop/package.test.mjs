import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile), repo = resolve(import.meta.dirname, '..');
let electron;
for (const path of [process.env.PLAYWRIGHT_MODULE, join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { electron = (await import(pathToFileURL(path).href))._electron; if (electron) break; } catch {}
}
assert(electron, 'Playwright required');
const work = await realpath(await mkdtemp(join(tmpdir(), 'h-package-')));
const home = join(work, 'home'), socket = join(work, 'b.sock');
await mkdir(home);
const env = { ...process.env, HOME: home, HELIOS_VAULT: join(work, 'vault'), HELIOS_SOCKET: socket,
  HELIOS_KNOWLEDGE_DIR: join(work, 'knowledge'), HELIOS_CONNECTORS_DISABLED: '1', HELIOS_TEST_NO_EXTERNAL: '1',
  HELIOS_TEST_COMPANION: '0', ELECTRON_USER_DATA: join(work, 'user-data') };
const bundle = join(home, 'Applications/Helios.app'), resources = join(bundle, 'Contents/Resources');
const executable = join(bundle, 'Contents/MacOS/Helios');
const vendor = join(repo, 'desktop/node_modules/electron/dist/Electron.app/Contents/Info.plist');
const original = await readFile(vendor);
const project = 'chat-'+'a'.repeat(36), pullRoute = '/api/harness/sessions/'+project+'/pull/';
const comment = {provider:'gitlab',link:'https://gitlab.com/fixture/demo/-/merge_requests/2',revision:'fixture-revision',body:'Fixture comment'};
const posted = [];
const resolutions = [];
const clone = {repository:'fixture/project',parent:work,requestId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'};
let completeClone;
const server = createServer(async(req, res) => {
  const cloneRoute=/^\/api\/harness\/projects\/(preview|submit|cancel)-clone$/.exec(req.url);
  if(req.method==='POST'&&cloneRoute){
    let body='';
    for await(const chunk of req)body+=chunk;
    const input=JSON.parse(body), action=cloneRoute[1];
    res.setHeader('content-type','application/json');
    if(action==='preview')return res.end(JSON.stringify({...input,path:join(work,'project'),revision:'a'.repeat(64),cancellable:true}));
    if(action==='submit'){
      assert.equal(req.headers['x-helios-approver'],'desktop');
      assert.deepEqual(input,{...clone,revision:'a'.repeat(64)});
      await new Promise(resolve=>{completeClone=resolve;});
      return res.end(JSON.stringify({cancelled:true}));
    }
    assert.deepEqual(input,{requestId:clone.requestId});
    completeClone?.();
    return res.end(JSON.stringify({requested:!!completeClone}));
  }
  const updating=req.url===pullRoute+'submit-hosted-resolution';
  if(req.method==='POST'&&(updating||req.url===pullRoute+'preview-hosted-resolution')){
    let body='';
    for await(const chunk of req)body+=chunk;
    const input=JSON.parse(body);
    if(updating)resolutions.push({input,approver:req.headers['x-helios-approver']});
    return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(updating?{resolved:input.resolved}:
      {...input,context:'Fixture reviewer',fingerprint:'f'.repeat(64)}));
  }
  const submitting=req.url===pullRoute+'submit-hosted-comment';
  if(req.method==='POST'&&(submitting||req.url===pullRoute+'preview-hosted-comment')){
    let body='';
    for await(const chunk of req)body+=chunk;
    const input=JSON.parse(body);
    if(submitting)posted.push({input,approver:req.headers['x-helios-approver']});
    const preview={...comment,...(input.reply?{reply:input.reply,replyContext:'Fixture reviewer · readme.md:3'}:{}),
      ...(input.inline?{inline:input.inline,inlineContext:'readme.md:3\n+example'}:{})};
    return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(submitting?{id:55}:preview));
  }
  res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Helios package fixture</title><p>Isolated package fixture</p>');
});
let app;
try {
  await mkdir(bundle, { recursive: true });
  await writeFile(join(bundle, 'fixture.txt'), 'Keep this unowned app');
  await assert.rejects(run(process.execPath, [join(repo, 'desktop/build-app.mjs')], { cwd: repo, env, timeout: 10000 }), error => /without the Helios build marker/.test(error.stderr));
  assert.equal(await readFile(join(bundle, 'fixture.txt'), 'utf8'), 'Keep this unowned app');
  await rm(bundle, { recursive: true });
  const target = join(work, 'untouched'); await mkdir(target);
  await writeFile(join(target, 'fixture.txt'), 'Keep the symlink target');
  await symlink(target, bundle);
  await assert.rejects(run(process.execPath, [join(repo, 'desktop/build-app.mjs')], { cwd: repo, env, timeout: 10000 }), error => /non-directory or symlink/.test(error.stderr));
  assert.equal(await readFile(join(target, 'fixture.txt'), 'utf8'), 'Keep the symlink target');
  await rm(bundle);
  await run(process.execPath, [join(repo, 'desktop/build-app.mjs')], { cwd: repo, env, timeout: 120000 });
  assert.deepEqual(await readFile(vendor), original, 'vendor Electron bundle stays unchanged');
  assert((await stat(join(repo, 'desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'))).isFile());
  const info = join(bundle, 'Contents/Info.plist');
  for (const [key, expected] of [
    ['CFBundleName', 'Helios'], ['CFBundleDisplayName', 'Helios'], ['CFBundleExecutable', 'Helios'],
    ['CFBundleIdentifier', 'com.helios.desktop'], ['CFBundleIconFile', 'helios.icns'], ['LSUIElement', 'false'], ['LSBackgroundOnly', 'false'],
    ['CFBundleDocumentTypes:0:LSItemContentTypes:0','public.folder'], ['CFBundleDocumentTypes:0:LSHandlerRank','Alternate'],
    ['NSLocationUsageDescription', 'Helios uses your location to show the weather where you are.'], ['NSLocationWhenInUseUsageDescription', 'Helios uses your location to show the weather where you are.'],
  ]) assert.equal((await run('/usr/libexec/PlistBuddy', ['-c', 'Print :' + key, info])).stdout.trim(), expected);
  const manifest = JSON.parse(await readFile(join(resources, 'app/package.json'), 'utf8'));
  assert.equal(manifest.heliosBuild, true); assert.equal(manifest.main, 'desktop/main.mjs');
  assert.deepEqual(await readFile(join(resources, 'app/desktop/workspace-import.mjs')),
    await readFile(join(repo, 'desktop/workspace-import.mjs')));
  for (const path of ['app/brand/helios-app-icon.png', 'app/brand/helios.icns', 'app/brand/helios-tray.png', 'app/shell/20-orb.js', 'app/shell/29-composer-keys.js', 'app/shell/41-tab-order.js', 'app/shell/06-themes.css', 'desktop/menu.mjs', 'desktop/invisible.mjs', 'desktop/restart.mjs', 'desktop/preload.cjs', 'desktop/approve.mjs', 'desktop/companion/index.html', 'desktop/companion/audio.js',
    'desktop/native-view.mjs', 'desktop/preview-picker.mjs', 'desktop/project-preview.mjs', 'desktop/project-terminal.mjs', 'desktop/remote-brains.mjs', 'desktop/startup.mjs', 'desktop/startup/index.html', 'desktop/startup/style.css', 'desktop/startup/ui.js', 'app/shell/43-remote-brains.js', ...['action-output.mjs', 'action-receipts.mjs', 'actions.js', 'actions.mjs', 'history.mjs', 'index.html', 'pane.js', 'preload.cjs', 'private-file.mjs', 'pty.py', 'screen.mjs', 'servers.mjs', 'style.css', 'ui.js'].map(name => 'desktop/terminal/' + name)]) {
    assert.deepEqual(await readFile(join(resources, 'app', path)), await readFile(join(repo, path)), path + ' is self-contained');
  }
  assert.deepEqual(await readFile(join(resources, 'helios.icns')), await readFile(join(repo, 'app/brand/helios.icns')));
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
  await new Promise(ok => server.listen(socket, ok));
  app = await electron.launch({ executablePath: executable, args: [], env });
  const page = await app.firstWindow();
  await page.waitForURL('helios://app/');
  assert.equal(await page.title(), 'Helios package fixture');
  const postComment=(input=comment)=>page.evaluate(({project,input})=>window.heliosDesktop.postHostedComment(project,input),{project,input});
  assert.deepEqual(await postComment(),{ok:false,cancelled:true});
  assert.deepEqual(posted,[]);
  await app.evaluate(()=>{globalThis.__heliosHostedCommentDialog=0;});
  assert.deepEqual(await postComment(),{ok:true,id:55});
  assert.deepEqual(posted,[{input:comment,approver:'desktop'}]);
  const reply={...comment,reply:{thread:'b'.repeat(40),page:2}};
  assert.deepEqual(await postComment(reply),{ok:true,id:55});
  assert.deepEqual(posted[1],{input:reply,approver:'desktop'});
  const inline={...comment,inline:{path:'readme.md',side:'right',line:3,page:1}};
  assert.deepEqual(await postComment(inline),{ok:true,id:55});
  assert.deepEqual(posted[2],{input:inline,approver:'desktop'});
  const resolution={provider:comment.provider,link:comment.link,revision:comment.revision,thread:'b'.repeat(40),page:1,resolved:true};
  const updateDiscussion=()=>page.evaluate(({project,input})=>window.heliosDesktop.updateHostedDiscussion(project,input),{project,input:resolution});
  assert.deepEqual(await updateDiscussion(),{ok:false,cancelled:true});
  assert.deepEqual(resolutions,[]);
  await app.evaluate(()=>{globalThis.__heliosHostedResolutionDialog=0;});
  assert.deepEqual(await updateDiscussion(),{ok:true,resolved:true});
  assert.deepEqual(resolutions,[{input:{...resolution,fingerprint:'f'.repeat(64)},approver:'desktop'}]);
  await app.evaluate(()=>{globalThis.__heliosCloneDialog=0;});
  const cloning=page.evaluate(input=>window.heliosDesktop.cloneProject(input),clone);
  for(let attempt=0;attempt<100&&!completeClone;attempt++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.ok(completeClone,'the approved clone reached the Brain');
  assert.deepEqual(await page.evaluate(id=>window.heliosDesktop.cancelClone(id),clone.requestId),{requested:true});
  assert.deepEqual(await cloning,{ok:true,cancelled:true});
  const identity = await app.evaluate(({ app, nativeImage }) => {
    const icon = nativeImage.createFromPath(process.resourcesPath + '/app/app/brand/helios-app-icon.png');
    return { name: app.getName(), packaged: app.isPackaged, dock: app.dock.isVisible(), executable: app.getPath('exe'),
      userData: app.getPath('userData'), resources: process.resourcesPath, iconEmpty: icon.isEmpty(), iconSize: icon.getSize() };
  });
  assert.equal(identity.name, 'Helios'); assert.equal(identity.packaged, true);
  assert.equal(identity.dock, false, 'the packaged test app stays out of the Dock');
  assert.equal(identity.executable, executable); assert.equal(identity.resources, resources); assert.equal(identity.userData, env.ELECTRON_USER_DATA);
  assert.equal(identity.iconEmpty, false); assert.deepEqual(identity.iconSize, { width: 1024, height: 1024 });
  await assert.rejects(run(process.execPath, [join(repo, 'desktop/build-app.mjs')], { cwd: repo, env, timeout: 10000 }), error => /Quit the generated Helios.app before rebuilding/.test(error.stderr));
  console.log('Packaged Helios OK: native identity, hidden test Dock, self-contained assets, signed bundle, isolated fixture, running-app rebuild guard');
} finally {
  await app?.close();
  server.closeAllConnections();
  if (server.listening) await new Promise(ok => server.close(ok));
  await rm(work, { recursive: true, force: true });
}
