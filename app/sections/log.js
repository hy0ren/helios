/* Command center > Activity log: the system-wide history of what Helios and its agents did, one day group at a time.
   Answers "what happened overnight?" (the readout) and "why did this agent do that?" (expandable steps).
   Agent city's Live activity is the live per-building feed; this page links to it rather than repeating it.
   Reads Helios.state.agents.paused and Helios.state.command.mcpApproved, so pauses and the Calendar MCP
   approval made on other pages show up here with the time they happened. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ic = H.icon;
  const L = H.state.log || (H.state.log = { out: 'all', q: '', open: {}, events: [], seen: null });
  const T0 = Date.now(), NOW0 = 592; /* sample clock: 9:52 AM, running on in real time like Agent city */
  const nowMin = () => H.live ? (d => d.getHours() * 60 + d.getMinutes())(new Date()) : NOW0 + Math.floor((Date.now() - T0) / 60000);
  const fm = (m) => { const d = ((m % 1440) + 1440) % 1440, hh = Math.floor(d / 60); return `${hh % 12 || 12}:${String(d % 60).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`; };
  const pm = (t) => {
    const m = String(t || '').match(/(\d+):(\d+)\s*(AM|PM)?/i);
    if (!m) return 0;
    const a = +m[1], b = +m[2], p = m[3] ? m[3].toUpperCase() : '';
    return (p ? (a % 12 + (p === 'PM' ? 12 : 0)) : a) * 60 + b;
  };

  const TOOLS = { cc: 'Claude Code', codex: 'Codex', oc: 'OpenCode', gen: 'Qwen3.8 Flash Next', mcp: 'MCP servers' };
  /* agent jobs from the brain name their target, not the prototype's tool keys */
  const LIVE_TOOLS = { claude: 'Claude Code', 'local-coder': 'Local model', 'local-general': 'Local model' };
  const toolName = (t) => TOOLS[t] || LIVE_TOOLS[t] || t;
  const OUT = { run: ['Running', 'run'], done: ['Done', 'done'], fail: ['Failed', 'warn'], need: ['Waiting on you', 'need'], cancel: ['Cancelled', 'sched'], pause: ['Paused by you', 'sched'] };
  /* agent: [name, usual tool, building] (Agent city canon, plus Helios itself) */
  const AG = { helios: ['Helios', 'gen', 'b-hq'], scout: ['Scout', 'cc', 'b-clothing'], ledger: ['Ledger', 'oc', 'b-clothing'], sketch: ['Sketch', 'cc', 'b-clothing'],
    builder: ['Builder', 'cc', 'b-print'], lister: ['Lister', 'oc', 'b-print'], recruiter: ['Recruiter', 'codex', 'b-career'], tailor: ['Tailor', 'codex', 'b-career'],
    reader: ['Reader', 'gen', 'b-research'], scribe: ['Scribe', 'cc', 'b-research'], herald: ['Herald', 'gen', 'b-hq'], librarian: ['Librarian', 'gen', 'b-hq'],
    sync: ['Sync', 'gen', 'b-hq'], triage: ['Triage', 'gen', 'b-hq'] };
  const DAYS = { 0: 'Today, Tue Oct 20', '-1': 'Yesterday, Mon Oct 19', '-3': 'Saturday, Oct 17' };
  /* live runs (brain log) can name any agent and any day: fall back instead of throwing */
  const ag = (id) => AG[id] || [id, 'gen', 'b-hq'];
  const dayOf = (d) => (!H.live && DAYS[d]) || (d === 0 ? 'Today' : d === -1 ? 'Yesterday' : `${-d} days ago`);

  /* seed, newest first. d: day offset from today. steps: [verb, detail]; touched: files and accounts; go: [label, href] */
  const SEED = H.data.collection('runs', H.fixtures.runs);

  /* changes made elsewhere this session: record when they happened, on any page render */
  const paused = () => (H.state.agents && H.state.agents.paused) || {};
  const approved = () => !!(H.state.command && H.state.command.mcpApproved);
  const ev = (id, kind) => L.events.unshift({ n: L.events.reduce((m, e) => Math.max(m, e.n), 0) + 1, t: fm(nowMin()), id, kind });
  function sync() {
    const now = { paused: Object.keys(paused()).filter(k => paused()[k] && AG[k]), mcp: approved() };
    const before = L.seen || { paused: [], mcp: false };
    L.seen = now;   /* first look: whatever is already paused or approved happened this session */
    now.paused.filter(id => !before.paused.includes(id)).forEach(id => ev(id, 'pause'));
    before.paused.filter(id => !now.paused.includes(id)).forEach(id => ev(id, 'resume'));
    if (now.mcp && !before.mcp) ev('sync', 'mcp');
    if (!now.mcp && before.mcp) L.events = L.events.filter(e => e.kind !== 'mcp');   /* Undo means it never happened */
  }
  H.on('render', sync);

  function entries() {
    const live = L.events.map(e => {
      const [n, tool, b] = ag(e.id);
      if (e.kind === 'mcp') return { key: 'l' + e.n, d: 0, t: e.t, id: 'sync', tool: 'gen', out: 'run', x: 'Installing the Google Calendar MCP in Cursor. You approved it',
        steps: [['Approved', `by you at ${esc(e.t)}`], ['Writing', 'the Google Calendar server into Cursor’s MCP config'], ['Next', 'a test call, calendar.list_events']], touched: ['~/.cursor/mcp.json'], go: ['Open MCP servers', '#/plugins/mcp'] };
      return { key: 'l' + e.n, d: 0, t: e.t, id: e.id, tool, out: e.kind === 'pause' ? 'pause' : 'done', x: e.kind === 'pause' ? `Paused by you from Agent city. ${n} stops until you resume it` : `Resumed by you. ${n} is back on its schedule`,
        steps: [[e.kind === 'pause' ? 'Paused' : 'Resumed', `with the controls in Agent city at ${esc(e.t)}`]], touched: [], go: ['Open ' + n + '’s building', '#/agents/' + b] };
    });
    /* the Calendar MCP request reads as answered once you approve it */
    const seed = SEED.map(e => (e.id === 'sync' && e.out === 'need' && approved() ? Object.assign({}, e, { out: 'done', x: 'Asked to install the Google Calendar MCP in Cursor. You approved it' }) : e));
    return live.concat(seed).map(e => Object.assign(e, { at: e.d * 1440 + pm(e.t) })).sort((a, b) => b.at - a.at);
  }

  const ON = -60, OFF = 420; /* overnight: 11 PM to 7 AM */
  const match = (e) => (L.out === 'all' || e.out === L.out) &&
    (!L.q.trim() || [ag(e.id)[0], toolName(e.tool), e.via, e.x, OUT[e.out][0]].concat(e.touched, e.steps.map(s => s.join(' '))).join(' ').toLowerCase().includes(L.q.trim().toLowerCase()));
  const aiOf = (e) => h.ai(`${ag(e.id)[0]}, ${e.d ? dayOf(e.d).split(',')[0] + ' ' : ''}${e.t}\n${e.x}. ${OUT[e.out][0]}, in ${e.via || toolName(e.tool)}. Touched: ${e.touched.join(', ') || 'nothing'}.`, 'agent',
    e.out === 'fail' || e.out === 'cancel' ? 'Why did this happen?|Retry it' : 'Why did it do this?');

  /* one run: what happened is the title, who and where is the description, the time is the trail; steps open under it */
  function row(e, open = !!L.open[e.key]) {
    const label = OUT[e.out][0].toLowerCase();
    const state = e.out === 'done' ? '' : e.out === 'fail' ? ', <span class="lg-fail">failed</span>' : `, ${label}`;
    const who = `${esc(ag(e.id)[0])}, <span class="lg-tool">${esc(e.via || toolName(e.tool))}</span>`;
    const steps = e.steps.map(([v, x]) => `<li><span class="lg-v">${esc(v)}</span><span>${esc(x)}</span></li>`).join('');
    const touched = e.touched.length ? `<div class="lg-touch"><span class="lg-v">Touched</span><span>${e.touched.map(t => `<code>${esc(t)}</code>`).join(' ')}</span></div>` : '';
    const id = `lg-d-${esc(e.key)}`;
    return `<li class="lg-row ${esc(e.out)}${open ? ' open' : ''}" data-key="${esc(e.key)}"${aiOf(e)}>` +
      h.lrow(esc(e.x), who + state, `<time class="num">${esc(e.t)}</time>`, { button: true, cls: 'lg-head', attrs: `aria-expanded="${open}" aria-controls="${id}"` }) +
      `<div class="lg-detail" id="${id}"${open ? '' : ' hidden'}><ol class="lg-steps">${steps}</ol>${touched}` +
      `<div class="lg-acts"><a class="btn sm" href="${esc(e.go[1])}">${ic('external', 's14')}${esc(e.go[0])}</a>` +
      `${h.button('Ask Helios why', { variant: 'arc', size: 'sm', icon: 'reticle', attrs: 'data-lg="why"' })}</div></div></li>`;
  }

  /* one group per day, newest first; a run lands under the day it ran */
  function timeline(all) {
    if (!all.length) return h.group('', h.empty('Nothing has run yet. Every job and agent run lands here with its steps. Start one from Jobs.', '<a class="btn sm" href="#/briefing/jobs">Open jobs</a>'));
    const list = all.filter(match);
    if (!list.length) return h.group('', h.empty(`Nothing in the log matches${L.q.trim() ? ` “${esc(L.q.trim())}”` : ''} with these filters. Clear them to see all ${all.length} entries.`, h.button('Clear filters', { size: 'sm', attrs: 'data-lg="clear"' })));
    const days = [];
    list.forEach(e => { const last = days[days.length - 1]; if (last && last.d === e.d) last.rows.push(row(e)); else days.push({ d: e.d, rows: [row(e)] }); });
    return days.map(g => h.group(dayOf(g.d), `<ol class="lg-list">${g.rows.join('')}</ol>`)).join('');
  }

  /* the search and the outcome select sit in the page head: they are the only filters */
  function filters() {
    const opt = (pairs, v) => pairs.map(([k, l]) => `<option value="${k}"${v === k ? ' selected' : ''}>${esc(l)}</option>`).join('');
    return `<label class="lg-q">${ic('search', 's16')}<span class="sr-only">Search the log</span><input class="input" type="search" data-lgf="q" autocomplete="off" placeholder="Search runs, files, accounts" value="${esc(L.q)}"></label>` +
      `<label class="lg-sel"><span class="sr-only">Outcome</span><select class="input" data-lgf="out">${opt([['all', 'All runs']].concat(Object.entries(OUT).map(([k, v]) => [k, v[0]])), L.out)}</select></label>`;
  }

  const selectedJob = () => H.live && /^job-[0-9a-f-]{36}$/.test(H.query?.job) ? H.query.job : '';
  H.addViews('command', {
    log: {
      live: true,   /* runs come from the brain's event log in live mode */
      render() {
        sync();
        if (selectedJob()) return h.pageHead('Activity log', 'Run details', '<a class="btn" href="#/command/log">All runs</a>') +
          '<div class="u-col"><div class="lg-tl-body" aria-live="polite">Loading run…</div></div>';
        const all = entries(), night = all.filter(e => e.at >= ON && e.at < OFF), wait = all.filter(e => e.out === 'need').length;
        const c = night.find(e => e.out === 'cancel'), failed = night.filter(e => e.out === 'fail').length;
        const sub = `While you slept, agents ran ${night.length} times and ${failed ? failed + ' failed' : 'nothing failed'}.` +
          (c ? ` ${esc(ag(c.id)[0])} ${esc(c.x.charAt(0).toLowerCase() + c.x.slice(1))}.` : '') + ` ${wait ? (wait === 1 ? 'One thing waits' : wait + ' things wait') : 'Nothing waits'} on you.`;
        return h.pageHead('Activity log', sub, filters() +`<a class="btn btn-ghost" href="#/agents/activity">${ic('activity', 's16')}Live activity</a>`) +
          `<div class="u-col"><div class="lg-tl-body" aria-live="polite">${timeline(all)}</div></div>`;
      },
      mount(el) {
        const body = el.querySelector('.lg-tl-body');
        const id = selectedJob();
        let selected;
        if (id) {
          const show = run => {
            if (!body.isConnected || selectedJob() !== id) return;
            selected = run;
            body.innerHTML = h.group(dayOf(run.d), `<ol class="lg-list">${row(run, true)}</ol>`);
          };
          const local = entries().find(e => e.key === id);
          if (local) show(local);
          else H.call('POST', '/api/activity', {jobId:id}).then(result => show(result.run))
            .catch(error => { if (body.isConnected) body.textContent = error.message; });
        }
        const refresh = () => { body.innerHTML = timeline(entries()); };
        const toggle = (li, open) => {
          if (!id) L.open[li.dataset.key] = open;
          li.classList.toggle('open', open);
          li.querySelector('.lg-head').setAttribute('aria-expanded', open);
          H.motion ? H.motion.disclosure(li.querySelector('.lg-detail'), open) : (li.querySelector('.lg-detail').hidden = !open);
        };
        el.addEventListener('input', (e) => { const f = e.target.dataset.lgf; if (f) { L[f] = e.target.value; refresh(); } });
        el.addEventListener('click', (e) => {
          const t = e.target.closest('.lg-head,[data-lg]');
          if (!t) return;
          if (t.classList.contains('lg-head')) toggle(t.closest('.lg-row'), t.getAttribute('aria-expanded') !== 'true');
          else if (t.dataset.lg === 'clear') {
            Object.assign(L, { out: 'all', q: '' });
            el.querySelectorAll('[data-lgf]').forEach(f => { f.value = L[f.dataset.lgf]; });
            refresh();
          } else if (t.dataset.lg === 'why') {
            const li = t.closest('.lg-row'), e2 = selected || entries().find(x => x.key === li.dataset.key);
            H.panel.open();
            H.panel.ask(`Why did ${ag(e2.id)[0]} do this?`, { title: `${ag(e2.id)[0]}, ${e2.t}`, context: `${e2.x}. Steps: ${e2.steps.map(s => s.join(' ')).join('; ')}.` });
          }
        });
      }
    }
  });
})();
