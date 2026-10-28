import { spawn } from 'node:child_process';

export interface Secrets { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; del(key: string): Promise<void> }
export type ProcessRunner = (file: string, args: string[], input?: string) => Promise<{ code: number; stdout: string; stderr: string }>;
const identifier = (value: string) => { if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value)) throw new Error('Invalid secret identifier'); return value; };
const envelope = 'helios-secret:v1:';
const failed = () => new Error('Keychain operation failed');
const runProcess: ProcessRunner = (file, args, input) => new Promise((resolve, reject) => {
  const child = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe'], shell: false });
  const out: Buffer[] = [], err: Buffer[] = [];
  let size = 0, stopped = false;
  const fail = () => { if (stopped) return; stopped = true; child.kill(); reject(failed()); };
  const timer = setTimeout(fail, 15_000); timer.unref();
  for (const [stream, kind] of [[child.stdout, 'out'], [child.stderr, 'err']] as const) stream.on('data', chunk => {
    size += chunk.length; if (size > 65_536) return fail();
    (kind === 'out' ? out : err).push(Buffer.from(chunk));
  });
  child.on('error', fail); child.stdin.on('error', fail);
  child.on('close', code => { clearTimeout(timer); if (!stopped) { stopped = true; resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }); } });
  child.stdin.end(input);
});

export function createSecrets(options: { service?: string; run?: ProcessRunner } = {}): Secrets {
  const service = identifier(options.service ?? 'helios'), run = options.run ?? runProcess;
  const execute = async (args: string[], input?: string) => { try { return await run('/usr/bin/security', args, input); } catch { throw failed(); } };
  return {
    async get(key) {
      const result = await execute(['find-generic-password', '-s', service, '-a', identifier(key), '-w']);
      if (result.code === 44) return null;
      if (result.code !== 0) throw failed();
      const stored = result.stdout.replace(/\n$/, '');
      if (stored.startsWith(envelope)) {
        const encoded = stored.slice(envelope.length), bytes = Buffer.from(encoded, 'base64');
        if (bytes.toString('base64') !== encoded || !Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes)) throw failed();
        return bytes.toString('utf8');
      }
      // -w prints nonprintable legacy bytes as hex, indistinguishable from a literal hex secret.
      if (/^(?:0x(?:[0-9a-fA-F]{2})*|(?:[0-9a-fA-F]{2})+)$/.test(stored)) throw new Error('Keychain legacy value requires replacement');
      if (!/^[\x20-\x7e]*$/.test(stored) || stored.startsWith('helios-secret:')) throw failed();
      return stored;
    },
    async set(key, value) {
      const hex = Buffer.from(envelope + Buffer.from(value, 'utf8').toString('base64'), 'ascii').toString('hex');
      const input = `add-generic-password -U -s ${service} -a ${identifier(key)} -X ${hex || '""'}\n`;
      if (Buffer.byteLength(input) >= 4096) throw new Error('Secret exceeds Keychain input limit');
      if ((await execute(['-i', '-q'], input)).code !== 0) throw failed();
    },
    async del(key) {
      const result = await execute(['delete-generic-password', '-s', service, '-a', identifier(key)]);
      if (result.code !== 0 && result.code !== 44) throw failed();
    },
  };
}
export const secrets = createSecrets();
export const get = secrets.get, set = secrets.set, del = secrets.del;
