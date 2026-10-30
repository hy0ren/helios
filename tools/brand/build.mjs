#!/usr/bin/env node
// Build native icon formats from the approved vector without external dependencies.
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const run=promisify(execFile), brand=fileURLToPath(new URL('../../app/brand/',import.meta.url));
if(process.platform!=='darwin')throw Error('Native icon export requires macOS sips and iconutil. The SVG works on every platform.');
const mark=await readFile(join(brand,'helios-mark.svg'),'utf8');
const paths=mark.replace(/<\/?svg[^>]*>/g,'').replace(/var\(--[^,]+,\s*(#[a-fA-F0-9]{6})\)/g,'$1');
const icon=`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 256 256">\n<rect x="8" y="8" width="240" height="240" rx="54" fill="#0A0E13" stroke="#27313B" stroke-width="1"/>\n<g transform="translate(24 24) scale(.8125)">${paths}</g>\n</svg>\n`;
await writeFile(join(brand,'helios-app-icon.svg'),icon);
const template=`<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 256 256">${paths.replace(/fill="#[a-fA-F0-9]{6}"/g,'fill="#000000"')}</svg>\n`;
await writeFile(join(brand,'helios-tray.svg'),template);
await run('/usr/bin/sips',['-s','format','png',join(brand,'helios-tray.svg'),'--out',join(brand,'helios-tray.png')]);
await run('/usr/bin/sips',['-s','format','png','-z','36','36',join(brand,'helios-tray.svg'),'--out',join(brand,'helios-tray@2x.png')]);
await run('/usr/bin/sips',['-s','format','png',join(brand,'helios-app-icon.svg'),'--out',join(brand,'helios-app-icon.png')]);
const work=await mkdtemp(join(tmpdir(),'helios-icon-'));
try{
 const set=join(work,'Helios.iconset');await mkdir(set);
 for(const size of [16,32,128,256,512])for(const scale of [1,2]){
  const pixels=size*scale,name=`icon_${size}x${size}${scale===2?'@2x':''}.png`;
  await run('/usr/bin/sips',['-z',String(pixels),String(pixels),join(brand,'helios-app-icon.png'),'--out',join(set,name)]);
 }
 await run('/usr/bin/iconutil',['-c','icns',set,'-o',join(brand,'helios.icns')]);
}finally{await rm(work,{recursive:true,force:true});}
console.log('Built app SVG/PNG/icns and menu-bar SVG/PNG from helios-mark.svg');
