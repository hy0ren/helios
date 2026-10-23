/* Plugins: the hub of skills, MCP servers and instruction files synced to 5 coding tools.
   overview is the former Command center Tool hub matrix; mcp, skills, tools, instructions and tool-* read the same HUB data.
   Hub state stays in Helios.state.command so the Calendar MCP approval matches Overview and Jobs. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ic = H.icon;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const S = H.state.command || (H.state.command = {});
  const andList = (a) => { a = a.filter(Boolean); return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a.join(''); };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  const onPage = (p) => H.current.section === 'plugins' && H.current.page === p;
  const onHub = () => onPage('overview');
  /* same approval as Command center (defined once there as H.approveMcp) */
  const approveMcp = (after) => H.approveMcp && H.approveMcp(after);

  const TOOLS = ['Claude Code', 'Codex', 'Cursor', 'Antigravity', 'OpenCode'];
  const MCP_PATHS = ['~/.claude.json', '~/.codex/config.toml', '~/.cursor/mcp.json', '~/.gemini/settings.json', '~/.config/opencode/opencode.json'];
  const skillPaths = (n) => [`~/.claude/skills/${n}/`, `~/.codex/skills/${n}/`, `~/.cursor/skills/${n}/`, `~/.gemini/skills/${n}/`, `~/.config/opencode/skills/${n}/`];
  const HUB = [
    { g: 'Instruction files', id: 'agents-md', name: 'Global instructions', sub: 'AGENTS.md', kind: 'Instruction file', st: ['ok', 'diff', 'ok', 'ok', 'ok'], upd: 'Oct 18',
      what: 'The rules every coding tool follows: stage changes but never commit or push, ask before production deploys, write UI copy in sentence case.',
      paths: ['~/.claude/CLAUDE.md', '~/.codex/AGENTS.md', '~/.cursor/rules/global.mdc', '~/.gemini/GEMINI.md', '~/.config/opencode/AGENTS.md'],
      diff: ['Codex copy from Oct 2', [[' ', '## Git'], ['-', 'Commit when a task is done.'], ['+', 'Stage changes with git add. Never commit or push;'], ['+', 'Daniel reviews and commits himself.'], [' ', '## Deploys'], ['+', 'Ask before any production deploy. Previews are fine.']]] },
    { g: 'Instruction files', id: 'helios-md', name: 'Helios repo', sub: 'helios/AGENTS.md', kind: 'Instruction file', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 15',
      what: 'Project rules for this app: the Flight deck design system, the locked orb renderer, and how sections plug into the shell.',
      paths: ['helios/CLAUDE.md', 'helios/AGENTS.md', 'helios/.cursor/rules/helios.mdc', 'helios/GEMINI.md', 'helios/AGENTS.md'] },
    { g: 'Instruction files', id: 'print-md', name: 'Photography repo', sub: 'photography/AGENTS.md', kind: 'Instruction file', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 20',
      what: 'Rules for the photography portfolio and client booking page: static site on Vercel, previews only until you say ship.',
      paths: ['photography/CLAUDE.md', 'photography/AGENTS.md', 'photography/.cursor/rules/shop.mdc', 'photography/GEMINI.md', 'photography/AGENTS.md'] },
    { g: 'Skills', id: 'frontend-design', name: 'frontend-design', sub: 'v2.3', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 12',
      what: 'Design guidance for building interfaces with a clear point of view instead of template defaults.' },
    { g: 'Skills', id: 'pdf', name: 'pdf', sub: 'v1.4', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'diff'], upd: 'Oct 9',
      what: 'Reads, fills and exports PDFs, including form fields and tables.',
      diff: ['OpenCode copy, v1.2', [['-', 'version: 1.2.0'], ['+', 'version: 1.4.0'], [' ', 'Extract tables page by page.'], ['+', 'Fill form fields one by one and flatten on export.']]] },
    { g: 'Skills', id: 'docx', name: 'docx', sub: 'v1.1', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Sep 28', what: 'Creates and edits Word documents with tracked changes.' },
    { g: 'Skills', id: 'obsidian-notes', name: 'obsidian-notes', sub: 'v0.9', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 17', what: 'Writes notes into the Helios vault with the right links, tags and folders.' },
    { g: 'Skills', id: 'resume-tailor', name: 'resume-tailor', sub: 'v1.0', kind: 'Skill', st: ['ok', 'ok', 'ok', 'miss', 'ok'], upd: 'Oct 14', what: 'Tailors your fall 2026 resume to a posting without inventing experience. Tailor uses it.' },
    { g: 'Skills', id: 'etsy-seo', name: 'gallery-seo', sub: 'v0.4', kind: 'Skill', st: ['ok', 'miss', 'ok', 'ok', 'ok'], upd: 'Oct 16', what: 'Writes gallery titles, alt text and descriptions for the photography portfolio. Lister uses it.' },
    { g: 'Skills', id: 'race-plan', name: 'race-plan', sub: 'v0.6', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 1', what: 'Builds training blocks around the Dec 6 marathon and the spring sprint triathlon.' },
    { g: 'MCP servers', id: 'obsidian', name: 'Obsidian vault', sub: 'Local', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'diff', 'ok'], upd: 'Oct 11',
      what: 'Lets each tool search and write notes in the Helios vault on the Mac Studio.',
      diff: ['Antigravity copy', [[' ', '"obsidian": {'], ['-', '  "vault": "~/Documents/Obsidian/Old vault",'], ['+', '  "vault": "~/Helios/Vault",'], [' ', '  "readOnly": false']]] },
    { g: 'MCP servers', id: 'gcal', name: 'Google Calendar', sub: 'Remote', kind: 'MCP server', st: ['ok', 'ok', 'wait', 'ok', 'ok'], upd: 'Oct 20',
      what: 'Reads and creates calendar events. Sync asked at 9:22 AM to install it in Cursor and is waiting on you.' },
    { g: 'MCP servers', id: 'gmail', name: 'Gmail', sub: 'Remote', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 3', what: 'Reads mail and writes drafts. It never sends without you.' },
    { g: 'MCP servers', id: 'github', name: 'GitHub', sub: 'Remote', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Sep 30', what: 'Issues, pull requests and repo search for Project HELIOS and photography.' },
    { g: 'MCP servers', id: 'files', name: 'Mac Studio files', sub: 'Local', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Sep 30', what: 'Read and write access to ~/Projects and ~/Helios on the Mac Studio.' },
    { g: 'MCP servers', id: 'kiwix', name: 'Offline library', sub: 'Local', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'miss', 'ok'], upd: 'Oct 6', what: 'Searches Wikipedia, Stack Overflow, DevDocs and the other Kiwix libraries without the internet.' }
  ];
  const FOUND = [
    { g: 'Skills', id: 'tdd-guard', name: 'tdd-guard', sub: 'v0.3', kind: 'Skill', st: ['ok', 'miss', 'miss', 'miss', 'miss'], upd: 'Today', what: 'Found in Claude Code. Makes the agent write a failing test before the fix.' },
    { g: 'Skills', id: 'notion-export', name: 'notion-export', sub: 'v1.0', kind: 'Skill', st: ['miss', 'miss', 'ok', 'miss', 'miss'], upd: 'Today', what: 'Found in Cursor. Exports Notion pages to Markdown for the vault.' }
  ];
  const WORDS = { ok: 'Installed', diff: 'Differs from hub', miss: 'Missing', wait: 'Waiting on you' };
  function hubItems() {
    /* Hermes-written skills you added to the hub sync to all 5 tools like any hub skill */
    const shared = HERMES_SKILLS.filter(x => (S.hermesShared || {})[x.id]).map(x => ({ ...x, g: 'Skills', kind: 'Skill', src: 'hermes', hermes: true, shared: true, st: ['ok', 'ok', 'ok', 'ok', 'ok'] }));
    const list = HUB.concat(S.imported ? FOUND : [], shared, S.mcpAdded || []);
    /* keep each group together so the matrix shows one Skills heading (stable sort) */
    const G = ['Instruction files', 'Skills', 'MCP servers'];
    list.sort((x, y) => G.indexOf(x.g) - G.indexOf(y.g));
    const ov = S.hubOverride || (S.hubOverride = {});
    return list.map(it => ({ ...it, st: it.st.map((s, i) => ov[it.id + ':' + i] || (s === 'wait' && S.mcpApproved ? 'ok' : s)) }));
  }
  const pathsOf = (it) => it.paths || (it.kind === 'Skill' ? skillPaths(it.name) : MCP_PATHS);
  const cell = (s) => s === 'ok' ? `<span class="th-c ok">${ic('check', 's16')}<span class="sr-only">Installed</span></span>`
    : `<span class="th-c ${s}"><i></i><span class="sr-only">${WORDS[s]}</span></span>`;

  /* a +/- diff as source code (the one place monospace belongs). lines: [[mark, text]] */
  const diffPre = (lines, label) => `<pre class="cx-code th-diff" tabindex="0"${h.ai(`${label}\n${lines.map(l => l.join(' ')).join('\n')}`, 'note')}>` +
    lines.map(([m, l]) => `<span class="ln ${m === '+' ? 'add' : m === '-' ? 'del' : ''}"><span class="gut">${m === ' ' ? '' : m === '-' ? '−' : '+'}</span><span class="tx">${esc(l)}</span></span>`).join('') + `</pre>`;

  function hubDrawer(it) {
    const odd = it.st.map((s, i) => [s, i]).filter(([s]) => s !== 'ok');
    const where = `<div class="th-where">` + TOOLS.map((t, i) =>
      `<div class="th-w"><div class="th-wt">${t}<span class="th-ws ${it.st[i]}">${it.st[i] === 'ok' ? 'Installed' : WORDS[it.st[i]]}</span></div><code>${esc(pathsOf(it)[i])}</code></div>`).join('') + `</div>`;
    let block = '', acts = '';
    const d = odd.find(([s]) => s === 'diff');
    if (d && it.diff) {
      block = `<h4 class="th-h4">Difference in ${TOOLS[d[1]]}</h4><div class="th-diffmeta">Hub, updated ${it.upd}, against the ${esc(it.diff[0])}</div>` +
        diffPre(it.diff[1], `${it.name} difference in ${TOOLS[d[1]]}`);
      acts = h.button(`Push hub version to ${TOOLS[d[1]]}`, { variant: 'primary', attrs: `data-th="push" data-i="${d[1]}"` }) +
        h.button(`Keep the ${TOOLS[d[1]]} version`, { attrs: `data-th="keep" data-i="${d[1]}"` });
    } else if (odd.length) {
      const [s, i] = odd[0];
      acts = s === 'wait'
        ? h.button(`Approve install in ${TOOLS[i]}`, { variant: 'primary', attrs: `data-th="approve"` })
        : h.button(`Install in ${odd.map(([, j]) => TOOLS[j]).join(' and ')}`, { attrs: `data-th="install"` });
    } else acts = `<p class="th-ok"><span class="dot ok"></span>In sync with all 5 tools</p>` + h.button('Ask Helios about it', { variant: 'ai', attrs: 'data-th="ask"' });
    const where2 = (s) => { const t = odd.filter(([x]) => x === s).map(([, i]) => TOOLS[i]); return t.length > 2 ? t.length + ' tools' : andList(t); };
    const meta = odd.some(([s]) => s === 'diff') ? 'Differs in ' + where2('diff') : odd.some(([s]) => s === 'wait') ? 'Waiting on you'
      : odd.length ? 'Missing in ' + where2('miss') : 'In sync';
    return h.panel(esc(it.name), esc(meta), `<div class="th-dsub">${esc(it.kind)}, ${esc(it.sub)}, updated in the hub ${it.upd}</div><p class="th-what">${esc(it.what)}</p>` +
      `<div class="th-acts">${acts}</div><h4 class="th-h4">Where each tool keeps it</h4>${where}${block}`,
      { status: odd.some(([s]) => s !== 'miss') ? 'you' : odd.length ? 'off' : 'ok', cls: 'th-drawer', id: 'th-drawer' });
  }

  const overview = {
    render() {
      const items = hubItems();
      const sel = items.find(x => x.id === S.hubSel) || items[0];
      const all = items.flatMap(x => x.st), nDiff = all.filter(s => s === 'diff').length, nMiss = all.filter(s => s === 'miss').length, nWait = all.filter(s => s === 'wait').length, nOk = all.filter(s => s === 'ok').length;
      let g = '';
      const rows = items.map(it => {
        const head = it.g !== g ? `<tr class="th-group"><th colspan="6" scope="colgroup">${(g = it.g)}</th></tr>` : '';
        const odd = it.st.some(s => s !== 'ok');
        return head + `<tr tabindex="0" class="th-row${it.id === sel.id ? ' sel' : ''}" data-hub="${it.id}"${it.id === sel.id ? ' aria-current="true"' : ''}` +
          h.ai(`${it.name}\n${it.kind}. ${it.what} ${TOOLS.map((t, i) => t + ': ' + WORDS[it.st[i]].toLowerCase()).join(', ')}.`, '', odd ? 'Sync this everywhere|Show the difference' : 'Show where it lives') + `>` +
          `<th scope="row"><span class="th-name">${esc(it.name)}</span><span class="th-sub">${esc(it.sub)}</span></th>` +
          it.st.map(s => `<td>${cell(s)}</td>`).join('') + `</tr>`;
      }).join('');
      const legend = `<span class="th-legend"><span>${cell('ok')}Installed</span><span>${cell('diff')}Differs</span><span>${cell('miss')}Missing</span><span>${cell('wait')}Needs approval</span></span>`;
      const matrix = `<table class="table th-table"><thead><tr><th><span class="sr-only">Item</span></th>${TOOLS.map(t => `<th>${t}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
      return h.pageHead('Plugins', `Your skills, MCP servers and instruction files, synced to 5 coding tools. ${andList([
          nDiff && plural(nDiff, 'copy differs', 'copies differ'),
          nMiss && `${nMiss} ${nMiss === 1 ? 'is' : 'are'} missing`,
          nWait && `${nWait} ${nWait === 1 ? 'needs' : 'need'} approval`]) || 'Everything matches the hub'}.`,
        h.button('Import from tools', { icon: 'arrow-down', attrs: 'data-th="import"' }) + h.button('Sync all', { variant: 'primary', icon: 'refresh', attrs: 'data-th="sync"' })) +
        `<div class="th-grid">` +
          h.panel('Hub', `${nOk} of ${all.length} in sync`, `${legend}<div class="th-scroll">${matrix}</div>`, { status: 'none', cls: 'th-hub' }) +
          `<aside class="th-side">${hubDrawer(sel)}</aside>` +
        `</div>`;
    },
    mount(el) {
      /* below 760px the drawer drops under the matrix: scroll it into view so the selection visibly lands */
      const showDrawer = () => { const m = document.getElementById('main-scroll'), d = document.getElementById('th-drawer');
        if (m && d && m.clientWidth <= 760) d.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' }); };
      const select = (id) => { S.hubSel = id; H.rerender(); showDrawer(); };
      const setCells = (it, fn) => { it.st.forEach((s, i) => { const v = fn(s, i); if (v) S.hubOverride[it.id + ':' + i] = v; }); };
      el.addEventListener('click', (e) => {
        const r = e.target.closest('tr[data-hub]');
        const b = e.target.closest('[data-th]');
        if (b) {
          const it = hubItems().find(x => x.id === (S.hubSel || HUB[0].id)) || hubItems()[0];
          const act = b.dataset.th, i = +b.dataset.i;
          const snap = JSON.stringify(S.hubOverride || {});
          const undo = { label: 'Undo', run: () => { S.hubOverride = JSON.parse(snap); onHub() && H.rerender(); } };
          if (act === 'sync') {
            let n = 0; const touched = new Set();
            hubItems().forEach(x => setCells(x, (s, j) => { if (s === 'diff' || s === 'miss') { n++; touched.add(TOOLS[j]); return 'ok'; } }));
            H.rerender();
            H.toast(n ? `Synced ${n} copies to ${[...touched].join(', ').replace(/, ([^,]*)$/, ' and $1')}` : 'Everything already matches the hub', n ? { action: undo } : undefined);
          } else if (act === 'import') {
            if (S.imported) { H.toast('No new items found in your tools'); return; }
            H.toast('Found 2 skills that aren’t in the hub: tdd-guard in Claude Code and notion-export in Cursor', {
              action: { label: 'Add both', run: () => { S.imported = true; S.hubSel = 'tdd-guard'; onHub() && H.rerender(); H.toast('Added 2 skills to the hub'); } } });
          } else if (act === 'push') { S.hubOverride[it.id + ':' + i] = 'ok'; H.rerender(); H.toast(`Pushed ${it.name} to ${TOOLS[i]}`, { action: undo }); }
          else if (act === 'keep') { setCells(it, (s, j) => j === i ? null : null); S.hubOverride[it.id + ':' + i] = 'ok'; H.rerender(); H.toast(`Kept the ${TOOLS[i]} version and copied it to the hub`, { action: undo }); }
          else if (act === 'install') { const names = []; setCells(it, (s, j) => { if (s === 'miss') { names.push(TOOLS[j]); return 'ok'; } }); H.rerender(); H.toast(`Installed ${it.name} in ${names.join(' and ')}`, { action: undo }); }
          else if (act === 'approve') approveMcp(() => onHub() && H.rerender());
          else if (act === 'ask') H.panel.ask(`What does ${it.name} do, and which agents use it?`, { title: it.name, context: it.what });
          return;
        }
        if (r && !e.target.closest('button')) select(r.dataset.hub);
      });
      el.addEventListener('keydown', (e) => {
        const r = e.target.closest && e.target.closest('tr[data-hub]');
        if (!r) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.hubSel = r.dataset.hub; H.rerender(); const n = document.querySelector(`tr[data-hub="${r.dataset.hub}"]`); n && n.focus({ preventScroll: true }); showDrawer(); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const all = [...el.querySelectorAll('tr[data-hub]')], k = all.indexOf(r) + (e.key === 'ArrowDown' ? 1 : -1);
          if (all[k]) { e.preventDefault(); all[k].focus(); }
        }
      });
    }
  };

  /* ================= shared bits for the list pages ================= */
  /* where an item stands across the 5 tools, in words: "All 5 tools", "Missing in Antigravity", "Waiting on you in Cursor" */
  function spread(st) {
    const by = (k) => st.map((s, i) => s === k ? TOOLS[i] : null).filter(Boolean);
    if (by('wait').length) return { tone: 'need', text: 'Waiting on you in ' + andList(by('wait')) };
    if (by('diff').length) return { tone: 'need', text: 'Differs in ' + andList(by('diff')) };
    const miss = by('miss');
    if (miss.length === 5) return { tone: 'sched', text: 'Not in any tool yet' };
    if (miss.length) return { tone: 'sched', text: `In ${5 - miss.length} of 5, missing in ${andList(miss)}` };
    return { tone: '', text: 'All 5 tools' };
  }
  /* the row click selects; Enter/Space too. sel is the state key */
  function selectable(el, attr, key, page) {
    const pick = (id) => { S[key] = id; H.rerender(); const n = document.querySelector(`[${attr}="${id}"]`); n && n.focus({ preventScroll: true }); };
    el.addEventListener('click', (e) => { const r = e.target.closest(`[${attr}]`); if (r && !e.target.closest('button') && onPage(page)) pick(r.getAttribute(attr)); });
    el.addEventListener('keydown', (e) => { const r = e.target.closest && e.target.closest(`[${attr}]`); if (r && (e.key === 'Enter' || e.key === ' ') && !e.target.closest('button')) { e.preventDefault(); pick(r.getAttribute(attr)); } });
  }

  /* ================= MCP servers ================= */
  const MCP_META = {
    obsidian: { tr: 'Local command', run: 'obsidian-mcp --vault ~/Helios/Vault', sec: null },
    gcal: { tr: 'Remote URL', run: 'Google Calendar remote server', sec: 'Google OAuth token' },
    gmail: { tr: 'Remote URL', run: 'Gmail remote server, drafts only', sec: 'Google OAuth token' },
    github: { tr: 'Remote URL', run: 'GitHub remote server', sec: 'GitHub token, repo scope' },
    files: { tr: 'Local command', run: 'mcp-files ~/Projects ~/Helios', sec: null },
    kiwix: { tr: 'Local command', run: 'kiwix-mcp --library ~/Kiwix', sec: null }
  };
  const mcpItems = () => hubItems().filter(x => x.kind === 'MCP server');
  const metaOf = (it) => MCP_META[it.id] || it.meta || {};

  function addMcpDialog() {
    H.openDialog({
      title: 'Add MCP server',
      text: 'Helios writes it into each tool’s own config. Secrets go in the macOS Keychain, never in a config file.',
      fields: `<label class="field"><span>Name</span><input class="input" name="name" autocomplete="off" placeholder="Strava, Linear"></label>` +
        `<div class="field"><span class="field-label" id="mcp-tr-l">How it runs</span><div class="seg" role="group" aria-labelledby="mcp-tr-l">` +
          `<button type="button" data-pick="tr" data-value="Local command" aria-pressed="true">Local command</button><button type="button" data-pick="tr" data-value="Remote URL" aria-pressed="false">Remote URL</button></div></div>` +
        `<label class="field"><span>Command or URL</span><input class="input" name="run" autocomplete="off" placeholder="npx strava-mcp"></label>` +
        `<label class="field"><span>Secret name</span><input class="input" name="sec" autocomplete="off" placeholder="Strava API token"><span class="hint">Optional. Helios asks for the value in a Keychain prompt.</span></label>` +
        `<div class="field"><span class="field-label" id="mcp-to-l">Install in</span><div class="chips" role="group" aria-labelledby="mcp-to-l">` +
          TOOLS.map((t, i) => `<button type="button" class="chip" data-tool="${i}" aria-pressed="true">${t}</button>`).join('') + `</div></div>`,
      submit: 'Add server',
      init(d) {
        d.addEventListener('click', (e) => { const c = e.target.closest('[data-tool]'); if (c) c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true')); });
      },
      onSubmit(form, d) {
        const name = form.querySelector('[name=name]').value.trim(), run = form.querySelector('[name=run]').value.trim();
        const sec = form.querySelector('[name=sec]').value.trim();
        const tr = (d.querySelector('[data-pick="tr"][aria-pressed="true"]') || {}).dataset.value || 'Local command';
        const on = [...d.querySelectorAll('[data-tool]')].map(b => b.getAttribute('aria-pressed') === 'true');
        if (!name) return 'Give the server a name.';
        if (!run) return tr === 'Remote URL' ? 'Add the server’s URL.' : 'Add the command that starts it.';
        if (mcpItems().some(x => x.name.toLowerCase() === name.toLowerCase())) return `You already have a server called ${name}.`;
        if (!on.some(Boolean)) return 'Pick at least one tool to install it in.';
        /* "a b" and "a-b" slug the same, so suffix until the id is free */
        const base = 'mcp-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), taken = new Set(hubItems().map(x => x.id));
        let id = base;
        for (let k = 2; taken.has(id); k++) id = base + '-' + k;
        (S.mcpAdded || (S.mcpAdded = [])).push({ g: 'MCP servers', id, name, sub: tr === 'Remote URL' ? 'Remote' : 'Local', kind: 'MCP server',
          st: on.map(x => x ? 'ok' : 'miss'), upd: 'Today', what: `Added by you. Runs ${run}.`, meta: { tr, run, sec: sec || null } });
        S.mcpSel = id;
        const n = on.filter(Boolean).length;
        H.toast(`Added ${name} to ${n === 5 ? 'all 5 tools' : plural(n, 'tool')}`, { action: { label: 'Undo', run: () => {
          S.mcpAdded = S.mcpAdded.filter(x => x.id !== id);
          const ov = S.hubOverride || {};
          Object.keys(ov).forEach(k => { if (k.startsWith(id + ':')) delete ov[k]; });
          onPage('mcp') && H.rerender(); } } });
        onPage('mcp') && H.rerender();
        return true;
      }
    });
  }

  const mcp = {
    render() {
      const items = mcpItems(), sel = items.find(x => x.id === S.mcpSel) || items[0];
      const nSec = items.filter(x => metaOf(x).sec).length;
      const rows = items.map(it => {
        const m = metaOf(it), sp = spread(it.st);
        return `<tr tabindex="0" class="pl-row${it.id === sel.id ? ' sel' : ''}" data-mcp="${esc(it.id)}"${it.id === sel.id ? ' aria-current="true"' : ''}` +
          h.ai(`${it.name} MCP server\n${m.tr}. ${it.what} ${sp.text}. ${m.sec ? m.sec + ' is in the Keychain.' : 'No secrets.'}`, '', 'Show where it lives|Test the connection') + `>` +
          `<td><span class="pl-name">${esc(it.name)}</span><span class="pl-sub">${esc(m.tr || '')}${m.sec ? ', secret in Keychain' : ''}</span></td>` +
          `<td>${h.pill(esc(sp.text), sp.tone)}</td></tr>`;
      }).join('');
      const table = `<table class="table pl-table"><thead><tr><th>Server</th><th>Tools</th></tr></thead><tbody>${rows}</tbody></table>`;
      const m = metaOf(sel), waits = sel.st.includes('wait');
      const detail = h.panel(esc(sel.name), esc(spread(sel.st).text), `<p class="th-what">${esc(sel.what)}</p>` +
        `<dl class="pl-kv"><dt>Runs as</dt><dd>${esc(m.tr || '')}</dd><dt>Starts with</dt><dd><code>${esc(m.run || '')}</code></dd>` +
        `<dt>Secrets</dt><dd>${m.sec ? esc(m.sec) + ', in the macOS Keychain' : 'None needed'}</dd><dt>Updated</dt><dd>${esc(sel.upd)}</dd></dl>` +
        `<div class="th-acts">${waits ? h.button(`Approve install in ${TOOLS[sel.st.indexOf('wait')]}`, { variant: 'primary', attrs: 'data-mc="approve"' }) : ''}` +
        h.button('Test the connection', { attrs: 'data-mc="test"' }) + `</div>` +
        `<h4 class="th-h4">Where each tool keeps it</h4><div class="th-where">` + TOOLS.map((t, i) =>
          `<div class="th-w"><div class="th-wt">${t}<span class="th-ws ${sel.st[i]}">${WORDS[sel.st[i]]}</span></div><code>${esc(MCP_PATHS[i])}</code></div>`).join('') + `</div>`,
        { status: waits ? 'you' : sel.st.every(s => s === 'ok') ? 'ok' : 'off', cls: 'th-drawer', ai: `${sel.name} MCP server\n${m.tr}. ${sel.what} ${spread(sel.st).text}.` });
      return h.pageHead('MCP servers', `${plural(items.length, 'server')} shared across your 5 coding tools. ${nSec} use secrets, all kept in the macOS Keychain.`,
        h.button('Add MCP server', { variant: 'primary', icon: 'plug', attrs: 'data-mc="add"' })) +
        `<div class="th-grid">${h.panel('Servers', plural(items.length, 'server'), `<div class="th-scroll">${table}</div>`, { status: 'none' })}<aside class="th-side">${detail}</aside></div>`;
    },
    mount(el) {
      selectable(el, 'data-mcp', 'mcpSel', 'mcp');
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-mc]'); if (!b) return;
        const it = mcpItems().find(x => x.id === S.mcpSel) || mcpItems()[0];
        if (b.dataset.mc === 'add') addMcpDialog();
        else if (b.dataset.mc === 'approve') approveMcp(() => onPage('mcp') && H.rerender());
        else if (b.dataset.mc === 'test') H.toast(`${it.name} answered in ${it.sub === 'Local' ? '40' : '310'} ms`);
      });
    }
  };

  /* ================= Skills ================= */
  /* source: yours, imported, or written by Hermes. Hermes has no skill marketplace: it only gets its own skills and hub skills you link to it */
  const SKILL_META = {
    'frontend-design': { src: 'imported', from: 'Anthropic skills', hermes: false },
    pdf: { src: 'imported', from: 'Anthropic skills', hermes: true },
    docx: { src: 'imported', from: 'Anthropic skills', hermes: false },
    'obsidian-notes': { src: 'yours', hermes: false },
    'resume-tailor': { src: 'yours', hermes: false },
    'etsy-seo': { src: 'yours', hermes: false },
    'race-plan': { src: 'yours', hermes: true },
    'tdd-guard': { src: 'imported', from: 'Claude Code', hermes: false },
    'notion-export': { src: 'imported', from: 'Cursor', hermes: false }
  };
  const HERMES_SKILLS = [
    { id: 'trail-conditions', name: 'trail-conditions', sub: 'v0.2', upd: 'Oct 21', what: 'Checks trail reports and the hourly forecast before a long run on the River loop.' },
    { id: 'arxiv-digest', name: 'arxiv-digest', sub: 'v0.1', upd: 'Oct 22', what: 'Summarizes new arXiv abstracts from the offline library on topics you follow.' }
  ];
  const SRC_WORD = { yours: 'Yours', imported: 'Imported', hermes: 'Hermes-written' };
  function skillItems() {
    const sh = S.hermesShared || {};
    const hub = hubItems().filter(x => x.kind === 'Skill').map(x => ({ ...x, ...(SKILL_META[x.id] || { src: x.src || 'yours', hermes: !!x.hermes }) }));
    const hm = HERMES_SKILLS.filter(x => !sh[x.id]).map(x => ({ ...x, kind: 'Skill', src: 'hermes', hermes: true, st: ['miss', 'miss', 'miss', 'miss', 'miss'] }));
    return hub.concat(hm);
  }
  /* the tools a skill is linked into, as one line */
  function linkedInto(it) {
    const tools = TOOLS.filter((t, i) => it.st[i] !== 'miss');
    const list = tools.length === 5 ? 'All 5 tools' : tools.length ? andList(tools) : '';
    return [list, it.hermes ? 'Hermes' : ''].filter(Boolean).join(', plus ') || 'Not linked yet';
  }

  const skills = {
    render() {
      const all = skillItems(), f = S.skillFilter || 'all';
      const items = f === 'all' ? all : all.filter(x => x.src === f);
      const count = (k) => all.filter(x => x.src === k).length;
      const chips = `<div class="chips pl-chips" role="group" aria-label="Filter by source">` +
        [['all', 'All', all.length], ['yours', 'Yours', count('yours')], ['imported', 'Imported', count('imported')], ['hermes', 'Hermes-written', count('hermes')]].map(([k, l, n]) =>
          `<button type="button" class="chip" data-sf="${k}" aria-pressed="${f === k}">${l} <span class="count">${n}</span></button>`).join('') + `</div>`;
      const rows = items.map(it => {
        const sp = spread(it.st);
        const act = it.src === 'hermes' && !it.shared ? h.button('Add to the hub', { size: 'sm', attrs: `data-share="${it.id}"` })
          : sp.tone === 'sched' && it.src !== 'hermes' ? h.button('Install everywhere', { size: 'sm', attrs: `data-inst="${it.id}"` }) : '';
        return `<tr tabindex="0"${h.ai(`${it.name} skill (SKILL.md), ${it.sub}\n${it.what} Source: ${SRC_WORD[it.src]}${it.from ? ' from ' + it.from : ''}. Linked into ${linkedInto(it)}.`, '', 'Show the SKILL.md|Which agents use it')}>` +
          `<td><span class="pl-name">${esc(it.name)}</span><span class="pl-sub">${esc(it.sub)}, ${esc(it.upd)}</span></td>` +
          `<td class="pl-what">${esc(it.what)}</td>` +
          `<td>${h.pill(SRC_WORD[it.src], 'tag')}</td>` +
          `<td class="pl-dim">${esc(linkedInto(it))}${sp.tone === 'need' ? `<span class="pl-sub ember">${esc(sp.text)}</span>` : ''}</td>` +
          `<td class="r">${act}</td></tr>`;
      }).join('');
      const body = items.length ? `<div class="th-scroll"><table class="table pl-table pl-skills"><thead><tr><th>Skill</th><th>What it does</th><th>Source</th><th>Linked into</th><th><span class="sr-only">Action</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : h.empty('No skills from this source yet.', h.button('Show all skills', { attrs: 'data-sf="all"' }));
      return h.pageHead('Skills', `${plural(all.length, 'SKILL.md skill')}. Hermes only gets the skills it wrote and the hub skills you link to it, never a marketplace.`,
        h.button('Import from tools', { icon: 'arrow-down', attrs: 'data-sk="import"' })) +
        chips + h.panel('Skills', plural(items.length, 'skill'), body, { status: 'none' });
    },
    mount(el) {
      el.addEventListener('click', (e) => {
        const f = e.target.closest('[data-sf]'), sh = e.target.closest('[data-share]'), ins = e.target.closest('[data-inst]'), imp = e.target.closest('[data-sk="import"]');
        if (f) { S.skillFilter = f.dataset.sf; H.rerender(); }
        else if (sh) {
          const id = sh.dataset.share; (S.hermesShared || (S.hermesShared = {}))[id] = true; H.rerender();
          H.toast(`Added ${id} to the hub and linked it into all 5 tools`, { action: { label: 'Undo', run: () => { delete S.hermesShared[id]; onPage('skills') && H.rerender(); } } });
        } else if (ins) {
          const id = ins.dataset.inst, it = hubItems().find(x => x.id === id), ov = S.hubOverride || (S.hubOverride = {}), names = [];
          it.st.forEach((s, i) => { if (s === 'miss') { ov[id + ':' + i] = 'ok'; names.push(TOOLS[i]); } });
          H.rerender();
          H.toast(`Installed ${it.name} in ${andList(names)}`, { action: { label: 'Undo', run: () => { names.forEach(n => delete ov[id + ':' + TOOLS.indexOf(n)]); onPage('skills') && H.rerender(); } } });
        } else if (imp) {
          if (S.imported) { H.toast('No new skills found in your tools'); return; }
          S.imported = true; H.rerender(); H.toast('Imported 2 skills: tdd-guard from Claude Code and notion-export from Cursor');
        }
      });
    }
  };

  /* ================= Tools Helios can call ================= */
  const AGENT_TOOLS = [
    { id: 'claude', name: 'Claude Code', kind: 'Coding agent CLI', auth: 'Subscription', authSub: 'Claude Max, signed in', ver: '2.1.14', realm: 'Photography repo', agent: 'Builder', page: 'tool-claude' },
    { id: 'codex', name: 'Codex', kind: 'Coding agent CLI', auth: 'Subscription', authSub: 'ChatGPT Pro, signed in', ver: '0.47.0', realm: 'Job applications', agent: 'Recruiter', page: 'tool-codex' },
    { id: 'opencode', name: 'OpenCode', kind: 'Coding agent CLI', auth: 'No account', authSub: 'Uses local models on the Studio', ver: '0.15.2', realm: 'Helios repo', agent: 'Sketch', page: 'tool-opencode' },
    { id: 'coder', name: 'Local coder', kind: 'Helios Coder 80B', auth: 'No account', authSub: 'Runs on the model server', ver: 'Oct 12 build', realm: 'Offline builds', agent: 'any agent when offline' },
    { id: 'hermes', name: 'Hermes', kind: 'Nous Research Hermes Agent', auth: 'No account', authSub: 'Sandboxed, local model', ver: '0.9.2', realm: 'Its own building in Agent city', agent: 'Hermes' }
  ];
  const tools = {
    render() {
      const rows = AGENT_TOOLS.map(t => `<tr tabindex="0"${h.ai(`${t.name}, ${t.kind}\nSign-in: ${t.auth} (${t.authSub}). Version ${t.ver}. Default realm: ${t.realm}, used by ${t.agent}.`, '', 'Check for updates|Change the default realm')}>` +
        `<td><span class="pl-name">${t.page ? `<a href="#/plugins/${t.page}">${esc(t.name)}</a>` : esc(t.name)}</span><span class="pl-sub">${esc(t.kind)}</span></td>` +
        `<td>${h.pill(esc(t.auth), t.auth === 'Subscription' ? '' : 'sched')}<span class="pl-sub">${esc(t.authSub)}</span></td>` +
        `<td class="num">${esc(t.ver)}</td>` +
        `<td><span class="pl-name pl-n4">${esc(t.realm)}</span><span class="pl-sub">Used by ${esc(t.agent)}</span></td></tr>`).join('');
      return h.pageHead('Tools', `${plural(AGENT_TOOLS.length, 'tool')} Helios can hand work to. Agents use their default realm unless you brief them otherwise.`,
        h.button('Check for updates', { icon: 'refresh', attrs: 'data-tl="upd"' })) +
        h.panel('Callable tools', 'All ready', `<div class="th-scroll"><table class="table pl-table"><thead><tr><th>Tool</th><th>Sign-in</th><th class="r">Version</th><th>Default realm</th></tr></thead><tbody>${rows}</tbody></table></div>`,
          { status: 'ok', foot: 'Cursor and Antigravity are editors you drive yourself. Helios keeps their plugins in sync but doesn’t call them.' });
    },
    mount(el) {
      el.addEventListener('click', (e) => { if (e.target.closest('[data-tl="upd"]')) H.toast('All 5 tools are on their latest version'); });
    }
  };

  /* ================= Instructions: the hub copy, and how each tool's copy differs ================= */
  const INSTR_TEXT = {
    'agents-md': '# Global instructions\n\n## Git\nStage changes with git add. Never commit or push;\nDaniel reviews and commits himself.\n\n## Deploys\nAsk before any production deploy. Previews are fine.\n\n## Copy\nWrite UI copy in sentence case.',
    'helios-md': '# Helios\n\nFollow DESIGN.md: the Flight deck system.\nNever edit the orb drawing code in shell/20-orb.js.\nSections plug in through Helios.addViews.',
    'print-md': '# Photography Business\n\nStatic portfolio on Vercel with a client booking enquiry form.\nPreview deploys only until Daniel says ship.'
  };
  /* the tool being compared: your pick for this file, else the first that differs, else Claude Code */
  const toolFor = (f) => S.instrTool && S.instrTool.id === f.id ? S.instrTool.i : Math.max(0, f.st.indexOf('diff'));
  const instructions = {
    render() {
      const files = hubItems().filter(x => x.kind === 'Instruction file');
      const sel = files.find(x => x.id === S.instrSel) || files[0];
      const ti = toolFor(sel);
      /* unsaved edits (instrDraft) survive switching files; Save moves them into instrEdit */
      const draft = (S.instrDraft || {})[sel.id];
      const text = draft != null ? draft : (S.instrEdit || {})[sel.id] || INSTR_TEXT[sel.id] || '';
      const list = `<div class="rows">` + files.map(f => { const sp = spread(f.st);
        return `<div class="row click${f.id === sel.id ? ' sel' : ''}" tabindex="0" data-ins="${f.id}"${f.id === sel.id ? ' aria-current="true"' : ''}${h.ai(`${f.name}, ${f.sub}\n${f.what} ${sp.text}.`, 'note')}>` +
          `<span class="row-main"><span class="row-title">${esc(f.name)}</span><span class="row-meta">${esc(f.sub)}</span></span>` +
          `<span class="row-trail">${sp.tone === 'need' ? h.pill('Differs', 'need') : `<span class="dot ok"></span>`}</span></div>`; }).join('') + `</div>`;
      const seg = `<div class="seg" role="group" aria-label="Compare with">` + TOOLS.map((t, i) => `<button type="button" data-it="${i}" aria-pressed="${i === ti}">${t}</button>`).join('') + `</div>`;
      const cmp = sel.st[ti] === 'diff' && sel.diff
        ? `<p class="pl-dim pl-cmp">${esc(TOOLS[ti])} keeps an older copy at <code>${esc(sel.paths[ti])}</code>.</p>` + diffPre(sel.diff[1], `${sel.name}: hub against ${TOOLS[ti]}`) +
          `<div class="th-acts pl-row-acts">${h.button(`Push hub version to ${TOOLS[ti]}`, { variant: 'primary', attrs: `data-in="push"` })}${h.button(`Keep the ${TOOLS[ti]} version`, { attrs: 'data-in="keep"' })}</div>`
        : `<p class="th-ok pl-cmp"><span class="dot ok"></span>${esc(TOOLS[ti])}’s copy at <code>${esc(sel.paths[ti])}</code> matches the hub.</p>`;
      return h.pageHead('Instructions', 'The AGENTS.md and CLAUDE.md files every coding tool reads. Edit the hub copy here and Helios writes it into each tool’s format.') +
        `<div class="pl-ins">` + h.panel('Files', plural(files.length, 'file'), list, { status: 'none' }) +
        `<div class="stack">` + h.panel(esc(sel.sub), `Hub copy, updated ${esc(sel.upd)}`,
          `<label class="sr-only" for="pl-ed">${esc(sel.sub)}</label><textarea id="pl-ed" data-file="${sel.id}" class="input pl-editor" spellcheck="false" rows="${text.split('\n').length + 1}"${h.ai(`${sel.sub} hub copy\n${text}`, 'note')}>${esc(text)}</textarea>` +
          `<div class="pl-row-acts">${h.button('Save and sync to 5 tools', { variant: 'primary', attrs: 'data-in="save"' })}${h.button('Ask Helios to tighten it', { variant: 'ai', attrs: 'data-in="ask"' })}</div>`, { status: 'none' }) +
        h.panel('Each tool’s copy', esc(spread(sel.st).text), seg + cmp, { status: sel.st.includes('diff') ? 'you' : 'ok' }) + `</div></div>`;
    },
    mount(el) {
      selectable(el, 'data-ins', 'instrSel', 'instructions');
      el.addEventListener('input', (e) => { if (e.target.id === 'pl-ed') (S.instrDraft || (S.instrDraft = {}))[e.target.dataset.file] = e.target.value; });
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-it]'); if (t) { S.instrTool = { id: S.instrSel || 'agents-md', i: +t.dataset.it }; H.rerender(); return; }
        const b = e.target.closest('[data-in]'); if (!b) return;
        const files = hubItems().filter(x => x.kind === 'Instruction file'), sel = files.find(x => x.id === S.instrSel) || files[0];
        const ti = toolFor(sel), ov = S.hubOverride || (S.hubOverride = {});
        const undo = (k) => ({ label: 'Undo', run: () => { delete ov[k]; onPage('instructions') && H.rerender(); } });
        if (b.dataset.in === 'save') { (S.instrEdit || (S.instrEdit = {}))[sel.id] = el.querySelector('#pl-ed').value; delete (S.instrDraft || {})[sel.id]; H.toast(`Saved ${sel.sub} and synced it to 5 tools`); }
        else if (b.dataset.in === 'push') { ov[sel.id + ':' + ti] = 'ok'; H.rerender(); H.toast(`Pushed ${sel.sub} to ${TOOLS[ti]}`, { action: undo(sel.id + ':' + ti) }); }
        else if (b.dataset.in === 'keep') { ov[sel.id + ':' + ti] = 'ok'; H.rerender(); H.toast(`Kept the ${TOOLS[ti]} version and copied it to the hub`, { action: undo(sel.id + ':' + ti) }); }
        else if (b.dataset.in === 'ask') H.panel.ask(`Tighten ${sel.sub} without changing the rules`, { title: sel.sub, context: el.querySelector('#pl-ed').value });
      });
    }
  };

  /* ================= one coding tool: everything installed there ================= */
  const TOOL_SETUP = [
    { id: 'claude', cfg: '~/.claude.json', skills: '~/.claude/skills/', instr: '~/.claude/CLAUDE.md', auth: 'Subscription (Claude Max)', ver: '2.1.14' },
    { id: 'codex', cfg: '~/.codex/config.toml', skills: '~/.codex/skills/', instr: '~/.codex/AGENTS.md', auth: 'Subscription (ChatGPT Pro)', ver: '0.47.0' },
    { id: 'cursor', cfg: '~/.cursor/mcp.json', skills: '~/.cursor/skills/', instr: '~/.cursor/rules/', auth: 'Cursor Pro, signed in the app', ver: '1.9' },
    { id: 'antigravity', cfg: '~/.gemini/settings.json', skills: '~/.gemini/skills/', instr: '~/.gemini/GEMINI.md', auth: 'Google account, signed in the app', ver: '1.2' },
    { id: 'opencode', cfg: '~/.config/opencode/opencode.json', skills: '~/.config/opencode/skills/', instr: '~/.config/opencode/AGENTS.md', auth: 'No account, local models', ver: '0.15.2' }
  ];
  function toolView(i) {
    const T = TOOLS[i], cfg = TOOL_SETUP[i], page = 'tool-' + cfg.id;
    return {
      render() {
        const items = hubItems(), n = (k) => items.filter(x => x.st[i] === k).length;
        let g = '';
        const rows = items.map(it => {
          const s = it.st[i], head = it.g !== g ? `<tr class="th-group"><th colspan="3" scope="colgroup">${(g = it.g)}</th></tr>` : '';
          return head + `<tr tabindex="0"${h.ai(`${it.name} in ${T}\n${it.kind}: ${WORDS[s]}. Kept at ${pathsOf(it)[i]}.`, '', s === 'ok' ? 'Show the file' : 'Fix it in ' + T)}>` +
            `<th scope="row"><span class="th-name">${esc(it.name)}</span><span class="th-sub">${esc(it.sub)}</span></th>` +
            `<td class="pl-path"><code>${esc(pathsOf(it)[i])}</code></td>` +
            `<td class="pl-st"><span class="th-ws ${s}">${cell(s)}${s === 'ok' ? 'Installed' : WORDS[s]}</span></td></tr>`;
        }).join('');
        const off = n('diff') + n('miss');
        const odd = andList([n('diff') && n('diff') + ' differ' + (n('diff') === 1 ? 's' : ''), n('miss') && n('miss') + ' missing', n('wait') && n('wait') + ' waiting on you']);
        const status = `${n('ok')} of ${items.length} in sync` + (odd ? ', ' + odd : '') + '.';
        const waiting = items.filter(x => x.st[i] === 'wait');
        const kv = `<dl class="pl-kv"><dt>MCP config</dt><dd><code>${esc(cfg.cfg)}</code></dd><dt>Skills</dt><dd><code>${esc(cfg.skills)}</code></dd>` +
          `<dt>Instructions</dt><dd><code>${esc(cfg.instr)}</code></dd><dt>Sign-in</dt><dd>${esc(cfg.auth)}</dd><dt>Version</dt><dd class="num">${esc(cfg.ver)}</dd></dl>`;
        return h.pageHead(esc(T), `Everything the hub installs in ${esc(T)}. ${status}`,
          (waiting.length ? h.button(`Approve ${esc(andList(waiting.map(x => x.name)))} install`, { variant: 'primary', attrs: 'data-tv="approve"' }) : '') + h.button(`Sync ${T} to the hub`, { variant: off ? 'primary' : 'quiet', icon: 'refresh', attrs: 'data-tv="sync"' })) +
          `<div class="th-grid">` + h.panel('Installed here', `${n('ok')} of ${items.length}`, `<div class="th-scroll"><table class="table th-table pl-tool"><thead class="sr-only"><tr><th>Item</th><th>Path</th><th>State</th></tr></thead><tbody>${rows}</tbody></table></div>`, { status: 'none' }) +
          `<aside class="th-side">` + h.panel('Setup', 'Config path', kv, { status: 'ok', ai: `${T} setup\nConfig at ${cfg.cfg}. ${cfg.auth}. Version ${cfg.ver}.` }) + `</aside></div>`;
      },
      mount(el) {
        el.addEventListener('click', (e) => {
          if (e.target.closest('[data-tv="approve"]')) { approveMcp(() => onPage(page) && H.rerender()); return; }
          if (!e.target.closest('[data-tv="sync"]')) return;
          const ov = S.hubOverride || (S.hubOverride = {}), keys = [];
          hubItems().forEach(it => { if (it.st[i] === 'diff' || it.st[i] === 'miss') { ov[it.id + ':' + i] = 'ok'; keys.push(it.id + ':' + i); } });
          if (!keys.length) { H.toast(`${T} already matches the hub`); return; }
          H.rerender();
          H.toast(`Synced ${plural(keys.length, 'item')} to ${T}`, { action: { label: 'Undo', run: () => { keys.forEach(k => delete ov[k]); onPage(page) && H.rerender(); } } });
        });
      }
    };
  }
  const perTool = {};
  TOOL_SETUP.forEach((t, i) => { perTool['tool-' + t.id] = toolView(i); });

  H.addViews('plugins', Object.assign({ overview, mcp, skills, tools, instructions }, perTool));
})();
