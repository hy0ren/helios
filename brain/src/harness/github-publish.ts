import { boundedReviewBody } from './pull-review.ts';

const api = 'https://api.github.com';
const uncertain = 'GitHub may have created this repository. Check GitHub before trying again.';

export const githubPublishName = (name:unknown):name is string => typeof name === 'string' &&
  /^[a-z0-9_.-]{1,100}$/.test(name) && name !== '.' && name !== '..' && !name.endsWith('.git');

const readJson = async (response:Response) => JSON.parse((await boundedReviewBody(response,'GitHub',65_536)).toString('utf8'));

export function createGithubPublish({token, fetch:request = fetch}:{token:()=>Promise<string|null>; fetch?:typeof fetch}) {
  return async () => {
    const key = await token();
    if (!key) throw Error('Set GITHUB_PUSH in the Helios .env to publish a repository');
    const headers = {authorization:'Bearer '+key, accept:'application/vnd.github+json',
      'x-github-api-version':'2022-11-28', 'user-agent':'Helios'};
    let response:Response, user:any;
    try {
      response = await request(api+'/user', {headers, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(12_000)});
      if (!response.ok) { void response.body?.cancel().catch(() => {}); throw Error(); }
      user = await readJson(response);
    } catch { throw Error('Could not verify the GitHub account. Check the GITHUB_PUSH token and connection.'); }
    const owner = typeof user?.login === 'string' ? user.login.toLowerCase() : '';
    if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(owner) || owner.includes('--')) {
      throw Error('GitHub returned an invalid account name');
    }
    return {owner, async create(name:string, isPrivate:boolean) {
      if (!githubPublishName(name) || typeof isPrivate !== 'boolean') throw Error('Choose a valid GitHub repository name and visibility');
      let result:Response;
      try {
        result = await request(api+'/user/repos', {method:'POST', headers:{...headers, 'content-type':'application/json'},
          body:JSON.stringify({name, private:isPrivate, auto_init:false}), redirect:'error', cache:'no-store',
          signal:AbortSignal.timeout(12_000)});
      } catch { throw Error(uncertain); }
      if (result.status !== 201) {
        void result.body?.cancel().catch(() => {});
        if (result.status === 422) throw Error('GitHub could not create this repository. The name may already exist.');
        if (result.status >= 500) throw Error(uncertain);
        throw Error('GitHub did not allow repository creation. Check the GITHUB_PUSH token permissions.');
      }
      try {
        const repo = await readJson(result);
        if (typeof repo?.full_name !== 'string' || repo.full_name.toLowerCase() !== owner+'/'+name || repo?.private !== isPrivate) throw Error();
      } catch { throw Error(uncertain); }
    }};
  };
}
