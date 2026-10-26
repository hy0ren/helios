/** Wire contracts for vault/service adapters. All times ISO 8601; money in major currency units. */
export type SourceKind = 'mock' | 'vault' | 'service' | 'user';
export interface RecordBase { id: string; createdAt: string; updatedAt: string; provenance: {kind: SourceKind; ref: string} }
export type RunState = 'run' | 'need' | 'sched' | 'off';
export interface Agent extends RecordBase { n: string; b: string; fl: number; role: string; s: RunState; tool: string; read: string; task: string; cadence: string; grp: 'always'|'sched'|'ask'; next: string; last: [string,string]; uses: string; pct?: number; paused?: boolean }
export interface Job extends RecordBase { t: string; agent: string; proj: string; tool: string; cat: string; st: 'run'|'need'|'sched'|'done'|'fail'; prog: string; appr: string; when: string; ctx: string; pct?: number; steps?: number; step?: number; acts?: string }
/** Existing log wire shape uses key as run ID and id as the agent foreign key. */
export interface AgentRun extends Omit<RecordBase,'id'> { key: string; id: string; d: number; t: string; tool: string; out: 'run'|'done'|'fail'|'need'|'cancel'|'pause'; x: string; steps: [string,string][]; touched: string[]; go: [string,string]; via?: string }
export interface Notification extends RecordBase { day: string; time: string; title: string; detail?: string; tone: 'need'|'done'|'warn'|'info'; source: 'agent'|'job'|'connector'|'system'; by: string; link?: [string,string]; read: boolean; approve?: 'apps'|'mcp' }
export interface Person extends RecordBase { name: string; ini: string; circle: string; groups: string[]; verb: string; line: string; last: string; lastWhat: string; cadence: number; bday?: string|null; turns?: number; bring: [string,boolean][]; updates: [string,string][]; log: [string,string,string][]; next?: [string,string,string]; fact?: [string,string,string] }
export interface Project extends RecordBase { name: string; icon: string; status: [string,string]; line: string; ctx: string; next?: string; building?: [string,string]|null; agents?: Partial<Agent>[]; steps: [string,boolean][]; notes: [string,string,string][]; files: [string,string,string,string][] }
export interface Chat extends RecordBase { title: string; sub: string; messages?: {role:'user'|'assistant';text:string;at?:string}[] }
export interface VaultNote extends RecordBase { title: string; body?: string; when?: string; folder: string }
export interface Transaction extends RecordBase { date: string; displayDate: string; merchant: string; category: string; amount: number; currency: string; flag?: 'dup'|'up' }
export interface CalendarEvent extends RecordBase { date: string; s: number|null; e: number|null; allDay: boolean; title: string; cal: 'personal'|'training'|'school'|'social'; loc: string; notes: string; repeat: 'none'|'daily'|'weekly' }
export interface Proposal extends RecordBase { agent: string; why: string; ev: CalendarEvent }
export interface Mail extends RecordBase { from: string; when: string; subj: string; sum: string; due: string; draft?: string; urgent?: boolean; hand?: boolean }
export interface Connector extends RecordBase { name: string; logo: string; what: string; pillars: string[]; access: string; tier: 'local'|'summary'|'cloud'; last: string; next: string; expiry: string; err: number[]; need?: string }
export interface Tool extends RecordBase { g: string; name: string; sub: string; kind: string; st: ('ok'|'diff'|'miss'|'wait')[]; upd: string; what: string; paths?: string[]; meta?: {tr:string;run:string;sec?:string|null} }
export interface Training extends RecordBase { k: string; unit: string; wk: number[]; now: number; plan: number; note: string; next: string; race: string }
export interface Holding extends RecordBase { t:string;n:string;sh:number;px:number;d:number;plaid:{sh:number;px:number;date:string}[]|null;why?:string }
export interface Card extends RecordBase { name:string;bank:string;mask:string;bal:number;min:number;due:string;days:number;auto:boolean;last:[number,string];apr:string;limit?:number|null;closed:string;dueS:string;aprNote:string;fee:string;feeNext:string;pts:string;ptsName:string;ptsVal:number;remind?:string;newCh?:number }
export interface Knowledge extends RecordBase {lib:string;t:string;s:string;m:string}
export interface Source<T> { list(type:string): Promise<T[]> }
export type Action = 'read'|'draft'|'local.write'|'send'|'calendar.write'|'install'|'purchase'|'money.move'|'delete'|'publish';
export type Permission = 'allow'|'ask'|'deny';
export interface SavedPermissions {version:1;limits:Record<string,Partial<Record<Action,Permission>>>}

export interface BrokerageAccount extends RecordBase {name:string;currency:'USD';cash:number}
/** Historical project chart/workflow extensions stay local across source replacements. */
export interface ProjectPresentation {phases?:[string,string,string,string][];monthly?:number[];start?:[number,number];read?:string[][];retro?:[string,string][];ledger?:[string,number][];carry?:[string,string,string];span?:string}
