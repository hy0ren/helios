import { NeedsSignIn, timeoutSignal, type ConnectorDef } from './base.ts';

const API = 'https://api.github.com';
const REPOS = 30; // the most recently pushed; one PR request each

// Read only: a fine-grained token with read access to repositories, in .env as GITHUB.
export function createGithub(o: { fetch?: typeof fetch } = {}) {
  const get = o.fetch ?? fetch;
  const definition: ConnectorDef = {
    id: 'github', name: 'GitHub', logo: 'GH', what: 'Repositories, last push and open pull requests', pillars: ['Professional'], tier: 'cloud', access: 'Read only', every: 'daily 06:00',
    async sync({ vault, secrets, signal }) {
      const token = await secrets.get('github');
      if (!token) throw new NeedsSignIn({ need: 'Needs a GitHub token: add a read-only fine-grained token to the Helios .env as GITHUB' });
      const call = async (path: string) => {
        const r = await get(`${API}${path}`, { signal: timeoutSignal(signal, 30_000), redirect: 'error', headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'helios' } });
        if (r.status === 401 || r.status === 403) throw new NeedsSignIn();
        if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
        return r.json() as Promise<any[]>;
      };
      const repos = (await call('/user/repos?per_page=100&sort=pushed&affiliation=owner')).slice(0, REPOS);
      let first: { error: unknown } | null = null;
      for (const repo of repos) {
        if (typeof repo?.full_name !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo.full_name) || !/^[\w.-]+$/.test(repo.name)) continue;
        try {
          const prs = await call(`/repos/${repo.full_name}/pulls?state=open&per_page=100`);
          const rel = `Pillars/Professional/Projects/${repo.name}.md`;
          const prev = await vault.read(rel).catch(() => null);
          await vault.write(rel, { ...prev?.fm, id: `repo-${repo.full_name}`, type: 'repo', sensitivity: 'cloud', source: { kind: 'service', ref: `github:${repo.full_name}` },
            url: String(repo.html_url ?? ''), lastPush: String(repo.pushed_at ?? ''), openPRs: Array.isArray(prs) ? prs.length : 0, description: String(repo.description ?? ''), private: repo.private === true } as never,
            prev?.body ?? '');
        } catch (error) {
          if (error instanceof NeedsSignIn) throw error;
          first ??= { error };
        }
      }
      if (first) throw first.error;
    },
  };
  return { definition };
}
