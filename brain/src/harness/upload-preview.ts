import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { lstat, mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { profile } from './tools/sandbox.ts';

const exec = promisify(execFile);
const limit = 10 * 1024 * 1024;
const packagedHelper = fileURLToPath(new URL('../../../tools/pdf-preview/bin/helios-pdf-preview',import.meta.url));
let activePreviews = 0;

async function installedHelper(path: string) {
  const info = await lstat(path).catch(() => null);
  if(!info?.isFile() || (info.mode&0o022) || !(info.mode&0o100) || (process.getuid && info.uid!==process.getuid()))return undefined;
  return realpath(path);
}

export async function pdfPage(name: string, source: NodeJS.ReadableStream,
  {page=1,signal,helperPath=process.env.HELIOS_PDF_RENDERER || packagedHelper}: {page?:number;signal?:AbortSignal;helperPath?:string} = {}) {
  if (process.platform !== 'darwin') throw Error('PDF previews require macOS');
  if (!/\.pdf$/i.test(name)) throw Error('Not a PDF file');
  if (!Number.isSafeInteger(page)||page<1) throw Error('Invalid PDF page');
  signal?.throwIfAborted();
  if (activePreviews >= 2) throw Error('PDF preview is busy. Try again in a moment.');
  activePreviews++;
  let dir: string | undefined;
  try {
    const helper=await installedHelper(helperPath);
    if(!helper&&page!==1)throw Error('Build the PDF preview helper to open later pages');
    dir = await mkdtemp(join(await realpath(tmpdir()), 'helios-pdf-preview-'));
    const input = join(dir, 'input.pdf'), output = join(dir, 'output.png');
    let size = 0, header = Buffer.alloc(0);
    const check = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > limit) return callback(Error('PDF exceeds preview size limit'));
      if (header.length < 5) header = Buffer.concat([header, chunk.subarray(0, 5 - header.length)]);
      callback(null, chunk);
    }});
    await pipeline(source as Readable, check, createWriteStream(input, { flags: 'wx', mode: 0o600 }), { signal });
    if (!header.equals(Buffer.from('%PDF-'))) throw Error('Invalid PDF file');
    const renderer=helper || '/usr/bin/sips';
    const { source: sandbox } = await profile([dir], null, [], undefined, undefined, renderer, { roots: [dir] });
    const args=helper ? [input,output,String(page)] : ['-s','format','png','-Z','1400',input,'--out',output];
    let pages: number | undefined;
    try {
      const {stdout}=await exec('/usr/bin/sandbox-exec', ['-p',sandbox,renderer,...args], {
        cwd: dir, env: { PATH: '/usr/bin:/bin', HOME: dir, TMPDIR: dir }, timeout: 15_000, killSignal:'SIGKILL', maxBuffer: 64 * 1024, signal
      });
      if(helper){
        pages=Number(stdout.trim());
        if(!/^[1-9]\d*$/.test(stdout.trim()) || !Number.isSafeInteger(pages) || pages<page)throw Error('Invalid PDF page count');
      }
    } catch(error) {
      signal?.throwIfAborted();
      if(helper&&(error as {code?:number}).code===3)throw Error('That PDF page does not exist');
      throw Error('Could not render this PDF page');
    }
    const info = await stat(output);
    if (!info.isFile() || info.size > limit || info.size < 24) throw Error('Invalid PDF preview');
    const png = await readFile(output);
    if (!png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))||png.readUInt32BE(16)>1400||png.readUInt32BE(20)>1400) throw Error('Invalid PDF preview');
    return {png,pages};
  } finally {
    activePreviews--;
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
