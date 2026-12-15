import { constants } from 'node:fs';
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { sep } from 'node:path';
import { listSkillFiles } from '../hub/skill-files.ts';
import { parse } from 'yaml';
import type { Vault } from '../vault.ts';
import type { Tool } from './tools/types.ts';
import { tokensOf } from './context-usage.ts';

// The tool hub's skills (Helios/Tools/skills/<name>/SKILL.md). The model sees each one's name and description; a body
// enters the context only when loaded (the model calls load_skill, or Daniel types /skill <name>). A skill is a folder: loading
// lists the files beside SKILL.md, and load_skill with `file` reads one text file inside that folder, never through a link.
const ROOT = 'Tools/skills', NAME = /^[A-Za-z0-9][\w.-]{0,60}$/, LIMIT = 64 * 1024;

export function createSkills(o: { vault: Pick<Vault, 'resolve'> }) {
  const file = async (name: string) => readFile(await o.vault.resolve(`${ROOT}/${name}/SKILL.md`), 'utf8');
  const split = (text: string) => { const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text); let fm: any = {}; try { fm = m ? parse(m[1]) ?? {} : {}; } catch {} return { fm, body: m ? m[2] : text }; };
  // Read again only when a skill's file changed: the Context panel asks often.
  const seen = new Map<string, { at: string; description: string; tokens: number }>();
  async function entries() {
    const dirs = (await readdir(await o.vault.resolve(ROOT), { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory() && NAME.test(e.name)).map(e => e.name).sort();
    const out: { name: string; description: string; tokens: number }[] = [];
    for (const name of dirs) {
      const s = await o.vault.resolve(`${ROOT}/${name}/SKILL.md`).then(p => stat(p)).catch(() => null); if (!s) continue;
      const at = `${s.ino}:${s.size}:${s.mtimeMs}`;
      let row = seen.get(name);
      if (row?.at !== at) {
        const text = await file(name).catch(() => null); if (text === null) continue;
        const { fm, body } = split(text);
        row = { at, description: String(typeof fm.description === 'string' ? fm.description : body.trim().split('\n')[0] ?? '').slice(0, 300), tokens: tokensOf(body.slice(0, LIMIT)) };
        seen.set(name, row);
      }
      out.push({ name, description: row.description, tokens: row.tokens });
    }
    return out;
  }
  return {
    list: async (): Promise<{ name: string; description: string }[]> => (await entries()).map(({ name, description }) => ({ name, description })),
    // What loading every skill's instructions would add.
    bodyTokens: async () => (await entries()).reduce((n, e) => n + e.tokens, 0),
    async load(name: string, rel?: string): Promise<string> {
      if (typeof name !== 'string' || !NAME.test(name)) throw new Error('No such skill');
      const text = await file(name).catch(() => { throw new Error(`No skill called ${name}`); });
      const dir = await o.vault.resolve(`${ROOT}/${name}`);
      if (rel === undefined) {
        const files = [...(await listSkillFiles(dir, { hash: false }).catch(() => null) ?? new Map()).keys()].filter(f => f !== 'SKILL.md');
        const list = files.length ? `\n\nFiles in this skill (read one with load_skill and file):\n${files.slice(0, 200).map(f => `- ${f}`).join('\n')}${files.length > 200 ? `\n… and ${files.length - 200} more` : ''}` : '';
        return split(text).body.slice(0, LIMIT) + list;
      }
      if (typeof rel !== 'string' || rel.startsWith('/') || rel.split('/').some(p => !p || p === '.' || p === '..') || rel.includes('\0')) throw new Error('No such file in this skill');
      const root = await realpath(dir), abs = await o.vault.resolve(`${ROOT}/${name}/${rel}`);
      const fh = await open(abs, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => { throw new Error(`No file ${rel} in ${name}`); });
      try {
        // The folder itself mustn't be reached through a link either: the file's real place must be inside it.
        if (!(await fh.stat()).isFile() || !(await realpath(abs)).startsWith(root + sep)) throw new Error(`No file ${rel} in ${name}`);
        const buf = Buffer.alloc(LIMIT), { bytesRead } = await fh.read(buf, 0, LIMIT, 0);
        if (buf.subarray(0, bytesRead).includes(0)) throw new Error(`${rel} isn't a text file`);
        return buf.subarray(0, bytesRead).toString('utf8');
      } finally { await fh.close(); }
    },
  };
}
export type Skills = ReturnType<typeof createSkills>;

export const skillTool = (skills: Pick<Skills, 'load'>): Tool => {
  const preflight = async (input: any) => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => k !== 'name' && k !== 'file') || typeof input.name !== 'string'
      || (input.file !== undefined && typeof input.file !== 'string')) throw new Error('Invalid tool input');
  };
  return { name: 'load_skill', description: 'Load a skill by name: its instructions for a kind of task. Pass file to read one of the files it lists.', risk: 'read',
    schema: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string' }, file: { type: 'string', description: 'A path the skill lists, like reference/guide.md' } } }, preflight,
    async run(input) {
      try { await preflight(input); const { name, file } = input as { name: string; file?: string }; return { ok: true, output: await skills.load(name, file) }; }
      catch (e) { return { ok: false, output: (e as Error).message }; }
    } };
};
