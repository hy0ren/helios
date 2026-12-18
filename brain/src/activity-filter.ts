import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { lstat, open, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import type { HeliosEvent } from './log.ts';
import { isAgentJob } from './jobs/store.ts';

const binary = fileURLToPath(new URL('../../tools/activity-filter/bin/helios-activity-filter', import.meta.url));
const header = 'helios-activity-filter-v1';
const trailer = 'helios-activity-filter-end-v1';
const minBytes = 1024 * 1024;
const sampleBytes = 16 * 1024;
type Mode = 'activity'|'jobs'|'schedule'|'team';
type LogFile = { path: string; size: number };

function keep(e: HeliosEvent, mode: Mode): boolean {
  if (mode === 'jobs') return isAgentJob(e);
  if (mode === 'team') return e?.type === 'team-run';
  if (mode === 'schedule') return !!e && typeof e === 'object' && !Array.isArray(e) && e.type === 'run'
    && typeof e.jobId === 'string' && typeof e.schedule === 'string' && typeof e.occurrence === 'string';
  return !!e && typeof e.title === 'string' && Number.isFinite(Date.parse(e.at)) && e.type !== 'notify.read'
    && !(e.type === 'run' && e.agent === 'Helios' && e.title === 'Harness tool step' && !e.jobId);
}

async function parse(input: AsyncIterable<string>, mode: Mode, framed = false) {
  const events: HeliosEvent[] = [];
  let pending = '';
  let expectHeader = framed;
  let complete = false;
  function line(raw: string) {
    if (expectHeader) {
      if (raw !== header) throw new Error('Unexpected activity filter protocol');
      expectHeader = false;
      return;
    }
    if (complete) throw new Error('Unexpected data after activity filter trailer');
    if (framed && raw === trailer) {
      complete = true;
      return;
    }
    try {
      const event = JSON.parse(raw);
      if (keep(event, mode)) events.push(event);
    } catch { /* An interrupted append can leave a partial line. */ }
  }
  for await (const chunk of input) {
    const lines = chunk.split('\n');
    if (lines.length === 1) {
      pending += lines[0];
      continue;
    }
    line(pending + lines[0]);
    for (let i = 1; i < lines.length - 1; i++) line(lines[i]);
    pending = lines[lines.length - 1];
  }
  if (framed) {
    if (!complete || pending) throw new Error('Incomplete activity filter output');
  } else if (pending) line(pending);
  return events;
}

function missing(error: unknown, mode: Mode) {
  return mode !== 'activity' && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

// A final row without an LF belongs to its own file.
async function* chunks(files: LogFile[], mode: Mode) {
  for (const file of files) {
    let last: number | undefined;
    try {
      for await (const chunk of createReadStream(file.path)) {
        last = chunk[chunk.length - 1];
        yield chunk;
      }
      if (last !== undefined && last !== 10) yield Buffer.from('\n');
    } catch (error) { if (!missing(error, mode)) throw error; }
  }
}

async function activityDiscards(files: LogFile[], bytes: number) {
  let read = 0, discarded = 0;
  for (const fraction of [1/6, 1/2, 5/6]) {
    let offset = Math.floor(bytes * fraction);
    const file = files.find(file => {
      if (offset < file.size) return true;
      offset -= file.size;
      return false;
    });
    if (!file) continue;
    const start = Math.min(offset, Math.max(0, file.size - sampleBytes));
    const handle = await open(file.path, 'r');
    try {
      const buffer = Buffer.alloc(sampleBytes);
      const { bytesRead } = await handle.read(buffer, 0, sampleBytes, start);
      const lines = buffer.toString('utf8', 0, bytesRead).split('\n');
      if (start) lines.shift();
      lines.pop();
      for (const line of lines) {
        read += line.length;
        if (line.startsWith('{"type":"notify.read",') ||
            (line.startsWith('{"type":"run","agent":"Helios","title":"Harness tool step",') && !line.includes('"jobId"'))) {
          discarded += line.length;
        }
      }
    } finally { await handle.close(); }
  }
  return read > 0 && discarded * 2 >= read;
}

async function viaHelper(bin: string, files: LogFile[], mode: Mode) {
  const child = spawn(bin, ['--stream-v1', mode], {stdio: ['pipe','pipe','ignore'], env: {}, timeout: 15000, killSignal: 'SIGKILL'});
  try {
    const [events, code] = await Promise.all([
      parse(child.stdout.setEncoding('utf8'), mode, true),
      new Promise((ok,bad) => child.once('error',bad).once('close',ok)),
      pipeline(chunks(files, mode), child.stdin),
    ]);
    if (code === 0) return events;
  } catch { child.kill('SIGKILL'); }
}

export async function filteredRows(paths: string[], mode: Mode, bin = binary): Promise<HeliosEvent[]> {
  const files = (await Promise.all(paths.map(async path => {
    try { return { path, size: (await stat(path)).size }; }
    catch (error) { if (!missing(error, mode)) throw error; }
  }))).filter(file => file !== undefined);
  const bytes = files.reduce((sum, file) => sum + file.size, 0);
  if (bytes >= minBytes) {
    const info = await lstat(bin).catch(() => null);
    if (info?.isFile() && !(info.mode & 0o022) && (info.mode & 0o100) && info.uid === process.getuid?.()
      && (mode !== 'activity' || await activityDiscards(files, bytes).catch(() => false))) {
      const events = await viaHelper(bin, files, mode);
      if (events) return events;
    }
  }

  const rows: HeliosEvent[] = [];
  for (const file of files) {
    try {
      const events = await parse(createReadStream(file.path, {encoding: 'utf8'}), mode);
      for (const event of events) rows.push(event);
    } catch (error) { if (!missing(error, mode)) throw error; }
  }
  return rows;
}

export const activityRows = (file: string, bin = binary) => filteredRows([file], 'activity', bin);
