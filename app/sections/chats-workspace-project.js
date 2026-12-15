/* Project windows for the Chats workspace: a brain harness session (a folder, tools, permission prompts, subagents),
   and watch-only windows on one subagent's steps. The brain holds all authority; these windows show and ask. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.workspace) return;
  const wsp = H._wsp = { list: [] };
  const esc = H.h.esc, BASE = '/api/harness/sessions', GONE = "That subagent isn't running any more.";
  const MODES = H.LOCAL_PERMISSIONS;
  const PERM_SVG = H.PERM_SVG;
  const openPermissionsMenu = H.openPermissionsMenu;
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
  const largePasteBytes = 32 * 1024, draftLimit = 200_000;
  const imageLabel = kind => kind === 'preview' ? 'Preview screenshot' : 'Attached image';
  const draftAttachment = (data,kind) => ({data,label:imageLabel(kind),
    prompt:kind === 'preview' ? 'Inspect the attached preview screenshot.' : 'Inspect the attached image.'});
  let draftStore;
  function draftRecord(table,key,write,value) {
    draftStore ||= new Promise((resolve,reject) => {
      if (!window.indexedDB) { reject(Error('Draft storage is unavailable')); return; }
      const request = indexedDB.open('helios.workspace',2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('images')) request.result.createObjectStore('images');
        request.result.createObjectStore('uploads');
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); draftStore=undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error('Draft storage is unavailable'));
    });
    return draftStore.then(db => new Promise((resolve,reject) => {
      const tx = db.transaction(table,write ? 'readwrite' : 'readonly'), store = tx.objectStore(table);
      const request = write ? (value ? store.put(value,key) : store.delete(key)) : key instanceof IDBKeyRange ? store.getAll(key) : store.get(key);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    }));
  }
  const draftImage = (key,write,value) => draftRecord('images',key,write,value);
  function draftJpegPixels(image, {x,y,width,height}) {
    const canvas = el('canvas'), context = canvas.getContext('2d',{alpha:false});
    for (const [edge,quality] of [[1280,0.84],[1280,0.64],[960,0.68]]) {
      const scale = Math.min(1,edge/Math.max(width,height));
      canvas.width = Math.max(1,Math.round(width*scale));
      canvas.height = Math.max(1,Math.round(height*scale));
      context.fillStyle = '#fff';
      context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(image,x,y,width,height,0,0,canvas.width,canvas.height);
      const data = canvas.toDataURL('image/jpeg',quality).split(',')[1];
      if (data?.startsWith('/9j/') && data.length<=768_000) return data;
    }
    throw Error('The image is too large to attach');
  }
  async function draftJpeg(file) {
    if (!imageTypes.includes(file.type)) throw Error('Choose a PNG, JPEG, or WebP image');
    if (file.size > 20_000_000) throw Error('Choose an image smaller than 20 MB');
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) throw Error('Could not open that image');
    try { return draftJpegPixels(bitmap,{x:0,y:0,width:bitmap.width,height:bitmap.height}); }
    finally { bitmap.close(); }
  }

  const chatRefId = /^chat-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  const chatRefToken = /(?<![\w@])@chat:(chat-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?![\w-])/g;
  function ownerChatReferences(text, matches) {
    const refs = new Set();
    if (!text.includes('@chat:')) return refs;
    const scan = (segment, offset) => { for (const match of segment.matchAll(chatRefToken)) { refs.add(match[1]); matches?.push({id:match[1],start:offset+match.index,end:offset+match.index+match[0].length}); } };
    let fence = '', inline = 0;
    let lineOffset = 0;
    for (const line of text.split('\n')) {
      const offset = lineOffset; lineOffset += line.length+1;
      const block = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (block && block[1][0]===fence[0] && block[1].length>=fence.length && !block[2].trim()) fence='';
        continue;
      }
      if (!inline && block) { fence=block[1]; continue; }
      if (/^(?:\s*>| {4}|\t)/.test(line)) continue;
      let at = 0;
      for (const run of line.matchAll(/`+/g)) {
        if (!inline) { scan(line.slice(at,run.index),offset+at); inline=run[0].length; }
        else if (inline===run[0].length) inline=0;
        at=run.index+run[0].length;
      }
      if (!inline) scan(line.slice(at),offset+at);
    }
    return refs;
  }
  const projectChats = () => wsp.list.filter(s => chatRefId.test(s.id));
  const projectChat = id => wsp.list.find(s => s.id === id);
  function projectChatLink(text, currentId) {
    const url = URL.parse(text.trim(),location.href);
    if (!url || url.protocol!==location.protocol || url.host!==location.host || url.username || url.password ||
      url.pathname!==location.pathname || url.search) return;
    const match = /^#\/chats\/(chat-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(url.hash);
    return match && projectChats().some(s=>s.id===match[1] && s.id!==currentId) ? '@chat:'+match[1] : undefined;
  }

  function projectFilePicker(dock, input, endpoint, onInsert, references) {
    const menu = el('div','ws-file-mention liquid thick'), status = el('p','faint'), list = el('div');
    menu.hidden = true;
    list.id = input.id + '-files';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label',references ? 'Project file and chat suggestions' : 'Project file suggestions');
    status.setAttribute('role','status');
    menu.append(status,list);
    dock.querySelector('.comp-input').before(menu);
    input.setAttribute('aria-autocomplete','list');
    input.setAttribute('aria-controls',list.id);
    input.setAttribute('aria-expanded','false');
    let active, timer, controller, paths = [], selected = 0;
    const token = /(?:^|[\s(])@([^@\s\x60:"<>]*)$/u;
    const suffix = /^[^@\s\x60:"<>]*/u;
    const pullToken = /(?:^|[\s(])#([\p{L}\p{N}_-]*)$/u;
    const pullSuffix = /^[\p{L}\p{N}_-]*/u;
    function inMarkdownLiteral(text) {
      let fence = '', inline = 0;
      const lines = text.split('\n');
      for (const [index,line] of lines.entries()) {
        const block = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
        if (fence) { if (block && block[1][0]===fence[0] && block[1].length>=fence.length && !block[2].trim()) fence=''; continue; }
        if (!inline && block) { fence=block[1]; continue; }
        if (/^(?:\s*>| {4}|\t)/.test(line)) { if (index===lines.length-1) return true; continue; }
        for (const run of line.matchAll(/`+/g)) { if (!inline) inline=run[0].length; else if (inline===run[0].length) inline=0; }
      }
      return !!fence || !!inline;
    }
    function mention() {
      const pos = input.selectionStart;
      if (document.activeElement!==input || pos!==input.selectionEnd) return;
      const before = input.value.slice(0,pos);
      let match = token.exec(before), kind = 'file';
      if (!match) { match=pullToken.exec(before); kind='pull'; }
      if (!match || match[1].length>(kind==='pull'?64:160) || (kind==='pull' && inMarkdownLiteral(before.slice(0,pos-match[1].length-1)))) return;
      return {start:pos-match[1].length-1, end:pos+(kind==='pull' ? pullSuffix : suffix).exec(input.value.slice(pos))[0].length, q:match[1], kind};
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
      if (at.kind==='pull') {
        const end = input.value[at.end]===' ' ? at.end+1 : at.end;
        input.setRangeText(path.url+' ',at.start,end,'end');
        hide(); onInsert({start:at.start,end}); input.focus(); return;
      }
      const label = path.chat ? '@chat:'+path.id : projectFileReference(path.project ? path.path : './'+path.name);
      const end = input.value[at.end]===' ' ? at.end+1 : at.end;
      input.setRangeText(label+' ',at.start,end,'end');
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
      const url = at.kind==='pull' ? endpoint.replace(/\/files$/, '/pull/suggestions') + '?' + new URLSearchParams({q:at.q}) : endpoint + '?' + new URLSearchParams({kind:'search',q:at.q});
      const chats = (references?.enabled() ? projectChats() : []).filter(s=>s.id!==references.currentId && String(displayTitle(s) || '').toLowerCase().includes(at.q.toLowerCase()))
        .slice(0,10).map(s=>({chat:true,id:s.id,name:displayTitle(s) || 'Untitled project chat'}));
      const organization = H.workspace.projectOrganization?.() || [];
      const archived = new Set(organization.filter(p=>p.archived).map(p=>p.folder));
      const projects = [...new Set([...organization.filter(p=>!p.archived).map(p=>p.folder),
        ...wsp.list.filter(s=>!s.archived && !archived.has(s.projectRoot || s.cwd)).map(s=>s.projectRoot || s.cwd)])]
        .filter(path=>typeof path==='string' && path.startsWith('/') && folder(path).toLowerCase().includes(at.q.toLowerCase()))
        .slice(0,10).map(path=>({project:true,path,name:folder(path)}));
      const render = result => {
        const current = mention();
        if (active!==at || !dock.isConnected || current?.start!==at.start || current.end!==at.end || current.q!==at.q) return;
        paths = at.kind==='pull' ? (Array.isArray(result?.items) ? result.items.filter(item=>Number.isSafeInteger(item.number) && item.number>0 && typeof item.title==='string' && typeof item.url==='string' && /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+$/.test(item.url)) : []) : [...projects,...(Array.isArray(result?.paths) ? result?.paths.filter(path=>typeof path==='string'&&path.length>0&&path.length<=2048).map(name=>({name})) : []),...chats];
        for (const [index,path] of paths.entries()) {
          const label = at.kind==='pull' ? '#'+path.number+' '+path.title+(path.state ? ' ('+path.state+')' : '')+(path.linked ? ' — Linked' : '') : path.chat ? 'Chat '+path.name : path.project ? 'Project '+path.name : path.name;
          const row = el('button',null,label);
          row.type='button'; row.tabIndex=-1; row.id=list.id+'-'+index; row.title=path.project ? path.path : label;
          row.setAttribute('role','option');
          row.onpointerdown=event=>event.preventDefault();
          row.onclick=()=>pick(index);
          list.append(row);
        }
        status.textContent=at.kind==='pull' ? (paths.length ? 'Pull requests' : result ? 'No matching pull requests' : 'Pull request search unavailable') : paths.length ? (result?.capped?'More files may match':'') :
          result?.capped?'No matches in scanned files':(result ? 'No matching project files' : 'Project file search unavailable');
        mark();
      };
      try {
        const response = await fetch(url, {credentials:'same-origin',cache:'no-store',headers:H.auth.headers(),signal:pending.signal});
        if (!response.ok) throw Error('Project file search unavailable');
        render(await response.json());
      } catch {
        if (!pending.signal.aborted) render();
      } finally { if (controller===pending) controller=undefined; }
    }
    function refresh() {
      const at=mention();
      if (at && active && at.start===active.start && at.end===active.end && at.q===active.q && at.kind===active.kind) return;
      hide();
      if (!at) return;
      active=at; menu.hidden=false; status.textContent=at.kind==='pull' ? 'Finding pull requests…' : 'Finding files…';
      list.setAttribute('aria-label',at.kind==='pull' ? 'Pull request suggestions' : references ? 'Project file and chat suggestions' : 'Project file suggestions');
      input.setAttribute('aria-expanded','true');
      timer=setTimeout(()=>search(at),140);
    }
    input.addEventListener('input',refresh);
    input.addEventListener('focus',()=>queueMicrotask(refresh));
    input.addEventListener('blur',hide);
    input.addEventListener('select',()=>{if (active) refresh();});
    return {hide, key(event) {
      if (!active || event.altKey || event.shiftKey || (event.metaKey || event.ctrlKey) && event.key!=='Enter') return false;
      if (event.key==='Escape') { hide(); event.stopPropagation(); }
      else if (paths.length && ['ArrowUp','ArrowDown'].includes(event.key)) {
        selected=(selected+(event.key==='ArrowDown'?1:paths.length-1))%paths.length;
        mark(true);
      } else if (paths.length && ['Enter','Tab'].includes(event.key)) pick(selected);
      else if (event.key!=='Enter' || active.kind==='pull' || (!timer && !controller)) return false;
      event.preventDefault();
      return true;
    }};
  }

  function readUploadZip(buffer) {
    const bytes=new Uint8Array(buffer), view=new DataView(buffer), length=bytes.length;
    const malformed=()=>{ throw Error('Malformed ZIP archive'); };
    const unsupported=message=>{ throw Error('Unsupported ZIP archive: '+message); };
    const u16=offset=>view.getUint16(offset,true), u32=offset=>view.getUint32(offset,true);
    // The end record may be followed by a comment of up to 65535 bytes.
    let end=-1;
    for(let offset=length-22;offset>=Math.max(0,length-22-65535);offset--) {
      if(u32(offset)===0x06054b50 && offset+22+u16(offset+20)===length) { end=offset; break; }
    }
    if(end<0) malformed();
    if(end>=20 && u32(end-20)===0x07064b50) unsupported('ZIP64');
    const disk=u16(end+4), centralDisk=u16(end+6), diskEntries=u16(end+8), count=u16(end+10);
    const centralSize=u32(end+12), centralOffset=u32(end+16);
    if(count===0xffff || diskEntries===0xffff || centralSize===0xffffffff || centralOffset===0xffffffff) unsupported('ZIP64');
    if(disk || centralDisk || diskEntries!==count) unsupported('split archives');
    if(count>10000) unsupported('too many entries');
    if(centralOffset> end || centralSize> end-centralOffset || centralOffset+centralSize!==end) malformed();
    const centralEnd=centralOffset+centralSize, decoder=new TextDecoder('utf-8');
    const entries=[];
    let offset=centralOffset;
    for(let i=0;i<count;i++) {
      if(offset+46>centralEnd || u32(offset)!==0x02014b50) malformed();
      const compressed=u32(offset+20), size=u32(offset+24), nameLength=u16(offset+28);
      const extraLength=u16(offset+30), commentLength=u16(offset+32), startDisk=u16(offset+34);
      const localOffset=u32(offset+42), next=offset+46+nameLength+extraLength+commentLength;
      if(next>centralEnd) malformed();
      if(compressed===0xffffffff || size===0xffffffff || localOffset===0xffffffff || startDisk===0xffff) unsupported('ZIP64');
      if(startDisk) unsupported('split archives');
      if(localOffset>=centralOffset || localOffset+30>centralOffset || u32(localOffset)!==0x04034b50) malformed();
      const name=decoder.decode(bytes.subarray(offset+46,offset+46+nameLength)).replace(/\\/g,'/');
      const attributes=u32(offset+38);
      const directory=name.endsWith('/') || !!(attributes&0x10) || (attributes>>>16&0xf000)===0x4000;
      const path=directory ? name.replace(/\/+$/,'') : name;
      // Paths are for display only; unsafe names never enter the preview.
      if(path && path.length<=4096 && !/^(?:\/|[a-z]:)/i.test(path) && !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(path) &&
         !path.split('/').some(part=>!part || part==='.' || part==='..')) entries.push({path,size,directory});
      offset=next;
    }
    if(offset!==centralEnd) malformed();
    return entries;
  }

  function showUploadArchive(body, entries) {
    const nav=el('nav','ws-stash-actions ws-upload-archive-nav'), list=el('div','ws-stash-list ws-upload-entries'), pages=el('div','ws-stash-actions');
    nav.setAttribute('aria-label','Archive folders');
    list.setAttribute('role','region');
    list.tabIndex=0;
    body.append(nav,list,pages);
    const pageSize=120;
    const control=(label,action)=>{
      const button=el('button','btn sm',label);
      button.type='button'; button.onclick=action;
      return button;
    };
    function show(parts, page=0, focus=false) {
      const prefix=parts.length ? parts.join('/')+'/' : '';
      const children=new Map();
      for(const entry of entries) {
        if(!entry.path.startsWith(prefix))continue;
        const relative=entry.path.slice(prefix.length), slash=relative.indexOf('/');
        const name=slash<0 ? relative : relative.slice(0,slash);
        const directory=slash>=0 || entry.directory;
        if(!children.has(name) || directory)children.set(name,{name,directory,size:entry.size});
      }
      const sorted=[...children.values()].sort((a,b)=>Number(b.directory)-Number(a.directory)||a.name.localeCompare(b.name));
      const start=page*pageSize, end=Math.min(start+pageSize,sorted.length);
      nav.replaceChildren(); list.replaceChildren(); pages.replaceChildren();
      for(const [index,label] of ['Archive root',...parts].entries()) {
        if(index===parts.length){
          const current=el('strong',null,label); current.setAttribute('aria-current','location'); nav.append(current);
        }else nav.append(control(label,()=>show(parts.slice(0,index),0,true)));
      }
      list.setAttribute('aria-label','Entries in '+(parts.at(-1)||'archive root'));
      for(const {name,directory,size} of sorted.slice(start,end)) {
        const row=el('div','ws-stash-entry');
        if(directory){
          const button=control(name,()=>show([...parts,name],0,true));
          button.setAttribute('aria-label','Open '+name);
          row.append(button,el('small','faint','Folder'));
        }else row.append(el('p',null,name),el('small','faint',size.toLocaleString()+' bytes'));
        list.append(row);
      }
      if(!sorted.length)list.append(el('p','faint','This folder is empty.'));
      if(sorted.length>pageSize){
        const prev=control('Previous entries',()=>show(parts,page-1,true)), next=control('Next entries',()=>show(parts,page+1,true));
        prev.disabled=page===0; next.disabled=end===sorted.length;
        pages.append(prev,el('span','faint',(start+1)+'–'+end+' of '+sorted.length),next);
      }
      list.scrollTop=0;
      if(focus)list.focus();
    }
    show([]);
  }

  const uploadMedia = {
    png:['img','image/png'], jpg:['img','image/jpeg'], jpeg:['img','image/jpeg'],
    webp:['img','image/webp'], gif:['img','image/gif'],
    wav:['audio','audio/wav'], mp3:['audio','audio/mpeg'], ogg:['audio','audio/ogg'],
    mp4:['video','video/mp4'], webm:['video','video/webm'],
  };
  function uploadPreviewKind(name) {
    const extension=/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
    if (extension==='pdf') return ['pdf','image/png'];
    if (extension==='zip') return ['zip'];
    if (Object.hasOwn(uploadMedia,extension)) return uploadMedia[extension];
    if (/^(?:txt|md|markdown|csv|tsv|json|xml|html|css|js|mjs|ts|py|yaml|yml|log)$/.test(extension || '')) return ['text'];
  }
  function showPdfPreview(file, body, status, load, showError, setImage) {
    const nav=el('div','ws-stash-actions ws-pdf-pages'), position=el('span','faint');
    const prev=el('button','btn sm','Previous page'), next=el('button','btn sm','Next page');
    const image=el('img','ws-upload-media');
    prev.type=next.type='button';
    nav.hidden=image.hidden=true;
    nav.setAttribute('role','group'); nav.setAttribute('aria-label','PDF pages');
    position.setAttribute('aria-live','polite');
    nav.append(prev,position,next); body.append(nav,image);
    let page=1, pages;
    async function show(target) {
      prev.disabled=next.disabled=true;
      status.textContent='Loading page '+target+'…';
      try {
        const response=await load(target), total=Number(response.headers.get('x-pdf-pages'));
        const bytes=await response.blob();
        if(!body.isConnected)return;
        pages=Number.isSafeInteger(total)&&total>=target ? total : undefined;
        page=target;
        const label=pages ? 'Page '+page+' of '+pages : 'First page';
        image.alt=file.name+' ('+label.toLowerCase()+')';
        position.textContent=label;
        setImage(image,bytes);
        image.hidden=false;
        nav.hidden=!(pages>1);
        status.textContent='';
      }catch(error){ showError(error); }
      finally { prev.disabled=page<=1; next.disabled=!pages||page>=pages; }
    }
    image.addEventListener('error',()=>showError(Error('This browser could not display the PDF page.')));
    prev.onclick=()=>show(page-1); next.onclick=()=>show(page+1);
    void show(1);
  }
  function showUploadPreview(file, url, format, request, pdfPageUrl = page=>url+'/preview?page='+page) {
    const [kind,type]=format;
    H.openDialog({title:'File preview',submit:'Close',
      fields:'<p class="faint" data-preview-file></p><p class="faint" role="status" data-preview-status>Loading preview…</p><div data-preview-content></div>',
      init(dialog) {
        const label=dialog.querySelector('[data-preview-file]'), status=dialog.querySelector('[data-preview-status]');
        const body=dialog.querySelector('[data-preview-content]'), controller=new AbortController();
        dialog.querySelector('[data-cancel]').hidden=true;
        label.textContent=file.name;
        let objectUrl;
        dialog.addEventListener('close',()=>{
          controller.abort();
          if(objectUrl)URL.revokeObjectURL(objectUrl);
        },{once:true});
        const showError=error=>{ if(dialog.open)status.textContent=error.message || 'Could not preview this file.'; };
        const setMedia=(media,bytes)=>{
          if(objectUrl)URL.revokeObjectURL(objectUrl);
          objectUrl=URL.createObjectURL(bytes.slice(0,bytes.size,type));
          media.src=objectUrl;
        };
        if(kind==='pdf'){
          showPdfPreview(file,body,status,page=>request(pdfPageUrl(page),{signal:controller.signal}),showError,setMedia);
          return;
        }
        void request(url,{signal:controller.signal}).then(response=>response.blob()).then(async bytes=>{
          if(!dialog.open)return;
          if(kind==='zip') {
            const entries=readUploadZip(await bytes.arrayBuffer());
            if(!dialog.open)return;
            showUploadArchive(body,entries); status.textContent='';
            return;
          }
          if(kind==='text') {
            const max=128*1024, text=await bytes.slice(0,max).text();
            if(!dialog.open)return;
            if(text.includes('\0'))throw Error('This file does not contain readable text.');
            body.append(el('pre','ws-upload-text',text));
            status.textContent=bytes.size>max ? 'Showing the first 128 KiB.' : '';
            return;
          }
          const media=el(kind,'ws-upload-media');
          if(media.tagName==='IMG')media.alt=label.textContent;
          else { media.controls=true; media.preload='metadata'; media.setAttribute('aria-label',file.name); }
          media.addEventListener('error',()=>showError(Error('This browser could not decode this file.')),{once:true});
          setMedia(media,bytes);
          body.append(media); status.textContent='';
        }).catch(showError);
      },onSubmit:()=>true,
    });
  }

  function openProjectUploads(id, onUseUpload) {
    const endpoint = projectUploadEndpoint(id);
    H.openDialog({
      title:'Project uploads', submit:'Close',
      fields:'<p class="faint">Store up to 20 files of 10 MiB each in this project chat.'+(onUseUpload ? ' Add files to a draft to make them available to the agent’s shell for that turn.' : '')+'</p>' +
        '<button type="button" class="btn sm" data-upload-files>Choose files…</button>' +
        '<input type="file" data-upload-input multiple hidden>' +
        '<p class="faint" role="status" aria-live="polite" data-upload-status></p>' +
        '<div class="ws-stash-list" data-upload-list></div>',
      init(dialog) {
        dialog.querySelector('[data-cancel]').hidden = true;
        const input=dialog.querySelector('[data-upload-input]'), choose=dialog.querySelector('[data-upload-files]');
        const status=dialog.querySelector('[data-upload-status]'), list=dialog.querySelector('[data-upload-list]');
        const controller=new AbortController();
        let busy=false;
        const active=()=>dialog.open && !controller.signal.aborted;
        const request=(url, options={})=>{
          const signal=options.signal ? AbortSignal.any([options.signal,controller.signal]) : controller.signal;
          return requestProjectResource(url,{...options,signal});
        };
        async function refresh() {
          const files=await (await request(endpoint)).json();
          if (!active()) return;
          list.replaceChildren();
          for (const file of Array.isArray(files) ? files : []) {
            if (!validUploadRef(file)) continue;
            const row=el('div','ws-stash-entry'), actions=el('div','ws-stash-actions');
            const name=el('p',null,file.name+' ('+Number(file.size).toLocaleString()+' bytes)');
            const use=el('button','btn sm','Add to draft'), download=el('button','btn sm','Download'), remove=el('button','btn sm','Remove');
            use.type=download.type=remove.type='button';
            use.setAttribute('aria-label','Add '+file.name+' to draft');
            use.onclick=()=>{ dialog.close(); onUseUpload?.(file); };
            download.setAttribute('aria-label','Download '+file.name);
            remove.setAttribute('aria-label','Remove '+file.name);
            const url=endpoint+'/'+file.id;
            const format=uploadPreviewKind(file.name);
            if(format){
              const preview=el('button','btn sm','Preview'); preview.type='button';
              preview.setAttribute('aria-label','Preview '+file.name);
              preview.onclick=()=>showUploadPreview(file,url,format,request);
              actions.append(preview);
            }
            download.onclick=()=>run(async()=>{
              status.textContent='Downloading '+file.name+'…';
              const bytes=await (await request(url)).arrayBuffer();
              if (!active()) return;
              const objectUrl=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
              const link=document.createElement('a'); link.href=objectUrl; link.download=file.name;
              dialog.append(link); link.click(); link.remove();
              setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
              status.textContent='Downloaded '+file.name+'.';
            });
            remove.onclick=()=>run(async()=>{
              status.textContent='Removing '+file.name+'…';
              await request(url+'/remove',{method:'POST'}); await refresh();
              if (active()) status.textContent='Removed '+file.name+'.';
            });
            actions.append(...(onUseUpload ? [use] : []),download,remove);
            row.append(name,actions); list.append(row);
          }
          if (!list.childElementCount) list.textContent='No uploads yet.';
        }
        async function run(action) {
          if (busy || !active()) return;
          busy=true; choose.disabled=true;
          for (const button of list.querySelectorAll('button')) button.disabled=true;
          try { await action(); }
          catch (error) { if (active()) status.textContent=error.message || 'Could not manage uploads.'; }
          finally {
            busy=false;
            if (active()) { choose.disabled=false; for (const button of list.querySelectorAll('button')) button.disabled=false; }
          }
        }
        choose.onclick=()=>input.click();
        input.onchange=()=>{
          const files=Array.from(input.files || []); input.value='';
          if (!files.length) return;
          run(async()=>{
            try {
              for (const file of files) {
                if (!active()) return;
                status.textContent='Uploading '+file.name+'…';
                await uploadProjectFile(file,endpoint,request);
              }
            } catch (error) { if (active()) await refresh(); throw error; }
            await refresh();
            if (active()) status.textContent=files.length+' file'+(files.length===1?'':'s')+' uploaded.';
          });
        };
        dialog.addEventListener('close',()=>controller.abort(),{once:true});
        status.textContent='Loading uploads…';
        run(async()=>{ await refresh(); if (active()) status.textContent=''; });
      }, onSubmit:()=>true,
    });
  }

  const uploadIdPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  const projectUploadEndpoint=id=>`${BASE}/${encodeURIComponent(id)}/attachments`;
  const validUploadRef=file=>typeof file?.id==='string'&&uploadIdPattern.test(file.id)&&typeof file.name==='string'&&!!file.name.trim()&&
    !/[\x00-\x1f\x7f/\\]/.test(file.name)&&new TextEncoder().encode(file.name).length<=255;
  function ownerUploadReferences(text) {
    if(!text.includes('@upload:'))return [];
    return [...text.matchAll(/^Uploaded file: ([^\r\n]+)\n@upload:([a-f0-9-]{36})$/gm)].flatMap(match=>{
      const file={name:match[1],id:match[2]};
      return validUploadRef(file) ? [{...file,start:match.index,end:match.index+match[0].length}] : [];
    });
  }
  function openStoredProjectUpload(id,file) {
    const format=uploadPreviewKind(file.name);
    if(format)showUploadPreview(file,projectUploadEndpoint(id)+'/'+file.id,format,requestProjectResource);
    else openProjectUploads(id);
  }
  async function requestProjectResource(url, options={}) {
    const response=await fetch(url,{...options,credentials:'same-origin',cache:'no-store',headers:{...H.auth.headers(),...options.headers}});
    if(!response.ok){
      const body=await response.json().catch(()=>({}));
      throw Object.assign(Error(typeof body?.error==='string' ? body.error : 'Request failed ('+response.status+')'),{status:response.status});
    }
    return response;
  }
  const uploadLimit=10*1024*1024;
  async function uploadProjectFile(file, endpoint, request, {id,name=file.name}={}) {
    if(file.size>uploadLimit)throw Error(name+' exceeds 10 MiB.');
    const headers={'content-type':'application/octet-stream','x-attachment-name':encodeURIComponent(name)};
    if(id)headers['x-attachment-id']=id;
    const response=await request(endpoint,{method:'POST',headers,body:file});
    const saved=await response.json();
    if(!validUploadRef(saved))throw Error('Helios returned an invalid upload reference.');
    return saved;
  }

  function draftSourceStyling(input) {
    if (!globalThis.CSS?.highlights || typeof Highlight!=='function') return {update() {}, dispose() {}};
    const editor = input.parentElement, mirror = editor.querySelector('.ws-draft-source');
    const source = mirror.appendChild(document.createTextNode('')), registered = [], marks = [];
    const listeners = new AbortController(), options = {signal:listeners.signal};
    let raw, composing = false, frame;
    const metrics = ['fontFamily','fontSize','fontWeight','fontStyle','fontStretch','fontVariant','fontKerning',
      'fontFeatureSettings','fontVariantLigatures','lineHeight','letterSpacing','wordSpacing','padding','tabSize',
      'direction','textAlign','textIndent','textTransform','overflowWrap','wordBreak','whiteSpace'];
    function scroll() { mirror.scrollTop = input.scrollTop; mirror.scrollLeft = input.scrollLeft; }
    function sync() {
      const style = getComputedStyle(input);
      for (const name of metrics) mirror.style[name] = style[name];
      mirror.style.width = input.clientWidth+'px';
      scroll();
    }
    const resize = new ResizeObserver(sync);
    resize.observe(input);
    function clear() {
      for (const [highlight,range] of registered) highlight.delete(range);
      registered.length = marks.length = 0;
    }
    function add(kind,start,end) {
      if (start===end) return;
      const name='helios-draft-'+kind;
      let highlight = CSS.highlights.get(name);
      if (!highlight) {
        highlight = new Highlight();
        if (kind==='marker') highlight.priority = 1;
        else if (kind==='heading') highlight.priority = -1;
        CSS.highlights.set(name,highlight);
      }
      const range = new Range();
      range.setStart(source,start); range.setEnd(source,end);
      registered.push([highlight,range]);
      return [highlight,range];
    }
    function paint() {
      frame = undefined;
      if (!editor.isConnected) return;
      const focused = document.activeElement===input, length = input.value.length;
      const enabled = !!length && length <= 16_000 && H.prefs.flag('projectMarkdown') && !composing &&
        (!focused || input.selectionStart===input.selectionEnd);
      if (!enabled) {
        editor.removeAttribute('data-styled');
        if (raw!==undefined) { clear(); raw = undefined; source.data = ''; }
        return;
      }
      if (input.value!==raw) {
        raw = input.value;
        clear();
        source.data = raw+'\n';
        for (const {kind,start,end,markers} of H.markdown.draftRanges(raw)) {
          const token = add(kind,start,end);
          if (token) token[0].add(token[1]);
          if (markers) marks.push({start:markers[0],end:markers[1],
            parts:[add('marker',markers[0],start),add('marker',end,markers[1])].filter(Boolean)});
        }
      }
      editor.toggleAttribute('data-styled',registered.length>0);
      if (!registered.length) return;
      const caret = focused ? input.selectionStart : -1;
      for (const {start,end,parts} of marks) {
        for (const [highlight,range] of parts) {
          if (caret>=start && caret<=end) highlight.delete(range);
          else if (!highlight.has(range)) highlight.add(range);
        }
      }
      sync();
    }
    const update = () => { if (frame===undefined) frame = requestAnimationFrame(paint); };
    for (const name of ['selectionchange','select','focus','blur','keyup','pointerup']) input.addEventListener(name,update,options);
    input.addEventListener('compositionstart',() => {
      composing = true; editor.removeAttribute('data-styled'); update();
    },options);
    input.addEventListener('compositionend',() => { composing = false; update(); },options);
    input.addEventListener('scroll',scroll,options);
    const offPreferences = H.on('prefs',event=>{ if (event.key==='projectMarkdown') update(); });
    return {update, dispose() {
      resize.disconnect(); listeners.abort(); offPreferences();
      cancelAnimationFrame(frame); clear();
    }};
  }

  /* A draft box in a dock. A failed send puts the draft back. Returns appendDraft. */
  function composer(dock, placeholder, post, history, {images = false, files, save, takesLocal, openQuote, postSteer, canSteer, pane, onOpenProjectFiles, getPreviewUrl, references}) {
    const n = ++count;
    dock.innerHTML = `<div class="composer chat-compose"><div class="comp-input"><div class="ws-draft-editor"><div class="ws-draft-source" aria-hidden="true"></div><label class="sr-only" for="ws-pin-${n}">Message</label><textarea id="ws-pin-${n}" rows="1"></textarea></div>` +
      `<div class="ws-compose-tools"></div><div class="ws-compose-actions"><button class="round-btn send" type="button" aria-label="Send" data-tip="Send">${H.icon('arrow-up')}</button></div></div></div>`;
    const formats = [['Bold','**',H.icon('bold')], ['Italic','_','<i aria-hidden="true">I</i>'], ['Inline code','`',H.icon('code')]];
    const formatButton = ([label, , icon]) => `<ui-toolbar-button><button class="btn btn-icon" type="button" aria-label="${label}" data-tip="${label}">${icon}</button></ui-toolbar-button>`;
    const markdownTools = el('div','ws-markdown-tools');
    markdownTools.innerHTML = `<ui-toolbar aria-label="Message formatting">${formats.map(formatButton).join('')}</ui-toolbar>` +
      '<ui-collapsible><ui-collapsible-trigger><button class="btn sm" type="button" disabled>Preview Markdown</button></ui-collapsible-trigger>' +
      '<ui-collapsible-panel hidden><section class="ws-markdown-preview md" aria-label="Markdown preview"></section></ui-collapsible-panel></ui-collapsible>';
    dock.querySelector('.comp-input').before(markdownTools);
    const ta = dock.querySelector('.comp-input textarea'), grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
    const sourceStyling = draftSourceStyling(ta);
    let recalled = -1, recallCaret = 0, excerpts = [], attachedImages = [], imageKey;
    let sendingImage = false, readingImage = false, steeringPending = false, localOnly = false, disposed = false;
    let reopeningAttachment = null;
    let previousText = '', inputRange, lastCaret = 0, inlinePasteUntil = 0;
    const positions = new WeakMap();
    const preview = markdownTools.querySelector('ui-collapsible'), previewBody = markdownTools.querySelector('.ws-markdown-preview');
    customElements.whenDefined('ui-collapsible-trigger').then(()=>{ preview.querySelector('button').disabled=false; });
    let previewOpen = false, previewText;
    function updatePreview() {
      if (!previewOpen || ta.value === previewText) return;
      previewText = ta.value;
      previewBody.replaceChildren(...(previewText.trim() ? H.markdown.render(previewText) : [el('p','faint','Your formatted message will appear here.')]));
    }
    preview.addEventListener('openchange',event=>{ previewOpen=event.detail.value; updatePreview(); });
    const updateDraft = () => { previousText=ta.value; lastCaret=ta.selectionStart; syncPositions(); grow(); renderReferences(); updatePreview(); sourceStyling.update(); refreshFollowup(); save(); };
    const excerptCaret = () => document.activeElement===ta ? ta.selectionStart : Math.min(lastCaret,ta.value.length);
    ta.addEventListener('blur',()=>{ lastCaret=ta.selectionStart; inlinePasteUntil=0; });
    const filePicker = files && projectFilePicker(dock,ta,files,range=>{recalled=-1; rebaseExcerpts(range); updateDraft();},references);
    const refShelf = el('div','ws-chat-references');
    refShelf.hidden = true;
    dock.querySelector('.comp-input').before(refShelf);
    let shownReferences = '';
    function renderReferences() {
      const ids = references?.enabled() ? [...ownerChatReferences(ta.value)] : [];
      const rows = ids.filter(id=>id!==references.currentId).flatMap(id=>{
        const source=projectChat(id);
        return source ? [[id,displayTitle(source) || 'Project chat']] : [];
      });
      const pulls = [...new Set(ta.value.match(/https:\/\/github\.com\/[^/\s<>]+\/[^/\s<>]+\/pull\/\d+\b/g) || [])];
      const key = JSON.stringify([rows,pulls]);
      if (key===shownReferences) return;
      shownReferences=key;
      refShelf.replaceChildren();
      for (const [id,title] of rows) {
        const chip = el('span','ws-chat-reference');
        const open = el('button','ws-chat-reference-open',title), remove = el('button','ws-chat-reference-remove','×');
        open.type = remove.type = 'button';
        open.setAttribute('aria-label','Open ' + title);
        open.onclick = () => H.workspace.open({kind:'project',id},'tab');
        remove.setAttribute('aria-label','Remove reference to ' + title);
        remove.onclick = () => {
          const matches = []; ownerChatReferences(ta.value,matches);
          for (const match of matches.filter(m=>m.id===id).reverse()) {
            ta.setRangeText('',match.start,match.end,'start');
            rebaseExcerpts({start:match.start,end:match.end});
            previousText=ta.value;
          }
          updateDraft(); ta.focus();
        };
        chip.append(open,remove); refShelf.append(chip);
      }
      for (const url of pulls) {
        const match = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)$/.exec(url);
        if (!match) continue;
        const chip = el('a','ws-chat-reference ws-pull-reference',match[1]+'/'+match[2]+' #'+match[3]);
        chip.href=url; chip.target='_blank'; chip.rel='noopener noreferrer';
        chip.setAttribute('aria-label','Open pull request '+match[3]+' on GitHub');
        refShelf.append(chip);
      }
      refShelf.hidden = !refShelf.childElementCount;
    }
    const tray = el('div', 'ws-excerpts'), attachment = el('div', 'ws-screenshot');
    const uploadController = new AbortController();
    const uploadRows=el('div','ws-excerpts');
    const pendingUploads=new Map(), uploadPrefix=`${references?.currentId}:`;
    let restoringUploads=!!references?.currentId, uploading=false, uploadTimer, retryDelay=10_000, renderedUploads;
    tray.hidden = attachment.hidden = uploadRows.hidden = true;
    dock.querySelector('.comp-input').before(tray,attachment,uploadRows);
    const canUploadBinary = () => !!references?.currentId && references.enabled();
    const hasUploadSpace = () => excerpts.filter(item=>item.kind==='upload').length+pendingUploads.size<4;
    const offline = () => navigator.onLine===false || H.conn?.readOnly;
    const rememberUpload = (entry, value) => draftRecord('uploads',uploadPrefix+entry.id,true,value);
    function paintUploads() {
      const revision=JSON.stringify([...pendingUploads.values()].map(({id,state,error,memoryOnly})=>[id,state,error,memoryOnly]));
      if(revision===renderedUploads)return;
      renderedUploads=revision;
      uploadRows.replaceChildren();
      uploadRows.hidden=!pendingUploads.size;
      for (const entry of pendingUploads.values()) {
        const active=['uploading','saving','removing'].includes(entry.state);
        const row=el('div','ws-excerpt'), status=el('span','ws-upload-progress');
        status.setAttribute('role','status');
        status.textContent=entry.state==='uploading' ? 'Uploading '+entry.name+'…' : entry.error ? entry.name+' · '+entry.error
          : entry.state==='saving' ? 'Saving '+entry.name+'…' : entry.name+(entry.memoryOnly ? ' · Waiting in this window' : ' · Waiting to upload');
        row.append(status);
        for(const [label,action] of [['Retry',()=>{entry.state='ready'; entry.error=''; void runUploads();}],['Remove',async()=>{
          const state=entry.state;
          entry.state='removing'; paintUploads();
          try {
            if(!entry.memoryOnly)await rememberUpload(entry);
            pendingUploads.delete(entry.id);
            if(!disposed)ta.focus();
          } catch(error) { entry.state=state; throw error; }
          finally { if(!disposed)paintUploads(); }
        }]]) {
          const control=el('ui-button'), button=el('button','btn sm',label);
          button.type='button'; button.setAttribute('aria-label',label+' upload '+entry.name);
          button.onclick=()=>{
            if(active || disposed)return;
            Promise.resolve(action()).catch(error=>H.toast(error.message));
          };
          button.disabled=active;
          control.append(button); row.append(control);
        }
        uploadRows.append(row);
      }
    }
    async function runUploads() {
      if (uploading||disposed||restoringUploads||!canUploadBinary()||offline()) { paintUploads(); return; }
      uploading=true;
      try {
        for(const entry of pendingUploads.values()) {
          if(disposed||offline()||!canUploadBinary())break;
          if(entry.state!=='ready')continue;
          entry.state='uploading'; paintUploads();
          try {
            const saved=await uploadProjectFile(entry.blob,projectUploadEndpoint(references.currentId),(url,options)=>
              requestProjectResource(url,{...options,signal:AbortSignal.any([uploadController.signal,AbortSignal.timeout(60_000)])}),entry);
            if(disposed)return;
            pendingUploads.delete(entry.id);
            addProjectUpload(saved,false);
            save(true);
            await rememberUpload(entry).catch(()=>{});
            retryDelay=10_000;
          } catch(error) {
            if(disposed)return;
            const transient=error instanceof TypeError || error.name==='TimeoutError' || [408,409,425,429].includes(error.status) || error.status>=500;
            entry.state=transient ? 'waiting' : 'failed';
            entry.error=transient ? '' : error.message;
            if(transient && !uploadTimer) {
              uploadTimer=setTimeout(()=>{uploadTimer=undefined; retryUploads();},retryDelay);
              retryDelay=Math.min(60_000,retryDelay*2);
            }
          } finally { if(!disposed)paintUploads(); }
        }
      } finally { uploading=false; }
    }
    const loadUploads=references?.currentId ? Promise.resolve().then(()=>draftRecord('uploads',IDBKeyRange.bound(uploadPrefix,uploadPrefix+'\uffff'),false))
      .then(items=>{
        if(disposed)return;
        for(const item of items) {
          if(!validUploadRef(item)||!(item.blob instanceof Blob)||item.blob.size>uploadLimit)continue;
          if(excerpts.some(excerpt=>excerpt.uploadId===item.id))rememberUpload(item).catch(()=>{});
          else pendingUploads.set(item.id,{...item,state:'ready'});
        }
      }).catch(()=>{}).finally(()=>{ restoringUploads=false; if(!disposed)void runUploads(); }) : Promise.resolve();
    function retryUploads() {
      for(const entry of pendingUploads.values())if(entry.state==='waiting')entry.state='ready';
      void runUploads();
    }
    const offUploadSource=references?.currentId && H.on('source',({type})=>{ if(type==='reconnect')retryUploads(); });
    const offUploadConn=references?.currentId && H.on('conn',({settled,state})=>{ if(settled!=='unreachable'&&state!=='syncing')retryUploads(); });
    if(references?.currentId)addEventListener('online',retryUploads);
    const showProjectUploads = () => openProjectUploads(references.currentId,canUploadBinary() ? addProjectUpload : undefined);
    async function queueBinaryFile(file) {
      await loadUploads;
      if(disposed)return false;
      if(!canUploadBinary())throw Error('Choose a managed project model to attach this upload.');
      if(!hasUploadSpace())throw Error('Include up to four uploads per message.');
      if(file.size>uploadLimit)throw Error(file.name+' exceeds 10 MiB.');
      const record={id:crypto.randomUUID(),name:file.name,blob:file};
      if(!validUploadRef(record))throw Error('Invalid attachment name.');
      const entry={...record,state:'saving'};
      pendingUploads.set(entry.id,entry); paintUploads();
      try { await rememberUpload(entry,record); }
      catch { entry.memoryOnly=true; if(!disposed)H.toast('This browser could not save the file for offline recovery.'); }
      if(disposed)return false;
      entry.state='ready'; paintUploads();
      return true;
    }
    const links = H.workspace.attachTools && pane ? H.workspace.attachTools({
      pane, dock, textarea: ta, onOpenProjectFiles, onOpenProjectUploads: references?.currentId ? showProjectUploads : undefined,
      canUploadBinary, onBinaryFile: async file=>{ if(await queueBinaryFile(file)) await runUploads(); },
      getPreviewUrl, onChange:()=>{refreshFollowup(); save();},
      canProjectChat: id => !!references?.enabled() && id!==references.currentId && !!projectChat(id),
      onProjectChat: id => {
        if (!references?.enabled() || id===references.currentId || !projectChat(id)) return false;
        const start=ta.selectionStart, end=ta.selectionEnd;
        const before=start>0 && !/\s/.test(ta.value[start-1]) ? ' ' : '';
        const after=end<ta.value.length && !/\s/.test(ta.value[end]) ? ' ' : '';
        ta.setRangeText(before+'@chat:'+id+after,start,end,'end');
        rebaseExcerpts({start,end}); updateDraft(); ta.focus();
        return true;
      },
      onImages: images ? attachFiles : undefined,
      onTextFile: ({name,text}) => attachExcerpt({kind:'file',name,text}),
    }) : null;
    ta.placeholder = placeholder;
    const excerptLabel = item => ({file:'File excerpt',diff:'Diff excerpt',reply:'Assistant quote',paste:'Pasted text',upload:'Uploaded file'})[item.kind] || 'Terminal excerpt';
    const excerptText = item => {
      if (item.kind === 'upload') return 'Uploaded file: '+item.name+'\n@upload:'+item.uploadId;
      const block = item.text.split('\n').map(line => '> '+line).join('\n');
      if (item.kind === 'paste') return 'Pasted text\n'+block;
      const heading = item.kind === 'reply' ? 'Assistant quote' : excerptLabel(item)+' from '+item.name;
      const note = item.comment?.trim();
      return heading+'\n'+block+(note ? '\n\nComment: '+note : '');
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
    const draftText = (text=ta.value,items=excerpts) => {
      const body = formatDraft(text, items);
      const linked = links?.format() || '';
      return [linked, body].filter(Boolean).join('\n\n');
    };
    function recalledPrompt(raw) {
      const uploads=references?.currentId ? ownerUploadReferences(raw) : [];
      if(!uploads.length||uploads.length>4)return {text:raw,items:[]};
      const items=[];
      let text='', offset=0;
      for(const {id,name,start,end} of uploads) {
        const before=raw.slice(offset,start);
        text+=before.endsWith('\n\n') ? before.slice(0,-2) : before;
        items.push({kind:'upload',name,text:'',uploadId:id,at:text.length});
        offset=end+(raw.startsWith('\n\n',end) ? 2 : 0);
      }
      text+=raw.slice(offset);
      return formatDraft(text,items)===raw ? {text,items} : {text:raw,items:[]};
    }
    const editedPosition = (at,start,end,delta) => at>start ? (at>=end ? at+delta : start) : at;
    function editMarkdown(start,end,replacement,position) {
      const delta=replacement.length-(end-start);
      const relocate=position || (at=>editedPosition(at,start,end,delta));
      const next=ta.value.slice(0,start)+replacement+ta.value.slice(end);
      const moved=excerpts.map(item=>item.at===undefined ? item : {...item,at:relocate(item.at)});
      if(draftText(next,moved).length>draftLimit) { H.toast('This draft is too long to format.'); return false; }
      ta.focus();
      ta.setSelectionRange(start,end);
      inputRange={start,end,position};
      if (!document.execCommand('insertText',false,replacement)) {
        ta.setRangeText(replacement,start,end,'end');
        ta.dispatchEvent(new Event('input',{bubbles:true}));
      }
      return true;
    }
    function applyFormat(marker) {
      const {selectionStart,selectionEnd} = ta;
      let start = selectionStart, end = selectionEnd;
      const text = ta.value, selected = text.slice(start,end);
      const enclosed = start>=marker.length && text.slice(start-marker.length,start)===marker && text.slice(end,end+marker.length)===marker;
      const offset = enclosed ? 0 : marker.length;
      const replacement = enclosed ? selected : marker+selected+marker;
      if (enclosed) { start-=marker.length; end+=marker.length; }
      const delta = replacement.length-(end-start);
      const position = at => at>start && at<end
        ? start+offset+Math.min(selected.length,Math.max(0,at-selectionStart))
        : editedPosition(at,start,end,delta);
      if(!editMarkdown(start,end,replacement,position))return;
      ta.setSelectionRange(start+offset,start+offset+selected.length);
      lastCaret=ta.selectionStart;
    }
    const markdownList = /^(\s*)([-*+]|(\d{1,9})([.)]))[\t ]+(?:\[([ xX])\][\t ]+)?(.*)$/;
    const fenceToken = /^ {0,3}(`{3,}|~{3,})(.*)$/;
    const closesFence = (token,fence) => token&&token[1][0]===fence[0]&&token[1].length>=fence.length&&!token[2].trim();
    function markdownFence(lines) {
      let fence='';
      for(const row of lines) {
        const token=fenceToken.exec(row);
        if(!token)continue;
        if(!fence) {
          if(token[1][0]==='~'||!token[2].includes('`'))fence=token[1];
        } else if(closesFence(token,fence))fence='';
      }
      return fence;
    }
    function continueMarkdown() {
      const {value,selectionStart:start,selectionEnd:end}=ta;
      if(start!==end || (end<value.length && value[end]!=='\n'))return false;
      const lines=value.slice(0,start).split('\n'), line=lines.at(-1);
      const fence=markdownFence(lines);
      const indentation=/^[\t ]*/.exec(line)[0];
      if(fence) { editMarkdown(start,end,'\n'+indentation); return true; }
      const list=markdownList.exec(line);
      const quote=/^(\s*(?:>[\t ]*)+)(.*)$/.exec(line);
      if(!list&&!quote)return false;
      const content=list ? list[6] : quote[2];
      if(!content.trim())editMarkdown(start-line.length,end,'');
      else {
        const marker=list ? list[1]+(list[3] ? String(Number(list[3])+1)+list[4] : list[2])+' '+(list[5] ? '[ ] ' : '')
          : quote[1].trimEnd()+' ';
        editMarkdown(start,end,'\n'+marker);
      }
      return true;
    }
    function indentMarkdown(outdent) {
      const {value,selectionStart,selectionEnd,selectionDirection}=ta;
      const start=selectionStart ? value.lastIndexOf('\n',selectionStart-1)+1 : 0;
      const last=value.indexOf('\n',Math.max(selectionStart,selectionEnd-1));
      const end=last===-1 ? value.length : last;
      const lines=value.slice(start,end).split('\n');
      const preceding=start ? value.slice(0,start-1).split('\n') : [];
      const fence=markdownFence(preceding), list=markdownList.exec(lines[0]);
      const parent=preceding.length ? markdownList.exec(preceding.at(-1)) : null;
      if(fence ? lines.some(line=>closesFence(fenceToken.exec(line),fence)) : !list||lines.some(line=>!markdownList.test(line)))return false;
      if(!outdent&&!fence&&!parent)return false;
      const width=fence ? 2 : Math.max(2,(parent?.[2].length || list[2].length)+1);
      let offset=start;
      const edits=lines.map(line=>{
        const removed=outdent ? /^\t|^ */.exec(line)[0].slice(0,width).length : 0;
        const added=outdent ? 0 : width;
        const edit={offset,removed,added,text:' '.repeat(added)+line.slice(removed)};
        offset+=line.length+1;
        return edit;
      });
      if(outdent&&edits.every(edit=>!edit.removed))return false;
      const position=at=>{
        let shift=0;
        for(const {offset,removed,added} of edits) {
          if(at<offset)break;
          shift+=added-Math.min(removed,at-offset);
        }
        return at+shift;
      };
      if(editMarkdown(start,end,edits.map(edit=>edit.text).join('\n'),position)) {
        ta.setSelectionRange(position(selectionStart),position(selectionEnd),selectionDirection);
        lastCaret=ta.selectionStart;
      }
      return true;
    }
    const formatButtons = markdownTools.querySelectorAll('ui-toolbar-button button');
    formats.forEach(([,marker],i)=>formatButtons[i].addEventListener('click',()=>applyFormat(marker)));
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
      for (const item of excerpts) if (item.at!==undefined) item.at=range?.position ? range.position(item.at) : editedPosition(item.at,start,end,delta);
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
      const code = excerpt.kind === 'file' || excerpt.kind === 'diff';
      const paste = excerpt.kind === 'paste';
      const upload = excerpt.kind === 'upload';
      const title = el('button', 'btn sm', paste ? label : label+' · '+excerpt.name);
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
        if (draftText().length>draftLimit) { excerpt.at=before; H.toast('This draft is too long to move the excerpt.'); return; }
        recalled = -1;
        syncPositions(); save(); ta.focus();
      };
      preview.hidden = true;
      const togglePreview = () => { preview.hidden = !preview.hidden; title.setAttribute('aria-expanded', String(!preview.hidden)); };
      if (upload) {
        const format=uploadPreviewKind(excerpt.name);
        title.setAttribute('aria-label',(format ? 'Preview ' : 'Open Project uploads for ')+excerpt.name);
        title.onclick=()=>{
          if(format)openStoredProjectUpload(references.currentId,{...excerpt,id:excerpt.uploadId});
          else showProjectUploads();
        };
      } else if (quote) {
        title.title = 'Jump to quoted reply';
        title.onclick = () => { if (!openQuote?.(excerpt.source)) togglePreview(); };
      } else {
        title.setAttribute('aria-expanded', 'false');
        title.onclick = togglePreview;
      }
      remove.setAttribute('aria-label', upload ? 'Remove upload '+excerpt.name : 'Remove '+label.toLowerCase()+(quote || paste ? '' : ' from '+excerpt.name));
      remove.onclick = () => {
        excerpts = excerpts.filter(item => item !== excerpt);
        recalled = -1;
        row.remove(); tray.hidden = !excerpts.length; refreshFollowup(); save(); ta.focus();
      };
      row.append(title,position,place);
      if (quote || code) {
        const edit = el('button','btn sm',excerpt.comment ? 'Edit comment' : 'Add comment');
        const editor = code ? el('ui-textarea','ws-quote-comment') : el('input','input ws-quote-comment');
        const comment = code ? el('textarea','input') : editor;
        if (code) { comment.rows = 2; editor.append(comment); }
        else comment.type = 'text';
        const subject = `${quote ? 'quote' : excerpt.kind} comment`;
        edit.type = 'button';
        comment.maxLength = 4000;
        comment.value = excerpt.comment || '';
        editor.hidden = !comment.value;
        comment.setAttribute('aria-label',quote ? 'Quote comment' : 'Comment on '+excerpt.name);
        const syncComment = () => {
          edit.textContent = excerpt.comment ? 'Edit comment' : 'Add comment';
          edit.setAttribute('aria-label',(excerpt.comment ? 'Edit ' : 'Add ')+subject+(code ? ' on '+excerpt.name : ''));
          edit.setAttribute('aria-expanded',String(!editor.hidden));
        };
        syncComment();
        edit.onclick = () => { editor.hidden = !editor.hidden; syncComment(); if (!editor.hidden) comment.focus(); };
        comment.oninput = () => { excerpt.comment = comment.value.slice(0,4000); syncComment(); refreshFollowup(); save(); };
        row.append(edit,remove,editor,preview);
      } else if(upload)row.append(remove);
      else row.append(remove,preview);
      excerpts.push(excerpt);
      refreshFollowup();
      tray.append(row);
      tray.hidden = false;
      recalled = -1;
    }
    function attachExcerpt(excerpt) {
      if (ta.value) excerpt.at=excerptCaret();
      if (draftText(ta.value,[...excerpts,excerpt]).length > draftLimit) return false;
      addExcerpt(excerpt);
      syncPositions();
      save();
      return true;
    }
    function addProjectUpload(file, focus=true) {
      if(disposed)return;
      if(!canUploadBinary()) { H.toast('Choose a managed project model to attach this upload.'); return; }
      if(excerpts.some(item=>item.kind==='upload'&&item.uploadId===file.id) || ta.value.split('\n').includes('@upload:'+file.id))return;
      if(!hasUploadSpace()) { H.toast('Include up to four uploads per message.'); return; }
      if(!attachExcerpt({kind:'upload',name:file.name,text:'',uploadId:file.id})) H.toast('The file is stored in Project uploads. Shorten the draft to attach it.');
      if(focus)ta.focus();
    }
    function showAttachments(values) {
      if (imageKey) draftImage(imageKey,true).catch(() => {});
      let written;
      if (values.length) {
        imageKey = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
        const key = imageKey;
        written = draftImage(key,true,values).then(()=>imageKey===key,() => {
          if (key === imageKey) H.toast('These images could not be saved for recovery');
          return false;
        });
      } else imageKey = undefined;
      renderAttachments(values);
      save(true);
      return written || Promise.resolve(true);
    }
    function renderAttachments(values) {
      attachedImages = values;
      refreshFollowup();
      attachment.replaceChildren();
      attachment.hidden = !values.length;
      values.forEach((value,index) => {
        const row = el('div','ws-image'), image = el('img'), remove = el('button','btn sm','Remove');
        image.alt = value.label;
        image.src = 'data:image/jpeg;base64,' + value.data;
        remove.type = 'button';
        remove.setAttribute('aria-label','Remove ' + value.label.toLowerCase() + (values.length > 1 ? ' ' + (index+1) : ''));
        remove.onclick = () => { showAttachments(attachedImages.filter((_,i)=>i!==index)); ta.focus(); };
        row.append(image,el('span',null,value.label),remove);
        attachment.append(row);
      });
      if (values.length) recalled = -1;
    }
    function canAttach(count = 1) {
      if (readingImage || sendingImage) H.toast('Wait for the current image');
      else if (attachedImages.length + count > 4) H.toast('Attach up to four images');
      else return true;
      return false;
    }
    async function attachFiles(files) {
      files = Array.from(files);
      if (!files.length || !canAttach(files.length)) return;
      readingImage = true;
      try {
        const values = [];
        for (const file of files) values.push(draftAttachment(await draftJpeg(file),'attachment'));
        if (!disposed) { showAttachments([...attachedImages,...values]); ta.focus(); }
      } catch (error) { if (!disposed) H.toast(error.message); }
      finally { readingImage = false; }
    }
    function send(steering = false) {
      if (sendingImage || steeringPending) return;
      if (readingImage) { H.toast('Wait for the image to finish loading'); return; }
      if (links?.reading()) { H.toast('Wait for the file to finish loading'); return; }
      if (restoringUploads || pendingUploads.size) { H.toast('Wait for uploads to finish or remove them from the draft.'); return; }
      const imagePrompt = attachedImages.length > 1 ? 'Inspect the attached images.' : attachedImages[0]?.prompt;
      const text = draftText().trim() || imagePrompt || '';
      if (!text) { ta.focus(); return; }
      if (text.length > draftLimit) { H.toast('This draft is too long to send.'); return; }
      const privateDraft=localOnly || excerpts.some(item => item.localOnly) || !!links?.hasLocal();
      const hasUploads=excerpts.some(item=>item.kind==='upload');
      if(hasUploads&&steering) { H.toast('Send project uploads as a new message.'); return; }
      if(hasUploads&&/^\/(?:side|btw|clear|context|compact)(?:\s|$)/i.test(ta.value.trimStart())) { H.toast('Remove uploaded files before using this command.'); return; }
      const rawRefs = references?.enabled() ? ownerChatReferences(ta.value) : new Set();
      const submittedRefs = rawRefs.size ? new Set(Array.from(text.matchAll(chatRefToken),match=>match[1])) : undefined;
      const chatReferences = [...rawRefs].filter(id=>id!==references?.currentId && submittedRefs?.has(id));
      if (steering && chatReferences.length) { H.toast('Use Send to include project chat references.'); return; }
      if (chatReferences.length>8) { H.toast('Include up to eight project chat references.'); return; }
      if (steering && attachedImages.length) { H.toast('Send the image as a separate message.'); return; }
      if (steering) {
        const revision=JSON.stringify([ta.value,excerpts,localOnly,links?.format()]);
        steeringPending=true;
        sendButton.disabled=true;
        postSteer(text,privateDraft).then(()=>{
          if (!disposed && !attachedImages.length && JSON.stringify([ta.value,excerpts,localOnly,links?.format()])===revision) { links?.clear(); clear(); }
        },e=>{ if (!disposed) H.toast(e.message); }).finally(()=>{
          steeringPending=false;
          sendButton.disabled=false;
        });
        return;
      }
      if (privateDraft && !takesLocal()) { H.toast('This draft contains local-only data. Choose a local model to send it.'); return; }
      const pendingText = ta.value, pendingExcerpts = excerpts, pendingImages = attachedImages, pendingLocal = localOnly;
      sendingImage = !!pendingImages.length;
      const pendingLinks = links?.take();
      clear();
      showAttachments([]);
      post(text,pendingImages.map(item=>item.data),privateDraft,chatReferences).catch(e => {
        if (disposed) return;
        H.toast(e.message);
        links?.restore(pendingLinks);
        if (pendingImages.length) showAttachments(pendingImages);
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
      }).finally(() => { if (pendingImages.length) sendingImage = false; });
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
    const prefersSteer = () => H.chatKeys.projectFollowup()==='steer';
    const alternateDraft = () => send(!prefersSteer());
    const defaultSteers = () => !!(canSteer?.()&&prefersSteer()&&!attachedImages.length&&!excerpts.some(item=>item.kind==='upload'||item.localOnly)
      &&!localOnly&&!links?.hasLocal()&&!/^\s*\//.test(ta.value)&&!ownerChatReferences(ta.value).size);
    const sendDefault = () => send(defaultSteers());
    let tabLeavesComposer=false;
    ta.addEventListener('blur',()=>{tabLeavesComposer=false;});
    function refreshFollowup() {
      const label=defaultSteers() ? 'Steer follow-up' : 'Send';
      sendButton.setAttribute('aria-label',label);
      sendButton.dataset.tip=label;
    }
    ta.addEventListener('keydown', e => {
      if (!e.isComposing && !e.defaultPrevented && !e.altKey && e.shiftKey && (e.metaKey || e.ctrlKey)) {
        const marker = {b:'**',i:'_'}[e.key.toLowerCase()];
        if (marker) { e.preventDefault(); applyFormat(marker); return; }
      }
      if (!e.isComposing && !e.defaultPrevented && !e.altKey && e.shiftKey && (e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='v') {
        inlinePasteUntil=performance.now()+1000;
      }
      const alternate = canSteer?.() ? alternateDraft : undefined;
      if (e.isComposing || e.defaultPrevented || filePicker?.key(e) || H.chatKeys.handle(e,sendDefault,alternate)) return;
      if(e.key==='Tab'&&!e.metaKey&&!e.ctrlKey&&!e.altKey) {
        if(!tabLeavesComposer&&indentMarkdown(e.shiftKey))e.preventDefault();
        tabLeavesComposer=false;
        return;
      }
      tabLeavesComposer=e.key==='Escape';
      if(e.key==='Enter'&&e.shiftKey&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&continueMarkdown()) { e.preventDefault(); return; }
      if (!history || e.altKey || e.shiftKey || e.metaKey || e.ctrlKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const up = e.key === 'ArrowUp';
      if (recalled === -1 && (!up || ta.value || excerpts.length || attachedImages.length || restoringUploads || pendingUploads.size || links?.format())) return;
      const caret = ta.selectionStart;
      if (caret !== ta.selectionEnd || caret !== recallCaret && caret !== (up ? 0 : ta.value.length)) return;
      const prompts = history();
      const next = recalled === -1 ? prompts.length - 1 : recalled + (up ? -1 : 1);
      if (!prompts.length) return;
      e.preventDefault();
      if (next < 0) return;
      const entry=prompts[next];
      const {text,items}=recalledPrompt(entry?.text || '');
      excerpts=[]; tray.replaceChildren(); tray.hidden=true;
      ta.value=text;
      localOnly=!!entry?.localOnly;
      for(const item of items)addExcerpt(item);
      recalled = next < prompts.length ? next : -1;
      recallCaret = up ? 0 : ta.value.length;
      ta.setSelectionRange(recallCaret, recallCaret);
      updateDraft();
    });
    const sendButton = dock.querySelector('.send');
    sendButton.addEventListener('click', sendDefault);
    ta.addEventListener('paste',event => {
      const clipboard = event.clipboardData;
      if (!clipboard) return;
      const inline = performance.now()<inlinePasteUntil;
      inlinePasteUntil=0;
      const text = clipboard.getData('text/plain');
      const reference = references?.enabled() && text && projectChatLink(text,references.currentId);
      if (reference && !inline) {
        event.preventDefault();
        const start=ta.selectionStart, end=ta.selectionEnd;
        const before=start>0 && !/\s/.test(ta.value[start-1]) ? ' ' : '';
        const after=end<ta.value.length && !/\s/.test(ta.value[end]) ? ' ' : '';
        ta.setRangeText(before+reference+after,start,end,'end');
        rebaseExcerpts({start,end});
        inputRange=undefined;
        updateDraft();
        return;
      }
      if (text) {
        const {selectionStart:start,selectionEnd:end,value} = ta;
        const before=value.slice(0,start), after=value.slice(end);
        const afterEdit = delta => excerpts.map(item=>item.at===undefined ? item : {...item,at:editedPosition(item.at,start,end,delta)});
        const fitsInline = text.length<=draftLimit && draftText(before+text+after,afterEdit(text.length+start-end)).length<=draftLimit;
        const large = text.length>=largePasteBytes || new TextEncoder().encode(text).byteLength>=largePasteBytes;
        if (!inline && (large || !fitsInline)) {
          event.preventDefault();
          const excerpt = {kind:'paste',name:'Pasted text',text,at:start};
          if (text.length>draftLimit || draftText(before+after,[...afterEdit(start-end),excerpt]).length>draftLimit) {
            H.toast('This paste exceeds the draft limit. Paste a smaller selection.');
            return;
          }
          ta.setRangeText('',start,end,'start');
          rebaseExcerpts({start,end});
          inputRange=undefined;
          addExcerpt(excerpt);
          updateDraft();
        } else if (!fitsInline) {
          event.preventDefault();
          H.toast('This paste exceeds the draft limit. Paste a smaller selection.');
          return;
        }
      }
      if (images && clipboard.files.length) {
        if (!text) event.preventDefault();
        if(links) void links.attachFiles(Array.from(clipboard.files));
        else void attachFiles(clipboard.files);
      }
    });
    if (images) {
      const picker = el('input'), button = el('button','round-btn');
      picker.type = 'file'; picker.multiple = true; picker.accept = imageTypes.join(','); picker.hidden = true;
      button.type = 'button'; button.innerHTML = H.icon('upload');
      button.setAttribute('aria-label','Attach image'); button.dataset.tip = 'Attach image';
      sendButton.before(picker,button);
      button.onclick = () => { if (canAttach()) picker.click(); };
      picker.onchange = () => {
        if (picker.files.length) void attachFiles(picker.files);
        picker.value = '';
      };
    }
    function readExcerpts(items, text) {
      const restored = [];
      for (const item of Array.isArray(items) ? items : []) {
        if (typeof item?.name !== 'string' || typeof item.text !== 'string') continue;
        const position=Number.isSafeInteger(item.at) && item.at>=0 && item.at<=text.length ? {at:item.at} : {};
        if (item.kind === 'upload') {
          if (references?.currentId && item.text==='' && validUploadRef({id:item.uploadId,name:item.name}))
            restored.push({kind:'upload',name:item.name,text:'',uploadId:item.uploadId,...position});
        } else if (item.kind === 'reply' && Number.isSafeInteger(item.source) && item.source > 0) {
          restored.push({kind:'reply',name:item.name,text:item.text,source:item.source,...position,
            comment:typeof item.comment === 'string' ? item.comment.slice(0,4000) : '',localOnly:item.localOnly === true});
        } else if (item.kind === 'file' || item.kind === 'diff') {
          restored.push({kind:item.kind,name:item.name,text:item.text,...position,
            ...(typeof item.comment === 'string' && item.comment ? {comment:item.comment.slice(0,4000)} : {})});
        } else if (item.kind !== 'reply') restored.push({name:item.name,text:item.text,...position,...(item.kind==='paste'?{kind:'paste'}:{})});
      }
      return restored;
    }
    const append = (text, focus = true) => { recalled = -1; ta.value += text; updateDraft(); if (focus) ta.focus(); };
    return Object.assign(append, { refreshReferences() { renderReferences(); if(pendingUploads.size)void runUploads(); }, refreshFollowup, text:draftText, alternate:alternateDraft, markLocal() { localOnly = true; refreshFollowup(); }, save(mode) {
      if (!ta.value && !excerpts.length && !imageKey && !reopeningAttachment) return;
      if (mode === 'closed') {
        const attachment = attachedImages.length ? attachedImages : reopeningAttachment || (imageKey ? draftImage(imageKey,false).catch(()=>null) : null);
        return {draft:ta.value,excerpts,localOnly,attachment};
      }
      return {draft: ta.value, excerpts, localOnly, imageKey};
    }, hasStash() { return !!(draftText().trim() || imageKey); }, stash() {
      if (readingImage || links?.reading() || restoringUploads || pendingUploads.size) throw Error('Wait for the attachment to finish loading');
      const images = attachedImages.map(item=>({data:item.data,kind:item.label===imageLabel('preview')?'preview':'attachment'}));
      return {text:ta.value,...(excerpts.length ? {excerpts:excerpts.map(item=>({...item}))} : {}),
        ...(localOnly ? {localOnly:true} : {}),...(images.length === 1 ? {image:images[0]} : images.length ? {images} : {})};
    }, clearStash(revision) {
      if (readingImage || links?.reading() || restoringUploads || pendingUploads.size || JSON.stringify(this.stash()) !== revision) return;
      clear();
      if (attachedImages.length) showAttachments([]);
    }, async restoreStash(entry, focus) {
      const separator=draftSeparator(ta.value,entry.text);
      const uploads=new Set(excerpts.filter(item=>item.kind==='upload').map(item=>item.uploadId));
      const merged=readExcerpts(entry.excerpts,entry.text).filter(item=>{
        if(item.kind!=='upload')return true;
        if(uploads.has(item.uploadId))return false;
        uploads.add(item.uploadId); return true;
      });
      if(uploads.size+pendingUploads.size>4)throw Error('Include up to four uploads per message.');
      const items = shiftedExcerpts(merged,ta.value.length+separator.length);
      const text = ta.value+separator+entry.text;
      if (formatDraft(text,[...excerpts,...items]).length > draftLimit) throw Error('The restored prompt would make this draft too long.');
      const restoredImages = Array.isArray(entry.images) ? entry.images : entry.image ? [entry.image] : [];
      if (restoredImages.length && !canAttach(restoredImages.length)) return false;
      for (const item of items) addExcerpt(item);
      localOnly ||= entry.localOnly === true;
      ta.value = text;
      recalled = -1;
      updateDraft();
      if (focus) ta.focus();
      return restoredImages.length ? showAttachments([...attachedImages,...restoredImages.map(item=>draftAttachment(item.data,item.kind))]) : true;
    }, restore(saved) {
      if (typeof saved.draft === 'string') ta.value = saved.draft;
      localOnly = saved.localOnly === true;
      for (const item of readExcerpts(saved.excerpts,ta.value)) addExcerpt(item);
      previousText=ta.value;
      lastCaret=ta.value.length;
      syncPositions(); renderReferences();
      if (ta.value) { requestAnimationFrame(grow); sourceStyling.update(); }
      if (images && saved.attachment) {
        readingImage = true;
        reopeningAttachment = Promise.resolve(saved.attachment);
        reopeningAttachment.then(value=>{
          reopeningAttachment = null;
          if (disposed) return;
          readingImage = false;
          if (value) showAttachments(Array.isArray(value) ? value : [value]);
        });
      } else if (images && typeof saved.imageKey === 'string') {
        const key = imageKey = saved.imageKey;
        readingImage = true;
        draftImage(key,false).catch(() => null).then(value => {
          if (key !== imageKey) return;
          readingImage = false;
          if (value) renderAttachments(Array.isArray(value) ? value : [value]);
          else { imageKey = undefined; save(); }
        });
      }
    }, dispose() {
      disposed = true;
      sourceStyling.dispose();
      uploadController.abort();
      clearTimeout(uploadTimer);
      offUploadSource?.(); offUploadConn?.();
      removeEventListener('online',retryUploads);
      if (imageKey) draftImage(imageKey,true).catch(() => {});
      imageKey = undefined;
    }, async attachUpload(file) {
      const queued = await queueBinaryFile(file);
      if (queued) void runUploads();
      return queued;
    }, attachScreenshot(data, crop) {
      if (!canAttach()) return false;
      showAttachments([...attachedImages,draftAttachment(crop ? draftJpegPixels(data,crop) : data,'preview')]);
      ta.focus();
      return true;
    }, attachTerminal({name,text}) {
      return attachExcerpt({name,text});
    }, attachFile({name,text,comment}) {
      return attachExcerpt({kind:'file',name,text,...(comment ? {comment} : {})});
    }, attachDiff({name,text,comment}) {
      return attachExcerpt({kind:'diff',name,text,comment});
    }, attachQuote({source,text,localOnly}) {
      return attachExcerpt({kind:'reply',name:turnLabel(text),source,text,localOnly});
    } });
  }

  function installPromptStash(dock, id, appendDraft) {
    const url = `${BASE}/${id}/stashes`, ta = dock.querySelector('.comp-input textarea');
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
      const saved = (entry.imageKind || entry.imageKinds?.length) ? await H.call('GET', target) : entry;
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
            const label = turnLabel(entry.text) || turnLabel(entry.excerpts?.[0]?.name || '') || ((entry.imageKind || entry.imageKinds?.[0]) && imageLabel(entry.imageKind || entry.imageKinds[0]));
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
    const stop = mux.follow(id, 0, (event, e, replay) => { if (event === 'gone') gone(); else onEvent(e,replay); });
    return { reconnect: () => mux.reconnect(), stop };
  }

  /* one log's rows, shared by project and subagent windows; every model and tool string goes in as text */
  function writer(log, inlineDiffs = true, projectLinks = false) {
    const tools = new Map();
    const w = {
      stick(fn) { const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80; fn(); if (near) log.scrollTop = log.scrollHeight; },
      add: n => { log.appendChild(n); return n; },
      /* label replaces the turn's "You" or "Helios" ("From <title>", "Task", a subagent's role); CSS shows it as text */
      /* Helios's and a subagent's words render as Markdown (H.markdown builds nodes, never HTML); Daniel's and "From" turns stay text */
      entry(role, text, label) {
        const n = el('div', 'entry ' + role);
        if (role === 'ai') { n.dataset.wsReply = ''; n._mdProjectLinks = projectLinks; H.markdown(n, text, true); } else n.appendChild(el('p', null, text));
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

  function splitDiffRows(kinds) {
    let row = 2, left = 0, right = 0;
    return kinds.map(kind => {
      if (kind==='hidden') return;
      if (kind==='del') return row + left++;
      if (kind==='add') return row + right++;
      row += Math.max(left,right);
      left = right = 0;
      return kind==='boundary' ? row : row++;
    });
  }

  function splitPatchView(pre, lines, markRows, hiddenRows) {
    let oldLine = 0, newLine = 0, inHunk = false;
    const rows = lines.map(line => {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (hunk) {
        oldLine = Number(hunk[1]);
        newLine = Number(hunk[2]);
        inHunk = true;
        return {kind:'hunk'};
      }
      if (inHunk && line.startsWith('-')) return {kind:'del',old:oldLine++};
      if (inHunk && line.startsWith('+')) return {kind:'add',next:newLine++};
      if (inHunk && line.startsWith(' ')) return {kind:'ctx',old:oldLine++,next:newLine++};
      if (line.startsWith('diff --git ')) inHunk = false;
      return {kind:'meta'};
    });
    if (!rows.some(row=>row.kind==='hunk')) return false;
    pre.classList.add('ws-split-diff','ws-split-patch');
    const positions = splitDiffRows(rows.map((row,index)=>hiddenRows?.has(index) ? 'hidden' : row.kind));
    rows.forEach(({kind,old,next},i) => {
      const text = lines[i];
      if (!text && i===lines.length-1) return;
      if (kind==='ctx') {
        const duplicate = el('span','ws-split-before ws-split-context');
        duplicate.setAttribute('aria-hidden','true');
        duplicate.dataset.diffLine = old;
        duplicate.dataset.diffText = text;
        duplicate.style.gridRow = positions[i];
        pre.append(duplicate);
      }
      const name = kind==='del' ? 'ws-split-before ws-patch-remove'
        : kind==='add' ? 'ws-split-after ws-patch-add'
        : kind==='ctx' ? 'ws-split-after'
        : kind==='hunk' ? 'ws-split-wide ws-patch-hunk' : 'ws-split-wide';
      const cell = el('span',name,text);
      if (positions[i]===undefined) cell.hidden = true;
      else cell.style.gridRow = positions[i];
      if (old!==undefined || next!==undefined) cell.dataset.diffLine = next ?? old;
      if (markRows && (kind==='del' || kind==='add')) cell.dataset.patchRow = i;
      // Keep the original line breaks for patch search and review selections.
      if (i<lines.length-1) cell.append(el('span','ws-split-line-end','\n'));
      pre.append(cell);
    });
    return true;
  }

  function patchView(patch, markRows, split, hiddenRows) {
    const pre = el('pre');
    const lines = patch.split('\n', 3001);
    if (lines.length > 3000) { pre.textContent = patch; return pre; }
    if (split && splitPatchView(pre,lines,markRows,hiddenRows)) return pre;
    let inHunk = false;
    for (const [i, line] of lines.entries()) {
      if (i && !hiddenRows?.has(i-1)) pre.append('\n');
      if (line.startsWith('diff --git ')) inHunk = false;
      if (line.startsWith('@@')) {
        inHunk = true;
        pre.append(el('span', 'ws-patch-hunk', line));
      } else if (inHunk && /^[+-]/.test(line)) {
        const row = el('span',line[0]==='+'?'ws-patch-add':'ws-patch-remove',line);
        if (markRows) row.dataset.patchRow = i;
        if (hiddenRows?.has(i)) {
          row.hidden = true;
          if (i<lines.length-1) row.append('\n');
        }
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

  function patchSelection(pre) {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const startsHere = pre.contains(range.startContainer), endsHere = pre.contains(range.endContainer);
    if (!startsHere && !endsHere) return;
    if (!startsHere || !endsHere) return {outside:true};
    if (pre.classList.contains('ws-split-patch')) {
      const side = node => (node.nodeType===Node.ELEMENT_NODE ? node : node.parentElement)
        ?.closest('.ws-split-before') ? 'before' : 'after';
      if (side(range.startContainer)!==side(range.endContainer)) return {crossColumn:true};
    }
    const prefix = document.createRange();
    prefix.selectNodeContents(pre);
    prefix.setEnd(range.startContainer,range.startOffset);
    const start = prefix.toString().length;
    return {start,end:start + range.toString().replace(/\n$/,'').length};
  }

  function commentOnPatch(patch, path, source, hunks, picked, selection, addDraft) {
    if (selection?.crossColumn) { H.toast('Select lines in one column, or choose a range in the comment dialog.'); return; }
    const hunk = selection ? hunks.find(row=>selection.start > row.start + row.header.length && selection.end <= row.end) : picked;
    if (!hunk) { H.toast('Select lines within one diff hunk.'); return; }
    const [,oldStart,newStart] = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(hunk.header);
    const bodyStart = hunk.start + hunk.header.length + 1;
    const body = patch.slice(bodyStart,hunk.end), rows = body.replace(/\n$/,'').split('\n');
    let oldLine = Number(oldStart), newLine = Number(newStart);
    const labels = rows.map(line=>{
      switch (line[0]) {
        case '-': return 'old line '+oldLine++;
        case '+': return 'new line '+newLine++;
        case ' ': return 'old line '+oldLine++ + ', new line '+newLine++;
      }
    });
    const selectedFirst = selection ? body.slice(0,selection.start-bodyStart).split('\n').length-1 : rows.findIndex(line=>/^[+-]/.test(line));
    const selectedLast = selection ? body.slice(0,selection.end-bodyStart).split('\n').length-1 : selectedFirst;
    if (!labels[selectedFirst] || !labels[selectedLast]) { H.toast('Select a line from the body of the diff.'); return; }
    const location = source+(path ? ' in '+JSON.stringify(path) : '');
    H.openDialog({
      title:'Comment on diff lines', text:location, submit:'Add to draft',
      fields:'<div class="ws-diff-comment-range">'+
        '<label class="field"><span>First diff line</span><select class="input" name="first"></select></label>'+
        '<label class="field"><span>Last diff line</span><select class="input" name="last"></select></label></div>'+
        '<ui-field class="field"><ui-field-label>Diff comment</ui-field-label><ui-textarea>'+
        '<textarea class="input" name="comment" rows="3" maxlength="4000"></textarea></ui-textarea></ui-field>',
      init(dialog) {
        const {first,last,comment} = dialog.querySelector('form').elements;
        for (const [select,initial] of [[first,selectedFirst],[last,selectedLast]]) {
          labels.forEach((label,i)=>{
            if (!label) return;
            const option = el('option',null,label+'  '+rows[i].slice(0,100));
            option.value = i;
            select.append(option);
          });
          select.value = initial;
        }
        comment.focus();
      },
      onSubmit(form, dialog) {
        const first = Number(form.elements.first.value), last = Number(form.elements.last.value);
        const comment = form.elements.comment.value.trim();
        if (last < first) return 'Choose an end line at or after the first line.';
        if (!comment || comment.length > 4000) return 'Write a comment of up to 4,000 characters.';
        const text = [hunk.fileHeader,hunk.header,...rows.slice(first,last+1)].filter(line=>line!==undefined).join('\n');
        if (text.length > 12_000) return 'Choose a shorter range of diff lines.';
        const name = location+' ('+labels[first]+(first===last ? '' : ' to '+labels[last])+')';
        return addDraft({name,text,comment},dialog) || 'This excerpt could not fit in the current draft.';
      }
    });
  }

  function patchCard(patch, path, suffix, { source, showSource, checkout, addDraft, downloadable = true, markRows = false, hunkAction, openFile, workingLines, recordedLines, fileRevision, whitespaceFiltered, split = false, hiddenRows }) {
    const card = el('div', 'ws-patch-card');
    if (showSource) card.append(el('p','faint ws-patch-filter-note',source));
    let pre = patchView(patch,markRows,split,hiddenRows);
    const filterNote = el('p','faint ws-patch-filter-note');
    function paintFilterNote() {
      const count = hiddenRows?.size || 0;
      filterNote.hidden = count===0;
      filterNote.textContent = count ? `${count/2} whitespace-only line ${count===2 ? 'change' : 'changes'} hidden` : '';
    }
    function repaint() {
      const targets = new Set([...pre.querySelectorAll('.ws-pull-target[data-patch-row]')].map(row=>row.dataset.patchRow));
      const replacement = patchView(patch,markRows,split,hiddenRows);
      for (const row of replacement.querySelectorAll('[data-patch-row]')) {
        if (targets.has(row.dataset.patchRow)) row.classList.add('ws-pull-target');
      }
      pre.replaceWith(replacement);
      pre = replacement;
      paintFilterNote();
    }
    card.setDiffLayout = next => {
      if (split!==next) { split = next; repaint(); }
    };
    card.setWhitespaceRows = next => {
      if (hiddenRows!==next) { hiddenRows = next; repaint(); }
    };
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
    if (!whitespaceFiltered) actions.append(copy);
    if (downloadable && !whitespaceFiltered) {
      const download = el('button', 'btn sm', 'Download patch');
      download.type = 'button';
      download.onclick = () => {
        const name = (path?.split('/').pop() || '').replace(/[^a-z0-9_.-]/gi, '-').replace(/^[.-]+/, '').slice(0, 80) || 'changes';
        downloadPatch(card, patch, `${name}${suffix ? '-' + suffix : ''}.patch`);
      };
      actions.append(download);
    }
    const boundaries = [...patch.matchAll(/^(?:diff --git |@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@)[^\n]*/gm)];
    let fileHeader;
    const hunks = boundaries.flatMap((row, i) => {
      if (row[0].startsWith('diff --git ')) { fileHeader = row[0]; return []; }
      return [{fileHeader,header:row[0],start:row.index,end:boundaries[i+1]?.index ?? patch.length}];
    });
    let pick;
    if (hunks.length && (addDraft || hunkAction || openFile && (workingLines || recordedLines))) {
      pick = el('select', 'input ws-patch-pick');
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
        const comment = el('button','btn sm','Comment on lines…');
        comment.type = 'button';
        comment.setAttribute('aria-haspopup','dialog');
        let selection;
        comment.onpointerdown = () => { selection = patchSelection(pre); };
        comment.onclick = event => {
          const selected = event.detail ? selection || patchSelection(pre) : patchSelection(pre);
          selection = undefined;
          commentOnPatch(patch,path,checkout ? `${source} (${checkout})` : source,hunks,hunks[pick.selectedIndex],selected,addDraft);
        };
        actions.append(ask,comment);
      }
    }
    if (openFile) {
      const control = el('ui-button'), button = el('button','btn sm',fileRevision ? 'Open file at revision' : 'Open working copy');
      button.type = 'button';
      if (!recordedLines) button.setAttribute('aria-haspopup','dialog');
      let line, expectedLine, workingCopyAvailable = true;
      const syncOpenButton = () => { button.hidden = !workingCopyAvailable || recordedLines && !line; };
      if (recordedLines) card.setWorkingCopyAvailable = available => {
        workingCopyAvailable = available;
        syncOpenButton();
      };
      const updateTarget = () => {
        line = undefined;
        expectedLine = undefined;
        const hunk = (workingLines || recordedLines) && hunks[pick?.selectedIndex];
        if (hunk) {
          const [,oldStart,newStart] = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(hunk.header);
          const before = fileRevision==='before';
          let nextLine = Number(before ? oldStart : newStart);
          for (const row of patch.slice(hunk.start+hunk.header.length+1,hunk.end).split('\n')) {
            if (row.startsWith(before ? '-' : '+')) {
              const content = row.slice(1).replace(/\r$/,'');
              if (!recordedLines || content.trim()) {
                line = nextLine;
                if (recordedLines) expectedLine = content;
                break;
              }
            }
            if (row.startsWith(' ') || row.startsWith('+')) nextLine++;
          }
        }
        const target = fileRevision ? `revision of ${path}` : line ? path : `working copy of ${path}`;
        button.setAttribute('aria-label',line ? `Open ${target} at ${recordedLines ? 'recorded ' : ''}line ${line}` : `Open ${target}`);
        if (recordedLines) syncOpenButton();
      };
      updateTarget();
      pick?.addEventListener('change',updateTarget);
      button.onclick = () => openFile(line,expectedLine);
      control.append(button);
      actions.append(control);
    }
    paintFilterNote();
    card.append(filterNote,pre,actions);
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

  function paintProjectSource(node, file, value, match) {
    const tokens=H.workspaceSourceTokens?.(file,value) || [];
    if (!tokens.length && !match) { node.textContent=value; return; }
    const output=document.createDocumentFragment();
    let offset=0, index=0;
    function appendUntil(end,parent) {
      while (offset<end && index<tokens.length && tokens[index].start<end) {
        const token=tokens[index];
        if (offset<token.start) parent.append(value.slice(offset,token.start));
        const next=Math.min(end,token.end);
        parent.append(el('span','ws-source-'+token.kind,value.slice(Math.max(offset,token.start),next)));
        offset=next;
        if (offset===token.end) index++;
      }
      if (offset<end) parent.append(value.slice(offset,end));
      offset=end;
    }
    let mark;
    if (match) {
      appendUntil(match.from,output);
      mark=output.appendChild(el('mark','ws-file-match'));
      appendUntil(match.to,mark);
    }
    appendUntil(value.length,output);
    node.replaceChildren(output);
    return mark;
  }

  function openHistoricalFile(file,line,read) {
    H.openDialog({
      title:'File at revision', text:file, submit:'Close',
      fields:'<p class="faint" role="status">Loading revision…</p><pre class="ws-revision-file" tabindex="0" aria-label="File contents" hidden></pre>',
      async init(dialog) {
        dialog.querySelector('[data-cancel]').hidden = true;
        const status = dialog.querySelector('[role=status]'), pre = dialog.querySelector('pre');
        try {
          const {commit,text} = await read();
          if (!dialog.open) return;
          const lines = text.split('\n');
          const target = line && line<=lines.length && lines[line-1].length ? line : undefined;
          const from = target && lines.slice(0,target-1).reduce((offset,row)=>offset+row.length+1,0);
          const match = target ? {from,to:from+lines[target-1].replace(/\r$/,'').length} : undefined;
          status.textContent = 'Commit '+commit.slice(0,12)+(target ? ' · Line '+target : '')+(text ? '' : ' · Empty file');
          pre.hidden = !text;
          paintProjectSource(pre,file,text,match)?.scrollIntoView({block:'center',inline:'nearest'});
        } catch (error) {
          if (dialog.open) status.textContent = error.message;
        }
      },
      onSubmit:()=>true
    });
  }

  function projectFileReference(path) {
    const runs=path.match(/\x60+/g) || [];
    const fence=String.fromCharCode(96).repeat(1+Math.max(0,...runs.map(run=>run.length)));
    return fence+(runs.length ? ' '+path+' ' : path)+fence;
  }
  const dockedFileDrafts = new Map();
  function warnAboutFileDrafts(event) {
    event.preventDefault();
    event.returnValue=true;
  }
  function rememberDockedFileDrafts(id,drafts) {
    const hadDrafts=dockedFileDrafts.size>0;
    if (drafts.size) dockedFileDrafts.set(id,drafts);
    else if (dockedFileDrafts.get(id)===drafts) dockedFileDrafts.delete(id);
    const hasDrafts=dockedFileDrafts.size>0;
    if (!hadDrafts && hasDrafts) addEventListener('beforeunload',warnAboutFileDrafts);
    else if (hadDrafts && !hasDrafts) removeEventListener('beforeunload',warnAboutFileDrafts);
  }
  function openProjectFiles(id, attachFile, focusDraft, initialMode, source, repositories = [], { mount, openDocked, attachPath } = {}) {
    const endpoint = BASE + '/' + id + '/files';
    const worktree = source?.worktree;
    const canSave = !worktree && (!window.heliosDesktop || typeof window.heliosDesktop.saveProjectFile==='function');
    const checkoutPicker = worktree || !repositories.length ? '' :
      '<ui-select class="ws-file-checkout" default-value="'+esc(source?.repository || 'primary')+'">'+
      '<ui-select-trigger><button type="button" class="input" aria-label="Repository"><ui-select-value></ui-select-value></button></ui-select-trigger>'+
      '<ui-select-content><ui-select-item value="primary">Main checkout</ui-select-item>'+
      repositories.map(path=>'<ui-select-item value="'+esc(path)+'">'+esc(folder(path))+'</ui-select-item>').join('')+
      '</ui-select-content></ui-select>';
    const options = {
      title:'Project files', submit:'Close',
      ...(worktree ? {text:worktree+' · Read-only worktree'} : {}),
      fields:'<div class="ws-file-browser"><div class="ws-file-search" role="search" aria-label="Project file search">' +
        '<input class="input" type="search" aria-label="Search project files" placeholder="Search this checkout…" maxlength="256" autocomplete="off" spellcheck="false">' +
        '<select class="input" aria-label="Search in"><option value="search">Filenames</option><option value="content">Contents</option></select></div>' +
        '<div class="ws-file-toolbar">'+checkoutPicker+'<nav aria-label="Project folders"></nav>' +
        '<button type="button" class="btn sm" data-refresh>Refresh</button>' +
        (openDocked && !worktree ? '<ui-button><button type="button" class="btn sm" data-dock-file>Open beside chat</button></ui-button>' : '') +
        '<button type="button" class="btn sm" data-discard-drafts hidden>Discard unsaved edits</button></div><div class="ws-file-columns">' +
        '<div><p class="faint" role="status" data-directory></p><div class="ws-file-list"></div>' +
        '<div class="ws-file-pages" hidden><button type="button" class="btn sm">Previous files</button>' +
        '<button type="button" class="btn sm">Next files</button></div></div>' +
        '<section class="ws-file-preview" aria-label="File preview"><h3'+(mount ? ' tabindex="-1"' : '')+'></h3>' +
        (!worktree && window.heliosDesktop?.openProjectFile
          ? '<div class="ws-file-actions" hidden><button type="button" class="btn sm" data-open-file="vscode">Open in VS Code</button>' +
            '<button type="button" class="btn sm" data-open-file="cursor">Open in Cursor</button>' +
            '<button type="button" class="btn sm" data-open-file="finder">Reveal in Finder</button></div>' +
            '<p class="faint" role="status" data-open-file-status hidden></p>'
          : '') +
        '<p class="faint" role="status" data-file-status>Choose a file to preview</p>' +
        (attachPath ? '<ui-button><button type="button" class="btn sm" data-attach-path hidden>Add path to draft</button></ui-button>' : '') +
        '<button type="button" class="btn sm" data-preview-binary hidden>Preview file</button>' +
        '<ui-segmented-control class="ws-file-view" aria-label="File view" default-value="source" hidden>' +
        '<ui-segmented-control-indicator></ui-segmented-control-indicator>' +
        '<ui-segmented-control-item value="preview">Preview</ui-segmented-control-item>' +
        '<ui-segmented-control-item value="source">Source</ui-segmented-control-item></ui-segmented-control>' +
        '<div class="ws-file-rendered" role="region" aria-label="Rendered file" tabindex="0" hidden></div>' +
        '<p class="faint ws-file-rendered-note" role="status" hidden></p><pre tabindex="0" hidden></pre>' +
        '<div class="ws-file-edit" hidden><button type="button" class="btn sm" data-edit>Edit file</button>' +
        '<div data-editor hidden><ui-field><ui-field-label>File contents</ui-field-label><ui-textarea><textarea class="input" spellcheck="false"></textarea></ui-textarea></ui-field>' +
        '<div class="ws-file-edit-actions"><button type="button" class="btn sm" data-save>Save file</button><button type="button" class="btn sm" data-discard>Discard changes</button></div>' +
        '<p class="faint" role="status" data-edit-status></p></div></div>' +
        '<div class="ws-file-range" hidden><label>First line <input class="input" type="number" min="1" step="1"></label>' +
        '<label>Last line <input class="input" type="number" min="1" step="1"></label>' +
        '<ui-field class="ws-file-comment"'+(worktree ? ' hidden' : '')+'><ui-field-label>Line comment (optional)</ui-field-label>'+
        '<ui-textarea><textarea class="input" rows="2" maxlength="4000"></textarea></ui-textarea></ui-field>'+
        '<button type="button" class="btn sm"'+(worktree ? ' hidden' : '')+'>Add lines to draft</button><p class="faint" role="status"></p></div></section></div></div>',
      init(dialog) {
        if (!mount) {
          dialog.classList.add('ws-file-dialog');
          dialog.querySelector('[data-cancel]').hidden = true;
        }
        let disposed=false;
        const isOpen=()=>mount ? !disposed : dialog.open;
        const nav=dialog.querySelector('nav'), listing=dialog.querySelector('.ws-file-list'), paging=dialog.querySelector('.ws-file-pages');
        const [previous,next]=paging.children, directoryStatus=dialog.querySelector('[data-directory]');
        const preview=dialog.querySelector('.ws-file-preview'), heading=preview.querySelector('h3'), note=preview.querySelector('[data-file-status]'), text=preview.querySelector('pre');
        const addPath=preview.querySelector('[data-attach-path]');
        const binaryPreview=preview.querySelector('[data-preview-binary]');
        const fileView=dialog.querySelector('.ws-file-view'), rendered=dialog.querySelector('.ws-file-rendered');
        const renderNote=dialog.querySelector('.ws-file-rendered-note');
        const actions=preview.querySelector('.ws-file-actions'), launchStatus=preview.querySelector('[data-open-file-status]');
        const range=preview.querySelector('.ws-file-range'), [firstLine,lastLine]=range.querySelectorAll('input');
        const addLines=range.querySelector('button'), rangeStatus=range.querySelector('[role=status]');
        const comment=range.querySelector('textarea');
        const edit=preview.querySelector('.ws-file-edit'), editButton=edit.querySelector('[data-edit]'), editor=edit.querySelector('[data-editor]');
        const input=editor.querySelector('textarea'), save=editor.querySelector('[data-save]'), discard=editor.querySelector('[data-discard]'), editStatus=editor.querySelector('[data-edit-status]');
        const discardDrafts=dialog.querySelector('[data-discard-drafts]');
        const drafts=mount && dockedFileDrafts.get(id) || new Map();
        let saving=false;
        function showFileView(value) {
          const showRendered=value==='preview' && rendered.hasChildNodes();
          preview.dataset.fileView=showRendered?'preview':'source';
          rendered.hidden=renderNote.hidden=!showRendered;
        }
        fileView.addEventListener('valuechange',event=>showFileView(event.detail.value));
        function prepareFileView(file,content,startInSource) {
          const {node,note:info}=H.workspaceFilePreview(file,content);
          rendered.replaceChildren(...(node?[node]:[]));
          renderNote.textContent=node?info:'';
          fileView.hidden=!node;
          const value=node && !startInSource?'preview':'source';
          fileView.setAttribute('value',value);
          showFileView(value);
          if (!node && info) note.textContent=info;
        }
        const draftKey=(file,repo)=>JSON.stringify([repo || '',file]);
        const hasDrafts=()=>drafts.size>0;
        function syncEditButtons() {
          const dirty=selectedFile && drafts.has(draftKey(selectedFile.file,selectedFile.repository));
          save.disabled=saving || !dirty;
          discardDrafts.hidden=drafts.size<=Number(!!dirty);
          discardDrafts.disabled=saving;
          if (mount) rememberDockedFileDrafts(id,drafts);
        }
        if (!mount) {
          const close=dialog.close.bind(dialog);
          dialog.close=value=>{
            if (!saving && !hasDrafts()) return close(value);
            (editor.hidden ? note : editStatus).textContent='Save or discard your changes before closing.';
          };
        }
        dialog.addEventListener('click',event=>{
          if (saving) { event.preventDefault(); event.stopImmediatePropagation(); }
        },true);
        editButton.onclick=()=>{editor.hidden=false; editButton.hidden=true; syncEditButtons(); input.focus();};
        input.oninput=()=>{
          if (!selectedFile) return;
          const key=draftKey(selectedFile.file,selectedFile.repository);
          if (input.value===selectedFile.original) drafts.delete(key);
          else drafts.set(key,{text:input.value,revision:selectedFile.revision,original:selectedFile.original});
          editStatus.textContent=drafts.has(key)?'Unsaved changes':'';
          syncEditButtons();
        };
        function reopenSelected() {
          const current=selectedFile;
          if (current) void showFile(current.file,listing.querySelector('[aria-current]'),current.line,current.end);
        }
        discard.onclick=()=>{
          if (selectedFile) drafts.delete(draftKey(selectedFile.file,selectedFile.repository));
          reopenSelected();
        };
        discardDrafts.onclick=()=>{ drafts.clear(); syncEditButtons(); reopenSelected(); };
        save.onclick=async()=>{
          const current=selectedFile;
          if (!current || save.disabled) return;
          const key=draftKey(current.file,current.repository), savedDraft=drafts.get(key);
          const request={path:current.file,...(current.repository ? {repository:current.repository} : {}),revision:current.revision,text:input.value};
          saving=save.disabled=discard.disabled=input.disabled=true;
          editStatus.textContent='Preparing to save…';
          try {
            if (new TextEncoder().encode(request.text).length>512*1024) throw Error('File contents must be 512 KiB or less.');
            let result;
            if (window.heliosDesktop?.saveProjectFile) result=await window.heliosDesktop.saveProjectFile(id,request);
            else {
              const previewSave=await H.call('POST',endpoint+'/preview-save',request);
              const step=await H.auth.stepUp();
              result=await H.call('POST',endpoint+'/submit-save',{...request,confirmation:previewSave.confirmation},{'X-Helios-StepUp':step});
            }
            if (result.cancelled) { editStatus.textContent='Save cancelled'; return; }
            if (!result?.ok) throw Error(result?.error || 'Could not save file');
            if (drafts.get(key)===savedDraft) drafts.delete(key);
            if (selectedFile===current) {
              current.original=request.text;
              current.revision=result.revision;
              current.lines=request.text.split('\n').map(line=>line.replace(/\r$/,''));
              if (!current.lines.at(-1)) current.lines.pop();
              paintProjectSource(text,current.file,request.text);
              editStatus.textContent='Saved';
            }
          } catch (error) { editStatus.textContent=error.message || 'Could not save file'; }
          finally {
            saving=discard.disabled=input.disabled=false;
            syncEditButtons();
            if (selectedFile===current && isOpen() && !editor.hidden) input.focus();
          }
        };
        dialog.addEventListener('keydown',event=>{
          if (!event.isComposing && (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase()==='s' && !editor.hidden) {
            event.preventDefault(); save.click();
          }
        });
        const queryInput=dialog.querySelector('input[type=search]'), mode=dialog.querySelector('[aria-label="Search in"]');
        mode.value=initialMode;
        let repository=source?.repository;
        const inCheckout=query=>({...query,...(worktree ? {worktree} : repository ? {repository} : {})});
        const read = query => H.call('GET',endpoint + '?' + new URLSearchParams(inCheckout(query)));
        let path='.', offset=0, directoryRequest=0, fileRequest=0, timer, searchRequest, selectedFile;
        function selectFile(value) {
          selectedFile=value;
          if (addPath) addPath.hidden=!value;
          binaryPreview.hidden=true;
          if (!value) {
            fileView.hidden=true;
            rendered.replaceChildren();
            renderNote.textContent='';
            showFileView('source');
          }
          const draft=value && drafts.get(draftKey(value.file,value.repository));
          edit.hidden=!canSave || !value?.revision && !draft; editor.hidden=true; editButton.hidden=false; editStatus.textContent='';
          if (value?.revision || draft) {
            if (draft) { value.original=draft.original; value.revision=draft.revision; input.value=draft.text; editor.hidden=false; editButton.hidden=true; editStatus.textContent='Unsaved changes'; }
            else input.value=value.original;
          }
          syncEditButtons();
          range.hidden=!value?.lines?.length;
          rangeStatus.textContent='';
          comment.value='';
          if (actions) actions.hidden=!value;
          if (launchStatus) { launchStatus.textContent=''; launchStatus.hidden=true; }
          if (!range.hidden) {
            const last=value.lines.length, line=Math.max(1,Math.min(value.line||1,last));
            firstLine.max=lastLine.max=String(last);
            firstLine.value=String(line);
            lastLine.value=String(Math.min(value.end || line,last));
          }
        }
        if (addPath) addPath.onclick=()=>{
          if (!selectedFile) return;
          attachPath(projectFileReference((selectedFile.repository ? selectedFile.repository+'/' : './')+selectedFile.file)+' ');
          focusDraft();
        };
        addLines.onclick=()=>{
          if (worktree) return;
          if (saving || hasDrafts()) { rangeStatus.textContent='Save or discard your changes before adding lines.'; return; }
          const start=firstLine.valueAsNumber, end=lastLine.valueAsNumber, current=selectedFile;
          if (range.hidden || !current || !Number.isInteger(start) || !Number.isInteger(end) || start<1 || start>end || end>current.lines.length) {
            rangeStatus.textContent='Choose a line range within this preview.';
            return;
          }
          const name=(current.repository ? current.repository+'/' : './')+current.file+':'+start+(start===end?'':'–'+end);
          if (!attachFile({name,text:current.lines.slice(start-1,end).join('\n'),comment:comment.value.slice(0,4000).trim()})) {
            rangeStatus.textContent='This excerpt could not fit in the current draft.';
            return;
          }
          if (mount) focusDraft();
          else {
            dialog.addEventListener('close',focusDraft,{once:true});
            dialog.close();
          }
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
          const result=await window.heliosDesktop.openProjectFile(id,target,current.file,target==='finder'?undefined:current.line,current.repository).catch(()=>null);
          launch.disabled=false;
          if (current!==selectedFile || !isOpen()) return;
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
        async function showFile(file,button,line,end = line,expectedLine) {
          const current=++fileRequest;
          selectFile();
          for (const row of listing.children) row.removeAttribute('aria-current');
          button?.setAttribute('aria-current','true');
          heading.textContent=file;
          text.textContent='';
          text.hidden=true;
          note.textContent='Loading preview…';
          try {
            const result=await read({kind:'file',path:file});
            if (!isOpen() || current!==fileRequest) return;
            const recorded = expectedLine!==undefined;
            const format=uploadPreviewKind(file);
            if (format?.[0]==='pdf' || format?.[0]==='zip') {
              selectFile({file,line:recorded ? undefined : line,end:recorded ? undefined : end,lines:[],repository});
              const params=new URLSearchParams(inCheckout({path:file}));
              const url=endpoint+'/preview?'+params;
              binaryPreview.hidden=false;
              binaryPreview.textContent='Preview '+format[0].toUpperCase();
              binaryPreview.onclick=()=>showUploadPreview({name:file},url,format,requestProjectResource,page=>url+'&page='+page);
              note.textContent='';
              return;
            }
            let rawLines=[], lines=[];
            if (!result.binary && result.text) {
              rawLines=result.text.split('\n');
              lines=rawLines.map(line=>line.replace(/\r$/,''));
              if (result.truncated || !lines.at(-1)) lines.pop();
            }
            if (recorded) {
              const index = result.truncated ? -1 : lines.indexOf(expectedLine);
              line = end = index>=0 && lines.lastIndexOf(expectedLine)===index ? index+1 : undefined;
            }
            selectFile({file,line,end,lines,repository,revision:result.revision,original:result.text?.replace(/\r\n/g,'\n')});
            note.textContent=result.binary?'Preview unavailable for binary files':result.truncated?'Showing the start of this file':result.text?'':'Empty file';
            if (recorded && !line && !result.binary) {
              note.textContent='Recorded line could not be located in the working copy'+(result.truncated?' · Showing the start of this file':'');
            }
            if (!result.binary && result.text) {
              text.hidden=false;
              prepareFileView(file,result.text,!!line);
              let match;
              if (line && line<=lines.length) {
                const last=Math.min(Math.max(line,end ?? line),lines.length);
                const from=rawLines.slice(0,line-1).reduce((offset,row)=>offset+row.length+1,0);
                const to=rawLines.slice(line-1,last-1).reduce((offset,row)=>offset+row.length+1,from)+lines[last-1].length;
                match={from,to};
                note.textContent=(last===line ? 'Line '+line : 'Lines '+line+'–'+last)+(result.truncated?' · Showing the start of this file':'');
              }
              paintProjectSource(text,file,result.text,match)?.scrollIntoView({block:'center',inline:'nearest'});
            }
          } catch (error) { if (isOpen() && current===fileRequest) note.textContent=error.message; }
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
            if (!isOpen() || current!==directoryRequest) return;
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
          } catch (error) { if (isOpen() && current===directoryRequest) directoryStatus.textContent=error.message; }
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
            const active=()=>isOpen() && !dialog.inert && current===directoryRequest;
            try {
              const response=await fetch(endpoint,{
                method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
                headers:{'content-type':'application/json',...H.auth.headers()},body:JSON.stringify(inCheckout({kind,q}))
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
        dialog.querySelector('.ws-file-checkout')?.addEventListener('valuechange',event=>{
          const selected=event.detail.value;
          const nextRepository=selected==='primary' ? undefined : selected;
          if (nextRepository===repository) return;
          repository=nextRepository;
          void load('.');
        });
        const dispose=()=>{disposed=true; clearTimeout(timer); searchRequest?.abort();};
        dialog.addEventListener('close',dispose,{once:true});
        previous.onclick=()=>load(path,offset-200);
        next.onclick=()=>load(path,offset+200);
        dialog.querySelector('[data-refresh]').onclick=()=>queryInput.value.trim()?search(0):load(path);
        function openFileSource(target) {
          if (saving) return;
          if (repository!==target.repository) {
            repository=target.repository;
            const picker=dialog.querySelector('.ws-file-checkout');
            if (picker) picker.value=repository || 'primary';
          }
          void load(target.file?.split('/').slice(0,-1).join('/') || '.');
          if (target.file) void showFile(target.file,null,target.line,target.end,target.expectedLine);
        }
        const dock=dialog.querySelector('[data-dock-file]');
        if (dock) dock.onclick=()=>{
          if (hasDrafts()) { dialog.close(); return; }
          const current=selectedFile;
          dialog.addEventListener('close',()=>openDocked(current ? {file:current.file,repository,line:current.line,end:current.end} : {repository}),{once:true});
          dialog.close();
        };
        if (source) openFileSource(source);
        else void load('.');
        if (!mount) queryInput.focus();
        return {element:dialog,openFile:openFileSource,focus:target=>(target.file ? heading : queryInput).focus(),dispose};
      },
      onSubmit:()=>true,
    };
    if (!mount) return H.openDialog(options);
    const panel=el('section','ws-docked-files');
    panel.setAttribute('aria-label','Project files');
    panel.innerHTML=options.fields;
    mount.replaceChildren(panel);
    return options.init(panel);
  }

  const findPattern = phrase => new RegExp(phrase.replace(/[.*+?^$\{\}()|[\]\\]/g,'\\$&'),'giu');
  function findBar(label, placeholder = label, controls = false) {
    const bar = el('div', 'ws-find');
    bar.hidden = true;
    bar.setAttribute('role','search');
    bar.setAttribute('aria-label',label);
    const control = (tag, html) => controls ? `<${tag}>${html}</${tag}>` : html;
    bar.innerHTML = control('ui-input','<input class="input" type="search" maxlength="200" aria-label="' + esc(label) + '" placeholder="' + esc(placeholder) + '">') +
      '<span role="status"></span>' +
      control('ui-button','<button type="button" class="btn sm" aria-label="Previous match">↑</button>') +
      control('ui-button','<button type="button" class="btn sm" aria-label="Next match">↓</button>') +
      control('ui-button','<button type="button" class="btn sm" aria-label="Close find">×</button>');
    return bar;
  }
  const findHighlights = window.Highlight && window.CSS?.highlights ? new Highlight() : null;
  if (findHighlights) CSS.highlights.set('helios-thread-find', findHighlights);
  function diffFind(container, list, pages, { trigger, anchor = list, isOpen = () => container.open, locate } = {}) {
    const button = trigger || el('button', 'btn sm', 'Find in diff'), bar = findBar('Find in diff','Find in diff',!!trigger);
    button.type = 'button';
    button.hidden = true;
    button.setAttribute('aria-expanded','false');
    if (!trigger) anchor.before(button);
    anchor.before(bar);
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
      button.setAttribute('aria-expanded','false');
      if (!button.hidden && isOpen()) button.focus();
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
      const patch = await hit.open();
      if (!patch?.isConnected || !isOpen() || version !== current || navigation !== step) return;
      clear();
      const range = (locate || patchRange)(patch,hit);
      if (!range) return;
      active = range;
      activePatch = patch;
      if (findHighlights) findHighlights.add(range);
      else patch.classList.add('ws-find-fallback');
      const bounds = range.getBoundingClientRect(), box = patch.getBoundingClientRect();
      if (bounds.left < box.left || bounds.right > box.right) patch.scrollLeft += bounds.left - box.left - 8;
      if (bounds.top < box.top || bounds.bottom > box.bottom) patch.scrollTop += bounds.top - box.top - 8;
      const viewport = list.getBoundingClientRect(), line = range.getBoundingClientRect();
      if (line.top < viewport.top || line.bottom > viewport.bottom) list.scrollTop += line.top - viewport.top - 12;
    }
    function patchRange(patch, hit) {
      const walk = document.createTreeWalker(patch, NodeFilter.SHOW_TEXT), range = document.createRange();
      let offset = 0, start = false;
      for (let text = walk.nextNode(); text; text = walk.nextNode()) {
        const end = offset + text.length;
        if (!start && hit.start < end) { range.setStart(text,hit.start-offset); start = true; }
        if (start && hit.end <= end) {
          range.setEnd(text,hit.end-offset);
          return range;
        }
        offset = end;
      }
    }
    async function search(current) {
      const phrase = input.value.trim();
      if (!phrase || !ready) return;
      status.textContent = 'Searching diff…';
      const initialNavigation = navigation, stillHere = () => current === version && isOpen();
      const candidates = files.filter((file,i) => i < 40 || file.loaded());
      let cursor = 0, characters = 0, matchCount = 0, incomplete = unavailable || candidates.length < files.length;
      const atLimit = () => characters >= 2_000_000 || matchCount >= 10_000;
      const byFile = [];
      const pattern = findPattern(phrase);
      function scan(patches) {
        const hits = [];
        for (const {patch,open} of patches) {
          if (atLimit()) { incomplete = true; break; }
          if (typeof patch !== 'string') { incomplete = true; continue; }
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
      button.setAttribute('aria-expanded','true');
      input.focus();
      input.select();
      schedule();
    }
    button.onclick = open;
    input.oninput = schedule;
    previous.onclick = () => select(-1);
    next.onclick = () => select(1);
    close.onclick = hide;
    container.addEventListener('keydown',event => {
      if (event.isComposing || container.inert || !isOpen()) return;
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
    container.addEventListener('close',cancel,{once:true});
    return {
      add(file) { files.push(file); },
      refresh: schedule,
      dispose: cancel,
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
    esc, BASE, GONE, MODES, PERM_SVG, openPermissionsMenu, EFFORT, flagOf, TOOLS, OWN, own, carryEditsField,
    openBesideProject, folder, cap, turnLabel, draftSeparator, record,
    organizationChanged, displayTitle, isProject, el, arg, ownerChatReferences, ownerUploadReferences, openStoredProjectUpload, projectChat,
    composer, installPromptStash, follow, writer, downloadPatch, patchCard, splitDiffRows,
    commitLink, pullLocation, openProjectFiles, openHistoricalFile, findPattern, findBar, diffFind, findHighlights
  });
})();
