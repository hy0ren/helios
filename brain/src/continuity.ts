import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeAtomic } from './write-atomic.ts';

const uuidPattern = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const uuid = new RegExp('^'+uuidPattern+'$');
const chatId = new RegExp('^chat-'+uuidPattern+'$');

type Target =
  | {section:'chats';page:string;position:number;draft?:string}
  | {section:'projects';page:string;position:number}
  | {section:'command';page:'missions';position:number;mission?:string;missionTab?:string};
type Snapshot = {revision:string|null;target:Target|null;updatedAt:string|null;unavailable?:true};
const empty: Snapshot = {revision:null,target:null,updatedAt:null};

export class ContinuityError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const record = (value: unknown): value is Record<string,unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const keys = (value: Record<string,unknown>, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));

function target(value: unknown): Target|null {
  if (value === null) return null;
  if (!record(value)) throw new ContinuityError(400, 'Invalid handoff target.');
  const {section,page,position,draft,mission,missionTab} = value;
  const common = ['section','page','position'];
  if (typeof page === 'string' && typeof position === 'number' && Number.isFinite(position) && position >= 0 && position <= 1) {
    if (section === 'chats' && (page === 'start' || chatId.test(page)) && keys(value,[...common,'draft']) &&
        (draft === undefined || (typeof draft === 'string' && draft.length <= 12000))) {
      return {section,page,position,...(draft ? {draft} : {})};
    }
    if (section === 'projects' && /^[a-z0-9][a-z0-9-]{0,127}$/.test(page) && keys(value,common)) return {section,page,position};
    if (section === 'command' && page === 'missions' && keys(value,[...common,'mission','missionTab']) &&
        (mission === undefined || (typeof mission === 'string' && uuid.test(mission))) &&
        (missionTab === undefined || (mission && typeof missionTab === 'string' &&
          ['list','board','timeline','dependencies'].includes(missionTab)))) {
      return {section,page,position,...(mission ? {mission} : {}),...(missionTab ? {missionTab} : {})};
    }
  }
  throw new ContinuityError(400, 'Invalid handoff target.');
}

export function createContinuity(dataDir: string, permitted: (target: Target) => Promise<boolean>) {
  const file = join(dataDir,'continuity.json');
  let pending: Promise<unknown> = Promise.resolve();

  async function stored(): Promise<Snapshot> {
    const raw = await readFile(file,'utf8').catch(e => {
      if (e.code === 'ENOENT') return null;
      throw e;
    });
    if (raw === null) return empty;
    const value: unknown = JSON.parse(raw);
    if (!record(value) || typeof value.revision !== 'string' || !uuid.test(value.revision) || typeof value.updatedAt !== 'string') {
      throw new Error('Invalid stored handoff');
    }
    return {revision:value.revision,updatedAt:value.updatedAt,target:target(value.target)};
  }

  return {
    async read(): Promise<Snapshot> {
      const value = await stored();
      return value.target && !(await permitted(value.target)) ? {...value,target:null,unavailable:true} : value;
    },
    update(input: unknown): Promise<Snapshot> {
      const write = pending.then(async () => {
        if (!record(input) || !keys(input,['target','revision']) ||
            (input.revision !== null && !(typeof input.revision === 'string' && uuid.test(input.revision)))) {
          throw new ContinuityError(400, 'Invalid handoff revision.');
        }
        const next = target(input.target);
        const current = await stored();
        if (current.revision !== input.revision) throw new ContinuityError(409, 'The handoff changed on another device.');
        if (next && !(await permitted(next))) throw new ContinuityError(403, 'This location is unavailable for handoff.');
        const value = {revision:randomUUID(),updatedAt:new Date().toISOString(),target:next};
        await writeAtomic(file,JSON.stringify(value),0o600);
        return value;
      });
      pending = write.catch(() => {});
      return write;
    }
  };
}
