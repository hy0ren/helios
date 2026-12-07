import { lstat } from 'node:fs/promises';
import { basename, join, resolve as absolute } from 'node:path';
import { resolve, roots } from '../scope.ts';
import type { ToolContext } from './types.ts';

// Quotes keep words intact; operators stay separate even when attached to words.
function tokens(command: string) {
 const out: string[] = [];
 let word = '', quote = '', quoted = false, literal = true;
 const flush = () => {
  if (quoted && /^(?:[;|&<>]+|)$/.test(word)) literal = false;
  if (word) out.push(word);
  word = ''; quoted = false;
 };
 for (let n = 0; n < command.length; n++) {
  const c = command[n];
  if (quote) {
   if (quote === '"' && (c === '$' || c === '`' || c === '\\' && '$`"\\\n'.includes(command[n+1] ?? ''))) literal = false;
   if (c === quote) quote = ''; else word += c;
   continue;
  }
  if (c === "'" || c === '"') { quote = c; quoted = true; continue; }
  if (c === '\\') {
   if (command[n + 1] === '\n') literal = false;
   quoted = true; word += command[++n] ?? ''; continue;
  }
  if ("$`*?[]{}()#!~".includes(c)) literal = false;
  if (/\s/.test(c)) {
   if (c !== ' ' && c !== '\t' && c !== '\n') literal = false;
   flush(); if (c === '\n') out.push(';'); continue;
  }
  if (';|&<>'.includes(c)) {
   // A numeric prefix belongs to the redirection, not the preceding command.
   if ((c === '>' || c === '<') && /^\d+$/.test(word)) word = '';
   flush();
   let op = c;
   if (command[n + 1] === c || command[n + 1] === '&' && (c === '>' || c === '<')) op += command[++n];
   out.push(op); continue;
  }
  word += c;
 }
 if (quote) throw new Error('Invalid shell quoting');
 flush(); return {all:out,literal};
}
const forbidden = new Set(['sudo', 'security', 'osascript', 'launchctl', 'tailscale', 'restic', 'sysadminctl', 'sendmail', 'purchase', 'money.move']);
// Unknown shell syntax still goes through preflight, but its paths cannot be attributed reliably.
const fixedDirectory = new Set(['cat', 'cp', 'echo', 'false', 'head', 'ls', 'mkdir', 'mv', 'printf', 'rm', 'sort', 'tail', 'tee', 'touch', 'true', 'wc']);
function commitsHere(tokens: string[], cwd: string, scopes: string[]) {
 if (tokens.some(token=>/^[;|&<>]+$/.test(token) && token!=='&&')) return;
 let start = 0, repository: string | undefined;
 for (;;) {
  const end = tokens.indexOf('&&',start), words = tokens.slice(start,end<0 ? undefined : end);
  if (words[0]!=='git') return;
  let command = 1, directory = cwd;
  while (words[command]==='-c' || words[command]==='-C') {
   const value = words[command+1];
   if (!value) return;
   if (words[command]==='-C') {
    if (value.split('/').includes('..')) return;
    directory = absolute(directory,value);
    if (!scopes.includes(directory)) return;
   } else if (!/^user\.(?:name|email)=./.test(value)) return;
   command+=2;
  }
  if (repository && directory!==repository) return;
  repository = directory;
  if (end<0) {
   if (words[command]!=='commit') return;
   const separator = words.indexOf('--',command+1);
   const operation = words.slice(command+1,separator<0 ? undefined : separator).includes('--amend') ? 'amend' : 'commit';
   return {operation,repository} as const;
  }
  if (words[command]!=='add') return;
  start = end+1;
 }
}
function executable(words: string[]) {
 let start = 0;
 while (/^[A-Za-z_][A-Za-z_0-9]*=/.test(words[start] ?? '')) start++;
 if (words[start] === 'env') { start++; while (/^[A-Za-z_][A-Za-z_0-9]*=/.test(words[start] ?? '')) start++; }
 return { name: basename(words[start] ?? ''), args: words.slice(start + 1) };
}
export async function validateCommand(command: string, ctx: ToolContext, collectWrites = false) {
 const scopes = await roots(ctx);
 let {all,literal} = tokens(command);
 const commit = collectWrites && literal ? commitsHere(all,ctx.cwd,scopes) : undefined;
 const writes = new Set<string>();
 const record = (arg: string, path: string) => {
  if (collectWrites && literal && absolute(ctx.cwd, arg) === path && !/[\x00-\x1f\x7f]/.test(path) && !arg.split('/').includes('..')) writes.add(path);
 };
 let words: string[] = [], download = false, indirectWrite = false;
 const validate = async () => {
  if (!words.length) return;
  const { name, args } = executable(words);
  if (!fixedDirectory.has(name)) literal = false;
  indirectWrite ||= name==='tee' || name==='touch';
  if (forbidden.has(name)) throw new Error('Forbidden command');
  const plain = args.filter(a => !a.startsWith('-'));
  if (['npm', 'pnpm', 'yarn', 'pip', 'pip3', 'brew'].includes(name)
   && plain.some(a => /^(?:i|ci|install|add|publish|upload)$/.test(a))) throw new Error('Forbidden command');
  if (name === 'git' && plain.includes('push') || name === 'gh' && plain.some(a => ['create', 'publish', 'upload'].includes(a))) throw new Error('Forbidden command');
  if (download && /^(?:sh|bash|zsh|dash)$/.test(name)) throw new Error('Forbidden command');
  download ||= name === 'curl' || name === 'wget';
  for (const arg of args) {
   if (arg.startsWith('-')) continue;
   if (['rm', 'mv', 'cp'].includes(name)) {
    const path = await resolve(arg, ctx, true);
    if (name !== 'cp' || arg === plain.at(-1)) record(arg, path);
   }
   else if (arg.startsWith('/') || arg.startsWith('~') || arg.startsWith('../')) await resolve(arg, ctx);
  }
  const destination = plain.at(-1);
  if (collectWrites && literal && (name === 'cp' || name === 'mv') && destination && plain.length > 1) {
   const path = absolute(ctx.cwd,destination);
   if (writes.has(path) && await lstat(path).then(info=>info.isDirectory(),()=>false)) {
    for (const source of plain.slice(0,-1)) {
     const child = join(path,basename(source));
     if (child !== path) record(child,child);
    }
   }
  }
 };
 for (let n = 0; n < all.length; n++) {
  const token = all[n];
  if (/^(?:>|>>|<|<<|>&|<&)$/.test(token)) {
   const target = all[++n];
   if (!target) throw new Error('Invalid redirection');
   if (token.includes('&') && /^\d+$/.test(target)) continue;
   if (target === '/dev/null') continue; // discarding output is always fine
   if (token === '<<') throw new Error('Unsupported heredoc; use a script file');
   const path = await resolve(target, ctx, token.startsWith('>'));
   if (token.startsWith('>')) record(target, path);
   continue;
  }
  if ([';', '|', '||', '&', '&&'].includes(token)) {
   if (token === '&') literal = false;
   await validate(); words = [];
   if (token !== '|') download = false;
  } else words.push(token);
 }
 await validate();
 return {writes:literal ? writes : new Set<string>(),commit,observe:collectWrites && (!literal || indirectWrite) && !commit};
}
