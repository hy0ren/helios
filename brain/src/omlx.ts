import { request as httpRequest } from 'node:http';
import { Readable } from 'node:stream';
import { count, type Usage } from './cli/stream.ts';
import { readBounded } from './read-bounded.ts';

export interface OmlxEndpoint { runtime: 'omlx'; baseUrl: string; modelId: string; key: () => Promise<string | null> }
export type LocalEndpoint = string | OmlxEndpoint;
type Role = 'general' | 'coder';
export interface LocalModels {
  url(role: Role, id?: string): string | null;
  endpoint?(role: Role, id?: string, options?: { llamaOnly?: boolean }): LocalEndpoint | null;
}
export const LLAMA_REQUIRED = 'This request needs a running llama.cpp model for private context.';
export const OMLX_INVISIBLE = 'Invisible chats cannot use oMLX because the server can write prompt data. Choose another model.';
export class OmlxUnavailable extends Error {}

export function localEndpoint(models: LocalModels, role: Role, llamaOnly = false, id?: string): LocalEndpoint | null {
  const endpoint = models.endpoint ? models.endpoint(role, id, { llamaOnly }) : models.url(role, id);
  return llamaOnly && typeof endpoint !== 'string' ? null : endpoint;
}

export function omlxOrigin(value: unknown): string {
  const error = () => new Error('oMLX requires an HTTP loopback address at 127.0.0.1 or [::1].');
  if (typeof value !== 'string' || !/^http:\/\/(?:127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?\/?$/.test(value) || /\s/.test(value)) throw error();
  const url = URL.parse(value);
  if (!url || url.port === '0') throw error();
  return url.origin;
}

type LocalResponse = Pick<Response, 'ok' | 'status' | 'headers'> & { body: ReadableStream<Uint8Array> | null };

function directRequest(url: string, headers: Headers, signal: AbortSignal, body?: string): Promise<LocalResponse> {
  return new Promise((resolve, reject) => {
    // The global HTTP agents can inherit a proxy even for literal loopback destinations.
    const req = httpRequest(url, { agent: false, signal, method: body === undefined ? 'GET' : 'POST', headers: Object.fromEntries(headers) }, incoming => {
      const status = incoming.statusCode ?? 0;
      const stream = Readable.toWeb(incoming, { strategy: { highWaterMark: incoming.readableHighWaterMark, size: chunk => chunk.byteLength } }) as ReadableStream<Uint8Array>;
      const abort = () => incoming.destroy(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      incoming.once('close', () => signal.removeEventListener('abort', abort));
      if (signal.aborted) abort();
      resolve({ status, ok: status >= 200 && status < 300, body: stream, headers: new Headers() });
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function request(baseUrl: string, path: string, readKey: OmlxEndpoint['key'], signal: AbortSignal, body?: object, fetcher?: typeof fetch) {
  const url = omlxOrigin(baseUrl) + path;
  let key: string | null, response: LocalResponse;
  try {
    key = await readKey();
    signal.throwIfAborted();
    const headers = new Headers(key ? { authorization: `Bearer ${key}` } : {});
    if (body) { headers.set('content-type', 'application/json'); headers.set('X-oMLX-Cache', 'off'); }
    const payload = body && JSON.stringify(body);
    response = fetcher ? await fetcher(url, { signal, redirect: 'manual', headers, ...(payload && { method: 'POST', body: payload }) })
      : await directRequest(url, headers, signal, payload);
  } catch {
    if (signal.aborted) throw signal.reason;
    throw new OmlxUnavailable('Could not reach oMLX at its loopback address.');
  }
  if (response.ok && response.body) return { response, body: response.body, key };
  await response.body?.cancel().catch(() => {});
  if (response.status >= 300 && response.status < 400) throw new OmlxUnavailable('oMLX redirects are blocked.');
  if (response.status === 401 || response.status === 403) throw new OmlxUnavailable('oMLX rejected the API key. Check the key for this address.');
  throw new OmlxUnavailable(`oMLX returned HTTP ${response.status}.`);
}

export async function discoverOmlx(baseUrl: string, key: OmlxEndpoint['key'], fetcher?: typeof fetch): Promise<{ id: string; ctx?: number }[]> {
  const timeout = AbortSignal.timeout(1_500);
  try {
    const result = await request(baseUrl, '/v1/models', key, timeout, undefined, fetcher);
    const invalid = () => new Error('oMLX returned an invalid model catalog.');
    let data: unknown;
    try { data = JSON.parse((await readBounded(result.body, 512 * 1024, invalid)).toString()).data; }
    catch { throw invalid(); }
    if (!Array.isArray(data)) throw invalid();
    return data.flatMap(item => {
      const id = item?.id, ctx = item?.max_model_len, type = item?.model_type;
      if (typeof id !== 'string' || !id.trim() || id.length > 512 || /[\u0000-\u001f\u007f]/.test(id) || (result.key && id.includes(result.key))) return [];
      if (type && !['llm', 'vlm'].includes(type)) return [];
      return [{ id, ...(Number.isSafeInteger(ctx) && ctx > 0 ? { ctx } : {}) }];
    });
  } catch (error) {
    if (timeout.aborted) throw new Error('oMLX took too long to list its models.');
    throw error;
  }
}

export async function omlxCompletion(endpoint: OmlxEndpoint, body: Record<string, unknown>, signal: AbortSignal): Promise<LocalResponse> {
  const payload = { ...body, model: endpoint.modelId, ...(body.stream === true && { stream_options: { include_usage: true } }) };
  return (await request(endpoint.baseUrl, '/v1/chat/completions', endpoint.key, signal, payload)).response;
}

export function omlxUsage(value: { prompt_tokens?: unknown; completion_tokens?: unknown } | undefined): Usage | undefined {
  return value ? { input: count(value.prompt_tokens), output: count(value.completion_tokens) } : undefined;
}
