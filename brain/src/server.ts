import { annotateSearchNotes } from './search-metadata.ts';
import { createContinuity, ContinuityError } from './continuity.ts';
import { createDecisionHistory, DecisionError } from './decision-history.ts';
import { extendTimeMachine, filterTimeMachine, timeMachineFacets, summarizeTimeMachine } from './time-machine.ts';
import { MAX_STUDIO_AUDIO_BYTES, type Studio } from './voice/studio.ts';
import { MAX_AUDIO_BYTES, type Speech } from './voice/speech.ts';
import type { Instructions } from './instructions.ts';
import type { VoiceTurn } from './voice/turn.ts';
import { randomUUID } from 'node:crypto';
import { CLAUDE_FALLBACK, CODEX_FALLBACK, FREE_CAPS, type createCapabilities } from './capabilities.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { chmod, lstat, readFile, realpath, stat, unlink } from 'node:fs/promises';
import { connect } from 'node:net';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { resolve, sep, extname, dirname } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Config } from './config.ts';
import type { Vault } from './vault.ts';
import type { EventLog } from './log.ts';
import { proxyKiwix } from './kiwix.ts';
import { documentFile } from './debate-files.ts';
import { validateChatRequest, type ChatService } from './chat.ts';
import type { Knowledge } from './knowledge.ts';
import { DEFAULT_CHOICES, validModelName, type ModelManager } from './models.ts';
import type { Caps } from './caps.ts';
import type { Index } from './index-db.ts';
import { connectRecords } from './map-records.ts';
import { buildMap } from './map.ts';
import type { createPolicy } from './policy.ts';
import { createMissions, MissionError } from './missions.ts';
import { searchRecords } from './search-records.ts';
import { createVersions } from './versions.ts';
import { searchFilter, searchNotes } from './search-notes.ts';
import type { AgentControl } from './agent-control.ts';
import type { Overnight } from './jobs/overnight.ts';
import { foldJobs, isAgentJob } from './jobs/store.ts';
import { activityReport, activitySummary, searchActivity, recommendAgents } from './activity.ts';
import { backupStatus } from './backup-status.ts';
import { createHealth, realProbe, type Probe } from './health.ts';
import { syncNote } from './watch.ts';
import { createQueue } from './queue.ts';
import { addPage, createNote, createSpace, noteRecord, patchNote, patchSpace, renamePage, restoreItem, trashNote, trashPage, trashSpace } from './spaces.ts';
import { emptyTrash, listTrash, moveToTrash, purgeFromTrash } from './trash.ts';
import { createUsage } from './usage.ts';
import { FOLDERS } from './vault.ts';
import { trashPerson } from './people.ts';
import { moveRole } from './professional.ts';
import { saveRomantic } from './romantic.ts';
import { saveCheckin } from './routines.ts';
import { createAuth, HttpError, type Auth, type Session } from './auth.ts';
import { harnessHttp } from './harness/http.ts';
import { createRemoteTerminals } from './harness/remote-terminals.ts';
import { CalendarError, type Gcal } from './connectors/gcal.ts';
import { proposalRecord } from './calendar.ts';
import { PlaidError } from './connectors/plaid.ts';
import type { Harness } from './harness/session.ts';
import type { ConnectorRegistry } from './connectors/base.ts';
import { MailError, type Gmail } from './connectors/gmail.ts';
import { OAuthError, type GoogleOAuth } from './google/oauth.ts';
import { peopleNotes, personRecord, addPerson, CIRCLES, validBday, validSince } from './people.ts';
import { agentRecord, GEMINI_MODELS, modelOptions, type Agents } from './agents.ts';
import { setBasis } from './finance.ts';
import type { Runner } from './jobs/runner.ts';
import type { Comms } from './comms.ts';
import { commitments } from './briefing/commitments.ts';
import type { Approvals } from './approvals.ts';
import type { Push } from './push.ts';
import type { Hub } from './hub/sync.ts';
import type { City } from './city.ts';
import { SCOPES, type IngestAuth } from './ingest-auth.ts';
import { createAgentApi, type WindowTokens } from './agent-api.ts';
import type { NoteSearch } from './note-search.ts';

// A connector's own OAuth sign-in (Strava, Etsy): connect gives the provider URL; its callback carries a one-time state.
interface OAuthFlow { connect(): Promise<string>; callback(params: URLSearchParams): Promise<void> }
export interface Deps {
  config: Config; vault: Vault; log: EventLog; index: Index;
  notes?: NoteSearch;
  restart?: () => void;
  holdSchedules?: (hold:boolean) => void;
  backgroundBusy?: () => boolean;
  policy: ReturnType<typeof createPolicy>; appDir: string;
  teamRuns?: { start(o: { team: string; task: string; cwd: string }): Promise<{ jobId: string }>; delegate(c: any, a: unknown): Promise<Record<string, unknown>> };
  models?: Pick<ModelManager, 'status' | 'load' | 'unload' | 'close' | 'choices' | 'choose' | 'codexUsed' | 'add'> & Partial<Pick<ModelManager, 'discover'>>;
  chat?: ChatService;
  capabilities?: ReturnType<typeof createCapabilities>;
  speech?: Speech;
  memory?: import('./memory.ts').Memory;
  memorySuggestions?: import('./memory-suggest.ts').MemorySuggestions;
  instructions?: Instructions; keys?: () => Promise<object>;   // Settings: custom instructions; key names, set or not set (never values)
  voice?: VoiceTurn;
  studio?: Studio;
  codeDir?: string;
  lifecycle?: import('./restarts.ts').Lifecycle;
  harness?: Harness;
  gcal?: Gcal;
  plaid?: { linkToken(): Promise<string>; exchange(publicToken: unknown): Promise<{ itemId: string }>; transactions(): object[] };
  google?: GoogleOAuth;
  gmail?: Gmail;
  connectors?: Pick<ConnectorRegistry, 'records' | 'sync' | 'close'>;
  caps?: Pick<Caps, 'snapshot'>;
  kiwixFetch?: typeof fetch;
  knowledge?: Pick<Knowledge, 'registry' | 'search' | 'update'>;
  romantic?: { view(personId?: string): Promise<object> };
  finance?: { view(): Promise<object> };
  live?: { view(id: string, range: 'day' | '5d' | '1mo' | '90d' | '1y' | '5y'): Promise<object | null> };
  research?: { search(q: string): Promise<object>; board(id: string): Promise<object | null>; pulse(): Promise<object>; consensus(): Promise<object>; profile(symbol: string): Promise<object | null> };
  realEstate?: { view(): Promise<object> };
  marketMood?: { sentiment(): Promise<object>; heatmap(): Promise<object> };
  markets?: { view(): object; refresh(): Promise<void>; setKeys(keys: { fred?: unknown; eia?: unknown }): Promise<void> };
  weather?: { view(at?: { lat: unknown; lon: unknown }): Promise<object>; cities(at?: { lat: unknown; lon: unknown }): Promise<object>; setup(input: { city?: unknown }): Promise<object>; setCities(input: { cities?: unknown; reset?: unknown }): Promise<object> };
  wellness?: { view(): Promise<object>; check(body: unknown): Promise<object | 'invalid'>; mood(body: unknown): Promise<object | 'invalid'> };
  strava?: OAuthFlow; etsy?: OAuthFlow;
  projects?: { create(body: unknown): Promise<{ project: object } | { error: string; status: number }>; patch(id: string, body: unknown): Promise<object | null | 'invalid' | 'taken' | 'stale-step'>; trash(id: string): Promise<string[] | null> };
  ingestAuth?: IngestAuth;
  ingest?: Partial<Record<string, (body: unknown) => Promise<object>>>;
  professional?: { view(): Promise<object>; importLinkedIn(zip: Buffer): Promise<object> };
  // Serializes People note writes with the Contacts/iMessage/calendar syncs so neither overwrites the other.
  peopleQueue?: <T>(fn: () => Promise<T>) => Promise<T>;
  agents?: Agents;
  city?: City;
  overnight?: Overnight;
  agentControl?: AgentControl;
  attention?: import('./attention.ts').Attention;
  meetings?: import('./meetings.ts').Meetings;
  scenarios?: import('./scenarios.ts').Scenarios;
  mapFixes?: import('./map-fixes.ts').MapFixStore;
  watches?: import('./watches.ts').Watches & { agents(): { id: string; label: string; local: boolean }[] };
  runner?: Runner;
  comms?: Comms;
  missionPlans?: ReturnType<typeof createMissions>;
  followUps?: ReturnType<typeof import('./follow-ups.ts').createFollowUps>;
  windows?: WindowTokens;
  approvals?: Approvals;
  push?: Push;
  schedule?: () => unknown[];
  hub?: { sync: Hub; importAll(items?: string[]): Promise<object>; refresh(): Promise<void> };
  setupCode?: string; // required for the first passkey once the helios-agent user exists
  build?: {number:number|null;revision:string|null;source:string;dirty:boolean|null;latest:number}|null;
  releases?: () => Promise<unknown>;
  probe?: Probe; heartbeatMs?: number; version?: string; now?: () => number;
}

const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.plaid.com/link/v2/stable/link-initialize.js; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-src 'self' https://cdn.plaid.com; frame-ancestors 'none'";
const gzipAsync = promisify(gzip);
const COLLECTION_GZIP_MIN_BYTES = 8 * 1024;

function acceptsGzip(header: string | undefined): boolean {
  const codings = (header ?? '').split(',').map(coding => coding.trim())
    .filter(coding => /^gzip(?:\s*;|$)/i.test(coding));
  return codings.length > 0 && codings.every(coding => {
    const match = /^gzip(?:\s*;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(coding);
    return !!match && Number(match[1] ?? 1) > 0;
  });
}
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const CHAT_ID = /^chat-[0-9a-f-]{36}$/;
// Only Daniel's own fields, strictly shaped (R2). Returns null when anything else is present or malformed.
const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
// A real calendar day (round-trips, so no 2026-02-31), not in the future.
const day = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && new Date(Date.parse(`${v}T00:00:00Z`) || 0).toISOString().startsWith(v) && Date.parse(`${v}T00:00:00`) <= Date.now();
const tuples = (v: unknown, ok: (t: unknown[]) => boolean) => Array.isArray(v) && v.length <= 500 && v.every(t => Array.isArray(t) && ok(t));
const PERSON_FIELDS: Record<string, (v: unknown) => boolean> = {
  circle: v => CIRCLES.includes(v as string),
  cadence: v => [7, 14, 21, 30, 60].includes(v as number),
  bring: v => tuples(v, t => t.length === 2 && str(t[0], 500) && (t[0] as string).trim() !== '' && typeof t[1] === 'boolean'),
  log: v => tuples(v, t => t.length === 3 && day(t[0]) && str(t[1], 200) && str(t[2], 500)),
  romantic: v => typeof v === 'boolean',
  relation: v => str(v, 40),
  since: v => validSince(v),
  bday: v => validBday(v),
};
function personPatch(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const keys = Object.keys(input);
  return keys.length && keys.every(k => Object.hasOwn(PERSON_FIELDS, k) && PERSON_FIELDS[k]((input as any)[k])) ? input as Record<string, unknown> : null;
}

const json = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
};

// The socket's trust rests on its directory: only Daniel's user may reach it. Refuse anything else, and only ever
// remove a stale socket left by a crash (never a regular file, never a live brain's socket).
async function prepareSocket(path: string) {
  const dir = await stat(dirname(path));
  if (dir.uid !== process.getuid!() || dir.mode & 0o077) throw new Error(`helios: socket directory ${dirname(path)} must be owned by you with mode 0700`);
  const st = await lstat(path).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  if (!st) return;
  if (!st.isSocket()) throw new Error(`helios: refusing to replace non-socket at ${path}`);
  const live = await new Promise<boolean>((ok) => { const c = connect(path, () => { c.destroy(); ok(true); }); c.on('error', () => ok(false)); });
  if (live) throw new Error(`helios: another brain is already listening on ${path}`);
  await unlink(path);
}

const badItems = (v: unknown) => !Array.isArray(v) || !v.length || v.length > 500 || v.some(x => typeof x !== 'string' || x.length > 200);

export async function startServer(deps: Deps): Promise<{ url: string; auth: Auth; close(): Promise<void> }> {
  const { config, index } = deps;
  const hosts = new Set(config.hosts);
  const clients = new Map<ServerResponse, IncomingMessage | null>();
  const broadcast = (event: 'data' | 'voice', payload: object) => {
    for (const [c, req] of [...clients]) {
      if (req && !auth.sessionActive(req)) { clients.delete(c); if (!c.destroyed && !c.writableEnded) c.end(); continue; }
      if (c.destroyed || c.writableEnded) { clients.delete(c); continue; }
      c.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    }
  };
  const send = (type: string) => broadcast('data', { type });
  index.onChange(send); // log events reach clients via Index.apply (wired in main.ts) -> onChange
  deps.comms?.onChange(() => send('comms'));
  const health = createHealth(deps.probe ?? realProbe, deps.version ?? 'unavailable', undefined, deps.codeDir, deps.lifecycle);
  const missions = deps.missionPlans ?? createMissions(deps.vault,deps.overnight,Date.now,deps.harness);
  const decisions = createDecisionHistory(deps.vault);
  const continuity = createContinuity(config.dataDir, async target => {
    const id = target.page;
    if (target.section === 'command') return !target.mission || (await missions.list()).missions.some(m => m.id === target.mission);
    if (target.section === 'projects') return id === 'p-overview' || index.list('projects').some(p => 'id' in p && p.id === id);
    if (id === 'start') return true;
    const sessions = deps.harness?.list() ?? [];
    if (sessions.some(s => s.id === id && (s.sensitivity !== 'cloud' || s.backend.startsWith('Local')))) return false;
    const path = index.notePath('chats',id);
    if (!path || !path.startsWith('Chats/')) return false;
    try {
      const {fm} = await deps.vault.read(path);
      return (fm.type === 'chat' || fm.type === 'harness' && !String(fm.backend).startsWith('Local')) && fm.id === id &&
        fm.sensitivity === 'cloud' && await deps.vault.sensitivityFor(path) === 'cloud';
    } catch { return false; }
  });
  const root = resolve(deps.appDir);
  const realRoot = await realpath(root);
  const auth = await createAuth(config, deps.now, deps.setupCode);
  async function terminalFolder(id: string) {
    try {
      if (!deps.harness || deps.harness.get(id).archived) throw Error();
      const project = await deps.harness.projectFolder(id);
      if (project.worktreeSetup) throw Error();
      return project.path;
    } catch { throw new HttpError(404,'This project checkout is unavailable for a terminal'); }
  }
  const terminals = deps.harness ? createRemoteTerminals({folder:terminalFolder,protectedPaths:[deps.vault.root,config.dataDir]}) : undefined;
  const agentApi = deps.approvals ? createAgentApi({ vault: deps.vault, log: deps.log, policy: deps.policy, approvals: deps.approvals, ...(deps.gmail ? { sendDraft: deps.gmail.sendDraft } : {}), ...(deps.teamRuns ? { delegate: deps.teamRuns.delegate } : {}), ...(deps.comms ? { comms: deps.comms } : {}), ...(deps.notes ? { notes: deps.notes } : {}) }) : undefined;

  // Only content-addressed build assets can skip revalidation.
  // The desktop socket gets it plain; Electron's proxy passes bodies through untouched.
  const zipped = new Map<string, { etag: string; data: Buffer }>();
  async function serveStatic(path: string, req: IncomingMessage, res: ServerResponse, local: boolean) {
    let file: string, info: Awaited<ReturnType<typeof stat>>;
    try {
      file = resolve(root, '.' + (path === '/' ? '/index.html' : decodeURIComponent(path)));
      if (!file.startsWith(root + sep)) return json(res, 404, { error: 'Not found' });
      file = await realpath(file);
      if (!file.startsWith(realRoot + sep)) return json(res, 404, { error: 'Not found' });
      info = await stat(file);
    } catch { return json(res, 404, { error: 'Not found' }); }
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    const etag = `W/"${info.size.toString(36)}-${Math.trunc(Number(info.mtimeMs)).toString(36)}"`;
    const immutable = /^\/assets\/[a-z][a-z0-9-]*-[0-9a-f]{20}\.(?:js|webp)$/.test(path);
    const headers: Record<string, string> = { 'content-type': type, etag, 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache', vary: 'accept-encoding',
      ...(type.startsWith('text/html') ? { 'content-security-policy': CSP } : {}) };
    if (req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
    const compress = !local && acceptsGzip(req.headers['accept-encoding']) && info.size > 1024 &&
      /^(text\/|application\/(javascript|json)|image\/svg)/.test(type);
    const hit = compress ? zipped.get(file) : undefined;
    if (hit?.etag === etag) return res.writeHead(200, { ...headers, 'content-encoding': 'gzip' }).end(hit.data);
    let data: Buffer;
    try { data = await readFile(file); } catch { return json(res, 404, { error: 'Not found' }); }
    if (compress) {
      const packed = await gzipAsync(data);
      // Keep a bounded cache even across many local rebuilds.
      if (zipped.size >= 64) zipped.delete(zipped.keys().next().value!);
      zipped.set(file, { etag, data: packed });
      return res.writeHead(200, { ...headers, 'content-encoding': 'gzip' }).end(packed);
    }
    res.writeHead(200, headers).end(data);
  }

  async function raw(req: IncomingMessage, limit: number, message = 'Request too large'): Promise<Buffer<ArrayBuffer>> {
    let size = 0; const chunks: Buffer[] = [];
    for await (const chunk of req.iterator({ destroyOnReturn: false })) { size += chunk.length; if (size > limit) { req.resume(); throw new HttpError(413, message); } chunks.push(chunk); }
    return Buffer.concat(chunks);
  }
  async function body(req: IncomingMessage, limit = 64 * 1024): Promise<unknown> {
    const data = await raw(req, limit);
    try { return JSON.parse(data.toString('utf8')); } catch { throw new HttpError(400, 'Invalid request'); }
  }

  // Daniel confirming in person: a passkey step-up in a browser. On the socket only Electron's main process sets
  // x-helios-* (the proxy strips them from the renderer), after its native dialog.
  const confirmOwner = async (req: IncomingMessage, local: boolean) => {
    if (!local) return auth.requireStepUp(req);
    if (req.headers['x-helios-approver'] !== 'desktop') throw new HttpError(403, 'Confirm in the Helios app');
  };

  // Heartbeats for an open event stream. Each beat checks the session again, so signing a device out ends its stream.
  function keepAlive(req: IncomingMessage, res: ServerResponse, local: boolean, cleanup: () => void) {
    const hb = setInterval(() => {
      if ((!local && !auth.sessionActive(req)) || res.destroyed || res.writableEnded) {
        clearInterval(hb); cleanup();
        if (!res.destroyed && !res.writableEnded) res.end();
        return;
      }
      res.write(': hb\n\n');
    }, deps.heartbeatMs ?? 15_000);
    hb.unref();
    res.once('close', () => { clearInterval(hb); cleanup(); });
  }

  async function voiceEvents(res: ServerResponse, events: (signal: AbortSignal) => AsyncIterable<{ event: string; data: unknown }>) {
    const controller = new AbortController(); const abort = () => controller.abort();
    res.on('close', abort);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    try {
      for await (const event of events(controller.signal)) {
        if (res.destroyed) break;
        if (!res.write(`event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`)) {
          await new Promise<void>(resolve => {
            const finish = () => { res.removeListener('drain', finish); res.removeListener('close', finish); resolve(); };
            res.once('drain', finish); res.once('close', finish);
          });
        }
      }
    } catch { if (!res.destroyed) res.write('event: error\ndata: {"message":"Voice unavailable"}\n\n'); }
    finally { res.removeListener('close', abort); res.end(); }
  }

  // Single dispatch point for /api/* (behind the session guard below).
  const usage = createUsage();
  const touched = (paths: string[]) => Promise.all([...new Set(paths)].map(p => syncNote(deps.vault, index, p)));
  // Space edits share one manifest and may move the folders where page notes are saved.
  const queueSpaceWrite = createQueue();
  // Reserve only from Electron's main process. If it dies before restarting,
  // expire the reservation so a disconnected installer cannot freeze the brain.
  let writes = 0, reservation: ReturnType<typeof setTimeout> | undefined;
  function releaseUpdate() {
    clearTimeout(reservation);
    reservation = undefined;
    deps.holdSchedules?.(false);
  }
  async function updateReady() {
    const counts = (await deps.agentControl?.report(deps.overnight))?.counts;
    const working = deps.harness?.list().some(s=>!['idle','done','failed','cancelled'].includes(s.state));
    return !!counts && !counts.active && !counts.blocked && !working && !deps.chat?.busy?.() &&
      !deps.backgroundBusy?.() && !writes;
  }
  const versions = deps.vault.versions = createVersions(deps.vault, config.dataDir);
  const sweepVersions = () => void versions.sweep().catch(() => console.error('helios: old versions not cleared'));
  sweepVersions();
  const versionTimer = setInterval(sweepVersions, 86_400_000); versionTimer.unref();
  async function api(path: string, req: IncomingMessage, res: ServerResponse, local = false, session?:Session) {
    const projectPreview = /^\/api\/harness\/sessions\/(chat-[0-9a-f-]{36})\/(?:preview-servers|(preview|preview-revision)\/([0-9a-f-]{36})\/([1-9]\d{0,4}))$/.exec(path);
    if (projectPreview) {
      if (!terminals?.available || local || !session) return json(res,404,{error:'Remote preview unavailable'});
      if (req.method!=='GET') return json(res,405,{error:'Method not allowed'});
      res.setHeader('cache-control','no-store');
      res.setHeader('x-content-type-options','nosniff');
      const [,project,action,id,port]=projectPreview;
      if (!id) return json(res,200,{servers:await terminals.previewServers(session.hash,project)});
      if (action==='preview-revision') return json(res,200,await terminals.previewRevision(id,session.hash,project,Number(port)));
      const query = new URL(req.url!,'http://localhost').searchParams;
      const cancel = new AbortController();
      const disconnect=()=>cancel.abort();
      res.on('close',disconnect);
      try {
        // The authenticated origin carries an envelope, never a runnable development document.
        const result=await terminals.preview(id,session.hash,project,Number(port),query.get('path') || '/',query.get('head')==='1',cancel.signal);
        if (!res.destroyed) return json(res,200,result);
      } finally { res.removeListener('close',disconnect); }
      return;
    }
    const projectTerminal = /^\/api\/harness\/sessions\/(chat-[0-9a-f-]{36})\/terminal(?:\/([0-9a-f-]{36}))?$/.exec(path);
    if (projectTerminal) {
      if (!terminals?.available || local || !session) return json(res,404,{error:'Remote terminal unavailable'});
      const [,project,id] = projectTerminal;
      res.setHeader('cache-control','no-store');
      if (req.method==='POST' && !id) {
        const input = await body(req,4096);
        if (!input || typeof input!=='object' || Array.isArray(input) || Object.keys(input).some(key=>key!=='preview') ||
            'preview' in input && input.preview!==true) throw new HttpError(400,'Invalid terminal start request');
        const preview='preview' in input && input.preview===true;
        await auth.requireStepUp(req);
        const checkout = await terminalFolder(project);
        await deps.log.append({type:'approval',agent:'owner',action:'local.write',outcome:'done',by:'passkey',
          title:preview ? 'Approved opening a remote project terminal with preview' : 'Approved opening a remote project terminal',detail:project});
        const opened = await terminals.open(session.hash,project,()=>auth.sessionActive(req),checkout,preview);
        if (res.destroyed) { terminals.act(opened.id,session.hash,project,{action:'close'}); return; }
        return json(res,201,opened);
      }
      if (id && req.method==='GET') {
        const after = Number(new URL(req.url!,'http://localhost').searchParams.get('after') ?? -1);
        if (!Number.isSafeInteger(after) || after < -1) throw new HttpError(400,'Invalid terminal revision');
        return json(res,200,terminals.state(id,session.hash,project,after));
      }
      if (id && req.method==='POST') return json(res,200,terminals.act(id,session.hash,project,await body(req,400 * 1024)));
      return json(res,405,{error:'Method not allowed'});
    }
    if (path === '/api/update-readiness') {
      res.setHeader('cache-control','no-store');
      const marker = req.headers['x-helios-control'];
      if (local && req.method === 'GET') return json(res,200,{ready:!reservation && await updateReady()});
      if (!local || req.method !== 'POST' || (marker !== 'reserve-update' && marker !== 'release-update'))
        return json(res,403,{error:'Local desktop only'});
      if (marker === 'release-update') {
        if (reservation) releaseUpdate();
        return json(res,200,{ready:false});
      }
      if (reservation || writes) return json(res,409,{ready:false});
      const lease = reservation = setTimeout(releaseUpdate,180_000).unref();
      try {
        deps.holdSchedules?.(true);
        if (await updateReady() && lease === reservation) return json(res,200,{ready:true});
      } catch (error) {
        if (lease === reservation) releaseUpdate();
        throw error;
      }
      if (lease === reservation) releaseUpdate();
      return json(res,409,{ready:false});
    }
    if (path === '/api/restart') {
      const control = req.headers['x-helios-control'];
      if (!local || (control !== 'restart' && control !== 'update-restart')) return json(res, 403, { error: 'Use the native Helios restart menu' });
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.restart) return json(res, 503, { error: 'Restart unavailable' });
      if (control === 'update-restart') {
        const held = reservation;
        if (!held || !await updateReady() || held !== reservation) return json(res,409,{error:'Check for active work and retry the update.'});
      } else if (reservation) return json(res,409,{error:'Update already in progress.'});
      res.once('finish', () => setImmediate(() => deps.restart?.()));
      return json(res, 202, { ok: true });
    }
    if (path === '/api/google/connect') {
      res.setHeader('cache-control', 'no-store');
      res.setHeader('referrer-policy', 'no-referrer');
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.google) return json(res, 503, { error: 'Google OAuth unavailable' });
      return json(res, 200, { url: await deps.google.connect(String(req.headers['x-helios-session'] ?? 'desktop')) });
    }
    const mailSend = /^\/api\/mail\/(mail-[a-f0-9]{64})\/send$/.exec(path);
    if (mailSend) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.gmail) return json(res, 503, { error: 'Mail unavailable' });
      await auth.requireStepUp(req);
      let input: any;
      try {
        input = JSON.parse((await raw(req, 4096)).toString('utf8'));
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => k !== 'version') || typeof input.version !== 'string') throw new Error();
      } catch (e) { if (e instanceof HttpError) throw e; return json(res, 400, { error: 'Invalid send request' }); }
      const result = await deps.gmail.send(mailSend[1], input.version, async detail => ({ id: randomUUID(), agent: 'triage', action: 'send', detail, at: new Date(deps.now?.() ?? Date.now()).toISOString(), by: 'passkey' }));
      return json(res, 200, result);
    }
    const pullSubmission = /^\/api\/harness\/sessions\/(chat-[0-9a-f-]{36})\/pull\/(preview|submit)-(review|reviewers|reply|creation|merge|hosted-comment|hosted-resolution)$/.exec(path);
    if (pullSubmission) {
      const [,id,action,scope] = pullSubmission;
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.harness) return json(res, 503, { error: 'Harness unavailable' });
      res.setHeader('cache-control', 'no-store');
      if (action === 'submit') {
        await confirmOwner(req, local);
      }
      const input = await body(req, 32 * 1024);
      try {
        const by=local?'desktop':'passkey';
        if(scope==='hosted-comment')return json(res,200,action==='preview'
          ? await deps.harness.previewHostedComment(id,input) : await deps.harness.submitHostedComment(id,input,by));
        if(scope==='hosted-resolution')return json(res,200,action==='preview'
          ? await deps.harness.previewHostedResolution(id,input) : await deps.harness.submitHostedResolution(id,input,by));
        if(scope==='merge')return json(res,200,action==='preview'
          ? await deps.harness.previewPullMerge(id,input) : await deps.harness.submitPullMerge(id,input,by));
        if(scope==='creation')return json(res,200,action==='preview'
          ? await deps.harness.previewPullCreation(id,input) : await deps.harness.submitPullCreation(id,input,by));
        if(scope==='reply')return json(res,200,action==='preview'
          ? await deps.harness.previewReviewReply(id,input) : await deps.harness.submitReviewReply(id,input,by));
        if(scope==='reviewers')return json(res,200,action==='preview'
          ? await deps.harness.previewReviewerRequest(id,input) : await deps.harness.submitReviewerRequest(id,input,by));
        return json(res, 200, action === 'preview'
          ? await deps.harness.previewPullSubmission(id,input) : await deps.harness.submitPullSubmission(id,input,by));
      } catch (error) {
        return json(res, 400, { error: (error as Error).message });
      }
    }
    const projectFileSave = /^\/api\/harness\/sessions\/(chat-[0-9a-f-]{36})\/files\/(preview|submit)-save$/.exec(path);
    if (projectFileSave) {
      const [,id,action]=projectFileSave, submitting=action==='submit';
      if (req.method!=='POST') return json(res,405,{error:'Method not allowed'});
      if (!deps.harness) return json(res,503,{error:'Harness unavailable'});
      res.setHeader('cache-control','no-store');
      if (submitting) {
        await confirmOwner(req, local);
      }
      const value=await body(req,2 * 1024 * 1024);
      if (!value || typeof value!=='object' || Array.isArray(value)) return json(res,400,{error:'Invalid project file edit'});
      const {path:file,repository,revision,text,confirmation,...extra}=value as Record<string,unknown>;
      if (Object.keys(extra).length || typeof file!=='string' || typeof revision!=='string' || typeof text!=='string' ||
          repository!==undefined && (typeof repository!=='string' || !repository || repository.length>4096 || repository.includes('\0')) ||
          (submitting ? typeof confirmation!=='string' || !/^[a-f0-9]{64}$/.test(confirmation) : confirmation!==undefined)) {
        return json(res,400,{error:'Invalid project file edit'});
      }
      const input={path:file,revision,text};
      const controller=new AbortController(), abort=()=>controller.abort();
      if (!submitting) res.once('close',abort);
      try {
        const result=submitting
          ? await deps.harness.submitProjectFileSave(id,input,confirmation as string,local?'desktop':'passkey',repository as string|undefined)
          : await deps.harness.previewProjectFileSave(id,input,controller.signal,repository as string|undefined);
        if (!res.destroyed) return json(res,200,result);
      } catch (error) {
        const message=(error as Error).message;
        if (!res.destroyed) return json(res,/changed/.test(message)?409:400,{error:message});
      } finally { res.removeListener('close',abort); }
      return;
    }
    const gitApproval = /^\/api\/harness\/sessions\/(chat-[0-9a-f-]{36})\/git\/(preview|submit)-(remove-worktree(?:-group)?|commit|push|restore|rewind|init|publish|switch-branch)$/.exec(path);
    if (gitApproval) {
      const [,id,action,operation] = gitApproval, submitting = action === 'submit';
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.harness) return json(res, 503, { error: 'Harness unavailable' });
      res.setHeader('cache-control', 'no-store');
      if (submitting) {
        await confirmOwner(req, local);
      }
      try {
        const input = await body(req, 32 * 1024) as Record<string, unknown>;
        const by = local ? 'desktop' : 'passkey';
        const revision = typeof input?.revision === 'string' && /^[a-f0-9]{64}$/.test(input.revision) ? input.revision : undefined;
        if(operation==='remove-worktree-group'){
          if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>key!=='revision')||
            (submitting||Object.hasOwn(input,'revision'))&&!revision)throw Error('Invalid workspace cleanup request');
          return json(res,200,submitting ? await deps.harness.removeWorktreeGroup(id,revision!,by) :
            await deps.harness.previewWorktreeGroupRemoval(id,revision));
        }
        if(operation==='switch-branch'){
          if(!input||Array.isArray(input)||typeof input.ref!=='string'||Object.keys(input).some(key=>!['ref','revision','create'].includes(key))||
            Object.hasOwn(input,'create')&&input.create!==true||
            (submitting||Object.hasOwn(input,'revision'))&&!revision)throw Error('Invalid Git branch switch request');
          return json(res,200,submitting ? await deps.harness.switchBranch(id,input.ref,revision!,by,input.create===true) :
            await deps.harness.previewBranchSwitch(id,input.ref,revision,input.create===true));
        }
        if(operation==='rewind'){
          if(!input||Array.isArray(input)||typeof input.turnId!=='string'||!/^[a-f0-9-]{36}$/.test(input.turnId)||
            typeof input.sequence!=='number'||!Number.isSafeInteger(input.sequence)||input.sequence<1||
            Object.keys(input).some(key=>key!=='turnId'&&key!=='sequence'&&key!=='revision')||
            (submitting||Object.hasOwn(input,'revision'))&&!revision)throw Error('Invalid worktree rewind request');
          if(submitting)return json(res,200,await deps.harness.rewindWithRestore(id,input.turnId,input.sequence,revision!,by));
          const preview=await deps.harness.previewRewindRestore(id,input.turnId,input.sequence);
          if(input.revision!==undefined&&input.revision!==preview.revision)throw Error('The checkout changed. Review the restore again.');
          return json(res,200,preview);
        }
        if(operation==='init'){
          if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>key!=='revision')||
            (submitting||Object.hasOwn(input,'revision'))&&!revision)throw Error('Invalid Git initialization request');
          return json(res,200,submitting ? await deps.harness.initializeGit(id,revision!,by) :
            await deps.harness.previewGitInit(id,revision));
        }
        if(operation==='restore'){
          if(!input||Array.isArray(input)||typeof input.checkpoint!=='string'||!/^[a-f0-9-]{36}$/.test(input.checkpoint)||
            Object.keys(input).some(key=>key!=='checkpoint'&&key!=='revision')||
            (submitting||Object.hasOwn(input,'revision'))&&!revision)throw Error('Invalid checkpoint restore request');
          return json(res,200,submitting ? await deps.harness.restoreCheckpoint(id,input.checkpoint,revision!,by) :
            await deps.harness.previewCheckpointRestore(id,input.checkpoint,revision));
        }
        if(operation==='publish'){
          if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.name!=='string'||typeof input.private!=='boolean'||
            Object.keys(input).some(key=>key!=='name'&&key!=='private'&&key!=='revision')||
            (submitting||Object.hasOwn(input,'revision'))&&!revision)throw Error('Invalid GitHub publication request');
          return json(res,200,submitting ? await deps.harness.submitPublish(id,input.name,input.private,revision!,by) :
            await deps.harness.previewPublish(id,input.name,input.private,revision));
        }
        if(operation==='push'){
          if(!input||Array.isArray(input)||typeof input.repository!=='string'||
            Object.keys(input).some(key=>key!=='repository'&&key!=='revision')||
            (submitting||Object.hasOwn(input,'revision'))&&!revision)throw Error('Invalid Git push request');
          return json(res,200,submitting ? await deps.harness.submitPush(id,input.repository,revision!,by) :
            await deps.harness.previewPush(id,input.repository,revision));
        }
        if (operation === 'commit') {
          if (!input || Array.isArray(input) || typeof input.message !== 'string' ||
            Object.keys(input).some(key=>key!=='message'&&key!=='revision') ||
            (submitting || Object.hasOwn(input,'revision')) && !revision) throw Error('Invalid Git commit request');
          return json(res,200,submitting
            ? await deps.harness.createCommit(id,input.message,revision!,by)
            : await deps.harness.previewCommit(id,input.message,revision));
        }
        if (!input || Array.isArray(input) || typeof input.checkout !== 'string' || !input.checkout ||
          input.checkout.length > 4096 || /[\0\r\n]/.test(input.checkout) || Object.keys(input).length !== (submitting ? 2 : 1) ||
          submitting && !revision) {
          throw Error('Invalid worktree removal request');
        }
        return json(res, 200, submitting
          ? await deps.harness.removeWorktree(id,input.checkout,revision!,by)
          : await deps.harness.previewWorktreeRemoval(id,input.checkout));
      } catch (error) {
        return json(res, 400, { error: (error as Error).message });
      }
    }
    if (/^\/api\/harness\/projects\/(preview|submit|cancel)-clone$/.test(path)) {
      if (req.method!=='POST') return json(res,405,{error:'Method not allowed'});
      if (!deps.harness) return json(res,503,{error:'Harness unavailable'});
      res.setHeader('cache-control','no-store');
      const submitting=path.endsWith('/submit-clone');
      if (submitting) {
        await confirmOwner(req, local);
      }
      try {
        const input=await body(req,8192) as Record<string, unknown>;
        const validId=typeof input?.requestId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input.requestId) ? input.requestId : undefined;
        if(path.endsWith('/cancel-clone')){
          if(!validId||Object.keys(input).length!==1)throw Error('Invalid clone request');
          return json(res,200,deps.harness.cancelClone(validId));
        }
        const fields=submitting?['repository','parent','revision','requestId']:['repository','parent'];
        if (!input || Array.isArray(input) || typeof input.repository!=='string' || typeof input.parent!=='string' ||
          Object.keys(input).some(key=>!fields.includes(key)) || input.requestId!==undefined&&!validId ||
          submitting && (typeof input.revision!=='string'||!/^[a-f0-9]{64}$/.test(input.revision))) {
          throw Error('Invalid clone request');
        }
        return json(res,200, submitting ? await deps.harness.submitClone(input.repository,input.parent,input.revision as string,local?'desktop':'passkey',validId) :
          await deps.harness.previewClone(input.repository,input.parent));
      } catch (error) { return json(res,400,{error:(error as Error).message}); }
    }
    if (path.startsWith('/api/harness/')) return harnessHttp(deps.harness, path, req, res, local);
    // Daniel adds someone himself: a new note, or the person of that name moved into the circle.
    if (path === '/api/people' && req.method === 'POST') {
      const input = await body(req, 16 * 1024), queue = deps.peopleQueue ?? (fn => fn());
      const r = await queue(() => addPerson(deps.vault, input));
      if (typeof r === 'string') return json(res, 400, { error: r });
      index.upsert('people', r.record as never, await deps.vault.read((r.record as any).provenance.ref));
      return json(res, r.created ? 201 : 200, r.record);
    }
    const personId = /^\/api\/people\/([A-Za-z0-9-]{1,80})$/.exec(path)?.[1];
    if (personId) {
      if (req.method === 'DELETE') {
        const queue = deps.peopleQueue ?? (fn => fn());
        const paths = await queue(() => trashPerson(deps.vault, personId));
        if (!paths) return json(res, 404, { error: 'Unknown person' });
        await touched(paths);
        return json(res, 200, { ok: true });
      }
      if (req.method !== 'PATCH') return json(res, 405, { error: 'Method not allowed' });
      const patch = personPatch(await body(req, 256 * 1024));
      if (!patch) return json(res, 400, { error: 'Only circle, cadence, bring, log, romantic, relation, since and birthday can change' });
      const queue = deps.peopleQueue ?? (fn => fn());
      const record = await queue(async () => {
        const n = (await peopleNotes(deps.vault)).notes.find(x => x.fm.type === 'person' && x.fm.id === personId);
        if (!n) return null;
        if (patch.bday !== undefined && n.fm.contactId) return 'contacts' as const;   // Contacts owns a contact's birthday
        const fm: Record<string, unknown> = { ...n.fm, ...patch };
        // Moving into Romantic makes them a partner; moving out ends it.
        if (patch.circle !== undefined && patch.romantic === undefined) fm.romantic = patch.circle === 'Romantic';
        // A logged hangout newer than the last known contact becomes the last contact.
        const latest = (patch.log as string[][] | undefined)?.map(l => l[0]).sort().pop();
        const at = latest && new Date(`${latest}T12:00:00`).toISOString(), prev = Date.parse(String((n.fm.lastContact as any)?.at));
        if (at && !(prev >= Date.parse(at))) fm.lastContact = { at, via: 'manual' };
        const note = await deps.vault.write(n.path, fm as never, n.body);
        index.upsert('people', personRecord(note), note);
        return personRecord(note);
      });
      if (record === 'contacts') return json(res, 400, { error: 'Change their birthday in Contacts; Helios picks it up on the next sync' });
      return record ? json(res, 200, record) : json(res, 404, { error: 'Unknown person' });
    }
    // One notify.read event per Mark read; no ids marks every unread notification.
    if (path === '/api/notifications/read') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      const input = await body(req, 64 * 1024) as any;
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => k !== 'ids')
        || ('ids' in input && (!Array.isArray(input.ids) || input.ids.length > 1000 || input.ids.some((x: unknown) => typeof x !== 'string' || x.length > 100))))
        return json(res, 400, { error: 'Give ids, or nothing to mark all read' });
      const unread = (index.list('notifications') as { id: string; read: boolean }[]).filter(n => !n.read).map(n => n.id);
      const ids = input.ids ? input.ids.filter((id: string) => unread.includes(id)) : unread;
      if (ids.length) await deps.log.append({ type: 'notify.read', title: `Marked ${ids.length} read`, ids });
      return json(res, 200, { read: ids.length });
    }
    // Comms (spec 2026-11-22): Daniel's side. Agents post through /api/agent/comms_* with their job token.
    if (path === '/api/comms' || path.startsWith('/api/comms/')) {
      if (!deps.comms) return json(res, 503, { error: 'Comms unavailable' });
      const fail = (e: unknown) => json(res, 400, { error: (e as Error).message });
      if (path === '/api/comms') return req.method === 'GET' ? json(res, 200, await deps.comms.overview()) : json(res, 405, { error: 'Method not allowed' });
      if (path === '/api/comms/follow-ups') {
        res.setHeader('cache-control','no-store');
        if (!deps.followUps) return json(res,503,{error:'Follow-ups unavailable'});
        if (req.method==='GET') return json(res,200,await deps.followUps.list());
        if (req.method!=='POST') return json(res,405,{error:'Method not allowed'});
        const input=await body(req,12*1024);
        try { return json(res,200,await deps.followUps.apply(input)); }
        catch { return json(res,400,{error:'Check the follow-up, date and delivery status before trying again.'}); }
      }
      if (path === '/api/comms/channels') {
        if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
        try { return json(res, 201, await deps.comms.createChannel(await body(req, 4 * 1024) as any)); } catch (e) { return fail(e); }
      }
      if (path === '/api/comms/search') return req.method === 'GET' ? json(res, 200, await deps.comms.search(new URL(req.url!, 'http://x').searchParams.get('q'))) : json(res, 405, { error: 'Method not allowed' });
      const ch = /^\/api\/comms\/channels\/([a-z0-9][a-z0-9-]{0,39})$/.exec(path);
      if (ch) {
        try {
          if (req.method === 'PATCH') return json(res, 200, await deps.comms.updateChannel(ch[1], await body(req, 4 * 1024) as any));
          if (req.method === 'DELETE') return json(res, 200, await deps.comms.archiveChannel(ch[1]));
          return json(res, 405, { error: 'Method not allowed' });
        } catch (e) { return (e as Error).message === 'No such channel' ? json(res, 404, { error: 'No such channel' }) : fail(e); }
      }
      const one = /^\/api\/comms\/([a-z0-9][a-z0-9-]{0,39})\/messages\/(m-[0-9a-f-]{36})$/.exec(path);
      if (one) {
        try {
          if (req.method === 'DELETE') return json(res, 200, await deps.comms.deleteMessage(one[1], one[2]));
          if (req.method === 'PATCH') return json(res, 200, await deps.comms.updateMessage(one[1], one[2], await body(req, 4 * 1024) as any));
          return json(res, 405, { error: 'Method not allowed' });
        } catch (e) { return /^No such/.test((e as Error).message) ? json(res, 404, { error: (e as Error).message }) : fail(e); }
      }
      const react = /^\/api\/comms\/([a-z0-9][a-z0-9-]{0,39})\/messages\/(m-[0-9a-f-]{36})\/reactions$/.exec(path);
      if (react) {
        if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
        try { return json(res, 200, await deps.comms.react(react[1], react[2], ((await body(req, 1024)) as any)?.emoji)); }
        catch (e) { return /^No such/.test((e as Error).message) ? json(res, 404, { error: (e as Error).message }) : fail(e); }
      }
      const stop = /^\/api\/comms\/jobs\/(job-[0-9a-f-]{36})\/stop$/.exec(path);
      if (stop) {
        if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
        return await deps.comms.stop(stop[1]) ? json(res, 200, { ok: true }) : json(res, 409, { error: 'That agent isn\'t working' });
      }
      const msgs = /^\/api\/comms\/([a-z0-9][a-z0-9-]{0,39})\/messages$/.exec(path);
      if (msgs) {
        try {
          if (req.method === 'GET') return json(res, 200, await deps.comms.messages(msgs[1]));
          if (req.method === 'POST') return json(res, 201, await deps.comms.post(msgs[1], await body(req, 64 * 1024) as any));
          return json(res, 405, { error: 'Method not allowed' });
        } catch (e) { return (e as Error).message === 'No such channel' ? json(res, 404, { error: 'No such channel' }) : fail(e); }
      }
      return json(res, 404, { error: 'Not found' });
    }
    if (path === '/api/continuity' || path === '/api/decisions') {
      res.setHeader('cache-control', 'no-store');
      try {
        if (path === '/api/continuity') {
          if (req.method === 'GET') return json(res, 200, await continuity.read());
          if (req.method === 'POST') return json(res, 200, await continuity.update(await body(req, 96 * 1024)));
        } else {
          const plans = (await missions.list()).missions;
          if (req.method === 'GET') return json(res, 200, await decisions.list(plans));
          if (req.method === 'POST') return json(res, 200, await decisions.add(await body(req, 80 * 1024), {
            missions: plans, projects: index.list('projects'), chats: index.list('chats')
          }));
        }
        return json(res, 405, {error:'Method not allowed'});
      } catch (e) {
        if (e instanceof ContinuityError || e instanceof DecisionError) return json(res, e.status, {error:e.message});
        throw e;
      }
    }
    if (path === '/api/missions') {
      res.setHeader('cache-control','no-store');
      try {
        if (req.method==='GET') return json(res,200,await missions.list());
        if (req.method==='POST') {
          const input=await body(req,320 * 1024);
          if (input && typeof input==='object' && 'project' in input &&
            !index.list('projects').some(p=>'id' in p && p.id===input.project))
            return json(res,400,{error:'Select an existing project.'});
          return json(res,200,await missions.apply(input));
        }
        return json(res,405,{error:'Method not allowed'});
      } catch (error) {
        if (error instanceof MissionError) return json(res,error.status,{error:error.message});
        throw error;
      }
    }
    if (path === '/api/meetings/transcribe') {
      res.setHeader('cache-control', 'no-store');
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (req.headers['recording-consent'] !== 'participants') return json(res, 403, { error: 'Confirm everyone agreed to recording.' });
      const mime = req.headers['content-type'] ?? '';
      if (!/^audio\/(webm|mp4|ogg|wav)(;.*)?$/i.test(mime)) return json(res, 415, { error: 'Unsupported recording format.' });
      if (!deps.speech) return json(res, 503, { error: 'Set up local speech on this Mac first.' });
      const audio = await raw(req, MAX_AUDIO_BYTES);
      if (!audio.length) return json(res, 400, { error: 'The recording is empty.' });
      const controller = new AbortController();
      res.once('close', () => controller.abort());
      try {
        const text = await deps.speech.stt(audio, mime, { signal: controller.signal });
        return json(res, 200, { text });
      } catch {
        if (!res.destroyed) return json(res, 503, { error: 'Check local speech and ffmpeg on the Mac, then try again.' });
        return;
      }
    }
    if (path === '/api/meetings' || path === '/api/scenarios') {
      res.setHeader('cache-control','no-store');
      const store = path === '/api/meetings' ? deps.meetings : deps.scenarios;
      if (!store) return json(res,503,{error:'Unavailable on this Mac'});
      if (req.method==='GET') { const id=new URL(req.url!,'http://x').searchParams.get('id'); return json(res,200,id && deps.meetings && store===deps.meetings ? await deps.meetings.get(id) : await store.list()); }
      if (req.method!=='POST') return json(res,405,{error:'Method not allowed'});
      const gone=new AbortController(); res.once('close',()=>gone.abort());
      return json(res,200,await store.act(await body(req,300*1024),gone.signal));
    }
    if (path === '/api/map' && req.method === 'POST' && deps.mapFixes) {
      await deps.mapFixes.act(await body(req, 8 * 1024));
      return json(res, 200, { ok: true });
    }
    if (path === '/api/attention') {
      res.setHeader('cache-control','no-store');
      if (!deps.attention) return json(res,503,{error:'Alerts unavailable'});
      if (req.method==='GET') return json(res,200,await deps.attention.view());
      if (req.method!=='POST') return json(res,405,{error:'Method not allowed'});
      const result=await deps.attention.act(await body(req,4096));
      return json(res,'error' in result?400:200,result);
    }
    if (path === '/api/agent-control') {
      res.setHeader('cache-control','no-store');
      if (!deps.agentControl) return json(res,503,{error:'Agent control unavailable'});
      if (req.method==='GET') {
        const links=new Map<string,{mission:string;missionTitle:string;missionTask:string}>();
        for (const m of (await missions.list()).missions) for (const task of m.tasks) {
          for (const a of task.assignments) {
            const link={mission:m.id,missionTitle:m.title,missionTask:task.title};
            links.set(a.id,link);
            if (a.jobId) links.set(a.jobId,link);
          }
        }
        return json(res,200,await deps.agentControl.report(deps.overnight,links));
      }
      if (req.method!=='POST') return json(res,405,{error:'Method not allowed'});
      const result=await deps.agentControl.act(await body(req,8192));
      return json(res,'error' in result ? 400 : 200,result);
    }
    if (path === '/api/activity' || path === '/api/activity/review') {
      res.setHeader('cache-control','no-store');
      const reviewing=path.endsWith('/review');
      if (req.method!=='POST') return json(res,405,{error:'Method not allowed'});
      const input=await body(req,4096) as Record<string,unknown>;
      if (!reviewing && input?.jobId !== undefined) {
        const id=input.jobId;
        if(typeof id!=='string'||!/^job-[0-9a-f-]{36}$/.test(id)) return json(res,400,{error:'Invalid job'});
        const events=(await deps.log.activity()).filter(e=>e.jobId===id && isAgentJob(e));
        const run=foldJobs(events).runs.get(id);
        return run ? json(res,200,{run}) : json(res,404,{error:'Run no longer available'});
      }
      if (reviewing && deps.agentControl) {
        const result=await deps.agentControl.act({action:'review',jobId:input?.jobId,review:input?.review,detail:input?.detail});
        return json(res,'error' in result ? 400 : 200,result);
      }
      const report=activityReport(await deps.log.activity(),index.list('chats'),index.list('projects'),deps.harness?.activity()??[],reviewing?[]:(await missions.list()).missions);
      if (reviewing) {
        if (!input || typeof input.jobId!=='string' || (input.review!=='accepted' && input.review!=='reverted') ||
            typeof input.detail!=='string' || input.detail.length>500 ||
            !report.rows.some(r=>r.jobId===input.jobId && r.outcome==='done'))
          return json(res,400,{error:'Choose a completed job and a review outcome'});
        await deps.log.append({type:'job.review',jobId:input.jobId,review:input.review,detail:input.detail.trim(),title:'Job review'});
        return json(res,200,{ok:true});
      }
      const q=typeof input?.q==='string'?input.q.trim().slice(0,240):'';
      const after=typeof input?.after==='string'?Date.parse(input.after):NaN;
      const offset=typeof input?.offset==='number'&&Number.isSafeInteger(input.offset)?Math.max(0,input.offset):0;
      const before=typeof input?.before==='string'?Date.parse(input.before):NaN, end=Number.isFinite(before)?before:Date.now();
      extendTimeMachine(report.rows,(await decisions.list()).decisions);
      const found=filterTimeMachine(searchActivity(report.rows,q),input);
      const matches=found.filter(row=>(!Number.isFinite(after)||Date.parse(row.at)>=after)&&(!Number.isFinite(before)||Date.parse(row.at)<before));
      const tally=(rows:typeof found)=>{ const counts:Record<string,number>=Object.create(null); for(const row of rows) counts[row.kind]=(counts[row.kind]||0)+1; return counts; };
      const counts=tally(matches);
      // The same length of time just before, so a period can be compared with the one it follows.
      const previous=after<end?tally(found.filter(row=>Date.parse(row.at)>=after-(end-after)&&Date.parse(row.at)<after)):undefined;
      const skip=Array.isArray(input?.skip)?input.skip:[];   // left out of the rows, still counted
      const rows=matches.filter(r=>input?.kind ? r.kind===input.kind : !skip.includes(r.kind));
      const suggestions=recommendAgents(report.agents,q,deps.agents?.list()??[]);
      return json(res,200,{facets:timeMachineFacets(report.rows),summary:summarizeTimeMachine(rows),rows:rows.slice(offset,offset+80),total:rows.length,counts,previous,...(input?.period===true?{period:activitySummary(matches)}:{}),agents:report.agents,suggestions});
    }
    const night = /^\/api\/overnight(?:\/([0-9a-f-]{36})\/(cancel|review|remove|patch))?$/.exec(path);
    if (night) {
      res.setHeader('cache-control','no-store');
      const queue = deps.overnight;
      if (!queue) return json(res,503,{ error:'Overnight queue unavailable' });
      try {
        if (req.method==='GET' && !night[1]) return json(res,200,{items:queue.list(), choices:await queue.choices()});
        if (req.method==='GET' && night[2]==='patch') return json(res,200,await queue.patch(night[1]));
        if (req.method!=='POST' || night[2]==='patch') return json(res,405,{error:'Method not allowed'});
        if (!night[1]) return json(res,201,await queue.add(await body(req,32*1024)));
        await queue.act(night[1],night[2]);
        return json(res,200,{ok:true});
      } catch (e) {
        return json(res,400,{error:(e as NodeJS.ErrnoException).code ? 'Could not access overnight work' : (e as Error).message});
      }
    }
    const watch = /^\/api\/watches(?:\/(watch-[0-9a-f-]{36})(?:\/(pause|resume|check))?)?$/.exec(path);
    if (watch) {
      res.setHeader('cache-control', 'no-store');
      const { watches } = deps, [, id, act] = watch;
      if (!watches) return json(res, 503, { error: 'Watches unavailable' });
      try {
        if (!id && req.method === 'GET') return json(res, 200, { ...await watches.list(), agents: watches.agents() });
        if (!id && req.method === 'POST') {
          const made = await watches.add(await body(req, 16 * 1024));
          await touched([`Watches/${made.id}.md`]);
          return json(res, 201, made);
        }
        if (act && req.method === 'POST') { await watches.act(id, act as 'pause' | 'resume' | 'check'); return json(res, 200, { ok: true }); }
        if (id && !act && req.method === 'DELETE') {
          const gone = await watches.remove(id);
          if (!gone) return json(res, 404, { error: 'Unknown watch' });
          await touched(gone);
          return json(res, 200, { ok: true });
        }
        return json(res, 405, { error: 'Method not allowed' });
      } catch (e) {
        if (e instanceof HttpError) throw e;
        return json(res, 500, { error: 'Could not access watches' });
      }
    }
    if (path === '/api/jobs' && req.method === 'POST') {
      if (!deps.runner) return json(res, 503, { error: 'Jobs unavailable' });
      const input = await body(req, 16 * 1024) as any;
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !['agent', 'task', 'project', 'needs'].includes(k))
        || typeof input.agent !== 'string' || typeof input.task !== 'string' || !input.task.trim() || input.task.length > 4000
        || ('project' in input && (typeof input.project !== 'string' || input.project.length > 200)) || ('needs' in input && !['claude', 'codex'].includes(input.needs)))
        return json(res, 400, { error: 'Give an agent and a task' });
      try { return json(res, 201, await deps.runner.createJob({ agent: input.agent, task: input.task.trim(), project: input.project, needs: input.needs })); }
      catch (e) { return json(res, 400, { error: (e as Error).message }); }
    }
    const jobAct = /^\/api\/jobs\/(job-[0-9a-f-]{36})\/(cancel|resume)$/.exec(path);
    if (jobAct) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.runner) return json(res, 503, { error: 'Jobs unavailable' });
      const ok = jobAct[2] === 'cancel' ? await deps.runner.cancelJob(jobAct[1]) : await deps.runner.resumeJob(jobAct[1]);
      return ok ? json(res, 200, { ok: true }) : json(res, 409, { error: jobAct[2] === 'cancel' ? 'That job isn\'t running' : 'That job can\'t be resumed' });
    }
    if (path.startsWith('/api/hub/')) {
      if (!deps.hub) return json(res, 503, { error: 'Tool hub unavailable' });
      if (path === '/api/hub/plan' && req.method === 'GET') return json(res, 200, await deps.hub.sync.plan());
      if (path === '/api/hub/import' && req.method === 'POST') {
        const input = await body(req, 64 * 1024) as any, items = input?.items;
        if (!input || typeof input !== 'object' || Object.keys(input).some(k => k !== 'items') || (items !== undefined && badItems(items))) return json(res, 400, { error: 'Give the items to add' });
        const r = await deps.hub.importAll(items); await deps.hub.refresh(); return json(res, 200, r);
      }
      if (path === '/api/hub/apply' && req.method === 'POST') {
        const input = await body(req, 64 * 1024) as any;
        if (!input || typeof input !== 'object' || Object.keys(input).some(k => k !== 'items') || badItems(input.items)) return json(res, 400, { error: 'Give the items to sync' });
        try { const r = await deps.hub.sync.apply(input.items); await deps.hub.refresh(); return json(res, 202, r); }
        catch (e) { return json(res, 409, { error: (e as Error).message }); }
      }
      return json(res, 404, { error: 'Not found' });
    }
    if (path === '/api/push/key') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.push) return json(res, 503, { error: 'Push unavailable' });
      return json(res, 200, { publicKey: await deps.push.publicKey() });
    }
    if (path === '/api/push/subscribe') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.push) return json(res, 503, { error: 'Push unavailable' });
      try { await deps.push.subscribe(await body(req, 8 * 1024)); } catch (e) { if (e instanceof HttpError) throw e; return json(res, 400, { error: 'Invalid push subscription' }); }
      return json(res, 200, { ok: true });
    }
    if (path === '/api/pair') {
      if (!local) return json(res, 404, { error: 'Not found' }); // browsers pair through /api/auth/pair with a step-up
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (req.headers['x-helios-approver'] !== 'desktop') return json(res, 403, { error: 'Confirm in the Helios app' });
      return json(res, 200, auth.pair());
    }
    // Settings: signed-in browsers and phones. Signing one out is a tightening, so a session (TCP) or the socket is enough.
    if (path === '/api/devices') return req.method === 'GET' ? json(res, 200, auth.devices(local ? undefined : req)) : json(res, 405, { error: 'Method not allowed' });
    if (path === '/api/devices/others') return req.method === 'POST' ? json(res, 200, { signedOut: await auth.signOutOthers(local ? undefined : req) }) : json(res, 405, { error: 'Method not allowed' });
    const deviceRoute = /^\/api\/devices\/([0-9a-f]{32})$/.exec(path)?.[1];
    if (deviceRoute) {
      if (req.method !== 'DELETE') return json(res, 405, { error: 'Method not allowed' });
      return await auth.signOut(deviceRoute) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'That device is already signed out' });
    }
    // Passkeys: listing and renaming need a session (or the socket); removing one is a loosening of who can't get in, so it
    // needs a fresh passkey step-up (TCP) or the desktop app's native dialog (socket).
    if (path === '/api/passkeys') return req.method === 'GET' ? json(res, 200, auth.passkeyList(local ? undefined : req)) : json(res, 405, { error: 'Method not allowed' });
    const passkeyRoute = /^\/api\/passkeys\/([0-9a-f]{32})$/.exec(path)?.[1];
    if (passkeyRoute) {
      if (req.method === 'PATCH') { await auth.renamePasskey(passkeyRoute, (await body(req, 4 * 1024) as any)?.name); return json(res, 200, { ok: true }); }
      if (req.method !== 'DELETE') return json(res, 405, { error: 'Method not allowed' });
      await confirmOwner(req, local);
      return json(res, 200, { signedOut: await auth.removePasskey(passkeyRoute) });
    }
    if (path === '/api/approvals') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      return json(res, 200, deps.approvals?.pending() ?? []);
    }
    const approvalId = /^\/api\/approvals\/([0-9a-f-]{36})$/.exec(path)?.[1];
    if (approvalId) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      await confirmOwner(req, local);
      if (!deps.approvals) return json(res, 503, { error: 'Approvals unavailable' });
      const input = await body(req, 8 * 1024) as any;
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !['decision', 'remember', 'note'].includes(k))
        || !['approve', 'deny'].includes(input.decision) || ('remember' in input && typeof input.remember !== 'boolean')
        || ('note' in input && (typeof input.note !== 'string' || input.note.length > 4000))) return json(res, 400, { error: 'Invalid decision' });
      const r = await deps.approvals.decide(approvalId, input);
      if (r === 'unknown') return json(res, 404, { error: 'No such request, or it was already decided' });
      if (r === 'ended') return json(res, 409, { error: 'That job already ended' });
      return json(res, 200, { ok: true });
    }
    // Daniel's cost basis for a holding; read-only finance otherwise (no payment, transfer or trade route exists).
    const basisId = /^\/api\/holdings\/([A-Za-z0-9-]{1,120})\/basis$/.exec(path)?.[1];
    if (basisId) {
      if (req.method !== 'PATCH') return json(res, 405, { error: 'Method not allowed' });
      const input = await body(req, 64 * 1024) as any;
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => k !== 'lots') || !('lots' in input)) return json(res, 400, { error: 'Give lots, or null to use Plaid’s figures' });
      const r = await setBasis(deps.vault, index, basisId, input.lots);
      if (r === 'invalid') return json(res, 400, { error: 'Each lot needs shares above 0, a cost per share and a date' });
      return r ? json(res, 200, r) : json(res, 404, { error: 'Unknown holding' });
    }
    // The LinkedIn data export, as uploaded: a zip, read for Connections.csv only. People writes share the People queue.
    if (path === '/api/import/linkedin') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.professional) return json(res, 503, { error: 'Professional unavailable' });
      if (!/^application\/(zip|x-zip-compressed|octet-stream)$/.test(String(req.headers['content-type'] ?? '').split(';')[0])) return json(res, 415, { error: 'Upload the LinkedIn export zip' });
      const zip = await raw(req, 20 * 1024 * 1024, 'That file is too large for a LinkedIn export');
      const queue = deps.peopleQueue ?? (fn => fn());
      try { return json(res, 200, await queue(() => deps.professional!.importLinkedIn(zip))); }
      catch (e) { return json(res, 400, { error: /LinkedIn export/.test((e as Error).message) ? (e as Error).message : 'Couldn’t read that LinkedIn export' }); }
    }
    // Ingest tokens: minted after a passkey step-up (browser) or the desktop app's native dialog (socket), shown once; listing never shows a token.
    if (path === '/api/ingest-tokens') {
      if (!deps.ingestAuth) return json(res, 503, { error: 'Ingest unavailable' });
      if (req.method === 'GET') return json(res, 200, await deps.ingestAuth.list());
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      await confirmOwner(req, local);
      const input = await body(req, 1024) as any;
      if (!input || typeof input !== 'object' || Object.keys(input).some(k => k !== 'scope') || !SCOPES.includes(input.scope)) return json(res, 400, { error: 'Give a scope: health' });
      return json(res, 201, await deps.ingestAuth.mint(input.scope));
    }
    const ingestTokenId = /^\/api\/ingest-tokens\/([0-9a-f-]{36})$/.exec(path)?.[1];
    if (ingestTokenId) {
      if (req.method !== 'DELETE') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.ingestAuth) return json(res, 503, { error: 'Ingest unavailable' });
      return await deps.ingestAuth.revoke(ingestTokenId) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'Unknown token' });
    }
    if (path === '/api/professional/stage' && req.method === 'POST') {
      const moved = await moveRole(deps.vault, await body(req, 8 * 1024));
      if (moved === 'invalid') return json(res, 400, { error: 'Choose a valid stage' });
      if (moved === 'missing') return json(res, 404, { error: 'Role not found' });
      if (moved === 'conflict') return json(res, 409, { error: 'This role changed. Check its current stage and try again.' });
      await touched([moved.path]);
      return json(res, 200, { stage: moved.stage });
    }
    if (path === '/api/romantic/entries' && req.method === 'POST') {
      const saved = await saveRomantic(deps.vault, await body(req, 12 * 1024));
      if (saved === 'invalid') return json(res, 400, { error: 'Enter a title and, for a memory, a valid date.' });
      if (saved === 'missing') return json(res, 404, { error: 'Partner not found' });
      await touched([saved.path]);
      return json(res, 201, { id: saved.id });
    }
    // Daniel's own Wellness entries: a routine step checked, or today's mood. Both land on today's local-only note.
    if (path === '/api/routines/check' || path === '/api/mood') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.wellness) return json(res, 503, { error: 'Wellness unavailable' });
      const r = await deps.wellness[path === '/api/mood' ? 'mood' : 'check'](await body(req, 8 * 1024));
      return r === 'invalid' ? json(res, 400, { error: path === '/api/mood' ? 'Mood is a whole number from 1 to 5' : 'Give a step from your morning or night routine' }) : json(res, 200, r);
    }
    if (path === '/api/wellness/checkin' && req.method === 'POST') {
      const saved = await saveCheckin(deps.vault, await body(req, 12 * 1024));
      if (saved === 'invalid') return json(res, 400, { error: 'Pick a day in the last 30 days and enter a note.' });
      await touched([saved.path]);
      return json(res, 200, { date: saved.date });
    }
    const oauthConnect = /^\/api\/(strava|etsy)\/connect$/.exec(path)?.[1] as 'strava' | 'etsy' | undefined;
    if (oauthConnect) {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      const flow = deps[oauthConnect];
      if (!flow) return json(res, 503, { error: 'Unavailable' });
      res.setHeader('cache-control', 'no-store');
      return json(res, 200, { url: await flow.connect() });
    }
    if (path === '/api/projects' && req.method === 'POST') { // GET is the projects collection, below
      if (!deps.projects) return json(res, 503, { error: 'Projects unavailable' });
      const r = await deps.projects.create(await body(req, 8 * 1024));
      if ('error' in r) return json(res, r.status, { error: r.error });
      index.upsert('projects', r.project as never);
      return json(res, 201, r.project);
    }
    const projectId = /^\/api\/projects\/(p-[a-z0-9-]{1,80})$/.exec(path)?.[1];
    if (projectId) {
      if (req.method === 'DELETE') {
        if (!deps.projects) return json(res, 503, { error: 'Projects unavailable' });
        const paths = await deps.projects.trash(projectId);
        if (!paths) return json(res, 404, { error: 'Unknown project' });
        index.remove('projects', projectId);
        await touched(paths);
        return json(res, 200, { ok: true });
      }
      if (req.method !== 'PATCH') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.projects) return json(res, 503, { error: 'Projects unavailable' });
      const r = await deps.projects.patch(projectId, await body(req, 64 * 1024));
      if (r === 'invalid') return json(res, 400, { error: 'Only name, steps, stage, next, status and line can change' });
      if (r === 'stale-step') return json(res, 409, { error: 'This project step changed. Try again.' });
      if (r === 'taken') return json(res, 409, { error: 'You already have a project with that name' });
      if (!r) return json(res, 404, { error: 'Unknown project' });
      index.upsert('projects', r as never);
      return json(res, 200, r);
    }
    // Sections, pillars and their notes; every change lands in the vault, then those files in the index.
    const finish = <T>(write: () => Promise<{ result: T; paths: string[] } | { error: string; status: number; now?: object }>, ok = 200) => queueSpaceWrite(async () => {
      const r = await write();
      if ('error' in r) return json(res, r.status, { error: r.error, now: r.now });
      await touched(r.paths);
      return json(res, ok, r.result ?? { ok: true });
    });
    if (path === '/api/spaces' && req.method === 'POST') {
      const input = await body(req, 16 * 1024);
      return finish(() => createSpace(deps.vault, input), 201);
    }
    const spaceRoute = /^\/api\/spaces\/(u-[a-z0-9-]{1,80})(?:\/pages(?:\/([a-z0-9-]{1,60}))?)?$/.exec(path);
    if (spaceRoute) {
      const [, id, page] = spaceRoute, pages = path.includes('/pages');
      if ((!pages || page) && req.method === 'PATCH') {
        const input = await body(req, 16 * 1024);
        if (page) return finish(() => renamePage(deps.vault, id, page, input));
        return finish(() => patchSpace(deps.vault, id, input));
      }
      if (!pages && req.method === 'DELETE') return finish(() => trashSpace(deps.vault, id));
      if (page && req.method === 'DELETE') return finish(() => trashPage(deps.vault, id, page));
      if (pages && !page && req.method === 'POST') {
        const input = await body(req, 16 * 1024);
        return finish(() => addPage(deps.vault, id, input), 201);
      }
      return json(res, 405, { error: 'Method not allowed' });
    }
    if (path === '/api/notes' && req.method === 'POST') {
      const input = await body(req, 2 * 1024 * 1024);
      return finish(async () => {
        const r = await createNote(deps.vault, input);
        return 'error' in r ? r : { result: noteRecord(r), paths: [r.path] };
      }, 201);
    }
    const noteId = /^\/api\/notes\/(note-[0-9a-f-]{36})$/.exec(path)?.[1];
    if (noteId) {
      if (req.method === 'DELETE') return finish(() => trashNote(deps.vault, noteId));
      if (req.method !== 'PATCH') return json(res, 405, { error: 'Method not allowed' });
      const input = await body(req, 2 * 1024 * 1024);
      return finish(async () => {
        const r = await patchNote(deps.vault, noteId, input);
        return 'error' in r ? r : { result: noteRecord(r.result), paths: r.paths };
      });
    }
    const version = /^\/api\/versions\/([a-z0-9-]{1,60})(?:\/(\d{4}-\d\d-\d\dT[\d:.]+Z)(\/restore)?)?$/.exec(path);
    if (version) {
      const [, id, at, put] = version;
      res.setHeader('cache-control', 'no-store');
      if (put && req.method === 'POST') return finish(async () => ({ result: null, paths: [await versions.restore(id, at)] }));
      if (at && !put && req.method === 'GET') return json(res, 200, await versions.get(id, at));
      if (!at && req.method === 'GET') return json(res, 200, await versions.list(id));
      if (!at && req.method === 'DELETE') { await versions.erase([id]); return json(res, 200, { ok: true }); }
      return json(res, 405, { error: 'Method not allowed' });
    }
    if (path === '/api/trash') {
      if (req.method === 'GET') return json(res, 200, await listTrash(deps.vault));
      if (req.method !== 'DELETE') return json(res, 405, { error: 'Method not allowed' });
      await queueSpaceWrite(() => emptyTrash(deps.vault));
      return json(res, 200, { ok: true });
    }
    const trashed = /^\/api\/trash\/([A-Za-z0-9_-]{1,800})(\/restore)?$/.exec(path);
    if (trashed) {
      if (trashed[2] && req.method === 'POST') return queueSpaceWrite(async () => {
        const r = await restoreItem(deps.vault, trashed[1]);
        if ('error' in r) return json(res, r.status, { error: r.error });
        await touched(r.paths); await deps.agents?.load();
        return json(res, 200, { ok: true });
      });
      if (trashed[2] || req.method !== 'DELETE') return json(res, 405, { error: 'Method not allowed' });
      return await queueSpaceWrite(() => purgeFromTrash(deps.vault, trashed[1])) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'That’s no longer in the trash' });
    }
    if (path === '/api/city' && req.method === 'GET') return deps.city ? json(res, 200, await deps.city.view()) : json(res, 503, { error: 'Agent city unavailable' });
    if (path === '/api/schedule') return req.method === 'GET' ? json(res, 200, { jobs: deps.schedule?.() ?? [] }) : json(res, 405, { error: 'Method not allowed' });
    if (path === '/api/usage') return req.method === 'GET' ? json(res, 200, await usage.get(new URL(req.url!, 'http://x').searchParams.has('fresh'))) : json(res, 405, { error: 'Method not allowed' });
    if (path === '/api/memory') {
      res.setHeader('cache-control', 'no-store');
      if (!deps.memory) return json(res, 503, { error: 'Memory unavailable' });
      if (req.method === 'GET') return json(res, 200, await deps.memory.list());
      if (req.method === 'POST') {
        const input = await body(req, 8192);
        if (input && typeof input === 'object' && 'scope' in input &&
          !index.list('projects').some(p => 'id' in p && input.scope === 'project:' + p.id))
          return json(res,400,{error:'Select an existing project.'});
        return json(res, 200, await deps.memory.update(input));
      }
      return json(res, 405, { error: 'Method not allowed' });
    }
    if (path === '/api/memory/suggestions') {
      res.setHeader('cache-control', 'no-store');
      if (!deps.memory || !deps.memorySuggestions) return json(res, 503, { error: 'Suggestions unavailable' });
      if (req.method === 'POST') {
        const b = await body(req, 1024) as { enabled?: unknown } | null;
        if (typeof b?.enabled !== 'boolean' || Object.keys(b).length !== 1) return json(res, 400, { error: 'Choose on or off.' });
        await deps.memorySuggestions.setEnabled(b.enabled);
      } else if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      return json(res, 200, { enabled: await deps.memorySuggestions.enabled(), suggestions: await deps.memory.suggestions() });
    }
    if (path === '/api/settings/instructions') {
      if (!deps.instructions) return json(res, 503, { error: 'Instructions unavailable' });
      if (req.method === 'GET') return json(res, 200, await deps.instructions.get());
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      try {
        const input = await body(req, 128 * 1024) as { text: string; was?: string };
        return json(res, 200, await deps.instructions.set(input?.text, input?.was));
      } catch (e) {
        if (e instanceof HttpError) throw e;
        return json(res, 400, { error: 'Instructions must be text, up to 8,000 characters' });
      }
    }
    if (path === '/api/settings/keys' && req.method === 'GET') return deps.keys ? json(res, 200, await deps.keys()) : json(res, 503, { error: 'Keys unavailable' });
    // Phone access goes through tailscale serve to this port; the brain knows only whether a Tailscale address is set.
    if (path === '/api/settings/remote' && req.method === 'GET') return json(res, 200, { phone: deps.config.hosts.find(h => !/^(127\.0\.0\.1|localhost):/.test(h)) ?? null });
    if (path === '/api/settings/privacy' && req.method === 'GET') {
      const over = (await deps.vault.read('System/Sensitivity.md').catch(() => null))?.fm.folders;
      return json(res, 200, { folders: { ...FOLDERS, ...(over && typeof over === 'object' ? over : {}) } });
    }
    const findChat = async (id: string) => {
      const ref = index.notePath('chats', id);
      const hit = ref ? await deps.vault.read(ref).catch(() => undefined) : undefined;
      return hit?.fm.id === id ? hit : (await deps.vault.list('Chats', () => {})).find(n => n.fm.id === id);
    };
    const modelSelectionChat = /^\/api\/chats\/(chat-[0-9a-z-]{1,60})\/model-selection$/.exec(path)?.[1];
    if (modelSelectionChat) {
      const note = await findChat(modelSelectionChat);
      if (!note || note.fm.type !== 'chat') return json(res, 404, { error: 'That chat is gone' });
      const rel = `System/Chat model selections/${modelSelectionChat}.md`;
      if (req.method === 'GET') {
        const saved = await deps.vault.read(rel).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
        return json(res, 200, saved ? { configured: true, selection: saved.fm.selection ?? null } : { configured: false, selection: null });
      }
      if (req.method !== 'PATCH') return json(res, 405, { error: 'Method not allowed' });
      const input = await body(req, 4096) as any;
      const selection = input?.selection;
      const valid = input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).length === 1 && 'selection' in input
        && (selection === null || (selection && typeof selection === 'object' && !Array.isArray(selection)
          && Object.keys(selection).length === 3 && ['provider', 'version', 'effort'].every(k => Object.hasOwn(selection, k))
          && ['Claude', 'Codex', 'Antigravity'].includes(selection.provider)
          && (selection.version === '' || validModelName(selection.version))
          && ['Low', 'Medium', 'High', 'Extra high', 'Max'].includes(selection.effort)));
      if (!valid) return json(res, 400, { error: 'Invalid model selection' });
      await deps.vault.write(rel, { id: `model-selection-${modelSelectionChat}`, type: 'chat-model-selection', sensitivity: 'cloud', source: { kind: 'user', ref: modelSelectionChat }, selection }, '');
      return json(res, 200, { configured: true, selection });
    }
    const chatRoute = /^\/api\/chats\/(chat-[0-9a-z-]{1,60})$/.exec(path)?.[1];
    if (chatRoute && (req.method === 'PATCH' || req.method === 'DELETE')) {
      const note = await findChat(chatRoute);
      if (!note) return json(res, 404, { error: 'That chat is gone' });
      if (req.method === 'DELETE') {
        const title = String(note.fm.title ?? 'Chat');
        const paths = note.fm.type === 'harness' && deps.harness
          ? await deps.harness.trashChat(note.path, title) : await moveToTrash(deps.vault, note.path, title);
        await touched(paths); send('chats'); return json(res, 200, { ok: true });
      }
      const input = await body(req, 4096) as any, keys = input && typeof input === 'object' ? Object.keys(input) : [];
      if (!keys.length || keys.some(k => !['title', 'pinned', 'archived'].includes(k))) return json(res, 400, { error: 'Only title, pinned and archived can change' });
      if ('title' in input && (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 120)) return json(res, 400, { error: 'Give the chat a name' });
      if (['pinned', 'archived'].some(k => k in input && typeof input[k] !== 'boolean')) return json(res, 400, { error: 'Pinned and archived are true or false' });
      const fm: any = { ...note.fm, ...('title' in input ? { title: input.title.trim() } : {}) };
      for (const k of ['pinned', 'archived']) if (k in input) { if (input[k]) fm[k] = true; else delete fm[k]; }
      await touched([(await deps.vault.write(note.path, fm, note.body)).path]); send('chats');
      return json(res, 200, { ok: true });
    }
    const branchOf = /^\/api\/chats\/(chat-[0-9a-z-]{1,60})\/branch$/.exec(path)?.[1];
    if (branchOf && req.method === 'POST') {
      const found = await findChat(branchOf), note = found?.fm.type === 'chat' ? found : undefined;
      if (!note) return json(res, 404, { error: 'That chat is gone' });
      // The branch keeps the transcript, its turns and its sensitivity, but not the provider sessions: its next reply starts fresh.
      const { sessions, pinned, archived, ...fm } = note.fm as any, id = `chat-${randomUUID()}`, at = new Date().toISOString();
      const title = `Branch of ${String(fm.title ?? 'chat')}`.slice(0, 120);
      const rel = `Chats/${at.slice(0, 10)}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50)}-${id.slice(5)}.md`;
      const made = await deps.vault.write(rel, { ...fm, id, title, source: { kind: 'user', ref: id } } as never, note.body);
      await touched([made.path]); send('chats');
      return json(res, 201, { id });
    }
    if (path === '/api/city/buildings' && req.method === 'POST') {
      if (!deps.city) return json(res, 503, { error: 'Agent city unavailable' });
      const r = await deps.city.addBuilding(await body(req, 16 * 1024));
      if ('error' in r) return json(res, r.status, { error: r.error });
      send('agents'); return json(res, 201, r);
    }
    const buildingId = /^\/api\/city\/buildings\/(b-[a-z0-9-]{1,60})$/.exec(path)?.[1];
    if (buildingId && req.method === 'DELETE') {
      if (!deps.city) return json(res, 503, { error: 'Agent city unavailable' });
      const r = await deps.city.removeBuilding(buildingId);
      if ('error' in r) return json(res, r.status, { error: r.error });
      send('agents'); return json(res, 200, r);
    }
    if (path === '/api/city/links' && req.method === 'GET') return deps.city ? json(res, 200, await deps.city.links()) : json(res, 503, { error: 'Agent city unavailable' });
    if (path === '/api/city' && req.method === 'POST') {
      if (!deps.city) return json(res, 503, { error: 'Agent city unavailable' });
      const r = await deps.city.layout(await body(req, 256 * 1024));
      if ('error' in r) return json(res, r.status, { error: r.error });
      for (const id of r.moved) { const note = await deps.vault.read(`Agents/${id}.md`); index.upsert('agents', agentRecord(note), note); }
      send('agents');
      return json(res, 200, { ok: true });
    }
    if (path === '/api/agent-models') return req.method === 'GET' ? json(res, 200, await modelOptions(undefined, deps.capabilities)) : json(res, 405, { error: 'Method not allowed' });
    if (path === '/api/agents' && req.method === 'POST') {
      if (!deps.city) return json(res, 503, { error: 'Agent city unavailable' });
      const r = await deps.city.create(await body(req, 16 * 1024));
      if ('error' in r) return json(res, r.status, { error: r.error });
      const note = await deps.vault.read(`Agents/${r.agent.id}.md`);
      index.upsert('agents', agentRecord(note), note); send('agents');
      return json(res, 201, agentRecord(note));
    }
    const agentId = /^\/api\/agents\/([a-z0-9-]{1,40})$/.exec(path)?.[1];
    if (agentId) {
      if (req.method !== 'PATCH' && req.method !== 'DELETE') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.agents) return json(res, 503, { error: 'Agents unavailable' });
      if (req.method === 'DELETE') {
        const r = await deps.agents.remove(agentId);
        if (!r) return json(res, 404, { error: 'Unknown agent' });
        await touched(r); send('agents');
        return json(res, 200, { ok: true });
      }
      const def = await deps.agents.patch(agentId, await body(req, 64 * 1024));
      if (def === 'invalid') return json(res, 400, { error: 'Only paused, limits, realm, cadence, brief, model and effort can change' });
      if (def === 'model') return json(res, 400, { error: 'This agent’s tool doesn’t take that model or thinking level' });
      if (def === 'local-folder') return json(res, 400, { error: 'Hermes can’t have local-only folders' });
      if (def === 'workspace') return json(res, 400, { error: 'A workspace is its own folder inside /Users/Shared/Helios/Workspaces, apart from every other agent’s' });
      if (!def) return json(res, 404, { error: 'Unknown agent' });
      const note = await deps.vault.read(def.path), record = agentRecord(note);
      index.upsert('agents', record, note);
      return json(res, 200, record);
    }
    if (path === '/api/calendars') {
      if (!deps.gcal) return json(res, 503, { error: 'Calendar unavailable' });
      if (req.method === 'GET') return json(res, 200, { calendars: await deps.gcal.calendars() });
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      const input = await body(req, 64 * 1024) as any;
      await deps.gcal.choose(input?.calendars);
      deps.connectors?.sync('gcal').catch(() => {}); // the connector records any failure
      return json(res, 200, { calendars: await deps.gcal.calendars() });
    }
    const event = /^\/api\/events(?:\/(ev-[0-9a-f]{32}))?$/.exec(path);
    if (event && req.method !== 'GET') {
      if (!deps.gcal) return json(res, 503, { error: 'Calendar unavailable' });
      const [, id] = event;
      if (req.method === 'POST' && !id) return json(res, 201, await deps.gcal.create(await body(req)));
      if (req.method === 'PATCH' && id) return json(res, 200, await deps.gcal.update(id, await body(req)));
      if (req.method === 'DELETE' && id) { await deps.gcal.remove(id); return json(res, 200, { ok: true }); }
      return json(res, 405, { error: 'Method not allowed' });
    }
    if (path === '/api/plaid/link-token' || path === '/api/plaid/exchange') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.plaid) return json(res, 503, { error: 'Plaid unavailable' });
      if (path === '/api/plaid/link-token') return json(res, 200, { linkToken: await deps.plaid.linkToken() });
      const input = await body(req, 4096) as any;
      if (!input || typeof input !== 'object' || Object.keys(input).some(k => k !== 'publicToken')) return json(res, 400, { error: 'Invalid request' });
      const result = await deps.plaid.exchange(input.publicToken); send('accounts'); return json(res, 200, result);
    }
    if (path === '/api/transactions' && deps.plaid && req.method === 'GET') return json(res, 200, deps.plaid.transactions());
    const approveProposal = /^\/api\/proposals\/([A-Za-z0-9-]{1,80})\/approve$/.exec(path);
    if (approveProposal) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.gcal) return json(res, 503, { error: 'Calendar unavailable' });
      await auth.requireStepUp(req);
      return json(res, 200, await deps.gcal.approve(approveProposal[1], async (detail, agent) => ({ id: randomUUID(), agent, action: 'calendar.write', detail, at: new Date(deps.now?.() ?? Date.now()).toISOString(), by: 'passkey' })));
    }
    const proposalAction = /^\/api\/proposals\/([A-Za-z0-9-]{1,80})\/(dismiss|restore)$/.exec(path);
    if (proposalAction) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      const [, id, action] = proposalAction;
      let note;
      try { note = await deps.vault.read(`Calendar/Proposals/${id}.md`); }
      catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return json(res, 404, { error: 'Proposal not found' }); throw e; }
      if (note.fm.type !== 'proposal') return json(res, 404, { error: 'Proposal not found' });
      if (action === 'dismiss') {
        if (note.fm.status === 'approved') return json(res, 409, { error: 'Proposal already approved' });
        await deps.vault.write(note.path, { ...note.fm, status: 'dismissed' } as any, note.body);
        index.remove('proposals', id);
      } else {
        if (note.fm.status !== 'dismissed') return json(res, 409, { error: 'Proposal is not dismissed' });
        const saved = await deps.vault.write(note.path, { ...note.fm, status: 'pending' } as any, note.body);
        index.upsert('proposals', proposalRecord(saved), saved);
      }
      return json(res, 200, { ok: true, id });
    }
    if (path === '/api/connectors') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.connectors) return json(res, 503, { error: 'Connectors unavailable' });
      return json(res, 200, deps.connectors.records());
    }
    const connectorSync = /^\/api\/connectors\/([a-z0-9-]+)\/sync$/.exec(path);
    if (connectorSync) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.connectors) return json(res, 503, { error: 'Connectors unavailable' });
      if (!deps.connectors.records().some(c => c.id === connectorSync[1])) return json(res, 404, { error: 'Unknown connector' });
      try { await deps.connectors.sync(connectorSync[1]); return json(res, 200, deps.connectors.records()); }
      catch { return json(res, 409, { error: 'Connector sync failed' }); }
    }
    const knowledgeUpdate = /^\/api\/knowledge\/([^/]+)\/update$/.exec(path);
    if (knowledgeUpdate) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.knowledge) return json(res, 503, { error: 'Knowledge unavailable' });
      if (!(await deps.knowledge.registry()).some(l => l.id === knowledgeUpdate[1])) return json(res, 404, { error: 'Unknown library' });
      try { await deps.knowledge.update(knowledgeUpdate[1]); send('knowledge'); return json(res, 200, await deps.knowledge.registry()); }
      catch (e) { return json(res, 409, { error: (e as { say?: string }).say ?? 'Library update failed' }); }
    }
    if (path === '/api/diagnostics/local') {
      if (req.method !== 'GET') return json(res,405,{error:'Method not allowed'});
      res.setHeader('cache-control','no-store');
      const models = deps.models?.status() ?? [];
      return json(res,200,{speech:await deps.speech?.diagnostics?.(),models:{
        total:models.length, loaded:models.filter(m=>m.loaded).length,
        unavailable:models.filter(m=>m.state==='failed'||m.state==='disconnected').length
      }});
    }
    if (path === '/api/voice/settings') {
      if (!deps.speech) return json(res, 503, { error: 'Speech unavailable' });
      if (req.method === 'GET') return json(res, 200, { ...await deps.speech.settings(), listenerEnabled: !!deps.studio });
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      try {
        const patch = await body(req, 4096);
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid settings');
        const saved = await deps.speech.saveSettings(patch);
        if (!saved.wakeWord) deps.studio?.stop();
        return json(res, 200, saved);
      } catch { return json(res, 400, { error: 'Invalid voice settings' }); }
    }
    if (path === '/api/voice/turn') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.voice) return json(res, 503, { error: 'Voice unavailable' });
      const audioType = /^audio\/(webm|mp4|mpeg|ogg|wav|x-wav)(;.*)?$/i;
      let mime = req.headers['content-type'] ?? '';
      const multipart = /^multipart\/form-data;/i.test(mime);
      if (!multipart && !audioType.test(mime)) return json(res, 415, { error: 'Unsupported audio type' });
      let input, audio;
      try {
        const params = new URL(req.url!, 'http://localhost').searchParams;
        const request = { text: 'voice', choice: params.get('choice') ?? 'Auto', effort: params.get('effort') ?? 'Medium',
          ...(params.has('model') ? { model: params.get('model') } : {}),
          ...(params.has('chatId') ? { chatId: params.get('chatId') } : {}), ...(params.has('forceLocal') ? { forceLocal: JSON.parse(params.get('forceLocal')!) } : {}), context: params.has('context') ? JSON.parse(params.get('context')!) : [] };
        const maxContext = 1024 * 1024;
        const limit = MAX_AUDIO_BYTES + (multipart ? maxContext + 4096 : 0);
        audio = await raw(req, limit, 'Voice request too large');
        let inlineContext: unknown;
        if (multipart) {
          // Page context can contain private text. Keep it in the authenticated body alongside the recording.
          const form = await new Response(audio, { headers: { 'content-type': mime } }).formData();
          const clip = form.get('audio'), context = form.get('inlineContext');
          if ([...form.keys()].length !== 2 || !(clip instanceof File) || typeof context !== 'string') throw new Error('Invalid voice form');
          if (!audioType.test(clip.type)) return json(res, 415, { error: 'Unsupported audio type' });
          if (clip.size > MAX_AUDIO_BYTES || Buffer.byteLength(context) > maxContext) return json(res, 413, { error: 'Voice request too large' });
          audio = Buffer.from(await clip.arrayBuffer());
          mime = clip.type;
          inlineContext = JSON.parse(context);
        }
        input = validateChatRequest({ ...request, inlineContext });
      } catch (e) { if (e instanceof HttpError) throw e; return json(res, 400, { error: 'Invalid voice request' }); }
      return voiceEvents(res, signal => deps.voice!.stream(audio, mime, input, signal));
    }
    // A note's body read aloud (Briefings "Read it to me"): Vault.resolve keeps noteId inside the vault; no chat turn.
    if (path === '/api/voice/read') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.voice) return json(res, 503, { error: 'Voice unavailable' });
      const noteId = (await body(req, 4096) as any)?.noteId;
      if (typeof noteId !== 'string' || !/\.md$/i.test(noteId)) return json(res, 400, { error: 'Invalid note' });
      let note;
      try { note = await deps.vault.read(noteId); }
      catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? json(res, 404, { error: 'Note not found' }) : json(res, 400, { error: 'Invalid note' }); }
      return voiceEvents(res, signal => deps.voice!.read(note.body, signal));
    }
    if (path === '/api/chat/document') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      const input = await body(req, 1024 * 1024) as Record<string, unknown>;
      if (!input || (input.format !== 'pdf' && input.format !== 'docx') || typeof input.text !== 'string' || !input.text.trim())
        return json(res, 400, {error:'Invalid document'});
      try {
        const file = await documentFile(input.format, input.text);
        res.writeHead(200, {'Content-Type': input.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'Cache-Control':'no-store','Content-Disposition':'attachment; filename="Helios.' + input.format + '"'});
        res.end(file);
        return;
      } catch { return json(res, 500, {error:'Document export failed'}); }
    }
    if (path === '/api/chat/stop') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.chat) return json(res, 503, { error: 'Chat unavailable' });
      const chatId = (await body(req, 1024) as any)?.chatId;
      if (typeof chatId !== 'string' || !CHAT_ID.test(chatId)) return json(res, 400, { error: 'Invalid chat' });
      return json(res, 200, { stopped: deps.chat.stop(chatId) });
    }
    // Many replies over one stream (?c=<chatId>:<seq>,…): a browser holds at most six connections to the brain.
    if (path === '/api/chat/events') {
      if (!deps.chat) return json(res, 503, { error: 'Chat unavailable' });
      const want = (new URL(req.url!, 'http://x').searchParams.get('c') ?? '').split(',').map(c => c.split(':'));
      if (want.length > 64 || want.some(([id, after, x]) => !CHAT_ID.test(id) || !/^\d{1,6}$/.test(after ?? '') || x !== undefined)) return json(res, 400, { error: 'Invalid chat cursor' });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const send = (event: string, data: unknown) => { if (!res.destroyed && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
      const offs = want.map(([chatId, after]) => deps.chat!.follow(chatId, Number(after), (e, seq) => send(e.event, { id: chatId, seq, data: e.data })) ?? send('gone', { id: chatId }));
      res.write(': ok\n\n');
      return keepAlive(req, res, local, () => offs.forEach(off => off?.()));
    }
    if (path === '/api/chat') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.chat) return json(res, 503, { error: 'Chat unavailable' });
      let input;
      try {
        input = validateChatRequest(JSON.parse((await raw(req, 1024 * 1024, 'Chat request too large')).toString('utf8')));
      } catch (e) { if (e instanceof HttpError) throw e; return json(res, 400, { error: 'Invalid chat request' }); }
      // Once the turn is saved (meta) the reply is the brain's: a client going away no longer stops it, /api/chat/stop does.
      const controller = new AbortController(); let saved = false; const abort = () => { if (!saved) controller.abort(); };
      res.on('close', abort);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      try {
        for await (const event of deps.chat.stream(input, controller.signal)) {
          if (event.event === 'meta' && !input.invisible) saved = true;
          if (!res.destroyed) res.write(`event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`);
        }
      } catch { if (!res.destroyed) res.write('event: error\ndata: {"message":"Chat unavailable","retryLocal":false}\n\n'); }
      finally { res.removeListener('close', abort); res.end(); }
      return;
    }
    const modelAction = /^\/api\/models\/([^/]+)\/(load|unload)$/.exec(path);
    if (modelAction) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.models) return json(res, 503, { error: 'Models unavailable' });
      if (!deps.models.status().some(m => m.id === modelAction[1])) return json(res, 404, { error: 'Unknown model' });
      try {
        await deps.models[modelAction[2] as 'load' | 'unload'](modelAction[1]);
        return json(res, 200, deps.models.status());
      } catch (e) { return json(res, 409, { error: (e as Error).message }); }
    }
    // A background team run (CLI Task 12): the CLI over the socket, or a signed-in session.
    if (path === '/api/team-jobs') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.teamRuns) return json(res, 503, { error: 'Background team runs need the agent users: run sudo bash ops/agent-user.sh setup' });
      const input = await body(req, 64 * 1024) as any;
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !['team', 'task', 'cwd'].includes(k))
        || typeof input.team !== 'string' || typeof input.task !== 'string' || typeof input.cwd !== 'string') return json(res, 400, { error: 'Give a team, a task and a folder' });
      try { return json(res, 201, await deps.teamRuns.start(input)); }
      catch (e) { return json(res, 400, { error: (e as Error).message }); }
    }
    if (path === '/api/models/discover') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.models?.discover) return json(res, 503, { error: 'Models unavailable' });
      const input = await body(req, 8 * 1024) as { baseUrl?: unknown } | null;
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1 || typeof input.baseUrl !== 'string')
        return json(res, 400, { error: 'Give the oMLX server address' });
      try { return json(res, 200, { models: await deps.models.discover(input.baseUrl) }); }
      catch (e) { return json(res, 400, { error: (e as Error).message }); }
    }
    if (path === '/api/models' && req.method === 'POST') {
      if (!deps.models) return json(res, 503, { error: 'Models unavailable' });
      const r = await deps.models.add(await body(req, 8 * 1024) as never);
      return typeof r === 'string' ? json(res, 400, { error: r }) : json(res, 201, r);
    }
    // What the effort picker offers: each saved model's levels (from the CLIs themselves), so the app and CLI never show a level the model lacks.
    if (path === '/api/models/capabilities') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.models) return json(res, 503, { error: 'Models unavailable' });
      const cap = deps.capabilities;
      const query = new URL(req.url!, 'http://local').searchParams;
      if (query.has('provider') || query.has('model')) {
        const provider = query.get('provider'), model = query.get('model');
        if ((provider !== 'claude' && provider !== 'codex' && provider !== 'antigravity') || !validModelName(model)) return json(res, 400, { error: 'Choose a Claude, Codex or Antigravity model' });
        if (provider === 'antigravity') return json(res, 200, { levels: [...CLAUDE_FALLBACK.levels], fast: null, ultra: false });
        const fallback = provider === 'claude' ? CLAUDE_FALLBACK : CODEX_FALLBACK;
        return json(res, 200, await (cap?.[provider](model) ?? fallback));
      }
      const c = await deps.models.choices?.() ?? DEFAULT_CHOICES;
      const [claude, codex, dflt] = [await (cap?.claude(c.claude) ?? CLAUDE_FALLBACK), await (cap?.codex(c.codex) ?? CODEX_FALLBACK), (await cap?.all())?.codexDefault ?? ''];
      const local = deps.models.status?.() ?? [];
      const nameFor = (role: 'general' | 'coder') => (local.find(m => m.role === role && m.id === c[role]) ?? local.find(m => m.role === role))?.name;
      return json(res, 200, { claude: { model: c.claude, levels: claude.levels, fast: claude.fast }, codex: { model: c.codex || dflt, levels: codex.levels, ultra: codex.ultra, fast: codex.fast }, antigravity: { model: c.antigravity, levels: [...CLAUDE_FALLBACK.levels], fast: null }, free: { levels: FREE_CAPS.levels }, local: { name: nameFor('general'), coderName: nameFor('coder'), levels: [], thinking: true } });
    }
    // Daniel's model per provider and per local role, shared by the app's chat and the CLI.
    if (path === '/api/model-choices') {
      if (!deps.models) return json(res, 503, { error: 'Models unavailable' });
      const view = async () => {
        const dyn = (await deps.capabilities?.all())?.antigravity;
        return { choices: await deps.models!.choices(), claude: ['opus', 'sonnet', 'haiku'], codex: deps.models!.codexUsed(), antigravity: dyn?.length ? dyn.map(m => m.id) : GEMINI_MODELS.map(([id]) => id), local: deps.models!.status() };
      };
      if (req.method === 'GET') return json(res, 200, await view());
      if (req.method !== 'PATCH') return json(res, 405, { error: 'Method not allowed' });
      if (await deps.models.choose(await body(req, 8 * 1024) as never) === 'invalid') return json(res, 400, { error: 'Invalid model choice' });
      return json(res, 200, await view());
    }
    if (path === '/api/weather' || path === '/api/weather/cities' || path === '/api/weather/setup' || path === '/api/weather/list') {
      if (!deps.weather) return json(res, 503, { error: 'Weather unavailable' });
      if (path === '/api/weather/list') {
        if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
        const input = await body(req, 8 * 1024) as { cities?: unknown; reset?: unknown } | null;
        return json(res, 200, await deps.weather.setCities(input ?? {}).catch(e => { throw new HttpError(400, /OpenWeather|cities|City names|\.env|Send a list/.test(e.message) ? e.message : 'Could not save cities'); }));
      }
      if (path !== '/api/weather/setup') {
        if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
        const params = new URL(req.url!, 'http://x').searchParams, at = params.has('lat') || params.has('lon') ? { lat: params.get('lat'), lon: params.get('lon') } : undefined;
        return json(res, 200, await (path === '/api/weather' ? deps.weather.view(at) : deps.weather.cities(at)).catch(e => { throw e?.message === 'Bad location' ? new HttpError(400, 'Bad location') : /^OpenWeather/.test(e?.message) ? new HttpError(502, e.message) : e; }));
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      const input = await body(req, 4 * 1024) as { city?: unknown } | null;
      return json(res, 200, await deps.weather.setup(input ?? {}).catch(e => { throw new HttpError(400, /OpenWeather|Enter a city|\.env/.test(e.message) ? e.message : 'Could not save weather'); }));
    }
    if (path === '/api/markets' || path === '/api/markets/refresh' || path === '/api/markets/keys') {
      if (!deps.markets) return json(res, 503, { error: 'Markets unavailable' });
      if (path === '/api/markets') return req.method === 'GET' ? json(res, 200, deps.markets.view()) : json(res, 405, { error: 'Method not allowed' });
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      if (path === '/api/markets/keys') {
        const input = await body(req, 4 * 1024) as { fred?: unknown; eia?: unknown } | null;
        await deps.markets.setKeys(input ?? {}).catch(e => { throw new HttpError(400, /look like/.test(e.message) ? e.message : 'Could not save the key'); });
      }
      await deps.markets.refresh();
      return json(res, 200, deps.markets.view());
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
    // Stored records only, with no reflected request input or session data, so it is safe to compress.
    const stored = async (records: unknown) => {
      const headers = { 'content-type': 'application/json', 'cache-control': 'private, no-store', vary: 'Accept-Encoding' };
      if (req.method === 'HEAD') return res.writeHead(200, headers).end();
      const payload = JSON.stringify(records);
      if (!local && acceptsGzip(req.headers['accept-encoding']) && Buffer.byteLength(payload) >= COLLECTION_GZIP_MIN_BYTES) {
        const compressed = await gzipAsync(payload, { level: 1 });
        return res.writeHead(200, { ...headers, 'content-encoding': 'gzip' }).end(compressed);
      }
      return res.writeHead(200, headers).end(payload);
    };
    // Private titles, for Daniel's own screen: never add this to an agent route or a tool.
    if (path === '/api/map') {
      const [fixes, plans, history, meetings] = await Promise.all([
        deps.mapFixes?.read(), missions.list(), decisions.list(), deps.meetings?.all()
      ]);
      return await stored(connectRecords(buildMap(index, fixes), {
        missions:plans.missions, decisions:history.decisions, meetings:meetings ?? [], events:index.list('events')
      }, fixes));
    }
    if (path === '/api/search') {
      const params = new URL(req.url!, 'http://x').searchParams, q = params.get('q') ?? '';
      if (q.length > 2000) return json(res, 400, { error: 'Query too long' });
      const filter = searchFilter(params, index);
      if (filter) return json(res, 200, { notes: await searchNotes(q, filter, { index, vault: deps.vault, fixes: await deps.mapFixes?.read() }), knowledge: [] });
      if (q.trim().length < 2) return json(res, 200, { notes: [], knowledge: [] });
      const notes = await annotateSearchNotes(index.search(q), deps.vault);
      let knowledge: unknown[] = [];
      try { knowledge = (await deps.knowledge?.search(q, { limit: 8 }))?.results.slice(0, 8) ?? []; }
      catch { /* available vault results survive an unavailable public library */ }
      return json(res, 200, { notes, knowledge });
    }
    if (path === '/api/search/records') {   // missions, decisions, memories and agent work, apart from the notes so typing stays fast
      const params = new URL(req.url!, 'http://x').searchParams, q = params.get('q') ?? '';
      res.setHeader('cache-control', 'no-store');
      if (q.length > 2000) return json(res, 400, { error: 'Query too long' });
      const filter = searchFilter(params, index);
      if (q.trim().length < 2 && !filter?.about) return json(res, 200, { records: [] });
      const [plans, memories, events, meetings, history] = await Promise.all([missions.list(), deps.memory?.list() ?? [], deps.log.activity(), deps.meetings?.all(), decisions.list()]);
      return json(res, 200, { records: searchRecords(q, { missions: plans.missions, memories, meetings, decisionHistory: history.decisions, activity: activityReport(events, [], [], []).rows,
        logLevel: await deps.vault.sensitivityFor('System/Log/.level.md') }, 40, filter) });
    }
    if (path === '/api/knowledge') {
      if (!deps.knowledge) return json(res, 503, { error: 'Knowledge unavailable' });
      const params = new URL(req.url!, 'http://x').searchParams;
      if (!params.has('q')) return json(res, 200, await deps.knowledge.registry());
      if ((params.get('q') ?? '').length > 2000) return json(res, 400, { error: 'Query too long' });
      return json(res, 200, await deps.knowledge.search(params.get('q') ?? '', { libs: params.has('libs') ? params.get('libs')!.split(',') : undefined, limit: Number(params.get('limit') ?? 10) }));
    }
    if (path === '/api/caps') {
      if (!deps.caps) return json(res, 503, { error: 'Caps unavailable' });
      return json(res, 200, deps.caps.snapshot());
    }
    if (path === '/api/models') return json(res, 200, deps.models?.status() ?? []);
    if (path === '/api/stream') {
      if (req.method === 'HEAD') return res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }).end();
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(': ok\n\n');
      clients.set(res, local ? null : req);
      return keepAlive(req, res, local, () => { clients.delete(res); });
    }
    if (path === '/api/releases') {
      res.setHeader('cache-control','no-store');
      if (req.method!=='GET') return json(res,405,{error:'Method not allowed'});
      if (!deps.releases) return json(res,503,{error:'Build information unavailable'});
      try { return json(res,200,await deps.releases()); }
      catch { return json(res,503,{error:'Cannot verify this checkout. Check the release history and source files.'}); }
    }
    if (path === '/api/health') return json(res, 200, {...await health(),build:deps.build,backup:await backupStatus(deps.config.dataDir),...(!local && terminals?.available ? {remoteTerminal:true} : {})});
    if (path === '/api/wellness' && req.method === 'GET') return deps.wellness ? json(res, 200, await deps.wellness.view()) : json(res, 503, { error: 'Wellness unavailable' });
    if (path === '/api/markets/real-estate') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      return deps.realEstate ? json(res, 200, await deps.realEstate.view()) : json(res, 503, { error: 'Real estate data is off' });
    }
    if (path === '/api/markets/sentiment' || path === '/api/markets/heatmap') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.marketMood) return json(res, 503, { error: 'Market sentiment and heat map are off' });
      return json(res, 200, await (path.endsWith('/sentiment') ? deps.marketMood.sentiment() : deps.marketMood.heatmap()));
    }
    if (path === '/api/markets/live') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.live) return json(res, 503, { error: 'Live prices are off' });
      const params = new URL(req.url!, 'http://x').searchParams, view = await deps.live.view(params.get('id') ?? '', (['5d', '1mo', '90d', '1y', '5y'] as const).find(r => r === params.get('range')) ?? 'day');
      return view ? json(res, 200, view) : json(res, 404, { error: 'Unknown market' });
    }
    if (/^\/api\/markets\/(search|board|pulse|consensus|profile)$/.test(path)) {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      if (!deps.research) return json(res, 503, { error: 'Market research is off' });
      const params = new URL(req.url!, 'http://x').searchParams, what = path.split('/').pop();
      try {
        if (what === 'profile') {
          const symbol = params.get('symbol') ?? ''; if (!/^[A-Z0-9^][A-Z0-9^=.\-]{0,19}$/.test(symbol)) return json(res, 400, { error: 'Not a valid symbol' });
          const view = await deps.research.profile(symbol); return view ? json(res, 200, view) : json(res, 404, { error: 'Could not find that symbol' });
        }
        if (what === 'board') { const view = await deps.research.board(params.get('section') ?? ''); return view ? json(res, 200, view) : json(res, 404, { error: 'Unknown section' }); }
        return json(res, 200, await (what === 'search' ? deps.research.search(params.get('q') ?? '') : what === 'pulse' ? deps.research.pulse() : deps.research.consensus()));
      } catch { return json(res, 503, { error: 'Market data is unavailable right now' }); }
    }
    if (path === '/api/finance' && req.method === 'GET') return deps.finance ? json(res, 200, await deps.finance.view()) : json(res, 503, { error: 'Finance unavailable' });
    if (path === '/api/professional' && req.method === 'GET') return deps.professional ? json(res, 200, await deps.professional.view()) : json(res, 503, { error: 'Professional unavailable' });
    if (path === '/api/romantic' && req.method === 'GET') return deps.romantic ? json(res, 200, await deps.romantic.view(new URL(req.url!, 'http://x').searchParams.get('person') ?? undefined)) : json(res, 503, { error: 'Romantic unavailable' });
    if (path === '/api/briefing/commitments' && req.method === 'GET') {
      res.setHeader('cache-control', 'no-store');
      return json(res, 200, await commitments(deps.vault, index.list('notes')));
    }
    // Herald's briefings and reviews, newest first, for the Briefings pages.
    const folder = path === '/api/notes' ? new URL(req.url!, 'http://x').searchParams.get('folder') : null;
    if (folder !== null) {
      if (!/^Briefings\/(Daily|Weekly|Yearly)$/.test(folder)) return json(res, 400, { error: 'Unknown folder' });
      return json(res, 200, (await deps.vault.list(folder, () => {})).reverse().slice(0, 30).map(n => ({ ...n.fm, path: n.path, body: n.body })));
    }
    const m = /^\/api\/([^/]+)$/.exec(path);
    if (m) {
      try {
        return await stored(index.list(m[1]));
      }
      catch (e) { if ((e as Error).message.startsWith('Unknown collection')) return json(res, 404, { error: 'Unknown collection' }); throw e; }
    }
    return json(res, 404, { error: 'Not found' });
  }

  // `local` is true only for the owner-only Unix socket (the desktop app): the OS already proved the caller is
  // Daniel's macOS user, so the passkey session is not needed there. TCP requests keep the full passkey guard.
  const handle = (local: boolean) => async (req: IncomingMessage, res: ServerResponse) => {
    let writing = false;
    try {
      if (!local && !hosts.has(req.headers.host ?? '')) return json(res, 421, { error: 'Misdirected request' });
      if (!local) auth.checkOwner(req);
      if (!req.url?.startsWith('/')) return json(res, 400, { error: 'Bad request' });
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      const control = path === '/api/update-readiness' || path === '/api/restart';
      if (!control && path !== '/api/health') {
        if (reservation) return json(res,503,{error:'Helios is updating. Retry when it reconnects.'});
        writing = !['GET','HEAD'].includes(req.method ?? '') || path.startsWith('/oauth/');
        if (writing) writes++;
      }
      if (path === '/oauth/google/callback') {
        res.setHeader('cache-control', 'no-store');
        res.setHeader('referrer-policy', 'no-referrer');
        if (local || !deps.google) return json(res, 404, { error: 'Not found' });
        if (req.headers.host !== new URL(deps.google.redirectUri).host) return json(res, 421, { error: 'Misdirected request' });
        if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
        if ((req.url?.length ?? 0) > 20_000) return json(res, 400, { error: 'Invalid Google callback' });
        await deps.google.callback(new URL(req.url!, 'http://x').searchParams);
        return res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('Google connected. You can close this window and return to Helios.');
      }
      // A provider's redirect back (the browser carries no session across it; the one-time state proves it's ours).
      const oauthBack = /^\/oauth\/(strava|etsy)\/callback$/.exec(path)?.[1] as 'strava' | 'etsy' | undefined;
      if (oauthBack) {
        res.setHeader('cache-control', 'no-store'); res.setHeader('referrer-policy', 'no-referrer');
        const flow = deps[oauthBack], label = oauthBack === 'strava' ? 'Strava' : 'Etsy';
        if (local || !flow) return json(res, 404, { error: 'Not found' });
        if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
        try { await flow.callback(new URL(req.url!, 'http://x').searchParams); }
        catch (e) { const st = (e as { status?: number }).status; return res.writeHead(st && st < 500 ? st : 502, { 'content-type': 'text/plain; charset=utf-8' }).end(st ? (e as Error).message : `${label} sign-in failed. Try again from Connectors.`); }
        return res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(`${label} connected. You can close this window and return to Helios.`);
      }
      const isApi = path.startsWith('/api/');
      // Agents (helios-mcp as helios-agent) authenticate with their job token only: no cookie, no Origin, never the socket.
      if (path.startsWith('/api/agent/')) {
        if (local) return json(res, 404, { error: 'Not found' });
        const job = /^Job ([0-9a-zA-Z-]{1,200})$/.exec(String(req.headers.authorization ?? ''))?.[1];
        const ctx = job ? deps.runner?.byToken(job) : undefined;
        // A window token (a Hermes turn in a project window) runs the six window tools as that window, nothing else (agent-api.ts).
        const turn = job && !ctx ? deps.windows?.byToken(job) : undefined;
        if (!(ctx && agentApi) && !turn) return json(res, 401, { error: 'A running job token is required' });
        if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
        const tool = path.slice('/api/agent/'.length), input = await body(req, 256 * 1024);
        if (turn) { const r = await deps.windows!.handle(turn, tool, input); return r ? json(res, 200, r) : json(res, 403, { error: 'A window token opens only the window tools' }); }
        const result = await agentApi!.handle(tool, input, ctx!);
        return result ? json(res, 200, result) : json(res, 404, { error: 'Unknown tool' });
      }
      // Devices that push data (the phone's Health Auto Export) carry an ingest token: it opens POST /api/ingest/<scope>
      // and nothing else, and no session or cookie ever opens these routes. Never over the socket.
      if (path.startsWith('/api/ingest/')) {
        if (local || !deps.ingestAuth) return json(res, 404, { error: 'Not found' });
        const scope = path.slice('/api/ingest/'.length);
        await deps.ingestAuth.requireIngest(req, scope);
        if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
        const fn = deps.ingest?.[scope];
        if (!fn) return json(res, 404, { error: 'Not found' });
        const input = await body(req, 20 * 1024 * 1024);
        try { return json(res, 200, await fn(input)); }
        catch (e) { return json(res, 400, { error: /^Not a /.test((e as Error).message) ? (e as Error).message : 'Couldn’t read that payload' }); }
      }
      // The optional microphone has no API session. Only direct, non-browser loopback requests are eligible.
      if (path === '/voice/studio' || path === '/voice/listener-state') {
        res.setHeader('cache-control', 'no-store');
        if (local || !deps.studio) return json(res, 404, { error: 'Not found' });
        if (!await deps.studio.authorized(req)) return json(res, 401, { error: 'A valid listener token is required' });
        if (req.headers.host !== `127.0.0.1:${req.socket.localPort}` || req.socket.remoteAddress !== '127.0.0.1' ||
            ['origin', 'cookie', 'x-helios-session', 'tailscale-user-login', 'x-forwarded-for', 'forwarded'].some(k => k in req.headers)) {
          return json(res, 403, { error: 'Studio listener requires direct loopback' });
        }
        if (path === '/voice/listener-state') return req.method === 'GET' ? json(res, 200, await deps.studio.state()) : json(res, 405, { error: 'Method not allowed' });
        if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
        if (req.headers['content-type'] !== 'audio/wav') return json(res, 415, { error: 'Unsupported audio type' });
        if ((await deps.studio.state()).state === 'paused') return json(res, 409, { error: 'Wake word is paused' });
        const audio = await raw(req, MAX_STUDIO_AUDIO_BYTES, 'Audio too large');
        if (!audio.length) return json(res, 400, { error: 'Missing audio' });
        const controller = new AbortController(), abort = () => controller.abort();
        res.once('close', abort);
        if (res.destroyed) abort();
        try {
          const result = await deps.studio.turn(audio, (state, text) => broadcast('voice', { state, text }),
            AbortSignal.any([controller.signal, AbortSignal.timeout(300_000)]));
          if (result === 'busy') return json(res, 409, { error: 'A Studio turn is already running' });
          if (result === 'paused') return json(res, 409, { error: 'Wake word is paused' });
          return json(res, 'error' in result ? 502 : 200, result);
        } finally { res.removeListener('close', abort); }
      }
      // An ingest token is not a session: anywhere else it is refused outright, before Origin or session checks.
      if (!local && /^Bearer /i.test(String(req.headers.authorization ?? ''))) return json(res, 401, { error: 'This token only opens its own route' });
      // PATCH and DELETE exist only for Daniel's calendar, project, People, agent, Comms, watch, cost-basis and model-choice edits, ingest-token revokes, device sign-outs and passkey changes, under the same Origin check as POST.
      if ((req.method === 'POST' || (/^\/api\/(events|projects|people|agents|spaces|notes|trash|versions|continuity|city|chats|comms|devices|passkeys|watches)(\/|$)/.test(path) && (req.method === 'PATCH' || req.method === 'DELETE')) || ((/^\/api\/holdings\//.test(path) || path === '/api/model-choices') && req.method === 'PATCH') || (/^\/api\/ingest-tokens\//.test(path) && req.method === 'DELETE')) && isApi) { if (!local) auth.checkOrigin(req); }
      else if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
      if (path.startsWith('/kiwix/')) {
        if (!local) await auth.requireSession(req, false);
        return await proxyKiwix(req, res, deps.kiwixFetch);
      }
      if (!isApi) return await serveStatic(path, req, res, local);
      if (local) {
        if (/^\/api\/mail\/[^/]+\/send$/.test(path) || /^\/api\/proposals\/[^/]+\/approve$/.test(path)) return json(res, 403, { error: 'Passkey step-up required in browser' });
        if (path === '/api/auth/session') return json(res, 200, { signedIn: true, local: true });
        if (path.startsWith('/api/auth/')) return json(res, 404, { error: 'Not found' }); // passkeys are for network clients
        return await api(path, req, res, true);
      }
      if (path.startsWith('/api/auth/')) return await auth.route(path, req, res);
      const session = await auth.requireSession(req, path !== '/api/stream'); // R3: no personal data for unauthenticated local processes, GET included
      auth.refreshCookie(req, res);
      await api(path, req, res, false, session);
    } catch (err) {
      if (err instanceof MailError || err instanceof OAuthError || err instanceof CalendarError || err instanceof PlaidError) { if (!res.headersSent) json(res, err.status, { error: err.message }); else res.end(); return; }
      if (err instanceof HttpError) { if (!res.headersSent) json(res, err.status, { error: err.message, now: err.now }); else res.end(); return; }
      console.error('helios: request failed', req.method, req.url?.split('?')[0], 'Internal error');
      if (!res.headersSent) json(res, 500, { error: 'Internal error' }); else res.end();
    } finally { if (writing) writes--; }
  };
  const server = createServer(handle(false));
  server.once('close',()=>clearTimeout(reservation));
  await new Promise<void>((ok, bad) => { server.once('error', bad); server.listen(config.port, '127.0.0.1', ok); });
  const port = (server.address() as AddressInfo).port;
  hosts.add(`127.0.0.1:${port}`).add(`localhost:${port}`);
  const servers = [server];
  if (config.socket) {
    const sock = createServer(handle(true));
    try {
      await prepareSocket(config.socket);
      await new Promise<void>((ok, bad) => { sock.once('error', bad); sock.listen(config.socket!, ok); });
      await chmod(config.socket, 0o600); // owner only; its directory is checked to be 0700 too
    } catch (e) { server.close(); server.closeAllConnections(); await terminals?.close(); throw e; } // don't leave the TCP listener behind
    servers.push(sock);
  }
  const closeOne = (s: typeof server) => new Promise<void>((ok) => { s.close(() => ok()); s.closeAllConnections(); });
  return {
    url: `http://127.0.0.1:${port}`,
    auth,
    close: async () => { clearInterval(versionTimer); deps.studio?.stop(); deps.voice?.close(); deps.google?.close(); for (const c of clients.keys()) c.end(); await Promise.all([...servers.map(closeOne), deps.chat?.close(), terminals?.close(), deps.harness?.close()]); await usage.close(); await deps.connectors?.close(); await deps.gmail?.close(); await deps.models?.close(); },
  };
}
