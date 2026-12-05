#!/usr/bin/env node
/* Git branch & worktree graph side panel across regular chats and project windows.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/git-graph.mjs */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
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

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);

const dir = await mkdtemp(join(tmpdir(), 'helios-git-graph-ui-'));
const appDir = join(dir, 'app');
assert.equal(spawnSync('python3', ['app/assemble.py', '--out', join(appDir, 'index.html')]).status, 0);

const vault = new Vault(join(dir, 'vault'));
await vault.ensureLayout();
const index = new Index(':memory:'), log = new EventLog(vault);
await index.rebuild(vault, log);

const repoDir = join(dir, 'my-repo');
await mkdir(repoDir);
const wtDir = join(dir, 'wt-topic');
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Daniel',
  GIT_AUTHOR_EMAIL: 'daniel@example.com',
  GIT_COMMITTER_NAME: 'Daniel',
  GIT_COMMITTER_EMAIL: 'daniel@example.com',
};
const gitAt = (at, ...args) => execFileSync('/usr/bin/git', args, { cwd: at, env: gitEnv }).toString('utf8').trim();

gitAt(repoDir, 'init', '-b', 'main');
await writeFile(join(repoDir, 'README.md'), 'hello\n');
gitAt(repoDir, 'add', 'README.md');
gitAt(repoDir, 'commit', '-m', 'Initial commit');

gitAt(repoDir, 'checkout', '-b', 'feat/ui');
await writeFile(join(repoDir, 'ui.txt'), 'button\n');
gitAt(repoDir, 'add', 'ui.txt');
gitAt(repoDir, 'commit', '-m', 'Add UI button');

gitAt(repoDir, 'checkout', 'main');
await writeFile(join(repoDir, 'app.txt'), 'main v2\n');
gitAt(repoDir, 'add', 'app.txt');
gitAt(repoDir, 'commit', '-m', 'Main update');
gitAt(repoDir, 'merge', '--no-ff', 'feat/ui', '-m', 'Merge feat/ui');

gitAt(repoDir, 'worktree', 'add', '-b', 'topic/wt', wtDir, 'HEAD');
await writeFile(join(wtDir, 'topic.txt'), 'worktree change\n');
gitAt(wtDir, 'add', 'topic.txt');
gitAt(wtDir, 'commit', '-m', 'Worktree topic commit');

const realRepoDir = await realpath(repoDir);
const realWtDir = await realpath(wtDir);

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
const harness = await createHarness({ vault, index, log, dataDir, backendFactory: backend, runTool });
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

  await page.goto(server.url);
  await page.locator('.signin-go').click();
  await page.locator('.signin').waitFor({ state: 'detached' });
  await page.evaluate(() => Helios.navigate('chats', 'start'));

  const win = page.locator('.ws-win.focus');
  await win.locator('.ws-env-folder').click();
  await page.locator('.menu').getByRole('menuitem', { name: /Browse folder/ }).click();
  const dlg = page.locator('dialog.dlg');
  await dlg.waitFor();
  await dlg.locator('input[name="path"]').fill(realRepoDir);
  await dlg.locator('button[type="submit"]').click();
  await dlg.waitFor({ state: 'detached' });

  await win.locator('.ws-env-branch').waitFor();
  await win.locator('.ws-env-branch').click();
  await page.locator('.menu').getByRole('menuitem', { name: /View branch & worktree graph/ }).click();

  const panel = win.locator('.ws-side-panel');
  await panel.waitFor();
  assert.equal(await panel.locator('[data-sp-tab="graph"]').evaluate(el => el.classList.contains('active')), true);

  await panel.locator('.ws-gg-wt-row').nth(1).waitFor();
  assert.equal(await panel.locator('.ws-gg-wt-row').count(), 2);
  assert.match(await panel.locator('.ws-gg-worktrees').innerText(), /main/);
  assert.match(await panel.locator('.ws-gg-worktrees').innerText(), /topic\/wt/);
  assert.ok((await panel.locator('.ws-gg-svg circle').count()) >= 5);
  assert.ok((await panel.locator('.ws-gg-svg path').count()) >= 4);

  // Select a commit row and inspect its detail panel.
  await panel.locator('.ws-gg-row', { hasText: 'Merge feat/ui' }).click();
  await panel.locator('.ws-gg-detail').waitFor();
  assert.match(await panel.locator('.ws-gg-detail').innerText(), /Daniel/);

  // Open the linked worktree session directly from the Worktrees strip.
  const wtRow = panel.locator('.ws-gg-wt-row', { hasText: 'topic/wt' });
  await wtRow.getByRole('button', { name: /Open (?:chat|session)/ }).click();

  const wtWin = page.locator('.ws-win.focus');
  await wtWin.locator('.ws-env-branch', { hasText: 'topic/wt' }).waitFor();
  assert.match(await wtWin.locator('.ws-env-folder').innerText(), /wt-topic/);

  // Open the Graph tab inside the linked worktree project window and test Changed files on a commit from main/feat/ui.
  await wtWin.locator('.ws-env-branch').click();
  await page.locator('.menu').getByRole('menuitem', { name: /View branch & worktree graph/ }).click();
  const wtPanel = wtWin.locator('.ws-side-panel');
  await wtPanel.locator('.ws-gg-wt-row.is-current', { hasText: 'topic/wt' }).waitFor();

  await wtPanel.locator('.ws-gg-row', { hasText: 'Add UI button' }).click();
  await wtPanel.locator('.ws-gg-detail').getByRole('button', { name: 'Changed files' }).click();
  await wtPanel.locator('.ws-gg-files li', { hasText: 'ui.txt' }).waitFor();

  // Filter & scope toggles work cleanly without errors.
  await wtPanel.locator('[data-gg-scope="all"]').click();
  await wtPanel.locator('.ws-gg-search').fill('Worktree topic');
  assert.equal(await wtPanel.locator('.ws-gg-row').count(), 1);
  await wtPanel.locator('.ws-gg-search').fill('');
  assert.equal(await wtPanel.locator('.ws-gg-row').count(), 5);

  const sessions = await page.evaluate(() => Helios.call('GET', '/api/harness/sessions'));
  assert.ok(sessions.some(s => s.cwd === realWtDir), 'linked worktree session opened cleanly');

  if (process.env.WORKSPACE_SCREENSHOT_DIR) {
    const out = process.env.WORKSPACE_SCREENSHOT_DIR;
    await mkdir(out, { recursive: true });
    await writeFile(join(realWtDir, 'ui.txt'), 'button\nlabel\n');
    await writeFile(join(realWtDir, 'notes.md'), '# Notes\n');
    const shoot = async name => { await page.waitForTimeout(300); await page.screenshot({ path: join(out, name + '.png') }); };
    await shoot('graph-1440');
    await wtPanel.locator('[data-sp-tab="review"]').click();
    await wtPanel.locator('.ws-rv-card').first().waitFor();
    await shoot('review-1440');
    await wtPanel.locator('.ws-sp-close').click();
    await shoot('project-1440');
    for (const [w, h] of [[390, 844], [768, 1024]]) {
      await page.setViewportSize({ width: w, height: h });
      await shoot(`project-${w}`);
      await page.locator('.ws-tab-item', { hasText: 'New chat' }).click();
      const chatClose = page.locator('.ws-win.focus .ws-side-panel:not([hidden]) .ws-sp-close');
      if (await chatClose.count()) await chatClose.click();
      await shoot(`chat-${w}`);
      await page.locator('.ws-tab-item', { hasText: /session/ }).click();
      await wtWin.locator('.ws-env-branch').click();
      await page.locator('.menu').getByRole('menuitem', { name: /View branch & worktree graph/ }).click();
      await wtPanel.locator('[data-sp-tab="review"]').click();
      await wtPanel.locator('.ws-rv-card').first().waitFor();
      await shoot(`review-${w}`);
      await wtPanel.locator('.ws-sp-close').click();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }

  assert.deepEqual(errors, []);
  console.log('PASS git-graph');
} finally {
  await browser?.close();
  await server.close();
  await harness.close();
  await rm(dir, { recursive: true, force: true });
}
