// Passkey sign-in, sessions and step-up. Every /api/* route except /api/auth/* sits behind requireSession;
// approvals (Phase 5) are minted only after requireStepUp, never from request bodies.
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, chmod, unlink } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON, type WebAuthnCredential,
} from '@simplewebauthn/server';
import type { Config } from './config.ts';

export class HttpError extends Error {
  status: number;
  now?: object;   // what is saved instead, when an edit was refused as out of date
  constructor(status: number, message: string, now?: object) { super(message); this.status = status; this.now = now; }
}

// hdr: hash of the per-session header token (X-Helios-Session). Cookies ignore ports, so another localhost port could
// read the cookie; the header token lives in the page's localStorage, which is scoped to this exact origin.
export type Session = { hash: string; rpID: string; expires: number; hdr?: string; created?: number; label?: string; cred?: string };   // created, label: Settings' device list; cred: the passkey it signed in with
type Cred = { id: string; publicKey: string; counter: number; transports?: WebAuthnCredential['transports']; name?: string; created?: number; used?: number };
type Passkeys = { userID: string; rps: Record<string, Cred[]> };
type Challenge = { kind: 'register' | 'login' | 'stepup'; rpID: string; session: string | null; exp: number };

const SESSION_MS = 30 * 86_400_000;
const STEPUP_MS = 60_000;
const CHALLENGE_MS = 120_000;
const MAX_CHALLENGES = 256;
const SLIDE_PERSIST_MS = 3_600_000; // re-persist a sliding expiry at most hourly
const COOKIE = 'helios_session';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('base64url');
// A short, non-identifying name for Settings' device list: the kind of device and browser, from the user agent.
export function deviceLabel(ua: string | undefined): string {
  if (!ua) return 'Unknown device';
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return browser ? `${device}, ${browser}` : device;
}
// The device list's id for a session: derived from the stored key, so it neither is a token nor opens anything.
const deviceId = (hash: string) => sha('device:' + hash).slice(0, 32);
const passkeyId = (credId: string) => sha('passkey:' + credId).slice(0, 32);

// corruptOk: sessions can be dropped (everyone signs in again). Passkeys can't: an empty store reopens bootstrap.
async function load<T>(file: string, empty: T, corruptOk: boolean): Promise<T> {
  let raw: string;
  try { raw = await readFile(file, 'utf8'); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return empty; throw e; }
  try {
    const v = JSON.parse(raw);
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error('not a JSON object');
    return v as T;
  } catch (e) {
    const why = (e as Error).message;
    if (corruptOk) { console.warn(`helios: ${file} is unreadable (${why}); starting with no sessions`); return empty; }
    throw new Error(`helios: ${file} is corrupt (${why}). Restore it from backup; Helios won't start without it.`);
  }
}

export async function createAuth(config: Config, now: () => number = Date.now, setupCode?: string) {
  await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
  const sessionsFile = `${config.dataDir}/sessions.json`, passkeysFile = `${config.dataDir}/passkeys.json`;
  const sessions = new Map(Object.entries(await load<Record<string, Omit<Session, 'hash'>>>(sessionsFile, {}, true)));
  const passkeys = await load<Passkeys>(passkeysFile, { userID: token(), rps: {} }, false);
  const challenges = new Map<string, Challenge>();
  const stepUps = new Map<string, { session: string; exp: number }>(); // keyed by token hash
  const tsHost = config.hosts.find((h) => !/^(127\.0\.0\.1|localhost):/.test(h));

  // Writes are serialized; a failed write rejects its caller but never blocks later writes.
  let chain: Promise<void> = Promise.resolve();
  const save = (file: string, data: unknown) => {
    const p = chain.then(async () => {
      const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
      try {
        const fh = await open(tmp, 'wx', 0o600);
        try { await fh.writeFile(JSON.stringify(data)); await fh.sync(); } finally { await fh.close(); }
        await chmod(tmp, 0o600);
        await rename(tmp, file);
      } catch (e) { await unlink(tmp).catch(() => {}); throw e; }
    });
    chain = p.catch(() => {});
    return p;
  };
  const saveSessions = () => {
    const t = now();
    for (const [h, s] of sessions) if (s.expires <= t) sessions.delete(h);
    return save(sessionsFile, Object.fromEntries(sessions));
  };

  const host = (req: IncomingMessage) => req.headers.host ?? '';
  // The page origin a request's Host implies; tailscale serve terminates HTTPS for the phone.
  const originOf = (req: IncomingMessage) => (host(req) === tsHost ? `https://${tsHost}` : `http://${host(req)}`);
  const rpOf = (req: IncomingMessage) => {
    if (host(req) === tsHost) return tsHost.split(':')[0];
    if (host(req).startsWith('localhost:')) return 'localhost';
    return null; // WebAuthn needs a domain RP ID: 127.0.0.1 can't run ceremonies (the UI redirects to localhost)
  };
  const viaTailscale = (req: IncomingMessage) => req.headers['tailscale-user-login'] !== undefined;

  // Requests arriving via `tailscale serve` must be the owner. Applies to every route.
  function checkOwner(req: IncomingMessage) {
    const login = req.headers['tailscale-user-login'];
    if (login !== undefined && (!config.owner || login !== config.owner)) throw new HttpError(403, 'Forbidden');
  }
  // CSRF: every POST carries the Origin of the page that Host implies.
  function checkOrigin(req: IncomingMessage) {
    if (req.headers.origin !== originOf(req)) throw new HttpError(403, 'Bad origin');
  }

  function cookieId(req: IncomingMessage) {
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`).exec(req.headers.cookie ?? '');
    return m ? m[1] : null;
  }

  function sessionActive(req: IncomingMessage): boolean {
    const id = cookieId(req);
    return !!id && (sessions.get(sha(id))?.expires ?? 0) > now();
  }

  async function session(req: IncomingMessage): Promise<Session | null> {
    const id = cookieId(req);
    if (!id) return null;
    const hash = sha(id), s = sessions.get(hash), t = now();
    if (!s) return null;
    if (s.expires <= t) { sessions.delete(hash); await saveSessions(); return null; }
    const next = t + SESSION_MS;
    if (next - s.expires >= SLIDE_PERSIST_MS) { s.expires = next; await saveSessions(); }
    return { hash, ...s };
  }

  // Cookie AND matching X-Helios-Session header; withHeader=false only for /api/stream (EventSource can't set headers).
  const headerOk = (req: IncomingMessage, s: Session) => {
    const h = req.headers['x-helios-session'];
    return typeof h === 'string' && !!s.hdr && sha(h) === s.hdr;
  };
  async function requireSession(req: IncomingMessage, withHeader = true): Promise<Session> {
    const s = await session(req);
    if (!s || (withHeader && !headerOk(req, s))) throw new HttpError(401, 'Sign in required');
    return s;
  }

  async function requireStepUp(req: IncomingMessage): Promise<void> {
    const raw = req.headers['x-helios-stepup'];
    const s = await session(req);
    if (typeof raw !== 'string' || !raw) throw new HttpError(403, 'Step-up required');
    const key = sha(raw), rec = stepUps.get(key);
    stepUps.delete(key); // single use, even when the check below fails
    if (!s || !rec || rec.session !== s.hash || now() > rec.exp) throw new HttpError(403, 'Step-up required');
  }

  function setCookie(req: IncomingMessage, res: ServerResponse, value: string, maxAge: number) {
    const secure = host(req) === tsHost ? '; Secure' : '';
    res.setHeader('set-cookie', `${COOKIE}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Strict${secure}`);
  }
  // Re-send the cookie on authenticated responses so the browser's expiry slides with the server's.
  function refreshCookie(req: IncomingMessage, res: ServerResponse) {
    const id = cookieId(req);
    if (id) setCookie(req, res, id, SESSION_MS / 1000);
  }

  // Returns the header token; the page keeps it in localStorage and sends it as X-Helios-Session.
  async function newSession(req: IncomingMessage, res: ServerResponse, rpID: string, cred?: string): Promise<string> {
    const id = token(), hdr = token();
    sessions.set(sha(id), { rpID, expires: now() + SESSION_MS, hdr: sha(hdr), created: now(), label: deviceLabel(req.headers['user-agent']), cred });
    await saveSessions();
    setCookie(req, res, id, SESSION_MS / 1000);
    return hdr;
  }

  function issue(kind: Challenge['kind'], rpID: string, s: Session | null, challenge: string) {
    const t = now();
    for (const [c, v] of challenges) if (v.exp <= t) challenges.delete(c);
    // Unauthenticated login/options can mint these: cap the map, evicting oldest (Map keeps insertion order).
    while (challenges.size >= MAX_CHALLENGES) challenges.delete(challenges.keys().next().value!);
    challenges.set(challenge, { kind, rpID, session: s?.hash ?? null, exp: t + CHALLENGE_MS });
  }
  // Single-use: the challenge comes back inside clientDataJSON; take it out of the map before verifying.
  function redeem(kind: Challenge['kind'], rpID: string, clientDataJSON: unknown, s: Session | null) {
    let challenge = '';
    try { challenge = JSON.parse(Buffer.from(String(clientDataJSON), 'base64url').toString()).challenge; } catch {}
    const c = challenges.get(challenge);
    challenges.delete(challenge);
    if (!c || c.kind !== kind || c.rpID !== rpID || c.exp <= now() || c.session !== (s?.hash ?? null)) throw new HttpError(400, 'Invalid challenge');
    return challenge;
  }

  const creds = (rpID: string) => passkeys.rps[rpID] ?? [];
  // A passkey may be added without a session only to bootstrap the Mac: localhost RP, none yet, not via tailscale.
  // Once agents exist (a local user that could race Daniel), the first passkey also needs the setup code printed in the brain log.
  let code = setupCode;
  const codeOk = (req: IncomingMessage) => !code || req.headers['x-helios-setup'] === code;
  // Phone pairing: a one-time code (10 minutes) minted on the Mac lets one device add its passkey for the Tailscale RP.
  const PAIR_MS = 10 * 60_000, pairing = new Map<string, number>(); // code hash → expiry
  const pairCode = (req: IncomingMessage) => { const c = req.headers['x-helios-pair']; return typeof c === 'string' && c.length <= 100 ? c : undefined; };
  const pairOk = (req: IncomingMessage, rpID: string) => {
    const c = pairCode(req), exp = c ? pairing.get(sha(c)) : undefined;
    return !!tsHost && rpID === tsHost.split(':')[0] && exp !== undefined && exp > now();
  };
  function pair(): { url: string; expiresAt: string } {
    if (!tsHost) throw new HttpError(503, 'Phone access needs Tailscale set up first');
    for (const [k, exp] of pairing) if (exp <= now()) pairing.delete(k);
    const c = token(), exp = now() + PAIR_MS;
    pairing.set(sha(c), exp);
    return { url: `https://${tsHost.split(':')[0]}/#/pair/${c}`, expiresAt: new Date(exp).toISOString() };
  }
  if (code && !creds('localhost').length) console.log(`helios: first passkey setup code: ${code} (single use; enter it on the Set up Helios screen)`);
  const canBootstrap = (req: IncomingMessage, rpID: string, checkCode = true) => rpID === 'localhost' && creds(rpID).length === 0 && !viaTailscale(req) && (!checkCode || codeOk(req));

  async function assertion(req: IncomingMessage, rpID: string, kind: 'login' | 'stepup', body: AuthenticationResponseJSON, s: Session | null) {
    const expectedChallenge = redeem(kind, rpID, body?.response?.clientDataJSON, s);
    const cred = creds(rpID).find((c) => c.id === body.id);
    if (!cred) throw new HttpError(400, 'Unknown passkey');
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response: body, expectedChallenge, expectedOrigin: originOf(req), expectedRPID: rpID, requireUserVerification: true,
        credential: { id: cred.id, publicKey: Buffer.from(cred.publicKey, 'base64url'), counter: cred.counter, transports: cred.transports },
      });
    } catch { throw new HttpError(400, 'Verification failed'); }
    if (!v.verified) throw new HttpError(400, 'Verification failed');
    cred.counter = v.authenticationInfo.newCounter;
    cred.used = now();
    await save(passkeysFile, passkeys);
    return cred.id;
  }

  async function readBody(req: IncomingMessage): Promise<any> {
    let size = 0; const chunks: Buffer[] = [];
    for await (const c of req) { size += c.length; if (size > 64_000) throw new HttpError(413, 'Too large'); chunks.push(c); }
    try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}; } catch { throw new HttpError(400, 'Bad JSON'); }
  }

  const send = (res: ServerResponse, code: number, body: unknown) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));

  // /api/auth/* (Host, owner and POST Origin already checked by the server).
  async function route(path: string, req: IncomingMessage, res: ServerResponse) {
    const rpID = rpOf(req);
    if (path === '/api/auth/session' && req.method === 'GET') {
      const cur = await session(req);
      if (cur && headerOk(req, cur)) { refreshCookie(req, res); return send(res, 200, { signedIn: true }); }
      const registered = creds(rpID ?? 'localhost').length > 0;
      return send(res, 401, { signedIn: false, registered, ...(!registered && code ? { setupCode: true } : {}) });
    }
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const body = await readBody(req);
    if (path === '/api/auth/logout') {
      const s = await session(req);
      if (s && !headerOk(req, s)) throw new HttpError(401, 'Sign in required');
      if (s) { sessions.delete(s.hash); await saveSessions(); }
      setCookie(req, res, '', 0);
      return send(res, 200, { signedIn: false });
    }
    if (!rpID) throw new HttpError(400, 'Open Helios at localhost to use a passkey');
    const rawSession = await session(req);
    const s = rawSession && headerOk(req, rawSession) ? rawSession : null;
    switch (path) {
      case '/api/auth/register/options': {
        if (!s && !canBootstrap(req, rpID, false) && !pairOk(req, rpID)) throw new HttpError(403, 'Adding a passkey needs a signed-in session');
        const o = await generateRegistrationOptions({
          rpName: 'Helios', rpID, userName: config.owner || 'owner', userDisplayName: 'Daniel',
          userID: Buffer.from(passkeys.userID, 'base64url'), attestationType: 'none',
          excludeCredentials: creds(rpID).map((c) => ({ id: c.id, transports: c.transports })),
          authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        });
        issue('register', rpID, s, o.challenge);
        return send(res, 200, o);
      }
      case '/api/auth/register/verify': {
        const r = body as RegistrationResponseJSON;
        const expectedChallenge = redeem('register', rpID, r?.response?.clientDataJSON, s);
        if (s) await requireStepUp(req);
        else if (pairOk(req, rpID)) { /* checked again, and used up, right before the passkey is stored */ }
        else if (!codeOk(req)) throw new HttpError(403, 'Enter the setup code from the Helios brain log');
        else if (!canBootstrap(req, rpID)) throw new HttpError(403, 'Adding a passkey needs a signed-in session');
        let v;
        try { v = await verifyRegistrationResponse({ response: r, expectedChallenge, expectedOrigin: originOf(req), expectedRPID: rpID, requireUserVerification: true }); }
        catch { throw new HttpError(400, 'Verification failed'); }
        if (!v.verified) throw new HttpError(400, 'Verification failed');
        const { id, publicKey, counter, transports } = v.registrationInfo.credential;
        if (creds(rpID).some((c) => c.id === id)) throw new HttpError(400, 'Passkey already registered');
        // Checked again with no await before the push: two ceremonies verified in parallel can't both win.
        if (!s) {
          if (pairOk(req, rpID)) pairing.delete(sha(pairCode(req)!)); // single use
          else if (canBootstrap(req, rpID)) code = undefined; // single use
          else throw new HttpError(403, 'Adding a passkey needs a signed-in session');
        }
        (passkeys.rps[rpID] ??= []).push({ id, publicKey: Buffer.from(publicKey).toString('base64url'), counter, transports, name: deviceLabel(req.headers['user-agent']), created: now() });
        await save(passkeysFile, passkeys);
        if (!s) return send(res, 200, { ok: true, session: await newSession(req, res, rpID, id) }); // creating the first passkey signs you in
        return send(res, 200, { ok: true });
      }
      case '/api/auth/pair': {
        if (!s) throw new HttpError(401, 'Sign in required');
        await requireStepUp(req);
        return send(res, 200, pair());
      }
      case '/api/auth/login/options':
      case '/api/auth/stepup/options': {
        const kind = path === '/api/auth/login/options' ? 'login' : 'stepup';
        if (kind === 'stepup' && !s) throw new HttpError(401, 'Sign in required');
        if (!creds(rpID).length) throw new HttpError(404, 'No passkey set up');
        const o = await generateAuthenticationOptions({
          rpID, userVerification: 'required', allowCredentials: creds(rpID).map((c) => ({ id: c.id, transports: c.transports })),
        });
        issue(kind, rpID, kind === 'stepup' ? s : null, o.challenge);
        return send(res, 200, o);
      }
      case '/api/auth/login/verify': {
        const used = await assertion(req, rpID, 'login', body, null);
        if (rawSession) sessions.delete(rawSession.hash); // signing in again replaces the old session
        return send(res, 200, { signedIn: true, session: await newSession(req, res, rpID, used) });
      }
      case '/api/auth/stepup/verify': {
        if (!s) throw new HttpError(401, 'Sign in required');
        await assertion(req, rpID, 'stepup', body, s);
        const t = token();
        for (const [k, v] of stepUps) if (v.exp < now()) stepUps.delete(k);
        stepUps.set(sha(t), { session: s.hash, exp: now() + STEPUP_MS });
        return send(res, 200, { stepUpToken: t });
      }
    }
    throw new HttpError(404, 'Not found');
  }

  // Settings: signed-in browsers and phones (the desktop app uses the socket, not a session). No token or session key leaves here.
  function devices(req?: IncomingMessage) {
    const id = req && cookieId(req), mine = id ? sha(id) : null, t = now();
    return [...sessions].filter(([, s]) => s.expires > t).map(([hash, s]) => ({
      id: deviceId(hash), label: s.label ?? 'Unknown device', created: s.created ? new Date(s.created).toISOString() : null,
      expires: new Date(s.expires).toISOString(), phone: s.rpID !== 'localhost', current: hash === mine,
    })).sort((a, b) => Number(b.current) - Number(a.current) || String(b.created).localeCompare(String(a.created)));
  }
  async function signOut(id: string): Promise<boolean> {
    const hash = [...sessions.keys()].find(h => deviceId(h) === id);
    if (!hash) return false;
    sessions.delete(hash); await saveSessions(); return true;
  }
  async function signOutOthers(req?: IncomingMessage): Promise<number> {
    const id = req && cookieId(req), mine = id ? sha(id) : null; let n = 0;
    for (const h of [...sessions.keys()]) if (h !== mine) { sessions.delete(h); n++; }
    if (n) await saveSessions();
    return n;
  }
  // Settings: passkeys by name. No credential id or public key leaves here; the id is a one-way hash of the credential id.
  function passkeyList(req?: IncomingMessage) {
    const id = req && cookieId(req), mine = id ? sessions.get(sha(id))?.cred : undefined, iso = (t?: number) => t ? new Date(t).toISOString() : null;
    return Object.entries(passkeys.rps).flatMap(([rpID, list]) => list.map(c => ({
      id: passkeyId(c.id), name: c.name ?? 'Passkey', created: iso(c.created), used: iso(c.used), phone: rpID !== 'localhost', current: !!mine && c.id === mine,
    }))).sort((a, b) => Number(b.current) - Number(a.current) || String(b.created).localeCompare(String(a.created)));
  }
  const findPasskey = (id: string) => {
    for (const [rpID, list] of Object.entries(passkeys.rps)) { const i = list.findIndex(c => passkeyId(c.id) === id); if (i >= 0) return { rpID, list, i }; }
    throw new HttpError(404, 'That passkey is already removed');
  };
  async function renamePasskey(id: string, name: unknown) {
    const clean = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
    if (!clean || clean.length > 60) throw new HttpError(400, 'Name a passkey with 1 to 60 characters');
    const { list, i } = findPasskey(id);
    list[i].name = clean; await save(passkeysFile, passkeys);
  }
  // Removing a passkey signs out every session it opened. The last one on this Mac stays: an empty store reopens first-time setup.
  async function removePasskey(id: string): Promise<number> {
    const { rpID, list, i } = findPasskey(id);
    if (rpID === 'localhost' && list.length === 1) throw new HttpError(409, 'Add another passkey on this Mac before removing this one');
    const [gone] = list.splice(i, 1);
    await save(passkeysFile, passkeys);
    let n = 0;
    for (const [h, s] of [...sessions]) if (s.cred === gone.id) { sessions.delete(h); n++; }
    if (n) await saveSessions();
    return n;
  }
  return { checkOwner, checkOrigin, requireSession, sessionActive, requireStepUp, refreshCookie, route, pair, devices, signOut, signOutOthers, passkeyList, renamePasskey, removePasskey };
}

export type Auth = Awaited<ReturnType<typeof createAuth>>;
