/* Command center: overview (voice console), jobs, Studio health, local models, offline knowledge, recent chats.
   Views only; the shell owns the frame, the panel, the orb renderer and right-click assist. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ic = H.icon, plural = h.plural;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const S = H.state.command || (H.state.command = {});
  const NOW = '9:52 AM';
  if (!document.getElementById('cx-mono')) {
    const l = document.createElement('link');
    l.id = 'cx-mono'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&display=swap';
    addEventListener('load', () => document.head.appendChild(l), { once: true });   /* never hold the page back for a web font */
  }

  /* aria-pressed groups (.seg / .chips): mark the pressed one */
  const pressed = (on) => ` aria-pressed="${on ? 'true' : 'false'}"`;

  /* add a Daniel entry to the panel log (the shell exposes say() for Helios, not for the user) */
  function logMe(text) {
    const t = document.getElementById('hp-thread');
    if (!t) return;
    const d = document.createElement('div');
    d.className = 'entry me';
    d.innerHTML = `<div class="who"><b>Daniel</b><span>${NOW}</span></div><p></p>`;
    d.querySelector('p').textContent = text;
    t.appendChild(d);
    t.scrollTop = t.scrollHeight;
  }

  /* ================= shared data ================= */
  const JOBS = H.data.collection('jobs', H.fixtures.jobs);
  const TOOL_CATS = [['all', 'All tools'], ['cc', 'Claude Code'], ['codex', 'Codex'], ['cursor', 'Cursor'], ['opencode', 'OpenCode'], ['hermes', 'Hermes'], ['local', 'Local models']];
  const STATUS = [['all', 'All'], ['run', 'Running'], ['need', 'Needs you'], ['sched', 'Scheduled'], ['done', 'Done'], ['fail', 'Failed']];
  const PILL = { run: ['Running', 'run'], need: ['Needs you', 'need'], sched: ['Scheduled', 'sched'], done: ['Done', 'done'], fail: ['Failed', 'warn'] };
  const job = (id) => JOBS.find(j => j.id === id) || {id,t:'Job unavailable',agent:'',tool:'',proj:'',ctx:'This source has no matching job.',st:'sched',prog:'Unavailable',appr:'',when:''};
  /* every job is a job item; approvals and the failed run list their own actions first */
  const jobAi = (j, extra) => h.ai(`${esc(j.t)}\n${esc(j.agent)} in ${esc(j.tool)}, for ${esc(j.proj)}. ${esc(j.ctx)}${extra ? ' ' + extra : ''}`, 'job', effSt(j) === 'need' || j.st === 'fail' ? j.acts : '');

  /* live state shared by Overview and Jobs */
  if (S.boards == null) S.boards = 12;
  if (S.swimsAdded == null) S.swimsAdded = true;   /* approved in the Oct 17 chat; the queue only holds today's two */
  const internPct = () => Math.round(S.boards / 40 * 100);
  /* Recruiter scans one more board every few seconds; Overview and Jobs both show it live */
  function tickBoards(el) {
    if (S.boards >= 40 || ((H.state.agents || {}).paused || {}).recruiter || H.policy.decision('recruiter','read') !== 'allow') return;
    S.boards++;
    const p = internPct();
    el.querySelectorAll('[data-live-meta="intern"]').forEach(n => { n.textContent = S.boards + ' of 40 boards'; });
    el.querySelectorAll('[data-live="intern"] i').forEach(n => { n.style.width = p + '%'; });
    el.querySelectorAll('[data-live="intern"] .jb-mpct').forEach(n => { n.textContent = p + '%'; });
    el.querySelectorAll('[data-live-prog="intern"]').forEach(n => {
      const pl = n.querySelector('.prog'); pl.setAttribute('aria-valuenow', p); pl.querySelector('i').style.width = p + '%';
      n.querySelector('.pct').textContent = p + '%';
    });
  }
  /* agent counts follow Agent city: its pauses (Helios.state.agents.paused) and the shared Calendar MCP approval */
  const WORKING = ['scout', 'ledger', 'builder', 'recruiter', 'librarian'], SCHEDULED = ['sketch', 'lister', 'tailor', 'reader', 'scribe', 'herald', 'triage'];
  const paused = (id) => !!(H.state.agents && H.state.agents.paused && H.state.agents.paused[id]);
  const workingCount = () => WORKING.filter(id => !paused(id)).length + (S.mcpApproved && !paused('sync') ? 1 : 0);
  const syncWaits = () => !S.mcpApproved && !paused('sync');
  const scheduledCount = () => SCHEDULED.filter(id => !paused(id)).length;
  const waitingCount = () => 2 - (S.mcpApproved ? 1 : 0);

  /* shared with Plugins (H.approveMcp): one approval for Sync's Calendar MCP install in Cursor */
  const approveMcp = H.approveMcp = function (after) {
    if (S.mcpApproved) return;
    if (!H.policy.execute('sync', 'install', {approved: true, detail:'Install Google Calendar MCP in Cursor; read and create events'}, () => { S.mcpApproved = true; }).ok) return;
    after && after();
    H.toast('Approved the Google Calendar MCP install', { action: { label: 'Undo', run: () => { S.mcpApproved = false; after && after(); } } });
  };
  function reviewApps() {
    S.jobFilter = { tool: 'all', status: 'need' };
    H.navigate('briefing', 'jobs');
  }

  /* ================= Overview: the voice console ================= */
  const SCRIPTS = [
    { heard: 'Move career fair prep to two and let Recruiter know.',
      reply: 'Done. Career fair prep is now at 2:00 PM on Zoom, and Recruiter has the new time.',
      after: (el) => { S.fairMoved = true; H.rerender(); } },
    { heard: 'What’s my long run this weekend?',
      reply: 'Nineteen miles on Saturday, with the last three at goal pace, 8:34 a mile. Take a gel every 40 minutes. Next week’s 20 is your longest before Dec 6.' }
  ];

  function ovNeeds() {
    const apps = `<div class="item" tabindex="0"${h.ai('Review 3 internship applications\nPrepared by Recruiter in Codex for Fathom Systems, Brightline Energy and Northbeam Analytics. Tailor matched your resume to each posting. Recruiter drafts only. Send reviewed applications yourself in the source app.', 'job', 'Review applications|Open source app to send|Edit cover letters')}>` +
      `<div class="t">Review 3 internship applications</div><div class="act"><span class="s">From Recruiter</span>${h.button('Review', { variant: 'primary', attrs: 'data-act="review"' })}</div></div>`;
    const mcp = S.mcpApproved
      ? `<div class="item" tabindex="0"${h.ai('Google Calendar MCP in Cursor\nApproved. Sync is installing it now.', 'job')}><div class="t">Google Calendar MCP</div><div class="s">Approved. Sync is installing it in Cursor.</div></div>`
      : `<div class="item" tabindex="0"${h.ai('Install Google Calendar MCP in Cursor\nSync wants to add the Google Calendar MCP server to Cursor so it matches Claude Code and Codex. It can read and create events.', 'job', 'Approve install|See what it can access')}>` +
        `<div class="t">Install Google Calendar MCP in Cursor</div><div class="act"><span class="s">From Sync</span>${h.button('Approve', { variant: 'primary', attrs: 'data-act="approve"' })}</div></div>`;
    return h.panel('Needs you', `${waitingCount()} waiting`, apps + mcp, { status: 'you' });
  }
  function ovRunning() {
    const a = job('landing'), b = job('intern');
    const items =
      `<div class="item" tabindex="0"${jobAi(a, 'Step 4 of 7, 58%.')}><div class="t">${esc(a.t)}</div><div class="s">Builder in Claude Code</div>` +
      h.progress(58, { steps: 7, meta: 'Step 4 of 7', label: 'Photography portfolio build progress' }) + `</div>` +
      `<div class="item" tabindex="0" data-live-prog="intern"${jobAi(b)}><div class="t">${esc(b.t)}</div><div class="s">Recruiter in Codex</div>` +
      h.progress(internPct(), { meta: `<span data-live-meta="intern">${S.boards} of 40 boards</span>`, label: 'Internship search progress' }) + `</div>`;
    const foot = `<span class="ov-long">Scout, Ledger and Librarian are on background tasks.</span><span class="ov-short" data-tip="Scout, Ledger and Librarian">3 agents on background tasks.</span> <a href="#/briefing/jobs" class="nw">See all jobs</a>`;
    return h.panel('Running now', '2 jobs', items, { status: 'run', foot });
  }
  function ovCity() {
    const w = workingCount(), q = syncWaits() ? 1 : 0, n = scheduledCount(), x = 13 - w - q - n;
    const body = h.strip({ w, q, n: n + x }) +
      `<div class="ov-legend"><div class="w"><b class="num">${w}</b>working</div><div class="q"><b class="num">${q}</b>waiting</div><div><b class="num">${n}</b>${x ? `scheduled, ${x} paused` : 'scheduled'}</div></div>` +
      `<p class="ov-names">107 runs in the last 24 hours, none failed.<span class="nw ov-hide-900"> Herald runs next at 5:30 AM.</span></p>`;
    return h.panel('Agent city', '13 agents', body, { status: 'run', cls: 'ov-city', foot: `<a href="#/agents/city">Open Agent city</a>`,
      ai: `Agent city\n13 agents: ${w} working, ${q} waiting on you, ${n} scheduled${x ? ', ' + x + ' paused' : ''}. 107 runs in the last 24 hours, none failed.`, kind: 'building' });
  }
  const ovWidget = (id, html) => html.replace('<section ', `<section data-widget="${id}" `);
  function ovLeft() { return ovWidget('needs', ovNeeds()) + ovWidget('running', ovRunning()) + ovWidget('city', ovCity()); }
  function ovStatus() {
    const words = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'], w = workingCount(), jn = JOBS.filter(j => effSt(j) === 'run').length;
    const word = words[w] || String(w), jword = (words[jn] || String(jn)).toLowerCase();
    return `${word} ${w === 1 ? 'agent is' : 'agents are'} working, ${jn === w ? 'all' : jword} on jobs. ${waitingCount() === 1 ? 'One thing needs' : 'Two things need'} you before your 10:00.`;
  }

  function ovRight() {
    const fair = S.fairMoved ? '14:00' : '13:30';
    const today =
      `<div class="ev next" tabindex="0"${h.ai('Research sync with Dr. Ana Reyes\nToday 10:00 in Lab 214, in 8 minutes. Paper draft due Nov 15; she is writing your recommendation letter.', 'event')}><time>10:00</time><div><div class="t">Research sync with <span class="nw">Dr. <span class="ov-hide-800">Ana </span>Reyes</span></div><div class="s">Lab 214, <em>in 8 min</em></div></div></div>` +
      `<div class="ev" data-ev="fair" tabindex="0"${h.ai(`Career fair prep\nToday ${fair} on Zoom.${S.fairMoved ? ' Moved from 13:30 by voice; Recruiter has the new time.' : ''}`, 'event')}><time>${fair}</time><div><div class="t">Career fair prep</div><div class="s">Zoom</div></div></div>` +
      `<div class="ev" tabindex="0"${h.ai('Easy run, 6 mi\nToday 18:00 on the River loop. Marathon Dec 6, goal under 3:45.', 'event')}><time>18:00</time><div><div class="t">Easy run, 6 mi</div><div class="s">River loop</div></div></div>`;
    const mk = (name, val, d, seed, ctx, quote) => H.markets.tile(name, val, h.delta(d), h.spark(seed, d > 0), ctx, quote);
    const markets = mk('S&P 500', '6,812.40', 0.42, 'sp500', 'Up 0.42% at the Oct 19 close.', '^GSPC') +
      mk('Nasdaq', '22,915.06', 0.71, 'nasdaq', 'Up 0.71% at the Oct 19 close.', '^IXIC') +
      mk('Gold, per oz', '$4,212.30', -0.35, 'gold', 'Down 0.35% at the Oct 19 close.', 'GC=F') +
      mk('Brokerage', '$18,430.12', 1.10, 'brokerage', 'Fidelity brokerage, up 1.10% at the Oct 19 close.');
    const people =
      `<div class="item" tabindex="0" data-person="marcus"${h.ai('Marcus Lee\nCollege and Gym crew. Birthday Fri Oct 23. Last seen 5 weeks ago (Sep 15, coffee at Blue Bottle). New fintech job in Austin, training for his first half marathon.', 'person', 'Plan his birthday')}>` +
      `<div class="t">Marcus Lee</div><div class="s">Birthday Friday. You haven’t seen him in 5 weeks.</div><div class="s ov-seen">Last seen Sep 15, coffee at Blue Bottle</div></div>` +
      `<div class="ov-pbtn">${h.button('Draft a message', { attrs: 'data-act="draft-marcus"' })}</div>`;
    return ovWidget('today', h.panel('Today', '3 events', today, { foot: `<a href="#/briefing/today">Open today’s briefing</a>` })) +
      ovWidget('markets', h.panel('Markets', 'Oct 19 close', markets, { cls: 'ov-fill' })) +
      ovWidget('people', h.panel('People', '1 birthday<span class="ov-hide-800"> this week</span>', people));
  }

  /* readouts on the outer ring: top, bottom and the four diagonals (angle in degrees, clockwise from 12) */
  const READOUTS = () => [
    ['Next event', '8 min', 0, 'Research sync with Dr. Reyes at 10:00 in Lab 214.'],
    ['Load', '42%', 45, 'Mac Studio CPU load, 42% across 32 cores.'],
    ['Agents', `${workingCount()}/13`, 135, `${workingCount()} of 13 agents are working.`],
    ['Uptime', '4d 6h', 180, 'The Mac Studio has been up 4 days 6 hours, since the Oct 16 update.'],
    ['Inbox', '31', 225, '31 unread emails; Triage sorts them every 15 minutes, 2 need replies.'],
    ['Memory', '45%', 315, '116 of 256 GB of unified memory in use, mostly Qwen3.8 Flash Next.']
  ];
  function ovReadouts() {
    return (H.live ? liveReadouts() : READOUTS()).map(([l, v, a, d]) => `<div class="ov-ro" role="listitem" data-a="${a}" tabindex="0"${h.ai(`${l}, ${v}\n${d}`, 'metric')}><span>${l}</span><b class="num">${v}</b></div>`).join('');
  }
  /* ---------- Overview, live: the same console; the side columns read the brain (jobs, Agent city, today's events, people
     due a catch-up) and the mic opens the chat panel until voice arrives (Phase 7). ---------- */
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hm = m => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m >= 720 ? 'PM' : 'AM'}`;
  const jobsByState = () => { const j = H.data.list('jobs'); return { need: j.filter(x => x.st === 'need'), run: j.filter(x => x.st === 'run') }; };
  const liveAgents = () => { const a = H.agents ? H.agents.list() : []; const c = s => a.filter(x => x.s === s).length; return { all: a.length, w: c('run'), q: c('need'), n: c('sched'), p: c('off') }; };
  const todayEvents = () => { const t = ymd(new Date()); return H.eventsBetween(H.data.list('events'), t, t).sort((a, b) => (a.allDay ? -1 : a.s) - (b.allDay ? -1 : b.s)); };
  function dueFriends() {
    const now = Date.now();
    return H.data.list('people').filter(p => p.last && p.cadence).map(p => ({ p, over: Math.floor((now - Date.parse(p.last + 'T12:00:00')) / 864e5) - p.cadence }))
      .filter(x => x.over > 0).sort((a, b) => b.over - a.over).slice(0, 3);
  }
  function liveStatus() {
    const { need } = jobsByState(), a = liveAgents(), words = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
    return `${words[a.w] || a.w} ${a.w === 1 ? 'agent is' : 'agents are'} working. ${need.length ? `${words[need.length] || need.length} ${need.length === 1 ? 'thing needs' : 'things need'} you.` : 'Nothing needs you.'}`;
  }
  function liveLeft() {
    const { need, run } = jobsByState(), a = liveAgents();
    const needs = h.panel('Needs you', need.length ? `${need.length} waiting` : 'All clear', need.length ? need.map(j => `<div class="item" tabindex="0"${jobAi(j)}><div class="t">${esc(j.t)}</div>` +
      `<div class="act"><span class="s">${esc(j.agent)}${j.appr ? ': ' + esc(j.appr) : ''}</span><a class="btn sm" href="#/briefing/jobs">Open Jobs</a></div></div>`).join('') : h.empty('Nothing needs you right now.'), { status: need.length ? 'you' : 'ok' });
    const running = h.panel('Running now', `${run.length} ${run.length === 1 ? 'job' : 'jobs'}`, run.length ? run.map(j => `<div class="item" tabindex="0"${jobAi(j)}><div class="t">${esc(j.t)}</div><div class="s">${esc(j.agent)} in ${esc(j.tool)}, ${esc(j.prog)}</div></div>`).join('')
      : h.empty('No jobs are running.'), { status: run.length ? 'run' : 'off', foot: '<a href="#/briefing/jobs">Open Jobs</a>' });
    const city = h.panel('Agent city', `${a.all} agents`, (a.w || a.q ? h.strip({ w: a.w, q: a.q, n: a.n + a.p }) : '') +
      `<div class="ov-legend"><div class="w"><b class="num">${a.w}</b>working</div><div class="q"><b class="num">${a.q}</b>waiting</div><div><b class="num">${a.n}</b>${a.p ? `scheduled, ${a.p} paused` : 'scheduled'}</div></div>`,
      { status: a.q ? 'you' : a.w ? 'run' : 'off', cls: 'ov-city', foot: '<a href="#/agents/city">Open Agent city</a>' });
    return ovWidget('needs', needs) + ovWidget('running', running) + ovWidget('city', city);
  }
  function liveRight() {
    const evs = todayEvents(), due = dueFriends();
    const today = evs.length ? evs.map(e => `<div class="ev" tabindex="0"${h.ai(`${e.title}\n${e.allDay ? 'All day' : hm(e.s)}${e.loc ? ', ' + e.loc : ''}.`, 'event')}><time>${e.allDay ? 'All day' : hm(e.s).replace(/ [AP]M/, '')}</time><div><div class="t">${esc(e.title)}</div>${e.loc ? `<div class="s">${esc(e.loc)}</div>` : ''}</div></div>`).join('')
      : h.empty('Nothing on your calendar today.');
    const people = due.length ? due.map(({ p, over }) => `<div class="item" tabindex="0"${h.ai(`${p.name}\n${p.circle}. Last ${p.verb || 'talked'} ${p.last}, ${over} days past your ${p.cadence}-day cadence.`, 'person')}><div class="t">${esc(p.name)}</div><div class="s">${over} days past your ${p.cadence}-day catch-up</div></div>`).join('')
      : h.empty('Everyone is within their catch-up rhythm.');
    return ovWidget('today', h.panel('Today', `${evs.length} ${evs.length === 1 ? 'event' : 'events'}`, today, { foot: '<a href="#/briefing/today">Open today’s briefing</a>' })) +
      ovWidget('markets', H.markets.shell()) +
      ovWidget('people', h.panel('People', due.length ? `${due.length} to catch up with` : 'All caught up', people, { foot: '<a href="#/pillars/social%3AFriendship">Open Social</a>' }));
  }
  function liveReadouts() {
    const hl = H.conn.health, a = liveAgents(), next = todayEvents().filter(e => !e.allDay && e.s > new Date().getHours() * 60 + new Date().getMinutes())[0];
    const gb = n => Math.round(n / 1073741824), mins = next ? next.s - (new Date().getHours() * 60 + new Date().getMinutes()) : null;
    return [
      ['Next event', next ? (mins < 60 ? `${mins} min` : hm(next.s)) : '—', 0, next ? `${next.title} at ${hm(next.s)}.` : 'Nothing else on your calendar today.'],
      ['Disk', hl ? `${Math.round(hl.studio.diskUsed / hl.studio.diskTotal * 100)}%` : '—', 45, hl ? `${gb(hl.studio.diskUsed)} of ${gb(hl.studio.diskTotal)} GB of disk in use.` : 'Waiting for the brain.'],
      ['Agents', `${a.w}/${a.all}`, 135, `${a.w} of ${a.all} agents are working.`],
      ['Uptime', hl ? H.conn.upFor(hl.studio.uptime) : '—', 180, hl ? `The Mac has been up ${H.conn.upFor(hl.studio.uptime)}.` : 'Waiting for the brain.'],
      ['Inbox', String(H.data.list('mail').length), 225, `${H.data.list('mail').length} emails summarized in Inbox.`],
      ['Memory', hl ? `${Math.round(hl.studio.memUsed / hl.studio.memTotal * 100)}%` : '—', 315, hl ? `${gb(hl.studio.memUsed)} of ${gb(hl.studio.memTotal)} GB of memory in use.` : 'Waiting for the brain.']
    ];
  }
  function ovGreeting(now) {
    if (!H.live) return 'Good morning, Daniel';
    if (!S.openedAt) S.openedAt = now.getTime();
    const minsOpen = Math.floor((now.getTime() - S.openedAt) / 60000);
    if (minsOpen >= 30) {
      const need = jobsByState().need.length;
      if (need === 1) return 'One thing waiting, Daniel';
      if (need > 1 && need <= 4) return `${['', '', 'Two', 'Three', 'Four'][need]} things waiting, Daniel`;
      const lines = ['What’s next, Daniel', 'Ready when you are, Daniel', 'Still with you, Daniel'];
      return lines[Math.floor(minsOpen / 30 - 1) % lines.length];
    }
    const hr = now.getHours();
    if (hr < 5 || hr >= 23) return 'Late night, Daniel';
    if (hr < 12) return 'Good morning, Daniel';
    if (hr < 18) return 'Good afternoon, Daniel';
    return 'Good evening, Daniel';
  }
  const WIDGETS = [['needs','Needs you'],['running','Running now'],['city','Agent city'],['today','Today'],['markets','Markets'],['people','People']];
  const layoutKey = 'helios.dashboard.layouts';
  const defaults = () => WIDGETS.map(([id], i) => ({ id, side: i < 3 ? 'left' : 'right', visible: true, tall: false }));
  function readLayouts() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(layoutKey)); } catch (_) {}
    const layouts = Array.isArray(saved?.layouts) ? saved.layouts.filter(x => typeof x?.name === 'string' && x.name.length > 0 && x.name.length <= 40).slice(0, 12) : [];
    if (!layouts.length) return { active: 'Personal', layouts: [{ name: 'Personal', items: defaults() }] };
    layouts.forEach(layout => {
      const input = Array.isArray(layout.items) ? layout.items : [];
      const unique = input.filter((x, i) => WIDGETS.some(([id]) => id === x?.id) && input.findIndex(y => y?.id === x.id) === i);
      layout.items = defaults().map(fallback => {
        const item = unique.find(x => x.id === fallback.id) || fallback;
        return { id: fallback.id, side: item.side === 'right' ? 'right' : 'left', visible: item.visible !== false, tall: item.tall === true };
      }).sort((a,b) => {
        const rank = id => { const i = unique.findIndex(x => x.id === id); return i < 0 ? WIDGETS.length : i; };
        return rank(a.id) - rank(b.id);
      });
    });
    return { active: layouts.some(x => x.name === saved.active) ? saved.active : layouts[0].name, layouts };
  }
  function dashboardEditor() {
    return `<ui-collapsible class="ov-custom"${S.customizing ? ' default-open' : ''}><ui-collapsible-trigger><button type="button" class="btn sm" data-dashboard-open>Customize dashboard</button></ui-collapsible-trigger>` +
      `<ui-collapsible-panel hidden><div class="ov-editor"><div class="ov-workspaces"><label>Workspace layout <select class="input" data-dashboard-profile></select></label>` +
      `<label>New workspace name <input class="input" data-dashboard-name maxlength="40" placeholder="Work"></label>` +
      `<button type="button" class="btn sm" data-dashboard-action="create">Create layout</button><button type="button" class="btn sm" data-dashboard-action="delete">Delete layout</button>` +
      `<button type="button" class="btn sm" data-dashboard-action="reset">Reset layout</button></div><p>Layouts are saved on this device. Show, move, and resize displays for each workspace.</p>` +
      `<div class="ov-widget-list"></div><p class="ov-layout-status" role="status" aria-live="polite"></p></div></ui-collapsible-panel></ui-collapsible>`;
  }
  function mountDashboard(el) {
    const state = readLayouts(), root = el.querySelector('.ov-custom'), list = root.querySelector('.ov-widget-list'), profile = root.querySelector('[data-dashboard-profile]');
    const current = () => state.layouts.find(x => x.name === state.active);
    const save = () => { try { localStorage.setItem(layoutKey, JSON.stringify(state)); } catch (_) { root.querySelector('[role=status]').textContent = 'Layout changed for this visit; storage is unavailable.'; } };
    const label = id => WIDGETS.find(x => x[0] === id)[1];
    function apply() {
      const nodes = new Map([...el.querySelectorAll('[data-widget]')].map(n => [n.dataset.widget,n]));
      current().items.forEach(item => {
        const node = nodes.get(item.id); if (!node) return;
        node.hidden = !item.visible; node.classList.toggle('ov-widget-tall', item.tall);
        el.querySelector('.ov-' + item.side).append(node);
      });
    }
    function paint(focusId, focusAction) {
      profile.innerHTML = state.layouts.map(x => `<option value="${esc(x.name)}"${x.name === state.active ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
      root.querySelector('[data-dashboard-action="delete"]').disabled = state.layouts.length === 1;
      const items = current().items;
      list.innerHTML = items.map((item, i) => `<div class="ov-widget-row"><b>${esc(label(item.id))}</b><span>${item.side === 'left' ? 'Left' : 'Right'} · ${item.tall ? 'Tall' : 'Standard'}</span><div>` +
        `<button type="button" class="btn sm" data-dashboard-action="visible" data-widget-id="${item.id}" aria-label="${item.visible ? 'Remove' : 'Add'} ${esc(label(item.id))}">${item.visible ? 'Remove' : 'Add'}</button>` +
        `<button type="button" class="btn sm" data-dashboard-action="up" data-widget-id="${item.id}" aria-label="Move ${esc(label(item.id))} up"${i === 0 ? ' disabled' : ''}>↑</button>` +
        `<button type="button" class="btn sm" data-dashboard-action="down" data-widget-id="${item.id}" aria-label="Move ${esc(label(item.id))} down"${i === items.length - 1 ? ' disabled' : ''}>↓</button>` +
        `<button type="button" class="btn sm" data-dashboard-action="side" data-widget-id="${item.id}" aria-label="Move ${esc(label(item.id))} to ${item.side === 'left' ? 'right' : 'left'}">${item.side === 'left' ? 'Move right' : 'Move left'}</button>` +
        `<button type="button" class="btn sm" data-dashboard-action="size" data-widget-id="${item.id}" aria-label="Make ${esc(label(item.id))} ${item.tall ? 'standard height' : 'tall'}">${item.tall ? 'Standard' : 'Tall'}</button></div></div>`).join('');
      if (focusId && focusAction) list.querySelector(`[data-widget-id="${focusId}"][data-dashboard-action="${focusAction}"]:not(:disabled)`)?.focus();
      apply();
    }
    root.addEventListener('openchange', e => { if (e.target === root) S.customizing = e.detail.value === true; });   // new data redraws the page: stay open
    profile.addEventListener('change', () => { state.active = profile.value; save(); paint(); });
    root.addEventListener('click', e => {
      const button = e.target.closest('[data-dashboard-action]'); if (!button) return;
      const action = button.dataset.dashboardAction, id = button.dataset.widgetId, items = current().items, i = items.findIndex(x => x.id === id), item = items[i];
      if (action === 'create') {
        const input = root.querySelector('[data-dashboard-name]'), name = input.value.trim(), status = root.querySelector('[role=status]');
        if (!name || state.layouts.some(x => x.name.toLocaleLowerCase() === name.toLocaleLowerCase()) || state.layouts.length >= 12) { status.textContent = 'Enter a unique workspace name (up to 12 layouts).'; return; }
        state.layouts.push({ name, items: current().items.map(x => ({...x})) }); state.active = name; input.value = ''; status.textContent = `Created ${name}.`;
      } else if (action === 'delete') { state.layouts = state.layouts.filter(x => x.name !== state.active); state.active = state.layouts[0].name; }
      else if (action === 'reset') current().items = defaults();
      else if (item && action === 'visible') item.visible = !item.visible;
      else if (item && action === 'size') item.tall = !item.tall;
      else if (item && action === 'side') item.side = item.side === 'left' ? 'right' : 'left';
      else if (item && (action === 'up' || action === 'down')) { const j = i + (action === 'up' ? -1 : 1); if (j >= 0 && j < items.length) [items[i],items[j]] = [items[j],items[i]]; }
      save(); paint(id, action);
    });
    paint();
  }
  const overview = {
    live: true,
    render() {
      const now = new Date();
      const clock = H.live ? `<div class="ov-clock"><b class="num">${hm(now.getHours() * 60 + now.getMinutes())}</b><span>${now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span></div>`
        : `<div class="ov-clock"><b class="num">9:52 AM</b><span>Tuesday, October 20, 2026</span></div>`;
      return h.pageHead(ovGreeting(now), `<span class="ov-status">${H.live ? liveStatus() : ovStatus()}</span>`, (H.weather ? H.weather.slot() : '') + clock) + dashboardEditor() +
        `<div class="ov-deck">` +
          `<div class="ov-col ov-left">${H.live ? liveLeft() : ovLeft()}</div>` +
          `<section class="ov-console" aria-label="Talk to Helios" data-state="idle">` +
            `<div class="ov-over"><div class="ov-caption" aria-live="polite"><div class="ov-who">Helios</div><p class="ov-cap dim">${H.live ? '' : 'I’ll nudge you at 9:57 to head over to Lab 214.'}</p><p class="ov-think" aria-live="off" hidden></p></div>` +
            `<div class="ov-sys"><div class="ov-word"><span class="dot"></span><span class="ov-state-t">Standing by</span></div>` +
              `<div class="ov-anno">Mic input<b class="num ov-level">−48 dB</b></div></div></div>` +
            `<div class="ov-stage"><canvas class="ov-orb" aria-hidden="true"></canvas><canvas class="ov-ring" aria-hidden="true"></canvas>` +
              `<svg class="ov-rings" aria-hidden="true"><circle class="out"></circle></svg>` +
              `<div class="ov-ros" role="list" aria-label="Mac Studio readouts">${ovReadouts()}</div></div>` +
            `<button type="button" class="ov-mic" aria-pressed="false" aria-label="Start talking to Helios"><canvas class="ov-bars" aria-hidden="true"></canvas></button>` +
            `<span class="ov-hint">Click or hold <kbd>Ctrl</kbd> to talk to Helios</span>` +
          `</section>` +
          `<div class="ov-col ov-right">${H.live ? liveRight() : ovRight()}</div>` +
        `</div>`;
    },
    mount(el) {
      const $ = (s) => el.querySelector(s);
      mountDashboard(el);
      const stage = $('.ov-stage'), ring = $('.ov-ring'), mic = $('.ov-mic'), who = $('.ov-who'), cap = $('.ov-cap'),
        hint = $('.ov-hint'), stateT = $('.ov-state-t'), level = $('.ov-level'), orbC = $('.ov-orb'), con = $('.ov-console');
      mic.addEventListener('mousedown', e => e.preventDefault());   /* a click never takes focus, so no focus mark appears on the next key */
      const outer = $('.ov-rings circle'), ros = [...el.querySelectorAll('.ov-ro')];
      const WORD = { idle: 'Standing by', listen: 'Listening', speak: 'Speaking', think: 'Working on it' };
      const curSt = () => H.voice && H.voice.displayState() !== 'standing-by' ? ({ listening: 'listen', thinking: 'think', speaking: 'speak', blocked: 'idle' }[H.voice.displayState()] || 'idle') : voice !== 'idle' ? voice : (H.orb.state === 'listening' ? 'listen' : H.orb.state === 'talking' ? 'speak' : 'idle');
      const big = H.makeOrb(orbC, null, { count: 3800 });
      const rtx = ring.getContext('2d'), bars = $('.ov-bars'), vtx = bars.getContext('2d');
      /* ring colours from tokens; a theme change mounts the page again */
      const tok = (n) => getComputedStyle(el).getPropertyValue(n).trim(), rgb = (n) => tok(n).match(/\w\w/g).map(x => parseInt(x, 16)).join(',');
      const RC = { arc: rgb('--arc'), arcHi: rgb('--arc-hi'), ember: rgb('--ember'), emberHi: rgb('--ember-hi'), ink: rgb('--ink'), line2: tok('--line-2'), major: tok('--ring-major'), minor: tok('--ring-minor'), idle: tok('--ink-2') };
      let voice = 'idle', shown = '', laid = '', listening = false, typer = 0, raf = 0, iv = 0, iv2 = 0, alive = true, dirty = true, frame = 0, n = S.scriptN || 0;
      const timers = [], stopWeather = H.weather ? H.weather.watch(el) : () => {};
      const later = (fn, ms) => timers.push(setTimeout(fn, reduced ? 0 : ms));

      /* calibrated ring: 3 degree ticks, 30 degree majors, index at 12, a level sector at 6 o'clock */
      function drawRing() {
        const dpr = Math.min(devicePixelRatio || 1, 2), w = ring.clientWidth, hh = ring.clientHeight;
        if (!w || !hh) return;
        if (ring.width !== w * dpr || ring.height !== hh * dpr) { ring.width = w * dpr; ring.height = hh * dpr; }
        /* the orb canvas is inset inside the stage (CSS), which leaves room for the readout rings outside the dial */
        const R = Math.min(orbC.clientWidth, orbC.clientHeight) * .34, cx = w / 2, cy = hh / 2, Rr = R * 1.3, amp = big ? big.amp : 0;
        const st = curSt();
        if (st !== shown) { shown = st; con.dataset.state = st; stateT.textContent = WORD[st]; }
        const key = w + 'x' + hh;
        if (key !== laid) {   /* one thin ring outside the ticks; the readouts sit on it, the top and bottom ones a little out so they clear the pointer and the level ticks */
          laid = key;
          outer.setAttribute('cx', cx); outer.setAttribute('cy', cy); outer.setAttribute('r', Rr + 16);
          ros.forEach(n => { const a = n.dataset.a * Math.PI / 180; n.style.left = (cx + Math.sin(a) * (Rr + 16)) + 'px'; n.style.top = (cy - Math.cos(a) * (Rr + 26)) + 'px'; });
        }
        rtx.setTransform(dpr, 0, 0, dpr, 0, 0); rtx.clearRect(0, 0, w, hh);
        const hot = st === 'listen' ? RC.arc : RC.ember;
        for (let i = 0; i < 120; i++) {
          const a = i / 120 * 6.2832 - Math.PI / 2, major = i % 10 === 0;
          let d = Math.abs(((a - Math.PI / 2 + 9.4248) % 6.2832) - Math.PI) / (Math.PI / 3.2);
          d = 1 - d; const inSector = d > 0, lit = inSector && (1 - d) < amp * 1.3;
          const len = major ? 11 : inSector ? 7 : 4;
          rtx.strokeStyle = lit ? `rgba(${hot},${.5 + .5 * d})` : major ? RC.major : inSector ? RC.line2 : RC.minor;
          rtx.lineWidth = major || lit ? 1.4 : 1;
          rtx.beginPath(); rtx.moveTo(cx + Math.cos(a) * (Rr - 2), cy + Math.sin(a) * (Rr - 2)); rtx.lineTo(cx + Math.cos(a) * (Rr + len), cy + Math.sin(a) * (Rr + len)); rtx.stroke();
        }
        rtx.fillStyle = st === 'idle' ? RC.idle : `rgb(${hot})`;
        rtx.beginPath(); rtx.moveTo(cx, cy - Rr + 5); rtx.lineTo(cx - 5, cy - Rr - 4); rtx.lineTo(cx + 5, cy - Rr - 4); rtx.fill();
        const heard = st === 'idle' ? 0 : Math.min(1, st === 'listen' && H.live ? H.voice.micLevel() * 8 : amp);
        drawVoice(st, heard);
        if (++frame % 6 === 0 || reduced) {
          level.textContent = H.live ? Math.round(20 * Math.log10(Math.max(1e-3, H.voice.micLevel()))) + ' dB' : '−' + Math.round(48 - Math.min(1, amp) * 40) + ' dB';
        }
      }
      /* the voice line: dashes like the orb's. Sound enters at the centre and travels out to both ends; a press sends one pulse through it */
      const trail = new Array(64).fill(0);
      let pulse = 0, stepped = 0;
      mic.addEventListener('pointerdown', () => { pulse = 1; dirty = true; });
      function drawVoice(st, heard) {
        const dpr = Math.min(devicePixelRatio || 1, 2), w = bars.clientWidth, hh = bars.clientHeight, t = reduced ? 0 : performance.now() / 1000;
        if (!w || !hh) return;
        if (bars.width !== Math.round(w * dpr) || bars.height !== Math.round(hh * dpr)) { bars.width = Math.round(w * dpr); bars.height = Math.round(hh * dpr); }
        if (t - stepped > .014) {   /* 60 steps a second at most, so a 120 Hz screen doesn't run it twice as fast */
          stepped = t; pulse = pulse < .01 ? 0 : pulse * .86;
          trail.unshift(Math.max(heard, pulse)); trail.pop();
        }
        const half = Math.min(32, Math.floor((w / 2 - 2) / 7)), hover = mic.matches(':hover'), key = mic.matches(':focus-visible');
        const [hi, base] = (key ? [RC.ink, RC.ink] : st === 'speak' || st === 'think' ? [RC.emberHi, RC.ember] : [RC.arcHi, RC.arc]).map(c => c.split(','));
        vtx.setTransform(dpr, 0, 0, dpr, 0, 0); vtx.clearRect(0, 0, w, hh); vtx.lineCap = 'round'; vtx.lineWidth = 3;
        for (let i = -half; i <= half; i++) {
          const d = Math.abs(i), env = Math.pow(Math.cos(d / (half + 1) * Math.PI / 2), 1.2);
          const swell = Math.pow(Math.max(0, Math.sin(t * (st === 'think' ? 4 : 1.7) - d * .26)), 3) * (st === 'think' ? .34 : st === 'idle' ? .16 : 0);
          const lv = Math.min(1, (reduced ? heard : trail[Math.floor(d * 1.5)]) * (.62 + .38 * Math.abs(Math.sin(d * 2.4 + 1.3))) + swell + (hover ? .1 : 0));
          const y = lv * env * (hh - 3) / 2, x = w / 2 + i * 7;
          vtx.strokeStyle = `rgba(${hi.map((c, n) => Math.round(+c + (base[n] - c) * Math.min(1, d / half * 1.4)))},${(st === 'idle' && !key ? .22 : .4) + .6 * env * Math.min(1, .55 + lv)})`;
          vtx.beginPath(); vtx.moveTo(x, hh / 2 - y); vtx.lineTo(x, hh / 2 + y + .01); vtx.stroke();
        }
      }
      const ringObserver = reduced ? new ResizeObserver(drawRing) : null;
      ringObserver?.observe(stage);
      if (!reduced) (function f() { if (!alive) return; drawRing(); raf = requestAnimationFrame(f); })();
      else {
        iv = setInterval(() => { if (dirty || voice !== 'idle' || H.orb.state !== 'idle' || curSt() !== shown) { drawRing(); dirty = false; } }, 125);
      }

      function setState(s) { voice = s; dirty = true; }   /* the word under the orb follows in drawRing */
      function typeOut(text, speed, done) {
        clearTimeout(typer); cap.classList.remove('dim');
        if (reduced) { cap.textContent = text; done && done(); return; }
        let i = 0;
        const step = () => { i += 2; cap.textContent = text.slice(0, i) + (i < text.length ? '…' : ''); if (i < text.length) typer = setTimeout(step, speed); else done && done(); };
        step();
      }
      const script = () => SCRIPTS[n % SCRIPTS.length];
      function start() {
        if (listening) return;
        listening = true; H.orb.listen(true);
        mic.setAttribute('aria-pressed', 'true'); mic.setAttribute('aria-label', 'Stop talking');
        setState('listen', 'Listening'); who.textContent = 'You'; who.classList.add('you');
        hint.innerHTML = 'Click again or let go of <kbd>Ctrl</kbd> to stop';
        cap.classList.remove('dim'); cap.textContent = '…';
        later(() => { if (listening) typeOut(script().heard, 70); }, 500);
      }
      function stop() {
        if (!listening) return;
        listening = false; H.orb.listen(false); clearTimeout(typer);
        const sc = script(); n++; S.scriptN = n;
        mic.setAttribute('aria-pressed', 'false'); mic.setAttribute('aria-label', 'Start talking to Helios');
        hint.innerHTML = 'Click or hold <kbd>Ctrl</kbd> to talk to Helios';
        cap.textContent = sc.heard; logMe(sc.heard); setState('think', 'Working on it');
        later(() => {
          if (!alive) return;
          setState('speak', 'Speaking'); who.textContent = 'Helios'; who.classList.remove('you');
          H.orb.talk(sc.reply.length * .0225 + .8);
          H.say(sc.reply);
          typeOut(sc.reply, 45, () => {
            if (sc.after) sc.after(el);
            later(() => { if (alive && !listening) setState('idle', 'Standing by'); }, 900);
          });
        }, 700);
      }
      /* sample mode: the prototype's scripted exchange; live voice (41-voice.js) owns the mic and Ctrl */
      if (H.live) {
        H.voice.paint();
        H.markets.fillOverview(el);
        iv2 = setInterval(() => {
          const now = new Date();
          const h1 = $('.page-head h1'), clk = $('.ov-clock b'), day = $('.ov-clock span');
          if (h1) h1.textContent = ovGreeting(now);
          if (clk) clk.textContent = hm(now.getHours() * 60 + now.getMinutes());
          if (day) day.textContent = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
        }, 60000);
      }
      if (!H.live) { mic.addEventListener('click', () => (listening ? stop() : start())); iv2 = setInterval(() => tickBoards(el), 4000); }
      const blocked = () => document.querySelector('#layer .menu, dialog[open]');
      const offKey = H.live ? () => {} : H.holdCtrl(() => !blocked() && !H.inPanel(), start, stop);   /* the chat panel owns Ctrl while you're in it */
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'review') reviewApps();
        else if (act === 'approve') approveMcp(() => {
          if (!alive) return;
          H.rerender();
        });
        else if (act === 'draft-marcus') H.openMiniChat({ anchor: el.querySelector('[data-person="marcus"]'), question: 'Draft a text' });
      });

      return () => {
        alive = false; ringObserver?.disconnect(); cancelAnimationFrame(raf); clearInterval(iv); clearInterval(iv2); clearTimeout(typer); timers.forEach(clearTimeout); stopWeather();
        offKey();
        if (listening) H.orb.listen(false);
      };
    }
  };

  /* ================= Jobs ================= */
  /* Jobs rows, shared by the sample and live pages: the title, agent in tool in the description, one trailing thing */
  const jobBy = j => `${esc(j.agent)} in ${esc(j.tool)}${j.proj ? ', for ' + esc(j.proj) : ''}`;
  const jobRowAttrs = j => `tabindex="0" data-job="${esc(j.id)}"${jobAi(j)}`;
  /* each job leads with its tool's plate: Claude Code shows the Claude mark, a coding CLI its initials, a local model a drawn picture */
  const jobLead = j => H.plate(j.tool || j.agent || j.t, { real: /\bcode\b|codex|opencode|cursor|antigravity|hermes/i.test(j.tool || '') });
  const jobMeter = (pct, id, label) => `<span class="jb-meter"${id ? ` data-live="${id}"` : ''}>${h.meter(pct / 100, { thin: true, cls: 'jb-mbar', attrs: `role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"` })}<b class="num jb-mpct">${pct}%</b></span>`;
  const jobCancel = j => h.button('Cancel', { size: 'sm', attrs: `data-act="cancel" data-id="${esc(j.id)}" aria-label="Cancel ${esc(j.t)}"` });
  /* groups in order; a filtered view shows only groups with rows and says so when none match */
  function jobGroups(parts, filtered) {
    const out = parts.filter(p => p.rows.length || (!filtered && p.always))
      .map(p => h.group(p.title, p.rows.length ? p.rows.join('') : h.empty(p.empty))).join('');
    return out || h.empty('No jobs match these filters.', h.button('Clear filters', { attrs: 'data-act="clear"' }));
  }
  function jobFilters(f, all, catOf) {
    const opts = TOOL_CATS.map(([k, l]) => `<option value="${k}"${f.tool === k ? ' selected' : ''}>${k === 'all' ? l : `${l} (${all.filter(j => catOf(j) === k).length})`}</option>`).join('');
    const seg = STATUS.map(([k, l]) => `<button type="button" data-status="${k}"${pressed(f.status === k)}>${l}</button>`).join('');
    return `<div class="jb-filters"><select class="input" data-jb-tool aria-label="Filter by tool">${opts}</select><div class="seg" role="group" aria-label="Filter by status">${seg}</div></div>`;
  }
  /* a job that needs Daniel has one action; only the first row's button is primary */
  const jobAction = (j, first) => j.appr === 'review' ? h.button('Review', { size: 'sm', variant: first ? 'primary' : undefined, attrs: 'data-act="review-open"' })
    : j.appr === 'approve' ? h.button('Approve', { size: 'sm', variant: first ? 'primary' : undefined, attrs: 'data-act="approve"' }) : '';
  function effSt(j) { return j.id === 'mcp' && S.mcpApproved ? 'run' : j.st; }

  /* ---------- live Jobs: the brain's agent jobs and the requests waiting on Daniel ---------- */
  const CAT = { 'Claude Code': 'cc', Codex: 'codex', Cursor: 'cursor', OpenCode: 'opencode', 'Hermes Agent': 'hermes', 'Local model': 'local' };
  const VERB = { read: 'read a note', 'local.write': 'work outside its workspace', send: 'send an email', 'calendar.write': 'change your calendar', install: 'install something', delete: 'delete files', publish: 'publish', draft: 'draft' };
  const remembered = new Set();   /* asks ticked Allow from now on: the page redraws while Daniel decides, and the tick has to survive it */
  async function refreshAsks() {
    try {
      const next = await H.call('GET', '/api/approvals');
      if (JSON.stringify(next) !== JSON.stringify(S.asks || [])) { S.asks = next; if (H.current.page === 'jobs') H.rerender(); }
    } catch (e) { /* the connection banner reports an unreachable brain */ }
  }
  // Approve and Deny: a native dialog owned by Electron's main process on the Mac, a passkey step-up in a browser or on the phone.
  async function decide(id, decision, remember) {
    try {
      if (window.heliosDesktop && window.heliosDesktop.approve) {
        const r = await window.heliosDesktop.approve(id, decision, { remember });
        if (!r.ok) { if (!r.cancelled) H.toast(r.error); return; }
      } else await H.call('POST', `/api/approvals/${encodeURIComponent(id)}`, { decision, remember }, { 'X-Helios-StepUp': await H.auth.stepUp() });
      H.toast(decision === 'approve' ? 'Approved' : 'Denied');
    } catch (e) { H.toast(e && e.name === 'NotAllowedError' ? 'The passkey check was cancelled. Nothing was approved.' : (e && e.message) || 'Couldn’t send your answer'); }
    refreshAsks();
  }
  H.reviewSpokenApproval = () => {
    const visible = [...document.querySelectorAll('[data-act="approve-live"]')].filter(b => b.getClientRects().length);
    if (visible.length > 1) { H.navigate('briefing', 'jobs'); H.toast('Choose the request you want to approve.'); return; }
    const ask = visible.length === 1 && (S.asks || []).find(p => p.id === visible[0].dataset.id);
    if (!ask || document.querySelector('dialog[open]')) return;
    if (window.heliosDesktop?.approve) return decide(ask.id, 'approve', false);
    H.openDialog({
      title: 'Review approval',
      text: `${ask.by} asks to ${VERB[ask.action] || ask.action}`,
      fields: `<p>${esc(ask.detail)}</p>`, submit: 'Continue with passkey',
      init: dialog => dialog.querySelector('[data-cancel]').focus(),
      onSubmit() {
        if (!(S.asks || []).some(p => p.id === ask.id && p.action === ask.action && p.detail === ask.detail)) return 'This request is no longer pending.';
        void decide(ask.id, 'approve', false);
        return true;
      }
    });
  };
  function liveJobs() {
    const f = S.jobFilter || (S.jobFilter = { tool: 'all', status: 'all' });
    const all = JOBS.slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))), asks = S.asks || [];
    const catOf = j => CAT[j.tool] || 'local', count = k => all.filter(j => j.st === k).length;
    const list = all.filter(j => (f.tool === 'all' || catOf(j) === f.tool) && (f.status === 'all' || j.st === f.status));
    const cancelled = j => j.out === 'cancel', pick = test => list.filter(test);
    const askRows = (f.status === 'all' || f.status === 'need') ? asks.map((p, i) => h.lrow(esc(`${p.by} asks to ${VERB[p.action] || p.action}`),
      esc(p.detail) + (p.why ? `<span class="jb-why">${esc(p.why)}</span>` : ''),
      (p.rememberable ? `<label class="jb-remember"><input type="checkbox" data-remember="${esc(p.id)}"${remembered.has(p.id) ? ' checked' : ''}> Allow from now on</label>` : '') +
        h.button('Deny', { size: 'sm', attrs: `data-act="deny" data-id="${esc(p.id)}"` }) +
        h.button('Approve', { size: 'sm', variant: i === 0 ? 'primary' : undefined, attrs: `data-act="approve-live" data-id="${esc(p.id)}"` }),
      { cls: 'jb-ask', attrs: `tabindex="0" data-ask="${esc(p.id)}"` })) : [];
    const needRows = pick(j => j.st === 'need' && !cancelled(j)).map(j => h.lrow(esc(j.t), jobBy(j), '', { lead: jobLead(j), attrs: jobRowAttrs(j) }));
    const runRows = pick(j => j.st === 'run' && !cancelled(j)).map(j => h.lrow(esc(j.t), jobBy(j), `<span class="num">${esc(j.prog)}</span>` + jobCancel(j), { lead: jobLead(j), cls: 'jb-run', attrs: jobRowAttrs(j) }));
    const schedRows = pick(j => j.st === 'sched' && !cancelled(j)).map(j => h.lrow(esc(j.t), jobBy(j), `<span class="num">${esc(j.when)}</span>`, { lead: jobLead(j), attrs: jobRowAttrs(j) }));
    const doneRows = pick(j => j.st === 'done' || j.st === 'fail' || cancelled(j)).slice(0, 12).map(j => {
      const status = cancelled(j) ? '<span>Cancelled</span>' : j.st === 'fail'
        ? '<span class="jb-stop">Failed</span>' : `<span class="num">${esc(j.when)}</span>`;
      const trail = status + (j.watch ? '<a class="btn sm" href="#/briefing/watches">Open watches</a>'
        : j.overnight ? '<a class="btn sm" href="#/briefing/overnight">Open overnight</a>'
        : j.st === 'fail' && !cancelled(j) ? h.button('Resume', { size: 'sm', attrs: `data-act="resume" data-id="${esc(j.id)}" aria-label="Resume ${esc(j.t)}"` }) : '');
      return h.lrow(esc(j.t), jobBy(j), trail, { lead: jobLead(j), attrs: jobRowAttrs(j) });
    });
    const filtered = f.tool !== 'all' || f.status !== 'all';
    return h.pageHead('Jobs', `${count('run')} running and ${asks.length} waiting on you. ${count('done')} done, ${count('fail')} stopped.`,
      h.button('New job', { icon: 'plus', attrs: 'data-act="new"' })) +
      `<div class="u-col">${jobFilters(f, all, catOf)}` + jobGroups([
        { title: 'Needs you', rows: askRows.concat(needRows), empty: 'Nothing needs you right now.', always: true },
        { title: 'Running', rows: runRows, empty: 'No jobs are running. Ask an agent from the Helios panel, for example “ask Scout to compare 3 brands”.', always: true },
        { title: 'Scheduled', rows: schedRows, empty: '' },
        { title: 'Finished recently', rows: doneRows, empty: '' }], filtered) + `</div>`;
  }
  function mountLiveJobs(el) {
    el.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-jb-tool]'), box = e.target.closest('[data-remember]');
      if (sel) { S.jobFilter.tool = sel.value; H.rerender(); }
      if (box) remembered[box.checked ? 'add' : 'delete'](box.dataset.remember);
    });
    el.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-status],[data-act]');
      if (!t) return;
      const f = S.jobFilter, id = t.dataset.id, act = t.dataset.act;
      if (t.dataset.status) { f.status = t.dataset.status; H.rerender(); }
      else if (act === 'clear') { f.tool = 'all'; f.status = 'all'; H.rerender(); }
      else if (act === 'new') H.panel.ask('', { title: 'New job', context: 'Ask an agent, for example “ask Scout to compare 3 brands”.' });
      else if (act === 'approve-live' || act === 'deny') {
        const remember = !!(t.closest('.jb-ask')?.querySelector('[data-remember]')?.checked);
        t.disabled = true; await decide(id, act === 'deny' ? 'deny' : 'approve', act !== 'deny' && remember); t.disabled = false;
      } else if (act === 'cancel' || act === 'resume') {
        t.disabled = true;
        try { await H.call('POST', `/api/jobs/${encodeURIComponent(id)}/${encodeURIComponent(act)}`, {}); H.toast(act === 'cancel' ? 'Cancelled the job' : 'Resumed the job'); }
        catch (err) { H.toast(err.message); t.disabled = false; }
      }
    });
    refreshAsks();
    const iv = setInterval(refreshAsks, 4000);
    return () => clearInterval(iv);
  }

  const jobs = {
    live: true,
    render() {
      if (H.live) return liveJobs();
      const f = S.jobFilter || (S.jobFilter = { tool: 'all', status: 'all' });
      const count = (k) => JOBS.filter(j => effSt(j) === k).length;
      const list = JOBS.filter(j => (f.tool === 'all' || j.cat === f.tool) && (f.status === 'all' || effSt(j) === f.status));
      const pick = (k) => list.filter(j => effSt(j) === k);
      const runRows = pick('run').map(j => {
        const intern = j.id === 'intern', pct = intern ? internPct() : j.pct;
        const desc = jobBy(j) + (intern ? `. <span data-live-meta="intern">${S.boards} of 40 boards</span>` : '');
        return h.lrow(esc(j.t), desc, pct != null ? jobMeter(pct, intern ? 'intern' : '', j.t) : `<span class="num">${esc(j.prog)}</span>`, { lead: jobLead(j), cls: 'jb-run', attrs: jobRowAttrs(j) });
      });
      const needRows = pick('need').map((j, i) => h.lrow(esc(j.t), jobBy(j), jobAction(j, i === 0), { lead: jobLead(j), attrs: jobRowAttrs(j) }));
      const schedRows = pick('sched').map(j => h.lrow(esc(j.t), jobBy(j), `<span class="num">${esc(j.when)}</span>`, { lead: jobLead(j), attrs: jobRowAttrs(j) }));
      const doneRows = [...pick('done'), ...pick('fail')].map(j => h.lrow(esc(j.t), jobBy(j),
        effSt(j) === 'fail' ? `<span class="jb-stop">Failed</span>` + (j.appr === 'retry' ? h.button('Retry', { size: 'sm', attrs: `data-act="retry" aria-label="Retry ${esc(j.t)}"` }) : '')
          : `<span class="num">${esc(j.when)}</span>`, { lead: jobLead(j), attrs: jobRowAttrs(j) }));
      const filtered = f.tool !== 'all' || f.status !== 'all';
      return h.pageHead('Jobs', `${count('run')} running and ${count('need')} need you. ${count('sched')} scheduled. Since Saturday, ${count('done')} finished and 1 failed.`,
        h.button('New job', { icon: 'plus', attrs: 'data-act="new"' })) +
        `<div class="u-col">${jobFilters(f, JOBS, j => j.cat)}` + jobGroups([
          { title: 'Needs you', rows: needRows, empty: 'Nothing needs you right now.', always: true },
          { title: 'Running', rows: runRows, empty: 'No jobs are running.', always: true },
          { title: 'Scheduled', rows: schedRows, empty: '' },
          { title: 'Finished recently', rows: doneRows, empty: '' }], filtered) + `</div>`;
    },
    mount(el) {
      if (H.live) return mountLiveJobs(el);
      el.addEventListener('change', (e) => { const sel = e.target.closest('[data-jb-tool]'); if (sel) { S.jobFilter.tool = sel.value; H.rerender(); } });
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-status],[data-act]');
        if (!t) return;
        const f = S.jobFilter;
        if (t.dataset.status) { f.status = t.dataset.status; H.rerender(); }
        else if (t.dataset.act === 'clear') { f.tool = 'all'; f.status = 'all'; H.rerender(); }
        else if (t.dataset.act === 'approve') approveMcp(() => H.current.page === 'jobs' && H.rerender());
        else if (t.dataset.act === 'retry') H.toast('Retrying the photography export from photo 9 of 23');
        else if (t.dataset.act === 'review' || t.dataset.act === 'review-open') {
          const it = t.closest('[data-ai]');
          H.openMiniChat({ anchor: it, question: 'Walk me through the 3 applications' });
        } else if (t.dataset.act === 'new') H.panel.ask('', { title: 'New job', context: 'Describe the job; Helios picks the tool and the agent.' });
      });
      const iv = setInterval(() => tickBoards(el), 4000);
      return () => clearInterval(iv);
    }
  };

  /* ================= Studio health: one measurement (memory), then plain groups ================= */
  const HL = () => H.live && H.conn.health ? H.conn.health : null;
  const GB = (b) => Math.round(b / 1073741824);
  const STUDIO = { nominal: ['All systems nominal', 'ok'], syncing: ['Syncing', 'run'], offline: ['Online, no internet', 'you'], unreachable: ['Unreachable', 'warn'] };
  /* sample readings: [key, title, detail, base, swing, max, format]. Live mode reads /api/health, which has no GPU, CPU, network or fan readings */
  const MINIS = [
    ['gpu', 'GPU', 'M3 Ultra, 80-core, mostly Qwen3.8 Flash Next', 38, 12, 100, v => Math.round(v) + '%'],
    ['cpu', 'CPU', 'Load across 32 cores, mostly the model server', 42, 10, 100, v => Math.round(v) + '%'],
    ['mem', 'Unified memory', '45% in use, 140 GB free', 116, 1.5, 256, v => Math.round(v) + '<small> of 256 GB</small>'],
    ['net', 'Network', 'Over Tailscale, mostly model downloads', 12.4, 6, 40, v => v.toFixed(1) + '<small> MB/s</small>']
  ];
  const PROCS = [
    ['Qwen3.8 Flash Next', 'Model server', 18.2, 111], ['Kiwix', 'Offline libraries', 0.8, 3.1],
    ['brain service', 'Helios', 3.6, 2.4], ['Builder', 'Agent in Claude Code', 4.7, 1.2], ['Recruiter', 'Agent in Codex', 2.9, 0.9]
  ];
  const SERVICES = [['Brain', 'Up 4 days 6 hours'], ['Model server', '1 model loaded, 24 tok/s'], ['Kiwix', '7 libraries, 412 GB'], ['Tailscale', 'Connected, 3 devices'], ['Backup', 'Time Machine 9:00 AM, off-site 3:00 AM']];
  /* [title, detail, problem]: a problem shows in --stop; a healthy service shows only its detail */
  function serviceRows() {
    if (!H.live) return SERVICES.map(([n, d]) => [n, d, '']);
    const hl = HL(), un = H.conn.settled === 'unreachable';
    return SERVICES.map(([n, d]) => {
      if (n === 'Brain') return un || !hl ? [n, 'Not answering', 'Unreachable'] : [n, 'Up ' + H.conn.upFor((Date.now() - Date.parse(hl.brainStartedAt)) / 1000) + ', v' + hl.version, ''];
      if (n === 'Tailscale') return un ? [n, 'No route to the Mac Studio', 'No link'] : [n, 'Not connected yet. Phone access comes in Phase 5', ''];
      return [n, d, ''];
    });
  }
  const svcRow = ([n, d, problem]) => h.lrow(esc(n), esc(d), problem ? `<span class="sh-stop">${esc(problem)}</span>` : '',
    { cls: 'row', attrs: `tabindex="0"${h.ai(`${n}\n${d}. ${problem || 'Healthy'}.`, 'metric')}` });
  /* one row: title, detail, and the value as the trail */
  const valueRow = (title, desc, value, ai) => h.lrow(esc(title), desc ? esc(desc) : '', value, { attrs: ai ? `tabindex="0"${h.ai(ai, 'metric')}` : '' });
  /* one noise step around the base, pulled back toward it so a sample never drifts off */
  const stepV = (last, base, sw, max) => Math.min(max, Math.max(0, last + (Math.random() - .5) * sw + (base - last) * .2));
  /* the page's one measurement: the status line, a readout and a slim meter. reading is HTML, pct null hides the meter */
  function healthSummary(conn, reading, pct, sub) {
    return `<section class="lgroup-body sh-sum" data-s="${conn[1]}" aria-label="Mac Studio health"><div class="sh-sum-row"><div class="sh-sum-main"><p class="sh-state">${esc(conn[0])}</p>` +
      (reading ? `<p class="sh-read"><b class="num">${reading}</b> <span>${esc(sub)}</span></p>` : `<p class="sh-read"><span>${esc(sub)}</span></p>`) +
      (pct != null ? h.meter(pct / 100, { thin: true, cls: 'sh-meter', attrs: `role="meter" aria-label="Unified memory in use" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"` }) : '') +
      `</div>${h.button('Ask Helios about it', { attrs: 'data-sh="ask"' })}</div></section>`;
  }

  const system = {
    render() {
      const V = S.sysVals || (S.sysVals = {});
      MINIS.forEach(([k, , , base]) => { if (V[k] == null) V[k] = base; });
      const summary = healthSummary(STUDIO.nominal, `${Math.round(V.mem)}<small> of 256 GB</small>`, Math.round(V.mem / 256 * 100), 'Unified memory in use, 140 GB free');
      const mac = h.group('This Mac', MINIS.map(([k, t, d, , , , fmt]) => valueRow(t, d, `<b class="sh-val num" data-v="${k}">${fmt(V[k])}</b>`, `${t}\n${d}`)).join('') +
        valueRow('Uptime', '', `<b class="sh-val num" data-up>4d 6h</b>`) +
        valueRow('Chip temperature', '', `<b class="sh-val num" data-temp>52 °C</b>`) +
        valueRow('Fans', '', `<b class="sh-val num">1,240 rpm</b>`));
      const services = h.group('Services', serviceRows().map(svcRow).join(''));
      const procs = h.group('Top processes', `<div class="sh-scroll"><table class="table sh-table"><thead><tr><th>Process</th><th>Kind</th><th class="r">CPU</th><th class="r">Memory</th></tr></thead><tbody>` +
        PROCS.map(([n, k, c, m]) => `<tr tabindex="0"${h.ai(`${n}\n${k}. ${c}% CPU, ${m} GB of memory.`, 'metric')}><td class="sh-pn">${n}</td><td class="sh-k">${k}</td><td class="r num">${c.toFixed(1)}%</td><td class="r num">${m} GB</td></tr>`).join('') +
        `</tbody></table></div>`, { sub: '6 of 214 processes' });
      return h.pageHead('Studio health', 'The Mac Studio that runs the models, services and offline libraries.') +
        `<div class="u-col">${summary}${mac}${services}${procs}</div>`;
    },
    mount(el) {
      /* the sample streams a new reading into the This Mac rows; the interval stops when the page unmounts */
      const V = S.sysVals;
      const iv = setInterval(() => {
        MINIS.forEach(([k, , , base, sw, max, fmt]) => {
          V[k] = stepV(V[k], base, sw, max);
          const out = el.querySelector(`[data-v="${k}"]`); if (out) out.innerHTML = fmt(V[k]);
        });
        const t = el.querySelector('[data-temp]'); if (t) t.textContent = (51 + Math.round(Math.random() * 2)) + ' °C';
      }, reduced ? 3000 : 1000);
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-sh="ask"]')) H.panel.ask('How is the Mac Studio doing?', { title: 'Studio health', context: 'Health 96, 116 of 256 GB memory, chip 52 °C' });
      });
      return () => clearInterval(iv);
    }
  };

  /* ================= Local models ================= */
  const MODELS = [
    { id: 'general', name: 'Qwen3.8 Flash Next', role: 'Chat and code', gb: 111, q: '4-bit, 32K context', speed: '24 tok/s', tone: 'a' },
    { id: 'whisper', name: 'Whisper large v3', role: 'Speech to text', gb: 3.1, q: 'Full precision', speed: '38× real time', tone: 'c' },
    { id: 'voice', name: 'Helios Voice', role: 'Text to speech', gb: 1.9, q: 'Full precision', speed: '0.2 s to first word', tone: 'd' },
    { id: 'llama', name: 'Llama 3.3 70B Instruct', role: 'Chat, spare', gb: 40, q: '4-bit, 128K context', speed: '31 tok/s', tone: 'e' },
    { id: 'gemma', name: 'Gemma 3 27B', role: 'Vision', gb: 17, q: '4-bit, 128K context', speed: '48 tok/s', tone: 'e' }
  ];
  const HF = [
    { name: 'Qwen3 Coder 480B A35B', size: 270, by: 'Qwen', dl: '412K', note: 'Code' },
    { name: 'DeepSeek R1 Distill Llama 70B', size: 40, by: 'DeepSeek', dl: '1.2M', note: 'Reasoning' },
    { name: 'Mistral Small 3.2 24B', size: 14, by: 'Mistral AI', dl: '880K', note: 'Chat, fast' },
    { name: 'Kokoro 82M', size: 0.3, by: 'hexgrad', dl: '2.4M', note: 'Text to speech' }
  ];
  const TOTAL = 256;
  const gb = (n) => (n % 1 ? n.toFixed(1) : String(n));
  function modelState() {
    return S.models || (S.models = { loaded: { general: true, whisper: true, voice: true, llama: false, gemma: false }, chat: 'general', code: 'general', hf: false, got: {} });
  }

  const models = {
    render() {
      const M = modelState(), loaded = MODELS.filter(m => M.loaded[m.id]), used = loaded.reduce((a, m) => a + m.gb, 0), free = TOTAL - used;
      const rows = MODELS.map(m => {
        const on = M.loaded[m.id], fits = m.gb <= free, def = M.chat === m.id ? 'default for chat' : M.code === m.id ? 'default for code' : '';
        const btn = on ? h.button('Unload', { size: 'sm', attrs: `data-mm="unload" data-id="${m.id}" aria-label="Unload ${m.name}"` })
          : h.button('Load', { size: 'sm', attrs: `data-mm="load" data-id="${m.id}" aria-label="Load ${m.name}"${fits ? '' : ' disabled'}` });
        const state = on ? `<span class="mdl-state">In memory</span>` : fits ? '' : `<span class="mdl-stop">Too big to load</span>`;
        return h.lrow(esc(m.name), `${esc(m.role)}, ${gb(m.gb)} GB${def ? ', ' + def : ''}`, state + btn,
          { cls: 'mdl', attrs: `tabindex="0"${h.ai(`${m.name}\n${m.role}. ${gb(m.gb)} GB, ${m.q}, ${m.speed}. ${on ? 'Loaded in memory' : 'On disk, not loaded'}.${def ? ' ' + def.charAt(0).toUpperCase() + def.slice(1) + ' offline.' : ''}`, 'metric', on ? 'Unload it|Run a quick benchmark' : 'Load it|Run a quick benchmark')}` });
      }).join('');

      const opt = (ids, cur) => ids.map(id => { const m = MODELS.find(x => x.id === id); return `<option value="${id}"${id === cur ? ' selected' : ''}>${m.name}</option>`; }).join('');
      const onGroup = h.group('On this Mac', rows, { sub: `${loaded.length} of ${MODELS.length} loaded, ${gb(Math.round(used * 10) / 10)} GB in memory` });
      const hf = M.hf ? h.group('Hugging Face', HF.map(x => {
        const fit = x.size <= free, got = M.got[x.name];
        return h.lrow(esc(x.name), `${esc(x.by)}, ${esc(x.note.toLowerCase())}, ${x.dl} downloads`,
          `<span class="mdl-fit${fit ? '' : ' no'}">${gb(x.size)} GB, ${fit ? 'fits' : 'too big'}</span>` +
          (got ? `<span class="mdl-state">Downloading</span>` : h.button('Download', { size: 'sm', attrs: `data-mm="get" data-name="${esc(x.name)}"${fit ? '' : ' disabled'}` })),
          { cls: 'mdl', attrs: `tabindex="0"${h.ai(`${x.name}\nFrom ${x.by} on Hugging Face. ${x.note}. ${gb(x.size)} GB at 4-bit, ${x.dl} downloads. ${fit ? 'Fits in free memory.' : `Needs ${gb(x.size)} GB; ${Math.round(free)} GB is free.`}`, 'product')}` });
      }).join(''), { sub: `${HF.length} results for your Mac Studio` }) : '';
      const defs = h.group('Offline defaults',
        h.lrow('<label for="mm-chat">Chat</label>', 'Answers when you’re offline', `<select id="mm-chat" class="input" data-mm="chat">${opt(['general', 'llama'], M.chat)}</select>`) +
        h.lrow('<label for="mm-code">Code</label>', 'Writes code when you’re offline', `<select id="mm-code" class="input" data-mm="code">${opt(['general', 'llama'], M.code)}</select>`) +
        h.lrow('<label for="mm-stt">Speech to text</label>', 'Whisper large v3 is the only speech-to-text model installed', `<select id="mm-stt" class="input" disabled title="Whisper large v3 is the only speech-to-text model installed">${opt(['whisper'], 'whisper')}</select>`) +
        h.lrow('<label for="mm-voice">Voice</label>', 'Helios Voice is the only voice model installed', `<select id="mm-voice" class="input" disabled title="Helios Voice is the only voice model installed">${opt(['voice'], 'voice')}</select>`),
        { sub: 'When you’re online, Auto can also use Claude or Codex' });

      const chatName = MODELS.find(m => m.id === M.chat).name;
      return h.pageHead('Local models', `${chatName} answers when you’re offline. ${loaded.length} models are loaded on the Mac Studio, with ${Math.round(free)} GB of memory free.`,
        h.button(M.hf ? 'Hide Hugging Face' : 'Browse Hugging Face', { icon: 'search', attrs: 'data-mm="hf"' + pressed(M.hf) })) +
        `<div class="u-col">${onGroup}${hf}${defs}</div>`;
    },
    mount(el) {
      const M = modelState();
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-mm]');
        if (!b) return;
        const act = b.dataset.mm, m = MODELS.find(x => x.id === b.dataset.id);
        if (act === 'hf') { M.hf = !M.hf; H.rerender(); }
        else if (act === 'load' || act === 'unload') {
          M.loaded[m.id] = act === 'load';
          H.rerender();
          H.toast(`${act === 'load' ? 'Loaded' : 'Unloaded'} ${m.name}`, { action: { label: 'Undo', run: () => { M.loaded[m.id] = act !== 'load'; H.current.page === 'models' && H.rerender(); } } });
        } else if (act === 'get') { M.got[b.dataset.name] = true; H.rerender(); H.toast(`Downloading ${b.dataset.name} to the Mac Studio`); }
      });
      el.addEventListener('change', (e) => {
        const s = e.target.closest('select[data-mm]');
        if (!s) return;
        M[s.dataset.mm] = s.value;
        const name = MODELS.find(x => x.id === s.value).name;
        if (!M.loaded[s.value]) M.loaded[s.value] = true;
        H.rerender();
        H.toast(`${name} is now the offline default for ${s.dataset.mm}`);
        const back = document.getElementById(s.id); back && back.focus();
      });
    }
  };

  /* ================= Offline knowledge ================= */
  const LIBS = [
    { id: 'wikipedia', name: 'Wikipedia', note: 'English, with images', size: 102, items: '6.9M articles', upd: 'Oct 1' },
    { id: 'stackoverflow', name: 'Stack Overflow', note: 'Questions and answers', size: 75, items: '24M questions', upd: 'Sep 12', update: '76 GB, Oct 10' },
    { id: 'wikimed', name: 'WikiMed', note: 'Medical encyclopedia', size: 4.2, items: '74K articles', upd: 'Oct 1' },
    { id: 'gutenberg', name: 'Project Gutenberg', short: 'Gutenberg', note: 'Public domain books', size: 72, items: '75K books', upd: 'Aug 20' },
    { id: 'devdocs', name: 'DevDocs', note: 'API documentation', size: 2.6, items: '190 doc sets', upd: 'Oct 15' },
    { id: 'osm', name: 'OpenStreetMap', short: 'Maps', note: 'North America', size: 95, items: 'Maps and trails', upd: 'Sep 30' },
    { id: 'papers', name: 'arXiv and PubMed', short: 'Papers', note: 'Abstracts, refreshed nightly', size: 61, items: '38M abstracts', upd: 'Today 2:00 AM' }
  ];
  const CORPUS = H.data.collection('knowledge', H.fixtures.knowledge);
  const libName = (id) => (LIBS.find(l => l.id === id) || {name:esc(id)}).name;
  function hits(q, scope) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return CORPUS.filter(c => (scope === 'all' || c.lib === scope) && words.every(w => (c.t + ' ' + c.s).toLowerCase().includes(w)));
  }
  function mark(text, q) {
    let out = esc(text);
    q.toLowerCase().split(/\s+/).filter(w => w.length > 1).forEach(w => {
      out = out.replace(new RegExp('(' + esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>');
    });
    return out;
  }
  function resultsHtml(q, scope) {
    const r = hits(q, scope);
    if (!q.trim()) return h.empty('Type a question or a few words. Helios searches all 7 libraries on the Mac Studio, no internet needed.');
    if (!r.length) return h.empty(`Nothing in ${scope === 'all' ? 'the offline libraries' : libName(scope)} matches “${esc(q)}”. Try fewer words${scope === 'all' ? '' : ', or search all libraries'}.`,
      scope === 'all' ? '' : h.button('Search all libraries', { attrs: 'data-kn="all"' }));
    const libs = new Set(r.map(x => x.lib)).size;
    return h.group(`${plural(r.length, 'result')} in ${scope === 'all' ? libs + ' ' + (libs === 1 ? 'library' : 'libraries') : libName(scope)}`, r.map(c =>
      h.lrow(mark(c.t, q), `${libName(c.lib)}${c.m ? ', ' + esc(c.m) : ''}. ${mark(c.s, q)}`, '',
        { href: '#', cls: 'kn-hit', attrs: `data-kn="open" data-t="${esc(c.t)}"${h.ai(`${esc(c.t)}\nFrom ${libName(c.lib)} offline. ${esc(c.s)}`, 'note', 'Save it to the vault|Find related sources')}` })).join(''));
  }

  const knowledge = {
    render() {
      const K = S.kn || (S.kn = { q: 'taper', scope: 'all', updated: false });
      const total = LIBS.reduce((a, l) => a + l.size, 0);
      const scopes = [['all', 'All']].concat(LIBS.map(l => [l.id, l.short || l.name, l.short ? l.name : '']));
      const search = `<form class="kn-search" role="search" data-kn="form"><label class="sr-only" for="kn-q">Search the offline libraries</label>${ic('search', 's20')}` +
        `<input id="kn-q" class="kn-input" type="search" autocomplete="off" placeholder="Search Wikipedia, PubMed, Stack Overflow and more" value="${esc(K.q)}">` +
        `<span class="kn-off"><span class="dot ok"></span>Works offline</span></form>` +
        `<div class="chips kn-scope" role="group" aria-label="Search in">` + scopes.map(([k, l, full]) => `<button type="button" class="chip" data-scope="${k}"${pressed(K.scope === k)}${full ? ` title="${full}"` : ''}>${l}</button>`).join('') + `</div>` +
        `<div class="kn-out" aria-live="polite">${resultsHtml(K.q, K.scope)}</div>`;
      const rows = LIBS.map(l => {
        const upd = l.update && !K.updated, when = l.id === 'stackoverflow' && K.updated ? 'today' : l.upd;
        return h.lrow(esc(l.name), `${esc(l.note)}, ${gb(l.size)} GB, ${esc(l.items)}. Updated ${when}.${upd ? ` An update is available (${esc(l.update)}).` : ''}`,
          upd ? h.button('Update', { size: 'sm', attrs: 'data-kn="update"' }) : '',
          { attrs: `tabindex="0"${h.ai(`${l.name}\n${l.note}. ${gb(l.size)} GB, ${l.items}. Updated ${l.upd}.${upd ? ' An update is available (' + l.update + ').' : ''}`, 'note', upd ? 'Update it' : 'Search only this')}` });
      }).join('');
      const libs = h.group('Libraries', rows, { sub: `${LIBS.length} libraries, ${Math.round(total)} GB in all` });
      const share = [['Projects and media', 1024], ['Local models', 228], ['Offline libraries', 412], ['System', 230], ['Helios vault', 18]];
      const storage = h.group('Storage', share.map(([n, v]) => h.lrow(esc(n), '', `<span class="num">${v >= 1000 ? (v / 1000).toFixed(1) + ' TB' : v + ' GB'}</span>`)).join(''),
        { sub: '1.9 of 4 TB used on the Mac Studio' });
      return h.pageHead('Offline knowledge', `Seven libraries live on the Mac Studio, ${Math.round(total)} GB in all. Helios searches them first for facts, and they keep working without internet.`,
        h.button('Find more libraries', { variant: 'ghost', attrs: 'data-kn="more"' })) +
        `<div class="u-col"><div class="kn-find">${search}</div>${libs}<p class="kn-foot">Kiwix keeps these current. Reader rebuilds the paper index every night at 2:00 AM.</p>${storage}</div>`;
    },
    mount(el) {
      const K = S.kn, input = el.querySelector('#kn-q'), out = el.querySelector('.kn-out');
      const refresh = () => { out.innerHTML = resultsHtml(K.q, K.scope); };
      input.addEventListener('input', () => { K.q = input.value; refresh(); });
      el.addEventListener('submit', (e) => { e.preventDefault(); K.q = input.value; refresh(); });
      el.addEventListener('click', (e) => {
        const c = e.target.closest('[data-scope]');
        if (c) { K.scope = c.dataset.scope; el.querySelectorAll('[data-scope]').forEach(b => b.setAttribute('aria-pressed', String(b === c))); refresh(); return; }
        const b = e.target.closest('[data-kn]');
        if (!b) return;
        const act = b.dataset.kn;
        if (act === 'open') { e.preventDefault(); H.openMiniChat({ anchor: b, question: 'Summarize it' }); }
        else if (act === 'all') { K.scope = 'all'; H.rerender(); }
        else if (act === 'update') { K.updated = true; H.rerender(); H.toast('Updating Stack Overflow, 76 GB. Search keeps working on the old copy until it finishes.'); }
        else if (act === 'more') H.panel.ask('Which offline libraries should I add for running, coding and research?', { title: 'Offline knowledge', context: '7 libraries, 412 GB' });
      });
    }
  };

  /* ================= Recent chats ================= */
  const me = (time, html) => `<div class="entry me cx-e"><div class="who"><b>Daniel</b><span>${time}</span></div><p>${html}</p></div>`;
  const ai = (time, body, desc) => `<div class="entry ai cx-e"${h.ai(desc || `Helios reply at ${time}\n${((body.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '').replace(/<[^>]+>/g, '')}`.trim(), 'note')} tabindex="0"><div class="who"><b>Helios</b><span>${time}</span></div>${body}</div>`;
  const P = (s) => `<p>${s}</p>`;
  const plan = (title, steps, desc) => `<div class="cx-block cx-plan" tabindex="0"${h.ai(desc || title, 'note', 'Turn into tasks')}><div class="cx-bh">${title}</div><ol>` +
    steps.map(([s, st]) => `<li class="${st || ''}"><span class="cx-n num"></span><span>${s}</span>${st === 'done' ? `<span class="cx-st">Done</span>` : st === 'now' ? h.badge('Now', 'arc', 'sm') : ''}</li>`).join('') + `</ol></div>`;
  const table = (head, rows, opts) => `<div class="cx-block cx-table"${opts && opts.ai ? h.ai(opts.ai, 'note') + ' tabindex="0"' : ''}>${opts && opts.title ? `<div class="cx-bh">${opts.title}</div>` : ''}<table class="table"><thead><tr>${head.map(([t, r]) => `<th${r ? ' class="r"' : ''}>${t}</th>`).join('')}</tr></thead><tbody>` +
    rows.map(r => `<tr${r.ai ? h.ai(r.ai, r.kind || '', r.actions) + ' tabindex="0"' : ''}>${r.c.map((c, i) => `<td${head[i][1] ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('') + `</tbody></table>${opts && opts.foot ? `<div class="cx-bf">${opts.foot}</div>` : ''}</div>`;
  const code = (file, lines, desc) => `<div class="cx-block cx-codeblock" tabindex="0"${h.ai(desc, 'note', 'Explain this change')}><div class="cx-bh">${ic('note', 's14')}${file}<span class="faint">${lines.filter(l => l[0] === '+').length} added, ${lines.filter(l => l[0] === '-').length} removed</span></div>` +
    `<pre class="cx-code">${lines.map(([m, l]) => `<span class="ln ${m === '+' ? 'add' : m === '-' ? 'del' : ''}"><span class="gut">${m === ' ' ? '' : m === '-' ? '−' : '+'}</span><span class="tx">${esc(l)}</span></span>`).join('')}</pre></div>`;
  const card = (j, inner, acts) => `<div class="task-card cx-card" tabindex="0"${jobAi(j)}><div class="tc-top"><span class="tc-title">${esc(j.t)}</span>${h.pill(PILL[effSt(j)][0], PILL[effSt(j)][1])}</div>` +
    `<div class="tc-meta">${esc(j.agent)} in ${esc(j.tool)}, for ${esc(j.proj)}</div>${inner || ''}${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;

  const CHATS = {
    'chat-print': {
      title: 'Photography portfolio', sub: 'Today from 9:10 AM. Builder is running it in Claude Code.',
      body: () => `<div class="day">Today</div>` +
        me('9:10 AM', 'Build the Photography Business portfolio. Keep it minimal, lead with the work, and make it easy for clients to enquire about a session.') +
        ai('9:11 AM', P('A focused portfolio with portrait, brand and event collections gives each client a clear path to the right work. Here’s the plan I’d give Builder:') +
          plan('Portfolio plan, 7 steps', [['Scaffold the photography site', 'done'], ['Hero with a full-bleed portrait', 'done'], ['Service copy and client process', 'done'], ['Portfolio grid with curated collections', 'now'], ['Client booking enquiry form'], ['Mobile pass'], ['Deploy a preview on Vercel']],
            'Portfolio plan, 7 steps\nScaffold, hero, copy (done); portfolio grid (now); client booking, mobile pass, preview deploy.') +
          `<div class="cx-note">${h.pill('Approved by you at 9:14 AM', 'done')}</div>`, 'Portfolio plan from Helios\nPhotography portfolio and client booking form, 7 steps.') +
        me('9:14 AM', 'Go. Use the portrait collection for the hero.') +
        ai('9:14 AM', P('Started. Builder is running it in Claude Code and will check in after each step.') +
          card(job('landing'), h.progress(58, { steps: 7, meta: 'Step 4 of 7, portfolio grid', label: 'Photography portfolio build progress', size: 'sm' }), h.button('Open job', { size: 'sm', attrs: 'data-cx="jobs"' }))) +
        ai('9:31 AM', P('Step 3 is done. Builder wrote the service copy and grouped the first 23 selects into these collections:') +
          table([['Collection'], ['Focus'], ['Selects', 1]], [
            { c: ['Portraits', 'Individuals and personal stories', '8'], ai: 'Portrait collection\n8 photographs selected for the portfolio.', kind: 'note' },
            { c: ['Brand stories', 'Products, people and spaces', '6'], ai: 'Brand stories collection\n6 photographs selected for the portfolio.', kind: 'note' },
            { c: ['Events', 'Candid moments and atmosphere', '9'], ai: 'Events collection\n9 photographs selected for the portfolio.', kind: 'note' }
          ], { foot: `<span>3 collections</span><b class="num">23 selects</b>` })) +
        me('9:40 AM', 'Make the grid 3 columns on desktop and 2 on mobile.') +
        ai('9:41 AM', P('Done in PortfolioGrid.tsx. Builder is on step 4 now.') +
          code('src/components/PortfolioGrid.tsx', [[' ', 'export function PortfolioGrid({ photos }: Props) {'], [' ', '  return ('], ['-', '    <div className="grid grid-cols-2 gap-6">'], ['+', '    <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 lg:gap-6">'], [' ', '      {photos.map((photo) => ('], [' ', '        <PhotoCard key={photo.slug} photo={photo} />'], [' ', '      ))}']],
            'PortfolioGrid.tsx change\nGrid goes from 2 columns to 2 on mobile and 3 on desktop, with a tighter gap on mobile.')) +
        ai('9:46 AM', P('You’ll get a preview link after step 5, the client booking form. I’ll post it here for your review.'))
    },
    'chat-intern': {
      title: 'Internship research', sub: 'Today from 9:29 AM. Recruiter is searching in Codex.',
      body: () => `<div class="day">Today</div>` +
        me('9:29 AM', 'Find summer 2027 internships in quant and fintech. Austin, NYC or remote. Nothing that needs a PhD.') +
        ai('9:30 AM', P('Recruiter is on it in Codex. It will scan 40 job boards plus the career pages of firms you follow, and Tailor will match your resume to the best fits.') +
          card(job('intern'), h.progress(internPct(), { meta: `${S.boards} of 40 boards scanned`, label: 'Internship search progress', size: 'sm' }), h.button('Open job', { size: 'sm', attrs: 'data-cx="jobs"' }))) +
        ai('9:38 AM', P('37 postings match so far. The six that fit your resume best:') +
          table([['Firm'], ['Role'], ['Where'], ['Deadline'], ['Fit', 1]], [
            { c: ['Fathom Systems', 'Data science intern', 'New York', 'Nov 1', '92%'], ai: 'Fathom Systems, data science intern\nNew York, apply by Nov 1. 92% fit. Recruiter drafted this application.', kind: 'job', actions: 'Show me the draft|Tailor my resume for this|Add to Career' },
            { c: ['Brightline Energy', 'Quant analyst intern', 'Austin', 'Nov 8', '88%'], ai: 'Brightline Energy, quant analyst intern\nAustin, apply by Nov 8. 88% fit. Marcus Lee moves to Austin in January. Recruiter drafted this application.', kind: 'job', actions: 'Show me the draft|Ask Marcus about Austin|Add to Career' },
            { c: ['Northbeam Analytics', 'Analytics intern', 'Remote', 'Nov 15', '85%'], ai: 'Northbeam Analytics, analytics intern\nRemote, apply by Nov 15. 85% fit. Recruiter drafted this application.', kind: 'job', actions: 'Show me the draft|Tailor my resume for this|Add to Career' },
            { c: ['Northwind Data', 'Machine learning intern', 'Remote', 'Nov 20', '81%'], ai: 'Northwind Data, machine learning intern\nRemote, apply by Nov 20. 81% fit.', kind: 'job', actions: 'Tailor my resume for this|Draft an application|Add to Career' },
            { c: ['Copperline Bank', 'Risk analytics intern', 'Austin', 'Dec 15', '77%'], ai: 'Copperline Bank, risk analytics intern\nAustin, apply by Dec 15. 77% fit.', kind: 'job', actions: 'Tailor my resume for this|Draft an application|Add to Career' },
            { c: ['Aster Labs', 'Data science intern', 'Remote', 'Jan 10', '74%'], ai: 'Aster Labs, data science intern\nRemote, apply by Jan 10. 74% fit.', kind: 'job', actions: 'Tailor my resume for this|Draft an application|Add to Career' }
          ])) +
        ai('9:40 AM', P('Recruiter drafted applications for the top three, and Tailor matched your resume to each posting. Nothing goes out until you review them.') +
          `<div class="task-card cx-card need" tabindex="0"${jobAi(job('apps'))}><div class="tc-top"><span class="tc-title">Review 3 internship applications</span>${h.pill('Needs you', 'need')}</div>` +
          `<div class="tc-meta">Fathom Systems, Brightline Energy and Northbeam Analytics</div><div class="acts">${h.button('Review', { variant: 'primary', size: 'sm', attrs: 'data-cx="review"' })}${h.button('Edit cover letters', { size: 'sm', attrs: 'data-cx="letters"' })}</div></div>`) +
        me('9:44 AM', 'Chris Novak from Kestrel emailed me about a chat next week. Should I mention the Harbor & Pine offer?') +
        ai('9:45 AM', P('Yes, briefly. Lead with times, then one line that you have an offer with a Nov 6 deadline. Recruiters move faster when they know your timeline.') +
          plan('Before Friday', [['Reply to Chris with Tuesday or Thursday after 2'], ['Review the 3 drafts, so Fathom goes out before its Nov 1 deadline'], ['Send Dr. Reyes three lab highlights for her letter at today’s 10:00']], 'Before Friday\nReply to Chris Novak, review the 3 drafts before Fathom’s Nov 1 deadline, send Dr. Reyes lab highlights for the letter.') +
          `<div class="acts">${h.button('Draft the reply to Chris', { variant: 'ai', size: 'sm', attrs: 'data-cx="chris"' })}</div>`)
    },
    'chat-tri': {
      title: 'Triathlon base plan', sub: 'Sat, Oct 17. A plan for the spring sprint triathlon.',
      body: () => `<div class="day">Sat, Oct 17</div>` +
        me('7:12 AM', 'I want to do a sprint tri in the spring. How do I start without wrecking the marathon?') +
        ai('7:13 AM', P('Keep the marathon first until Dec 6. Swimming is low impact, so start technique work now; save the bike base for after the race. You’re at 16 miles for the long run with 18 tomorrow, and under 3:45 is still on track.') +
          plan('Sprint triathlon, four phases', [['Now to Dec 6: marathon block, plus 2 easy swims a week of drills'], ['Dec 7 to Dec 20: recovery, with easy swims and spins only'], ['Dec 21 to Feb 28: base, with 3 swims, 3 rides and 3 runs a week'], ['March to race day: build, with brick workouts on Saturdays']], 'Sprint triathlon plan\nMarathon block, recovery, base, build.')) +
        me('7:20 AM', 'What does a base week look like?') +
        ai('7:21 AM', P('Like this. It’s about 9 hours, and nothing hard lands on back-to-back days.') +
          table([['Day'], ['Swim'], ['Bike'], ['Run']], [
            { c: ['Mon', '2,000 yd drills', 'Rest', 'Rest'] }, { c: ['Tue', 'Rest', '45 min trainer', '5 mi easy'] },
            { c: ['Wed', '2,200 yd, 8 × 100', 'Rest', '6 mi with strides'] }, { c: ['Thu', 'Rest', '60 min, 3 × 8 min tempo', 'Rest'] },
            { c: ['Fri', '1,800 yd easy', 'Rest', '4 mi easy'] }, { c: ['Sat', 'Rest', '90 min endurance', '15 min off the bike'] },
            { c: ['Sun', 'Rest', 'Rest', '8 mi long'] }
          ].map((r, i) => ({ ...r, ai: `Base week, ${r.c[0]} (example plan)\nSwim: ${r.c[1]}. Bike: ${r.c[2]}. Run: ${r.c[3]}.`, kind: 'note', actions: 'Swap this day|Make it easier' })), { title: 'Base week, Jan 4 example' })) +
        me('7:24 AM', 'Add the swims to my calendar.') +
        ai('7:25 AM', P('I set up 14 swim sessions through Dec 4 at the campus pool, Mondays and Thursdays at 7:00 AM. They go on your calendar when you approve.') +
          (S.swimsAdded
            ? `<div class="task-card cx-card" tabindex="0"${h.ai('14 swim sessions on your calendar\nAdded Oct 17. Mondays and Thursdays at 7:00 AM at the campus pool, through Dec 4.', 'event', 'Change the times')}><div class="tc-top"><span class="tc-title">Add 14 swim sessions to your calendar</span>${h.pill('Added', 'done')}</div><div class="tc-meta">Added Oct 17, Mondays and Thursdays 7:00 AM</div></div>`
            : `<div class="task-card cx-card need" tabindex="0"${h.ai('Add 14 swim sessions to your calendar\nMondays and Thursdays at 7:00 AM at the campus pool, through Dec 4. Waiting for your approval.', 'event', 'Change the times')}><div class="tc-top"><span class="tc-title">Add 14 swim sessions to your calendar</span>${h.pill('Needs you', 'need')}</div>` +
              `<div class="tc-meta">Mondays and Thursdays, 7:00 AM, campus pool</div><div class="acts">${h.button('Approve', { variant: 'primary', size: 'sm', attrs: 'data-cx="swims"' })}${h.button('Change times', { size: 'sm', attrs: 'data-cx="swimtimes"' })}</div></div>`)) +
        ai('7:26 AM', P('One more thing: keep protein at 160 g. Each swim burns about 250 calories, so eat a little more on those days and keep bed by 11:15.'))
    }
  };

  H.data.collection('chats', H.fixtures.chats);
  H.chatText = id => { const c=H.data.list('chats').find(x=>x.id===id); if(!c)return ''; return c.messages ? c.messages.map(m=>m.text).join(' ') : CHATS[id] ? CHATS[id].body().replace(/<[^>]*>/g,' ') : ''; };
  /* the composer's menus are the Helios panel's own (shell/30-panel.js sets H.modelMenu, H.MODELS and H.EFFORTS) */

  function chatView(id) {
    const currentChat = () => { const record=H.data.list('chats').find(c=>c.id===id); return record && {...CHATS[id],...record}; };
    return {
      live: true,
      render() {
        const c=currentChat(); if(!c)return h.empty('This chat is no longer available.');
        return `<div class="cx-wrap">` +
          h.pageHead(esc(c.title), esc(c.sub), h.button('Save to vault', { icon: 'archive', attrs: 'data-cx="save"' })) +
          `<div class="cx-log" role="log" aria-label="${esc(c.title)}">${c.body()}<div class="cx-new"></div></div>` +
          `<div class="cx-dock"><div class="composer cx-composer chat-compose"><div class="comp-input">` +
            `<button class="round-btn" type="button" aria-label="Attach context" aria-haspopup="menu" data-tip="Attach a file or this page" data-cx="attach">${ic('plus')}</button>` +
            `<label class="sr-only" for="cx-in">Reply in ${esc(c.title)}</label><textarea id="cx-in" rows="1" placeholder="Ask Helios…" aria-describedby="cx-compose-hint"></textarea>` +
            `<button class="round-btn send" type="button" aria-label="Send" data-cx="send">${ic('arrow-up')}</button>` +
            `<button class="round-btn mic" type="button" aria-pressed="false" aria-label="Talk to Helios" data-cx="mic">${ic('mic')}</button></div>` +
            `<div class="comp-foot"><button class="comp-chip" type="button" data-cx="local" aria-pressed="${!!S.cxLocal}">Force local</button><span class="spacer"></span>` +
            H.effortChip('data-cx="model"', S.cxModel || H.prefs.model(), S.cxEffort || H.prefs.effort()) + `</div></div>` +
            `<p class="cx-hint" id="cx-compose-hint">/ for commands, @ for context</p></div>` +
          `</div>`;
      },
      mount(el) {
        const c=currentChat(); if(!c)return;
        const ta = el.querySelector('#cx-in'), log = el.querySelector('.cx-new'), timers = [];
        const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
        ta.addEventListener('input', grow);
        grow();
        const chip=()=>el.querySelector('[data-cx="model"]'), paint=()=>H.paintModelChip(chip(), S.cxModel || H.prefs.model(), S.cxEffort || H.prefs.effort());
        const setEffort=label=>{ S.cxEffort=label; paint(); };
        const setModel=label=>{ S.cxModel=label; paint(); };
        const openPicker=b=>H.modelMenu(b, S.cxModel || H.prefs.model(), setModel, S.cxEffort || H.prefs.effort(), setEffort);
        const unbindSlash=H.chat.bindCommands(ta,'cx-slash-picker',{ model:()=>openPicker(chip()), effort:()=>H.effortMenu(chip(), S.cxModel || H.prefs.model(), S.cxEffort || H.prefs.effort(), setEffort,setModel), local:()=>el.querySelector('[data-cx="local"]').click(), send:()=>send() });
        /* the canvas is the one conversation surface here: tuck the Helios panel away on the way in,
           bring it back when Daniel leaves the chats (re-renders and chat-to-chat moves keep it as he left it) */
        if (!S.inChat) { S.inChat = true; if (H.panel.isOpen()) { S.chatHidPanel = true; H.panel.close({ instant: true }); } }
        const scroll = () => {
          if (H.current.section !== 'chats' || H.current.page !== id) return;
          const s = document.getElementById('main-scroll'); if (s) s.scrollTop = s.scrollHeight;
        };
        requestAnimationFrame(scroll);
        function send() {
          const text = ta.value.trim();
          if (!text) { ta.focus(); return; }
          ta.value = '';
          grow();
          const m = document.createElement('div');
          m.innerHTML = me(NOW, esc(text));
          log.appendChild(m.firstChild);
          const r = document.createElement('div');
          r.innerHTML = ai(NOW, '<p class="caret"></p>');
          const node = r.firstChild; log.appendChild(node); scroll();
          const p = node.querySelector('p'), words = H.compose(text, { title: c.title }).split(/(\s+)/);
          let i = 0;
          const step = () => {
            if (reduced) { p.textContent = words.join(''); i = words.length; }
            else p.textContent += words[i++] + (words[i] || '') , i++;
            scroll();
            if (i < words.length) timers.push(setTimeout(step, 45)); else p.classList.remove('caret');
          };
          H.orb.talk(words.length / 2 * .045 + .4);
          timers.push(setTimeout(step, reduced ? 0 : 600));
        }
        ta.addEventListener('keydown', (e) => H.chatKeys.handle(e, send));
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-cx]');
          if (!b) return;
          const act = b.dataset.cx;
          if (act === 'send') send();
          else if (act === 'local') { S.cxLocal = !S.cxLocal; b.setAttribute('aria-pressed', String(S.cxLocal)); }
          else if (act === 'model') openPicker(b);
          else if (act === 'attach') H.popMenu && H.popMenu(b, [{ label: 'This chat: ' + c.title, sub: 'The whole transcript', icon: 'note' }, { label: 'A file', sub: 'From the Mac Studio', icon: 'attach' }], () => ta.focus());
          else if (act === 'mic') {
            const on = b.getAttribute('aria-pressed') !== 'true';
            b.setAttribute('aria-pressed', String(on)); H.orb.listen(on);
            if (!on && !ta.value.trim()) ta.value = id === 'chat-tri' ? 'Can I swim the day after a long run?' : id === 'chat-print' ? 'Use the Bear Lake print in the hero instead' : 'Which of these pays the most?';
            if (!on) ta.focus();
          }
          else if (act === 'jobs') H.navigate('briefing', 'jobs');
          else if (act === 'review') H.openMiniChat({ anchor: b.closest('[data-ai]'), question: 'Walk me through the 3 applications' });
          else if (act === 'letters') H.openMiniChat({ anchor: b.closest('[data-ai]'), question: 'Show me the Fathom cover letter' });
          else if (act === 'chris') H.panel.ask('Draft the reply to Chris Novak', { title: 'Chris Novak', context: 'Recruiter at Kestrel Partners. Asked for times to chat next week about the quant research internship.' });
          else if (act === 'swims') { S.swimsAdded = true; H.rerender(); H.toast('Added 14 swim sessions to your calendar', { action: { label: 'Undo', run: () => { S.swimsAdded = false; H.current.page === 'chat-tri' && H.rerender(); } } }); }
          else if (act === 'swimtimes') H.openMiniChat({ anchor: b.closest('[data-ai]'), question: 'Move the swims to evenings' });
          else if (act === 'save') H.toast(`Saved ${esc(c.title)} to Helios vault / Chats`);
        });
        return () => {
          unbindSlash();
          timers.forEach(clearTimeout);
          setTimeout(() => {
            if (H.current.section === 'chats' && /^chat-/.test(H.current.page)) return;
            S.inChat = false;
            if (S.chatHidPanel && !H.panel.isOpen() && innerWidth >= 1100) H.panel.open();
            S.chatHidPanel = false;
          }, 0);
          const m = el.querySelector('[data-cx="mic"][aria-pressed="true"]'); if (m) H.orb.listen(false);
        };
      }
    };
  }

  /* Live Command pages use protected APIs; the original renderers remain the mock prototype. */
  const decimalGB = value => Number.isFinite(value) ? Number(value.toFixed(2)) + ' GB' : 'Unknown';
  let omlxDialog;
  function addOmlx() {
    const abort = new AbortController(), signal = abort.signal;
    const input = (name, label, attrs) => `<ui-field class="field"><ui-field-label class="field-label">${label}</ui-field-label><ui-input><input class="input" name="${name}" ${attrs}></ui-input></ui-field>`;
    const select = (name, label, options, attrs = '') => `<ui-select class="field" name="${name}" ${attrs}><ui-select-label class="field-label">${label}</ui-select-label>` +
      '<ui-select-trigger><button class="input" type="button"><ui-select-value></ui-select-value></button></ui-select-trigger>' +
      `<ui-select-content hidden>${options || '<ui-select-list></ui-select-list>'}</ui-select-content></ui-select>`;
    let address, models = [];
    return H.openDialog({
      title: 'Add oMLX model', submit: 'Add model',
      fields: '<div class="omlx-address">' + input('baseUrl', 'oMLX address', 'type="url" value="http://127.0.0.1:8000" autocomplete="off" spellcheck="false"') +
        '<ui-button><button class="btn" type="button" data-discover>Find models</button></ui-button></div><p class="omlx-status" role="status"></p>' +
        '<div class="omlx-details" hidden>' + select('modelId', 'Model', '', 'placeholder="Choose a model"') +
        input('name', 'Name', 'autocomplete="off" required') +
        select('role', 'Role', '<ui-select-item value="general">General</ui-select-item><ui-select-item value="coder">Coder</ui-select-item>', 'default-value="general"') +
        input('ctx', 'Context size', 'type="number" min="1" step="1" required placeholder="Tokens"') + '</div>',
      init(dialog) {
        dialog.addEventListener('close', () => abort.abort(), { once: true });
        const base = dialog.querySelector('[name="baseUrl"]'), find = dialog.querySelector('[data-discover]'),
          model = dialog.querySelector('[name="modelId"]'), ctx = dialog.querySelector('[name="ctx"]'),
          details = dialog.querySelector('.omlx-details'), status = dialog.querySelector('.omlx-status'), submit = dialog.querySelector('[type="submit"]');
        const reset = () => { address = undefined; details.hidden = submit.disabled = true; status.textContent = ''; };
        reset();
        base.addEventListener('input', reset);
        model.addEventListener('valuechange', event => {
          const entry = models.find(m => m.id === event.detail.value);
          if (!entry) return;
          ctx.value = entry.ctx || '';
          submit.disabled = false;
        });
        find.addEventListener('click', async () => {
          reset();
          const baseUrl = base.value.trim();
          if (!baseUrl) { status.textContent = 'Enter an oMLX address.'; base.focus(); return; }
          find.disabled = true;
          status.textContent = 'Finding models…';
          try {
            const result = await H.call('POST', '/api/models/discover', { baseUrl }, undefined, signal);
            if (!dialog.open || baseUrl !== base.value.trim()) return;
            models = result.models;
            status.textContent = models.length ? '' : 'oMLX reports no models.';
            if (!models.length) return;
            await customElements.whenDefined('ui-select');
            if (!dialog.open || baseUrl !== base.value.trim()) return;
            address = baseUrl;
            model.items = models.map(m => m.id);
            model.value = null;
            details.hidden = false;
            model.querySelector('button').focus();
          } catch (e) { if (dialog.open && baseUrl === base.value.trim()) status.textContent = e.message; }
          finally { find.disabled = false; }
        });
      },
      async onSubmit(form) {
        const value = name => form.querySelector(`[name="${name}"]`).value;
        const baseUrl = value('baseUrl').trim(), modelId = value('modelId'), name = value('name').trim(), role = value('role'), ctx = Number(value('ctx'));
        if (baseUrl !== address || !models.some(m => m.id === modelId)) return 'Find models and choose one from the list.';
        if (!name || !Number.isSafeInteger(ctx) || ctx < 1) return 'Enter a name and a context size in tokens.';
        const added = await H.call('POST', '/api/models', { runtime: 'omlx', baseUrl, modelId, name, role, ctx }, undefined, signal);
        void H.refreshModelCaps?.();
        H.toast('Added ' + added.name);
        return true;
      }
    });
  }
  function liveModelsRender() {
    const rows = S.liveModels, hl = HL();
    const memory = hl ? `${GB(hl.studio.memUsed)} of ${GB(hl.studio.memTotal)} GiB in use on this Mac` : 'Memory unavailable';
    const body = !rows ? h.skeletonRows(4) : !rows.length ? h.empty('Add a model to use it on this Mac.') : rows.map(m => {
      const omlx = m.runtime === 'omlx', active = omlx ? m.connected ?? m.loaded : m.loaded;
      const action = omlx ? (active ? 'Disconnect' : 'Connect') : (active ? 'Unload' : 'Load');
      const state = omlx ? m.error || (m.loaded ? 'Ready' : m.state === 'checking' ? 'Checking connection…' : 'Disconnected') : m.loaded ? `${decimalGB(m.memGB)} in memory` : '';
      return h.lrow(esc(m.name), `${esc(m.role)}, ${omlx ? 'oMLX' : decimalGB(m.sizeGB)}`, (state ? `<span class="${omlx && m.error ? 'mdl-stop' : 'mdl-state'}">${esc(state)}</span>` : '') +
        h.button(action, { size: 'sm', attrs: `data-model-action="${active ? 'unload' : 'load'}" data-id="${esc(m.id)}" aria-label="${action} ${esc(m.name)}"` }),
        { cls: 'mdl' });
    }).join('');
    return h.pageHead('Local models', memory, h.button('Add oMLX model', { attrs: 'data-add-omlx' })) +
      `<div class="u-col"><p role="alert" class="mdl-alert">${esc(S.modelError || '')}</p>${h.group('On this Mac', body, { sub: rows?.some(m => m.runtime !== 'omlx') ? 'llama.cpp memory values are estimates' : '' })}</div>`;
  }
  function liveModelsMount(el) {
    let alive = true, refreshing = false, gen = 0, shown = liveModelsRender(); const abort = new AbortController();
    function watchDialog(dialog) {
      dialog.addEventListener('close', () => {
        if (document.activeElement === document.body) el.querySelector('[data-add-omlx]')?.focus({ preventScroll: true });
        refresh();
      }, { once: true, signal: abort.signal });
    }
    function paint() {
      const focused = document.activeElement;
      const action = focused?.matches('[data-model-action]') ? `[data-model-action][data-id="${CSS.escape(focused.dataset.id)}"]` :
        focused?.matches('[data-add-omlx]') ? '[data-add-omlx]' : '';
      el.innerHTML = shown = liveModelsRender();
      if (action && !focused.isConnected) el.querySelector(action)?.focus({ preventScroll: true });
    }
    async function refresh() {
      if (!alive || refreshing || S.modelBusy || omlxDialog?.open) return;
      refreshing = true; const mine = gen;
      try {
        const rows = await H.call('GET', '/api/models', undefined, undefined, abort.signal);
        if (!alive || S.modelBusy || mine !== gen || omlxDialog?.open) return;
        S.liveModels = rows;
        if (liveModelsRender() !== shown) paint();
      }
      catch (e) { if (alive && !omlxDialog?.open) { S.modelError = e.message; paint(); } }
      finally { refreshing = false; }
    }
    el.addEventListener('click', async e => {
      if (S.modelBusy) return;
      if (e.target.closest('[data-add-omlx]')) {
        gen++;
        omlxDialog = addOmlx();
        const dialog = omlxDialog;
        dialog.addEventListener('close', () => { if (omlxDialog === dialog) omlxDialog = undefined; }, { once: true });
        watchDialog(dialog);
        return;
      }
      const button = e.target.closest('[data-model-action]'); if (!button) return;
      S.modelBusy = true; gen++; S.modelError = '';
      el.querySelectorAll('[data-model-action], [data-add-omlx]').forEach(control => control.setAttribute('aria-disabled', 'true'));
      try { S.liveModels = await H.call('POST', '/api/models/' + encodeURIComponent(button.dataset.id) + '/' + encodeURIComponent(button.dataset.modelAction), undefined, undefined, abort.signal); }
      catch (e) { if (alive) S.modelError = e.message; }
      finally { S.modelBusy = false; if (alive) { paint(); refresh(); } }
    });
    if (omlxDialog?.open) watchDialog(omlxDialog);
    refresh(); const timer = setInterval(refresh, 5000);
    return () => {
      alive = false; abort.abort(); clearInterval(timer);
      if (omlxDialog?.open && (H.current.section !== 'command' || H.current.page !== 'models')) omlxDialog.close();
    };
  }
  function liveKnowledgeRender() {
    return h.pageHead('Offline knowledge', 'Search installed libraries on the Mac, and add more below.') +
      `<div class="u-col"><form class="kn-search" role="search" data-live-knowledge><label class="sr-only" for="kn-q">Search the offline libraries</label>${ic('search','s20')}<input id="kn-q" class="kn-input" placeholder="Search offline libraries" value="${esc(S.liveKnowledgeQuery || '')}"><button type="submit" class="btn">Search</button></form>` +
      `<p role="status" class="kn-status" data-knowledge-status></p><div data-live-results></div><div data-live-libraries>${h.group('Libraries', h.skeletonRows(5))}</div><div data-live-suggested></div></div>`;
  }
  function liveKnowledgeMount(el) {
    let alive = true, revision = 0; const abort = new AbortController(), busy = new Set();
    let libraries = [], found = { results: [], offline: [] };
    const name = id => (libraries.find(l => l.id === id) || { name:id }).name;
    const status = text => { if (alive) el.querySelector('[data-knowledge-status]').textContent = text; };
    const shortGB = v => (v < 1 ? Math.max(1, Math.round(v * 1000 / 10) * 10) + ' MB' : v + ' GB');
    function registry() {
      if (!alive) return;
      const added = l => l.status === 'installed', shown = libraries.filter(l => !l.suggested || added(l)), offered = libraries.filter(l => l.suggested && !added(l));
      el.querySelector('[data-live-libraries]').innerHTML = h.group('Libraries', shown.map(l =>
        h.lrow(esc(l.name), `${esc(l.status)}, ${decimalGB(l.sizeGB)}, ${l.updated ? 'updated ' + esc(l.updated) : 'Unknown date'}`,
          h.button(busy.has(l.id) ? 'Updating…' : 'Update', { size: 'sm', attrs: `data-update-library="${esc(l.id)}" aria-label="Update ${esc(l.name)}"${busy.has(l.id) ? ' disabled' : ''}` }),
          { attrs: `data-library="${esc(l.id)}"` })).join('') || h.empty('No libraries are installed yet. Add one from the suggestions below and it shows up here.'), { sub: `${shown.length} registered` });
      const groups = [...new Set(offered.map(l => l.group))];
      el.querySelector('[data-live-suggested]').innerHTML = groups.map(g => h.group(esc(g), offered.filter(l => l.group === g).map(l =>
        h.lrow(esc(l.name), esc(l.why), `<span class="num kn-size">${shortGB(l.downloadGB)}</span>` +
          h.button(busy.has(l.id) ? 'Downloading…' : 'Download', { size: 'sm', attrs: `data-add-library="${esc(l.id)}" aria-label="Download ${esc(l.name)}"${busy.has(l.id) ? ' disabled' : ''}` }),
          { attrs: `data-suggested="${esc(l.id)}"` })).join(''))).join('') +
        (offered.length ? '<p class="kn-foot">Sizes are from the Kiwix catalog. Once downloaded, Helios searches a library like any other, offline.</p>' : '');
    }
    async function install(id) {
      busy.add(id); registry(); status('Downloading ' + name(id) + '…');
      try { await H.call('POST', '/api/knowledge/' + encodeURIComponent(id) + '/update', undefined, undefined, abort.signal); if (alive) { await refresh(); status(name(id) + ' is ready to search.'); } }
      catch (e) { status(e.message); }
      finally { busy.delete(id); registry(); }
    }
    function results() {
      if (!alive) return;
      const groups = [...new Set(found.results.map(r => r.lib))];
      el.querySelector('[data-live-results]').innerHTML = groups.map(id => `<div data-library-results="${esc(id)}">${h.group(esc(name(id)),
        found.results.filter(r => r.lib === id).map(r => h.lrow(H.chat.sources([r]), esc(r.s), '')).join(''))}</div>`).join('') ||
        h.empty(S.liveKnowledgeQuery ? 'Nothing on this Mac matched that. Try fewer or different words.' : 'Type a question or a few words.');
    }
    async function search() {
      const current = ++revision, q = el.querySelector('#kn-q').value.trim(); S.liveKnowledgeQuery = q;
      status('Searching…');
      el.querySelector('[data-live-results]').innerHTML = h.skeletonRows(3);
      try {
        const data = await H.call('GET', '/api/knowledge?q=' + encodeURIComponent(q), undefined, undefined, abort.signal);
        if (!alive || current !== revision) return; found = data; results();
        status(data.offline.length ? 'Unavailable libraries: ' + data.offline.map(name).join(', ') : 'Search complete.');
      } catch (e) { if (alive && current === revision) status(e.message); }
    }
    async function refresh() {
      try { libraries = await H.call('GET', '/api/knowledge', undefined, undefined, abort.signal); registry(); }
      catch (e) { status(e.message); }
    }
    el.addEventListener('submit', e => { if (e.target.matches('[data-live-knowledge]')) { e.preventDefault(); search(); } });
    el.addEventListener('click', e => {
      const add = e.target.closest('[data-add-library]'); if (!add) return;
      const l = libraries.find(x => x.id === add.dataset.addLibrary); if (!l || busy.has(l.id)) return;
      H.openDialog({ title: `Download ${l.name}?`, text: `About ${shortGB(l.downloadGB)} from the Kiwix catalog. Keep Helios open until it finishes.`, fields: '', submit: 'Download', onSubmit() { install(l.id); return true; } });
    });
    el.addEventListener('click', async e => {
      const button = e.target.closest('[data-update-library]'); if (!button) return;
      const id = button.dataset.updateLibrary; if (busy.has(id)) return;
      busy.add(id); registry(); status('Updating ' + name(id) + '…');
      try { await H.call('POST', '/api/knowledge/' + encodeURIComponent(id) + '/update', undefined, undefined, abort.signal); if (alive) { await refresh(); await search(); } }
      catch (e) { status(e.message); }
      finally { busy.delete(id); registry(); }
    });
    refresh().then(() => { if (alive) { results(); if (S.liveKnowledgeQuery) search(); } });
    return () => { alive = false; ++revision; abort.abort(); };
  }
  function liveSystemRender() {
    const hl = HL(), conn = STUDIO[H.conn.state] || STUDIO.unreachable;
    const summary = hl ? healthSummary(conn, `${GB(hl.studio.memUsed)}<small> of ${GB(hl.studio.memTotal)} GB</small>`, Math.round(hl.studio.memUsed / hl.studio.memTotal * 100), 'Unified memory in use')
      : healthSummary(conn, '', null, 'Waiting for system readings…');
    const mac = h.group('This Mac', (hl ? valueRow('Unified memory', `${GB(hl.studio.memTotal - hl.studio.memUsed)} GB free`,
        `<b class="sh-val num" data-health="memory">${GB(hl.studio.memUsed)}<small> of ${GB(hl.studio.memTotal)} GB</small></b>`) +
      valueRow('Disk', `${GB(hl.studio.diskTotal - hl.studio.diskUsed)} GB free`,
        `<b class="sh-val num" data-health="disk">${GB(hl.studio.diskUsed)}<small> of ${GB(hl.studio.diskTotal)} GB</small></b>`) : '') +
      valueRow('Uptime', '', `<b class="sh-val num" data-up>${hl ? H.conn.upFor(hl.studio.uptime) : '—'}</b>`) +
      valueRow('Chip temperature', '', `<b class="sh-val num" data-temp>${hl && hl.studio.chipTempC != null ? esc(Math.round(hl.studio.chipTempC)) + ' °C' : '—'}</b>`));
    const services = h.group('Services', serviceRows().map(svcRow).join(''));
    return h.pageHead('Studio health', 'The Mac Studio that runs the models, services and offline libraries.') + `<div class="u-col">${summary}${mac}${services}</div>`;
  }
  function liveSystemMount(el) {
    const render = () => { el.innerHTML = liveSystemRender(); };
    el.addEventListener('click', e => { if (e.target.closest('[data-sh="ask"]')) H.panel.ask('How is the Mac Studio doing?', { title: 'Studio health', context: HL() ? `${GB(HL().studio.memUsed)} of ${GB(HL().studio.memTotal)} GB memory in use` : 'No readings yet' }); });
    const offs = [H.on('health',render),H.on('conn',render)];return () => offs.forEach(off => off());
  }
  models.renderOnData = false;   /* it fetches its own list, and a re-render would close the Add oMLX form */
  for (const [view,render,mount] of [[models,liveModelsRender,liveModelsMount],[knowledge,liveKnowledgeRender,liveKnowledgeMount],[system,liveSystemRender,liveSystemMount]]) {
    const mockRender=view.render, mockMount=view.mount;view.live=true;
    view.render=function(){return H.live ? render() : mockRender.call(this);};
    view.mount=function(el){return H.live ? mount(el) : mockMount.call(this,el);};
  }

  H.addViews('briefing', { jobs: Object.assign(jobs, { cls: 'sec-command' }) });
  H.addViews('command', {
    overview, system, models, knowledge
  });
  H.addViews('chats', {
    'chat-print': chatView('chat-print'),
    'chat-intern': chatView('chat-intern'),
    'chat-tri': chatView('chat-tri')
  });
})();
