/* Command center > Activity log: the system-wide history of what Helios and its agents did.
   Answers "what happened overnight?" (the Overnight tape) and "why did this agent do that?" (expandable steps).
   Agent city's Live activity is the live per-building feed; this page links to it rather than repeating it.
   Reads Helios.state.agents.paused and Helios.state.command.mcpApproved, so pauses and the Calendar MCP
   approval made on other pages show up here with the time they happened. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ic = H.icon;
  const L = H.state.log || (H.state.log = { agent: 'all', tool: 'all', out: 'all', q: '', open: {}, events: [], seen: null });
  const T0 = Date.now(), NOW0 = 592; /* sample clock: 9:52 AM, running on in real time like Agent city */
  const nowMin = () => NOW0 + Math.floor((Date.now() - T0) / 60000);
  const fm = (m) => { const d = ((m % 1440) + 1440) % 1440, hh = Math.floor(d / 60); return `${hh % 12 || 12}:${String(d % 60).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`; };
  const pm = (t) => { const [, a, b, p] = t.match(/(\d+):(\d+) (AM|PM)/); return (+a % 12 + (p === 'PM' ? 12 : 0)) * 60 + +b; };

  const TOOLS = { cc: 'Claude Code', codex: 'Codex', oc: 'OpenCode', gen: 'Helios General 235B', coder: 'Helios Coder 80B', mcp: 'MCP servers' };
  /* agent jobs from the brain name their target, not the prototype's tool keys */
  const LIVE_TOOLS = { claude: 'Claude Code', 'local-coder': 'Helios Coder', 'local-general': 'Helios General' };
  const toolName = (t) => TOOLS[t] || LIVE_TOOLS[t] || t;
  const OUT = { run: ['Running', 'run'], done: ['Done', 'done'], fail: ['Failed', 'warn'], need: ['Waiting on you', 'need'], cancel: ['Cancelled', 'sched'], pause: ['Paused by you', 'sched'] };
  /* agent: [name, usual tool, building] (Agent city canon, plus Helios itself) */
  const AG = { helios: ['Helios', 'gen', 'b-hq'], scout: ['Scout', 'cc', 'b-clothing'], ledger: ['Ledger', 'oc', 'b-clothing'], sketch: ['Sketch', 'cc', 'b-clothing'],
    builder: ['Builder', 'cc', 'b-print'], lister: ['Lister', 'oc', 'b-print'], recruiter: ['Recruiter', 'codex', 'b-career'], tailor: ['Tailor', 'codex', 'b-career'],
    reader: ['Reader', 'gen', 'b-research'], scribe: ['Scribe', 'cc', 'b-research'], herald: ['Herald', 'gen', 'b-hq'], librarian: ['Librarian', 'gen', 'b-hq'],
    sync: ['Sync', 'coder', 'b-hq'], triage: ['Triage', 'gen', 'b-hq'] };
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
      if (e.kind === 'mcp') return { key: 'l' + e.n, d: 0, t: e.t, id: 'sync', tool: 'coder', out: 'run', x: 'Installing the Google Calendar MCP in Cursor. You approved it',
        steps: [['Approved', `by you at ${esc(e.t)}`], ['Writing', 'the Google Calendar server into Cursor’s MCP config'], ['Next', 'a test call, calendar.list_events']], touched: ['~/.cursor/mcp.json'], go: ['Open MCP servers', '#/plugins/mcp'] };
      return { key: 'l' + e.n, d: 0, t: e.t, id: e.id, tool, out: e.kind === 'pause' ? 'pause' : 'done', x: e.kind === 'pause' ? `Paused by you from Agent city. ${n} stops until you resume it` : `Resumed by you. ${n} is back on its schedule`,
        steps: [[e.kind === 'pause' ? 'Paused' : 'Resumed', `with the controls in Agent city at ${esc(e.t)}`]], touched: [], go: ['Open ' + n + '’s building', '#/agents/' + b] };
    });
    /* the Calendar MCP request reads as answered once you approve it */
    const seed = SEED.map(e => (e.id === 'sync' && e.out === 'need' && approved() ? Object.assign({}, e, { out: 'done', x: 'Asked to install the Google Calendar MCP in Cursor. You approved it' }) : e));
    return live.concat(seed).map(e => Object.assign(e, { at: e.d * 1440 + pm(e.t) })).sort((a, b) => b.at - a.at);
  }

  const ON = -60, OFF = 420; /* overnight: 11 PM to 7 AM */
  const match = (e) => (L.agent === 'all' || e.id === L.agent) && (L.tool === 'all' || e.tool === L.tool) && (L.out === 'all' || e.out === L.out) &&
    (!L.q.trim() || [ag(e.id)[0], toolName(e.tool), e.via, e.x, OUT[e.out][0]].concat(e.touched, e.steps.map(s => s.join(' '))).join(' ').toLowerCase().includes(L.q.trim().toLowerCase()));
  const aiOf = (e) => h.ai(`${ag(e.id)[0]}, ${e.d ? dayOf(e.d).split(',')[0] + ' ' : ''}${esc(e.t)}\n${esc(e.x)}. ${OUT[e.out][0]}, in ${e.via || toolName(e.tool)}. Touched: ${e.touched.join(', ') || 'nothing'}.`, 'agent',
    e.out === 'fail' || e.out === 'cancel' ? 'Why did this happen?|Retry it' : 'Why did it do this?');

  /* the overnight tape: 8 hours of ticks, one mark per run */
  function overnight(all) {
    const night = all.filter(e => e.at >= ON && e.at < OFF);
    const n = (k) => night.filter(e => e.out === k).length;
    const X = (m) => ((m - ON) / (OFF - ON) * 100).toFixed(2);
    let ticks = '';
    for (let m = ON; m <= OFF; m += 30) ticks += `<i class="lg-tk${m % 60 ? '' : ' maj'}" style="left:${X(m)}%"></i>` + (m % 60 ? '' : `<span class="lg-tl num" style="left:${X(m)}%">${fm(m).replace(':00', '')}</span>`);
    const marks = night.map(e => `<button type="button" class="lg-mk ${esc(e.out)}" style="left:${X(e.at)}%" data-jump="${esc(e.key)}" data-tip="${esc(e.t + ', ' + ag(e.id)[0] + ': ' + OUT[e.out][0].toLowerCase())}" aria-label="${esc(`${esc(e.t)}, ${ag(e.id)[0]}, ${esc(e.x)}, ${OUT[e.out][0]}`)}"></button>`).join('');
    const read = [['done', 'Done'], ['fail', 'Failed'], ['cancel', 'Cancelled'], ['need', 'Waiting on you']]
      .map(([k, l]) => `<div class="lg-ro${n(k) ? ' on ' + k : ''}"><b class="num">${n(k)}</b><span>${l}</span></div>`).join('');
    return h.panel('Overnight', '11 PM to 7 AM', `<div class="lg-night"><div class="lg-ros"><div class="lg-ro tot"><b class="num">${night.length}</b><span>Runs</span></div>${read}</div>` +
      `<div class="lg-tape" role="group" aria-label="Runs overnight, by time">${ticks}<i class="lg-base"></i>${marks}</div></div>`,
      { status: n('fail') ? 'warn' : 'ok', foot: `Agent city shows what each building is doing right now. <a href="#/agents/activity">Open live activity</a>` });
  }

  function row(e) {
    const open = !!L.open[e.key], [ol, tone] = OUT[e.out];
    const steps = e.steps.map(([v, x]) => `<li><span class="lg-v">${esc(v)}</span><span>${esc(x)}</span></li>`).join('');
    const touched = e.touched.length ? `<div class="lg-touch"><span class="lg-v">Touched</span><span>${e.touched.map(t => `<code>${esc(t)}</code>`).join(' ')}</span></div>` : '';
    return `<li class="lg-row ${esc(e.out)}${open ? ' open' : ''}" data-key="${esc(e.key)}"${aiOf(e)}>` +
      `<button type="button" class="lg-head" aria-expanded="${open}" aria-controls="lg-d-${esc(e.key)}">` +
        `<time class="num">${esc(e.t)}</time><i class="lg-dot" aria-hidden="true"></i>` +
        `<span class="lg-main"><span class="lg-x"><b>${esc(ag(e.id)[0])}</b> ${esc(e.x)}</span><span class="lg-tool">${esc(e.via || toolName(e.tool))}</span></span>` +
        `${h.pill(ol, tone)}${ic('chevron-down', 's16 lg-chev')}</button>` +
      `<div class="lg-detail" id="lg-d-${esc(e.key)}"${open ? '' : ' hidden'}><ol class="lg-steps">${steps}</ol>${touched}` +
        `<div class="lg-acts"><a class="btn sm" href="${esc(e.go[1])}">${ic('external', 's14')}${esc(e.go[0])}</a>` +
        `${h.button('Ask Helios why', { variant: 'arc', size: 'sm', icon: 'reticle', attrs: 'data-lg="why"' })}</div></div></li>`;
  }

  function timeline(all) {
    const list = all.filter(match);
    if (!all.length) return h.empty('Nothing has run yet. Every job and agent run lands here with its steps. Start one from Jobs.', '<a class="btn sm" href="#/command/jobs">Open jobs</a>');
    if (!list.length) return h.empty(`Nothing in the log matches${L.q.trim() ? ` “${esc(L.q.trim())}”` : ''} with these filters. Clear them to see all ${all.length} entries.`, h.button('Clear filters', { size: 'sm', attrs: 'data-lg="clear"' }));
    let html = '', day = null, hr = null;
    list.forEach(e => {
      if (e.d !== day) { if (day !== null) html += '</ol>'; day = e.d; hr = null; html += `<div class="day">${dayOf(e.d)}</div><ol class="lg-list">`; }
      const hh = Math.floor(e.at / 60);
      if (hh !== hr) { hr = hh; html += `<li class="lg-hr" aria-hidden="true"><span class="num">${fm(hh * 60).replace(':00', '')}</span></li>`; }
      html += row(e);
    });
    return html + '</ol>';
  }

  function filters(all) {
    const opt = (pairs, v) => pairs.map(([k, l]) => `<option value="${k}"${v === k ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const agents = Object.keys(AG).filter(id => all.some(e => e.id === id)).map(id => [id, AG[id][0]]);
    return `<div class="lg-filters">` +
      `<label class="lg-q">${ic('search', 's16')}<span class="sr-only">Search the log</span><input class="input" type="search" data-lgf="q" autocomplete="off" placeholder="Search runs, files, accounts" value="${esc(L.q)}"></label>` +
      `<label class="lg-sel"><span class="sr-only">Agent</span><select class="input" data-lgf="agent">${opt([['all', 'All agents']].concat(agents), L.agent)}</select></label>` +
      `<label class="lg-sel"><span class="sr-only">Tool</span><select class="input" data-lgf="tool">${opt([['all', 'All tools']].concat(H.live ? [...new Set(all.map(e => e.tool))].map(t => [t, toolName(t)]) : Object.entries(TOOLS)), L.tool)}</select></label>` +
      `<label class="lg-sel"><span class="sr-only">Outcome</span><select class="input" data-lgf="out">${opt([['all', 'All outcomes']].concat(Object.entries(OUT).map(([k, v]) => [k, v[0]])), L.out)}</select></label></div>`;
  }

  H.addViews('command', {
    log: {
      live: true,   /* runs come from the brain's event log in live mode */
      render() {
        sync();
        const all = entries(), night = all.filter(e => e.at >= ON && e.at < OFF), wait = all.filter(e => e.out === 'need').length;
        const c = night.find(e => e.out === 'cancel'), failed = night.filter(e => e.out === 'fail').length;
        const sub = `While you slept, agents ran ${night.length} times and ${failed ? failed + ' failed' : 'nothing failed'}.` +
          (c ? ` ${ag(c.id)[0]} ${c.x.charAt(0).toLowerCase() + c.x.slice(1)}.` : '') + ` ${wait ? (wait === 1 ? 'One thing waits' : wait + ' things wait') : 'Nothing waits'} on you.`;
        return h.pageHead('Activity log', sub, `<a class="btn btn-ghost" href="#/agents/activity">${ic('activity', 's16')}Live activity</a>`) +
          overnight(all) +
          h.panel('Timeline', `<span data-lg="count">${all.filter(match).length} of ${all.length}</span>`, filters(all) + `<div class="lg-tl-body" aria-live="polite">${timeline(all)}</div>`, { status: 'none', cls: 'lg-panel' });
      },
      mount(el) {
        const body = el.querySelector('.lg-tl-body');
        const refresh = () => { const all = entries(); body.innerHTML = timeline(all); el.querySelector('[data-lg="count"]').textContent = `${all.filter(match).length} of ${all.length}`; };
        const toggle = (li, open) => {
          L.open[li.dataset.key] = open;
          li.classList.toggle('open', open);
          li.querySelector('.lg-head').setAttribute('aria-expanded', open);
          H.motion ? H.motion.disclosure(li.querySelector('.lg-detail'), open) : (li.querySelector('.lg-detail').hidden = !open);
        };
        el.addEventListener('input', (e) => { const f = e.target.dataset.lgf; if (f) { L[f] = e.target.value; refresh(); } });
        el.addEventListener('click', (e) => {
          const t = e.target.closest('.lg-head,[data-lg],[data-jump]');
          if (!t) return;
          if (t.classList.contains('lg-head')) toggle(t.closest('.lg-row'), t.getAttribute('aria-expanded') !== 'true');
          else if (t.dataset.jump) {
            Object.assign(L, { agent: 'all', tool: 'all', out: 'all', q: '' });
            el.querySelectorAll('[data-lgf]').forEach(f => { f.value = L[f.dataset.lgf]; });
            refresh();
            const li = body.querySelector(`.lg-row[data-key="${CSS.escape(t.dataset.jump)}"]`);
            if (li) { if (!L.open[li.dataset.key]) toggle(li, true); li.scrollIntoView({ block: 'center', behavior: H.motion && H.motion.reduced() ? 'auto' : 'smooth' }); li.querySelector('.lg-head').focus({ preventScroll: true }); }
          } else if (t.dataset.lg === 'clear') {
            Object.assign(L, { agent: 'all', tool: 'all', out: 'all', q: '' });
            el.querySelectorAll('[data-lgf]').forEach(f => { f.value = L[f.dataset.lgf]; });
            refresh();
          } else if (t.dataset.lg === 'why') {
            const li = t.closest('.lg-row'), e2 = entries().find(x => x.key === li.dataset.key);
            H.panel.open();
            H.panel.ask(`Why did ${ag(e2.id)[0]} do this?`, { title: `${ag(e2.id)[0]}, ${e2.t}`, context: `${e2.x}. Steps: ${e2.steps.map(s => s.join(' ')).join('; ')}.` });
          }
        });
      }
    }
  });
})();
