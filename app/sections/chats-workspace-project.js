/* Project windows for the Chats workspace: a brain harness session (a folder, tools, permission prompts, subagents),
   and watch-only windows on one subagent's steps. The brain holds all authority; these windows show and ask. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.workspace) return;
  const wsp = H._wsp = { list: [] };
  const esc = H.h.esc, BASE = '/api/harness/sessions', GONE = "That subagent isn't running any more.";
  const MODES = [['default', 'Ask first'], ['acceptEdits', 'Accept edits'], ['plan', 'Plan only']];
  const EFFORT = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
  const flagOf = s => ({ flag: k => k === 'thinking' ? s.thinking !== false : !!s[k] });   /* a window's switches: Thinking is on until its config says false */
  const TOOLS = ['Cursor', 'OpenCode', 'Hermes', 'Antigravity'], OWN = 'Works on its own';   /* the brain gates these on a granted folder */
  const own = b => TOOLS.includes(b);
  const carryEditsField = '<label class="ws-carry-edits"><input type="checkbox" name="carryEdits"> Copy staged and unstaged edits and new files</label>';
  function openBesideProject(id) {
    const leaf = { kind:'project', id };
    if (!H.workspace.open(leaf, 'right') && !H.workspace.open(leaf, 'down')) {
      H.workspace.open(leaf,'tab');
    }
    return H.workspace.windows().find(w => w.leaf.id === id && w.leaf.kind === 'project')?.pane;
  }
  let count = 0;
  const folder = p => String(p || '').split('/').filter(Boolean).pop() || String(p || '');
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
  const turnLabel = text => text.trim().replace(/\s+/g, ' ').slice(0, 80);
  const draftSeparator = (first,second) => first && second ? '\n\n' : '';
  const record = id => H.data.list('chats').find(c => c.id === id);
  const organizationChanged = (session, other) => !!session?.settled !== !!other?.settled ||
    session?.snoozedUntil !== other?.snoozedUntil || (session?.autoSettle === false) !== (other?.autoSettle === false) ||
    session?.worktreeSetup !== other?.worktreeSetup;
  const displayTitle = session => record(session.id)?.title || session.title;
  const isProject = id => wsp.list.some(s => s.id === id) || record(id)?.type === 'harness';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const arg = input => {
    const i = input && typeof input === 'object' ? input : {}, v = ['file_path', 'path', 'command', 'pattern', 'query', 'message'].map(k => i[k]).find(x => typeof x === 'string') ?? JSON.stringify(input ?? {});
    return v.length > 120 ? v.slice(0, 119) + '…' : v;
  };
  /* "Asked <title>", "Opened <title>"…: a row about another window focuses it, or opens it to the right.
     An open learns its window from the result; a refused one stays disabled. */
  const VERBS = { ask_session: 'Asked', open_session: 'Opened', wait_session: 'Waited for', read_session: 'Read', stop_session: 'Stopped' };
  const other = e => {
    const b = el('button', 'ws-asked', `${VERBS[e.name]} ${e.title || 'a window'}`);
    b.type = 'button'; b.dataset.id = String(e.input?.session || ''); b.disabled = !b.dataset.id;
    b.onclick = () => H.workspace.open({ kind: 'project', id: b.dataset.id }, 'right');
    return b;
  };
  const otherArg = e => e.name === 'open_session' ? `${e.input?.harness} · ${folder(e.input?.folder)}` : e.name === 'ask_session' ? arg(e.input) : '';
  /* read_session's JSON (cut at 200 characters) as "State: answer" */
  const readLine = s => {
    const st = /"state":"([^"]*)"/.exec(s), an = /"answer":"((?:[^"\\]|\\.)*)/.exec(s);
    if (!st) return s;
    let a = an ? an[1] : '';
    try { a = JSON.parse(`"${a}"`); } catch { /* cut mid-escape: as is */ }
    return cap(st[1]) + (a ? ': ' + a : '');
  };

  const imageTypes = ['image/png','image/jpeg','image/webp'];
  const imageLabel = kind => kind === 'preview' ? 'Preview screenshot' : 'Attached image';
  const draftAttachment = (data,kind) => ({data,label:imageLabel(kind),
    prompt:kind === 'preview' ? 'Inspect the attached preview screenshot.' : 'Inspect the attached image.'});
  let imageStore;
  function draftImage(key, write, value) {
    imageStore ||= new Promise((resolve,reject) => {
      if (!window.indexedDB) { reject(Error('Image storage is unavailable')); return; }
      const request = indexedDB.open('helios.workspace',1);
      request.onupgradeneeded = () => request.result.createObjectStore('images');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error('Image storage is unavailable'));
    });
    return imageStore.then(db => new Promise((resolve,reject) => {
      const tx = db.transaction('images',write ? 'readwrite' : 'readonly'), store = tx.objectStore('images');
      const request = write ? (value ? store.put(value,key) : store.delete(key)) : store.get(key);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    }));
  }
  async function draftJpeg(file) {
    if (!imageTypes.includes(file.type)) throw Error('Choose a PNG, JPEG, or WebP image');
    if (file.size > 20_000_000) throw Error('Choose an image smaller than 20 MB');
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) throw Error('Could not open that image');
    try {
      const canvas = el('canvas'), context = canvas.getContext('2d',{alpha:false});
      for (const [edge,quality] of [[1280,0.84],[1280,0.64],[960,0.68]]) {
        const scale = Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
        canvas.width = Math.max(1,Math.round(bitmap.width*scale));
        canvas.height = Math.max(1,Math.round(bitmap.height*scale));
        context.fillStyle = '#fff';
        context.fillRect(0,0,canvas.width,canvas.height);
        context.drawImage(bitmap,0,0,canvas.width,canvas.height);
        const data = canvas.toDataURL('image/jpeg',quality).split(',')[1];
        if (data?.startsWith('/9j/') && data.length<=768_000) return data;
      }
      throw Error('The image is too large to attach');
    } finally { bitmap.close(); }
  }

  function projectFilePicker(dock, input, endpoint, onInsert) {
    const menu = el('div','ws-file-mention'), status = el('p','faint'), list = el('div');
    menu.hidden = true;
    list.id = input.id + '-files';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label','Project file suggestions');
    status.setAttribute('role','status');
    menu.append(status,list);
    dock.querySelector('.comp-input').before(menu);
    input.setAttribute('aria-autocomplete','list');
    input.setAttribute('aria-controls',list.id);
    input.setAttribute('aria-expanded','false');
    let active, timer, controller, paths = [], selected = 0;
    const token = /(?:^|[\s(])@([^@\s\x60:"<>]*)$/u;
    const suffix = /^[^@\s\x60:"<>]*/u;
    function mention() {
      const pos = input.selectionStart;
      if (document.activeElement!==input || pos!==input.selectionEnd) return;
      const match = token.exec(input.value.slice(0,pos));
      if (!match || match[1].length>160) return;
      return {start:pos-match[1].length-1, end:pos+suffix.exec(input.value.slice(pos))[0].length, q:match[1]};
    }
    function hide() {
      clearTimeout(timer); controller?.abort();
      controller=undefined; active=undefined; paths=[]; selected=0;
      menu.hidden=true; list.replaceChildren(); status.textContent='';
      input.setAttribute('aria-expanded','false');
      input.removeAttribute('aria-activedescendant');
    }
    function pick(index) {
      const at=mention(), path=paths[index];
      if (!at || !path || !active || at.start!==active.start || at.q!==active.q) { hide(); return; }
      const tick = String.fromCharCode(96), value='./'+path;
      const runs = value.match(/\x60+/g) || [];
      const fence = tick.repeat(1+Math.max(0,...runs.map(run=>run.length)));
      const label = runs.length ? ' '+value+' ' : value;
      const end = input.value[at.end]===' ' ? at.end+1 : at.end;
      input.setRangeText(fence+label+fence+' ',at.start,end,'end');
      hide(); onInsert({start:at.start,end}); input.focus();
    }
    function mark(scroll = false) {
      for (const [index,option] of Array.from(list.children).entries()) option.setAttribute('aria-selected',String(index===selected));
      const option = list.children[selected];
      if (!option) return;
      input.setAttribute('aria-activedescendant',option.id);
      if (scroll) option.scrollIntoView({block:'nearest'});
    }
    async function search(at) {
      timer=undefined;
      if (!dock.isConnected || document.activeElement!==input) { hide(); return; }
      const pending = controller = new AbortController();
      const url = endpoint + '?' + new URLSearchParams({kind:'search',q:at.q});
      try {
        const response = await fetch(url, {credentials:'same-origin',cache:'no-store',headers:H.auth.headers(),signal:pending.signal});
        if (!response.ok) throw Error('Project file search unavailable');
        const result = await response.json();
        const current = mention();
        if (active!==at || !dock.isConnected || current?.start!==at.start || current.end!==at.end || current.q!==at.q) return;
        paths = Array.isArray(result.paths) ? result.paths.filter(path=>typeof path==='string'&&path.length>0&&path.length<=2048) : [];
        for (const [index,path] of paths.entries()) {
          const row = el('button',null,path);
          row.type='button'; row.tabIndex=-1; row.id=list.id+'-'+index; row.title=path;
          row.setAttribute('role','option');
          row.onpointerdown=event=>event.preventDefault();
          row.onclick=()=>pick(index);
          list.append(row);
        }
        status.textContent=paths.length ? (result.capped?'More files may match':'') :
          result.capped?'No matches in scanned files':'No matching project files';
        mark();
      } catch {
        if (active===at && !pending.signal.aborted) status.textContent='Project file search unavailable';
      } finally { if (controller===pending) controller=undefined; }
    }
    function refresh() {
      const at=mention();
      if (at && active && at.start===active.start && at.end===active.end && at.q===active.q) return;
      hide();
      if (!at) return;
      active=at; menu.hidden=false; status.textContent='Finding files…';
      input.setAttribute('aria-expanded','true');
      timer=setTimeout(()=>search(at),140);
    }
    input.addEventListener('input',refresh);
    input.addEventListener('blur',hide);
    input.addEventListener('select',()=>{if (active) refresh();});
    return {hide, key(event) {
      if (!active || event.altKey || event.shiftKey || (event.metaKey || event.ctrlKey) && event.key!=='Enter') return false;
      if (event.key==='Escape') { hide(); event.stopPropagation(); }
      else if (paths.length && ['ArrowUp','ArrowDown'].includes(event.key)) {
        selected=(selected+(event.key==='ArrowDown'?1:paths.length-1))%paths.length;
        mark(true);
      } else if (paths.length && ['Enter','Tab'].includes(event.key)) pick(selected);
      else if (event.key!=='Enter' || (!timer && !controller)) return false;
      event.preventDefault();
      return true;
    }};
  }

  /* A draft box in a dock. A failed send puts the draft back. Returns appendDraft. */
  function composer(dock, placeholder, post, history, {images = false, files, save, takesLocal, openQuote, postSteer, canSteer}) {
    const n = ++count;
    dock.innerHTML = `<div class="composer chat-compose"><div class="comp-input"><label class="sr-only" for="ws-pin-${n}">Message</label><textarea id="ws-pin-${n}" rows="1"></textarea>` +
      `<div class="ws-compose-tools"></div><div class="ws-compose-actions"><button class="round-btn send" type="button" aria-label="Send" data-tip="Send">${H.icon('arrow-up')}</button></div></div></div>`;
    const ta = dock.querySelector('textarea'), grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
    let recalled = -1, recallCaret = 0, excerpts = [], attachedImage, imageKey;
    let sendingImage = false, readingImage = false, steeringPending = false, localOnly = false, disposed = false;
    let reopeningAttachment = null;
    let previousText = '', inputRange, lastCaret = 0;
    const positions = new WeakMap();
    const updateDraft = () => { previousText=ta.value; lastCaret=ta.selectionStart; syncPositions(); grow(); save(); };
    const excerptCaret = () => document.activeElement===ta ? ta.selectionStart : Math.min(lastCaret,ta.value.length);
    ta.addEventListener('blur',()=>{ lastCaret=ta.selectionStart; });
    const filePicker = files && projectFilePicker(dock,ta,files,range=>{recalled=-1; rebaseExcerpts(range); updateDraft();});
    const tray = el('div', 'ws-excerpts'), attachment = el('div', 'ws-screenshot');
    tray.hidden = attachment.hidden = true;
    dock.querySelector('.comp-input').before(tray,attachment);
    ta.placeholder = placeholder;
    const excerptLabel = item => ({file:'File excerpt',reply:'Assistant quote'})[item.kind] || 'Terminal excerpt';
    const excerptText = item => {
      const block = item.text.split('\n').map(line => '> '+line).join('\n');
      if (item.kind === 'reply') return 'Assistant quote\n'+block+(item.comment?.trim() ? '\n\nComment: '+item.comment.trim() : '');
      return excerptLabel(item)+' from '+item.name+'\n'+block;
    };
    function formatDraft(text,items) {
      const at = item => item.at ?? text.length;
      const parts = [];
      let offset = 0;
      for (const item of [...items].sort((a,b)=>at(a)-at(b))) {
        const next=at(item);
        if (next>offset) parts.push(text.slice(offset,next));
        parts.push(excerptText(item));
        offset=next;
      }
      if (offset<text.length) parts.push(text.slice(offset));
      return parts.join('\n\n');
    }
    const draftText = () => formatDraft(ta.value,excerpts);
    function rebaseExcerpts(range) {
      const next=ta.value, before=previousText, delta=next.length-before.length;
      if (next===before || !excerpts.some(item=>item.at!==undefined)) return;
      let {start,end}=range || {};
      if (start===end && delta<0) {
        if (range?.type?.endsWith('Backward')) start+=delta;
        else if (range?.type?.endsWith('Forward')) end-=delta;
      }
      if (!(start>=0 && end>=start && end<=before.length && end+delta>=start && before.slice(0,start)===next.slice(0,start) &&
          before.slice(end)===next.slice(end+delta))) {
        start=0;
        while (start<before.length && before[start]===next[start]) start++;
        end=before.length;
        while (end>start && end+delta>start && before[end-1]===next[end+delta-1]) end--;
      }
      for (const item of excerpts) {
        if (item.at>start) item.at=item.at>=end ? item.at+delta : start;
      }
    }
    function syncPositions() {
      for (const item of excerpts) {
        const position=positions.get(item);
        position.textContent=item.at===undefined || item.at===ta.value.length ? 'End of message'
          : 'Line '+ta.value.slice(0,item.at).split('\n').length;
      }
    }
    function shiftedExcerpts(items,offset) {
      return items.map(item=>item.at===undefined ? item : {...item,at:item.at+offset});
    }
    function clear() {
      filePicker?.hide();
      recalled = -1; inputRange=undefined; ta.value = ''; localOnly = false; excerpts = []; tray.replaceChildren(); tray.hidden = true; updateDraft();
    }
    function addExcerpt(excerpt) {
      const row = el('div', 'ws-excerpt');
      const label = excerptLabel(excerpt);
      const quote = excerpt.kind === 'reply';
      const title = el('button', 'btn sm', label+' · '+excerpt.name);
      const remove = el('button', 'btn sm', 'Remove');
      const preview = el('pre', 'ws-excerpt-preview', excerpt.text);
      title.type = remove.type = 'button';
      const position = el('span','faint'), place = el('button','btn sm','Move to cursor');
      positions.set(excerpt,position);
      place.type = 'button';
      place.setAttribute('aria-label','Move '+label.toLowerCase()+' to cursor');
      place.onclick = () => {
        const before=excerpt.at;
        excerpt.at=excerptCaret();
        if (draftText().length>200_000) { excerpt.at=before; H.toast('This draft is too long to move the excerpt.'); return; }
        syncPositions(); save(); ta.focus();
      };
      preview.hidden = true;
      const togglePreview = () => { preview.hidden = !preview.hidden; title.setAttribute('aria-expanded', String(!preview.hidden)); };
      if (quote) {
        title.title = 'Jump to quoted reply';
        title.onclick = () => { if (!openQuote?.(excerpt.source)) togglePreview(); };
      } else {
        title.setAttribute('aria-expanded', 'false');
        title.onclick = togglePreview;
      }
      remove.setAttribute('aria-label', 'Remove '+label.toLowerCase()+(quote ? '' : ' from '+excerpt.name));
      remove.onclick = () => {
        excerpts = excerpts.filter(item => item !== excerpt);
        row.remove(); tray.hidden = !excerpts.length; save(); ta.focus();
      };
      row.append(title,position,place);
      if (quote) {
        const edit = el('button','btn sm',excerpt.comment ? 'Edit comment' : 'Add comment');
        const comment = el('input','input ws-quote-comment');
        edit.type = 'button';
        comment.type = 'text';
        comment.maxLength = 4000;
        comment.value = excerpt.comment || '';
        comment.hidden = !comment.value;
        comment.setAttribute('aria-label','Quote comment');
        const syncComment = () => {
          edit.textContent = excerpt.comment ? 'Edit comment' : 'Add comment';
          edit.setAttribute('aria-label',excerpt.comment ? 'Edit quote comment' : 'Add quote comment');
          edit.setAttribute('aria-expanded',String(!comment.hidden));
        };
        syncComment();
        edit.onclick = () => { comment.hidden = !comment.hidden; syncComment(); if (!comment.hidden) comment.focus(); };
        comment.oninput = () => { excerpt.comment = comment.value; syncComment(); save(); };
        row.append(edit,remove,comment,preview);
      } else row.append(remove,preview);
      excerpts.push(excerpt);
      tray.append(row);
      tray.hidden = false;
      recalled = -1;
    }
    function attachExcerpt(excerpt) {
      if (ta.value) excerpt.at=excerptCaret();
      if (formatDraft(ta.value,[...excerpts,excerpt]).length > 200_000) return false;
      addExcerpt(excerpt);
      syncPositions();
      save();
      return true;
    }
    function showAttachment(value) {
      if (imageKey) draftImage(imageKey,true).catch(() => {});
      let written;
      if (value) {
        imageKey = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
        const key = imageKey;
        written = draftImage(key,true,value).then(()=>imageKey===key,() => {
          if (key === imageKey) H.toast('This image could not be saved for recovery');
          return false;
        });
      } else imageKey = undefined;
      renderAttachment(value);
      save(true);
      return written;
    }
    function renderAttachment(value) {
      attachedImage = value;
      attachment.replaceChildren();
      attachment.hidden = !value;
      if (!value) return;
      const image = el('img'), remove = el('button','btn sm','Remove');
      image.alt = value.label;
      image.src = 'data:image/jpeg;base64,' + value.data;
      remove.type = 'button';
      remove.setAttribute('aria-label','Remove ' + value.label.toLowerCase());
      remove.onclick = () => { showAttachment(); ta.focus(); };
      attachment.append(image,el('span',null,value.label),remove);
      recalled = -1;
    }
    function send(steering = false) {
      if (sendingImage || steeringPending) return;
      if (readingImage) { H.toast('Wait for the image to finish loading'); return; }
      const text = draftText().trim() || attachedImage?.prompt || '';
      if (!text) { ta.focus(); return; }
      if (text.length > 200_000) { H.toast('This draft is too long to send.'); return; }
      const privateDraft=localOnly || excerpts.some(item => item.localOnly);
      if (steering && attachedImage) { H.toast('Send the image as a separate message.'); return; }
      if (steering) {
        const revision=JSON.stringify([ta.value,excerpts,localOnly]);
        steeringPending=true;
        sendButton.disabled=true;
        postSteer(text,privateDraft).then(()=>{
          if (!disposed && !attachedImage && JSON.stringify([ta.value,excerpts,localOnly])===revision) clear();
        },e=>{ if (!disposed) H.toast(e.message); }).finally(()=>{
          steeringPending=false;
          sendButton.disabled=false;
        });
        return;
      }
      if (privateDraft && !takesLocal()) { H.toast('This draft contains local-only data. Choose a local model to send it.'); return; }
      const pendingText = ta.value, pendingExcerpts = excerpts, pendingImage = attachedImage, pendingLocal = localOnly;
      sendingImage = !!pendingImage;
      clear();
      showAttachment();
      post(text,pendingImage?.data,privateDraft).catch(e => {
        if (disposed) return;
        H.toast(e.message);
        if (pendingImage) showAttachment(pendingImage);
        const separator=draftSeparator(pendingText,ta.value);
        if (pendingExcerpts.length || excerpts.length) {
          const laterExcerpts = shiftedExcerpts(excerpts,pendingText.length+separator.length);
          excerpts = [];
          tray.replaceChildren();
          for (const excerpt of pendingExcerpts) addExcerpt(excerpt);
          for (const excerpt of laterExcerpts) addExcerpt(excerpt);
        }
        ta.value = pendingText+separator+ta.value;
        localOnly ||= pendingLocal;
        updateDraft();
      }).finally(() => { if (pendingImage) sendingImage = false; });
    }
    ta.addEventListener('beforeinput',event=>{
      inputRange={start:ta.selectionStart,end:ta.selectionEnd,type:event.inputType};
    });
    ta.addEventListener('input', () => {
      recalled = -1;
      if (!ta.value) localOnly = false;
      rebaseExcerpts(inputRange);
      inputRange=undefined;
      updateDraft();
    });
    ta.addEventListener('focus', grow);
    const steerDraft = () => send(true);
    ta.addEventListener('keydown', e => {
      const alternate = canSteer?.() ? steerDraft : undefined;
      if (e.isComposing || e.defaultPrevented || filePicker?.key(e) || H.chatKeys.handle(e,send,alternate)) return;
      if (!history || e.altKey || e.shiftKey || e.metaKey || e.ctrlKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const up = e.key === 'ArrowUp';
      if (recalled === -1 && (!up || ta.value || excerpts.length || attachedImage)) return;
      const caret = ta.selectionStart;
      if (caret !== ta.selectionEnd || caret !== recallCaret && caret !== (up ? 0 : ta.value.length)) return;
      const prompts = history();
      const next = recalled === -1 ? prompts.length - 1 : recalled + (up ? -1 : 1);
      if (!prompts.length) return;
      e.preventDefault();
      if (next < 0) return;
      recalled = next < prompts.length ? next : -1;
      ta.value = prompts[recalled] || '';
      recallCaret = up ? 0 : ta.value.length;
      ta.setSelectionRange(recallCaret, recallCaret);
      updateDraft();
    });
    const sendButton = dock.querySelector('.send');
    sendButton.addEventListener('click', () => send());
    function canAttach() {
      if (readingImage || sendingImage) H.toast('Wait for the current image');
      else if (attachedImage) H.toast('Remove the attached image before adding another');
      else return true;
      return false;
    }
    if (images) {
      const picker = el('input'), button = el('button','round-btn');
      picker.type = 'file'; picker.accept = imageTypes.join(','); picker.hidden = true;
      button.type = 'button'; button.innerHTML = H.icon('upload');
      button.setAttribute('aria-label','Attach image'); button.dataset.tip = 'Attach image';
      sendButton.before(picker,button);
      button.onclick = () => { if (canAttach()) picker.click(); };
      async function attachFiles(files) {
        if (!canAttach()) return;
        if (files.length!==1) { H.toast('Attach one image at a time'); return; }
        readingImage = true;
        try {
          const data = await draftJpeg(files[0]);
          if (dock.isConnected) {
            showAttachment(draftAttachment(data,'attachment'));
            ta.focus();
          }
        } catch (error) { if (dock.isConnected) H.toast(error.message); }
        finally { readingImage = false; }
      }
      picker.onchange = () => {
        if (picker.files.length) void attachFiles(picker.files);
        picker.value = '';
      };
      ta.addEventListener('paste',event => {
        const clipboard = event.clipboardData;
        if (!clipboard?.files.length) return;
        if (!clipboard.getData('text/plain')) event.preventDefault();
        void attachFiles(clipboard.files);
      });
      dock.addEventListener('dragover',event => {
        if (!event.dataTransfer?.types.includes('Files')) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
      });
      dock.addEventListener('drop',event => {
        const transfer = event.dataTransfer;
        if (!transfer?.types.includes('Files')) return;
        event.preventDefault();
        if (transfer.files.length) void attachFiles(transfer.files);
      });
    }
    function readExcerpts(items, text) {
      const restored = [];
      for (const item of Array.isArray(items) ? items : []) {
        if (typeof item?.name !== 'string' || typeof item.text !== 'string') continue;
        const position=Number.isSafeInteger(item.at) && item.at>=0 && item.at<=text.length ? {at:item.at} : {};
        if (item.kind === 'reply' && Number.isSafeInteger(item.source) && item.source > 0) {
          restored.push({kind:'reply',name:item.name,text:item.text,source:item.source,...position,
            comment:typeof item.comment === 'string' ? item.comment.slice(0,4000) : '',localOnly:item.localOnly === true});
        } else if (item.kind !== 'reply') restored.push({name:item.name,text:item.text,...position,...(item.kind==='file'?{kind:'file'}:{})});
      }
      return restored;
    }
    const append = (text, focus = true) => { recalled = -1; ta.value += text; updateDraft(); if (focus) ta.focus(); };
    return Object.assign(append, { text:draftText, steer:steerDraft, markLocal() { localOnly = true; }, save(mode) {
      if (!ta.value && !excerpts.length && !imageKey && !reopeningAttachment) return;
      if (mode === 'closed') {
        const attachment = attachedImage || reopeningAttachment || (imageKey ? draftImage(imageKey,false).catch(()=>null) : null);
        return {draft:ta.value,excerpts,localOnly,attachment};
      }
      return {draft: ta.value, excerpts, localOnly, imageKey};
    }, hasStash() { return !!(draftText().trim() || imageKey); }, stash() {
      if (readingImage) throw Error('Wait for the current image');
      const image = attachedImage && {data:attachedImage.data,kind:attachedImage.label===imageLabel('preview')?'preview':'attachment'};
      return {text:ta.value,...(excerpts.length ? {excerpts:excerpts.map(item=>({...item}))} : {}),
        ...(localOnly ? {localOnly:true} : {}),...(image ? {image} : {})};
    }, clearStash(revision) {
      if (readingImage || JSON.stringify(this.stash()) !== revision) return;
      clear();
      if (attachedImage) showAttachment();
    }, async restoreStash(entry, focus) {
      const separator=draftSeparator(ta.value,entry.text);
      const items = shiftedExcerpts(readExcerpts(entry.excerpts,entry.text),ta.value.length+separator.length);
      const text = ta.value+separator+entry.text;
      if (formatDraft(text,[...excerpts,...items]).length > 200_000) throw Error('The restored prompt would make this draft too long.');
      if (entry.image && !canAttach()) return false;
      for (const item of items) addExcerpt(item);
      localOnly ||= entry.localOnly === true;
      ta.value = text;
      recalled = -1;
      updateDraft();
      if (focus) ta.focus();
      return entry.image ? showAttachment(draftAttachment(entry.image.data,entry.image.kind)) : true;
    }, restore(saved) {
      if (typeof saved.draft === 'string') ta.value = saved.draft;
      localOnly = saved.localOnly === true;
      for (const item of readExcerpts(saved.excerpts,ta.value)) addExcerpt(item);
      previousText=ta.value;
      lastCaret=ta.value.length;
      syncPositions();
      if (ta.value) requestAnimationFrame(grow);
      if (images && saved.attachment) {
        readingImage = true;
        reopeningAttachment = Promise.resolve(saved.attachment);
        reopeningAttachment.then(value=>{
          reopeningAttachment = null;
          if (disposed) return;
          readingImage = false;
          if (value) showAttachment(value);
        });
      } else if (images && typeof saved.imageKey === 'string') {
        const key = imageKey = saved.imageKey;
        readingImage = true;
        draftImage(key,false).catch(() => null).then(value => {
          if (key !== imageKey) return;
          readingImage = false;
          if (value) renderAttachment(value);
          else { imageKey = undefined; save(); }
        });
      }
    }, dispose() {
      disposed = true;
      if (imageKey) draftImage(imageKey,true).catch(() => {});
      imageKey = undefined;
    }, attachScreenshot(data) {
      if (!canAttach()) return;
      showAttachment(draftAttachment(data,'preview'));
      ta.focus();
    }, attachTerminal({name,text}) {
      return attachExcerpt({name,text});
    }, attachFile({name,text}) {
      return attachExcerpt({kind:'file',name,text});
    }, attachQuote({source,text,localOnly}) {
      return attachExcerpt({kind:'reply',name:turnLabel(text),source,text,localOnly});
    } });
  }

  function installPromptStash(dock, id, appendDraft) {
    const url = `${BASE}/${id}/stashes`, ta = dock.querySelector('textarea');
    const button = el('button', 'round-btn');
    button.type = 'button';
    button.innerHTML = H.icon('archive');
    button.setAttribute('aria-label', 'Saved prompts');
    button.setAttribute('aria-haspopup', 'dialog');
    button.dataset.tip = 'Saved prompts';
    dock.querySelector('.send').before(button);
    let busy = false;
    async function run(action) {
      if (busy) return;
      busy = true;
      try { await action(); }
      catch (error) { H.toast(error.message); }
      finally { busy = false; }
    }
    async function save() {
      if (!appendDraft.hasStash()) return;
      const draft = appendDraft.stash(), revision = JSON.stringify(draft);
      await H.call('POST', url, draft);
      if (ta.isConnected) appendDraft.clearStash(revision);
      H.toast('Prompt saved');
    }
    async function restore(entry, dialog) {
      const target = url + '/' + entry.id;
      const saved = entry.imageKind ? await H.call('GET', target) : entry;
      if (!ta.isConnected || (dialog && !dialog.open)) return;
      if (!await appendDraft.restoreStash(saved, !dialog)) return;
      if (dialog) {
        dialog.addEventListener('close', () => ta.focus(), { once: true });
        dialog.close();
      }
      try { await H.call('POST', target, {}); }
      catch { H.toast('Prompt restored. The saved copy could not be removed.'); }
    }
    async function show(quick = false) {
      if (quick && appendDraft.hasStash()) { await save(); return; }
      const entries = await H.call('GET', url);
      if (!button.isConnected || !button.closest('.ws-win')?.classList.contains('focus')) return;
      if (quick && entries.length === 1) { await restore(entries[0]); return; }
      H.openDialog({
        title: 'Saved prompts', submit: 'Close',
        fields: '<div class="ws-stash-list"></div>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden = true;
          const list = dialog.querySelector('.ws-stash-list');
          if (appendDraft.hasStash()) {
            const action = el('button', 'btn sm', 'Save current draft');
            action.type = 'button';
            action.onclick = () => run(async () => { await save(); dialog.close(); });
            list.appendChild(action);
          }
          if (!entries.length) list.appendChild(el('p', 'faint', 'No saved prompts'));
          for (const entry of entries) {
            const row = el('div', 'ws-stash-entry');
            const label = turnLabel(entry.text) || turnLabel(entry.excerpts?.[0]?.name || '') || (entry.imageKind && imageLabel(entry.imageKind));
            const actions = el('div', 'ws-stash-actions');
            const use = el('button', 'btn sm', 'Restore');
            use.type = 'button';
            use.setAttribute('aria-label', 'Restore ' + label);
            use.onclick = () => run(() => restore(entry, dialog));
            const remove = el('button', 'btn sm', 'Remove');
            remove.type = 'button';
            remove.setAttribute('aria-label', 'Remove ' + label);
            remove.onclick = () => {
              remove.textContent = 'Confirm removal';
              remove.setAttribute('aria-label', 'Confirm removal of ' + label);
              remove.onclick = () => run(async () => {
                await H.call('POST', url + '/' + entry.id, {});
                row.remove();
                if (!list.querySelector('.ws-stash-entry')) list.appendChild(el('p', 'faint', 'No saved prompts'));
                dialog.querySelector('[type=submit]').focus();
              });
            };
            actions.append(use, remove);
            row.append(el('p', null, label), actions);
            list.appendChild(row);
          }
        },
        onSubmit: () => true
      });
    }
    button.onclick = () => run(() => show());
    dock.addEventListener('keydown', e => {
      if (e.isComposing || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (!e.repeat) void run(() => show(true));
    });
  }

  /* replay then follow a session's events, every window's over one connection (H.mux) */
  let mux = null;
  function follow(id, onEvent, gone) {
    mux = mux || H.mux(BASE.replace('/sessions', '/events'), 's');
    const stop = mux.follow(id, 0, (event, e) => { if (event === 'gone') gone(); else onEvent(e); });
    return { reconnect: () => mux.reconnect(), stop };
  }

  /* one log's rows, shared by project and subagent windows; every model and tool string goes in as text */
  function writer(log, inlineDiffs = true) {
    const tools = new Map();
    const w = {
      stick(fn) { const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80; fn(); if (near) log.scrollTop = log.scrollHeight; },
      add: n => { log.appendChild(n); return n; },
      /* label replaces the turn's "You" or "Helios" ("From <title>", "Task", a subagent's role); CSS shows it as text */
      /* Helios's and a subagent's words render as Markdown (H.markdown builds nodes, never HTML); Daniel's and "From" turns stay text */
      entry(role, text, label) {
        const n = el('div', 'entry ' + role);
        if (role === 'ai') { n.dataset.wsReply = ''; H.markdown(n, text, true); } else n.appendChild(el('p', null, text));
        if (label) n.dataset.label = label;
        return w.add(n);
      },
      say: (reply, v) => H.markdown(reply, reply._md + v),
      line: (text, cls) => w.add(el('p', 'ws-line' + (cls ? ' ' + cls : ''), text)),
      tool(e) {
        const row = el('div', 'ws-tool'), head = el('div', 'ws-tool-h');
        const talk = VERBS[e.name];
        head.append(talk ? other(e) : el('b', null, e.name), el('span', 'ws-arg', talk ? otherArg(e) : arg(e.input)), el('span', 'ws-sum faint'));
        row.appendChild(head); row.dataset.name = e.name; tools.set(e.turnId + ':' + e.id, row);
        return w.add(row);
      },
      result(e) {
        const row = tools.get(e.turnId + ':' + e.id);
        if (!row) return;
        const name = row.dataset.name, b = row.querySelector('.ws-asked');
        if (b && e.session) { b.dataset.id = e.session; b.disabled = false; }
        row.querySelector('.ws-sum').textContent = e.ok && name === 'open_session' ? 'Started' : e.ok && name === 'read_session' ? readLine(e.summary) : e.summary || (e.ok ? 'Done' : 'Failed');
        row.classList.toggle('fail', !e.ok);
        if (e.diff && (inlineDiffs || !e.ok)) { const d = el('details', 'ws-diff'); d.append(el('summary', null, 'Changes'), el('pre', null, e.diff)); row.appendChild(d); }
      }
    };
    return w;
  }

  function patchView(patch, markRows) {
    const pre = el('pre');
    const lines = patch.split('\n', 3001);
    if (lines.length > 3000) { pre.textContent = patch; return pre; }
    let inHunk = false;
    for (const [i, line] of lines.entries()) {
      if (i) pre.append('\n');
      if (line.startsWith('diff --git ')) inHunk = false;
      if (line.startsWith('@@')) {
        inHunk = true;
        pre.append(el('span', 'ws-patch-hunk', line));
      } else if (inHunk && /^[+-]/.test(line)) {
        const row = el('span',line[0]==='+'?'ws-patch-add':'ws-patch-remove',line);
        if (markRows) row.dataset.patchRow = i;
        pre.append(row);
      } else pre.append(line);
    }
    return pre;
  }

  function downloadPatch(container, patch, filename) {
    const url = URL.createObjectURL(new Blob([patch], { type: 'text/x-diff;charset=utf-8' }));
    const link = el('a');
    link.href = url;
    link.download = filename;
    container.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function patchCard(patch, path, suffix, { source, addDraft, downloadable = true, markRows = false, hunkAction }) {
    const card = el('div', 'ws-patch-card'), pre = patchView(patch,markRows);
    const actions = el('div', 'ws-patch-actions');
    const copy = el('button', 'btn sm', 'Copy patch');
    copy.type = 'button';
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(patch);
        H.toast('Patch copied');
      } catch {
        const selection = window.getSelection();
        if (!selection) { H.toast('Could not copy the patch'); return; }
        const range = document.createRange();
        range.selectNodeContents(pre);
        selection.removeAllRanges();
        selection.addRange(range);
        H.toast('Patch selected. Use your copy shortcut.');
      }
    };
    actions.append(copy);
    if (downloadable) {
      const download = el('button', 'btn sm', 'Download patch');
      download.type = 'button';
      download.onclick = () => {
        const name = (path?.split('/').pop() || '').replace(/[^a-z0-9_.-]/gi, '-').replace(/^[.-]+/, '').slice(0, 80) || 'changes';
        downloadPatch(card, patch, `${name}${suffix ? '-' + suffix : ''}.patch`);
      };
      actions.append(download);
    }
    const boundaries = [...patch.matchAll(/^(?:diff --git |@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@)[^\n]*/gm)];
    const hunks = boundaries.flatMap((row, i) => row[0].startsWith('@@') ? [{
      header: row[0], start: row.index, end: boundaries[i + 1]?.index ?? patch.length
    }] : []);
    if (hunks.length && (addDraft || hunkAction)) {
      const pick = el('select', 'input ws-patch-pick');
      pick.setAttribute('aria-label', 'Diff hunk');
      pick.hidden = hunks.length === 1;
      for (const [i, hunk] of hunks.entries()) {
        const option = el('option', null, hunk.header);
        option.value = i;
        pick.append(option);
      }
      actions.append(pick);
      if (hunkAction) {
        const button = el('button', 'btn sm', hunkAction.label);
        button.type = 'button';
        button.dataset.indexAction = hunkAction.action;
        button.disabled = hunkAction.busy();
        button.onclick = () => hunkAction.run(pick.selectedIndex, button);
        actions.append(button);
      }
      if (addDraft) {
        const ask = el('button', 'btn sm', 'Ask Helios about this change');
        ask.type = 'button';
        ask.onclick = () => {
          const hunk = hunks[pick.selectedIndex];
          const end = Math.min(hunk.end, hunk.start + 12_000);
          const excerpt = patch.slice(hunk.start, end).replace(/\n$/, '').split('\n').map(line => '> ' + line).join('\n');
          addDraft(`${source}${path ? ' in ' + JSON.stringify(path) : ''}:\n${excerpt}${end < hunk.end ? '\n> [Excerpt truncated]' : ''}`);
        };
        actions.append(ask);
      }
    }
    card.append(pre, actions);
    return card;
  }

  function commitLink(anchor) {
    let url;
    try { url = new URL(anchor.href); } catch { return; }
    if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return;
    const route = {
      'github.com': /^\/[\w.-]+\/[\w.-]+\/commit\/[a-f0-9]{7,64}\/?$/i,
      'gitlab.com': /^\/(?:[\w.-]+\/)+[\w.-]+\/-\/commit\/[a-f0-9]{7,64}\/?$/i,
      'bitbucket.org': /^\/[\w.-]+\/[\w.-]+\/commits\/[a-f0-9]{7,64}\/?$/i
    };
    if (Object.hasOwn(route, url.hostname) && route[url.hostname].test(url.pathname)) return url.origin + url.pathname;
  }

  function pullLocation(value) {
    const url = URL.parse(value);
    if (url?.origin !== 'https://github.com' || url.username || url.password) return;
    const route = /^(\/[a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100}\/pull\/[1-9][0-9]{0,9})(?:\/(files|commits|checks)(?:\/([a-f0-9]{40}))?)?\/?$/i.exec(url.pathname);
    if (!route || route[3] && route[2].toLowerCase() !== 'commits') return;
    const link = url.origin + route[1].toLowerCase();
    let section = route[2]?.toLowerCase() || '', anchor;
    const file = /^#diff-([a-f0-9]{64})(?:([LR])([1-9]\d{0,8})(?:\2([1-9]\d{0,8}))?)?$/i.exec(url.hash);
    const activity = /^#(issuecomment-|pullrequestreview-|discussion_r)([1-9]\d{0,15})$/.exec(url.hash);
    const check = url.searchParams.get('check_run_id');
    if (route[3]) anchor = {id:route[3].toLowerCase()};
    else if (file) {
      section = 'files';
      anchor = {hash:file[1].toLowerCase(),side:file[2]?.toUpperCase()==='L'?'left':'right',line:Number(file[3]),end:Number(file[4]||file[3])};
    } else if (activity) {
      section = 'activity';
      anchor = {id:activity[1]+activity[2]};
    } else if (section==='checks' && /^[1-9]\d{0,15}$/.test(check)) anchor = {id:check};
    return {link,section,anchor,href:url.href};
  }

  function openProjectFiles(id, attachFile, focusDraft, initialMode) {
    const endpoint = BASE + '/' + id + '/files';
    const read = query => H.call('GET',endpoint + '?' + new URLSearchParams(query));
    return H.openDialog({
      title:'Project files', submit:'Close',
      fields:'<div class="ws-file-browser"><div class="ws-file-search" role="search" aria-label="Project file search">' +
        '<input class="input" type="search" aria-label="Search project files" placeholder="Search this checkout…" maxlength="256" autocomplete="off" spellcheck="false">' +
        '<select class="input" aria-label="Search in"><option value="search">Filenames</option><option value="content">Contents</option></select></div>' +
        '<div class="ws-file-toolbar"><nav aria-label="Project folders"></nav>' +
        '<button type="button" class="btn sm" data-refresh>Refresh</button></div><div class="ws-file-columns">' +
        '<div><p class="faint" role="status" data-directory></p><div class="ws-file-list"></div>' +
        '<div class="ws-file-pages" hidden><button type="button" class="btn sm">Previous files</button>' +
        '<button type="button" class="btn sm">Next files</button></div></div>' +
        '<section class="ws-file-preview" aria-label="File preview"><h3></h3>' +
        (window.heliosDesktop?.openProjectFile
          ? '<div class="ws-file-actions" hidden><button type="button" class="btn sm" data-open-file="vscode">Open in VS Code</button>' +
            '<button type="button" class="btn sm" data-open-file="cursor">Open in Cursor</button>' +
            '<button type="button" class="btn sm" data-open-file="finder">Reveal in Finder</button></div>' +
            '<p class="faint" role="status" data-open-file-status hidden></p>'
          : '') +
        '<p class="faint" role="status" data-file-status>Choose a file to preview</p><pre tabindex="0" hidden></pre>' +
        '<div class="ws-file-range" hidden><label>First line <input class="input" type="number" min="1" step="1"></label>' +
        '<label>Last line <input class="input" type="number" min="1" step="1"></label>' +
        '<button type="button" class="btn sm">Add lines to draft</button><p class="faint" role="status"></p></div></section></div></div>',
      init(dialog) {
        dialog.classList.add('ws-file-dialog');
        dialog.querySelector('[data-cancel]').hidden = true;
        const nav=dialog.querySelector('nav'), listing=dialog.querySelector('.ws-file-list'), paging=dialog.querySelector('.ws-file-pages');
        const [previous,next]=paging.children, directoryStatus=dialog.querySelector('[data-directory]');
        const preview=dialog.querySelector('.ws-file-preview'), heading=preview.querySelector('h3'), note=preview.querySelector('[data-file-status]'), text=preview.querySelector('pre');
        const actions=preview.querySelector('.ws-file-actions'), launchStatus=preview.querySelector('[data-open-file-status]');
        const range=preview.querySelector('.ws-file-range'), [firstLine,lastLine]=range.querySelectorAll('input');
        const addLines=range.querySelector('button'), rangeStatus=range.querySelector('[role=status]');
        const queryInput=dialog.querySelector('input[type=search]'), mode=dialog.querySelector('[aria-label="Search in"]');
        mode.value=initialMode;
        let path='.', offset=0, directoryRequest=0, fileRequest=0, timer, searchRequest, selectedFile;
        function selectFile(value) {
          selectedFile=value;
          range.hidden=!value?.lines?.length;
          rangeStatus.textContent='';
          if (actions) actions.hidden=!value;
          if (launchStatus) { launchStatus.textContent=''; launchStatus.hidden=true; }
          if (!range.hidden) {
            const last=value.lines.length, line=Math.max(1,Math.min(value.line||1,last));
            firstLine.max=lastLine.max=String(last);
            firstLine.value=lastLine.value=String(line);
          }
        }
        addLines.onclick=()=>{
          const start=firstLine.valueAsNumber, end=lastLine.valueAsNumber, current=selectedFile;
          if (range.hidden || !current || !Number.isInteger(start) || !Number.isInteger(end) || start<1 || start>end || end>current.lines.length) {
            rangeStatus.textContent='Choose a line range within this preview.';
            return;
          }
          const name='./'+current.file+':'+start+(start===end?'':'–'+end);
          if (!attachFile({name,text:current.lines.slice(start-1,end).join('\n')})) {
            rangeStatus.textContent='This excerpt could not fit in the current draft.';
            return;
          }
          dialog.addEventListener('close',focusDraft,{once:true});
          dialog.close();
        };
        for (const input of [firstLine,lastLine]) input.onkeydown=event=>{
          if (event.key==='Enter' && !event.isComposing) { event.preventDefault(); addLines.click(); }
        };
        function selectedLines() {
          if (range.hidden) return;
          const selection=window.getSelection(), picked=selection?.rangeCount && selection.getRangeAt(0);
          if (!picked || picked.collapsed || !text.contains(picked.startContainer) || !text.contains(picked.endContainer)) return;
          const prefix=document.createRange();
          prefix.selectNodeContents(text);
          prefix.setEnd(picked.startContainer,picked.startOffset);
          const start=prefix.toString().split('\n').length;
          prefix.setEnd(picked.endContainer,picked.endOffset);
          const endText=prefix.toString(), end=endText.split('\n').length-(endText.endsWith('\n')?1:0);
          firstLine.value=String(Math.min(firstLine.max,start));
          lastLine.value=String(Math.min(lastLine.max,Math.max(start,end)));
        }
        text.addEventListener('pointerup',selectedLines);
        text.addEventListener('keyup',selectedLines);
        for (const launch of actions?.querySelectorAll('button') || []) launch.onclick=async()=>{
          const current=selectedFile, target=launch.dataset.openFile;
          if (!current) return;
          launch.disabled=true;
          const result=await window.heliosDesktop.openProjectFile(id,target,current.file,target==='finder'?undefined:current.line).catch(()=>null);
          launch.disabled=false;
          if (current!==selectedFile || !dialog.open) return;
          launchStatus.hidden=!!result?.ok;
          launchStatus.textContent=result?.ok?'':result?.error || 'Could not open this project file';
        };
        function resetPreview() {
          fileRequest++;
          selectFile();
          heading.textContent='';
          note.textContent='Choose a file to preview';
          text.textContent='';
          text.hidden=true;
        }
        async function showFile(file,button,line) {
          const current=++fileRequest;
          selectFile();
          for (const row of listing.children) row.removeAttribute('aria-current');
          button.setAttribute('aria-current','true');
          heading.textContent=file;
          text.textContent='';
          text.hidden=true;
          note.textContent='Loading preview…';
          try {
            const result=await read({kind:'file',path:file});
            if (!dialog.open || current!==fileRequest) return;
            let lines=[];
            if (!result.binary && result.text) {
              lines=result.text.split('\n').map(line=>line.replace(/\r$/,''));
              if (result.truncated || !lines.at(-1)) lines.pop();
            }
            selectFile({file,line,lines});
            note.textContent=result.binary?'Preview unavailable for binary files':result.truncated?'Showing the first 128 KiB':result.text?'':'Empty file';
            if (!result.binary && result.text) {
              text.textContent=result.text;
              text.hidden=false;
              if (line) {
                const lines=result.text.split('\n');
                if (line<=lines.length) {
                  const mark=el('mark','ws-file-match',lines[line-1]);
                  const before=line===1?'':lines.slice(0,line-1).join('\n')+'\n';
                  const after=line<lines.length?'\n'+lines.slice(line).join('\n'):'';
                  text.replaceChildren(before,mark,after);
                  note.textContent='Line '+line+(result.truncated?' · Showing the first 128 KiB':'');
                  mark.scrollIntoView({block:'center',inline:'nearest'});
                }
              }
            }
          } catch (error) { if (dialog.open && current===fileRequest) note.textContent=error.message; }
        }
        function renderBreadcrumbs() {
          nav.replaceChildren();
          const parts=path==='.'?[]:path.split('/');
          for (const [index,name] of ['Project',...parts].entries()) {
            const crumb=el('button','btn sm',name);
            crumb.type='button';
            if (index===parts.length) crumb.setAttribute('aria-current','location');
            crumb.onclick=()=>load(parts.slice(0,index).join('/')||'.');
            nav.append(crumb);
          }
        }
        async function load(folder, start=0) {
          clearTimeout(timer); searchRequest?.abort();
          queryInput.value='';
          const current=++directoryRequest;
          path=folder; offset=start;
          renderBreadcrumbs();
          resetPreview();
          listing.replaceChildren();
          paging.hidden=true;
          directoryStatus.textContent='Reading folder…';
          try {
            const result=await read({kind:'directory',path:folder,offset:start});
            if (!dialog.open || current!==directoryRequest) return;
            for (const entry of result.entries) {
              const row=el('button','btn sm',entry.name);
              row.type='button';
              row.prepend(el('span','ws-file-icon',entry.kind==='directory'?'▸':''));
              row.firstChild.setAttribute('aria-hidden','true');
              if(entry.kind==='directory') {
                row.setAttribute('aria-label','Open folder '+entry.name);
                row.onclick=()=>load(folder==='.'?entry.name:folder+'/'+entry.name);
              } else row.onclick=()=>showFile(folder==='.'?entry.name:folder+'/'+entry.name,row);
              listing.append(row);
            }
            directoryStatus.textContent=result.capped?'Directory scan stopped after 10,000 entries':result.entries.length?'':'No browsable files in this folder';
            paging.hidden=!result.more&&!start;
            previous.disabled=!start;
            next.disabled=!result.more;
          } catch (error) { if (dialog.open && current===directoryRequest) directoryStatus.textContent=error.message; }
        }
        function search(delay=150) {
          clearTimeout(timer);
          searchRequest?.abort();
          const q=queryInput.value.trim(), kind=mode.value;
          if (!q) { void load(path,offset); return; }
          const current=++directoryRequest, byLine=kind==='content';
          resetPreview(); listing.replaceChildren(); paging.hidden=true;
          directoryStatus.textContent='Searching project files…';
          timer=setTimeout(async()=>{
            const controller=searchRequest=new AbortController();
            const active=()=>dialog.open && !dialog.inert && current===directoryRequest;
            try {
              const response=await fetch(endpoint,{
                method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
                headers:{'content-type':'application/json',...H.auth.headers()},body:JSON.stringify({kind,q})
              });
              if (!response.ok) throw Error('Project file search unavailable');
              const result=await response.json();
              if (!active()) return;
              const matches=byLine?result.matches:result.paths.map(path=>({path}));
              for (const match of matches) {
                const row=el('button','btn sm ws-file-result');
                row.type='button';
                row.append(el('span',null,match.path+(byLine?':'+match.line:'')));
                if (byLine) row.append(el('small','faint',match.text));
                row.onclick=()=>showFile(match.path,row,match.line);
                listing.append(row);
              }
              directoryStatus.textContent=result.capped
                ? matches.length?'More matches may exist':'No matches in scanned files'
                : matches.length?'':byLine?'No matching lines':'No matching project files';
            } catch {
              if (active() && !controller.signal.aborted) directoryStatus.textContent='Project file search unavailable';
            } finally { if (searchRequest===controller) searchRequest=undefined; }
          },delay);
        }
        queryInput.oninput=()=>search();
        queryInput.onkeydown=event=>{
          if (event.key==='Enter' && !event.isComposing) { event.preventDefault(); search(0); }
        };
        mode.onchange=()=>search(0);
        dialog.addEventListener('close',()=>{clearTimeout(timer); searchRequest?.abort();},{once:true});
        previous.onclick=()=>load(path,offset-200);
        next.onclick=()=>load(path,offset+200);
        dialog.querySelector('[data-refresh]').onclick=()=>queryInput.value.trim()?search(0):load(path);
        load('.');
        queryInput.focus();
      },
      onSubmit:()=>true,
    });
  }

  const findPattern = phrase => new RegExp(phrase.replace(/[.*+?^$\{\}()|[\]\\]/g,'\\$&'),'giu');
  function findBar(label, placeholder = label) {
    const bar = el('div', 'ws-find');
    bar.hidden = true;
    bar.setAttribute('role','search');
    bar.setAttribute('aria-label',label);
    bar.innerHTML = '<input class="input" type="search" maxlength="200" aria-label="' + esc(label) + '" placeholder="' + esc(placeholder) + '">' +
      '<span role="status"></span><button type="button" class="btn sm" aria-label="Previous match">↑</button>' +
      '<button type="button" class="btn sm" aria-label="Next match">↓</button><button type="button" class="btn sm" aria-label="Close find">×</button>';
    return bar;
  }
  const findHighlights = window.Highlight && window.CSS?.highlights ? new Highlight() : null;
  if (findHighlights) CSS.highlights.set('helios-thread-find', findHighlights);
  function diffFind(dialog, list, pages) {
    const button = el('button', 'btn sm', 'Find in diff'), bar = findBar('Find in diff');
    button.type = 'button';
    button.hidden = true;
    list.before(button,bar);
    const input = bar.querySelector('input'), status = bar.querySelector('[role=status]');
    const [previous,next,close] = bar.querySelectorAll('button');
    let files = [], matches = [], index = -1, version = 0, navigation = 0, timer, active, activePatch, partial, unavailable, ready;
    function clear() {
      if (active) findHighlights?.delete(active);
      activePatch?.classList.remove('ws-find-fallback');
      active = activePatch = undefined;
    }
    function cancel() {
      version++;
      clearTimeout(timer);
      clear();
      matches = [];
      index = -1;
      previous.disabled = next.disabled = true;
    }
    function hide() {
      cancel();
      bar.hidden = true;
      if (!button.hidden && dialog.open) button.focus();
    }
    function report() {
      const count = index >= 0 ? (index + 1) + ' of ' + matches.length : matches.length ? matches.length + ' matches' : 'No matches';
      status.textContent = count + (partial ? ' · Some patches unavailable or skipped' : '');
    }
    async function select(delta = 0) {
      if (!matches.length) return;
      index = index < 0 ? (delta < 0 ? matches.length - 1 : 0) : (index + delta + matches.length) % matches.length;
      const hit = matches[index], current = version;
      const step = ++navigation;
      report();
      const pre = await hit.open();
      if (!pre?.isConnected || !dialog.open || version !== current || navigation !== step) return;
      clear();
      const walk = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT), range = document.createRange();
      let offset = 0, start = false;
      for (let text = walk.nextNode(); text; text = walk.nextNode()) {
        const end = offset + text.length;
        if (!start && hit.start < end) { range.setStart(text,hit.start-offset); start = true; }
        if (start && hit.end <= end) {
          range.setEnd(text,hit.end-offset);
          active = range;
          activePatch = pre;
          if (findHighlights) findHighlights.add(range);
          else pre.classList.add('ws-find-fallback');
          const bounds = range.getBoundingClientRect(), box = pre.getBoundingClientRect();
          if (bounds.left < box.left || bounds.right > box.right) pre.scrollLeft += bounds.left - box.left - 8;
          if (bounds.top < box.top || bounds.bottom > box.bottom) pre.scrollTop += bounds.top - box.top - 8;
          const viewport = list.getBoundingClientRect(), line = range.getBoundingClientRect();
          if (line.top < viewport.top || line.bottom > viewport.bottom) list.scrollTop += line.top - viewport.top - 12;
          break;
        }
        offset = end;
      }
    }
    async function search(current) {
      const phrase = input.value.trim();
      if (!phrase || !ready) return;
      status.textContent = 'Searching diff…';
      const initialNavigation = navigation, stillHere = () => current === version && dialog.open;
      const candidates = files.filter((file,i) => i < 40 || file.loaded());
      let cursor = 0, characters = 0, matchCount = 0, incomplete = unavailable || candidates.length < files.length;
      const atLimit = () => characters >= 2_000_000 || matchCount >= 10_000;
      const byFile = [];
      const pattern = findPattern(phrase);
      function scan(patches) {
        const hits = [];
        for (const {patch,open} of patches) {
          if (atLimit()) { incomplete = true; break; }
          if (!patch) { incomplete = true; continue; }
          characters += patch.length;
          if (characters > 2_000_000) { incomplete = true; break; }
          for (const m of patch.matchAll(pattern)) {
            hits.push({start:m.index,end:m.index+m[0].length,open});
            if (++matchCount >= 10_000 || hits.length >= 1000) { incomplete = true; break; }
          }
        }
        return hits;
      }
      async function worker() {
        while (stillHere() && cursor < candidates.length && !atLimit()) {
          const position = cursor++;
          let patches;
          try { patches = await candidates[position].read(); }
          catch { incomplete = true; continue; }
          if (!stillHere()) return;
          byFile[position] = scan(patches);
        }
      }
      if (pages) {
        try {
          for await (const {patches,omitted} of pages.read(stillHere)) {
            if (!stillHere()) return;
            incomplete ||= omitted;
            for (const patch of patches) byFile.push(scan([patch]));
            if (atLimit()) { incomplete = true; break; }
          }
        } catch (error) {
          if (!stillHere() || pages.changed(error)) return;
          incomplete = true;
        }
        if (!stillHere()) return;
        try { await pages.verify(); }
        catch (error) {
          if (stillHere() && !pages.changed(error)) status.textContent = error.message;
          return;
        }
      } else await Promise.all([worker(),worker(),worker()]);
      if (!stillHere()) return;
      partial = incomplete || cursor < candidates.length;
      matches = byFile.flat();
      previous.disabled = next.disabled = !matches.length;
      if (matches.length && navigation === initialNavigation) { index = 0; await select(); }
      else report();
    }
    function schedule() {
      cancel();
      status.textContent = '';
      if (!bar.hidden && ready && input.value.trim()) {
        const current = version;
        timer = setTimeout(() => search(current),pages ? 300 : 100);
      }
    }
    function open() {
      if (button.hidden) return;
      bar.hidden = false;
      input.focus();
      input.select();
      schedule();
    }
    button.onclick = open;
    input.oninput = schedule;
    previous.onclick = () => select(-1);
    next.onclick = () => select(1);
    close.onclick = hide;
    dialog.addEventListener('keydown',event => {
      if (event.isComposing || dialog.inert) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f' && !button.hidden) {
        event.preventDefault();
        open();
      } else if (!bar.hidden && event.key === 'Escape') {
        event.preventDefault();
        hide();
      } else if (event.target === input && event.key === 'Enter') {
        event.preventDefault();
        select(event.shiftKey ? -1 : 1);
      }
    });
    dialog.addEventListener('close',cancel,{once:true});
    return {
      add(file) { files.push(file); },
      leaveMatch() { navigation++; clear(); index = -1; if (matches.length) report(); },
      reset() { cancel(); files = []; ready = partial = unavailable = false; button.hidden = true; status.textContent = ''; },
      finish(incomplete = false, available = files.length > 0) {
        ready = true; unavailable = incomplete;
        button.hidden = !available;
        if (!available) hide();
        else schedule();
      }
    };
  }

  Object.assign(wsp, {
    esc, BASE, GONE, MODES, EFFORT, flagOf, TOOLS, OWN, own, carryEditsField,
    openBesideProject, folder, cap, turnLabel, draftSeparator, record,
    organizationChanged, displayTitle, isProject, el, arg,
    composer, installPromptStash, follow, writer, downloadPatch, patchCard,
    commitLink, pullLocation, openProjectFiles, findPattern, findBar, diffFind, findHighlights
  });
})();
