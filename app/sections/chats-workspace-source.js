(function () {
  'use strict';
  const H = window.Helios;
  const keywords = {
    js: 'as async await break case catch class const continue debugger default delete do else export extends false finally for from function get if implements import in instanceof interface let new null of private protected public return set static super switch this throw true try type typeof undefined var void while with yield',
    python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield match case',
    rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
    shell: 'case do done elif else esac export fi for function if in local readonly return select then time until while',
    css: 'important inherit initial unset revert auto none solid block flex grid',
    json: 'true false null'
  };
  const sets=Object.fromEntries(Object.entries(keywords).map(([name,words])=>[name,new Set(words.split(' '))]));

  function language(file) {
    const name = file.toLowerCase().split('/').at(-1);
    const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
    if (/^(js|jsx|mjs|cjs|ts|tsx|mts|cts)$/.test(ext)) return 'js';
    if (/^(py|pyw)$/.test(ext)) return 'python';
    if (ext === 'rs') return 'rust';
    if (/^(sh|bash|zsh)$/.test(ext)) return 'shell';
    if (/^(css|scss)$/.test(ext)) return 'css';
    if (/^(html|htm|xml|svg)$/.test(ext)) return 'markup';
    if (/^(json|jsonc)$/.test(ext)) return 'json';
    return '';
  }

  H.workspaceSourceTokens = function (file, text) {
    const lang = language(file);
    if (!lang || typeof text !== 'string' || text.length > 200000) return [];
    const tokens = [], n=text.length, lineComments=lang==='js'||lang==='rust'||/\.(?:scss|jsonc)$/i.test(file);
    let i=0;
    function add(start, end, kind) {
      if (end > start) tokens.push({ start: start, end: end, kind: kind });
    }
    function quoted(start, quote, triple) {
      const delimiter = triple ? quote.repeat(3) : quote;
      const escapes=lang!=='markup' && !(lang==='shell' && quote==="'");
      const multiline=triple || quote==='`' || lang==='shell' || lang==='markup';
      let j = start + delimiter.length;
      while (j < n) {
        if (escapes && text[j]==='\\') { j=Math.min(n,j+(text.startsWith('\r\n',j+1)?3:2)); continue; }
        if (text.startsWith(delimiter, j)) return j + delimiter.length;
        if (!multiline && (text[j] === '\n' || text[j] === '\r')) break;
        j++;
      }
      return j;
    }
    while (i < n) {
      if (tokens.length >= 12000) return [];
      let start=i;
      const ch=text[i], next=text[i+1];
      if (lang === 'markup') {
        if (text.startsWith('<!--', i)) {
          const commentEnd = text.indexOf('-->', i + 4);
          i = commentEnd < 0 ? n : commentEnd + 3;
          add(start, i, 'comment'); continue;
        }
        if (ch === '<' && /[A-Za-z!?/]/.test(next || '')) {
          i++;
          if (text[i] === '/') i++;
          while (i < n && /[A-Za-z0-9_:!?.-]/.test(text[i])) i++;
          add(start, i, 'tag');
          while (i < n && text[i] !== '>') {
            if (text[i] === '"' || text[i] === "'") {
              start = i; i = quoted(i, text[i], false); add(start, i, 'string');
            } else if (/[A-Za-z_:]/.test(text[i])) {
              start = i++;
              while (i < n && /[A-Za-z0-9_:.-]/.test(text[i])) i++;
              add(start, i, 'key');
            } else i++;
            if (tokens.length >= 12000) return [];
          }
          if (i < n) { add(i, i + 1, 'tag'); i++; }
          continue;
        }
        i++; continue;
      }
      const hashComment=ch==='#' && (lang==='python' || lang==='shell' && (i===0 || /[\s;()|&]/.test(text[i-1])));
      const slashComment=ch==='/' && (lineComments && next==='/' || (lineComments || lang==='css') && next==='*');
      if (hashComment || slashComment) {
        if (slashComment && next === '*') {
          if (lang==='rust') {
            let depth=1;
            for (i+=2;i<n && depth;) {
              if (text.startsWith('/*',i)) { depth++; i+=2; }
              else if (text.startsWith('*/',i)) { depth--; i+=2; }
              else i++;
            }
          } else {
            const close = text.indexOf('*/', i + 2);
            i = close < 0 ? n : close + 2;
          }
        } else {
          while (i < n && text[i] !== '\n' && text[i] !== '\r') i++;
        }
        add(start, i, 'comment'); continue;
      }
      if (lang==='rust' && (ch==='r' || ch==='b' && next==='r')) {
        const hashes=i+(ch==='r'?1:2);
        let delimiter=hashes;
        while (delimiter<hashes+256 && text[delimiter]==='#') delimiter++;
        if (text[delimiter]==='"') {
          const close='"'+text.slice(hashes,delimiter), last=text.indexOf(close,delimiter+1);
          i=last<0?n:last+close.length;
          add(start,i,'string'); continue;
        }
      }
      if (ch === '"' || ch === "'" || (ch === '`' && (lang === 'js' || lang === 'shell'))) {
        // Rust lifetimes are identifiers, not character literals.
        if (lang === 'rust' && ch === "'" && /[A-Za-z_]/.test(next || '') && text[i + 2] !== "'") { i++; continue; }
        const triple = lang === 'python' && text.startsWith(ch.repeat(3),i);
        i = quoted(i, ch, triple);
        let kind = 'string';
        if (lang === 'json') {
          let after = i;
          while (after < n && /\s/.test(text[after])) after++;
          if (text[after] === ':') kind = 'key';
        }
        add(start, i, kind); continue;
      }
      if (/[0-9]/.test(ch) && (i === 0 || !/[\w$]/.test(text[i - 1]))) {
        i++;
        while (i < n && /[\w.]/.test(text[i])) i++;
        add(start, i, 'number'); continue;
      }
      if (/[$_\p{ID_Start}]/u.test(ch)) {
        i++;
        while (i < n && (/[$\p{ID_Continue}]/u.test(text[i]) || (lang === 'css' && text[i] === '-'))) i++;
        if (sets[lang].has(text.slice(start, i))) add(start, i, 'keyword');
        else if (lang === 'css') {
          let end = i;
          while (end < n && /\s/.test(text[end])) end++;
          if (text[end] === ':') add(start, i, 'key');
        }
        continue;
      }
      i++;
    }
    return tokens;
  };
})();
