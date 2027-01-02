// Plain browser scripts share globals. Use the project's pinned compiler as a scoped linter.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const files = ['app/shell','app/sections'].flatMap(dir => readdirSync(dir)
  .filter(name => name.endsWith('.js') && name !== '07-webauthn.js')
  .map(name => dir + '/' + name));
const result = spawnSync('node_modules/.bin/tsc', ['--ignoreConfig','--pretty','false','--allowJs','--checkJs',
  '--noEmit','--target','esnext','--module','esnext','--skipLibCheck','--noUnusedLocals','--allowUnreachableCode','false',
  '--strict','false', ...files], {encoding:'utf8',maxBuffer:16*1024*1024});
if (result.error) throw result.error;
const lines = result.stdout.split(/\r?\n/);
const diagnostics = lines.filter(line => /error TS(?:1\d{3}|2304|2552|2588|6133|6192|6196|6198|7027):/.test(line) || /^error TS/.test(line));
if (result.signal || result.stderr || (result.status && !lines.some(line => line.includes('error TS')))) {
  throw Error(result.stderr || result.signal || 'The TypeScript compiler did not finish.');
}
if (diagnostics.length) {
  console.error(diagnostics.join('\n'));
  process.exitCode = 1;
} else console.log('Lint passed for ' + files.length + ' browser scripts');
