#!/usr/bin/env node
/**
 * Real-browser regression checks for Agent City's shared, named floors.
 *
 * Run: node .superpowers/brainstorm/33920-1792503359/build/tests/agent-city.mjs
 * Requires Playwright (normal node resolution or the bundled Codex runtime)
 * and Chrome/Chromium. Optional overrides: PLAYWRIGHT_MODULE, CHROME_BINARY,
 * PYTHON, AGENT_CITY_SCREENSHOT_DIR (saves desktop and narrow screenshots).
 * The assembled HTML, localStorage and browser profile are isolated per run.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const build = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const candidates = [
  process.env.PLAYWRIGHT_MODULE,
  ...['playwright', 'playwright-core'].map(name => {
    try { return require.resolve(name); } catch { return null; }
  }),
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs'),
].filter(Boolean);
let chromium;
for (const candidate of candidates) {
  try {
    ({ chromium } = await import(pathToFileURL(resolve(candidate)).href));
    if (chromium) break;
  } catch { /* Try the next installed runtime. */ }
}
assert(chromium, 'Playwright is unavailable. Install playwright or set PLAYWRIGHT_MODULE to its entrypoint.');

let executablePath = process.env.CHROME_BINARY;
if (!executablePath) {
  for (const candidate of [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ]) {
    try { await access(candidate); executablePath = candidate; break; } catch { /* Continue. */ }
  }
}

const work = await mkdtemp(join(tmpdir(), 'helios-agent-city-'));
const html = join(work, 'helios.html');
let browser;
let server;
let page;
try {
  const assembled = spawnSync(process.env.PYTHON || 'python3', [join(build, 'assemble.py'), '--out', html], { encoding: 'utf8' });
  assert.equal(assembled.status, 0, `Assembly failed: ${assembled.stderr || assembled.error || assembled.stdout}`);
  const document = await readFile(html);
  server = createServer((req, res) => {
    if (req.url?.split('?')[0] !== '/helios.html') { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(document);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/helios.html?mock=1`;
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(8000); page.setDefaultNavigationTimeout(30000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  const dialog = () => page.locator('dialog.dlg[open]');
  const floors = () => page.locator('.bd-plate[data-level]');
  const floorNamed = name => floors().filter({ hasText: name });
  const submit = async () => {
    await dialog().locator('button[type="submit"]').click();
    await dialog().waitFor({ state: 'detached' });
  };
  const navigate = async bid => {
    await page.evaluate(bid => { location.hash = `/agents/${bid}`; }, bid);
    await page.waitForFunction(bid => document.querySelector('[data-move="b"]')?.value === bid, bid);
  };
  const noErrors = async () => {
    assert.deepEqual(errors, [], 'No uncaught browser errors');
    assert.equal((await page.locator('#helios-errors').textContent()).trim(), '', 'No shell error-trap reports');
  };
  const createFloor = async (name, project = '') => {
    await page.locator('[data-ac="add-floor"]').click();
    await dialog().locator('[name="fname"]').fill(name);
    await dialog().locator('[name="project"]').fill(project);
    await submit();
    assert.equal(await floorNamed(name).count(), 1, `Created floor ${name}`);
    return Number(await floorNamed(name).getAttribute('data-level'));
  };
  const addToFloor = async (name, role, floorName, level) => {
    const count = await floors().count();
    await floorNamed(floorName).locator('[data-ac="add"]').click();
    assert.equal(await dialog().locator('[name="bldg"]').inputValue(), 'b-research', 'Floor action selects its building');
    assert.equal(await dialog().locator('[name="floor"]').inputValue(), String(level), 'Floor action selects its occupied floor');
    await dialog().locator('[name="name"]').fill(name);
    await dialog().locator('[name="role"]').fill(role);
    await submit();
    assert.equal(await floors().count(), count, 'Adding an agent to a floor does not create another floor');
    const tile = floorNamed(floorName).locator('.bd-tile').filter({ hasText: name });
    assert.equal(await tile.count(), 1, `${name} appears on the intended floor`);
    return tile.getAttribute('data-id');
  };

  await page.goto(`${url}#/agents/b-research`, { waitUntil: 'domcontentloaded' });
  await page.locator('.bd-stack').waitFor();
  const initialFloors = await floors().count();
  const originalConnections = await page.locator('.bd-lrow p').allTextContents();
  assert(originalConnections.length > 0, 'Sample research agents have an existing connection to preserve');

  // Place an empty floor under the test floor so deleting it exercises renumbering.
  const temporaryName = 'Temporary sorting floor';
  const temporaryLevel = await createFloor(temporaryName);
  let workName = 'Ivy West market research';
  const level = await createFloor(workName, 'Ivy West');
  assert.equal(level, temporaryLevel + 1, 'New floor follows the temporary floor');
  assert.equal(await floors().count(), initialFloors + 2);

  // Editing also preserves the floor's business association.
  await floorNamed(workName).locator('[data-ac="edit-floor"]').click();
  assert.equal(await dialog().locator('[name="project"]').inputValue(), 'Ivy West');
  workName = 'Ivy West pricing and user analytics';
  await dialog().locator('[name="fname"]').fill(workName);
  await submit();
  assert.match(await floorNamed(workName).textContent(), /Ivy West/);

  const pricing = await addToFloor('Pricing analyst', 'Compare tutoring prices', workName, level);
  const analytics = await addToFloor('Analytics researcher', 'Research tutoring user analytics', workName, level);
  assert.equal(await floorNamed(workName).locator('.bd-tile').count(), 2, 'Two agents share one named floor');
  assert.equal(await floorNamed(workName).locator('[data-ac="drop-floor"]').count(), 0, 'An occupied floor cannot be removed');
  await floorNamed(workName).locator(`[data-id="${pricing}"]`).click();
  assert.equal(await page.locator(`[data-move="fl"][data-id="${pricing}"]`).inputValue(), String(level));
  assert.match(await page.locator(`[data-move="fl"][data-id="${pricing}"] option:checked`).textContent(), /Ivy West/);

  // The existing building picker opens a destination-floor dialog, including occupied floors.
  await navigate('b-clothing');
  await page.locator('.bd-tile[data-id="sketch"]').click();
  await page.locator('[data-move="b"][data-id="sketch"]').selectOption('b-research');
  await dialog().waitFor();
  assert.match(await dialog().locator('h2').textContent(), /Move Sketch/);
  const destination = dialog().locator('[name="floor"]');
  assert.match(await destination.locator(`option[value="${level}"]`).textContent(), /Ivy West/);
  await destination.selectOption(String(level));
  await submit();
  await floorNamed('Design studio').locator('[data-ac="drop-floor"]').click();
  assert.equal(await floorNamed('Design studio').count(), 0, 'Moving the last member leaves a removable floor');
  await page.locator('.toast').filter({ hasText: 'Moved Sketch to Research lab' }).getByRole('button', { name: 'Undo' }).click();
  assert.equal(await floorNamed('Design studio').locator('[data-id="sketch"]').count(), 1, 'Undo restores the original named workspace even after its removal');
  assert.equal(await floorNamed('Market & suppliers').locator('.bd-tile').count(), 2, 'Undo preserves assignments on the other source floor');
  await page.locator('[data-move="b"][data-id="sketch"]').selectOption('b-research');
  await dialog().locator('[name="floor"]').selectOption(String(level));
  await submit();
  await navigate('b-research');
  assert.equal(await floorNamed(workName).locator('.bd-tile').count(), 3, 'Moved agent joins both existing floor members');
  assert.equal(await floorNamed(workName).locator('[data-id="sketch"]').count(), 1);
  const connectionText = await page.locator('.bd-lrow p').allTextContents();
  for (const connection of originalConnections) assert(connectionText.includes(connection), 'Moving an agent preserves its connections');
  await noErrors();

  // A reload must restore custom names, shared occupancy, moves and connections.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await floorNamed(workName).waitFor();
  assert.equal(await floorNamed(workName).locator('.bd-tile').count(), 3, 'Shared floor restores after reload');
  assert.equal(await floorNamed(workName).locator(`[data-id="${analytics}"]`).count(), 1);
  for (const connection of originalConnections) assert((await page.locator('.bd-lrow p').allTextContents()).includes(connection), 'Connection restores after reload');
  await floorNamed(workName).locator('[data-ac="edit-floor"]').click();
  assert.equal(await dialog().locator('[name="project"]').inputValue(), 'Ivy West', 'Business association restores after reload');
  await dialog().locator('[data-cancel]').click();
  await dialog().waitFor({ state: 'detached' });

  await floorNamed(temporaryName).locator('[data-ac="drop-floor"]').click();
  assert.equal(await floorNamed(temporaryName).count(), 0, 'Empty floor is removable');
  assert.equal(await floors().count(), initialFloors + 1);
  assert.equal(Number(await floorNamed(workName).getAttribute('data-level')), level - 1, 'Higher floor renumbers after deletion');
  assert.equal(await floorNamed(workName).locator('.bd-tile').count(), 3, 'Renumbering preserves all members');
  await floorNamed(workName).locator(`[data-id="${pricing}"]`).click();
  assert.equal(await page.locator(`[data-move="fl"][data-id="${pricing}"]`).inputValue(), String(level - 1), 'Selected agent assignment renumbers');

  // Check cutaway text and agent controls still fit with the standard Helios panel open.
  for (const [width, height] of [[1440, 900], [1280, 800], [1024, 800], [780, 900]]) {
    await page.setViewportSize({ width, height });
    await floorNamed(workName).scrollIntoViewIfNeeded();
    const overflow = await floorNamed(workName).locator('.bd-side').evaluate(side => side.scrollWidth > side.clientWidth + 1);
    assert.equal(overflow, false, `Floor controls fit at ${width}px`);
    if (process.env.AGENT_CITY_SCREENSHOT_DIR) {
      await mkdir(process.env.AGENT_CITY_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: join(process.env.AGENT_CITY_SCREENSHOT_DIR, `agent-city-${width}.png`), fullPage: true });
    }
  }

  // Build a business separately from its research workspace, then connect their agents.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${url}#/agents/city`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-ac="new"]').click();
  await dialog().locator('[name="name"]').fill('Ivy coordinator');
  await dialog().locator('[name="role"]').fill('Coordinate tutoring operations');
  assert.equal(await dialog().locator('[name="bldg"]').inputValue(), 'new');
  await dialog().locator('[name="bname"]').fill('Ivy West');
  await dialog().locator('[name="fname"]').fill('Tutoring operations');
  await dialog().locator('[name="project"]').fill('Ivy West');
  await submit();
  await navigate('b-ivy-west');
  assert.equal(await floorNamed('Tutoring operations').locator('.bd-tile').count(), 1);
  await floorNamed('Tutoring operations').locator('[data-ac="add"]').click();
  await dialog().locator('[name="name"]').fill('Ivy [analytics] <&>');
  await dialog().locator('[name="role"]').fill('Analyze tutoring retention');
  await submit();
  assert.equal(await floors().count(), 1, 'Business agents can share the first business floor');
  assert.equal(await page.locator('.bd-detail h3').textContent(), 'Ivy [analytics] <&>', 'Agent names render as literal text');
  const ivyAnalyst = await page.locator('.bd-detail [data-agent]').getAttribute('data-agent');
  const contextReply = await page.evaluate(() => Helios.compose('Status', { title: 'Ivy [analytics] <&>' }));
  assert.match(contextReply, /Tutoring operations.*Ivy West/, 'Special characters in names do not break context lookup');

  await page.locator('[data-ac="connect"]').first().click();
  await dialog().locator('[name="f"]').selectOption(pricing);
  await dialog().locator('[name="t"]').selectOption('ivy-coordinator');
  await dialog().locator('[name="what"]').fill('Ivy West tutoring pricing and user analytics findings');
  await submit();
  assert.match(await page.locator('.bd-links').textContent(), /Ivy West tutoring pricing and user analytics findings/);

  // Cancel leaves the agent in its original building; confirm targets the occupied research floor.
  await page.locator(`[data-move="b"][data-id="${ivyAnalyst}"]`).selectOption('b-research');
  await dialog().locator('[data-cancel]').click();
  assert.equal(await page.locator(`[data-move="b"][data-id="${ivyAnalyst}"]`).inputValue(), 'b-ivy-west');
  await page.locator(`[data-move="b"][data-id="${ivyAnalyst}"]`).selectOption('b-research');
  await dialog().locator('[name="floor"]').selectOption(String(level - 1));
  await submit();
  await navigate('b-research');
  assert.equal(await floorNamed(workName).locator('.bd-tile').count(), 4);
  await floorNamed(workName).locator(`[data-id="${ivyAnalyst}"]`).click();
  await page.locator(`.bd-detail [data-ac="pause"][data-id="${ivyAnalyst}"]`).click();
  assert.equal(await floorNamed(workName).locator(`.bd-tile.off[data-id="${ivyAnalyst}"]`).count(), 1, 'Pausing targets only the selected floor member');

  // Drag and keyboard placement both support an already occupied floor.
  await floorNamed(workName).locator(`[data-id="${analytics}"]`).dragTo(floorNamed('Lactate threshold paper').locator('.bd-tiles'));
  assert.equal(await floorNamed('Lactate threshold paper').locator(`[data-id="${analytics}"]`).count(), 1);
  await floorNamed('Lactate threshold paper').locator(`[data-id="${analytics}"]`).click();
  await page.locator(`[data-move="fl"][data-id="${analytics}"]`).selectOption(String(level - 1));
  assert.equal(await floorNamed(workName).locator(`[data-id="${analytics}"]`).count(), 1);
  await page.locator(`[data-move="fl"][data-id="${analytics}"]`).selectOption('new');
  await dialog().locator('[data-cancel]').click();
  assert.equal(await page.locator(`[data-move="fl"][data-id="${analytics}"]`).inputValue(), String(level - 1), 'Cancel new-floor placement preserves original assignment');

  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await floorNamed(workName).locator(`.bd-tile.off[data-id="${ivyAnalyst}"]`).count(), 1, 'Pause and cross-building assignment restore');
  assert.match(await page.locator('.bd-links').textContent(), /Ivy West tutoring pricing and user analytics findings/);
  await navigate('b-ivy-west');
  assert.equal(await floorNamed('Tutoring operations').locator('[data-id="ivy-coordinator"]').count(), 1, 'Business building and its remaining agent restore');
  assert.equal(await floors().count(), 1);
  await noErrors();

  // Saved organization must also work across every Agent City surface.
  for (const route of ['city', 'activity', 'schedules', 'b-clothing', 'b-print', 'b-career', 'b-hq']) {
    await page.goto(`${url}#/agents/${route}`, { waitUntil: 'domcontentloaded' });
    await page.locator('.sec-agents .page-head').waitFor();
    await noErrors();
  }
  await page.evaluate(() => localStorage.setItem('helios.agent-city.v1', '{invalid-json'));
  await page.goto(`${url}#/agents/b-research`, { waitUntil: 'domcontentloaded' });
  assert.equal(await floorNamed('Lactate threshold paper').locator('.bd-tile').count(), 2, 'Corrupt saved data falls back to a complete seed city');
  await noErrors();
  console.log('PASS: shared named/project floors, Ivy West business + research, keyboard/drag moves, connections, persistence, pauses, safe removal, renumbering, literal names, responsive layout and all Agent City routes');
} catch (error) {
  if (page) {
    const failure = join(build, 'shots', 'agent-city-regression-failure.png');
    await mkdir(dirname(failure), { recursive: true });
    await page.screenshot({ path: failure, fullPage: true }).catch(() => {});
    console.error(`Failure screenshot: ${failure}`);
  }
  throw error;
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(work, { recursive: true, force: true });
}
