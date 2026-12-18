/* Shared context linking and drag-and-drop for chat and project composers. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H?.workspace) return;

  H.workspace.attachTools = function attachTools({ pane, dock, textarea, onImages, onTextFile, onBinaryFile, canUploadBinary, onOpenProjectFiles, onOpenProjectUploads, getPreviewUrl, onChange, canProjectChat, onProjectChat }) {
    const esc = H.h.esc;
    const links = [];
    let readingFiles = 0;
    const tray = document.createElement('div');
    tray.className = 'ws-link-tray';
    tray.hidden = true;
    dock.querySelector('.comp-input')?.before(tray);

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.multiple = true;
    fileInput.hidden = true;
    dock.append(fileInput);

    const kindLabel = k => ({ file: 'File excerpt', 'file-path': 'File path', folder: 'Folder path', browser: 'Browser', drive: 'Drive' })[k] || 'Link';
    function render() {
      tray.replaceChildren();
      tray.hidden = !links.length;
      for (const item of links) {
        const chip = document.createElement('span');
        chip.className = 'ws-link-chip';
        chip.title = item.value || item.name;
        const k = document.createElement('span');
        k.className = 'lc-kind';
        k.textContent = kindLabel(item.kind);
        const name = document.createElement('span');
        name.className = 'lc-name';
        name.textContent = item.name;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.textContent = '×';
        rm.setAttribute('aria-label', 'Remove ' + item.name);
        rm.onclick = () => {
          const idx = links.indexOf(item);
          if (idx >= 0) links.splice(idx, 1);
          render();
          onChange?.();
          textarea?.focus();
        };
        chip.append(k, name, rm);
        tray.append(chip);
      }
    }
    function addLink(item) {
      if (!item || !item.name) return;
      if (links.some(x => x.kind === item.kind && x.value === item.value && x.name === item.name)) return;
      links.push(item);
      render();
      onChange?.();
    }
    const isTextLike = f => !f.type || f.type.startsWith('text/') || /json|xml|yaml|javascript|typescript|svg|markdown|csv|sh/.test(f.type) ||
      /\.(txt|md|json|js|mjs|cjs|ts|tsx|jsx|py|sh|css|html|yml|yaml|toml|sql|env|csv|rs|go|java|rb|c|h|cpp|swift)$/i.test(f.name);
    const isImage = file => onImages && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
    async function handleFile(file) {
      if (!file) return;
      const byteLimit = onTextFile ? 600_000 : 120_000;
      if (isTextLike(file) && file.size <= byteLimit) {
        readingFiles++;
        const content = await file.arrayBuffer().then(bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes))
          .catch(() => null).finally(()=>{ readingFiles--; });
        if (!dock.isConnected) return;
        if (content !== null && !/[\x00-\x08\x0b\x0e-\x1f]/.test(content)) {
          const name = file.name.replace(/[\r\n]/g,' ');
          const text = content.replace(/\r\n?/g,'\n');
          if (onTextFile) {
            if (!onTextFile({name,text})) H.toast('This file would make the draft too long.');
          } else addLink({ kind: 'file', name, value: name, content:text });
          return;
        }
      }
      if (onBinaryFile && (!canUploadBinary || canUploadBinary())) {
        readingFiles++;
        try {
          await onBinaryFile(file);
        } catch (error) {
          if (dock.isConnected) H.toast(error?.message || 'Could not upload ' + file.name + '.');
        } finally {
          readingFiles--;
        }
        return;
      }
      const path = window.heliosDesktop?.selectedFilePath?.(file);
      if (path?.startsWith('/') && !/[\x00-\x1f\x7f]/.test(path)) {
        addLink({ kind: 'file-path', name: file.name, value: path });
        return;
      }
      H.toast('Could not attach '+file.name+'. Choose '+(onImages ? 'a supported image or ' : '')+'a text file up to '+byteLimit/1000+' KB.');
    }
    async function attachFiles(files) {
      const images = files.filter(isImage);
      if (images.length) await onImages(images);
      for (const file of files) if (!isImage(file)) await handleFile(file);
    }
    fileInput.onchange = () => {
      const files = Array.from(fileInput.files || []);
      fileInput.value = '';
      void attachFiles(files);
    };
    const addFolder = path => addLink({ kind: 'folder', name: path.split('/').filter(Boolean).pop() || path, value: path });
    const openFolderDialog = () => H.workspace.pickFolder(path => { if (dock.isConnected) addFolder(path); });
    function openBrowserDialog() {
      const initial = getPreviewUrl?.() || '';
      H.openDialog({
        title: 'Link browser page',
        submit: 'Link page',
        fields: H.dialogField('Page URL', 'url', 'https://example.com', 'Attach a webpage URL to this message.', initial),
        onSubmit(form, dialog) {
          const raw = form.elements.url.value.trim();
          const parsed = URL.parse(raw);
          if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) return 'Enter a valid http:// or https:// URL.';
          const label = parsed.hostname + (parsed.pathname !== '/' ? parsed.pathname.slice(0, 32) : '');
          addLink({ kind: 'browser', name: label, value: parsed.href });
          dialog.close();
        },
      });
    }
    function openDriveDialog() {
      H.openDialog({
        title: 'Link Google Drive',
        submit: 'Link URL',
        fields: H.dialogField('Google Drive or Docs URL (optional)', 'url', 'https://docs.google.com/document/d/…', 'Paste a Drive link, or pick a synced Drive doc below.') +
          '<div class="ws-drive-list" data-drive-list><p class="faint" role="status">Loading synced Google Drive docs…</p></div>',
        init(dialog) {
          const list = dialog.querySelector('[data-drive-list]');
          if (!H.live) { list.innerHTML = '<p class="faint">Connect to Helios to browse synced Google Drive docs.</p>'; return; }
          H.call('GET', '/api/notes?folder=' + encodeURIComponent('Google Drive')).then(notes => {
            if (!dialog.open) return;
            const items = Array.isArray(notes) ? notes : (Array.isArray(notes?.notes) ? notes.notes : []);
            if (!items.length) { list.innerHTML = '<p class="faint">No synced Google Drive docs yet. Paste a Drive link above or sync Google Drive in Plugins.</p>'; return; }
            list.replaceChildren();
            for (const n of items.slice(0, 40)) {
              const title = n.title || n.name || String(n.path || '').split('/').pop()?.replace(/\.md$/, '') || 'Drive doc';
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'ws-drive-item';
              btn.innerHTML = '<span>' + esc(title) + '</span><small>Drive</small>';
              btn.onclick = () => {
                addLink({ kind: 'drive', name: title, value: n.path || title, localOnly: true });
                dialog.close();
              };
              list.append(btn);
            }
          }, () => {
            if (dialog.open) list.innerHTML = '<p class="faint">Could not load synced Drive docs. Paste a Google Drive URL above.</p>';
          });
        },
        onSubmit(form, dialog) {
          const raw = form.elements.url.value.trim();
          const parsed = URL.parse(raw);
          if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) return 'Enter a valid Google Drive URL or pick a synced doc.';
          addLink({ kind: 'drive', name: parsed.hostname + parsed.pathname.slice(0, 28), value: parsed.href });
          dialog.close();
        },
      });
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'round-btn ws-link-btn';
    btn.setAttribute('aria-label', 'Link files, folders, browser, or Drive');
    btn.setAttribute('aria-haspopup', 'menu');
    btn.dataset.tip = 'Link file, folder, browser, or Drive';
    btn.innerHTML = H.icon('plus');
    btn.onclick = () => {
      const fileOptions = (onImages ? 'Images, text excerpts' : 'Text excerpts') + (onBinaryFile && (!canUploadBinary || canUploadBinary()) ? ', project uploads' : '') + (window.heliosDesktop?.selectedFilePath ? ', file paths' : '');
      const items = [
        { head: 'Add context' },
        ...(onOpenProjectFiles ? [{ label: 'Project files…', sub: 'Browse or quote files in this repo', icon: 'folder', run: () => onOpenProjectFiles() }] : []),
        ...(onOpenProjectUploads ? [{ label: 'Project uploads…', sub: 'Manage files stored with this project chat', icon: 'file', run: () => onOpenProjectUploads() }] : []),
        { label: 'Link file…', sub: fileOptions, icon: 'file', run: () => fileInput.click() },
        { label: 'Link folder…', sub: 'Attach a folder path', icon: 'folder', run: openFolderDialog },
        { label: 'Link browser page…', sub: 'Attach a webpage URL', icon: 'globe', run: openBrowserDialog },
        { label: 'Link Google Drive…', sub: 'Synced Drive docs or Drive URL', icon: 'cloud', run: openDriveDialog },
      ];
      H.popMenu(btn, items, it => it.run?.(), { label: 'Add context' });
    };
    const tools = dock.querySelector('.ws-compose-tools');
    if (tools) tools.prepend(btn);

    /* Drag and drop onto the chat pane */
    let depth = 0;
    const isProjectChat = e => !!H.draggedProjectChat && !!onProjectChat && !!canProjectChat?.(H.draggedProjectChat) && Array.from(e.dataTransfer?.types || []).includes('application/x-helios-project-chat');
    const isFileOrLink = e => isProjectChat(e) || Array.from(e.dataTransfer?.types || []).some(t => t === 'Files' || t === 'text/uri-list');
    const onEnter = e => { if (!isFileOrLink(e)) return; e.preventDefault(); depth++; pane.classList.add('ws-drop-active'); pane.classList.toggle('ws-drop-chat', isProjectChat(e)); };
    const onOver = e => { if (!isFileOrLink(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; };
    const onLeave = e => { if (!isFileOrLink(e)) return; depth = Math.max(0, depth - 1); if (!depth) pane.classList.remove('ws-drop-active', 'ws-drop-chat'); };
    const onDrop = async e => {
      if (!isFileOrLink(e)) return;
      e.preventDefault();
      depth = 0;
      pane.classList.remove('ws-drop-active', 'ws-drop-chat');
      if (isProjectChat(e)) {
        const id = e.dataTransfer.getData('application/x-helios-project-chat');
        const dragged = H.draggedProjectChat;
        H.draggedProjectChat = '';
        if (id === dragged) onProjectChat(id);
        return;
      }
      const items = Array.from(e.dataTransfer?.items || []).filter(item=>item.kind==='file');
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length) {
        const entries = items.map(item => item.webkitGetAsEntry?.());
        const folders = files.filter((_,i) => entries[i]?.isDirectory);
        const resolveFolder = window.heliosDesktop?.resolveDroppedProjectFolder;
        // Pass the dropped File to the desktop bridge while handling the drop.
        const folderPaths = resolveFolder && folders.map(async file => {
          try {
            const result = await resolveFolder(file);
            if (!result?.ok) throw Error(result?.error || 'Could not open the dropped folder.');
            if (dock.isConnected && result.path) addFolder(result.path);
          } catch (error) { if (dock.isConnected) H.toast(error.message); }
        });
        await attachFiles(files.filter((_,i) => !entries[i]?.isDirectory));
        if (folders.length && !resolveFolder) H.toast('Use Link folder to choose a folder on the Mac running this Brain.');
        if (folderPaths) await Promise.all(folderPaths);
        return;
      }
      const uri = (e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '').split(/\r?\n/).find(l => l && !l.startsWith('#'))?.trim();
      if (uri) {
        const parsed = URL.parse(uri);
        if (parsed && ['http:', 'https:'].includes(parsed.protocol)) {
          const isDrive = /(^|\.)(docs|drive)\.google\.com$/i.test(parsed.hostname);
          addLink({ kind: isDrive ? 'drive' : 'browser', name: parsed.hostname + (parsed.pathname !== '/' ? parsed.pathname.slice(0, 32) : ''), value: parsed.href });
        }
      }
    };
    pane.addEventListener('dragenter', onEnter);
    pane.addEventListener('dragover', onOver);
    pane.addEventListener('dragleave', onLeave);
    pane.addEventListener('drop', onDrop);

    return {
      button: btn,
      attachFiles,
      reading: () => readingFiles>0,
      hasLocal: () => links.some(l => l.localOnly),
      clear() { links.length = 0; render(); },
      take() { const selected = links.splice(0); render(); return selected; },
      restore(selected) { for (const item of selected || []) addLink(item); },
      format() {
        if (!links.length) return '';
        return links.map(l => {
          if (l.kind === 'file') {
            const name = l.name.replace(/[\r\n]/g,' ');
            return `File excerpt: ${name}\n${l.content.slice(0, 40_000).split(/\r\n?|\n/).map(line=>'> '+line).join('\n')}${l.content.length > 40_000 ? '\n[Excerpt truncated]' : ''}`;
          }
          if (l.kind === 'file-path') return `Linked file path on the Mac: ${l.value}`;
          if (l.kind === 'folder') return `Linked folder: ${l.value}`;
          if (l.kind === 'browser') return `Linked browser page: ${l.value}`;
          return `Linked Google Drive: ${l.name} (${l.value})`;
        }).join('\n\n');
      },
      dispose() {
        pane.removeEventListener('dragenter', onEnter);
        pane.removeEventListener('dragover', onOver);
        pane.removeEventListener('dragleave', onLeave);
        pane.removeEventListener('drop', onDrop);
      },
    };
  };
})();
