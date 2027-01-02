/* Version history for what Daniel writes: page notes, meeting notes, memories and custom instructions.
   H.versions.open({ id, title, onRestored }) lists the kept versions, shows one, and puts it back once he confirms. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const NAMES = { topic: 'Topic', agenda: 'Agenda' };
  const when = at => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const button = (act, label, variant) => h.button(label, { variant, attrs: `data-version="${act}"` });
  function open({ id, title, onRestored }) {
    const d = document.createElement('dialog'), url = '/api/versions/' + id, back = document.activeElement;
    d.className = 'dlg version-history'; d.setAttribute('aria-labelledby', 'version-title');
    d.innerHTML = `<h2 id="version-title">History of ${esc(title)}</h2><p class="dlg-text" role="status">Loading…</p><div data-version-body></div>
      <div class="dlg-foot">${button('close', 'Close', 'ghost')}</div>`;
    const status = d.querySelector('[role=status]'), box = d.querySelector('[data-version-body]'), foot = d.querySelector('.dlg-foot');
    let days = 30, busy = false, turn = 0;
    const picked = () => box.querySelector('select')?.value;
    const fail = e => { status.textContent = e.message; };
    async function preview() {
      const at = picked(), mine = ++turn, out = box.querySelector('.version-text');
      foot.querySelector('[data-version=ask]').disabled = true;
      try {
        const v = await H.call('GET', `${url}/${at}`);
        if (mine !== turn || !d.isConnected) return;
        out.textContent = [...Object.entries(v.fields).filter(([, x]) => x).map(([k, x]) => `${NAMES[k] || k}: ${x}`), v.text].filter(Boolean).join('\n\n');
        foot.querySelector('[data-version=ask]').disabled = false;
      } catch (e) { if (mine === turn) { out.textContent = ''; fail(e); } }
    }
    function actions() { foot.innerHTML = button('close', 'Close', 'ghost') + button('erase', 'Delete history', 'ghost') + button('ask', 'Restore this version', 'primary'); }
    async function load() {
      const found = await H.call('GET', url); days = found.days;
      if (!d.isConnected) return;
      if (!found.versions.length) {
        status.textContent = `No earlier versions. Helios keeps the text you replace for ${days} days, only on your Mac.`;
        box.innerHTML = ''; foot.innerHTML = button('close', 'Close', 'ghost'); foot.querySelector('button').focus(); return;
      }
      status.textContent = `Kept for ${days} days, only on your Mac. Models, search and Helios backups never see these.`;
      box.innerHTML = `<label class="field"><span>Version replaced</span><select class="input">${found.versions.map(v => `<option value="${esc(v.at)}">${esc(when(v.at))}, ${v.length.toLocaleString()} characters</option>`).join('')}</select></label>
        <div class="version-text" tabindex="0" role="region" aria-label="Text of this version"></div>`;
      box.querySelector('select').onchange = () => { actions(); void preview(); };
      actions(); void preview(); box.querySelector('select').focus();
    }
    const confirm = (text, act, label, variant) => {
      status.textContent = text; box.querySelector('select').disabled = true;
      foot.innerHTML = button('back', 'Cancel', 'ghost') + button(act, label, variant); foot.querySelector('button').focus();
    };
    d.addEventListener('click', async e => {
      const act = e.target.closest('[data-version]')?.dataset.version;
      if (!act || busy) return;
      if (act === 'close') return d.close();
      if (act === 'ask') return confirm('Put this version back? The text it replaces stays in history.', 'restore', 'Restore', 'primary');
      if (act === 'erase') return confirm(`Delete every earlier version of ${title}? The current text stays. This can’t be undone.`, 'erase-now', 'Delete history', 'danger');
      busy = true; foot.querySelectorAll('button').forEach(b => { b.disabled = true; });
      try {
        if (act === 'restore') {
          await H.call('POST', `${url}/${picked()}/restore`);
          d.close(); H.toast('Earlier version restored'); await onRestored?.(); return;
        }
        if (act === 'erase-now') { await H.call('DELETE', url); H.toast('History deleted'); }
        await load();
      } catch (e) { fail(e); foot.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
      finally { busy = false; }
    });
    d.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
    d.addEventListener('close', () => { d.remove(); if (back?.isConnected) back.focus(); });
    document.body.appendChild(d); d.showModal(); foot.querySelector('button').focus();
    load().catch(fail);
  }
  H.versions = { open };
})();
