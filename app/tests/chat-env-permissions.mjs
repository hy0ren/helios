#!/usr/bin/env node
/* Environment / Folder / Git Branch bar and Local Permissions across regular chats, project windows, and Settings.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/chat-env-permissions.mjs */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { Caps } from '../../brain/src/caps.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { createAgents } from '../../brain/src/agents.ts';
import { createCity } from '../../brain/src/city.ts';
import { startServer } from '../../brain/src/server.ts';
import { createChatService } from '../../brain/src/chat.ts';
import { createHarness } from '../../brain/src/harness/session.ts';
import { createDispatcher } from '../../brain/src/harness/dispatch.ts';
import { check } from '../../brain/src/harness/permissions.ts';
import { uploadPdfFixture } from './fixtures/upload-pdf.mjs';
import { uploadZipFixture } from './fixtures/upload-zip.mjs';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);

const dir = await mkdtemp(join(tmpdir(), 'helios-chat-env-perm-'));
const appDir = join(dir, 'app');
assert.equal(spawnSync('python3', ['app/assemble.py', '--out', join(appDir, 'index.html')]).status, 0);

const vault = new Vault(join(dir, 'vault'));
await vault.ensureLayout();
const index = new Index(':memory:'), log = new EventLog(vault);
await index.rebuild(vault, log);

const checkoutsRoot = join(dir, 'GitHub');
const offlineCheckouts = checkoutsRoot + '.nosync';
await mkdir(offlineCheckouts);
await symlink(offlineCheckouts, checkoutsRoot);
const repoDir = join(checkoutsRoot, 'my-repo');
await mkdir(repoDir);
await mkdir(join(checkoutsRoot, 'plain-folder'));
await symlink(vault.root, join(checkoutsRoot, 'private-link'));
const git = (...args) => execFileSync('git', args, { cwd: repoDir, env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@example.com' } }).toString('utf8').trim();
git('init', '-b', 'main');
await writeFile(join(repoDir, 'README.md'), 'hello\n');
git('add', 'README.md');
git('commit', '-m', 'init');
const realRepoDir = await realpath(repoDir);
await symlink(realRepoDir, join(checkoutsRoot, 'linked-checkout'));

const granted = join(dir, 'granted');
await mkdir(granted);
const realGranted = await realpath(granted);
const grants = { covers: async cwd => cwd === realGranted };

const local = async function* () {
  yield { kind: 'text', text: 'Chat reply' };
  yield { kind: 'done' };
};
const chat = createChatService({
  vault, index, caps: new Caps(dir), dataDir: dir,
  models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true, local,
  claude: async function* () { yield* local(); },
  ground: async () => ({ passages: [], block: '' }),
});

const backend = config => ({
  async *turn(_history, text) {
    yield { t: 'text', v: `${config.backend}:${config.mode}:${text}` };
  },
  close() {},
});
const tools = [];
const runTool = createDispatcher({
  tools,
  permissions: { check: async (tool, input, c) => check(tool, input, { mode: c.mode, rules: { allow: [], deny: [] } }) },
});
const dataDir = join(dir, 'data');
await mkdir(dataDir, { mode: 0o700 });
const harness = await createHarness({ vault, index, log, dataDir, backendFactory: backend, runTool, grants, checkoutsRoot, homeDir: dir });
const city = createCity({ vault, log, agents: createAgents({ vault, log }), jobs: () => [], nextRun: () => null });
const server = await startServer({
  config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] },
  vault, index, log, policy: createPolicy(log), appDir, chat, city, harness, probe: async () => true,
});

let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  const lv = ['low', 'medium', 'high', 'xhigh', 'max'];
  await page.route('**/api/models/capabilities', r => r.fulfill({ json: { claude: { levels: lv, fast: null }, codex: { levels: lv, ultra: true, fast: '1.5x speed' }, free: { levels: lv.slice(0, 3) }, local: { levels: [], thinking: true } } }));
  await page.route('**/api/agent-models', r => r.fulfill({ json: { claude: { models: [{ id: 'sonnet', label: 'Sonnet' }] }, codex: { models: [{ id: 'gpt-project', label: 'gpt-project' }] } } }));

  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });

  const checkoutsUrl = server.url + '/api/harness/projects/local-checkouts';
  assert.equal((await fetch(checkoutsUrl)).status, 401);
  await page.goto(server.url);
  await page.locator('.signin-go').click();
  await page.locator('.signin').waitFor({ state: 'detached' });
  await page.evaluate(() => Helios.navigate('chats', 'start'));

  const win = page.locator('.ws-win.focus');
  const targetBtn = win.locator('.ws-env-target');
  const folderBtn = win.locator('.ws-env-folder');
  const branchBtn = win.locator('.ws-env-branch');
  const permBtn = win.locator('.ws-env-perm');
  await targetBtn.waitFor();

  // 1. Regular chat shows This Computer, Select folder, and Default (branch hidden, perm muted until folder picked).
  assert.match(await targetBtn.innerText(), /This Computer/);
  assert.match(await folderBtn.innerText(), /Select folder/);
  assert.equal(await branchBtn.isVisible(), false);
  assert.match(await permBtn.innerText(), /Default/);
  assert.equal(await permBtn.evaluate(el => el.classList.contains('is-muted')), true);

  // Switching to Chat only hides folder and Local Permissions; switching back restores them.
  await targetBtn.click();
  await page.locator('.menu').getByRole('menuitemradio', { name: /Chat only/ }).click();
  assert.equal(await folderBtn.isVisible(), false);
  assert.equal(await permBtn.isVisible(), false);
  await targetBtn.click();
  await page.locator('.menu').getByRole('menuitemradio', { name: /This Computer/ }).click();
  assert.equal(await folderBtn.isVisible(), true);
  assert.equal(await permBtn.isVisible(), true);

  // 2. Local Permissions popover shows all 6 modes + "From settings" badge on Default.
  await permBtn.click();
  const menu = page.locator('.menu.perm-menu');
  await menu.waitFor();
  assert.match(await menu.locator('.cm-sub').innerText(), /Local Permissions/);
  for (const label of ['Request Review', 'Default', 'Auto', 'Turbo', 'Accept edits', 'Plan only']) {
    await menu.getByRole('menuitemradio', { name: new RegExp(label) }).waitFor();
  }
  const defaultItem = menu.getByRole('menuitemradio', { name: /Default/ });
  assert.match(await defaultItem.locator('.mi-badge').innerText(), /From settings/);
  assert.equal(await defaultItem.locator('.mi-badge-info').count(), 1);

  // Pick Auto in regular chat.
  await menu.getByRole('menuitemradio', { name: /Auto/ }).click();
  await menu.waitFor({ state: 'detached' });
  assert.match(await permBtn.innerText(), /Auto/);

  // The browser can pick a folder before it has ever been opened, including in a narrow chat.
  await page.setViewportSize({ width: 390, height: 900 });
  await win.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder…' }).click();
  const dlg = page.locator('dialog.dlg');
  await dlg.waitFor();
  await dlg.getByRole('searchbox', { name: 'Search folders' }).fill('my-repo');
  await dlg.getByRole('listbox', { name: 'Folders' }).getByRole('option', { name: /my-repo/ }).first().click();
  assert.equal(await dlg.getByLabel('Folder path').inputValue(), repoDir, 'the box shows the path through the GitHub link');
  await dlg.locator('button[type="submit"]').click();
  await dlg.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await branchBtn.waitFor();
  assert.match(await folderBtn.innerText(), /my-repo/);
  assert.match(await branchBtn.innerText(), /main/);
  assert.equal(await permBtn.evaluate(el => el.classList.contains('is-muted')), false);

  // 4. Sending in regular chat with a folder selected creates a harness session with mode 'auto' and opens it.
  await win.locator('textarea').fill('Hello folder');
  await win.locator('textarea').press('Enter');
  await win.locator('[data-ws-reply]', { hasText: ':auto:Hello folder' }).waitFor();

  const sessions = await page.evaluate(() => Helios.call('GET', '/api/harness/sessions'));
  const session = sessions.find(s => s.cwd === realRepoDir);
  assert.ok(session, 'harness session created for selected folder');
  assert.equal(session.mode, 'auto');
  await page.waitForFunction(id=>Helios.current.page===id && Helios.workspace.projects().some(project=>project.id===id),session.id);

  // A project mention inserts the saved checkout path without switching the session.
  const composer = win.getByRole('textbox', { name: 'Message' });
  const formatting = win.getByRole('toolbar', {name:'Message formatting'});
  await composer.fill('A release note');
  await composer.evaluate(input => input.setSelectionRange(2,9));
  await formatting.getByRole('button',{name:'Bold',exact:true}).focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await formatting.getByRole('button',{name:'Italic',exact:true}).evaluate(button=>document.activeElement===button),true);
  await page.keyboard.press('Space');
  assert.equal(await composer.inputValue(),'A _release_ note');
  await composer.press(process.platform==='darwin'?'Meta+Shift+i':'Control+Shift+i');
  assert.equal(await composer.inputValue(),'A release note');
  await composer.press(process.platform==='darwin'?'Meta+Shift+b':'Control+Shift+b');
  assert.equal(await composer.inputValue(),'A **release** note');
  const previewButton=win.getByRole('button',{name:'Preview Markdown',exact:true});
  await previewButton.press('Enter');
  const draftPreview=win.getByRole('region',{name:'Markdown preview',exact:true});
  await draftPreview.locator('strong').getByText('release',{exact:true}).waitFor();
  await composer.fill('Check README.md');
  await composer.evaluate(input=>input.setSelectionRange(6,input.value.length));
  await formatting.getByRole('button',{name:'Inline code',exact:true}).click();
  await draftPreview.locator('code').getByText('README.md',{exact:true}).waitFor();
  await composer.press(process.platform==='darwin'?'Meta+z':'Control+z');
  assert.equal(await composer.inputValue(),'Check README.md');
  await draftPreview.locator('code').waitFor({state:'detached'});
  await previewButton.press('Space');
  await draftPreview.waitFor({state:'hidden'});
  assert.equal(await previewButton.evaluate(button=>button.closest('ui-collapsible').api.setOpen(true)),true);
  await draftPreview.getByText('Check README.md',{exact:true}).waitFor();
  await previewButton.press('Space');
  await draftPreview.waitFor({state:'hidden'});
  for(const [before,after] of [
    ['- First','- First\n- '], ['  9. Previous','  9. Previous\n  10. '], ['- [x] Done','- [x] Done\n- [ ] '],
    ['> A quote','> A quote\n> '], ['- First\n- ','- First\n'], ['```js\n  call();','```js\n  call();\n  '],
    ['```js\n  call();\n```','```js\n  call();\n```\n'], ['Plain text','Plain text\n'],
  ]) {
    await composer.fill(before);
    await composer.press('Shift+Enter');
    assert.equal(await composer.inputValue(),after);
  }
  await composer.fill('- Undo the continuation');
  await composer.press('Shift+Enter');
  await composer.press(process.platform==='darwin'?'Meta+z':'Control+z');
  assert.equal(await composer.inputValue(),'- Undo the continuation');
  await composer.fill('- Parent\n- Child');
  await composer.press('Tab');
  assert.equal(await composer.inputValue(),'- Parent\n  - Child');
  await composer.press('Shift+Tab');
  assert.equal(await composer.inputValue(),'- Parent\n- Child');
  await composer.fill('10. Parent\n11. Child');
  await composer.press('Tab');
  assert.equal(await composer.inputValue(),'10. Parent\n    11. Child');
  await composer.press('Shift+Tab');
  assert.equal(await composer.inputValue(),'10. Parent\n11. Child');
  await composer.fill('```js\nfirst();\nsecond();\n```');
  await composer.evaluate(input=>input.setSelectionRange(6,input.value.lastIndexOf('\n')));
  await composer.press('Tab');
  assert.equal(await composer.inputValue(),'```js\n  first();\n  second();\n```');
  await composer.press('Shift+Tab');
  assert.equal(await composer.inputValue(),'```js\nfirst();\nsecond();\n```');
  await composer.press('Escape');
  await composer.press('Tab');
  assert.equal(await composer.evaluate(input=>document.activeElement===input),false);
  await composer.fill('Use @my-repo');
  const projectMention = win.getByRole('option', { name: 'Project my-repo', exact: true });
  await projectMention.waitFor();
  await composer.press('Tab');
  assert.equal(await composer.inputValue(), 'Use `'+realRepoDir+'` ');
  assert.equal(harness.get(session.id).cwd, realRepoDir);
  await composer.fill('');

  // In a browser, linking a folder uses the Brain's Finder-style picker: search finds a folder anywhere below the one in view.
  await win.getByRole('button', { name: 'Link files, folders, browser, or Drive' }).click();
  await page.getByRole('menuitem', { name: /Link folder/ }).click();
  const attachFolder = page.getByRole('dialog', { name: 'Choose folder' });
  const attachList = attachFolder.getByRole('listbox', { name: 'Folders' });
  await attachList.getByRole('option').first().waitFor();
  const homeRows = await attachList.getByRole('option').allInnerTexts();
  assert.ok(!homeRows.some(t => /^(vault|data)\b/.test(t)), 'the vault and brain data never show in the picker: ' + homeRows);
  await attachFolder.getByRole('searchbox', { name: 'Search folders' }).fill('my-re');
  await attachList.getByRole('option', { name: /my-repo/ }).click();
  assert.equal(await attachFolder.getByLabel('Folder path').inputValue(), repoDir);
  await attachFolder.getByRole('button', { name: 'Select folder' }).click();
  const folderChip = win.locator('.ws-link-chip', { hasText: 'my-repo' });
  await folderChip.waitFor();
  assert.equal(await folderChip.getAttribute('title'), realRepoDir);
  const sendEndpoint = url=>url.pathname.endsWith(`/sessions/${session.id}/messages`);
  await page.route(sendEndpoint,route=>route.fulfill({ status:400, json:{error:'Fixture attachment send rejected'} }),{times:1});
  await composer.fill('Retry with this folder');
  await composer.press('Enter');
  await page.getByText('Fixture attachment send rejected',{exact:true}).waitFor();
  await folderChip.waitFor();
  assert.equal(await composer.inputValue(),'Retry with this folder');
  await folderChip.getByRole('button', { name: 'Remove my-repo' }).click();
  await composer.fill('');

  const attachmentEndpoint = `/api/harness/sessions/${session.id}/attachments`;
  const fileInput = win.locator('.ws-dock input[type="file"]:not([accept])');
  let uploadRequests=0, reconnect=false;
  const uploadPath=url=>url.pathname===attachmentEndpoint;
  const retryHandler=async route=>{
    if(route.request().method()!=='POST')return route.continue();
    uploadRequests++;
    if(reconnect)return route.continue();
    if(uploadRequests===1)assert.equal((await route.fetch()).status(),201);
    await route.abort('internetdisconnected');
  };
  await page.route(uploadPath,retryHandler);
  await fileInput.setInputFiles({name:'retry.pdf',mimeType:'application/pdf',buffer:uploadPdfFixture()});
  await win.getByRole('status').filter({hasText:'retry.pdf · Waiting to upload'}).waitFor();
  const beforeRetry=harness.events(session.id).length;
  await composer.fill('Keep this offline');
  await composer.press('Enter');
  await page.getByText('Wait for uploads to finish or remove them from the draft.',{exact:true}).waitFor();
  assert.equal(harness.events(session.id).length,beforeRetry);
  await page.reload();
  await win.getByRole('status').filter({hasText:'retry.pdf · Waiting to upload'}).waitFor();
  reconnect=true;
  await page.evaluate(()=>Helios.emit('source',{type:'reconnect'}));
  await win.getByRole('button',{name:'Preview retry.pdf',exact:true}).waitFor();
  assert.equal(await composer.inputValue(),'Keep this offline');
  const retryFiles=await page.evaluate(endpoint=>Helios.call('GET',endpoint),attachmentEndpoint);
  assert.equal(retryFiles.length,1,'a lost response and reload leave one stored upload');
  assert.ok(uploadRequests>=2,'the pending attachment was retried after reloading');
  await win.getByRole('button',{name:'Remove upload retry.pdf',exact:true}).click();
  await page.evaluate(({endpoint,id})=>Helios.call('POST',endpoint+'/'+id+'/remove',{}),{endpoint:attachmentEndpoint,id:retryFiles[0].id});
  await page.unroute(uploadPath,retryHandler);
  await page.route(uploadPath,route=>route.abort('internetdisconnected'),{times:1});
  await fileInput.setInputFiles({name:'remove-this.pdf',mimeType:'application/pdf',buffer:uploadPdfFixture()});
  const pendingFile=win.getByRole('status').filter({hasText:'remove-this.pdf · Waiting to upload'});
  await pendingFile.waitFor();
  await win.getByRole('button',{name:'Remove upload remove-this.pdf',exact:true}).click();
  await pendingFile.waitFor({state:'hidden'});
  await page.evaluate(()=>Helios.emit('source',{type:'reconnect'}));
  assert.deepEqual(await page.evaluate(endpoint=>Helios.call('GET',endpoint),attachmentEndpoint),[]);
  await composer.fill('');
  const uploadGate=Promise.withResolvers();
  await page.route(url=>url.pathname===attachmentEndpoint,async route=>{ await uploadGate.promise; await route.continue(); },{times:1});
  try {
    await fileInput.setInputFiles({ name: 'fixture.pdf', mimeType: 'application/pdf', buffer: uploadPdfFixture() });
    await win.getByRole('status').filter({hasText:'Uploading fixture.pdf'}).waitFor();
    const beforeSend=harness.events(session.id).length;
    await composer.fill('Wait for the file');
    await composer.press('Enter');
    await page.getByText('Wait for the file to finish loading',{exact:true}).waitFor();
    assert.equal(harness.events(session.id).length,beforeSend);
    await composer.fill('');
  } finally { uploadGate.resolve(); }
  const pdfChip=win.getByRole('button',{name:'Preview fixture.pdf',exact:true});
  await pdfChip.waitFor();
  assert.equal(await composer.inputValue(),'','uploads have draft chips rather than editable identifiers');
  const [directUpload]=await page.evaluate(endpoint=>Helios.call('GET',endpoint),attachmentEndpoint);
  assert.equal(directUpload.name,'fixture.pdf');
  const selectedText = 'Selected text fixture\n'+'界'.repeat(40_000)+'\nLast line';
  await fileInput.setInputFiles({ name: 'fixture.txt', mimeType: 'text/plain', buffer: Buffer.from(selectedText) });
  const textChip = win.getByRole('button', { name: /File excerpt.*fixture\.txt/ });
  await textChip.click();
  assert.equal(await win.locator('.ws-excerpt-preview:visible').textContent(),selectedText);
  await page.reload();
  await textChip.waitFor(); await pdfChip.waitFor();
  const stash = `/api/harness/sessions/${session.id}/stashes`;
  const saved = page.waitForResponse(response=>response.url().endsWith(stash) && response.request().method()==='POST' && response.ok());
  await composer.press('Control+s');
  await saved;
  await textChip.waitFor({ state: 'detached' });
  await composer.press('Control+s');
  await textChip.waitFor(); await pdfChip.waitFor();
  await composer.fill('Inspect the excerpt');
  const sentExcerpt = page.waitForRequest(request => request.method()==='POST' && request.url().endsWith(`/sessions/${session.id}/messages`));
  await composer.press('Enter');
  const included=(await sentExcerpt).postDataJSON().text;
  assert.ok(included.includes(`Uploaded file: fixture.pdf\n@upload:${directUpload.id}`));
  assert.match(included, /File excerpt from fixture\.txt\n> Selected text fixture\n> 界{40000}\n> Last line/);
  await win.locator('[data-ws-reply]', { hasText: 'Selected text fixture' }).waitFor();
  await win.getByRole('button',{name:'Open uploaded file fixture.pdf'}).waitFor();
  await page.waitForFunction(id=>Helios.workspace.projects().some(row=>row.id===id&&row.state==='idle'),session.id);
  await composer.press('ArrowUp');
  await pdfChip.waitFor();
  assert.ok(!(await composer.inputValue()).includes('@upload:'));
  await composer.press('ArrowDown');
  await pdfChip.waitFor({state:'detached'});
  assert.equal(await composer.inputValue(),'');
  await composer.press('ArrowUp');
  await pdfChip.waitFor();
  const repeat=page.waitForRequest(request=>request.method()==='POST'&&request.url().endsWith(`/sessions/${session.id}/messages`));
  await composer.press('Enter');
  assert.equal((await repeat).postDataJSON().text,included,'recall preserves the exact wire prompt');
  await page.evaluate(url=>Helios.call('POST',url+'/remove'),attachmentEndpoint+'/'+directUpload.id);

  for (const action of ['drop','paste']) {
    await composer.evaluate((box, action)=>{
      const transfer=new DataTransfer();
      transfer.items.add(new File([new Uint8Array([0,255])],action+'.bin',{type:'application/octet-stream'}));
      const event=action==='drop' ? new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}) :
        new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true});
      box.dispatchEvent(event);
    },action);
    const remove=win.getByRole('button',{name:`Remove upload ${action}.bin`});
    await remove.click();
    const [stored]=await page.evaluate(endpoint=>Helios.call('GET',endpoint),attachmentEndpoint);
    assert.equal(stored.name,action+'.bin');
    await page.evaluate(url=>Helios.call('POST',url+'/remove'),attachmentEndpoint+'/'+stored.id);
  }

  // 5. Project window: env bar shows This Computer, folder, branch, and Local Permissions updates backend mode.
  await branchBtn.waitFor();
  assert.match(await targetBtn.innerText(), /This Computer/);
  assert.match(await folderBtn.innerText(), /my-repo/);
  assert.match(await branchBtn.innerText(), /main/);
  assert.match(await permBtn.innerText(), /Auto/);

  assert.equal((await fetch(server.url+attachmentEndpoint)).status,401);
  const openUploads = async () => {
    await win.getByRole('button', { name: 'Link files, folders, browser, or Drive' }).click();
    await page.getByRole('menuitem', { name: /Project uploads/ }).click();
  };
  await openUploads();
  const uploads=page.getByRole('dialog',{name:'Project uploads'}), data=Buffer.from([0,255,29,12]);
  await page.waitForFunction(()=>document.querySelector('dialog[open] [data-upload-files]')?.disabled===false);
  const uploaded=page.waitForResponse(response=>response.url().endsWith(attachmentEndpoint) && response.request().method()==='POST',{timeout:15_000});
  await uploads.locator('[data-upload-input]').setInputFiles({name:'upload.bin',mimeType:'application/octet-stream',buffer:data});
  const uploadedResponse=await uploaded;
  assert.equal(uploadedResponse.status(),201);
  const downloadButton=uploads.getByRole('button',{name:'Download upload.bin'});
  await downloadButton.waitFor();
  const [upload]=await page.evaluate(endpoint=>Helios.call('GET',endpoint),attachmentEndpoint);
  assert.deepEqual({name:upload.name,size:upload.size},{name:'upload.bin',size:4});
  await page.evaluate(()=>{
    const click=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){
      if(!this.download)return click.call(this);
      window.testDownload={name:this.download,url:this.href};
      HTMLAnchorElement.prototype.click=click;
    };
  });
  await downloadButton.click();
  await page.waitForFunction(()=>window.testDownload?.name==='upload.bin'&&window.testDownload.url.startsWith('blob:'));
  const received=await page.evaluate(async endpoint=>Array.from(new Uint8Array(await (await fetch(endpoint,{headers:Helios.auth.headers(),signal:AbortSignal.timeout(5000)})).arrayBuffer())),attachmentEndpoint+'/'+upload.id);
  assert.deepEqual(received,[...data]);
  console.log('project uploads: stored and downloaded the original bytes');
  await uploads.getByRole('button',{name:'Add upload.bin to draft'}).click();
  await uploads.waitFor({state:'detached'});
  await win.getByRole('button',{name:'Remove upload upload.bin',exact:true}).click();
  assert.equal(await composer.inputValue(),'');
  await openUploads();
  await uploads.getByRole('button',{name:'Remove upload.bin'}).click();
  await downloadButton.waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(endpoint=>Helios.call('GET',endpoint),attachmentEndpoint),[]);
  const previewText='<script>window.uploadPreviewRan=true</script>\nSelected file';
  const wav=Buffer.alloc(844,128);
  for (const [name,offset] of [['RIFF',0],['WAVE',8],['fmt ',12],['data',36]]) wav.write(name,offset);
  wav.writeUInt32LE(wav.length-8,4); wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(8000,24); wav.writeUInt32LE(8000,28); wav.writeUInt16LE(1,32); wav.writeUInt16LE(8,34);
  wav.writeUInt32LE(wav.length-44,40);
  await page.waitForFunction(()=>document.querySelector('dialog[open] [data-upload-files]')?.disabled===false);
  await uploads.locator('[data-upload-input]').setInputFiles([
    {name:'preview.html',mimeType:'text/html',buffer:Buffer.from(previewText)},
    {name:'preview.wav',mimeType:'audio/wav',buffer:wav},
    {name:'preview.zip',mimeType:'application/zip',buffer:uploadZipFixture([
      'README.txt','notes/<sample>.txt','notes/figures/example.png','empty/','../unsafe.txt','/absolute.txt',
      ...Array.from({length:121},(_,index)=>`many/${String(index).padStart(3,'0')}.txt`),
    ])},
    {name:'broken.zip',mimeType:'application/zip',buffer:Buffer.from('Not a ZIP')},
    ...(process.platform==='darwin' ? [{name:'preview.pdf',mimeType:'application/pdf',buffer:uploadPdfFixture()}] : []),
  ]);
  const preview=page.getByRole('dialog',{name:'File preview',exact:true});
  await uploads.getByRole('button',{name:'Preview preview.html'}).click();
  const plain=preview.locator('pre'); await plain.waitFor();
  assert.equal(await plain.textContent(),previewText);
  assert.equal(await preview.locator('script').count(),0);
  assert.equal(await page.evaluate(()=>window.uploadPreviewRan),undefined);
  await preview.getByRole('button',{name:'Close',exact:true}).click();
  await preview.waitFor({state:'detached'});
  await uploads.getByRole('button',{name:'Preview preview.wav'}).click();
  await page.waitForFunction(()=>document.querySelector('dialog[open] audio')?.readyState>=1);
  await preview.getByRole('button',{name:'Close',exact:true}).click();
  await preview.waitFor({state:'detached'});
  await uploads.getByRole('button',{name:'Preview preview.zip'}).click();
  await preview.getByText('README.txt',{exact:true}).waitFor();
  assert.equal(await preview.getByText(/unsafe\.txt|absolute\.txt/).count(),0);
  await preview.getByRole('button',{name:'Open notes',exact:true}).click();
  await preview.getByText('<sample>.txt',{exact:true}).waitFor();
  assert.equal(await preview.locator('sample').count(),0);
  await preview.getByRole('button',{name:'Open figures',exact:true}).click();
  await preview.getByText('example.png',{exact:true}).waitFor();
  await preview.getByRole('navigation',{name:'Archive folders'}).getByRole('button',{name:'Archive root'}).click();
  await preview.getByRole('button',{name:'Open empty',exact:true}).click();
  await preview.getByText('This folder is empty.',{exact:true}).waitFor();
  await preview.getByRole('navigation',{name:'Archive folders'}).getByRole('button',{name:'Archive root'}).click();
  await preview.getByRole('button',{name:'Open many',exact:true}).click();
  await preview.getByRole('button',{name:'Next entries'}).click();
  await preview.getByText('120.txt',{exact:true}).waitFor();
  await preview.getByRole('button',{name:'Close',exact:true}).click();
  await preview.waitFor({state:'detached'});
  await uploads.getByRole('button',{name:'Preview broken.zip'}).click();
  await preview.getByRole('status').filter({hasText:/ZIP/i}).waitFor();
  await preview.getByRole('button',{name:'Close',exact:true}).click();
  await preview.waitFor({state:'detached'});
  if(process.platform==='darwin'){
    const paged=existsSync(process.env.HELIOS_PDF_RENDERER || new URL('../../tools/pdf-preview/bin/helios-pdf-preview',import.meta.url));
    await uploads.getByRole('button',{name:'Preview preview.pdf'}).click();
    const firstLabel=paged ? 'preview.pdf (page 1 of 2)' : 'preview.pdf (first page)';
    await preview.getByRole('img',{name:firstLabel,exact:true}).waitFor();
    await page.waitForFunction(label=>Array.from(document.querySelectorAll('dialog[open] img')).some(img=>img.alt===label&&img.naturalWidth>img.naturalHeight),firstLabel);
    if(paged){
      const pager=preview.getByRole('group',{name:'PDF pages'});
      const previous=pager.getByRole('button',{name:'Previous page'}), next=pager.getByRole('button',{name:'Next page'});
      assert.equal(await previous.isDisabled(),true);
      await next.click();
      await pager.getByText('Page 2 of 2',{exact:true}).waitFor();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('dialog[open] img')).some(img=>img.alt==='preview.pdf (page 2 of 2)'&&img.naturalHeight>img.naturalWidth));
      assert.equal(await next.isDisabled(),true);
      await previous.click();
      await pager.getByText('Page 1 of 2',{exact:true}).waitFor();
    }else assert.equal(await preview.getByRole('group',{name:'PDF pages'}).count(),0);
    await preview.getByRole('button',{name:'Close',exact:true}).click();
    await preview.waitFor({state:'detached'});
  }
  await uploads.getByRole('button',{name:'Close',exact:true}).click();

  await permBtn.click();
  await menu.waitFor();
  await menu.getByRole('menuitemradio', { name: /Request Review/ }).click();
  await menu.waitFor({ state: 'detached' });
  await permBtn.filter({ hasText: 'Request Review' }).waitFor();
  assert.equal((await page.evaluate(id => Helios.call('GET', `/api/harness/sessions/${id}`), session.id)).mode, 'review');

  await permBtn.click();
  await menu.waitFor();
  await menu.getByRole('menuitemradio', { name: /Turbo/ }).click();
  await menu.waitFor({ state: 'detached' });
  await permBtn.filter({ hasText: 'Turbo' }).waitFor();
  assert.equal((await page.evaluate(id => Helios.call('GET', `/api/harness/sessions/${id}`), session.id)).mode, 'turbo');

  // 6. External harness session (Cursor) hides Local Permissions ([data-wp="mode"] count === 0).
  const cursorSession = await page.evaluate(cwd => Helios.call('POST', '/api/harness/sessions', { cwd, backend: 'Cursor', mode: 'default' }), realGranted);
  await page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'tab'), cursorSession.id);
  const cursorWin = page.locator('.ws-win.focus');
  await cursorWin.locator('.ws-head', { hasText: 'Cursor' }).waitFor();
  assert.equal(await cursorWin.locator('[data-wp="mode"]').count(), 0);
  assert.equal(await cursorWin.locator('.ws-env-perm').isVisible(), false);

  // 7. Settings -> Default local permissions updates new chats and moves "From settings" badge.
  await page.evaluate(() => Helios.navigate('settings', 'general'));
  const permSelect = page.locator('[data-set="p:localPermissions"]');
  await permSelect.waitFor();
  await permSelect.selectOption('auto');
  await page.evaluate(() => Helios.navigate('chats', 'start'));
  await page.evaluate(() => Helios.workspace.newTab());
  const newWin = page.locator('.ws-win.focus');
  assert.match(await newWin.locator('.ws-env-perm').innerText(), /Auto/);
  await newWin.locator('.ws-env-perm').click();
  await menu.waitFor();
  assert.match(await menu.getByRole('menuitemradio', { name: /Auto/ }).locator('.mi-badge').innerText(), /From settings/);
  assert.equal(await menu.getByRole('menuitemradio', { name: /Default/ }).locator('.mi-badge').count(), 0);
  await page.keyboard.press('Escape');

  await newWin.locator('.ws-env-folder').click();
  await page.locator('.menu').getByRole('menuitemradio', { name: /my-repo/ }).click();
  await newWin.locator('.ws-env-branch').waitFor();
  await newWin.locator('.ws-env-branch').click();
  await page.locator('.menu').getByRole('menuitem', { name: /Switch branch in folder/ }).click();
  const branchDlg = page.getByRole('dialog', { name: 'Switch Git branch' });
  await branchDlg.waitFor();
  await page.keyboard.press('Escape');
  await branchDlg.waitFor({ state: 'detached' });

  const sessionsBeforeChooser = harness.list().length;
  assert.equal(await page.evaluate(() => Helios.commands.run('open-project-folder')),true);
  const projectDialog = page.getByRole('dialog', { name: 'New project' });
  const checkoutDialog = page.getByRole('dialog', { name: 'Choose folder' });
  const hostList = checkoutDialog.getByRole('listbox', { name: 'Folders' });
  const row = name => hostList.getByRole('option').filter({ has: page.locator('.ws-fp-name', { hasText: new RegExp('^' + name + '$') }) });
  const pathInput = checkoutDialog.getByLabel('Folder path');
  const goToPath = checkoutDialog.getByRole('button',{name:'Go to folder',exact:true});
  await row('GitHub').waitFor();
  let finishFolder;
  const folderLoading = new Promise(resolve=>{ finishFolder=resolve; });
  await page.route(url=>url.pathname.endsWith('/projects/folders') && url.searchParams.get('path')===join(checkoutsRoot,'plain-folder'),async route=>{
    await folderLoading;
    await route.continue();
  },{times:1});
  await pathInput.fill('~/GitHub/plain-folder');
  await goToPath.press('Space');
  try {
    assert.equal(await checkoutDialog.getByRole('button',{name:'Select folder',exact:true}).isDisabled(),true);
    assert.equal(await hostList.getAttribute('aria-busy'),'true');
  } finally { finishFolder(); }
  await checkoutDialog.locator('.ws-fp-crumb[aria-current]',{hasText:'plain-folder'}).waitFor();
  assert.equal(await pathInput.inputValue(),join(checkoutsRoot,'plain-folder'));
  await pathInput.fill(dataDir);
  await goToPath.click();
  await checkoutDialog.getByRole('alert').getByText('That folder is not available here').waitFor();
  assert.equal(await pathInput.inputValue(),dataDir,'a failed browse preserves the entered path');
  await checkoutDialog.getByRole('navigation',{name:'Places'}).getByRole('button',{name:'Home',exact:true}).click();
  await row('GitHub').dblclick();
  await checkoutDialog.locator('.ws-fp-crumb[aria-current]', { hasText: 'GitHub' }).waitFor();
  await row('plain-folder').waitFor();
  assert.equal(await hostList.getByRole('option', { name: /private-link/ }).count(), 0, 'a link into the vault is hidden');
  await hostList.focus();
  await page.keyboard.press('ArrowLeft');
  await checkoutDialog.locator('.ws-fp-crumb[aria-current]', { hasText: 'Home' }).waitFor();
  await row('GitHub').waitFor();
  await hostList.focus();
  await page.keyboard.press('Home');
  await page.keyboard.type('gith');
  await page.waitForFunction(() => document.querySelector('dialog[open] [name="path"]')?.value.endsWith('/GitHub'));
  await page.keyboard.press('ArrowRight');
  await checkoutDialog.locator('.ws-fp-crumb[aria-current]', { hasText: 'GitHub' }).waitFor();
  await row('my-repo').waitFor();
  await checkoutDialog.getByRole('searchbox', { name: 'Search folders' }).focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await hostList.getByRole('option', { selected: true }).evaluate(el => el === document.activeElement), true, 'Down from search lands on the first folder');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('name')), 'q', 'Up from the first folder returns to search');
  await hostList.focus();
  await page.keyboard.press('ArrowLeft');
  await checkoutDialog.locator('.ws-fp-crumb[aria-current]', { hasText: 'Home' }).waitFor();
  await row('GitHub').getByRole('button', { name: 'Open GitHub' }).click();
  await row('my-repo').first().click();
  await checkoutDialog.getByRole('button', { name: 'Select folder' }).click();
  await checkoutDialog.waitFor({ state: 'detached' });
  await page.waitForFunction(path=>document.querySelector('dialog[open] [name="cwd"]')?.value===path,realRepoDir);
  assert.equal(harness.list().length, sessionsBeforeChooser, 'choosing a folder does not create a session');
  await projectDialog.getByRole('button', { name: 'Cancel' }).click();

  await page.evaluate(() => Helios.workspace.newProject());
  const projectCheckout = projectDialog.getByRole('combobox', { name: 'Git checkouts on this Brain' });
  await projectCheckout.getByRole('option', { name: 'my-repo', exact: true }).waitFor({ state: 'attached' });
  assert.equal(await projectCheckout.locator('option').count(), 2, 'plain folders and symbolic links are excluded');
  await projectCheckout.selectOption(realRepoDir);
  const projectPath = projectDialog.getByLabel('Folder', { exact: true });
  assert.equal(await projectPath.inputValue(), realRepoDir);
  await projectPath.fill(realGranted);
  assert.equal(await projectCheckout.inputValue(), '', 'typing a different path clears the checkout choice');
  await projectDialog.getByRole('button', { name: 'Cancel' }).click();

  await page.evaluate(path => {
    let calls = 0;
    window.heliosDesktop = { chooseProjectFolder: async () => ++calls === 1 ? { ok: true } : { ok: true, path } };
    Helios.workspace.pickFolder(picked => { window.fixturePickedFolder = picked; });
  }, realGranted);
  try {
    await checkoutDialog.getByRole('listbox', { name: 'Folders' }).waitFor();
    const nativeBrowse = checkoutDialog.getByRole('button', { name: 'Browse on this Mac' });
    await nativeBrowse.click();
    assert.equal(await checkoutDialog.isVisible(), true, 'canceling the native picker keeps the checkout picker open');
    await nativeBrowse.click();
    await page.waitForFunction(path => window.fixturePickedFolder === path, realGranted);
    await checkoutDialog.waitFor({ state: 'detached' });
  } finally {
    await page.evaluate(() => { delete window.heliosDesktop; delete window.fixturePickedFolder; });
  }

  assert.deepEqual(errors, []);
  console.log('PASS chat-env-permissions');
} finally {
  await browser?.close();
  await server.close();
  await harness.close();
  await rm(dir, { recursive: true, force: true });
}
