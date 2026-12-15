import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';

export async function backupStatus(dir: string, now = Date.now()) {
  const unknown = { state: 'unknown' };
  try {
    const file = await open(join(dir, 'backup-status'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!(await file.stat()).isFile()) return unknown;
      const buf = Buffer.alloc(64);
      const { bytesRead } = await file.read(buf);
      const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ) (ok|running|failed)\n$/.exec(buf.toString('utf8', 0, bytesRead));
      if (!match) return unknown;
      const [, at, state] = match, age = now - Date.parse(at);
      if (!Number.isFinite(age) || age < -60_000) return unknown;
      const limit = state === 'running' ? 6 : 30;
      return { at, state: state !== 'failed' && age > limit * 3600000 ? 'overdue' : state };
    } finally { await file.close(); }
  } catch { return unknown; }
}
