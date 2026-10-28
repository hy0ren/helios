import { XMLParser } from 'fast-xml-parser';
import type { IncomingMessage, ServerResponse } from 'node:http';

const ORIGIN = 'http://127.0.0.1:4110';
const CSP = "sandbox allow-same-origin; default-src 'none'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'";
const allowed = /^(text\/(html|css|plain)|image\/(png|jpeg|gif|webp|svg\+xml|x-icon)|font\/(woff2?|ttf|otf))(;|$)/i;
function localRef(ref: string, base: URL): string | null {
  try {
    if (ref.includes('\\')) return null;
    const url = new URL(ref, base);
    if (url.origin !== ORIGIN || url.username || url.password) return null;
    return '/kiwix' + url.pathname + url.search + url.hash;
  } catch { return null; }
}
const entities = new XMLParser({ htmlEntities: true, processEntities: true, parseTagValue: false, trimValues: false });
const decodeAttr = (s: string): string => entities.parse(`<value>${s.replace(/</g, '&lt;')}</value>`).value;
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function rewrite(text: string, base: URL, html: boolean) {
  // Rewriting keeps ordinary ZIM navigation usable; the scriptless CSP is the isolation boundary.
  const css = (s: string) => s
    .replace(/@import\s+(['"])(.*?)\1/gi, (_m, _q, ref) => `@import ${JSON.stringify(localRef(ref, base) ?? '')}`)
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_m, _q, ref) => `url(${JSON.stringify(localRef(ref, base) ?? '')})`);
  if (!html) return css(text);
  return text.replace(/\b(href|src|action|poster|data|formaction|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_m, key, a, b, c) => `${key}="${attr(localRef(decodeAttr(a ?? b ?? c), base) ?? '')}"`)
    .replace(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (_m, a, b, c) => `style="${attr(css(decodeAttr(a ?? b ?? c)))}"`)
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, start, body, end) => start + css(body) + end)
    .replace(/\b(srcset|ping)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/<meta\b[^>]*>/gi, '').replace(/<base\b[^>]*>/gi, '');
}
export async function proxyKiwix(req: IncomingMessage, res: ServerResponse, transport: typeof fetch = fetch) {
  const controller = new AbortController();
  const abort = () => controller.abort(); const timer = setTimeout(abort, 10_000);
  res.on('close', abort);
  try {
    const url = new URL(req.url!.slice('/kiwix'.length), ORIGIN);
    if (url.origin !== ORIGIN || url.username || url.password) throw new Error('Unsafe source URL');
    const upstream = await transport(url, { method: req.method, redirect: 'manual', signal: controller.signal, headers: { accept: 'text/html,text/css,image/*;q=0.9,*/*;q=0.1' } });
    const headers = { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' };
    if (upstream.status >= 300 && upstream.status < 400) {
      const redirect = upstream.headers.get('location');
      const location = redirect ? localRef(redirect, url) : null;
      await upstream.body?.cancel();
      if (!location) throw new Error('Foreign source redirect');
      res.writeHead(upstream.status, { ...headers, location }).end(); return;
    }
    const type = upstream.headers.get('content-type') ?? '';
    if (!allowed.test(type)) { await upstream.body?.cancel(); throw new Error('Unsupported source type'); }
    const chunks: Uint8Array[] = []; let size = 0;
    if (upstream.body) for await (const chunk of upstream.body) { size += chunk.length; if (size > 8 * 1024 * 1024) { controller.abort(); throw new Error('Source too large'); } chunks.push(chunk); }
    const bytes = Buffer.concat(chunks);
    const body = /^text\/(html|css)/i.test(type) ? rewrite(bytes.toString('utf8'), url, /^text\/html/i.test(type)) : bytes;
    res.writeHead(upstream.status, { ...headers, 'content-type': type }).end(req.method === 'HEAD' ? undefined : body);
  } catch { if (!res.headersSent && !res.destroyed) res.writeHead(502, { 'content-type': 'text/plain' }).end('Source unavailable'); }
  finally { clearTimeout(timer); res.removeListener('close', abort); }
}
