/* Project window preview: browser tabs beside a project's chat, its dev servers, find and diagnostics. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!H || !H.workspace || !wsp) return;
  const { esc, el, findBar, refresh } = wsp;
  const recordingType = ['video/webm;codecs=vp8','video/webm'].find(type=>globalThis.MediaRecorder?.isTypeSupported(type));
  const maxRecordingMs = 30_000, maxRecordingBytes = 8 * 1024 * 1024;

  function startPreviewRecording(readFrame, onStarted) {
    const canvas = el('canvas'), context = canvas.getContext('2d',{alpha:false});
    const chunks = [];
    let recorder, stream, interval, size = 0, stopping = false, discard = false;
    const {promise:finished,resolve} = Promise.withResolvers();
    const limit = setTimeout(()=>stop(),maxRecordingMs);
    function complete() {
      stream?.getTracks().forEach(track=>track.stop());
      resolve(!discard && size ? new Blob(chunks,{type:'video/webm'}) : null);
    }
    function stop(cancel = false) {
      discard ||= cancel;
      if (stopping) return;
      stopping = true;
      clearTimeout(limit);
      clearTimeout(interval);
      if (recorder && recorder.state!=='inactive') recorder.stop();
      else complete();
    }
    function openRecorder(image) {
      const scale = Math.min(1,960/Math.max(image.naturalWidth,image.naturalHeight));
      canvas.width = Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height = Math.max(1,Math.round(image.naturalHeight*scale));
      stream = canvas.captureStream(8);
      recorder = new MediaRecorder(stream,{mimeType:recordingType,videoBitsPerSecond:1_250_000});
      recorder.ondataavailable = event => {
        if (!event.data.size || discard) return;
        size += event.data.size;
        if (size>maxRecordingBytes) { stop(true); return; }
        chunks.push(event.data);
        if (chunks.length===1 && !stopping) onStarted();
      };
      recorder.onstop = complete;
      recorder.onerror = () => stop(true);
      recorder.start(500);
    }
    async function frame() {
      try {
        const data = await readFrame();
        if (data && !stopping) {
          const image = new Image();
          image.src = 'data:image/jpeg;base64,'+data;
          await image.decode();
          if (stopping) return;
          if (!recorder) openRecorder(image);
          const scale = Math.min(canvas.width/image.naturalWidth,canvas.height/image.naturalHeight);
          const width = image.naturalWidth*scale, height = image.naturalHeight*scale;
          context.fillStyle = '#000';
          context.fillRect(0,0,canvas.width,canvas.height);
          context.drawImage(image,(canvas.width-width)/2,(canvas.height-height)/2,width,height);
        }
        if (!stopping) interval=setTimeout(frame,125);
      } catch { stop(true); }
    }
    void frame();
    return {finished, stop, get stopping() { return stopping; }};
  }

  function previewFind(panel,slot,desktop,getHandle) {
    const button=panel.querySelector('[data-preview-find]');
    if (!button) return null;
    const bar=findBar('Find in preview');
    bar.classList.add('ws-preview-find');
    slot.before(bar);
    const input=bar.querySelector('input'), status=bar.querySelector('[role=status]');
    const [previous,next,dismiss]=bar.querySelectorAll('button');
    let version=0,timer,handle,address;
    const results = (text, hasMatches=false) => {
      status.textContent=text;
      previous.disabled=next.disabled=!hasMatches;
    };
    async function search(direction) {
      clearTimeout(timer);
      const current=++version, token=getHandle(), query=input.value;
      if (!token || bar.hidden || !query.trim()) {
        if (token) desktop.previewStopFind(token);
        results('');
        return;
      }
      results('Searching…');
      const result=await desktop.previewFind(token,query,direction).catch(()=>null);
      if (current!==version || token!==getHandle() || bar.hidden) return;
      if (!result?.ok) { results(result?.canceled ? '' : 'Search unavailable'); return; }
      results(result.matches ? `${result.ordinal} of ${result.matches}` : 'No matches',result.matches>0);
    }
    function open() {
      if (button.disabled || !getHandle()) return;
      const wasHidden=bar.hidden;
      bar.hidden=false;
      button.setAttribute('aria-expanded','true');
      input.focus(); input.select();
      if (wasHidden) void search(0);
    }
    function close(focus=false) {
      if (bar.hidden) return;
      version++; clearTimeout(timer);
      if (handle) desktop.previewStopFind(handle);
      bar.hidden=true;
      button.setAttribute('aria-expanded','false');
      results('');
      if (focus) button.focus();
    }
    button.onclick=()=>bar.hidden ? open() : close(true);
    input.oninput=()=>{
      version++; clearTimeout(timer); results(input.value.trim() ? 'Searching…' : '');
      if (!input.value.trim()) void search(0);
      else timer=setTimeout(()=>search(0),100);
    };
    input.onkeydown=event=>{
      if (event.isComposing) return;
      if (event.key==='Enter') { event.preventDefault(); void search(event.shiftKey ? -1 : 1); }
      else if (event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
    };
    previous.onclick=()=>search(-1);
    next.onclick=()=>search(1);
    dismiss.onclick=()=>close(true);
    const off=desktop.onPreviewOpenFind(token=>{if (token===getHandle()) open();});
    return {update(ready,url) {
      const token=getHandle(), changed=token!==handle;
      if (!ready || changed || (url && url!==address)) close();
      if (changed) input.value='';
      handle=token; address=url;
      button.disabled=!ready || !token;
    },destroy() {close(); off();}};
  }

  function previewDiagnostics(panel,desktop,getHandle) {
    const button=panel.querySelector('[data-preview-console]');
    if (!button) return null;
    const section=el('section','ws-preview-console');
    section.hidden=true;
    section.setAttribute('aria-label','Preview console');
    section.innerHTML='<div class="ws-preview-console-tools">' + (desktop.previewNetwork
      ? '<div class="ws-preview-diagnostic-switch" role="group" aria-label="Preview diagnostics"><button class="btn sm" type="button" data-feed="console" aria-pressed="true">Console</button><button class="btn sm" type="button" data-feed="network" aria-pressed="false">Network</button></div>'
      : '<strong>Console</strong>') +
      '<select class="input" aria-label="Console levels"><option value="all">All levels</option><option value="problems">Warnings and errors</option></select>' +
      '<button class="btn sm" type="button" data-clear-feed>Clear console</button></div><div data-console-output tabindex="0" aria-label="Console messages"></div>';
    panel.append(section);
    const levels=section.querySelector('select'), clearButton=section.querySelector('[data-clear-feed]');
    const output=section.querySelector('[data-console-output]');
    let timer, run=0, handle, version=-1, messages=[], discarded=0, feed='console';
    function render() {
      const following=output.scrollHeight-output.scrollTop-output.clientHeight<30;
      const content=document.createDocumentFragment();
      const network=feed==='network';
      if (discarded) content.append(el('p','faint',discarded+(network ? ' earlier requests discarded' : ' earlier messages discarded')));
      const problem=row=>network ? row.failed||row.status>=400 : row.level==='warning'||row.level==='error';
      const visible=levels.value==='problems' ? messages.filter(problem) : messages;
      if (!visible.length) content.append(el('p','faint',network
        ? (messages.length ? 'No failed requests' : 'No network requests')
        : (messages.length ? 'No warnings or errors' : 'No console messages')));
      for (const message of visible) {
        const line=el('div','ws-preview-console-line');
        if (network) {
          line.dataset.level=problem(message) ? 'error' : 'info';
          line.append(el('span','ws-preview-console-level',message.failed ? 'Failed' : message.status),
            el('span',null,message.method+' '+message.path),el('small','faint',message.duration+' ms'));
        } else {
          line.dataset.level=message.level;
          line.append(el('span','ws-preview-console-level',message.level),el('span',null,message.text));
          if (message.source) line.append(el('small','faint',message.source + (message.line ? ':'+message.line : '')));
        }
        content.append(line);
      }
      const top=output.scrollTop;
      output.replaceChildren(content);
      output.scrollTop=following ? output.scrollHeight : top;
    }
    function stop() { clearTimeout(timer); run++; }
    function bind(token) {
      if (token===handle) return;
      handle=token; version=-1; messages=[]; discarded=0; render();
    }
    async function poll(serial) {
      const token=getHandle();
      bind(token);
      const read=feed==='network' ? desktop.previewNetwork : desktop.previewConsole;
      const result=token ? await read(token,version).catch(()=>null) : null;
      if (run!==serial || section.hidden) return;
      if (token===getHandle() && result?.messages) {
        ({version,messages,discarded}=result);
        render();
      }
      timer=setTimeout(()=>poll(serial),400);
    }
    function close() {
      stop(); section.hidden=true; button.setAttribute('aria-expanded','false');
    }
    button.onclick=()=>{
      if (!section.hidden) { close(); return; }
      section.hidden=false;
      button.setAttribute('aria-expanded','true');
      render();
      void poll(run);
    };
    levels.onchange=render;
    for (const choice of section.querySelectorAll('[data-feed]')) choice.onclick=()=>{
      if (feed===choice.dataset.feed) return;
      stop(); feed=choice.dataset.feed; version=-1; messages=[]; discarded=0;
      const network=feed==='network';
      section.setAttribute('aria-label',network?'Preview network':'Preview console');
      output.setAttribute('aria-label',network?'Network requests':'Console messages');
      levels.setAttribute('aria-label',network?'Network filter':'Console levels');
      levels.options[0].textContent=network?'All requests':'All levels';
      levels.options[1].textContent=network?'Failed requests':'Warnings and errors';
      levels.value='all';
      clearButton.textContent=network?'Clear network':'Clear console';
      for (const toggle of section.querySelectorAll('[data-feed]')) toggle.setAttribute('aria-pressed',String(toggle===choice));
      render();
      void poll(run);
    };
    clearButton.onclick=async()=>{
      stop();
      const serial=run;
      clearButton.disabled=true;
      const clear=feed==='network' ? desktop.previewClearNetwork : desktop.previewClearConsole;
      const result=await clear(getHandle()).catch(()=>null);
      clearButton.disabled=false;
      if (serial!==run || section.hidden) return;
      if (!result?.ok) H.toast('Could not clear preview diagnostics');
      void poll(serial);
    };
    return {
      update() { const token=getHandle(); bind(token); button.disabled=!token; if (!token) close(); },
      setVisible(visible) { stop(); if (visible && !section.hidden) void poll(run); },
      close
    };
  }

  const previewServersKey = 'helios.project-preview.servers', previewServerLimit = 48;
  const previewHosts = new Set(['127.0.0.1','localhost','[::1]']);
  function savedPreviewServers() {
    try {
      const rows = JSON.parse(localStorage.getItem(previewServersKey));
      return new Map(Array.isArray(rows) ? rows.slice(-previewServerLimit).filter(row => {
        if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string') return false;
        const url = URL.parse(row[1]);
        return url && ['http:','https:'].includes(url.protocol) && previewHosts.has(url.hostname) &&
          url.port && url.port !== '4100' && row[1] === url.origin + '/';
      }) : []);
    } catch { return new Map(); }
  }
  function rememberPreviewServer(cwd, origin) {
    const address = origin + '/', servers = savedPreviewServers();
    if (servers.get(cwd) === address) return;
    servers.delete(cwd);
    servers.set(cwd,address);
    try { localStorage.setItem(previewServersKey,JSON.stringify([...servers].slice(-previewServerLimit))); }
    catch { /* Preference storage may be unavailable. */ }
  }

  /* One per project window; session() is the window's current session. */
  wsp.projectPreview = ({ node, id, draft, git, terminalButton, session }) => {
    let preview, previewSerial = 0;
    const closedPreviewTabs = [];
    const previewDesktop = window.heliosDesktop?.projectPreview ? window.heliosDesktop : window.heliosRemotePreview;
    const previewCredential = () => window.heliosRemotePreview ? H.auth.headers()['X-Helios-Session'] : undefined;
    const previewButton = previewDesktop?.projectPreview ? el('button','btn sm','Preview') : null;
    if (previewButton) {
      previewButton.type = 'button';
      previewButton.setAttribute('aria-expanded','false');
      previewButton.onclick = () => preview ? preview.close() : openProjectPreview();
      (terminalButton || git).after(previewButton);
    }
    if (previewButton && previewDesktop.projectServers) {
      const servers = el('button','btn sm','Servers');
      servers.type = 'button';
      servers.setAttribute('aria-label','Project servers');
      servers.onclick = showProjectServers;
      previewButton.after(servers);
    }
    function showProjectServers() {
      H.openDialog({
        title:'Project servers', submit:'Close',
        fields:'<p role="status"></p><div class="ws-git-files" data-project-servers></div><button type="button" class="btn sm" data-refresh>Refresh</button>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden = true;
          const status = dialog.querySelector('[role=status]'), rows = dialog.querySelector('[data-project-servers]');
          const refresh = dialog.querySelector('[data-refresh]');
          async function read() {
            refresh.disabled = true;
            status.textContent = 'Checking project terminals…';
            rows.replaceChildren();
            const result = await previewDesktop.projectServers(id,previewCredential()).catch(()=>null);
            if (!dialog.open || dialog.inert) return;
            refresh.disabled = false;
            if (!result?.ok) { status.textContent = result?.error || 'Could not check project servers'; return; }
            status.textContent = result.servers.length ? '' : window.heliosRemotePreview
              ? 'Enable preview before starting a remote shell, then run a Node dev server.'
              : 'Start a dev server in a Helios project terminal, then refresh.';
            for (const {address,shell} of result.servers) {
              const button = el('button','btn sm','Open '+address);
              button.type = 'button';
              const row = el('div','ws-project-server');
              row.append(button,el('small','faint',shell));
              button.onclick = () => {
                dialog.addEventListener('close',()=>{
                  if (!node.isConnected || !node.closest('.ws-win.focus')) return;
                  if (!preview) openProjectPreview();
                  preview?.openAddress(address);
                },{once:true});
                dialog.close();
              };
              rows.append(row);
            }
          }
          refresh.onclick = read;
          void read();
        },
        onSubmit:()=>true
      });
    }
    function openProjectPreview(reopening) {
      if (preview || !node.isConnected) return;
      const panel = el('section','ws-project-preview');
      panel.setAttribute('aria-label','Project preview');
      const bar = el('div','ws-preview-tabbar'), list = el('div','ws-preview-tabs');
      list.setAttribute('role','tablist');
      list.setAttribute('aria-label','Preview tabs');
      const add = el('button','btn btn-icon ws-preview-tab-new');
      add.type = 'button';
      add.setAttribute('aria-label','New preview tab');
      add.dataset.tip = 'New preview tab';
      add.innerHTML = H.icon('plus');
      bar.append(list,add);
      const body = el('div','ws-preview-body');
      if (previewDesktop.previewTabs) panel.append(bar);
      panel.append(body);
      node.append(panel);
      previewButton.setAttribute('aria-expanded','true');

      const tabs = [];
      const order = H.bindTabOrder(list,tabs);
      let selected;
      function select(tab) {
        if (!tab || selected === tab) return;
        const previous = selected;
        selected = tab;
        if (previous) {
          previous.button.setAttribute('aria-selected','false');
          previous.button.tabIndex = -1;
          previous.view.node.hidden = true;
          previous.view.layout();
        }
        tab.view.node.hidden = false;
        tab.button.setAttribute('aria-selected','true');
        tab.button.tabIndex = 0;
        tab.button.scrollIntoView({block:'nearest',inline:'nearest'});
        tab.view.layout();
      }
      function close(focus=false) {
        order.dispose();
        tabs.splice(0).forEach(tab=>tab.view.destroy());
        preview = null;
        panel.remove();
        previewButton.setAttribute('aria-expanded','false');
        if (focus) previewButton.focus();
      }
      function closeTab(tab) {
        const index = tabs.indexOf(tab);
        if (index<0) return;
        closedPreviewTabs.push({address:tab.view.address() || '',index});
        if (closedPreviewTabs.length>12) closedPreviewTabs.shift();
        if (tabs.length===1) { close(true); return; }
        tabs.splice(index,1);
        tab.view.destroy();
        tab.row.remove();
        order.refresh();
        if (tab===selected) select(tabs[Math.min(index,tabs.length-1)]);
        selected.button.focus();
      }
      function addTab(initial='', index=tabs.length) {
        const number = ++previewSerial, key = 'ws-preview-'+id+'-'+number;
        const row = el('div','ws-preview-tab-item'), button = el('button','ws-preview-tab'), remove = el('button','ws-preview-tab-close');
        button.type = remove.type = 'button';
        button.id = key+'-tab';
        button.setAttribute('role','tab');
        button.setAttribute('aria-controls',key);
        remove.innerHTML = H.icon('x');
        const tab = {row,button};
        function label(address) {
          const url = URL.parse(address);
          const title = url ? url.host+url.pathname : 'Preview '+number;
          button.textContent = title;
          button.title = title;
          remove.setAttribute('aria-label','Close tab '+title);
        }
        label(initial);
        tab.view = createPreviewTab(key,initial,label,() => close(true));
        const next = tabs[index];
        tabs.splice(index,0,tab);
        button.onclick = () => { select(tab); button.focus(); };
        button.onkeydown = event => {
          const index = tabs.indexOf(tab);
          let next;
          if (event.key==='ArrowLeft') next = (index+tabs.length-1)%tabs.length;
          else if (event.key==='ArrowRight') next = (index+1)%tabs.length;
          else if (event.key==='Home') next = 0;
          else if (event.key==='End') next = tabs.length-1;
          else if (event.key==='Delete') { event.preventDefault(); closeTab(tab); return; }
          else return;
          event.preventDefault();
          select(tabs[next]);
          tabs[next].button.focus();
        };
        remove.onclick = () => closeTab(tab);
        row.append(button,remove);
        list.insertBefore(row,next?.row || null);
        order.refresh();
        body.insertBefore(tab.view.node,next?.view.node || null);
        select(tab);
        tab.view.focusAddress();
        return tab;
      }
      preview = {close,addTab,closeTab:()=>closeTab(selected), openAddress(address) {
        const existing = tabs.find(tab=>tab.view.address()===address);
        if (existing) { select(existing); existing.button.focus(); return; }
        const target = selected.view.empty() ? selected : addTab();
        target.view.openAddress(address);
      }, step(direction) {
        if (tabs.length<2) return;
        select(tabs[(tabs.indexOf(selected)+direction+tabs.length)%tabs.length]);
        selected.button.focus();
      }};
      add.onclick = () => addTab();
      return addTab(reopening === undefined ? savedPreviewServers().get(session()?.cwd) : reopening);
    }
    function reopenPreviewTab() {
      if (!node.isConnected || !closedPreviewTabs.length) return;
      const {address,index} = closedPreviewTabs.at(-1);
      const tab = preview ? preview.addTab(address,index) : openProjectPreview(address);
      if (!tab) return;
      closedPreviewTabs.pop();
      if (address) tab.view.openAddress(address);
    }
    function createPreviewTab(key, initial, label, closePanel) {
      const desktop = previewDesktop, panel = el('div','ws-preview-tab-panel');
      panel.id = key;
      panel.setAttribute('role','tabpanel');
      panel.setAttribute('aria-labelledby',key+'-tab');
      panel.innerHTML = '<form>' + (desktop.previewNavigate
        ? '<button class="btn sm" type="button" aria-label="Preview back" data-preview-back disabled>←</button><button class="btn sm" type="button" aria-label="Preview forward" data-preview-forward disabled>→</button>' : '') +
        '<input class="input" aria-label="Preview address" type="text" placeholder="http://127.0.0.1:3000" required maxlength="2048" spellcheck="false" autocomplete="off">' +
        '<button class="btn sm" type="submit">Go</button><button class="btn sm" type="button" data-close aria-label="Close preview">Close</button></form>' +
        '<div class="ws-preview-actions"><span role="status" class="faint">Enter the address of your dev server on this Mac.</span>' +
        '<button class="btn sm" type="button" data-preview-reload disabled>Reload</button><button class="btn sm" type="button" data-note disabled>Annotate</button>' +
        (desktop.previewPick ? '<button class="btn sm" type="button" data-pick-element disabled>Pick element</button>' : '') +
        (desktop.previewScreenshot ? '<button class="btn sm" type="button" data-preview-screenshot disabled>Copy screenshot</button>' : '') +
        (desktop.previewAttach ? '<button class="btn sm" type="button" data-preview-attach disabled>Attach screenshot</button>' : '') +
        (desktop.previewAttach ? '<button class="btn sm" type="button" data-preview-region disabled>Annotate region</button>' : '') +
        (desktop.previewAttach && recordingType && HTMLCanvasElement.prototype.captureStream
          ? '<button class="btn sm" type="button" data-preview-record title="Record a silent clip of up to 30 seconds" disabled>Record preview</button>' : '') +
        (desktop.previewConsole ? '<button class="btn sm" type="button" data-preview-console aria-expanded="false" disabled>' +
          (desktop.previewNetwork ? 'Diagnostics' : 'Console') + '</button>' : '') +
        (desktop.previewFind ? '<button class="btn sm" type="button" data-preview-find aria-expanded="false" disabled>Find in preview</button>' : '') +
        (desktop.previewViewport ? '<select class="input" aria-label="Preview viewport" data-preview-viewport disabled><option value="fit">Fit panel</option>' +
          '<option value="phone">Phone · 390 × 844</option><option value="tablet">Tablet · 768 × 1024</option><option value="desktop">Desktop · 1280 × 800</option></select>' : '') + '</div>' +
        '<div class="ws-preview-slot"></div>';
      const form = panel.querySelector('form'), input = form.querySelector('input'), go = form.querySelector('[type=submit]');
      const reload = panel.querySelector('[data-preview-reload]'), note = panel.querySelector('[data-note]');
      const pick = panel.querySelector('[data-pick-element]');
      const screenshot = panel.querySelector('[data-preview-screenshot]');
      const attach = panel.querySelector('[data-preview-attach]');
      const region = panel.querySelector('[data-preview-region]');
      const record = panel.querySelector('[data-preview-record]');
      const viewport = panel.querySelector('[data-preview-viewport]');
      const back = panel.querySelector('[data-preview-back]'), forward = panel.querySelector('[data-preview-forward]');
      const slot = panel.querySelector('.ws-preview-slot'), status = panel.querySelector('[role=status]');
      let handle, picking = false, copying = false, previewState, destroyed = false, visible = false, lastBounds = '';
      let recording, recordingReady, clip, reviewOnStop;
      const consoleView=previewDiagnostics(panel,desktop,()=>handle);
      const findView=previewFind(panel,slot,desktop,()=>handle);
      let navigation, displayedAddress = initial;
      if (displayedAddress) {
        input.value = displayedAddress;
        status.textContent = 'Select Go to open your last dev server.';
      }
      const texts = {loading:'Loading preview…',ready:'Preview ready',error:'Could not load the project preview',closed:'Preview closed'};
      const state = value => {
        previewState = value;
        status.textContent = recording ? recording.stopping ? 'Preparing recording…' : recordingReady ? 'Recording preview…' : 'Starting recording…'
          : picking && value==='ready' ? 'Click an element or press Escape.' : texts[value];
        reload.disabled = !handle || value === 'loading';
        consoleView?.update();
        findView?.update(visible && value==='ready'&&!picking,navigation?.address);
        note.disabled = picking || !!recording || value !== 'ready';
        for (const button of [screenshot,attach,region]) if (button) button.disabled = picking || copying || !!recording || value!=='ready';
        if (viewport) viewport.disabled = picking || copying || value!=='ready';
        if (pick) { pick.disabled = !!recording || value!=='ready'; pick.textContent = picking ? 'Cancel pick' : 'Pick element'; }
        if (record) {
          record.disabled = !!recording?.stopping || !recording && !clip && (picking || copying || value!=='ready');
          record.textContent = recording ? 'Stop recording' : clip ? 'Review recording' : 'Record preview';
          record.toggleAttribute('data-recording',!!recording);
        }
        if (back && forward) {
          back.disabled = !navigation?.back || value==='loading' || picking;
          forward.disabled = !navigation?.forward || value==='loading' || picking;
        }
      };
      const layout = () => {
        if (!handle) return;
        const {x,y,width,height} = slot.getBoundingClientRect();
        const on = !panel.hidden && panel.isConnected && H.current.section==='chats' && !!node.closest('.ws-win.focus') && !document.querySelector('dialog[open]') &&
          width>=120 && height>=80;
        const bounds = on ? [x,y,width,height].join(':') : '';
        if (visible!==on) {
          visible = on;
          if (!on && recording) { recording.stop(); state(previewState); }
          consoleView?.setVisible(on);
          findView?.update(on && previewState==='ready' && !picking,navigation?.address);
        }
        if (lastBounds===bounds) return;
        lastBounds = bounds;
        desktop.previewLayout(handle,on ? {x,y,width,height} : false);
      };
      const size = new ResizeObserver(layout), changes = new MutationObserver(layout);
      size.observe(slot);
      changes.observe(document.body,{childList:true});
      changes.observe(node.closest('.ws-win'),{attributes:true,attributeFilter:['class']});
      window.addEventListener('resize',layout);
      document.addEventListener('scroll',layout,true);
      const offNavigate = H.on('navigate',layout);
      const offState = desktop.onPreviewState((token,value,location) => {
        if (token !== handle || !Object.hasOwn(texts,value)) return;
        if (value === 'closed') { handle = undefined; lastBounds = ''; }
        navigation = location;
        if (location?.address) {
          if (document.activeElement!==input || input.value===displayedAddress) input.value=location.address;
          displayedAddress=location.address;
          label(displayedAddress);
        }
        state(value);
      });
      async function load(token,address) {
        const cwd = session()?.cwd;
        state('loading');
        const result = await desktop.previewLoad(token,address).catch(()=>null);
        if (token !== handle) return;
        if (!result?.ok) state('error');
        else if (cwd && result.origin) rememberPreviewServer(cwd,result.origin);
      }
      form.onsubmit = async event => {
        event.preventDefault();
        go.disabled = true;
        const previousState = previewState;
        state('loading');
        try {
          displayedAddress=input.value;
          const result = await desktop.projectPreview(id,displayedAddress,handle,previewCredential());
          if (!result.ok) throw Error(result.error);
          if (destroyed) { desktop.previewLayout(result.handle,null); return; }
          if (handle!==result.handle) {
            recording?.stop();
            lastBounds = '';
          }
          handle = result.handle;
          label(result.address);
          layout();
          if (viewport) await desktop.previewViewport(handle,viewport.value);
          await load(handle,result.address);
        } catch (error) {
          if (!destroyed) {
            state(handle && previousState ? previousState : 'error');
            status.textContent = error.message;
          }
        }
        finally { go.disabled = false; }
      };
      reload.onclick = () => load(handle);
      if (viewport) viewport.onchange = async () => {
        const result=await desktop.previewViewport(handle,viewport.value).catch(()=>null);
        if (visible && !result?.ok) H.toast('Could not change the preview viewport');
      };
      async function capture(target) {
        const token = handle;
        copying = true;
        state(previewState);
        const result=await (target==='clipboard' ? desktop.previewScreenshot(token) : desktop.previewAttach(token)).catch(()=>null);
        copying = false;
        if (destroyed) return;
        state(previewState);
        if (token!==handle || !visible) return;
        if (!result?.ok) H.toast(result?.error || 'Could not capture the preview screenshot');
        else if (target==='clipboard') H.toast('Preview screenshot copied');
        else if (target==='region') annotate(result);
        else draft.attachScreenshot(result.image);
      }
      if (screenshot) screenshot.onclick = () => capture('clipboard');
      if (attach) attach.onclick = () => capture('draft');
      if (region) region.onclick = () => capture('region');
      if (record) record.onclick = () => {
        if (recording) {
          reviewOnStop = true;
          recording.stop();
          state(previewState);
          return;
        }
        if (clip) { reviewRecording(); return; }
        if (!visible || previewState!=='ready') return;
        const token = handle;
        recordingReady = reviewOnStop = false;
        const current = recording = startPreviewRecording(async () => {
          if (!visible || token!==handle || previewState!=='ready') return null;
          const shot = await desktop.previewAttach(token).catch(()=>null);
          return visible && token===handle && shot?.ok ? shot.image : null;
        }, () => { recordingReady = true; state(previewState); });
        state(previewState);
        void current.finished.then(blob => {
          if (recording!==current || destroyed) return;
          recording = undefined;
          if (blob) clip = new File([blob],'preview-'+new Date().toISOString().replace(/[:.]/g,'-')+'.webm',{type:blob.type});
          state(previewState);
          if (clip && reviewOnStop && visible) reviewRecording();
          else if (!clip && visible) H.toast('Could not capture a preview recording');
        });
      };
      function reviewRecording() {
        const file = clip, url = URL.createObjectURL(file);
        H.openDialog({title:'Preview recording',submit:'Add to draft',
          fields:'<video class="ws-preview-clip" aria-label="Recorded preview" controls playsinline></video>'+
            '<div class="ws-preview-clip-actions"><a class="btn sm" data-download-clip>Download recording</a>'+
            '<button class="btn sm" type="button" data-discard-clip>Discard recording</button></div>',
          init(dialog) {
            dialog.querySelector('video').src = url;
            const link = dialog.querySelector('[data-download-clip]');
            link.href = url; link.download = file.name;
            dialog.querySelector('[data-discard-clip]').onclick = () => { clip = undefined; state(previewState); dialog.close(); };
            dialog.addEventListener('close',()=>setTimeout(()=>URL.revokeObjectURL(url),1000),{once:true});
          },
          async onSubmit() {
            if (destroyed || !await draft.attachUpload(file)) return 'Could not add the recording to this draft';
            clip = undefined;
            state(previewState);
            return true;
          },
        });
        layout();
      }
      if (back && forward) {
        const navigate = async offset => {
          const result=await desktop.previewNavigate(handle,offset).catch(()=>null);
          if (visible && !result?.ok) H.toast('This preview page is unavailable');
        };
        back.onclick = () => navigate(-1);
        forward.onclick = () => navigate(1);
      }
      note.onclick = async () => {
        const token = handle, result = await desktop.previewAddress(token).catch(()=>null);
        if (token !== handle || !visible) return;
        if (!result?.ok) { H.toast('Open the page before annotating it'); return; }
        annotate(result);
      };
      if (pick) pick.onclick = async () => {
        if (picking) { await desktop.previewCancelPick(handle); return; }
        const token = handle;
        picking = true;
        state('ready');
        layout();
        const result = await desktop.previewPick(token).catch(()=>null);
        picking = false;
        if (destroyed) return;
        state(previewState);
        if (token===handle && visible && previewState==='ready' && result?.ok) annotate(result);
      };
      function annotate(result) {
        const withRegion = !!result.image;
        const cropField = withRegion ? '<ui-image-cropper class="ws-preview-crop" aria-label="Preview region" min-width="16" min-height="16">' +
          '<ui-image-cropper-viewport><ui-image-cropper-image><img alt="Current preview"></ui-image-cropper-image>' +
          '<ui-image-cropper-selection aria-label="Crop selection"></ui-image-cropper-selection>' +
          ['nw','ne','se','sw'].map(position => '<ui-image-cropper-handle position="'+position+'"></ui-image-cropper-handle>').join('') +
          '</ui-image-cropper-viewport></ui-image-cropper>' : '';
        H.openDialog({title:withRegion ? 'Annotate preview region' : 'Annotate preview',submit:'Add to draft',
          text:withRegion ? 'Move or resize the selection to crop the screenshot.' : undefined,
          textHtml:result.selector ? '<code>'+esc(result.selector)+'</code>' : undefined,
          fields:cropField+'<label class="field">Note<textarea class="input" name="note" rows="4" maxlength="2000" required></textarea></label>',
          init(dialog) {
            if (withRegion) dialog.querySelector('ui-image-cropper').setAttribute('src','data:image/jpeg;base64,'+result.image);
          },
          onSubmit(form) {
            const text = form.elements.note.value.trim();
            if (!text) return 'Enter a note about this page';
            const detail = withRegion ? 'Region screenshot attached\n' : result.selector ? 'Element: '+result.selector+'\n' : '';
            const context = `Preview note for ${result.address}\n${detail}${text}`;
            const previous = draft.text();
            if (previous.length + context.length + 2 > 200_000) return 'This note would make the draft too long';
            if (withRegion) {
              const cropper = form.querySelector('ui-image-cropper'), crop = cropper.crop;
              const image = cropper.querySelector('img');
              if (!crop?.width || !crop.height || !image.naturalWidth) return 'The screenshot is not ready to crop';
              try {
                if (!draft.attachScreenshot(image,crop)) return 'Remove an attachment or wait for the current image';
              } catch (error) { return error.message; }
            }
            draft((previous ? '\n\n' : '')+context,false);
            return true;
          }
        });
        layout();
      }
      panel.querySelector('[data-close]').onclick = closePanel;
      return {node:panel,layout,focusAddress:()=>input.focus(),address:()=>navigation?.address,
        empty:()=>!handle && !go.disabled, openAddress(address) { input.value = address; form.requestSubmit(); },
        destroy() {
        destroyed = true;
        visible = false;
        recording?.stop(true);
        recording = clip = undefined;
        if (handle) desktop.previewLayout(handle,null);
        handle = undefined;
        consoleView?.close();
        findView?.destroy();
        panel.remove(); size.disconnect(); changes.disconnect(); offNavigate(); offState();
        window.removeEventListener('resize',layout);
        document.removeEventListener('scroll',layout,true);
      }};
    }
    return { get preview() { return preview; }, previewButton, previewDesktop, closedPreviewTabs, showProjectServers, openProjectPreview, reopenPreviewTab };
  };
})();
