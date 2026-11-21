const API = 'https://api.github.com';
const pageSize = 20;
const sha = /^[a-f0-9]{40}$/;
export const pullRevision = /^[a-f0-9]{40}\.[a-f0-9]{40}$/;
type Target = { repository: string; number: number };
export type PullPart = { section: 'files' | 'activity' | 'checks' | 'commits'; page: number; revision: string };
export function githubPullTarget(link: string): Target | null {
  const url = URL.parse(link);
  if (url?.origin !== 'https://github.com' || url.username || url.password) return null;
  const match = /^\/([a-z0-9][a-z0-9-]{0,38})\/([\w.-]{1,100})\/pull\/([1-9][0-9]{0,9})\/?$/i.exec(url.pathname);
  if (!match || match[2] === '.' || match[2] === '..') return null;
  return { repository: (match[1] + '/' + match[2]).toLowerCase(), number: Number(match[3]) };
}

async function boundedJson(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('GitHub returned an empty response');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 2_000_000) throw Error('GitHub response is too large to preview');
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Error('GitHub returned an unreadable response'); }
}

const text = (value: unknown, limit: number) => typeof value !== 'string' ? ''
  : value.length <= limit ? value : value.slice(0, limit) + '…';
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
const list = (value: unknown): any[] => {
  if (!Array.isArray(value)) throw Error('GitHub returned an unreadable list');
  return value.slice(0, pageSize);
};

export function createGithubPullReview({ fetch: get = fetch, token = async () => null }: {
  fetch?: typeof fetch; token?: () => Promise<string | null>;
} = {}) {
  return async (target: Target, part: PullPart | undefined, visible: (path: string) => Promise<boolean>) => {
    const auth = await token(), repo = '/repos/' + target.repository, pull = repo + '/pulls/' + target.number;
    const signal = AbortSignal.timeout(8000);
    const headers = { accept:'application/vnd.github+json', 'user-agent':'helios', ...(auth ? { authorization:'Bearer ' + auth } : {}) };
    async function call(path: string) {
      let response;
      try { response = await get(API + path, { headers, signal, redirect:'error' }); }
      catch { throw Error('Could not reach GitHub'); }
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        if (response.status === 404) throw Error('GitHub could not find this pull request or the configured token cannot read it');
        if ([401,403,429].includes(response.status)) throw Error('GitHub denied this request or its rate limit was reached');
        throw Error('GitHub answered ' + response.status);
      }
      return boundedJson(response);
    }
    async function overview() {
      const pr = await call(pull);
      if (pr?.number !== target.number || !sha.test(pr?.base?.sha) || !sha.test(pr?.head?.sha)
        || typeof pr.base.repo?.full_name !== 'string' || pr.base.repo.full_name.toLowerCase() !== target.repository) {
        throw Error('GitHub returned an unexpected pull request');
      }
      return {
        number:target.number, title:text(pr.title,500), body:text(pr.body,12_000), author:text(pr.user?.login,100),
        state:pr.merged ? 'Merged' : pr.state === 'closed' ? 'Closed' : pr.draft ? 'Draft' : 'Open',
        base:text(pr.base.ref,256), head:text(pr.head.ref,256), revision:pr.base.sha + '.' + pr.head.sha,
        changedFiles:count(pr.changed_files), additions:count(pr.additions), deletions:count(pr.deletions),
      };
    }
    const meta = await overview();
    if (!part) return meta;
    const { section, page, revision } = part;
    const checkRevision = (latest: typeof meta) => {
      if (latest.revision !== revision) throw Error('The pull request changed. Refresh the review.');
    };
    checkRevision(meta);
    const pagination = '?per_page=' + pageSize + '&page=' + page;
    if (section === 'files') {
      const files = list(await call(pull + '/files' + pagination));
      checkRevision(await overview());
      const entries = await Promise.all(files.map(async file => {
        if (typeof file?.filename !== 'string' || !await visible(file.filename) || (file.previous_filename !== undefined || file.status === 'renamed')
          && (typeof file.previous_filename !== 'string' || !await visible(file.previous_filename))) return null;
        const patch = typeof file.patch === 'string' && file.patch.length <= 48_000 ? file.patch : '';
        return { path:file.filename, previous:file.previous_filename, status:text(file.status,24), additions:count(file.additions), deletions:count(file.deletions), patch };
      }));
      return { files:entries.filter(Boolean), omitted:entries.some(e => !e), more:page * pageSize < Math.min(meta.changedFiles,3000) };
    }
    if (section === 'checks') {
      const commit = repo + '/commits/' + revision.slice(41);
      const [runs, statuses] = await Promise.allSettled([
        call(commit + '/check-runs' + pagination).then(result => ({
          entries:list(result?.check_runs).map(check => ({ name:text(check?.name,300), status:text(check?.conclusion || check?.status,80) })),
          more:page * pageSize < count(result?.total_count)
        })),
        call(commit + '/status' + pagination).then(result => ({
          entries:list(result?.statuses).map(check => ({ name:text(check?.context,300), status:text(check?.state,80) })),
          more:page * pageSize < count(result?.total_count)
        }))
      ]);
      if (runs.status === 'rejected' && statuses.status === 'rejected') throw runs.reason;
      const available = [runs, statuses].flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      return {
        checks:available.flatMap(result => result.entries), more:available.some(result => result.more),
        unavailable:[...(runs.status === 'rejected' ? ['Check runs'] : []), ...(statuses.status === 'rejected' ? ['Commit statuses'] : [])]
      };
    }
    if (section === 'commits') {
      const commits = list(await call(pull + '/commits' + pagination));
      checkRevision(await overview());
      return { commits:commits.flatMap(row => typeof row?.sha === 'string' && sha.test(row.sha)
        ? [{ id:row.sha, title:text(row.commit?.message,500).split('\n')[0], date:text(row.commit?.author?.date,40) }] : []),
        more:commits.length === pageSize };
    }
    const [comments, reviews, inline] = await Promise.all([
      call(repo + '/issues/' + target.number + '/comments' + pagination).then(list),
      call(pull + '/reviews' + pagination).then(list),
      call(pull + '/comments' + pagination).then(list)
    ]);
    const activity = (row: any) => ({
      author:text(row?.user?.login,100), body:text(row?.body,4000),
      date:text(row?.submitted_at ?? row?.created_at,40), state:text(row?.state,40),
    });
    const inlineComments = await Promise.all(inline.map(async row => typeof row?.path === 'string' && await visible(row.path)
      ? { ...activity(row), path:row.path, line:count(row.line ?? row.original_line) } : null));
    return { comments:comments.map(activity), reviews:reviews.map(activity), inlineComments:inlineComments.filter(Boolean),
      more:[comments,reviews,inline].some(rows => rows.length === pageSize) };
  };
}
