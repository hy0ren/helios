// Approvals from the desktop app. The renderer shows agent-written text, so it can't be trusted to approve:
// main fetches the request itself, shows it in a native dialog, checks Touch ID, and only then posts the decision
// with the x-helios-approver marker, which the helios:// proxy strips from every renderer request.
import { BrowserWindow, dialog, ipcMain, systemPreferences } from 'electron';
import { request } from 'node:http';

function brain(socket, method, path, body, headers = {}) {
  return new Promise((ok, bad) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const r = request({ socketPath: socket, path, method, headers: { host: 'localhost', ...(data ? { 'content-type': 'application/json' } : {}), ...headers } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', c => { text += c; });
      res.on('end', () => { let json = {}; try { json = JSON.parse(text); } catch {} ok({ status: res.statusCode, json }); });
    });
    r.setTimeout(10_000, () => r.destroy(new Error('timeout')));
    r.on('error', bad); r.end(data);
  });
}

export function registerApprovals({ socket, ownSocket, trusted, test = false }) {
  // Adding a phone hands out a sign-up link, so it needs Touch ID like an approval.
  ipcMain.handle('helios:pair', async event => {
    if (!trusted(event)) throw Error('Forbidden');
    if (!ownSocket()) throw Error('Helios brain is not running');
    try {
      if (test) { if (globalThis.__heliosTouchId === false) throw Error('cancelled'); }
      else await systemPreferences.promptTouchID('add a phone to Helios');
    } catch { return { ok: false, cancelled: true }; }
    const r = await brain(socket, 'POST', '/api/pair', {}, { 'x-helios-approver': 'touchid' });
    return r.status === 200 ? { ok: true, ...r.json } : { ok: false, error: r.json.error ?? `Helios answered ${r.status}` };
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
      try {
        if (test) { if (globalThis.__heliosTouchId === false) throw Error('cancelled'); }
        else await systemPreferences.promptTouchID(`approve ${p.by} ${p.action}`);
      } catch { return { ok: false, cancelled: true }; }
    }
    const r = await brain(socket, 'POST', `/api/approvals/${id}`, { decision, remember, ...(note ? { note } : {}) }, { 'x-helios-approver': 'touchid' });
    return r.status === 200 ? { ok: true } : { ok: false, error: r.json.error ?? `Helios answered ${r.status}` };
  });
}
