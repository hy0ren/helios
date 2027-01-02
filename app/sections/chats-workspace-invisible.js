/* Invisible chats: the conversation lives only in this window. The brain writes nothing, and closing the window ends it. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.workspace) return;
  const ic = H.icon;
  let count = 0;
  H.workspace.register('invisible', (leaf, win) => {
    const n = ++count, st = {}, turns = [];   /* turns: { user, reply }, sent back to the brain with each message */
    let model = H.prefs.model(), version = '', effort = H.prefs.effort(), local = false, note = null, disposed = false;
    const node = document.createElement('div');
    node.className = 'ws-pane ws-invisible';
    node.innerHTML = `<div class="ws-log cx-log" role="log"><div class="ws-rec"><div class="ws-invisible-intro">${ic('eye-off')}<h2>Invisible chat</h2>` +
      `<p>Not saved to your vault, history, search or memory. It’s gone when you close this window or reload Helios.</p>` +
      `<p>Whichever model answers still receives what you send. Claude, Codex, Gemini and the free providers keep their own records under their own terms.</p></div></div><div class="cx-new"></div></div>` +
      `<div class="ws-dock"><div class="composer chat-compose"><div class="ws-ctx"></div><div class="comp-input">` +
      `<label class="sr-only" for="ws-inv-${n}">Invisible message</label><textarea id="ws-inv-${n}" rows="1" placeholder="Ask without saving…" autocomplete="off"></textarea>` +
      `<div class="ws-compose-tools comp-foot"><button class="comp-chip" type="button" data-cx="local" aria-pressed="false">Force local</button></div>` +
      `<div class="ws-compose-actions">${H.effortChip('data-cx="model"', model, effort)}` +
      `<button class="round-btn send" type="button" aria-label="Send" data-cx="send">${ic('arrow-up')}</button></div></div></div></div>`;
    const log = node.querySelector('.ws-log'), live = node.querySelector('.cx-new'), ta = node.querySelector('textarea');
    const composer = node.querySelector('.composer'), chip = node.querySelector('[data-cx="model"]'), localChip = node.querySelector('[data-cx="local"]');
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
    const paintChips = () => { H.paintModelChip(chip, model, effort, version); localChip.setAttribute('aria-pressed', String(local)); };
    const scroll = () => { if (disposed) return; H.chat.controls(composer, st); win.refresh(); log.scrollTop = log.scrollHeight; };
    async function send(again) {   /* again: Ask locally repeats a message as a turn of its own */
      const text = again ? again.text : ta.value.trim();
      if (!text) { ta.focus(); return; }
      if (st.busy || !again && H.hold(ta, () => send())) return;
      if (!again) { ta.value = ''; grow(); }
      const history = turns.filter(t => t.reply).flatMap(t => [{ role: 'user', text: t.user }, { role: 'assistant', text: t.reply }]);
      const turn = { user: text, reply: '' }; turns.push(turn);
      const asked = document.createElement('div'), words = asked.appendChild(document.createElement('p'));
      asked.className = 'entry me'; words.style.whiteSpace = 'pre-wrap'; words.textContent = text;
      live.appendChild(asked);
      let reply;
      const done = H.chat.reply(st, { invisible: true, history, text, choice: model, model: version || undefined, effort, forceLocal: local || !!again, context: again ? again.context : note ? [note.ref] : [] },
        live, scroll, () => { turn.reply = reply._md; }, send);
      reply = live.lastElementChild;
      scroll();
      await done;
      if (!turn.reply) turn.reply = reply._md.trim();   /* a stopped reply still counts as what was said */
      if (!disposed) scroll();
    }
    st.unsent = (request, reply) => {
      if (disposed) return false;
      reply.previousElementSibling.remove(); reply.remove();
      if (request.forceLocal) { local = true; paintChips(); }
      ta.value = [request.text, ta.value].filter(Boolean).join('\n\n'); grow();
      return true;
    };
    const renderNote = () => H.chat.noteChip(node.querySelector('.ws-ctx'), note, () => { note = null; renderNote(); });
    const openPicker = (focusEffort = false) => H.modelMenu(chip, model, null, effort, null, null, { chat: true, model: version, apply(selection) {
      model = selection.provider;
      version = H.acceptsChatModel(selection.provider, selection.model) ? selection.model : '';
      effort = selection.effort || effort;
      for (const [key, on] of Object.entries(selection.flags)) H.prefs.set(key, on ? '1' : '');
      paintChips();
    } }, focusEffort);
    const unbindNotes = H.chat.bindNotes(ta, 'ws-inv-note-' + n, picked => { note = picked; renderNote(); });
    const unbindSlash = H.chat.bindCommands(ta, 'ws-inv-slash-' + n, { selection: () => ({ model, version }), model: () => openPicker(), effort: () => openPicker(true),
      local: () => localChip.click(), send, newChat: () => H.workspace.open({ kind: 'chat', id: '' }, 'right') });
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', e => H.chatKeys.handle(e, send));
    node.addEventListener('click', e => {
      const b = e.target.closest('[data-cx]');
      if (!b) return;
      if (b.dataset.cx === 'send') { if (st.busy) st.controller?.abort(); else send(); }
      else if (b.dataset.cx === 'local') { local = !local; paintChips(); }
      else openPicker();
    });
    paintChips(); H.chat.controls(composer, st);
    return {
      node,
      title: () => 'Invisible chat',
      state: () => st.busy ? 'run' : '',
      level: () => local ? 'local' : st.level || 'cloud',
      destroy() { disposed = true; H.hold.cancel(ta); st.controller?.abort(); turns.length = 0; node.replaceChildren(); unbindNotes(); unbindSlash(); }
    };
  });
  H.workspace.newInvisible = where => H.workspace.open({ kind: 'invisible', id: '', role: 'invisible-' + Math.random().toString(36).slice(2, 8) }, where || 'tab');
})();
