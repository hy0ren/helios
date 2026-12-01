import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ConnectorCache } from '../connector-cache.ts';
import type { Activity, Sport } from '../training.ts';
import { NeedsSignIn, type ConnectorDef } from './base.ts';
import { onDay } from '../routines.ts';

// Garmin Connect has no public API for this: tools/garmin/export.py (python-garminconnect) prints JSON. The login,
// {"email","password"} from the .env line GARMIN, goes to it on stdin, never in argv or env.
const SCRIPT = fileURLToPath(new URL('../../../tools/garmin/export.py', import.meta.url));
const VENV = fileURLToPath(new URL('../../../tools/garmin/.venv/bin/python', import.meta.url));
const DAYS = 14;
const SPORTS = new Set<Sport>(['Run', 'Bike', 'Swim', 'Other']);
const runScript = (input: string) => new Promise<string>((ok, bad) => {
  const child = execFile(existsSync(VENV) ? VENV : 'python3', [SCRIPT, '--days', String(DAYS)], { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 },
    (e, stdout, stderr) => (e ? bad(Object.assign(e, { stderr })) : ok(stdout)));
  child.stdin?.on('error', () => {});
  child.stdin?.end(input);
});
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function createGarmin(o: { cache: Pick<ConnectorCache, 'putActivities'>; run?: (input: string) => Promise<string> }) {
  const run = o.run ?? runScript;
  const definition: ConnectorDef = {
    id: 'garmin', name: 'Garmin Connect', logo: 'Ga', what: 'Training load, HRV, sleep and body battery', pillars: ['Wellness'], tier: 'local', access: 'Read only', every: 'daily 05:15',
    async sync({ vault, secrets }) {
      const login = await secrets.get('garmin');
      if (!login) throw new NeedsSignIn({ need: 'Needs Garmin sign-in: add {"email","password"} to the Helios .env as GARMIN' });
      let out: string;
      // The script's first stderr line is its own message for Daniel; the rest (a traceback) is never shown.
      try { out = await run(login); }
      catch (e) { throw new NeedsSignIn({ need: `Garmin: ${String((e as { stderr?: string }).stderr ?? '').split('\n')[0].trim().slice(0, 200) || 'the export script failed'}` }); }
      let data: any; try { data = JSON.parse(out); } catch { throw new Error('Garmin export unreadable'); }
      const acts: Activity[] = (Array.isArray(data?.activities) ? data.activities : []).filter((a: any) => a && (typeof a.id === 'string' || typeof a.id === 'number') && typeof a.start === 'string' && !Number.isNaN(Date.parse(a.start)))
        .map((a: any) => ({ id: String(a.id), source: 'garmin' as const, sport: SPORTS.has(a.sport) ? a.sport : 'Other', start: a.start, distM: num(a.distM) ?? 0, durS: num(a.durS) ?? 0,
          metrics: Object.fromEntries(Object.entries(a.metrics ?? {}).filter(([, v]) => num(v) !== undefined)) as Record<string, number> }));
      o.cache.putActivities('garmin', acts);
      for (const d of Array.isArray(data?.days) ? data.days : []) {
        if (typeof d?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
        const garmin = Object.fromEntries(['hrv', 'sleepMin', 'bodyBattery', 'trainingLoad'].map(k => [k, num(d[k])]).filter(([, v]) => v !== undefined));
        if (!Object.keys(garmin).length) continue;
        await onDay(vault, d.date, async () => {
          const rel = `Pillars/Wellness/Daily/${d.date}.md`, prev = await vault.read(rel).catch(() => null);
          if (JSON.stringify(prev?.fm.garmin) === JSON.stringify(garmin)) return;
          await vault.write(rel, { id: `wellness-${d.date}`, type: 'wellness-day', date: d.date, ...prev?.fm, garmin, sensitivity: 'local', source: prev?.fm.source ?? { kind: 'service', ref: 'garmin' } } as never, prev?.body ?? '');
        });
      }
    },
  };
  return { definition };
}
