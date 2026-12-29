import { randomUUID } from 'node:crypto';
import { rename, unlink, writeFile } from 'node:fs/promises';

// Tmp file with wx, created with its final mode, then rename (which replaces a link at the target, never follows it).
export async function writeAtomic(abs: string, data: Buffer | string, mode = 0o644) {
  const tmp = `${abs}.tmp-${process.pid}-${randomUUID()}`;
  try { await writeFile(tmp, data, { flag: 'wx', mode }); await rename(tmp, abs); }
  catch (e) { await unlink(tmp).catch(() => {}); throw e; }
}
