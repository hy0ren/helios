import { lstat } from 'node:fs/promises';
import { request, type IncomingMessage } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export class BrainUnavailable extends Error {
  constructor() { super("The brain isn't running. Start it with `npm start` in the Helios folder."); }
}
export interface BrainEvent { event: string; data: Record<string, unknown> }
export interface StreamOptions { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; signal?: AbortSignal; timeoutMs?: number; onOpen?(): void }
type SocketStats = { uid: number; mode: number; isSocket?: () => boolean; isDirectory?: () => boolean };
type Inspect = { lstat(path: string): Promise<SocketStats> };

export async function checkSocket(path: string, inspect: Inspect = { lstat }): Promise<void> {
  let socket: SocketStats, dir: SocketStats;
  try { socket = await inspect.lstat(path); dir = await inspect.lstat(dirname(path)); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new BrainUnavailable(); throw e; }
  const uid = process.getuid?.();
  if (uid === undefined || !socket.isSocket?.() || socket.uid !== uid || !dir.isDirectory?.() || dir.uid !== uid || (dir.mode & 0o077) !== 0) {
    throw new Error('Untrusted Helios socket: socket and its private directory must be owned by you (directory mode 0700)');
  }
}

export function createBrain(options: { socket?: string; timeoutMs?: number } = {}) {
  const socket = options.socket ?? (process.env.HELIOS_SOCKET || join(homedir(), 'Library/Application Support/Helios/brain.sock'));
  async function open(path: string, options_: StreamOptions): Promise<IncomingMessage> {
    const pathname = path.split(/[?#]/, 1)[0];
    let decoded: string;
    try { decoded = decodeURIComponent(pathname); } catch { throw new Error('Invalid brain API path'); }
    if (!path.startsWith('/api/') || /[\r\n\0]/.test(path) || pathname.split('/').includes('..') || decoded.split(/[\\/]/).includes('..')) {
      throw new Error('Invalid brain API path');
    }
    await checkSocket(socket);
    const body = options_.body === undefined ? undefined : JSON.stringify(options_.body);
    return new Promise((resolve, reject) => {
      const req = request({ socketPath: socket, path, method: options_.method ?? (body === undefined ? 'GET' : 'POST'), signal: options_.signal,
        headers: { accept: 'application/json, text/event-stream', ...(body === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }) } }, res => {
        if (res.statusCode! < 200 || res.statusCode! >= 300) {
          // Brain errors are short, user-facing JSON ({error}); show that reason.
          let text = ''; res.setEncoding('utf8');
          res.on('data', c => { if (text.length < 4096) text += c; });
          res.on('end', () => { let message = ''; try { message = JSON.parse(text).error; } catch {} reject(new Error(typeof message === 'string' && message ? message : `Helios request failed (HTTP ${res.statusCode})`)); });
          res.on('error', () => reject(new Error(`Helios request failed (HTTP ${res.statusCode})`)));
        }
        else {
          if (res.headers['content-type']?.startsWith('text/event-stream')) {
            req.setTimeout(0);
            res.socket?.setTimeout(0);
          }
          resolve(res);
        }
      });
      req.setTimeout(options_.timeoutMs ?? options.timeoutMs ?? 120_000, () => req.destroy(new Error('Helios request timed out')));
      req.on('error', error => {
        if (['ENOENT', 'ECONNREFUSED'].includes((error as NodeJS.ErrnoException).code ?? '')) reject(new BrainUnavailable());
        else reject(error);
      });
      req.end(body);
    });
  }
  async function json(path: string, body?: unknown, method?: 'PATCH', signal?: AbortSignal, timeoutMs?: number): Promise<any> {
    const res = await open(path, { body, method, signal, timeoutMs });
    try {
      let text = '';
      res.setEncoding('utf8');
      for await (const chunk of res) { text += chunk; if (text.length > 8 * 1024 * 1024) throw new Error('Helios response too large'); }
      return JSON.parse(text);
    } finally { res.destroy(); }
  }
  async function* stream(path: string, options_: StreamOptions = {}): AsyncIterable<BrainEvent> {
    const res = await open(path, options_);
    try {
      if (!res.headers['content-type']?.startsWith('text/event-stream')) throw new Error('Expected Helios event stream');
      options_.onOpen?.();
      res.setEncoding('utf8');
      let pending = '', event = 'message', data: string[] = [];
      const line = (value: string): BrainEvent | undefined => {
        if (!value) {
          const result = data.length ? { event, data: JSON.parse(data.join('\n')) } : undefined;
          event = 'message'; data = [];
          if (result && (!result.data || typeof result.data !== 'object' || Array.isArray(result.data))) throw new Error('Invalid Helios stream event');
          return result;
        }
        if (value.startsWith(':')) return;
        const colon = value.indexOf(':'), field = colon < 0 ? value : value.slice(0, colon);
        let content = colon < 0 ? '' : value.slice(colon + 1); if (content.startsWith(' ')) content = content.slice(1);
        if (field === 'event') event = content;
        if (field === 'data') data.push(content);
      };
      for await (const chunk of res) {
        pending += chunk;
        if (pending.length + data.reduce((n, d) => n + d.length, 0) > 8 * 1024 * 1024) throw new Error('Helios stream event too large');
        let end: number;
        while ((end = pending.indexOf('\n')) >= 0) {
          const value = pending.slice(0, end).replace(/\r$/, ''); pending = pending.slice(end + 1);
          const parsed = line(value); if (parsed) yield parsed;
        }
      }
      // Only complete, blank-line-delimited SSE events are deliverable.
      if (pending || data.length) throw new Error('Incomplete Helios stream event');
    } finally { res.destroy(); }
  }
  return { get: (path: string, signal?: AbortSignal) => json(path, undefined, undefined, signal), post: (path: string, body: unknown, timeoutMs?: number) => json(path, body, undefined, undefined, timeoutMs), patch: (path: string, body: unknown) => json(path, body, 'PATCH'), stream };
}

export const brain = createBrain();
