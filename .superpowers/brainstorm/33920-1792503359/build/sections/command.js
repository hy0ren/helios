/* Command center: overview (voice console), jobs, tool hub, local models, offline knowledge, recent chats.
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
    document.head.appendChild(l);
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
  const JOBS = [
    { id: 'landing', t: 'Landing page build', agent: 'Builder', proj: 'Print shop', tool: 'Claude Code', cat: 'cc', st: 'run', pct: 58, steps: 7, step: 4,
      prog: 'Step 4 of 7', appr: 'Approved', when: 'Started 9:14 AM', ctx: 'Builder is laying out the product grid in Claude Code. Preview link after step 5, the checkout embed.' },
    { id: 'intern', t: 'Internship search', agent: 'Recruiter', proj: 'Career', tool: 'Codex', cat: 'codex', st: 'run', pct: 30, boards: 12,
      prog: '12 of 40 boards', appr: 'Not needed', when: 'Started 9:30 AM', ctx: 'Recruiter is scanning 40 job boards for summer 2027 quant and fintech internships in Austin, NYC or remote.' },
    { id: 'apps', t: 'Send 3 internship applications', agent: 'Recruiter', proj: 'Career', tool: 'Codex', cat: 'codex', st: 'need',
      prog: '3 of 3 drafted', appr: 'review', when: 'Ready 9:40 AM', acts: 'Review applications|Send all 3|Edit cover letters', ctx: 'Fathom Systems, Brightline Energy and Northbeam Analytics. Tailor matched your resume to each posting. Nothing is sent until you approve.' },
    { id: 'mcp', t: 'Install Google Calendar MCP in Cursor', agent: 'Sync', proj: 'Helios', tool: 'Helios Coder 80B', cat: 'local', st: 'need',
      prog: 'Ready to install', appr: 'approve', when: 'Asked 9:22 AM', acts: 'Approve install|See what it can access', ctx: 'Sync wants to add the Google Calendar MCP server to Cursor so it matches Claude Code and Codex. It can read and create events.' },
    { id: 'tailor', t: 'Tailor resume for 3 postings', agent: 'Tailor', proj: 'Career', tool: 'Codex', cat: 'codex', st: 'sched',
      prog: 'After your review', appr: 'Not needed', when: 'Today 11:00 AM', ctx: 'Runs after you review the applications.' },
    { id: 'seo', t: 'Etsy listing SEO refresh', agent: 'Lister', proj: 'Print shop', tool: 'OpenCode', cat: 'opencode', st: 'sched',
      prog: '12 listings', appr: 'Not needed', when: 'Fri 7:00 AM', ctx: 'Rewrites titles and tags on the 12 listings with the fewest views, then retries Saturday’s photo upload.' },
    { id: 'mockups', t: 'Pace Club mockups, last 3 of 9', agent: 'Sketch', proj: 'Clothing line', tool: 'Claude Code', cat: 'cc', st: 'sched',
      prog: '3 designs', appr: 'Not needed', when: 'Thu 9:00 PM', ctx: 'The last 3 of 9 mockups for the Pace Club line-up.' },
    { id: 'digest', t: 'arXiv and PubMed digest', agent: 'Reader', proj: 'Research', tool: 'Helios General 235B', cat: 'local', st: 'sched',
      prog: 'Daily', appr: 'Not needed', when: 'Tomorrow 6:00 AM', ctx: 'Daily digest for the paper with Dr. Reyes.' },
    { id: 'methods', t: 'Draft the Results section', agent: 'Scribe', proj: 'Research', tool: 'Claude Code', cat: 'cc', st: 'sched',
      prog: '1,980 of 3,000 words', appr: 'Not needed', when: 'Today 9:00 PM', ctx: 'The paper draft for Dr. Reyes is due Nov 15. The methods section is with her now.' },
    { id: 'brief-next', t: 'Morning briefing', agent: 'Herald', proj: 'Helios', tool: 'Helios General 235B', cat: 'local', st: 'sched',
      prog: 'Daily', appr: 'Not needed', when: 'Tomorrow 5:30 AM', ctx: 'Herald writes the briefing every day at 5:30 AM.' },
    { id: 'triage-next', t: 'Inbox triage', agent: 'Triage', proj: 'Helios', tool: 'Helios General 235B', cat: 'local', st: 'sched',
      prog: 'Every 15 min', appr: 'Not needed', when: 'Next 10:00 AM', ctx: 'Sorts new mail every 15 minutes.' },
    { id: 'triage', t: 'Inbox triage', agent: 'Triage', proj: 'Helios', tool: 'Helios General 235B', cat: 'local', st: 'done',
      prog: 'Sorted 12 emails', appr: 'Not needed', when: '9:45 AM', ctx: 'Sorted 12 emails; 2 need replies.' },
    { id: 'skillsync', t: 'Skill and MCP sync check', agent: 'Sync', proj: 'Helios', tool: 'Helios Coder 80B', cat: 'local', st: 'done',
      prog: 'Found 3 differences', appr: 'Not needed', when: '8:00 AM', ctx: 'Compared the hub with 5 coding tools.' },
    { id: 'brief', t: 'Morning briefing', agent: 'Herald', proj: 'Helios', tool: 'Helios General 235B', cat: 'local', st: 'done',
      prog: 'Done in 3 min', appr: 'Not needed', when: '5:33 AM', ctx: '2 emails need replies, 3 events, 1 birthday this week.' },
    { id: 'vault', t: 'Link new vault notes', agent: 'Librarian', proj: 'Helios', tool: 'Helios General 235B', cat: 'local', st: 'done',
      prog: '214 notes linked', appr: 'Not needed', when: '3:10 AM', ctx: 'Linked 214 notes in the Obsidian vault overnight.' },
    { id: 'competitors', t: 'Running apparel competitor scan', agent: 'Scout', proj: 'Clothing line', tool: 'Claude Code', cat: 'cc', st: 'done',
      prog: '18 brands', appr: 'Not needed', when: 'Mon 4:12 PM', ctx: 'Compared 18 running apparel brands on price, fabric and drop cadence.' },
    { id: 'quotes', t: 'Singlet quotes, first 2 of 5', agent: 'Ledger', proj: 'Clothing line', tool: 'OpenCode', cat: 'opencode', st: 'done',
      prog: '$15.90 and $21.80 a unit', appr: 'Not needed', when: 'Mon 2:05 PM', ctx: 'Northbound Apparel and Fernway Mills quoted the Tempo singlet at 150 pieces. Atlas Knit came in at $14.20 this morning.' },
    { id: 'photos', t: 'Export listing photos to Etsy', agent: 'Lister', proj: 'Print shop', tool: 'OpenCode', cat: 'opencode', st: 'fail',
      prog: 'Stopped at 9 of 23', appr: 'retry', why: 'Etsy rate limit at photo 9', acts: 'Retry|Show the log', when: 'Sat 7:20 PM', ctx: 'Etsy rate-limited the upload. Lister retries it Friday at 7:00 AM.' }
  ];
  const TOOL_CATS = [['all', 'All tools'], ['cc', 'Claude Code'], ['codex', 'Codex'], ['opencode', 'OpenCode'], ['local', 'Local models']];
  const STATUS = [['all', 'All'], ['run', 'Running'], ['need', 'Needs you'], ['sched', 'Scheduled'], ['done', 'Done'], ['fail', 'Failed']];
  const PILL = { run: ['Running', 'run'], need: ['Needs you', 'need'], sched: ['Scheduled', 'sched'], done: ['Done', 'done'], fail: ['Failed', 'warn'] };
  const LANDING_STEPS = ['Scaffold', 'Hero', 'Copy', 'Grid', 'Checkout', 'Mobile', 'Deploy'];
  const job = (id) => JOBS.find(j => j.id === id);
  /* every job is a job item; approvals and the failed run list their own actions first */
  const jobAi = (j, extra) => h.ai(`${j.t}\n${j.agent} in ${j.tool}, for ${j.proj}. ${j.ctx}${extra ? ' ' + extra : ''}`, 'job', effSt(j) === 'need' || j.st === 'fail' ? j.acts : '');

  /* live state shared by Overview and Jobs */
  if (S.boards == null) S.boards = 12;
  if (S.swimsAdded == null) S.swimsAdded = true;   /* approved in the Oct 17 chat; the queue only holds today's two */
  const internPct = () => Math.round(S.boards / 40 * 100);
  /* Recruiter scans one more board every few seconds; Overview and Jobs both show it live */
  function tickBoards(el) {
    if (S.boards >= 40) return;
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

  function approveMcp(after) {
    S.mcpApproved = true;
    after && after();
    H.toast('Approved the Google Calendar MCP install', { action: { label: 'Undo', run: () => { S.mcpApproved = false; after && after(); } } });
  }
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
    const apps = `<div class="item" tabindex="0"${h.ai('Send 3 internship applications\nPrepared by Recruiter in Codex for Fathom Systems, Brightline Energy and Northbeam Analytics. Tailor matched your resume to each posting. Nothing is sent until you review.', 'job', 'Review applications|Send all 3|Edit cover letters')}>` +
      `<div class="t">Send 3 internship applications</div><div class="act"><span class="s">From Recruiter</span>${h.button('Review', { variant: 'primary', attrs: 'data-act="review"' })}</div></div>`;
    const mcp = S.mcpApproved
      ? `<div class="item" tabindex="0"${h.ai('Google Calendar MCP in Cursor\nApproved. Sync is installing it now.', 'job')}><div class="t">Google Calendar MCP</div><div class="s">Approved. Sync is installing it in Cursor.</div></div>`
      : `<div class="item" tabindex="0"${h.ai('Install Google Calendar MCP in Cursor\nSync wants to add the Google Calendar MCP server to Cursor so it matches Claude Code and Codex. It can read and create events.', 'job', 'Approve install|See what it can access')}>` +
        `<div class="t">Install Google Calendar MCP in Cursor</div><div class="act"><span class="s">From Sync</span>${h.button('Approve', { variant: 'primary', attrs: 'data-act="approve"' })}</div></div>`;
    return h.panel('Needs you', `${waitingCount()} waiting`, apps + mcp, { status: 'you' });
  }
  function ovRunning() {
    const a = job('landing'), b = job('intern');
    const items =
      `<div class="item" tabindex="0"${jobAi(a, 'Step 4 of 7, 58%.')}><div class="t">${a.t}</div><div class="s">Builder in Claude Code</div>` +
      h.progress(58, { steps: 7, meta: 'Step 4 of 7', label: 'Landing page build progress' }) + `</div>` +
      `<div class="item" tabindex="0" data-live-prog="intern"${jobAi(b)}><div class="t">${b.t}</div><div class="s">Recruiter in Codex</div>` +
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
    const mk = (name, val, d, seed, ctx) =>
      `<div class="mk" tabindex="0"${h.ai(`${name}, ${val}\n${ctx}`, 'metric')}><div class="n">${esc(name)}<b>${val}</b></div>${h.delta(d)}${h.spark(seed, d > 0)}</div>`;
    const markets = mk('S&P 500', '6,812.40', 0.42, 'sp500', 'Up 0.42% at the Oct 19 close.') +
      mk('Nasdaq', '22,915.06', 0.71, 'nasdaq', 'Up 0.71% at the Oct 19 close.') +
      mk('Gold, per oz', '$4,212.30', -0.35, 'gold', 'Down 0.35% at the Oct 19 close.') +
      mk('Brokerage', '$18,430.12', 1.10, 'brokerage', 'Fidelity brokerage, up 1.10% at the Oct 19 close.');
    const people =
      `<div class="item" tabindex="0" data-person="marcus"${h.ai('Marcus Lee\nCollege and Gym crew. Birthday Fri Oct 23. Last seen 5 weeks ago (Sep 15, coffee at Blue Bottle). New fintech job in Austin, training for his first half marathon.', 'person', 'Plan his birthday')}>` +
      `<div class="t">Marcus Lee</div><div class="s">Birthday Friday. You haven’t seen him in 5 weeks.</div><div class="s ov-seen">Last seen Sep 15, coffee at Blue Bottle</div></div>` +
      `<div class="ov-pbtn">${h.button('Draft a message', { attrs: 'data-act="draft-marcus"' })}</div>`;
    return h.panel('Today', '3 events', today, { foot: `<a href="#/briefing/today">Open today’s briefing</a>` }) +
      h.panel('Markets', 'Oct 19 close', markets, { cls: 'ov-fill' }) +
      h.panel('People', '1 birthday<span class="ov-hide-800"> this week</span>', people);
  }

  const overview = {
    render() {
      const clock = `<div class="ov-clock"><b class="num">9:52 AM</b><span>Tuesday, October 20, 2026</span></div>`;
      return h.pageHead('Good morning, Daniel.', `<span class="ov-status">${ovStatus()}</span>`, clock) +
        `<div class="ov-deck">` +
          `<div class="ov-col ov-left">${ovLeft()}</div>` +
          `<section class="ov-console" aria-label="Talk to Helios">` +
            `<div class="ov-stage" data-state="idle"><canvas class="ov-orb" aria-hidden="true"></canvas><canvas class="ov-ring" aria-hidden="true"></canvas>` +
              `<div class="ov-state"><span class="dot"></span><span class="ov-state-t">Standing by</span></div></div>` +
            `<div class="ov-meter"><canvas class="ov-bars" aria-hidden="true"></canvas>` +
              `<div class="ov-anno"><span>Mic input<b class="num ov-level">−48 dB</b></span><span>Wake word<b class="num">On</b></span></div></div>` +
            `<div class="ov-caption" aria-live="polite"><div class="ov-who">Helios</div><p class="ov-cap dim">I’ll nudge you at 9:57 to head over to Lab 214.</p></div>` +
            `<div class="ov-talk"><button type="button" class="ov-mic" aria-pressed="false" aria-label="Start talking to Helios">${ic('mic')}</button>` +
              `<div class="ov-hint">Click or hold <kbd>Space</kbd>, or say <b>“Helios”</b></div></div>` +
          `</section>` +
          `<div class="ov-col ov-right">${ovRight()}</div>` +
        `</div>`;
    },
    mount(el) {
      const $ = (s) => el.querySelector(s);
      const stage = $('.ov-stage'), ring = $('.ov-ring'), mic = $('.ov-mic'), who = $('.ov-who'), cap = $('.ov-cap'),
        hint = $('.ov-hint'), stateT = $('.ov-state-t'), level = $('.ov-level');
      const big = H.makeOrb($('.ov-orb'), $('.ov-bars'), { count: 2600 });
      const rtx = ring.getContext('2d');
      let voice = 'idle', listening = false, typer = 0, raf = 0, iv = 0, iv2 = 0, alive = true, dirty = true, frame = 0, n = S.scriptN || 0;
      const timers = [];
      const later = (fn, ms) => timers.push(setTimeout(fn, reduced ? 0 : ms));

      /* calibrated ring: 3 degree ticks, 30 degree majors, index at 12, a level sector at 6 o'clock */
      function drawRing() {
        const dpr = Math.min(devicePixelRatio || 1, 2), w = ring.clientWidth, hh = ring.clientHeight;
        if (!w || !hh) return;
        if (ring.width !== w * dpr || ring.height !== hh * dpr) { ring.width = w * dpr; ring.height = hh * dpr; }
        const R = Math.min(w, hh) * .34, cx = w / 2, cy = hh / 2 - 8, Rr = R * 1.4, amp = big ? big.amp : 0;
        const st = voice !== 'idle' ? voice : (H.orb.state === 'listening' ? 'listen' : H.orb.state === 'talking' ? 'speak' : 'idle');
        stage.style.setProperty('--rr', Rr + 'px');
        rtx.setTransform(dpr, 0, 0, dpr, 0, 0); rtx.clearRect(0, 0, w, hh);
        const hot = st === 'listen' ? '63,169,255' : '255,138,31';
        rtx.lineWidth = 1; rtx.strokeStyle = st === 'idle' ? '#1B2530' : `rgba(${hot},.45)`;
        rtx.beginPath(); rtx.arc(cx, cy, Rr - 7, 0, 6.2832); rtx.stroke();
        for (let i = 0; i < 120; i++) {
          const a = i / 120 * 6.2832 - Math.PI / 2, major = i % 10 === 0;
          let d = Math.abs(((a - Math.PI / 2 + 9.4248) % 6.2832) - Math.PI) / (Math.PI / 3.2);
          d = 1 - d; const inSector = d > 0, lit = inSector && (1 - d) < amp * 1.3;
          const len = major ? 11 : inSector ? 7 : 4;
          rtx.strokeStyle = lit ? `rgba(${hot},${.5 + .5 * d})` : major ? '#4C5B6A' : inSector ? '#2A3744' : '#232D38';
          rtx.lineWidth = major || lit ? 1.4 : 1;
          rtx.beginPath(); rtx.moveTo(cx + Math.cos(a) * (Rr - 2), cy + Math.sin(a) * (Rr - 2)); rtx.lineTo(cx + Math.cos(a) * (Rr + len), cy + Math.sin(a) * (Rr + len)); rtx.stroke();
        }
        rtx.fillStyle = st === 'idle' ? '#93A1AE' : `rgb(${hot})`;
        rtx.beginPath(); rtx.moveTo(cx, cy - Rr + 5); rtx.lineTo(cx - 5, cy - Rr - 4); rtx.lineTo(cx + 5, cy - Rr - 4); rtx.fill();
        if (++frame % 6 === 0 || reduced) level.textContent = '−' + Math.round(48 - Math.min(1, amp) * 40) + ' dB';
      }
      if (!reduced) (function f() { if (!alive) return; drawRing(); raf = requestAnimationFrame(f); })();
      else {
        requestAnimationFrame(drawRing);
        iv = setInterval(() => { if (dirty || voice !== 'idle' || H.orb.state !== 'idle') { drawRing(); dirty = false; } }, 125);
      }

      function setState(s, label) { voice = s; stage.dataset.state = s; stateT.textContent = label; dirty = true; }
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
        hint.innerHTML = 'Click again or let go of <kbd>Space</kbd> to stop';
        cap.classList.remove('dim'); cap.textContent = '…';
        later(() => { if (listening) typeOut(script().heard, 70); }, 500);
      }
      function stop() {
        if (!listening) return;
        listening = false; H.orb.listen(false); clearTimeout(typer);
        const sc = script(); n++; S.scriptN = n;
        mic.setAttribute('aria-pressed', 'false'); mic.setAttribute('aria-label', 'Start talking to Helios');
        hint.innerHTML = 'Click or hold <kbd>Space</kbd>, or say <b>“Helios”</b>';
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
      mic.addEventListener('click', () => (listening ? stop() : start()));
      iv2 = setInterval(() => tickBoards(el), 4000);

      const typing = (t) => t && t.closest && t.closest('input, textarea, select, button, a, [contenteditable]');
      const blocked = () => document.querySelector('#layer .menu, dialog[open]');
      const kd = (e) => { if (e.code !== 'Space' || e.repeat || typing(e.target) || blocked()) return; e.preventDefault(); start(); };
      const ku = (e) => { if (e.code === 'Space' && listening && !typing(e.target)) { e.preventDefault(); stop(); } };
      document.addEventListener('keydown', kd);
      document.addEventListener('keyup', ku);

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
        alive = false; cancelAnimationFrame(raf); clearInterval(iv); clearInterval(iv2); clearTimeout(typer); timers.forEach(clearTimeout);
        document.removeEventListener('keydown', kd); document.removeEventListener('keyup', ku);
        if (listening) H.orb.listen(false);
      };
    }
  };

  /* ================= Jobs ================= */
  function jobProgressCell(j) {
    if (j.st === 'run') {
      const pct = j.id === 'intern' ? internPct() : j.pct;
      return `<div class="jb-mini" data-live="${j.id === 'intern' ? 'intern' : ''}"><span class="jb-mbar"><i style="width:${pct}%"></i></span><b class="num jb-mpct">${pct}%</b></div>` +
        `<div class="jb-sub" data-live-meta="${j.id === 'intern' ? 'intern' : ''}">${j.id === 'intern' ? S.boards + ' of 40 boards' : j.prog}</div>`;
    }
    return `<span class="jb-plain">${esc(j.prog)}</span>`;
  }
  function jobApprovalCell(j) {
    if (j.appr === 'review') return h.button('Review', { size: 'sm', attrs: 'data-act="review"' });
    if (j.appr === 'approve') return S.mcpApproved ? `<span class="jb-plain">Approved</span>` : h.button('Approve', { size: 'sm', attrs: 'data-act="approve"' });
    if (j.appr === 'retry') return h.button('Retry', { size: 'sm', attrs: `data-act="retry" aria-label="Retry ${esc(j.t)}"` });
    if (j.appr === 'Not needed') return `<span class="sr-only">No approval needed</span>`;
    return `<span class="jb-plain">${j.appr}</span>`;
  }
  function effSt(j) { return j.id === 'mcp' && S.mcpApproved ? 'run' : j.st; }

  const jobs = {
    render() {
      const f = S.jobFilter || (S.jobFilter = { tool: 'all', status: 'all' });
      const count = (k) => JOBS.filter(j => effSt(j) === k).length;
      const a = job('landing'), b = job('intern');
      const stepsHtml = `<span class="jb-steps" aria-hidden="true">` + LANDING_STEPS.map((s, i) =>
        `<span class="${i < 3 ? 'done' : i === 3 ? 'now' : ''}">${s}</span>`).join('') + `</span>`;
      const running =
        `<div class="item jb-run" tabindex="0"${jobAi(a, 'Step 4 of 7, 58%.')}><div class="jb-run-h"><div><div class="t">${a.t}</div><div class="s">Builder in Claude Code, for Print shop</div></div><span class="s nw">Started 9:14 AM</span></div>` +
          h.progress(58, { steps: 7, meta: stepsHtml, label: 'Landing page build, step 4 of 7' }) +
          `<p class="jb-now">Now: laying out the product grid. A preview link comes after step 5, the checkout embed.</p></div>` +
        `<div class="item jb-run" tabindex="0" data-live-prog="intern"${jobAi(b)}><div class="jb-run-h"><div><div class="t">${b.t}</div><div class="s">Recruiter in Codex, for Career</div></div><span class="s nw">Started 9:30 AM</span></div>` +
          h.progress(internPct(), { meta: `<span data-live-meta="intern" data-long="1">${S.boards} of 40 job boards scanned</span>, 37 postings matched so far`, label: 'Internship search progress' }) + `</div>`;
      const runFoot = `Scout, Ledger and Librarian are on background tasks, not jobs. <a href="#/agents/activity">See live activity</a>`;
      const needs =
        `<div class="item" tabindex="0"${jobAi(job('apps'))}><div class="t">Send 3 internship applications</div><div class="s">Fathom Systems, Brightline Energy and Northbeam Analytics</div>` +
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
        return `<tr tabindex="0"${jobAi(j)} data-job="${j.id}"><td class="jb-state">${h.pill(pl, tone)}</td>` +
          `<td><div class="jb-title" title="${esc(j.t)}">${esc(j.t)}</div><div class="jb-sub">${j.agent}<span class="jb-in"> in ${esc(j.tool)}</span>, ${j.proj}${j.why ? '. ' + esc(j.why) : ''}</div></td>` +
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
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-tool],[data-status],[data-act]');
        if (!t) return;
        const f = S.jobFilter;
        if (t.dataset.tool) { f.tool = t.dataset.tool; H.rerender(); }
        else if (t.dataset.status) { f.status = t.dataset.status; H.rerender(); }
        else if (t.dataset.act === 'clear') { f.tool = 'all'; f.status = 'all'; H.rerender(); }
        else if (t.dataset.act === 'approve') approveMcp(() => H.current.page === 'jobs' && H.rerender());
        else if (t.dataset.act === 'retry') H.toast('Retrying the Etsy photo export from photo 9 of 23');
        else if (t.dataset.act === 'review' || t.dataset.act === 'review-open') {
          const it = t.closest('[data-ai]');
          H.openMiniChat({ anchor: it, question: 'Walk me through the 3 applications' });
        } else if (t.dataset.act === 'new') H.panel.ask('', { title: 'New job', context: 'Describe the job; Helios picks the tool and the agent.' });
      });
      const iv = setInterval(() => tickBoards(el), 4000);
      return () => clearInterval(iv);
    }
  };

  /* ================= Tool hub ================= */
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
    { g: 'Instruction files', id: 'print-md', name: 'Print shop repo', sub: 'print-shop/AGENTS.md', kind: 'Instruction file', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 20',
      what: 'Rules for the print shop landing page: static site on Vercel, checkout goes to Etsy, previews only until you say ship.',
      paths: ['print-shop/CLAUDE.md', 'print-shop/AGENTS.md', 'print-shop/.cursor/rules/shop.mdc', 'print-shop/GEMINI.md', 'print-shop/AGENTS.md'] },
    { g: 'Skills', id: 'frontend-design', name: 'frontend-design', sub: 'v2.3', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 12',
      what: 'Design guidance for building interfaces with a clear point of view instead of template defaults.' },
    { g: 'Skills', id: 'pdf', name: 'pdf', sub: 'v1.4', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'diff'], upd: 'Oct 9',
      what: 'Reads, fills and exports PDFs, including form fields and tables.',
      diff: ['OpenCode copy, v1.2', [['-', 'version: 1.2.0'], ['+', 'version: 1.4.0'], [' ', 'Extract tables page by page.'], ['+', 'Fill form fields one by one and flatten on export.']]] },
    { g: 'Skills', id: 'docx', name: 'docx', sub: 'v1.1', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Sep 28', what: 'Creates and edits Word documents with tracked changes.' },
    { g: 'Skills', id: 'obsidian-notes', name: 'obsidian-notes', sub: 'v0.9', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 17', what: 'Writes notes into the Helios vault with the right links, tags and folders.' },
    { g: 'Skills', id: 'resume-tailor', name: 'resume-tailor', sub: 'v1.0', kind: 'Skill', st: ['ok', 'ok', 'ok', 'miss', 'ok'], upd: 'Oct 14', what: 'Tailors your fall 2026 resume to a posting without inventing experience. Tailor uses it.' },
    { g: 'Skills', id: 'etsy-seo', name: 'etsy-listing-seo', sub: 'v0.4', kind: 'Skill', st: ['ok', 'miss', 'ok', 'ok', 'ok'], upd: 'Oct 16', what: 'Writes Etsy titles, tags and descriptions for the trail-map prints. Lister uses it.' },
    { g: 'Skills', id: 'race-plan', name: 'race-plan', sub: 'v0.6', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 1', what: 'Builds training blocks around the Dec 6 marathon and the spring sprint triathlon.' },
    { g: 'MCP servers', id: 'obsidian', name: 'Obsidian vault', sub: 'Local', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'diff', 'ok'], upd: 'Oct 11',
      what: 'Lets each tool search and write notes in the Helios vault on the Mac Studio.',
      diff: ['Antigravity copy', [[' ', '"obsidian": {'], ['-', '  "vault": "~/Documents/Obsidian/Old vault",'], ['+', '  "vault": "~/Helios/Vault",'], [' ', '  "readOnly": false']]] },
    { g: 'MCP servers', id: 'gcal', name: 'Google Calendar', sub: 'Remote', kind: 'MCP server', st: ['ok', 'ok', 'wait', 'ok', 'ok'], upd: 'Oct 20',
      what: 'Reads and creates calendar events. Sync asked at 9:22 AM to install it in Cursor and is waiting on you.' },
    { g: 'MCP servers', id: 'gmail', name: 'Gmail', sub: 'Remote', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 3', what: 'Reads mail and writes drafts. It never sends without you.' },
    { g: 'MCP servers', id: 'github', name: 'GitHub', sub: 'Remote', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Sep 30', what: 'Issues, pull requests and repo search for helios and print-shop.' },
    { g: 'MCP servers', id: 'files', name: 'Mac Studio files', sub: 'Local', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Sep 30', what: 'Read and write access to ~/Projects and ~/Helios on the Mac Studio.' },
    { g: 'MCP servers', id: 'kiwix', name: 'Offline library', sub: 'Local', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'miss', 'ok'], upd: 'Oct 6', what: 'Searches Wikipedia, Stack Overflow, DevDocs and the other Kiwix libraries without the internet.' }
  ];
  const FOUND = [
    { g: 'Skills', id: 'tdd-guard', name: 'tdd-guard', sub: 'v0.3', kind: 'Skill', st: ['ok', 'miss', 'miss', 'miss', 'miss'], upd: 'Today', what: 'Found in Claude Code. Makes the agent write a failing test before the fix.' },
    { g: 'Skills', id: 'notion-export', name: 'notion-export', sub: 'v1.0', kind: 'Skill', st: ['miss', 'miss', 'ok', 'miss', 'miss'], upd: 'Today', what: 'Found in Cursor. Exports Notion pages to Markdown for the vault.' }
  ];
  const WORDS = { ok: 'Installed', diff: 'Differs from hub', miss: 'Missing', wait: 'Waiting on you' };
  function hubItems() {
    const list = HUB.concat(S.imported ? FOUND : []);
    const ov = S.hubOverride || (S.hubOverride = {});
    return list.map(it => ({ ...it, st: it.st.map((s, i) => ov[it.id + ':' + i] || (s === 'wait' && S.mcpApproved ? 'ok' : s)) }));
  }
  const pathsOf = (it) => it.paths || (it.kind === 'Skill' ? skillPaths(it.name) : MCP_PATHS);
  const cell = (s) => s === 'ok' ? `<span class="th-c ok">${ic('check', 's16')}<span class="sr-only">Installed</span></span>`
    : `<span class="th-c ${s}"><i></i><span class="sr-only">${WORDS[s]}</span></span>`;

  function hubDrawer(it) {
    const odd = it.st.map((s, i) => [s, i]).filter(([s]) => s !== 'ok');
    const where = `<div class="th-where">` + TOOLS.map((t, i) =>
      `<div class="th-w"><div class="th-wt">${t}<span class="th-ws ${it.st[i]}">${it.st[i] === 'ok' ? 'Installed' : WORDS[it.st[i]]}</span></div><code>${esc(pathsOf(it)[i])}</code></div>`).join('') + `</div>`;
    let block = '', acts = '';
    const d = odd.find(([s]) => s === 'diff');
    if (d && it.diff) {
      block = `<h4 class="th-h4">Difference in ${TOOLS[d[1]]}</h4><div class="th-diffmeta">Hub, updated ${it.upd}, against the ${esc(it.diff[0])}</div>` +
        `<pre class="cx-code th-diff" tabindex="0"${h.ai(`${it.name} difference in ${TOOLS[d[1]]}\n${it.diff[1].map(l => l.join(' ')).join('\n')}`, 'note')}>` +
        it.diff[1].map(([m, l]) => `<span class="ln ${m === '+' ? 'add' : m === '-' ? 'del' : ''}"><span class="gut">${m === ' ' ? '' : m === '-' ? '−' : '+'}</span><span class="tx">${esc(l)}</span></span>`).join('') + `</pre>`;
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

  const tools = {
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
      return h.pageHead('Tool hub', `Your skills, MCP servers and instruction files, synced to 5 coding tools. ${andList([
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
          const undo = { label: 'Undo', run: () => { S.hubOverride = JSON.parse(snap); H.current.page === 'tools' && H.rerender(); } };
          if (act === 'sync') {
            let n = 0; const touched = new Set();
            hubItems().forEach(x => setCells(x, (s, j) => { if (s === 'diff' || s === 'miss') { n++; touched.add(TOOLS[j]); return 'ok'; } }));
            H.rerender();
            H.toast(n ? `Synced ${n} copies to ${[...touched].join(', ').replace(/, ([^,]*)$/, ' and $1')}` : 'Everything already matches the hub', n ? { action: undo } : undefined);
          } else if (act === 'import') {
            if (S.imported) { H.toast('No new items found in your tools'); return; }
            H.toast('Found 2 skills that aren’t in the hub: tdd-guard in Claude Code and notion-export in Cursor', {
              action: { label: 'Add both', run: () => { S.imported = true; S.hubSel = 'tdd-guard'; H.current.page === 'tools' && H.rerender(); H.toast('Added 2 skills to the hub'); } } });
          } else if (act === 'push') { S.hubOverride[it.id + ':' + i] = 'ok'; H.rerender(); H.toast(`Pushed ${it.name} to ${TOOLS[i]}`, { action: undo }); }
          else if (act === 'keep') { setCells(it, (s, j) => j === i ? null : null); S.hubOverride[it.id + ':' + i] = 'ok'; H.rerender(); H.toast(`Kept the ${TOOLS[i]} version and copied it to the hub`, { action: undo }); }
          else if (act === 'install') { const names = []; setCells(it, (s, j) => { if (s === 'miss') { names.push(TOOLS[j]); return 'ok'; } }); H.rerender(); H.toast(`Installed ${it.name} in ${names.join(' and ')}`, { action: undo }); }
          else if (act === 'approve') approveMcp(() => H.current.page === 'tools' && H.rerender());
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
  const CORPUS = [
    { lib: 'wikipedia', t: 'Tapering (sport)', s: 'Cutting training volume in the one to three weeks before a race so the body can recover while keeping its fitness.', m: 'Article, 2,140 words' },
    { lib: 'papers', t: 'Effects of tapering on performance: a meta-analysis', s: 'A two-week taper that cuts volume by 41 to 60% while keeping intensity gave the largest gains in endurance performance.', m: 'PubMed abstract, 2007' },
    { lib: 'wikipedia', t: 'Marathon', s: 'Most training plans peak with a long run of 18 to 22 miles, followed by a taper of two to three weeks.', m: 'Article, 9,800 words' },
    { lib: 'wikimed', t: 'Carbohydrate loading', s: 'Raising carbohydrate intake during the taper week fills muscle glycogen stores before an endurance race.', m: 'Medical article' },
    { lib: 'papers', t: 'Creatine supplementation and endurance performance', s: 'At 3 to 5 g a day, creatine had no effect on running economy and a small benefit for repeated sprints.', m: 'PubMed abstract, 2021' },
    { lib: 'wikimed', t: 'Iliotibial band syndrome', s: 'A common cause of outer knee pain in runners. It usually eases with lower mileage and hip strengthening.', m: 'Medical article' },
    { lib: 'wikimed', t: 'Vitamin D', s: 'Adults commonly take 1,000 to 2,000 IU a day; levels drop in autumn and winter at northern latitudes.', m: 'Medical article' },
    { lib: 'stackoverflow', t: 'How do I debounce a function in TypeScript?', s: 'Wrap the call in a closure that clears and resets a timer, and type the returned function with Parameters<T>.', m: '412 votes, accepted answer' },
    { lib: 'devdocs', t: 'CSS grid-template-columns', s: 'repeat(auto-fill, minmax(240px, 1fr)) lays out as many columns as fit.', m: 'MDN, CSS' },
    { lib: 'devdocs', t: 'Array.prototype.flatMap()', s: 'Maps each element, then flattens the result one level deep.', m: 'MDN, JavaScript' },
    { lib: 'osm', t: 'River loop trail', s: 'A 6.1 mile paved loop along the river with mile markers and two water fountains.', m: 'Trail, 6.1 mi' },
    { lib: 'gutenberg', t: 'Meditations by Marcus Aurelius', s: 'Personal notes on discipline and calm, written by a Roman emperor while on campaign.', m: 'Book, 1634 translation' },
    { lib: 'papers', t: 'Sleep extension and athletic performance', s: 'Adding about two hours of sleep a night for several weeks improved sprint times and reaction time in college athletes.', m: 'PubMed abstract, 2011' }
  ];
  const libName = (id) => LIBS.find(l => l.id === id).name;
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
      `<a class="row kn-hit" href="#" data-kn="open" data-t="${esc(c.t)}"${h.ai(`${c.t}\nFrom ${libName(c.lib)} offline. ${c.s}`, 'note', 'Save it to the vault|Find related sources')}>` +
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
  const card = (j, inner, acts) => `<div class="task-card cx-card" tabindex="0"${jobAi(j)}><div class="tc-top"><span class="tc-title">${j.t}</span>${h.pill(PILL[effSt(j)][0], PILL[effSt(j)][1])}</div>` +
    `<div class="tc-meta">${j.agent} in ${j.tool}, for ${j.proj}</div>${inner || ''}${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;

  const CHATS = {
    'chat-print': {
      title: 'Print shop landing page', sub: 'Today from 9:10 AM. Builder is running it in Claude Code.',
      body: () => `<div class="day">Today</div>` +
        me('9:10 AM', 'Build a landing page for the print shop. Minimal, same feel as the prints. Shopify, or a static page that links to Etsy?') +
        ai('9:11 AM', P('A static page on Vercel that sends checkout to Etsy is the fastest path. You keep your Etsy reviews and skip the Shopify fee until volume justifies it. Here’s the plan I’d give Builder:') +
          plan('Landing page plan, 7 steps', [['Scaffold the site in the print-shop repo', 'done'], ['Hero with one full-bleed print', 'done'], ['Copy from your best-selling listings', 'done'], ['Product grid with sizes and prices', 'now'], ['Checkout embed that hands off to Etsy'], ['Mobile pass'], ['Deploy a preview on Vercel']],
            'Landing page plan, 7 steps\nScaffold, hero, copy (done); product grid (now); checkout embed, mobile pass, preview deploy.') +
          `<div class="cx-note">${h.pill('Approved by you at 9:14 AM', 'done')}</div>`, 'Landing page plan from Helios\nStatic site on Vercel, checkout through Etsy, 7 steps.') +
        me('9:14 AM', 'Go. Use the River loop print as the hero.') +
        ai('9:14 AM', P('Started. Builder is running it in Claude Code and will check in after each step.') +
          card(job('landing'), h.progress(58, { steps: 7, meta: 'Step 4 of 7, product grid', label: 'Landing page build progress', size: 'sm' }), h.button('Open job', { size: 'sm', attrs: 'data-cx="jobs"' }))) +
        ai('9:31 AM', P('Step 3 is done. Builder wrote the copy from your best-selling listings and pulled sizes and prices from Etsy. This month’s orders, by size:') +
          table([['Size'], ['Paper'], ['Price', 1], ['Orders', 1], ['Revenue', 1]], [
            { c: ['8 × 10 in', 'Matte, 230 gsm', h.money(20, { cents: false }), '12', h.money(240, { cents: false })], ai: 'Print size 8 × 10 in\n$20, 12 orders this month, $240.', kind: 'product' },
            { c: ['12 × 16 in', 'Matte, 230 gsm', h.money(30, { cents: false }), '7', h.money(210, { cents: false })], ai: 'Print size 12 × 16 in\n$30, 7 orders this month, $210.', kind: 'product' },
            { c: ['18 × 24 in', 'Archival, 310 gsm', h.money(45, { cents: false }), '3', h.money(135, { cents: false })], ai: 'Print size 18 × 24 in\n$45, 3 orders this month, $135.', kind: 'product' },
            { c: ['24 × 36 in', 'Archival, 310 gsm', h.money(55, { cents: false }), '1', h.money(55, { cents: false })], ai: 'Print size 24 × 36 in\n$55, 1 order this month, $55.', kind: 'product' }
          ], { foot: `<span>23 orders this month</span><b class="num">$640</b>` })) +
        me('9:40 AM', 'Make the grid 3 columns on desktop and 2 on mobile.') +
        ai('9:41 AM', P('Done in ProductGrid.tsx. Builder is on step 4 now.') +
          code('src/components/ProductGrid.tsx', [[' ', 'export function ProductGrid({ prints }: Props) {'], [' ', '  return ('], ['-', '    <div className="grid grid-cols-2 gap-6">'], ['+', '    <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 lg:gap-6">'], [' ', '      {prints.map((p) => ('], [' ', '        <PrintCard key={p.slug} print={p} />'], [' ', '      ))}']],
            'ProductGrid.tsx change\nGrid goes from 2 columns to 2 on mobile and 3 on desktop, with a tighter gap on mobile.')) +
        ai('9:46 AM', P('You’ll get a preview link after step 5, the checkout embed. I’ll ping you here and on your phone.'))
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
          `<div class="task-card cx-card need" tabindex="0"${jobAi(job('apps'))}><div class="tc-top"><span class="tc-title">Send 3 internship applications</span>${h.pill('Needs you', 'need')}</div>` +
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

  function chatView(id) {
    const c = CHATS[id];
    return {
      render() {
        return `<div class="cx-wrap">` +
          h.pageHead(esc(c.title), c.sub, h.button('Save to vault', { icon: 'archive', attrs: 'data-cx="save"' })) +
          `<div class="cx-log" role="log" aria-label="${esc(c.title)}">${c.body()}<div class="cx-new"></div></div>` +
          `<div class="cx-dock"><div class="composer cx-composer"><label class="sr-only" for="cx-in">Reply in ${esc(c.title)}</label><textarea id="cx-in" rows="2" placeholder="Reply in ${esc(c.title)}"></textarea>` +
            `<div class="comp-foot"><button class="comp-chip" type="button" aria-label="Model: Auto" data-tip="Model">Auto${ic('chevron-down')}</button><span class="spacer"></span>` +
            `<button class="round-btn" type="button" aria-label="Attach context" data-tip="Attach">${ic('attach')}</button>` +
            `<button class="round-btn mic" type="button" aria-pressed="false" aria-label="Talk to Helios" data-cx="mic">${ic('mic')}</button>` +
            `<button class="round-btn send" type="button" aria-label="Send" data-cx="send">${ic('arrow-up')}</button></div></div>` +
            `<p class="cx-hint">Type <span class="kbd">/</span> for skills, <span class="kbd">@</span> for context</p></div>` +
          `</div>`;
      },
      mount(el) {
        const ta = el.querySelector('#cx-in'), log = el.querySelector('.cx-new'), timers = [];
        /* the canvas is the one conversation surface here: tuck the Helios panel away on the way in,
           bring it back when Daniel leaves the chats (re-renders and chat-to-chat moves keep it as he left it) */
        if (!S.inChat) { S.inChat = true; if (H.panel.isOpen()) { S.chatHidPanel = true; H.panel.close({ instant: true }); } }
        const scroll = () => { const s = document.getElementById('main-scroll'); if (s) s.scrollTop = s.scrollHeight; };
        requestAnimationFrame(scroll);
        function send() {
          const text = ta.value.trim();
          if (!text) { ta.focus(); return; }
          ta.value = '';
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
        ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-cx]');
          if (!b) return;
          const act = b.dataset.cx;
          if (act === 'send') send();
          else if (act === 'mic') {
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
          else if (act === 'save') H.toast(`Saved ${c.title} to Helios vault / Chats`);
        });
        return () => {
          timers.forEach(clearTimeout);
          setTimeout(() => {
            if (H.current.section === 'command' && /^chat-/.test(H.current.page)) return;
            S.inChat = false;
            if (S.chatHidPanel && !H.panel.isOpen() && innerWidth >= 1100) H.panel.open();
            S.chatHidPanel = false;
          }, 0);
          const m = el.querySelector('[data-cx="mic"][aria-pressed="true"]'); if (m) H.orb.listen(false);
        };
      }
    };
  }

  H.addViews('command', {
    overview, jobs, tools, models, knowledge,
    'chat-print': chatView('chat-print'),
    'chat-intern': chatView('chat-intern'),
    'chat-tri': chatView('chat-tri')
  });
})();
