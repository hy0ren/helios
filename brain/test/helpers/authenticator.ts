// Software WebAuthn authenticator for tests: ES256 keys from node:crypto, 'none' attestation.
// Produces real responses so @simplewebauthn/server verification runs unmocked.
import { request } from 'node:http';
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');
const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest();

// Minimal CBOR encoder: unsigned/negative ints, byte strings, text strings, maps.
type Cbor = number | string | Buffer | Map<Cbor, Cbor>;
function head(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  const b = Buffer.alloc(3); b[0] = (major << 5) | 25; b.writeUInt16BE(n, 1); return b;
}
function cbor(v: Cbor): Buffer {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') { const s = Buffer.from(v); return Buffer.concat([head(3, s.length), s]); }
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

export class Authenticator {
  id = randomBytes(16);
  key: KeyObject;
  pub: KeyObject;
  counter = 0;
  constructor() { ({ privateKey: this.key, publicKey: this.pub } = generateKeyPairSync('ec', { namedCurve: 'P-256' })); }

  private clientData(type: string, challenge: string, origin: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }

  private authData(rpID: string, flags: number, attested?: Buffer) {
    const count = Buffer.alloc(4); count.writeUInt32BE(this.counter);
    return Buffer.concat([sha256(rpID), Buffer.from([flags]), count, ...(attested ? [attested] : [])]);
  }

  register(opts: { challenge: string; rp: { id: string } }, origin: string) {
    const jwk = this.pub.export({ format: 'jwk' });
    const cose = cbor(new Map<Cbor, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')]]));
    const len = Buffer.alloc(2); len.writeUInt16BE(this.id.length);
    const authData = this.authData(opts.rp.id, 0x45, Buffer.concat([Buffer.alloc(16), len, this.id, cose])); // UP|UV|AT
    const attestationObject = cbor(new Map<Cbor, Cbor>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
    return {
      id: b64u(this.id), rawId: b64u(this.id), type: 'public-key' as const, clientExtensionResults: {},
      response: { clientDataJSON: b64u(this.clientData('webauthn.create', opts.challenge, origin)), attestationObject: b64u(attestationObject), transports: ['internal' as const] },
    };
  }

  assert(opts: { challenge: string; rpId?: string }, origin: string, flags = 0x05 /* UP|UV */) {
    this.counter++;
    const authData = this.authData(opts.rpId!, flags);
    const clientDataJSON = this.clientData('webauthn.get', opts.challenge, origin);
    const signature = sign('sha256', Buffer.concat([authData, sha256(clientDataJSON)]), this.key); // DER, as WebAuthn ES256 expects
    return {
      id: b64u(this.id), rawId: b64u(this.id), type: 'public-key' as const, clientExtensionResults: {},
      response: { clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authData), signature: b64u(signature) },
    };
  }
}

// Minimal cookie-keeping HTTP client (node:http so Host/Origin can be set freely, as a local process could).
export type Res = { status: number; body: any; setCookie: string[] };
export class Client {
  cookie = '';
  session = ''; // X-Helios-Session token from a login/register verify body, sent like the page sends it
  base: URL; host: string; origin: string; headers: Record<string, string>;
  constructor(base: string, host: string, origin = `http://${host}`, headers: Record<string, string> = {}) {
    this.base = new URL(base); this.host = host; this.origin = origin; this.headers = headers;
  }
  req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const h: Record<string, string> = { host: this.host, ...this.headers, ...headers };
    if (method === 'POST' && !('origin' in h)) h.origin = this.origin;
    if (this.cookie) h.cookie = this.cookie;
    if (this.session && !('x-helios-session' in h)) h['x-helios-session'] = this.session;
    if (data) h['content-type'] = 'application/json';
    return new Promise((ok, bad) => {
      request({ host: this.base.hostname, port: this.base.port, path, method, headers: h }, (r) => {
        let text = ''; r.on('data', (c) => (text += c));
        r.on('end', () => {
          const setCookie = r.headers['set-cookie'] ?? [];
          const m = /helios_session=([^;]*)/.exec(setCookie.join('\n'));
          if (m) this.cookie = m[1] ? `helios_session=${m[1]}` : '';
          let parsed: any = text; try { parsed = JSON.parse(text); } catch {}
          if (typeof parsed?.session === 'string') this.session = parsed.session;
          ok({ status: r.statusCode!, body: parsed, setCookie });
        });
      }).on('error', bad).end(data);
    });
  }
  get(path: string, headers?: Record<string, string>) { return this.req('GET', path, undefined, headers); }
  post(path: string, body: unknown = {}, headers?: Record<string, string>) { return this.req('POST', path, body, headers); }

  async register(a: Authenticator, headers?: Record<string, string>) {
    const o = await this.post('/api/auth/register/options', {}, headers);
    if (o.status !== 200) return o;
    return this.post('/api/auth/register/verify', a.register(o.body, this.origin), headers);
  }
  async login(a: Authenticator) {
    const o = await this.post('/api/auth/login/options', {});
    if (o.status !== 200) return o;
    return this.post('/api/auth/login/verify', a.assert(o.body, this.origin));
  }
  async stepUp(a: Authenticator): Promise<Res> {
    const o = await this.post('/api/auth/stepup/options', {});
    if (o.status !== 200) return o;
    return this.post('/api/auth/stepup/verify', a.assert(o.body, this.origin));
  }
}
