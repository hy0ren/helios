(function () {
  'use strict';
  const H = window.Helios;
  if (!H.live) return;
  const api = '/api/continuity';
  const scroller = () => document.getElementById('main-scroll');
  const position = node => node ? Math.max(0,Math.min(1,node.scrollTop / Math.max(1,node.scrollHeight - node.clientHeight))) : 0;
  let current = null, pending = null, conflict = false, busy = false, dialog, incoming, message = '';

  function restorePosition(node, at, waitForContent = false) {
    if (!node) return;
    let timer;
    const control = new AbortController();
    const options = {signal:control.signal,passive:true};
    const observer = new MutationObserver(apply);
    function stop() {
      control.abort();
      observer.disconnect();
      clearTimeout(timer);
    }
    function apply() {
      if (control.signal.aborted || !node.isConnected) { stop(); return; }
      const height = node.scrollHeight-node.clientHeight;
      if (height > 0 || !at || !waitForContent) { node.scrollTop = at * Math.max(0,height); stop(); }
    }
    for (const name of ['wheel','touchstart','pointerdown','keydown']) node.addEventListener(name,stop,options);
    if (waitForContent) observer.observe(node,{childList:true,subtree:true});
    timer = setTimeout(stop,5000);
    requestAnimationFrame(apply);
  }

  function capture() {
    const {section,page} = H.current;
    if (section === 'chats') return H.workspace?.captureHandoff();
    if (section === 'projects' && (page === 'p-overview' || H.data.list('projects').some(p=>p.id===page))) {
      return {section,page,position:position(scroller())};
    }
    if (section === 'command' && page === 'missions') {
      const root = document.querySelector('[data-ms-root]');
      if (!root) return null;
      const mission = H.query.mission;
      const missionTab = root.querySelector('ui-tabs')?.value;
      return {section,page,position:position(scroller()),...(mission ? {mission} : {}),...(missionTab ? {missionTab} : {})};
    }
    return null;
  }

  function resume(target, addDraft = false) {
    incoming = {target,addDraft};
    const hash = '#/'+target.section+'/'+encodeURIComponent(target.page)+(target.mission ? '?mission='+encodeURIComponent(target.mission) : '');
    if (location.hash === hash) H.rerender();
    else location.hash = hash;
  }

  function takeMission(mission) {
    const target = incoming?.target;
    if (target?.section !== 'command' || target.mission !== mission) return;
    incoming = null;
    return target;
  }
  H.on('navigate', ({section,page}) => {
    const target = incoming?.target;
    if (target && (target.section !== section || target.page !== page)) incoming = null;
  });
  H.on('render', ({section,page,el}) => {
    const target = incoming?.target;
    if (!target || target.section !== section || target.page !== page) return;
    if (section === 'chats' && !el.querySelector('.ws-root')) return;
    if (section !== 'chats' && section !== 'projects') return;
    const {addDraft} = incoming;
    incoming = null;
    requestAnimationFrame(()=>{
      if (H.current.section !== section || H.current.page !== page) return;
      if (section === 'chats') H.workspace?.resumeHandoff(target,addDraft);
      else restorePosition(scroller(),target.position);
    });
  });

  const call = (method,body) => H.call(method,api,body,undefined,AbortSignal.timeout(4500));
  const offline = error => error instanceof TypeError || error.name === 'TimeoutError' || error.name === 'AbortError';

  async function refresh() {
    current = await call('GET');
    if (pending && pending.revision !== current.revision) conflict = true;
  }

  async function send() {
    if (!pending || conflict || busy) return;
    busy = true;
    paint();
    try {
      current = await call('POST',pending);
      message = pending.target ? 'Saved for another device.' : 'Handoff cleared.';
      pending = null;
    } catch (error) {
      if (error.message === 'The handoff changed on another device.') {
        conflict = true;
        message = 'Another device changed the saved handoff. Choose which version to keep.';
        try { await refresh(); }
        catch { message = 'Another device changed the saved handoff. Reconnect to review it.'; }
      } else if (offline(error)) {
        message = 'Waiting for the Mac. Keep Helios open to retry.';
      } else {
        message = error.message;
        pending = null;
      }
    } finally {
      busy = false;
      paint();
    }
  }

  function queue(target) {
    pending = {revision:current?.revision ?? null,target};
    conflict = false;
    message = '';
    return send();
  }

  function paint() {
    if (!dialog) return;
    const target = current?.target, candidate = capture();
    const show = (name,visible,disabled = false) => {
      const button = dialog.querySelector('[data-ho="'+name+'"]');
      button.disabled = disabled || busy;
      button.parentElement.hidden = !visible;
      return button;
    };
    dialog.querySelector('[data-ho-status]').textContent = message;
    const info = dialog.querySelector('[data-ho-info]');
    const route = {chats:'Chats',projects:'Projects',command:'Mission control'};
    info.textContent = target ? route[target.section]+' · Saved '+new Date(current.updatedAt).toLocaleString() :
      current ? 'No handoff available.' : 'Connect to the Mac to check for a handoff.';
    const previews = [['saved',target?.draft],['pending',pending?.target?.draft]];
    for (const [name,draft] of previews) {
      const preview = dialog.querySelector('[data-ho-preview="'+name+'"]');
      preview.hidden = !draft || (name === 'pending' && !conflict);
      preview.querySelector('pre').textContent = preview.hidden ? '' : draft;
    }
    show('resume',!!target).textContent = target?.draft ? 'Open without draft' : 'Resume saved handoff';
    show('resume-draft',!!target?.draft);
    const save = show('save',!pending && !conflict,!candidate);
    save.textContent = target ? 'Replace saved handoff' : 'Save this location';
    save.classList.toggle('btn-primary',!target);
    show('retry',!!pending && !conflict);
    show('replace',!!pending && conflict && pending.revision !== current?.revision && !!current);
    show('discard',!!pending);
    show('refresh',conflict || !current);
    show('clear',!!(target || current?.unavailable) && !pending);
    dialog.querySelector('[data-ho-local]').textContent = candidate?.draft ? 'Saving this location includes the draft text in your composer.' :
      candidate ? '' : 'Open a shareable conversation, project, or mission to save your location.';
  }

  function open() {
    if (dialog) return;
    const back = document.activeElement;
    const modal = dialog = document.createElement('ui-dialog');
    modal.className = 'continuity-dialog';
    modal.innerHTML = `<ui-dialog-backdrop hidden></ui-dialog-backdrop>
      <ui-dialog-content class="continuity-content" hidden>
        <ui-dialog-title as-child><h2>Device handoff</h2></ui-dialog-title>
        <ui-dialog-description>Save your place on this Mac or phone and resume it from another signed-in device.</ui-dialog-description>
        <p data-ho-info></p>
        <p class="continuity-status" data-ho-local></p>
        <details data-ho-preview="saved" hidden><summary>Review saved draft</summary><pre></pre></details>
        <details data-ho-preview="pending" hidden><summary>Review this device’s draft</summary><pre></pre></details>
        <p class="continuity-status" role="status" data-ho-status></p>
        <div class="continuity-actions">
          <ui-button><button type="button" class="btn btn-primary" data-ho="save">Save this location</button></ui-button>
          <ui-button><button type="button" class="btn" data-ho="resume">Resume saved handoff</button></ui-button>
          <ui-button><button type="button" class="btn btn-primary" data-ho="resume-draft">Resume and add saved draft</button></ui-button>
          <ui-button><button type="button" class="btn" data-ho="retry">Retry save</button></ui-button>
          <ui-button><button type="button" class="btn" data-ho="replace">Keep this device’s handoff</button></ui-button>
          <ui-button><button type="button" class="btn" data-ho="discard">Discard pending change</button></ui-button>
          <ui-button><button type="button" class="btn" data-ho="refresh">Check for handoff</button></ui-button>
          <ui-button><button type="button" class="btn btn-ghost" data-ho="clear">Clear saved handoff</button></ui-button>
          <ui-dialog-close><button type="button" class="btn btn-ghost">Close</button></ui-dialog-close>
        </div>
      </ui-dialog-content>`;
    document.body.append(modal);
    let afterClose;
    async function load() {
      if (busy) return;
      busy = true;
      if (!pending) message = 'Checking for a handoff…';
      paint();
      try {
        await refresh();
        message = conflict ? 'Another device changed the saved handoff. Choose which version to keep.' : '';
      } catch {
        if (current) current = {...current,target:null};
        message = pending ? 'Waiting for the Mac. Keep Helios open to retry.' : 'The Mac is unreachable. You can queue this location.';
      }
      finally { busy = false; paint(); }
    }
    modal.addEventListener('click', async event => {
      const action = event.target.closest('button[data-ho]')?.dataset.ho;
      if (!action || busy) return;
      if (action === 'save') {
        const target = capture();
        if (!target) return;
        if ((target.draft?.length || 0) > 12000) { message = 'Shorten the draft to 12,000 characters to include it in a handoff.'; paint(); return; }
        queue(target);
      }
      if (action === 'retry') send();
      if (action === 'clear') queue(null);
      if (action === 'replace' && pending) queue(pending.target);
      if (action === 'discard') { pending = null; conflict = false; message = ''; paint(); }
      if (action === 'refresh') load();
      if ((action === 'resume' || action === 'resume-draft') && current?.target) {
        const revision = current.revision;
        await load();
        if (!current?.target || busy || dialog !== modal) return;
        if (current.revision !== revision) {
          message = 'The saved handoff changed. Review it before resuming.';
          paint();
          return;
        }
        const target = current.target;
        afterClose = () => resume(target,action === 'resume-draft');
        modal.open = false;
      }
    });
    modal.addEventListener('openchangecomplete', event => {
      if (event.detail.value) return;
      dialog = null;
      modal.remove();
      if (afterClose) afterClose();
      else if (back?.isConnected) back.focus({preventScroll:true});
    });
    paint();
    customElements.whenDefined('ui-dialog-content').then(()=>{ if (dialog===modal) modal.open=true; });
    load();
  }

  H.continuity = {open,position,restorePosition,takeMission};
  window.addEventListener('online',send);
  H.on('source', event=>{ if (event.type==='reconnect') send(); });
  H.on('health',send);
  const launch = document.createElement('button');
  launch.type = 'button';
  launch.id = 'tb-continuity';
  launch.className = 'btn btn-icon';
  launch.setAttribute('aria-label','Device handoff');
  launch.setAttribute('aria-haspopup','dialog');
  launch.dataset.tip = 'Device handoff';
  launch.innerHTML = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17H4V5h15v3M3 19h9"/><rect x="14" y="10" width="7" height="11" rx="1.5"/><path d="M17 18.5h1"/></svg>';
  launch.onclick = open;
  document.querySelector('.tb-left').append(launch);
})();
