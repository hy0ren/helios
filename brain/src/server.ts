import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { chmod, lstat, readFile, realpath, stat, unlink } from 'node:fs/promises';
import { connect } from 'node:net';
import { resolve, sep, extname, dirname } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Config } from './config.ts';
import type { Vault } from './vault.ts';
import type { EventLog } from './log.ts';
import type { Index } from './index-db.ts';
import type { createPolicy } from './policy.ts';
import { createHealth, realProbe, type Probe } from './health.ts';
import { createAuth, HttpError, type Auth } from './auth.ts';

export interface Deps {
  config: Config; vault: Vault; log: EventLog; index: Index;
  policy: ReturnType<typeof createPolicy>; appDir: string;
  probe?: Probe; heartbeatMs?: number; version?: string; now?: () => number;
}

const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'";
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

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

export async function startServer(deps: Deps): Promise<{ url: string; auth: Auth; close(): Promise<void> }> {
  const { config, index } = deps;
  const hosts = new Set(config.hosts);
  const clients = new Set<ServerResponse>();
  const send = (type: string) => { for (const c of clients) c.write(`event: data\ndata: ${JSON.stringify({ type })}\n\n`); };
  index.onChange(send); // log events reach clients via Index.apply (wired in main.ts) -> onChange
  const health = createHealth(deps.probe ?? realProbe, deps.version ?? '0.0.0');
  const root = resolve(deps.appDir);
  const realRoot = await realpath(root);
  const auth = await createAuth(config, deps.now);

  async function serveStatic(path: string, res: ServerResponse) {
    let file: string, data: Buffer;
    try {
      file = resolve(root, '.' + (path === '/' ? '/index.html' : decodeURIComponent(path)));
      if (!file.startsWith(root + sep)) return json(res, 404, { error: 'Not found' });
      file = await realpath(file);
      if (!file.startsWith(realRoot + sep)) return json(res, 404, { error: 'Not found' });
      data = await readFile(file);
    } catch { return json(res, 404, { error: 'Not found' }); }
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, ...(type.startsWith('text/html') ? { 'content-security-policy': CSP } : {}) }).end(data);
  }

  // Single dispatch point for /api/* (behind the session guard below).
  async function api(path: string, req: IncomingMessage, res: ServerResponse) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
    if (path === '/api/stream') {
      if (req.method === 'HEAD') return res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }).end();
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(': ok\n\n');
      clients.add(res);
      const hb = setInterval(() => res.write(': hb\n\n'), deps.heartbeatMs ?? 15_000);
      req.on('close', () => { clearInterval(hb); clients.delete(res); });
      return;
    }
    if (path === '/api/health') return json(res, 200, await health());
    const m = /^\/api\/([^/]+)$/.exec(path);
    if (m) {
      try { return json(res, 200, index.list(m[1])); }
      catch (e) { if ((e as Error).message.startsWith('Unknown collection')) return json(res, 404, { error: 'Unknown collection' }); throw e; }
    }
    return json(res, 404, { error: 'Not found' });
  }

  // `local` is true only for the owner-only Unix socket (the desktop app): the OS already proved the caller is
  // Daniel's macOS user, so the passkey session is not needed there. TCP requests keep the full passkey guard.
  const handle = (local: boolean) => async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (!local && !hosts.has(req.headers.host ?? '')) return json(res, 421, { error: 'Misdirected request' });
      if (!local) auth.checkOwner(req);
      if (!req.url?.startsWith('/')) return json(res, 400, { error: 'Bad request' });
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      const isApi = path.startsWith('/api/');
      if (req.method === 'POST' && isApi) { if (!local) auth.checkOrigin(req); }
      else if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
      if (!isApi) return await serveStatic(path, res);
      if (local) {
        if (path === '/api/auth/session') return json(res, 200, { signedIn: true, local: true });
        if (path.startsWith('/api/auth/')) return json(res, 404, { error: 'Not found' }); // passkeys are for network clients
        return await api(path, req, res);
      }
      if (path.startsWith('/api/auth/')) return await auth.route(path, req, res);
      await auth.requireSession(req, path !== '/api/stream'); // R3: no personal data for unauthenticated local processes, GET included
      auth.refreshCookie(req, res);
      await api(path, req, res);
    } catch (err) {
      if (err instanceof HttpError) { if (!res.headersSent) json(res, err.status, { error: err.message }); else res.end(); return; }
      console.error('helios: request failed', req.method, req.url, err);
      if (!res.headersSent) json(res, 500, { error: 'Internal error' }); else res.end();
    }
  };
  const server = createServer(handle(false));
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
    } catch (e) { server.close(); server.closeAllConnections(); throw e; } // don't leave the TCP listener behind
    servers.push(sock);
  }
  const closeOne = (s: typeof server) => new Promise<void>((ok) => { s.close(() => ok()); s.closeAllConnections(); });
  return {
    url: `http://127.0.0.1:${port}`,
    auth,
    close: async () => { for (const c of clients) c.end(); await Promise.all(servers.map(closeOne)); },
  };
}
