import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export function sectionAsset(html, path) {
  if (!/^\/assets\/[a-z]+-[a-f0-9]{20}\.(?:webp|js)$/.test(path)) return null;
  return { path: join(dirname(html), path), contentType: path.endsWith('.js') ? 'text/javascript' : 'image/webp' };
}

export async function mockApp(html) {
  const page = await readFile(html);
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/helios.html') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
    const file = sectionAsset(html, path);
    if (file) {
      const data = await readFile(file.path).catch(() => null);
      if (data) return res.writeHead(200, { 'content-type': file.contentType }).end(data);
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}
