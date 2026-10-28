import { createReadStream } from 'node:fs';
import { open, writeFile, rename, unlink, readdir, lstat, realpath } from 'node:fs/promises';
import { dirname, join, relative, matchesGlob } from 'node:path';
import { randomUUID } from 'node:crypto';

const MAX_BYTES = 2_000_000;
let request = '';
for await (const chunk of process.stdin) {
 request += chunk;
 if (request.length > 3_000_000) throw new Error('Tool input too large');
}
const { name, input, target, base, protectedPaths, policy } = JSON.parse(request);
const readPatterns = policy.readPatterns.map(pattern => new RegExp(pattern));
const writePatterns = policy.writePatterns.map(pattern => new RegExp(pattern));
const within = (root, path) => path === root || path.startsWith(root + '/');
function allowed(path, write = false) {
 if (readPatterns.some(pattern => pattern.test(path)) || protectedPaths.some(root => within(root, path)) || write && writePatterns.some(pattern => pattern.test(path))) throw new Error('Outside the working folder');
}
async function safe(path, write = false) {
 allowed(path, write);
 const canonical = await realpath(path);
 allowed(canonical, write);
 return canonical;
}
async function* lines(path) {
 const stream = createReadStream(path, { highWaterMark: 8192, encoding: 'utf8' });
 let bytes = 0, pending = '';
 try {
  for await (const chunk of stream) {
   bytes += Buffer.byteLength(chunk);
   if (bytes > MAX_BYTES) throw new Error('File exceeds 2000000-byte inspection budget');
   pending += chunk;
   let newline;
   while ((newline = pending.indexOf('\n')) !== -1) {
    yield pending.slice(0, newline).replace(/\r$/, '').slice(0, 16000);
    pending = pending.slice(newline + 1);
   }
  }
  if (pending) yield pending.slice(0, 16000);
 } finally { stream.destroy(); }
}
async function boundedRead(path) {
 const file = await open(path, 'r');
 try {
  const bytes = Buffer.alloc(MAX_BYTES + 1);
  let length = 0;
  while (length < bytes.length) {
   const result = await file.read(bytes, length, bytes.length - length, null);
   if (!result.bytesRead) break;
   length += result.bytesRead;
  }
  if (length > MAX_BYTES) throw new Error('File exceeds 2000000-byte edit budget');
  return bytes.subarray(0, length).toString('utf8');
 } finally { await file.close(); }
}
async function atomic(path, content) {
 const temp = join(dirname(path), '.helios-' + randomUUID() + '.tmp');
 try {
  await writeFile(temp, content, { flag: 'wx', mode: 0o600 });
  await rename(temp, path);
 } finally { await unlink(temp).catch(() => {}); }
}
let visited = 0;
async function* walk(dir) {
 for (const entry of await readdir(dir, { withFileTypes: true })) {
  if (++visited > 20000) throw new Error('Directory inspection budget exceeded');
  const path = join(dir, entry.name);
  try { await safe(path); } catch { continue; }
  if (entry.isDirectory()) yield* walk(path);
  else if (entry.isFile()) yield path;
 }
}
async function run() {
 allowed(target, name === 'write_file' || name === 'edit_file');
 if (name === 'read_file') {
  let n = 0, chars = 0;
  const output = [];
  for await (const line of lines(target)) {
   n++;
   if (n < (input.offset ?? 1)) continue;
   chars += line.length;
   if (chars > 1_000_000) { output.push('[output truncated]'); break; }
   output.push(`${n}: ${line}`);
   if (output.length === (input.limit ?? 2000)) break;
  }
  return { ok: true, output: output.join('\n') };
 }
 if (name === 'write_file') {
  await atomic(target, input.content);
  return { ok: true, output: 'Written ' + input.path, touched: [target] };
 }
 if (name === 'edit_file') {
  const before = await boundedRead(target), count = before.split(input.old).length - 1;
  if (!count || count > 1 && !input.all) throw new Error(`${count} matches; use all for multiple matches`);
  const after = input.all ? before.replaceAll(input.old, () => input.new) : before.replace(input.old, () => input.new);
  await atomic(target, after);
  return { ok: true, output: 'Edited ' + input.path, touched: [target], before, after };
 }
 const output = [], files = (await lstat(target)).isDirectory() ? walk(target) : (async function* () { yield target; })();
 const regex = name === 'grep' ? new RegExp(input.pattern) : undefined;
 let chars = 0;
 for await (const file of files) {
  const path = relative(base, file);
  if (name === 'glob') {
   if (matchesGlob(path, input.pattern)) output.push(path);
  } else {
   if (input.glob && !matchesGlob(path, input.glob)) continue;
   let n = 0;
   for await (const line of lines(file)) {
    n++;
    if (line.includes('\0')) break;
    if (regex.test(line)) { output.push(`${path}:${n}: ${line}`); chars += line.length; }
    if (output.length === 200 || chars > 1_000_000) break;
   }
  }
  if (output.length === 200 || chars > 1_000_000) break;
 }
 return { ok: true, output: output.join('\n') };
}
try { process.stdout.write(JSON.stringify(await run())); }
catch (error) { process.stdout.write(JSON.stringify({ ok: false, output: error.message })); }
