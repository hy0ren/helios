import { homedir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { identify, repository } from './build.mjs';
import { promote } from './ledger.mjs';

const [confirm, extra] = process.argv.slice(2);
if (confirm !== '--confirm' || extra) throw Error('Review releases/next.md and run npm run release:promote -- --confirm');
const build = await identify();
if (!build.revision || build.dirty!==false) throw Error('Promotion needs a clean, committed checkout. Review and commit your changes first.');
const text = await readFile(join(repository,'releases/next.md'),'utf8');
const notes={improvements:[],fixes:[],known:[]};
let section;
for(const line of text.split('\n')) {
  if(line.startsWith('## ')) section=({'## Improvements':'improvements','## Fixes':'fixes','## Known issues':'known'})[line];
  else if(line.startsWith('- ') && section) notes[section].push(line.slice(2).trim());
}
const check=await identify();
if(check.source!==build.source || check.revision!==build.revision || check.dirty!==false) throw Error('Source changed during promotion.');
const result=await promote({
  archive:join(homedir(),'Library/Application Support/Helios/releases'),
  catalog:join(repository,'releases')
},{...build,notes});
console.log('Helios '+result.version+' · Release #'+result.number+' · '+result.revision.slice(0,8));
console.log('Review releases/'+result.number+'.json and include it in your next manual commit.');
