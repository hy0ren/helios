import { basename } from 'node:path';
import { resolve, roots } from '../scope.ts';
import type { ToolContext } from './types.ts';

// Quotes keep words intact; operators stay separate even when attached to words.
function tokens(command: string) {
 const out: string[] = [];
 let word = '', quote = '';
 const flush = () => { if (word) out.push(word); word = ''; };
 for (let n = 0; n < command.length; n++) {
  const c = command[n];
  if (quote) { if (c === quote) quote = ''; else word += c; continue; }
  if (c === "'" || c === '"') { quote = c; continue; }
  if (c === '\\') { word += command[++n] ?? ''; continue; }
  if (/\s/.test(c)) { flush(); if (c === '\n') out.push(';'); continue; }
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
 flush(); return out;
}
const forbidden = new Set(['sudo', 'security', 'osascript', 'launchctl', 'tailscale', 'restic', 'sysadminctl', 'sendmail', 'purchase', 'money.move']);
function executable(words: string[]) {
 let start = 0;
 while (/^[A-Za-z_][A-Za-z_0-9]*=/.test(words[start] ?? '')) start++;
 if (words[start] === 'env') { start++; while (/^[A-Za-z_][A-Za-z_0-9]*=/.test(words[start] ?? '')) start++; }
 return { name: basename(words[start] ?? ''), args: words.slice(start + 1) };
}
export async function validateCommand(command: string, ctx: ToolContext) {
 await roots(ctx);
 const all = tokens(command);
 let words: string[] = [], download = false;
 const validate = async () => {
  if (!words.length) return;
  const { name, args } = executable(words);
  if (forbidden.has(name)) throw new Error('Forbidden command');
  const plain = args.filter(a => !a.startsWith('-'));
  if (['npm', 'pnpm', 'yarn', 'pip', 'pip3', 'brew'].includes(name)
   && plain.some(a => /^(?:i|ci|install|add|publish|upload)$/.test(a))) throw new Error('Forbidden command');
  if (name === 'git' && plain.includes('push') || name === 'gh' && plain.some(a => ['create', 'publish', 'upload'].includes(a))) throw new Error('Forbidden command');
  if (download && /^(?:sh|bash|zsh|dash)$/.test(name)) throw new Error('Forbidden command');
  download ||= name === 'curl' || name === 'wget';
  for (const arg of args) {
   if (arg.startsWith('-')) continue;
   if (['rm', 'mv', 'cp'].includes(name)) await resolve(arg, ctx, true);
   else if (arg.startsWith('/') || arg.startsWith('~') || arg.startsWith('../')) await resolve(arg, ctx);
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
   await resolve(target, ctx, token.startsWith('>')); continue;
  }
  if ([';', '|', '||', '&', '&&'].includes(token)) {
   await validate(); words = [];
   if (token !== '|') download = false;
  } else words.push(token);
 }
 await validate();
}
