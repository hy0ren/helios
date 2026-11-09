import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

export async function restartBrain({ socket, ownSocket, timeout = 60000 }) {
  const call = (path, method = 'GET') => new Promise((resolve, reject) => {
    if (!ownSocket()) return reject(Error('The brain is offline. Start it from the repository with npm start.'));
    const req = request({ socketPath: socket, path, method, headers: { host: 'localhost', ...(method === 'POST' ? { 'x-helios-control': 'restart' } : {}) } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; if (body.length > 65536) req.destroy(Error('Unexpected brain response')); });
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode === 404 || res.statusCode === 503) return reject(Error('This brain needs a one-time manual restart to enable menu bar restarts.'));
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(Error('The brain could not accept the restart.'));
        try { resolve(JSON.parse(body)); } catch { reject(Error('Unexpected brain response')); }
      });
    });
    req.setTimeout(2500, () => req.destroy(Error('The brain is not responding.')));
    req.on('error', reject); req.end();
  });
  const before = await call('/api/health');
  if (typeof before.brainStartedAt !== 'string') throw Error('Could not identify the running brain.');
  await call('/api/restart', 'POST');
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
