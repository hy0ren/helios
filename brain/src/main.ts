import { chmod, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.ts';
import { Vault } from './vault.ts';
import { EventLog, type HeliosEvent } from './log.ts';
import { Index } from './index-db.ts';
import { createPolicy } from './policy.ts';
import { createAgents } from './agents.ts';
import { createRunner } from './jobs/runner.ts';
import { createApprovals } from './approvals.ts';
import { createPush } from './push.ts';
import { homedir } from 'node:os';
import { createAdapters } from './hub/adapters/index.ts';
import { createMaster, importAll } from './hub/master.ts';
import { createHub } from './hub/sync.ts';
import { isSchedule } from './scheduler.ts';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import { startServer } from './server.ts';
import { Knowledge } from './knowledge.ts';
import { ModelManager } from './models.ts';
import { Caps } from './caps.ts';
import { createGround } from './ground.ts';
import { createChatService } from './chat.ts';
import { watchVault } from './watch.ts';
import { createHarness } from './harness/session.ts';
import { createTools } from './harness/tools/index.ts';
import { createPermissions } from './harness/permissions.ts';
import { createDispatcher } from './harness/dispatch.ts';
import { createBackendFactory } from './harness/backends/index.ts';
import { createContext } from './harness/backends/context.ts';
import { roots } from './harness/scope.ts';
import { realProbe } from './health.ts';
import { Scheduler } from './scheduler.ts';
import { createSecrets } from './secrets.ts';
import { createConnectorRegistry } from './connectors/base.ts';
import { ConnectorCache } from './connector-cache.ts';
import { createGmail } from './connectors/gmail.ts';
import { createGcal } from './connectors/gcal.ts';
import { createPlaid } from './connectors/plaid.ts';
import { quotes } from './connectors/markets.ts';
import { headlines } from './connectors/news.ts';
import { createDaily } from './briefing/daily.ts';
import { createReviews } from './briefing/review.ts';
import { streamLocal } from './local-llm.ts';
import { createGoogleOAuth } from './google/oauth.ts';
import { createContacts } from './connectors/contacts.ts';
import { createImessage } from './connectors/imessage.ts';
import { syncPeople, hangoutsFromCalendar } from './people.ts';
import { reachOut } from './social.ts';
import { createRomantic } from './romantic.ts';

const config = loadConfig(process.env);
const vault = new Vault(config.root);
await vault.ensureLayout();
const log = new EventLog(vault);
await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
await chmod(config.dataDir, 0o700); // mkdir's mode is ignored when the directory already exists
const index = new Index(`${config.dataDir}/index.db`);
// Watcher and log listener start before rebuild so nothing is missed, but their events are held until rebuild
// finishes (it wipes the table) and then replayed; replaying an event already in the rebuild is an idempotent upsert.
const rebuilt = index.rebuild(vault, log);
const watcher = watchVault(vault, index, 300, undefined, rebuilt);
let held: HeliosEvent[] | null = [];
log.on((e) => { if (held) held.push(e); else index.apply(e); });
await rebuilt;
for (const e of held) index.apply(e);
held = null;
const policy = createPolicy(log);
await policy.replayUsed();
// Agent notes are the source of each agent's realm and saved limits; the policy reads them, never a built-in list.
const agents = createAgents({ vault, log });
await agents.seed();
await agents.load();
policy.setAgentLookup(id => agents.get(id));
const version = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version ?? '0.0.0';
const appDir = fileURLToPath(new URL('../../app/dist', import.meta.url));
const models = await ModelManager.create(vault, log);
const knowledge = await Knowledge.create(vault);
const caps = new Caps(config.dataDir);
const chat = createChatService({ vault, index, models, caps, dataDir: config.dataDir, ground: createGround(knowledge) });
// Brain data (sessions, passkeys, socket) is never inside a harness tool's reach.
const protectedPaths = [config.dataDir];
const tools = createTools({ vault, index, knowledge, protectedPaths });
const permissions = createPermissions({ vault, protectedPaths });
const harness = await createHarness({ vault, index, log, dataDir: config.dataDir,
  runTool: createDispatcher({ tools, permissions, protectedPaths }),
  backendFactory: createBackendFactory({ models, caps, tools, internet: realProbe, context: createContext({ vault }) }),
  rememberPermission: (call, c) => permissions.remember({ name: call.name, input: call.input }, { cwd: c.cwd, dirs: c.dirs, mode: c.mode }),
  canonicalizeDirs: async (cwd, dirs) => (await roots({ cwd, dirs, protectedPaths })).filter(d => d !== cwd) });
const scheduler = new Scheduler(log);
const secrets = createSecrets();
const connectorsEnabled = process.env.HELIOS_CONNECTORS_DISABLED !== '1';
const connectors = await createConnectorRegistry({ vault, index, log, secrets, scheduler, enabled: connectorsEnabled });
const google = connectorsEnabled ? createGoogleOAuth({ secrets, redirectUri: `http://127.0.0.1:${config.port}/oauth/google/callback` }) : undefined;
const connectorCache = new ConnectorCache(`${config.dataDir}/index.db`);
const gmail = google ? createGmail({ vault, index, cache: connectorCache, policy, google, models }) : undefined;
if (gmail) await connectors.register(gmail.definition);
// People notes have one writer at a time: the Contacts and iMessage syncs, calendar hangouts and Daniel's edits.
let peopleChain: Promise<unknown> = Promise.resolve();
const peopleQueue = <T>(fn: () => Promise<T>): Promise<T> => { const p = peopleChain.then(fn); peopleChain = p.catch(() => {}); return p; };
const gcal = google ? createGcal({ vault, index, log, policy, google }) : undefined;
// R14: hangout failures are logged without names, handles or dates.
if (gcal) await connectors.register({ ...gcal.definition, sync: async c => {
  await gcal.definition.sync(c);
  await peopleQueue(() => hangoutsFromCalendar({ vault, index })).catch(() => console.error('helios: calendar hangouts failed'));
} });
const contacts = connectorsEnabled ? createContacts() : undefined;
const imessage = connectorsEnabled ? createImessage() : undefined;
if (contacts) await connectors.register({ ...contacts.definition, sync: () => peopleQueue(async () => {
  // Without Full Disk Access People still import from Contacts, just without last-contacted dates.
  await syncPeople({ vault, index, contacts: contacts.readContacts, lastContacts: async () => { try { return imessage?.read() ?? null; } catch { return null; } } });
}) });
if (contacts && imessage) await connectors.register({ ...imessage.definition, sync: () => peopleQueue(async () => {
  const last = imessage.read(); // throws NeedsSignIn('Needs Full Disk Access …') without access
  await syncPeople({ vault, index, contacts: contacts.readContacts, lastContacts: async () => last });
}) });
const plaid = connectorsEnabled ? createPlaid({ vault, index, log, secrets, cache: connectorCache }) : undefined;
if (plaid) await connectors.register(plaid.definition);
// Herald: a source that needs sign-in becomes one "unavailable" line in the briefing.
const needs = (id: string) => { const c = connectors.records().find(r => r.id === id) as { need?: string } | undefined; if (c?.need) throw new Error(`${c.id === 'gmail' ? 'Gmail' : 'Google Calendar'} needs you to sign in again`); };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const herald = createDaily({ vault, log, models, local: streamLocal, sources: {
  mail: async () => { needs('gmail'); return index.list('mail') as any[]; },
  events: async date => { needs('gcal'); return (index.list('events') as any[]).filter(e => e.date === date); },
  holdings: async () => index.list('holdings') as any[],
  quotes: symbols => quotes(symbols),
  headlines: () => headlines(),
  people: async date => reachOut(index.list('people') as any[], date),
} });
const reviews = createReviews({ vault, sources: {
  transactions: async (from, to) => (plaid?.transactions() as any[] ?? []).filter(t => t.date >= from && t.date <= to),
  events: async (from, to) => (index.list('events') as any[]).filter(e => e.date >= from && e.date <= to),
} });
// Herald fetches news and quotes, so it is off whenever connectors are (tests, offline setups).
if (connectorsEnabled) scheduler.add({ id: 'herald-daily', when: 'daily 05:30', run: async ({ signal }) => { await herald.writeDaily(today(), signal); } });
if (connectorsEnabled) scheduler.add({ id: 'herald-weekly', when: 'weekly sun 21:00', run: async () => { await reviews.writeWeekly(today()); await reviews.writeYearly(today()); } });
// Agents run as helios-agent (ops Task 1). The MCP entry lives outside Daniel's 0700 home so that user can read it.
// HELIOS_TEST_AGENT_CLI swaps the agent CLI for a fixture script (app tests); HELIOS_JOBS_DIR keeps their job folders in a temp dir.
const testCli = process.env.HELIOS_TEST_AGENT_CLI;
const runner = createRunner({ log, agents, caps, jobsDir: process.env.HELIOS_JOBS_DIR ?? '/Users/Shared/Helios/Jobs', url: `http://127.0.0.1:${config.port}`,
  mcp: { command: process.execPath, args: ['/Users/Shared/Helios/mcp/bin/helios-mcp.ts'] }, localUrl: role => models.url(role),
  guard: ['/Users/Shared/Helios', '/Users/Shared/Helios/mcp', '/Users/Shared/Helios/mcp/bin', '/Users/Shared/Helios/mcp/src', '/Users/Shared/Helios/mcp/src/mcp'],
  ...(testCli ? { spawn: (_cmd: string, _args: string[], opts: object) => spawn(process.execPath, [testCli], { ...opts, cwd: undefined }) } : {}) });
const approvals = createApprovals({ log, agents, jobs: runner });
// Web push to paired phones: VAPID keys in the Keychain, subscriptions in the data dir; touched only once a phone subscribes.
const push = createPush({ secrets, dataDir: config.dataDir, subject: config.owner ? `mailto:${config.owner}` : undefined });
log.on(e => { void push.notify(e).catch(err => console.error('helios: push', err)); });
// Tool hub: the master set in the vault, synced to the five coding tools' configs under this user's home.
const hubMaster = createMaster({ vault, secrets }), hubAdapters = createAdapters({ home: homedir(), master: hubMaster });
const hubSync = createHub({ adapters: hubAdapters, master: hubMaster, log, approvals, policy,
  secretExec: fileURLToPath(new URL('../../tools/secret-exec/helios-secret-exec.sh', import.meta.url)) });
const refreshTools = async () => {
  try {
    const rows = await hubSync.records(), ids = new Set(rows.map(r => r.id));
    for (const old of index.list('tools') as { id: string }[]) if (!ids.has(old.id)) index.remove('tools', old.id);
    for (const r of rows) index.upsert('tools', r);
  } catch (e) { console.error('helios: tool hub', (e as Error).message); } // a malformed tool config must not stop the brain
};
await refreshTools();
log.on(e => { if (e.agent === 'sync' && (e.type === 'run' || e.type === 'approval')) void refreshTools(); });
const hub = { sync: hubSync, importAll: () => importAll(hubAdapters, hubMaster), refresh: refreshTools };
runner.onEnd(id => { void approvals.dropJob(id).catch(e => console.error('helios: approvals', e)); });
const agentUser = await promisify(execFile)('id', ['-u', 'helios-agent']).then(() => true, () => false);
await runner.recover(agentUser);
const capsTimer = setInterval(() => { void runner.tick().catch(e => console.error('helios: waiting jobs', e)); }, 60_000);
capsTimer.unref();
// Herald's and Sync's schedules are native jobs (the briefing; the tool hub check); 'ask' and 'always' agents run on request.
// Like Herald, off whenever connectors are (tests, offline setups), so a fresh brain logs no catch-up run.
if (connectorsEnabled) scheduler.add({ id: 'sync-check', when: 'daily 08:00', run: async () => { await hubSync.check(); await refreshTools(); } });
if (agentUser) for (const a of agents.list()) {
  if (a.id === 'herald' || a.id === 'sync' || !isSchedule(a.cadence)) continue;
  scheduler.add({ id: `agent-${a.id}`, when: a.cadence, run: async () => {
    const now = agents.get(a.id);
    if (now && !now.paused && now.cadence === a.cadence) await runner.createJob({ agent: a.id, task: `Scheduled ${now.role.toLowerCase()} run` });
  } });
}
let server: Awaited<ReturnType<typeof startServer>>;
try { server = await startServer({ config, vault, log, index, policy, appDir, version, models, caps, chat, knowledge, harness, connectors, google, gmail, gcal, plaid, romantic: createRomantic(vault), peopleQueue, agents, runner, approvals, push, hub,
  ...(agentUser ? { setupCode: randomBytes(6).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, '7').replace(/^(.{4})/, '$1-') } : {}) }); }
catch (e) { google?.close(); watcher.close(); await connectors.close(); await gmail?.close(); connectorCache.close(); await models.close(); throw e; }
scheduler.start();
const { url } = server;
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true; watcher.close(); clearInterval(capsTimer);
  await scheduler.close();
  await server.close();
  connectorCache.close();
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => {
  void stop().then(() => process.exit(0), e => { console.error('helios: shutdown failed', e); process.exit(1); });
});
// Serve health/status immediately; missing weights or a failed load leave the brain available.
void models.loadDefaults().catch(e => console.error('helios: default models failed', e));
console.log(`helios brain listening on ${url}`);
