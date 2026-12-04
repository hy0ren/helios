/* Interactive Git branch & worktree graph for workspace side panels. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.workspace) return;

  const ROW_H = 32;
  const LANE_W = 14;
  const PAD_X = 12;
  const PALETTE = [
    'var(--ember)',
    'var(--arc)',
    'var(--go)',
    '#A78BFA',
    '#F472B6',
    '#38BDF8',
    '#FBBF24',
    '#94A3B8',
  ];

  function computeGraphLayout(commits, head, worktrees) {
    const wtCommits = new Set((worktrees || []).map(w => w.commit).filter(Boolean));
    const rowById = new Map();
    commits.forEach((c, i) => rowById.set(c.id, i));

    const active = [];
    const colors = [];
    const nodeCol = new Array(commits.length).fill(0);
    const nodeColor = new Array(commits.length).fill(PALETTE[0]);
    let nextColor = 1;
    const allocColor = () => {
      const idx = 1 + ((nextColor++ - 1) % (PALETTE.length - 1));
      return idx;
    };
    const claimSlot = (id, colorIdx) => {
      const free = active.indexOf(null);
      const slot = free >= 0 ? free : active.length;
      active[slot] = id;
      colors[slot] = colorIdx;
      return slot;
    };

    for (let r = 0; r < commits.length; r++) {
      const c = commits[r];
      let col = active.indexOf(c.id);
      if (col < 0) col = claimSlot(c.id, c.id === head ? 0 : allocColor());
      const cIdx = c.id === head ? 0 : (colors[col] ?? allocColor());
      nodeCol[r] = col;
      nodeColor[r] = PALETTE[cIdx];

      for (let i = 0; i < active.length; i++) {
        if (i !== col && active[i] === c.id) active[i] = null;
      }

      const parents = (c.parents || []).filter(p => rowById.has(p));
      if (!parents.length) {
        active[col] = null;
      } else {
        const p0 = parents[0];
        if (!active.includes(p0)) {
          active[col] = p0;
          colors[col] = cIdx;
        } else {
          active[col] = null;
        }
        for (let k = 1; k < parents.length; k++) {
          const pk = parents[k];
          if (!active.includes(pk)) claimSlot(pk, allocColor());
        }
      }
      while (active.length && active[active.length - 1] === null) {
        active.pop();
        colors.pop();
      }
    }

    let maxCol = 0;
    for (const c of nodeCol) if (c > maxCol) maxCol = c;

    const edges = [];
    const nodes = [];
    for (let r = 0; r < commits.length; r++) {
      const c = commits[r];
      const col = nodeCol[r];
      const x1 = PAD_X + col * LANE_W;
      const y1 = r * ROW_H + ROW_H / 2;
      const color = nodeColor[r];

      for (let k = 0; k < (c.parents || []).length; k++) {
        const p = c.parents[k];
        const pr = rowById.get(p);
        if (pr === undefined) {
          edges.push({
            d: `M ${x1} ${y1} L ${x1} ${y1 + ROW_H * 0.45}`,
            color,
            dashed: true,
          });
          continue;
        }
        const pCol = nodeCol[pr];
        const x2 = PAD_X + pCol * LANE_W;
        const y2 = pr * ROW_H + ROW_H / 2;
        const edgeColor = k === 0 && pCol === col ? color : nodeColor[pr];
        if (x1 === x2) {
          edges.push({ d: `M ${x1} ${y1} L ${x2} ${y2}`, color: edgeColor });
        } else {
          const bendY = Math.min(y2, y1 + ROW_H);
          const midY = (y1 + bendY) / 2;
          const path = bendY < y2
            ? `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${bendY} L ${x2} ${y2}`
            : `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
          edges.push({ d: path, color: edgeColor });
        }
      }

      nodes.push({
        id: c.id,
        x: x1,
        y: y1,
        color,
        isHead: c.id === head,
        isWorktree: wtCommits.has(c.id),
        isMerge: (c.parents || []).length > 1,
      });
    }

    const svgWidth = Math.max(30, (maxCol + 1) * LANE_W + PAD_X);
    return { svgWidth, height: Math.max(ROW_H, commits.length * ROW_H), nodes, edges };
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  }

  H.workspace.renderGitGraph = async function renderGitGraph(container, ctx = {}) {
    const esc = H.h.esc;
    const make = (tag, cls, text) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };

    container.classList.add('ws-gg-root');
    if (!ctx.folder) {
      container.innerHTML = `<div class="ws-rv-empty">` +
        `<p class="faint">Choose a folder to view its Git branches, worktrees, and commit graph.</p>` +
        (ctx.pickFolder ? `<div class="ws-sp-actions"><button class="btn sm" type="button" data-gg-pick>Select folder…</button></div>` : '') +
        `</div>`;
      container.querySelector('[data-gg-pick]')?.addEventListener('click', () => ctx.pickFolder?.());
      return;
    }

    let limit = 80;
    let showRemote = false;
    let filterText = '';
    let selectedId = '';
    let graphData = null;
    const filesCache = new Map();

    container.innerHTML =
      `<div class="ws-gg-bar">` +
        `<div class="seg ws-gg-seg" role="group" aria-label="Branch scope">` +
          `<button type="button" class="active" data-gg-scope="local">Local</button>` +
          `<button type="button" data-gg-scope="all">All refs</button>` +
        `</div>` +
        `<input type="search" class="input ws-gg-search" placeholder="Filter branches, worktrees, commits…" aria-label="Filter Git graph">` +
        (ctx.addWorktree ? `<button type="button" class="btn sm" data-gg-add-wt>+ Worktree</button>` : '') +
        `<button type="button" class="btn sm" data-gg-refresh>Refresh</button>` +
      `</div>` +
      `<div class="ws-gg-worktrees" hidden></div>` +
      `<div class="ws-gg-scroll"><p class="faint" style="padding:12px">Loading Git graph…</p></div>` +
      `<div class="ws-gg-detail" hidden></div>`;

    const wtWrap = container.querySelector('.ws-gg-worktrees');
    const scrollWrap = container.querySelector('.ws-gg-scroll');
    const detailWrap = container.querySelector('.ws-gg-detail');
    const searchInput = container.querySelector('.ws-gg-search');

    const activeProjectSessions = () => {
      const list = H.workspace.projects?.() || [];
      const byCwd = new Map();
      for (const s of list) {
        if (!s.archived && s.cwd && !byCwd.has(s.cwd)) byCwd.set(s.cwd, s);
      }
      return byCwd;
    };

    function focusCommitRow(commitId) {
      if (!commitId) return;
      selectedId = commitId;
      paint();
      const row = scrollWrap.querySelector(`.ws-gg-row[data-commit="${CSS.escape(commitId)}"]`);
      row?.scrollIntoView({ block: 'nearest' });
    }

    function paintWorktrees(worktrees) {
      if (!worktrees?.length) {
        wtWrap.hidden = true;
        wtWrap.replaceChildren();
        return;
      }
      wtWrap.hidden = false;
      wtWrap.replaceChildren();
      const head = make('div', 'ws-gg-wt-head');
      head.innerHTML = `<span>Worktrees</span><span class="ws-sp-badge num">${worktrees.length}</span>`;
      wtWrap.append(head);

      const projects = activeProjectSessions();
      const q = filterText.trim().toLowerCase();
      for (const wt of worktrees) {
        const label = wt.branch || (wt.detached ? 'Detached HEAD' : 'HEAD');
        if (q && !`${label} ${wt.name} ${wt.path} ${wt.commit}`.toLowerCase().includes(q)) continue;
        const row = make('div', 'ws-gg-wt-row' + (wt.current ? ' is-current' : ''));
        const hasSession = projects.has(wt.path);
        const dotCls = wt.current ? 'is-cur' : hasSession ? 'is-ses' : 'is-clean';
        const tags = [
          wt.current ? 'Current' : '',
          wt.primary ? 'Primary' : '',
          wt.locked ? 'Locked' : '',
        ].filter(Boolean);
        row.innerHTML =
          `<span class="ws-gg-dot ${dotCls}" aria-hidden="true"></span>` +
          `<div class="ws-gg-wt-main" title="${esc(wt.path)}">` +
            `<div class="ws-gg-wt-name"><strong>${esc(label)}</strong>` +
              (tags.map(t => `<span class="ws-gg-tag">${esc(t)}</span>`).join('')) +
            `</div>` +
            `<div class="ws-gg-wt-sub">${esc(wt.name)}` +
              (wt.commit ? ` <span class="num">${esc(wt.commit.slice(0, 7))}</span>` : '') +
            `</div>` +
          `</div>`;
        row.onclick = e => {
          if (e.target.closest('button')) return;
          if (wt.commit) focusCommitRow(wt.commit);
        };
        if (!wt.current && ctx.openWorktree) {
          const openBtn = make('button', 'btn sm', hasSession ? 'Open session' : 'Open chat');
          openBtn.type = 'button';
          openBtn.onclick = () => ctx.openWorktree(wt.path);
          row.append(openBtn);
        }
        wtWrap.append(row);
      }
    }

    function openBranchActions(anchor, br, wt) {
      const items = [{ head: br.name }];
      if (br.kind === 'local' && !br.current && !wt && ctx.switchBranch) {
        items.push({ label: `Switch to ${br.name}…`, icon: 'git', run: () => ctx.switchBranch(br.ref) });
      }
      if (ctx.addWorktree) {
        items.push({ label: `New worktree from ${br.name}…`, icon: 'plus', run: () => ctx.addWorktree(br.ref, br.name) });
      }
      if (wt && !wt.current && ctx.openWorktree) {
        items.push({ label: `Open worktree (${wt.name})`, icon: 'folder', run: () => ctx.openWorktree(wt.path) });
      }
      if (items.length === 1) items.push({ label: br.current ? 'Current branch' : br.commit.slice(0, 7), disabled: true });
      H.popMenu(anchor, items, it => it.run?.(), { label: br.name });
    }

    async function loadCommitFiles(commitId, targetEl) {
      if (!ctx.getCommitFiles || !targetEl) return;
      if (filesCache.has(commitId)) {
        paintFilesList(targetEl, filesCache.get(commitId));
        return;
      }
      targetEl.innerHTML = `<p class="faint">Loading changed files…</p>`;
      try {
        const res = await ctx.getCommitFiles(commitId);
        if (!ctx.isAlive?.() && ctx.isAlive) return;
        const files = Array.isArray(res?.files) ? res.files : [];
        filesCache.set(commitId, files);
        paintFilesList(targetEl, files);
      } catch {
        targetEl.innerHTML = `<p class="faint">Could not load changed files.</p>`;
      }
    }

    function paintFilesList(targetEl, files) {
      if (!files.length) {
        targetEl.innerHTML = `<p class="faint">No file changes in this commit.</p>`;
        return;
      }
      const list = make('ul', 'ws-gg-files');
      for (const f of files.slice(0, 50)) {
        const li = make('li');
        li.innerHTML = `<span class="ws-gg-st num">${esc(f.status || 'M')}</span><span>${esc(f.path)}</span>`;
        list.append(li);
      }
      targetEl.replaceChildren(list);
    }

    function paintDetail(commit, branchesByCommit, worktreesByCommit) {
      if (!commit) {
        detailWrap.hidden = true;
        detailWrap.replaceChildren();
        return;
      }
      detailWrap.hidden = false;
      const brs = (branchesByCommit.get(commit.id) || []).filter(b => showRemote || b.kind === 'local');
      const wts = worktreesByCommit.get(commit.id) || [];

      detailWrap.innerHTML =
        `<div class="ws-gg-det-head">` +
          `<div class="ws-gg-det-title">${esc(commit.subject || '(no commit message)')}</div>` +
          `<button type="button" class="btn btn-icon ws-gg-det-close" aria-label="Close commit details">${H.icon('x')}</button>` +
        `</div>` +
        `<div class="ws-gg-det-meta">` +
          `<span class="num">${esc(commit.short)}</span>` +
          `<span>${esc(commit.author || 'Unknown')}</span>` +
          `<span class="num">${esc(commit.date || '')}</span>` +
        `</div>` +
        `<div class="ws-sp-actions ws-gg-det-acts"></div>` +
        `<div class="ws-gg-det-files" hidden></div>`;

      detailWrap.querySelector('.ws-gg-det-close').onclick = () => {
        selectedId = '';
        paint();
      };

      const acts = detailWrap.querySelector('.ws-gg-det-acts');
      const filesEl = detailWrap.querySelector('.ws-gg-det-files');
      const worktreeByPath = new Map((graphData.worktrees || []).map(w => [w.path, w]));

      for (const b of brs) {
        const wt = b.worktreePath ? worktreeByPath.get(b.worktreePath) : null;
        if (b.kind === 'local' && !b.current && !wt && ctx.switchBranch) {
          const btn = make('button', 'btn sm', `Switch to ${b.name}…`);
          btn.type = 'button';
          btn.onclick = () => ctx.switchBranch(b.ref);
          acts.append(btn);
        }
        if (ctx.addWorktree) {
          const wtBtn = make('button', 'btn sm', `New worktree from ${b.name}…`);
          wtBtn.type = 'button';
          wtBtn.onclick = () => ctx.addWorktree(b.ref, b.name);
          acts.append(wtBtn);
        }
      }
      for (const wt of wts) {
        if (!wt.current && ctx.openWorktree) {
          const openWt = make('button', 'btn sm', `Open ${wt.name}`);
          openWt.type = 'button';
          openWt.onclick = () => ctx.openWorktree(wt.path);
          acts.append(openWt);
        }
      }
      if (ctx.getCommitFiles) {
        const filesBtn = make('button', 'btn sm', 'Changed files');
        filesBtn.type = 'button';
        filesBtn.onclick = () => {
          filesEl.hidden = !filesEl.hidden;
          if (!filesEl.hidden) loadCommitFiles(commit.id, filesEl);
        };
        acts.append(filesBtn);
      }
      if (!acts.children.length) acts.hidden = true;
    }

    function paint() {
      if (!graphData) return;
      const branchesByCommit = new Map();
      for (const b of graphData.branches || []) {
        const arr = branchesByCommit.get(b.commit) || [];
        arr.push(b);
        branchesByCommit.set(b.commit, arr);
      }
      const worktreesByCommit = new Map();
      const worktreeByPath = new Map();
      for (const wt of graphData.worktrees || []) {
        worktreeByPath.set(wt.path, wt);
        if (!wt.commit) continue;
        const arr = worktreesByCommit.get(wt.commit) || [];
        arr.push(wt);
        worktreesByCommit.set(wt.commit, arr);
      }

      paintWorktrees(graphData.worktrees || []);

      const q = filterText.trim().toLowerCase();
      const allCommits = graphData.commits || [];
      const commits = !q ? allCommits : allCommits.filter(c => {
        if (`${c.id} ${c.short} ${c.subject} ${c.author} ${c.date}`.toLowerCase().includes(q)) return true;
        const brs = branchesByCommit.get(c.id) || [];
        if (brs.some(b => (showRemote || b.kind === 'local') && b.name.toLowerCase().includes(q))) return true;
        const wts = worktreesByCommit.get(c.id) || [];
        return wts.some(w => `${w.name} ${w.branch || ''}`.toLowerCase().includes(q));
      });

      if (!commits.length) {
        scrollWrap.innerHTML = `<p class="faint" style="padding:12px">${allCommits.length ? 'No matching commits or branches.' : 'No commits yet in this repository.'}</p>`;
        paintDetail(null, branchesByCommit, worktreesByCommit);
        return;
      }

      const layout = computeGraphLayout(commits, graphData.head, graphData.worktrees);
      const canvas = make('div', 'ws-gg-canvas');
      const svg = svgEl('svg', {
        class: 'ws-gg-svg',
        width: layout.svgWidth,
        height: layout.height,
        viewBox: `0 0 ${layout.svgWidth} ${layout.height}`,
        'aria-hidden': 'true',
      });
      svg.style.width = layout.svgWidth + 'px';
      svg.style.height = layout.height + 'px';

      for (const edge of layout.edges) {
        const attrs = {
          d: edge.d,
          fill: 'none',
          stroke: edge.color,
          'stroke-width': 1.75,
          'stroke-linecap': 'round',
        };
        if (edge.dashed) attrs['stroke-dasharray'] = '2.5 2.5';
        svg.append(svgEl('path', attrs));
      }
      for (const n of layout.nodes) {
        if (n.isHead) {
          svg.append(svgEl('circle', {
            cx: n.x, cy: n.y, r: 6,
            fill: 'none', stroke: n.color, 'stroke-width': 1.4, opacity: 0.75,
          }));
        }
        svg.append(svgEl('circle', {
          cx: n.x, cy: n.y,
          r: n.isMerge ? 4.2 : 3.5,
          fill: n.isWorktree && !n.isHead ? 'var(--display)' : n.color,
          stroke: n.color,
          'stroke-width': 1.8,
        }));
      }

      const rows = make('div', 'ws-gg-rows');
      for (const c of commits) {
        const row = make('div', 'ws-gg-row' + (c.id === selectedId ? ' is-selected' : ''));
        row.dataset.commit = c.id;
        row.tabIndex = 0;
        row.setAttribute('role', 'button');
        row.setAttribute('aria-pressed', String(c.id === selectedId));

        const brs = (branchesByCommit.get(c.id) || []).filter(b => showRemote || b.kind === 'local');
        const wts = worktreesByCommit.get(c.id) || [];
        const refs = make('span', 'ws-gg-refs');

        for (const b of brs) {
          const wt = b.worktreePath ? worktreeByPath.get(b.worktreePath) : null;
          const chip = make('button', 'ws-gg-ref' + (b.current ? ' is-current' : b.kind === 'remote' ? ' is-remote' : wt ? ' is-wt-branch' : ''));
          chip.type = 'button';
          let track = '';
          if (b.ahead) track += ` ↑${b.ahead}`;
          if (b.behind) track += ` ↓${b.behind}`;
          chip.innerHTML = `<span>${esc(b.name)}</span>` + (track ? `<span class="num ws-gg-track">${esc(track)}</span>` : '');
          chip.title = b.upstream ? `${b.name} -> ${b.upstream}${track}` : b.name;
          chip.onclick = e => { e.stopPropagation(); openBranchActions(chip, b, wt); };
          refs.append(chip);
        }

        // Show worktrees that are detached or on non-primary checkouts so worktree locations stand out clearly.
        for (const wt of wts) {
          if (wt.primary && !wt.detached) continue;
          const wtChip = make('button', 'ws-gg-ref ws-gg-wt' + (wt.current ? ' is-cur-wt' : ''));
          wtChip.type = 'button';
          wtChip.textContent = wt.name;
          wtChip.title = `Worktree: ${wt.path}`;
          wtChip.onclick = e => {
            e.stopPropagation();
            if (!wt.current && ctx.openWorktree) ctx.openWorktree(wt.path);
            else focusCommitRow(c.id);
          };
          refs.append(wtChip);
        }

        const subj = make('span', 'ws-gg-subj', c.subject || '(no commit message)');
        const sha = make('span', 'ws-gg-sha num', c.short);
        const date = make('span', 'ws-gg-date num', c.date || '');
        row.append(refs, subj, sha, date);
        const select = () => { selectedId = selectedId === c.id ? '' : c.id; paint(); };
        row.onclick = select;
        row.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(); }
        };
        rows.append(row);
      }

      canvas.append(svg, rows);
      scrollWrap.replaceChildren(canvas);

      if (graphData.truncated && !q) {
        const more = make('div', 'ws-gg-more');
        const btn = make('button', 'btn sm', `Load more (${limit} shown)`);
        btn.type = 'button';
        btn.onclick = () => { limit = Math.min(200, limit + 80); refresh(); };
        more.append(btn);
        scrollWrap.append(more);
      }

      const selectedCommit = commits.find(c => c.id === selectedId) || null;
      paintDetail(selectedCommit, branchesByCommit, worktreesByCommit);
    }

    async function refresh() {
      if (!ctx.getGraph) {
        scrollWrap.innerHTML = `<p class="faint" style="padding:12px">Git graph is unavailable in this view.</p>`;
        return;
      }
      try {
        const data = await ctx.getGraph(limit);
        if (ctx.isAlive && !ctx.isAlive()) return;
        if (!data) {
          wtWrap.hidden = true;
          detailWrap.hidden = true;
          scrollWrap.innerHTML = `<p class="faint" style="padding:12px">This folder is not a Git repository.</p>`;
          return;
        }
        graphData = data;
        paint();
      } catch (err) {
        if (ctx.isAlive && !ctx.isAlive()) return;
        scrollWrap.innerHTML = `<p class="faint" style="padding:12px">${esc(err?.message || 'Could not load Git graph.')}</p>`;
      }
    }

    container.querySelectorAll('[data-gg-scope]').forEach(btn => {
      btn.onclick = () => {
        showRemote = btn.dataset.ggScope === 'all';
        container.querySelectorAll('[data-gg-scope]').forEach(b => b.classList.toggle('active', b === btn));
        paint();
      };
    });
    searchInput.oninput = () => { filterText = searchInput.value || ''; paint(); };
    container.querySelector('[data-gg-add-wt]')?.addEventListener('click', () => ctx.addWorktree?.());
    container.querySelector('[data-gg-refresh]').onclick = () => refresh();

    await refresh();
  };
})();
