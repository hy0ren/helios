#!/usr/bin/env node
/* Social, a circle page and Alex in live mode against a real brain on a temp vault with fixture People notes.
   Sign-in uses a Chrome DevTools virtual authenticator; Contacts and Messages are never read (connectors disabled).
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/social-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
let chromium;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(c).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

// Dates relative to today, since live pages run on the real clock.
const now = new Date(), two = n => String(n).padStart(2, '0');
const day = n => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const at = n => new Date(`${day(n)}T12:00:00`).toISOString();
const sinceDate = new Date(now.getFullYear(), now.getMonth() - 26, 1), since = `${sinceDate.getFullYear()}-${two(sinceDate.getMonth() + 1)}`;

const work = await mkdtemp(join(tmpdir(), 'helios-social-live-'));
const vault = join(work, 'vault'), home = join(work, 'home'), root = join(vault, 'Helios');
const note = (fm, body = '') => `---\n${fm.trim()}\ncreated: "2026-10-01T09:00:00Z"\nupdated: "2026-10-01T09:00:00Z"\n---\n${body}`;
const person = (id, name, extra) => note(`
id: ${id}
type: person
sensitivity: local
source: {kind: service, ref: "contacts:${id}"}
contactId: ${id}
name: ${name}
handles: []
inContacts: true
updates: []
log: []
line: ""
${extra}`, 'Private notes.\n');
const files = {
  'People/Ann Lee.md': person('person-ann', 'Ann Lee', `bday: "1996-${day(3).slice(5)}"\ngroups: [College]\ncircle: Friendship\ncadence: 30\nbring: [["Ask about the trip", false]]\nlastContact: {at: "${at(-5)}", via: imessage}`),
  'People/Ben Ode.md': person('person-ben', 'Ben Ode', `bday: null\ngroups: [College, Gym crew]\ncircle: Friendship\ncadence: 30\nbring: []\nlastContact: {at: "${at(-50)}", via: calendar}`),
  'People/Cara Diaz.md': person('person-cara', 'Cara Diaz', `bday: null\ngroups: [College]\ncircle: Family\ncadence: 7\nbring: []\nlastContact: {at: "${at(-12)}", via: imessage}`),
  'People/Alex Kim.md': person('person-alex', 'Alex Kim', `bday: null\ngroups: []\ncircle: Friendship\ncadence: 7\nbring: []\nromantic: true\nsince: "${since}"\nlastContact: {at: "${at(-1)}", via: imessage}`),
  // Dee was imported from Contacts and never messaged (no lastContact): she must not break the people collection.
  'People/Dee Fox.md': person('person-dee', 'Dee Fox', `bday: null\ngroups: [College]\ncircle: Friendship\ncadence: 30\nbring: []`),
  'People/Eli Park.md': person('person-eli', 'Eli Park', `bday: null\ngroups: [Gym crew]\ncircle: Friendship\ncadence: 30\nbring: []\nlastContact: {at: "${at(-70)}", via: imessage}`),
  // Herald's note for today lists people to reach out to (R10); the live Today page must show them.
  [`Briefings/Daily/${day(0)}.md`]: note(`id: briefing-${day(0)}\ntype: briefing\nsensitivity: local\nsource: {kind: service, ref: herald}\ndate: "${day(0)}"\nheadline: Quiet day\nmail: []\ntoday: []\nmarkets: []\ngold: null\nholdings: {total: 0, dayPct: null}\nnews: []\nwellness: []\npeople: [{id: person-eli, name: Eli Park, why: "70 days since you talked; your goal is every month."}]`, 'Nothing pressing.\n'),
  'Pillars/Romantic/Dinner.md': note(`id: rom-dinner\ntype: romantic\nsensitivity: local\nsource: {kind: user, ref: obsidian}\nkind: date\ntitle: Dinner at Osteria\ndate: "${day(5)}"`),
  'Pillars/Romantic/Jazz.md': note(`id: rom-jazz\ntype: romantic\nsensitivity: local\nsource: {kind: user, ref: obsidian}\nkind: idea\ntitle: Jazz night`),
};
for (const [path, text] of Object.entries(files)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); }
await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
const read = rel => readFile(join(root, rel), 'utf8');
const { Vault } = await import(pathToFileURL(join(repo, 'brain/src/vault.ts')).href);
const notes = new Vault(root);
const until = async (fn, what) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('timed out: ' + what); };
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    const Original = window.EventSource;
    window.EventSource = class extends Original { constructor(...args) { super(...args); (window.testStreams ||= []).push(this); } };
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });

  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.data.list('people').length === 6);
  const main = page.locator('#main-scroll');

  // Social: real counts from the brain, nothing from the sample cast.
  await page.evaluate(() => Helios.navigate('pillars', 'social'));
  // Drifting follows the briefing's rule (rhythm): Dee (never) and Eli (70/30) drift; Ben (50/30) and Cara (12/7) are only due.
  const { rhythm } = await import(pathToFileURL(join(repo, 'brain/src/social.ts')).href);
  const wire = await page.evaluate(() => Helios.data.list('people'));
  assert.deepEqual(wire.filter(p => rhythm(p, day(0)).status === 'drifting').map(p => p.id).sort(), ['person-dee', 'person-eli']);
  await main.getByText('6 people across two groups. Two friends are drifting, and Ann’s birthday is').waitFor();
  assert.match(await main.locator('.pp-drift').textContent(), /Past your rhythm: Ben, Cara\. Not drifting yet\./);
  await main.locator('.pp-up', { hasText: 'Ann’s birthday' }).waitFor();
  const social = await main.textContent();
  assert.doesNotMatch(social, /Marcus|Jordan|Dr\. Reyes|Thanksgiving/, 'no sample people');
  assert.equal(await main.locator('.page-sample').count(), 0, 'Social is live');

  // Contacts groups span circles; every advertised member remains reachable.
  await main.locator('[data-pp="nav"][data-g="College"]').click();
  const group = page.getByRole('dialog', { name: 'College', exact: true });
  for (const name of ['Ann Lee', 'Ben Ode', 'Cara Diaz', 'Dee Fox']) await group.getByText(name, { exact: true }).waitFor();
  await group.getByText('Cara Diaz', { exact: true }).click();
  await main.locator('.pp-dossier', { hasText: 'Cara Diaz' }).waitFor();
  await page.evaluate(() => Helios.navigate('pillars', 'social'));
  await main.getByRole('button', { name: 'Manage groups', exact: true }).click();
  await page.getByRole('dialog').getByText(/Contacts.*list/i).waitFor();
  assert.equal(await page.locator('dialog input[name="name"]').count(), 0, 'live groups cannot be fabricated');
  await page.locator('dialog button[type="submit"]').click();
  assert.deepEqual(await page.evaluate(() => Helios.state.people.custom), []);

  // A circle: changing Ben's goal rewrites only cadence in his note.
  await page.evaluate(() => Helios.navigate('pillars', 'social:Friendship'));
  await main.locator('[data-pillar-plot="contact-cadence"]').getByRole('button', { name: /^Ann Lee,/ }).click();
  await main.locator('.pp-dossier', { hasText: 'Ann Lee' }).waitFor();
  await main.locator('[data-pp="sel"]', { hasText: 'Ben Ode' }).click();
  await main.locator('.pp-dossier', { hasText: 'Ben Ode' }).waitFor();
  assert.equal(await main.locator('.page-sample').count(), 0, 'Friendship is live');
  const before = await notes.read('People/Ben Ode.md');
  await main.locator('.pp-dossier [data-pp="goal"]').first().click();
  await page.locator('dialog.dlg select[name="cad"]').selectOption('14');
  await page.locator('dialog.dlg button[type="submit"]').click();
  await until(async () => /cadence: 14/.test(await read('People/Ben Ode.md')), 'cadence written');
  const after = await notes.read('People/Ben Ode.md'), strip = ({ cadence, updated, ...rest }) => rest;
  assert.deepEqual(strip(after.fm), strip(before.fm), 'only cadence changed'); assert.equal(after.body, before.body);
  await main.locator('.pp-dossier', { hasText: 'Every 2 weeks' }).waitFor();

  // Bring-up checkbox on Ann goes to the brain too.
  await main.locator('[data-pp="sel"]', { hasText: 'Ann Lee' }).click();
  await main.locator('.pp-dossier .check', { hasText: 'Ask about the trip' }).click();
  await until(async () => /Ask about the trip.*\n?.*true/.test(await read('People/Ann Lee.md')), 'bring written');
  assert.match(await read('People/Ann Lee.md'), /cadence: 30/);

  // Manual contact persists both the log and derived last-contact date.
  await main.locator('[data-pp="log"]').first().click();
  await page.locator('dialog input[name="what"]').fill('Synthetic coffee');
  await page.locator('dialog input[name="where"]').fill('Fixture cafe');
  await page.locator('dialog button[type="submit"]').click();
  await until(async () => (await read('People/Ann Lee.md')).includes('Synthetic coffee'), 'manual log persisted');
  const logged = await notes.read('People/Ann Lee.md');
  assert.deepEqual(logged.fm.log[0], [day(0), 'Synthetic coffee', 'Fixture cafe']);
  assert.equal(logged.fm.lastContact.via, 'manual');

  // The brain refuses anything but Daniel's fields.
  const refused = await page.evaluate(() => Helios.call('PATCH', '/api/people/person-ann', { name: 'Someone else' }).then(() => 'ok', e => e.message));
  assert.match(refused, /Only circle, cadence, bring, log, romantic, relation, since and birthday/);
  assert.match(await read('People/Ann Lee.md'), /name: Ann Lee/);

  // Today: the reach-out list from Herald's note, linking to the person.
  await page.evaluate(() => Helios.navigate('briefing', 'today'));
  const reach = main.locator('.br-people .row', { hasText: 'Eli Park' });
  await reach.getByText('70 days since you talked').waitFor();
  assert.equal(await reach.locator('a[data-person="person-eli"]').getAttribute('href'), '#/pillars/social%3AFriendship');
  assert.equal(await main.locator('.page-sample').count(), 0, 'Today is live');
  assert.equal(await page.evaluate(() => Helios.chat.context('x').inlineContext[0].sensitivity), 'local', 'Today stays local for chat');

  // Run Herald's real daily writer with synthetic local generation while Today stays open.
  const { createDaily } = await import(pathToFileURL(join(repo, 'brain/src/briefing/daily.ts')).href);
  const { reachOut } = await import(pathToFileURL(join(repo, 'brain/src/social.ts')).href);
  const generatedReach = reachOut(await page.evaluate(() => Helios.data.list('people')), day(0));
  const daily = createDaily({ vault: notes, log: { append: async () => {} },
    models: { url: () => 'http://127.0.0.1:1' },
    local: async function* (_url, messages) {
      assert.deepEqual(JSON.parse(messages[1].content).reachOut, generatedReach);
      yield { kind: 'text', text: JSON.stringify({ headline: 'Live generated reach out', prose: 'Synthetic local briefing.', why: [] }) };
      yield { kind: 'done' };
    },
    sources: { mail: async () => [], events: async () => [], holdings: async () => [], quotes: async () => [], headlines: async () => [], people: async () => generatedReach },
  });
  await daily.writeDaily(day(0));
  await main.getByText('Live generated reach out', { exact: true }).waitFor();
  for (const p of generatedReach) await main.locator('.br-people').getByText(p.name, { exact: true }).waitFor();
  await main.locator('.br-people a[data-person="person-eli"]').click();
  await main.locator('.pp-dossier', { hasText: 'Eli Park' }).waitFor();

  // Alex: time together and items from Pillars/Romantic, from GET /api/romantic.
  await page.evaluate(() => Helios.navigate('pillars', 'romantic:Alex'));
  await main.getByText('two years and two months', { exact: false }).waitFor();
  for (const s of ['Alex Kim', 'Dinner at Osteria', 'Jazz night']) await main.getByText(s).first().waitFor();
  // A slower superseded Romantic response must not overwrite a newer note event.
  let heldRomantic = false, releaseRomantic, capturedRomantic;
  const romCaptured = new Promise(resolve => { capturedRomantic = resolve; });
  const holdRomantic = async route => {
    if (heldRomantic) return route.continue();
    heldRomantic = true;
    const response = await route.fetch(); capturedRomantic();
    await new Promise(resolve => { releaseRomantic = resolve; });
    await route.fulfill({ response });
  };
  await page.route('**/api/romantic', holdRomantic);
  await writeFile(join(root, 'Pillars/Romantic/Jazz.md'), files['Pillars/Romantic/Jazz.md'].replace('Jazz night', 'Outdated jazz'));
  await romCaptured;
  await writeFile(join(root, 'Pillars/Romantic/Jazz.md'), files['Pillars/Romantic/Jazz.md'].replace('Jazz night', 'Newest jazz'));
  await main.getByText('Newest jazz', { exact: true }).waitFor();
  const romFinished = page.waitForResponse(r => r.url().endsWith('/api/romantic'));
  releaseRomantic(); await (await romFinished).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.doesNotMatch(await main.textContent(), /Outdated jazz/, 'stale response cannot replace newer data');
  await page.unroute('**/api/romantic', holdRomantic);

  // Actual note events refresh a settled Romantic page, without navigation.
  await writeFile(join(root, 'Pillars/Romantic/Jazz.md'), files['Pillars/Romantic/Jazz.md'].replace('Jazz night', 'Live jazz refreshed'));
  await main.getByText('Live jazz refreshed', { exact: true }).waitFor();
  // A failed refresh is visible even while an older response exists, with an explicit retry.
  let failRomantic = true;
  await page.route('**/api/romantic', r => failRomantic ? r.fulfill({ status: 503, json: { error: 'Fixture romantic unavailable' } }) : r.continue());
  await writeFile(join(root, 'Pillars/Romantic/Jazz.md'), files['Pillars/Romantic/Jazz.md'].replace('Jazz night', 'Recovered jazz'));
  await main.getByText(/Fixture romantic unavailable/).waitFor();
  failRomantic = false;
  await main.getByRole('button', { name: 'Retry', exact: true }).click();
  await main.getByText('Recovered jazz', { exact: true }).waitFor();
  await writeFile(join(root, 'People/Alex Kim.md'), files['People/Alex Kim.md'].replace('name: Alex Kim', 'name: Alex Changed'));
  await main.getByText('Alex Changed', { exact: true }).first().waitFor();
  // Reconnect reloads a settled page through a real new SSE connection.
  await page.evaluate(() => { for (const stream of window.testStreams) stream.close(); });
  await writeFile(join(root, 'People/Alex Kim.md'), files['People/Alex Kim.md'].replace('name: Alex Kim', 'name: Alex Fixture'));
  await page.evaluate(() => Helios.source.poll());
  await main.getByText('Alex Fixture', { exact: true }).first().waitFor();
  assert.equal(await page.evaluate(() => Helios.chat.context('x').inlineContext[0].sensitivity), 'local', 'Romantic stays local');
  const renderRequests = await page.evaluate(() => {
    let count = 0;
    const original = Helios.call;
    Helios.call = (method, path, ...args) => {
      if (path.startsWith('/api/romantic')) count++;
      return original(method, path, ...args);
    };
    // Measure render calls separately from source refreshes after reconnect.
    try { for (let i = 0; i < 5; i++) Helios.rerender(); }
    finally { Helios.call = original; }
    return count;
  });
  assert.equal(renderRequests, 0, 'rerenders never refetch a settled Romantic page');
  const alex = await main.textContent();
  assert.doesNotMatch(alex, /Maya|Osteria Nove|cashew|Portra/, 'no sample Alex content');
  assert.equal(await main.locator('.page-sample').count(), 0, 'Alex is live');
  // The sidebar's Romantic entries are the partners in the vault (no sample Alex); right-click Romantic adds one.
  const romanticKids = () => page.evaluate(() => Helios.sections.find(s => s.id === 'pillars').tree.find(n => n.id === 'romantic').kids.map(k => [k.id, k.label]));
  await until(async () => JSON.stringify(await romanticKids()) === JSON.stringify([['romantic:person-alex', 'Alex Fixture']]), 'the sidebar lists the vault’s partner, renamed');
  const tree = page.locator('#tree');
  const partnerMenu = page.getByRole('menuitem', { name: 'Add romantic partner' });
  for (let attempt = 0; attempt < 3; attempt++) {
    // Reconnect may finish a background render just as the menu opens.
    await tree.locator('.t-row[data-page="romantic"]').click({ button: 'right' });
    try { await partnerMenu.click({ timeout: 1500 }); break; }
    catch (err) { if (err.name !== 'TimeoutError' || attempt === 2) throw err; }
  }
  const dlg = page.locator('dialog.dlg');
  await dlg.locator('input[name="name"]').fill('Jamie Rivera');
  await dlg.locator('input[name="relation"]').fill('Partner');
  await dlg.locator('input[name="since"]').fill('2025-03');
  await dlg.locator('button[type="submit"]').click();
  await until(async () => /romantic: true/.test(await read('People/Jamie Rivera.md').catch(() => '')), 'partner note written');
  const jamie = await notes.read('People/Jamie Rivera.md');
  assert.deepEqual([jamie.fm.circle, jamie.fm.since, jamie.fm.relation, jamie.fm.sensitivity], ['Romantic', '2025-03', 'Partner', 'local']);
  await page.waitForFunction(id => decodeURIComponent(location.hash).endsWith('romantic:' + id), jamie.fm.id);
  await main.getByText('Together since March 2025', { exact: false }).waitFor();
  await until(async () => (await romanticKids()).some(([, l]) => l === 'Jamie Rivera'), 'partner in the sidebar');

  // Circles: Daniel adds people himself, with how he's related; hangouts on the calendar log themselves.
  await page.evaluate(() => Helios.navigate('pillars', 'social:Family'));
  await main.getByText(/on your calendar log themselves/).first().waitFor();
  assert.match(await main.locator('.page-head .btn-primary').first().textContent(), /Add a family member/, 'adding is the main action, not logging');
  await main.getByRole('button', { name: 'Add a family member' }).click();
  await dlg.locator('input[name="name"]').fill('Linda Fox');
  await dlg.locator('input[name="relation"]').fill('Mother');
  await dlg.locator('button[type="submit"]').click();
  await until(async () => /relation: Mother/.test(await read('People/Linda Fox.md').catch(() => '')), 'family member written');
  assert.deepEqual([(await notes.read('People/Linda Fox.md')).fm.circle, (await notes.read('People/Linda Fox.md')).fm.inContacts], ['Family', false]);
  const linda = main.locator('.pp-dossier', { hasText: 'Linda Fox' });
  await linda.getByText('Mother', { exact: true }).waitFor();
  await linda.locator('[data-pp="rel"]').click();
  await dlg.locator('input[name="relation"]').fill('Stepmother');
  await dlg.locator('button[type="submit"]').click();
  await until(async () => /relation: Stepmother/.test(await read('People/Linda Fox.md')), 'relationship changed');
  await page.evaluate(() => Helios.navigate('pillars', 'social:Friendship'));
  await tree.locator('.t-row[data-page="social:Friendship"]').click({ button: 'right' });
  await page.locator('.menu.float .menu-item', { hasText: 'Add a friend' }).waitFor();
  await page.keyboard.press('Escape');

  await page.evaluate(() => Helios.navigate('pillars', 'romantic:person-alex'));
  await main.getByRole('button', { name: 'Add a memory' }).click();
  const memory = page.getByRole('dialog', { name: 'Add a memory' });
  await memory.getByRole('textbox', { name: 'What happened' }).fill('Sunday at the lake');
  await memory.locator('[name=date]').fill(day(-1));
  await memory.getByRole('textbox', { name: 'Worth remembering' }).fill('We took the long trail.');
  await memory.getByRole('button', { name: 'Save memory' }).click();
  const timeline = main.locator('[data-pillar-plot="shared-memories"]');
  await timeline.getByRole('button', { name: /^Sunday at the lake,/ }).click();
  await timeline.getByText('We took the long trail.', { exact: true }).waitFor();
  await main.getByRole('button', { name: 'Save an idea' }).click();
  const idea = page.getByRole('dialog', { name: 'Save a date idea' });
  await idea.getByRole('textbox', { name: 'Date idea' }).fill('Try the new bakery');
  await idea.getByRole('button', { name: 'Save idea' }).click();
  await main.getByText('Try the new bakery', { exact: true }).waitFor();

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('social-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true, maxRetries: 5 });
}
