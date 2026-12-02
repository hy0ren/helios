import { readFile } from 'node:fs/promises';

const ROOT = 'helios://app/__startup/';
export const STARTUP_URL = ROOT + 'index.html';
const assets = new Map([
  ['index.html',['./startup/index.html','text/html']],
  ['style.css',['./startup/style.css','text/css']],
  ['ui.js',['./startup/ui.js','text/javascript']],
  ['remote-brains.js',['../app/shell/43-remote-brains.js','text/javascript']]
]);
export const isStartupAsset = url => typeof url === 'string' && url.startsWith(ROOT) && assets.has(url.slice(ROOT.length));

export async function startupAsset(req) {
  if (!req.url.startsWith(ROOT)) return null;
  if (!isStartupAsset(req.url) || !['GET','HEAD'].includes(req.method)) return new Response('Not found',{status:404});
  const [file,type] = assets.get(req.url.slice(ROOT.length));
  const csp = `default-src 'none'; script-src ${ROOT}ui.js ${ROOT}remote-brains.js; style-src ${ROOT}style.css; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return new Response(req.method==='HEAD' ? null : await readFile(new URL(file,import.meta.url)),{
    headers:{'content-type':type+'; charset=utf-8','content-security-policy':csp,'cache-control':'no-store'}});
}
