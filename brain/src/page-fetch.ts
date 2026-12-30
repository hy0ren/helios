import * as dns from 'node:dns';
import * as https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const TEXT = 50_000, BYTES = 2_000_000, REDIRECTS = 5;
const PRIVATE = 'That page is on a private address';

const closed4 = new BlockList(), open6 = new BlockList(), closed6 = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) closed4.addSubnet(net, bits);
open6.addSubnet('2000::', 3, 'ipv6');   // the only public range; minus the ones that wrap an IPv4 address, and examples
for (const [net, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as const) closed6.addSubnet(net, bits, 'ipv6');
export function publicAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return !closed4.check(ip);
  return kind === 6 && !ip.includes('%') && open6.check(ip, 'ipv6') && !closed6.check(ip, 'ipv6');
}

/** A normalized https address without a name, password or #fragment, or null. */
export function pageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000 || !URL.canParse(value.trim())) return null;
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) return null;
  url.hash = '';
  return url.href;
}

const HIDDEN = new Set(['script', 'style', 'noscript', 'template', 'title', 'iframe']);   // all of <head>'s text, and what a page never shows
const INLINE = new Set('a abbr b bdi bdo cite code data del em font i img ins kbd label mark q s small span strong sub sup time u var wbr'.split(' '));
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  hellip: '…', bull: '•', middot: '·', times: '×', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', cent: '¢', yen: '¥', deg: '°', shy: '', zwnj: '', zwj: '' };
function entity(whole: string, name: string): string {
  if (name[0] !== '#') return ENTITIES[name] ?? whole;
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
}
const tidy = (text: string) => text.replace(/[\u00ad\u200b\u2060\ufeff]/g, '').split('\n').map(line => line.replace(/[\s\p{Cc}]+/gu, ' ').trim()).filter(Boolean).join('\n').slice(0, TEXT);

// Where a tag ends: a ">" inside a quoted value doesn't count. -1: it never ends.
function tagEnd(html: string, from: number): number {
  let quote = '', before = '';
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (quote) { if (c === quote) { quote = ''; before = c; } continue; }
    if (c === '>') return i;
    if ((c === '"' || c === "'") && before === '=') quote = c;
    else if (c > ' ') before = c;
  }
  return -1;
}

/** Readable text, one block per line. One pass, with no expression that can rescan: a page may be written to stall it. */
export function pageText(html: string): string {
  const lower = html.replace(/[A-Z]+/g, s => s.toLowerCase());   // ASCII only, so positions still match
  const out: string[] = [];
  for (let at = 0, from = 0; ;) {
    const tag = html.indexOf('<', from);
    if (tag === -1) { out.push(html.slice(at)); break; }
    if (!/[a-z/!?]/.test(lower[tag + 1] ?? '')) { from = tag + 1; continue; }   // a plain "<" in the text
    out.push(html.slice(at, tag));
    let end: number;
    if (html.startsWith('<!--', tag)) { end = html.indexOf('-->', tag + 4); if (end !== -1) end += 2; }
    else {
      end = tagEnd(html, tag + 1);
      const closing = lower[tag + 1] === '/', name = /^[a-z][a-z0-9-]{0,30}/.exec(lower.slice(tag + (closing ? 2 : 1), tag + 34))?.[0] ?? '';
      if (end !== -1 && !closing && HIDDEN.has(name)) { const close = lower.indexOf('</' + name, end); end = close === -1 ? -1 : tagEnd(html, close + 1); }
      out.push(name === 'td' || name === 'th' ? ' ' : INLINE.has(name) ? '' : '\n');
    }
    if (end === -1) break;   // unfinished markup: a browser drops the rest too
    at = from = end + 1;
  }
  return tidy(out.join('').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,30});/gi, entity));
}

interface Seams { lookup?: typeof dns.lookup; request?: typeof https.request; ms?: number }
type Answer = { to: string } | { text: string };

/** The page's text. No sign-in, no cookies, never a private address: every address a name has is checked, the one checked is the one
 *  connected to, and a redirect starts over. Its errors are plain words without the address. */
export async function fetchPage(url: string, signal: AbortSignal, seams: Seams = {}): Promise<string> {
  const late = AbortSignal.timeout(seams.ms ?? 15_000), limit = AbortSignal.any([signal, late]);
  const lookup: LookupFunction = (name, options, done) => (seams.lookup ?? dns.lookup)(name, { ...options, all: true }, (error, found) => {
    if (error) return done(error, '', 0);
    if (!found.length || found.some(a => !publicAddress(a.address))) return done(new PageError(PRIVATE), '', 0);
    if (options.all) (done as unknown as (e: null, all: dns.LookupAddress[]) => void)(null, found); else done(null, found[0].address, found[0].family);
  });
  try {
    let next = url;
    for (let hop = 0; hop <= REDIRECTS; hop++) {
      const target = pageUrl(next);
      if (!target) throw new PageError(hop ? 'That page redirects to an address Helios won’t open' : 'Give an https address');
      const host = new URL(target).hostname.replace(/^\[|\]$/g, '');
      if (isIP(host) && !publicAddress(host)) throw new PageError(PRIVATE);   // a literal address is never looked up
      const answer = await visit(target, limit, lookup, seams.request ?? https.request);
      if ('text' in answer) return answer.text;
      next = answer.to;
    }
    throw new PageError('That page redirects too many times');
  } catch (error) {
    signal.throwIfAborted();
    if (late.aborted) throw new PageError('That page took too long to answer');
    throw error instanceof PageError ? error : new PageError('Helios couldn’t reach that page');
  }
}
class PageError extends Error {}

function visit(url: string, signal: AbortSignal, lookup: LookupFunction, request: typeof https.request): Promise<Answer> {
  return new Promise((ok, bad) => {
    const req = request(url, { method: 'GET', agent: false, signal, lookup, headers: { accept: 'text/html,text/plain;q=0.9', 'accept-encoding': 'identity', 'user-agent': 'Helios' } }, res => {
      const stop = (why: string) => { bad(new PageError(why)); res.destroy(); };
      const status = res.statusCode ?? 0, { location } = res.headers;
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        ok({ to: URL.canParse(location, url) ? new URL(location, url).href : '' });
        return void res.destroy();
      }
      if (status !== 200) return stop(`That page answered ${status}`);
      const type = String(res.headers['content-type'] ?? '');
      if (!/^\s*(text\/html|application\/xhtml\+xml|text\/plain)\s*(;|$)/i.test(type)) return stop('That address isn’t a web page');
      if (!/^(identity)?$/i.test(String(res.headers['content-encoding'] ?? ''))) return stop('That page came back compressed');
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => { if ((size += chunk.length) > BYTES) stop('That page is over 2 MB'); else chunks.push(chunk); });
      res.on('error', bad);
      res.on('close', () => bad(new PageError('That page stopped partway')));   // after "end" this changes nothing
      res.on('end', () => {
        let decoder: TextDecoder;
        try { decoder = new TextDecoder(/charset\s*=\s*"?([\w-]+)/i.exec(type)?.[1] ?? 'utf-8'); } catch { decoder = new TextDecoder(); }
        const body = decoder.decode(Buffer.concat(chunks));
        ok({ text: /plain/i.test(type.split(';')[0]) ? tidy(body) : pageText(body) });
      });
    });
    req.on('error', bad);
    req.end();
  });
}
