/* Project windows for the Chats workspace: a brain harness session (a folder, tools, permission prompts, subagents),
   and watch-only windows on one subagent's steps. The brain holds all authority; these windows show and ask. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.workspace) return;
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
  let list = [], count = 0;
  const folder = p => String(p || '').split('/').filter(Boolean).pop() || String(p || '');
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
  const turnLabel = text => text.trim().replace(/\s+/g, ' ').slice(0, 80);
  const record = id => H.data.list('chats').find(c => c.id === id);
  const organizationChanged = (session, other) => !!session?.settled !== !!other?.settled ||
    session?.snoozedUntil !== other?.snoozedUntil || (session?.autoSettle === false) !== (other?.autoSettle === false);
  const displayTitle = session => record(session.id)?.title || session.title;
  const isProject = id => list.some(s => s.id === id) || record(id)?.type === 'harness';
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
    const draftSeparator = (first,second) => first && second ? '\n\n' : '';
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
      post(text,pendingImage?.data).catch(e => {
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
    return Object.assign(append, { text:draftText, steer:steerDraft, markLocal() { localOnly = true; }, save() {
      if (ta.value || excerpts.length || imageKey) return {draft: ta.value, excerpts, localOnly, imageKey};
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
      if (images && typeof saved.imageKey === 'string') {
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

  function openPullReview(id, location, addDraft, applySession) {
    const {link,section:initialSection,anchor:initialAnchor,href} = location;
    const endpoint = `${BASE}/${id}/pull`;
    const read = options => H.call('GET', endpoint + '?' + new URLSearchParams({ link, ...options }));
    H.openDialog({
      title: 'Pull request review', submit: 'Close',
      fields: '<div class="ws-git ws-pull"><div class="ws-git-head"><span role="status"></span><button class="btn sm" type="button" data-refresh-pull>Refresh</button></div>' +
        '<h3 class="ws-pull-title"></h3><p class="faint ws-pull-meta"></p>' +
        `<a class="btn sm" href="${esc(href)}" target="_blank" rel="noopener noreferrer">Open on GitHub</a>` +
        ' <button class="btn sm" type="button" data-pull-worktree disabled>Work on this pull request</button>' +
        ' <button class="btn sm" type="button" data-request-reviewers disabled>Request reviewers</button>' +
        ' <button class="btn sm" type="button" data-merge-pull disabled>Merge pull request</button>' +
        '<p class="faint" data-current-reviewers aria-live="polite" hidden></p><p class="faint" data-reviewer-result aria-live="polite" hidden></p>' +
        ' <button class="btn sm" type="button" data-pull-link disabled>Link to this chat</button>' +
        ' <button class="btn sm" type="button" data-pull-watch hidden>Watch pull request</button><p class="faint" data-pull-watch-status aria-live="polite" hidden></p>' +
        '<details class="ws-pull-drafts" hidden><summary>Review drafts</summary><div data-draft-list></div>' +
        '<button class="btn sm" type="button" data-copy-drafts>Copy current review</button>' +
        '<label class="field"><span>Review outcome</span><select class="input" data-review-outcome><option value="COMMENT">Comment</option>' +
        '<option value="APPROVE">Approve</option><option value="REQUEST_CHANGES">Request changes</option></select></label>' +
        '<label class="field"><span>Review summary</span><textarea class="input" data-review-summary maxlength="4000" rows="3"></textarea></label>' +
        '<button class="btn sm" type="button" data-submit-review>Submit review to GitHub</button> ' +
        '<a class="btn sm" data-submitted-review hidden target="_blank" rel="noopener noreferrer">View submitted review</a></details>' +
        '<p class="faint" data-draft-status aria-live="polite"></p><div class="ws-pull-editor" hidden>' +
        '<label class="field"><span>Inline review note</span><textarea class="input" maxlength="4000" rows="3"></textarea></label>' +
        '<button class="btn sm" type="button" data-save-draft>Save draft</button> <button class="btn sm" type="button" data-cancel-draft>Cancel</button></div>' +
        '<label class="field"><span>Pull request view</span><select class="input" data-pull-view><option value="">Overview</option><option value="files">Files</option><option value="commits">Commits</option><option value="activity">Activity</option><option value="checks">Checks</option></select></label>' +
        '<p class="faint ws-pull-progress" aria-live="polite" hidden></p><div class="ws-git-files ws-pull-results"></div><div class="ws-pull-pages" hidden><button class="btn sm" type="button" data-prev>Previous</button><button class="btn sm" type="button" data-next>Next</button></div></div>',
      init(dialog) {
        dialog.querySelector('[data-cancel]').hidden = true;
        const status = dialog.querySelector('[role="status"]'), select = dialog.querySelector('[data-pull-view]');
        select.value = initialSection;
        const results = dialog.querySelector('.ws-pull-results'), title = dialog.querySelector('.ws-pull-title'), details = dialog.querySelector('.ws-pull-meta');
        const progress = dialog.querySelector('.ws-pull-progress'), viewedEdits = new Map(), viewing = new Set();
        const prev = dialog.querySelector('[data-prev]'), next = dialog.querySelector('[data-next]');
        const worktree = dialog.querySelector('[data-pull-worktree]');
        const requestReviewers = dialog.querySelector('[data-request-reviewers]');
        const mergePull = dialog.querySelector('[data-merge-pull]');
        const currentReviewers = dialog.querySelector('[data-current-reviewers]'), reviewerResult = dialog.querySelector('[data-reviewer-result]');
        const linkButton = dialog.querySelector('[data-pull-link]');
        const watch = dialog.querySelector('[data-pull-watch]');
        const notice = dialog.querySelector('[data-pull-watch-status]'), url = endpoint + '/watch';
        let overview, page = 1, request = 0, filePages = new Map(), fileRows = new Map(), anchor = initialAnchor;
        let watching, linked = false, busy = false, stale = false;
        function paintReviewers() {
          const pending=overview?.requested;
          const names=pending?[...pending.reviewers.map(name=>'@'+name),...pending.teams.map(name=>'Team '+name)]:[];
          currentReviewers.hidden=!names.length;
          currentReviewers.textContent=names.length ? 'Awaiting review from '+names.join(', ') : '';
          requestReviewers.disabled=!overview||stale||['Closed','Merged'].includes(overview.state);
          mergePull.disabled=!overview||stale||overview.state!=='Open';
        }
        requestReviewers.onclick=()=>openReviewerRequest(id,endpoint,link,overview,result=>{
          if(!dialog.open)return;
          overview.requested=result.requested;
          paintReviewers();
          reviewerResult.hidden=false;
          reviewerResult.textContent={requested:'Review requested on GitHub',pending:'These reviewers already have pending requests',
            'already-sent':'Helios already sent this reviewer request for the current revision'}[result.state];
        });
        const draftPanel = dialog.querySelector('.ws-pull-drafts'), draftList = draftPanel.querySelector('[data-draft-list]');
        const draftStatus = dialog.querySelector('[data-draft-status]'), editor = dialog.querySelector('.ws-pull-editor');
        const note = editor.querySelector('textarea'), saveNote = editor.querySelector('[data-save-draft]');
        const copyNotes = draftPanel.querySelector('[data-copy-drafts]'), draftUrl = endpoint + '/drafts';
        const reviewOutcome = draftPanel.querySelector('[data-review-outcome]'), reviewSummary = draftPanel.querySelector('[data-review-summary]');
        const submitReview = draftPanel.querySelector('[data-submit-review]'), postedReview = draftPanel.querySelector('[data-submitted-review]');
        let sendingReview = false;
        let drafts, activeNote, savingNote = false;
        const sameLine = (a,b) => a.revision === b.revision && a.path === b.path && a.side === b.side && a.line === b.line;
        const location = item => item.path + ':' + item.line + ' (' + (item.side === 'left' ? 'removed' : 'added') + ')';
        const currentDraft = item => !stale && item.revision === overview?.revision;
        function paintSubmit() {
          submitReview.disabled = sendingReview || savingNote || !!activeNote || !drafts || !overview || stale
            || ['Closed','Merged'].includes(overview.state) || (reviewOutcome.value !== 'APPROVE' && !reviewSummary.value.trim());
          reviewSummary.readOnly = sendingReview;
          reviewOutcome.disabled = sendingReview;
        }
        function paintDrafts() {
          draftPanel.hidden = !drafts;
          draftList.replaceChildren();
          draftPanel.querySelector('[data-review-copy]')?.remove();
          copyNotes.disabled = !drafts?.some(currentDraft);
          saveNote.disabled = savingNote || !activeNote || !currentDraft(activeNote) || !note.value.trim();
          paintSubmit();
          for (const draft of drafts || []) {
            const row = el('div', 'ws-pull-draft');
            const remove = el('button', 'btn sm', 'Delete draft');
            remove.type = 'button';
            remove.disabled = savingNote || sendingReview;
            remove.setAttribute('aria-label','Delete draft for ' + location(draft));
            remove.onclick = () => changeDraft(draft, '');
            row.append(el('p','faint',location(draft) + (currentDraft(draft) ? '' : ' · Earlier revision')),
              el('p','ws-pull-draft-text',draft.text),remove);
            draftList.append(row);
          }
        }
        async function changeDraft(item,text) {
          if (savingNote || sendingReview || !drafts) return;
          const {revision,path,side,line} = item;
          savingNote = true;
          note.readOnly = true;
          draftStatus.textContent = 'Saving review drafts…';
          paintDrafts();
          try {
            const {draft} = await H.call('POST',draftUrl,{link,revision,page:item.page || 1,path,side,line,text});
            drafts = drafts.filter(row=>!sameLine(row,draft));
            if (draft.text) { drafts.push(draft); draftPanel.open = true; }
            if (activeNote && sameLine(activeNote,draft)) { editor.hidden = true; activeNote = null; }
            draftStatus.textContent = draft.text ? 'Draft saved in Helios' : 'Draft deleted';
          } catch (error) {
            changed(error);
            draftStatus.textContent = error.message;
          } finally {
            savingNote = false;
            note.readOnly = false;
            paintDrafts();
          }
        }
        function draftPicker(file, revision, filePage) {
          const row = el('div','ws-patch-actions'), label = el('label','field');
          const choice = el('select','input ws-patch-pick');
          const lines = file.patch.split('\n');
          label.append(el('span',null,'Changed line for review'),choice);
          for (const [index,anchor] of file.anchors.entries()) {
            const option = el('option',null,(anchor.side === 'left' ? '−' : '+') + anchor.line + ' · ' + lines[anchor.row].slice(1,141));
            option.value = index;
            choice.append(option);
          }
          const add = el('button','btn sm','Draft inline note');
          add.type = 'button';
          add.onclick = () => {
            if (!drafts || savingNote || sendingReview || stale || revision !== overview.revision) return;
            const {side,line} = file.anchors[Number(choice.value)];
            const selected = {revision,page:filePage,path:file.path,side,line};
            if (activeNote && !sameLine(activeNote,selected) && note.value.trim() !==
                (drafts.find(item=>sameLine(item,activeNote))?.text || '')) {
              draftStatus.textContent = 'Save or cancel the open note before choosing another line.';
              note.focus();
              return;
            }
            if (!activeNote || !sameLine(activeNote,selected)) note.value = drafts.find(item=>sameLine(item,selected))?.text || '';
            activeNote = selected;
            editor.querySelector('label span').textContent = 'Inline review note for ' + location(activeNote);
            editor.hidden = false;
            draftStatus.textContent = '';
            paintDrafts();
            note.focus();
          };
          label.classList.add('ws-pull-line-picker');
          row.append(label,add);
          return row;
        }
        note.oninput = () => { saveNote.disabled = savingNote || !activeNote || !currentDraft(activeNote) || !note.value.trim(); };
        saveNote.onclick = () => { if (activeNote) void changeDraft(activeNote,note.value); };
        editor.querySelector('[data-cancel-draft]').onclick = () => {
          if (savingNote) return;
          editor.hidden = true;
          activeNote = null;
          draftStatus.textContent = '';
          paintSubmit();
        };
        reviewOutcome.onchange = reviewSummary.oninput = paintSubmit;
        submitReview.onclick = async () => {
          if (submitReview.disabled) return;
          const notes = drafts.filter(currentDraft).map(draft=>draft.fingerprint);
          const input = {link,revision:overview.revision,event:reviewOutcome.value,body:reviewSummary.value,notes};
          sendingReview = true;
          draftStatus.textContent = 'Waiting for your confirmation…';
          paintDrafts();
          try {
            const result = window.heliosDesktop?.submitReview
              ? await window.heliosDesktop.submitReview(id,input)
              : await H.call('POST',endpoint+'/submit-review',input,{'X-Helios-StepUp':await H.auth.stepUp()});
            if (result.cancelled) { draftStatus.textContent = 'Review submission cancelled'; return; }
            if (result.error) throw Error(result.error);
            if (result.cleared) drafts = drafts.filter(draft=>!notes.includes(draft.fingerprint));
            reviewSummary.value = '';
            reviewOutcome.value = 'COMMENT';
            postedReview.href = result.url;
            postedReview.hidden = false;
            draftStatus.textContent = result.cleared ? 'Review submitted to GitHub' : 'Review submitted. Helios could not clear the local drafts.';
          } catch (error) {
            if (!changed(error)) draftStatus.textContent = error.name === 'NotAllowedError' ? 'Review submission cancelled' : error.message;
          } finally {
            sendingReview = false;
            paintDrafts();
          }
        };
        copyNotes.onclick = async () => {
          const text = [link, 'Revision ' + overview.revision, ...drafts.filter(currentDraft)
            .map(draft => location(draft) + '\n' + draft.text)].join('\n\n');
          try {
            await navigator.clipboard.writeText(text);
            draftStatus.textContent = 'Review copied';
          } catch {
            const output = el('textarea','input');
            output.readOnly = true;
            output.dataset.reviewCopy = '';
            output.setAttribute('aria-label','Review text to copy');
            output.value = text;
            draftPanel.querySelector('[data-review-copy]')?.remove();
            draftPanel.append(output);
            output.focus();
            output.select();
            draftStatus.textContent = 'Review selected. Use your copy shortcut.';
          }
        };
        function paintLink() {
          linkButton.textContent = linked ? 'Unlink from this chat' : 'Link to this chat';
          linkButton.disabled = busy || !linked && (!overview || stale);
          watch.hidden = notice.hidden = !linked;
          watch.textContent = watching?.enabled ? 'Stop watching' : 'Watch pull request';
          watch.disabled = busy || !watching || !watching.enabled && ['Closed','Merged'].includes(watching.state);
          const changes = watching?.changes?.join(' · ');
          notice.textContent = [watching?.enabled ? 'Watching on the Brain' : '',watching?.state,changes,watching?.error].filter(Boolean).join(' · ');
        }
        async function watchState(method, value) {
          if (busy || !dialog.open) return;
          busy = true;
          paintLink();
          try {
            const result = await H.call(method,method==='GET'?url+'?'+new URLSearchParams({link}):url,value);
            linked = result.link === link;
            watching = linked ? result : undefined;
          } catch (error) {
            if (dialog.open) status.textContent = error.message;
          } finally {
            busy = false;
            if (dialog.open) paintLink();
          }
        }
        watch.onclick = () => watchState('POST',{link,enabled:!watching?.enabled});
        linkButton.onclick = async () => {
          const remove = linked;
          if (busy || !remove && (!overview || stale)) return;
          busy = true;
          paintLink();
          try {
            const summary = await H.call('POST',endpoint+'/link',remove?{link,remove:true}:{link,revision:overview.revision});
            linked = summary.pullRequests?.some(item=>item.url===link) ?? false;
            watching = linked ? {enabled:false} : undefined;
            applySession(summary);
            if (dialog.open) status.textContent = linked ? 'Pull request linked' : 'Pull request unlinked';
          } catch (error) {
            if (dialog.open && !changed(error)) status.textContent = error.message;
          } finally {
            busy = false;
            if (dialog.open) paintLink();
          }
        };
        const watchTimer = setInterval(()=>watchState('GET'),15_000);
        const off = H.on('notify',()=>{ if(watching?.enabled)void watchState('GET'); });
        dialog.addEventListener('close',()=>{clearInterval(watchTimer);off();},{once:true});
        void watchState('GET');
        const changedMessage = 'The pull request changed. Refresh the review.';
        function changed(error) {
          if (error.message !== changedMessage) return false;
          request++;
          filePages = new Map();
          fileRows.clear();
          find.reset();
          results.replaceChildren();
          progress.hidden = true;
          prev.parentElement.hidden = true;
          status.textContent = changedMessage;
          worktree.disabled = true;
          stale = true;
          paintReviewers();
          paintLink();
          paintDrafts();
          select.disabled = false;
          return true;
        }
        async function verifyRevision() {
          const revision = overview.revision, cache = filePages;
          const latest = await read();
          if (cache !== filePages) throw Error('Search view changed');
          if (latest.revision !== revision) throw Error(changedMessage);
        }
        function readFiles(number) {
          const cache = filePages;
          if (cache.has(number)) return cache.get(number);
          const value = read({ section:'files',page:number,revision:overview.revision }).catch(error=>{
            if (cache.get(number) === value) cache.delete(number);
            throw error;
          });
          cache.set(number,value);
          return value;
        }
        const find = diffFind(dialog,results,{
          changed, verify:verifyRevision,
          async *read(current) {
            const cache = filePages;
            await verifyRevision();
            for (let number=1;number<=20&&current()&&cache===filePages;number++) {
              const value = await readFiles(number);
              if (!current() || cache !== filePages) return;
              const patches = value.files.map(file=>({patch:file.patch,open:()=>{
                if (cache !== filePages || select.value !== 'files') return;
                if (page !== number || !fileRows.has(file.path)) {
                  request++;
                  showFilePage(value,number);
                }
                const row = fileRows.get(file.path);
                if (!row) return;
                row.open = true;
                return row.querySelector('pre');
              }}));
              yield {patches,omitted:value.omitted || number===20 && value.more};
              if (!value.more) return;
            }
          },
        });
        function markdown(value) {
          const node = el('div', 'ws-pull-body');
          H.markdown(node, value, true);
          return node;
        }
        function activity(heading, entries) {
          results.append(el('h4', null, heading));
          if (!entries.length) results.append(el('p', 'faint', 'None on this page'));
          for (const item of entries) {
            const location = item.path && (item.path + (item.line ? ':' + item.line : ''));
            const who = [item.author, cap(item.state.toLowerCase().replaceAll('_', ' ')), location, item.date && new Date(item.date).toLocaleString()].filter(Boolean);
            const entry = el('div', 'ws-pull-activity');
            if (item.anchor) entry.dataset.pullAnchor = item.anchor;
            entry.append(el('p', 'faint', who.join(' · ')), ...(item.body ? [markdown(item.body)] : []));
            if (item.replyTo) {
              const reply = el('button','btn sm','Reply');
              reply.type = 'button';
              reply.onclick = () => openReviewReply(id,endpoint,link,overview.revision,item,(url,body)=>{
                if (!entry.isConnected || [...entry.querySelectorAll('a[data-review-reply]')].some(a=>a.href===url)) return;
                const link = el('a','btn sm','Open reply on GitHub');
                link.href=url;
                link.target='_blank';
                link.rel='noopener noreferrer';
                link.dataset.reviewReply='';
                entry.append(el('p','faint','Reply posted'),markdown(body),link);
              });
              entry.append(reply);
            }
            results.append(entry);
          }
        }
        function countViewed() {
          const rows = Array.from(fileRows.values());
          progress.hidden = !rows.length;
          progress.textContent = rows.filter(row=>row.querySelector('[data-file-viewed]').checked).length + ' of ' + rows.length + ' files viewed on this page';
        }
        function fileSummary(row, file, path) {
          const summary = el('summary','ws-pull-file-summary'), label = el('label','ws-pull-viewed');
          const input = el('input');
          const revision = overview.revision, filePage = page, key = revision+'\0'+file.path;
          input.type = 'checkbox';
          input.dataset.fileViewed = '';
          input.setAttribute('aria-label','Viewed '+path);
          input.checked = viewedEdits.get(key) ?? file.viewed;
          input.disabled = viewing.has(key);
          label.append(input,el('span',null,'Viewed'));
          label.addEventListener('click',event=>event.stopPropagation());
          summary.append(el('span',null,path),label);
          input.addEventListener('change',async()=>{
            const before = viewedEdits.get(key) ?? !!file.viewed;
            let checked = before;
            viewing.add(key);
            input.disabled = true;
            try {
              const result = await H.call('POST',endpoint+'/viewed',{link,revision,page:filePage,path:file.path,viewed:input.checked});
              checked = result.viewed;
              viewedEdits.set(key,checked);
              file.viewed = checked;
              if (checked && row.isConnected) row.open = false;
            } catch(error) {
              if (dialog.open && overview.revision===revision && !changed(error)) status.textContent = error.message;
            } finally {
              viewing.delete(key);
              if (dialog.open && overview.revision===revision) {
                const visible = fileRows.get(file.path)?.querySelector('[data-file-viewed]');
                if (visible) { visible.checked = checked; visible.disabled = false; }
                countViewed();
              }
            }
          });
          return summary;
        }
        function render(value) {
          if (value.files) {
            for (const file of value.files) {
              const row = el('details', 'ws-diff'), path = file.previous ? file.previous + ' → ' + file.path : file.path;
              const card = file.patch ? patchCard(file.patch,file.path,'',{
                  source:'GitHub pull request #' + overview.number + ' at commit ' + overview.revision.slice(41), downloadable:false, markRows:true,
                  addDraft: text => {
                    dialog.addEventListener('close', () => addDraft(text), {once:true});
                    dialog.close();
                  }
                }) : el('p', 'faint', 'GitHub has no inline preview for this file.');
              row.append(fileSummary(row,file,path), el('p', 'faint', [cap(file.status), '+' + file.additions, '−' + file.deletions].join(' · ')), card);
              if (drafts && file.anchors?.length) row.append(draftPicker(file,overview.revision,page));
              fileRows.set(file.path,row);
              results.append(row);
            }
            if (!value.files.length && !value.omitted) results.append(el('p', 'faint', 'No changed files on this page'));
            if (value.omitted) results.append(el('p', 'faint', 'Protected paths were excluded.'));
          } else if (value.commits) {
            for (const commit of value.commits) {
              const row = el('p', 'ws-pull-commit'), button = el('button', 'btn sm', 'Review locally');
              row.dataset.pullAnchor = commit.id;
              button.type = 'button';
              button.onclick = () => {
                const href = link.replace(/\/pull\/\d+$/, '/commit/') + commit.id;
                dialog.close();
                openGitReview(id, addDraft, { href, lookup: href });
              };
              row.append(el('span', null, commit.id.slice(0, 12) + ' · ' + commit.title), button);
              results.append(row);
            }
            if (!value.commits.length) results.append(el('p', 'faint', 'No commits on this page'));
          } else if (value.checks) {
            for (const check of value.checks) {
              const row = el('p', null, check.name + ' · ' + cap(check.status.replaceAll('_', ' ')));
              if (check.id) row.dataset.pullAnchor = check.id;
              results.append(row);
            }
            if (!value.checks.length) results.append(el('p', 'faint', 'No checks on this page'));
            for (const name of value.unavailable) results.append(el('p', 'faint', name + ' could not be loaded.'));
          } else {
            activity('Comments', value.comments);
            activity('Reviews', value.reviews);
            activity('Inline review comments', value.inlineComments);
          }
        }
        function showFilePage(value, number) {
          page = number;
          fileRows.clear();
          results.replaceChildren();
          render(value);
          countViewed();
          prev.disabled = page <= 1;
          next.disabled = !value.more || page >= 150;
          prev.parentElement.hidden = prev.disabled && next.disabled;
          status.textContent = page > 1 ? 'Page ' + page : '';
          select.disabled = false;
        }
        async function fileHash(path) {
          const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(path));
          return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
        }
        async function locateAnchor(section, first, readPage, wanted, current) {
          let value = first;
          for (let number=1;number<=10&&current();number++) {
            if (number>1) value=await readPage(number);
            if (section==='files') {
              const matches=await Promise.all(value.files.map(async file=>await fileHash(file.path)===wanted.hash ||
                file.previous && await fileHash(file.previous)===wanted.hash ? file : null));
              const file=matches.find(Boolean);
              if (file) return {value,number,file};
            } else {
              const entries=value.commits || value.checks || [...value.comments,...value.reviews,...value.inlineComments];
              if (entries.some(item=>String(item.anchor || item.id)===wanted.id)) return {value,number};
            }
            if (!value.more) break;
          }
        }
        function revealAnchor(item,wanted) {
          let row = item.file ? fileRows.get(item.file.path) :
            [...results.querySelectorAll('[data-pull-anchor]')].find(entry=>entry.dataset.pullAnchor===wanted.id);
          if (!row) return;
          if (item.file) {
            row.open = true;
            if (wanted.line) {
              const start=item.file.anchors?.find(line=>line.side===wanted.side&&line.line===wanted.line);
              const lines=new Map([...row.querySelectorAll('[data-patch-row]')].map(span=>[Number(span.dataset.patchRow),span]));
              const first=start&&lines.get(start.row);
              if (!first) status.textContent = 'The file is open. The linked line is unavailable in this diff.';
              else {
                for (const line of item.file.anchors) {
                  if (line.side===wanted.side&&line.line>=wanted.line&&line.line<=wanted.end) {
                    lines.get(line.row)?.classList.add('ws-pull-target');
                  }
                }
                row=first;
              }
            }
          }
          row.classList.add('ws-pull-target');
          row.tabIndex=-1;
          row.focus({preventScroll:true});
          row.scrollIntoView({block:'nearest'});
        }
        async function load(refresh = false, keepFind = false) {
          const current = ++request, section = select.value, wanted = anchor;
          status.textContent = 'Loading pull request…';
          if (keepFind) find.leaveMatch();
          else { find.reset(); filePages = new Map(); }
          fileRows.clear();
          results.replaceChildren();
          progress.hidden = true;
          if (refresh) viewedEdits.clear();
          prev.parentElement.hidden = true;
          select.disabled = !overview || refresh;
          if (refresh) { worktree.disabled = true; mergePull.disabled = true; }
          try {
            if (refresh || !overview) {
              const meta = await read();
              if (!dialog.open || current !== request) return;
              overview = meta;
              worktree.disabled = false;
              stale = false;
              paintReviewers();
              paintLink();
              if (!drafts || refresh && !sendingReview && !savingNote) {
                try {
                  const saved = await H.call('GET',draftUrl+'?'+new URLSearchParams({link}));
                  if (!dialog.open || current !== request) return;
                  drafts = saved.drafts;
                  if (!sendingReview && !savingNote) draftStatus.textContent = '';
                } catch (error) {
                  if (!dialog.open || current !== request) return;
                  draftStatus.textContent = error.message;
                }
              }
              paintDrafts();
              title.textContent = '#' + meta.number + ' ' + meta.title;
              details.textContent = [meta.state, meta.author, meta.head + ' → ' + meta.base, meta.changedFiles + ' files', '+' + meta.additions, '−' + meta.deletions].filter(Boolean).join(' · ');
            }
            if (section === 'files' && keepFind && filePages.has(page)) await verifyRevision();
            if (!dialog.open || current !== request) return;
            const readPage = number => section === 'files' ? readFiles(number) : read({section,page:number,revision:overview.revision});
            let value = section ? await readPage(page) : null;
            if (!dialog.open || current !== request) return;
            const match = wanted && section && await locateAnchor(section,value,readPage,wanted,()=>dialog.open&&current===request)
              .catch(error=>{ if(error.message===changedMessage)throw error; return null; });
            if (!dialog.open || current !== request) return;
            if (match) await verifyRevision();
            if (!dialog.open || current !== request) return;
            if (match) { value=match.value; page=match.number; }
            if (section === 'files') {
              showFilePage(value,page);
              if (!keepFind) find.finish(false, overview.changedFiles > 0);
            } else {
              if (value) {
                render(value);
                prev.disabled = page <= 1;
                next.disabled = !value.more || page >= 150;
                prev.parentElement.hidden = prev.disabled && next.disabled;
              } else results.append(overview.body ? markdown(overview.body) : el('p', 'faint', 'No description'));
              find.finish();
              status.textContent = page > 1 ? 'Page ' + page : '';
            }
            if (match) revealAnchor(match,wanted);
            else if (wanted) status.textContent = 'The linked item was unavailable in the first 10 pages. Open it on GitHub.';
          } catch (error) {
            if (dialog.open && current === request) {
              if (!changed(error)) status.textContent = error.message;
            }
          } finally {
            if (current === request) select.disabled = !overview;
          }
        }
        dialog.querySelector('[data-refresh-pull]').onclick = () => { page = 1; load(true); };
        mergePull.onclick = () => openPullMerge(id,endpoint,link,overview,dialog,() => { page = 1; void load(true); });
        worktree.onclick = () => openPullWorktree(id, endpoint, link, overview, dialog);
        select.onchange = () => { anchor = null; page = 1; load(); };
        prev.onclick = () => { anchor = null; page--; load(false,select.value==='files'); };
        next.onclick = () => { anchor = null; page++; load(false,select.value==='files'); };
        load();
      },
      onSubmit: () => true
    });
  }

  function openPullMerge(id,endpoint,link,meta,parent,finished) {
    let preview, merged = false;
    H.openDialog({
      title:'Merge pull request',submit:'Review merge',
      fields:'<label class="field" data-merge-fields><span>Merge method</span><select class="input" name="method">'+
        '<option value="merge">Create a merge commit</option><option value="squash">Squash and merge</option><option value="rebase">Rebase and merge</option></select></label>'+
        '<div data-merge-review></div>',
      onSubmit(form,dialog) {
        if (merged) return true;
        const submit=form.querySelector('[type=submit]'), error=dialog.querySelector('.dlg-error');
        const fields=form.querySelector('[data-merge-fields]'), review=form.querySelector('[data-merge-review]');
        if (submit.disabled) return 'Waiting for GitHub…';
        submit.disabled=true;
        form.elements.method.disabled=true;
        void (async()=>{
          try {
            if (!preview) {
              preview=await H.call('POST',endpoint+'/preview-merge',{link,revision:meta.revision,method:form.elements.method.value});
              if (!dialog.open) return;
              review.replaceChildren(el('p',null,preview.title),el('p',null,preview.head+' → '+preview.base),
                el('p','faint','Head '+preview.revision.slice(41,53)+' · Base '+preview.revision.slice(0,12)));
              submit.textContent='Merge pull request';
              error.hidden=true;
              return;
            }
            const input={link,revision:preview.revision,method:preview.method,confirmation:preview.confirmation};
            let result;
            if (window.heliosDesktop?.mergePullRequest) result=await window.heliosDesktop.mergePullRequest(id,input);
            else {
              const step=await H.auth.stepUp();
              if (!dialog.open) return;
              result=await H.call('POST',endpoint+'/submit-merge',input,{'X-Helios-StepUp':step});
            }
            if (result.cancelled) { error.hidden=true; return; }
            if (result.error) throw Error(result.error);
            merged=true;
            const resultLink=el('a','btn sm','Open on GitHub');
            resultLink.href=result.url; resultLink.target='_blank'; resultLink.rel='noopener noreferrer';
            fields.hidden=true;
            review.replaceChildren(el('p',null,'Pull request merged · '+result.sha.slice(0,12)),resultLink);
            submit.textContent='Close';
            error.hidden=true;
            if (parent.open) finished();
          } catch (e) {
            preview=undefined;
            review.replaceChildren();
            submit.textContent='Review merge';
            error.textContent=e.name==='NotAllowedError'?'Merge cancelled':e.message;
          } finally {
            submit.disabled=false;
            if (!preview) form.elements.method.disabled=false;
          }
        })();
        return preview?'Waiting for confirmation…':'Checking pull request on GitHub…';
      }
    });
  }

  function openReviewerRequest(id,endpoint,link,meta,finished) {
    H.openDialog({
      title:'Request reviewers',submit:'Confirm reviewer request',
      text:'GitHub will notify the people and teams you request.',
      fields:H.dialogField('GitHub usernames','reviewers','octocat','Separate multiple usernames with commas.') +
        H.dialogField('GitHub team slugs','teams','design-team','Separate multiple team slugs with commas.'),
      onSubmit(form,dialog) {
        const submit=form.querySelector('[type=submit]');
        if(submit.disabled)return 'Waiting for confirmation…';
        const names=value=>value.split(',').map(name=>name.trim().replace(/^@/,'')).filter(Boolean);
        const reviewers=names(form.elements.reviewers.value), teams=names(form.elements.teams.value);
        if(!reviewers.length&&!teams.length)return 'Enter at least one reviewer or team.';
        if(reviewers.length+teams.length>20)return 'Enter up to 20 reviewers and teams.';
        const input={link,revision:meta.revision,reviewers,teams}, error=dialog.querySelector('.dlg-error');
        submit.disabled=true;
        void (async()=>{
          try{
            const result=window.heliosDesktop?.requestReviewers
              ? await window.heliosDesktop.requestReviewers(id,input)
              : await H.call('POST',endpoint+'/submit-reviewers',input,{'X-Helios-StepUp':await H.auth.stepUp()});
            if(result.cancelled){error.textContent='Reviewer request cancelled';return;}
            if(result.error)throw Error(result.error);
            finished(result);
            if(dialog.open)dialog.close();
          }catch(e){error.textContent=e.name==='NotAllowedError'?'Reviewer request cancelled':e.message;}
          finally{submit.disabled=false;}
        })();
        return 'Waiting for confirmation…';
      },
    });
  }

  function openReviewReply(id,endpoint,link,revision,comment,finished) {
    H.openDialog({
      title:'Reply to review comment',submit:'Post reply',
      text:[comment.author,comment.path+(comment.line?':'+comment.line:'')].filter(Boolean).join(' · '),
      fields:'<label class="field"><span>Reply</span><textarea class="input" name="reply" rows="4" maxlength="4000"></textarea></label>',
      onSubmit(form,dialog) {
        const body=form.elements.reply.value.trim(), submit=form.querySelector('[type=submit]');
        if(submit.disabled)return 'Waiting for confirmation…';
        if(!body)return 'Enter a reply.';
        const input={link,revision,comment:comment.replyTo,body}, error=dialog.querySelector('.dlg-error');
        submit.disabled=true;
        void (async()=>{
          try{
            const result=window.heliosDesktop?.replyToReview
              ? await window.heliosDesktop.replyToReview(id,input)
              : await H.call('POST',endpoint+'/submit-reply',input,{'X-Helios-StepUp':await H.auth.stepUp()});
            if(result.cancelled){error.textContent='Reply cancelled';return;}
            if(result.error)throw Error(result.error);
            finished(result.url,body);
            if(dialog.open)dialog.close();
          }catch(e){error.textContent=e.name==='NotAllowedError'?'Reply cancelled':e.message;}
          finally{submit.disabled=false;}
        })();
        return 'Waiting for confirmation…';
      },
    });
  }

  function openPullWorktree(id, endpoint, link, meta, review) {
    let busy = false;
    H.openDialog({
      title: 'Work on this pull request', submit: 'Create worktree',
      text: `Start a new project session at commit ${meta.revision.slice(41, 53)}. Helios downloads the reviewed commit from GitHub if needed.`,
      fields: H.dialogField('Worktree folder name', 'name', 'pr-' + meta.number, '', 'pr-' + meta.number) +
        H.dialogField('New branch name', 'branch', 'helios/pr-' + meta.number, 'Leave blank for detached HEAD.'),
      init(dialog) { suggestWorktreeBranch(dialog,id); },
      onSubmit(form, dialog) {
        const name = form.elements.name.value.trim(), branch = form.elements.branch.value.trim();
        if (!name) return 'Enter a worktree folder name.';
        if (!busy) {
          busy = true;
          H.call('POST', endpoint + '/worktree', { link, revision:meta.revision, name, ...(branch ? { branch } : {}) }).then(async ({ id }) => {
            await refresh();
            if (!dialog.open || dialog.inert) { H.toast('Pull request worktree created'); return; }
            dialog.addEventListener('close', () => {
              review.addEventListener('close', () => {
                H.addViews('chats', { [id]: H.workspace.view });
                openBesideProject(id)?.appendDraft(`Review GitHub pull request #${meta.number} at commit ${meta.revision.slice(41)}.\n${link}`);
              }, { once:true });
              review.close();
            }, { once:true });
            dialog.close();
          }, error => {
            const message = dialog.querySelector('.dlg-error');
            message.textContent = error.message; message.hidden = false;
          }).finally(() => { busy = false; });
        }
        return 'Creating worktree…';
      }
    });
  }

  async function openPullCreation(id, parent) {
    const endpoint = BASE+'/'+id+'/pull/';
    let options;
    try { options = await H.call('GET',endpoint+'creation-options'); }
    catch (error) { if (parent.open) H.toast(error.message); return; }
    if (!parent.open) return;
    const repositories = options.repositories.map(repo=>'<option value="'+esc(repo)+'">'+esc(repo)+'</option>').join('');
    let preview, published = false;
    H.openDialog({
      title:'Create pull request',submit:'Review pull request',
      textHtml:'From the checked-out branch <strong>'+esc(options.branch)+'</strong>',
      fields:'<div data-pull-creation-fields>'+
        '<label class="field"><span>Source repository</span><select class="input" name="headRepository">'+repositories+'</select></label>'+
        '<label class="field"><span>Target repository</span><select class="input" name="repository">'+repositories+'</select></label>'+
        H.dialogField('Base branch','base','Repository default',null)+
        '<label class="field"><span>Title</span><input class="input" name="title" maxlength="256"></label>'+
        '<label class="field"><span>Description</span><textarea class="input" name="body" rows="4" maxlength="4000"></textarea></label>'+
        '<label class="ws-carry-edits"><input type="checkbox" name="draft"> Create as draft</label></div>'+
        '<div data-pull-creation-review></div>',
      onSubmit(form,dialog) {
        if (published) return true;
        const submit=form.querySelector('[type=submit]'),error=dialog.querySelector('.dlg-error'),fields=form.querySelector('[data-pull-creation-fields]');
        const review=form.querySelector('[data-pull-creation-review]');
        if (submit.disabled) return 'Waiting for GitHub…';
        const input=Object.fromEntries(['repository','headRepository','base','title','body'].map(name=>[name,form.elements[name].value.trim()]));
        input.draft=form.elements.draft.checked;
        if (!input.title) return 'Enter a title.';
        const controls=fields.querySelectorAll('input,select,textarea');
        submit.disabled=true;
        controls.forEach(node=>node.disabled=true);
        void (async()=>{
          try {
            if (!preview) {
              const response=await H.call('POST',endpoint+'preview-creation',input);
              if (!dialog.open) return;
              preview=response;
              review.replaceChildren(el('p',null,preview.headRepository+':'+preview.branch+' → '+preview.repository+':'+preview.base),
                el('p','faint','Head '+preview.headCommit.slice(0,12)+' · Base '+preview.baseCommit.slice(0,12)));
              submit.textContent=preview.draft?'Create draft PR':'Create pull request';
              error.hidden=true;
              return;
            }
            const request={...input,base:preview.base,revision:preview.revision};
            let result;
            if (window.heliosDesktop?.createPullRequest) result=await window.heliosDesktop.createPullRequest(id,request);
            else {
              const step=await H.auth.stepUp();
              if (!dialog.open) return;
              result=await H.call('POST',endpoint+'submit-creation',request,{'X-Helios-StepUp':step});
            }
            if (result.cancelled) { error.hidden=true; return; }
            if (result.error) throw Error(result.error);
            published=true;
            const link=el('a','btn sm','Open on GitHub');
            link.href=result.url;
            link.target='_blank';
            link.rel='noopener noreferrer';
            fields.hidden=true;
            review.replaceChildren(el('p',null,result.branchMoved
              ? 'Pull request created. A branch moved during creation. Review the changes on GitHub.'
              : preview.draft?'Draft pull request created.':'Pull request created.'),link);
            submit.textContent='Close';
            error.hidden=true;
          } catch (e) {
            preview=undefined;
            review.replaceChildren();
            submit.textContent='Review pull request';
            error.textContent=e.name==='NotAllowedError'?'Pull request creation cancelled':e.message;
          } finally {
            submit.disabled=false;
            if (!preview) controls.forEach(node=>node.disabled=false);
          }
        })();
        return preview?'Waiting for confirmation…':'Checking branches on GitHub…';
      }
    });
  }

  async function openPushBranch(id, parent) {
    const endpoint = BASE+'/'+id+'/git/';
    let options;
    try { options = await H.call('GET',endpoint+'push-options'); }
    catch (error) { if (parent.open) H.toast(error.message); return; }
    if (!parent.open) return;
    const repositories = options.repositories.map(repo=>'<option value="'+esc(repo)+'">'+esc(repo)+'</option>').join('');
    let preview, finished = false;
    H.openDialog({
      title:'Push branch', submit:'Review push',
      textHtml:'From the checked-out branch <strong>'+esc(options.branch)+'</strong>',
      fields:'<label class="field" data-push-fields><span>Repository</span><select class="input" name="repository">'+repositories+'</select></label><div data-push-review></div>',
      onSubmit(form,dialog) {
        if (finished) return true;
        const submit=form.querySelector('[type=submit]'), error=dialog.querySelector('.dlg-error');
        const fields=form.querySelector('[data-push-fields]'), review=form.querySelector('[data-push-review]');
        const repository=form.elements.repository;
        if (submit.disabled) return 'Waiting for confirmation…';
        submit.disabled=true;
        repository.disabled=true;
        void (async()=>{
          try {
            if (!preview) {
              preview=await H.call('POST',endpoint+'preview-push',{repository:repository.value});
              if (!dialog.open) return;
              review.replaceChildren(el('p',null,preview.repository+':'+preview.branch),
                el('p','faint','Head '+preview.head.slice(0,12)+' · '+(preview.previous ? 'Remote '+preview.previous.slice(0,12) : 'New remote branch')));
              if (preview.upToDate) {
                review.append(el('p',null,'Branch is already up to date.'));
                finished=true;
                submit.textContent='Close';
              } else submit.textContent='Push branch';
              error.hidden=true;
              return;
            }
            const input={repository:preview.repository,revision:preview.revision};
            let result;
            if (window.heliosDesktop?.pushBranch) result=await window.heliosDesktop.pushBranch(id,input);
            else {
              const step=await H.auth.stepUp();
              if (!dialog.open) return;
              result=await H.call('POST',endpoint+'submit-push',input,{'X-Helios-StepUp':step});
            }
            if (result.cancelled) { error.hidden=true; return; }
            if (result.error) throw Error(result.error);
            finished=true;
            fields.hidden=true;
            const link=el('a','btn sm','Open on GitHub');
            link.href=result.url; link.target='_blank'; link.rel='noopener noreferrer';
            review.replaceChildren(el('p',null,'Branch pushed · '+result.head.slice(0,12)),link);
            submit.textContent='Close';
            error.hidden=true;
          } catch (e) {
            preview=undefined;
            review.replaceChildren();
            submit.textContent='Review push';
            error.textContent=e.name==='NotAllowedError'?'Push cancelled':e.message;
          } finally {
            submit.disabled=false;
            if (!preview) repository.disabled=false;
          }
        })();
        return preview?'Waiting for confirmation…':'Checking branch on GitHub…';
      }
    });
  }

  async function openPublishRepository(id, parent, refreshGit) {
    const endpoint = BASE+'/'+id+'/git/';
    let options;
    try { options = await H.call('GET',endpoint+'publish-options'); }
    catch (error) { if (parent.open) H.toast(error.message); return; }
    if (!parent.open) return;
    let preview, finished = false;
    H.openDialog({
      title:'Publish to GitHub', submit:'Review publication',
      textHtml:'Publish branch <strong>'+esc(options.branch)+'</strong> and its commit history to GitHub. Uncommitted files stay local.',
      fields:'<div data-publish-fields><p class="faint">Owner: '+esc(options.owner)+'</p>' +
        '<label class="field"><span>Repository name</span><input class="input" name="name" maxlength="100" autocomplete="off" spellcheck="false" value="'+esc(options.name)+'"></label>' +
        '<label class="field"><span>Visibility</span><select class="input" name="visibility"><option value="private">Private</option><option value="public">Public</option></select></label></div><div data-publish-review></div>',
      onSubmit(form,dialog) {
        if (finished) return true;
        const submit=form.querySelector('[type=submit]'), error=dialog.querySelector('.dlg-error');
        const fields=form.querySelector('[data-publish-fields]'), review=form.querySelector('[data-publish-review]');
        const name=form.elements.name, visibility=form.elements.visibility;
        if (submit.disabled) return 'Waiting for confirmation…';
        if (!preview) {
          name.value=name.value.trim().toLowerCase();
          if (!name.value) return 'Enter a repository name.';
        }
        submit.disabled=true;
        name.disabled=visibility.disabled=true;
        void (async()=>{
          try {
            if (!preview) {
              preview=await H.call('POST',endpoint+'preview-publish',{name:name.value,private:visibility.value==='private'});
              if (!dialog.open || dialog.inert) return;
              const edit=el('button','btn sm','Edit publication details');
              edit.type='button';
              edit.onclick=()=>{
                if (submit.disabled) return;
                preview=undefined;
                review.replaceChildren();
                submit.textContent='Review publication';
                name.disabled=visibility.disabled=false;
                name.focus();
              };
              review.replaceChildren(el('p',null,preview.repository+' ('+(preview.private?'Private':'Public')+')'),
                el('p',null,'Branch '+preview.branch+' at '+preview.head),edit);
              submit.textContent='Publish to GitHub';
              error.hidden=true;
              return;
            }
            const input={name:name.value,private:preview.private,revision:preview.revision};
            let result;
            if (window.heliosDesktop?.publishRepository) result=await window.heliosDesktop.publishRepository(id,input);
            else {
              const step=await H.auth.stepUp();
              if (!dialog.open || dialog.inert) return;
              result=await H.call('POST',endpoint+'submit-publish',input,{'X-Helios-StepUp':step});
            }
            if (result.cancelled) { error.hidden=true; return; }
            if (result.error) throw Error(result.error);
            finished=true;
            fields.hidden=true;
            const link=el('a','btn sm','Open on GitHub');
            link.href=result.url; link.target='_blank'; link.rel='noopener noreferrer';
            review.replaceChildren(el('p',null,result.warning?'Repository created':'Published commit '+result.head.slice(0,12)),link);
            if (result.warning) review.append(el('p','field error',result.warning));
            submit.textContent='Close';
            error.hidden=true;
            if (parent.open) void refreshGit();
            if (!dialog.open || dialog.inert) H.toast(result.warning || 'Repository published to GitHub');
          } catch (e) {
            preview=undefined;
            review.replaceChildren();
            submit.textContent='Review publication';
            error.textContent=e.name==='NotAllowedError'?'Publication cancelled':e.message;
            error.hidden=false;
          } finally {
            submit.disabled=false;
            if (!preview) name.disabled=visibility.disabled=false;
          }
        })();
        return preview?'Waiting for confirmation…':'Checking repository…';
      }
    });
  }

  function openGitReview(id, addDraft, linked, worktree) {
    const url = `${BASE}/${id}/git`;
    function startWorktreeSession(path) {
      const source = list.find(session => session.id===id);
      H.workspace.newProject(path,source?.projectRoot || source?.cwd);
    }
    const baseLabel = ref => ref.replace(/^refs\/(heads|remotes)\//, '');
    let bases = [];
    function createWorktree(selection) {
      const options = selection
        ? `<option value="${esc(selection.commit)}">Commit ${esc(selection.commit.slice(0, 12))}</option>`
        : '<option value="HEAD">Current commit</option>' + bases.map(ref => `<option value="${esc(ref)}">${esc(baseLabel(ref))}</option>`).join('');
      const local = !selection && bases.some(ref => ref.startsWith('refs/heads/'));
      H.openDialog({
        title: 'Create worktree', submit: 'Create worktree',
        text: 'Creates a separate checkout in a sibling folder.',
        fields: '<label class="field"><span>Folder name</span><input class="input" name="name" maxlength="100" autocomplete="off" spellcheck="false"></label>' +
          '<label class="field"><span>Checkout</span><select class="input" name="checkout"><option value="detached">Detached HEAD</option><option value="new">New branch</option>' +
          (local ? '<option value="attach">Existing local branch</option>' : '') + '</select></label>' +
          `<label class="field"><span>Start from</span><select class="input" name="start">${options}</select></label>` +
          '<label class="field" hidden><span>New branch name</span><input class="input" name="branch" maxlength="120" placeholder="helios/my-change" autocomplete="off" spellcheck="false"></label>' +
          (selection ? '' : carryEditsField),
        init(dialog) {
          const { checkout, start, branch, carryEdits } = dialog.querySelector('form').elements;
          suggestWorktreeBranch(dialog,id);
          const updateCopy = () => { if (carryEdits) carryEdits.parentElement.hidden = start.value !== 'HEAD'; };
          start.onchange = updateCopy;
          checkout.onchange = () => {
            branch.parentElement.hidden = checkout.value !== 'new';
            for (const option of start.options) option.disabled = checkout.value === 'attach' && !option.value.startsWith('refs/heads/');
            if (start.selectedOptions[0]?.disabled) start.value = [...start.options].find(option => !option.disabled).value;
            updateCopy();
          };
        },
        onSubmit(form, dialog) {
          const { name: nameField, checkout, start, branch, carryEdits } = form.elements;
          const name = nameField.value.trim();
          if (!name) return 'Enter a folder name.';
          if (checkout.value === 'new' && !branch.value.trim()) return 'Enter a branch name.';
          const submit = dialog.querySelector('[type="submit"]');
          if (submit.disabled) return 'Creating worktree…';
          submit.disabled = true;
          H.call('POST', url + '/worktree', {
            name, start: start.value,
            ...(selection?.base ? { base: selection.base } : {}),
            ...(checkout.value === 'new' ? { branch: branch.value.trim() } : {}),
            ...(checkout.value === 'attach' ? { attach: true } : {}),
            ...(start.value === 'HEAD' && carryEdits?.checked ? { carryEdits: true } : {})
          }).then(({ path }) => {
            if (!dialog.open) { H.toast('Worktree created'); return; }
            dialog.close();
            startWorktreeSession(path);
          }, error => {
            submit.disabled = false;
            const message = dialog.querySelector('.dlg-error');
            message.textContent = error.message;
            message.hidden = false;
          });
          return 'Creating worktree…';
        }
      });
    }
    H.openDialog({
      title: worktree ? 'Worktree changes' : linked ? 'Commit changes' : 'Git changes', submit: 'Close',
      ...(worktree ? {text:worktree} : {}),
      fields: '<div class="ws-git"><label class="field ws-git-source" hidden><span>Review source</span><select class="input"><option value="">Checkout changes</option>' +
        (worktree ? '' : '<option value="commits">Commits</option>') + '</select></label>' +
        '<label class="field ws-git-history-base" hidden><span>Commit range</span><select class="input"><option value="">Current history</option></select></label>' +
        '<label class="field ws-git-commit" hidden><span>Commit</span><select class="input" aria-label="Commit"></select></label>' +
        '<div class="ws-git-head"><span role="status"></span><button class="btn sm" type="button">Refresh</button></div>' +
        (linked ? `<a class="btn sm" href="${esc(linked.href)}" target="_blank" rel="noopener noreferrer">Open in browser</a>` : '') +
        '<button class="btn sm btn-primary" type="button" data-git-init hidden>Initialize Git</button> ' +
        '<button class="btn sm" type="button" data-git-export hidden>Download full patch</button> ' +
        '<button class="btn sm btn-primary" type="button" data-git-create-commit hidden>Commit staged changes</button> ' +
        '<button class="btn sm" type="button" data-git-push hidden>Push branch</button> ' +
        '<button class="btn sm" type="button" data-git-publish hidden>Publish to GitHub</button> ' +
        '<button class="btn sm" type="button" data-git-pull-creation hidden>Create pull request</button> ' +
        '<button class="btn sm" type="button" data-git-commit-worktree hidden>Create worktree from commit</button><div class="ws-git-files"></div>' +
        '<details class="ws-git-worktrees" hidden><summary>Other worktrees</summary><p class="faint" aria-live="polite"></p><div class="ws-git-worktree-controls" hidden>' +
        '<select class="input" aria-label="Worktree"></select><button class="btn sm" type="button">Open worktree</button>' +
        '<button class="btn sm" type="button" data-worktree-review>Review changes</button><button class="btn sm" type="button" data-worktree-cleanup>Check cleanup</button>' +
        '<button class="btn sm" type="button" data-worktree-remove hidden>Remove worktree</button></div>' +
        '<p class="faint ws-worktree-status" role="status"></p><div class="ws-stash-actions ws-worktree-sessions" role="group" aria-label="Sessions in this worktree"></div>' +
        '<div class="faint ws-worktree-status" aria-live="polite" data-worktree-cleanup-result></div>' +
        '<button class="btn sm" type="button" data-git-create>Create worktree</button></details></div>',
      init(d) {
        d.querySelector('[data-cancel]').hidden = true;
        const status = d.querySelector('[role="status"]'), list = d.querySelector('.ws-git-files'), refresh = d.querySelector('.ws-git-head button');
        const find = diffFind(d,list);
        const source = d.querySelector('.ws-git-source select');
        const historyBase = d.querySelector('.ws-git-history-base select'), commit = d.querySelector('.ws-git-commit select');
        const commitWorktree = d.querySelector('[data-git-commit-worktree]');
        const createCommit = d.querySelector('[data-git-create-commit]');
        const initialize = d.querySelector('[data-git-init]');
        initialize.onclick = async () => {
          initialize.disabled = true;
          try {
            const {path,branch,revision} = await H.call('POST',url+'/preview-init',{});
            if (!d.open || d.inert) return;
            H.openDialog({
              title:'Initialize Git',submit:'Initialize Git',
              textHtml:'Create a local repository on <strong>'+esc(branch)+'</strong>. Existing files will be left unstaged.',
              fields:'<p class="faint">'+esc(path)+'</p>',
              onSubmit(form, dialog) {
                const submit = form.querySelector('[type=submit]'), error = form.querySelector('.dlg-error');
                if (submit.disabled) return 'Waiting for confirmation…';
                submit.disabled = true;
                void (async () => {
                  try {
                    let result;
                    if (window.heliosDesktop?.initializeGit) result = await window.heliosDesktop.initializeGit(id,{revision});
                    else {
                      const step = await H.auth.stepUp();
                      if (!dialog.open || dialog.inert) return;
                      result = await H.call('POST',url+'/submit-init',{revision},{'X-Helios-StepUp':step});
                    }
                    if (result.cancelled) { error.hidden = true; return; }
                    if (!result.path) throw Error(result.error || 'Could not initialize Git');
                    if (dialog.open) dialog.close();
                    if (d.open) void load();
                    else H.toast('Git repository initialized');
                  } catch (err) {
                    error.textContent = err.name==='NotAllowedError' ? 'Initialization cancelled' : err.message;
                    error.hidden = false;
                  } finally { submit.disabled = false; }
                })();
                return 'Waiting for confirmation…';
              }
            });
          } catch (err) {
            if (d.open) status.textContent = err.message;
          } finally { initialize.disabled = false; }
        };
        const pushBranch = d.querySelector('[data-git-push]');
        pushBranch.onclick = async () => {
          pushBranch.disabled = true;
          try { await openPushBranch(id,d); }
          finally { pushBranch.disabled = false; }
        };
        const publishRepository = d.querySelector('[data-git-publish]');
        publishRepository.onclick = async () => {
          publishRepository.disabled = true;
          try { await openPublishRepository(id,d,load); }
          finally { publishRepository.disabled = false; }
        };
        const pullCreation = d.querySelector('[data-git-pull-creation]');
        pullCreation.onclick = async () => {
          pullCreation.disabled = true;
          try { await openPullCreation(id,d); }
          finally { pullCreation.disabled = false; }
        };
        const download = d.querySelector('[data-git-export]');
        const picker = d.querySelector('.ws-git-worktrees'), choices = picker.querySelector('select');
        const message = picker.querySelector('p'), open = picker.querySelector('button');
        const checkoutStatus = picker.querySelector('.ws-worktree-status'), checkoutSessions = picker.querySelector('.ws-worktree-sessions');
        const cleanup = picker.querySelector('[data-worktree-cleanup]'), cleanupResult = picker.querySelector('[data-worktree-cleanup-result]');
        const remove = picker.querySelector('[data-worktree-remove]');
        let loadingWorktrees = false, worktreeSessions = [], checkoutRequest = 0;
        async function showWorktree() {
          const path = choices.value, request = ++checkoutRequest;
          checkoutStatus.textContent = '';
          checkoutSessions.replaceChildren();
          cleanup.disabled = !path;
          remove.hidden = true;
          cleanupResult.replaceChildren();
          if (!path) return;
          for (const session of worktreeSessions) {
            if (session.cwd!==path || session.archived) continue;
            const resume = el('button','btn sm','Resume '+displayTitle(session));
            resume.type = 'button';
            resume.onclick = () => {
              d.addEventListener('close',() => {
                H.addViews('chats',{[session.id]:H.workspace.view});
                openBesideProject(session.id);
              },{once:true});
              d.close();
            };
            checkoutSessions.appendChild(resume);
          }
          checkoutStatus.textContent = 'Checking for local changes…';
          try {
            const query = new URLSearchParams({worktrees:'1',checkout:path});
            const result = await H.call('GET',url+'?'+query);
            if (d.open && request===checkoutRequest) checkoutStatus.textContent = result?.changed === true ? 'Has local changes'
              : result?.changed === false ? 'No local changes reported' : 'Worktree status unavailable';
          } catch {
            if (d.open && request===checkoutRequest) checkoutStatus.textContent = 'Worktree status unavailable';
          }
        }
        cleanup.onclick = async () => {
          const request = checkoutRequest, path = choices.value;
          if (!path || cleanup.disabled) return;
          cleanup.disabled = true;
          remove.hidden = true;
          cleanupResult.textContent = 'Checking cleanup…';
          try {
            const query = new URLSearchParams({worktrees:'1', checkout:path, cleanup:'1'});
            const result = await H.call('GET',url+'?'+query);
            if (!d.open || request!==checkoutRequest) return;
            if (!Array.isArray(result?.blockers)) throw Error('Worktree cleanup check unavailable');
            if (!result.blockers.length) {
              cleanupResult.textContent = 'No cleanup blockers found.';
              remove.hidden = false;
              return;
            }
            const reasons = el('ul');
            for (const blocker of result.blockers) reasons.append(el('li',null,blocker));
            cleanupResult.replaceChildren(reasons);
          } catch (error) {
            if (d.open && request===checkoutRequest) cleanupResult.textContent = error.message;
          } finally {
            if (request===checkoutRequest) cleanup.disabled = false;
          }
        };
        remove.onclick = async () => {
          const path = choices.value, request = checkoutRequest;
          if (!path || remove.hidden || remove.disabled) return;
          remove.disabled = true;
          const removed = () => {
            H.toast('Worktree removed');
            if (d.open) void loadWorktrees();
          };
          try {
            if (window.heliosDesktop?.removeWorktree) {
              const result = await window.heliosDesktop.removeWorktree(id,path);
              if (result.cancelled) return;
              if (!result.ok) throw Error(result.error);
              removed();
              return;
            }
            const preview = await H.call('POST',url+'/preview-remove-worktree',{checkout:path});
            if (!d.open || request!==checkoutRequest) return;
            H.openDialog({
              title:'Remove worktree',submit:'Remove worktree',fields:'',
              text:'This deletes the checkout folder at '+preview.path+'. '+
                (preview.branch ? 'Git keeps the branch '+preview.branch+'.' : 'An existing branch or tag keeps the commit.'),
              onSubmit(form,dialog) {
                const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
                if (submit.disabled) return 'Waiting for confirmation…';
                submit.disabled = true;
                void (async () => {
                  try {
                    const step = await H.auth.stepUp();
                    if (!dialog.open) return;
                    await H.call('POST',url+'/submit-remove-worktree',{checkout:preview.path,revision:preview.revision},{'X-Helios-StepUp':step});
                    dialog.close();
                    removed();
                  } catch (e) {
                    error.textContent = e.name==='NotAllowedError' ? 'Removal cancelled' : e.message;
                  } finally { submit.disabled = false; }
                })();
                return 'Waiting for confirmation…';
              }
            });
          } catch (error) {
            if (d.open && request===checkoutRequest) {
              cleanupResult.textContent = error.message;
              remove.hidden = true;
            }
          } finally { remove.disabled = false; }
        };
        choices.onchange = showWorktree;
        async function loadWorktrees() {
          if (!picker.open || loadingWorktrees) return;
          loadingWorktrees = true;
          checkoutRequest++;
          const previous = choices.value;
          choices.parentElement.hidden = true;
          checkoutStatus.textContent = '';
          checkoutSessions.replaceChildren();
          cleanupResult.replaceChildren();
          remove.hidden = true;
          message.textContent = 'Reading worktrees…';
          try {
            const [result,sessions] = await Promise.all([H.call('GET', url + '?worktrees=1'), H.call('GET',BASE).catch(() => [])]);
            if (!d.open) return;
            worktreeSessions = sessions;
            choices.replaceChildren();
            for (const { path, branch } of result?.worktrees || []) {
              const option = el('option', null, `${branch || 'Detached HEAD'} (${path})`);
              option.value = path;
              choices.appendChild(option);
            }
            message.textContent = choices.length ? '' : 'No other available worktrees';
            choices.parentElement.hidden = choices.length === 0;
            if ([...choices.options].some(option => option.value===previous)) choices.value = previous;
            void showWorktree();
          } catch (error) { message.textContent = error.message; }
          finally { loadingWorktrees = false; }
        }
        picker.addEventListener('toggle',loadWorktrees);
        open.onclick = () => {
          if (!choices.value) return;
          d.close();
          startWorktreeSession(choices.value);
        };
        picker.querySelector('[data-worktree-review]').onclick = () => {
          const path = choices.value;
          if (!path) return;
          d.addEventListener('close',()=>openGitReview(id,null,null,path),{once:true});
          d.close();
        };
        picker.querySelector('[data-git-create]').onclick = () => {
          d.close();
          createWorktree();
        };
        let updatingIndex = false, commitDraft = '';
        createCommit.onclick = () => {
          let preview;
          H.openDialog({
            title:'Commit staged changes',submit:'Review commit',
            fields:'<label class="field"><span>Commit message</span><textarea class="input" name="message" rows="4" maxlength="4000"></textarea></label>' +
              '<div data-commit-preview hidden></div>',
            init(dialog) {
              const field = dialog.querySelector('[name="message"]');
              field.value = commitDraft;
              field.oninput = () => { commitDraft = field.value; };
              field.focus();
            },
            onSubmit(form, dialog) {
              const field = form.elements.message, submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
              const review = form.querySelector('[data-commit-preview]');
              if (submit.disabled) return 'Waiting for confirmation…';
              const message = field.value.trim();
              if (!message) return 'Enter a commit message.';
              submit.disabled = true;
              void (async () => {
                try {
                  if (!preview) {
                    const result = await H.call('POST',url+'/preview-commit',{message});
                    if (!dialog.open) return;
                    preview = result;
                    field.readOnly = true;
                    const paths = el('ul');
                    for (const path of preview.files) paths.appendChild(el('li',null,path));
                    review.replaceChildren(el('p','faint',preview.branch+' · '+preview.author),paths);
                    review.hidden = false;
                    submit.textContent = 'Create commit';
                    error.hidden = true;
                    return;
                  }
                  const input = {message:preview.message,revision:preview.revision};
                  let result;
                  if (window.heliosDesktop?.createCommit) result = await window.heliosDesktop.createCommit(id,input);
                  else {
                    const step = await H.auth.stepUp();
                    if (!dialog.open) return;
                    result = await H.call('POST',url+'/submit-commit',input,{'X-Helios-StepUp':step});
                  }
                  if (result.cancelled) { error.hidden = true; return; }
                  if (result.error) throw Error(result.error);
                  commitDraft = '';
                  H.toast('Commit created · '+result.commit.slice(0,12));
                  if (dialog.open) dialog.close();
                  if (d.open) void load();
                } catch (e) {
                  preview = undefined;
                  review.hidden = true;
                  field.readOnly = false;
                  submit.textContent = 'Review commit';
                  error.textContent = e.name==='NotAllowedError' ? 'Commit cancelled' : e.message;
                } finally { submit.disabled = false; }
              })();
              return preview ? 'Waiting for confirmation…' : 'Reading staged files…';
            }
          });
        };
        async function updateIndex(file, action, button, hunk) {
          if (updatingIndex || refresh.disabled) return;
          updatingIndex = true;
          const controls = [refresh,source,createCommit,...list.querySelectorAll('[data-index-action]')];
          for (const control of controls) control.disabled = true;
          try {
            await H.call('POST',url+'/index',{path:file.path,action,...(hunk ? {hunk} : {})});
            if (d.open) {
              H.toast(hunk ? (action==='stage' ? 'Change staged' : 'Change unstaged') : (action==='stage' ? 'File staged' : 'File unstaged'));
              await load(false,file.path);
            }
          } catch (error) {
            if (d.open) {
              H.toast(error.message);
              button.disabled = false;
              button.focus();
            }
          } finally {
            updatingIndex = false;
            for (const control of [...controls,...list.querySelectorAll('[data-index-action]')]) control.disabled = false;
          }
        }
        function showFile(file, revisionQuery) {
          const details = el('details', 'ws-diff'), summary = el('summary', null, file.path);
          const labels = { A: 'Added', D: 'Deleted', M: 'Modified', T: 'Type changed' };
          const kinds = revisionQuery ? [['', labels[file.status] || 'Patch']] : file.staged === '?' ? [['untracked', 'Untracked']] : [
            ...(file.staged !== ' ' ? [['staged', 'Staged']] : []),
            ...(file.working !== ' ' ? [['working', 'Working tree']] : [])
          ];
          details.appendChild(summary);
          if (!worktree && !revisionQuery) {
            const codes = file.staged + file.working;
            const unmerged = codes.includes('U') || codes==='AA' || codes==='DD';
            const actions = el('div','ws-stash-actions');
            function addAction(action,label) {
              const button = el('button','btn sm',label);
              button.type = 'button';
              button.dataset.indexAction = action;
              button.onclick = () => updateIndex(file,action,button);
              actions.appendChild(button);
            }
            if (file.working!==' ') addAction('stage','Stage file');
            if (file.staged!==' ' && file.staged!=='?' && !unmerged) addAction('unstage','Unstage file');
            if (actions.childElementCount) details.appendChild(actions);
          }
          const sections = [];
          let loading, displayed;
          function read() {
            return loading ??= Promise.all(kinds.map(async ([kind],index) => {
              const query = revisionQuery ? { path:file.path, ...revisionQuery } : { path:file.path,kind };
              try {
                const result = await readReview(query);
                return {patch:result?.patch,hunkRevision:result?.hunkRevision,open:async()=>{
                  details.open = true;
                  await display();
                  return sections[index]?.querySelector('pre');
                }};
              } catch(error) { return {error:error.message}; }
            }));
          }
          function display() {
            if (displayed) return displayed;
            for (const [,label] of kinds) {
              const section = el('section', 'ws-git-patch');
              section.append(el('h3',null,label),el('p','faint','Loading patch…'));
              sections.push(section);
              details.append(section);
            }
            displayed = read().then(patches => {
              if (!d.open || !details.isConnected) return;
              patches.forEach(({patch,error,hunkRevision},index)=>{
                const [kind,label] = kinds[index];
                const commitId = revisionQuery?.commit || (revisionQuery?.link && revisionQuery.revision);
                const patchSource = commitId ? 'Commit ' + commitId : revisionQuery?.base
                  ? 'Branch comparison against ' + baseLabel(revisionQuery.base) + ' (' + revisionQuery.revision + ')'
                  : label;
                sections[index].lastElementChild.replaceWith(patch ? patchCard(patch, file.path, kind, {
                  source: patchSource,
                  hunkAction: !worktree && !revisionQuery && hunkRevision && (kind === 'working' || kind === 'staged') ? {
                    action: kind === 'working' ? 'stage' : 'unstage',
                    label: kind === 'working' ? 'Stage change' : 'Unstage change',
                    busy: () => updatingIndex || refresh.disabled,
                    run: (index, button) => updateIndex(file, kind === 'working' ? 'stage' : 'unstage', button, {revision:hunkRevision,index})
                  } : undefined,
                  addDraft: addDraft && (text => {
                    d.addEventListener('close', () => addDraft(text), { once: true });
                    d.close();
                  })
                }) : el('p','faint',error || 'No patch available'));
              });
            });
            return displayed;
          }
          details.addEventListener('toggle',()=>{if(details.open)display();});
          find.add({ read, loaded:()=>!!displayed });
          return details;
        }
        let exportSelection;
        function showFiles(files, revisionQuery, focusedPath) {
          pushBranch.hidden = !!worktree || !!revisionQuery;
          pullCreation.hidden = !!worktree || !!revisionQuery;
          createCommit.hidden = !!worktree || !!revisionQuery || !files.some(file=>file.staged && file.staged!==' ' && file.staged!=='?');
          let focused;
          for (const file of files) {
            const details = list.appendChild(showFile(file, revisionQuery));
            if (file.path===focusedPath) focused = details;
          }
          if (!files.length) list.appendChild(el('p', 'faint', 'No changes to review'));
          if (files.length && revisionQuery) {
            exportSelection = revisionQuery;
            download.disabled = false;
            download.hidden = false;
          }
          find.finish();
          if (focused) {
            focused.open = true;
            focused.querySelector('summary').focus();
          }
        }
        const readReview = query => {
          if (worktree) query = {worktrees:'1',checkout:worktree,review:'1',...query};
          return H.call('GET',query ? url+'?'+new URLSearchParams(query) : url);
        };
        download.onclick = async () => {
          const selection = exportSelection;
          if (!selection || download.disabled) return;
          download.disabled = true;
          try {
            const result = await readReview({ ...selection, export: '1' });
            if (!d.open || exportSelection !== selection) return;
            if (result?.patch) {
              const id = selection.commit || (selection.link && selection.revision);
              downloadPatch(d, result.patch, id ? id.slice(0, 12) + '.patch' : 'comparison.patch');
              if (result.omitted) H.toast('Patch downloaded. Protected paths were excluded.');
            } else H.toast('No exportable changes');
          } catch (error) {
            if (d.open && exportSelection === selection) H.toast(error.message);
          } finally {
            if (exportSelection === selection) download.disabled = false;
          }
        };
        async function load(keepHistory = false, focusedPath) {
          const isHistory = source.value === 'commits';
          const base = isHistory ? historyBase.value : source.value;
          for (const control of [refresh, source, historyBase, commit]) control.disabled = true;
          historyBase.parentElement.hidden = !isHistory;
          initialize.hidden = true;
          commitWorktree.hidden = true;
          createCommit.hidden = true;
          pullCreation.hidden = true;
          pushBranch.hidden = true;
          publishRepository.hidden = true;
          download.hidden = true;
          exportSelection = undefined;
          if (!isHistory) commit.parentElement.hidden = true;
          status.textContent = linked ? 'Looking for the commit…' : isHistory ? 'Reading commits…' : 'Reading Git changes…';
          find.reset();
          list.replaceChildren();
          try {
            if (linked) {
              const selection = { link: linked.lookup };
              const result = await readReview(selection);
              status.textContent = result ? 'Changes in commit ' + result.commit.slice(0, 12) : 'This commit is unavailable in this checkout.';
              if (result) showFiles(result.files, { ...selection, revision: result.commit });
              return;
            }
            if (isHistory) {
              const range = base ? { base } : {};
              if (!keepHistory) {
                const previous = commit.value;
                commit.parentElement.hidden = true;
                const history = await readReview({ commits: '1', ...range });
                commit.replaceChildren();
                for (const { id, subject, date } of history?.commits || []) {
                  const option = el('option', null, `${id.slice(0, 12)} · ${date} · ${subject || '(No subject)'}`);
                  option.value = id;
                  commit.appendChild(option);
                }
                if ([...commit.options].some(option => option.value === previous)) commit.value = previous;
                commit.parentElement.hidden = commit.length === 0;
              }
              if (!commit.value) { status.textContent = 'No commits in this range'; return; }
              const selection = { commit: commit.value, ...range };
              const result = await readReview(selection);
              status.textContent = 'Changes in commit ' + selection.commit.slice(0, 12);
              showFiles(result?.files || [], selection);
              if (result) {
                commitWorktree.hidden = false;
                commitWorktree.onclick = () => {
                  d.close();
                  createWorktree(selection);
                };
              }
              return;
            }
            const result = await readReview(base ? { base } : null);
            status.textContent = result ? (base ? 'Changes since the merge base with ' + baseLabel(base) : result.branch) : worktree ? 'Worktree unavailable' : 'No Git repository at the project root.';
            initialize.hidden = !!worktree || !!base || !!result;
            picker.hidden = !!worktree || !result;
            if (result) {
              if (!base) {
                bases = result.bases || [];
                source.length = worktree ? 1 : 2;
                historyBase.length = 1;
                for (const ref of bases) {
                  const option = el('option', null, baseLabel(ref));
                  option.value = ref;
                  source.appendChild(option);
                  historyBase.appendChild(option.cloneNode(true));
                }
                source.parentElement.hidden = false;
              }
              publishRepository.hidden = !!worktree || !!base || result.canPublish !== true;
              const comparison = base ? { base, revision: result.revision } : null;
              showFiles(result.files, comparison, focusedPath);
              if (!publishRepository.hidden) pushBranch.hidden = pullCreation.hidden = true;
            }
          } catch (error) { status.textContent = error.message; }
          finally {
            for (const control of [refresh, source, historyBase, commit]) control.disabled = false;
            if (focusedPath && d.open && !list.querySelector('details[open]')) refresh.focus();
          }
        }
        source.onchange = historyBase.onchange = () => load();
        refresh.onclick = () => { void load(); void loadWorktrees(); };
        commit.onchange = () => load(true);
        load();
      },
      onSubmit: () => true
    });
  }

  function trackChanges(turn, e, addDraft) {
    if (e.t !== 'tool_call' && e.t !== 'tool_result') return;
    const key = JSON.stringify([e.sub || '', e.id]);
    if (e.t === 'tool_call') {
      const path = [e.input?.path, e.input?.file_path].find(value => typeof value === 'string' && value.trim());
      turn.changeCalls.set(key, { path, name: e.name, risk: e.risk });
      return;
    }
    const call = turn.changeCalls.get(key);
    turn.changeCalls.delete(key);
    const patch = typeof e.diff === 'string' ? e.diff : '';
    if (!e.ok || !(patch || call?.risk === 'write' && call.path)) return;
    if (!turn.review) {
      const detail = el('details', 'ws-turn-review'), summary = el('summary');
      detail.appendChild(summary);
      if (turn.prompt) turn.prompt.after(detail);
      else turn.group.prepend(detail);
      turn.review = { detail, summary, files: new Map(), unknown: false };
    }
    const review = turn.review;
    // Unknown paths get their own entry, since two patches from one tool may refer to different files.
    const path = call?.path, fileKey = path ? 'file:' + path : 'result:' + key;
    let file = review.files.get(fileKey);
    if (!file) {
      const detail = el('details', 'ws-diff'), patches = [];
      detail.appendChild(el('summary', null, path || (call ? 'Patch from ' + call.name : 'Recorded patch')));
      let number = 0;
      file = { detail, patches, render() {
        if (!detail.open) return;
        for (const patch of patches.splice(0)) detail.appendChild(patch ? patchCard(patch, path, String(++number), {
          source: 'Recorded turn change', addDraft
        }) : el('p', 'ws-line faint', 'No patch recorded'));
      } };
      detail.addEventListener('toggle', file.render);
      review.detail.appendChild(detail);
      review.files.set(fileKey, file);
      if (!path) review.unknown = true;
      const n = review.files.size;
      const unit = review.unknown ? (n === 1 ? 'entry' : 'entries') : (n === 1 ? 'file' : 'files');
      review.summary.textContent = `Review changes (${n} ${unit})`;
    }
    file.patches.push(patch);
    file.render();
  }

  /* ---------- the session list (the Chats tree's Projects group) ---------- */
  const organizationUrl = '/api/harness/projects/organization';
  const modelOptions = () => H.MODELS.map(([model]) => `<option>${esc(model)}</option>`).join('');
  const checkoutField = label => `<label class="field"><span>${label}</span><select class="input" name="checkout"><option value="folder">Use project folder</option><option value="worktree">Create worktree</option></select></label>`;
  const versionField = '<label class="field" hidden><span>Model version</span><input class="input" name="model" maxlength="80" autocomplete="off" spellcheck="false" placeholder="Use global model"></label><datalist></datalist>';
  const effortField = '<label class="field" hidden><span>Reasoning effort</span><select class="input" name="effort"></select></label>';
  let organization = [], organizationVersion = 0, organizationLoaded = false, organizationLoading = false;
  let modelListId = 0;
  function modelVersion(dialog, backend, input = dialog.querySelector('[name="model"]')) {
    const options = input.parentElement.nextElementSibling;
    options.id = 'ws-model-list-'+(++modelListId);
    input.setAttribute('list',options.id);
    let catalog;
    return (value = '') => {
      const kind = backend().toLowerCase();
      input.disabled = kind!=='claude' && kind!=='codex';
      input.parentElement.hidden = input.disabled;
      input.value = value;
      options.replaceChildren();
      if (input.disabled) return;
      catalog ??= H.call('GET','/api/agent-models').catch(() => null);
      catalog.then(data => {
        if (dialog.open && backend().toLowerCase()===kind) {
          options.replaceChildren(...(data?.[kind]?.models || []).map(({id,label}) => new Option(label,id)));
        }
      });
    };
  }
  const selectedModel = form => form.elements.model.disabled ? '' : form.elements.model.value.trim();
  const modelCaps = new Map(), noModelCaps = {levels:[]};
  const capsKey = (backend,model) => backend+':'+model;
  function requestModelCaps(backend,model) {
    const key = capsKey(backend,model), found = modelCaps.get(key);
    if (found && (!found.value || found.expires>Date.now())) return found;
    const query = new URLSearchParams({provider:backend.toLowerCase(),model});
    const entry = { pending:H.call('GET','/api/models/capabilities?'+query).then(value => {
      entry.value = value;
      entry.expires = Date.now()+5*60_000;
      return value;
    }, () => {
      if (modelCaps.get(key)===entry) modelCaps.delete(key);
      return noModelCaps;
    }) };
    modelCaps.delete(key);
    modelCaps.set(key,entry);
    if (modelCaps.size>32) modelCaps.delete(modelCaps.keys().next().value);
    return entry;
  }
  function sessionEffort(form) {
    const {backend,effort,model} = form.elements;
    let request = 0;
    function update(wanted = effort.value) {
      const current = ++request, provider = backend.value, version = selectedModel(form);
      function render(capabilities) {
        const view = own(provider) ? {levels:[],shown:''} : H.effortView(provider,EFFORT[wanted] || EFFORT.medium,{capabilities});
        const levels = Object.entries(EFFORT).filter(([,label]) => view.levels.includes(label));
        effort.replaceChildren(...levels.map(([key,label]) => new Option(label,key,label===view.shown,label===view.shown)));
        if (!levels.length && version) effort.add(new Option('',wanted || 'medium',true,true));
        effort.closest('label').hidden = !levels.length;
        effort.disabled = false;
      }
      if (!version || !/^[A-Za-z0-9][\w.:-]{0,79}$/.test(version)) { render(); return; }
      const entry = requestModelCaps(provider,version);
      if (entry.value) { render(entry.value); return; }
      effort.disabled = true;
      effort.replaceChildren(new Option(EFFORT[wanted] || EFFORT.medium,wanted || 'medium',true,true));
      entry.pending.then(caps => {
        if (current===request && form.isConnected && selectedModel(form)===version) render(caps);
      });
    }
    model.addEventListener('change',() => update());
    return update;
  }
  async function updateProjectOrganization(folder, patch) {
    organization = await H.call('POST', organizationUrl, { folder, ...patch });
    organizationVersion++;
    H.emit('project-sessions');
    H.chatsTree();
  }
  async function loadOrganization() {
    const version = organizationVersion;
    const rows = await H.call('GET', organizationUrl);
    if (version === organizationVersion) { organization = rows; H.emit('project-sessions'); }
    organizationLoaded = true;
  }
  function prefixedWorktreeBranch(prefix,name) {
    const suffix = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
    return prefix && suffix ? prefix+suffix.slice(0,120-prefix.length).replace(/-$/,'') : '';
  }
  function bindWorktreeBranch(name,branch) {
    let prefix = '', manual = !!branch.value;
    function suggest() {
      if (manual) return;
      branch.value = prefixedWorktreeBranch(prefix,name.value);
    }
    name.addEventListener('input',suggest);
    branch.addEventListener('input',() => { manual = true; });
    return (next, reset = false) => {
      prefix = next || '';
      if (reset) manual = false;
      suggest();
    };
  }
  function suggestWorktreeBranch(dialog,id) {
    const {name,branch} = dialog.querySelector('form').elements;
    const setPrefix = bindWorktreeBranch(name,branch);
    const session = list.find(item => item.id===id);
    function apply(source) {
      if (source && dialog.open) setPrefix(organization.find(item => item.folder===(source.projectRoot || source.cwd))?.defaults?.branchPrefix);
    }
    apply(session);
    Promise.all([loadOrganization(),session || H.call('GET',`${BASE}/${id}`)]).then(([,source]) => apply(source)).catch(() => {});
  }
  H.workspace.suggestWorktreeBranch = suggestWorktreeBranch;
  function loadInitialOrganization() {
    if (organizationLoaded || organizationLoading) return;
    organizationLoading = true;
    loadOrganization().then(() => H.chatsTree?.()).catch(() => {}).finally(() => { organizationLoading = false; });
  }
  async function refresh() {
    let next;
    try { next = await H.call('GET', BASE); } catch (e) { return; }
    const previous = new Map(list.map(session => [session.id,session]));
    list = next;
    for (const session of list) notifyTerminalSettlement(session, previous.get(session.id));
    H.addViews('chats', Object.fromEntries(list.map(s => [s.id, H.workspace.view])));
    H.emit('project-sessions');
    if (H.chatsTree) H.chatsTree();
  }
  H.workspace.projects = () => {
    const rows = new Map(H.data.list('chats').map(chat=>[chat.id,chat]));
    return list.map(session=>{
      const row = rows.get(session.id);
      return {...session,title:row?.title || session.title,workspaceState:row?.workspaceState,workspaceActivityAt:row?.workspaceActivityAt};
    })
      .sort((a,b)=>String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  };
  H.workspace.projectOrganization = () => organization;
  H.workspace.chatFind = (node, log) => projectFind(node, log, ':scope > :is(.ws-rec,.cx-new) > .entry', 'Find in chat');
  H.workspace.reviewGithubPull = (id, link) => {
    const linked = H.workspace.projects().find(session => !session.archived && session.pullRequests?.some(pr => pr.url === link));
    openBesideProject(linked?.id || id)?.openPullReview(link);
  };
  H.workspace.discussGithubIssue = (id, title, link) => {
    const pane = openBesideProject(id);
    if (pane) pane.appendDraft('Help me understand this GitHub issue.\n\n' + title + '\n' + link);
  };
  function cacheSession(summary) {
    const at = list.findIndex(item=>item.id===summary.id);
    const previous = list[at];
    if (at >= 0) list[at] = summary;
    else list.push(summary);
    notifyTerminalSettlement(summary, previous);
    H.emit('project-sessions');
    H.chatsTree();
  }
  function notifyTerminalSettlement(session, previous) {
    if (!previous || !!session.settled !== !!previous.settled) window.heliosDesktop?.terminalSessionChanged?.(session.id);
  }
  H.workspace.openGithubIssueDraft = (session,draft) => {
    cacheSession(session);
    H.addViews('chats',{[session.id]:H.workspace.view});
    openBesideProject(session.id)?.appendDraft(draft);
  };
  H.workspace.setGithubIssueLink = async (id, link, remove) => {
    const summary = await H.call('POST',BASE+'/'+id+'/pull/issue-link',{link,remove});
    const pane = H.workspace.windows().find(w=>w.leaf.kind==='project'&&w.leaf.id===id)?.pane;
    if (pane) pane.applySession(summary);
    else cacheSession(summary);
    return summary;
  };
  function projectSessionDefaults(path) {
    const saved = organization.find(p => p.folder===path)?.defaults;
    H.openDialog({
      title: 'Session defaults', textHtml: `Settings for new sessions in <strong>${esc(path)}</strong>.`, submit: 'Save',
      fields: `<label class="field"><span>Model</span><select class="input" name="backend">${modelOptions()}</select></label>` + versionField + effortField + checkoutField('Default checkout') +
        '<label class="field"><span>Worktree branch prefix</span><input class="input" name="branchPrefix" maxlength="60" placeholder="feature/" autocomplete="off" spellcheck="false">' +
        '<span class="hint">Suggest a branch name from the worktree folder name.</span></label>',
      init(dialog) {
        const form = dialog.querySelector('form'), {backend,checkout,branchPrefix} = form.elements;
        const setModelVersion = modelVersion(dialog,() => backend.value);
        const updateEffort = sessionEffort(form);
        backend.value = saved?.backend || 'Auto';
        checkout.value = saved?.checkout || 'folder';
        branchPrefix.value = saved?.branchPrefix || '';
        setModelVersion(saved?.model);
        updateEffort(saved?.effort || 'medium');
        backend.onchange = () => { setModelVersion(); updateEffort(); };
        if (saved) {
          const reset = el('button','btn btn-ghost','Reset defaults');
          reset.type = 'button';
          reset.onclick = () => {
            backend.value = 'Auto';
            checkout.value = 'folder';
            branchPrefix.value = '';
            setModelVersion();
            updateEffort('medium');
            form.requestSubmit();
          };
          form.querySelector('.dlg-foot').prepend(reset);
        }
      },
      onSubmit(form, dialog) {
        const {backend,effort,checkout,branchPrefix} = form.elements, button = form.querySelector('[type=submit]'), error = form.querySelector('.dlg-error');
        if (button.disabled) return '';
        button.disabled = true;
        const model = selectedModel(form);
        const prefix = branchPrefix.value.trim();
        const defaults = {backend:backend.value, effort:effort.value || 'medium', ...(model ? {model} : {}),
          ...(checkout.value==='worktree' ? {checkout:'worktree'} : {}), ...(prefix ? {branchPrefix:prefix.endsWith('/') ? prefix : prefix+'/'} : {})};
        const standard = defaults.backend==='Auto' && defaults.effort==='medium' && !defaults.checkout && !defaults.branchPrefix;
        updateProjectOrganization(path,{defaults:standard?null:defaults}).then(
          () => dialog.close(), e => { error.textContent = e.message; error.hidden = false; }
        ).finally(() => { button.disabled = false; });
        return '';
      }
    });
  }
  function organizeProjects() {
    H.openDialog({
      title: 'Organize projects', submit: 'Close',
      fields: '<div class="ws-stash-list"></div>',
      init(dialog) {
        dialog.querySelector('[data-cancel]').hidden = true;
        const target = dialog.querySelector('.ws-stash-list');
        const folders = () => [...new Set([...list.map(s => s.projectRoot || s.cwd), ...organization.map(p => p.folder)])].sort();
        function render() {
          target.replaceChildren();
          for (const path of folders()) {
            const state = organization.find(p => p.folder === path) || {};
            const row = el('div', 'ws-stash-entry'), actions = el('div', 'ws-stash-actions');
            row.dataset.projectFolder = path;
            row.append(el('p', null, path));
            if (state.archived) row.append(el('span', 'faint', 'Archived'));
            const defaults = el('button','btn sm','Session defaults');
            defaults.type = 'button';
            defaults.onclick = () => projectSessionDefaults(path);
            actions.appendChild(defaults);
            function add(label, key) {
              const button = el('button', 'btn sm', label);
              button.type = 'button';
              button.onclick = async () => {
                target.querySelectorAll('button').forEach(b => { b.disabled = true; });
                try {
                  await updateProjectOrganization(path, { [key]: !state[key] });
                } catch (error) { H.toast(error.message); }
                finally { if (dialog.open) render(); }
              };
              actions.appendChild(button);
            }
            if (!state.archived) add(state.pinned ? 'Unpin' : 'Pin', 'pinned');
            add(state.archived ? 'Unarchive' : 'Archive', 'archived');
            row.appendChild(actions);
            target.appendChild(row);
          }
          if (!target.childElementCount) target.appendChild(el('p', 'faint', 'No projects yet'));
        }
        target.appendChild(el('p', 'faint', 'Loading projects…'));
        loadOrganization().then(() => { if (dialog.open) { H.chatsTree(); render(); } }, error => { target.textContent = error.message; });
      },
      onSubmit: () => true
    });
  }
  const firstMessageDrafts = new Map();
  const firstMessageField = '<label class="field"><span>First message draft</span>' +
    '<textarea class="input" name="firstMessage" rows="4" maxlength="200000" placeholder="What should Helios work on in this repository?"></textarea></label>';
  let resumeClone;
  H.workspace.cloneProject = function () {
    if (resumeClone) { resumeClone(); return; }
    const browse = window.heliosDesktop?.chooseProjectFolder;
    let preview, pickedParent;
    H.openDialog({
      title: 'Clone GitHub repository', submit: 'Review clone',
      text: 'Download a repository into an existing folder, then set up a project chat.',
      fields: H.dialogField('Repository', 'repository', 'owner/repo or https://github.com/owner/repo') +
        '<div class="ws-project-folder-field"><label class="field"><span>Parent folder</span><input class="input" name="parent" autocomplete="off" spellcheck="false" placeholder="An absolute path"></label>' +
        (browse ? '<button type="button" class="btn" data-browse-clone-folder>Browse folder</button>' : '') +
        '</div><div data-clone-review></div>' + firstMessageField,
      init(dialog) {
        const form = dialog.querySelector('form'), button = dialog.querySelector('[data-browse-clone-folder]');
        if (button) button.onclick = async () => {
          const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
          button.disabled = submit.disabled = true;
          try {
            const result = await browse();
            if (!dialog.open || dialog.inert || !dialog.isConnected) return;
            if (!result?.ok) throw new Error(result?.error || 'Could not choose a folder.');
            if (result.path) { pickedParent = result.path; form.elements.parent.value = result.path; error.hidden = true; form.elements.parent.focus(); }
          } catch (err) {
            if (dialog.open && !dialog.inert && dialog.isConnected) { error.textContent = err.message; error.hidden = false; }
          } finally { button.disabled = submit.disabled = false; }
        };
      },
      onSubmit(form, dialog) {
        const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
        const review = form.querySelector('[data-clone-review]');
        const controls = [form.elements.repository, form.elements.parent, form.querySelector('[data-browse-clone-folder]')].filter(Boolean);
        if (submit.disabled) return 'Waiting for confirmation…';
        const entered = form.elements.parent.value;
        const parent = entered===pickedParent ? entered : entered.trim();
        if (!preview && (!form.elements.repository.value.trim() || !parent)) return 'Enter a repository and parent folder.';
        submit.disabled = true;
        controls.forEach(control => control.disabled = true);
        void (async () => {
          let reopen;
          const cancel = form.querySelector('[data-cancel]');
          try {
            if (!preview) {
              preview = await H.call('POST', '/api/harness/projects/preview-clone', {
                repository: form.elements.repository.value.trim(), parent
              });
              if (!dialog.open || dialog.inert) return;
              review.replaceChildren(el('p', null, 'Repository: ' + preview.repository), el('p', null, 'Destination: ' + preview.path));
              const edit = el('button','btn sm','Edit clone details');
              edit.type = 'button';
              edit.onclick = () => {
                if (submit.disabled) return;
                preview = undefined;
                review.replaceChildren();
                controls.forEach(control=>{ control.disabled = false; });
                submit.textContent = 'Review clone';
                form.elements.repository.focus();
              };
              review.append(edit);
              submit.textContent = 'Clone repository';
              error.hidden = true;
              return;
            }
            submit.textContent = 'Cloning…';
            cancel.textContent = 'Hide';
            const resumeAfterClose = () => resumeClone?.();
            reopen = () => {
              if (dialog.isConnected && (dialog.inert || !dialog.open)) {
                dialog.addEventListener('close', resumeAfterClose, {once:true});
                return;
              }
              if (!dialog.open) {
                document.body.append(dialog);
                dialog.showModal();
              }
              form.elements.firstMessage.focus();
            };
            resumeClone = reopen;
            queueMicrotask(() => { if (dialog.open && !dialog.inert) form.elements.firstMessage.focus(); });
            let result;
            if (window.heliosDesktop?.cloneProject) result = await window.heliosDesktop.cloneProject({repository: preview.repository, parent: preview.parent});
            else {
              const step = await H.auth.stepUp();
              if (!dialog.open || dialog.inert) return;
              result = await H.call('POST', '/api/harness/projects/submit-clone', {
                repository: preview.repository, parent: preview.parent, revision: preview.revision
              }, {'X-Helios-StepUp': step});
            }
            if (result?.cancelled) { submit.textContent = 'Clone repository'; error.hidden = true; return; }
            if (!result?.path) throw Error(result?.error || 'Could not clone the repository');
            const setup = () => {
              if (resumeClone !== setup) return;
              resumeClone = undefined;
              H.workspace.newProject(result.path, undefined, {firstMessage:form.elements.firstMessage.value});
            };
            resumeClone = setup;
            if (!dialog.open || dialog.inert) {
              H.toast('Repository cloned to ' + result.path, {action:{label:'Set up project',run:setup}});
              return;
            }
            dialog.addEventListener('close', setup, {once: true});
            dialog.close();
          } catch (err) {
            preview = undefined;
            review.replaceChildren();
            submit.textContent = 'Review clone';
            error.textContent = err.name === 'NotAllowedError' ? 'Clone cancelled' : err.message;
            error.hidden = false;
            if (!dialog.open) H.toast(error.textContent);
          } finally {
            if (reopen && resumeClone === reopen) resumeClone = undefined;
            cancel.textContent = 'Cancel';
            submit.disabled = false;
            if (!preview) controls.forEach(control => control.disabled = false);
          }
        })();
        return preview ? 'Cloning repository…' : 'Checking repository…';
      }
    });
  };
  H.workspace.newProject = function (cwd = '', projectRoot, { browse: browseOnOpen = false, firstMessage } = {}) {
    if (browseOnOpen) {
      const button = document.querySelector('dialog[open]:not([inert]) [data-browse-folder]');
      if (button) { button.click(); return; }
    }
    let busy = false, pickedFolder, comparing = false;
    const archived = new Set(organization.filter(p => p.archived).map(p => p.folder));
    const pinned = organization.filter(p => p.pinned && !p.archived).map(p => p.folder);
    const dirs = [...new Set([...pinned, ...list.filter(s => !archived.has(s.projectRoot || s.cwd)).flatMap(s => s.projectRoot ? [s.projectRoot, s.cwd] : [s.cwd])])];
    const browse = window.heliosDesktop?.chooseProjectFolder;
    const folderPath = value => value===cwd || value===pickedFolder ? value : value.trim();
    const mac = /Mac|iP/.test(navigator.platform);
    H.openDialog({ title: cwd ? 'New session' : 'New project', text: 'Helios works in this folder and asks before it changes anything, unless you pick another mode.', submit: 'Create',
      fields: `<div class="ws-project-folder-field"><label class="field"><span>Folder</span><input class="input" name="cwd" list="ws-dirs" autocomplete="off" spellcheck="false" placeholder="An absolute path" value="${esc(cwd)}">` +
        `<datalist id="ws-dirs">${dirs.map(d => `<option value="${esc(d)}">`).join('')}</datalist></label>` +
        (browse ? '<button type="button" class="btn" data-browse-folder>Browse folder</button>' : '') + '</div>' +
        (!cwd ? '<div><button type="button" class="btn sm" data-open-clone>Clone from GitHub</button></div>' : '') +
        checkoutField('Checkout') +
        '<div data-session-worktree hidden><label class="field"><span>Starting branch</span>' +
        '<select class="input" name="worktreeStart"><option value="HEAD">Current checkout</option></select></label>' +
        '<p class="hint" data-worktree-base-status role="status" hidden></p></div>' +
        '<label class="field" data-session-worktree data-single-worktree hidden><span>Worktree folder name</span><input class="input" name="worktreeName" maxlength="100" autocomplete="off" spellcheck="false">' +
        '<span class="hint">Background starts can name the sibling worktree automatically.</span></label>' +
        '<label class="field" data-session-worktree data-single-worktree hidden><span>Worktree branch</span><input class="input" name="worktreeBranch" maxlength="120" placeholder="helios/my-change" autocomplete="off" spellcheck="false">' +
        '<span class="hint">Leave blank for detached HEAD.</span></label>' +
        '<div data-session-worktree hidden>' + carryEditsField + '</div>' +
        `<label class="field"><span>Model</span><select class="input" name="backend">${modelOptions()}` +
        `<optgroup label="${OWN}">${TOOLS.map(t => `<option>${t}</option>`).join('')}</optgroup></select>` +
        `<span class="hint" data-own hidden>Edits and commands in this folder run without asking.</span></label>` +
        versionField + effortField +
        '<div data-compare-control hidden><button class="btn sm" type="button" data-compare-toggle aria-expanded="false">Compare models</button>' +
        '<div data-compare-panel hidden><p class="hint">Run the same prompt with up to eight models, each in its own worktree.</p>' +
        '<div class="ws-stash-list" data-compare-rows></div><button class="btn sm" type="button" data-add-comparison>Add model</button></div></div>' +
        `<label class="field" data-mode><span>Mode</span><select class="input" name="mode">${MODES.map(m => `<option value="${m[0]}">${m[1]}</option>`).join('')}</select></label>` +
        firstMessageField + '<div data-started-project role="status" hidden></div><div class="ws-stash-list" data-comparison-results aria-live="polite" hidden></div>',
      init(d) {
        const form = d.querySelector('form'), {cwd:input,backend,model,effort,checkout,worktreeStart,worktreeName,worktreeBranch,carryEdits,firstMessage:message} = form.elements;
        message.value = firstMessage ?? '';
        const setModelVersion = modelVersion(d,() => backend.value);
        const updateEffort = sessionEffort(form);
        const setBranchPrefix = bindWorktreeBranch(worktreeName,worktreeBranch);
        const background = el('button','btn','Start in background');
        background.type = 'button';
        background.title = H.chatKeys.modifierLabel;
        background.setAttribute('aria-keyshortcuts',mac?'Meta+Enter':'Control+Enter');
        const submit = form.querySelector('[type=submit]');
        submit.before(background);
        const compareControl = d.querySelector('[data-compare-control]'), compareToggle = d.querySelector('[data-compare-toggle]');
        const comparePanel = d.querySelector('[data-compare-panel]'), rows = d.querySelector('[data-compare-rows]'), addModel = d.querySelector('[data-add-comparison]');
        function addComparisonModel() {
          if (rows.childElementCount>=7) return;
          const row = el('div','ws-stash-entry');
          row.innerHTML = '<label class="field"><span>Additional model</span><select class="input" data-compare-backend>'+modelOptions()+'</select></label>' +
            '<label class="field"><span>Model version</span><input class="input" data-compare-version maxlength="80" autocomplete="off" spellcheck="false" placeholder="Use global model"></label><datalist></datalist>';
          const select = row.querySelector('select'), version = row.querySelector('input');
          const used = new Set([backend.value,...[...rows.querySelectorAll('select')].map(other=>other.value)]);
          select.value = [...select.options].find(option=>option.value!=='Auto'&&!used.has(option.value))?.value || backend.value;
          const displayVersion = modelVersion(d,()=>select.value,version);
          displayVersion();
          select.onchange = () => displayVersion();
          const remove = el('button','btn sm','Remove model');
          remove.type = 'button';
          remove.onclick = () => {
            row.remove();
            if (!rows.childElementCount) comparing = false;
            updateComparison();
          };
          row.append(remove);
          rows.append(row);
          updateComparison();
          select.focus();
        }
        addModel.onclick = addComparisonModel;
        compareToggle.onclick = () => {
          comparing = !comparing;
          if (comparing && !rows.childElementCount) addComparisonModel();
          updateComparison();
        };
        function updateComparison() {
          const isolated = checkout.value==='worktree', active = comparing && isolated;
          compareControl.hidden = !isolated;
          comparePanel.hidden = !active;
          compareToggle.textContent = active ? 'Use one model' : 'Compare models';
          compareToggle.setAttribute('aria-expanded',String(active));
          addModel.disabled = rows.childElementCount>=7;
          for (const field of d.querySelectorAll('[data-single-worktree]')) field.hidden = !isolated || active;
          background.hidden = active;
          submit.textContent = active ? 'Start comparison' : 'Create';
        }
        const updateStart = () => { background.disabled = busy || !message.value.trim(); };
        message.addEventListener('input',updateStart);
        updateStart();
        let chosen = false, applied;
        let checkoutEdited = false;
        const worktreeOption = checkout.querySelector('[value="worktree"]');
        const baseStatus = d.querySelector('[data-worktree-base-status]');
        let baseFolder, baseRequested = false, baseVersion = 0, baseTimer;
        const explainBase = text => { baseStatus.textContent = text; baseStatus.hidden = !text; };
        function updateCarryEdits() {
          carryEdits.disabled = worktreeStart.value!=='HEAD' || worktreeStart.options[0].disabled;
          carryEdits.closest('[data-session-worktree]').hidden = checkout.value!=='worktree' || carryEdits.disabled;
        }
        worktreeStart.onchange = updateCarryEdits;
        d.addEventListener('close',()=>clearTimeout(baseTimer));
        function readWorktreeBases() {
          const folder = folderPath(input.value);
          if (folder!==baseFolder) {
            baseFolder = folder;
            ++baseVersion;
            clearTimeout(baseTimer);
            baseRequested = false;
            worktreeStart.replaceChildren(new Option('Current checkout','HEAD'));
            explainBase('');
          }
          if (checkout.value!=='worktree' || !folder.startsWith('/') || baseRequested) return;
          baseRequested = true;
          const version = baseVersion;
          explainBase('Reading branches…');
          baseTimer = setTimeout(async()=>{
            try {
              const result = await H.call('POST','/api/harness/projects/worktree-bases',{folder});
              if (version!==baseVersion || !d.open || d.inert) return;
              const current = worktreeStart.options[0];
              if (result?.branch) current.textContent = 'Current checkout ('+result.branch+')';
              current.disabled = !result?.hasHead;
              for (const [prefix,label] of [['refs/heads/','Local branches'],['refs/remotes/','Remote-tracking branches']]) {
                const options = (result?.bases || []).filter(ref=>ref.startsWith(prefix));
                if (!options.length) continue;
                const group = el('optgroup');
                group.label = label;
                group.append(...options.map(ref=>new Option(ref.slice(prefix.length),ref)));
                worktreeStart.appendChild(group);
              }
              explainBase(!result ? 'Open a Git checkout to choose a starting branch.' : result.hasHead ? '' :
                result.bases.length ? 'Choose a branch with a commit.' : 'Create a commit before opening a worktree.');
              updateCarryEdits();
            } catch (error) {
              if (version===baseVersion && d.open && !d.inert) explainBase(error.message);
            }
          },150);
        }
        function updateCheckout() {
          worktreeOption.disabled = own(backend.value);
          if (worktreeOption.disabled) checkout.value = 'folder';
          for (const field of d.querySelectorAll('[data-session-worktree]')) field.hidden = checkout.value !== 'worktree';
          readWorktreeBases();
          updateCarryEdits();
          updateComparison();
        }
        function updateModel(wanted) {
          d.querySelector('[data-own]').hidden = !own(backend.value);
          d.querySelector('[data-mode]').hidden = own(backend.value);
          updateEffort(wanted);
          updateCheckout();
        }
        function applyDefaults() {
          const entered = folderPath(input.value);
          const saved = projectDefaults(entered);
          if (saved===applied) return;
          applied = saved;
          backend.value = saved?.backend || 'Auto';
          setModelVersion(saved?.model);
          setBranchPrefix(saved?.branchPrefix);
          if (!checkoutEdited) checkout.value = entered===cwd && projectRoot ? 'folder' : saved?.checkout || 'folder';
          updateModel(saved?.effort);
        }
        setModelVersion(); updateModel();
        applyDefaults();
        input.oninput = () => { applyDefaults(); updateCheckout(); };
        const browseButton = d.querySelector('[data-browse-folder]');
        const cloneButton = d.querySelector('[data-open-clone]');
        if (cloneButton) cloneButton.onclick = () => {
          d.addEventListener('close',H.workspace.cloneProject,{once:true});
          d.close();
        };
        const error = d.querySelector('.dlg-error');
        const start = () => {
          const feedback = launch(form,d,true,() => {
            worktreeName.value = worktreeBranch.value = '';
            setBranchPrefix(applied?.branchPrefix,true);
            updateStart();
            message.focus();
          });
          error.textContent = feedback;
          error.hidden = false;
        };
        background.onclick = start;
        message.addEventListener('keydown',e => {
          if (e.defaultPrevented || e.isComposing || e.key!=='Enter' || e.shiftKey || e.altKey ||
              !(mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return;
          e.preventDefault();
          if (e.repeat || busy || !message.value.trim()) return;
          if (comparing && checkout.value==='worktree') submit.click();
          else start();
        });
        if (browseButton) browseButton.onclick = async () => {
          if (browseButton.disabled || busy) return;
          const submit = form.querySelector('[type="submit"]');
          browseButton.disabled = submit.disabled = true;
          try {
            const result = await browse();
            if (!d.open || d.inert || !d.isConnected) return;
            if (!result?.ok) throw new Error(result?.error || 'Could not choose a folder.');
            if (result.path) {
              pickedFolder = result.path;
              input.value = result.path;
              applyDefaults();
              updateCheckout();
              error.hidden = true;
              input.focus();
            }
          } catch (err) {
            if (d.open && !d.inert && d.isConnected) {
              error.textContent = err.message || 'Could not choose a folder.';
              error.hidden = false;
            }
          } finally { browseButton.disabled = submit.disabled = false; }
        };
        backend.onchange = () => { chosen = true; setModelVersion(); updateModel(effort.value); };
        model.oninput = () => { chosen = true; };
        effort.onchange = () => { chosen = true; };
        loadOrganization().then(() => { if (d.open && !busy && !chosen) applyDefaults(); }).catch(() => {});
        checkout.onchange = () => { checkoutEdited = true; updateCheckout(); };
        if (browseOnOpen) browseButton?.click();
      },
      onSubmit: (form,d) => comparing && form.elements.checkout.value==='worktree' ? launchComparison(form,d) : launch(form,d)
    });
    function lockLaunch(form) {
      busy = true;
      const controls = [...form.querySelectorAll('input, textarea, select, button:not([data-cancel])')].filter(control=>!control.disabled);
      controls.forEach(control=>{control.disabled=true;});
      return () => {
        busy = false;
        controls.forEach(control=>{control.disabled=false;});
      };
    }
    function openProjectChat(id) {
      H.addViews('chats', { [id]: H.workspace.view });
      if (H.current.section==='chats') H.workspace.open({kind:'project',id},'tab');
      else H.navigate('chats',id);
    }
    function baseFor(form) {
      const {worktreeStart,carryEdits} = form.elements, start = worktreeStart.value;
      if (!start || worktreeStart.selectedOptions[0]?.disabled) return null;
      return start!=='HEAD' ? {start} : carryEdits.checked ? {carryEdits:true} : {};
    }
    function projectDefaults(folder) {
      const project = (folder===cwd && projectRoot) || list.find(s=>s.cwd===folder)?.projectRoot || folder;
      return organization.find(p=>p.folder===project)?.defaults;
    }
    function launchComparison(form,d) {
      if (busy) return 'Starting comparison…';
      const {cwd:folderInput,firstMessage,backend,effort,mode} = form.elements;
      const folder = folderPath(folderInput.value), text = firstMessage.value.trim(), worktree = baseFor(form);
      if (!folder) return 'Choose a folder.';
      if (!text) return 'Enter a first message.';
      if (!worktree) return 'Choose a starting branch with a commit.';
      const branchPrefix = projectDefaults(folder)?.branchPrefix;
      if (branchPrefix) worktree.branchPrefix = branchPrefix;
      const model = selectedModel(form);
      const choices = [{backend:backend.value,...(model ? {model} : {}),...(effort.value ? {effort:effort.value} : {})}];
      for (const select of d.querySelectorAll('[data-compare-backend]')) {
        const version = select.closest('.ws-stash-entry').querySelector('[data-compare-version]');
        const model = version.disabled ? '' : version.value.trim();
        choices.push({backend:select.value,...(model ? {model} : {})});
      }
      if (new Set(choices.map(({backend,model})=>JSON.stringify([backend,model||'']))).size!==choices.length) return 'Choose a different model or version for each chat.';
      const input = {cwd:folder,mode:mode.value,firstMessage:text,worktree,models:choices};
      submitComparison(form,d,input);
      return 'Starting comparison…';
    }
    function submitComparison(form,d,input,previous) {
      if (busy) return;
      const release = lockLaunch(form), err = d.querySelector('.dlg-error');
      const request = previous ? {...input, revision:previous.revision, models:input.models.filter((_,i)=>!previous.rows[i].id)} : input;
      H.call('POST','/api/harness/projects/compare-models',request).then(({results,revision})=>{
        if (!Array.isArray(results) || results.length!==request.models.length || typeof revision!=='string') {
          throw Error('The comparison results are incomplete. Check Chats before retrying.');
        }
        const refreshed = refresh();
        const open = async id => { await refreshed; openProjectChat(id); };
        const started = results.filter(row=>row.id);
        if (!d.open || d.inert) {
          H.toast('Started '+started.length+' of '+results.length+' project chats');
          return;
        }
        if (!previous && started.length) {
          form.elements.firstMessage.value = '';
        }
        err.hidden = true;
        const target = d.querySelector('[data-comparison-results]');
        let pos = 0;
        const rows = previous ? previous.rows.map(row=>row.id ? row : results[pos++]) : results;
        target.replaceChildren();
        for (const row of rows) {
          const label = row.model ? row.backend+' ('+row.model+')' : row.backend;
          const item = el('div','ws-stash-entry');
          if (row.id) {
            const view = el('button','btn sm','Open '+label+' chat');
            view.type = 'button';
            view.onclick = () => { d.addEventListener('close',()=>open(row.id),{once:true}); d.close(); };
            item.append(view);
          } else item.append(el('p','field error',label+' could not start. '+row.error));
          target.append(item);
        }
        if (rows.some(row=>!row.id)) {
          const retry = el('button','btn sm','Retry failed starts');
          retry.type = 'button';
          retry.onclick = () => {
            err.hidden = true;
            submitComparison(form,d,input,{rows,revision});
          };
          target.append(retry);
        }
        target.hidden = false;
      }).catch(error=>{
        err.textContent = error.message;
        err.hidden = false;
        if (!d.open || d.inert) H.toast(error.message);
      }).finally(()=>{
        release();
        if (d.open && !d.inert) form.elements.firstMessage.focus();
      });
    }
    function launch(form,d,background=false,ready) {
      const v = n => form.elements[n].value, err = d.querySelector('.dlg-error');
      if (busy || form.querySelector('[type=submit]').disabled) return 'Starting session…';
      const folder = folderPath(v('cwd'));
      if (!folder) return 'Choose a folder.';
      const draft = v('firstMessage'), first = draft.trim();
      if (background && !first) return 'Enter a first message.';
      const isolated = v('checkout') === 'worktree', backend = v('backend');
      const input = { cwd: folder, backend, mode: v('mode'), ...(background ? {firstMessage:first} : {}) };
      const model = selectedModel(form);
      if (model) input.model = model;
      if (v('effort')) input.effort = v('effort');
      if (isolated) {
        if (own(backend)) return 'Choose an existing folder already granted to this model.';
        const base = baseFor(form);
        if (!base) return 'Choose a starting branch with a commit.';
        const entered = v('worktreeName').trim();
        const name = entered || (background ? 'session-'+crypto.randomUUID().slice(0,8) : '');
        if (!name) return 'Enter a worktree folder name.';
        const prefix = projectDefaults(folder)?.branchPrefix;
        const branch = v('worktreeBranch').trim() || (!entered && prefix ? prefixedWorktreeBranch(prefix,name) : '');
        input.worktree = { name, ...(branch ? {branch} : {}), ...base };
      }
      const release = lockLaunch(form);
      let started = false;
      H.call('POST',BASE,input).then(({id}) => {
        const refreshed = refresh();
        const open = async () => {
          await refreshed;
          openProjectChat(id);
        };
        if (!background) {
          if (draft) firstMessageDrafts.set(id,draft);
          d.close();
          void open();
          return;
        }
        if (!d.open || d.inert) {
          H.toast('Project chat started',{action:{label:'Open chat',run:open}});
          return;
        }
        started = true;
        form.elements.firstMessage.value = '';
        err.hidden = true;
        const status = d.querySelector('[data-started-project]'), show = el('button','btn sm','Open started chat');
        show.type = 'button';
        show.onclick = () => { d.addEventListener('close',open,{once:true}); d.close(); };
        status.replaceChildren(el('span','faint','Project chat started. '),show);
        status.hidden = false;
      }, error => {
        err.textContent = error.message;
        err.hidden = false;
        if (background && (!d.open || d.inert)) H.toast(error.message);
      }).finally(() => {
        release();
        if (started) ready();
      });
      return isolated ? 'Creating worktree and session…' : 'Starting session…';
    }
  };

  const findHighlights = window.Highlight && window.CSS?.highlights ? new Highlight() : null;
  if (findHighlights) CSS.highlights.set('helios-thread-find', findHighlights);

  /* entries: the messages to search, relative to the log. Plain chats reuse this through H.workspace.chatFind. */
  function projectFind(node, log, entries = ':scope > .ws-turn > :is(.entry.me,[data-ws-reply])', label = 'Find in project chat') {
    const bar = findBar(label,'Find in this chat');
    log.before(bar);
    const input = bar.querySelector('input'), status = bar.querySelector('[role=status]');
    const [previous, next, close] = bar.querySelectorAll('button');
    let results = [], index = -1, activeRange, activeEntry, returnFocus, frame;
    let content = new WeakMap();

    function clearHighlight() {
      if (activeRange) findHighlights?.delete(activeRange);
      activeEntry?.classList.remove('ws-find-current','ws-find-fallback');
      activeRange = activeEntry = undefined;
    }
    function selectMatch(scroll) {
      clearHighlight();
      const hit = results[index];
      if (hit) {
        const first = hit.parts.find(p => p.end > hit.offset);
        const last = hit.parts.find(p => p.end >= hit.end);
        if (first && last) {
          const range = document.createRange();
          range.setStart(first.node, hit.offset - first.start);
          range.setEnd(last.node, hit.end - last.start);
          activeRange = range;
          activeEntry = hit.entry;
          activeEntry.classList.add('ws-find-current');
          if (findHighlights) findHighlights.add(range);
          else activeEntry.classList.add('ws-find-fallback');
          if (scroll) {
            const bounds = range.getBoundingClientRect(), viewport = log.getBoundingClientRect();
            log.scrollTop += bounds.top - viewport.top - Math.max(12, (viewport.height - bounds.height) / 3);
          }
        }
      }
      const label = hit ? (index + 1) + ' of ' + results.length : input.value.trim() ? 'No matches' : '';
      if (status.textContent !== label) status.textContent = label;
      previous.disabled = next.disabled = !results.length;
    }
    function messageText(entry) {
      const saved = content.get(entry);
      if (saved) return saved;
      const source = entry.matches('.me') ? entry.firstElementChild : entry;
      let text = '', block;
      const parts = [];
      if (source) {
        const walk = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
        for (let leaf = walk.nextNode(); leaf; leaf = walk.nextNode()) {
          if (!leaf.length) continue;
          const owner = leaf.parentElement.closest('p,li,pre,blockquote,h1,h2,h3,h4,th,td') || source;
          if (block && owner !== block) text += '\n';
          block = owner;
          const start = text.length;
          text += leaf.data;
          parts.push({ node:leaf,start,end:text.length });
        }
      }
      const value = { text, parts };
      content.set(entry,value);
      return value;
    }
    function find(scroll = false) {
      const old = scroll ? null : results[index], phrase = input.value.trim();
      results = [];
      if (phrase) {
        const pattern = findPattern(phrase);
        for (const entry of log.querySelectorAll(entries)) {
          const { text, parts } = messageText(entry);
          for (const match of text.matchAll(pattern)) results.push({entry,parts,offset:match.index,end:match.index+match[0].length});
        }
      }
      const retained = old ? results.findIndex(hit => hit.entry === old.entry && hit.offset === old.offset) : -1;
      index = results.length ? Math.max(0,retained) : -1;
      selectMatch(scroll);
    }
    const observer = new MutationObserver(records => {
      for (const {target} of records) {
        const entry = (target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement)?.closest('.entry.me,[data-ws-reply]');
        if (entry) content.delete(entry);
      }
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; find(); });
    });
    function open() {
      if (bar.hidden) {
        returnFocus = document.activeElement;
        bar.hidden = false;
        observer.observe(log,{childList:true,characterData:true,subtree:true});
        find();
      }
      input.focus();
      input.select();
    }
    function hide(restore = true) {
      bar.hidden = true;
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      clearHighlight();
      results = [];
      index = -1;
      content = new WeakMap();
      if (restore) {
        if (returnFocus?.isConnected && node.closest('.ws-win')?.contains(returnFocus)) returnFocus.focus({preventScroll:true});
        else node.querySelector('.ws-dock textarea')?.focus({preventScroll:true});
      }
    }
    function move(delta) {
      if (frame) { cancelAnimationFrame(frame); frame = 0; find(); }
      if (!results.length) return;
      index = (index + delta + results.length) % results.length;
      selectMatch(true);
    }
    function key(event) {
      const pane = node.closest('.ws-win.focus');
      if (event.defaultPrevented || event.isComposing || !node.isConnected || !pane ||
          document.activeElement !== document.body && !pane.contains(document.activeElement) ||
          document.querySelector('dialog[open]:not([inert])')) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        open();
      } else if (event.key === 'Escape' && !bar.hidden && node.closest('.ws-win')?.contains(event.target)) {
        event.preventDefault();
        hide();
      }
    }
    document.addEventListener('keydown',key);
    input.addEventListener('input',() => find(true));
    input.addEventListener('keydown',event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    });
    next.onclick = () => move(1);
    previous.onclick = () => move(-1);
    close.onclick = () => hide();
    return { open, destroy() { hide(false); document.removeEventListener('keydown',key); } };
  }

  /* ---------- project windows ---------- */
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

  H.workspace.register('project', (leaf, win) => {
    const id = leaf.id, asks = new Map(), turns = new Map(), pending = new Set(), sent = new Map();
    const lastSubRows = new Map();
    let s = list.find(x => x.id === id) || null;
    let latestHandoff = '', forking = false, pendingJump, jumpFrame;
    const node = el('div', 'ws-pane ws-project-layout'), chat = el('div', 'ws-pane ws-project-chat');
    chat.innerHTML = '<div class="ws-turn-nav" hidden><select class="input" aria-label="Jump to turn"><option value="">Jump to turn</option></select></div>' +
      '<div class="ws-log ws-proj-log cx-log" role="log"></div><div class="ws-dock"></div>';
    node.append(chat);
    const log = node.querySelector('.ws-log'), select = node.querySelector('select'), timeline = writer(log);
    const find = projectFind(node, log);
    log.addEventListener('click', event => {
      const anchor = event.target.closest('[data-ws-reply] a[href]');
      if (!anchor || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const pull = pullLocation(anchor.href);
      if (pull) {
        event.preventDefault();
        openPullReview(id,pull,addReviewDraft,applySession);
        return;
      }
      if (H.workspace.openGithubIssue?.(id,anchor.href)) { event.preventDefault(); return; }
      const lookup = commitLink(anchor);
      if (!lookup) return;
      event.preventDefault();
      openGitReview(id, addReviewDraft, { href: anchor.href, lookup });
    });
    const handoffNotice = el('div', 'ws-lineage faint');
    handoffNotice.hidden = true;
    chat.prepend(handoffNotice);
    function finishJump() {
      const turn = turns.get(pendingJump), target = turn?.prompt || turn?.group;
      if (!target?.isConnected || !node.closest('.ws-win.focus')) return;
      pendingJump = undefined;
      log.scrollTop += target.getBoundingClientRect().top - log.getBoundingClientRect().top;
      target.focus({preventScroll:true});
    }
    function scheduleJump() {
      if (!pendingJump || jumpFrame) return;
      jumpFrame = requestAnimationFrame(() => {
        jumpFrame = undefined;
        finishJump();
      });
    }
    function jumpToTurn(turnId) {
      pendingJump = turnId;
      finishJump();
      scheduleJump();
    }
    select.onchange = () => {
      if (select.value) jumpToTurn(select.value);
      select.value = '';
    };
    const dock = node.querySelector('.ws-dock');
    const takesLocal = () => String(s?.backend || '').startsWith('Local');
    const canStartSideChat = () => s && !s.archived && !s.sideOf && !s.openedBy && !own(s.backend);
    async function startSideChat(text,image,dialog) {
      if (!text) throw Error('Enter a question for the side chat.');
      if (image) throw Error('Send the image from the side chat after it opens.');
      const {id:sideId} = await H.call('POST',`${BASE}/${id}/side-chat`,{text});
      H.addViews('chats',{[sideId]:H.workspace.view});
      const refreshed = refresh();
      const open = async () => {
        await refreshed;
        if (H.current.section==='chats') openBesideProject(sideId);
        else H.navigate('chats',sideId);
      };
      const notify = () => H.toast('Side chat started',{action:{label:'Open side chat',run:open}});
      const show = () => {
        if (node.isConnected && node.closest('.ws-win.focus')) openBesideProject(sideId);
        else notify();
      };
      if (!dialog) show();
      else if (dialog.open && !dialog.inert) {
        dialog.addEventListener('close',show,{once:true});
        dialog.close();
      } else notify();
    }
    function showStartSideChat() {
      H.openDialog({
        title:'Start a side chat',submit:'Ask in side chat',
        text:'Start with the completed turns from this project chat.',
        fields:'<label class="field"><span>Question</span><textarea class="input" name="question" rows="4" maxlength="200000"></textarea></label>',
        init(dialog) { dialog.querySelector('textarea').focus(); },
        onSubmit(form,dialog) {
          const text = form.elements.question.value.trim(), submit = form.querySelector('[type=submit]');
          if (!text) return 'Enter a question for the side chat.';
          if (submit.disabled) return 'Starting side chat…';
          submit.disabled = true;
          const error = form.querySelector('.dlg-error');
          startSideChat(text,undefined,dialog).catch(err=>{
            error.textContent = err.message;
            error.hidden = false;
          }).finally(()=>{ submit.disabled = false; });
          return 'Starting side chat…';
        }
      });
    }
    function postProjectPrompt(text,image) {
      const side = /^\/(?:side|btw)(?=\s|$)/i.exec(text);
      if (side) return startSideChat(text.slice(side[0].length).trim(),image);
      return H.call('POST', `${BASE}/${id}/messages`, {text,...(image ? {image} : {})});
    }
    const steerButton = el('button','btn sm','Steer');
    steerButton.type = 'button';
    steerButton.hidden = true;
    function updateSteerShortcut() {
      const shortcut=H.chatKeys.alternateShortcut();
      steerButton.title='Send this draft at the next model step ('+shortcut.label+')';
      steerButton.setAttribute('aria-keyshortcuts',shortcut.keys);
    }
    updateSteerShortcut();
    const offSteerShortcut = H.on('prefs', ({key}) => { if (key==='sendShortcut') updateSteerShortcut(); });
    const draft = composer(dock, 'Tell Helios what to do in this folder…', postProjectPrompt,
      () => [...sent.values()].map(turn => turn.promptText), {images:true,files:`${BASE}/${id}/files`,save:win.save,takesLocal,
        canSteer:()=>!steerButton.hidden && !steerButton.disabled,
        async postSteer(text,localOnly) {
          const turnId=s?.steerTurnId;
          if (!turnId) throw Error('The current turn is unavailable for steering');
          steerButton.disabled=true;
          steerButton.textContent='Steering…';
          try { await H.call('POST',`${BASE}/${id}/steer/${turnId}`,{text,localOnly}); }
          finally { steerButton.disabled=false; steerButton.textContent='Steer'; }
        },
        openQuote(source) {
          const reply = log.querySelector(`[data-quote-source="${source}"]`);
          if (!reply) return false;
          log.scrollTop += reply.getBoundingClientRect().top - log.getBoundingClientRect().top;
          reply.focus({preventScroll:true});
          return true;
        }
      });
    steerButton.onclick = () => draft.steer();
    dock.querySelector('.ws-compose-actions').prepend(steerButton);
    const cite = el('button','btn sm ws-cite','Cite in composer');
    cite.type = 'button';
    cite.hidden = true;
    dock.querySelector('.comp-input').before(cite);
    function selectedQuote() {
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      const common = range.commonAncestorContainer;
      const body = (common.nodeType === Node.ELEMENT_NODE ? common : common.parentElement)?.closest('.md');
      const reply = body?.parentElement;
      if (!reply?.dataset.quoteSource || !log.contains(reply)) return;
      const text = selection.toString().trim();
      if (text) return {text,source:Number(reply.dataset.quoteSource),
        localOnly:(s?.sensitivity || record(id)?.sensitivity || 'cloud') !== 'cloud' || reply.hasAttribute('data-ws-local')};
    }
    const updateCite = () => { cite.hidden = !selectedQuote(); };
    document.addEventListener('selectionchange',updateCite);
    cite.addEventListener('pointerdown',e=>e.preventDefault());
    cite.onclick = () => {
      const quote = selectedQuote();
      if (!quote) return;
      if (!draft.attachQuote(quote)) { H.toast('This quote would make the draft too long.'); return; }
      window.getSelection().removeAllRanges();
      updateCite();
      dock.querySelector('textarea').focus();
    };
    const firstMessage = firstMessageDrafts.get(id);
    if (firstMessage !== undefined) {
      firstMessageDrafts.delete(id);
      draft(firstMessage,false);
    }
    let fileDialog;
    const showProjectFiles = (mode = 'search') => {
      const dialog = fileDialog = openProjectFiles(id,excerpt=>node.isConnected && draft.attachFile(excerpt),()=>dock.querySelector('textarea').focus(),mode);
      dialog.addEventListener('close',()=>{ if (fileDialog === dialog) fileDialog = undefined; },{once:true});
    };
    function searchProjectContents() {
      if (!fileDialog?.open) { showProjectFiles('content'); return; }
      if (fileDialog.inert) return;
      const mode = fileDialog.querySelector('select');
      if (mode.value === 'content') { fileDialog.close(); return; }
      mode.value = 'content';
      mode.dispatchEvent(new Event('change'));
      fileDialog.querySelector('input[type=search]').focus();
    }
    function addReviewDraft(text) {
      if (!node.isConnected) { H.toast('Reopen this project session to add the change to its draft'); return; }
      const existing = dock.querySelector('textarea').value;
      draft((existing ? '\n\n' : 'What should I know about this change?\n\n') + text);
    }
    installPromptStash(dock, id, draft);
    const git = el('button', 'btn sm ws-git-button', 'Git');
    git.type = 'button';
    git.setAttribute('aria-label', 'Git changes');
    git.onclick = () => openGitReview(id, addReviewDraft);
    dock.querySelector('.ws-compose-tools').append(git);
    async function openRelatedSession(relatedId, turnId) {
      try {
        const related = await H.call('GET', BASE+'/'+relatedId);
        if (!node.isConnected || !node.closest('.ws-win.focus')) return;
        H.addViews('chats',{[related.id]:H.workspace.view});
        const pane = openBesideProject(related.id);
        if (turnId) pane?.jumpToTurn(turnId);
      } catch { if (node.isConnected) H.toast('This related session is unavailable'); }
    }
    let lineageKey;
    function showHandoffNotice() {
      const source = s?.forkedFrom;
      const parentId = s?.sideOf || source?.id;
      const title = parentId && (record(parentId)?.title || list.find(item=>item.id===parentId)?.title);
      const key = parentId && JSON.stringify([parentId,s.sideOf,source?.turnId,source?.omitted,title]);
      if (key===lineageKey) return;
      lineageKey=key;
      handoffNotice.hidden = !parentId;
      handoffNotice.replaceChildren();
      if (!parentId) return;
      if (s.sideOf) {
        node.querySelectorAll('[data-side-reply]').forEach(button=>{button.hidden=false;});
        const link = el('button','btn sm','Open parent chat');
        link.type = 'button';
        link.onclick = () => openRelatedSession(parentId);
        handoffNotice.append(el('span',null,title ? 'Side chat from '+title : 'Side chat'),link);
        return;
      }
      const link = el('button', 'btn sm', 'Open source turn');
      link.type = 'button';
      link.onclick = () => openRelatedSession(source.id,source.turnId);
      handoffNotice.append(el('span',null,title?'Continued from '+title:'Continued from another session'),link);
      if (source.omitted) handoffNotice.append(el('small',null,`Earlier history from ${source.omitted} ${source.omitted===1?'turn remains':'turns remain'} in the source session.`));
    }
    function showRelatedSessions() {
      H.openDialog({
        title:'Related sessions', submit:'Close',
        fields:'<p class="faint" role="status">Loading related sessions…</p><div class="ws-related-sessions"></div>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden=true;
          const rows=dialog.querySelector('.ws-related-sessions'), status=dialog.querySelector('[role=status]');
          H.call('GET',BASE).then(sessions=>{
            if (!dialog.open || dialog.inert) return;
            const source = s?.forkedFrom;
            const parent = source && sessions.find(session=>session.id===source.id);
            const children = sessions.filter(session=>!session.sideOf && session.forkedFrom?.id===id)
              .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
            const sides = sessions.filter(session=>session.sideOf===id && !session.archived)
              .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
            function add(session,turnId) {
              const button = el('button','btn sm',session.title);
              button.type = 'button';
              button.onclick = () => {
                dialog.addEventListener('close',()=>openRelatedSession(session.id,turnId),{once:true});
                dialog.close();
              };
              rows.append(button);
            }
            if (source) {
              rows.append(el('h3',null,'Source session'));
              if (parent) add(parent,source.turnId);
              else rows.append(el('p','faint','Source session unavailable'));
            }
            if (children.length) {
              rows.append(el('h3',null,'Continued from this session'));
              children.forEach(child=>add(child));
            }
            if (sides.length) {
              rows.append(el('h3',null,'Side chats'));
              sides.forEach(side=>add(side));
            }
            status.hidden=!!source || children.length>0 || sides.length>0;
            status.textContent=status.hidden?'':'No related sessions yet';
          },()=>{ if (dialog.open) status.textContent='Could not load related sessions'; });
        },
        onSubmit:()=>true
      });
    }
    const modelFlags = () => ({ ...flagOf(s), capabilities:s.model ? modelCaps.get(capsKey(s.backend,s.model))?.value || noModelCaps : undefined });
    function refreshModelHead() {
      steerButton.hidden=!s.steerTurnId;
      if (s.model) {
        const {backend,model} = s, entry = requestModelCaps(backend,model);
        if (!entry.value) entry.pending.then(() => {
          if (node.isConnected && s.backend===backend && s.model===model) win.refresh();
        });
      }
      win.refresh();
    }
    let loadSequence = 0;
    const load = () => {
      const sequence = ++loadSequence;
      return H.call('GET', `${BASE}/${id}`).then(v => {
        if (sequence !== loadSequence) return;
        const changed = organizationChanged(s, v);
        s = v;
        if (changed) cacheSession(v);
        showHandoffNotice(); refreshModelHead();
      }, e => { if (sequence === loadSequence && /not found/i.test(e.message)) win.close(); });
    };
    const config = (patch, onError = e => H.toast(e.message)) => H.call('POST', `${BASE}/${id}/config`, patch).then(v => { s = v; refreshModelHead(); return true; }, onError);
    function openModelMenu(button) {
      const {backend,model} = s;
      function show(anchor) {
        H.modelMenu(anchor, backend, v => config({ backend: v }), own(backend) ? null : EFFORT[s.effort] || 'Medium', v => config({ effort: Object.keys(EFFORT).find(k => EFFORT[k] === v) }),
          s.forkedFrom ? [] : [{ sep: true }, { head: OWN }, ...TOOLS.map((t,i) => ({ label:t, ...(H.MODELS.length+i<9 ? { key:String(H.MODELS.length+i+1) } : {}), checked:t===backend }))],
          { ...modelFlags(), setFlag:(k,on) => config({[k]:on}), model, pickModel:['Claude','Codex'].includes(backend) && pickModelVersion });
      }
      if (!model) { show(button); return; }
      const entry = requestModelCaps(backend,model);
      if (entry.value) { show(button); return; }
      entry.pending.then(() => {
        if (!node.isConnected || s.backend!==backend || s.model!==model) return;
        win.refresh();
        const anchor = node.closest('.ws-win')?.querySelector('[data-wp="model"]');
        if (anchor) show(anchor);
      });
    }
    function pickModelVersion() {
      const {backend,model} = s;
      H.openDialog({
        title: backend + ' model version', submit: 'Use model', fields: versionField,
        text: 'Leave blank to use the global model for this provider.',
        init(dialog) {
          modelVersion(dialog,() => backend)(model);
          dialog.querySelector('[name="model"]').focus();
        },
        onSubmit(form, dialog) {
          const submit = form.querySelector('[type="submit"]'), error = form.querySelector('.dlg-error');
          if (!submit.disabled) {
            submit.disabled = true;
            config({backend, model:selectedModel(form) || null}, e => {
              error.textContent = e.message; error.hidden = false;
            }).then(ok => { if (ok) dialog.close(); }).finally(() => { submit.disabled = false; });
          }
          return '';
        }
      });
    }

    function getTurn(e) {
      let turn = turns.get(e.turnId);
      if (turn) return turn;
      const group = timeline.add(el('div', 'ws-turn'));
      group.tabIndex = -1;
      const sub = e.t === 'user' ? e.sub : undefined;
      let option;
      if (!sub) {
        option = el('option', null, e.t === 'user' ? turnLabel(e.v) : 'Earlier turn');
        option.value = e.turnId;
        select.append(option);
        select.parentElement.hidden = select.options.length < 3;
      }
      turn = { group, option, sub, out: writer(group, false), subs: new Map(), tasks: new Map(), reply: null, prompt: null, queued: null, changeCalls: new Map() };
      turns.set(e.turnId, turn);
      pending.add(e.turnId);
      return turn;
    }
    function subRow(turn, role) {
      const { subs, out } = turn;
      if (subs.has(role)) return subs.get(role);
      const prior = turn.sub === role && lastSubRows.get(role);
      if (prior) { subs.set(role, prior); return prior; }
      const row = el('div', 'ws-sub'), open = el('button', 'btn sm', 'Open');
      row.dataset.s = 'run';
      open.type = 'button'; open.setAttribute('aria-label', 'Open ' + role);
      open.onclick = () => H.workspace.open({ kind: 'sub', id, role }, 'right');
      row.append(el('span', 'ws-dot'), el('b', null, role), el('span', 'ws-step faint'), open);
      subs.set(role, row);
      lastSubRows.set(role, row);
      return out.add(row);
    }
    const step = (turn, role, text) => { subRow(turn, role).querySelector('.ws-step').textContent = text; };
    const gist = text => text.split('\n').map(l => l.replace(/[*_#`]+/g, '').trim()).filter(Boolean).pop() || '';
    async function forkSession(turnId, before = false, worktree, dialog) {
      if (forking) return;
      forking = true;
      try {
        const fork = await H.call('POST', `${BASE}/${id}/fork`, { turnId, ...(before ? { before: true } : {}), ...(worktree ? { worktree } : {}) });
        const dismissed = dialog && (!dialog.open || dialog.inert);
        if (dialog?.open && !dismissed) await new Promise(resolve => {
          // The dialog restores focus to the source when its close event runs.
          dialog.addEventListener('close', resolve, { once:true });
          dialog.close();
        });
        await refresh();
        if (dismissed) { H.toast('Worktree and session created'); return; }
        if (node.isConnected) win.focus();
        const opened = openBesideProject(fork.id);
        if (before) opened?.appendDraft(fork.draft);
      } catch (error) {
        if (dialog?.open) {
          const message = dialog.querySelector('.dlg-error');
          message.textContent = error.message;
          message.hidden = false;
        } else H.toast(error.message);
      }
      finally { forking = false; }
    }
    function continueInWorktree(turnId, checkpoint) {
      H.openDialog({
        title: checkpoint ? 'Continue from checkpoint' : 'Continue in new worktree', submit: 'Continue',
        text: checkpoint ? 'The new worktree restores the saved code and the conversation through the checkpoint’s turn.'
          : 'The new checkout starts at the current commit. The new session carries over the conversation.',
        fields: '<label class="field"><span>Worktree folder name</span><input class="input" name="name" maxlength="100" autocomplete="off" spellcheck="false"></label>' +
          '<label class="field"><span>Worktree branch</span><input class="input" name="branch" maxlength="120" placeholder="helios/my-change" autocomplete="off" spellcheck="false">' +
          '<span class="hint">Leave blank for detached HEAD.</span></label>' + (checkpoint ? '' : carryEditsField),
        init(dialog) { suggestWorktreeBranch(dialog,id); },
        onSubmit(form, dialog) {
          const name = form.elements.name.value.trim(), branch = form.elements.branch.value.trim();
          if (!name) return 'Enter a worktree folder name.';
          void forkSession(turnId, false, {
            name, ...(branch ? { branch } : {}),
            ...(checkpoint ? { checkpoint } : form.elements.carryEdits.checked ? { carryEdits: true } : {})
          }, dialog);
          return 'Creating worktree and session…';
        }
      });
    }
    function showCheckpoints() {
      const url = `${BASE}/${id}/checkpoints`;
      let saving = false;
      async function restoreCheckpoint(parent, entry, button) {
        button.disabled = true;
        try {
          const git = `${BASE}/${id}/git`;
          const preview = await H.call('POST', git + '/preview-restore', { checkpoint: entry.id });
          if (!parent.open) return;
          const staged = new Set(preview.stagedPaths);
          const currentCommit = preview.currentCommit ?? preview.commit;
          H.openDialog({
            title: 'Restore checkpoint here', submit: preview.paths.length ? 'Restore here' : 'Close',
            text: 'Restore “' + preview.label + '” in ' + preview.path + '. Your branch and conversation are preserved. Helios saves the current edits in a recovery checkpoint before restoring.',
            fields: (currentCommit!==preview.commit
              ? '<p class="faint">Restoring snapshot '+esc(preview.commit.slice(0,12))+
                ' onto current commit '+esc(currentCommit.slice(0,12))+'.</p>' : '') + (preview.paths.length
              ? '<ul>' + preview.paths.map(path => '<li>' + esc(path) +
                (staged.has(path) ? ' <small class="faint">· Staged after restore</small>' : '') + '</li>').join('') + '</ul>'
              : '<p class="faint">No files will change.</p>'),
            onSubmit(form, dialog) {
              if (!preview.paths.length) return true;
              const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
              if (submit.disabled) return 'Waiting for confirmation…';
              submit.disabled = true;
              void (async () => {
                try {
                  const input = { checkpoint: entry.id, revision: preview.revision };
                  let result;
                  if (window.heliosDesktop?.restoreCheckpoint) {
                    result = await window.heliosDesktop.restoreCheckpoint(id, input);
                    if (result.cancelled) { error.hidden = true; return; }
                    if (!result.ok) throw Error(result.error);
                  } else {
                    const step = await H.auth.stepUp();
                    if (!dialog.open) return;
                    result = await H.call('POST', git + '/submit-restore', input, { 'X-Helios-StepUp': step });
                  }
                  dialog.close();
                  if (parent.open) refreshCheckpoints(parent);
                  H.toast('Checkpoint restored. Recovery checkpoint “' + result.recovery.label + '” saved.');
                } catch (e) {
                  error.textContent = e.name === 'NotAllowedError' ? 'Restore cancelled' : e.message;
                  error.hidden = false;
                } finally { submit.disabled = false; }
              })();
              return 'Waiting for confirmation…';
            }
          });
        } catch (error) { H.toast(error.message); }
        finally { button.disabled = false; }
      }
      function deleteCheckpoint(parent, entry) {
        let deleting = false;
        H.openDialog({
          title: 'Delete checkpoint', submit: 'Delete checkpoint',
          text: `Delete “${entry.label}” from this session?`, fields: '',
          onSubmit(_form, dialog) {
            if (!deleting) {
              deleting = true;
              H.call('POST', url + '/' + entry.id, {}).then(() => {
                dialog.close();
                if (parent.open) refreshCheckpoints(parent);
              }, error => {
                deleting = false;
                const message = dialog.querySelector('.dlg-error');
                message.textContent = error.message; message.hidden = false;
              });
            }
            return 'Deleting checkpoint…';
          }
        });
      }
      async function refreshCheckpoints(dialog) {
        const target = dialog.querySelector('.ws-checkpoint-list');
        target.replaceChildren(el('p', 'faint', 'Loading checkpoints…'));
        try {
          const entries = await H.call('GET', url);
          if (!dialog.open) return;
          target.replaceChildren();
          if (!entries.length) target.append(el('p', 'faint', 'No saved checkpoints'));
          for (const entry of entries) {
            const row = el('div', 'ws-checkpoint-row');
            const view = el('button', 'btn sm', 'Continue from checkpoint'), restore = el('button', 'btn sm', 'Restore here'), remove = el('button', 'btn sm', 'Delete');
            view.type = restore.type = remove.type = 'button';
            remove.setAttribute('aria-label', 'Delete ' + entry.label);
            restore.setAttribute('aria-label', 'Restore ' + entry.label + ' here');
            view.onclick = () => { dialog.close(); continueInWorktree(entry.turnId, entry.id); };
            restore.onclick = () => restoreCheckpoint(dialog, entry, restore);
            remove.onclick = () => deleteCheckpoint(dialog, entry);
            const meta = (entry.automatic ? 'Automatic · ' : '') + entry.commit.slice(0, 12) + ' · ' + new Date(entry.createdAt).toLocaleString();
            row.append(el('strong', null, entry.label), el('small', 'faint', meta), view, restore, remove);
            target.append(row);
          }
        } catch (error) { target.textContent = error.message; }
      }
      H.openDialog({
        title: 'Checkpoints', submit: 'Save checkpoint',
        text: 'Save the current commit, staged and unstaged edits, and new project files with the conversation through the latest finished turn.',
        fields: '<label class="ws-carry-edits"><input type="checkbox" name="automatic" aria-describedby="ws-checkpoint-retention"> Save a checkpoint after each turn</label>' +
          '<div class="hint" id="ws-checkpoint-retention">Keeps up to five recent automatic checkpoints in this session.</div>' +
          '<div class="ws-checkpoint-list" aria-live="polite"></div>' +
          H.dialogField('Checkpoint name', 'label', 'Before the refactor'),
        init(dialog) {
          dialog.querySelector('[name="label"]').maxLength = 100;
          const automatic = dialog.querySelector('[name="automatic"]');
          automatic.checked = Boolean(s?.autoCheckpoint);
          automatic.onchange = async () => {
            automatic.disabled = true;
            try { applySession(await H.call('POST', url + '/automatic', { enabled: automatic.checked })); }
            catch (error) { H.toast(error.message); }
            finally { automatic.checked = Boolean(s?.autoCheckpoint); automatic.disabled = false; }
          };
          refreshCheckpoints(dialog);
        },
        onSubmit(form, dialog) {
          const label = form.elements.label.value.trim(), message = dialog.querySelector('.dlg-error');
          if (!label) return 'Enter a checkpoint name.';
          if (!saving) {
            saving = true;
            H.call('POST', url, { label }).then(() => {
              form.elements.label.value = ''; message.hidden = true;
              if (dialog.open) refreshCheckpoints(dialog);
              H.toast('Checkpoint saved');
            }, error => { message.textContent = error.message; message.hidden = false; })
              .finally(() => { saving = false; });
          }
          return 'Saving checkpoint…';
        }
      });
    }
    function addForkButtons(turn, turnId) {
      const actions = el('div', 'ws-fork-actions');
      function add(label, tip, before) {
        const button = el('button', 'btn sm', label);
        button.type = 'button';
        button.dataset.tip = tip;
        button.onclick = async () => {
          const buttons = actions.querySelectorAll('button');
          buttons.forEach(b => { b.disabled = true; });
          try { await forkSession(turnId, before); }
          finally { buttons.forEach(b => { b.disabled = false; }); }
        };
        actions.appendChild(button);
      }
      add('Fork here', 'Continue this conversation in a new project window', false);
      add('Edit in new session', 'Edit this prompt with the conversation before it', true);
      if (turn.outcome==='success' && turn.group.querySelector('[data-ws-reply]')) {
        const handoff = el('button','btn sm','Add reply to parent draft');
        handoff.type = 'button';
        handoff.dataset.sideReply = '';
        handoff.hidden = !s?.sideOf;
        handoff.onclick = async () => {
          handoff.disabled = true;
          try {
            const {parentId,text,localOnly} = await H.call('GET',`${BASE}/${id}/side-chat/${turnId}`);
            if (!node.isConnected || !node.closest('.ws-win.focus')) {
              H.toast('Reopen the side chat to add its reply');
              return;
            }
            H.addViews('chats',{[parentId]:H.workspace.view});
            const parent = openBesideProject(parentId);
            if (!parent?.appendDraft) throw Error('The parent draft is unavailable');
            const existing = parent.appendDraft.text();
            const excerpt = (existing ? '\n\n' : '')+'Side chat reply\n\n'+text;
            if (existing.length+excerpt.length>200_000) throw Error('Shorten the parent draft before adding this reply');
            if (localOnly) parent.markDraftLocal();
            parent.appendDraft(excerpt);
          } catch(error) { H.toast(error.message); }
          finally { handoff.disabled = false; }
        };
        actions.appendChild(handoff);
      }
      turn.out.add(actions);
    }
    function previousQueued(group) {
      for (let item = group.previousElementSibling; item; item = item.previousElementSibling) {
        if (item.dataset.queueTurn) return item.dataset.queueTurn;
      }
      return '';
    }
    function refreshMoveButtons() {
      log.querySelectorAll('[data-queue-move]').forEach(button => {
        button.disabled = !!button.dataset.busy || !previousQueued(button.closest('.ws-turn'));
      });
    }
    function hideQueued(turn) {
      if (!turn.queued) return;
      turn.queued.remove(); turn.queued = null;
      delete turn.group.dataset.queueTurn;
      refreshMoveButtons();
    }
    function editQueued(turn) {
      const turnId = turn.group.dataset.queueTurn, revision = turn.revision;
      if (!turnId) return;
      H.openDialog({
        title: 'Edit queued message', submit: 'Save',
        fields: '<label class="field"><span>Message</span><textarea class="input" name="message" rows="5" maxlength="200000"></textarea></label>',
        init(d) {
          const input = d.querySelector('textarea');
          input.value = turn.prompt.firstElementChild.textContent;
          input.focus();
        },
        onSubmit(form, d) {
          const text = form.elements.message.value.trim();
          if (!text) return 'Enter a message.';
          const save = d.querySelector('[type="submit"]');
          if (save.disabled) return 'Saving…';
          save.disabled = true;
          H.call('POST', `${BASE}/${id}/edit-queued/${turnId}`, { text, revision }).then(() => d.close(), error => {
            save.disabled = false;
            const message = d.querySelector('.dlg-error');
            message.textContent = error.message; message.hidden = false;
          });
          return 'Saving…';
        }
      });
    }
    const messageInput = dock.querySelector('textarea');
    messageInput.setAttribute('aria-keyshortcuts','Alt+ArrowUp');
    messageInput.addEventListener('keydown',event=>{
      if (event.defaultPrevented || event.isComposing || event.key !== 'ArrowUp' || !event.altKey ||
          event.shiftKey || event.metaKey || event.ctrlKey || messageInput.selectionStart || messageInput.selectionEnd) return;
      const turn = [...turns.values()].findLast(item=>item.group.dataset.queueTurn);
      if (!turn) return;
      event.preventDefault();
      if (!event.repeat) editQueued(turn);
    });
    function showQueued(turn, e) {
      const row = el('div', 'ws-queued faint', 'Queued');
      if (!e.from) {
        turn.group.dataset.queueTurn = e.turnId;
        turn.revision = e.seq;
        const edit = el('button', 'btn sm', 'Edit');
        edit.type = 'button';
        edit.setAttribute('aria-label', 'Edit queued message');
        edit.onclick = () => editQueued(turn);
        const move = el('button', 'btn sm', 'Move up');
        move.type = 'button';
        move.dataset.queueMove = '';
        move.onclick = async () => {
          const before = previousQueued(turn.group);
          if (!before) return;
          move.dataset.busy = 'true'; move.disabled = true;
          try { await H.call('POST', `${BASE}/${id}/move-queued/${e.turnId}`, { before }); }
          catch (error) { H.toast(error.message); }
          finally { delete move.dataset.busy; refreshMoveButtons(); }
        };
        const cancel = el('button', 'btn sm', 'Cancel');
        cancel.type = 'button';
        cancel.setAttribute('aria-label', 'Cancel queued message');
        cancel.onclick = async () => {
          cancel.disabled = true;
          try { await H.call('POST', `${BASE}/${id}/cancel-queued/${e.turnId}`, {}); }
          catch (error) { H.toast(error.message); cancel.disabled = false; }
        };
        row.append(edit, move, cancel);
      }
      turn.queued = turn.prompt.appendChild(row);
      refreshMoveButtons();
    }
    function ask(e, out) {
      const box = el('div', 'ws-ask'), acts = el('div', 'acts');
      box.append(el('p', null, `${e.sub || 'Helios'} wants to use ${e.name}`), el('pre', null, JSON.stringify(e.input ?? {}, null, 2)), el('p', 'faint', e.reason));
      for (const [decision, label] of [['allow', 'Allow'], ['always', 'Always allow'], ['deny', 'Deny']]) {
        const b = el('button', 'btn sm' + (decision === 'allow' ? ' btn-primary' : ''), label);
        b.type = 'button';
        b.onclick = () => {
          acts.querySelectorAll('button').forEach(x => { x.disabled = true; });
          H.call('POST', `${BASE}/${id}/permissions/${encodeURIComponent(e.id)}`, { decision })
            .catch(err => { H.toast(err.message); acts.querySelectorAll('button').forEach(x => { x.disabled = false; }); });
        };
        acts.appendChild(b);
      }
      box.appendChild(acts); asks.set(e.id, box); out.add(box);
    }
    function apply(e) {
      timeline.stick(() => {
        const turn = getTurn(e), { out, group, subs, tasks } = turn;
        trackChanges(turn, e, addReviewDraft);
        if (e.sub) {   /* a subagent's steps, words and Daniel's messages to it fold into its row; its prompts still need Daniel here */
          const thought = turn.subThought || (turn.subThought = {});   /* its reasoning so far: the row shows the latest line until its next step */
          if (e.t === 'thinking') { thought[e.sub] = ((thought[e.sub] || '') + e.v).slice(-4000); step(turn, e.sub, gist(thought[e.sub])); return; }
          thought[e.sub] = '';
          if (e.t === 'permission') ask(e, out);
          else step(turn, e.sub, e.t === 'tool_call' ? `${e.name} ${arg(e.input)}` : e.t === 'tool_result' ? e.summary : e.t === 'text' || e.t === 'user' ? e.v : e.message || '');
          if (e.t === 'user' && !e.queued && !e.undelivered) subRow(turn, e.sub).dataset.s = 'run';
          return;
        }
        switch (e.t) {
          case 'user':
            if (s?.settled || s?.snoozedUntil) void load();
            turn.prompt = out.entry('me', e.v, e.from ? `From ${e.from.title}` : '');
            if (e.screenshot) turn.prompt.append(el('p','faint','Image attached'));
            turn.ownPrompt = !e.from;
            turn.promptText = e.v;
            turn.prompt.tabIndex = -1;
            const copyLink = el('button', 'btn btn-icon ws-turn-link');
            copyLink.type = 'button';
            copyLink.innerHTML = H.icon('link');
            copyLink.setAttribute('aria-label','Copy turn link');
            copyLink.dataset.tip = 'Copy turn link';
            copyLink.onclick = () => H.workspace.copyConversationLink(id, e.turnId);
            turn.prompt.append(copyLink);
            if (pending.size > 1) showQueued(turn, e);
            break;
          case 'queue_cancelled':
            pending.delete(e.turnId);
            hideQueued(turn);
            out.line('Cancelled before starting', 'faint');
            break;
          case 'steer':
            out.entry('me',e.v,'Steered this turn');
            break;
          case 'queue_edited':
            if (turn.prompt) turn.prompt.firstElementChild.textContent = e.text;
            if (turn.option) turn.option.textContent = turnLabel(e.text);
            turn.promptText = e.text;
            turn.revision = e.seq;
            break;
          case 'queue_moved': {
            const before = turns.get(e.before);
            if (!before) break;
            before.group.before(group);
            if (turn.option) before.option?.before(turn.option);
            refreshMoveButtons();
            break;
          }
          case 'thinking':   /* live only (never replayed): the fold sits above the words it leads to */
            if (!turn.reply || turn.reply !== group.lastElementChild) turn.reply = out.entry('ai', '');
            if (!turn.reply._thought) { turn.reply._thought = H.chat.thought(); turn.reply.insertBefore(turn.reply._thought.el, turn.reply.querySelector(':scope > .md')); }
            turn.reply._thought.think(e.v);
            break;
          case 'text':
            if (!turn.reply || turn.reply !== group.lastElementChild) turn.reply = out.entry('ai', '');
            if (!turn.reply.dataset.quoteSource) {
              turn.reply.dataset.quoteSource = e.seq;
              turn.reply.tabIndex = -1;
            }
            turn.reply._thought?.settle();
            out.say(turn.reply, e.v);
            break;
          case 'tool_call':
            turn.reply?._thought?.settle();
            if (e.name === 'task' && typeof e.input?.role === 'string') { tasks.set(e.id, e.input.role); step(turn, e.input.role, String(e.input.prompt || '')); }
            else out.tool(e);
            break;
          case 'tool_result': {
            const role = tasks.get(e.id);
            if (role) { step(turn, role, e.summary); subRow(turn, role).dataset.s = ''; } else out.result(e);
            break;
          }
          case 'permission': ask(e, out); break;
          case 'permission_resolved': asks.get(e.id)?.remove(); asks.delete(e.id); break;
          case 'approval': {
            const p = out.line(`Waiting for your approval in Helios: ${e.action}`), b = el('button', 'btn sm', 'Open approvals');
            b.type = 'button'; b.onclick = () => H.navigate('command', 'overview');
            p.append(' ', b); break;
          }
          case 'backend': out.line(`Running on ${e.target}: ${e.reason}`, 'faint'); load(); break;
          case 'error': out.line(e.message, 'faint'); break;
          case 'checkpoint': {
            if (!turn.checkpointStatus) {
              turn.checkpointStatus = out.line('', 'faint');
              turn.checkpointStatus.setAttribute('aria-live', 'polite');
            }
            turn.checkpointStatus.textContent = e.state === 'saving' ? 'Saving checkpoint…'
              : e.state === 'saved' ? 'Checkpoint saved' : 'Checkpoint could not be saved. ' + e.message;
            break;
          }
          case 'status':
            hideQueued(turn);
            if (e.state === 'waiting' || e.state === 'idle') steerButton.hidden=true;
            else if (e.state === 'running') load();
            if (e.state === 'thinking' && turn.ownPrompt) sent.set(e.turnId, turn);
            if (e.state === 'idle') {
              pending.delete(e.turnId); turn.reply = null; subs.forEach(r => { r.dataset.s = ''; });
              if (!turn.hasForkActions && sent.has(e.turnId)) {
                addForkButtons(turn, e.turnId);
                turn.hasForkActions = true;
                latestHandoff = e.turnId;
              }
            }
            break;
          case 'done':
            hideQueued(turn);
            turn.outcome = e.outcome ?? 'success';
            if (turn.ownPrompt && e.outcome !== 'error' && e.outcome !== 'interrupted') sent.set(e.turnId, turn);
            if (turn.reply) { turn.reply._thought?.settle(); H.markdown(turn.reply, turn.reply._md, true); }
            turn.reply = null;
            load();
            break;
        }
      });
      scheduleJump();
      win.refresh();
    }
    const off = H.on('data', ({ type }) => {
      if (type !== 'chats') return;
      const chat = H.data.list('chats').find(row => row.id === id);
      if (s && chat && organizationChanged(s, chat)) void load();
      showHandoffNotice(); win.refresh();
    });
    const offRender = H.on('render',scheduleJump);
    const stream = follow(id, apply, () => win.close());
    load();
    const running = () => pending.size > 0;
    function applySession(summary) {
      ++loadSequence;
      s = summary;
      cacheSession(summary);
      refreshModelHead();
    }
    function renameSession() {
      let saving = false;
      H.openDialog({
        title: 'Rename session', submit: 'Save',
        fields: `<label class="field"><span>Session title</span><input class="input" name="title" maxlength="100" value="${esc(displayTitle(s))}"></label>`,
        init(dialog) { dialog.querySelector('input').select(); },
        onSubmit(form, dialog) {
          const title = form.elements.title.value.trim();
          if (!title) return 'Enter a session title.';
          if (!saving) {
            saving = true;
            H.call('POST', `${BASE}/${id}/title`, { title }).then(summary => {
              const row = record(id);
              if (row) row.title = summary.title;
              applySession(summary);
              dialog.close();
            }, error => {
              saving = false;
              const message = dialog.querySelector('.dlg-error');
              message.textContent = error.message;
              message.hidden = false;
            });
          }
          return 'Saving title…';
        }
      });
    }
    async function organizeSession(key, value, message, onError = error => H.toast(error.message)) {
      const previous = key === 'snoozedUntil' ? s.snoozedUntil ?? null : !value;
      try {
        applySession(await H.call('POST', `${BASE}/${id}/organization`, { [key]: value }));
        if (message) H.toast(message, { action: { label: 'Undo', run: () => organizeSession(key, previous) } });
        return true;
      } catch (error) { onError(error); return false; }
    }
    function showSnoozeSession() {
      let saving = false;
      H.openDialog({
        title: 'Snooze session', submit: 'Snooze',
        fields: '<label class="field"><span>Wake session</span><select class="input" name="duration">' +
          '<option value="1h">In one hour</option><option value="tomorrow">Tomorrow morning</option>' +
          '<option value="1w">In one week</option><option value="indefinite">Until I wake it</option>' +
          '<option value="custom">Choose date and time</option></select></label>' +
          '<label class="field" hidden><span>Wake date and time</span><input class="input" type="datetime-local" name="wakeAt"></label>',
        init(dialog) {
          const duration = dialog.querySelector('[name="duration"]'), wakeAt = dialog.querySelector('[name="wakeAt"]');
          duration.focus();
          duration.addEventListener('change', () => { wakeAt.parentElement.hidden = duration.value !== 'custom'; });
        },
        onSubmit(form, dialog) {
          const duration = form.elements.duration.value;
          let value;
          if (duration === 'indefinite') value = 'indefinite';
          else {
            const date = new Date();
            if (duration === '1h') date.setTime(date.getTime() + 60 * 60 * 1000);
            else if (duration === '1w') date.setTime(date.getTime() + 7 * 24 * 60 * 60 * 1000);
            else if (duration === 'tomorrow') { date.setDate(date.getDate() + 1); date.setHours(9, 0, 0, 0); }
            else date.setTime(new Date(form.elements.wakeAt.value).getTime());
            if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) return 'Choose a future date and time.';
            value = date.toISOString();
          }
          if (!saving) {
            saving = true;
            organizeSession('snoozedUntil', value, 'Session snoozed', error => {
              const status = dialog.querySelector('.dlg-error');
              status.textContent = error.message;
              status.hidden = false;
            }).then(ok => { if (ok) dialog.close(); else saving = false; });
          }
          return 'Saving…';
        }
      });
    }
    async function openProjectTool(target) {
      try {
        const result = await window.heliosDesktop.openProject(id, target);
        if (!result.ok) H.toast(result.error);
      } catch (error) { H.toast(error.message); }
    }
    let terminal, terminalHeight;
    const terminalButton = window.heliosDesktop?.projectTerminal ? el('button','btn sm','Terminal') : null;
    if (terminalButton) {
      terminalButton.type = 'button';
      terminalButton.setAttribute('aria-expanded','false');
      terminalButton.onclick = () => terminal ? terminal.close() : openProjectTerminal();
      git.after(terminalButton);
    }
    function toggleTerminal() {
      if (!terminalButton) return;
      if (terminal) {
        terminal.close();
        dock.querySelector('textarea').focus();
      } else openProjectTerminal();
    }
    function openProjectTerminal() {
      if (terminal || !node.isConnected) return;
      const desktop = window.heliosDesktop, panel = el('section','ws-terminal-dock');
      const grip = el('div','ws-terminal-grip'), header = el('div','ws-terminal-head'), close = el('button','btn sm','Close');
      const actions = el('div','ws-terminal-actions'), maximize = el('button','btn sm','Maximize');
      const slot = el('div','ws-terminal-slot','Opening terminal…');
      panel.setAttribute('aria-label','Project terminal');
      grip.tabIndex = 0;
      grip.setAttribute('role','separator');
      grip.setAttribute('aria-label','Resize project terminal');
      grip.setAttribute('aria-orientation','horizontal');
      grip.setAttribute('aria-valuemin','136');
      slot.id = 'ws-terminal-slot-'+id;
      grip.setAttribute('aria-controls',slot.id);
      close.type = maximize.type = 'button';
      close.onclick = () => terminal?.close(true);
      maximize.setAttribute('aria-label','Maximize terminal');
      maximize.onclick = () => {
        const expanded = chat.classList.toggle('ws-terminal-maximized');
        maximize.textContent = expanded ? 'Restore size' : 'Maximize';
        maximize.setAttribute('aria-label',expanded ? 'Restore terminal size' : 'Maximize terminal');
      };
      slot.setAttribute('role','status');
      actions.append(maximize,close);
      header.append(el('strong',null,'Terminal'),actions);
      panel.append(grip,header,slot);
      chat.append(panel);
      const maxHeight = () => Math.max(136,Math.floor(chat.clientHeight*0.65));
      const setHeight = height => {
        terminalHeight = Math.max(136,Math.min(maxHeight(),Math.round(height)));
        panel.style.setProperty('--terminal-height',terminalHeight+'px');
      };
      if (terminalHeight) panel.style.setProperty('--terminal-height',terminalHeight+'px');
      let drag;
      grip.onpointerdown = event => {
        if (event.button !== 0 || !event.isPrimary) return;
        grip.setPointerCapture(event.pointerId);
        drag = {id:event.pointerId,y:event.clientY,height:panel.offsetHeight};
        layout();
      };
      grip.onpointermove = grip.onpointerup = event => {
        if (drag?.id === event.pointerId) setHeight(drag.height+drag.y-event.clientY);
      };
      grip.onlostpointercapture = () => { drag = undefined; layout(); };
      grip.onkeydown = event => {
        const height = panel.offsetHeight;
        const next = {ArrowUp:height+24,ArrowDown:height-24,Home:136,End:maxHeight()}[event.key];
        if (typeof next !== 'number') return;
        event.preventDefault();
        setHeight(next);
      };
      terminalButton?.setAttribute('aria-expanded','true');
      let handle;
      const bounds = () => {
        const {x,y,width,height} = slot.getBoundingClientRect();
        return {x,y,width,height};
      };
      const layout = () => {
        grip.setAttribute('aria-valuemax',String(maxHeight()));
        grip.setAttribute('aria-valuenow',String(panel.offsetHeight));
        if (!handle) return;
        const rect = bounds();
        const blocked = drag || H.current.section !== 'chats' || !node.closest('.ws-win.focus') || document.querySelector('dialog[open]');
        desktop.terminalLayout(handle,blocked || rect.width<120 || rect.height<80 ? false : rect);
      };
      const size = new ResizeObserver(layout), changes = new MutationObserver(layout);
      size.observe(slot);
      size.observe(chat);
      changes.observe(document.body,{childList:true});
      changes.observe(node.closest('.ws-win'),{attributes:true,attributeFilter:['class']});
      window.addEventListener('resize',layout);
      document.addEventListener('scroll',layout,true);
      const offNavigation = H.on('navigate',layout);
      const off = desktop.onTerminalHidden(value => { if (value === handle) terminal?.close(); });
      const offExcerpt = desktop.onTerminalExcerpt(excerpt => {
        if (!handle || excerpt?.handle !== handle || excerpt.id !== id || !panel.isConnected) return;
        if (!draft.attachTerminal(excerpt)) { H.toast('This terminal excerpt would make the draft too long.'); return; }
        terminal?.close();
        dock.querySelector('textarea').focus();
      });
      terminal = {close(focus=false) {
        if (handle) desktop.terminalLayout(handle,null);
        terminal = null;
        chat.classList.remove('ws-terminal-maximized');
        panel.remove(); size.disconnect(); changes.disconnect(); off(); offExcerpt(); offNavigation();
        window.removeEventListener('resize',layout);
        document.removeEventListener('scroll',layout,true);
        terminalButton?.setAttribute('aria-expanded','false');
        if (focus) terminalButton?.focus();
      }};
      requestAnimationFrame(async () => {
        if (!panel.isConnected) return;
        try {
          const result = await desktop.projectTerminal(id,bounds());
          if (!result.ok) throw Error(result.error);
          if (!panel.isConnected) { desktop.terminalLayout(result.handle,null); return; }
          handle = result.handle;
          slot.textContent = '';
          layout();
        } catch (error) { slot.textContent = error.message; }
      });
    }
    let preview, previewSerial = 0;
    const closedPreviewTabs = [];
    const previewButton = window.heliosDesktop?.projectPreview ? el('button','btn sm','Preview') : null;
    if (previewButton) {
      previewButton.type = 'button';
      previewButton.setAttribute('aria-expanded','false');
      previewButton.onclick = () => preview ? preview.close() : openProjectPreview();
      (terminalButton || git).after(previewButton);
    }
    if (previewButton && window.heliosDesktop.projectServers) {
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
            const result = await window.heliosDesktop.projectServers(id).catch(()=>null);
            if (!dialog.open || dialog.inert) return;
            refresh.disabled = false;
            if (!result?.ok) { status.textContent = result?.error || 'Could not check project servers'; return; }
            status.textContent = result.servers.length ? '' : 'Start a dev server in a Helios project terminal, then refresh.';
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
      if (window.heliosDesktop.previewTabs) panel.append(bar);
      panel.append(body);
      node.append(panel);
      previewButton.setAttribute('aria-expanded','true');

      const tabs = [];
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
      return addTab(reopening === undefined ? savedPreviewServers().get(s?.cwd) : reopening);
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
      const desktop = window.heliosDesktop, panel = el('div','ws-preview-tab-panel');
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
      const viewport = panel.querySelector('[data-preview-viewport]');
      const back = panel.querySelector('[data-preview-back]'), forward = panel.querySelector('[data-preview-forward]');
      const slot = panel.querySelector('.ws-preview-slot'), status = panel.querySelector('[role=status]');
      let handle, picking = false, copying = false, previewState, destroyed = false, visible = false, lastBounds = '';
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
        status.textContent = picking && value==='ready' ? 'Click an element or press Escape.' : texts[value];
        reload.disabled = !handle || value === 'loading';
        consoleView?.update();
        findView?.update(visible && value==='ready'&&!picking,navigation?.address);
        note.disabled = picking || value !== 'ready';
        for (const button of [screenshot,attach]) if (button) button.disabled = picking || copying || value!=='ready';
        if (viewport) viewport.disabled = picking || copying || value!=='ready';
        if (pick) { pick.disabled = value!=='ready'; pick.textContent = picking ? 'Cancel pick' : 'Pick element'; }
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
        const cwd = s?.cwd;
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
          const result = await desktop.projectPreview(id,displayedAddress,handle);
          if (!result.ok) throw Error(result.error);
          if (destroyed) { desktop.previewLayout(result.handle,null); return; }
          if (handle!==result.handle) lastBounds = '';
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
      async function capture(toDraft) {
        const token = handle;
        copying = true;
        state(previewState);
        const result=await (toDraft ? desktop.previewAttach(token) : desktop.previewScreenshot(token)).catch(()=>null);
        copying = false;
        if (destroyed) return;
        state(previewState);
        if (token!==handle || !visible) return;
        if (!result?.ok) H.toast(result?.error || 'Could not capture the preview screenshot');
        else if (!toDraft) H.toast('Preview screenshot copied');
        else draft.attachScreenshot(result.image);
      }
      if (screenshot) screenshot.onclick = () => capture(false);
      if (attach) attach.onclick = () => capture(true);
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
        H.openDialog({title:'Annotate preview',submit:'Add to draft',
          textHtml:result.selector ? '<code>'+esc(result.selector)+'</code>' : undefined,
          fields:'<label class="field">Note<textarea class="input" name="note" rows="4" maxlength="2000" required></textarea></label>',
          onSubmit(form) {
            const text = form.elements.note.value.trim();
            if (!text) return 'Enter a note about this page';
            const context = `Preview note for ${result.address}\n${result.selector ? 'Element: '+result.selector+'\n' : ''}${text}`;
            const previous = draft.text();
            if (previous.length + context.length + 2 > 200_000) return 'This note would make the draft too long';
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
        if (handle) desktop.previewLayout(handle,null);
        handle = undefined;
        consoleView?.close();
        findView?.destroy();
        panel.remove(); size.disconnect(); changes.disconnect(); offNavigate(); offState();
        window.removeEventListener('resize',layout);
        document.removeEventListener('scroll',layout,true);
      }};
    }
    function openPR(link) {
      const location = pullLocation(link);
      if (location) openPullReview(id,location,addReviewDraft,applySession);
    }
    function showLinkedPulls() {
      const links = s?.pullRequests ?? [];
      if (links.length === 1) { openPR(links[0].url); return; }
      H.openDialog({
        title:'Linked pull requests', submit:'Close',
        fields:'<div class="ws-git-files" data-linked-pulls></div>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden = true;
          const rows = dialog.querySelector('[data-linked-pulls]');
          for (const {url} of links) {
            const button = el('button','btn sm','Review PR #'+url.split('/').at(-1));
            button.type = 'button';
            button.onclick = () => {
              dialog.addEventListener('close',()=>openPR(url),{once:true});
              dialog.close();
            };
            rows.append(button);
          }
        },
        onSubmit:()=>true,
      });
    }
    function reviewPullRequest() {
      H.openDialog({
        title: 'Review GitHub pull request', submit: 'Review',
        fields: H.dialogField('Pull request link', 'link', 'https://github.com/owner/repo/pull/123'),
        onSubmit(form, dialog) {
          const link = form.elements.link.value.trim();
          if (!pullLocation(link)) return 'Enter a GitHub pull request link.';
          dialog.addEventListener('close', () => openPR(link), { once:true });
          return true;
        }
      });
    }
    function showLinkedIssues() {
      H.openDialog({
        title:'Linked GitHub issues',submit:'Close',
        fields:'<div class="ws-stash-list" data-linked-issues></div><p class="faint" role="status"></p>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden = true;
          const rows = dialog.querySelector('[data-linked-issues]'), status = dialog.querySelector('[role=status]');
          function paint() {
            rows.replaceChildren();
            for (const issue of s.githubIssues || []) {
              const number = issue.url.split('/').at(-1), row = el('div','ws-stash-entry'), controls = el('div','ws-stash-actions');
              const open = el('button','btn sm','Open issue'), remove = el('button','btn sm','Unlink');
              open.type = remove.type = 'button';
              open.setAttribute('aria-label','Open issue #'+number);
              remove.setAttribute('aria-label','Unlink issue #'+number);
              open.onclick = () => {
                dialog.addEventListener('close',()=>H.workspace.openGithubIssue(id,issue.url),{once:true});
                dialog.close();
              };
              remove.onclick = async () => {
                remove.disabled = true;
                try {
                  await H.workspace.setGithubIssueLink(id,issue.url,true);
                  status.textContent = 'Issue unlinked';
                  paint();
                } catch(error) { status.textContent = error.message; remove.disabled = false; }
              };
              controls.append(open,remove);
              row.append(el('p',null,'#'+number+' '+issue.title),el('p','faint',new URL(issue.url).pathname.split('/').slice(1,3).join('/')),controls);
              rows.append(row);
            }
            if (!rows.childElementCount) rows.append(el('p','faint','No linked issues'));
          }
          paint();
        },
        onSubmit:()=>true,
      });
    }
    function openIssueLink() {
      H.openDialog({
        title:'Open GitHub issue',submit:'Open',
        fields:H.dialogField('GitHub issue link','link','https://github.com/owner/repo/issues/123'),
        onSubmit(form,dialog) {
          const link = form.elements.link.value.trim();
          if (!H.workspace.openGithubIssue(id,link,dialog)) return 'Enter a GitHub issue link.';
          return true;
        }
      });
    }
    return {
      node,
      title: () => s ? displayTitle(s) : record(id)?.title || 'Project',
      state: () => asks.size ? 'you' : running() ? 'run' : '',
      menu: () => !s ? [{ label: 'Loading session…', disabled: true }] : [
        { label: 'Rename session', run: renameSession },
        { label: 'Copy link', run: () => H.workspace.copyConversationLink(id) },
        ...(window.heliosDesktop?.openProject ? [
          { label: 'Open in Terminal', icon: 'terminal', run: () => openProjectTool('terminal') },
          { label: 'Open in Finder', icon: 'folder', run: () => openProjectTool('finder') },
          ...(window.heliosDesktop.openProjectFile ? [
            { label: 'Open checkout in VS Code', run: () => openProjectTool('vscode') },
            { label: 'Open checkout in Cursor', run: () => openProjectTool('cursor') },
          ] : [])
        ] : []),
        ...(window.heliosDesktop?.projectTerminal ? [{label:'Project terminal',icon:'terminal',run:openProjectTerminal}] : []),
        ...(canStartSideChat() ? [{label:'Start a side chat',run:showStartSideChat}] : []),
        { label: 'Continue in new session', disabled: !latestHandoff || forking, run: () => forkSession(latestHandoff) },
        { label: 'Continue in new worktree', disabled: !latestHandoff || forking, run: () => continueInWorktree(latestHandoff) },
        { label: 'Related sessions', run: showRelatedSessions },
        { label: 'Checkpoints', run: showCheckpoints },
        { label: 'Project files', icon: 'folder', run: showProjectFiles },
        { label: 'Find in chat', icon: 'search', run: find.open },
        { label: 'Review GitHub pull request', run: reviewPullRequest },
        { label: 'Open GitHub issue', run: openIssueLink },
        ...(s.pullRequests?.length ? [{ label:s.pullRequests.length===1?'Review linked pull request':'Review linked pull requests',run:showLinkedPulls }] : []),
        ...(!s.archived ? [{
          label: s.pinned ? 'Unpin session' : 'Pin session', icon: 'pin',
          run: () => organizeSession('pinned', !s.pinned, s.pinned ? 'Session unpinned' : 'Session pinned')
        }] : []),
        ...(!s.archived && !s.settled && !s.sideOf ? [{
          label: s.snoozedUntil ? 'Wake session' : 'Snooze session',
          sub: !s.snoozedUntil ? undefined : s.snoozedUntil === 'indefinite' ? 'Snoozed indefinitely' :
            `Wakes ${new Date(s.snoozedUntil).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`,
          run: () => s.snoozedUntil ? organizeSession('snoozedUntil', null, 'Session awake') : showSnoozeSession()
        }] : []),
        ...(!s.archived && !s.sideOf ? [{
          label: s.settled ? 'Return to active' : 'Settle session',
          disabled: !s.settled && running(),
          run: () => organizeSession('settled', !s.settled, s.settled ? 'Session active' : 'Session settled')
        }] : []),
        ...(!s.archived && !s.sideOf ? [{
          label: s.autoSettle === false ? 'Turn on auto-settle' : 'Turn off auto-settle',
          sub: s.autoSettle === false ? 'Auto-settle is off' : 'After 7 idle days or when watched pull requests close',
          run: () => organizeSession('autoSettle', s.autoSettle === false, s.autoSettle === false ? 'Auto-settle on' : 'Auto-settle off')
        }] : []),
        { label: s.archived ? 'Restore session' : 'Archive session', icon: 'archive',
          run: () => organizeSession('archived', !s.archived, s.archived ? 'Session restored' : 'Session archived') }
      ],
      headHtml: () => !s ? '' : `<span class="ws-folder" data-tip="${esc(s.cwd)}">${esc(folder(s.cwd))}</span>` + (own(s.backend)
        ? `<button class="comp-chip model-chip" type="button" data-wp="model" aria-haspopup="menu" aria-label="Model: ${esc(s.backend)}"><span class="cc-m">${esc(s.backend)}</span></button><span class="comp-chip">On its own</span>`
        : H.modelChip(`data-wp="model"${s.model ? ` data-tip="${esc(s.model)}"` : ''}`, s.backend, H.effortText(s.backend, EFFORT[s.effort] || 'Medium', modelFlags())) +
        `<button class="comp-chip" type="button" data-wp="mode" aria-haspopup="menu" aria-label="Mode: ${esc((MODES.find(m => m[0] === s.mode) || MODES[0])[1])}">${esc((MODES.find(m => m[0] === s.mode) || MODES[0])[1])}</button>`) +
        (s.githubIssues?.length ? `<button class="comp-chip" type="button" data-wp="issues" aria-label="Linked GitHub issues">Issues ${s.githubIssues.length}</button>` : '') +
        (running() ? '<button class="btn sm" type="button" data-wp="stop">Stop</button>' : ''),
      onHead(e) {
        const b = e.target.closest('[data-wp]');
        if (!b || !s) return;
        const act = b.dataset.wp;
        if (act === 'model') openModelMenu(b);
        else if (act === 'mode') H.popMenu(b, MODES.map(m => ({ label: m[1], value: m[0], checked: m[0] === s.mode })), it => config({ mode: it.value }));
        else if (act === 'issues') showLinkedIssues();
        else if (act === 'stop') H.call('POST', `${BASE}/${id}/interrupt`, {}).catch(err => H.toast(err.message));
      },
      appendDraft: draft,
      toggleTerminal,
      togglePreview: () => previewButton?.click(),
      showProjectServers,
      newPreviewTab() { if (preview) preview.addTab(); else openProjectPreview(); },
      get reopenPreviewTab() { return window.heliosDesktop?.previewTabs && closedPreviewTabs.length ? reopenPreviewTab : null; },
      get previewTabs() { return window.heliosDesktop?.previewTabs ? preview : null; },
      openGitChanges: () => git.click(),
      openFiles: showProjectFiles,
      searchProjectContents,
      get projectFileDialog() { return fileDialog; },
      showRelatedSessions,
      get startSideChat() { return canStartSideChat() ? showStartSideChat : null; },
      get copyConversationLink() { return s ? () => H.workspace.copyConversationLink(id) : null; },
      get showCheckpoints() { return s ? showCheckpoints : null; },
      get reviewPullRequest() { return s ? reviewPullRequest : null; },
      get openIssueLink() { return s ? openIssueLink : null; },
      get newSession() { return s ? () => H.workspace.newProject(s.cwd, s.projectRoot || s.cwd) : null; },
      get chooseModel() { return s ? () => node.closest('.ws-win')?.querySelector('[data-wp="model"]')?.click() : null; },
      get chooseMode() { return s && !own(s.backend) ? () => node.closest('.ws-win')?.querySelector('[data-wp="mode"]')?.click() : null; },
      jumpToTurn,
      applySession,
      openPullReview: openPR,
      save: draft.save,
      restore: draft.restore,
      markDraftLocal: draft.markLocal,
      level: () => s?.sensitivity || record(id)?.sensitivity || 'cloud',
      takesLocal,
      reconnect: () => stream.reconnect(),
      destroy() { document.removeEventListener('selectionchange',updateCite); fileDialog?.close(); draft.dispose(); preview?.close(); terminal?.close(); find.destroy(); stream.stop(); off(); offRender(); offSteerShortcut(); cancelAnimationFrame(jumpFrame); }
    };
  }, isProject);

  /* ---------- subagent windows: Daniel talks to it while the brain keeps its conversation; otherwise watch-only ---------- */
  H.workspace.register('sub', (leaf, win) => {
    const id = leaf.id, role = leaf.role, tasks = new Set(), pending = [], mine = [];   /* mine: texts sent from this window, which an undelivered one goes back to */
    const node = el('div', 'ws-pane'), log = el('div', 'ws-log cx-log'), dock = el('div', 'ws-dock'), foot = el('p', 'ws-watch faint'), out = writer(log);
    let running = false, talk = false, said = false, reply = null, model = '', s = null;
    const takesLocal = () => String(model || s?.backend || '').startsWith('Local');
    log.setAttribute('role', 'log');
    node.append(log, dock, foot);
    const draft = composer(dock, `Tell ${role}…`, text => { mine.push(text); return H.call('POST', `${BASE}/${id}/subs/${encodeURIComponent(role)}/messages`, { text })
      .catch(e => { mine.splice(mine.indexOf(text), 1); if (e.message === GONE) talking(false); throw e; }); }, undefined, {save:win.save,takesLocal});
    const talking = on => { talk = on; dock.hidden = !on; foot.hidden = on; };
    const load = () => H.call('GET', `${BASE}/${id}`).then(v => { s = v; talking(Array.isArray(v.subs) && v.subs.includes(role)); win.refresh(); }, () => {});
    const parent = () => record(id)?.title || 'the project window';
    const paintFoot = () => { foot.textContent = `Watching only. Replies go to ${parent()}.`; };
    /* Daniel's message: a queued one waits under its line; delivered, it moves after the answer it waited for */
    function heard(e) {
      if (e.undelivered) {   /* it stopped or failed before reading it: say so, and give the text back if the box is empty */
        const at = pending.findIndex(p => p.v === e.v);
        if (at < 0) return;
        const [p] = pending.splice(at, 1);
        p.q.className = 'ws-undelivered faint'; p.q.textContent = `Not delivered, ${role} ${e.undelivered === 'error' ? 'ran into an error' : 'stopped'}`;
        const i = mine.indexOf(e.v), ta = dock.querySelector('textarea');
        if (i >= 0) { mine.splice(i, 1); if (talk && !ta.value.trim()) draft(e.v); }
        return;
      }
      if (e.queued) { const m = out.entry('me', e.v); pending.push({ v: e.v, m, q: m.appendChild(el('p', 'ws-queued faint', `Queued, ${role} will read this after its current step`)) }); return; }
      running = true;
      const at = pending.findIndex(p => p.v === e.v);
      if (at < 0) { out.entry('me', e.v); return; }
      const [p] = pending.splice(at, 1);
      p.q.remove(); out.add(p.m);
    }
    const stream = follow(id, e => {
      out.stick(() => {
        const k = e.turnId + ':' + e.id;
        if (!e.sub && e.t === 'tool_call' && e.name === 'task' && e.input?.role === role) {
          tasks.add(k); running = true; said = false; model = e.input.model || '';
          out.entry('me', String(e.input.prompt || ''), 'Task');
          if (!talk) load();
        }
        else if (!e.sub && e.t === 'tool_result' && tasks.has(k)) { running = false; if (!said) out.entry('ai', e.summary, role); }   /* older logs kept no words, only the result */
        else if (!e.sub && e.t === 'status' && e.state === 'idle') { running = false; reply?._thought?.settle(); }
        else if (e.sub === role) {
          if (e.t === 'user') heard(e);
          else if (e.t === 'thinking') {   /* live only: the fold sits above the words it leads to */
            if (!reply || reply !== log.lastElementChild) reply = out.entry('ai', '', role);
            if (!reply._thought) { reply._thought = H.chat.thought(); reply.insertBefore(reply._thought.el, reply.querySelector(':scope > .md')); }
            reply._thought.think(e.v);
          }
          else if (e.t === 'text') { said = true; if (!reply || reply !== log.lastElementChild) reply = out.entry('ai', '', role); reply._thought?.settle(); out.say(reply, e.v); }
          else if (e.t === 'tool_call') { reply?._thought?.settle(); out.tool(e); }
          else if (e.t === 'tool_result') out.result(e);
          else if (e.t === 'permission') out.line(`Asked to use ${e.name}: ${e.reason}`, 'faint');
          else if (e.t === 'error') out.line(e.message, 'faint');
        }
      });
      win.refresh();
    }, () => win.close());
    const off = H.on('data', ({ type }) => { if (type === 'chats') paintFoot(); });
    talking(false); paintFoot(); load();
    return {
      node,
      title: () => role,
      state: () => running ? 'run' : '',
      get appendDraft() { return talk ? draft : undefined; },   /* Send to… offers it only while it can take a message */
      save: draft.save,
      restore: draft.restore,
      markDraftLocal: draft.markLocal,
      level: () => s?.sensitivity || record(id)?.sensitivity || 'cloud',
      /* its model: the task's own pick, else the project's (a team member's model isn't on the wire) */
      takesLocal,
      destroy() { draft.dispose(); stream.stop(); off(); }
    };
  });

  if (!H.live) return;
  /* the list follows the chats store: a session note appearing (or leaving) means the session list changed */
  H.on('data', ({ type }) => {
    if (type !== 'chats') return;
    const rows = H.data.list('chats').filter(c => c.type === 'harness');
    const ids = rows.map(c => c.id).sort().join(), have = list.map(s => s.id).sort().join();
    const byId = new Map(rows.map(row=>[row.id,row]));
    loadInitialOrganization();
    if (ids !== have || list.some(session => organizationChanged(session, byId.get(session.id)))) refresh();
  });
  H.on('start', () => {
    document.querySelector('#tree').addEventListener('click', e => {
      if (e.target.closest('[data-add="ws-organize-projects"]')) {
        e.preventDefault(); e.stopPropagation(); organizeProjects(); return;
      }
      const add = e.target.closest('[data-add^="ws-project"]')?.dataset.add;   /* "ws-project", or "ws-project:<folder>" from a folder's New session */
      if (!add) return;
      e.preventDefault(); e.stopPropagation();
      H.workspace.newProject(add.slice('ws-project:'.length));
    }, true);
  });
})();
