/* Project file browser, editor and historical previews. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!wsp) return;
  const { BASE, el, esc, folder, requestProjectResource, showUploadPreview, uploadPreviewKind, projectFileReference } = wsp;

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

  Object.assign(wsp, { openProjectFiles, openHistoricalFile });
})();
