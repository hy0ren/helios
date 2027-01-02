import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

// One JSON request over the brain's socket. Callers check that the socket is Daniel's first (ownSocket).
export function brain(socket, method, path, body, headers = {}, timeout = 10_000, maxLength = Infinity) {
  return new Promise((ok, bad) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const r = request({ socketPath: socket, path, method, headers: { host: 'localhost', ...(data ? { 'content-type': 'application/json' } : {}), ...headers } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('error', bad);
      res.on('data', c => { text += c; if (text.length > maxLength) r.destroy(new Error('Unexpected brain response')); });
      res.on('end', () => { let json = {}, valid = true; try { json = JSON.parse(text); } catch { valid = false; } ok({ status: res.statusCode, json, valid }); });
    });
    r.setTimeout(timeout, () => r.destroy(new Error('timeout')));
    r.on('error', bad); r.end(data);
  });
}

export async function restartBrain({ socket, ownSocket, timeout = 60000, update = false, onAccepted }) {
  const call = async (path, method = 'GET') => {
    if (!ownSocket()) throw Error('The brain is offline. Start it from the repository with npm start.');
    const { status, json, valid } = await brain(socket, method, path, undefined, method === 'POST' ? { 'x-helios-control': update ? 'update-restart' : 'restart' } : {}, 2500, 65536)
      .catch(error => { throw error.message === 'timeout' ? Error('The brain is not responding.') : error; });
    if (status === 404 || status === 503) throw Error('This brain needs a one-time manual restart to enable menu bar restarts.');
    if (status < 200 || status >= 300) throw Error('The brain could not accept the restart.');
    if (!valid) throw Error('Unexpected brain response');
    return json;
  };
  const before = await call('/api/health');
  if (typeof before.brainStartedAt !== 'string') throw Error('Could not identify the running brain.');
  await call('/api/restart', 'POST');
  onAccepted?.();
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await delay(500);
    try {
      const after = await call('/api/health');
      if (typeof after.brainStartedAt === 'string' && after.brainStartedAt !== before.brainStartedAt) return;
    } catch {}
  }
  throw Error('The brain has not come back online. Start it from the repository with npm start.');
}

export function createRestartActions({ app, dialog, restartBrain, reload }) {
  let busy = false;
  return [
    { id: 'restart-brain', label: 'Restart brain', async click(item) {
      if (busy) return;
      busy = true; item.enabled = false; item.label = 'Restarting brain…';
      try { await restartBrain(); await reload(); }
      catch (error) { dialog.showErrorBox('Could not restart the brain', error.message); }
      finally { busy = false; item.enabled = true; item.label = 'Restart brain'; }
    } },
    { id: 'restart-helios', label: 'Restart Helios', click() {
      if (busy) return;
      busy = true; app.relaunch(); app.quit();
    } },
  ];
}
