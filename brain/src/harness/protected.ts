import { homedir } from 'node:os';
import { resolve } from 'node:path';

// One policy supplies direct checks, recursive traversal and final kernel denies.
const privateNames = ['.ssh', '.aws', '.azure', '.gnupg', '.codex', '.claude', '.netrc', '.npmrc', '.git-credentials', 'Keychains', 'credentials'];
const casePattern = (text: string) => [...text].map(c => /[a-z]/i.test(c)
 ? `[${c.toLowerCase()}${c.toUpperCase()}]`
 : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
export const credentialPattern = `/(${privateNames.map(casePattern).join('|')}|${casePattern('.env')}([.][^/]*)?)(/|$)`;
export const permissionPattern = `/${casePattern('.helios')}(/|$)`;
export interface ProtectionPolicy { readPatterns: string[]; writePatterns: string[] }
export function protectionPolicy(home = homedir()): ProtectionPolicy {
 return {
  readPatterns: [
   credentialPattern,
   `/${casePattern('Library/Application Support/Helios')}(/|$)`,
   // Messages and Contacts databases: only the brain's read-only connectors open them, never a session's tools.
   `/${casePattern('Library/Messages')}(/|$)`,
   `/${casePattern('Library/Application Support/AddressBook')}(/|$)`,
   `^${casePattern(resolve(home, 'Helios'))}(/|$)`,
  ],
  writePatterns: [permissionPattern],
 };
}
export const deniedByPolicy = (path: string, policy: ProtectionPolicy, write = false) =>
 [...policy.readPatterns, ...(write ? policy.writePatterns : [])].some(pattern => new RegExp(pattern).test(path));
export const permissionComponent = (path: string) => new RegExp(permissionPattern).test(path);
