import { createHash } from 'node:crypto';

const tailnetHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}ts\.net$/;

function remoteBrainAddress(value, testOrigin) {
  if (typeof value !== 'string' || value.length > 512) return null;
  const url = URL.parse(value.trim());
  if (!url || url.username || url.password || url.pathname !== '/' || url.search ||
      url.hash && !/^#\/pair\/[A-Za-z0-9_-]{20,100}$/.test(url.hash)) return null;
  if (url.origin !== testOrigin && (url.protocol !== 'https:' || url.port || !tailnetHost.test(url.hostname))) return null;
  return {origin:url.origin, target:url.origin + '/' + (url.hash || '#/chats/start'), pairing:!!url.hash};
}

export function createRemoteBrains({ BrowserWindow, session, icon, external, testOrigin, preload, onWindow }) {
  const windows = new Map();
  return async function open(value, inBrowser = false) {
    const address = remoteBrainAddress(value, testOrigin);
    if (!address) return { ok:false, error:'Enter a tailnet HTTPS address or a Helios pairing link.' };
    const {origin,target,pairing} = address;
    if (inBrowser === true) {
      try { await external(target); return {ok:true,origin}; }
      catch { return {ok:false,error:'Could not open your browser.'}; }
    }
    const existing = windows.get(origin);
    if (existing) {
      const result = await existing.ready;
      if (result.ok && !existing.window.isDestroyed()) {
        if (pairing) {
          try {
            await existing.window.loadURL(target);
            existing.window.webContents.reload();
          } catch { return {ok:false,error:'Could not open the pairing link.'}; }
        }
        if (existing.window.isMinimized()) existing.window.restore();
        existing.window.show(); existing.window.focus();
      }
      return result;
    }
    const partition = 'persist:helios-remote-' + createHash('sha256').update(origin).digest('hex');
    const isolated = session.fromPartition(partition);
    const sameOrigin = url => URL.parse(url)?.origin === origin;
    isolated.webRequest.onBeforeRequest((request, done) => done({cancel:!sameOrigin(request.url)}));
    isolated.setPermissionRequestHandler((wc, permission, done, details) => {
      done(permission === 'clipboard-sanitized-write' && sameOrigin(details.requestingUrl));
    });
    isolated.setPermissionCheckHandler((_wc, permission, requestingOrigin) =>
      permission === 'clipboard-sanitized-write' && sameOrigin(requestingOrigin));
    const title = 'Helios — ' + new URL(origin).hostname;
    const window = new BrowserWindow({width:1260,height:850,show:false,title,icon,backgroundColor:'#0D1016',
      webPreferences:{partition,contextIsolation:true,nodeIntegration:false,sandbox:true,
        ...(preload ? {preload,additionalArguments:['--helios-remote-preview='+origin]} : {})}});
    onWindow?.(window,origin);
    window.webContents.on('before-input-event',(_event,input)=>{
      if (input.type!=='keyDown' && input.type!=='keyUp') return;
      const workspaceTab = input.type==='keyDown' && input.meta && input.shift && !input.alt && !input.control &&
        ['BracketLeft','BracketRight'].includes(input.code);
      window.webContents.setIgnoreMenuShortcuts(workspaceTab);
    });
    window.on('page-title-updated', event => event.preventDefault());
    const guard = event => { if (!sameOrigin(event.url)) event.preventDefault(); };
    for (const name of ['will-navigate','will-frame-navigate','will-redirect']) window.webContents.on(name,guard);
    window.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    const entry = {window};
    windows.set(origin,entry);
    window.once('closed', () => { if (windows.get(origin)===entry) windows.delete(origin); });
    entry.ready = (async () => {
      const timeout = setTimeout(() => { if (!window.isDestroyed()) window.destroy(); }, 15000);
      try {
        await window.loadURL(target);
        if (!window.isDestroyed()) window.show();
        return {ok:true,origin};
      } catch {
        if (!window.isDestroyed()) window.destroy();
        return {ok:false,error:'Could not open the remote Brain. Check your tailnet connection or open it in your browser.'};
      } finally { clearTimeout(timeout); }
    })();
    return entry.ready;
  };
}
