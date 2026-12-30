import { lstat, realpath } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createUpdates } from '../../desktop/update.mjs';

const repo=resolve(import.meta.dirname,'../..');
/** @type {{build:Awaited<ReturnType<typeof import('./build.mjs').identify>>, appDir:string, codeDir:string}|null} */
export let installed=null;

// Keep the checkout's module URLs for the existing helper, seed and secret paths.
// Only the verified bundle supplies TypeScript, including imports made after startup.
export async function loadInstalled(applications=join(homedir(),'Applications')) {
  const updates=createUpdates(applications);
  const active=await lstat(join(updates.store,'active')).catch(e=>{if(e.code!=='ENOENT') throw e;});
  if(!active) return;
  if(!active.isFile() || active.uid!==process.getuid() || active.mode&0o077) throw Error('Invalid activation marker.');
  await updates.recover();
  const pkg=await updates.verified(updates.installed);
  if(await realpath(pkg.checkout)!==await realpath(repo)) return;
  const resources=join(updates.installed,'Contents/Resources/app');
  const root=pathToFileURL(join(repo,'brain/src')+'/').href;
  const signed=pathToFileURL(join(resources,'brain/src')+'/').href;
  const source=url=>url.startsWith(root) && url.endsWith('.ts');
  registerHooks({
    resolve(specifier,context,next) {
      if(context.parentURL?.startsWith(root) && specifier.startsWith('.')) {
        const url=new URL(specifier,context.parentURL).href;
        if(source(url)) return {url,shortCircuit:true};
      }
      return next(specifier,context);
    },
    load(url,context,next) {
      return next(source(url)?signed+url.slice(root.length):url,context);
    }
  });
  installed={build:pkg.build,appDir:join(resources,'ui'),codeDir:join(resources,'brain/src')};
}
