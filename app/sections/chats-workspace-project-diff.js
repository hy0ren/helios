/* Render and download unified or side-by-side patches. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!wsp) return;
  const { el } = wsp;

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

  Object.assign(wsp, { downloadPatch, patchCard, splitDiffRows });
})();
