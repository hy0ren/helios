import { chmod, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.ts';
import { Vault } from './vault.ts';
import { EventLog, type HeliosEvent } from './log.ts';
import { Index } from './index-db.ts';
import { createPolicy } from './policy.ts';
import { startServer } from './server.ts';
import { watchVault } from './watch.ts';

const config = loadConfig(process.env);
const vault = new Vault(config.root);
await vault.ensureLayout();
const log = new EventLog(vault);
await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
await chmod(config.dataDir, 0o700); // mkdir's mode is ignored when the directory already exists
const index = new Index(`${config.dataDir}/index.db`);
// Watcher and log listener start before rebuild so nothing is missed, but their events are held until rebuild
// finishes (it wipes the table) and then replayed; replaying an event already in the rebuild is an idempotent upsert.
const rebuilt = index.rebuild(vault, log);
watchVault(vault, index, 300, undefined, rebuilt);
let held: HeliosEvent[] | null = [];
log.on((e) => { if (held) held.push(e); else index.apply(e); });
await rebuilt;
for (const e of held) index.apply(e);
held = null;
const policy = createPolicy(log);
await policy.replayUsed();
const version = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version ?? '0.0.0';
const appDir = fileURLToPath(new URL('../../app/dist', import.meta.url));
const { url } = await startServer({ config, vault, log, index, policy, appDir, version });
console.log(`helios brain listening on ${url}`);
