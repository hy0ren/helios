import { NeedsSignIn, timeoutSignal, type ConnectorDef } from './base.ts';
import { mirror } from './mirror.ts';

// Google Docs from Drive as plain text, read only, through the Google sign-in's optional Drive scope.
// Other file types (Sheets, PDFs, uploads) aren't copied yet.
const NEED = { need: 'Reconnect Google in Connectors to allow Drive' };
const FOLDER = 'Google Drive', REF = 'gdrive', DOC = 'application/vnd.google-apps.document';
const API = 'https://www.googleapis.com/drive/v3/files';
const MAX_DOCS = 5000, MAX_TEXT = 500_000;

export function createGdrive(o: { token: () => Promise<string>; fetch?: typeof fetch }) {
  const get = o.fetch ?? fetch;
  const definition: ConnectorDef = {
    id: 'gdrive', name: 'Google Drive', logo: 'drive', what: 'Your Google Docs as plain text, one vault note each',
    pillars: ['Projects', 'Professional'], tier: 'local', access: 'Read only', every: 'every 1h',
    async sync({ vault, signal }) {
      const headers = { authorization: `Bearer ${await o.token()}` };
      const call = async (url: string) => {
        const r = await get(url, { signal: timeoutSignal(signal, 60_000), redirect: 'error', headers });
        if (r.status === 401 || r.status === 403) { await r.body?.cancel(); throw new NeedsSignIn(NEED); }
        if (!r.ok) { await r.body?.cancel(); throw new Error(`Drive answered ${r.status}`); }
        return r;
      };
      const docs: { id: string; name: string; modifiedTime: string }[] = [];
      let page = '';
      do {
        const q = new URLSearchParams({ q: `mimeType='${DOC}' and trashed=false`, fields: 'nextPageToken,files(id,name,modifiedTime)', pageSize: '1000', ...(page ? { pageToken: page } : {}) });
        const json = await (await call(`${API}?${q}`)).json() as any;
        if (!Array.isArray(json?.files)) throw new Error('Drive list unreadable');
        for (const f of json.files) if (typeof f?.id === 'string' && /^[\w-]{1,200}$/.test(f.id) && typeof f.modifiedTime === 'string') docs.push({ id: f.id, name: String(f.name ?? ''), modifiedTime: f.modifiedTime });
        page = typeof json.nextPageToken === 'string' ? json.nextPageToken : '';
        if (docs.length > MAX_DOCS) throw new Error('Drive has more Docs than Helios copies');
      } while (page);
      // Only a Doc changed since the copy Helios holds is exported again.
      const held = new Map((await vault.list(FOLDER)).filter(n => (n.fm.source as any)?.kind === 'service' && String((n.fm.source as any).ref).startsWith(REF + ':'))
        .map(n => [String((n.fm.source as any).ref).slice(REF.length + 1), n]));
      const items = [];
      for (const d of docs) {
        const prior = held.get(d.id);
        const body = prior && prior.fm.modified === d.modifiedTime ? prior.body
          : (await (await call(`${API}/${d.id}/export?mimeType=text%2Fplain`)).text()).replace(/^﻿/, '').replace(/\r\n/g, '\n').trim().slice(0, MAX_TEXT) + '\n';
        items.push({ key: d.id, title: d.name.slice(0, 200), fm: { modified: d.modifiedTime, link: `https://docs.google.com/document/d/${d.id}` }, body });
      }
      await mirror(vault, { folder: FOLDER, ref: REF, type: 'drive-doc', sensitivity: 'local' }, items);
    },
  };
  return { definition };
}
