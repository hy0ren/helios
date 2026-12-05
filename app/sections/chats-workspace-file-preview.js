(() => {
  'use strict';

  const H = window.Helios;
  const maxRows = 100, maxColumns = 30, maxCellLength = 10000;

  function delimitedPreview(text, separator) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    if (!text.length) return { node: null, note: '' };

    const rows = [];
    let row = [], value = '', rowCount = 0, column = 0;
    let quoted = false, closed = false, atStart = true;
    let extraRows = false, extraColumns = false, clippedCells = false;

    function append(char) {
      if (rowCount >= maxRows || column >= maxColumns) return;
      if (value.length < maxCellLength) value += char;
      else clippedCells = true;
    }
    function finishCell() {
      if (rowCount < maxRows && column < maxColumns) row.push(value);
      if (rowCount < maxRows && column >= maxColumns) extraColumns = true;
      column++;
      value = '';
      atStart = true;
      closed = false;
    }
    function finishRow() {
      finishCell();
      if (rowCount < maxRows) rows.push(row);
      else extraRows = true;
      rowCount++;
      row = [];
      column = 0;
    }

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (quoted) {
        if (char === '"') {
          if (text[i + 1] === '"') { append('"'); i++; }
          else { quoted = false; closed = true; }
        } else {
          append(char);
        }
      } else if (char === separator) {
        finishCell();
      } else if (char === '\r' || char === '\n') {
        finishRow();
        if (char === '\r' && text[i + 1] === '\n') i++;
      } else if (atStart && char === '"') {
        quoted = true;
        atStart = false;
      } else {
        if (closed || (separator === ',' && char === '"')) return { node: null, note: '' };
        append(char);
        atStart = false;
      }
    }
    if (quoted) return { node: null, note: '' };
    if (text[text.length - 1] !== '\n' && text[text.length - 1] !== '\r') finishRow();

    const table = document.createElement('table');
    table.setAttribute('aria-label',separator===','?'CSV preview':'TSV preview');
    const body = document.createElement('tbody');
    for (const values of rows) {
      const tr = document.createElement('tr');
      for (const cell of values) {
        const td = document.createElement('td');
        td.textContent = cell;
        tr.appendChild(td);
      }
      body.appendChild(tr);
    }
    table.appendChild(body);
    const limits = [];
    if (extraRows) limits.push(`first ${maxRows} rows`);
    if (extraColumns) limits.push(`first ${maxColumns} columns`);
    if (clippedCells) limits.push(`first ${maxCellLength.toLocaleString()} characters per cell`);
    return { node: table, note: limits.length ? `Showing ${limits.join(', ')}.` : '' };
  }

  function markdownPreview(text) {
    const maxLength=64*1024, maxLine=4096;
    const sample=text.slice(0,maxLength);
    const lines=sample.split('\n');
    const clipped=text.length>maxLength || lines.some(line=>line.length>maxLine);
    const node=document.createElement('div');
    node.className='ws-file-document';
    node.append(...H.markdown.render(lines.map(line=>line.slice(0,maxLine)).join('\n')));
    return {node,note:clipped?'Showing a shortened Markdown preview. Switch to Source for more.':''};
  }

  function jsonPreview(text) {
    const unavailable={node:null,note:'JSON preview unavailable. Showing source.'};
    const oversized={node:null,note:'JSON is too large to format. Showing source.'};
    if (text.length>128*1024) return oversized;
    try { JSON.parse(text); }
    catch { return unavailable; }
    // Preserve key order, duplicate keys and exact numeric spellings from the file.
    const tokens=[];
    for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\]:,]/g)) {
      if (tokens.length===12_000) return oversized;
      tokens.push(token);
    }
    const node=document.createElement('pre'), code=node.appendChild(document.createElement('code'));
    node.className='ws-file-json';
    let depth=0;
    const newLine=()=>code.append('\n'+'  '.repeat(Math.min(depth,32)));
    for (const [index,token] of tokens.entries()) {
      const next=tokens[index+1], previous=tokens[index-1];
      if (token==='{' || token==='[') {
        code.append(token);
        depth++;
        if (next!==(token==='{'?'}':']')) newLine();
      } else if (token==='}' || token===']') {
        depth--;
        if (previous!==(token==='}'?'{':'[')) newLine();
        code.append(token);
      } else if (token===',') {
        code.append(token);
        newLine();
      } else if (token===':') code.append(': ');
      else {
        const span=code.appendChild(document.createElement('span'));
        span.className=next===':'?'ws-json-key':token.startsWith('"')?'ws-json-string':'ws-json-value';
        span.textContent=token;
      }
    }
    return {node,note:''};
  }

  const htmlElements=new Set('article aside b blockquote br caption code dd del div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i kbd li main mark ol p pre q s samp section small span strong sub sup table tbody td tfoot th thead tr u ul var'.split(' '));
  function htmlPreview(text) {
    const maxLength=128*1024, maxNodes=3000, maxDepth=40;
    const template=document.createElement('template'), node=document.createElement('div');
    node.className='ws-file-document';
    // Parse into the template's inert document. Insert only newly created, attribute-free nodes.
    template.innerHTML=text.slice(0,maxLength);
    let remaining=maxNodes, shortened=text.length>maxLength;
    function copy(source,parent,depth) {
      for (const child of source.childNodes) {
        if (remaining--<=0 || depth>maxDepth) { shortened=true; return; }
        if (child.nodeType===Node.TEXT_NODE) parent.append(child.data);
        if (child.nodeType!==Node.ELEMENT_NODE || child.namespaceURI!=='http://www.w3.org/1999/xhtml') continue;
        const tag=child.localName;
        if (tag==='a') copy(child,parent,depth+1);
        else if (tag==='img') {
          const alt=child.getAttribute('alt');
          if (alt) parent.append(' ['+alt+'] ');
        } else if (htmlElements.has(tag)) {
          copy(child,parent.appendChild(document.createElement(tag)),depth+1);
        }
      }
    }
    copy(template.content,node,0);
    if (!node.textContent.trim() && !node.querySelector('hr,table')) return {node:null,note:'No displayable HTML. Showing source.'};
    return {node,note:shortened?'Showing a shortened static HTML preview.':'Static HTML preview'};
  }

  H.workspaceFilePreview = (file,text) => {
    if (!text?.trim()) return {node:null,note:''};
    if (/\.(?:md|markdown)$/i.test(file)) return markdownPreview(text);
    if (/\.json$/i.test(file)) return jsonPreview(text);
    if (/\.html?$/i.test(file)) return htmlPreview(text);
    if (/\.(?:csv|tsv)$/i.test(file)) {
      const result=delimitedPreview(text,/\.csv$/i.test(file)?',':'\t');
      return result.node ? result : {node:null,note:'Table preview unavailable. Showing source.'};
    }
    return {node:null,note:''};
  };
})();
