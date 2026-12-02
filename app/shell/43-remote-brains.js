/* Shared by the desktop startup screen and the Remote Brains dialog. */
(function () {
  'use strict';
  const key = 'helios.remoteBrains';
  const fields = '<div data-saved-remote hidden><label class="field"><span>Saved Brains</span><select class="input" name="savedBrain"></select></label>' +
    '<button type="button" class="btn sm" data-forget-remote>Forget address</button></div>' +
    '<label class="field"><span>Tailnet address or pairing link</span><input class="input" name="address" type="url" maxlength="512" autocomplete="off" spellcheck="false" placeholder="https://studio.tailnet.ts.net"></label>' +
    '<button type="button" class="btn" data-remote-browser>Open in browser</button>' +
    '<p class="faint" role="status" data-remote-status hidden>Opening workspace…</p>';

  function bind(form, onOpened) {
    let saved = [];
    try {
      const value = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(value)) saved = value.filter(origin=>typeof origin==='string' && origin.length<=512).slice(0,8);
    } catch { /* The address list is optional. */ }
    const {savedBrain,address} = form.elements;
    const group = form.querySelector('[data-saved-remote]'), forget = form.querySelector('[data-forget-remote]');
    const open = form.querySelector('[type=submit]'), browser = form.querySelector('[data-remote-browser]');
    const error = form.querySelector('[role=alert]'), status = form.querySelector('[data-remote-status]');
    const save = () => { try { localStorage.setItem(key,JSON.stringify(saved)); } catch {} };
    function refresh() {
      savedBrain.replaceChildren(...saved.map(origin=>new Option(origin,origin)));
      group.hidden = !saved.length;
      address.value = savedBrain.value;
    }
    async function connect(inBrowser = false) {
      if (open.disabled) return;
      open.disabled = browser.disabled = true;
      status.hidden = false;
      error.hidden = true;
      try {
        const result = await window.heliosDesktop.openRemoteBrain(address.value,inBrowser);
        if (!result.ok) throw Error(result.error);
        saved = [result.origin,...saved.filter(origin=>origin!==result.origin)].slice(0,8);
        save();
        refresh();
        onOpened?.();
      } catch (e) {
        error.textContent = e.message;
        error.hidden = false;
      } finally { open.disabled = browser.disabled = false; status.hidden = true; }
    }
    refresh();
    savedBrain.onchange = () => { address.value = savedBrain.value; error.hidden = true; };
    address.addEventListener('input',()=>{error.hidden = true;});
    forget.onclick = () => {
      saved = saved.filter(origin=>origin!==savedBrain.value);
      save();
      refresh();
      error.hidden = true;
      address.focus();
    };
    browser.onclick = () => { void connect(true); };
    return connect;
  }
  window.HeliosRemoteBrains = {fields,bind};
})();
