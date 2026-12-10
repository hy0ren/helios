// Approvals from the desktop app. The renderer shows agent-written text, so it can't be trusted to approve:
// main fetches the request itself, shows it in a native dialog, and only after Daniel clicks there posts the decision
// with the x-helios-approver marker, which the helios:// proxy strips from every renderer request.
import { BrowserWindow, dialog, ipcMain } from 'electron';
import { request } from 'node:http';

const checkoutCounts = ({path,paths,stagedPaths=[]}) => [path,paths.length+' affected paths · '+stagedPaths.length+' staged after restore'];
const checkoutGroups = repositories => repositories.map(repository => [...checkoutCounts(repository),
  'Snapshot '+repository.commit.slice(0,12)+' · Current commit '+repository.currentCommit.slice(0,12)].join('\n'));

export function brain(socket, method, path, body, headers = {}, timeout = 10_000) {
  return new Promise((ok, bad) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const r = request({ socketPath: socket, path, method, headers: { host: 'localhost', ...(data ? { 'content-type': 'application/json' } : {}), ...headers } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', c => { text += c; });
      res.on('end', () => { let json = {}; try { json = JSON.parse(text); } catch {} ok({ status: res.statusCode, json }); });
    });
    r.setTimeout(timeout, () => r.destroy(new Error('timeout')));
    r.on('error', bad); r.end(data);
  });
}

export function registerApprovals({ socket, ownSocket, trusted, test = false }) {
  let approving = false;
  async function withLock(fn) {
    if (approving) return { ok: false, error: 'Another confirmation is already open' };
    approving = true;
    try { return await fn(); }
    finally { approving = false; }
  }
  function confirmSubmission(scope,confirmDetails,testAnswer,group='pull') {
    ipcMain.handle('helios:submit-'+scope, async (event, id, input) => {
      if (!trusted(event)) throw Error('Forbidden');
      if (typeof id !== 'string' || !/^chat-[0-9a-f-]{36}$/.test(id) || !input || typeof input !== 'object' ||
          JSON.stringify(input).length > (group==='files' ? 2 * 1024 * 1024 : 24_000)) throw Error('Invalid confirmation request');
      if (!ownSocket()) throw Error('Helios brain is not running');
      return withLock(async () => {
        const path = '/api/harness/sessions/' + id + '/' + group + '/';
        const preview = await brain(socket, 'POST', path + 'preview-'+scope, input, {}, scope==='remove-worktree-group' ? 90_000 : ['push','restore','rewind','publish'].includes(scope) ? 45_000 : 10_000);
        if (preview.status !== 200) return { ok: false, error: preview.json.error ?? 'Could not prepare the request' };
        if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
        const {message,detail,label,submission}=confirmDetails(preview.json,input);
        const confirm = test ? { response: testAnswer() ?? 1 } : await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
          type: 'question', buttons: [label, 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
          message, detail,
        });
        if (confirm.response !== 0) return { ok: false, cancelled: true };
        if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
        const result = await brain(socket, 'POST', path + 'submit-'+scope, submission, { 'x-helios-approver': 'desktop' },
          ['push','publish'].includes(scope) ? 220_000 : scope==='remove-worktree-group' ? 120_000 : group==='git' ? 45_000 : 25_000);
        return result.status === 200 ? { ok: true, ...result.json } : { ok: false, error: result.json.error ?? 'Could not submit the request' };
      });
    });
  }
  confirmSubmission('review',({url,revision,event:outcome,body,count},input) => {
    const action = { COMMENT:'Comment', APPROVE:'Approve', REQUEST_CHANGES:'Request changes' }[outcome];
    return {label:'Submit review',message:'Submit this review to GitHub?',
      detail:[url,action+' · '+count+' inline notes · '+revision.slice(41,53),body].filter(Boolean).join('\n\n'),
      submission:{link:url,revision,event:outcome,body,notes:Array.isArray(input.notes) ? [...input.notes] : []}};
  },()=>globalThis.__heliosReviewDialog);
  confirmSubmission('reviewers',({url,revision,reviewers,teams})=>({
    label:'Request review',message:'Request these reviews on GitHub?',
    detail:[url,'Commit '+revision.slice(41,53),...reviewers.map(name=>'@'+name),...teams.map(name=>'Team '+name)].join('\n'),
    submission:{link:url,revision,reviewers:[...reviewers],teams:[...teams]},
  }),()=>globalThis.__heliosReviewersDialog);
  confirmSubmission('reply',({url,path,author,body},input)=>({
    label:'Post reply',message:'Post this review reply on GitHub?',
    detail:[url,[author,path].filter(Boolean).join(' · '),body].join('\n\n'),
    submission:{link:url.split('#')[0],revision:input.revision,comment:input.comment,body},
  }),()=>globalThis.__heliosReviewReplyDialog);
  confirmSubmission('hosted-comment',({provider,link,revision,body,reply,replyContext,inline,inlineContext})=>({
    label:reply?'Post reply':'Post comment',message:'Post this '+(reply?'reply':'comment')+' on '+(provider==='gitlab'?'GitLab':'Bitbucket')+'?',
    detail:[link,replyContext,inlineContext,body].filter(Boolean).join('\n\n'),
    submission:{provider,link,revision,body,...(reply?{reply}:{}),...(inline?{inline}:{})},
  }),()=>globalThis.__heliosHostedCommentDialog);
  confirmSubmission('hosted-resolution',({context,...submission})=>{
    const {provider,link,resolved}=submission;
    const verb=resolved?'Resolve':'Reopen';
    return {label:verb,message:verb+' this discussion on '+(provider==='gitlab'?'GitLab':'Bitbucket')+'?',
      detail:[link,context].filter(Boolean).join('\n\n'),submission};
  },()=>globalThis.__heliosHostedResolutionDialog);
  confirmSubmission('remove-worktree',({path,branch,revision})=>({
    label:'Remove worktree',message:'Remove this Git worktree from disk?',
    detail:[path,branch ? 'The branch '+branch+' will be kept.' : 'The commit is kept by an existing branch or tag.'].join('\n\n'),
    submission:{checkout:path,revision},
  }),()=>globalThis.__heliosWorktreeDialog,'git');
  confirmSubmission('remove-worktree-group',({path,repositories,revision})=>({
    label:'Clean up workspace',message:'Remove this workspace from disk?',
    detail:[path,...repositories.map(repository => repository.path+'\n'+(repository.missing ? 'Checkout already absent.' : repository.branch
      ? 'Branch '+repository.branch+' will be kept.' : 'The commit is kept by an existing branch or tag.')),
      'The conversation will be archived.'].join('\n\n'),
    submission:{revision},
  }),()=>globalThis.__heliosWorktreeGroupDialog,'git');
  confirmSubmission('commit',({path,branch,message,author,files,revision})=>({
    label:'Create commit',message:'Create this local Git commit?',
    detail:[path,branch+' · '+author,files.length+' staged '+(files.length===1?'path':'paths'),message].join('\n\n'),
    submission:{message,revision},
  }),()=>globalThis.__heliosCommitDialog,'git');
  confirmSubmission('save',({path,confirmation},input)=>({
    label:'Save file',message:'Save these changes to the project file?',
    detail:path,submission:{...input,confirmation},
  }),()=>globalThis.__heliosFileSaveDialog,'files');
  confirmSubmission('init',({path,branch,revision})=>({
    label:'Initialize Git',message:'Initialize a Git repository in this folder?',
    detail:[path,'Initial branch: '+branch,'Existing files will be left unstaged.'].join('\n\n'),
    submission:{revision},
  }),()=>globalThis.__heliosGitInitDialog,'git');
  confirmSubmission('push',({repository,branch,previous,head,revision})=>({
    label:'Push branch',message:'Push this branch to GitHub?',
    detail:[repository+':'+branch,previous ? previous+' → '+head : 'New branch at '+head].join('\n\n'),
    submission:{repository,revision},
  }),()=>globalThis.__heliosPushDialog,'git');
  confirmSubmission('publish',({repository,branch,head,private:isPrivate,revision})=>({
    label:'Publish repository',message:'Publish this repository to GitHub?',
    detail:[repository,isPrivate?'Private repository':'Public repository',
      'Branch '+branch+' at '+head,'Files and commit history reachable from this commit will be uploaded.'].join('\n\n'),
    submission:{name:repository.split('/')[1],private:isPrivate,revision},
  }),()=>globalThis.__heliosPublishDialog,'git');
  confirmSubmission('restore',({checkpoint,path,label,commit,currentCommit=commit,paths,stagedPaths=[],repositories,revision})=>({
    label:'Restore checkpoint',message:'Restore “'+label+'” '+(repositories?'across these repositories':'in this checkout')+'?',
    detail:[...(repositories ? checkoutGroups(repositories) : [...checkoutCounts({path,paths,stagedPaths}),
      'Snapshot '+commit.slice(0,12)+' · Current commit '+currentCommit.slice(0,12)]),
      'Helios will save a recovery checkpoint for the current edits before restoring.'].join('\n\n'),
    submission:{checkpoint,revision},
  }),()=>globalThis.__heliosRestoreDialog,'git');
  confirmSubmission('rewind',({turnId,sequence,path,paths,stagedPaths,repositories,revision})=>({
    label:'Restore files and rewind',message:'Restore worktree files and return to this prompt?',
    detail:[...(repositories ? checkoutGroups(repositories) : checkoutCounts({path,paths,stagedPaths})),
      'Helios saves the current edits in a recovery checkpoint. The earlier conversation remains available in Conversation versions.'].join('\n\n'),
    submission:{turnId,sequence,revision},
  }),()=>globalThis.__heliosRewindDialog,'git');
  confirmSubmission('switch-branch',({path,branch,current,from,paths,revision,creating},input)=>({
    label:creating?'Create and switch':'Switch branch',
    message:creating?'Create and switch to '+branch+'?':'Switch this checkout to '+branch+'?',
    detail:[path,(current||'Detached HEAD')+' → '+branch,
      creating?'Starts at commit '+from.slice(0,12):paths.length+' affected '+(paths.length===1?'path':'paths')].join('\n\n'),
    submission:{ref:input.ref,revision,...(creating?{create:true}:{})},
  }),()=>globalThis.__heliosBranchDialog,'git');
  confirmSubmission('creation',({repository,headRepository,branch,base,headCommit,baseCommit,title,body,draft,revision})=>({
    label:draft?'Create draft PR':'Create pull request',
    message:'Create this pull request on GitHub?',
    detail:[headRepository+':'+branch+' ('+headCommit.slice(0,12)+') → '+repository+':'+base+' ('+baseCommit.slice(0,12)+')',title,body].filter(Boolean).join('\n\n'),
    submission:{repository,headRepository,base,title,body,draft,revision},
  }),()=>globalThis.__heliosPullCreationDialog);
  confirmSubmission('merge',({url,title,base,head,revision,method,confirmation})=>({
    label:'Merge pull request',message:'Merge this pull request on GitHub?',
    detail:[url,title,head+' → '+base,({merge:'Merge commit',squash:'Squash and merge',rebase:'Rebase and merge'})[method],
      'Head '+revision.slice(41,53)+' · Base '+revision.slice(0,12)].join('\n\n'),
    submission:{link:url,revision,method,confirmation},
  }),()=>globalThis.__heliosPullMergeDialog);
  ipcMain.handle('helios:clone-project', async (event, input) => {
    if (!trusted(event)) throw Error('Forbidden');
    if (!input || typeof input !== 'object' || typeof input.repository !== 'string' || typeof input.parent !== 'string' ||
        JSON.stringify(input).length > 24_000) throw Error('Invalid confirmation request');
    if (!ownSocket()) throw Error('Helios brain is not running');
    return withLock(async () => {
      const preview = await brain(socket, 'POST', '/api/harness/projects/preview-clone', { repository: input.repository, parent: input.parent });
      if (preview.status !== 200) return { ok: false, error: preview.json.error ?? 'Could not prepare the request' };
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const { repository, parent, path, revision } = preview.json;
      const confirm = test ? { response: globalThis.__heliosCloneDialog ?? 1 } : await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
        type: 'question', buttons: ['Clone repository', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
        message: 'Clone this repository?', detail: [repository, path].join('\n\n'),
      });
      if (confirm.response !== 0) return { ok: false, cancelled: true };
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const {requestId}=input;
      const result = await brain(socket, 'POST', '/api/harness/projects/submit-clone', { repository, parent, revision, requestId },
        { 'x-helios-approver': 'desktop' }, 120_000);
      return result.status === 200 ? { ok: true, ...result.json } : { ok: false, error: result.json.error ?? 'Could not submit the request' };
    });
  });
  ipcMain.handle('helios:cancel-clone', async (event,requestId)=>{
    if(!trusted(event))throw Error('Forbidden');
    if(!ownSocket())throw Error('Helios brain is not running');
    const result=await brain(socket,'POST','/api/harness/projects/cancel-clone',{requestId});
    if(result.status!==200)throw Error(result.json.error||'Could not cancel the clone');
    return result.json;
  });
  // Adding a phone hands out a sign-up link, so it needs the native dialog like an approval.
  ipcMain.handle('helios:pair', async event => {
    if (!trusted(event)) throw Error('Forbidden');
    if (!ownSocket()) throw Error('Helios brain is not running');
    return withLock(async () => {
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const confirm = test ? { response: globalThis.__heliosPairDialog ?? 0 } : await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
        type: 'question', buttons: ['Add phone', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
        message: 'Add a phone to Helios?', detail: 'Helios makes a one-time sign-up link, valid 10 minutes.',
      });
      if (confirm.response !== 0) return { ok: false, cancelled: true };
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const r = await brain(socket, 'POST', '/api/pair', {}, { 'x-helios-approver': 'desktop' });
      return r.status === 200 ? { ok: true, ...r.json } : { ok: false, error: r.json.error ?? `Helios answered ${r.status}` };
    });
  });
  // A health import token lets a phone Shortcut send data, so like a phone it needs the native dialog. Shown once.
  ipcMain.handle('helios:ingest-token', async event => {
    if (!trusted(event)) throw Error('Forbidden');
    if (!ownSocket()) throw Error('Helios brain is not running');
    return withLock(async () => {
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const confirm = test ? { response: globalThis.__heliosTokenDialog ?? 0 } : await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
        type: 'question', buttons: ['Make token', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
        message: 'Make a health import token?', detail: 'It lets a Shortcut on your phone send health data to Helios, and nothing else. You see it once; revoke it any time in Settings.',
      });
      if (confirm.response !== 0) return { ok: false, cancelled: true };
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const r = await brain(socket, 'POST', '/api/ingest-tokens', { scope: 'health' }, { 'x-helios-approver': 'desktop' });
      return r.status === 201 ? { ok: true, ...r.json } : { ok: false, error: r.json.error ?? `Helios answered ${r.status}` };
    });
  });
  ipcMain.handle('helios:remove-passkey', async (event, id) => {
    if (!trusted(event)) throw Error('Forbidden');
    if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) throw Error('Invalid passkey');
    if (!ownSocket()) throw Error('Helios brain is not running');
    return withLock(async () => {
      const list = await brain(socket, 'GET', '/api/passkeys');
      const key = Array.isArray(list.json) ? list.json.find(k => k.id === id) : undefined;
      if (!key) return { ok: false, error: 'That passkey is already removed.' };
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const confirm = test ? { response: globalThis.__heliosPasskeyDialog ?? 0 } : await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
        type: 'warning', buttons: ['Remove passkey', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
        message: `Remove the passkey “${key.name}”?`, detail: 'It can no longer sign in to Helios, and anything signed in with it is signed out. The passkey stays in your password manager until you delete it there.',
      });
      if (confirm.response !== 0) return { ok: false, cancelled: true };
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const r = await brain(socket, 'DELETE', `/api/passkeys/${id}`, undefined, { 'x-helios-approver': 'desktop' });
      return r.status === 200 ? { ok: true, ...r.json } : { ok: false, error: r.json.error ?? `Helios answered ${r.status}` };
    });
  });
  ipcMain.handle('helios:approve', async (event, input) => {
    if (!trusted(event)) throw Error('Forbidden');
    const { id, decision, remember = false, note } = input ?? {};
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || !['approve', 'deny'].includes(decision) || typeof remember !== 'boolean'
      || (note !== undefined && (typeof note !== 'string' || note.length > 4000))) throw Error('Invalid decision');
    if (!ownSocket()) throw Error('Helios brain is not running');
    return withLock(async () => {
      const list = await brain(socket, 'GET', '/api/approvals');
      const p = Array.isArray(list.json) ? list.json.find(x => x.id === id) : undefined;
      if (!p) return { ok: false, error: 'That request was already answered.' };
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      if (decision === 'approve') {
        const win = BrowserWindow.fromWebContents(event.sender);
        const confirm = test ? { response: globalThis.__heliosApproveDialog ?? 0 } : await dialog.showMessageBox(win, {
          type: 'question', buttons: ['Approve', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
          message: `Approve ${p.by}: ${p.action}?`, detail: `${p.detail}\n\n${p.why}${remember ? '\n\nHelios will remember this for future requests.' : ''}`,
        });
        if (confirm.response !== 0) return { ok: false, cancelled: true };
        if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      }
      const r = await brain(socket, 'POST', `/api/approvals/${id}`, { decision, remember, ...(note ? { note } : {}) }, { 'x-helios-approver': 'desktop' });
      return r.status === 200 ? { ok: true } : { ok: false, error: r.json.error ?? `Helios answered ${r.status}` };
    });
  });
}
