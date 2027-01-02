/* Sections and pillars added in the app, and the notes on pages without a view of their own: all live in the vault
   (System/Spaces.md and the Spaces folder), so here they are just the `spaces` and `notes` collections plus their dialogs. */
(function () {
  'use strict';
  const H = window.Helios, esc = H.h.esc, field = H.dialogField;
  H.data.collection('spaces', []);
  /* a reload lands on an added page before its section has loaded: go back to it once it has */
  const landed = H.live && /^#\/(?:(u-[^/?]+)|pillars)\/(u-[^?]+)/.exec(location.hash) || H.live && /^#\/(u-[^/?]+)\/([^?]+)/.exec(location.hash);
  let drawn = '[]', next = landed ? [landed[1] || 'pillars', decodeURIComponent(landed[2])] : null;
  function apply() {
    const all = H.data.list('spaces'), key = JSON.stringify(all.map(({ id, kind, label, icon, pages }) => ({ id, kind, label, icon, pages })));
    if (key !== drawn) {
      drawn = key;
      for (let i = H.sections.length - 1; i >= 0; i--) if (H.sections[i].user) H.sections.splice(i, 1);
      all.filter(s => s.kind === 'section').forEach(s => H.sections.push({ id: s.id, label: s.label, icon: s.icon, def: s.pages[0] ? s.pages[0].id : '', user: true,
        tree: [...s.pages.map(p => ({ id: p.id, label: p.label, icon: p.icon, isNew: true })), { add: 'page', label: 'New page' }] }));
      const pillars = H.sections.find(s => s.id === 'pillars'), kept = pillars.tree.filter(n => !n.user), at = kept.findIndex(n => n.add);
      kept.splice(at < 0 ? kept.length : at, 0, ...all.filter(s => s.kind === 'pillar').map(s => ({ id: s.id, label: s.label, icon: s.icon, isNew: true, user: true,
        kids: s.pages.map(p => ({ id: s.id + ':' + p.id, label: p.label, isNew: true, user: true })) })));
      pillars.tree = kept;
      H.buildSwitcher();
      if (H.current.section) H.current.section.startsWith('u-') && !H.sections.some(s => s.id === H.current.section) ? H.navigate('command', 'overview') : H.buildTree(false);
    }
    if (next && H.sections.some(s => s.id === next[0])) { const [section, page] = next; if (section !== 'pillars' || H.findPage(section, page)) { next = null; H.navigate(section, page); } }
  }
  H.on('data', ({ type }) => { if (H.live && type === 'spaces') apply(); });

  function navigateWhenReady(section, page) {
    next = [section, page];
    apply();
  }

  const call = (method, path, body, done) => H.call(method, path, body).then(done, e => H.toast(e.message));
  /* which added section or pillar a page belongs to, and which of its pages it is */
  function owner(ctx) {
    const all = H.data.list('spaces');
    if (ctx.section === 'pillars') { const [head, sub] = String(ctx.page).split(':'), space = all.find(s => s.id === head); return space && { space, page: space.pages.find(p => p.id === sub) }; }
    const space = all.find(s => s.id === ctx.section);
    return space && { space, page: space.pages.find(p => p.id === ctx.page) };
  }
  const named = (title, label, value, submit, send) => H.openDialog({ title, fields: field(label, 'name', '', '', value), submit,
    onSubmit(form) { const name = form.querySelector('[name=name]').value.trim(); if (!name) return 'Give it a name.'; send(name); return true; } });
  const confirm = (title, text, submit, run) => H.openDialog({ title, text, fields: '', submit, onSubmit() { run(); return true; } });
  const TRASHED = 'It moves to Trash in Command center, so you can still restore it.';

  const addPage = (space) => named('New page', 'Name', '', 'Add page', label => call('POST', `/api/spaces/${encodeURIComponent(space.id)}/pages`, { label }, p => {
    if (space.kind === 'pillar') navigateWhenReady('pillars', space.id + ':' + p.id);
    else navigateWhenReady(space.id, p.id);
    H.toast(`Added ${p.label}`);
  }));

  H.spaces = {
    async create(kind, label, icon, pages) {
      const s = await H.call('POST', '/api/spaces', { kind, label, icon, pages });
      if (kind === 'pillar') navigateWhenReady('pillars', s.id);
      else navigateWhenReady(s.id, s.pages[0].id);
      H.toast(`Added ${s.label}`);
      return true;
    },
    addPage() { const hit = owner(H.current); if (hit) addPage(hit.space); },
    /* the header buttons on an added page */
    actions(ctx) {
      const hit = owner(ctx); if (!hit) return '';
      const b = (label, act) => H.h.button(label, { variant: 'ghost', size: 'sm', attrs: `data-gv="${act}"` }), word = hit.space.kind === 'pillar' ? 'pillar' : 'section';
      return (hit.space.kind === 'pillar' ? b('New page', 'add-page') : '') + (hit.page ? b('Rename page', 'rename-page') + b('Delete page', 'del-page') : '') + b('Rename ' + word, 'rename-space') + b('Delete ' + word, 'del-space');
    },
    act(kind, ctx) {
      const hit = owner(ctx); if (!hit) return false;
      const { space, page } = hit, word = space.kind === 'pillar' ? 'pillar' : 'section';
      if (kind === 'add-page') addPage(space);
      else if (kind === 'rename-page') named('Rename page', 'Name', page.label, 'Rename', label => call('PATCH', `/api/spaces/${encodeURIComponent(space.id)}/pages/${encodeURIComponent(page.id)}`, { label }, () => H.toast('Renamed')));
      else if (kind === 'del-page') confirm(`Delete ${page.label}?`, 'Its notes go with it. ' + TRASHED, 'Delete page', () => call('DELETE', `/api/spaces/${encodeURIComponent(space.id)}/pages/${encodeURIComponent(page.id)}`, undefined, () => {
        const rest = space.pages.filter(p => p.id !== page.id)[0]; H.toast(`Deleted ${page.label}`);
        if (space.kind === 'pillar') H.navigate(ctx.section, space.id);
        else if (rest) H.navigate(ctx.section, rest.id);
        else H.navigate('command', 'overview');
      }));
      else if (kind === 'rename-space') named('Rename ' + word, 'Name', space.label, 'Rename', label => call('PATCH', `/api/spaces/${encodeURIComponent(space.id)}`, { label }, () => H.toast('Renamed')));
      else if (kind === 'del-space') confirm(`Delete ${space.label}?`, 'Every page and note in it goes with it. ' + TRASHED, 'Delete ' + word, () => {
        call('DELETE', `/api/spaces/${encodeURIComponent(space.id)}`, undefined, () => {
          if (space.kind === 'pillar' && H.current.section === ctx.section && H.current.page === ctx.page) H.navigate('pillars', 'overview');
          H.toast(`Deleted ${space.label}`);
        });
      });
      else return false;
      return true;
    },
    /* one dialog both makes and edits a note */
    note(folder, n) {
      let revision = n?.revision;
      H.openDialog({ title: n ? 'Edit note' : 'New note',
        fields: field('Title', 'title', 'Untitled note', '', n && n.title) +
          `<label class="field"><span>Note</span><textarea class="input" name="body" rows="12">${esc(n ? n.body || '' : '')}</textarea><span class="hint">Saved as a private markdown file in your vault.</span></label>` + (n && H.live ? H.h.button('History', { variant: 'ghost', size: 'sm', attrs: 'data-note-history' }) : ''),
        submit: 'Save note',
        /* the dialog stays open until the note is saved, so a failed save never costs the words */
        async onSubmit(form) {
          const title = form.querySelector('[name=title]'), body = form.querySelector('[name=body]'), foot = form.querySelector('.dlg-foot');
          try {
            await (n ? H.call('PATCH', '/api/notes/' + encodeURIComponent(n.id), { title: title.value, body: body.value, revision }) : H.call('POST', '/api/notes', { folder, title: title.value, body: body.value }));
          } catch (e) {
            if (e.now) { revision = e.now.revision; H.newer.show(foot, [{ field: title, label: 'Title', text: e.now.title }, { field: body, label: 'Note', text: e.now.body }]); return ''; }
            return e.status === 404 && n ? 'This note was deleted somewhere else. Your text is still here to copy, or restore the note from Trash and save again.' : e.message;
          }
          H.toast('Saved'); return true;
        } });
      const past = n && document.querySelector('dialog[open] [data-note-history]');
      if (past) past.onclick = () => {
        const d = past.closest('dialog'), title = d.querySelector('[name=title]'), body = d.querySelector('[name=body]');
        if (title.value !== n.title || body.value !== (n.body || '')) return H.toast('Save your changes first, then open History.');
        H.versions.open({ id: n.id, title: n.title, onRestored: () => d.close() });
      };
    },
    delNote(n) { confirm(`Delete ${n.title}?`, TRASHED, 'Delete note', () => call('DELETE', '/api/notes/' + encodeURIComponent(n.id), undefined, () => H.toast(`Deleted ${n.title}`))); }
  };
})();
