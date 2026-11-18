/* Command center: overview (voice console), jobs, Studio health, local models, offline knowledge, recent chats.
   Views only; the shell owns the frame, the panel, the orb renderer and right-click assist. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ic = H.icon;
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
  const andList = (a) => { a = a.filter(Boolean); return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a.join(''); };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;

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
  const LANDING_STEPS = ['Scaffold', 'Hero', 'Copy', 'Gallery', 'Booking', 'Mobile', 'Deploy'];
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
    el.querySelectorAll('[data-live-meta="intern"]').forEach(n => { n.textContent = n.closest('.jb-mini, td') ? S.boards + ' of 40 boards' : n.dataset.long ? S.boards + ' of 40 job boards scanned' : S.boards + ' of 40 boards'; });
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
    H.navigate('command', 'jobs');
  }

  /* ================= Overview: the voice console ================= */
  const SCRIPTS = [
    { heard: 'Move career fair prep to two and let Recruiter know.',
      reply: 'Done. Career fair prep is now at 2:00 PM on Zoom, and Recruiter has the new time.',
      after: (el) => { S.fairMoved = true; const r = el.querySelector('.ov-right'); if (r) r.innerHTML = ovRight(); } },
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
    const foot = `<span class="ov-long">Scout, Ledger and Librarian are on background tasks.</span><span class="ov-short" data-tip="Scout, Ledger and Librarian">3 agents on background tasks.</span> <a href="#/command/jobs" class="nw">See all jobs</a>`;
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
  function ovLeft() { return ovNeeds() + ovRunning() + ovCity(); }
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
    return h.panel('Today', '3 events', today, { foot: `<a href="#/briefing/today">Open today’s briefing</a>` }) +
      h.panel('Markets', 'Oct 19 close', markets, { cls: 'ov-fill' }) +
      h.panel('People', '1 birthday<span class="ov-hide-800"> this week</span>', people);
  }

  /* readouts on the outer ring: top, bottom and the four diagonals (angle in degrees, clockwise from 12) */
  const READOUTS = () => [
    ['Next event', '8 min', 0, 'Research sync with Dr. Reyes at 10:00 in Lab 214.'],
    ['Load', '42%', 45, 'Mac Studio CPU load, 42% across 32 cores.'],
    ['Agents', `${workingCount()}/13`, 135, `${workingCount()} of 13 agents are working.`],
    ['Uptime', '4d 6h', 180, 'The Mac Studio has been up 4 days 6 hours, since the Oct 16 update.'],
    ['Inbox', '31', 225, '31 unread emails; Triage sorts them every 15 minutes, 2 need replies.'],
    ['Memory', '67%', 315, '171 of 256 GB of unified memory in use, mostly the two local models.']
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
  const todayEvents = () => { const t = ymd(new Date()); return H.data.list('events').filter(e => e.date === t).sort((a, b) => (a.allDay ? -1 : a.s) - (b.allDay ? -1 : b.s)); };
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
      `<div class="act"><span class="s">${esc(j.agent)}${j.appr ? ': ' + esc(j.appr) : ''}</span><a class="btn sm" href="#/command/jobs">Open Jobs</a></div></div>`).join('') : h.empty('Nothing needs you right now.'), { status: need.length ? 'you' : 'ok' });
    const running = h.panel('Running now', `${run.length} ${run.length === 1 ? 'job' : 'jobs'}`, run.length ? run.map(j => `<div class="item" tabindex="0"${jobAi(j)}><div class="t">${esc(j.t)}</div><div class="s">${esc(j.agent)} in ${esc(j.tool)}, ${esc(j.prog)}</div></div>`).join('')
      : h.empty('No jobs are running.'), { status: run.length ? 'run' : 'off', foot: '<a href="#/command/jobs">Open Jobs</a>' });
    const city = h.panel('Agent city', `${a.all} agents`, h.strip({ w: a.w, q: a.q, n: a.n + a.p }) +
      `<div class="ov-legend"><div class="w"><b class="num">${a.w}</b>working</div><div class="q"><b class="num">${a.q}</b>waiting</div><div><b class="num">${a.n}</b>${a.p ? `scheduled, ${a.p} paused` : 'scheduled'}</div></div>`,
      { status: 'run', cls: 'ov-city', foot: '<a href="#/agents/city">Open Agent city</a>' });
    return needs + running + city;
  }
  function liveRight() {
    const evs = todayEvents(), due = dueFriends();
    const today = evs.length ? evs.map(e => `<div class="ev" tabindex="0"${h.ai(`${e.title}\n${e.allDay ? 'All day' : hm(e.s)}${e.loc ? ', ' + e.loc : ''}.`, 'event')}><time>${e.allDay ? 'All day' : hm(e.s).replace(/ [AP]M/, '')}</time><div><div class="t">${esc(e.title)}</div>${e.loc ? `<div class="s">${esc(e.loc)}</div>` : ''}</div></div>`).join('')
      : h.empty('Nothing on your calendar today.');
    const people = due.length ? due.map(({ p, over }) => `<div class="item" tabindex="0"${h.ai(`${p.name}\n${p.circle}. Last ${p.verb || 'talked'} ${p.last}, ${over} days past your ${p.cadence}-day cadence.`, 'person')}><div class="t">${esc(p.name)}</div><div class="s">${over} days past your ${p.cadence}-day catch-up</div></div>`).join('')
      : h.empty('Everyone is within their catch-up rhythm.');
    return h.panel('Today', `${evs.length} ${evs.length === 1 ? 'event' : 'events'}`, today, { foot: '<a href="#/briefing/today">Open today’s briefing</a>' }) +
      H.markets.shell() +
      h.panel('People', due.length ? `${due.length} to catch up with` : 'All caught up', people, { foot: '<a href="#/pillars/social%3AFriendship">Open Social</a>' });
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
  const overview = {
    live: true,
    render() {
      const now = new Date(), part = now.getHours() < 12 ? 'morning' : now.getHours() < 18 ? 'afternoon' : 'evening';
      const clock = H.live ? `<div class="ov-clock"><b class="num">${hm(now.getHours() * 60 + now.getMinutes())}</b><span>${now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span></div>`
        : `<div class="ov-clock"><b class="num">9:52 AM</b><span>Tuesday, October 20, 2026</span></div>`;
      return h.pageHead(H.live ? `Good ${part}, Daniel.` : 'Good morning, Daniel.', `<span class="ov-status">${H.live ? liveStatus() : ovStatus()}</span>`, (H.weather ? H.weather.slot() : '') + clock) +
        `<div class="ov-deck">` +
          `<div class="ov-col ov-left">${H.live ? liveLeft() : ovLeft()}</div>` +
          `<section class="ov-console" aria-label="Talk to Helios" data-state="idle">` +
            `<div class="ov-stage"><canvas class="ov-orb" aria-hidden="true"></canvas><canvas class="ov-ring" aria-hidden="true"></canvas>` +
              `<svg class="ov-rings" aria-hidden="true"><circle class="in"></circle><circle class="out"></circle></svg>` +
              `<div class="ov-ros" role="list" aria-label="Mac Studio readouts">${ovReadouts()}</div></div>` +
            `<div class="ov-sys"><div class="ov-word"><span class="dot"></span><span class="ov-state-t">Standing by</span></div>` +
              `</div>` +
            `<div class="ov-meter"><canvas class="ov-bars" aria-hidden="true"></canvas>` +
              `<div class="ov-anno"><span>Mic input<b class="num ov-level">−48 dB</b></span></div></div>` +
            `<div class="ov-caption" aria-live="polite"><div class="ov-who">Helios</div><p class="ov-cap dim">${H.live ? 'Click or hold Ctrl to talk to Helios.' : 'I’ll nudge you at 9:57 to head over to Lab 214.'}</p></div>` +
            `<div class="ov-talk"><button type="button" class="ov-mic" aria-pressed="false" aria-label="Start talking to Helios">${ic('mic')}</button>` +
              `<div class="ov-hint">${H.live ? 'Click or hold <kbd>Ctrl</kbd> to talk to Helios' : 'Click or hold <kbd>Ctrl</kbd> to talk to Helios'}</div></div>` +
          `</section>` +
          `<div class="ov-col ov-right">${H.live ? liveRight() : ovRight()}</div>` +
        `</div>`;
    },
    mount(el) {
      const $ = (s) => el.querySelector(s);
      const stage = $('.ov-stage'), ring = $('.ov-ring'), mic = $('.ov-mic'), who = $('.ov-who'), cap = $('.ov-cap'),
        hint = $('.ov-hint'), stateT = $('.ov-state-t'), level = $('.ov-level'), orbC = $('.ov-orb'), con = $('.ov-console');
      const circles = el.querySelectorAll('.ov-rings circle'), ros = [...el.querySelectorAll('.ov-ro')];
      const WORD = { idle: 'Standing by', listen: 'Listening', speak: 'Speaking', think: 'Working on it' };
      const curSt = () => H.voice && H.voice.displayState() !== 'standing-by' ? ({ listening: 'listen', thinking: 'think', speaking: 'speak', blocked: 'idle' }[H.voice.displayState()] || 'idle') : voice !== 'idle' ? voice : (H.orb.state === 'listening' ? 'listen' : H.orb.state === 'talking' ? 'speak' : 'idle');
      const big = H.makeOrb(orbC, $('.ov-bars'), { count: 2600 });
      const rtx = ring.getContext('2d');
      /* ring colours from tokens; a theme change mounts the page again */
      const tok = (n) => getComputedStyle(el).getPropertyValue(n).trim(), rgb = (n) => tok(n).match(/\w\w/g).map(x => parseInt(x, 16)).join(',');
      const RC = { arc: rgb('--arc'), ember: rgb('--ember'), line: tok('--line'), line2: tok('--line-2'), major: tok('--ring-major'), minor: tok('--ring-minor'), idle: tok('--ink-2') };
      let voice = 'idle', shown = '', laid = '', listening = false, typer = 0, raf = 0, iv = 0, iv2 = 0, alive = true, dirty = true, frame = 0, n = S.scriptN || 0;
      const timers = [], stopWeather = H.weather ? H.weather.watch(el) : () => {};
      const later = (fn, ms) => timers.push(setTimeout(fn, reduced ? 0 : ms));

      /* calibrated ring: 3 degree ticks, 30 degree majors, index at 12, a level sector at 6 o'clock */
      function drawRing() {
        const dpr = Math.min(devicePixelRatio || 1, 2), w = ring.clientWidth, hh = ring.clientHeight;
        if (!w || !hh) return;
        if (ring.width !== w * dpr || ring.height !== hh * dpr) { ring.width = w * dpr; ring.height = hh * dpr; }
        /* the orb canvas is inset inside the stage (CSS), which leaves room for the readout rings outside the dial */
        const R = Math.min(orbC.clientWidth, orbC.clientHeight) * .34, cx = w / 2, cy = hh / 2 - 8, Rr = R * 1.4, amp = big ? big.amp : 0;
        const st = curSt();
        if (st !== shown) { shown = st; con.dataset.state = st; stateT.textContent = WORD[st]; }
        const key = w + 'x' + hh;
        if (key !== laid) {   /* two thin rings outside the ticks; each readout sits on the outer one */
          laid = key;
          [Rr + 18, Rr + 30].forEach((rad, i) => { circles[i].setAttribute('cx', cx); circles[i].setAttribute('cy', cy); circles[i].setAttribute('r', rad); });
          ros.forEach(n => { const a = n.dataset.a * Math.PI / 180; n.style.left = (cx + Math.sin(a) * (Rr + 30)) + 'px'; n.style.top = (cy - Math.cos(a) * (Rr + 30)) + 'px'; });
        }
        rtx.setTransform(dpr, 0, 0, dpr, 0, 0); rtx.clearRect(0, 0, w, hh);
        const hot = st === 'listen' ? RC.arc : RC.ember;
        rtx.lineWidth = 1; rtx.strokeStyle = st === 'idle' ? RC.line : `rgba(${hot},.45)`;
        rtx.beginPath(); rtx.arc(cx, cy, Rr - 7, 0, 6.2832); rtx.stroke();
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
        if (++frame % 6 === 0 || reduced) {
          level.textContent = H.live ? Math.round(20 * Math.log10(Math.max(1e-3, H.voice.micLevel()))) + ' dB' : '−' + Math.round(48 - Math.min(1, amp) * 40) + ' dB';
        }
      }
      if (!reduced) (function f() { if (!alive) return; drawRing(); raf = requestAnimationFrame(f); })();
      else {
        requestAnimationFrame(drawRing);
        iv = setInterval(() => { if (dirty || voice !== 'idle' || H.orb.state !== 'idle' || curSt() !== shown || ring.clientWidth + 'x' + ring.clientHeight !== laid) {   /* size: relayout the readouts after a resize */ drawRing(); dirty = false; } }, 125);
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
      if (H.live) H.voice.paint();
      if (H.live) H.markets.fillOverview(el);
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
          $('.ov-left').innerHTML = ovLeft();
          $('.ov-status').textContent = ovStatus();
        });
        else if (act === 'draft-marcus') H.openMiniChat({ anchor: el.querySelector('[data-person="marcus"]'), question: 'Draft a text' });
      });

      return () => {
        alive = false; cancelAnimationFrame(raf); clearInterval(iv); clearInterval(iv2); clearTimeout(typer); timers.forEach(clearTimeout); stopWeather();
        offKey();
        if (listening) H.orb.listen(false);
      };
    }
  };

  /* ================= Jobs ================= */
  function jobProgressCell(j) {
    if (j.st === 'run') {
      const pct = j.id === 'intern' ? internPct() : j.pct;
      return `<div class="jb-mini" data-live="${j.id === 'intern' ? 'intern' : ''}"><span class="jb-mbar"><i style="width:${pct}%"></i></span><b class="num jb-mpct">${pct}%</b></div>` +
        `<div class="jb-sub" data-live-meta="${j.id === 'intern' ? 'intern' : ''}">${j.id === 'intern' ? S.boards + ' of 40 boards' : esc(j.prog)}</div>`;
    }
    return `<span class="jb-plain">${esc(j.prog)}</span>`;
  }
  function jobApprovalCell(j) {
    if (j.appr === 'review') return h.button('Review', { size: 'sm', attrs: 'data-act="review"' });
    if (j.appr === 'approve') return S.mcpApproved ? `<span class="jb-plain">Approved</span>` : h.button('Approve', { size: 'sm', attrs: 'data-act="approve"' });
    if (j.appr === 'retry') return h.button('Retry', { size: 'sm', attrs: `data-act="retry" aria-label="Retry ${esc(j.t)}"` });
    if (j.appr === 'Not needed') return `<span class="sr-only">No approval needed</span>`;
    return `<span class="jb-plain">${esc(j.appr)}</span>`;
  }
  function effSt(j) { return j.id === 'mcp' && S.mcpApproved ? 'run' : j.st; }

  /* ---------- live Jobs: the brain's agent jobs and the requests waiting on Daniel ---------- */
  const CAT = { 'Claude Code': 'cc', Codex: 'codex', Cursor: 'cursor', OpenCode: 'opencode', 'Hermes Agent': 'hermes', 'Helios Coder': 'local', 'Helios General': 'local' };
  const VERB = { read: 'read a note', 'local.write': 'work outside its workspace', send: 'send an email', 'calendar.write': 'change your calendar', install: 'install something', delete: 'delete files', publish: 'publish', draft: 'draft' };
  const api = (path, body) => fetch(path, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
    headers: Object.assign({ 'content-type': 'application/json' }, H.auth.headers(), body && body.stepUp ? { 'X-Helios-StepUp': body.stepUp } : {}),
    body: body ? JSON.stringify(body.json || {}) : undefined }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Helios answered ' + r.status); return j; });
  async function refreshAsks() {
    try {
      const next = await api('/api/approvals');
      if (JSON.stringify(next) !== JSON.stringify(S.asks || [])) { S.asks = next; if (H.current.page === 'jobs') H.rerender(); }
    } catch (e) { /* the connection banner reports an unreachable brain */ }
  }
  // Approve and Deny: a native dialog owned by Electron's main process on the Mac, a passkey step-up in a browser or on the phone.
  async function decide(id, decision, remember) {
    try {
      if (window.heliosDesktop && window.heliosDesktop.approve) {
        const r = await window.heliosDesktop.approve(id, decision, { remember });
        if (!r.ok) { if (!r.cancelled) H.toast(r.error); return; }
      } else await api(`/api/approvals/${id}`, { stepUp: await H.auth.stepUp(), json: { decision, remember } });
      H.toast(decision === 'approve' ? 'Approved' : 'Denied');
    } catch (e) { H.toast(e && e.name === 'NotAllowedError' ? 'The passkey check was cancelled. Nothing was approved.' : (e && e.message) || 'Couldn’t send your answer'); }
    refreshAsks();
  }
  H.reviewSpokenApproval = () => {
    const visible = [...document.querySelectorAll('[data-act="approve-live"]')].filter(b => b.getClientRects().length);
    if (visible.length > 1) { H.navigate('command', 'jobs'); H.toast('Choose the request you want to approve.'); return; }
    const ask = visible.length === 1 && (S.asks || []).find(p => p.id === visible[0].dataset.id);
    if (!ask || document.querySelector('dialog[open]')) return;
    if (window.heliosDesktop?.approve) return decide(ask.id, 'approve', false);
    H.openDialog({
      title: 'Review approval',
      text: esc(`${ask.by} asks to ${VERB[ask.action] || ask.action}`),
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
    const by = j => `${esc(j.agent)} in ${esc(j.tool)}${j.proj ? ', for ' + esc(j.proj) : ''}`;
    const running = all.filter(j => j.st === 'run');
    const runItems = running.length ? running.map(j =>
      `<div class="item jb-run" tabindex="0" data-job="${esc(j.id)}"><div class="jb-run-h"><div><div class="t">${esc(j.t)}</div><div class="s">${by(j)}</div></div><span class="s nw">Started ${esc(j.when)}</span></div>` +
      `<p class="jb-now">${j.acts ? 'Now: ' + esc(j.acts) : esc(j.prog)}</p><div class="act"><span class="s num">${esc(j.prog)}</span>${h.button('Cancel', { size: 'sm', attrs: `data-act="cancel" data-id="${esc(j.id)}" aria-label="Cancel ${esc(j.t)}"` })}</div></div>`).join('')
      : h.empty('No jobs are running. Ask an agent from the Helios panel, for example “ask Scout to compare 3 brands”.');
    // At most two ember buttons per screen: later requests get a secondary Approve.
    const askItems = asks.length ? asks.map((p, i) =>
      `<div class="item jb-ask" tabindex="0" data-ask="${esc(p.id)}"><div class="t">${esc(p.by)} asks to ${esc(VERB[p.action] || p.action)}</div><div class="s">${esc(p.detail)}</div>` +
      `<div class="s">${esc(p.why)}</div><div class="act">${p.rememberable ? `<label class="jb-remember"><input type="checkbox" data-remember> Allow from now on</label>` : ''}` +
      `${h.button('Deny', { size: 'sm', attrs: `data-act="deny" data-id="${esc(p.id)}"` })}${h.button('Approve', { size: 'sm', variant: i < 2 ? 'primary' : undefined, attrs: `data-act="approve-live" data-id="${esc(p.id)}"` })}</div></div>`).join('')
      : h.empty('Nothing needs you right now.');
    const list = all.filter(j => (f.tool === 'all' || catOf(j) === f.tool) && (f.status === 'all' || j.st === f.status));
    const chips = `<div class="chips" role="group" aria-label="Filter by tool">` + TOOL_CATS.map(([k, l]) =>
      `<button type="button" class="chip" data-tool="${k}"${pressed(f.tool === k)}>${l} <span class="count">${k === 'all' ? all.length : all.filter(j => catOf(j) === k).length}</span></button>`).join('') + `</div>`;
    const seg = `<div class="seg" role="group" aria-label="Filter by status">` + STATUS.map(([k, l]) => `<button type="button" data-status="${k}"${pressed(f.status === k)}>${l}</button>`).join('') + `</div>`;
    const action = j => j.st === 'run' ? h.button('Cancel', { size: 'sm', attrs: `data-act="cancel" data-id="${esc(j.id)}" aria-label="Cancel ${esc(j.t)}"` })
      : j.st === 'fail' ? h.button('Resume', { size: 'sm', attrs: `data-act="resume" data-id="${esc(j.id)}" aria-label="Resume ${esc(j.t)}"` })
      : j.st === 'need' ? `<span class="jb-plain">Needs you</span>` : `<span class="sr-only">No action</span>`;
    const rows = list.map(j => { const [pl, tone] = j.out === 'cancel' ? ['Cancelled', 'off'] : PILL[j.st];
      return `<tr tabindex="0" data-job="${esc(j.id)}"><td class="jb-state">${h.pill(pl, tone)}</td><td><div class="jb-title" title="${esc(j.t)}">${esc(j.t)}</div><div class="jb-sub">${by(j)}</div></td>` +
        `<td class="jb-tool">${esc(j.tool)}</td><td><span class="jb-plain">${esc(j.prog)}</span></td><td>${action(j)}</td><td class="r jb-when">${esc(j.when)}</td></tr>`; }).join('');
    const table = list.length
      ? `<div class="jb-scroll"><table class="table jb-table"><thead><tr><th>State</th><th>Job</th><th>Tool</th><th>Progress</th><th>Action</th><th class="r jb-when">Started</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : all.length ? h.empty('No jobs match these filters.', h.button('Clear filters', { attrs: 'data-act="clear"' })) : h.empty('No jobs yet. Ask an agent from the Helios panel to start one.');
    return h.pageHead('Jobs', `${count('run')} running, ${asks.length} waiting on you, ${count('done')} done and ${count('fail')} stopped.`,
      h.button('New job', { icon: 'plus', attrs: 'data-act="new"' })) +
      `<div class="jb-top">` + h.panel('Running now', plural(running.length, 'job'), runItems, { status: running.length ? 'run' : 'off' }) +
        h.panel('Needs you', `${asks.length} waiting`, askItems, { status: asks.length ? 'you' : 'off' }) + `</div>` +
      h.panel('All jobs', `${list.length} of ${all.length}`, `<div class="jb-filters">${chips}${seg}</div>${table}`, { status: 'none', cls: 'jb-all' });
  }
  function mountLiveJobs(el) {
    el.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-tool],[data-status],[data-act]');
      if (!t) return;
      const f = S.jobFilter, id = t.dataset.id, act = t.dataset.act;
      if (t.dataset.tool) { f.tool = t.dataset.tool; H.rerender(); }
      else if (t.dataset.status) { f.status = t.dataset.status; H.rerender(); }
      else if (act === 'clear') { f.tool = 'all'; f.status = 'all'; H.rerender(); }
      else if (act === 'new') H.panel.ask('', { title: 'New job', context: 'Ask an agent, for example “ask Scout to compare 3 brands”.' });
      else if (act === 'approve-live' || act === 'deny') {
        const remember = !!(t.closest('.jb-ask')?.querySelector('[data-remember]')?.checked);
        t.disabled = true; await decide(id, act === 'deny' ? 'deny' : 'approve', act !== 'deny' && remember); t.disabled = false;
      } else if (act === 'cancel' || act === 'resume') {
        t.disabled = true;
        try { await api(`/api/jobs/${id}/${act}`, { json: {} }); H.toast(act === 'cancel' ? 'Cancelled the job' : 'Resumed the job'); }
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
      const a = job('landing'), b = job('intern');
      const stepsHtml = `<span class="jb-steps" aria-hidden="true">` + LANDING_STEPS.map((s, i) =>
        `<span class="${i < 3 ? 'done' : i === 3 ? 'now' : ''}">${s}</span>`).join('') + `</span>`;
      const running =
        `<div class="item jb-run" tabindex="0"${jobAi(a, 'Step 4 of 7, 58%.')}><div class="jb-run-h"><div><div class="t">${esc(a.t)}</div><div class="s">Builder in Claude Code, for Photography Business</div></div><span class="s nw">Started 9:14 AM</span></div>` +
          h.progress(58, { steps: 7, meta: stepsHtml, label: 'Photography portfolio build, step 4 of 7' }) +
          `<p class="jb-now">Now: laying out the portfolio grid. A preview link comes after step 5, the client booking form.</p></div>` +
        `<div class="item jb-run" tabindex="0" data-live-prog="intern"${jobAi(b)}><div class="jb-run-h"><div><div class="t">${esc(b.t)}</div><div class="s">Recruiter in Codex, for Career</div></div><span class="s nw">Started 9:30 AM</span></div>` +
          h.progress(internPct(), { meta: `<span data-live-meta="intern" data-long="1">${S.boards} of 40 job boards scanned</span>, 37 postings matched so far`, label: 'Internship search progress' }) + `</div>`;
      const runFoot = `Scout, Ledger and Librarian are on background tasks, not jobs. <a href="#/agents/activity">See live activity</a>`;
      const needs =
        `<div class="item" tabindex="0"${jobAi(job('apps'))}><div class="t">Review 3 internship applications</div><div class="s">Fathom Systems, Brightline Energy and Northbeam Analytics</div>` +
          `<div class="act"><span class="s">From Recruiter, 9:40 AM</span>${h.button('Review', { variant: 'primary', attrs: 'data-act="review-open"' })}</div></div>` +
        (S.mcpApproved
          ? `<div class="item" tabindex="0"${jobAi(job('mcp'), 'Approved; installing now.')}><div class="t">Google Calendar MCP</div><div class="s">Approved. Sync is installing it in Cursor.</div></div>`
          : `<div class="item" tabindex="0"${jobAi(job('mcp'))}><div class="t">Install Google Calendar MCP in Cursor</div><div class="s">It can read and create events</div>` +
            `<div class="act"><span class="s">From Sync, 9:22 AM</span>${h.button('Approve', { variant: 'primary', attrs: 'data-act="approve"' })}</div></div>`);

      const list = JOBS.filter(j => (f.tool === 'all' || j.cat === f.tool) && (f.status === 'all' || effSt(j) === f.status));
      const chips = `<div class="chips" role="group" aria-label="Filter by tool">` + TOOL_CATS.map(([k, l]) =>
        `<button type="button" class="chip" data-tool="${k}"${pressed(f.tool === k)}>${l} <span class="count">${k === 'all' ? JOBS.length : JOBS.filter(j => j.cat === k).length}</span></button>`).join('') + `</div>`;
      const seg = `<div class="seg" role="group" aria-label="Filter by status">` + STATUS.map(([k, l]) =>
        `<button type="button" data-status="${k}"${pressed(f.status === k)}>${l}</button>`).join('') + `</div>`;
      const rows = list.map(j => {
        const st = effSt(j), [pl, tone] = PILL[st];
        return `<tr tabindex="0"${jobAi(j)} data-job="${esc(j.id)}"><td class="jb-state">${h.pill(pl, tone)}</td>` +
          `<td><div class="jb-title" title="${esc(j.t)}">${esc(j.t)}</div><div class="jb-sub">${esc(j.agent)}<span class="jb-in"> in ${esc(j.tool)}</span>, ${esc(j.proj)}${j.why ? '. ' + esc(j.why) : ''}</div></td>` +
          `<td class="jb-tool">${esc(j.tool)}</td><td>${jobProgressCell(j)}</td><td>${jobApprovalCell(j)}</td><td class="r jb-when">${esc(j.when)}</td></tr>`;
      }).join('');
      const nameOf = (arr, k) => arr.find(x => x[0] === k)[1];
      const emptyMsg = `No ${f.status === 'all' ? '' : nameOf(STATUS, f.status).toLowerCase() + ' '}jobs in ${nameOf(TOOL_CATS, f.tool)} right now. Clear the filters to see all ${JOBS.length}.`;
      const table = list.length
        ? `<div class="jb-scroll"><table class="table jb-table"><thead><tr><th>State</th><th>Job</th><th>Tool</th><th>Progress</th><th>Approval</th><th class="r jb-when">When</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : h.empty(emptyMsg, h.button('Clear filters', { attrs: 'data-act="clear"' }));

      return h.pageHead('Jobs', `${count('run')} running, ${count('need')} waiting on you and ${count('sched')} scheduled. Since Saturday, ${count('done')} finished and 1 failed.`,
        h.button('New job', { icon: 'plus', attrs: 'data-act="new"' })) +
        `<div class="jb-top">` +
          h.panel('Running now', '2 jobs', running, { status: 'run', foot: runFoot }) +
          h.panel('Needs you', `${waitingCount()} waiting`, needs, { status: 'you', foot: 'Tailor runs after you review, at 11:00 AM.' }) +
        `</div>` +
        h.panel('All jobs', `${list.length} of ${JOBS.length}`, `<div class="jb-filters">${chips}${seg}</div>${table}`, { status: 'none', cls: 'jb-all' });
    },
    mount(el) {
      if (H.live) return mountLiveJobs(el);
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-tool],[data-status],[data-act]');
        if (!t) return;
        const f = S.jobFilter;
        if (t.dataset.tool) { f.tool = t.dataset.tool; H.rerender(); }
        else if (t.dataset.status) { f.status = t.dataset.status; H.rerender(); }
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

  /* ================= Studio health: the Mac Studio's live system monitor ================= */
  /* live minis: [key, title, meta, base, swing, max, format, sub, ai] */
  /* live mode: /api/health (H.conn.health) replaces the sample memory, uptime and chip readings; the frame's H.conn sets the status rows */
  const HL = () => H.live && H.conn.health ? H.conn.health : null;
  const GB = (b) => Math.round(b / 1073741824);
  const minis = () => { const hl = HL(); if (!hl) return MINIS; const { memUsed: u, memTotal: t } = hl.studio, tot = GB(t);
    return MINIS.map(m => m[0] !== 'mem' ? m : ['mem', 'Unified memory', tot + ' GB', u / 1073741824, 0, tot, v => Math.round(v) + `<small> of ${tot} GB</small>`,
      `${Math.round(u / t * 100)}% in use, ${GB(t - u)} GB free`, `Unified memory\n${GB(u)} of ${tot} GB in use.`]); };
  const STUDIO = { nominal: ['All systems nominal', 'ok'], syncing: ['Syncing', 'run'], offline: ['Online, no internet', 'need'], unreachable: ['Unreachable', 'warn'] };
  const services = () => !H.live ? SERVICES : SERVICES.map(r => {
    const hl = HL(), un = H.conn.settled === 'unreachable';
    if (r[0] === 'Brain') return ['Brain', un || !hl ? 'Not answering' : 'Up ' + H.conn.upFor((Date.now() - Date.parse(hl.brainStartedAt)) / 1000) + ', v' + esc(hl.version), un ? 'Unreachable' : 'Running', un ? 'warn' : ''];
    if (r[0] === 'Tailscale') return un ? ['Tailscale', 'No route to the Mac Studio', 'No link', 'warn'] : ['Tailscale', 'Phone access comes in Phase 5', 'Not connected yet', ''];
    return r;
  });
  const MINIS = [
    ['gpu', 'GPU', '80-core', 38, 12, 100, v => Math.round(v) + '%', 'M3 Ultra, mostly Helios General', 'GPU load\nAbout 38% while Helios General 235B and Helios Coder 80B serve requests.'],
    ['mem', 'Unified memory', '256 GB', 171, 1.5, 256, v => Math.round(v) + '<small> of 256 GB</small>', '67% in use, 85 GB free', 'Unified memory\n171 of 256 GB in use: Helios General 122 GB, Helios Coder 44 GB, Whisper and Helios Voice 5 GB.'],
    ['cpu', 'CPU', '32 cores', 42, 10, 100, v => Math.round(v) + '%', 'Load across 24 performance cores', 'CPU load\nAbout 42% across 32 cores; the model server and the brain service use the most.'],
    ['net', 'Network', 'Tailscale', 12.4, 6, 40, v => v.toFixed(1) + '<small> MB/s</small>', 'Down, 1.1 MB/s up', 'Network\nAbout 12 MB/s down over Tailscale, mostly the internship board scan and model downloads.']
  ];
  const PROCS = [
    ['Helios General 235B', 'Model server', 18.2, 122], ['Helios Coder 80B', 'Model server', 6.4, 44], ['Kiwix', 'Offline libraries', 0.8, 3.1],
    ['brain service', 'Helios', 3.6, 2.4], ['Builder', 'Agent in Claude Code', 4.7, 1.2], ['Recruiter', 'Agent in Codex', 2.9, 0.9]
  ];
  const SERVICES = [
    ['Brain', 'Up 4 days 6 hours', 'Running', ''], ['Model server', '2 models loaded, 24 tok/s', 'Running', ''], ['Kiwix', '7 libraries, 412 GB', 'Running', ''],
    ['Tailscale', 'Connected, 3 devices', 'Connected', ''], ['Backup', 'Time Machine 9:00 AM, off-site 3:00 AM', 'Backed up', 'done']
  ];
  const WN = 48;   /* samples per waveform */
  /* one step of a reading: noise around its base, pulled back toward it so it never drifts off */
  const stepV = (last, base, sw, max) => Math.min(max, Math.max(0, last + (Math.random() - .5) * sw + (base - last) * .2));
  /* plotted range per waveform, default 0 to max. Memory sits near 171 of 256 GB, so plot it over 164 to 178 GB or the line is flat */
  const PLOT = { mem: [164, 178] };
  const wavePts = (vals, max, k) => { const [lo, hi] = (!HL() && PLOT[k]) || [0, max];
    return vals.map((v, i) => `${(i / (WN - 1) * 200).toFixed(1)},${(38 - Math.min(1, Math.max(0, (v - lo) / (hi - lo))) * 34).toFixed(1)}`).join(' '); };
  function healthRing(temp, up) {
    const r = 46, C = 2 * Math.PI * r, ticks = Array.from({ length: 48 }, (_, i) => { const a = i / 48 * 2 * Math.PI;
      return `<line x1="${60 + Math.sin(a) * 54}" y1="${60 - Math.cos(a) * 54}" x2="${60 + Math.sin(a) * (i % 12 ? 56 : 59)}" y2="${60 - Math.cos(a) * (i % 12 ? 56 : 59)}"/>`; }).join('');
    return `<div class="sh-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><g class="tk">${ticks}</g><circle class="tr" cx="60" cy="60" r="${r}"/>` +
      `<circle class="fl" cx="60" cy="60" r="${r}" stroke-dasharray="${(C * .96).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 60 60)"/></svg>` +
      `<div class="sh-rv"><b class="num">96</b><span>Health</span></div></div>` +
      `<div class="sh-facts"><div><span>Uptime</span><b class="num" data-up>${up}</b></div><div><span>Chip</span><b class="num" data-temp>${temp}</b></div><div><span>Fans</span><b class="num">1,240 rpm</b></div></div>`;
  }

  const system = {
    render() {
      const W = S.waves || (S.waves = {});
      const hl = HL(), MS = minis(), conn = H.live ? STUDIO[H.conn.state] : STUDIO.nominal;
      const temp = hl ? (hl.studio.chipTempC == null ? '—' : Math.round(hl.studio.chipTempC) + ' °C') : H.live ? '—' : '52 °C', up = hl ? H.conn.upFor(hl.studio.uptime) : H.live ? '—' : '4d 6h';
      MS.forEach(([k, , , base, sw]) => { if (!W[k]) { let v = base; W[k] = Array.from({ length: WN }, () => (v = stepV(v, base, sw, Infinity))); } });
      const miniHtml = MS.map(([k, t, meta, , , max, fmt, sub, d]) => h.panel(t, meta,
        `<div class="sh-v"><b class="num" data-v="${k}">${fmt(W[k][WN - 1])}</b><span>${sub}</span></div>` +
        `<svg class="sh-wave" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="200" y1="38" y2="38"/><polyline data-w="${k}" points="${wavePts(W[k], max, k)}"/></svg>`,
        { status: 'run', cls: 'sh-mini', ai: d, kind: 'metric' })).join('');
      const health = h.panel('Mac Studio', conn[0], healthRing(temp, up), { status: conn[1], cls: 'sh-health',
        ai: hl ? `Mac Studio health\n${conn[0]}. Up ${up}, chip ${temp}.` : 'Mac Studio health\nHealth 96 of 100. Up 4 days 6 hours, chip at 52 °C, fans at 1,240 rpm. No warnings.', kind: 'metric' });
      const SV = services();
      const procs = `<div class="sh-scroll"><table class="table sh-table"><thead><tr><th>Process</th><th>Kind</th><th class="r">CPU</th><th class="r">Memory</th></tr></thead><tbody>` +
        PROCS.map(([n, k, c, m]) => `<tr tabindex="0"${h.ai(`${n}\n${k}. ${c}% CPU, ${m} GB of memory.`, 'metric')}><td class="sh-pn">${n}</td><td class="sh-k">${k}</td>` +
          `<td class="r num">${c.toFixed(1)}%</td><td class="r"><span class="sh-mem"><i style="width:${Math.max(2, m / 122 * 100)}%"></i></span><span class="num">${m} GB</span></td></tr>`).join('') + `</tbody></table></div>`;
      const svc = `<div class="rows">` + SV.map(([n, d, st, tone]) =>
        `<div class="row" tabindex="0"${h.ai(`${n}\n${d}. ${st}.`, 'metric')}><span class="row-main"><span class="row-title">${n}</span><span class="row-meta">${d}</span></span><span class="row-trail">${h.pill(st, tone)}</span></div>`).join('') + `</div>`;
      return h.pageHead('Studio health', hl ? `${conn[0]}: ${GB(hl.studio.memUsed)} of ${GB(hl.studio.memTotal)} GB of memory in use, up ${up}.` : 'The Mac Studio is healthy: 171 of 256 GB of memory in use, chip at 52 °C, and last night’s backups finished.',
        h.button('Ask Helios about it', { variant: 'ai', attrs: 'data-sh="ask"' })) +
        `<div class="sh-top">${health}<div class="sh-minis">${miniHtml}</div></div>` +
        `<div class="sh-bot">${h.panel('Top processes', '6 of 214', procs, { status: 'run' })}${h.panel('Services', `${SV.filter(r => r[3] !== 'warn').length} healthy`, svc, { status: SV.some(r => r[3] === 'warn') ? 'warn' : 'ok' })}</div>`;
    },
    mount(el) {
      const W = S.waves;
      /* stream a new sample into every waveform; the interval stops when the page unmounts */
      const iv = setInterval(() => {
        minis().forEach(([k, , , base, sw, max, fmt]) => {
          const a = W[k], v = stepV(a[a.length - 1], base, sw, max);
          a.push(v); a.shift();
          const pl = el.querySelector(`[data-w="${k}"]`), out = el.querySelector(`[data-v="${k}"]`);
          if (pl) pl.setAttribute('points', wavePts(a, max, k));
          if (out) out.innerHTML = fmt(v);
        });
        const t = el.querySelector('[data-temp]'), hl = HL();
        if (hl) { const u = el.querySelector('[data-up]'); if (u) u.textContent = H.conn.upFor(hl.studio.uptime); }
        else if (t) t.textContent = (51 + Math.round(Math.random() * 2)) + ' °C';
      }, reduced ? 3000 : 1000);
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-sh="ask"]')) H.panel.ask('How is the Mac Studio doing?', { title: 'Studio health', context: 'Health 96, 171 of 256 GB memory, chip 52 °C' });
      });
      const had = !!HL(), offs = [H.on('conn', () => H.rerender()), H.on('health', () => { if (!had) H.rerender(); })];   /* status rows follow the frame's connection state */
      return () => { clearInterval(iv); offs.forEach(f => f()); };
    }
  };

  /* ================= Local models ================= */
  const MODELS = [
    { id: 'general', name: 'Helios General 235B', role: 'Chat, abliterated', gb: 122, q: '4-bit, 128K context', speed: '24 tok/s', tone: 'a' },
    { id: 'coder', name: 'Helios Coder 80B', role: 'Code', gb: 44, q: '4-bit, 256K context', speed: '61 tok/s', tone: 'b' },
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
    return S.models || (S.models = { loaded: { general: true, coder: true, whisper: true, voice: true, llama: false, gemma: false }, chat: 'general', code: 'coder', hf: false, got: {} });
  }

  const models = {
    render() {
      const M = modelState(), loaded = MODELS.filter(m => M.loaded[m.id]), used = loaded.reduce((a, m) => a + m.gb, 0), free = TOTAL - used;
      const pct = (n) => (n / TOTAL * 100).toFixed(3) + '%';
      const segs = loaded.map(m => `<i class="mm-seg t-${m.tone}" style="width:${pct(m.gb)}"${h.ai(`${m.name}\n${gb(m.gb)} GB of memory, ${m.role.toLowerCase()}.`, 'metric')} tabindex="0"><span class="sr-only">${m.name}, ${gb(m.gb)} GB</span></i>`).join('');
      const ticks = Array.from({ length: 17 }, (_, i) => { const v = i * 16; return `<span class="mm-tick${v % 64 === 0 ? ' major' : ''}" style="left:${pct(v)}">${v % 64 === 0 ? `<b class="num">${v}</b>` : ''}</span>`; }).join('');
      const bar = `<div class="mm-bar" role="meter" aria-label="Memory in use" aria-valuemin="0" aria-valuemax="${TOTAL}" aria-valuenow="${Math.round(used)}">` +
        `<div class="mm-red" style="left:90%"></div><div class="mm-track">${segs}</div><div class="mm-needle" style="left:${pct(used)}"><b class="num">${gb(Math.round(used * 10) / 10)} GB</b></div>` +
        `<div class="mm-scale" aria-hidden="true">${ticks}</div></div>`;
      const legend = `<div class="mm-legend">` + loaded.map(m => `<span><i class="t-${m.tone}"></i>${m.name}<b class="num">${gb(m.gb)} GB</b></span>`).join('') +
        `<span class="free"><i></i>Free<b class="num">${gb(Math.round(free * 10) / 10)} GB</b></span></div>`;
      const mem = h.panel('Memory', `${gb(Math.round(used * 10) / 10)} of ${TOTAL} GB in use`, bar + legend, { status: 'run', cls: 'mm-mem',
        ai: `Mac Studio memory\n${Math.round(used)} of 256 GB in use by ${loaded.map(m => m.name).join(', ')}. ${Math.round(free)} GB free.`, kind: 'metric' });

      const rows = MODELS.map(m => {
        const on = M.loaded[m.id], fits = m.gb <= free, def = M.chat === m.id ? 'Default for chat' : M.code === m.id ? 'Default for code' : '';
        const btn = on ? h.button('Unload', { size: 'sm', attrs: `data-mm="unload" data-id="${m.id}" aria-label="Unload ${m.name}"` })
          : h.button('Load', { size: 'sm', attrs: `data-mm="load" data-id="${m.id}" aria-label="Load ${m.name}"${fits ? '' : ' disabled'}` });
        return `<tr tabindex="0"${h.ai(`${m.name}\n${m.role}. ${gb(m.gb)} GB, ${m.q}, ${m.speed}. ${on ? 'Loaded in memory' : 'On disk, not loaded'}.${def ? ' ' + def + ' offline.' : ''}`, 'metric', on ? 'Unload it|Run a quick benchmark' : 'Load it|Run a quick benchmark')}>` +
          `<td><div class="mm-name">${m.name}</div><div class="mm-sub">${m.role}${def ? `, <b>${def.toLowerCase()}</b>` : ''}</div></td>` +
          `<td class="r">${gb(m.gb)} GB</td><td class="mm-q">${m.q}</td><td class="r mm-speed">${m.speed}</td>` +
          `<td>${on ? h.pill('Loaded', 'done') : h.pill(fits ? 'On disk' : 'Too big to load', fits ? 'sched' : 'warn')}</td><td class="r">${btn}</td></tr>`;
      }).join('');
      const table = `<div class="mm-scroll"><table class="table mm-table"><thead><tr><th>Model</th><th class="r">Memory</th><th class="mm-q">Format</th><th class="r mm-speed">Speed</th><th>State</th><th class="r"><span class="sr-only">Action</span></th></tr></thead><tbody>${rows}</tbody></table></div>`;

      const opt = (ids, cur) => ids.map(id => { const m = MODELS.find(x => x.id === id); return `<option value="${id}"${id === cur ? ' selected' : ''}>${m.name}</option>`; }).join('');
      const defs =
        `<div class="mm-def"><label for="mm-chat">Chat</label><select id="mm-chat" class="input" data-mm="chat">${opt(['general', 'llama'], M.chat)}</select></div>` +
        `<div class="mm-def"><label for="mm-code">Code</label><select id="mm-code" class="input" data-mm="code">${opt(['coder', 'general'], M.code)}</select></div>` +
        `<div class="mm-def"><label for="mm-stt">Speech to text</label><select id="mm-stt" class="input" disabled title="Whisper large v3 is the only speech-to-text model installed">${opt(['whisper'], 'whisper')}</select></div>` +
        `<div class="mm-def"><label for="mm-voice">Voice</label><select id="mm-voice" class="input" disabled title="Helios Voice is the only voice model installed">${opt(['voice'], 'voice')}</select></div>`;
      const defaults = h.panel('Default when offline', 'When you’re online, Auto can also use Claude or Codex', `<div class="mm-defs">${defs}</div>`, { status: 'none' });

      const hf = M.hf ? h.panel('Hugging Face', `${HF.length} results for your Mac Studio`, `<div class="rows">` + HF.map(x => {
        const fit = x.size <= free, got = M.got[x.name];
        return `<div class="row" tabindex="0"${h.ai(`${x.name}\nFrom ${x.by} on Hugging Face. ${x.note}. ${gb(x.size)} GB at 4-bit, ${x.dl} downloads. ${fit ? 'Fits in free memory.' : `Needs ${gb(x.size)} GB; ${Math.round(free)} GB is free.`}`, 'product')}>` +
          `<span class="row-main"><span class="row-title">${x.name}</span><span class="row-meta">${x.by}, ${x.note.toLowerCase()}, ${x.dl} downloads</span></span>` +
          `<span class="row-trail"><span class="mm-fit${fit ? '' : ' no'}">${gb(x.size)} GB, ${fit ? 'fits' : 'too big'}</span>` +
          (got ? h.pill('Downloading', 'run') : h.button('Download', { size: 'sm', attrs: `data-mm="get" data-name="${esc(x.name)}"${fit ? '' : ' disabled'}` })) + `</span></div>`;
      }).join('') + `</div>`, { status: 'none' }) : '';

      const chatName = MODELS.find(m => m.id === M.chat).name;
      return h.pageHead('Local models', `${chatName} answers when you’re offline. ${loaded.length} models are loaded on the Mac Studio, with ${Math.round(free)} GB of memory free.`,
        h.button(M.hf ? 'Hide Hugging Face' : 'Browse Hugging Face', { icon: 'search', attrs: 'data-mm="hf"' + pressed(M.hf) })) +
        `<div class="stack">${mem}${hf}${h.panel('On this Mac', `${MODELS.length} models, ${loaded.length} loaded`, table, { status: 'ok' })}${defaults}</div>`;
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
    return `<div class="kn-count">${plural(r.length, 'result')} in ${scope === 'all' ? new Set(r.map(x => x.lib)).size + ' ' + (new Set(r.map(x => x.lib)).size === 1 ? 'library' : 'libraries') : libName(scope)}</div><div class="rows kn-results">` + r.map(c =>
      `<a class="row kn-hit" href="#" data-kn="open" data-t="${esc(c.t)}"${h.ai(`${esc(c.t)}\nFrom ${libName(c.lib)} offline. ${esc(c.s)}`, 'note', 'Save it to the vault|Find related sources')}>` +
      `<span class="row-main"><span class="kn-src">${libName(c.lib)}<span class="faint">, ${esc(c.m)}</span></span><span class="kn-t">${mark(c.t, q)}</span><span class="kn-s">${mark(c.s, q)}</span></span></a>`).join('') + `</div>`;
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
        const upd = l.update && !K.updated;
        return `<tr tabindex="0"${h.ai(`${l.name}\n${l.note}. ${gb(l.size)} GB, ${l.items}. Updated ${l.upd}.${upd ? ' An update is available (' + l.update + ').' : ''}`, 'note', upd ? 'Update it' : 'Search only this')}>` +
          `<td><div class="kn-name">${l.name}</div><div class="kn-note">${l.note}</div></td><td class="r">${gb(l.size)} GB</td><td class="kn-items">${l.items}</td>` +
          `<td>${upd ? h.pill('Update ready', 'need') : `<span class="kn-upd">${l.id === 'stackoverflow' && K.updated ? 'Today' : l.upd}</span>`}</td>` +
          `<td class="r">${upd ? h.button('Update', { size: 'sm', attrs: 'data-kn="update"' }) : ''}</td></tr>`;
      }).join('');
      const libs = h.panel('Libraries', `${LIBS.length} libraries, ${Math.round(total)} GB`, `<table class="table kn-table"><thead><tr><th>Library</th><th class="r">Size</th><th class="kn-items">Contents</th><th>Updated</th><th><span class="sr-only">Action</span></th></tr></thead><tbody>${rows}</tbody></table>`,
        { status: 'ok', foot: 'Kiwix keeps these current. Reader rebuilds the paper index every night at 2:00 AM.' });
      const share = [['Projects and media', 1024], ['Local models', 228], ['Offline libraries', 412], ['System', 230], ['Helios vault', 18]];
      const storage = h.panel('Storage', '1.9 of 4 TB',
        h.gauge(.475, '1.9', 'of 4 TB', 'Mac Studio', 'role="meter" aria-label="Storage used" aria-valuemin="0" aria-valuemax="4" aria-valuenow="1.9"') +
        `<div class="kn-share">` + share.map(([n, v]) => `<div class="kn-sh${n === 'Offline libraries' ? ' on' : ''}"><span>${n}</span><b class="num">${v >= 1000 ? (v / 1000).toFixed(1) + ' TB' : v + ' GB'}</b></div>`).join('') + `</div>`,
        { status: 'ok', ai: 'Mac Studio storage\n1.9 of 4 TB used: projects and media 1.0 TB, local models 228 GB, offline libraries 412 GB, system 230 GB, vault 18 GB.', kind: 'metric' });
      return h.pageHead('Offline knowledge', `Seven libraries live on the Mac Studio, ${Math.round(total)} GB in all. Helios searches them first for facts, and they keep working without internet.`,
        h.button('Find more libraries', { variant: 'ai', attrs: 'data-kn="more"' })) +
        h.panel('', '', search, { status: 'none', cls: 'kn-searchbox' }) +
        `<div class="kn-grid">${libs}${storage}</div>`;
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
    steps.map(([s, st]) => `<li class="${st || ''}"><span class="cx-n num"></span><span>${s}</span>${st === 'done' ? `<span class="cx-st">Done</span>` : st === 'now' ? `<span class="cx-st arc">Now</span>` : ''}</li>`).join('') + `</ol></div>`;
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

  const chatRecords = H.data.collection('chats', H.fixtures.chats);
  H.chatText = id => { const c=H.data.list('chats').find(x=>x.id===id); if(!c)return ''; return c.messages ? c.messages.map(m=>m.text).join(' ') : CHATS[id] ? CHATS[id].body().replace(/<[^>]*>/g,' ') : ''; };
  /* the composer's menus are the Helios panel's own (shell/30-panel.js sets H.modelMenu, H.MODELS and H.EFFORTS) */

  const liveChats = new Map();
  function reconcileChat(live, messages) {
    if (!live?.nodes.length || live.busy || !messages) return false;
    let consumed = 0, at = live.baseline.length;
    while (consumed + 1 < live.nodes.length) {
      const [user, reply] = live.nodes.slice(consumed, consumed + 2);
      if (!user.matches('.me') || reply.matches('.me') || reply.querySelector('button')) break;
      const prompt = user.querySelector('p')?.textContent.trimEnd(), answer = reply.querySelector('p')?.textContent.trimEnd();
      const start = messages.findIndex((message, i) => i >= at && message.role === 'user' && message.text === prompt &&
        messages[i + 1]?.role === 'assistant' && messages[i + 1].text === answer);
      if (start < 0) break;
      at = start + 2; consumed += 2;
    }
    if (!consumed) return false;
    live.nodes.splice(0, consumed);
    live.baseline = live.nodes.length ? messages.slice(0, at) : messages;
    return true;
  }
  H.on('navigate', ({section,page}) => { for (const [id,state] of liveChats) if (!state.busy && (section !== 'chats' || page !== id)) liveChats.delete(id); });
  function chatView(id) {
    const currentChat = () => { const record=H.data.list('chats').find(c=>c.id===id); return record && {...CHATS[id],...record}; };
    return {
      live: true,
      render() {
        const c=currentChat(); if(!c)return h.empty('This chat is no longer available.');
        const live = liveChats.get(id);
        reconcileChat(live, c.messages);
        if (live?.nodes.length) c.messages = live.baseline;
        return `<div class="cx-wrap">` +
          h.pageHead(esc(c.title), esc(c.sub), (H.live ? h.button('Rename', { variant: 'ghost', size: 'sm', attrs: 'data-cx="rename"' }) + h.button('Delete', { variant: 'ghost', size: 'sm', attrs: 'data-cx="delete"' }) : '') + h.button('Save to vault', { icon: 'archive', attrs: 'data-cx="save"' })) +
          `<div class="cx-log" role="log" aria-label="${esc(c.title)}">${Array.isArray(c.messages) ? c.messages.map(m => `<div class="entry ${m.role === 'user' ? 'me' : 'ai'}">${m.target ? `<div class="who">${esc(H.chat.header(m))}</div>` : ''}<p style="white-space:pre-wrap">${esc(m.text)}</p>${m.sources ? `<div class="chat-sources">${H.chat.sources(m.sources)}</div>` : ''}</div>`).join('') : c.body()}<div class="cx-new"></div></div>` +
          `<div class="cx-dock"><div class="composer cx-composer chat-compose"><div id="cx-ctx"></div><div class="comp-input">` +
            `<button class="round-btn" type="button" aria-label="Attach context" aria-haspopup="menu" data-tip="Attach a file or this page" data-cx="attach">${ic('plus')}</button>` +
            `<label class="sr-only" for="cx-in">Reply in ${esc(c.title)}</label><textarea id="cx-in" rows="1" placeholder="Ask Helios…" aria-describedby="cx-compose-hint"></textarea>` +
            `<button class="round-btn send" type="button" aria-label="Send" data-cx="send">${ic('arrow-up')}</button>` +
            `<button class="round-btn mic" type="button" aria-pressed="false" aria-label="Talk to Helios" data-cx="mic">${ic('mic')}</button></div>` +
            `<div class="comp-foot"><button class="comp-chip" type="button" data-cx="local" aria-pressed="${!!S.cxLocal}">Force local</button><span class="spacer"></span>` +
            H.modelChip('data-cx="model"', S.cxModel || H.prefs.model(), S.cxEffort || H.prefs.effort()) + `</div></div>` +
            `<p class="cx-hint" id="cx-compose-hint">/ for commands, @ for context</p></div>` +
          `</div>`;
      },
      mount(el) {
        const c=currentChat(); if(!c)return;
        const ta = el.querySelector('#cx-in'), log = el.querySelector('.cx-new'), timers = [];
        const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
        ta.addEventListener('input', grow);
        const live = H.live ? (liveChats.get(id) || { chatId: id, baseline: c.messages || [], nodes: [] }) : null;
        if (live) { liveChats.set(id, live); if (!live.nodes.length && !live.busy) live.baseline = c.messages || []; live.nodes.forEach(n=>log.appendChild(n)); ta.value=live.draft || ''; ta.addEventListener('input',()=>{live.draft=ta.value;}); }
        grow();
        H.chat.controls(el.querySelector('.cx-composer'), live || {});
        function renderNote() {
          const host=el.querySelector('#cx-ctx'); host.replaceChildren();
          if (!live || !live.contextNote) return;
          const chip=document.createElement('span'); chip.className='comp-chip ctx'; chip.textContent=live.contextNote.title;
          const remove=document.createElement('button'); remove.type='button'; remove.className='x'; remove.textContent='×'; remove.setAttribute('aria-label','Remove note context'); remove.onclick=()=>{live.contextNote=null; renderNote();}; chip.appendChild(remove); host.appendChild(chip);
        }
        renderNote();
        const unbindNotes=live ? H.chat.bindNotes(ta,'cx-note-picker',note=>{live.contextNote=note; renderNote();}) : null;
        const chip=()=>el.querySelector('[data-cx="model"]'), paint=()=>H.paintModelChip(chip(), S.cxModel || H.prefs.model(), S.cxEffort || H.prefs.effort());
        const setEffort=label=>{ S.cxEffort=label; paint(); };
        const openPicker=b=>H.modelMenu(b, S.cxModel || H.prefs.model(), label=>{ S.cxModel=label; paint(); }, S.cxEffort || H.prefs.effort(), setEffort);
        const unbindSlash=H.chat.bindCommands(ta,'cx-slash-picker',{ model:()=>openPicker(chip()), effort:()=>H.effortMenu(chip(), S.cxEffort || H.prefs.effort(), setEffort), local:()=>el.querySelector('[data-cx="local"]').click(), send:()=>send() });
        /* the canvas is the one conversation surface here: tuck the Helios panel away on the way in,
           bring it back when Daniel leaves the chats (re-renders and chat-to-chat moves keep it as he left it) */
        if (!S.inChat) { S.inChat = true; if (H.panel.isOpen()) { S.chatHidPanel = true; H.panel.close({ instant: true }); } }
        const scroll = () => {
          if (H.current.section !== 'chats' || H.current.page !== id) return;
          if (reconcileChat(live, currentChat()?.messages)) { H.rerender(); return; }
          H.chat.controls(document.querySelector('.cx-composer'), live || {});
          const s = document.getElementById('main-scroll'); if (s) s.scrollTop = s.scrollHeight;
        };
        requestAnimationFrame(scroll);
        if (live && H.voice) H.voice.bind(el.querySelector('[data-cx="mic"]'), () => {
          let reply;
          const append = (role, text) => {
            const node = document.createElement('div'); node.className = 'entry ' + role;
            const p = document.createElement('p'); p.style.whiteSpace = 'pre-wrap'; p.textContent = text;
            node.appendChild(p); live.nodes.push(node);
            if (H.current.section === 'chats' && H.current.page === id) document.querySelector('.cx-new')?.appendChild(node);
            return p;
          };
          return {
            request: { chatId: id, choice: S.cxModel || H.prefs.model(), effort: S.cxEffort || H.prefs.effort(), forceLocal: S.cxLocal || undefined, context: live.contextNote ? [live.contextNote.ref] : [] },
            receive(event, data) {
              if (event === 'heard' && data.text) append('me', data.text);
              if (event === 'text') {
                if (!reply) reply = append('ai', '');
                reply.textContent += data.t;
              }
              scroll();
            }
          };
        });
        if (live && H.voice) H.voice.paint();
        function send() {
          const text = ta.value.trim();
          if (!text) { ta.focus(); return; }
          if (live && live.busy) return;
          ta.value = '';
          grow();
          if (live) {
            liveChats.set(id,live); live.draft='';
            const user = document.createElement('div'); user.className = 'entry me'; const p=document.createElement('p'); p.textContent=text; p.style.whiteSpace='pre-wrap'; user.appendChild(p); live.nodes.push(user); log.appendChild(user);
            const host = document.createElement('div'); live.nodes.push(host); log.appendChild(host);
            H.chat.reply(live, { chatId:id, text, choice:S.cxModel || H.prefs.model(), effort:S.cxEffort || H.prefs.effort(), forceLocal:!!S.cxLocal, context:live.contextNote ? [live.contextNote.ref] : [] }, host, scroll);
            return;
          }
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
        ta.addEventListener('keydown', (e) => { if (!e.defaultPrevented && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-cx]');
          if (!b) return;
          const act = b.dataset.cx;
          if (act === 'send') { if (live && live.busy) live.controller?.abort(); else send(); }
          else if (act === 'local') { S.cxLocal = !S.cxLocal; b.setAttribute('aria-pressed', String(S.cxLocal)); }
          else if (act === 'rename') H.openDialog({ title: 'Rename chat', fields: H.dialogField('Name', 'title', '', '', (currentChat() || {}).title || ''), submit: 'Rename', onSubmit(form) { const title = form.querySelector('[name="title"]').value.trim(); if (!title) return 'Give the chat a name.'; H.call('PATCH', '/api/chats/' + id, { title }).catch(e => H.toast(e.message)); return true; } });
          else if (act === 'delete') { b.disabled = true; H.trashChat(id).finally(() => { b.disabled = false; }); }
          else if (act === 'model') openPicker(b);
          else if (act === 'attach') H.popMenu && H.popMenu(b, [{ label: 'This chat: ' + c.title, sub: 'The whole transcript', icon: 'note' }, { label: 'A file', sub: 'From the Mac Studio', icon: 'attach' }], () => ta.focus());
          else if (act === 'mic' && !H.live) {
            const on = b.getAttribute('aria-pressed') !== 'true';
            b.setAttribute('aria-pressed', String(on)); H.orb.listen(on);
            if (!on && !ta.value.trim()) ta.value = id === 'chat-tri' ? 'Can I swim the day after a long run?' : id === 'chat-print' ? 'Use the Bear Lake print in the hero instead' : 'Which of these pays the most?';
            if (!on) ta.focus();
          }
          else if (act === 'jobs') H.navigate('command', 'jobs');
          else if (act === 'review') H.openMiniChat({ anchor: b.closest('[data-ai]'), question: 'Walk me through the 3 applications' });
          else if (act === 'letters') H.openMiniChat({ anchor: b.closest('[data-ai]'), question: 'Show me the Fathom cover letter' });
          else if (act === 'chris') H.panel.ask('Draft the reply to Chris Novak', { title: 'Chris Novak', context: 'Recruiter at Kestrel Partners. Asked for times to chat next week about the quant research internship.' });
          else if (act === 'swims') { S.swimsAdded = true; H.rerender(); H.toast('Added 14 swim sessions to your calendar', { action: { label: 'Undo', run: () => { S.swimsAdded = false; H.current.page === 'chat-tri' && H.rerender(); } } }); }
          else if (act === 'swimtimes') H.openMiniChat({ anchor: b.closest('[data-ai]'), question: 'Move the swims to evenings' });
          else if (act === 'save') H.toast(`Saved ${esc(c.title)} to Helios vault / Chats`);
        });
        return () => {
          if (unbindNotes) unbindNotes(); unbindSlash();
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
  async function commandApi(path, method, signal) {
    const response = await fetch(path, { method: method || 'GET', credentials: 'same-origin', cache: 'no-store', headers: H.auth.headers(), signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed');
    return data;
  }
  const decimalGB = value => Number.isFinite(value) ? Number(value.toFixed(2)) + ' GB' : 'Unknown';
  function liveModelsRender() {
    const rows = S.liveModels;
    const memory = HL() ? `${GB(HL().studio.memUsed)} of ${GB(HL().studio.memTotal)} GiB in use on this Mac` : 'Memory unavailable';
    const table = !rows ? h.skeletonRows(4) : !rows.length ? h.empty('No models registered.') :
      `<div class="mm-scroll"><table class="table mm-table"><thead><tr><th>Model</th><th>Weights</th><th>Memory estimate</th><th>State</th><th>Action</th></tr></thead><tbody>` + rows.map(m =>
        `<tr><td><div class="mm-name">${esc(m.name)}</div><div class="mm-sub">${esc(m.role)}</div></td><td>${decimalGB(m.sizeGB)}</td><td>${decimalGB(m.memGB)}</td><td>${h.pill(m.loaded ? 'Loaded' : 'Not loaded', m.loaded ? 'done' : 'sched')}</td><td>${h.button(m.loaded ? 'Unload' : 'Load', {size:'sm',attrs:`data-model-action="${m.loaded ? 'unload' : 'load'}" data-id="${esc(m.id)}" aria-label="${m.loaded ? 'Unload' : 'Load'} ${esc(m.name)}"${S.modelBusy ? ' disabled' : ''}`})}</td></tr>`).join('') + '</tbody></table></div>';
    return h.pageHead('Local models', memory) + `<div class="stack"><p role="alert">${esc(S.modelError || '')}</p>${h.panel('On this Mac', 'Memory values are estimates, not measured process RSS', table, {status:'none'})}</div>`;
  }
  function liveModelsMount(el) {
    let alive = true, refreshing = false; const abort = new AbortController();
    async function refresh() {
      if (refreshing || S.modelBusy) return;
      refreshing = true;
      try { const rows = await commandApi('/api/models', 'GET', abort.signal); if (alive && !S.modelBusy) { S.liveModels = rows; el.innerHTML = liveModelsRender(); } }
      catch (e) { if (alive) { S.modelError = e.message; el.innerHTML = liveModelsRender(); } }
      finally { refreshing = false; }
    }
    el.addEventListener('click', async e => {
      const button = e.target.closest('[data-model-action]'); if (!button || S.modelBusy) return;
      S.modelBusy = true; S.modelError = ''; el.innerHTML = liveModelsRender();
      try { S.liveModels = await commandApi('/api/models/' + encodeURIComponent(button.dataset.id) + '/' + button.dataset.modelAction, 'POST', abort.signal); }
      catch (e) { if (alive) S.modelError = e.message; }
      finally { S.modelBusy = false; if (alive) await refresh(); }
    });
    refresh(); const timer = setInterval(refresh, 5000);
    return () => { alive = false; abort.abort(); clearInterval(timer); };
  }
  function liveKnowledgeRender() {
    return h.pageHead('Offline knowledge', 'Search installed libraries on the Mac, and add more below.') +
      `<div class="stack"><div data-live-libraries>${h.panel('Libraries', '', h.skeletonRows(5), { status: 'none' })}</div><form class="kn-search" role="search" data-live-knowledge><label class="sr-only" for="kn-q">Search the offline libraries</label>${ic('search','s20')}<input id="kn-q" class="kn-input" placeholder="Search offline libraries" value="${esc(S.liveKnowledgeQuery || '')}"><button type="submit" class="btn">Search</button></form><p role="status" data-knowledge-status></p><div data-live-results></div><div data-live-suggested></div></div>`;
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
      el.querySelector('[data-live-libraries]').innerHTML = h.panel('Libraries', `${shown.length} registered`, '<div class="rows">' + shown.map(l =>
        `<div class="row" data-library="${esc(l.id)}"><span class="row-main"><span class="row-title">${esc(l.name)}</span><span class="row-meta">${esc(l.status)}, ${decimalGB(l.sizeGB)}, ${esc(l.updated || 'Unknown date')}</span></span><span class="row-trail">${h.button(busy.has(l.id) ? 'Updating…' : 'Update',{size:'sm',attrs:`data-update-library="${esc(l.id)}" aria-label="Update ${esc(l.name)}"${busy.has(l.id) ? ' disabled' : ''}`})}</span></div>`).join('') + '</div>',{status:'none'});
      const groups = [...new Set(offered.map(l => l.group))];
      el.querySelector('[data-live-suggested]').innerHTML = offered.length ? h.panel('Worth adding', `${offered.length} libraries, ${Math.round(offered.reduce((a, l) => a + l.downloadGB, 0))} GB in all`,
        groups.map(g => `<h3 class="kn-group">${esc(g)}</h3><div class="rows">` + offered.filter(l => l.group === g).map(l =>
          `<div class="row" data-suggested="${esc(l.id)}"><span class="row-main"><span class="row-title">${esc(l.name)}</span><span class="row-meta">${esc(l.why)}</span></span><span class="row-trail"><span class="num faint">${shortGB(l.downloadGB)}</span>${h.button(busy.has(l.id) ? 'Downloading…' : 'Download',{size:'sm',attrs:`data-add-library="${esc(l.id)}" aria-label="Download ${esc(l.name)}"${busy.has(l.id) ? ' disabled' : ''}`})}</span></div>`).join('') + '</div>').join(''),
        { status: 'none', foot: 'Sizes are from the Kiwix catalog. Once downloaded, Helios searches a library like any other, offline.' }) : '';
    }
    async function install(id) {
      busy.add(id); registry(); status('Downloading ' + name(id) + '…');
      try { await commandApi('/api/knowledge/' + encodeURIComponent(id) + '/update', 'POST', abort.signal); if (alive) { await refresh(); status(name(id) + ' is ready to search.'); } }
      catch (e) { status(e.message); }
      finally { busy.delete(id); registry(); }
    }
    function results() {
      if (!alive) return;
      const groups = [...new Set(found.results.map(r => r.lib))];
      el.querySelector('[data-live-results]').innerHTML = groups.map(id => `<section data-library-results="${esc(id)}">${h.panel(esc(name(id)), '', '<div class="rows">' + found.results.filter(r => r.lib === id).map(r => `<div class="row kn-hit"><span class="row-main"><span class="kn-t">${H.chat.sources([r])}</span><span class="kn-s">${esc(r.s)}</span></span></div>`).join('') + '</div>', {status:'none'})}</section>`).join('') || h.empty(S.liveKnowledgeQuery ? 'No matching results in available libraries.' : 'Type a question or a few words.');
    }
    async function search() {
      const current = ++revision, q = el.querySelector('#kn-q').value.trim(); S.liveKnowledgeQuery = q;
      status('Searching…');
      el.querySelector('[data-live-results]').innerHTML = h.skeletonRows(3);
      try {
        const data = await commandApi('/api/knowledge?q=' + encodeURIComponent(q), 'GET', abort.signal);
        if (!alive || current !== revision) return; found = data; results();
        status(data.offline.length ? 'Unavailable libraries: ' + data.offline.map(name).join(', ') : 'Search complete.');
      } catch (e) { if (alive && current === revision) status(e.message); }
    }
    async function refresh() {
      try { libraries = await commandApi('/api/knowledge', 'GET', abort.signal); registry(); }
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
      try { await commandApi('/api/knowledge/' + encodeURIComponent(id) + '/update', 'POST', abort.signal); if (alive) { await refresh(); await search(); } }
      catch (e) { status(e.message); }
      finally { busy.delete(id); registry(); }
    });
    refresh().then(() => { if (alive) { results(); if (S.liveKnowledgeQuery) search(); } });
    return () => { alive = false; ++revision; abort.abort(); };
  }
  function liveSystemRender() {
    const health = HL(), conn = STUDIO[H.conn.state] || STUDIO.unreachable;
    const reading = (key,title,used,total) => h.panel(title,'Reported by the brain', `<div class="sh-v" data-health="${key}"><b class="num">${GB(used)}<small> of ${GB(total)} GiB</small></b><span>${GB(total-used)} GiB free</span></div>`,{status:'none'});
    return h.pageHead('Studio health',health ? 'Current system readings from the Mac.' : 'Waiting for system readings…') +
      `<div class="stack">${h.panel('Mac Studio',conn[0],`<div class="sh-facts"><div><span>Uptime</span><b class="num" data-up>${health ? H.conn.upFor(health.studio.uptime) : '—'}</b></div><div><span>Chip</span><b class="num" data-temp>${health && health.studio.chipTempC != null ? esc(health.studio.chipTempC) + ' °C' : '—'}</b></div></div>`,{cls:'sh-health',status:conn[1]})}` +
      (health ? reading('memory','Unified memory',health.studio.memUsed,health.studio.memTotal) + reading('disk','Disk',health.studio.diskUsed,health.studio.diskTotal) : '') +
      h.panel('Connection','',`<div class="row">${H.conn.settled === 'unreachable' ? 'No link to the brain; readings are last known.' : health && !health.internet ? 'Offline, local models' : 'Brain connected'}</div>`,{status:'none'}) + '</div>';
  }
  function liveSystemMount(el) {
    const render = () => { el.innerHTML = liveSystemRender(); };
    const offs = [H.on('health',render),H.on('conn',render)];return () => offs.forEach(off => off());
  }
  for (const [view,render,mount] of [[models,liveModelsRender,liveModelsMount],[knowledge,liveKnowledgeRender,liveKnowledgeMount],[system,liveSystemRender,liveSystemMount]]) {
    const mockRender=view.render, mockMount=view.mount;view.live=true;
    view.render=function(){return H.live ? render() : mockRender.call(this);};
    view.mount=function(el){return H.live ? mount(el) : mockMount.call(this,el);};
  }

  H.addViews('command', {
    overview, jobs, system, models, knowledge
  });
  H.on('data',({type})=>{if(type==='chats'&&!(H.live&&H.workspace))H.addViews('chats',Object.fromEntries(H.data.list('chats').map(c=>[c.id,chatView(c.id)])));});
  H.addViews('chats', {
    'chat-print': chatView('chat-print'),
    'chat-intern': chatView('chat-intern'),
    'chat-tri': chatView('chat-tri')
  });
})();
