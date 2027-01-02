// Build a portable gallery of audited screenshots. No network or running brain needed.
import { copyFile, mkdir, readdir, writeFile, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const [, , before, after, output, examples] = process.argv;
if (!output) throw Error('Usage: node tools/gallery/build.mjs BEFORE AFTER NEW_OUTPUT_DIRECTORY [EXAMPLES]');
const captures = new Map();
for (const [mode,dir] of [['before',before],['after',after]]) {
  if (JSON.parse(await readFile(join(dir,'issues.json'),'utf8')).length && mode==='after') throw Error('Review outstanding visual issues before exporting.');
  for (const name of (await readdir(dir)).sort()) {
    const match = /^(\d+)-([\w-]+)\.png$/.exec(name);
    if (!match) continue;
    const [,width,route] = match;
    if (!captures.has(route)) captures.set(route,{});
    const sizes=captures.get(route);
    (sizes[width] ||= {})[mode] = mode+'/'+name;
  }
}
// Populated interaction states captured by the mission, intelligence, history and handoff suites.
if (examples) {
  for (const name of (await readdir(examples)).sort()) {
    if (!/^[\w-]+\.png$/.test(name)) continue;
    const bytes=await readFile(join(examples,name));
    if (bytes.toString('ascii',1,4)!=='PNG' || bytes.toString('ascii',12,16)!=='IHDR') throw Error('Bad example '+name);
    const width=bytes.readUInt32BE(16);
    const key='example-'+name.slice(0,-4).replace(/-(320|390|1440)(?=-|$)/,'').replace(/-flight$/,'');
    if (!captures.has(key)) captures.set(key,{});
    const sizes=captures.get(key);
    if (sizes[width]) throw Error('Duplicate example '+name);
    sizes[width]={after:'examples/'+name};
  }
}
const entries = Object.fromEntries([...captures].filter(([,sizes])=>Object.values(sizes).some(r=>r.after)));
if (!entries['command-overview']) throw Error('Missing overview');
const path = resolve(output);
await mkdir(path);
for (const side of ['before','after']) await mkdir(join(path,side));
if (examples) await mkdir(join(path,'examples'));
for (const sizes of Object.values(entries)) for (const pair of Object.values(sizes)) {
  for (const [side,file] of Object.entries(pair)) {
    const [folder,name]=file.split('/');
    const source=folder==='examples'?examples:side==='before'?before:after;
    await copyFile(join(source,name),join(path,file));
  }
}
const template = await readFile(new URL('review.html',import.meta.url),'utf8');
await writeFile(join(path,'index.html'),template.replace('/* CAPTURES */',JSON.stringify(entries)));
console.log(Object.keys(entries).length+' pages in '+path);
