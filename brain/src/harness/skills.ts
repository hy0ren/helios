import { readdir, readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import type { Vault } from '../vault.ts';
import type { Tool } from './tools/types.ts';

// The tool hub's skills (Helios/Tools/skills/<name>/SKILL.md). The model sees each one's name and description; a body
// enters the context only when loaded (the model calls load_skill, or Daniel types /skill <name>).
const ROOT = 'Tools/skills', NAME = /^[A-Za-z0-9][\w.-]{0,60}$/, LIMIT = 64 * 1024;

export function createSkills(o: { vault: Pick<Vault, 'resolve'> }) {
  const file = async (name: string) => readFile(await o.vault.resolve(`${ROOT}/${name}/SKILL.md`), 'utf8');
  const split = (text: string) => { const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text); let fm: any = {}; try { fm = m ? parse(m[1]) ?? {} : {}; } catch {} return { fm, body: m ? m[2] : text }; };
  return {
    async list(): Promise<{ name: string; description: string }[]> {
      const dirs = (await readdir(await o.vault.resolve(ROOT), { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory() && NAME.test(e.name)).map(e => e.name).sort();
      const out = [];
      for (const name of dirs) {
        const text = await file(name).catch(() => null); if (text === null) continue;
        const { fm, body } = split(text);
        out.push({ name, description: String(typeof fm.description === 'string' ? fm.description : body.trim().split('\n')[0] ?? '').slice(0, 300) });
      }
      return out;
    },
    async load(name: string): Promise<string> {
      if (typeof name !== 'string' || !NAME.test(name)) throw new Error('No such skill');
      const text = await file(name).catch(() => { throw new Error(`No skill called ${name}`); });
      return split(text).body.slice(0, LIMIT);
    },
  };
}
export type Skills = ReturnType<typeof createSkills>;

export const skillTool = (skills: Pick<Skills, 'load'>): Tool => {
  const preflight = async (input: any) => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => k !== 'name') || typeof input.name !== 'string') throw new Error('Invalid tool input');
  };
  return { name: 'load_skill', description: 'Load a skill by name: its instructions for a kind of task.', risk: 'read',
    schema: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string' } } }, preflight,
    async run(input) {
      try { await preflight(input); return { ok: true, output: await skills.load((input as { name: string }).name) }; }
      catch (e) { return { ok: false, output: (e as Error).message }; }
    } };
};
