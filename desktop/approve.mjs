// Approvals from the desktop app. The renderer shows agent-written text, so it can't be trusted to approve:
// main fetches the request itself, shows it in a native dialog, and only after Daniel clicks there posts the decision
// with the x-helios-approver marker, which the helios:// proxy strips from every renderer request.
import { BrowserWindow, dialog, ipcMain } from 'electron';
import { request } from 'node:http';

function brain(socket, method, path, body, headers = {}, timeout = 10_000) {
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
  function confirmSubmission(scope,confirmDetails,testAnswer,group='pull') {
    ipcMain.handle('helios:submit-'+scope, async (event, id, input) => {
      if (!trusted(event)) throw Error('Forbidden');
      if (typeof id !== 'string' || !/^chat-[0-9a-f-]{36}$/.test(id) || !input || typeof input !== 'object' ||
          JSON.stringify(input).length > 24_000) throw Error('Invalid confirmation request');
      if (!ownSocket()) throw Error('Helios brain is not running');
      const path = '/api/harness/sessions/' + id + '/' + group + '/';
      const preview = await brain(socket, 'POST', path + 'preview-'+scope, input);
      if (preview.status !== 200) return { ok: false, error: preview.json.error ?? 'Could not prepare the request' };
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const {message,detail,label,submission=input}=confirmDetails(preview.json);
      const confirm = test ? { response: testAnswer() ?? 1 } : await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
        type: 'question', buttons: [label, 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
        message, detail,
      });
      if (confirm.response !== 0) return { ok: false, cancelled: true };
      if (!trusted(event) || !ownSocket()) throw Error('Helios brain is unavailable');
      const result = await brain(socket, 'POST', path + 'submit-'+scope, submission, { 'x-helios-approver': 'desktop' }, group==='git' ? 45_000 : 25_000);
      return result.status === 200 ? { ok: true, ...result.json } : { ok: false, error: result.json.error ?? 'Could not submit the request' };
    });
  }
  confirmSubmission('review',({url,revision,event:outcome,body,count}) => {
    const action = { COMMENT:'Comment', APPROVE:'Approve', REQUEST_CHANGES:'Request changes' }[outcome];
    return {label:'Submit review',message:'Submit this review to GitHub?',
      detail:[url,action+' · '+count+' inline notes · '+revision.slice(41,53),body].filter(Boolean).join('\n\n')};
  },()=>globalThis.__heliosReviewDialog);
  confirmSubmission('reviewers',({url,revision,reviewers,teams})=>({
    label:'Request review',message:'Request these reviews on GitHub?',
    detail:[url,'Commit '+revision.slice(41,53),...reviewers.map(name=>'@'+name),...teams.map(name=>'Team '+name)].join('\n'),
  }),()=>globalThis.__heliosReviewersDialog);
  confirmSubmission('reply',({url,path,author,body})=>({
    label:'Post reply',message:'Post this review reply on GitHub?',
    detail:[url,[author,path].filter(Boolean).join(' · '),body].join('\n\n'),
  }),()=>globalThis.__heliosReviewReplyDialog);
  confirmSubmission('remove-worktree',({path,branch,revision})=>({
    label:'Remove worktree',message:'Remove this Git worktree from disk?',
    detail:[path,branch ? 'The branch '+branch+' will be kept.' : 'The commit is kept by an existing branch or tag.'].join('\n\n'),
    submission:{checkout:path,revision},
  }),()=>globalThis.__heliosWorktreeDialog,'git');
  confirmSubmission('commit',({path,branch,message,author,files,revision})=>({
    label:'Create commit',message:'Create this local Git commit?',
    detail:[path,branch+' · '+author,files.length+' staged '+(files.length===1?'path':'paths'),message].join('\n\n'),
    submission:{message,revision},
  }),()=>globalThis.__heliosCommitDialog,'git');
  // Adding a phone hands out a sign-up link, so it needs the native dialog like an approval.
  ipcMain.handle('helios:pair', async event => {
    if (!trusted(event)) throw Error('Forbidden');
    if (!ownSocket()) throw Error('Helios brain is not running');
    const confirm = test ? { response: globalThis.__heliosPairDialog ?? 0 } : await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
      type: 'question', buttons: ['Add phone', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      message: 'Add a phone to Helios?', detail: 'Helios makes a one-time sign-up link, valid 10 minutes.',
    });
    if (confirm.response !== 0) return { ok: false, cancelled: true };
    const r = await brain(socket, 'POST', '/api/pair', {}, { 'x-helios-approver': 'desktop' });
    return r.status === 200 ? { ok: true, ...r.json } : { ok: false, error: r.json.error ?? `Helios answered ${r.status}` };
  });
  // A health import token lets a phone Shortcut send data, so like a phone it needs the native dialog. Shown once.
  ipcMain.handle('helios:ingest-token', async event => {
    if (!trusted(event)) throw Error('Forbidden');
    if (!ownSocket()) throw Error('Helios brain is not running');
    const confirm = test ? { response: globalThis.__heliosTokenDialog ?? 0 } : await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
      type: 'question', buttons: ['Make token', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      message: 'Make a health import token?', detail: 'It lets a Shortcut on your phone send health data to Helios, and nothing else. You see it once; revoke it any time in Settings.',
    });
    if (confirm.response !== 0) return { ok: false, cancelled: true };
    const r = await brain(socket, 'POST', '/api/ingest-tokens', { scope: 'health' }, { 'x-helios-approver': 'desktop' });
    return r.status === 201 ? { ok: true, ...r.json } : { ok: false, error: r.json.error ?? `Helios answered ${r.status}` };
  });
  ipcMain.handle('helios:approve', async (event, input) => {
    if (!trusted(event)) throw Error('Forbidden');
    const { id, decision, remember = false, note } = input ?? {};
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || !['approve', 'deny'].includes(decision) || typeof remember !== 'boolean'
      || (note !== undefined && (typeof note !== 'string' || note.length > 4000))) throw Error('Invalid decision');
    if (!ownSocket()) throw Error('Helios brain is not running');
    const list = await brain(socket, 'GET', '/api/approvals');
    const p = Array.isArray(list.json) ? list.json.find(x => x.id === id) : undefined;
    if (!p) return { ok: false, error: 'That request was already answered.' };
    if (decision === 'approve') {
      const win = BrowserWindow.fromWebContents(event.sender);
      const confirm = test ? { response: globalThis.__heliosApproveDialog ?? 0 } : await dialog.showMessageBox(win, {
        type: 'question', buttons: ['Approve', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
        message: `Approve ${p.by}: ${p.action}?`, detail: `${p.detail}\n\n${p.why}${remember ? '\n\nHelios will remember this for future requests.' : ''}`,
      });
      if (confirm.response !== 0) return { ok: false, cancelled: true };
    }
    const r = await brain(socket, 'POST', `/api/approvals/${id}`, { decision, remember, ...(note ? { note } : {}) }, { 'x-helios-approver': 'desktop' });
    return r.status === 200 ? { ok: true } : { ok: false, error: r.json.error ?? `Helios answered ${r.status}` };
  });
}
