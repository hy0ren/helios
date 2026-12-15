import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { lstat, stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import type { HeliosEvent } from './log.ts';

const binary = fileURLToPath(new URL('../../tools/activity-filter/bin/helios-activity-filter', import.meta.url));

async function parse(input:NodeJS.ReadableStream) {
  const events:HeliosEvent[] = [];
  for await (const line of createInterface({input, crlfDelay:Infinity})) {
    try {
      const e = JSON.parse(line);
      if (!e || typeof e.title!=='string' || !Number.isFinite(Date.parse(e.at)) || e.type==='notify.read') continue;
      if (e.type==='run' && e.agent==='Helios' && e.title==='Harness tool step' && !e.jobId) continue;
      events.push(e);
    } catch { /* An interrupted append can leave a partial line. */ }
  }
  return events;
}

export async function activityRows(file:string, bin=binary) {
  if ((await stat(file)).size >= 1024*1024) {
    const info = await lstat(bin).catch(()=>null);
    if (info?.isFile() && !(info.mode & 0o022) && (info.mode & 0o100) && info.uid===process.getuid?.()) {
      const child=spawn(bin,[],{stdio:['pipe','pipe','ignore'],env:{},timeout:15000,killSignal:'SIGKILL'});
      try {
        const [events,code] = await Promise.all([parse(child.stdout),
          new Promise((ok,bad)=>child.once('error',bad).once('close',ok)), pipeline(createReadStream(file),child.stdin)]);
        if (code===0) return events;
      } catch { child.kill(); }
    }
  }
  return parse(createReadStream(file));
}
