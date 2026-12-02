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
  const MCP_PATHS = ['~/.claude.json', '~/.codex/config.toml', '~/.cursor/mcp.json', '~/.gemini/antigravity/mcp_config.json', '~/.config/opencode/opencode.json'];
  const skillPaths = (n) => [`~/.claude/skills/${n}/`, `~/.codex/skills/${n}/`, `~/.cursor/skills/${n}/`, `~/.gemini/skills/${n}/`, `~/.config/opencode/skills/${n}/`];
  const HUB = H.data.collection('tools', H.fixtures.tools);
  const FOUND = [
    { g: 'Skills', id: 'tdd-guard', name: 'tdd-guard', sub: 'v0.3', kind: 'Skill', st: ['ok', 'miss', 'miss', 'miss', 'miss'], upd: 'Today', what: 'Found in Claude Code. Makes the agent write a failing test before the fix.' },
    { g: 'Skills', id: 'notion-export', name: 'notion-export', sub: 'v1.0', kind: 'Skill', st: ['miss', 'miss', 'ok', 'miss', 'miss'], upd: 'Today', what: 'Found in Cursor. Exports Notion pages to Markdown for the vault.' }
  ];
  const WORDS = { ok: 'Installed', diff: 'Differs from hub', miss: 'Missing', wait: 'Waiting on you', off: 'Not there' };
  function hubItems() {
    /* Hermes-written skills you added to the hub sync to all 5 tools like any hub skill (sample mode only) */
    const shared = H.live ? [] : HERMES_SKILLS.filter(x => (S.hermesShared || {})[x.id]).map(x => ({ ...x, g: 'Skills', kind: 'Skill', src: 'hermes', hermes: true, shared: true, st: ['ok', 'ok', 'ok', 'ok', 'ok'] }));
    const list = HUB.concat(!H.live && S.imported ? FOUND : [], shared, H.live ? [] : (S.mcpAdded || []));
    /* keep each group together so the matrix shows one Skills heading (stable sort) */
    const G = ['Instruction files', 'Skills', 'MCP servers'];
    list.sort((x, y) => G.indexOf(x.g) - G.indexOf(y.g));
    const ov = S.hubOverride || (S.hubOverride = {});
    return list.map(it => ({ ...it, st: it.st.map((s, i) => ov[it.id + ':' + i] || (s === 'wait' && S.mcpApproved ? 'ok' : s)) }));
  }
  const instrFiles = () => hubItems().filter(x => x.kind === 'Instruction file' || x.kind === 'Instructions');
  const pathsOf = (it) => it.paths || (it.kind === 'Skill' ? skillPaths(it.name) : MCP_PATHS);
  const cell = (s) => s === 'ok' ? `<span class="th-c ok">${ic('check', 's16')}<span class="sr-only">Installed</span></span>`
    : `<span class="th-c ${s}"><i></i><span class="sr-only">${WORDS[s]}</span></span>`;
  /* rows show a word only when it isn't nominal: the trailing value is the one signal */
  const stateWord = (s) => s === 'ok' ? '' : `<span class="${s === 'diff' || s === 'wait' ? 'pl-need' : 'pl-dim'}">${WORDS[s]}</span>`;
  const trailOf = (sp) => `<span class="${sp.tone === 'need' ? 'pl-need' : 'pl-dim'}">${esc(sp.text)}</span>`;

  /* a +/- diff as source code (the one place monospace belongs). lines: [[mark, text]] */
  const diffPre = (lines, label) => `<pre class="cx-code th-diff" tabindex="0"${h.ai(`${label}\n${lines.map(l => l.join(' ')).join('\n')}`, 'note')}>` +
    lines.map(([m, l]) => `<span class="ln ${m === '+' ? 'add' : m === '-' ? 'del' : ''}"><span class="gut">${m === ' ' ? '' : m === '-' ? '−' : '+'}</span><span class="tx">${esc(l)}</span></span>`).join('') + `</pre>`;

  function hubDrawer(it) {
    const odd = it.st.map((s, i) => [s, i]).filter(([s]) => s !== 'ok');
    const where = TOOLS.map((t, i) => h.lrow(t, `<code>${esc(pathsOf(it)[i])}</code>`, stateWord(it.st[i]))).join('');
    let block = '', acts = '';
    const d = odd.find(([s]) => s === 'diff');
    if (it.outside) acts = h.button('Add to the hub', { attrs: 'data-th="adopt"' });
    else if (d && it.diff) {
      block = `<p class="pl-dim">Difference in ${TOOLS[d[1]]}. Hub, updated ${esc(it.upd)}, against the ${esc(it.diff[0])}.</p>` +
        diffPre(it.diff[1], `${it.name} difference in ${TOOLS[d[1]]}`);
      acts = h.button(`Push hub version to ${TOOLS[d[1]]}`, { attrs: `data-th="push" data-i="${d[1]}"` }) +
        h.button(`Keep the ${TOOLS[d[1]]} version`, { attrs: `data-th="keep" data-i="${d[1]}"` });
    } else if (odd.length) {
      const [s, i] = odd[0];
      acts = s === 'wait'
        ? h.button(`Approve install in ${TOOLS[i]}`, { variant: 'primary', attrs: `data-th="approve"` })
        : h.button(`Install in ${odd.map(([, j]) => TOOLS[j]).join(' and ')}`, { attrs: `data-th="install"` });
    } else acts = `<p class="pl-dim">In sync with all 5 tools.</p>` + h.button('Ask Helios about it', { variant: 'ghost', attrs: 'data-th="ask"' });
    const where2 = (s) => { const t = odd.filter(([x]) => x === s).map(([, i]) => TOOLS[i]); return t.length > 2 ? t.length + ' tools' : andList(t); };
    const meta = it.outside ? spread(it.st).text : odd.some(([s]) => s === 'diff') ? 'Differs in ' + where2('diff') : odd.some(([s]) => s === 'wait') ? 'Waiting on you'
      : odd.length ? 'Missing in ' + where2('miss') : 'In sync';
    return h.group(esc(it.name), `<div class="pl-pad"><p class="th-what">${esc(it.what)}</p><p class="pl-dim">${esc(it.kind)}, ${esc(it.sub)}, updated in the hub ${esc(it.upd)}</p>` +
      `${block}<div class="pl-acts">${acts}</div></div>`, { sub: esc(meta), id: 'th-drawer' }) +
      h.group('Where each tool keeps it', where);
  }

  /* ---------- live: the brain's tool hub (plan, then one install approval, then the tools are written) ---------- */
  const IDS = ['claude', 'codex', 'cursor', 'antigravity', 'opencode'];
  const itemOf = (rec) => rec.id.startsWith('mcp:') ? rec.id.slice(4) : rec.id;
  const brain = (path, body, extra) => fetch(path, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
    headers: Object.assign({ 'content-type': 'application/json' }, H.auth.headers(), extra || {}), body: body ? JSON.stringify(body) : undefined })
    .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Helios answered ' + r.status); return j; });
  async function liveSync(pick, label) {
    let plan;
    try { plan = await brain('/api/hub/plan'); } catch (e) { H.toast(e.message); return; }
    const changes = plan.changes.filter(pick);
    if (!changes.length) { H.toast('Everything already matches the hub'); return; }
    const lines = changes.flatMap(c => c.diff.split('\n').map(l => [l.startsWith('+ ') ? '+' : l.startsWith('- ') ? '-' : ' ', l.replace(/^[+-] /, '')]));
    H.openDialog({ title: label, text: `${plural(changes.length, 'change')} to ${andList([...new Set(changes.map(c => TOOLS[IDS.indexOf(c.tool)]))])}. Review it, then approve.`,
      fields: diffPre(lines, label), submit: 'Approve and sync', onSubmit() {
        (async () => {
          try {
            const desktop = window.heliosDesktop && window.heliosDesktop.approve;
            const stepUp = desktop ? null : await H.auth.stepUp(); // first, while the tap still counts
            const { approvalId } = await brain('/api/hub/apply', { items: changes.map(c => c.key) });
            if (desktop) { const r = await window.heliosDesktop.approve(approvalId, 'approve'); if (!r.ok) { H.toast(r.cancelled ? 'Not approved. Nothing changed in your tools.' : r.error); return; } }
            else await brain(`/api/approvals/${encodeURIComponent(approvalId)}`, { decision: 'approve' }, { 'X-Helios-StepUp': stepUp });
            H.toast(`Approved. Syncing ${plural(changes.length, 'change')}`);
          } catch (e) { H.toast(e && e.name === 'NotAllowedError' ? 'The passkey check was cancelled. Nothing changed in your tools.' : (e && e.message) || 'Couldn’t sync'); }
        })();
        return true;
      } });
  }
  async function liveImport() {
    try {
      const r = await brain('/api/hub/import', {});
      H.toast(r.added.length ? `Added ${plural(r.added.length, 'item')} to the hub${r.differ.length ? `. ${andList(r.differ)} differ between tools and stay where they are` : ''}`
        : r.differ.length ? `Nothing new. ${andList(r.differ)} differ between tools and stay where they are` : 'No new items found in your tools');
    } catch (e) { H.toast(e.message); }
  }

  /* Claude plugins' skills and MCP servers that aren't in the hub: pick which to add (the brain only reads plugin files) */
  async function livePlugins() {
    let plan;
    try { plan = await brain('/api/hub/plan'); } catch (e) { H.toast(e.message); return; }
    const from = (plan.plugins || {}).claude || {}, open = new Set((plan.onlyIn || {}).claude || []);
    const keys = Object.keys(from).filter(k => open.has(k));
    if (!keys.length) { H.toast(Object.keys(from).length ? 'Everything from your Claude plugins is already in the hub' : 'No Claude plugins found'); return; }
    const by = {};
    keys.forEach(k => (by[from[k]] = by[from[k]] || []).push(k));
    const fields = `<div class="th-plug">` + Object.keys(by).sort().map(p => `<fieldset><legend>${esc(p)}</legend>` + by[p].sort().map(k =>
      `<label class="check"><input type="checkbox" name="item" value="${esc(k)}"><span class="check-box">${ic('check')}</span><span class="check-text">${esc(k.replace(/^skill:/, ''))} <span class="muted">${k.startsWith('skill:') ? 'Skill' : 'MCP server'}</span></span></label>`).join('') + `</fieldset>`).join('') + `</div>`;
    H.openDialog({ title: 'Add from Claude plugins', text: `${plural(keys.length, 'item')} from ${plural(Object.keys(by).length, 'plugin')} aren’t in the hub yet. Added items sync to your other tools after you approve.`,
      fields, submit: 'Add to hub', onSubmit(form) {
        const items = [...form.querySelectorAll('[name="item"]:checked')].map(x => x.value);
        if (!items.length) return 'Pick at least one item';
        brain('/api/hub/import', { items }).then(r => H.toast(r.added.length ? `Added ${plural(r.added.length, 'item')} to the hub` : `Nothing added. ${andList(r.differ)} differ between tools`), e => H.toast(e.message));
        return true;
      } });
  }

  /* an item only a tool has (its own, or a Claude plugin's): copy it into the hub, then it syncs like the rest */
  const adopt = (it) => brain('/api/hub/import', { items: [itemOf(it)] })
    .then(r => H.toast(r.added.length ? `Added ${it.name} to the hub` : `${it.name} differs between tools, so it stays where it is`), e => H.toast(e.message));

  const overview = {
    live: true,
    render() {
      const items = hubItems();
      if (!items.length) return h.pageHead('Plugins', 'Your skills, MCP servers and instruction files, synced to 5 coding tools.') + h.empty('Nothing in the hub yet. Import the skills, MCP servers and instruction files your coding tools already have.', h.button('Import from tools', { icon: 'arrow-down', attrs: 'data-th="import"' }) + (H.live ? h.button('Add from plugins', { attrs: 'data-th="plugins"' }) : ''));
      const sel = items.find(x => x.id === S.hubSel) || items[0];
      const all = items.filter(x => !x.outside).flatMap(x => x.st), nDiff = all.filter(s => s === 'diff').length, nMiss = all.filter(s => s === 'miss').length, nWait = all.filter(s => s === 'wait').length, nOk = all.filter(s => s === 'ok').length;
      let g = '';
      const rows = items.map(it => {
        const head = it.g !== g ? `<tr class="th-group"><th colspan="6" scope="colgroup">${esc(g = it.g)}</th></tr>` : '';
        const odd = it.st.some(s => s !== 'ok');
        return head + `<tr tabindex="0" class="th-row${it.id === sel.id ? ' sel' : ''}" data-hub="${esc(it.id)}"${it.id === sel.id ? ' aria-current="true"' : ''}` +
          h.ai(`${it.name}\n${it.kind}. ${it.what} ${TOOLS.map((t, i) => t + ': ' + WORDS[it.st[i]].toLowerCase()).join(', ')}.`, '', odd ? 'Sync this everywhere|Show the difference' : 'Show where it lives') + `>` +
          `<th scope="row"><span class="th-name">${esc(it.name)}</span><span class="th-sub">${esc(it.sub)}</span></th>` +
          it.st.map(s => `<td>${cell(s)}</td>`).join('') + `</tr>`;
      }).join('');
      const legend = `<span class="th-legend"><span>${cell('ok')}Installed</span><span>${cell('diff')}Differs</span><span>${cell('miss')}Missing</span><span>${cell('wait')}Needs approval</span><span>${cell('off')}Not in the hub</span></span>`;
      const matrix = `<table class="table th-table"><thead><tr><th><span class="sr-only">Item</span></th>${TOOLS.map(t => `<th>${t}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
      const tile = ic => `<span class="pl-tile">${H.icon(ic, 's16')}</span>`;
      const synced = items.filter(x => !x.outside);
      const toolRows = TOOL_SETUP.map((t, i) => { const n = synced.filter(x => x.st[i] === 'ok').length;
        return h.lrow(TOOLS[i], `Config at ${esc(t.cfg)}`, synced.length && n === synced.length ? h.badge('In sync', 'go') : h.badge(`${n} of ${synced.length} in sync`, '', 'num'), { href: `#/plugins/tool-${t.id}`, lead: tile('terminal') }); }).join('');
      const pages = h.group('', [
        h.lrow('MCP servers', 'Shared across your 5 coding tools', `<span class="pl-dim">${plural(mcpItems().length, 'server')}</span>`, { href: '#/plugins/mcp', lead: tile('database') }),
        h.lrow('Skills', 'Written by you, imported, or by Hermes', `<span class="pl-dim">${plural(skillItems().length, 'skill')}</span>`, { href: '#/plugins/skills', lead: tile('book') }),
        h.lrow('Tools', 'Agents Helios can hand work to', `<span class="pl-dim">${plural((H.live ? LIVE_TOOLS : AGENT_TOOLS).length, 'tool')}</span>`, { href: '#/plugins/tools', lead: tile('tools') }),
        h.lrow('Instructions', 'The AGENTS.md and CLAUDE.md files every tool reads', `<span class="pl-dim">${plural(instrFiles().length, 'file')}</span>`, { href: '#/plugins/instructions', lead: tile('note') })
      ].join(''));
      return h.pageHead('Plugins', `Your skills, MCP servers and instruction files, synced to 5 coding tools. ${andList([
          nDiff && plural(nDiff, 'copy differs', 'copies differ'),
          nMiss && `${nMiss} ${nMiss === 1 ? 'is' : 'are'} missing`,
          nWait && `${nWait} ${nWait === 1 ? 'needs' : 'need'} approval`]) || 'Everything matches the hub'}.`,
        h.button('Import from tools', { icon: 'arrow-down', attrs: 'data-th="import"' }) + (H.live ? h.button('Add from plugins', { attrs: 'data-th="plugins"' }) : '') +
        h.button('Sync all', { variant: (nDiff || nMiss) && !nWait ? 'primary' : 'quiet', icon: 'refresh', attrs: 'data-th="sync"' })) +
        '<div class="u-col">' + pages + h.group('Coding tools', toolRows) +
        h.group('Hub', `<div class="pl-pad">${legend}</div><div class="th-scroll">${matrix}</div>`, { sub: `${nOk} of ${all.length} in sync` }) +
        hubDrawer(sel) + '</div>';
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
          const it = hubItems().find(x => x.id === (S.hubSel || (HUB[0] && HUB[0].id))) || hubItems()[0];
          const act = b.dataset.th, i = +b.dataset.i;
          if (H.live) {
            if (act === 'sync') liveSync(() => true, 'Sync all');
            else if (act === 'import') liveImport();
            else if (act === 'plugins') livePlugins();
            else if (act === 'adopt') adopt(it);
            else if (act === 'install' || act === 'push') liveSync(c => c.item === itemOf(it) && (act === 'install' || c.tool === IDS[i]), `Sync ${it.name}`);
            else if (act === 'approve') H.navigate('briefing', 'jobs');
            else if (act === 'ask') H.panel.ask(`What does ${it.name} do, and which agents use it?`, { title: it.name, context: it.what });
            return;
          }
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
          else if (act === 'keep') { S.hubOverride[it.id + ':' + i] = 'ok'; H.rerender(); H.toast(`Kept the ${TOOLS[i]} version and copied it to the hub`, { action: undo }); }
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
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.hubSel = r.dataset.hub; H.rerender(); const n = document.querySelector(`tr[data-hub="${CSS.escape(r.dataset.hub)}"]`); n && n.focus({ preventScroll: true }); showDrawer(); }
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
    if (by('off').length) return { tone: 'sched', text: `Only in ${andList(by('ok'))}, not in the hub` };
    if (by('wait').length) return { tone: 'need', text: 'Waiting on you in ' + andList(by('wait')) };
    if (by('diff').length) return { tone: 'need', text: 'Differs in ' + andList(by('diff')) };
    const miss = by('miss');
    if (miss.length === 5) return { tone: 'sched', text: 'Not in any tool yet' };
    if (miss.length) return { tone: 'sched', text: `In ${5 - miss.length} of 5, missing in ${andList(miss)}` };
    return { tone: '', text: 'All 5 tools' };
  }
  const plate = H.plate;
  /* the row click selects; Enter/Space too. sel is the state key */
  function selectable(el, attr, key, page) {
    const pick = (id) => { S[key] = id; H.rerender(); const n = document.querySelector(`[${attr}="${CSS.escape(id)}"]`); n && n.focus({ preventScroll: true }); };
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
  const metaOf = (it) => {
    const m = MCP_META[it.id] || it.meta || {};
    return {
      tr: m.tr || (it.sub === 'Remote' ? 'Remote URL' : it.sub === 'Local' ? 'Local command' : ''),
      run: m.run || '',
      sec: m.sec || null
    };
  };

  function addMcpDialog() {
    H.openDialog({
      title: 'Add MCP server',
      text: 'Helios writes it into each tool’s own config. Secrets go in Helios’s .env file, never in a tool’s config.',
      fields: `<label class="field"><span>Name</span><input class="input" name="name" autocomplete="off" placeholder="Strava, Linear"></label>` +
        `<div class="field"><span class="field-label" id="mcp-tr-l">How it runs</span><div class="seg" role="group" aria-labelledby="mcp-tr-l">` +
          `<button type="button" data-pick="tr" data-value="Local command" aria-pressed="true">Local command</button><button type="button" data-pick="tr" data-value="Remote URL" aria-pressed="false">Remote URL</button></div></div>` +
        `<label class="field"><span>Command or URL</span><input class="input" name="run" autocomplete="off" placeholder="npx strava-mcp"></label>` +
        `<label class="field"><span>Secret name</span><input class="input" name="sec" autocomplete="off" placeholder="Strava API token"><span class="hint">Optional. Helios keeps the value in its .env file.</span></label>` +
        `<div class="field"><span class="field-label" id="mcp-to-l">Install in</span><div class="chips" role="group" aria-labelledby="mcp-to-l">` +
          TOOLS.map((t, i) => `<button type="button" class="chip" data-tool="${i}" aria-pressed="true">${t}</button>`).join('') + `</div></div>`,
      submit: 'Approve install',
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
        if (!H.policy.execute('sync','install',{approved:true,detail:'Install '+name+' in '+on.map((v,i)=>v?TOOLS[i]:null).filter(Boolean).join(', ')},()=>{}).ok) return 'This install is forbidden by Sync’s permissions.';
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
    live: true,
    render() {
      const items = mcpItems(), sel = items.find(x => x.id === S.mcpSel) || items[0];
      if (!sel) return h.pageHead('MCP servers', 'Shared across your 5 coding tools. Secrets stay in Helios’s .env file.') + h.empty('No MCP servers yet. Import the ones your coding tools already use.');
      const nSec = items.filter(x => metaOf(x).sec).length;
      const rows = items.map(it => {
        const m = metaOf(it), sp = spread(it.st);
        return h.lrow(esc(it.name), esc([m.tr, m.sec && 'secret in .env'].filter(Boolean).join(', ')), trailOf(sp), { lead: plate(it.name, { id: it.id }), cls: 'click' + (it.id === sel.id ? ' sel' : ''),
          attrs: `tabindex="0" data-mcp="${esc(it.id)}"${it.id === sel.id ? ' aria-current="true"' : ''}` +
            h.ai(`${it.name} MCP server\n${m.tr}. ${it.what} ${sp.text}. ${m.sec ? m.sec + ' is in the .env file.' : 'No secrets.'}`, '', 'Show where it lives|Test the connection') });
      }).join('');
      const m = metaOf(sel), waits = sel.st.includes('wait'), diffIdx = sel.st.indexOf('diff');
      const acts = (waits ? h.button(`Approve install in ${TOOLS[sel.st.indexOf('wait')]}`, { variant: 'primary', attrs: 'data-mc="approve"' }) : '') +
        (sel.outside ? h.button('Add to the hub', { attrs: 'data-mc="adopt"' }) : h.button(H.live ? 'Sync to every tool' : 'Test the connection', { attrs: 'data-mc="test"' }));
      const diffBlock = !H.live && diffIdx >= 0 && sel.diff
        ? `<div class="pl-pad"><p class="pl-dim">Difference in ${TOOLS[diffIdx]}. Hub, updated ${esc(sel.upd)}, against the ${esc(sel.diff[0])}.</p>` +
          diffPre(sel.diff[1], `${sel.name} difference in ${TOOLS[diffIdx]}`) +
          `<div class="pl-acts">${h.button(`Push hub version to ${TOOLS[diffIdx]}`, { attrs: `data-mc="push" data-i="${diffIdx}"` })}${h.button(`Keep the ${TOOLS[diffIdx]} version`, { attrs: `data-mc="keep" data-i="${diffIdx}"` })}</div></div>`
        : '';
      const detail = h.group(esc(sel.name), `<div class="pl-pad"><p class="th-what">${esc(sel.what)}</p></div>` +
          h.lrow('Runs as', '', esc(m.tr || '—')) + h.lrow('Starts with', '', m.run ? `<code>${esc(m.run)}</code>` : '<span class="pl-dim">—</span>') +
          h.lrow('Secrets', '', m.sec ? esc(m.sec) + ', in Helios’s .env file' : 'None needed') + h.lrow('Updated', '', esc(sel.upd)) + diffBlock,
        { sub: esc(spread(sel.st).text), actions: acts, id: 'mcp-detail' }) +
        h.group('Where each tool keeps it', TOOLS.map((t, i) => h.lrow(t, `<code>${esc(MCP_PATHS[i])}</code>`, stateWord(sel.st[i]))).join(''));
      const secSummary = nSec === 0 ? 'None use secrets.' : nSec === 1 ? '1 uses a secret, kept in Helios’s .env file.' : `${nSec} use secrets, all kept in Helios’s .env file.`;
      return h.pageHead('MCP servers', `${plural(items.length, 'server')} shared across your 5 coding tools. ${secSummary}`,
        h.button('Add MCP server', { icon: 'plug', attrs: 'data-mc="add"' })) +
        '<div class="u-col">' + h.group('Servers', rows) + detail + '</div>';
    },
    mount(el) {
      selectable(el, 'data-mcp', 'mcpSel', 'mcp');
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-mc]'); if (!b) return;
        const it = mcpItems().find(x => x.id === S.mcpSel) || mcpItems()[0];
        if (H.live) {   /* the vault's Tools/mcp.json is the master: add servers there or import them from a tool */
          if (b.dataset.mc === 'add') H.toast('Add the server to Tools/mcp.json in your vault, or import it from a tool on Overview.');
          else if (b.dataset.mc === 'approve') H.navigate('briefing', 'jobs');
          else if (b.dataset.mc === 'adopt') adopt(it);
          else if (b.dataset.mc === 'test') liveSync(c => c.item === itemOf(it), `Sync ${it.name}`);
          return;
        }
        if (b.dataset.mc === 'add') addMcpDialog();
        else if (b.dataset.mc === 'approve') approveMcp(() => onPage('mcp') && H.rerender());
        else if (b.dataset.mc === 'push' || b.dataset.mc === 'keep') {
          const i = +b.dataset.i, ov = S.hubOverride || (S.hubOverride = {});
          ov[it.id + ':' + i] = 'ok'; H.rerender();
          H.toast(b.dataset.mc === 'push' ? `Pushed ${it.name} to ${TOOLS[i]}` : `Kept the ${TOOLS[i]} version and copied it to the hub`,
            { action: { label: 'Undo', run: () => { delete ov[it.id + ':' + i]; onPage('mcp') && H.rerender(); } } });
        }
        else if (b.dataset.mc === 'test') H.toast(`${it.name} answered in ${it.sub === 'Local' ? '40' : '310'} ms`);
      });
    }
  };

  /* ================= Skills ================= */
  /* source: yours, imported, or written by Hermes. Hermes has no skill marketplace: it only gets its own skills and hub skills you link to it */
  const SKILL_META = {
    'frontend-design': { src: 'imported', from: 'Anthropic skills', family: 'Anthropic skills', hermes: false },
    pdf: { src: 'imported', from: 'Anthropic skills', family: 'Anthropic skills', hermes: true },
    docx: { src: 'imported', from: 'Anthropic skills', family: 'Anthropic skills', hermes: false },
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
  const SRC_WORD = { yours: 'Yours', imported: 'Imported', hermes: 'Hermes-written', plugin: 'Plugin', tool: 'Only in a tool' };
  function skillItems() {
    const sh = S.hermesShared || {};
    const hub = hubItems().filter(x => x.kind === 'Skill').map(x => ({ ...x, ...(x.outside ? { src: / plugin$/.test(x.from) ? 'plugin' : 'tool', hermes: false }
      : SKILL_META[x.id] || { src: x.src || 'yours', hermes: !!x.hermes }) }));
    const hm = H.live ? [] : HERMES_SKILLS.filter(x => !sh[x.id]).map(x => ({ ...x, kind: 'Skill', src: 'hermes', hermes: true, st: ['miss', 'miss', 'miss', 'miss', 'miss'] }));
    return hub.concat(hm);
  }
  /* the package it came with: the brain's family (plugin or installer pack), else a plugin named in `from` */
  function famOf(it) { return it.family || pluginOf(it); }
  function pluginOf(it) { return / plugin$/.test(it.from || '') ? it.from.slice(0, -7) : ''; }
  /* the tools a skill is linked into, concise enough to leave room for the skill's description */
  function linkedInto(it) {
    const tools = TOOLS.filter((t, i) => it.st[i] === 'ok' || it.st[i] === 'diff' || it.st[i] === 'wait');
    const miss = TOOLS.filter((t, i) => it.st[i] === 'miss');
    let list = '';
    if (tools.length === 5) list = 'All 5 tools';
    else if (miss.length > 0 && miss.length <= 2 && tools.length >= 3) list = 'Missing in ' + andList(miss);
    else if (tools.length) list = andList(tools);
    return [list, it.hermes ? 'Hermes' : ''].filter(Boolean).join(', plus ') || 'Not linked yet';
  }

  const skills = {
    live: true,
    render() {
      const all = skillItems(), f = S.skillFilter || 'all';
      const items = f === 'all' ? all : all.filter(x => x.src === f);
      const sel = items.find(x => x.id === S.skillSel) || null;
      const count = (k) => all.filter(x => x.src === k).length;
      const chips = `<div class="chips pl-chips" role="group" aria-label="Filter by source">` +
        [['all', 'All', all.length], ['yours', 'Yours', count('yours')], ['imported', 'Imported', count('imported')], ['hermes', 'Hermes-written', count('hermes')],
          ['plugin', 'Plugins', count('plugin')], ['tool', 'Only in a tool', count('tool')]].filter(([k, , n]) => n || k === f || ['all', 'yours', 'imported', 'hermes'].includes(k)).map(([k, l, n]) =>
          `<button type="button" class="chip" data-sf="${k}" aria-pressed="${f === k}">${l} <span class="count">${n}</span></button>`).join('') + `</div>`;
      const row = (it, inPack) => {
        const sp = spread(it.st), isSel = sel && sel.id === it.id;
        const act = it.outside ? (inPack ? '' : h.button('Add to the hub', { size: 'sm', attrs: `data-adopt="${esc(it.id)}"` }))
          : it.src === 'hermes' && !it.shared ? h.button('Add to the hub', { size: 'sm', attrs: `data-share="${esc(it.id)}"` })
          : sp.tone === 'sched' && it.src !== 'hermes' ? h.button('Install everywhere', { size: 'sm', attrs: `data-inst="${esc(it.id)}"` }) : '';
        /* one status line: what needs Daniel in ember, else where it's linked */
        const state = sp.tone === 'need' ? `<span class="pl-need">${esc(sp.text)}</span>` : `<span class="pl-dim">${esc(linkedInto(it))}</span>`;
        return h.lrow(esc(it.name), `<span title="${esc(it.what)}">${esc(it.what)}</span>`, state + act,
          { lead: inPack ? '' : plate(it.name), cls: (inPack ? 'pl-member ' : '') + 'click' + (isSel ? ' sel' : ''), attrs: `tabindex="0" data-skill="${esc(it.id)}"${isSel ? ' aria-current="true"' : ''}${h.ai(`${it.name} skill (SKILL.md), ${it.sub}\n${it.what} Source: ${SRC_WORD[it.src]}${it.from ? ' from ' + it.from : ''}. Linked into ${linkedInto(it)}.`, '', 'Show the SKILL.md|Which agents use it')}` });
      };
      /* a family of two or more sits behind one plate, sorted by name; a family of one reads as a single skill */
      const fams = new Map();
      items.forEach(it => { const f = famOf(it); if (f) (fams.get(f) || fams.set(f, []).get(f)).push(it); });
      const packs = [...fams].filter(([, xs]) => xs.length > 1).sort(([a], [b]) => a.localeCompare(b));
      const inPacks = new Set(packs.flatMap(([, xs]) => xs));
      const singles = items.filter(x => !inPacks.has(x)).sort((a, b) => a.name.localeCompare(b.name));
      const open = S.packOpen || (S.packOpen = {}), byName = (a, b) => a.name.localeCompare(b.name);
      const packHtml = packs.map(([f, xs]) => {
        const plugin = xs.some(x => pluginOf(x) === f), need = xs.filter(x => spread(x.st).tone === 'need').length, gaps = xs.filter(x => spread(x.st).tone === 'sched').length;
        const state = need ? `<span class="pl-need">${need} need${need === 1 ? 's' : ''} you</span>` : xs.every(x => x.outside) ? `<span class="pl-dim">Not in the hub</span>` : gaps ? `<span class="pl-dim">${gaps} not in every tool</span>` : `<span class="pl-dim">${esc(linkedInto(xs[0]))}</span>`;
        return `<details class="pl-pack" data-pack="${esc(f)}"${open[f] ? ' open' : ''}><summary class="lrow">` +
          `<span class="lrow-lead">${plate(f, { real: plugin, stack: true, count: xs.length })}</span>` +
          `<span class="lrow-main"><span class="lrow-title">${esc(f[0].toUpperCase() + f.slice(1))}</span><span class="lrow-desc">${plural(xs.length, 'skill')} from ${plugin ? `the ${esc(f)} plugin` : esc(f)}</span></span>` +
          `<span class="lrow-trail">${state}${xs.some(x => x.outside) ? h.button('Add all to the hub', { size: 'sm', attrs: `data-adopt-all="${esc(f)}"` }) : ''}${ic('chevron-right', 's16 chev')}</span></summary>` +
          `<div class="pl-members">${xs.sort(byName).map(x => row(x, true)).join('')}</div></details>`;
      }).join('');
      const detail = sel ? h.group(esc(sel.name), `<div class="pl-pad"><p class="th-what">${esc(sel.what)}</p></div>` +
        h.lrow('Source', '', esc(SRC_WORD[sel.src] + (sel.from ? ', from ' + sel.from : ''))) +
        h.lrow('Linked into', '', esc(linkedInto(sel))) +
        h.lrow('Updated', '', esc(sel.upd || 'Now')),
        { sub: esc(sel.sub || 'SKILL.md'), id: 'sk-detail' }) +
        h.group('Where each tool keeps it', TOOLS.map((t, i) => h.lrow(t, `<code>${esc(skillPaths(sel.name)[i])}</code>`, stateWord(sel.st[i]))).join('')) : '';
      const body = items.length ? (packs.length ? h.group('Families', packHtml) : '') +
          (singles.length ? h.group(packs.length ? 'On their own' : '', singles.map(x => row(x)).join('')) : '') + detail
        : h.empty('No skills from this source yet.', h.button('Show all skills', { attrs: 'data-sf="all"' }));
      return h.pageHead('Skills', `${plural(all.length, 'SKILL.md skill')}. Hermes only gets the skills it wrote and the hub skills you link to it, never a marketplace.`,
        h.button('Import from tools', { icon: 'arrow-down', attrs: 'data-sk="import"' })) +
        '<div class="u-col">' + chips + body + '</div>';
    },
    mount(el) {
      selectable(el, 'data-skill', 'skillSel', 'skills');
      /* remember which families are open across rerenders; toggle doesn't bubble, so listen while capturing */
      el.addEventListener('toggle', (e) => { const d = e.target; if (d.dataset && d.dataset.pack) S.packOpen[d.dataset.pack] = d.open; }, true);
      el.addEventListener('click', (e) => {
        const all = e.target.closest('[data-adopt-all]');
        if (all) { e.preventDefault();   /* inside <summary>: add, don't toggle */
          const xs = skillItems().filter(x => x.outside && famOf(x) === all.dataset.adoptAll);
          if (H.live) brain('/api/hub/import', { items: xs.map(itemOf) }).then(r => H.toast(r.added.length ? `Added ${plural(r.added.length, 'skill')} to the hub` : `Nothing added. ${andList(r.differ)} differ between tools`), er => H.toast(er.message));
          else H.toast(`Added ${plural(xs.length, 'skill')} from ${all.dataset.adoptAll} to the hub`);
          return; }
        const ad = e.target.closest('[data-adopt]');
        if (ad) { const it = hubItems().find(x => x.id === ad.dataset.adopt); if (it && H.live) adopt(it); return; }
        const f = e.target.closest('[data-sf]'), sh = e.target.closest('[data-share]'), ins = e.target.closest('[data-inst]'), imp = e.target.closest('[data-sk="import"]');
        if (f) { S.skillFilter = f.dataset.sf; H.rerender(); }
        else if (H.live && (sh || ins || imp)) {   /* Hermes's links are its realm's skill:<name> entries; installs go through the hub's approval */
          if (imp) liveImport();
          else if (ins) liveSync(c => c.item === 'skill:' + ins.dataset.inst.replace(/^skill:/, '') || c.item === ins.dataset.inst, `Install ${ins.dataset.inst.replace(/^skill:/, '')}`);
          else H.toast('Link a skill to Hermes by adding skill:<name> to its realm tools in Agent city.');
        } else if (sh) {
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
    { id: 'antigravity', name: 'Antigravity', kind: 'Google Antigravity CLI (Gemini models)', auth: 'Google account', authSub: 'Signed in as helios-agent', ver: '1.2', realm: 'Granted project folders', agent: 'Project chats', page: 'tool-antigravity' },
    { id: 'cursor', name: 'Cursor', kind: 'Coding agent CLI', auth: 'Subscription', authSub: 'Cursor Pro, signed in', ver: '1.9', realm: 'Granted project folders', agent: 'Project chats', page: 'tool-cursor' },
    { id: 'opencode', name: 'OpenCode', kind: 'Coding agent CLI', auth: 'No account', authSub: 'Uses local models on the Studio', ver: '0.15.2', realm: 'Helios repo', agent: 'Sketch', page: 'tool-opencode' },
    { id: 'coder', name: 'Local coder', kind: 'Helios Coder 80B', auth: 'No account', authSub: 'Runs on the model server', ver: 'Oct 12 build', realm: 'Offline builds', agent: 'any agent when offline' },
    { id: 'hermes', name: 'Hermes', kind: 'Nous Research Hermes Agent', auth: 'No account', authSub: 'Sandboxed, local model', ver: '0.9.2', realm: 'Its own building in Agent city', agent: 'Hermes' }
  ];
  /* live: the agent CLIs the job runner and project harnesses can launch, and which agents use each (no versions: the brain doesn't read them) */
  const LIVE_TOOLS = [['claude', 'Claude Code', 'Coding agent CLI', 'Subscription', 'Your Claude plan, signed in as helios-agent', 'tool-claude'],
    ['codex', 'Codex', 'Coding agent CLI', 'Subscription', 'Your ChatGPT plan, signed in as helios-agent', 'tool-codex'],
    ['antigravity', 'Antigravity', 'Google Antigravity CLI (Gemini models)', 'Google account', 'Signed in via agy as helios-agent', 'tool-antigravity'],
    ['cursor', 'Cursor', 'Coding agent CLI', 'Subscription', 'Your Cursor plan, signed in as helios-agent', 'tool-cursor'],
    ['local', 'OpenCode', 'Coding agent CLI on local models', 'No account', 'Helios Coder and Helios General on the Studio', 'tool-opencode'],
    ['hermes', 'Hermes', 'Nous Research Hermes Agent', 'No account', 'Sandboxed, local model, Helios MCP only', '']];
  const toolUsers = (k) => (H.agents ? H.agents.list() : []).filter(a => k === 'claude' ? a.tool === 'Claude Code' : k === 'codex' ? a.tool === 'Codex' : k === 'cursor' ? a.tool === 'Cursor' : k === 'antigravity' ? a.tool === 'Antigravity' : k === 'hermes' ? a.tool === 'Hermes Agent' : /^Helios (Coder|General)$/.test(a.tool)).map(a => a.n);
  const tools = {
    live: true,
    render() {
      const editors = 'Cursor, OpenCode, Hermes and Antigravity run in project folders you grant with ops/grant-folder.sh.';
      if (H.live) {
        const rows = LIVE_TOOLS.map(([k, name, kind, auth, sub, page]) => { const who = toolUsers(k);
          const fallback = k === 'antigravity' || k === 'cursor' ? 'Granted project folders' : 'No agent yet';
          return h.lrow(esc(name), `${esc(kind)}. Sign-in: ${esc(auth)}, ${esc(sub)}.`, `<span class="pl-dim">${who.length ? esc(andList(who)) : fallback}</span>`,
            { href: page ? `#/plugins/${page}` : '', attrs: `tabindex="0"${h.ai(`${name}, ${kind}\nSign-in: ${auth} (${sub}). Used by ${who.length ? andList(who) : fallback.toLowerCase()}.`, '')}` }); }).join('');
        return h.pageHead('Tools', `${plural(LIVE_TOOLS.length, 'tool')} Helios can hand work to. Each agent uses the one its note names.`) +
          '<div class="u-col">' + h.group('Callable tools', rows, { sub: editors }) + '</div>';
      }
      const rows = AGENT_TOOLS.map(t => h.lrow(esc(t.name), `${esc(t.kind)}. Sign-in: ${esc(t.auth)}, ${esc(t.authSub)}. Default realm: ${esc(t.realm)}, used by ${esc(t.agent)}.`,
        `<span class="num">${esc(t.ver)}</span>`, { href: t.page ? `#/plugins/${t.page}` : '',
          attrs: `tabindex="0"${h.ai(`${t.name}, ${t.kind}\nSign-in: ${t.auth} (${t.authSub}). Version ${t.ver}. Default realm: ${t.realm}, used by ${t.agent}.`, '', 'Check for updates|Change the default realm')}` })).join('');
      return h.pageHead('Tools', `${plural(AGENT_TOOLS.length, 'tool')} Helios can hand work to. Agents use their default realm unless you brief them otherwise.`) +
        '<div class="u-col">' + h.group('Callable tools', rows, { sub: editors, actions: h.button('Check for updates', { icon: 'refresh', attrs: 'data-tl="upd"' }) }) + '</div>';
    },
    mount(el) {
      el.addEventListener('click', (e) => { if (!H.live && e.target.closest('[data-tl="upd"]')) H.toast('All 5 tools are on their latest version'); });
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
    live: true,
    render() {
      const files = instrFiles();
      const sel = files.find(x => x.id === S.instrSel) || files[0];
      if (!sel) return h.pageHead('Instructions', 'The AGENTS.md and CLAUDE.md files every coding tool reads.') + h.empty('No instruction files yet. Add an AGENTS.md or CLAUDE.md and every coding tool reads it.');
      const ti = toolFor(sel);
      /* unsaved edits (instrDraft) survive switching files; Save moves them into instrEdit */
      const draft = (S.instrDraft || {})[sel.id];
      const text = H.live ? '' : draft != null ? draft : (S.instrEdit || {})[sel.id] || INSTR_TEXT[sel.id] || '';
      const list = h.group('Files', files.map(f => { const sp = spread(f.st);
        return h.lrow(esc(f.name), esc(f.sub), sp.tone === 'need' ? `<span class="pl-need">${esc(sp.text)}</span>` : '',
          { cls: 'click' + (f.id === sel.id ? ' sel' : ''), attrs: `tabindex="0" data-ins="${f.id}"${f.id === sel.id ? ' aria-current="true"' : ''}${h.ai(`${f.name}, ${f.sub}\n${f.what} ${sp.text}.`, 'note')}` }); }).join(''));
      const seg = `<div class="seg" role="group" aria-label="Compare with">` + TOOLS.map((t, i) => `<button type="button" data-it="${i}" aria-pressed="${i === ti}">${t}</button>`).join('') + `</div>`;
      const cmp = sel.st[ti] === 'diff' && sel.diff
        ? `<p class="pl-dim">${esc(TOOLS[ti])} keeps an older copy at <code>${esc(sel.paths[ti])}</code>.</p>` + diffPre(sel.diff[1], `${sel.name}: hub against ${TOOLS[ti]}`) +
          `<div class="pl-acts">${h.button(`Push hub version to ${TOOLS[ti]}`, { attrs: `data-in="push"` })}${h.button(`Keep the ${TOOLS[ti]} version`, { attrs: 'data-in="keep"' })}</div>`
        : `<p class="pl-dim">${esc(TOOLS[ti])}’s copy at <code>${esc(sel.paths[ti])}</code> matches the hub.</p>`;
      const copies = (body) => h.group('Each tool’s copy', `<div class="pl-pad">${seg}${body}</div>`, { sub: esc(spread(sel.st).text) });
      if (H.live) {
        const p = TOOL_SETUP[ti].instr;
        return h.pageHead('Instructions', 'The AGENTS.md and CLAUDE.md files every coding tool reads. The hub copy is Tools/AGENTS.md in your vault; edit it there and sync.') +
          '<div class="u-col">' + list + copies(sel.st[ti] === 'ok'
            ? `<p class="pl-dim">${esc(TOOLS[ti])}’s copy at <code>${esc(p)}</code> matches the hub.</p>`
            : `<p class="pl-dim">${esc(TOOLS[ti])}’s copy at <code>${esc(p)}</code> ${sel.st[ti] === 'miss' ? 'is missing' : 'differs from the hub'}.</p><div class="pl-acts">${h.button(`Push hub version to ${TOOLS[ti]}`, { attrs: 'data-in="push"' })}</div>`) + '</div>';
      }
      return h.pageHead('Instructions', 'The AGENTS.md and CLAUDE.md files every coding tool reads. Edit the hub copy here and Helios writes it into each tool’s format.') +
        '<div class="u-col">' + list +
        h.group(esc(sel.sub), `<div class="pl-pad"><label class="sr-only" for="pl-ed">${esc(sel.sub)}</label><textarea id="pl-ed" data-file="${sel.id}" class="input pl-editor" spellcheck="false" rows="${text.split('\n').length + 1}"${h.ai(`${sel.sub} hub copy\n${text}`, 'note')}>${esc(text)}</textarea>` +
          `<div class="pl-acts">${h.button('Save and sync to 5 tools', { variant: 'primary', attrs: 'data-in="save"' })}${h.button('Ask Helios to tighten it', { variant: 'ghost', attrs: 'data-in="ask"' })}</div></div>`,
          { sub: `Hub copy, updated ${esc(sel.upd)}` }) +
        copies(cmp) + '</div>';
    },
    mount(el) {
      selectable(el, 'data-ins', 'instrSel', 'instructions');
      el.addEventListener('input', (e) => { if (e.target.id === 'pl-ed') (S.instrDraft || (S.instrDraft = {}))[e.target.dataset.file] = e.target.value; });
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-it]'); if (t) { S.instrTool = { id: S.instrSel || 'agents-md', i: +t.dataset.it }; H.rerender(); return; }
        const b = e.target.closest('[data-in]'); if (!b) return;
        const files = instrFiles(), sel = files.find(x => x.id === S.instrSel) || files[0];
        const ti = toolFor(sel), ov = S.hubOverride || (S.hubOverride = {});
        if (H.live) { if (b.dataset.in === 'push') liveSync(c => c.item === 'instructions' && c.tool === IDS[ti], `Push ${sel.sub} to ${TOOLS[ti]}`); return; }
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
    { id: 'antigravity', cfg: '~/.gemini/antigravity/mcp_config.json', skills: '~/.gemini/skills/', instr: '~/.gemini/GEMINI.md', auth: 'Google account, signed in the app', ver: '1.2' },
    { id: 'opencode', cfg: '~/.config/opencode/opencode.json', skills: '~/.config/opencode/skills/', instr: '~/.config/opencode/AGENTS.md', auth: 'No account, local models', ver: '0.15.2' }
  ];
  function toolView(i) {
    const T = TOOLS[i], cfg = TOOL_SETUP[i], page = 'tool-' + cfg.id;
    return {
      live: true,
      render() {
        const allItems = hubItems(), items = allItems.filter(x => !x.outside || x.st[i] !== 'off'), synced = allItems.filter(x => !x.outside), n = (k) => synced.filter(x => x.st[i] === k).length;
        const groups = [...new Set(items.map(x => x.g))].map(gname => h.group(gname, items.filter(x => x.g === gname).map(it => {
          const s = it.st[i];
          return h.lrow(esc(it.name), `<code>${esc(pathsOf(it)[i])}</code>`, it.outside ? `<span class="pl-dim">Not in the hub</span>` : stateWord(s),
            { attrs: `tabindex="0"${h.ai(`${it.name} in ${T}\n${it.kind}: ${WORDS[s]}. Kept at ${pathsOf(it)[i]}.`, '', s === 'ok' ? 'Show the file' : 'Fix it in ' + T)}` });
        }).join('')));
        const off = n('diff') + n('miss');
        const odd = andList([n('diff') && n('diff') + ' differ' + (n('diff') === 1 ? 's' : ''), n('miss') && n('miss') + ' missing', n('wait') && n('wait') + ' waiting on you']);
        const status = `${n('ok')} of ${synced.length} in sync` + (odd ? ', ' + odd : '') + '.';
        const waiting = items.filter(x => x.st[i] === 'wait');
        const setup = h.group('Setup', h.lrow('MCP config', '', `<code>${esc(cfg.cfg)}</code>`) + h.lrow('Skills', '', `<code>${esc(cfg.skills)}</code>`) +
          h.lrow('Instructions', '', `<code>${esc(cfg.instr)}</code>`) + (H.live ? '' : h.lrow('Sign-in', '', esc(cfg.auth)) + h.lrow('Version', '', `<span class="num">${esc(cfg.ver)}</span>`)));
        return h.pageHead(esc(T), `Everything the hub installs in ${esc(T)}. ${status}`,
          (waiting.length ? h.button(`Approve ${esc(andList(waiting.map(x => x.name)))} install`, { variant: 'primary', attrs: 'data-tv="approve"' }) : '') +
          h.button(`Sync ${T} to the hub`, { variant: off && !waiting.length ? 'primary' : 'quiet', icon: 'refresh', attrs: 'data-tv="sync"' })) +
          '<div class="u-col">' + groups.join('') + setup + '</div>';
      },
      mount(el) {
        el.addEventListener('click', (e) => {
          if (H.live) {
            if (e.target.closest('[data-tv="approve"]')) H.navigate('briefing', 'jobs');
            else if (e.target.closest('[data-tv="sync"]')) liveSync(c => c.tool === IDS[i], `Sync ${T} to the hub`);
            return;
          }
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
