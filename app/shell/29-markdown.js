/* Markdown for model replies (Helios panel, mini chats, Chats workspace). Built from createElement and text nodes only: model text never
   becomes markup. Links keep http, https and mailto; raw HTML, images and other schemes stay visible as text. */
(function () {
  'use strict';
  const H = window.Helios = window.Helios || {};
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})\s*(\S*)/, HEAD = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/, HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
  const QUOTE = /^ {0,3}> ?/, ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*)|$)/, RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  const SPAN = new RegExp([
    /\\(?<esc>[\\`*_{}[\]()#+\-.!~|<>])/, /(?<tick>`+)(?<code>[\s\S]*?[^`])\k<tick>(?!`)/, /\*\*(?=\S)(?<strong>[\s\S]*?\S)\*\*/,
    /~~(?=\S)(?<del>[\s\S]*?\S)~~/, /\*(?=[^\s*])(?<em>[\s\S]*?[^\s*])\*/, /(?<![\w\\])_(?=[^\s_])(?<em2>[\s\S]*?[^\s_])_(?!\w)/,
    /(?<img>!\[[^\]\n]*\]\([^)\n]*\))/, /\[(?<label>[^\]\n]+)\]\((?<url>[^\s()<>]+(?:\([^\s()<>]*\)[^\s()<>]*)?)(?:\s+"[^"\n]*")?\)/,
    /<(?<auto>(?:https?|mailto):[^\s<>]+)>/, /(?<bare>https?:\/\/[^\s<>]*[^\s<>.,:;"'!?)\]*_~])/, /(?<br>\n)/
  ].map(r => r.source).join('|'), 'g');
  const safe = u => { try { const x = new URL(u); return ['http:', 'https:', 'mailto:'].includes(x.protocol) ? x.href : ''; } catch { return ''; } };
  const cells = l => { let s = l.trim(); if (s.startsWith('|')) s = s.slice(1); if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1); return s.split(/(?<!\\)\|/).map(c => c.trim()); };
  const isTable = (l, next) => l.includes('|') && next != null && RULE.test(next) && cells(l).length === cells(next).length;
  const starts = (l, next) => FENCE.test(l) || HEAD.test(l) || HR.test(l) || QUOTE.test(l) || ITEM.test(l) || isTable(l, next);
  const indent = l => l.search(/\S/);

  function projectFileLink(href) {
    let decoded;
    try { decoded = decodeURIComponent(href); } catch { return null; }
    if (decoded.startsWith('file:///')) decoded = decoded.slice(7);
    const location = /(?:#L([1-9]\d{0,6})(?:-L([1-9]\d{0,6}))?|:([1-9]\d{0,6})(?::[1-9]\d{0,6})?)$/i.exec(decoded);
    const path = (location ? decoded.slice(0,location.index) : decoded).replace(/^\.\//,'');
    const parts = path.replace(/^\//,'').split('/');
    if (!/[/\.]/.test(path) && !location || path.startsWith('//') || !path || path.length>2048 ||
        /[:?#\\\x00-\x1f\x7f]/.test(path) || parts.some(part=>!part || /^(?:\.{1,2}|\.git|\.helios)$/i.test(part))) return null;
    const line = location ? Number(location[1] || location[3]) : undefined;
    const end = location?.[2] ? Number(location[2]) : line;
    if (line && (line>1_000_000 || end>1_000_000 || end<line)) return null;
    return {path,line,end};
  }

  function inline(s, into, nolink, project) {
    let at = 0, m;
    const re = new RegExp(SPAN.source, 'g');
    while ((m = re.exec(s))) {
      const g = m.groups;
      if (m.index > at) into.append(s.slice(at, m.index));
      at = re.lastIndex;
      if (g.esc) into.append(g.esc);
      else if (g.code) into.appendChild(el('code', null, /^ .* $/.test(g.code) ? g.code.slice(1, -1) : g.code));
      else if (g.strong || g.del || g.em || g.em2) inline(g.strong || g.del || g.em || g.em2, into.appendChild(el(g.strong ? 'strong' : g.del ? 's' : 'em')), nolink, project);
      else if (g.br) into.appendChild(el('br'));
      else if (nolink || g.img) into.append(m[0]);
      else {
        const href = safe(g.url || g.auto || g.bare);
        if (!href) {
          const file = project && g.url && projectFileLink(g.url);
          if (!file) { into.append(m[0]); continue; }
          const button = into.appendChild(el('button','md-file-link'));
          button.type = 'button';
          button.dataset.projectFile = file.path;
          if (file.line) { button.dataset.line = file.line; button.dataset.end = file.end; }
          inline(g.label,button,true);
          continue;
        }
        const a = into.appendChild(el('a')); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
        if (g.label) inline(g.label, a, true); else a.textContent = (g.auto || g.bare).replace(/^mailto:/i, '');
      }
    }
    if (at < s.length) into.append(s.slice(at));
    return into;
  }

  function list(lines, i, out, project) {
    const first = ITEM.exec(lines[i]), ordered = /\d/.test(first[2]), base = first[1].length, node = out.appendChild(el(ordered ? 'ol' : 'ul'));
    if (ordered && parseInt(first[2], 10) !== 1) node.start = parseInt(first[2], 10);
    for (;;) {
      let j = i, m;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j >= lines.length || HR.test(lines[j]) || !(m = ITEM.exec(lines[j])) || m[1].length > base + 1 || /\d/.test(m[2]) !== ordered) return i;
      const pad = m[1].length + m[2].length + 1, body = [m[3] || ''];
      for (i = j + 1; i < lines.length; i++) {
        const l = lines[i], ind = indent(l);
        if (ind < 0) {
          let k = i; while (k < lines.length && !lines[k].trim()) k++;
          if (k < lines.length && indent(lines[k]) >= pad) { body.push(''); continue; }
          break;
        }
        if (ind >= pad || (ind > base && ITEM.test(l))) { body.push(l.slice(Math.min(pad, ind))); continue; }
        if (starts(l, lines[i + 1])) break;
        body.push(l.trim());
      }
      const li = node.appendChild(el('li')), task = /^\[([ xX])\](?:\s+|$)/.exec(body[0]);
      if (task) {
        const box = li.appendChild(el('input')); li.className = 'md-task';
        box.type = 'checkbox'; box.setAttribute('disabled', ''); if (task[1] !== ' ') box.setAttribute('checked', '');
        body[0] = body[0].slice(task[0].length);
      }
      const kids = blocks(body,project);
      if (kids[0] && kids[0].tagName === 'P') li.append(...kids.shift().childNodes);
      li.append(...kids);
    }
  }

  function blocks(lines, project) {
    const out = el('div');
    for (let i = 0; i < lines.length;) {
      const l = lines[i];
      let m;
      if (!l.trim()) i++;
      else if ((m = FENCE.exec(l))) {
        const close = new RegExp(`^ {0,3}${m[1][0]}{${m[1].length},}\\s*$`), code = [], box = out.appendChild(el('div', 'md-code'));
        for (i++; i < lines.length && !close.test(lines[i]); i++) code.push(lines[i]);
        i++;
        if (m[2]) box.appendChild(el('div', 'md-lang', m[2]));
        box.appendChild(el('pre')).appendChild(el('code', null, code.join('\n')));
      } else if ((m = HEAD.exec(l))) { inline(m[2], out.appendChild(el('h' + Math.min(m[1].length + 2, 6))),false,project); i++; }
      else if (HR.test(l)) { out.appendChild(el('hr')); i++; }
      else if (QUOTE.test(l)) {
        const body = [];
        while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].replace(QUOTE, ''));
        out.appendChild(el('blockquote')).append(...blocks(body,project));
      } else if (isTable(l, lines[i + 1])) {
        const head = cells(l), align = cells(lines[i + 1]).map(c => c.endsWith(':') ? (c.startsWith(':') ? 'md-c' : 'r') : null);
        const table = out.appendChild(el('div', 'md-table')).appendChild(el('table', 'table')), body = el('tbody');
        const row = (tr, cs, tag) => head.forEach((_, k) => inline(cs[k] || '', tr.appendChild(el(tag, align[k])),false,project));
        row(table.appendChild(el('thead')).appendChild(el('tr')), head, 'th');
        for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) row(body.appendChild(el('tr')), cells(lines[i]), 'td');
        table.appendChild(body);
      } else if (ITEM.test(l)) i = list(lines, i, out, project);
      else {
        const para = [l.trim()];
        for (i++; i < lines.length && lines[i].trim() && !starts(lines[i], lines[i + 1]); i++) para.push(lines[i].trim());
        inline(para.join('\n'), out.appendChild(el('p')),false,project);
      }
    }
    return [...out.childNodes];
  }

  /* raw Markdown in, nodes out; anything the parser trips on shows as the plain text it was */
  function render(raw, project = false) {
    try { return blocks(String(raw).replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/^\t+/, t => '    '.repeat(t.length))),project); }
    catch (e) { return [el('p', 'md-plain', String(raw))]; }
  }

  function draftRanges(raw) {
    const ranges = [], inline = new RegExp(SPAN.source, 'dg');
    let offset = 0, closingFence;
    const add = (kind, start, end, markers) => ranges.push({kind,start:offset+start,end:offset+end,markers});
    for (const line of raw.split('\n')) {
      const fence = !closingFence && FENCE.exec(line);
      if (fence) {
        closingFence = new RegExp('^ {0,3}'+fence[1][0]+'{'+fence[1].length+',}\\s*$');
        add('syntax',0,line.length);
      } else if (closingFence) {
        if (closingFence.test(line)) { closingFence = undefined; add('syntax',0,line.length); }
        else if (line.length) add('code',0,line.length);
      } else {
        const heading = HEAD.exec(line), quote = QUOTE.exec(line), list = ITEM.exec(line);
        if (heading) {
          const marker = /^ {0,3}#{1,6}\s+/.exec(line)[0].length;
          add('syntax',0,marker);
          add('heading',marker,line.length);
        } else if (quote) add('syntax',0,quote[0].length);
        else if (list) add('syntax',0,list[1].length+list[2].length);
        else if (HR.test(line)) add('syntax',0,line.length);
        inline.lastIndex = 0;
        for (const match of line.matchAll(inline)) {
          const groups = match.indices.groups;
          const name = ['code','strong','del','em','em2','label','auto','bare'].find(key => groups[key]);
          if (!name) continue;
          const [start,end] = groups[name];
          const kind = name==='em2' ? 'em' : ['label','auto','bare'].includes(name) ? 'link' : name;
          const markers = kind==='link' ? undefined : [offset+match.index,offset+match.index+match[0].length];
          add(kind,start,end,markers);
        }
      }
      offset += line.length+1;
    }
    return ranges;
  }

  function exportsFor(reply) {
    const actions = el('div', 'debate-files');
    for (const format of ['docx', 'pdf']) {
      const button = el('button', 'btn sm', 'Download ' + format.toUpperCase());
      button.type = 'button';
      button.onclick = async () => {
        button.disabled = true;
        try {
          const raw = reply._md.split('\n').slice(2).join('\n').split('\n\n**Unresolved feedback**')[0];
          const doc = el('div');
          doc.append(...render(raw));
          doc.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
          doc.querySelectorAll('a').forEach(a => { if (a.href && a.textContent !== a.href) a.append(' (' + a.href + ')'); });
          doc.querySelectorAll('tr').forEach(row => row.replaceWith([...row.cells].map(cell => cell.textContent).join(' | ') + '\n'));
          doc.querySelectorAll('li').forEach(li => {
            const list = li.parentElement;
            const number = list.start + [...list.children].indexOf(li);
            li.prepend('\n' + (list.tagName === 'OL' ? number + '. ' : '• '));
          });
          const text = [...doc.children].map(block => block.textContent.trim()).join('\n\n');
          const response = await fetch('/api/chat/document', { method: 'POST', headers: { ...H.auth.headers(), 'content-type':'application/json' },
            body: JSON.stringify({format, text}) });
          if (!response.ok) throw new Error();
          const a = el('a');
          a.download = 'Helios.' + format;
          a.href = URL.createObjectURL(await response.blob());
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        } catch { H.toast('Could not export this document'); }
        finally { button.disabled = false; }
      };
      actions.append(button);
    }
    return actions;
  }

  /* only the blocks that changed are replaced, so a selection in an earlier block survives streaming */
  function paint(reply) {
    clearTimeout(reply._mdTimer); reply._mdTimer = 0;
    const body = reply.querySelector(':scope > .md') || reply.appendChild(el('div', 'md'));
    const log = reply.closest('.ws-log, .hp-thread, .mc-body'), near = log && log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const next = render(reply._md, reply._mdProjectLinks), old = [...body.childNodes];
    next.forEach((n, k) => { if (!old[k]) body.appendChild(n); else if (!old[k].isEqualNode(n)) old[k].replaceWith(n); });
    old.slice(next.length).forEach(n => n.remove());
    const actions = reply.querySelector(':scope > .debate-files');
    if (reply._md.startsWith('**Debate · ')) {
      if (!actions) reply.append(exportsFor(reply));
    } else actions?.remove();
    if (near) log.scrollTop = log.scrollHeight;
  }
  /* H.markdown(reply, raw, now): a reply's raw text lives on reply._md (Copy, Branch and Send to… hand that on);
     while it streams, it re-renders at most every 80ms. H.markdown.render(raw) returns the nodes. */
  H.markdown = Object.assign((reply, raw, now) => {
    reply._md = String(raw ?? '');
    if (now) paint(reply);
    else if (!reply._mdTimer) reply._mdTimer = setTimeout(() => paint(reply), 80);
  }, { render, draftRanges });
})();
