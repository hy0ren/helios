/* Projects: portfolio overview, nine tailored workspaces and the previous project archive. */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc;
  const TODAY = new Date(2026, 9, 23);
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
      h.button('View vault notes', { attrs: 'data-pj="vault"' }) +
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
    return `<div class="pj-track" role="img" aria-label="Milestones from ${fmt(from)} to ${fmt(to)}, today is Oct 23">` +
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
    const list = p.agents.map(source => {
      const a = Object.assign({}, source), id = a.n.toLowerCase();
      if (id === 'sync' && cmd().mcpApproved) Object.assign(a, { s: 'run', task: 'Installing the Google Calendar MCP in Cursor' });
      if (id === 'scout') a.pct = Math.round(((H.state.agents || {}).brands || 9) / 14 * 100);
      if (((H.state.agents || {}).paused || {})[id]) a.s = 'off';
      return a;
    });
    const working = list.filter(a => a.s === 'run').length, needs = list.filter(a => a.s === 'need').length;
    const rows = list.map(a => {
      const tone = a.s === 'run' ? 'arc' : ''; /* the Needs you pill carries the ember, not the avatar */
      const pill = a.s === 'run' ? h.pill('Working', 'run') : a.s === 'need' ? h.pill('Needs you', 'need') : h.pill(a.s === 'off' ? 'Paused' : a.when || 'Scheduled', 'sched');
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
    carry: ['Photography Business', 'p-photo', 'Reuse the product-photo setup and the habit of tracking every cost.'],
    notes: [
      ['Resale retro', 'Written May 2, 2024', ''],
      ['Pricing sheet', 'Last edited Apr 2024', 'Cost, fees and profit per pair.'],
      ['Size and model notes', 'Last edited Feb 2024', '']
    ]
  };

  P['p-tutor-past'] = {
    id: 'p-tutor-past', name: 'Calc tutoring', icon: 'archive', status: ['Ended December 2024', 'sched'],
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
    carry: ['Ivy West', 'p-tutor', 'Reuse the problem bank and the habit of explaining one idea at a time.'],
    notes: [
      ['Tutoring retro', 'Written Dec 20, 2024', ''],
      ['Problem set bank', 'Last edited Dec 2024', '64 problems, tagged by topic.'],
      ['Student list', 'Last edited Nov 2024', '']
    ]
  };

  const ACTIVE = ['p-clothing', 'p-tutor', 'p-roblox', 'p-drone', 'p-brand', 'p-faceless', 'p-books', 'p-photo', 'p-helios'];
  const CONCEPTS = [
    ['Old Habits', 'never die'], ['Blank Theory', 'nothing is permanent'],
    ['Vanta Club', 'Not For Everyone'], ['Lowlife Society', ''], ['Halo District', ''],
    ['AFTERHOURS', ''], ['False Idols', ''], ['No Saints', ''], ['Monochrome', ''], ['ATELIER ZERO', '']
  ];
  function project(id, name, icon, stage, line, next, steps, notes, files, extra) {
    P[id] = Object.assign({ id, name, icon, status: [stage, 'run'], line, next,
      ctx: name + '. ' + line + ' Next: ' + next + '.',
      building: null, agents: [], noAgents: 'Choose a repeatable task for Helios to help with ' + name + '.',
      steps: steps.map(t => [t, false]),
      notes: notes.map(([t, c]) => [t, 'Project reference', c]),
      files: files.map(([t, c, ic]) => [t, 'Draft', c, ic || 'note'])
    }, extra || {});
  }
  project('p-clothing', 'VYCE / Solace', 'shirt', 'Brand direction',
    'A clothing line taking shape. Compare VYCE and Solace, explore the names, and build the first collection.',
    'Choose a brand direction and shortlist a name',
    ['Choose between VYCE and Solace', 'Shortlist a collection name', 'Build the first capsule moodboard', 'Request heavyweight tee samples'],
    [['Brand direction', 'VYCE explores sharper streetwear. Solace explores quieter everyday essentials. Both directions are open.'], ['First capsule', 'Start with a heavyweight tee, a relaxed hoodie and a cap. Set the palette after the brand direction is chosen.'], ['Name exploration', 'Keep the ten concepts together while comparing names and taglines.']],
    [['brand-directions.canvas', 'VYCE and Solace references', 'grid'], ['first-capsule.md', 'Initial product brief'], ['supplier-shortlist.csv', 'Sample suppliers', 'chart']],
    { building: ['b-clothing', 'VYCE / Solace'], nextRun: 'Sketch, Thu 9:00 PM',
      agents: [{n:'Scout',role:'Brand research',s:'run',task:'Comparing streetwear positioning and first-drop pricing',pct:64}, {n:'Ledger',role:'Supplier quotes',s:'run',task:'Comparing heavyweight tee and hoodie samples',pct:60,steps:5}, {n:'Sketch',role:'Collection concepts',s:'sched',when:'Thu 9:00 PM',task:'Explores the first capsule after the direction is chosen'}] });
  project('p-tutor', 'Ivy West', 'book', 'Intake',
    'A tutoring service built around clear learning plans, focused sessions and steady student progress.',
    'Finalize the student intake and lesson format',
    ['Finalize the student intake questions', 'Choose the first subjects to offer', 'Prepare a diagnostic lesson', 'Set the weekly session availability'],
    [['Ivy West service brief', 'A tutoring service with individual learning plans, a short diagnostic and consistent weekly sessions.'], ['Lesson structure', 'Start with a recap, work through one concept together, then let the student solve a fresh problem.']],
    [['ivy-west-intake.md', 'Student goals and availability'], ['diagnostic-lesson.pdf', 'First-session worksheet'], ['lesson-planner.xlsx', 'Weekly preparation', 'chart']]);
  project('p-roblox', 'Roblox Games', 'grid', 'Prototype',
    'A development workspace for game ideas, playable loops and feedback from the next playtest.',
    'Make the first core loop playable',
    ['Finish the first playable core loop', 'Test the tutorial with a new player', 'Balance the first five minutes', 'Prepare a small playtest'],
    [['Game ideas', 'Compare an obstacle course, a social hangout and a tycoon concept. Prototype one core loop before expanding.'], ['Playtest notes', 'Watch where a new player pauses. Record unclear objectives, friction and the first moment they want to play again.']],
    [['core-loop.md', 'Prototype goals'], ['playtest-checklist.md', 'Feedback prompts'], ['asset-list.csv', 'Environment and interface assets', 'grid']]);
  project('p-drone', 'Drone', 'plane', 'Flight plan',
    'Flight practice, shot planning and an organized library of aerial footage.',
    'Prepare the next practice flight',
    ['Choose the next practice location', 'Check the flight area and conditions', 'Charge batteries and clear the memory card', 'Practice a slow reveal and orbit'],
    [['Flight checklist', 'Review the location, conditions, equipment and return-to-home setup before each session.'], ['Aerial shot library', 'Build confidence with a reveal, a slow orbit and a steady tracking shot. Keep notes on camera settings after each flight.']],
    [['preflight-checklist.md', 'Equipment preparation'], ['aerial-shot-list.md', 'Practice sequence'], ['flight-log.csv', 'Flight sessions', 'chart']]);
  project('p-brand', 'Personal Brand', 'user', 'Positioning',
    'A home for your voice, public presence and the work you choose to share.',
    'Write the positioning statement',
    ['Write a one-sentence positioning statement', 'Choose three content pillars', 'Refresh the profile bio', 'Publish the first build-in-public update'],
    [['Positioning', 'Share the projects you build, what you learn and the process behind the work. Keep the voice consistent across channels.'], ['Content pillars', 'Building in public, learning and creative work are the starting pillars. Review them after the first month.']],
    [['brand-voice.md', 'Voice and writing references'], ['content-calendar.csv', 'Draft publishing calendar', 'calendar'], ['profile-bio.md', 'Profile copy']]);
  project('p-faceless', 'Faceless Reels + Instagram', 'video', 'Production',
    'Two faceless content channels sharing a production workflow, from the first hook to the final edit.',
    'Finish the first batch of short-form content',
    ['Choose a niche for each channel', 'Write three short-form hooks', 'Build the caption and editing template', 'Prepare the first weekly batch'],
    [['Channel directions', 'Faceless Reels and Faceless Instagram share research and editing resources while keeping separate content plans.'], ['Production workflow', 'Research, write, voice, edit, review, then schedule. Save reusable source links and caption treatments.']],
    [['hooks-and-scripts.md', 'Short-form script drafts'], ['editing-template.md', 'Captions, audio and pacing'], ['content-queue.csv', 'Channel production queue', 'chart']]);
  project('p-books', 'Amazon AI Books', 'book', 'Outline',
    'An AI-assisted publishing workspace for book research, manuscripts, editorial review and release preparation.',
    'Finish the first book outline',
    ['Choose the first book concept', 'Complete the chapter outline', 'Review the first draft for accuracy and originality', 'Prepare the cover and publishing checklist'],
    [['Publishing brief', 'Use AI to support research and drafting. Review every manuscript, source and illustration before release.'], ['Editorial checklist', 'Check the structure, factual claims, originality, consistency and reading experience. Keep publication details with the title.']],
    [['book-01-outline.md', 'Chapter outline'], ['editorial-checklist.md', 'Manuscript review'], ['cover-brief.md', 'Cover direction']]);
  project('p-photo', 'Photography Business', 'camera', 'Portfolio',
    'A photography studio workspace for inquiries, shoots, client galleries and delivery.',
    'Build the portfolio and define the first packages',
    ['Choose the first portfolio images', 'Define portrait and brand packages', 'Prepare the client inquiry form', 'Build a shoot-to-delivery checklist'],
    [['Studio brief', 'Start with portraits and personal brand sessions. Keep booking, preparation, gallery review and delivery in one workflow.'], ['Client experience', 'Confirm the brief, plan the shoot, share a proof gallery and deliver the selected edits.']],
    [['portfolio-selects', 'Image selection folder', 'folder'], ['client-inquiry.md', 'Session brief'], ['session-packages.md', 'Package drafts']],
    { building: ['b-print', 'Photography Business'], nextRun:'Lister, Fri 7:00 AM',
      agents:[{n:'Builder',role:'Portfolio website',s:'run',task:'Building the photography portfolio and inquiry page',pct:58,steps:7,meta:'Step 4 of 7, review at step 5'}, {n:'Lister',role:'Gallery SEO',s:'sched',when:'Fri 7:00 AM',task:'Prepares gallery titles and image descriptions'}] });
  P['p-helios'].name = 'Project HELIOS';
  P['p-helios'].next = 'Finish the Social pillar';

  /* Project-specific workspaces share the shell's controls and data language. */
  function table(headers, rows) {
    return `<div class="pj-table-wrap"><table class="table pj-content-table"><thead><tr>${headers.map(t => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${rows.map(cells => `<tr>${cells.map(t => `<td>${t}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function workspace(p, hero, work) {
    return `<a class="pj-project-nav" href="#/projects/p-overview">${h.icon('chevron-left', 's14')}Current projects</a>` + head(p) + hero + cols(work, stepsPanel(p) + notesPanel(p) + filesPanel(p));
  }
  function item(title, text, button) {
    return `<div class="item"><div class="t">${esc(title)}</div><p class="s">${esc(text)}</p>${button ? `<div class="act">${button}</div>` : ''}</div>`;
  }
  function details(title, text, action, attrs) {
    return `<div class="pj-detail"><div class="pj-detail-head"><b>${esc(title)}</b>${action ? h.button(action, {size:'sm',attrs}) : ''}</div><p class="t-body muted">${esc(text)}</p></div>`;
  }
  function currentProjects() {
    const section = H.sections.find(s => s.id === 'projects');
    const group = section && section.tree.find(n => n.group && n.label === 'Active');
    return (group ? group.items.filter(n => n.kind === 'project') : ACTIVE.map(id => ({id}))).map(n =>
      P[n.id] || {id:n.id, name:n.label, icon:n.icon || 'folder', status:['Planning','sched'], next:n.desc || 'Set the first milestone', ctx:n.label + '. ' + (n.desc || 'Set the first milestone')});
  }
  function overview() {
    const projects = currentProjects();
    const rows = projects.map(p => {
      const id = p.id;
      return `<a class="pj-project-row" href="#/projects/${id}"><span class="pj-project-icon">${h.icon(p.icon)}</span><span class="pj-project-info"><b>${esc(p.name)}</b><small>${esc(({ 'p-clothing':'Clothing line','p-tutor':'Tutoring service','p-roblox':'Game development','p-drone':'Aerial footage','p-brand':'Public presence','p-faceless':'Short-form content','p-books':'Publishing','p-photo':'Client photography','p-helios':'Personal AI hub' })[id] || 'Personal project')}</small></span><span class="pj-project-stage">${h.pill(p.status[0],p.status[1])}</span><span class="pj-project-next">${esc(p.next)}</span>${h.icon('chevron-right','s14')}</a>`;
    }).join('');
    const focus = ['p-clothing','p-tutor','p-helios'].map(id => item(P[id].name, P[id].next, `<a class="btn sm" href="#/projects/${id}">Open project</a>`)).join('');
    return h.pageHead('Current projects', 'Your businesses, creative work and builds, together in HELIOS.', h.button('Plan my next steps',{variant:'ai',attrs:'data-pj="portfolio-plan"'})) +
      h.panel('Project portfolio', projects.length+' active', readouts([[String(projects.length),'current projects','One workspace for each','lg'],['2','clothing directions','VYCE and Solace'],['10','name concepts','Explore the clothing shortlist'],['1','shared hub','Project HELIOS']]) + `<div class="pj-portfolio">${rows}</div>`, {status:'run'}) +
      cols(h.panel('Next decisions', 'Start here', `<div class="pj-overview-focus">${focus}</div>`,{status:'you'}), h.panel('Connected by HELIOS','',item('One place to keep moving','Each project has its own working view, next steps, notes and files. Ask Helios with the project context already attached.') + item('Previous projects','Your earlier work is still available in Past, including the original calculus tutoring project.'),{status:'none'}));
  }
  function clothing() {
    const p=P['p-clothing'], s=st(), direction=s.direction || '', concept=s.concept || '';
    const names=CONCEPTS.map(([n,t]) => `<button type="button" class="pj-concept" data-pj="concept" data-value="${esc(n)}" aria-pressed="${concept===n}"><b>${esc(n)}</b><small>${esc(t || 'Name concept')}</small><span class="pj-choice" aria-hidden="true">${h.icon(concept===n ? 'check' : 'plus','s14')}</span></button>`).join('');
    const hero=h.panel('Brand direction', direction ? esc(direction)+' selected' : 'Decision open',
      `<div class="pj-identity">${['VYCE','Solace'].map(n=>`<button class="pj-identity-option" type="button" data-pj="direction" data-value="${n}" aria-pressed="${direction===n}"><span class="pj-wordmark">${n}</span><small>${n==='VYCE'?'Sharper streetwear. Statement pieces.':'Quiet essentials. Everyday comfort.'}</small><span class="pj-caption">${direction===n?'Selected direction':'Explore this direction'}</span></button>`).join('')}</div>` +
      `<div class="pj-decision"><p>${direction ? `<b>${esc(direction)}</b> is the working direction. ${concept ? `<b>${esc(concept)}</b> is on your shortlist.` : 'Choose a name concept below.'}` : 'Two directions, one clothing line. Choose a working direction to shape the first capsule.'}</p>${h.button('Compare with Helios',{variant:'ai',size:'sm',attrs:'data-pj="compare"'})}</div>`,{cls:'pj-hero',status:direction?'run':'you'});
    const concepts=h.panel('Names in exploration','10 concepts',`<div class="pj-concepts">${names}</div>`,{foot:concept ? `Current shortlist: <b>${esc(concept)}</b>. Select another concept to compare.` : 'Select a concept to put it on your working shortlist.',status:'none'});
    const capsule=h.panel('First capsule','3 pieces',table(['Piece','Fit / material','Next step'],[
      ['Heavyweight tee','Relaxed, cotton','Request samples'],['Everyday hoodie','Boxy, brushed fleece','Choose weight'],['Studio cap','Unstructured, cotton twill','Explore embroidery']
    ]),{foot:'The collection brief follows the selected brand direction.',status:'off'});
    return workspace(p,hero,concepts+capsule+agentsPanel(p));
  }
  const SESSIONS = [
    ['Mon','26','16:00','Alex M.','Algebra','Linear equations'],['Tue','27','17:00','Jamie K.','Calculus','Limits and continuity'],
    ['Wed','28','16:30','Taylor R.','Study skills','Weekly study plan'],['Thu','29','17:00','Alex M.','Algebra','Practice and review'],['Fri','30','','','','']
  ];
  function tutor() {
    const p=P['p-tutor'], selected=Number.isInteger(st().session)?st().session:1, session=SESSIONS[selected];
    const days=SESSIONS.map(([day,date,time,name,subject],i)=>`<div class="pj-day"><h4>${day} <span class="num">${date}</span></h4>${time ? `<button class="pj-session" type="button" data-pj="session" data-value="${i}" aria-pressed="${selected===i}"><span class="pj-session-time num">${time}</span><b>${name}</b><small>${subject}</small></button>` : '<span class="pj-caption">Open for intake</span>'}</div>`).join('');
    const hero=h.panel('Session planner','Oct 26–30',readouts([['3','students','In the sample roster','lg'],['4','sessions','Planned next week'],['4h','teaching time','One-hour sessions'],['1','open afternoon','Friday intake']])+`<div class="pj-week-grid">${days}</div>`+details(session[3]+' / '+session[4], session[5]+'. Recap the last session, work through examples and finish with independent practice.','Prepare lesson','data-pj="lesson"'),{cls:'pj-hero',status:'run'});
    const roster=h.panel('Learning plans','3 students',table(['Student','Focus','Next milestone'],[['Alex M.','Algebra','Solve multi-step equations'],['Jamie K.','Calculus','Explain a limit in their own words'],['Taylor R.','Study skills','Follow a weekly study plan']]),{status:'none'});
    return workspace(p,hero,roster+h.panel('Service setup','Before the first intake',item('A clear first session','Start with the student’s goals and a short diagnostic. Use the result to agree on the next four lessons.')+item('Availability and packages','Define a weekly schedule and lesson packages before opening intake.'),{status:'off'})+agentsPanel(p));
  }
  function board(lanes, cards, action) {
    return `<div class="pj-board">${lanes.map((lane,i)=>`<div class="pj-lane"><h4>${esc(lane)}</h4><span class="pj-lane-meta num">${cards.filter(c=>c.stage===i).length} ${action==='game'?'games':'items'}</span>${cards.filter(c=>c.stage===i).map(c=>`<button type="button" class="pj-work-card" data-pj="${action}" data-value="${esc(c.id)}" aria-pressed="${(st()[action] || (action==='game'?'obby':''))===c.id}"><small class="pj-card-type">${esc(c.type)}</small><b>${esc(c.name)}</b><p>${esc(c.desc)}</p><span class="pj-card-foot">${esc(c.next)}</span></button>`).join('')}${!cards.some(c=>c.stage===i)?'<p class="pj-caption">Nothing here yet</p>':''}</div>`).join('')}</div>`;
  }
  const GAMES=[
    {id:'tycoon',stage:0,name:'Neighborhood tycoon',type:'Tycoon concept',desc:'Build a small business, reinvest and expand.',next:'Define the first upgrade'},
    {id:'obby',stage:1,name:'Checkpoint rush',type:'Obby prototype',desc:'Short stages, clear checkpoints, one more try.',next:'Core loop in progress'},
    {id:'hangout',stage:2,name:'After-school hangout',type:'Social prototype',desc:'A small shared space with activities.',next:'Collect first-session feedback'}
  ];
  function roblox() {
    const p=P['p-roblox'], selected=GAMES.find(g=>g.id===st().game)||GAMES[1], tested=!!(st().playtests||{})[selected.id];
    const hero=h.panel('Development board','From idea to playable',readouts([['3','game concepts','One loop at a time','lg'],['1','in development','Checkpoint rush'],['1','ready for feedback','After-school hangout'],['0','published games','First release ahead']])+board(['Concept','Building','Playtest','Live'],GAMES,'game')+details(selected.name,selected.desc+' Next: '+selected.next.toLowerCase()+'.','Plan playtest','data-pj="playtest-plan"'),{cls:'pj-hero',status:'run'});
    const play=h.panel('Next playtest',tested?'Notes saved':'Feedback to collect',item('First five minutes','Can a new player understand the objective without help? Watch the tutorial, first reward and restart loop.',h.button(tested?'Review playtest notes':'Save playtest notes',{size:'sm',attrs:'data-pj="playtest-notes"'})),{status:tested?'ok':'off'});
    return workspace(p,hero,play+h.panel('Release checklist','First public build',h.checklist([['Core loop works from start to finish',true],['Tutorial tested with a new player',false],['Save and rejoin flow reviewed',false],['Thumbnail and description ready',false]].map(([t,d],i)=>[t,('release:'+i) in st().checks?st().checks['release:'+i]:d])).replace('class="checklist"','class="checklist" data-pj-list="release"'),{status:'off'})+agentsPanel(p));
  }
  function drone() {
    const p=P['p-drone'], ready=!!st().flightReady;
    const hero=h.panel('Next flight','Practice session',readouts([['3','planned shots','Reveal, orbit, tracking','lg'],['2','batteries','Charge before departure'],['25m','session plan','Includes setup and review'],[ready?'Ready':'4 checks','preflight','Equipment preparation']])+`<div class="pj-mission">${[['eye','Slow reveal','Rise slowly to reveal the scene'],['reticle','Controlled orbit','Keep the subject centered'],['video','Steady tracking','Match a slow walking pace']].map(([ic,t,d])=>`<div class="pj-mission-step">${h.icon(ic)}<b>${t}</b><small>${d}</small></div>`).join('')}</div>`,{cls:'pj-hero',status:ready?'ok':'off'});
    const gear=h.panel('Preflight','Equipment and location',`<div class="pj-gear">${[['bolt','Batteries','Charged and seated'],['database','Memory card','Space checked'],['location','Flight area','Area and conditions reviewed'],['home','Return to home','Set and confirmed']].map(([ic,t,d],i)=>`<label class="pj-gear-row">${h.icon(ic,'s16')}<span><b>${t}</b><small>${d}</small></span><input type="checkbox" data-pj-preflight="${i}" aria-label="${t}"${(st().preflight||{})[i]?' checked':''}></label>`).join('')}</div><div class="pj-decision"><p>${ready?'All equipment checks are complete. Review the location before flying.':'Complete the four checks to prepare the session.'}</p>${h.button('Prepare flight log',{size:'sm',attrs:'data-pj="flight-log"'})}</div>`,{status:ready?'ok':'off'});
    const log=h.panel('Flight log','Recent practice',table(['Session','Focus','Footage'],[['Oct 18','Smooth motion','12 clips to review'],['Oct 11','Framing and exposure','8 clips organized']]),{status:'none'});
    return workspace(p,hero,gear+log+agentsPanel(p));
  }
  const BRAND_CONTENT=[['Build-in-public update','Building','Draft'],['What tutoring taught me','Learning','Outline'],['A week of creative work','Creative work','Idea']];
  function brand() {
    const p=P['p-brand'];
    const channels=[['Instagram','12','posts planned',40],['YouTube','3','video ideas',20],['LinkedIn','4','draft updates',30]];
    const hero=h.panel('Public presence','Voice and consistency',`<div class="pj-channel-grid">${channels.map(([n,v,l,pct])=>`<div class="pj-channel"><h4>${n}</h4><strong class="num">${v}</strong><small>${l}</small>${h.progress(pct,{size:'sm',label:n+' content preparation'})}</div>`).join('')}</div>`+details('Build. Learn. Share.','Document the work behind your projects. Turn useful lessons and finished work into a consistent public presence.','Draft positioning','data-pj="positioning"'),{cls:'pj-hero',status:'run'});
    const queue=h.panel('Content plan','3 starting pieces',table(['Piece','Pillar','Stage'],BRAND_CONTENT.map(([t,c,s])=>[t,c,h.pill(s,'sched')])),{head:h.button('Add idea',{size:'sm',attrs:'data-pj="add-brand-idea"'})});
    const ideas=(st().brandIdeas||[]).map(t=>item(t,'Added to the content backlog')).join('');
    return workspace(p,hero,queue+(ideas?h.panel('Idea backlog',`${st().brandIdeas.length} ideas`,ideas,{status:'none'}):'')+h.panel('Voice guide','Three principles',item('Show the process','Share the decision, experiment or lesson behind the result.')+item('Be specific','Use a real example from a project you are working on.')+item('Make it useful','Give the reader one idea they can put to work.'),{status:'none'})+agentsPanel(p));
  }
  const CONTENT=[
    {id:'hook',stage:0,name:'The first three seconds',type:'Faceless Reels',desc:'Test a direct hook against a question.',next:'Write two openings'},
    {id:'story',stage:1,name:'One idea, one story',type:'Faceless Instagram',desc:'A short narrated story with simple captions.',next:'Voice draft ready'},
    {id:'loop',stage:2,name:'A loop worth watching',type:'Faceless Reels',desc:'Match the final frame to the opening.',next:'Caption pass'},
    {id:'carousel',stage:3,name:'Save this for later',type:'Faceless Instagram',desc:'A useful visual breakdown of one topic.',next:'Review before scheduling'}
  ];
  function faceless() {
    const p=P['p-faceless'], platform=st().platform||'All channels', list=CONTENT.filter(c=>platform==='All channels'||c.type===platform), selected=CONTENT.find(c=>c.id===st().content);
    const switcher=`<div class="seg pj-platform-switch" role="group" aria-label="Content channel">${['All channels','Faceless Reels','Faceless Instagram'].map(n=>`<button type="button" class="${platform===n?'active':''}" data-pj="platform" data-value="${n}" aria-pressed="${platform===n}">${n}</button>`).join('')}</div>`;
    const hero=h.panel('Production queue',`${list.length} pieces`,switcher+board(['Script','Voice','Edit','Review'],list,'content')+(selected&&list.includes(selected)?details(selected.name,selected.desc,'Draft next step','data-pj="content-next"'):''),{cls:'pj-hero',status:'run'});
    const channelPanel=h.panel('Channel briefs','2 channels',item('Faceless Reels','Short videos built around a strong opening, clear narration and tight pacing.')+item('Faceless Instagram','A consistent visual identity across short videos, carousels and captioned posts.'),{status:'none'});
    return workspace(p,hero,channelPanel+h.panel('Batch workflow','Keep production moving',item('Research once, adapt with care','Keep source notes with the script, adapt the pacing for each channel and review captions before scheduling.',h.button('Plan the next batch',{variant:'ai',size:'sm',attrs:'data-pj="batch"'})),{status:'off'})+agentsPanel(p));
  }
  const BOOKS=[['First title','Practical guide',1,'Outline'],['Second title','Guided journal',0,'Research'],['Third title','Short story collection',0,'Research']];
  function books() {
    const p=P['p-books'], selected=Number.isInteger(st().book)?st().book:0, book=BOOKS[selected];
    const hero=h.panel('Publishing desk',book[0],readouts([['3','book concepts','In the title pipeline','lg'],['1','outline in progress','First title'],['0','published','Editorial review comes first'],['6','release stages','Research through publishing']])+`<div class="pj-book-strip">${['Research','Outline','Draft','Edit','Design','Publish'].map((t,i)=>`<div class="pj-book-step ${i<book[2]?'done':i===book[2]?'now':''}"><b>${t}</b><small>${i<book[2]?'Complete':i===book[2]?'In progress':'Upcoming'}</small></div>`).join('')}</div>`+details(book[0]+' / '+book[1],'Keep the outline, manuscript, editorial notes and cover brief together. The current stage is '+book[3].toLowerCase()+'.','Work on this title','data-pj="book-next"'),{cls:'pj-hero',status:'run'});
    const catalog=h.panel('Title pipeline','3 concepts',table(['Title','Format','Stage',''],BOOKS.map(([t,f,,stage],i)=>[t,f,h.pill(stage,i===selected?'run':'sched'),h.button(i===selected?'Selected':'Open title',{size:'sm',attrs:`data-pj="book" data-value="${i}" aria-pressed="${i===selected}"`})])),{status:'none'});
    return workspace(p,hero,catalog+h.panel('Editorial review','Before publication',item('Structure and usefulness','Read for clarity, repetition and a coherent chapter sequence.')+item('Accuracy and originality','Check sources, claims and rights for the full manuscript and artwork.')+item('Final reading pass','Proofread the formatted edition and inspect every page before release.'),{status:'off'})+agentsPanel(p));
  }
  const PACKAGES=[['Portraits','60 min','One person, one location'],['Personal brand','90 min','Portraits and working scenes'],['Product','Half day','A small product collection']];
  function photo() {
    const p=P['p-photo'], pack=st().photoPackage||'Portraits';
    const hero=h.panel('Studio planner','Inquiries to delivery',readouts([['3','sample inquiries','In the booking pipeline','lg'],['1','shoot planned','Portfolio session'],['2','galleries','In selection and editing'],['3','package drafts','Choose a starting offer']])+`<div class="pj-package-options" role="group" aria-label="Photography package">${PACKAGES.map(([n,d,t])=>`<button class="pj-package" type="button" data-pj="package" data-value="${n}" aria-pressed="${pack===n}"><b>${n}</b><span class="num">${d}</span><small>${t}</small></button>`).join('')}</div>`+details(pack+' session',PACKAGES.find(x=>x[0]===pack)[2]+'. Prepare the client brief, shot list and delivery plan.','Prepare shoot brief','data-pj="shoot"'),{cls:'pj-hero',status:'run'});
    const bookings=h.panel('Booking pipeline','Next sessions',`<div class="rows">${[['26','Oct','Portfolio portraits','Planning','Confirm location'],['28','Oct','Personal brand session','Inquiry','Review the client brief'],['30','Oct','Product collection','Inquiry','Confirm the shot list']].map(([d,m,n,status,next])=>`<button class="row pj-booking" type="button" data-pj="booking" data-title="${n}"><span class="pj-booking-date"><b class="num">${d}</b><small>${m}</small></span><span class="row-main"><span class="row-title">${n}</span><span class="row-meta">${next}</span></span><span class="row-trail">${h.pill(status,status==='Planning'?'run':'sched')}</span></button>`).join('')}</div>`,{status:'none'});
    const galleries=h.panel('Client galleries','Delivery workflow',table(['Gallery','Stage','Next step'],[['Portrait selects','Selection','Choose the final images'],['Brand story','Editing','Color and retouch pass']]),{foot:'Brief, shoot, select, edit, deliver.'});
    return workspace(p,hero,bookings+galleries+agentsPanel(p));
  }

  function workingAgents() {
    const paused = (H.state.agents || {}).paused || {};
    return ['scout','ledger','builder','recruiter','librarian'].concat(cmd().mcpApproved ? ['sync'] : []).filter(id=>!paused[id]).length;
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
        ['13', 'agents built', workingAgents()+' working right now', '', '13 agents across 5 buildings in Agent city, '+workingAgents()+' working right now']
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

    const isTerms = id === 'p-tutor-past';
    const ledger = h.panel(isTerms ? 'By semester' : 'The numbers', '', `<table class="table pj-table"><tbody>${
      p.ledger.map(([k, v]) => `<tr tabindex="0"${h.ai(k + ': ' + (v < 0 ? 'minus ' : '') + '$' + Math.abs(v).toLocaleString('en-US') + '\n' + p.name, 'metric')}><td>${k}</td><td class="r">${h.money(v, { cents: false })}</td></tr>`).join('') +
      `<tr class="pj-total" tabindex="0"${h.ai(`${isTerms ? 'Total' : 'Net profit'}: $${total.toLocaleString('en-US')}\n${p.name}, ${p.span}`, 'metric')}><td>${isTerms ? 'Total' : 'Net profit'}</td><td class="r">${h.money(total, { cents: false })}</td></tr>`
    }</tbody></table>`, { status: 'none' });

    return head(p, h.button('Ask Helios what to reuse', { variant: 'ai', glyph: true, attrs: 'data-pj="reuse"' })) +
      hero + cols(retro, ledger + notesPanel(Object.assign({ name: p.name }, { notes: p.notes })));
  }

  /* State is shared across rerenders within this static prototype. */
  function mount(el, ctx) {
    const p=P[ctx.page];
    function refresh(control) {
      const keys=['data-pj','data-value','data-pj-preflight'], saved=control&&keys.filter(k=>control.hasAttribute(k)).map(k=>[k,control.getAttribute(k)]);
      H.rerender();
      if (saved && saved.length) {
        const candidates=document.querySelectorAll('.sec-projects button, .sec-projects input');
        const match=[...candidates].find(n=>saved.every(([k,v])=>n.getAttribute(k)===v));
        if(match) match.focus({preventScroll:true});
      }
    }
    function projectContext() {
      if (!p) return currentProjects().map(project=>project.ctx).join('\n');
      const s = st(), extra = [];
      if (p.id === 'p-clothing') extra.push('Working direction: '+(s.direction||'undecided')+'. Shortlist: '+(s.concept||'none')+'.');
      if (p.id === 'p-tutor') {const session=SESSIONS[Number.isInteger(s.session)?s.session:1];extra.push('Selected session: '+session[3]+', '+session[4]+', '+session[5]+'.');}
      if (p.id === 'p-roblox') {const game=GAMES.find(g=>g.id===s.game)||GAMES[1];extra.push('Selected game: '+game.name+'. '+game.desc);}
      if (p.id === 'p-drone') extra.push('Preflight checks complete: '+Object.values(s.preflight||{}).filter(Boolean).length+' of 4.');
      if (p.id === 'p-brand' && s.brandIdeas) extra.push('Saved ideas: '+s.brandIdeas.join('; '));
      if (p.id === 'p-faceless') extra.push('Selected channel: '+(s.platform||'All channels')+'.');
      if (p.id === 'p-books') {const book=BOOKS[Number.isInteger(s.book)?s.book:0];extra.push('Selected title: '+book[0]+', '+book[1]+', '+book[3]+'.');}
      if (p.id === 'p-photo') extra.push('Selected package: '+(s.photoPackage||'Portraits')+'.');
      if (p.steps) extra.push('Open next steps: '+p.steps.filter(([t,d],i)=>!(p.id+':'+i in s.checks?s.checks[p.id+':'+i]:d)).map(([t])=>t).join('; '));
      return p.ctx+'\n'+extra.join('\n');
    }
    function ask(prompt, context) {
      H.panel.ask(prompt,{title:p?p.name:'Current projects',context:context||projectContext()});
    }
    function preview(title,text) {
      H.openDialog({title,text:esc(text),fields:'',submit:'Done',onSubmit:()=>true});
    }
    const onClick=e=>{
      const b=e.target.closest('[data-pj]');
      if(!b || !el.contains(b)) return;
      const act=b.dataset.pj, value=b.dataset.value, title=b.dataset.title, s=st();
      if(act==='portfolio-plan') ask('Help me choose the next concrete step across my current projects.');
      else if(act==='direction' || act==='concept') {s[act]=s[act]===value?'':value;s.checks['p-clothing:'+(act==='direction'?0:1)]=!!s[act];refresh(b);}
      else if(['session','book'].includes(act)) {s[act]=Number(value); refresh(b);}
      else if(['game','content','package','platform'].includes(act)) {s[act==='package'?'photoPackage':act]=value; if(act==='platform') s.content=''; refresh(b);}
      else if(act==='compare') ask('Compare VYCE and Solace as directions for the clothing line. Consider the name concepts and help me choose a cohesive first capsule.',p.ctx+'\nName concepts: '+CONCEPTS.map(c=>c.join(' / ')).join(', ')+'. Working direction: '+(s.direction||'undecided')+'. Shortlist: '+(s.concept||'none')+'.');
      else if(act==='lesson') {const session=SESSIONS[Number.isInteger(s.session)?s.session:1]; ask('Prepare a one-hour '+session[4]+' lesson for '+session[3]+', focused on '+session[5]+'.');}
      else if(act==='playtest-plan') {const game=GAMES.find(g=>g.id===s.game)||GAMES[1]; ask('Plan a small first-time-player playtest for '+game.name+'. Focus on '+game.desc);}
      else if(act==='playtest-notes') {const game=GAMES.find(g=>g.id===s.game)||GAMES[1];H.openDialog({title:game.name+' / Playtest notes',text:'Record what a new player understood and where they got stuck.',fields:`<label class="field"><span>Observations</span><textarea class="input" name="notes" rows="5" required>${esc((s.playtests||{})[game.id]||'')}</textarea></label>`,submit:'Save notes',onSubmit:form=>{const value=form.elements.notes.value.trim();if(!value)return 'Add an observation before saving.';(s.playtests||(s.playtests={}))[game.id]=value;H.toast('Saved playtest notes');refresh(b);return true;}});}
      else if(act==='flight-log') preview('Next flight log','Practice session: slow reveal, controlled orbit and steady tracking. Preflight: '+Object.values(s.preflight||{}).filter(Boolean).length+' of 4 checks complete. Add footage notes after the session.');
      else if(act==='positioning') ask('Help draft a clear one-sentence positioning statement for my personal brand, grounded in my current projects.');
      else if(act==='add-brand-idea') H.openDialog({title:'Add content idea',text:'Save a topic for your Personal Brand content plan.',fields:'<label class="field"><span>Idea</span><input class="input" name="idea" autocomplete="off" placeholder="What do you want to share?" required maxlength="140"></label>',submit:'Add idea',onSubmit:form=>{const value=form.elements.idea.value.trim();if(!value)return 'Enter a content idea.';(s.brandIdeas||(s.brandIdeas=[])).push(value);H.toast('Added content idea');refresh(b);return true;}});
      else if(act==='content-next') {const content=CONTENT.find(c=>c.id===s.content);if(content)ask('Draft the next production step for “'+content.name+'” on '+content.type+'. '+content.desc);}
      else if(act==='batch') ask('Plan a small weekly batch for Faceless Reels and Faceless Instagram, with research, hooks, scripts, voice, edit and review steps.');
      else if(act==='book-next') {const book=BOOKS[Number.isInteger(s.book)?s.book:0];ask('Help move '+book[0]+', a '+book[1].toLowerCase()+', through the '+book[3].toLowerCase()+' stage.');}
      else if(act==='shoot') ask('Prepare a client brief and shot list for a '+(s.photoPackage||'Portraits').toLowerCase()+' photography session.');
      else if(act==='booking') ask('Help prepare the photography booking: '+title+'.');
      else if(act==='hand') ask('Take the next steps on '+p.name+' and tell me what you need from me.');
      else if(act==='next') ask('What should I do next on '+p.name+'?');
      else if(act==='reuse') ask('What from '+p.name+' should I reuse in my current projects?');
      else if(act==='vault') preview(p.name+' / Vault notes',p.notes.map(n=>n[0]+': '+(n[2]||n[1])).join('\n\n'));
      else if(act==='note') {const note=p.notes.find(n=>n[0]===title);preview(title,note?(note[2]||note[1]):p.ctx);}
      else if(act==='file') {const file=p.files.find(f=>f[0]===title);preview(title,file?file[2]+' / '+p.name:p.ctx);}
      else if(act==='chat') H.navigate('command','chat-print');
      else if(act==='city') H.navigate('agents','city');
      else if(act==='suggest') ask('Suggest an agent that could help with '+p.name+'.');
      else if(act==='approve') {cmd().mcpApproved=true;H.toast('Approved. Sync is installing the Google Calendar MCP in Cursor',{action:{label:'Undo',run:()=>{cmd().mcpApproved=false;H.rerender();}}});refresh(b);}
    };
    const onChange=e=>{
      const control=e.target;
      if(control.matches('[data-pj-preflight]')) {
        const s=st();(s.preflight||(s.preflight={}))[control.dataset.pjPreflight]=control.checked;
        s.flightReady=[0,1,2,3].every(i=>s.preflight[i]);refresh(control);return;
      }
      const list=control.closest('[data-pj-list]');
      if(list&&control.matches('input[type=checkbox]')) {
        const index=[...list.querySelectorAll('input')].indexOf(control);
        st().checks['release:'+index]=control.checked;return;
      }
      const box=control.closest('.pj-checks input[type=checkbox]');
      if(!box)return;
      const wrap=box.closest('[data-pj-checks]'),i=[...wrap.querySelectorAll('input[type=checkbox]')].indexOf(box);
      st().checks[wrap.dataset.pjChecks+':'+i]=box.checked;
      const ro=wrap.closest('.mfd').querySelector('.mfd-head .ro');
      if(ro)ro.textContent=wrap.querySelectorAll('input:not(:checked)').length+' open';
    };
    el.addEventListener('click',onClick);el.addEventListener('change',onChange);
    return()=>{el.removeEventListener('click',onClick);el.removeEventListener('change',onChange);};
  }
  const view=render=>({render,mount});
  H.addViews('projects',{
    'p-overview':view(overview),'p-clothing':view(clothing),'p-tutor':view(tutor),
    'p-roblox':view(roblox),'p-drone':view(drone),'p-brand':view(brand),
    'p-faceless':view(faceless),'p-books':view(books),'p-photo':view(photo),
    'p-helios':view(()=>`<a class="pj-project-nav" href="#/projects/p-overview">${h.icon('chevron-left','s14')}Current projects</a>`+helios()),
    'p-resale':view(()=>past('p-resale')),'p-tutor-past':view(()=>past('p-tutor-past'))
  });
})();
