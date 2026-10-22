/* Agent city: City view, the five buildings, Live activity and Schedules.
   Views only; the shell owns the frame, the panel, the orb and right-click assist.
   Sample clock: Tuesday, October 20, 2026 at 9:52 AM; it runs on in real time while a page is open.
   Canon (DESIGN.md section 8): working Scout, Ledger, Builder, Recruiter and Librarian; Sync waits on you;
   Sketch, Lister, Tailor, Reader, Scribe, Herald and Triage are scheduled. Recruiter's board count and the
   Calendar MCP approval are shared with Command center (Helios.state.command). */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ai = h.ai;
  const DEF = { paused: {}, filter: 'all', who: 'all', notes: 214, brands: 9, cursor: {}, hold: false };
  const S = () => { const s = H.state.agents || (H.state.agents = {}); for (const k in DEF) if (!(k in s)) s[k] = typeof DEF[k] === 'object' && DEF[k] ? (Array.isArray(DEF[k]) ? [] : {}) : DEF[k];
    /* the feed opens on Recruiter's latest board count; progress ticks update that row instead of stacking */
    if (!s.live) s.live = [{ d: 'Today', t: '9:50 AM', id: 'recruiter', x: `Scanned board ${boards()} of 40. ${matches()} postings match so far`, k: 'run', bump: 'boards' }];
    return s; };
  const CMD = () => H.state.command || (H.state.command = {});
  const boards = () => (CMD().boards == null ? 12 : CMD().boards);
  const matches = () => 37 + boards() - 12;
  const approved = () => !!CMD().mcpApproved;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const T0 = Date.now(), NOW0 = 592; /* 9:52 AM in minutes after midnight */
  const nowMin = () => NOW0 + Math.floor((Date.now() - T0) / 60000);
  const fm = (m) => { const d = ((m % 1440) + 1440) % 1440, hh = Math.floor(d / 60); return `${hh % 12 || 12}:${String(d % 60).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`; };
  const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
  const lc = (t) => t.charAt(0).toLowerCase() + t.slice(1);

  /* ---------- buildings ---------- */
  const B = {
    'b-clothing': { name: 'Clothing line', agents: ['scout', 'ledger', 'sketch'], link: ['Open Clothing line', '#/projects/p-clothing'],
      about: 'Pace Club, the running apparel line. Launch is Mar 14, 2027.' },
    'b-print': { name: 'Print shop', agents: ['builder', 'lister'], link: ['Open Print shop', '#/projects/p-print'],
      about: 'The Etsy store of trail-map prints: $640 and 23 orders this month.' },
    'b-career': { name: 'Career office', agents: ['recruiter', 'tailor'], link: ['Open Career', '#/pillars/professional%3ACareer'],
      about: 'Summer 2027 internships: 11 roles in play and one offer to answer by Nov 6.' },
    'b-research': { name: 'Research lab', agents: ['reader', 'scribe'], link: ['Open Research', '#/pillars/professional%3AResearch'],
      about: 'The lactate threshold paper with Dr. Ana Reyes, draft due Nov 15.' },
    'b-hq': { name: 'Helios HQ', agents: ['herald', 'librarian', 'sync', 'triage'], link: ['Open the Helios project', '#/projects/p-helios'],
      about: 'The agents that keep Helios itself running: the briefing, the vault, tool configs and the inbox.' }
  };
  const ORDER = ['b-clothing', 'b-print', 'b-career', 'b-research', 'b-hq'];

  /* ---------- agents. s: run (working), need (waiting on you), sched (scheduled).
     since: start, in minutes after midnight. grp: Schedules group (always, sched, ask). last: [when, result] ---------- */
  const A = {
    scout: { n: 'Scout', b: 'b-clothing', role: 'Market research', s: 'run', tool: 'Claude Code', pct: 64, read: '64%', since: 485,
      task: 'Comparing price ladders across 14 running brands', meta: '9 of 14 brands priced',
      cadence: 'Every Monday at 4:00 PM, and when you ask', grp: 'sched', next: 'Mon 4:00 PM',
      last: ['Mon 4:40 PM', 'Weekly market scan, 3 new brands to watch'], uses: 'obsidian-notes, web search' },
    ledger: { n: 'Ledger', b: 'b-clothing', role: 'Supplier quotes', s: 'run', tool: 'OpenCode', pct: 60, steps: 5, read: '3 of 5', since: 450,
      task: 'Collecting quotes for 150 Tempo singlets', meta: '3 of 5 quotes back, 2 due Oct 31',
      cadence: 'Every hour, 8:00 AM to 10:00 PM', grp: 'sched', next: '10:00 AM',
      last: ['8:12 AM', 'Atlas Knit quoted $14.20 a singlet'], uses: 'Gmail, obsidian-notes' },
    sketch: { n: 'Sketch', b: 'b-clothing', role: 'Mockup designs', s: 'sched', tool: 'Claude Code', read: 'Thu 9:00 PM',
      task: 'Draws the last 3 of 9 Pace Club mockups', cadence: 'Every Thursday at 9:00 PM', grp: 'sched', next: 'Thu 9:00 PM',
      last: ['Fri 12:40 AM', 'Drew the crew tee mockup v3'], uses: 'frontend-design, Mac Studio files' },
    builder: { n: 'Builder', b: 'b-print', role: 'Landing page', s: 'run', tool: 'Claude Code', pct: 58, steps: 7, read: '58%', since: 554,
      task: 'Building the print shop landing page', meta: 'Step 4 of 7, the product grid',
      cadence: 'When you approve a job', grp: 'ask', next: 'Your review at step 5',
      last: ['Thu 3:10 PM', 'Fixed the cart on mobile'], uses: 'frontend-design, GitHub' },
    lister: { n: 'Lister', b: 'b-print', role: 'Listing SEO', s: 'sched', tool: 'OpenCode', read: 'Fri 7:00 AM', warn: true,
      task: 'Refreshes titles and tags on 12 listings, then retries Saturday’s photo upload', cadence: 'Every Friday at 7:00 AM', grp: 'sched', next: 'Fri 7:00 AM',
      last: ['Sat 7:20 PM', 'Photo upload stopped at 9 of 23'], uses: 'etsy-listing-seo' },
    recruiter: { n: 'Recruiter', b: 'b-career', role: 'Internship search', s: 'run', tool: 'Codex', read: '30%', since: 570,
      task: 'Scanning 40 job boards for summer 2027 roles', cadence: 'Every night at 1:00 AM, and when you ask', grp: 'sched', next: '1:00 AM',
      last: ['1:00 AM', 'Found 4 new internship postings'], uses: 'Gmail, Obsidian vault' },
    tailor: { n: 'Tailor', b: 'b-career', role: 'Resume tailoring', s: 'sched', tool: 'Codex', read: '11:00 AM',
      task: 'Fits your resume to each posting you approve', cadence: 'After you approve a posting', grp: 'ask', next: '11:00 AM, after your review',
      last: ['9:40 AM', 'Matched your resume to 3 drafts'], uses: 'resume-tailor, docx, pdf' },
    reader: { n: 'Reader', b: 'b-research', role: 'Paper digests', s: 'sched', tool: 'Helios General 235B', read: '2:00 AM',
      task: 'Builds the daily arXiv and PubMed digest for the lactate threshold paper', cadence: 'Every night at 2:00 AM, digest at 6:00 AM', grp: 'sched', next: '2:00 AM',
      last: ['6:00 AM', 'Picked 3 papers from 186 abstracts'], uses: 'Offline library, obsidian-notes' },
    scribe: { n: 'Scribe', b: 'b-research', role: 'Paper drafting', s: 'sched', tool: 'Claude Code', read: '9:00 PM',
      task: 'Drafts the Results section, 1,980 of 3,000 words', cadence: 'Weeknights at 9:00 PM until Nov 15', grp: 'sched', next: '9:00 PM',
      last: ['Mon 9:48 PM', 'Added 640 words to Results'], uses: 'docx, Obsidian vault' },
    herald: { n: 'Herald', b: 'b-hq', role: 'Briefing', s: 'sched', tool: 'Helios General 235B', read: '5:30 AM',
      task: 'Writes the morning briefing', cadence: 'Every day at 5:30 AM, weekly review on Sundays', grp: 'sched', next: '5:30 AM',
      last: ['5:33 AM', 'Wrote today’s briefing in 3 minutes'], uses: 'Google Calendar, Gmail, Obsidian vault' },
    librarian: { n: 'Librarian', b: 'b-hq', role: 'Vault', s: 'run', tool: 'Helios General 235B', read: '214 filed', always: true,
      task: 'Filing and linking notes in the Obsidian vault', cadence: 'Always on', grp: 'always', next: 'Always on',
      last: ['9:36 AM', 'Filed Ledger’s quote sheet'], uses: 'obsidian-notes, Obsidian vault' },
    sync: { n: 'Sync', b: 'b-hq', role: 'Configs', s: 'need', tool: 'Helios Coder 80B', read: 'Needs you', since: 562,
      task: 'Wants to install the Google Calendar MCP in Cursor', cadence: 'Every day at 8:00 AM', grp: 'sched', next: 'Wed 8:00 AM',
      last: ['8:00 AM', 'Found 3 differences across 5 coding tools'], uses: 'Tool hub, 5 coding tools' },
    triage: { n: 'Triage', b: 'b-hq', role: 'Inbox', s: 'sched', tool: 'Helios General 235B', read: '10:00 AM',
      task: 'Sorts new mail and flags what needs a reply', cadence: 'Every 15 minutes', grp: 'sched', next: '10:00 AM',
      last: ['9:45 AM', 'Sorted 12 emails, 2 need replies'], uses: 'Gmail' }
  };
  const IDS = Object.keys(A);

  /* live view of an agent: the shared board count, the Calendar MCP approval and pauses change it */
  function ag(id) {
    const a = Object.assign({ id }, A[id]);
    if (id === 'recruiter') { a.pct = Math.round(boards() / 40 * 100); a.read = a.pct + '%'; a.meta = `${boards()} of 40 boards, ${matches()} postings match so far`; }
    if (id === 'scout') { a.pct = Math.round(S().brands / 14 * 100); a.read = a.pct + '%'; a.meta = `${S().brands} of 14 brands priced`; }
    if (id === 'librarian') { a.read = S().notes + ' filed'; a.task = `Filing and linking notes in the Obsidian vault, ${S().notes} so far today`;
      a.meta = `Filed today, most recently to ${S().notes > 214 ? NOTES[(S().notes - 1) % NOTES.length][1] : 'Pace Club'}`; }
    if (id === 'sync' && approved()) Object.assign(a, { s: 'run', read: 'Installing', task: 'Installing the Google Calendar MCP in Cursor, approved by you' });
    if (S().paused[id]) { a.paused = true; a.s = 'off'; a.read = 'Paused'; }
    return a;
  }
  const INI = { Scout: 'St', Scribe: 'Sb', Sketch: 'Sk', Reader: 'Rd', Recruiter: 'Rc', Lister: 'Ls', Librarian: 'Lb', Ledger: 'Lg' };
  const ini = (n) => INI[n] || n.slice(0, 2);
  const tone = (s) => (s === 'run' ? 'arc' : s === 'need' ? 'ember' : '');
  const dotFor = (a) => (a.s === 'run' ? 'run' : a.s === 'need' ? 'need' : 'off');
  const word = (n) => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen'][n] || String(n);
  const stWord = (a) => (a.s === 'run' ? 'working' : a.s === 'need' ? 'waiting on you' : a.s === 'off' ? 'paused' : 'scheduled');
  const pillFor = (a) => a.s === 'run' ? h.pill('Working', 'run') : a.s === 'need' ? h.pill('Needs you', 'need') : a.s === 'off' ? h.pill('Paused', 'sched') : h.pill('Scheduled', 'sched');
  const aiAgent = (a) => ai(`${a.n}\n${a.role} agent in the ${B[a.b].name} building, running in ${a.tool}. ${a.paused ? 'Paused. ' : ''}${a.task}.` +
    `${a.pct != null && a.s === 'run' ? ' ' + a.pct + '% done.' : ''} Last: ${a.last[1]}, ${a.last[0]}.`, 'agent');
  function counts() {
    const all = IDS.map(ag);
    return { w: all.filter(a => a.s === 'run').length, q: all.filter(a => a.s === 'need').length, n: all.filter(a => a.s === 'sched').length, p: all.filter(a => a.s === 'off').length };
  }
  /* a building says "Needs you" while one of its agents waits on you, or Recruiter's drafts wait for review */
  function bStatus(bid) {
    const list = B[bid].agents.map(ag), w = list.filter(a => a.s === 'run').length;
    if (list.some(a => a.s === 'need') || (bid === 'b-career' && !S().reviewed && !S().paused.recruiter)) return ['Needs you', 'need'];
    if (w) return [`${w} working`, 'run'];
    if (list.every(a => a.s === 'off')) return ['Paused', ''];
    return [bid === 'b-research' ? 'Quiet until 9:00 PM' : 'Quiet', ''];
  }

  const bDesc = (bid) => { const b = B[bid]; return `${b.name} building\n${b.agents.length} agents: ${b.agents.map(id => { const a = ag(id); return a.n + ' ' + stWord(a); }).join(', ')}. ${b.about}`; };

  /* ---------- the log: newest first. d: day, t: time, k: run | done | need | warn | hand, to/rx: who got a handoff and what they logged ---------- */
  const LOG = [
    ['Today', '9:47 AM', 'scout', 'Added Daybreak Run to the price ladder, 9 of 14 brands', 'run'],
    ['Today', '9:45 AM', 'triage', 'Sorted 12 emails. Chris Novak and Dr. Reyes need replies', 'done'],
    ['Today', '9:41 AM', 'builder', 'Changed the product grid to 3 columns on desktop', 'run'],
    ['Today', '9:40 AM', 'recruiter', 'Drafted 3 applications for your review: Fathom, Brightline and Northbeam', 'need'],
    ['Today', '9:40 AM', 'tailor', 'Matched your resume to Recruiter’s 3 drafts', 'done'],
    ['Today', '9:36 AM', 'ledger', 'Handed the quote sheet to Librarian', 'hand', 'librarian', 'Filed Ledger’s quote sheet under Pace Club'],
    ['Today', '9:31 AM', 'builder', 'Finished step 3, the copy, from your best-selling listings', 'done'],
    ['Today', '9:30 AM', 'recruiter', 'Started the internship search in Codex', 'run'],
    ['Today', '9:30 AM', 'triage', 'Sorted 3 emails, nothing urgent', 'done'],
    ['Today', '9:22 AM', 'sync', 'Asked to install the Google Calendar MCP in Cursor', 'need'],
    ['Today', '9:14 AM', 'builder', 'Started the landing page build in Claude Code, approved by you', 'run'],
    ['Today', '9:02 AM', 'scout', 'Pulled Northpace’s fall prices', 'run'],
    ['Today', '8:40 AM', 'scout', 'Handed the first price ladder to Librarian', 'hand', 'librarian', 'Filed Scout’s price ladder under Pace Club'],
    ['Today', '8:12 AM', 'ledger', 'Atlas Knit quoted $14.20 a singlet at 150 pieces, quote 3 of 5', 'done'],
    ['Today', '8:05 AM', 'scout', 'Started comparing price ladders across 14 running brands', 'run'],
    ['Today', '8:00 AM', 'sync', 'Daily check found 3 differences across the 5 coding tools', 'done'],
    ['Today', '7:55 AM', 'ledger', 'Fernway Mills quoted $15.85 a singlet', 'done'],
    ['Today', '7:42 AM', 'ledger', 'Coastline Mfg quoted $16.40 a singlet', 'done'],
    ['Today', '7:15 AM', 'triage', 'Sent a custom map request for Mount Rainier to Lister', 'hand', 'lister', 'Got a custom map request for Mount Rainier from Triage'],
    ['Today', '6:00 AM', 'reader', 'Sent the daily digest: 3 papers from 186 new abstracts', 'done'],
    ['Today', '5:33 AM', 'herald', 'Wrote this morning’s briefing in 3 minutes', 'done'],
    ['Today', '3:10 AM', 'librarian', 'Rebuilt the links across the Research folder', 'done'],
    ['Today', '2:00 AM', 'reader', 'Rebuilt the arXiv and PubMed index', 'done'],
    ['Today', '1:00 AM', 'recruiter', 'Found 4 new internship postings', 'done'],
    ['Mon', '9:48 PM', 'scribe', 'Added 640 words to the Results section', 'done'],
    ['Mon', '9:00 PM', 'scribe', 'Started from Dr. Reyes’s comments on Methods', 'done'],
    ['Mon', '4:40 PM', 'scout', 'Weekly market scan: 3 new brands to watch', 'done'],
    ['Mon', '8:02 AM', 'sync', 'Synced the pdf skill to 4 of 5 tools', 'done'],
    ['Mon', '5:31 AM', 'herald', 'Wrote Monday’s briefing', 'done'],
    ['Sun', '6:10 PM', 'herald', 'Wrote the weekly review', 'done'],
    ['Sat', '7:20 PM', 'lister', 'Photo upload stopped at 9 of 23. Etsy rate-limited it; Friday’s run retries', 'warn'],
    ['Fri', '7:04 AM', 'lister', 'Refreshed titles and tags on 12 listings', 'done'],
    ['Fri', '12:40 AM', 'sketch', 'Drew the crew tee mockup v3', 'done'],
    ['Thu', '10:15 PM', 'sketch', 'Drew the long-run short v2', 'done'],
    ['Thu', '9:05 PM', 'sketch', 'Revised the Tempo singlet from your notes', 'done'],
    ['Thu', '3:10 PM', 'builder', 'Fixed the cart on mobile', 'done'],
    ['Wed', '4:10 PM', 'tailor', 'Wrote the quant research resume for Kestrel Partners', 'done']
  ].map(([d, t, id, x, k, to, rx]) => ({ d, t, id, x, k, to, rx }));
  const DAYS = { Today: 'Today', Mon: 'Yesterday', Sun: 'Sunday', Sat: 'Saturday', Fri: 'Friday', Thu: 'Thursday', Wed: 'Wednesday' };

  /* ---------- the live feed: what streams in while a page is open. to/rx: a handoff (it draws a light trail in the city) ---------- */
  const NOTES = [['Tempo run, Oct 20', 'Training'], ['Lab 214 sync prep', 'Research'], ['Atlas Knit quote', 'Pace Club'], ['Fathom cover letter', 'Career'],
    ['Etsy views, week 43', 'Inbox'], ['Threshold paper outline', 'Research'], ['Long run fueling', 'Training'], ['Marcus birthday ideas', 'Inbox']];
  /* only working agents act live; scheduled ones just receive handoffs for their next run. Handoffs come every other event so trails fly often */
  const BRANDS = ['Tarn Running', 'Fellside', 'Kilometer Co', 'Ridge & Rye', 'Switchback'];
  const filed = () => { const n = NOTES[S().notes % NOTES.length]; return `Filed “${n[0]}” under ${n[1]}`; };
  const FEED = [
    { id: 'recruiter', x: () => `Scanned board ${boards()} of 40. ${matches()} postings match so far`, bump: 'boards', on: () => boards() < 40 },
    { id: 'scout', x: 'Handed the updated price ladder to Librarian', to: 'librarian', rx: 'Filed Scout’s updated price ladder under Pace Club' },
    { id: 'builder', x: 'Built the product card for the Mount Rainier print' },
    { id: 'librarian', x: 'Sent Reader 2 papers for tonight’s index', to: 'reader', rx: 'Queued 2 papers from Librarian for the 2:00 AM index' },
    { id: 'scout', x: () => `Added ${BRANDS[S().brands - 9]} to the price ladder, ${S().brands + 1} of 14 brands`, bump: 'brands', on: () => S().brands < 14 },
    { id: 'builder', x: 'Sent the grid preview to Librarian for your step 5 review', to: 'librarian', rx: 'Filed Builder’s grid preview for your review' },
    { id: 'librarian', x: filed, bump: 'notes' },
    { id: 'librarian', x: 'Sent Sketch the Pace Club color notes for Thursday', to: 'sketch', rx: 'Got the color notes from Librarian for Thursday' },
    { id: 'ledger', x: 'Sent Northbound Apparel a reminder about the 150-piece quote' },
    { id: 'recruiter', x: 'Handed the shortlist to Librarian', to: 'librarian', rx: 'Filed Recruiter’s shortlist under Career' },
    { id: 'builder', x: 'Checked the grid at 375px wide. Nothing overflows' },
    { id: 'librarian', x: 'Sent Lister the Mount Rainier map request', to: 'lister', rx: 'Queued the Mount Rainier request for Friday' },
    { id: 'recruiter', x: 'Sent 2 new postings to Tailor', to: 'tailor', rx: 'Queued 2 postings from Recruiter for 11:00 AM' },
    { id: 'sync', x: 'Copied the Google Calendar MCP config into Cursor', on: () => approved() },
    { id: 'scout', x: 'Pulled Stride & Co’s fall prices: singlet $48, shorts $56' },
    { id: 'librarian', x: 'Sent Scribe 2 new comments from Dr. Reyes on Methods', to: 'scribe', rx: 'Got 2 new comments from Dr. Reyes for tonight’s draft' },
    { id: 'librarian', x: filed, bump: 'notes' },
    { id: 'ledger', x: 'Handed the new unit costs to Librarian', to: 'librarian', rx: 'Filed Ledger’s unit costs under Pace Club' },
    { id: 'ledger', x: 'Logged Atlas Knit’s quote in unit-costs.xlsx' }
  ];
  /* next event for a scope ('all' or a building id); each page keeps its own place in the feed */
  function nextEvent(scope) {
    const s = S(), n = FEED.length;
    let i = s.cursor[scope] || 0;
    for (let k = 0; k < n; k++, i = (i + 1) % n) {
      const f = FEED[i];
      if (s.paused[f.id] || (f.on && !f.on())) continue;
      if (scope !== 'all' && A[f.id].b !== scope && !(f.to && A[f.to].b === scope)) continue;
      s.cursor[scope] = (i + 1) % n;
      if (f.bump === 'boards') CMD().boards = boards() + 1;
      const x = typeof f.x === 'function' ? f.x() : f.x;
      if (f.bump === 'notes') s.notes++;
      if (f.bump === 'brands') s.brands++;
      const ev = { d: 'Today', t: fm(nowMin()), id: f.id, x, k: f.to ? 'hand' : 'run', to: f.to || null, rx: f.rx || null, bump: f.bump };
      const top = s.live[0];
      ev.replace = !!(f.bump && top && top.id === f.id && top.bump === f.bump);
      if (ev.replace) s.live[0] = ev; else s.live.unshift(ev);
      if (s.live.length > 40) s.live.length = 40;
      return ev;
    }
    return null;
  }
  const allLog = () => S().live.concat(LOG);
  /* an agent's own log, including what others handed to it */
  const logFor = (id) => allLog().filter(e => e.id === id || (e.to === id && !S().paused[id])).map(e => (e.id === id ? e : Object.assign({}, e, { x: e.rx, k: 'got', from: e.id })));

  /* ================= City view: an isometric city on a round table, Helios HQ in the middle ================= */
  /* Ground plane (x, y, height z) to the 900 x 516 viewBox: a 30 degree isometric projection, HQ at the centre. */
  /* BS: buildings are drawn 1.12x about their own footprint so the city fills the table; ORB_UP: the orb's centre above the HQ roof */
  /* the orb's visible shell is about 0.37 of its canvas, so ORB_UP lifts it clear of the roof pad (ry 23.8) by about 6 */
  const VW = 900, VH = 522, CX = 450, CY = 282, KC = 0.866, KS = 0.5, RG = 316, FH = 24, D = 188, BS = 1.12, ORB = 150, ORB_UP = 86, LABY = 44, PAD_RY = 30 * 0.7071 * 1.12;
  const P = (x, y, z) => [CX + (x - y) * KC, CY + (x + y) * KS - (z || 0)];
  const f1 = (v) => Math.round(v * 10) / 10;
  const xy = (p) => f1(p[0]) + ',' + f1(p[1]);
  const pc = (v, of) => f1(v / of * 100) + '%';
  const SITE = { 'b-clothing': [-D, 0], 'b-print': [0, -D], 'b-hq': [0, 0], 'b-career': [0, D], 'b-research': [D, 0] };
  const PAINT = ['b-clothing', 'b-print', 'b-hq', 'b-career', 'b-research'];   /* back to front */
  /* tiers from the ground up: footprint (w x d with corner radius r, or c = round), base z, height h, lobby, agent floors n */
  const TIERS = {
    'b-clothing': [{ w: 66, d: 66, r: 12, z: 0, h: 88, lobby: 16, n: 3 }, { w: 26, d: 20, r: 5, dx: -8, dy: -8, z: 88, h: 8, n: 0 }],
    'b-print': [{ w: 98, d: 62, r: 12, z: 0, h: 40, lobby: 16, n: 1 }, { w: 70, d: 44, r: 10, dx: -6, dy: -5, z: 40, h: 24, n: 1 }],
    'b-career': [{ w: 82, d: 82, r: 16, z: 0, h: 14, lobby: 14, n: 0 }, { w: 54, d: 54, r: 10, z: 14, h: 48, n: 2 }, { w: 38, d: 38, r: 8, z: 62, h: 5, n: 0 }],
    'b-research': [{ w: 74, d: 74, r: 14, z: 0, h: 64, lobby: 16, n: 2, dome: 24 }],
    'b-hq': [{ c: 62, z: 0, h: 6, n: 0 }, { c: 44, z: 6, h: 112, lobby: 16, n: 4 }]
  };
  const BODY = { l: '#0F1821', r: '#18242F' };
  const GLASS = {
    run: { l: '#2470AE', r: '#3592DA', m: '#1B5283', fig: '#F2F9FF' },
    need: { l: '#A65817', r: '#DB7521', m: '#6B380C', fig: '#FFF3E6' },
    sched: { l: '#1A2734', r: '#263646', m: '#0F1821' },
    off: { l: '#0E151C', r: '#121A22', m: '#1B2530' }
  };
  const hex = (c) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`; };

  function rrect(cx, cy, w, d, r) {
    const pts = [], hw = w / 2 - r, hd = d / 2 - r;
    [[hw, hd, 0], [-hw, hd, 90], [-hw, -hd, 180], [hw, -hd, 270]].forEach(([ox, oy, a0]) => {
      for (let i = 0; i <= 4; i++) { const a = (a0 + 22.5 * i) * Math.PI / 180; pts.push([cx + ox + r * Math.cos(a), cy + oy + r * Math.sin(a)]); }
    });
    return pts;
  }
  const circ = (cx, cy, r, n) => Array.from({ length: n || 40 }, (_, i) => { const a = i * 2 * Math.PI / (n || 40); return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
  /* the outline's edges that face the viewer, as one chain (right silhouette to left silhouette) */
  function front(pts) {
    const N = pts.length, vis = pts.map((a, i) => { const b = pts[(i + 1) % N]; return (b[1] - a[1]) - (b[0] - a[0]) > 1e-6; });
    const s = vis.findIndex((v, i) => v && !vis[(i - 1 + N) % N]), ch = [pts[s]];
    for (let i = s; vis[i % N] && i < s + N; i++) ch.push(pts[(i + 1) % N]);
    return ch;
  }
  const cum = (ch) => ch.reduce((L, p, i) => (i ? L.concat(L[i - 1] + Math.hypot(p[0] - ch[i - 1][0], p[1] - ch[i - 1][1])) : [0]), []);
  function at(ch, L, s) {
    let i = 1;
    while (i < ch.length - 1 && L[i] < s) i++;
    const t = (s - L[i - 1]) / ((L[i] - L[i - 1]) || 1);
    return [ch[i - 1][0] + (ch[i][0] - ch[i - 1][0]) * t, ch[i - 1][1] + (ch[i][1] - ch[i - 1][1]) * t];
  }
  function trim(ch, a, b) {
    const L = cum(ch), out = [at(ch, L, a)];
    for (let i = 1; i < ch.length - 1; i++) if (L[i] > a && L[i] < b) out.push(ch[i]);
    return out.concat([at(ch, L, b)]);
  }
  /* a vertical band along a chain, each facet shaded by which way it faces (left faces darker, right faces lighter) */
  function band(ch, z0, z1, l, r) {
    let s = '';
    for (let i = 0; i < ch.length - 1; i++) {
      const a = ch[i], b = ch[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], c = mix(l, r, ((dy + dx) / (Math.hypot(dx, dy) || 1) + 1) / 2);
      s += `<path d="M${xy(P(a[0], a[1], z0))}L${xy(P(b[0], b[1], z0))}L${xy(P(b[0], b[1], z1))}L${xy(P(a[0], a[1], z1))}Z" fill="${c}" stroke="${c}" stroke-width=".6"/>`;
    }
    return s;
  }
  const line = (ch, z) => 'M' + ch.map(p => xy(P(p[0], p[1], z))).join('L');

  /* one lit ribbon window per agent floor; working and waiting floors get a small figure walking inside */
  const FIGS = [];
  function ribbon(ch, fz, a) {
    const g = GLASS[a.s] || GLASS.sched, L = cum(ch), w = trim(ch, 6, L[L.length - 1] - 6), WL = cum(w), wl = WL[WL.length - 1];
    const z0 = fz + 7, z1 = fz + 18;
    let s = band(w, z0, z1, g.l, g.r);
    const n = Math.max(2, Math.round(wl / 11));
    for (let j = 1; j < n; j++) { const p = at(w, WL, wl * j / n), q = P(p[0], p[1], z0); s += `<path d="M${xy(q)}V${f1(q[1] - 11)}" stroke="${g.m}" stroke-width=".8"/>`; }
    if (a.s === 'run' || a.s === 'need') {
      const u = a.s === 'need' ? 0.5 : 0.25 + (FIGS.length * 0.29) % 0.5, p = at(w, WL, wl * u), q = P(p[0], p[1], z0 + 1);
      FIGS.push({ w, WL, wl, z: z0 + 1, still: a.s === 'need', u, from: u, to: u, t0: 0, next: 0.6 + FIGS.length * 0.9 });
      s += `<g class="cv-fig" fill="${g.fig}" transform="translate(${xy(q).replace(',', ' ')})"><path d="M-2.5 0V-2.4Q-2.5-4.9 0-4.9Q2.5-4.9 2.5-2.4V0Z"/><circle cy="-7" r="1.7"/></g>`;
    }
    return s;
  }

  /* a building: tiers, slabs between floors, ribbon windows, then a roof device (mast and status beacon, dome, or the orb pad) */
  function building(bid) {
    const [gx, gy] = SITE[bid], floors = B[bid].agents.slice().reverse().map(ag), [, st] = bStatus(bid);
    let s = '', fi = 0, top = null, base = 0, lo = [1e9, 1e9], hi = [-1e9, -1e9];
    TIERS[bid].forEach((t, ti) => {
      const cx = gx + (t.dx || 0), cy = gy + (t.dy || 0), pts = t.c ? circ(cx, cy, t.c) : rrect(cx, cy, t.w, t.d, t.r);
      const z0 = t.z, z1 = t.z + t.h, ch = front(pts);
      pts.forEach(p => [z0, z1].forEach(z => { const q = P(p[0], p[1], z); lo = [Math.min(lo[0], q[0]), Math.min(lo[1], q[1])]; hi = [Math.max(hi[0], q[0]), Math.max(hi[1], q[1])]; }));
      if (!ti) base = Math.max(...ch.map(p => P(p[0], p[1], 0)[1]));
      s += band(ch, z0, z1, BODY.l, BODY.r);
      for (let k = 0; k < t.n; k++, fi++) {
        const fz = z0 + (t.lobby || 0) + k * FH;
        if (k || t.lobby) s += `<path class="cv-slab" d="${line(ch, fz)}"/>`;
        s += ribbon(ch, fz, floors[fi]);
      }
      s += `<path class="cv-edge" d="M${xy(P(ch[0][0], ch[0][1], z1))}L${line(ch, z0).slice(1)}L${xy(P(ch[ch.length - 1][0], ch[ch.length - 1][1], z1))}"/>` +
        `<path class="cv-top" d="M${pts.map(p => xy(P(p[0], p[1], z1))).join('L')}Z"/>`;
      if (t.dome) {
        const c = P(cx, cy, z1), rx = t.dome * 1.2247, ry = t.dome * 0.7071, hz = t.dome * 0.85, L0 = [c[0] - rx, c[1]], R0 = [c[0] + rx, c[1]];
        s += `<path d="M${xy(L0)}A${f1(rx)} ${f1(ry + hz)} 0 0 1 ${xy(R0)}A${f1(rx)} ${f1(ry)} 0 0 1 ${xy(L0)}Z" fill="#1E2C3A" stroke="#35475A"/>` +
          `<path d="M${xy(L0)}A${f1(rx)} ${f1(ry + hz)} 0 0 1 ${f1(c[0])},${f1(c[1] - ry - hz)}L${f1(c[0])},${f1(c[1] + ry)}A${f1(rx)} ${f1(ry)} 0 0 1 ${xy(L0)}Z" fill="#141F2A"/>` +
          `<path class="cv-edge" d="M${xy(L0)}A${f1(rx)} ${f1(ry + hz)} 0 0 1 ${xy(R0)}"/>`;
        top = [c[0], c[1] - ry - hz];
      } else top = P(cx, cy, z1);
    });
    let roof = top;
    if (bid === 'b-hq') {
      roof = P(gx, gy, 118);
      s += `<ellipse class="cv-pad" cx="${f1(roof[0])}" cy="${f1(roof[1])}" rx="${f1(30 * 1.2247)}" ry="${f1(30 * 0.7071)}"/>`;
    } else {
      const m = [top[0], top[1] - 16];
      s += `<path class="cv-mast" d="M${xy(top)}L${xy(m)}"/><circle class="cv-beacon ${st}" cx="${f1(m[0])}" cy="${f1(m[1])}" r="2.6"/>`;
      top = m; lo[1] = Math.min(lo[1], m[1]);
    }
    /* scale about the footprint centre; roof: where light trails start and end; top: the mast tip, or the orb centre on HQ */
    const o = P(gx, gy, 0), k = (p) => [o[0] + BS * (p[0] - o[0]), o[1] + BS * (p[1] - o[1])];
    roof = k(roof);
    return { svg: `<g transform="translate(${f1(o[0] * (1 - BS))} ${f1(o[1] * (1 - BS))}) scale(${BS})">${s}</g>`, roof,
      top: bid === 'b-hq' ? [CX, roof[1] - ORB_UP] : k(top), base: k([0, base])[1], box: k(lo).concat(k(hi)) };
  }

  /* the table: a round surface with a day dial on its rim. Ticks every 15 minutes (each one is a Triage run),
     majors every 3 hours; the ticks up to now are lit, and dots mark the other agents' runs today */
  const RUNS = [[60, 'Recruiter found 4 new postings at 1:00 AM'], [120, 'Reader rebuilt the paper index at 2:00 AM'], [330, 'Herald wrote the briefing at 5:30 AM'],
    [360, 'Reader sent the daily digest at 6:00 AM'], [480, 'Sync checked the 5 coding tools at 8:00 AM'], [660, 'Tailor runs at 11:00 AM, after your review'], [1260, 'Scribe drafts the Results section at 9:00 PM']];
  function table() {
    const pts = circ(0, 0, RG, 120), rx = RG * 1.2247, ry = RG * 0.7071, now = nowMin() / 1440;
    const on = (f, k) => [CX + k * rx * Math.sin(f * 2 * Math.PI), CY - k * ry * Math.cos(f * 2 * Math.PI)];
    let s = band(front(pts), -9, 0, '#070B10', '#0C131B') + `<path class="cv-table" d="${line(pts, 0)}Z"/>`;
    /* the survey grid: one line every 23.5 ground units (8 to a block), every 4th heavier, so the buildings sit on its majors */
    const GR = RG * 0.88, G = D / 8;
    let gm = '', gM = '';
    for (let i = -Math.floor(GR / G); i * G <= GR; i++) {
      const v = i * G, e = Math.sqrt(GR * GR - v * v), seg = `M${xy(P(v, -e, 0))}L${xy(P(v, e, 0))}M${xy(P(-e, v, 0))}L${xy(P(e, v, 0))}`;
      if (i % 4) gm += seg; else gM += seg;
    }
    s += `<path class="cv-grid" d="${gm}"/><path class="cv-grid mj" d="${gM}"/><path class="cv-grid ring" d="${line(circ(0, 0, GR, 120), 0)}Z"/>`;
    for (let i = 0; i < 96; i++) {
      const f = i / 96, mj = i % 12 === 0;
      s += `<path class="cv-tk${f <= now ? ' past' : ''}${mj ? ' mj' : ''}" d="M${xy(on(f, mj ? 0.915 : 0.94))}L${xy(on(f, 0.97))}"/>`;
    }
    [[0.25, '6 AM'], [0.5, '12 PM'], [0.75, '6 PM']].forEach(([f, t]) => { const p = on(f, 0.86); s += `<text class="cv-hr" x="${f1(p[0])}" y="${f1(p[1])}">${t}</text>`; });
    RUNS.forEach(([m, tip]) => { const p = on(m / 1440, 0.995), past = m / 1440 <= now; s += `<g data-tip="${esc(tip)}"><circle class="cv-run${past ? ' past' : ''}" cx="${f1(p[0])}" cy="${f1(p[1])}" r="2.7"/><circle cx="${f1(p[0])}" cy="${f1(p[1])}" r="8" fill="transparent"/></g>`; });
    /* the now index sits on the rim; its text reads away from the city */
    const a = on(now, 0.975), b = on(now, 1.05), c = on(now, 1.16), sn = Math.sin(now * 2 * Math.PI);
    s += `<path class="cv-now" d="M${xy(a)}L${xy(b)}"/><text class="cv-nowt" x="${f1(c[0])}" y="${f1(c[1] + 4)}" text-anchor="${sn > 0.2 ? 'start' : sn < -0.2 ? 'end' : 'middle'}">${fm(nowMin())}</text>`;
    return s;
  }
  /* the latest handoff between two buildings: its route stays drawn until the next handoff replaces it */
  const lastHand = () => allLog().find(e => e.to && A[e.id].b !== A[e.to].b);
  /* a handoff's route. Into or out of Helios HQ it lifts off the other roof and lands low and level on the near side of the
     pad rim, under the orb; between two other buildings it arcs, its midpoint kept outside the orb's shell */
  function route(a, b) {
    const hq = TOPS['b-hq'];
    if (a === 'b-hq' || b === 'b-hq') {
      const o = TOPS[a === 'b-hq' ? b : a], sd = o[0] < CX ? -1 : 1, e = [CX + sd * 30 * 1.2247 * BS * 0.866, hq[1] + PAD_RY * 0.5];
      const c1 = [o[0] - sd * 30, o[1] - 30], c2 = [e[0] + sd * 50, e[1] - 10];
      return a === 'b-hq' ? [e, c2, c1, o] : [o, c1, c2, e];
    }
    const p = TOPS[a], q = TOPS[b], c = [(p[0] + q[0]) / 2, Math.min(p[1], q[1]) - 34], O = [CX, hq[1] - ORB_UP], R = ORB * 0.37 + 8;
    const m = [(p[0] + q[0]) / 4 + c[0] / 2, (p[1] + q[1]) / 4 + c[1] / 2], d = Math.hypot(m[0] - O[0], m[1] - O[1]);
    if (d < R) { const ux = d > 1 ? (m[0] - O[0]) / d : 0, uy = d > 1 ? (m[1] - O[1]) / d : -1; c[0] = 2 * (O[0] + ux * R) - (p[0] + q[0]) / 2; c[1] = 2 * (O[1] + uy * R) - (p[1] + q[1]) / 2; }
    return [p, c, q];
  }
  const arcD = (a, b) => { const r = route(a, b); return `M${xy(r[0])}${r.length === 4 ? 'C' : 'Q'}${r.slice(1).map(xy).join(' ')}`; };
  function routes() {
    return ORDER.filter(b => b !== 'b-hq').map(bid => {
      const [x, y] = SITE[bid], d = Math.hypot(x, y), ux = x / d, uy = y / d;
      return `<path class="cv-route" data-b="${bid}" d="M${xy(P(ux * (d - 52), uy * (d - 52), 0))}L${xy(P(ux * 70, uy * 70, 0))}"/>`;
    }).join('');
  }

  /* ---------- shared rows ---------- */
  function logRow(e, o) {
    o = o || {};
    const a = ag(e.id), b = B[a.b], k = e.k;
    const trail = k === 'need' ? h.pill('Needs you', 'need') : k === 'warn' ? h.pill('Failed', 'warn')
      : k === 'hand' ? `<span class="ac-where">To ${A[e.to].n}</span>` : `<span class="ac-where">${b.name}</span>`;
    const when = e.d === 'Today' ? e.t : `${DAYS[e.d]} ${e.t}`;
    return `<div class="ac-ev ${k}${o.fresh ? ' fresh' : ''}" tabindex="0"${ai(`${a.n}, ${when}\n${e.x}. ${a.role} agent in the ${b.name} building.`, 'agent')}>` +
      `<time class="num">${e.t}</time>${o.compact ? '' : `<span class="dot ${k === 'need' ? 'need' : k === 'warn' ? 'warn' : dotFor(a)}" aria-hidden="true"></span>`}` +
      `<span class="ac-ev-t"><b>${a.n}</b> ${esc(e.x)}</span>${o.compact ? '' : `<span class="ac-ev-r">${trail}</span>`}</div>`;
  }

  function needsPanel() {
    const s = S();
    const sync = approved()
      ? `<div class="item" tabindex="0"${ai('Google Calendar MCP in Cursor\nApproved. Sync is installing it now.', 'job')}><div class="t">Google Calendar MCP</div><div class="s">Approved. Sync is installing it in Cursor.</div></div>`
      : `<div class="item" tabindex="0"${ai('Install Google Calendar MCP in Cursor\nSync wants to add the Google Calendar MCP server to Cursor so it matches Claude Code and Codex. It can read and create events.', 'job', 'Approve install|See what it can access')}>` +
        `<div class="t">Install Google Calendar MCP in Cursor</div><div class="s">Cursor is the only coding tool without it</div>` +
        `<div class="act"><span class="s">From Sync, 9:22 AM</span>${h.button('Approve', { variant: 'primary', attrs: 'data-ac="approve"' })}</div></div>`;
    const apps = s.reviewed
      ? `<div class="item" tabindex="0"${ai('Send 3 internship applications\nYou opened the drafts. Recruiter sends them when you say so.', 'job')}><div class="t">Send 3 internship applications</div><div class="s">Drafts opened. Recruiter sends them when you say so.</div></div>`
      : `<div class="item" tabindex="0"${ai('Send 3 internship applications\nRecruiter drafted applications to Fathom Systems, Brightline Energy and Northbeam Analytics; Tailor matched your resume to each. Nothing is sent until you review.', 'job', 'Review applications|Send all 3')}>` +
        `<div class="t">Send 3 internship applications</div><div class="s">Fathom Systems, Brightline Energy and Northbeam Analytics</div>` +
        `<div class="act"><span class="s">From Recruiter, 9:40 AM</span>${h.button('Review', { variant: 'primary', attrs: 'data-ac="review"' })}</div></div>`;
    const n = (approved() ? 0 : 1) + (s.reviewed ? 0 : 1);
    return h.panel('Needs you', n ? `${n} waiting` : 'All clear', apps + sync, { status: n ? 'you' : 'ok', foot: 'Agents never send, buy or install anything without your approval.' });
  }

  /* ---------- City view ---------- */
  function cityView() {
    FIGS.length = 0;
    const c = counts(), built = {}, labs = [], hots = [];
    let leads = '';
    PAINT.forEach(b => { built[b] = building(b); });
    ORDER.forEach(bid => {
      /* Clothing line and Print shop are named on one row above the city; the rest are named under their bases */
      const g = built[bid], [st, t] = bStatus(bid), b = B[bid], down = bid !== 'b-clothing' && bid !== 'b-print';
      /* Research lab's label sits on the rim near 9 to 11 AM; while the now index is there, it steps up and left */
      const nudge = bid === 'b-research' && Math.abs(nowMin() / 1440 * 360 - 147) < 20 ? 10 : 0;
      const ax = (down ? P(SITE[bid][0], SITE[bid][1], 0)[0] : g.top[0]) - nudge, ay = (down ? g.base + 12 : LABY) - nudge;
      if (!down && g.top[1] - 10 > ay) leads += `<path class="cv-lead" data-b="${bid}" d="M${f1(ax)},${f1(g.top[1] - 6)}V${ay + 5}"/>`;
      labs.push(`<div class="cv-lab${down ? ' down' : ''}" data-b="${bid}" style="left:${pc(ax, VW)};top:${pc(ay, VH)}"><b>${b.name}</b><span class="${t}">${st}</span></div>`);
      const x0 = Math.min(g.box[0], ax - 60) - 6, x1 = Math.max(g.box[2], ax + 60) + 6;
      const y0 = (down ? (bid === 'b-hq' ? g.top[1] - ORB * 0.42 : g.box[1]) : ay - 38) - 6, y1 = (down ? ay + 38 : g.box[3]) + 6;
      const desc = bDesc(bid);
      hots.push(`<a class="cv-hot" href="#/agents/${bid}" data-b="${bid}" style="left:${pc(x0, VW)};top:${pc(y0, VH)};width:${pc(x1 - x0, VW)};height:${pc(y1 - y0, VH)}"` +
        ` aria-label="${esc(b.name)}, ${esc(st.toLowerCase())}"${ai(desc, 'building')}></a>`);
    });
    /* where trails start and end: each roof (on HQ, the pad's centre; route() moves the end to the rim) */
    TOPS = {}; ORDER.forEach(b => { TOPS[b] = built[b].roof; });
    const hand = lastHand();
    const stage = `<div class="cv-stage">` +
      `<svg class="cv-svg" viewBox="0 0 ${VW} ${VH}" aria-hidden="true" focusable="false">${table()}${routes()}` +
      PAINT.map(b => `<g class="cv-b" data-b="${b}">${built[b].svg}</g>`).join('') + leads +
      `<g class="cv-trails">${hand ? `<path class="cv-arc" d="${arcD(A[hand.id].b, A[hand.to].b)}"/>` : ''}</g></svg>` +
      `<canvas class="cv-orb" style="left:50%;top:${pc(built['b-hq'].top[1], VH)};width:${pc(ORB, VW)}" aria-hidden="true"></canvas>` +
      hots.join('') + `<div class="cv-labs" aria-hidden="true">${labs.join('')}</div><div class="cv-co" role="status" hidden></div></div>`;

    const keys = `<span class="cv-keys" aria-hidden="true"><span class="cv-key run">Working</span><span class="cv-key need">Needs you</span><span class="cv-key">Scheduled</span><span class="cv-key trail">Handoff</span></span>`;
    const foot = `<div class="cv-status" tabindex="0"${ai(`Agent city status\n13 agents: ${c.w} working, ${c.q} waiting on you, ${c.n} scheduled, ${c.p} idle. 107 runs in the last 24 hours, none failed.`, 'metric')}>` +
      `${h.strip({ w: c.w, q: c.q, n: c.n + c.p })}<span><b class="num arc">${c.w}</b> working</span><span><b class="num ember">${c.q}</b> waiting on you</span>` +
      `<span><b class="num">${c.n}</b> scheduled</span><span><b class="num">${c.p}</b> idle</span></div><span class="cv-runs">107 runs in the last 24 hours, none failed.</span>`;
    const city = h.panel('City', `${IDS.length} agents in 5 buildings`, stage, { status: 'run', cls: 'cv', head: keys, foot });

    const latest = h.panel('Latest activity', 'Live', `<div class="ac-log ac-compact" data-feed="city">${allLog().slice(0, 5).map(e => logRow(e, { compact: true })).join('')}</div>`,
      { status: 'run', foot: `<a href="#/agents/activity">Open live activity</a>` });
    const next = [[600, 'triage', 'sorts the inbox', 'Every 15 minutes'], [660, 'tailor', 'tailors 3 resumes', 'After you review the drafts'],
      [1260, 'scribe', 'drafts the Results section', 'Tonight, 1,980 of 3,000 words so far'], [1500, 'recruiter', 'searches overnight', 'Tomorrow, while you sleep'],
      [1770, 'herald', 'writes the briefing', 'Tomorrow morning']].map(([m, id, what, sub]) => {
      const a = ag(id), [t, u] = fm(m).split(' ');
      return `<div class="ev" tabindex="0"${ai(`${a.n} ${what}\nNext run ${fm(m)}. ${sub}. ${a.cadence}.`, 'agent')}><time>${t}<small>${u}</small></time><div><div class="t">${a.n} <span class="ac-dim">${what}</span></div><div class="s">${sub}</div></div></div>`;
    }).join('');
    const upcoming = h.panel('Next runs', `From ${fm(nowMin())}`, next, { foot: `<a href="#/agents/schedules">Open schedules</a>` });
    const sub = `${word(c.w)} ${c.w === 1 ? 'agent is' : 'agents are'} working${c.q ? ' and Sync is waiting on you' : ''}. Herald writes tomorrow’s briefing at 5:30 AM.`;
    return h.pageHead('Agent city', sub,
      h.button(c.p === IDS.length ? 'Resume all' : 'Pause all', { variant: 'ghost', icon: c.p === IDS.length ? 'play' : 'pause', attrs: 'data-ac="pause-all"' }) +
      h.button('New agent', { icon: 'plus', attrs: 'data-ac="new"' })) +
      city + `<div class="ac-trio">${needsPanel()}${latest}${upcoming}</div>` + cityList();
  }
  let TOPS = {};
  /* narrow canvases: the same buildings as a list under the city */
  function cityList() {
    return `<div class="cv-list mfd"><div class="rows">${ORDER.map(bid => { const [st, t] = bStatus(bid), b = B[bid];
      return `<a class="row" href="#/agents/${bid}"${ai(bDesc(bid), 'building')}><span class="row-lead">${h.icon('building', 's16')}</span><span class="row-main"><span class="row-title">${b.name}</span>` +
        `<span class="row-meta">${b.agents.map(id => A[id].n).join(', ')}</span></span><span class="row-trail">${h.pill(st, t || 'sched')}</span></a>`; }).join('')}</div></div>`;
  }
  /* the hover readout for a building */
  function callout(bid) {
    const b = B[bid], [st, t] = bStatus(bid);
    return `<div class="cv-co-h"><b>${b.name}</b><span class="${t}">${st}</span></div>` + b.agents.map(id => {
      const a = ag(id);
      return `<div class="cv-co-r"><span class="dot ${a.s === 'run' ? 'run' : a.s === 'need' ? 'need' : 'off'}"></span><span class="cv-co-n"><b>${a.n}</b><span>${a.role}</span></span><em class="num${a.s === 'run' ? ' arc' : a.s === 'need' ? ' ember' : ''}">${a.s === 'sched' ? a.next.split(',')[0] : a.read}</em></div>`;
    }).join('');
  }

  /* ================= A building: a cutaway, one floor per agent ================= */
  const it = (label, ctx, actions) => ` tabindex="0"${ai(label + '\n' + ctx, '', actions)}`;
  /* Sketch's mockups as front-view flats in the Pace Club colourway: fog body, one arc trim stripe, dashed stitching, the chest mark */
  const GARMENT = {
    singlet: '<path class="g" d="M19 4h4q9 13 18 0h4q1 14 8 20l-2 42q-19 5-38 0l-2-42q7-6 8-20z"/><path class="tr" d="M12.3 44H51.7l-.2 4H12.5z"/><path class="st" d="M24.5 6q7.5 10 15 0M14 61.5q18 4 36 0"/><circle class="mk" cx="39" cy="31" r="2.6"/>',
    tee: '<path class="g" d="M25 5q7 6 14 0l13 5 8 15-8 4-3-5v42q-17 4-34 0V24l-3 5-8-4 8-15z"/><path class="tr" d="M16 36H48v3.6H16z"/><path class="st" d="M26.6 6.6q5.4 4.6 10.8 0M58.9 22.8l-8 4M5.1 22.8l8 4M17 62.5q15 3.5 30 0"/><circle class="mk" cx="39" cy="22" r="2.6"/>',
    short: '<path class="g" d="M12 8h40l4.5 46q-8 3-14.5 1L32 30l-10 25q-6.5 2-14.5-1z"/><path class="tr" d="M12.6 14h3.4l-4 39.4-3.7-.6zM51.4 14H48l4 39.4 3.7-.6z"/><path class="st" d="M12.6 14h38.8M43.2 52.3q5.8 1.3 12.7-.9M20.8 52.3q-5.8 1.3-12.7-.9"/><path class="ln" d="M30.5 14q-1.5 4 .5 7M33.5 14q1.5 4-.5 7"/><circle class="mk" cx="44" cy="25" r="2.6"/>'
  };
  const qrow = (name, val, sub, cls, tip) => `<div class="bd-q${cls ? ' ' + cls : ''}"${tip || ''}><span>${name}</span><b class="num">${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const counts3 = (rows) => `<ul class="bd-counts">${rows.map(([n, l, ctx, t]) => `<li tabindex="0"${ai(`${n} ${l}\n${ctx}`, 'metric')}><b class="num${t ? ' ' + t : ''}">${n}</b>${l}</li>`).join('')}</ul>`;
  const OUT = {
    scout: () => ['Price ladder so far', `<table class="table bd-t"><thead><tr><th>Brand</th><th class="r">Singlet</th><th class="r">Short</th></tr></thead><tbody>` +
      [['Daybreak Run', 64, 74], ['Northpace', 58, 68], ['Stride & Co', 48, 56], ['Pace Club', 42, 54, 1], ['Loop Athletics', 38, 45]].map(([n, s1, s2, me]) =>
        `<tr class="${me ? 'me' : ''}"${it(me ? 'Pace Club price plan' : n + ' prices', me ? `Your plan: Tempo singlet $42, long-run short $54, between Stride & Co and Northpace.` : `Singlet $${s1}, short $${s2}. From Scout’s price ladder of 14 running brands.`, 'Compare with Pace Club')}>` +
        `<td>${esc(n)}${me ? ' <span class="faint">your plan</span>' : ''}</td><td class="r">$${s1}</td><td class="r">$${s2}</td></tr>`).join('') + `</tbody></table>`],
    ledger: () => ['Quotes for 150 singlets', [['Atlas Knit', '$14.20', 'Lowest', 'lo'], ['Fernway Mills', '$15.85'], ['Coastline Mfg', '$16.40'], ['Northbound Apparel', 'Due Oct 31', '', 'wait'], ['Ridgeway Textiles', 'Due Oct 31', '', 'wait']]
      .map(([n, v, sub, cls]) => qrow(n, v, sub, cls, it(n + ' quote', v.startsWith('$') ? `${v} a Tempo singlet at 150 pieces. Your target is $12.50.` : `Quote for 150 Tempo singlets, due Oct 31. Ledger checks hourly.`, 'Ask for a better price|Compare quotes'))).join('')],
    sketch: () => ['Latest mockups, 6 of 9', `<div class="bd-mocks">` + [['singlet', 'Tempo singlet', 'Singlet', 'v2', 'Drawn Thursday night from your notes.'],
      ['tee', 'Crew tee', 'Crew tee', 'v3', 'Drawn early Friday, Oct 16.'], ['short', 'Long-run short', 'Shorts', 'v2', 'Drawn Thursday night.']]
      .map(([k, n, cap, v, ctx]) => `<figure class="bd-mock"${it(`${n} mockup ${v}`, `Pace Club running apparel, drawn by Sketch: fog body with a sky trim stripe and the chest mark. ${ctx}`, 'Request changes|Compare versions')}>` +
        `<svg viewBox="0 0 64 72" aria-hidden="true">${GARMENT[k]}</svg><figcaption>${cap} <span>${v}</span></figcaption></figure>`).join('') + `</div>`],
    builder: () => ['Preview, step 4 of 7', `<div class="bd-wire"${it('Print shop landing page preview', 'Done: scaffold, hero and copy. Now: the product grid. Next: checkout, mobile and deploy. Preview link after step 5.', 'Show me the grid|What’s left?')}><svg viewBox="0 0 120 84" aria-hidden="true">` +
      `<rect class="fr" x=".5" y=".5" width="119" height="83" rx="6"/><path class="ln" d="M1 10h118"/><circle class="ln" cx="7" cy="5.5" r="1.4"/><circle class="ln" cx="12" cy="5.5" r="1.4"/>` +
      `<rect class="done" x="8" y="16" width="104" height="17" rx="3"/>` + [8, 44, 80].map(x => [39, 54].map(y => `<rect class="now" x="${x}" y="${y}" width="32" height="12" rx="2.5"/>`).join('')).join('') +
      `<rect class="todo" x="8" y="71" width="104" height="6" rx="2"/></svg><p class="bd-cap">Hero and copy done. The grid is in progress; checkout, mobile and deploy come next.</p></div>`],
    lister: () => ['Best sellers this month', [['Mount Rainier trail map', '7 sold'], ['Zion Narrows trail map', '5 sold'], ['Lake Tahoe Rim trail map', '4 sold']]
      .map(([n, v]) => qrow(n, v, '', '', it(n, `${v} this month on Etsy. Lister refreshes its tags on Friday.`, 'Improve this listing'))).join('') +
      `<div class="bd-fail"${it('Saturday’s photo upload', 'Stopped at 9 of 23 photos when Etsy rate-limited it. Friday’s run retries the other 14.', 'Retry it now')}><div class="bd-bar"><i style="width:${f1(9 / 23 * 100)}%"></i></div><span>Photo upload stopped at 9 of 23 on Saturday. Friday’s run retries.</span></div>`],
    recruiter: () => ['Best fits so far', [['Fathom Systems', 'Data science intern', '92%'], ['Brightline Energy', 'Quant analyst intern', '88%'], ['Northbeam Analytics', 'Analytics intern', '85%']]
      .map(([n, r, fit]) => `<div class="bd-q two"${it(`${n}, ${r.toLowerCase()}`, `${fit} fit. Recruiter drafted this application; it waits for your review.`, 'Show me the draft|Tailor my resume for this')}><span>${n}<small>${r}</small></span><b class="num">${fit}</b></div>`).join('') +
      (S().reviewed ? `<p class="bd-cap">You opened the 3 drafts. Recruiter sends them when you say so.</p>` : `<p class="bd-cap ember">3 drafts wait for your review.</p>`)],
    tailor: () => ['Resume versions', [['For Fathom Systems', 'Today'], ['For Brightline Energy', 'Today'], ['For Northbeam Analytics', 'Today'], ['Quant research, for Kestrel Partners', 'Oct 14']]
      .map(([n, v]) => qrow(n, v, '', 'dim', it(`Resume ${lc(n)}`, `Tailored by Tailor, ${v === 'Today' ? 'today at 9:40 AM' : 'Oct 14'}. It never invents experience.`, 'Open the resume|Compare with my master resume'))).join('')],
    reader: () => ['This morning’s digest, 3 of 186', [['Lactate threshold drift across a 12-week marathon block', 'PubMed'], ['Heart-rate variability as a field marker of the second threshold', 'arXiv'], ['Critical speed against lab-tested threshold in trained runners', 'PubMed']]
      .map(([t, src]) => `<div class="bd-paper"${it(t, `From ${src}, picked by Reader for the lactate threshold paper with Dr. Ana Reyes.`, 'Summarize this paper|Add to the paper’s sources')}><span>${t}</span><small>${src}</small></div>`).join('')],
    scribe: () => ['Paper draft, due Nov 15', [['Introduction', 1150, 1150], ['Methods', 1420, 1420], ['Results', 1980, 3000], ['Discussion', 0, 1800]]
      .map(([n, w, of]) => `<div class="bd-sec${w >= of ? ' done' : ''}"${it(`${n} section`, w >= of ? `Drafted, ${w.toLocaleString('en-US')} words.` : w ? `${w.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} words. Scribe adds to it tonight at 9:00 PM.` : 'Not started. It comes after Results.', 'Read this section')}>` +
        `<span>${n}</span><div class="bd-bar"><i style="width:${Math.round(w / of * 100)}%"></i></div><b class="num">${w >= of ? 'Done' : w ? w.toLocaleString('en-US') + ' of ' + of.toLocaleString('en-US') : 'Not started'}</b></div>`).join('')],
    herald: () => ['Today’s briefing', counts3([['2', 'emails need replies', 'From Chris Novak and Dr. Ana Reyes, in this morning’s briefing.'], ['3', 'events on your calendar', 'Research sync at 10:00 AM, career fair prep at 1:30 PM, easy run at 6:00 PM.'], ['1', 'birthday this week', 'Marcus Lee, Friday Oct 23.']]) + `<a class="bd-link" href="#/briefing/today">Open briefing</a>`],
    librarian: () => { const f = folders(), max = Math.max(...Object.values(f));
      return ['Filed today', `<div class="bd-big"><b class="num" data-notes>${S().notes}</b><span>notes, sorted into folders</span></div>` + Object.keys(f).map(k =>
        `<div class="bd-sec"${it(`${k} folder`, `${f[k]} notes filed by Librarian today.`, 'Show what was filed')}><span>${k}</span><div class="bd-bar"><i data-fold="${esc(k)}" style="width:${Math.round(f[k] / max * 100)}%"></i></div><b class="num" data-foldn="${esc(k)}">${f[k]}</b></div>`).join('')]; },
    sync: () => [approved() ? 'Installing, 3 still differ' : '3 differ, 1 waits on you', [['Google Calendar MCP', approved() ? 'Installing in Cursor' : 'Waiting on you for Cursor', approved() ? 'run' : 'need'],
      ['Global instructions', 'Codex copy is from Oct 2', 'diff'], ['pdf skill', 'OpenCode has v1.2', 'diff'], ['Obsidian vault MCP', 'Antigravity points at the old vault', 'diff']]
      .map(([n, v, k]) => `<div class="bd-diff ${k}"${it(n, v + '. Sync keeps skills and MCP configs the same across Claude Code, Codex, Cursor, Antigravity and OpenCode.', 'Fix this now|Show the difference')}><i aria-hidden="true"></i><span>${n}<small>${v}</small></span></div>`).join('') +
      `<a class="bd-link" href="#/command/tools">Open Tool hub</a>`],
    triage: () => ['Last sort, 9:45 AM', counts3([['2', 'need replies, from Chris Novak and Dr. Reyes', 'Triage flagged them at 9:45 AM.', 'ember'], ['4', 'filed to folders', 'Receipts and updates, filed at 9:45 AM.'], ['6', 'newsletters archived', 'Archived at 9:45 AM. Nothing in them needed you.']])]
  };
  const FOLD0 = { Research: 68, Training: 41, 'Pace Club': 37, Career: 29, Inbox: 39 };
  /* Librarian's folder counts follow the notes it files while pages are open */
  function folders() {
    const f = Object.assign({}, FOLD0);
    for (let i = 214; i < S().notes; i++) f[NOTES[i % NOTES.length][1]]++;
    return f;
  }

  const logLine = (e, fresh) => `<li class="${e.k}${fresh ? ' fresh' : ''}"><time class="num">${e.d === 'Today' ? e.t : `${e.d} ${e.t}`}</time><span>${esc(e.x)}</span></li>`;
  function room(a, floorNo) {
    const drafts = a.id === 'recruiter' && !S().reviewed && !a.paused, [ot, ob] = OUT[a.id]();
    const tele = [['Engine', a.tool],
      a.s === 'run' ? ['Uptime', a.always ? '6 days' : dur(nowMin() - a.since)] : a.s === 'need' ? ['Waiting', dur(nowMin() - a.since)] : ['Last run', a.last[0]],
      ['Next run', a.s === 'off' ? 'Paused' : a.next], ['Uses', a.uses]];
    const sub = a.s === 'run' && a.pct != null ? h.progress(a.pct, { steps: a.steps, size: 'sm', label: `${a.n} progress`, meta: esc(a.meta) })
      : `<p class="bd-sub${a.s === 'need' ? ' ember' : ''}">${a.s === 'need' ? `Waiting on you since ${fm(a.since)}` : a.s === 'off' ? 'Paused. Resume it to put it back on its schedule.' : esc(a.cadence)}</p>`;
    /* quiet controls first, the strongest at the right end: Pause, Open in chat, Give instructions, then Approve or Review */
    const acts = h.button(a.paused ? 'Resume' : 'Pause', { variant: 'ghost', size: 'sm', icon: a.paused ? 'play' : 'pause', attrs: `data-ac="pause" data-id="${a.id}" aria-label="${a.paused ? 'Resume' : 'Pause'} ${a.n}"` }) +
      h.button('Open in chat', { variant: 'ghost', size: 'sm', icon: 'message', attrs: `data-ac="chat" data-id="${a.id}" aria-label="Open ${a.n} in chat"` }) +
      h.button('Give instructions', { size: 'sm', attrs: `data-ac="tell" data-id="${a.id}"` }) +
      (a.s === 'need' ? h.button('Approve', { variant: 'primary', size: 'sm', attrs: 'data-ac="approve"' }) : drafts ? h.button('Review', { variant: 'primary', size: 'sm', attrs: 'data-ac="review"' }) : '');
    return `<section class="bd-room ${a.s}${a.s === 'need' || drafts ? ' attn' : ''}" tabindex="0" data-agent="${a.id}" aria-label="Floor ${floorNo}, ${a.n}"${aiAgent(a)}>` +
      `<header class="bd-rh">${h.avatar(ini(a.n), tone(a.s), 'lg')}<div class="bd-id"><h3>${a.n}</h3><div class="bd-role">${pillFor(a)}<span>${a.role}, floor ${floorNo}</span></div></div><div class="bd-ctl">${acts}</div></header>` +
      `<div class="bd-body"><dl class="bd-tele">${tele.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` +
      `<div class="bd-work"><p class="bd-task">${esc(a.task)}</p>${sub}<ol class="bd-log" data-log="${a.id}" aria-label="${a.n}’s latest activity">${logFor(a.id).slice(0, 3).map(e => logLine(e)).join('')}</ol></div>` +
      `<div class="bd-out"><h4>${ot}</h4>${ob}</div></div></section>`;
  }
  /* the building cut open front to back: the city's tiers at the same proportions, each agent floor an open room with its
     figure at a desk, the back glass lit like the city's windows. Units are px at EL; the ground is y 0 */
  const EL = 1.15, LOB = 18, FLH = 46, LBW = 70, OS = 140;
  const BACK = { run: '#0F2132', need: '#22160B', sched: '#0F171F', off: '#0C1218' };
  const FIG = { run: ['#EAF6FF', '#BFE3FF'], need: ['#FFF3E6', '#FFD2A6'], sched: ['#56636F', '#2B3B4B'], off: ['#2E3D4B', '#1B2530'] };
  function floorRoom(a, n, x0, x1, fy, lx) {
    const g = GLASS[a.s] || GLASS.sched, [fg, scr] = FIG[a.s] || FIG.sched, ix0 = x0 + 3, ix1 = x1 - 3, iy0 = fy - FLH + 3, gx0 = ix0 + 5, gx1 = ix1 - 5, gy = iy0 + 6;
    let r = `<g class="bd-fl ${a.s}" data-floor="${a.id}"><rect x="${f1(ix0)}" y="${f1(iy0)}" width="${f1(ix1 - ix0)}" height="${FLH - 3}" fill="${BACK[a.s] || BACK.sched}"/>` +
      `<rect x="${f1(gx0)}" y="${f1(gy)}" width="${f1(gx1 - gx0)}" height="14" rx="1.5" fill="${g.l}"/>`;
    for (let x = gx0 + 12; x < gx1 - 4; x += 12) r += `<path d="M${f1(x)},${f1(gy)}v14" stroke="${g.m}" stroke-width=".8"/>`;
    /* desk and screen at the right, the figure seated facing them */
    const dx = ix1 - 9, fx = dx - 40;
    r += `<path class="bd-desk" d="M${f1(dx - 30)},${fy - 14}H${f1(dx)}M${f1(dx - 27)},${fy - 14}V${fy}M${f1(dx - 3)},${fy - 14}V${fy}M${f1(fx - 4)},${fy}V${fy - 12}H${f1(fx + 6)}"/>` +
      `<rect x="${f1(dx - 8)}" y="${fy - 27}" width="2.6" height="12" rx="1" fill="${scr}"/>` +
      `<path class="bd-figure" stroke="${fg}" d="M${f1(fx)},${fy - 15}L${f1(fx + 1)},${fy - 23}M${f1(fx)},${fy - 14.5}H${f1(fx + 8)}V${fy - 1}M${f1(fx + 1)},${fy - 21}L${f1(fx + 9)},${fy - 17}"/>` +
      `<circle cx="${f1(fx + 1.6)}" cy="${fy - 28}" r="3.4" fill="${fg}"/>` +
      `<rect class="bd-ring" x="${f1(ix0 - 1)}" y="${f1(iy0 - 1)}" width="${f1(ix1 - ix0 + 2)}" height="${FLH - 1}" rx="3"/></g>`;
    const ym = fy - FLH / 2 + 1.5;
    const lab = `<g class="bd-fl-lab ${a.s}" data-floor="${a.id}"><path d="M${f1(lx + 4)},${f1(ym)}H${f1(ix0 - 2)}"/>` +
      `<text x="${f1(lx)}" y="${f1(ym + 4)}" text-anchor="end"><tspan class="n">${n}</tspan>  ${a.n}</text></g>`;
    return [r, lab];
  }
  function section(bid) {
    const tiers = TIERS[bid], floors = B[bid].agents.slice().reverse().map(ag), [, bst] = bStatus(bid), wOf = (t) => (t.c ? 2 * t.c : t.w);
    const k = Math.min(120 / Math.max(...tiers.filter(t => t.n).map(wOf)), 150 / Math.max(...tiers.map(wOf)));
    const left = (t) => ((t.dx || 0) - (t.dy || 0)) * KC * k - wOf(t) * k / 2;
    /* floor labels sit just left of the agent floors; a wider plinth or podium below them can reach under the labels */
    const minX = Math.min(...tiers.map(left)), lx = Math.min(...tiers.filter(t => t.n).map(left)) - 12;
    let s = '', labs = '', y = 0, fi = 0, maxX = 0, cx = 0, dome = 0;
    tiers.forEach(t => {
      const w = wOf(t) * k, x0 = ((t.dx || 0) - (t.dy || 0)) * KC * k - w / 2, x1 = x0 + w;
      const hT = t.n ? (t.lobby ? LOB : 0) + t.n * FLH : t.lobby ? LOB : Math.max(10, Math.round(t.h * 0.6));
      maxX = Math.max(maxX, x1); cx = (x0 + x1) / 2;
      s += `<rect class="${t.n ? 'bd-shell' : 'bd-mass'}" x="${f1(x0)}" y="${f1(y - hT)}" width="${f1(w)}" height="${hT}" rx="3"/>`;
      if (t.n) {
        if (t.lobby) s += `<rect class="bd-lobby" x="${f1(x0 + 3)}" y="${f1(y - LOB + 3)}" width="${f1(w - 6)}" height="${LOB - 3}"/>`;
        for (let j = 0, fy = y - (t.lobby ? LOB : 0); j < t.n; j++, fi++, fy -= FLH) { const [r, l] = floorRoom(floors[fi], fi + 1, x0, x1, fy, lx); s += r; labs += l; }
      }
      y -= hT;
      if (t.dome) { dome = t.dome * k * 0.8; s += `<path class="bd-mass" d="M${f1(cx - t.dome * k)},${y}A${f1(t.dome * k)} ${f1(dome)} 0 0 1 ${f1(cx + t.dome * k)},${y}Z"/>`; }
    });
    y -= dome;
    let orb = '', top;
    if (bid === 'b-hq') { s += `<path class="bd-pad" d="M${f1(cx - 30 * k)},${y - 1.5}H${f1(cx + 30 * k)}"/>`; orb = y - 12 - OS * 0.37; top = orb - OS * 0.4; }
    else { s += `<path class="bd-mast" d="M${f1(cx)},${y}V${y - 16}"/><circle class="bd-beacon ${bst}" cx="${f1(cx)}" cy="${y - 16}" r="3"/>`; top = y - 24; }
    let hatch = '';
    for (let x = minX - 8; x <= maxX + 10; x += 7) hatch += `M${f1(x)},1.5l-5,6`;
    const vx = Math.min(lx - LBW, minX - 14), W = maxX + 16 - vx, Ht = 10 - top;
    return `<div class="bd-elev" style="width:${f1(W * EL)}px"><svg viewBox="${f1(vx)} ${f1(top)} ${f1(W)} ${f1(Ht)}" aria-hidden="true" focusable="false">` +
      `${s}<path class="bd-gnd" d="M${f1(minX - 14)},0H${f1(maxX + 14)}"/><path class="bd-hatch" d="${hatch}"/>${labs}</svg>` +
      (bid === 'b-hq' ? `<canvas class="bd-orb" style="left:${pc(cx - vx, W)};top:${pc(orb - top, Ht)};width:${pc(OS, W)}" aria-hidden="true"></canvas>` : '') + `</div>`;
  }
  const SUBS = {
    'b-clothing': () => 'Scout and Ledger are working on Pace Club. Sketch draws the last 3 mockups on Thursday at 9:00 PM.',
    'b-print': () => 'Builder is on step 4 of 7 of the landing page; you review it at step 5. Lister refreshes 12 listings on Friday.',
    'b-career': () => `Recruiter is <span data-live="recruiter-pct">${ag('recruiter').pct}</span>% through 40 job boards${S().reviewed ? '' : ', and its 3 drafts wait for your review'}. Tailor runs after you approve them.`,
    'b-research': () => 'Quiet until tonight. Scribe drafts the Results section at 9:00 PM, and Reader rebuilds the paper index at 2:00 AM.',
    'b-hq': () => `${approved() ? 'Sync is installing the Google Calendar MCP in Cursor' : 'Sync needs your approval for the Google Calendar MCP in Cursor'}. Librarian has filed <span data-live="notes">${S().notes}</span> notes today.`
  };
  const FOOT = {
    'b-clothing': 'Scout and Ledger hand their notes to Librarian in Helios HQ.',
    'b-print': 'Nothing goes live until you approve step 5.',
    'b-career': 'Recruiter sends nothing until you review it.',
    'b-research': 'Reader and Scribe file everything under Research in your vault.',
    'b-hq': 'Every handoff in the city passes through Librarian here.'
  };
  function buildingView(ctx) {
    const bid = ctx.page, b = B[bid], list = b.agents.map(ag), n = list.length;
    const w = list.filter(a => a.s === 'run').length, qa = list.filter(a => a.s === 'need').length, drafts = bid === 'b-career' && !S().reviewed && !S().paused.recruiter;
    /* the room that waits on Daniel comes first; floor numbers still match the section */
    const cut = `<div class="bd-cut">${section(bid)}<div class="bd-bldg">${list.map((a, i) => [a, n - i]).sort((x, y) => (y[0].s === 'need') - (x[0].s === 'need')).map(([a, f]) => room(a, f)).join('')}</div></div>`;
    /* agent states add up to n; Recruiter's drafts are a review, not an agent state, so they get their own clause */
    const meta = `${n} agents: ` + [w && `${w} working`, qa && `${qa} waiting on you`, list.filter(a => a.s === 'sched').length && `${list.filter(a => a.s === 'sched').length} scheduled`,
      list.filter(a => a.s === 'off').length && `${list.filter(a => a.s === 'off').length} paused`].filter(Boolean).join(', ') + (drafts ? '. 3 drafts to review' : '');
    return h.pageHead(esc(b.name), SUBS[bid](), `<a class="btn" href="${b.link[1]}">${b.link[0]}</a>` + h.button('Add an agent', { variant: 'ai', attrs: 'data-ac="add"' })) +
      h.panel('Floors', meta, cut, { status: w ? 'run' : 'ok', cls: 'bd', foot: FOOT[bid] });   /* the waiting room carries the ember border, not the whole display */
  }

  /* ================= Live activity ================= */
  const FILTERS = [['all', 'All']].concat(ORDER.map(bid => [bid, B[bid].name]));
  const inB = (e, k) => k === 'all' || A[e.id].b === k || (e.to && A[e.to].b === k);
  const shown = (e) => { const s = S(); return inB(e, s.filter) && (s.who === 'all' || e.id === s.who || e.to === s.who); };
  function nowCell(a) {
    const v = a.pct != null ? `<div class="ac-now-v num">${a.pct}<small>%</small></div>${h.progress(a.pct, { steps: a.steps, label: `${a.n} progress` })}`
      : `<div class="ac-now-v num">${a.read.split(' ')[0]}<small> ${a.read.split(' ').slice(1).join(' ')}</small></div><div class="ac-now-bar" aria-hidden="true"></div>`;
    return `<div class="ac-now" tabindex="0" data-agent="${a.id}"${aiAgent(a)}><div class="ac-now-h"><b>${a.n}</b><span>${B[a.b].name}</span></div>${v}<div class="ac-now-t">${esc(a.meta || a.task)}</div></div>`;
  }
  function activityView() {
    const s = S(), all = allLog(), rows = all.filter(shown), c = counts();
    const chips = `<div class="chips ac-chips" role="group" aria-label="Filter by building">${FILTERS.map(([k, l]) =>
      `<button type="button" class="chip" data-ac="filter" data-f="${k}" aria-pressed="${s.filter === k}">${l} <span class="count">${all.filter(e => inB(e, k)).length}</span></button>`).join('')}</div>`;
    const who = `<label class="ac-who"><span class="sr-only">Show one agent</span><select class="input" data-who><option value="all">All agents</option>` +
      IDS.filter(id => s.filter === 'all' || A[id].b === s.filter).map(id => `<option value="${id}"${s.who === id ? ' selected' : ''}>${A[id].n}</option>`).join('') + `</select></label>`;
    let day = '', body = '';
    rows.forEach(e => { if (e.d !== day) { day = e.d; body += `<div class="day">${DAYS[day]}</div>`; } body += logRow(e); });
    const log = h.panel('Feed', `${rows.length} events`, `<div class="ac-tools">${chips}</div><div class="ac-log ac-full" aria-live="polite">` +
      (body || h.empty('Nothing from this agent in this building yet. Pick another agent or show everything.', `<button type="button" class="btn sm" data-ac="filter" data-f="all">Show everything</button>`)) + `</div>`,
      { status: s.hold ? 'off' : 'run', cls: 'ac-logd', head: who });
    const working = IDS.map(ag).filter(a => a.s === 'run');
    const now = h.panel('Working now', `${working.length} agents`, `<div class="ac-nowrow" style="--n:${working.length || 1}">` +
      (working.map(nowCell).join('') || h.empty('Nothing is running. Resume an agent on Schedules, or start a job.', '<a class="btn sm" href="#/agents/schedules">Open schedules</a>')) + `</div>`,
      { status: working.length ? 'run' : 'off' });
    return h.pageHead('Live activity', `${word(c.w)} ${c.w === 1 ? 'agent is' : 'agents are'} working right now${c.q ? ', and ' + (c.q === 1 ? 'one waits' : c.q + ' wait') + ' on you' : ''}. 107 runs in the last 24 hours, none failed.`,
      h.button(s.hold ? 'Resume feed' : 'Pause feed', { variant: 'ghost', icon: s.hold ? 'play' : 'pause', attrs: 'data-ac="hold"' })) + now + log;
  }

  /* ================= Schedules: the next 26 hours as a timeline, then every agent in plain language ================= */
  const TL0 = 465, TL1 = 2040; /* Tue 7:45 AM to Wed 10:00 AM, in minutes from Tue 0:00; the 15 spare minutes give 8:00 AM runs room */
  const X = (m) => ((Math.max(TL0, Math.min(TL1, m)) - TL0) / (TL1 - TL0) * 100).toFixed(3);
  /* marks: band [from, to, tone, tip], run [at, minutes, tip, label], comb [from, to, every, tip], mark [at, tip], off [text] */
  const PLAN = {
    scout: [['band', 485, 640, 'run', 'Price ladders, done about 10:40 AM']],
    ledger: [['comb', 480, 1320, 60, 'Checks supplier replies every hour until 10:00 PM']],
    sketch: [['off', 'Next run Thu 9:00 PM']],
    builder: [['band', 554, 700, 'run', 'Landing page, step 7 about 11:40 AM'], ['mark', 640, 'Your review at step 5, about 10:40 AM']],
    lister: [['off', 'Next run Fri 7:00 AM']],
    recruiter: [['band', 570, 650, 'run', 'Internship search, done about 10:50 AM'], ['run', 1500, 30, 'Nightly search at 1:00 AM', '1 AM']],
    tailor: [['run', 660, 30, 'Tailors 3 resumes at 11:00 AM, after your review', '11 AM']],
    reader: [['run', 1560, 20, 'Rebuilds the paper index at 2:00 AM', '2 AM'], ['run', 1800, 15, 'Daily digest at 6:00 AM', '6 AM']],
    scribe: [['run', 1260, 90, 'Drafts the Results section at 9:00 PM', '9 PM']],
    herald: [['run', 1770, 6, 'Writes the morning briefing at 5:30 AM', '5:30 AM']],
    librarian: [['band', TL0, TL1, 'run', 'Always on']],
    sync: [['run', 480, 8, 'Daily check at 8:00 AM found 3 differences', ''], ['band', 562, NOW0, 'need', 'Waiting on you since 9:22 AM'], ['run', 1920, 8, 'Daily check at 8:00 AM', '8 AM']],
    triage: [['comb', TL0, TL1, 15, 'Every 15 minutes']]
  };
  function marks(id) {
    const a = ag(id);
    return PLAN[id].map(m => {
      const k = m[0];
      if (k === 'off') return `<span class="ac-tl-off">${a.paused ? 'Paused' : m[1]}</span>`;
      if (k === 'band') {
        const [, from, to, t, tip] = m;
        if (id === 'sync' && t === 'need' && approved()) return '';
        const cut = Math.min(Math.max(NOW0, from), to), tipAttr = ` data-tip="${esc(tip)}"`;
        return (cut > from ? `<i class="ac-tl-band ${t}" style="left:${X(from)}%;width:${(X(cut) - X(from)).toFixed(3)}%"${tipAttr}></i>` : '') +
          (to > cut && !a.paused ? `<i class="ac-tl-band ${t} ahead" style="left:${X(cut)}%;width:${(X(to) - X(cut)).toFixed(3)}%"${tipAttr}></i>` : '');
      }
      if (k === 'mark') return a.paused ? '' : `<i class="ac-tl-mark" style="left:${X(m[1])}%" data-tip="${esc(m[2])}"></i>`;
      if (k === 'run') {
        const [, at0, len, tip, lab] = m, past = at0 + len <= NOW0, pt = len <= 30;
        if (a.paused && !past) return '';
        return `<i class="ac-tl-run${pt ? ' pt' : ''}${past ? ' past' : ''}" style="left:${X(at0)}%${pt ? '' : `;width:${(X(at0 + len) - X(at0)).toFixed(3)}%`}" data-tip="${esc(tip)}"></i>` +
          (lab ? `<span class="ac-tl-t num${pt ? ' pt' : ''}${past ? ' past' : ''}" style="left:${X(pt ? at0 : at0 + len)}%">${lab}</span>` : '');
      }
      const [, from, to, every, tip] = m;
      /* a check every few minutes reads as a quiet track with hourly ticks and its cadence, not a barcode */
      if (every < 60) {
        const end = a.paused ? NOW0 : to;
        let tk = '';
        for (let t = Math.ceil(from / 60) * 60; t <= end; t += 60) tk += `<i class="ac-tl-tick hr${t <= NOW0 ? ' past' : ''}" style="left:${X(t)}%"></i>`;
        return `<span class="ac-tl-comb" data-tip="${esc(tip)}"><i class="ac-tl-hair" style="left:${X(from)}%;width:${(X(end) - X(from)).toFixed(3)}%"></i>${tk}` +
          `<span class="ac-tl-t cad" style="left:calc(${X(NOW0)}% + 6px)">${a.paused ? 'Paused' : 'Every 15 min'}</span></span>`;
      }
      let out = '';
      for (let t = Math.ceil(from / every) * every; t <= to; t += every) {
        if (a.paused && t > NOW0) break;
        out += `<i class="ac-tl-tick${t <= NOW0 ? ' past' : ''}" style="left:${X(t)}%"></i>`;
      }
      return `<span class="ac-tl-comb" data-tip="${esc(tip)}">${out}</span>`;
    }).join('');
  }
  function timeline() {
    let axis = '';
    for (let m = Math.ceil(TL0 / 60) * 60; m <= TL1; m += 60) {
      const hr = (m / 60) % 24, major = hr % 2 === 0;
      axis += `<i class="${major ? 'mj' : ''}${hr === 0 ? ' mid' : ''}" style="left:${X(m)}%"></i>`;
      if (major && m < TL1) axis += `<span class="num${hr === 0 ? ' mid' : ''}" style="left:${X(m)}%">${hr === 0 ? 'Wed' : (hr % 12 || 12) + (hr < 12 ? ' AM' : ' PM')}</span>`;
    }
    const quiet = `<div class="ac-tl-quiet" style="left:${X(1395)}%;width:${(X(1860) - X(1395)).toFixed(3)}%" aria-hidden="true"><span>Quiet hours</span></div>`;
    const rows = ORDER.map(bid => B[bid].agents.map(id => {
      const a = ag(id);
      return `<div class="ac-tl-lab" tabindex="0"${ai(`${a.n} schedule\n${a.cadence}. Next: ${a.next}. ${B[a.b].name} building.`, 'agent')}><b>${a.n}</b><span>${B[a.b].name}</span></div>` +
        `<div class="ac-tl-trk${a.paused ? ' paused' : ''}">${marks(id)}</div>`;
    }).join('')).join('');
    return `<div class="ac-tl" style="--now:${X(NOW0)}%" role="img" aria-label="Agent runs from 7:45 AM today to 10:00 AM tomorrow. Now is ${fm(NOW0)}.">` +
      `<div></div><div class="ac-tl-axis" aria-hidden="true">${axis}</div>${rows}` +
      `<div class="ac-tl-layer" aria-hidden="true">${quiet}<div class="ac-tl-now" style="left:${X(NOW0)}%"></div></div></div>`;
  }
  const GROUPS = [['always', 'Always on'], ['sched', 'Runs on a timer'], ['ask', 'Runs when you approve']];
  function schedTable() {
    const body = GROUPS.map(([g, label]) => {
      const list = IDS.filter(id => A[id].grp === g).map(ag);
      return `<tbody><tr class="ac-g"><th colspan="5" scope="colgroup">${label}<span class="num">${list.length}</span></th></tr>` + list.map(a => {
        const on = !a.paused, next = a.s === 'need' ? '<span class="ember">Waiting on you</span>' : a.paused ? '<span class="faint">Paused</span>'
          : a.s === 'run' && !a.always ? '<span class="arc">Running now</span>' : esc(a.next);
        return `<tr tabindex="0"${aiAgent(a)}><td><span class="ac-tn"><span class="dot ${dotFor(a)}" aria-hidden="true"></span><span><b>${a.n}</b><small>${B[a.b].name}</small></span></span></td>` +
          `<td>${esc(a.cadence)}</td><td class="nw">${next}</td><td class="ac-last${a.warn ? ' down' : ''}"><span class="num">${a.last[0]}</span>${esc(a.last[1])}</td>` +
          `<td class="r"><button type="button" class="ac-sw" role="switch" aria-checked="${on}" data-ac="pause" data-id="${a.id}" aria-label="Run ${a.n}" data-tip="${on ? 'Pause' : 'Resume'} ${a.n}"><i></i></button></td></tr>`;
      }).join('') + `</tbody>`;
    }).join('');
    return h.panel('Every agent', `${IDS.length} agents`, `<div class="ac-tablewrap"><table class="table ac-table"><thead><tr><th>Agent</th><th>Runs</th><th>Next run</th><th>Last result</th><th class="r">On</th></tr></thead>${body}</table></div>`, { status: 'none' });
  }
  function schedulesView() {
    const tl = h.panel('Next 26 hours', `Now ${fm(NOW0)}`, timeline(), {
      status: 'run', cls: 'ac-tld',
      foot: `<span class="ac-keys"><span class="ac-key"><i class="run"></i>Working</span><span class="ac-key"><i class="ahead"></i>Expected</span><span class="ac-key"><i class="pt"></i>Scheduled run</span><span class="ac-key"><i class="long"></i>Longer run</span><span class="ac-key"><i class="cmb"></i>Recurring check</span><span class="ac-key"><i class="need"></i>Needs you</span><span class="ac-key"><i class="now"></i>Now</span></span><span>Agents hold messages during quiet hours, 11:15 PM to 7:00 AM.</span>`
    });
    return h.pageHead('Schedules', 'Next up: Triage at 10:00 AM, then Tailor at 11:00 AM once you review the drafts. Librarian is always on.',
      h.button('Change a schedule', { variant: 'ai', attrs: 'data-ac="edit"' })) + tl + schedTable();
  }

  /* ================= behaviour ================= */
  const NS = 'http://www.w3.org/2000/svg';
  function pause(id, on) { const s = S(); if (on) s.paused[id] = true; else delete s.paused[id]; H.rerender(); }
  function act(b, el, ctx) {
    const s = S(), a = b.dataset.ac, id = b.dataset.id, item = b.closest('[data-ai]');
    if (a === 'approve') {
      CMD().mcpApproved = true; H.rerender();
      H.toast('Approved the Google Calendar MCP install', { action: { label: 'Undo', run: () => { CMD().mcpApproved = false; H.rerender(); } } });
    } else if (a === 'review') {
      s.reviewed = true; H.rerender();
      const t = document.querySelector('#main-scroll [data-ai^="Send 3 internship"]') || document.querySelector('#main-scroll [data-agent="recruiter"]');
      H.openMiniChat({ anchor: t || b.getBoundingClientRect(), title: 'Send 3 internship applications', context: 'Fathom Systems, Brightline Energy and Northbeam Analytics, drafted by Recruiter and tailored by Tailor.', question: 'Walk me through the 3 applications' });
    } else if (a === 'pause') {
      const on = !s.paused[id];
      pause(id, on);
      H.toast(`${on ? 'Paused' : 'Resumed'} ${A[id].n}`, { action: { label: 'Undo', run: () => pause(id, !on) } });
    } else if (a === 'pause-all') {
      const all = IDS.every(k => s.paused[k]), before = Object.assign({}, s.paused);
      IDS.forEach(k => { if (all) delete s.paused[k]; else s.paused[k] = true; });
      H.rerender();
      H.toast(all ? 'Resumed all 13 agents' : 'Paused all 13 agents', { action: { label: 'Undo', run: () => { s.paused = before; H.rerender(); } } });
    } else if (a === 'tell') {
      H.openMiniChat({ anchor: item || b, question: 'Give instructions' });
    } else if (a === 'chat') {
      const g = ag(id);
      H.panel.ask(`Catch me up on ${g.n}`, { title: g.n, context: `${g.role} agent in the ${B[g.b].name} building. ${g.task}.` });
    } else if (a === 'filter') {
      s.filter = b.dataset.f;
      if (s.who !== 'all' && s.filter !== 'all' && A[s.who].b !== s.filter) s.who = 'all';
      H.rerender();
      const f = document.querySelector(`#main-scroll .ac-chips [data-f="${s.filter}"]`); if (f) f.focus();
    } else if (a === 'hold') {
      s.hold = !s.hold; H.rerender();
      H.toast(s.hold ? 'Paused the feed' : 'Resumed the feed');
    } else if (a === 'add') {
      const bn = B[ctx.page] ? B[ctx.page].name : 'Agent city';
      H.panel.ask(`Add an agent to the ${bn} building`, { title: `${bn} building`, context: B[ctx.page] ? B[ctx.page].about : '' });
    } else if (a === 'new') {
      H.panel.ask('Set up a new agent', { title: 'New agent', context: 'Pick a building, a job, an engine and a schedule.' });
    } else if (a === 'edit') {
      H.panel.ask('Change an agent’s schedule', { title: 'Schedules', context: '13 agents across 5 buildings' });
    }
  }
  /* numbers that move while a page is open: Recruiter's boards, Scout's brands and Librarian's notes */
  function refresh(el) {
    const n = S().notes, f = folders(), max = Math.max(...Object.values(f));
    ['recruiter', 'scout'].forEach(id => { const r = ag(id); el.querySelectorAll(`[data-agent="${id}"]`).forEach(x => {
      const pr = x.querySelector('.prog'), pct = x.querySelector('.pl .pct'), meta = x.querySelector('.pl .pmeta'), v = x.querySelector('.ac-now-v');
      if (pr) { pr.setAttribute('aria-valuenow', r.pct); pr.querySelector('i').style.width = r.pct + '%'; }
      if (pct) pct.textContent = r.pct + '%';
      if (meta) meta.textContent = r.meta;
      if (v) v.innerHTML = `${r.pct}<small>%</small>`;
    }); });
    ['recruiter', 'scout', 'librarian'].forEach(id => el.querySelectorAll(`[data-agent="${id}"] .ac-now-t`).forEach(t => { t.textContent = ag(id).meta; }));
    el.querySelectorAll('[data-agent="librarian"] .ac-now-v').forEach(v => { v.innerHTML = `${n}<small> filed</small>`; });
    el.querySelectorAll('[data-notes], [data-live="notes"]').forEach(b => { b.textContent = n; });
    el.querySelectorAll('[data-live="recruiter-pct"]').forEach(b => { b.textContent = ag('recruiter').pct; });
    el.querySelectorAll('[data-fold]').forEach(i => { i.style.width = Math.round(f[i.dataset.fold] / max * 100) + '%'; });
    el.querySelectorAll('[data-foldn]').forEach(b => { b.textContent = f[b.dataset.foldn]; });
  }
  /* replace: a progress tick from the same agent updates the top row in place */
  function prependLog(list, html, keep, replace) {
    if (!list) return;
    if (replace && list.firstElementChild) { list.firstElementChild.outerHTML = html; return; }
    list.insertAdjacentHTML('afterbegin', html);
    while (keep && list.children.length > keep) list.lastElementChild.remove();
  }

  /* the city: figures walk their floors, handoffs fly as light trails, a building shows its agents on hover */
  function cityMount(el) {
    const stage = el.querySelector('.cv-stage'), svg = stage.querySelector('svg'), trails = svg.querySelector('.cv-trails'), co = stage.querySelector('.cv-co');
    const orb = stage.querySelector('.cv-orb'); if (orb && H.makeOrb) H.makeOrb(orb, null, { count: 800 });
    const figs = FIGS.slice(), figEls = [...svg.querySelectorAll('.cv-fig')], comets = [], still = reduced();
    let raf = 0, t0 = 0;
    /* a handoff: its route lights up (the last one fades), then a comet flies it; `drawn` means the route is already on the table */
    const HL = 4, TL = 30;
    function fly(ev, drawn) {
      const fb = A[ev.id].b, tb = A[ev.to].b;
      if (fb === tb) return;
      const d = arcD(fb, tb), mk = (cls, dash) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); if (dash) { p.setAttribute('pathLength', '100'); p.setAttribute('stroke-dasharray', dash + ' 300'); p.setAttribute('stroke-dashoffset', dash); } trails.appendChild(p); return p; };
      if (!drawn) {
        trails.querySelectorAll('.cv-arc').forEach(p => { p.classList.add('gone'); timers.push(setTimeout(() => p.remove(), 1400)); });
        mk('cv-arc');
      }
      /* the streets the work travels along light up under the trail, then fade */
      svg.querySelectorAll('.cv-route').forEach(r => { if (r.dataset.b === fb || r.dataset.b === tb) { r.classList.add('lit'); timers.push(setTimeout(() => r.classList.remove('lit'), 2600)); } });
      if (!still) comets.push({ tail: mk('cv-tail', TL), head: mk('cv-head', HL), to: route(fb, tb).slice(-1)[0], start: null });
    }
    function step(ms) {
      const t = (ms - t0) / 1000;
      figs.forEach((f, i) => {
        if (f.still || !figEls[i]) return;
        if (t >= f.next) { f.from = f.u; f.to = 0.08 + Math.random() * 0.84; f.t0 = t; f.len = 0.6 + Math.abs(f.to - f.from) * f.wl / 12; f.next = t + f.len + 1.4 + Math.random() * 4; }
        const k = Math.min(1, (t - f.t0) / (f.len || 1)), e = k * k * (3 - 2 * k);
        f.u = f.from + (f.to - f.from) * e;
        const p = at(f.w, f.WL, f.wl * f.u), q = P(p[0], p[1], f.z);
        figEls[i].setAttribute('transform', `translate(${f1(q[0])} ${f1(q[1])})`);
      });
      for (let i = comets.length - 1; i >= 0; i--) {
        const c = comets[i];
        if (c.start == null) c.start = t;
        /* the head's leading edge runs from the start (0) past the end (134) so the tail clears it too */
        const k = Math.min(1, (t - c.start) / 2.4), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2, dh = HL - 134 * e;
        c.head.setAttribute('stroke-dashoffset', f1(dh)); c.tail.setAttribute('stroke-dashoffset', f1(dh + TL - HL));
        if (dh <= HL - 100 && !c.ring) {
          c.ring = document.createElementNS(NS, 'circle');
          c.ring.setAttribute('class', 'cv-ping'); c.ring.setAttribute('cx', f1(c.to[0])); c.ring.setAttribute('cy', f1(c.to[1]));
          trails.appendChild(c.ring); c.rs = t;
        }
        if (c.ring) { const r = Math.min(1, (t - c.rs) / 0.7); c.ring.setAttribute('r', f1(3 + r * 11)); c.ring.style.opacity = f1(0.9 * (1 - r)); }
        if (k >= 1 && c.ring && t - c.rs >= 0.7) { c.head.remove(); c.tail.remove(); c.ring.remove(); comets.splice(i, 1); }
      }
      raf = requestAnimationFrame(step);
    }
    if (!still) raf = requestAnimationFrame(ms => { t0 = ms; step(ms); });
    const timers = [setTimeout(() => { const e = lastHand(); if (e) fly(e, true); }, 1300)];
    const tick = () => {
      const ev = nextEvent('all');
      if (!ev) return;
      prependLog(el.querySelector('[data-feed="city"]'), logRow(ev, { compact: true, fresh: true }), 5, ev.replace);
      refresh(el);
      if (ev.k === 'hand') fly(ev);
    };
    timers.push(setTimeout(tick, 2400));
    const iv = setInterval(tick, 3200);
    /* hover or focus a building: the rest of the city dims and its readout docks in an empty corner of the table.
       Each building prefers its nearest corner; the slot that covers the least of the buildings, labels, orb and now index wins */
    const SLOTS = { 'b-clothing': ['tl', 'bl', 'tr'], 'b-career': ['tl', 'bl', 'tr'], 'b-print': ['tr', 'br', 'tl'], 'b-research': ['tr', 'br', 'tl'], 'b-hq': ['bc', 'tl', 'tr'] };
    const show = (hot) => {
      const bid = hot.dataset.b, sr = stage.getBoundingClientRect();
      stage.dataset.hover = bid;
      stage.querySelectorAll('[data-b]').forEach(x => x.classList.toggle('on', x.dataset.b === bid));
      if (orb) orb.classList.toggle('on', bid === 'b-hq');
      co.innerHTML = callout(bid); co.hidden = false;
      const cw = co.offsetWidth, ch = co.offsetHeight, W = sr.width, Ht = sr.height;
      const obs = [...stage.querySelectorAll('.cv-b, .cv-lab, .cv-orb, .cv-nowt')].map(x => {
        const r = x.getBoundingClientRect(), i = x.classList.contains('cv-orb') ? r.width * 0.12 : 0;
        return [r.left - sr.left + i, r.top - sr.top + i, r.right - sr.left - i, r.bottom - sr.top - i];
      });
      const pos = { tl: [0, 0], tr: [W - cw, 0], bl: [0, Ht - ch], br: [W - cw, Ht - ch], bc: [(W - cw) / 2, Ht - ch] };
      let best = null, cost = Infinity;
      SLOTS[bid].forEach((k, n) => {
        const [x, y] = pos[k], c = obs.reduce((s, [a, b, c2, d]) => s + Math.max(0, Math.min(x + cw, c2) - Math.max(x, a)) * Math.max(0, Math.min(y + ch, d) - Math.max(y, b)), 0) + n * 400;
        if (c < cost) { cost = c; best = [x, y]; }
      });
      co.style.left = Math.max(0, best[0]) + 'px'; co.style.top = Math.max(0, best[1]) + 'px';
    };
    const hide = () => { delete stage.dataset.hover; stage.querySelectorAll('.on').forEach(x => x.classList.remove('on')); co.hidden = true; };
    stage.addEventListener('pointerover', e => { const hot = e.target.closest('.cv-hot'); if (hot) show(hot); });
    stage.addEventListener('pointerout', e => { const hot = e.target.closest('.cv-hot'); if (hot && !(e.relatedTarget && hot.contains(e.relatedTarget))) hide(); });
    stage.addEventListener('focusin', e => { const hot = e.target.closest('.cv-hot'); if (hot) show(hot); });
    stage.addEventListener('focusout', hide);
    if (H.query.hover) { const hot = stage.querySelector(`.cv-hot[data-b="${H.query.hover}"]`); if (hot) timers.push(setTimeout(() => show(hot), 200)); }   /* QA: ?hover=b-print */
    return () => { cancelAnimationFrame(raf); clearInterval(iv); timers.forEach(clearTimeout); };
  }
  /* a building: each floor's log streams; handoffs into the building land on the receiving floor */
  function buildingMount(el, ctx) {
    const orb = el.querySelector('.bd-orb'); if (orb && H.makeOrb) H.makeOrb(orb, null, { count: 520 });
    const tick = () => {
      const ev = nextEvent(ctx.page);
      if (!ev) return;
      prependLog(el.querySelector(`[data-log="${ev.id}"]`), logLine(ev, true), 3, ev.replace);
      if (ev.to && !S().paused[ev.to]) prependLog(el.querySelector(`[data-log="${ev.to}"]`), logLine(Object.assign({}, ev, { x: ev.rx, k: 'got' }), true), 3);
      refresh(el);
    };
    const first = setTimeout(tick, 1200), iv = setInterval(tick, 4200);
    /* a room and its floor in the section light together; clicking a floor brings its room into view */
    const elev = el.querySelector('.bd-elev');
    const mark = (e) => {
      if (!elev) return;
      const r = e.target.closest && (e.target.closest('.bd-room') || e.target.closest('.bd-elev [data-floor]')), id = r ? r.dataset.agent || r.dataset.floor : null;
      if (id) elev.dataset.floor = id; else delete elev.dataset.floor;
      elev.querySelectorAll('[data-floor]').forEach(x => x.classList.toggle('on', x.dataset.floor === id));
    };
    const pick = (e) => {
      const f = e.target.closest('.bd-elev [data-floor]'), r = f && el.querySelector(`.bd-room[data-agent="${f.dataset.floor}"]`);
      if (r) { r.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' }); r.focus({ preventScroll: true }); }
    };
    const out = () => mark({ target: el });
    el.addEventListener('pointerover', mark); el.addEventListener('focusin', mark); el.addEventListener('pointerleave', out); el.addEventListener('click', pick);
    return () => { clearTimeout(first); clearInterval(iv); el.removeEventListener('pointerover', mark); el.removeEventListener('focusin', mark); el.removeEventListener('pointerleave', out); el.removeEventListener('click', pick); };
  }
  /* the feed: new events land under Today unless the feed is paused */
  function activityMount(el) {
    const s = S();
    const onChange = (e) => {
      if (!e.target.matches('[data-who]')) return;
      s.who = e.target.value; H.rerender();
      const sel = document.querySelector('#main-scroll [data-who]'); if (sel) sel.focus();
    };
    el.addEventListener('change', onChange);
    const tick = () => {
      if (s.hold) return;
      const ev = nextEvent('all');
      if (!ev) return;
      refresh(el);
      const all = allLog();
      el.querySelectorAll('.ac-chips [data-f] .count').forEach(c => { c.textContent = all.filter(e => inB(e, c.parentElement.dataset.f)).length; });
      const ro = el.querySelector('.ac-logd > .mfd-head .ro'); if (ro) ro.textContent = `${all.filter(shown).length} events`;
      const log = el.querySelector('.ac-full');
      if (!log || !shown(ev)) return;
      const top = ev.replace && log.querySelector('.ac-ev');
      if (top) { top.outerHTML = logRow(ev, { fresh: true }); return; }
      let head = log.firstElementChild;
      if (!head || !head.classList.contains('day') || head.textContent !== 'Today') { log.insertAdjacentHTML('afterbegin', '<div class="day">Today</div>'); head = log.firstElementChild; }
      head.insertAdjacentHTML('afterend', logRow(ev, { fresh: true }));
    };
    const first = setTimeout(tick, 1000), iv = setInterval(tick, 3200);
    return () => { clearTimeout(first); clearInterval(iv); el.removeEventListener('change', onChange); };
  }
  function mount(el, ctx) {
    const onClick = (e) => { const b = e.target.closest('[data-ac]'); if (b && el.contains(b)) act(b, el, ctx); };
    el.addEventListener('click', onClick);
    const sub = ctx.page === 'city' ? cityMount(el) : B[ctx.page] ? buildingMount(el, ctx) : ctx.page === 'activity' ? activityMount(el) : null;
    return () => { el.removeEventListener('click', onClick); if (sub) sub(); };
  }

  /* ---------- agent-aware replies for mini chats and the panel: "Scout", "Scout, 8:40 AM" (a log row), "Scout schedule" ---------- */
  const byName = (t) => IDS.find(id => new RegExp(`^${A[id].n}(,| schedule$|$)`).test(t));
  const base = H.compose;
  if (base) H.compose = function (prompt, context) {
    const t = context && (typeof context === 'string' ? context : context.title || context.label);
    const q = String(prompt || '').toLowerCase(), id = t && byName(String(t));
    if (id) {
      const a = ag(id), b = B[a.b].name;
      const doing = a.s === 'run' ? `${a.n} is ${a.pct != null ? a.pct + '% through: ' : 'working: '}${lc(a.task)}. It ${a.always ? 'runs round the clock' : 'started at ' + fm(a.since)} in ${a.tool}.`
        : a.s === 'need' ? `${a.n} is waiting on you: it ${lc(a.task)}. Approve it here, in Jobs or on the Overview.`
          : a.s === 'off' ? `${a.n} is paused. Resume it and it goes back to ${a.always ? 'running round the clock' : 'running ' + lc(a.cadence)}.`
            : `${a.n} isn’t running right now. Next run: ${a.next}. It runs ${lc(a.cadence)}.`;
      if (/instruct/.test(q)) return `What should ${a.n} do differently? I’ll hand it over ${a.s === 'run' ? 'now, and it picks it up at its next step' : 'before its next run, ' + a.next}.`;
      if (/done today|has it done|what did|catch me up/.test(q)) {
        const done = logFor(id).filter(e => e.d === 'Today').slice(0, 3).map(e => `${e.t}: ${lc(e.x)}`);
        return (done.length ? `Today in the ${b} building, ${a.n}:\n\n${done.join('\n')}\n\n` : `${a.n} hasn’t run today. `) + doing;
      }
      if (/block|need from me|waiting/.test(q)) return id === 'sync' && !approved() ? 'Just your approval. Sync wants to add the Google Calendar MCP server to Cursor so it matches Claude Code and Codex. It can read and create events.'
        : id === 'recruiter' ? 'Nothing blocks the search. Its 3 drafted applications, to Fathom, Brightline and Northbeam, wait for your review, and Tailor runs after you approve them.'
          : `Nothing is blocked. ${doing}`;
      return `${doing} Last: ${lc(a.last[1])}, ${a.last[0]}.`;
    }
    const bid = t && ORDER.find(k => `${B[k].name} building` === t || (B[k].name === t && /agent|building|who here/.test(q)));
    if (bid) {
      const list = B[bid].agents.map(ag);
      return `${B[bid].name} has ${list.length} agents. ` + list.map(a => `${a.n} ${a.s === 'run' ? 'is working' + (a.pct != null ? ', ' + a.pct + '%' : '') : a.s === 'need' ? 'needs you' : a.s === 'off' ? 'is paused' : 'runs next ' + a.next}`).join('; ') + '.';
    }
    return base.apply(this, arguments);
  };

  const view = (render) => ({ render, mount });
  const views = { city: view(cityView), activity: view(activityView), schedules: view(schedulesView) };
  ORDER.forEach(bid => { views[bid] = view(buildingView); });
  H.addViews('agents', views);
})();
