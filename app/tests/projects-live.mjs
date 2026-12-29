#!/usr/bin/env node
/* Projects in live mode against a real brain on a temp vault: the starter projects are folders with Project.md; the
   sidebar and pages come from them; New project makes a folder; checking a step writes Project.md.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/projects-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
const chromium = await loadChromium();
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

const work = await mkdtemp(join(tmpdir(), 'helios-proj-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await freePort();
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const put = async (rel, fm, body = '') => { await mkdir(dirname(join(vault, 'Helios', rel)), { recursive: true });
  await writeFile(join(vault, 'Helios', rel), `---\n${JSON.stringify({ id: rel, sensitivity: 'cloud', source: { kind: 'user', ref: rel }, created: '2026-10-01T00:00:00Z', updated: '2026-10-01T00:00:00Z', ...fm })}\n---\n${body}`); };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });   // a service worker's requests skip page.route
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await addPasskey(cdp);
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.agents.list().length === 16);
  const main = page.locator('#main-scroll');

  await page.waitForFunction(() => Helios.data.list('projects').length === 12);
  assert.ok(await readFile(join(vault, 'Helios/Projects/Posting/Project.md'), 'utf8'));
  const tree = await page.evaluate(() => Helios.sections.find(s => s.id === 'projects').tree.filter(n => n.group).map(g => [g.label, g.items.length]));
  assert.deepEqual(tree, [['Active', 10], ['Past', 2]]);

  await page.evaluate(() => Helios.navigate('projects', 'p-overview'));
  await main.getByText('10 active, 2 past', { exact: false }).waitFor();
  assert.equal(await main.locator('.page-sample').count(), 0, 'Projects is live');

  await main.locator('[data-new-project]').click();
  const dlg = page.locator('dialog[open]');
  await dlg.locator('[name="name"]').fill('Kite');
  await dlg.getByRole('button', { name: 'Add project' }).click();
  await page.waitForFunction(() => Helios.current.page === 'p-kite' && document.querySelector('#main-scroll').textContent.includes('Kite'));
  assert.match(await readFile(join(vault, 'Helios/Projects/Kite/Project.md'), 'utf8'), /stage: Planning/);

  await page.evaluate(() => Helios.call('PATCH', '/api/projects/p-posting', { steps: [['Pick three topics', false], ['Set the cadence', false]] }));
  await page.evaluate(() => Helios.navigate('projects', 'p-posting'));
  const steps = main.locator('.pj-checks input[type=checkbox]');
  await steps.nth(1).waitFor();
  const { promise: firstWrite, resolve: writing } = Promise.withResolvers();
  const { promise: held, resolve: release } = Promise.withResolvers();
  let writes = 0;
  await page.route('**/api/projects/p-posting', async route => {
    if (route.request().method() === 'PATCH' && ++writes === 1) { writing(); await held; }
    await route.continue();
  });
  try {
    await steps.first().check();
    await firstWrite;
    await steps.nth(1).check();
  } finally { release(); }
  await page.waitForFunction(() => Helios.data.list('projects').find(p => p.id === 'p-posting').steps.every(([, done]) => done));
  assert.equal((await readFile(join(vault, 'Helios/Projects/Posting/Project.md'), 'utf8')).match(/- true/g)?.length, 2);

  await page.unroute('**/api/projects/p-posting');
  // Fail the save only once the click is over: the box reverts at once, and Playwright would click it again.
  const { promise: unchecked, resolve: fail } = Promise.withResolvers();
  await page.route('**/api/projects/p-posting', async route => {
    await unchecked;
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Test save failed"}' });
  });
  try { await steps.first().uncheck(); } finally { fail(); }
  await page.getByText('Test save failed', { exact: true }).waitFor();
  await page.evaluate(() => Helios.rerender());
  assert.equal(await steps.first().isChecked(), true, 'a failed edit reverts after a rerender');

  const canonicalWork = await realpath(work);
  const projectRoot = join(canonicalWork,'code');
  const nested = join(projectRoot,'packages','web');
  const external = join(canonicalWork,'external');
  for (const folder of [nested,external]) {
    await mkdir(folder,{recursive:true});
    assert.equal(spawnSync('/usr/bin/git',['init','-q',folder],{env}).status,0);
  }
  await page.evaluate(() => Helios.navigate('projects', 'p-overview'));
  await main.getByRole('button',{name:'Open code folder',exact:true}).click();
  const codeDialog = page.getByRole('dialog',{name:'New project',exact:true});
  await codeDialog.getByLabel('Folder',{exact:true}).fill(projectRoot);
  const addDiscovered = codeDialog.getByRole('button',{name:'Add discovered repositories',exact:true});
  await addDiscovered.waitFor();
  const additional = codeDialog.getByRole('textbox',{name:'Repository folders'});
  assert.equal(await additional.inputValue(),'');
  await additional.fill(external);
  await addDiscovered.click();
  assert.equal(await additional.inputValue(),[external,nested].join('\n'));
  const created = page.waitForResponse(r => new URL(r.url()).pathname==='/api/harness/sessions' && r.request().method()==='POST' && r.ok());
  await codeDialog.getByRole('button',{name:'Create',exact:true}).click();
  const {id} = await (await created).json();
  const session = await page.evaluate(id => Helios.call('GET','/api/harness/sessions/'+id),id);
  assert.equal(session.cwd,projectRoot);
  assert.deepEqual(session.dirs,[external,nested]);
  const draft=page.locator('.ws-win.focus .ws-dock textarea');
  const source='# Heading\n\n**strong** and _emphasis_, then `code`';
  await draft.fill(source);
  const ranges=style=>page.evaluate(style=>Array.from(CSS.highlights.get('helios-draft-'+style) || [],
    ({startContainer:node,startOffset,endOffset})=>node.isConnected ? node.data?.slice(startOffset,endOffset) : ''),style);
  await page.waitForFunction(()=>CSS.highlights.get('helios-draft-strong')?.size===1);
  assert.deepEqual(await ranges('strong'),['strong']);
  assert.deepEqual(await ranges('code'),['code']);
  await page.evaluate(()=>Helios.rerender());
  assert.deepEqual([await ranges('strong'),await ranges('code')],[['strong'],['code']],'a page refresh keeps the draft styled');
  const hiddenMarkers=await ranges('marker');
  assert.ok(hiddenMarkers.includes('**'));
  await draft.evaluate((input, position)=>input.setSelectionRange(position,position),source.indexOf('strong')+1);
  await page.waitForFunction(()=>![...(CSS.highlights.get('helios-draft-marker') || [])].some(
    ({startContainer:node,startOffset,endOffset})=>node.data?.slice(startOffset,endOffset)==='**'));
  await draft.selectText();
  await page.waitForFunction(()=>!document.querySelector('.ws-win.focus .ws-draft-editor')?.hasAttribute('data-styled'));
  assert.equal(await draft.inputValue(),source);
  await draft.evaluate(input=>input.setSelectionRange(input.value.length,input.value.length));
  await draft.dispatchEvent('compositionstart',{bubbles:true});
  await page.waitForFunction(()=>!document.querySelector('.ws-win.focus .ws-draft-editor')?.hasAttribute('data-styled'));
  await draft.dispatchEvent('compositionend',{bubbles:true});
  await page.waitForFunction(()=>document.querySelector('.ws-win.focus .ws-draft-editor')?.hasAttribute('data-styled'));
  await page.evaluate(()=>Helios.openSettings('general'));
  const liveMarkdown = page.getByRole('switch',{name:'Live Markdown',exact:true});
  await liveMarkdown.waitFor();
  assert.equal(await liveMarkdown.getAttribute('aria-checked'),'true');
  // Fresh data landing before or during the key press keeps the switch focused, so Space still works it.
  await liveMarkdown.focus();
  const refresh = () => page.evaluate(() => Helios.data.replace('projects', [...Helios.data.list('projects')]));
  await refresh();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Live Markdown', 'a refresh keeps the switch focused');
  await page.keyboard.down('Space');
  await refresh();
  await page.keyboard.up('Space');
  await page.waitForFunction(()=>!Helios.prefs.flag('projectMarkdown'));
  await page.evaluate(()=>Helios.closeSettings());
  await draft.focus();
  await page.waitForFunction(()=>!CSS.highlights.get('helios-draft-strong')?.size);
  await page.evaluate(()=>Helios.prefs.set('projectMarkdown','1'));
  await page.waitForFunction(()=>CSS.highlights.get('helios-draft-strong')?.size===1);
  const sent = page.waitForRequest(r => r.method()==='POST' && new URL(r.url()).pathname==='/api/harness/sessions/'+id+'/messages');
  await draft.press('Enter');
  assert.equal((await sent).postDataJSON().text,source);

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('projects-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
