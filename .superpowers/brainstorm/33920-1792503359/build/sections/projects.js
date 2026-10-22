/* Projects section: p-helios, p-print, p-clothing, p-channel (active) and p-resale, p-tutor (past).
   Each active project = head, one signature instrument, then work (left) and next steps / vault / files (right). */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc;
  const TODAY = new Date(2026, 9, 20);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const D = (m, d, y) => new Date(y || 2026, m - 1, d);
  const fmt = d => MON[d.getMonth()] + ' ' + d.getDate();
  const st = () => (H.state.projects = H.state.projects || { checks: {} });
  /* the Calendar MCP approval is shared with Command center and Agent city */
  const cmd = () => H.state.command || (H.state.command = {});

  /* ---------- shared pieces ---------- */
  function head(p, actions) {
    const title = `<span class="pj-title" tabindex="0"${h.ai(p.name + '\n' + p.ctx, 'project')}><span class="pj-mark">${h.icon(p.icon)}</span>${esc(p.name)}</span>`;
    return h.pageHead(title, `<span class="pj-status">${h.pill(p.status[0], p.status[1])}</span>${p.line}`, actions || (
      h.button('Open in vault', { attrs: 'data-pj="vault"' }) +
      h.button('Hand to Helios', { variant: 'ai', glyph: true, attrs: 'data-pj="hand"' })));
  }

  function readouts(list) {
    return `<div class="pj-read">${list.map(([v, l, s, tone, d]) =>
      `<div class="pj-ro" tabindex="0"${h.ai(d || (l + ': ' + String(v).replace(/<[^>]+>/g, '')), 'metric')}>${h.stat(v, l, s, tone)}</div>`).join('')}</div>`;
  }

  /* milestones on a measured time axis: month ticks, elapsed fill, white "today" needle */
  function track(ms, from, to) {
    const span = to - from, pos = d => Math.max(0, Math.min(100, (d - from) / span * 100));
    const now = pos(TODAY);
    let months = '';
    for (let d = new Date(from.getFullYear(), from.getMonth() + 1, 1); d <= to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const x = pos(d);
      months += `<i class="pj-tk" style="left:${x}%"></i>`;
      if (Math.abs(x - now) < 1.5) continue; /* only when the month tick sits on the needle */
      months += `<span class="pj-mo" style="left:${x}%">${MON[d.getMonth()]}${d.getMonth() === 0 ? ` <small class="num pj-yr">${d.getFullYear()}</small>` : ''}</span>`;
    }
    const pts = ms.map((m, i) => {
      const x = pos(m.d), side = i % 2 ? 'dn' : 'up', rt = x > 70 ? ' rt' : '';
      return `<div class="pj-ms ${m.s} ${side}${rt}" style="left:${x}%" tabindex="0"${h.ai(m.t + '\n' + (m.s === 'done' ? 'Done ' : m.s === 'now' ? 'In progress, due ' : 'Planned for ') + fmt(m.d) + (m.d.getFullYear() > 2026 ? ', ' + m.d.getFullYear() : '') + '. ' + (m.c || ''), 'project')}>` +
        `<i class="pj-node"></i><span class="pj-ml"><time class="num">${fmt(m.d)}</time><span>${m.t}</span></span></div>`;
    }).join('');
    return `<div class="pj-track" role="img" aria-label="Milestones from ${fmt(from)} to ${fmt(to)}, today is Oct 20">` +
      `<div class="pj-line"><i style="width:${now}%"></i></div>${months}` +
      `<span class="pj-today" style="left:${now}%"><i></i><span>Today</span></span>${pts}</div>`;
  }

  /* the same milestones as a vertical rail, for displays too narrow for the time axis */
  function msList(ms) {
    return `<ol class="pj-msl">${ms.map(m => `<li class="pj-ms ${m.s}" tabindex="0"${h.ai(m.t + '\n' + (m.s === 'done' ? 'Done ' : m.s === 'now' ? 'In progress, due ' : 'Planned for ') + fmt(m.d) + (m.d.getFullYear() > 2026 ? ', ' + m.d.getFullYear() : '') + '. ' + (m.c || ''), 'project')}>` +
      `<time class="num">${fmt(m.d)}</time><i class="pj-node"></i><span class="pj-mt">${m.t}${m.c ? `<small>${m.c}</small>` : ''}${m.a || ''}</span></li>`).join('')}</ol>`;
  }

  /* line chart; series values in data units, x = index. Labels live in HTML so they never stretch. */
  function chart(o) {
    const W = 1000, Hh = o.h || 140, n = o.n, max = o.max;
    const X = i => (i / (n - 1) * W), Y = v => (Hh - 4 - v / max * (Hh - 12));
    const lines = o.series.map(s => `<polyline class="${s.cls}" points="${s.vals.map((v, i) => `${X(i + (s.at || 0)).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}" vector-effect="non-scaling-stroke"/>`).join('');
    const grid = (o.grid || []).map(g => `<line class="g" x1="0" x2="${W}" y1="${Y(g)}" y2="${Y(g)}" vector-effect="non-scaling-stroke"/>`).join('');
    const needle = o.now != null ? `<line class="now" x1="${X(o.now)}" x2="${X(o.now)}" y1="0" y2="${Hh}" vector-effect="non-scaling-stroke"/>` : '';
    const glab = (o.grid || []).map(g => `<span class="pj-gl num" style="top:${(Y(g) / Hh * 100).toFixed(1)}%">${o.fmtY ? o.fmtY(g) : g}</span>`).join('');
    const xlab = (o.xlabels || []).map(([i, t]) => `<span class="pj-xl" style="left:${(X(i) / W * 100).toFixed(2)}%">${t}</span>`).join('');
    const ends = (o.ends || []).map(e => `<span class="pj-end ${e.cls || ''}" style="left:${(X(e.i) / W * 100).toFixed(2)}%;top:${(Y(e.v) / Hh * 100).toFixed(1)}%"><i></i><b class="num">${e.t}</b></span>`).join('');
    return `<div class="pj-chart" style="--ch:${Hh}px" role="img" aria-label="${esc(o.label)}"><div class="pj-plot">${o.under || ''}<svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" aria-hidden="true">${grid}${needle}${lines}</svg>${glab}${ends}</div><div class="pj-xaxis">${xlab}</div></div>`;
  }
  const cum = a => a.reduce((o, v) => (o.push((o.length ? o[o.length - 1] : 0) + v), o), []);

  function stepsPanel(p) {
    const s = st(), items = p.steps.map(([t, done], i) => {
      const k = p.id + ':' + i, d = k in s.checks ? s.checks[k] : done;
      return [esc(t), d, 'Next step for ' + p.name + ': ' + t];
    });
    const open = items.filter(x => !x[1]).length;
    return h.panel('Next steps', `${open} open`, `<div class="pj-checks" data-pj-checks="${p.id}">${h.checklist(items)}</div>`,
      { foot: h.button('Ask Helios for the next step', { variant: 'ghost', size: 'sm', glyph: true, attrs: 'data-pj="next"' }) });
  }

  function notesPanel(p) {
    return h.panel('Notes from the vault', `${p.notes.length} notes`, `<div class="rows">${p.notes.map(([t, m, c]) =>
      `<button class="row" type="button" data-pj="note" data-title="${esc(t)}"${h.ai(t + '\nNote in Projects/' + p.name + ', ' + m + '. ' + (c || ''), 'note')}>` +
      `<span class="row-lead">${h.icon('note', 's16')}</span><span class="row-main"><span class="row-title">${esc(t)}</span><span class="row-meta">${esc(m)}</span></span></button>`).join('')}</div>`,
      { status: 'none', foot: `Projects/${esc(p.name)} in your Obsidian vault` });
  }

  function filesPanel(p) {
    return h.panel('Files', `${p.files.length} files`, `<div class="rows">${p.files.map(([t, size, m, ic]) =>
      `<button class="row" type="button" data-pj="file" data-title="${esc(t)}"${h.ai(t + '\nFile in ' + p.name + ', ' + size + ', ' + m, '', ['Summarize this file', 'Show me where it is used'])}>` +
      `<span class="row-lead">${h.icon(ic || 'attach', 's16')}</span><span class="row-main"><span class="row-title">${esc(t)}</span><span class="row-meta">${esc(m)}</span></span><span class="row-trail t-sm muted">${size}</span></button>`).join('')}</div>`,
      { status: 'none' });
  }

  function agentsPanel(p) {
    if (!p.agents.length) {
      return h.panel('Agents on it', 'None yet', h.empty(p.noAgents,
        h.button('Set up an agent', { attrs: 'data-pj="city"' }) + h.button('Ask Helios to suggest an agent', { variant: 'ghost', glyph: true, attrs: 'data-pj="suggest"' })), { status: 'off' });
    }
    const b = p.building, href = `#/agents/${b[0]}`;
    const list = p.agents.map(a => a.n === 'Sync' && cmd().mcpApproved ? Object.assign({}, a, { s: 'run', task: 'Installing the Google Calendar MCP in Cursor' }) : a);
    const working = list.filter(a => a.s === 'run').length, needs = list.filter(a => a.s === 'need').length;
    const rows = list.map(a => {
      const tone = a.s === 'run' ? 'arc' : ''; /* the Needs you pill carries the ember, not the avatar */
      const pill = a.s === 'run' ? h.pill('Working', 'run') : a.s === 'need' ? h.pill('Needs you', 'need') : h.pill(a.when || 'Scheduled', 'sched');
      return `<a class="row pj-agent" href="${href}"${h.ai(a.n + '\n' + a.role + ' agent in the ' + b[1] + ' building. ' + a.task + '.' + (a.meta ? ' ' + a.meta + '.' : ''), 'agent')}>` +
        `<span class="row-lead">${h.avatar(a.n[0], tone)}</span>` +
        `<span class="row-main"><span class="row-title">${a.n} <span class="pj-role">${a.role}</span></span><span class="row-meta">${a.task}</span>` +
        (a.pct != null ? `<span class="pj-ap">${h.progress(a.pct, { steps: a.steps, size: 'sm', meta: a.meta, label: a.n + ' progress' })}</span>` : '') +
        `</span><span class="row-trail">${pill}</span></a>`;
    }).join('');
    return h.panel('Agents on it', `${working} working` + (needs ? `, <span class="ember">${needs} needs you</span>` : ''), `<div class="rows">${rows}</div>`, {
      status: working ? 'run' : 'ok', head: `<a class="btn sm" href="${href}">Open the building</a>`,
      foot: p.nextRun ? `Next run: ${p.nextRun}` : ''
    });
  }

  function cols(left, right) {
    return `<div class="pj-cols"><div class="stack">${left}</div><div class="stack">${right}</div></div>`;
  }

  /* ---------- data ---------- */
  const P = {};

  P['p-clothing'] = {
    id: 'p-clothing', name: 'Clothing line', icon: 'shirt', status: ['Pre-launch, on track', ''],
    line: 'Pace Club: running apparel for people who train before work. Launch is set for March 14, 2027.',
    ctx: 'Next: approve the crew tee mockup v3, then pick a singlet fabric once the last 2 supplier quotes land, expected Oct 31. Waitlist 412 of 1,000. Launch Mar 14, 2027.',
    nextRun: 'Sketch, Thu 9:00 PM',
    building: ['b-clothing', 'Clothing line'],
    agents: [
      { n: 'Scout', role: 'Market research', s: 'run', task: 'Comparing price ladders across 14 running brands', pct: 64 },
      { n: 'Ledger', role: 'Supplier quotes', s: 'run', task: '3 of 5 supplier quotes back, unit costs updated', pct: 60, steps: 5 },
      { n: 'Sketch', role: 'Mockup designs', s: 'sched', when: 'Thu 9:00 PM', task: 'Drafts 3 more mockups on Thursday night' }
    ],
    steps: [
      ['Order a size run of the tempo singlet once the fabric is picked', false],
      ['Pick a singlet fabric once Ledger’s last 2 quotes land', false],
      ['Ask Marcus to test the long-run short on his half marathon block', false],
      ['Write the waitlist welcome email', false],
      ['Lock the Pace Club wordmark', true]
    ],
    notes: [
      ['Competitor price ladder', 'From Scout, today at 8:40 AM', 'Price tiers of 14 running brands.'],
      ['Supplier shortlist', 'From Ledger, yesterday', 'Atlas Knit, Northbound Apparel, Fernway Mills and two more.'],
      ['Pace Club brand brief', 'Edited Oct 18', 'Voice, colours and the pre-work runner.'],
      ['Fabric notes: recycled poly or merino blend', 'Edited Oct 9', '']
    ],
    files: [
      ['Pace Club tech pack.pdf', '4.2 MB', 'Edited yesterday', 'note'],
      ['crew-tee-mockup-v3.png', '2.1 MB', 'From Sketch, Oct 16', 'camera'],
      ['unit-costs.xlsx', '86 KB', 'From Ledger, yesterday', 'chart'],
      ['pace-club-wordmark-v4.svg', '48 KB', 'Edited Oct 12', 'pen']
    ],
    lineup: [
      ['Tempo singlet', 14.20, 42, 'Quoting', 'run'],
      ['Long-run short, 5 in', 17.80, 54, 'Mockup v2', 'sched'],
      ['Club crew tee', 9.60, 36, 'Needs your approval', 'need'],
      ['Night-run cap', 6.10, 28, 'Quoting', 'run']
    ]
  };

  P['p-print'] = {
    id: 'p-print', name: 'Print shop', icon: 'map', status: ['Selling', ''],
    line: 'Minimalist trail-map prints on Etsy. October is running ahead of September’s pace.',
    nextRun: 'Lister, Fri 7:00 AM',
    ctx: 'Etsy store of minimalist trail-map prints. $640 this month from 23 orders. Builder is building the landing page in Claude Code (step 4 of 7). Lister handles listing SEO.',
    building: ['b-print', 'Print shop'],
    agents: [
      { n: 'Builder', role: 'Landing page', s: 'run', task: 'Building the landing page in Claude Code', pct: 58, steps: 7, meta: 'Step 4 of 7, you review at step 5' },
      { n: 'Lister', role: 'Listing SEO', s: 'sched', when: 'Fri 7:00 AM', task: 'Refreshes tags and titles on 12 listings' }
    ],
    steps: [
      ['Review Builder’s landing page at step 5', false],
      ['Price a holiday bundle of 3 prints', false],
      ['Reply to the custom map request for Mount Rainier', false],
      ['Order 50 more 18×24 shipping tubes', false],
      ['Switch to matte archival paper', true]
    ],
    notes: [
      ['Print shop playbook', 'Edited Oct 14', 'Pricing, packing and shipping steps.'],
      ['Holiday bundle ideas', 'Edited Oct 17', ''],
      ['Customer requests', 'From Triage, today at 7:15 AM', 'Mount Rainier custom map, two size questions.'],
      ['Etsy fees, Q3 breakdown', 'Edited Oct 2', '']
    ],
    files: [
      ['Trail map print sizes.csv', '12 KB', 'Edited Oct 16', 'chart'],
      ['landing-page-copy.md', '9 KB', 'From Builder, today', 'note'],
      ['marin-headlands-18x24.pdf', '18.4 MB', 'Edited Sep 30', 'map'],
      ['q3-sales.xlsx', '64 KB', 'Edited Oct 1', 'chart']
    ],
    listings: [['Marin Headlands loop', 7], ['Zion, Angels Landing', 5], ['Rim to Rim, Grand Canyon', 4], ['River loop, hometown edition', 4], ['Mount Si trail', 3]]
  };

  P['p-channel'] = {
    id: 'p-channel', name: 'Running channel', icon: 'video', status: ['Growing', ''],
    line: 'A YouTube channel about marathon and triathlon training. A new video goes up every Sunday.',
    ctx: 'Running YouTube channel. 2,340 subscribers, +186 in October. Uploads every Sunday; 14 of the last 16 weeks. Watch hours 2,610 of 4,000 for monetization.',
    building: null, agents: [],
    noAgents: 'No agents work on the channel yet. An agent could draft titles and descriptions from your training log every Saturday.',
    steps: [
      ['Film the long-run segment on Saturday', false],
      ['Cut the week 8 video', false],
      ['Reply to the comment asking about fueling', false],
      ['Plan race-day camera spots with Alex', false],
      ['Upload the week 7 thumbnail', true]
    ],
    notes: [
      ['Video ideas backlog', 'Edited Oct 19', '23 ideas, sorted by search interest.'],
      ['Marathon block script outline', 'Edited Oct 15', ''],
      ['Thumbnail tests', 'Edited Oct 6', 'Faces beat maps by about 2 to 1 on click rate.'],
      ['Sponsor inquiry: hydration brand', 'From Triage, Oct 18', '']
    ],
    files: [
      ['week-8-raw', '46 GB', 'Folder, edited Sunday', 'folder'],
      ['thumbnail-week-8.psd', '38 MB', 'Edited Sunday', 'camera'],
      ['channel-analytics-sep.csv', '210 KB', 'Exported Oct 1', 'chart'],
      ['music-licenses.pdf', '1.1 MB', 'Edited Aug 20', 'note']
    ],
    uploads: [
      ['18 miles at marathon effort', 'Oct 18', 3120, '9:02'],
      ['Long run fueling: what I eat at mile 12', 'Oct 11', 4870, '7:41'],
      ['Brick workouts for a first sprint tri', 'Oct 4', 2210, '6:15'],
      ['Marathon block, week 4', 'Sep 27', 2940, '8:10']
    ]
  };

  P['p-helios'] = {
    id: 'p-helios', name: 'Helios', icon: 'command', status: ['Building', 'run'],
    line: 'Your personal AI hub and second brain on the Mac Studio. Phase 4 of 7, the Social pillar, is underway.',
    nextRun: 'Triage at 10:00, then Herald at 5:30 AM',
    ctx: 'Helios, this app. 7-phase build order; phases 1 to 3 done, phase 4 (Social pillar) 70%; targets: phase 5 Nov 20, phase 6 Jan 2027, phase 7 Mar 2027. Helios HQ agents: Herald, Librarian, Sync, Triage.',
    building: ['b-hq', 'Helios HQ'],
    agents: [
      { n: 'Sync', role: 'Configs', s: 'need', task: 'Wants to install the Google Calendar MCP in Cursor' },
      { n: 'Librarian', role: 'Vault', s: 'run', task: 'Organizing the Obsidian vault, 214 notes filed today' },
      { n: 'Herald', role: 'Briefing', s: 'sched', when: '5:30 AM', task: 'Writes the morning briefing every day' },
      { n: 'Triage', role: 'Inbox', s: 'sched', when: 'Every 15 min', task: 'Sorts the inbox, next run at 10:00' }
    ],
    steps: [
      ['Wire Recruiter into the Jobs page', false],
      ['Finish last-seen tracking for the Social pillar', false],
      ['Write the agent job schema for phase 5', false],
      ['Pick a wake word sensitivity', false],
      ['Index Project Gutenberg in Kiwix', true]
    ],
    notes: [
      ['Helios build plan', 'Edited today at 8:12 AM', 'The 7-phase build order.'],
      ['Vault structure', 'From Librarian, yesterday', ''],
      ['Agent city design', 'Edited Oct 11', 'Buildings, agents and schedules.'],
      ['Voice: model shortlist', 'Edited Oct 3', 'Whisper large for listening, a local voice model for speaking.']
    ],
    files: [
      ['helios-prototype.html', '412 KB', 'Edited today', 'globe'],
      ['mcp-configs.json', '14 KB', 'From Sync, today', 'settings'],
      ['vault-structure.canvas', '96 KB', 'From Librarian, yesterday', 'grid'],
      ['orb-v5.html', '38 KB', 'Locked Oct 8', 'sun']
    ],
    phases: [
      ['Brain, vault and app shell', 'done', 'Done Aug 14', 'Obsidian vault, memory and this window'],
      ['Local AI and offline knowledge', 'done', 'Done Sep 6', 'Helios General 235B, Whisper and 7 offline libraries'],
      ['Morning briefing', 'done', 'Done Sep 28', 'Herald writes it at 5:30 AM'],
      ['Social pillar', 'now', '70%', 'People, birthdays and last seen'],
      ['Agent jobs and tool hub', 'next', 'Target Nov 20', 'Agent city and 5 coding tools in sync'],
      ['Other pillars and projects', 'later', 'Target Jan 2027', 'Professional, Romantic, Financial, Wellness'],
      ['Voice', 'later', 'Target Mar 2027', 'Talk to Helios through the orb, from any room']
    ]
  };

  P['p-resale'] = {
    id: 'p-resale', name: 'Sneaker resale', icon: 'archive', status: ['Ended April 2024', 'sched'],
    line: 'Resold running and lifestyle sneakers for 14 months.',
    ctx: 'Past side hustle, March 2023 to April 2024. $2,860 net profit on 61 pairs. Ended when fees rose and margins fell to about $20 a pair.',
    span: 'Mar 2023 to Apr 2024', start: [2, 2023],
    monthly: [80, 140, 210, 160, 230, 310, 190, 260, 420, 180, 240, 190, 140, 110],
    read: [['$2,860', 'net profit'], ['61', 'pairs sold'], ['$47', 'average per pair'], ['$16', 'per hour', 'About 180 hours']],
    ledger: [['Sales', 11940], ['Pairs bought', -7860], ['Platform fees and shipping', -1220]],
    retro: [
      ['What worked', 'Buying sizes 8 to 9.5 in running silhouettes I already knew. Those sold within a week, while hyped pairs sat for a month.'],
      ['What I learned', 'Track every cost from day one; fees took 10% before I noticed. Small, steady margins beat chasing hyped drops.'],
      ['Why it ended', 'Platform fees went up and hyped drops sold out to bots in seconds. By spring 2024 margins were down to about $20 a pair, and marathon training needed my weekends.']
    ],
    carry: ['Print shop', 'p-print', 'The pricing sheet, shipping habits and listing photo setup all moved to the print shop.'],
    notes: [
      ['Resale retro', 'Written May 2, 2024', ''],
      ['Pricing sheet', 'Last edited Apr 2024', 'Cost, fees and profit per pair.'],
      ['Size and model notes', 'Last edited Feb 2024', '']
    ]
  };

  P['p-tutor'] = {
    id: 'p-tutor', name: 'Calc tutoring', icon: 'archive', status: ['Ended December 2024', 'sched'],
    line: 'Tutored Calculus I and II for three semesters, mostly first-year students.',
    ctx: 'Past side hustle, September 2023 to December 2024. $4,130 from 124 hours, 9 students: 42 hours at $30 in fall 2023, then 82 hours at $35 from January 2024. Ended when Daniel joined Dr. Ana Reyes’s research lab.',
    span: 'Sep 2023 to Dec 2024', start: [8, 2023],
    monthly: [175, 315, 350, 420, 280, 385, 350, 455, 280, 0, 0, 0, 245, 350, 420, 105],
    read: [['$4,130', 'earned'], ['124', 'hours'], ['9', 'students'], ['$33', 'average per hour', '$30, then $35 from Jan 2024']],
    ledger: [['Fall 2023', 1260], ['Spring 2024', 1750], ['Fall 2024', 1120]],
    retro: [
      ['What worked', 'Referrals from my first two students filled the calendar by October. Weekly sets of five problems beat long cram sessions.'],
      ['What I learned', 'Explaining a proof out loud is the fastest way to find the gap in my own understanding. Charging per term cut no-shows to almost zero.'],
      ['Why it ended', 'I joined Dr. Ana Reyes’s research lab in January 2025, and lab hours took the evenings I used to tutor in.']
    ],
    carry: ['Running channel', 'p-channel', 'The habit of explaining one idea at a time now shapes every channel script.'],
    notes: [
      ['Tutoring retro', 'Written Dec 20, 2024', ''],
      ['Problem set bank', 'Last edited Dec 2024', '64 problems, tagged by topic.'],
      ['Student list', 'Last edited Nov 2024', '']
    ]
  };

  /* ---------- pages ---------- */
  function clothing() {
    const p = P['p-clothing'];
    const hero = h.panel('Launch track', 'Aug 2026 to Mar 2027',
      readouts([
        ['145', 'days to launch', 'Mar 14, 2027', 'lg', 'Days to launch: 145, launch on Mar 14, 2027'],
        ['412', 'on the waitlist', 'Goal 1,000 by Feb 14', '', 'Pace Club waitlist: 412 people, goal 1,000 by Feb 14'],
        ['$14.20', 'singlet unit cost', 'Target $12.50, from Ledger', '', 'Tempo singlet unit cost: $14.20, target $12.50, from Ledger’s supplier quotes'],
        ['6 of 9', 'mockups drafted', 'By Sketch', '', 'Mockups: 6 of 9 drafted by Sketch']
      ]) +
      track([
        { d: D(8, 30), t: 'Name and brand locked', s: 'done' },
        { d: D(10, 2), t: 'First mockups', s: 'done', c: 'Sketch drafted the first 4.' },
        { d: D(10, 31), t: 'Supplier quotes in', s: 'now', c: 'Ledger has 3 of 5.' },
        { d: D(11, 20), t: 'Samples ordered', s: 'next' },
        { d: D(1, 17, 2027), t: 'Photo shoot', s: 'next' },
        { d: D(2, 14, 2027), t: '1,000 on the waitlist', s: 'next' },
        { d: D(3, 14, 2027), t: 'Launch', s: 'goal', c: 'Pace Club goes live.' }
      ], D(8, 1), D(3, 31, 2027)), { cls: 'pj-hero' });

    const ok = !!st().teeApproved;
    const need = ok
      ? h.panel('Needs you', 'All clear', `<div class="item" tabindex="0"${h.ai('Crew tee mockup v3\nApproved. Ledger is quoting it.', 'product')}><div class="t">Crew tee mockup v3</div><div class="s">Approved. Ledger is quoting it now.</div></div>`)
      : h.panel('Needs you', '1 waiting', `<div class="item" tabindex="0"${h.ai('Approve crew tee mockup v3\nFrom Sketch, Oct 16. Club crew tee, unit cost $9.60, price $36. Once approved, Ledger gets a sample quote.', 'product')}>` +
        `<div class="t">Approve crew tee mockup v3</div><div class="s">Club crew tee, $36. Ledger quotes a sample once you approve.</div>` +
        `<div class="act"><span class="s">From Sketch, Oct 16</span>${h.button('Approve', { variant: 'primary', attrs: 'data-pj="approve-tee"' })}</div></div>`, { status: 'you' });

    const lineup = h.panel('Line-up', '4 pieces', `<table class="table pj-table"><thead><tr><th>Piece</th><th class="r">Unit cost</th><th class="r">Price</th><th class="r">Margin</th><th>Status</th></tr></thead><tbody>${
      p.lineup.map(r => ok && r[4] === 'need' ? [r[0], r[1], r[2], 'Quoting', 'run'] : r).map(([n, c, pr, s, tone]) => `<tr tabindex="0"${h.ai(n + '\nPace Club piece. Unit cost $' + c.toFixed(2) + ', price $' + pr + ', ' + Math.round((pr - c) / pr * 100) + '% margin. ' + s + '.', 'product', ['Compare supplier quotes'])}>` +
        `<td>${n}</td><td class="r">${h.money(c)}</td><td class="r">${h.money(pr, { cents: false })}</td><td class="r">${Math.round((pr - c) / pr * 100)}%</td><td>${h.pill(s, tone)}</td></tr>`).join('')
    }</tbody></table>`, { foot: 'Costs from Ledger’s quotes. Margin is before payment fees and shipping.' });

    return head(p) + hero + cols(need + lineup + agentsPanel(p), stepsPanel(p) + notesPanel(p) + filesPanel(p));
  }

  function print() {
    const p = P['p-print'];
    const oct = [1, 0, 2, 1, 0, 1, 3, 1, 0, 1, 2, 1, 0, 2, 1, 1, 0, 3, 2, 1];          /* 23 orders */
    const sep = [1, 1, 1, 1, 1, 1, 1, 0, 2, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1]; /* 25 orders, $702; 17 by the 20th */
    const octCum = cum(oct).map(v => +(v / 23 * 640).toFixed(2));
    const sepCum = cum(sep).map(v => +(v / 25 * 702).toFixed(2));
    const proj = Array.from({ length: 12 }, (_, k) => 640 + 350 * k / 11);
    const hero = h.panel('October sales', 'Through Oct 20',
      readouts([
        ['$640', 'this month', '+34% on September’s pace', 'lg', 'October sales: $640 through Oct 20, 34% ahead of September at the same point ($477)'],
        ['23', 'orders', '17 in September by now', '', 'October orders: 23 through Oct 20, against 17 by Sep 20'],
        ['$27.83', 'average order', '$28.08 in September', '', 'Average order: $27.83 in October'],
        ['$990', 'projected', 'At the current pace', '', 'Projected October sales: about $990 at the current pace']
      ]) +
      chart({
        n: 31, max: 1000, h: 150, now: 19, grid: [250, 500, 750, 1000], fmtY: v => '$' + v.toLocaleString('en-US'),
        label: 'Cumulative sales in October against September. $640 by Oct 20, projected $990.',
        series: [
          { cls: 'ref', vals: sepCum },
          { cls: 'proj', vals: proj, at: 19 },
          { cls: 'main', vals: octCum }
        ],
        xlabels: [[0, 'Oct 1'], [9, 'Oct 10'], [19, 'Today'], [30, 'Oct 31']],
        ends: [{ i: 19, v: 640, t: '$640', cls: 'main' }, { i: 29, v: 702, t: 'Sep $702', cls: 'ref' }, { i: 30, v: 990, t: '$990', cls: 'proj' }]
      }) +
      `<div class="pj-legend"><span class="k main">October</span><span class="k ref">September</span><span class="k proj">Projection</span></div>`,
      { cls: 'pj-hero' });

    const top = h.panel('Top listings', 'October orders', `<div class="rows">${p.listings.map(([n, o]) =>
      `<div class="row pj-listing" tabindex="0"${h.ai(n + '\nTrail-map print listing on Etsy. ' + o + ' orders in October.', 'product', ['Improve this listing'])}>` +
      `<span class="row-main"><span class="row-title">${n}</span></span><span class="pj-bar" aria-hidden="true"><i style="width:${o / 7 * 100}%"></i></span><span class="row-trail">${o}</span></div>`).join('')}</div>`);

    const ms = h.panel('Milestones', '$3,420 lifetime', msList([
      { d: D(6, 12), t: 'Shop opened', s: 'done' },
      { d: D(8, 3), t: 'First 50 orders', s: 'done' },
      { d: D(10, 24), t: 'Landing page live', s: 'now', c: 'Builder is on step 4 of 7.', a: h.button('Open the chat', { size: 'sm', attrs: 'data-pj="chat"' }) },
      { d: D(11, 9), t: 'Holiday bundle listed', s: 'next' },
      { d: D(11, 27), t: 'Black Friday sale', s: 'next' },
      { d: D(12, 31), t: '$5,000 lifetime sales', s: 'goal', c: '$3,420 so far.' }
    ]));

    return head(p) + hero + cols(agentsPanel(p) + top + ms, stepsPanel(p) + notesPanel(p) + filesPanel(p));
  }

  function channel() {
    const p = P['p-channel'];
    const miss = { 5: 'Away for the Aug 9 race weekend', 10: 'Skipped the week of Sep 13 for midterms' };
    const titles = ['Base building, week 1', 'Easy pace is slower than you think', 'My shoe rotation', 'Track Tuesday basics', 'Open water swim, first try', '', 'Long run, 14 miles', 'Fueling 101', 'Hill repeats', 'Marathon block, week 1', '', 'Marathon block, week 3', 'Marathon block, week 4', 'Brick workouts for a first sprint tri', 'Long run fueling: what I eat at mile 12', '18 miles at marathon effort'];
    let cells = '';
    for (let i = 0; i < 16; i++) {
      const d = new Date(2026, 6, 5 + i * 7), m = miss[i];
      const desc = m ? `Week of ${fmt(d)}: no upload\n${m}.` : `Week of ${fmt(d)}: uploaded\n“${titles[i]}”.`;
      cells += `<div class="pj-wk${m ? ' miss' : ''}" tabindex="0"${h.ai(desc, 'metric')}>${i % 4 === 0 ? `<span>${fmt(d)}</span>` : ''}</div>`;
    }
    cells += `<div class="pj-wk next" tabindex="0"${h.ai('Next upload: Sun Oct 25\nMarathon block, week 8. Filming Saturday.', 'event')}><span>Oct 25</span></div>`;
    const hero = h.panel('Upload cadence', 'Every Sunday',
      readouts([
        ['2,340', 'subscribers', '+186 in October', 'lg', 'Running channel subscribers: 2,340, up 186 in October'],
        ['14 of 16', 'weeks uploaded', 'Since Jul 5', '', 'Uploads: 14 of the last 16 weeks'],
        ['38.2K', 'views in 90 days', '+22% on the 90 before', '', 'Views: 38,200 in the last 90 days'],
        ['Sun', 'next upload', 'Marathon block, week 8', '', 'Next upload Sunday Oct 25: Marathon block, week 8']
      ]) +
      `<div class="pj-weeks" role="img" aria-label="Uploads over the last 16 weeks: 14 uploaded, 2 missed, next on Oct 25">${cells}</div>` +
      `<div class="pj-legend"><span class="k upl">Uploaded</span><span class="k miss">Missed</span><span class="k next">Next</span></div>`,
      { cls: 'pj-hero' });

    const money = h.panel('Monetization', 'Partner program', `<div class="item" tabindex="0"${h.ai('YouTube partner program\nSubscribers 2,340 of 1,000 needed (done). Watch hours 2,610 of 4,000 needed, about 7 weeks at the current rate.', 'metric')}>` +
      `<div class="pj-req"><span>${h.pill('Subscribers', 'done')}</span><span class="num">2,340 <span class="muted">of 1,000</span></span></div>` +
      `<div class="pj-req"><span>${h.pill('Watch hours', 'run')}</span><span class="num">2,610 <span class="muted">of 4,000</span></span></div>` +
      h.progress(65, { meta: 'About 7 weeks at the current rate, around Dec 8', label: 'Watch hours toward 4,000' }) + `</div>`, { status: 'run' });

    const ups = h.panel('Recent uploads', 'Views to date', `<table class="table pj-table"><thead><tr><th>Video</th><th>Posted</th><th class="r">Views</th><th class="r">Avg view</th></tr></thead><tbody>${
      p.uploads.map(([t, d, v, a]) => `<tr tabindex="0"${h.ai(t + '\nRunning channel video posted ' + d + '. ' + v.toLocaleString('en-US') + ' views, average view ' + a + '.', 'metric', ['Draft a follow-up video'])}><td class="pj-ellip">${esc(t)}</td><td class="num nw">${d}</td><td class="r">${v.toLocaleString('en-US')}</td><td class="r">${a}</td></tr>`).join('')
    }</tbody></table>`);

    const ms = h.panel('Milestones', 'Race-day vlog Dec 6', msList([
      { d: D(7, 1), t: '1,000 subscribers', s: 'done' },
      { d: D(8, 2), t: 'First 10K-view video', s: 'done' },
      { d: D(10, 25), t: 'Week 8 upload', s: 'now' },
      { d: D(12, 6), t: 'Marathon race-day vlog', s: 'next', c: 'Goal under 3:45.' },
      { d: D(12, 8), t: '4,000 watch hours', s: 'next' },
      { d: D(1, 10, 2027), t: 'Monetization on', s: 'goal' }
    ]));

    return head(p) + hero + cols(ms + ups + money + agentsPanel(p), stepsPanel(p) + notesPanel(p) + filesPanel(p));
  }

  function helios() {
    const p = P['p-helios'], approved = !!cmd().mcpApproved;
    const rail = p.phases.map(([t, s, w, c], i) =>
      `<li class="pj-ph ${s}" tabindex="0"${h.ai('Phase ' + (i + 1) + ': ' + t + '\n' + w + '. ' + c + '.', 'project')}>` +
      `<span class="pj-seg"><i${s === 'now' ? ' style="width:70%"' : ''}></i></span>` +
      `<span class="pj-ph-n num">${i + 1}</span><b>${t}</b>` +
      `<span class="pj-ph-s">${s === 'done' ? h.pill(w, 'done') : s === 'now' ? h.pill(w + ' done', 'run') : h.pill(w, 'sched')}</span>` +
      `<span class="pj-ph-c">${c}</span></li>`).join('');
    const hero = h.panel('Build order', 'Phase 4 of 7',
      readouts([
        ['3 of 7', 'phases done', 'Since Aug 14', 'lg', 'Helios build: 3 of 7 phases done'],
        ['70%', 'Social pillar', 'Phase 4, in progress', 'run', 'Phase 4, Social pillar: 70% done'],
        ['3,412', 'notes in the vault', '214 filed today by Librarian', '', 'Obsidian vault: 3,412 notes'],
        ['13', 'agents built', '5 working right now', '', '13 agents across 5 buildings in Agent city, 5 working right now']
      ]) + `<ol class="pj-phases">${rail}</ol>`, { cls: 'pj-hero', status: 'run' });

    const need = approved
      ? h.panel('Needs you', 'All clear', `<div class="item" tabindex="0"${h.ai('Install Google Calendar MCP in Cursor\nApproved. Sync is installing it.', 'job')}><div class="t">Install Google Calendar MCP in Cursor</div><div class="s">Approved. Sync is installing it now.</div></div>`)
      : h.panel('Needs you', '1 waiting', `<div class="item" tabindex="0"${h.ai('Install Google Calendar MCP in Cursor\nFrom Sync. It keeps Cursor’s calendar access the same as Claude Code’s and Codex’s.', 'job')}>` +
        `<div class="t">Install Google Calendar MCP in Cursor</div><div class="s">Cursor is the only coding tool without it.</div>` +
        `<div class="act"><span class="s">From Sync</span>${h.button('Approve', { variant: 'primary', attrs: 'data-pj="approve"' })}</div></div>`, { status: 'you' });

    const stack = h.panel('What Helios runs', 'On the Mac Studio', `<div class="rows">` + [
      ['tools', 'Coding tools', 'Claude Code, Codex, Cursor, Antigravity, OpenCode', '5', 'tools', '3 differ'],
      ['cpu', 'Local models', 'Helios General 235B, Helios Coder 80B, Whisper large, voice', '4', 'models', ''],
      ['book', 'Offline knowledge', 'Wikipedia, Stack Overflow, WikiMed, Gutenberg and 3 more', '7', 'knowledge', '']
    ].map(([ic, t, m, n, pg, warn]) => `<a class="row" href="#/command/${pg}"${h.ai(t + '\n' + m + '.' + (warn ? ' ' + warn + '.' : ''), 'metric')}>` +
      `<span class="row-lead">${h.icon(ic, 's16')}</span><span class="row-main"><span class="row-title">${t}</span><span class="row-meta">${m}</span></span>` +
      `<span class="row-trail">${warn ? `<span class="t-sm ember nw">${warn}</span>` : ''}<span class="t-lg">${n}</span></span></a>`).join('') + `</div>`, { status: 'none' });

    return head(p) + hero + cols(need + agentsPanel(p) + stack, stepsPanel(p) + notesPanel(p) + filesPanel(p));
  }

  function past(id) {
    const p = P[id], c = cum(p.monthly), total = c[c.length - 1], n = c.length;
    const [m0, y0] = p.start, at = i => new Date(y0, m0 + i, 1);
    const ix = []; for (let i = 0; i < n; i += 3) ix.push(i); if ((n - 1) % 3 >= 2) ix.push(n - 1);
    /* year on the first label and wherever the year changes */
    const xl = ix.map((i, k) => { const d = at(i); return [i, MON[d.getMonth()] + (!k || at(ix[k - 1]).getFullYear() !== d.getFullYear() ? ' ' + d.getFullYear() : '')]; });
    const top = Math.ceil(total * 1.1 / 1000) * 1000, best = Math.max(...p.monthly), bi = p.monthly.indexOf(best);
    const hero = h.panel('What it earned', p.span,
      readouts(p.read.map(([v, l, s], i) => [v, l, s, i === 0 ? 'lg' : '', l + ': ' + v + (s ? ', ' + s : '')])) +
      chart({
        n, max: top, h: 130, grid: [top / 4, top / 2, top * 3 / 4, top], fmtY: v => '$' + v.toLocaleString('en-US'),
        label: `Cumulative earnings, ${p.span}, ending at $${total.toLocaleString('en-US')}`,
        series: [{ cls: 'main', vals: c }],
        xlabels: xl, ends: [{ i: n - 1, v: total, t: '$' + total.toLocaleString('en-US'), cls: 'main' }],
        under: `<div class="pj-months" style="--bw:${(100 / (n - 1)).toFixed(3)}%" aria-hidden="true">${p.monthly.map((v, i) => `<i style="height:${Math.max(1, v / best * 32).toFixed(2)}%"${v ? (i === bi ? ' class="b"' : '') : ' class="z"'}></i>`).join('')}</div>`
      }) + `<div class="pj-legend"><span class="k main">Total earned</span><span class="k bars">Profit by month (scaled to the best month)</span><span class="pj-best">Best month <b class="num">$${best}</b>, ${(() => { const d = new Date(y0, m0 + bi, 1); return MON[d.getMonth()] + ' ' + d.getFullYear(); })()}</span></div>`,
      { cls: 'pj-hero pj-past-hero', status: 'off' });

    const retro = h.panel('Retrospective', '', `<dl class="pj-retro">${p.retro.map(([k, v]) =>
      `<div tabindex="0"${h.ai(k + ': ' + p.name + '\n' + v, 'note')}><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`,
      { status: 'none', foot: `Carried into <a href="#/projects/${p.carry[1]}">${p.carry[0]}</a>. ${p.carry[2]}` });

    const isTerms = id === 'p-tutor';
    const ledger = h.panel(isTerms ? 'By semester' : 'The numbers', '', `<table class="table pj-table"><tbody>${
      p.ledger.map(([k, v]) => `<tr tabindex="0"${h.ai(k + ': ' + (v < 0 ? 'minus ' : '') + '$' + Math.abs(v).toLocaleString('en-US') + '\n' + p.name, 'metric')}><td>${k}</td><td class="r">${h.money(v, { cents: false })}</td></tr>`).join('') +
      `<tr class="pj-total" tabindex="0"${h.ai(`${isTerms ? 'Total' : 'Net profit'}: $${total.toLocaleString('en-US')}\n${p.name}, ${p.span}`, 'metric')}><td>${isTerms ? 'Total' : 'Net profit'}</td><td class="r">${h.money(total, { cents: false })}</td></tr>`
    }</tbody></table>`, { status: 'none' });

    return head(p, h.button('Ask Helios what to reuse', { variant: 'ai', glyph: true, attrs: 'data-pj="reuse"' })) +
      hero + cols(retro, ledger + notesPanel(Object.assign({ name: p.name }, { notes: p.notes })));
  }

  /* ---------- behaviour ---------- */
  function mount(el, ctx) {
    const p = P[ctx.page];
    const onClick = e => {
      const b = e.target.closest('[data-pj]');
      if (!b || !el.contains(b)) return;
      const act = b.getAttribute('data-pj'), title = b.getAttribute('data-title');
      if (act === 'hand') H.panel.ask(`Take the next steps on ${p.name} and tell me what you need from me.`, { title: p.name, context: p.ctx });
      else if (act === 'next') H.panel.ask(`What should I do next on ${p.name}?`, { title: p.name, context: p.ctx });
      else if (act === 'reuse') H.panel.ask(`What from ${p.name} should I reuse in my current projects?`, { title: p.name, context: p.ctx });
      else if (act === 'vault') H.toast(`Opened Projects/${p.name} in Obsidian`);
      else if (act === 'note') H.toast(`Opened “${title}” in Obsidian`);
      else if (act === 'file') H.toast(`Opened ${title}`);
      else if (act === 'chat') H.navigate('command', 'chat-print');
      else if (act === 'city') H.navigate('agents', 'city');
      else if (act === 'suggest') H.panel.ask(`Suggest an agent that could help with ${p.name}.`, { title: p.name, context: p.ctx });
      else if (act === 'approve-tee') {
        st().teeApproved = true;
        H.toast('Approved crew tee mockup v3', { action: { label: 'Undo', run: () => { st().teeApproved = false; H.rerender(); } } });
        H.rerender();
      }
      else if (act === 'approve') {
        cmd().mcpApproved = true;
        H.toast('Approved. Sync is installing the Google Calendar MCP in Cursor', { action: { label: 'Undo', run: () => { cmd().mcpApproved = false; H.rerender(); } } });
        H.rerender();
      }
    };
    const onChange = e => {
      const box = e.target.closest('.pj-checks input[type=checkbox]');
      if (!box) return;
      const wrap = box.closest('[data-pj-checks]'), i = [...wrap.querySelectorAll('input[type=checkbox]')].indexOf(box);
      st().checks[wrap.getAttribute('data-pj-checks') + ':' + i] = box.checked;
      const ro = wrap.closest('.mfd').querySelector('.mfd-head .ro');
      if (ro) ro.textContent = wrap.querySelectorAll('input:not(:checked)').length + ' open';
    };
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    return () => { el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); };
  }

  const view = render => ({ render, mount });
  H.addViews('projects', {
    'p-clothing': view(clothing),
    'p-print': view(print),
    'p-channel': view(channel),
    'p-helios': view(helios),
    'p-resale': view(() => past('p-resale')),
    'p-tutor': view(() => past('p-tutor'))
  });
})();
