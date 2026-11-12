/* Agent city: City view, its buildings (five to start; New agent adds more), Live activity and Schedules.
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
  const DEF = { paused: {}, sel: {}, filter: 'all', who: 'all', notes: 214, brands: 9, cursor: {}, hold: false };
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
    'b-clothing': { model: 'clothing', name: 'VYCE / Solace', agents: ['scout', 'ledger', 'sketch'], link: ['Open VYCE / Solace', '#/projects/p-clothing'],
      about: 'VYCE / Solace, the streetwear line. Brand direction and the first capsule are in development.' },
    'b-print': { model: 'print', name: 'Photography', agents: ['builder', 'lister'], link: ['Open Photography Business', '#/projects/p-photo'],
      about: 'Photography Business: a portfolio, client booking flow and a first set of portrait, brand and event galleries.' },
    'b-career': { model: 'career', name: 'Career office', agents: ['recruiter', 'tailor'], link: ['Open Career', '#/pillars/professional%3ACareer'],
      about: 'Summer 2027 internships: 11 roles in play and one offer to answer by Nov 6.' },
    'b-research': { model: 'research', name: 'Research lab', agents: ['reader', 'scribe'], link: ['Open Research', '#/pillars/professional%3AResearch'],
      about: 'Research across projects: market data, investment strategies, pricing, analytics and academic work.' },
    'b-hq': { model: 'hq', name: 'Helios HQ', agents: ['herald', 'librarian', 'sync', 'triage'], link: ['Open Project HELIOS', '#/projects/p-helios'],
      about: 'The agents that keep Helios itself running: the briefing, the vault, tool configs and the inbox.' }
  };
  const ORDER = ['b-clothing', 'b-print', 'b-career', 'b-research', 'b-hq'];

  /* ---------- agents. s: run (working), need (waiting on you), sched (scheduled).
     since: start, in minutes after midnight. grp: Schedules group (always, sched, ask). last: [when, result] ---------- */
  const A = H.data.object('agents', H.fixtures.agents);
  const IDS = Object.keys(A);

  /* Floors are shared workspaces. Their project belongs to the work, independently of the building's specialty. */
  const FLOORS = {
    'b-clothing': [['Design studio', 'VYCE / Solace', ['sketch']], ['Market & suppliers', 'VYCE / Solace', ['scout', 'ledger']]],
    'b-print': [['Gallery discovery', 'Photography', ['lister']], ['Portfolio & booking', 'Photography', ['builder']]],
    'b-career': [['Applications', 'Summer 2027 internships', ['tailor', 'recruiter']]],
    'b-research': [['Lactate threshold paper', 'Research with Dr. Ana Reyes', ['reader', 'scribe']]],
    'b-hq': [['Inbox & briefing', 'Helios', ['triage', 'herald']], ['Tool configuration', 'Helios', ['sync']], ['Knowledge vault', 'Helios', ['librarian']]]
  };
  ORDER.forEach(bid => { B[bid].floors = FLOORS[bid].map(([name, project, ids], i) => { ids.forEach(id => { A[id].fl = i; }); return { name, project }; }); });
  const levels = (bid) => B[bid].floors.length;
  const floorAt = (bid, i) => B[bid].floors[i];
  const floorName = (bid, i) => `Floor ${i + 1} · ${floorAt(bid, i).name}`;
  const workplace = (a) => { const f = floorAt(a.b, a.fl); return `${floorName(a.b, a.fl)}${f.project ? ' · ' + f.project : ''}`; };
  const onFloors = (bid) => { const L = Array.from({ length: levels(bid) }, () => []); B[bid].agents.forEach(id => L[A[id].fl].push(ag(id))); return L; };
  /* a floor reads as its most urgent agent: waiting on you, then working, then scheduled, then paused */
  const RANK = { need: 3, run: 2, sched: 1, off: 0 };
  const floorState = (list) => (list.length ? list.reduce((m, a) => (RANK[a.s] > RANK[m] ? a.s : m), 'off') : null);

  /* ---------- connections: one agent feeds another context, usually across buildings ---------- */
  const LINKS = [{ f: 'reader', t: 'sketch', what: 'Which streetwear silhouettes people rate highest, from review and forum sentiment' }];
  const linksOf = (id) => LINKS.filter(l => l.f === id || l.t === id);

  /* Save organization locally; live task progress still comes from the prototype's shared clock/state. */
  const CITY_KEY = 'helios.agent-city.v1';
  function saveCity() {
    try { localStorage.setItem(CITY_KEY, JSON.stringify({ version: 1, buildings: B, agents: A, order: ORDER, links: LINKS, paused: S().paused })); }
    catch (e) { /* Storage may be unavailable in a private or file preview; the current session still works. */ }
  }
  function syncBuildings() {
    const group = H.sections.find(s => s.id === 'agents').tree.find(n => n.group && n.label === 'Buildings');
    group.items = ORDER.map(bid => { const [text, tone] = bStatus(bid); return { id: bid, label: B[bid].name, icon: 'building', kind: 'building', badge: { text, tone, label: bDesc(bid) } }; });
    if (H.current.section === 'agents') H.buildTree(false);
  }
  /* Live: every city edit, and its Undo, goes through cityChanged, so the whole layout is saved from one place. */
  const cityLayout = () => ({ buildings: ORDER.map(id => ({ id, style: B[id].model, floors: B[id].floors.map(f => ({ task: f.name, project: f.project || '' })) })),
    agents: Object.fromEntries(IDS.map(id => [id, { b: A[id].b, fl: A[id].fl }])), links: LINKS });
  let savedLayout = '', saving = Promise.resolve(), layoutVersion = 0, pendingSeats = null;
  const pauseWrites = new Map();
  function saveLayout() {
    const layout = cityLayout(), body = JSON.stringify(layout);
    if (body === savedLayout) return;
    const version = ++layoutVersion;
    savedLayout = body; pendingSeats = layout.agents;
    saving = saving.then(async () => {
      try { await H.call('POST', '/api/city', JSON.parse(body)); }
      catch (e) { if (version === layoutVersion) savedLayout = ''; H.toast('Couldn’t save that change: ' + e.message); }
      if (version !== layoutVersion) return;
      pendingSeats = null;
      await pulling;
      if (version === layoutVersion) refreshCity();
    });
  }
  function cityChanged() {
    if (H.live) saveLayout();
    else saveCity();
    syncBuildings(); H.rerender();
  }
  function restoreCity() {
    if (H.live) return;   /* the brain's buildings and agent notes are the city */
    try {
      const saved = JSON.parse(localStorage.getItem(CITY_KEY));
      if (!saved || saved.version !== 1) return;
      const record = v => v && typeof v === 'object' && !Array.isArray(v);
      const key = v => typeof v === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && !['constructor', 'prototype', '__proto__'].includes(v);
      const bs = saved.buildings, as = saved.agents;
      if (!record(bs) || !record(as) || !Array.isArray(saved.order) || !Array.isArray(saved.links)) return;
      if (ORDER.some(id => !Object.hasOwn(bs, id)) || IDS.some(id => !Object.hasOwn(as, id))) return;
      if (new Set(saved.order).size !== saved.order.length || saved.order.length !== Object.keys(bs).length) return;
      if (saved.order.some(id => !key(id) || !Object.hasOwn(bs, id))) return;
      const owned = [];
      for (const bid of saved.order) {
        const b = bs[bid];
        if (!record(b) || typeof b.name !== 'string' || !b.name.trim() || !Object.hasOwn(MODELS(), b.model) || typeof b.about !== 'string') return;
        if (!Array.isArray(b.floors) || !b.floors.length || b.floors.some(f => !record(f) || typeof f.name !== 'string' || !f.name.trim() || typeof f.project !== 'string')) return;
        if (!Array.isArray(b.agents) || b.agents.some(id => !key(id) || !Object.hasOwn(as, id) || as[id].b !== bid)) return;
        owned.push(...b.agents);
      }
      if (new Set(owned).size !== owned.length || owned.length !== Object.keys(as).length) return;
      for (const [id, a] of Object.entries(as)) {
        if (!key(id) || !record(a) || !Object.hasOwn(bs, a.b) || !Number.isInteger(a.fl) || !bs[a.b].floors[a.fl]) return;
        if (!['n', 'role', 'task', 'tool', 'cadence', 'read', 'uses', 'next', 'grp'].every(k => typeof a[k] === 'string')) return;
        if (!Object.hasOwn(RANK, a.s) || !Array.isArray(a.last) || a.last.length !== 2 || a.last.some(x => typeof x !== 'string')) return;
      }
      if (saved.links.some(l => !record(l) || !Object.hasOwn(as, l.f) || !Object.hasOwn(as, l.t) || l.f === l.t || typeof l.what !== 'string')) return;
      Object.keys(B).forEach(k => delete B[k]); Object.assign(B, bs);
      Object.keys(A).forEach(k => delete A[k]); Object.assign(A, as);
      ORDER.splice(0, ORDER.length, ...saved.order); IDS.splice(0, IDS.length, ...Object.keys(as)); LINKS.splice(0, LINKS.length, ...saved.links);
      if (record(saved.paused)) S().paused = Object.fromEntries(Object.entries(saved.paused).filter(([id, on]) => Object.hasOwn(A, id) && on).map(([id]) => [id, true]));
    } catch (e) { /* Ignore incomplete or obsolete saved data and retain the complete seed city. */ }
  }

  /* live view of an agent: the shared board count, the Calendar MCP approval and pauses change it */
  function ag(id) {
    const a = Object.assign({ id }, A[id]);
    if (H.live) { if (S().paused[id]) { a.paused = true; a.s = 'off'; a.read = 'Paused'; } return a; }
    if (id === 'recruiter') { a.pct = Math.round(boards() / 40 * 100); a.read = a.pct + '%'; a.meta = `${boards()} of 40 boards, ${matches()} postings match so far`; }
    if (id === 'scout') { a.pct = Math.round(S().brands / 14 * 100); a.read = a.pct + '%'; a.meta = `${S().brands} of 14 brands priced`; }
    if (id === 'librarian') { a.read = S().notes + ' filed'; a.task = `Filing and linking notes in the Obsidian vault, ${S().notes} so far today`;
      a.meta = `Filed today, most recently to ${S().notes > 214 ? NOTES[(S().notes - 1) % NOTES.length][1] : 'VYCE / Solace'}`; }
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
  const MODEL_TOOLS = ['claude', 'codex', 'cursor', 'opencode'], LEVEL_NAME = (l) => ({ none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' }[l] || l);
  const aiAgent = (a) => ai(`${a.n}\n${a.role} agent in the ${B[a.b].name} building, ${workplace(a)}, running in ${a.tool}. ${a.paused ? 'Paused. ' : ''}${a.task}.` +
    `${a.pct != null && a.s === 'run' ? ' ' + a.pct + '% done.' : ''} Last: ${a.last[1]}, ${a.last[0]}.`, 'agent');
  function counts() {
    const all = IDS.map(ag);
    return { w: all.filter(a => a.s === 'run').length, q: all.filter(a => a.s === 'need').length, n: all.filter(a => a.s === 'sched').length, p: all.filter(a => a.s === 'off').length };
  }
  /* a building says "Needs you" while one of its agents waits on you, or Recruiter's drafts wait for review */
  function bStatus(bid) {
    const list = B[bid].agents.map(ag), w = list.filter(a => a.s === 'run').length;
    if (!list.length) return ['No agents', ''];
    if (list.some(a => a.s === 'need') || (bHas(bid, 'recruiter') && !S().reviewed && !S().paused.recruiter)) return ['Needs you', 'need'];
    if (w) return [`${w} working`, 'run'];
    if (list.every(a => a.s === 'off')) return ['Paused', ''];
    return ['Scheduled', ''];
  }

  const bHas = (bid, id) => B[bid].agents.includes(id);

  const bDesc = (bid) => { const b = B[bid]; return `${b.name} building\n${b.agents.length} agents: ${b.agents.map(id => { const a = ag(id); return a.n + ' ' + stWord(a); }).join(', ')}. ${b.floors.map((f, i) => floorName(bid, i) + (f.project ? ', for ' + f.project : '')).join('; ')}. ${b.about}`; };

  /* ---------- the log: newest first. d: day, t: time, k: run | done | need | warn | hand, to/rx: who got a handoff and what they logged ---------- */
  const LOG = [
    ['Today', '9:47 AM', 'scout', 'Added District Supply to the price ladder, 9 of 14 brands', 'run'],
    ['Today', '9:45 AM', 'triage', 'Sorted 12 emails. Chris Novak and Dr. Reyes need replies', 'done'],
    ['Today', '9:41 AM', 'builder', 'Changed the portfolio grid to 3 columns on desktop', 'run'],
    ['Today', '9:40 AM', 'recruiter', 'Drafted 3 applications for your review: Fathom, Brightline and Northbeam', 'need'],
    ['Today', '9:40 AM', 'tailor', 'Matched your resume to Recruiter’s 3 drafts', 'done'],
    ['Today', '9:36 AM', 'ledger', 'Handed the quote sheet to Librarian', 'hand', 'librarian', 'Filed Ledger’s quote sheet under VYCE / Solace'],
    ['Today', '9:31 AM', 'builder', 'Finished step 3, the copy, from your photography services brief', 'done'],
    ['Today', '9:30 AM', 'recruiter', 'Started the internship search in Codex', 'run'],
    ['Today', '9:30 AM', 'triage', 'Sorted 3 emails, nothing urgent', 'done'],
    ['Today', '9:22 AM', 'sync', 'Asked to install the Google Calendar MCP in Cursor', 'need'],
    ['Today', '9:14 AM', 'builder', 'Started the landing page build in Claude Code, approved by you', 'run'],
    ['Today', '9:02 AM', 'scout', 'Pulled Northline Studio’s fall prices', 'run'],
    ['Today', '8:40 AM', 'scout', 'Handed the first price ladder to Librarian', 'hand', 'librarian', 'Filed Scout’s price ladder under VYCE / Solace'],
    ['Today', '8:12 AM', 'ledger', 'Atlas Knit quoted $14.20 a tee at 150 pieces, quote 3 of 5', 'done'],
    ['Today', '8:05 AM', 'scout', 'Started comparing price ladders across 14 streetwear brands', 'run'],
    ['Today', '8:00 AM', 'sync', 'Daily check found 3 differences across the 5 coding tools', 'done'],
    ['Today', '7:55 AM', 'ledger', 'Fernway Mills quoted $15.85 a tee', 'done'],
    ['Today', '7:42 AM', 'ledger', 'Coastline Mfg quoted $16.40 a tee', 'done'],
    ['Today', '7:15 AM', 'triage', 'Sent a portrait session enquiry to Lister', 'hand', 'lister', 'Got a portrait session enquiry from Triage'],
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
    ['Sat', '7:20 PM', 'lister', 'Photo export stopped at 9 of 23. The source files were unavailable; Friday’s run retries', 'warn'],
    ['Fri', '7:04 AM', 'lister', 'Refreshed titles and alt text on 12 galleries', 'done'],
    ['Fri', '12:40 AM', 'sketch', 'Drew the crew tee mockup v3', 'done'],
    ['Thu', '10:15 PM', 'sketch', 'Drew the studio short v2', 'done'],
    ['Thu', '9:05 PM', 'sketch', 'Revised the blank tank from your notes', 'done'],
    ['Thu', '3:10 PM', 'builder', 'Fixed the booking form on mobile', 'done'],
    ['Wed', '4:10 PM', 'tailor', 'Wrote the quant research resume for Kestrel Partners', 'done']
  ].map(([d, t, id, x, k, to, rx]) => ({ d, t, id, x, k, to, rx }));
  const DAYS = { Today: 'Today', Mon: 'Yesterday', Sun: 'Sunday', Sat: 'Saturday', Fri: 'Friday', Thu: 'Thursday', Wed: 'Wednesday' };

  /* ---------- the live feed: what streams in while a page is open. to/rx: a handoff (it draws a light trail in the city) ---------- */
  const NOTES = [['Tempo run, Oct 20', 'Training'], ['Lab 214 sync prep', 'Research'], ['Atlas Knit quote', 'VYCE / Solace'], ['Fathom cover letter', 'Career'],
    ['Photography gallery plan', 'Inbox'], ['Threshold paper outline', 'Research'], ['Long run fueling', 'Training'], ['Marcus birthday ideas', 'Inbox']];
  /* only working agents act live; scheduled ones just receive handoffs for their next run. Handoffs come every other event so trails fly often */
  const BRANDS = ['Afterform', 'Fellside Studio', 'Quiet District', 'Ridge & Rye', 'Switchback Studio'];
  const filed = () => { const n = NOTES[S().notes % NOTES.length]; return `Filed “${n[0]}” under ${n[1]}`; };
  const FEED = [
    { id: 'recruiter', x: () => `Scanned board ${boards()} of 40. ${matches()} postings match so far`, bump: 'boards', on: () => boards() < 40 },
    { id: 'scout', x: 'Handed the updated price ladder to Librarian', to: 'librarian', rx: 'Filed Scout’s updated price ladder under VYCE / Solace' },
    { id: 'builder', x: 'Built the gallery card for the portrait collection' },
    { id: 'librarian', x: 'Sent Reader 2 papers for tonight’s index', to: 'reader', rx: 'Queued 2 papers from Librarian for the 2:00 AM index' },
    { id: 'scout', x: () => `Added ${BRANDS[S().brands - 9]} to the price ladder, ${S().brands + 1} of 14 brands`, bump: 'brands', on: () => S().brands < 14 },
    { id: 'builder', x: 'Sent the portfolio preview to Librarian for your step 5 review', to: 'librarian', rx: 'Filed Builder’s grid preview for your review' },
    { id: 'librarian', x: filed, bump: 'notes' },
    { id: 'librarian', x: 'Sent Sketch the VYCE / Solace color notes for Thursday', to: 'sketch', rx: 'Got the color notes from Librarian for Thursday' },
    { id: 'ledger', x: 'Sent Northbound Apparel a reminder about the 150-piece quote' },
    { id: 'recruiter', x: 'Handed the shortlist to Librarian', to: 'librarian', rx: 'Filed Recruiter’s shortlist under Career' },
    { id: 'builder', x: 'Checked the grid at 375px wide. Nothing overflows' },
    { id: 'librarian', x: 'Sent Lister the portrait session enquiry', to: 'lister', rx: 'Queued the portrait session enquiry for Friday' },
    { id: 'recruiter', x: 'Sent 2 new postings to Tailor', to: 'tailor', rx: 'Queued 2 postings from Recruiter for 11:00 AM' },
    { id: 'sync', x: 'Copied the Google Calendar MCP config into Cursor', on: () => approved() },
    { id: 'scout', x: 'Pulled Form & Co’s fall prices: tee $48, shorts $56' },
    { id: 'librarian', x: 'Sent Scribe 2 new comments from Dr. Reyes on Methods', to: 'scribe', rx: 'Got 2 new comments from Dr. Reyes for tonight’s draft' },
    { id: 'librarian', x: filed, bump: 'notes' },
    { id: 'ledger', x: 'Handed the new unit costs to Librarian', to: 'librarian', rx: 'Filed Ledger’s unit costs under VYCE / Solace' },
    { id: 'ledger', x: 'Logged Atlas Knit’s quote in unit-costs.xlsx' }
  ];
  /* next event for a scope ('all' or a building id); each page keeps its own place in the feed */
  function nextEvent(scope) {
    if (H.live) return null;
    const s = S(), n = FEED.length;
    let i = s.cursor[scope] || 0;
    for (let k = 0; k < n; k++, i = (i + 1) % n) {
      const f = FEED[i];
      const capability=f.bump === 'notes' ? 'local.write' : f.id==='sketch'||f.id==='scribe'||f.id==='herald' ? 'draft' : 'read';
      if (!A[f.id] || (f.to && !A[f.to]) || s.paused[f.id] || H.policy.decision(f.id,capability)!=='allow' || (f.to && H.policy.decision(f.to,'local.write')!=='allow') || (f.on && !f.on())) continue;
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
  /* live: the brain's runs (one row per job or scheduler run), newest first */
  const KIND = { run: 'run', done: 'done', need: 'need', fail: 'warn', cancel: 'warn', pause: 'warn' };
  const dayOf = (d) => { if (d === 0) return 'Today'; if (d === -1) return 'Yesterday'; const x = new Date(); x.setDate(x.getDate() + d); return x.toLocaleDateString('en-US', { weekday: 'long' }); };
  const liveLog = () => H.data.list('runs').filter(r => A[r.id]).slice().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .map(r => ({ d: dayOf(r.d), t: r.t, id: r.id, x: r.x, k: KIND[r.out] || 'done' }));
  const allLog = () => H.live ? liveLog() : S().live.concat(LOG).filter(e => A[e.id] && (!e.to || A[e.to]));   /* sample log rows only for agents the source has */
  /* an agent's own log, including what others handed to it */
  const logFor = (id) => allLog().filter(e => e.id === id || (e.to === id && !S().paused[id])).map(e => (e.id === id ? e : Object.assign({}, e, { x: e.rx, k: 'got', from: e.id })));

  /* ================= City view: an isometric city on a round table, Helios HQ in the middle ================= */
  /* Ground plane (x, y, height z) to the 900 x 516 viewBox: a 30 degree isometric projection, HQ at the centre. */
  /* BS: buildings are drawn 1.12x about their own footprint so the city fills the table; ORB_UP: the orb's centre above the HQ roof */
  /* the orb's visible shell is about 0.37 of its canvas, so ORB_UP lifts it clear of the roof pad (ry 23.8) by about 6 */
  /* MODELS: the Blender building library from city3d.py (sections/agents-art.js): per model its tiers, beacon and sprite.
     Each building names its model; the SVG draws only what changes live: window colours, figures, beacons and the pad ring */
  const VW = 900, VH = 522, CX = 450, CY = 282, KC = 0.866, KS = 0.5, RG = 316, FH = 24, D = 188, BS = 1.12, ORB = 150, ORB_UP = 86, LABY = 44, PAD_RY = 30 * 0.7071 * 1.12, GI = 1;
  const P = (x, y, z) => [CX + (x - y) * KC, CY + (x + y) * KS - (z || 0)];
  const f1 = (v) => Math.round(v * 10) / 10;
  const xy = (p) => f1(p[0]) + ',' + f1(p[1]);
  const pc = (v, of) => f1(v / of * 100) + '%';
  /* tiers from the ground up: footprint (w x d with corner radius r, or c = round), base z, height h, lobby, agent floors n */
  /* by day (Apollo) the daytime sprite set, when it has loaded; same keys, tiers and beacons, only the images differ */
  const ART = () => (window.HeliosTheme && HeliosTheme.resolved() === 'apollo' && window.HeliosCityArtDay) || window.HeliosCityArt || {};
  const MODELS = ART;
  const model = (bid) => MODELS()[B[bid].model];
  const floorsOf = (mid) => MODELS()[mid].tiers.reduce((n, t) => n + t.n, 0);
  const EMPTY = { s: 'off' };   /* a floor with no agent yet: dark glass */
  /* sites: the canonical five as drawn, then added buildings on the free points of a D grid, nearest the centre first */
  const LATTICE = [];
  /* the diagonal x = y projects onto HQ's own screen column (in front of it, or behind it under the orb), so it stays empty;
     at equal distance the flanks (small |x + y|) fill before the front and back */
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (i !== j) LATTICE.push([i * D, j * D]);
  LATTICE.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]) || Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]) || (b[0] + b[1]) - (a[0] + a[1]) || a[0] - b[0]);
  let SITE = {}, PAINT = [], CK = 1;
  function layout() {
    SITE = { 'b-clothing': [-D, 0], 'b-print': [0, -D], 'b-hq': [0, 0], 'b-career': [0, D], 'b-research': [D, 0] };
    const taken = new Set(Object.values(SITE).map(String));
    ORDER.filter(b => !SITE[b]).forEach(b => { const q = LATTICE.find(p => !taken.has(String(p))); taken.add(String(q)); SITE[b] = q; });
    PAINT = ORDER.slice().sort((a, b) => (SITE[a][0] + SITE[a][1]) - (SITE[b][0] + SITE[b][1]) || SITE[a][0] - SITE[b][0]);   /* back to front */
    /* CK: the city shrinks about the centre until every footprint sits inside the grid ring and every beacon clears the top */
    CK = 1;
    ORDER.forEach(b => {
      const m = model(b), [x, y] = SITE[b];
      const r = BS * Math.max(...m.tiers.map(t => Math.hypot(Math.abs(t.dx || 0) + (t.c || t.w / 2), Math.abs(t.dy || 0) + (t.c || t.d / 2))));
      CK = Math.min(CK, RG * 0.88 / (Math.hypot(x, y) + r));
      const top = P(x, y, 0)[1] - BS * (m.beacon[2] + 6);
      if (top < 6) CK = Math.min(CK, (CY - 6) / (CY - top));
    });
  }
  /* city space to stage space (the table itself never scales) */
  const sx = (v) => CX + CK * (v - CX), sy = (v) => CY + CK * (v - CY);
  /* colours from the --cv- / --bd- tokens in agents.css, by key: wallL reads --bd-wall-l. Read at render, since pages draw again on a theme change */
  const tones = (pre, keys) => Object.fromEntries(keys.split(' ').map(k => [k, HeliosTheme.css(pre + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()))]));
  let BODY, GLASS, CV;
  const tint = () => {
    BODY = tones('--cv-body-', 'l r'); CV = tones('--cv-', 'rimL rimR dome domeShade edge');
    GLASS = { run: tones('--cv-glass-run-', 'l r m fig'), need: tones('--cv-glass-need-', 'l r m fig'), sched: tones('--cv-glass-sched-', 'l r m'), off: tones('--cv-glass-off-', 'l r m') };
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
  function ribbon(ch, fz, a, art) {
    const g = GLASS[a.s] || GLASS.sched, L = cum(ch), w = art ? ch : trim(ch, 6, L[L.length - 1] - 6), WL = cum(w), wl = WL[WL.length - 1];
    const z0 = fz + 7, z1 = fz + 18;
    /* over a sprite the colour is screened onto the rendered glass, so its reflections and mullions show through */
    let s = art ? `<g class="cv-glass">${band(w, z0, z1, g.l, g.r)}</g>` : band(w, z0, z1, g.l, g.r);
    const n = art ? 0 : Math.max(2, Math.round(wl / 11));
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
    const [gx, gy] = SITE[bid], [, st] = bStatus(bid), md = model(bid), art = md.src ? md : null;
    /* one lit window band per model floor; when the building has more floors than the model, the top band carries the rest */
    const lv = onFloors(bid), nf = md.tiers.reduce((n, t) => n + t.n, 0);
    const floors = Array.from({ length: nf }, (_, i) => { const s = floorState(i < nf - 1 ? lv[i] || [] : lv.slice(i).flat()); return s ? { s } : null; });
    let s = '', fi = 0, top = null, base = 0, lo = [1e9, 1e9], hi = [-1e9, -1e9];
    md.tiers.forEach((t, ti) => {
      const cx = gx + (t.dx || 0), cy = gy + (t.dy || 0), pts = t.c ? circ(cx, cy, t.c) : rrect(cx, cy, t.w, t.d, t.r);
      const z0 = t.z, z1 = t.z + t.h, ch = front(pts);
      pts.forEach(p => [z0, z1].forEach(z => { const q = P(p[0], p[1], z); lo = [Math.min(lo[0], q[0]), Math.min(lo[1], q[1])]; hi = [Math.max(hi[0], q[0]), Math.max(hi[1], q[1])]; }));
      if (!ti) base = Math.max(...ch.map(p => P(p[0], p[1], 0)[1]));
      if (art) {
        const gl = front(t.c ? circ(cx, cy, t.c - GI) : rrect(cx, cy, t.w - 2 * GI, t.d - 2 * GI, t.r - GI));
        for (let k = 0; k < t.n; k++, fi++) s += ribbon(gl, z0 + (t.lobby || 0) + k * FH, floors[fi] || EMPTY, true);
        top = P(cx, cy, z1 + (t.dome || 0) * 0.9);
        return;
      }
      s += band(ch, z0, z1, BODY.l, BODY.r);
      for (let k = 0; k < t.n; k++, fi++) {
        const fz = z0 + (t.lobby || 0) + k * FH;
        if (k || t.lobby) s += `<path class="cv-slab" d="${line(ch, fz)}"/>`;
        s += ribbon(ch, fz, floors[fi] || EMPTY);
      }
      s += `<path class="cv-edge" d="M${xy(P(ch[0][0], ch[0][1], z1))}L${line(ch, z0).slice(1)}L${xy(P(ch[ch.length - 1][0], ch[ch.length - 1][1], z1))}"/>` +
        `<path class="cv-top" d="M${pts.map(p => xy(P(p[0], p[1], z1))).join('L')}Z"/>`;
      if (t.dome) {
        const c = P(cx, cy, z1), rx = t.dome * 1.2247, ry = t.dome * 0.7071, hz = t.dome * 0.85, L0 = [c[0] - rx, c[1]], R0 = [c[0] + rx, c[1]];
        s += `<path d="M${xy(L0)}A${f1(rx)} ${f1(ry + hz)} 0 0 1 ${xy(R0)}A${f1(rx)} ${f1(ry)} 0 0 1 ${xy(L0)}Z" fill="${CV.dome}" stroke="${CV.edge}"/>` +
          `<path d="M${xy(L0)}A${f1(rx)} ${f1(ry + hz)} 0 0 1 ${f1(c[0])},${f1(c[1] - ry - hz)}L${f1(c[0])},${f1(c[1] + ry)}A${f1(rx)} ${f1(ry)} 0 0 1 ${xy(L0)}Z" fill="${CV.domeShade}"/>` +
          `<path class="cv-edge" d="M${xy(L0)}A${f1(rx)} ${f1(ry + hz)} 0 0 1 ${xy(R0)}"/>`;
        top = [c[0], c[1] - ry - hz];
      } else top = P(cx, cy, z1);
    });
    let roof = top;
    if (bid === 'b-hq') {
      roof = P(gx, gy, 118);
      s += `<ellipse class="cv-pad" cx="${f1(roof[0])}" cy="${f1(roof[1])}" rx="${f1(30 * 1.2247)}" ry="${f1(30 * 0.7071)}"/>`;
    } else {
      const m = art ? P(gx + md.beacon[0], gy + md.beacon[1], md.beacon[2]) : [top[0], top[1] - 16];
      s += (art ? '' : `<path class="cv-mast" d="M${xy(top)}L${xy(m)}"/>`) + `<circle class="cv-beacon ${st}" cx="${f1(m[0])}" cy="${f1(m[1])}" r="2.6"/>`;
      top = m; lo[1] = Math.min(lo[1], m[1]);
    }
    /* scale about the footprint centre; roof: where light trails start and end; top: the mast tip, or the orb centre on HQ */
    const o = P(gx, gy, 0), k = (p) => [o[0] + BS * (p[0] - o[0]), o[1] + BS * (p[1] - o[1])];
    roof = k(roof);
    /* the sprite was rendered at the centre site; the camera is orthographic, so moving it to this site is a plain shift */
    const img = art ? `<image href="${art.src}" x="${f1(art.x + o[0] - CX)}" y="${f1(art.y + o[1] - CY)}" width="${art.w}" height="${art.h}" preserveAspectRatio="none"/>` : '';
    return { svg: `${img}<g transform="translate(${f1(o[0] * (1 - BS))} ${f1(o[1] * (1 - BS))}) scale(${BS})">${s}</g>`, roof,
      top: bid === 'b-hq' ? [CX, roof[1] - ORB_UP] : k(top), base: k([0, base])[1], box: k(lo).concat(k(hi)) };
  }

  /* the table: a round surface with a day dial on its rim. Ticks every 15 minutes (each one is a Triage run),
     majors every 3 hours; the ticks up to now are lit, and dots mark the other agents' runs today */
  const RUNS = [[60, 'Recruiter found 4 new postings at 1:00 AM'], [120, 'Reader rebuilt the paper index at 2:00 AM'], [330, 'Herald wrote the briefing at 5:30 AM'],
    [360, 'Reader sent the daily digest at 6:00 AM'], [480, 'Sync checked the 5 coding tools at 8:00 AM'], [660, 'Tailor runs at 11:00 AM, after your review'], [1260, 'Scribe drafts the Results section at 9:00 PM']];
  function table() {
    const pts = circ(0, 0, RG, 120), rx = RG * 1.2247, ry = RG * 0.7071, now = nowMin() / 1440;
    const on = (f, k) => [CX + k * rx * Math.sin(f * 2 * Math.PI), CY - k * ry * Math.cos(f * 2 * Math.PI)];
    let s = band(front(pts), -9, 0, CV.rimL, CV.rimR) + `<path class="cv-table" d="${line(pts, 0)}Z"/>`;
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
      : k === 'hand' ? `<span class="ac-where">To ${esc(A[e.to].n)}</span>` : `<span class="ac-where">${esc(b.name)}</span>`;
    const when = e.d === 'Today' ? e.t : `${DAYS[e.d]} ${e.t}`;
    return `<div class="ac-ev ${k}${o.fresh ? ' fresh' : ''}" tabindex="0"${ai(`${a.n}, ${when}\n${e.x}. ${a.role} agent in the ${b.name} building.`, 'agent')}>` +
      `<time class="num">${e.t}</time>${o.compact ? '' : `<span class="dot ${k === 'need' ? 'need' : k === 'warn' ? 'warn' : dotFor(a)}" aria-hidden="true"></span>`}` +
      `<span class="ac-ev-t"><b>${esc(a.n)}</b> ${esc(e.x)}</span>${o.compact ? '' : `<span class="ac-ev-r">${trail}</span>`}</div>`;
  }

  function needsPanel() {
    if (H.live) {   /* agents stopped on a question or an approval; the decision itself is on Jobs */
      const waiting = IDS.map(ag).filter(a => a.s === 'need');
      return h.panel('Needs you', waiting.length ? `${waiting.length} waiting` : 'All clear', waiting.length ? waiting.map(a => `<div class="item" tabindex="0"${aiAgent(a)}><div class="t">${esc(a.n)} needs you</div>` +
        `<div class="act"><span class="s">${esc(a.task)}</span><a class="btn sm" href="#/command/jobs">Open Jobs</a></div></div>`).join('') : h.empty('Nothing needs you right now.'),
        { status: waiting.length ? 'you' : 'ok', foot: 'Agents never send, buy or install anything without your approval.' });
    }
    const s = S();
    const sync = approved()
      ? `<div class="item" tabindex="0"${ai('Google Calendar MCP in Cursor\nApproved. Sync is installing it now.', 'job')}><div class="t">Google Calendar MCP</div><div class="s">Approved. Sync is installing it in Cursor.</div></div>`
      : `<div class="item" tabindex="0"${ai('Install Google Calendar MCP in Cursor\nSync wants to add the Google Calendar MCP server to Cursor so it matches Claude Code and Codex. It can read and create events.', 'job', 'Approve install|See what it can access')}>` +
        `<div class="t">Install Google Calendar MCP in Cursor</div><div class="s">Cursor is the only coding tool without it</div>` +
        `<div class="act"><span class="s">From Sync, 9:22 AM</span>${h.button('Approve', { variant: 'primary', attrs: 'data-ac="approve"' })}</div></div>`;
    const apps = s.reviewed
      ? `<div class="item" tabindex="0"${ai('Review 3 internship applications\nYou opened the drafts. Recruiter never sends them. Review the drafts, then send them yourself in the source app.', 'job')}><div class="t">Review 3 internship applications</div><div class="s">Drafts opened. Recruiter never sends them. Review the drafts, then send them yourself in the source app.</div></div>`
      : `<div class="item" tabindex="0"${ai('Review 3 internship applications\nRecruiter drafted applications to Fathom Systems, Brightline Energy and Northbeam Analytics; Tailor matched your resume to each. Recruiter drafts only. Send reviewed applications yourself in the source app.', 'job', 'Review applications|Open source app to send')}>` +
        `<div class="t">Review 3 internship applications</div><div class="s">Fathom Systems, Brightline Energy and Northbeam Analytics</div>` +
        `<div class="act"><span class="s">From Recruiter, 9:40 AM</span>${h.button('Review', { variant: 'primary', attrs: 'data-ac="review"' })}</div></div>`;
    const n = (approved() ? 0 : 1) + (s.reviewed ? 0 : 1);
    return h.panel('Needs you', n ? `${n} waiting` : 'All clear', apps + sync, { status: n ? 'you' : 'ok', foot: 'Agents never send, buy or install anything without your approval.' });
  }

  /* ---------- City view ---------- */
  function cityView() {
    FIGS.length = 0;
    tint(); layout();
    const c = counts(), built = {}, labs = [], hots = [];
    let leads = '';
    PAINT.forEach(b => { built[b] = building(b); });
    ORDER.forEach(bid => {
      /* the back row (Clothing line and Photography to start) is named on one row above the city; the rest under their bases.
         g: the building in stage space */
      const r = built[bid], [st, t] = bStatus(bid), b = B[bid], down = SITE[bid][0] + SITE[bid][1] >= 0;
      const g = { top: [sx(r.top[0]), sy(r.top[1])], base: sy(r.base), box: [sx(r.box[0]), sy(r.box[1]), sx(r.box[2]), sy(r.box[3])] };
      /* Research lab's label sits on the rim near 9 to 11 AM; while the now index is there, it steps up and left */
      const nudge = bid === 'b-research' && Math.abs(nowMin() / 1440 * 360 - 147) < 20 ? 10 : 0;
      const ax = (down ? sx(P(SITE[bid][0], SITE[bid][1], 0)[0]) : g.top[0]) - nudge, ay = (down ? g.base + 12 : LABY) - nudge;
      if (!down && g.top[1] - 10 > ay) leads += `<path class="cv-lead" data-b="${bid}" d="M${f1(ax)},${f1(g.top[1] - 6)}V${ay + 5}"/>`;
      labs.push(`<div class="cv-lab${down ? ' down' : ''}" data-b="${bid}" style="left:${pc(ax, VW)};top:${pc(ay, VH)}"><b>${esc(b.name)}</b><span class="${t}">${st}</span></div>`);
      const x0 = Math.min(g.box[0], ax - 60) - 6, x1 = Math.max(g.box[2], ax + 60) + 6;
      const y0 = (down ? (bid === 'b-hq' ? g.top[1] - ORB * CK * 0.42 : g.box[1]) : ay - 38) - 6, y1 = (down ? ay + 38 : g.box[3]) + 6;
      const desc = bDesc(bid);
      hots.push(`<a class="cv-hot" href="#/agents/${bid}" data-b="${bid}" style="left:${pc(x0, VW)};top:${pc(y0, VH)};width:${pc(x1 - x0, VW)};height:${pc(y1 - y0, VH)}"` +
        ` aria-label="${esc(b.name)}, ${esc(st.toLowerCase())}"${ai(desc, 'building')}></a>`);
    });
    /* where trails start and end: each roof (on HQ, the pad's centre; route() moves the end to the rim) */
    TOPS = {}; ORDER.forEach(b => { TOPS[b] = built[b].roof; });
    const hand = lastHand();
    const stage = `<div class="cv-stage${window.HeliosCityArtDay && ART() === window.HeliosCityArtDay ? ' day' : ''}">` +
      `<svg class="cv-svg" viewBox="0 0 ${VW} ${VH}" aria-hidden="true" focusable="false">${table()}` +
      `<g transform="translate(${f1(CX * (1 - CK))} ${f1(CY * (1 - CK))}) scale(${f1(CK * 1000) / 1000})">${routes()}` +
      PAINT.map(b => `<g class="cv-b" data-b="${b}">${built[b].svg}</g>`).join('') +
      `<g class="cv-links">${links()}</g>` +
      `<g class="cv-trails">${hand ? `<path class="cv-arc" d="${arcD(A[hand.id].b, A[hand.to].b)}"/>` : ''}</g></g>${leads}</svg>` +
      `<canvas class="cv-orb" style="left:50%;top:${pc(sy(built['b-hq'].top[1]), VH)};width:${pc(ORB * CK, VW)}" aria-hidden="true"></canvas>` +
      hots.join('') + `<div class="cv-labs" aria-hidden="true">${labs.join('')}</div><div class="cv-co" role="status" hidden></div></div>`;

    const keys = `<span class="cv-keys" aria-hidden="true"><span class="cv-key run">Working</span><span class="cv-key need">Needs you</span><span class="cv-key">Scheduled</span><span class="cv-key trail">Handoff</span></span>`;
    const foot = `<div class="cv-status" tabindex="0"${ai(`Agent city status\n${IDS.length} agents: ${c.w} working, ${c.q} waiting on you, ${c.n} scheduled, ${c.p} idle.`, 'metric')}>` +
      `${h.strip({ w: c.w, q: c.q, n: c.n + c.p })}<span><b class="num arc">${c.w}</b> working</span><span><b class="num ember">${c.q}</b> waiting on you</span>` +
      `<span><b class="num">${c.n}</b> scheduled</span><span><b class="num">${c.p}</b> idle</span></div><span class="cv-runs">${H.live ? dayRuns() : '107 runs in the last 24 hours, none failed.'}</span>`;
    const city = h.panel('City', `${IDS.length} agents in ${ORDER.length} buildings`, stage, { status: 'run', cls: 'cv', head: keys, foot });

    const latest = h.panel('Latest activity', 'Live', `<div class="ac-log ac-compact" data-feed="city">${allLog().slice(0, 5).map(e => logRow(e, { compact: true })).join('')}</div>`,
      { status: 'run', foot: `<a href="#/agents/activity">Open live activity</a>` });
    const next = [[600, 'triage', 'sorts the inbox', 'Every 15 minutes'], [660, 'tailor', 'tailors 3 resumes', 'After you review the drafts'],
      [1260, 'scribe', 'drafts the Results section', 'Tonight, 1,980 of 3,000 words so far'], [1500, 'recruiter', 'searches overnight', 'Tomorrow, while you sleep'],
      [1770, 'herald', 'writes the briefing', 'Tomorrow morning']].map(([m, id, what, sub]) => {
      const a = ag(id), [t, u] = fm(m).split(' ');
      return `<div class="ev" tabindex="0"${ai(`${a.n} ${what}\nNext run ${fm(m)}. ${sub}. ${a.cadence}.`, 'agent')}><time>${t}<small>${u}</small></time><div><div class="t">${a.n} <span class="ac-dim">${what}</span></div><div class="s">${sub}</div></div></div>`;
    }).join('');
    const soon = IDS.map(ag).filter(a => !a.paused && a.at).sort((x, y) => x.at.localeCompare(y.at)).slice(0, 5);
    const upcoming = H.live ? h.panel('Next runs', 'Scheduled', soon.length ? soon.map(a => `<div class="ev" tabindex="0"${aiAgent(a)}><time>${esc(a.next)}</time><div><div class="t">${esc(a.n)}</div><div class="s">${esc(a.cadence)}</div></div></div>`).join('')
      : h.empty('Nothing is scheduled. Agents that run when you ask wait for a job.'), { foot: `<a href="#/agents/schedules">Open schedules</a>` })
      : h.panel('Next runs', `From ${fm(nowMin())}`, next, { foot: `<a href="#/agents/schedules">Open schedules</a>` });
    const sub = H.live ? `${word(c.w)} ${c.w === 1 ? 'agent is' : 'agents are'} working${c.q ? `, ${c.q} waiting on you` : ''}.`
      : `${word(c.w)} ${c.w === 1 ? 'agent is' : 'agents are'} working${c.q ? ' and Sync is waiting on you' : ''}. Herald writes tomorrow’s briefing at 5:30 AM.`;
    return h.pageHead('Agent city', sub,
      h.button(c.p === IDS.length ? 'Resume all' : 'Pause all', { variant: 'ghost', icon: c.p === IDS.length ? 'play' : 'pause', attrs: 'data-ac="pause-all"' }) +
      (H.live ? h.button('New building', { variant: 'ghost', icon: 'building', attrs: 'data-ac="new-building"' }) : '') + h.button('New agent', { icon: 'plus', attrs: 'data-ac="new"' })) +
      city + `<div class="ac-trio">${needsPanel()}${latest}${upcoming}</div>` + cityList();
  }
  let TOPS = {};
  /* standing connections between buildings: one quiet dotted arc per pair, lit with either building on hover */
  function links() {
    const seen = new Set();
    return LINKS.map(l => [A[l.f].b, A[l.t].b]).filter(([f, t]) => f !== t && !seen.has(f + t) && seen.add(f + t)).map(([f, t]) => `<path class="cv-link" data-f="${f}" data-t="${t}" d="${arcD(f, t)}"/>`).join('');
  }
  /* narrow canvases: the same buildings as a list under the city */
  function cityList() {
    return `<div class="cv-list mfd"><div class="rows">${ORDER.map(bid => { const [st, t] = bStatus(bid), b = B[bid];
      return `<a class="row" href="#/agents/${bid}"${ai(bDesc(bid), 'building')}><span class="row-lead">${h.icon('building', 's16')}</span><span class="row-main"><span class="row-title">${esc(b.name)}</span>` +
        `<span class="row-meta">${esc(b.agents.map(id => A[id].n).join(', '))}</span></span><span class="row-trail">${h.pill(st, t || 'sched')}</span></a>`; }).join('')}</div></div>`;
  }
  /* the hover readout for a building */
  function callout(bid) {
    const b = B[bid], [st, t] = bStatus(bid);
    return `<div class="cv-co-h"><b>${esc(b.name)}</b><span class="${t}">${st}</span></div>` + b.agents.map(id => {
      const a = ag(id);
      return `<div class="cv-co-r"><span class="dot ${a.s === 'run' ? 'run' : a.s === 'need' ? 'need' : 'off'}"></span><span class="cv-co-n"><b>${esc(a.n)}</b><span>${esc(workplace(a))}</span></span><em class="num${a.s === 'run' ? ' arc' : a.s === 'need' ? ' ember' : ''}">${esc(a.s === 'sched' ? a.next.split(',')[0] : a.read)}</em></div>`;
    }).join('');
  }

  /* ================= A building: a cutaway of shared workspaces ================= */
  const it = (label, ctx, actions) => ` tabindex="0"${ai(label + '\n' + ctx, '', actions)}`;
  /* Sketch's mockups as front-view flats in the VYCE / Solace colourway: fog body, one arc trim stripe, dashed stitching, the chest mark */
  const GARMENT = {
    singlet: '<path class="g" d="M19 4h4q9 13 18 0h4q1 14 8 20l-2 42q-19 5-38 0l-2-42q7-6 8-20z"/><path class="tr" d="M12.3 44H51.7l-.2 4H12.5z"/><path class="st" d="M24.5 6q7.5 10 15 0M14 61.5q18 4 36 0"/><circle class="mk" cx="39" cy="31" r="2.6"/>',
    tee: '<path class="g" d="M25 5q7 6 14 0l13 5 8 15-8 4-3-5v42q-17 4-34 0V24l-3 5-8-4 8-15z"/><path class="tr" d="M16 36H48v3.6H16z"/><path class="st" d="M26.6 6.6q5.4 4.6 10.8 0M58.9 22.8l-8 4M5.1 22.8l8 4M17 62.5q15 3.5 30 0"/><circle class="mk" cx="39" cy="22" r="2.6"/>',
    short: '<path class="g" d="M12 8h40l4.5 46q-8 3-14.5 1L32 30l-10 25q-6.5 2-14.5-1z"/><path class="tr" d="M12.6 14h3.4l-4 39.4-3.7-.6zM51.4 14H48l4 39.4 3.7-.6z"/><path class="st" d="M12.6 14h38.8M43.2 52.3q5.8 1.3 12.7-.9M20.8 52.3q-5.8 1.3-12.7-.9"/><path class="ln" d="M30.5 14q-1.5 4 .5 7M33.5 14q1.5 4-.5 7"/><circle class="mk" cx="44" cy="25" r="2.6"/>'
  };
  const qrow = (name, val, sub, cls, tip) => `<div class="bd-q${cls ? ' ' + cls : ''}"${tip || ''}><span>${name}</span><b class="num">${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const counts3 = (rows) => `<ul class="bd-counts">${rows.map(([n, l, ctx, t]) => `<li tabindex="0"${ai(`${n} ${l}\n${ctx}`, 'metric')}><b class="num${t ? ' ' + t : ''}">${n}</b>${l}</li>`).join('')}</ul>`;
  const OUT = {
    scout: () => ['Price ladder so far', `<table class="table bd-t"><thead><tr><th>Brand</th><th class="r">Tee</th><th class="r">Short</th></tr></thead><tbody>` +
      [['District Supply', 64, 74], ['Northline Studio', 58, 68], ['Form & Co', 48, 56], ['VYCE / Solace', 42, 54, 1], ['Common Form', 38, 45]].map(([n, s1, s2, me]) =>
        `<tr class="${me ? 'me' : ''}"${it(me ? 'VYCE / Solace price plan' : n + ' prices', me ? `Your plan: heavyweight tee $42, studio short $54, between Form & Co and Northline Studio.` : `Tee $${s1}, short $${s2}. From Scout’s price ladder of 14 streetwear brands.`, 'Compare with VYCE / Solace')}>` +
        `<td>${esc(n)}${me ? ' <span class="faint">your plan</span>' : ''}</td><td class="r">$${s1}</td><td class="r">$${s2}</td></tr>`).join('') + `</tbody></table>`],
    ledger: () => ['Quotes for 150 tees', [['Atlas Knit', '$14.20', 'Lowest', 'lo'], ['Fernway Mills', '$15.85'], ['Coastline Mfg', '$16.40'], ['Northbound Apparel', 'Due Oct 31', '', 'wait'], ['Ridgeway Textiles', 'Due Oct 31', '', 'wait']]
      .map(([n, v, sub, cls]) => qrow(n, v, sub, cls, it(n + ' quote', v.startsWith('$') ? `${v} a heavyweight tee at 150 pieces. Your target is $12.50.` : `Quote for 150 heavyweight tees, due Oct 31. Ledger checks hourly.`, 'Ask for a better price|Compare quotes'))).join('')],
    sketch: () => ['Latest mockups, 6 of 9', `<div class="bd-mocks">` + [['singlet', 'Blank tank', 'Tank', 'v2', 'Drawn Thursday night from your notes.'],
      ['tee', 'Crew tee', 'Crew tee', 'v3', 'Drawn early Friday, Oct 16.'], ['short', 'Studio short', 'Shorts', 'v2', 'Drawn Thursday night.']]
      .map(([k, n, cap, v, ctx]) => `<figure class="bd-mock"${it(`${n} mockup ${v}`, `VYCE / Solace streetwear, drawn by Sketch: fog body with a sky trim stripe and the chest mark. ${ctx}`, 'Request changes|Compare versions')}>` +
        `<svg viewBox="0 0 64 72" aria-hidden="true">${GARMENT[k]}</svg><figcaption>${cap} <span>${v}</span></figcaption></figure>`).join('') + `</div>`],
    builder: () => ['Preview, step 4 of 7', `<div class="bd-wire"${it('Photography portfolio preview', 'Done: scaffold, hero and copy. Now: the portfolio grid. Next: client booking, mobile and deploy. Preview link after step 5.', 'Show me the grid|What’s left?')}><svg viewBox="0 0 120 84" aria-hidden="true">` +
      `<rect class="fr" x=".5" y=".5" width="119" height="83" rx="6"/><path class="ln" d="M1 10h118"/><circle class="ln" cx="7" cy="5.5" r="1.4"/><circle class="ln" cx="12" cy="5.5" r="1.4"/>` +
      `<rect class="done" x="8" y="16" width="104" height="17" rx="3"/>` + [8, 44, 80].map(x => [39, 54].map(y => `<rect class="now" x="${x}" y="${y}" width="32" height="12" rx="2.5"/>`).join('')).join('') +
      `<rect class="todo" x="8" y="71" width="104" height="6" rx="2"/></svg><p class="bd-cap">Hero and copy done. The portfolio grid is in progress; booking, mobile and deploy come next.</p></div>`],
    lister: () => ['Portfolio collections', [['Portraits', '8 selects'], ['Brand stories', '6 selects'], ['Events', '9 selects']]
      .map(([n, v]) => qrow(n, v, '', '', it(n, `${v} in the portfolio shortlist. Lister refreshes titles and alt text on Friday.`, 'Improve this gallery'))).join('') +
      `<div class="bd-fail"${it('Saturday’s photo export', 'Stopped at 9 of 23 photos when the source files became unavailable. Friday’s run retries the other 14.', 'Retry it now')}><div class="bd-bar"><i style="width:${f1(9 / 23 * 100)}%"></i></div><span>Photo export stopped at 9 of 23 on Saturday. Friday’s run retries.</span></div>`],
    recruiter: () => ['Best fits so far', [['Fathom Systems', 'Data science intern', '92%'], ['Brightline Energy', 'Quant analyst intern', '88%'], ['Northbeam Analytics', 'Analytics intern', '85%']]
      .map(([n, r, fit]) => `<div class="bd-q two"${it(`${n}, ${r.toLowerCase()}`, `${fit} fit. Recruiter drafted this application; it waits for your review.`, 'Show me the draft|Tailor my resume for this')}><span>${n}<small>${r}</small></span><b class="num">${fit}</b></div>`).join('') +
      (S().reviewed ? `<p class="bd-cap">You opened the 3 drafts. Recruiter never sends them. Review the drafts, then send them yourself in the source app.</p>` : `<p class="bd-cap ember">3 drafts wait for your review.</p>`)],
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
  const FOLD0 = { Research: 68, Training: 41, 'VYCE / Solace': 37, Career: 29, Inbox: 39 };
  /* Librarian's folder counts follow the notes it files while pages are open */
  function folders() {
    const f = Object.assign({}, FOLD0);
    for (let i = 214; i < S().notes; i++) f[NOTES[i % NOTES.length][1]]++;
    return f;
  }

  const logLine = (e, fresh) => `<li class="${e.k}${fresh ? ' fresh' : ''}"><time class="num">${e.d === 'Today' ? e.t : `${e.d} ${e.t}`}</time><span>${esc(e.x)}</span></li>`;
  function room(a, extra) {
    const drafts = !H.live && a.id === 'recruiter' && !S().reviewed && !a.paused, [ot, ob] = ((!H.live && OUT[a.id]) || (() => ['Output', `<p class="bd-sub">Nothing yet. ${esc(a.n)} files its results here after its first run.</p>`]))();
    const lastRun = H.live && liveLog().find(e => e.id === a.id);
    const tele = H.live ? [['Engine', a.tool], ...(MODEL_TOOLS.includes(a.toolId) ? [['Model', (a.model || 'Tool default') + (a.effort ? `, ${LEVEL_NAME(a.effort).toLowerCase()} thinking` : '')]] : []), ['Last run', lastRun ? `${lastRun.d === 'Today' ? '' : lastRun.d + ' '}${lastRun.t}` : 'Not yet'], ['Next run', a.s === 'off' ? 'Paused' : a.next], ['Uses', a.uses]] : [['Engine', a.tool],
      a.s === 'run' ? ['Uptime', a.always ? '6 days' : dur(nowMin() - a.since)] : a.s === 'need' ? ['Waiting', dur(nowMin() - a.since)] : ['Last run', a.last[0]],
      ['Next run', a.s === 'off' ? 'Paused' : a.next], ['Uses', a.uses]];
    const sub = H.live ? `<p class="bd-sub${a.s === 'need' ? ' ember' : ''}">${a.s === 'need' ? 'Waiting on you' : a.s === 'off' ? 'Paused. Resume it to put it back on its schedule.' : esc(a.cadence)}</p>` : a.s === 'run' && a.pct != null ? h.progress(a.pct, { steps: a.steps, size: 'sm', label: `${a.n} progress`, meta: esc(a.meta) })
      : `<p class="bd-sub${a.s === 'need' ? ' ember' : ''}">${a.s === 'need' ? `Waiting on you since ${fm(a.since)}` : a.s === 'off' ? 'Paused. Resume it to put it back on its schedule.' : esc(a.cadence)}</p>`;
    /* quiet controls first, the strongest at the right end: Pause, Open in chat, Give instructions, then Approve or Review */
    const acts = (H.live && MODEL_TOOLS.includes(a.toolId) ? h.button('Model', { variant: 'ghost', size: 'sm', attrs: `data-ac="engine" data-id="${a.id}" aria-label="Model and thinking for ${esc(a.n)}"` }) : '') + h.button('Permissions', {variant:'ghost', size:'sm', attrs:`data-permission-open="${a.id}"`}) + h.button(a.paused ? 'Resume' : 'Pause', { variant: 'ghost', size: 'sm', icon: a.paused ? 'play' : 'pause', attrs: `data-ac="pause" data-id="${a.id}" aria-label="${a.paused ? 'Resume' : 'Pause'} ${esc(a.n)}"` }) +
      h.button('Open in chat', { variant: 'ghost', size: 'sm', icon: 'message', attrs: `data-ac="chat" data-id="${a.id}" aria-label="Open ${esc(a.n)} in chat"` }) +
      h.button('Give instructions', { size: 'sm', attrs: `data-ac="tell" data-id="${a.id}"` }) +
      (H.live ? h.button('Delete', { variant: 'ghost', size: 'sm', attrs: `data-ac="delete" data-id="${a.id}"` }) : '') +
      (a.s === 'need' ? h.button('Approve', { variant: 'primary', size: 'sm', attrs: 'data-ac="approve"' }) : drafts ? h.button('Review', { variant: 'primary', size: 'sm', attrs: 'data-ac="review"' }) : '');
    return `<section class="bd-room ${a.s}${a.s === 'need' || drafts ? ' attn' : ''}" tabindex="0" data-agent="${a.id}" aria-label="${esc(workplace(a))}, ${esc(a.n)}"${aiAgent(a)}>` +
      `<header class="bd-rh">${h.avatar(ini(a.n), tone(a.s), 'lg')}<div class="bd-id"><h3>${esc(a.n)}</h3><div class="bd-role">${pillFor(a)}<span>${esc(a.role)}</span></div></div><div class="bd-ctl">${acts}</div></header>${extra || ''}` +
      `<div class="bd-body"><dl class="bd-tele">${tele.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` +
      `<div class="bd-work"><p class="bd-task">${esc(a.task)}</p>${sub}<ol class="bd-log" data-log="${a.id}" aria-label="${esc(a.n)}’s latest activity">${logFor(a.id).slice(0, 3).map(e => logLine(e)).join('')}</ol></div>` +
      `<div class="bd-out"><h4>${ot}</h4>${ob}</div></div></section>`;
  }
  /* ---------- inside a building: every floor an isometric room, stacked like an exploded model of the building ----------
     Same 30 degree projection as the city. One canvas behind the floor rows draws every room so the lift can run between them;
     rooms are the .bd-win cells, measured from the page, so each drawing lines up with the floor strip beside it.
     World units: x runs along the right back wall, y along the left back wall, z up */
  const OS = 140;
  const C30 = 0.866, S30 = 0.5, HW = 46, EW = 28, WALK = 34, K = 1.35;   /* wall height, lift footprint, walking speed, figure scale */
  const seeded = (t) => { let x = [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7); return () => (x = (x * 1664525 + 1013904223) >>> 0) / 4294967296; };
  function interior(el, bid) {
    const cv = el.querySelector('.bd-int');
    if (!cv) return null;
    const stack = cv.parentElement, g = cv.getContext('2d'), still = reduced(), font = getComputedStyle(document.body).fontFamily;
    /* the theme's colours, read once: a theme change rebuilds the page, which starts interior() again */
    const IC = tones('--bd-', 'floor grid lip lip2 wallL wallR edge sky town litCool litWarm door poolRun poolNeed rug empty top desk side chair chairL chairR ' +
      'tableTop tableL tableR tableItem potTop potL potR plant shelfTop shelfL shelfR books sofaTop sofaL sofaR kitTop kitL kitR ledCool ledWarm paper paperSide ' +
      'screenBack screenLine glowRun glowNeed head headOff headLine leg ink labelMe sel carry carryInk mark markInk lift liftGlass cable carTop carL carR carStrip');
    const SCREEN = tones('--bd-screen-', 'run need sched off'), CLOTH = tones('--bd-cloth-', 'run need sched off');
    const sel = (el.querySelector('.bd-tile[aria-pressed="true"]') || { dataset: {} }).dataset.id;
    const lv = onFloors(bid), R = {}, people = [], car = { y: 0, q: [], job: null, hold: 0 };
    let W = 0, Hh = 0, raf = 0, last = 0, T = 0, Lw = 200, Ld = 120, hovered = null;
    lv.forEach((list, f) => list.forEach((a, k) => people.push({ a, home: f, f, k, n: list.length, mode: a.s === 'need' ? 'stand' : 'sit', t: 1.5 + Math.random() * 6, x: 0, y: 0, ph: 0 })));
    const P = (r, x, y, z) => [r.ox + (x - y) * C30, r.oy + (x + y) * S30 - (z || 0)];
    /* desks in a grid that fills the floor; the chair sits in front of each desk, toward the viewer */
    const desk = (p) => { const n = p.n, cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * Lw / Ld)))), rows = Math.ceil(n / cols), c = p.k % cols, r = Math.floor(p.k / cols);
      const x0 = p.n <= 4 ? Lw * 0.42 : EW + 26, x1 = Lw - 26, y0 = 22, y1 = Ld - 16;
      return { x: x0 + (c + 0.5) * (x1 - x0) / cols, y: y0 + (r + 0.5) * (y1 - y0) / rows, w: Math.min(44, (x1 - x0) / cols * 0.72), d: Math.min(20, (y1 - y0) / rows * 0.45) }; };
    const seat = (p) => { const d = desk(p); return [d.x, d.y + d.d / 2 + 8]; };
    const meet = () => lv.every(l => l.length <= 4);   /* room for a meeting table beside the desks */
    const door = () => [EW + 7, EW * 0.55];
    const spots = () => [[Lw * 0.62, 10], [12, Ld * 0.55], [Lw - 26, Ld * 0.5], [EW + 24, Ld - 8]].concat(meet() ? [[EW + 30, Ld * 0.42 + 24], [Lw * 0.3, Ld * 0.42 - 8]] : []);   /* windows, shelf, coffee, sofa, meeting table */
    const measure = () => {
      const box = stack.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      W = box.width; Hh = box.height; cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cells = [...stack.querySelectorAll('.bd-win')].map(w => { const r = w.getBoundingClientRect(); return { el: w, x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }; });
      /* one room size for the whole building, so the floors stack and the lift lines up */
      const Sz = Math.min(...cells.map(c => Math.min((c.w - 36) / C30, (c.h - HW - 22) / S30)));
      Lw = Sz * 0.6; Ld = Sz * 0.4;
      cells.forEach(c => { const f = c.el.dataset.lobby ? -1 : Number(c.el.dataset.drop);
        R[f] = { f, cell: c, ox: c.x + (c.w - Sz * C30) / 2 + Ld * C30, oy: c.y + c.h - 12 - Sz * S30 }; });
      people.forEach(p => { if (p.mode === 'sit' || p.mode === 'stand') [p.x, p.y] = seat(p); });
    };
    /* the lift car's screen point, between two floors while it travels */
    const carPt = (fy) => { const a = Math.floor(fy), b = Math.ceil(fy), pa = P(R[a] || R[0], EW / 2, EW / 2, 0), pb = P(R[b] || R[a] || R[0], EW / 2, EW / 2, 0); return [pa[0] + (pb[0] - pa[0]) * (fy - a), pa[1] + (pb[1] - pa[1]) * (fy - a)]; };
    /* ---- behaviour: a short script per agent; each step calls the next when it is done ---- */
    const walkTo = (p, pt, then) => { p.mode = 'walk'; p.goal = pt; p.then = then; };
    const pause = (p, s, then, mode) => { p.mode = mode || 'visit'; p.t = s; p.then = then; };
    const sitDown = (p) => { p.mode = p.a.s === 'need' ? 'stand' : 'sit'; p.carry = false; [p.x, p.y] = seat(p); p.t = (p.a.s === 'run' ? 5 : 16) + Math.random() * (p.a.s === 'run' ? 6 : 12); };
    const home = (p) => (p.f === p.home ? walkTo(p, seat(p), () => sitDown(p)) : ride(p, p.home, () => walkTo(p, seat(p), () => sitDown(p))));
    function ride(p, to, then) { walkTo(p, door(), () => { p.mode = 'wait'; car.q.push({ p, from: p.f, to, then }); }); }
    function visit(p, q) {
      const go = () => { const [sx, sy] = seat(q); walkTo(p, [sx + 12, sy + 3], () => pause(p, 2.6, () => home(p))); };
      if (q.home === p.f) go(); else ride(p, q.home, go);
    }
    function plan(p) {
      const r = Math.random(), mates = people.filter(q => q !== p && q.home === p.home), away = people.filter(q => q.home !== p.home);
      if (r < 0.4 && mates.length) visit(p, mates[Math.floor(Math.random() * mates.length)]);
      else if (r < 0.65 && away.length && p.a.s === 'run') visit(p, away[Math.floor(Math.random() * away.length)]);
      else { const sp = spots(); walkTo(p, sp[Math.floor(Math.random() * sp.length)], () => pause(p, 2 + Math.random() * 2, () => home(p), 'look')); }
    }
    /* a live handoff: the sender carries its work to the receiver's desk, by lift when they are on different floors */
    function handoff(from, to) {
      const p = people.find(x => x.a.id === from), q = people.find(x => x.a.id === to);
      if (!p || !q || p.a.s === 'off' || p.mode !== 'sit' || still) return;
      p.carry = true; visit(p, q);
    }
    function step(dt) {
      T += dt;
      people.forEach(p => {
        if (p.a.s === 'off') return;
        if (p.mode === 'sit') { p.t -= dt; if (p.t <= 0) plan(p); }
        else if (p.mode === 'walk') {
          const dx = p.goal[0] - p.x, dy = p.goal[1] - p.y, d = Math.hypot(dx, dy), v = WALK * dt;
          p.ph += dt * 9; if (Math.abs(dx - dy) > 0.5) p.dir = Math.sign(dx - dy);
          if (d <= v) { [p.x, p.y] = p.goal; const t = p.then; p.then = null; t && t(); } else { p.x += dx / d * v; p.y += dy / d * v; }
        } else if (p.mode === 'visit' || p.mode === 'look') { p.t -= dt; if (p.t <= 0) { const t = p.then; p.then = null; t && t(); } }
      });
      /* the lift: fetch the next rider, carry it, let it out */
      if (car.hold > 0) { car.hold -= dt; return; }
      if (!car.job && car.q.length) { car.job = car.q.shift(); car.stage = 'fetch'; }
      if (!car.job) return;
      const j = car.job, to = car.stage === 'fetch' ? j.from : j.to, d = to - car.y, v = 1.2 * dt;
      if (Math.abs(d) > v) { car.y += Math.sign(d) * v; return; }
      car.y = to; car.hold = 0.45;
      if (car.stage === 'fetch') { j.p.mode = 'ride'; car.stage = 'carry'; }
      else { j.p.f = j.to; [j.p.x, j.p.y] = door(); car.job = null; j.then(); }
    }
    /* ---- drawing ---- */
    const poly = (pts, fill) => { g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); g.fillStyle = fill; g.fill(); };
    /* an isometric box: top, the face toward the left viewer (y + d) and the face toward the right viewer (x + w) */
    function box(r, x, y, z, w, d, h, top, left, right) {
      const p = (a, b, c) => P(r, a, b, c);
      poly([p(x, y + d, z), p(x + w, y + d, z), p(x + w, y + d, z + h), p(x, y + d, z + h)], left);
      poly([p(x + w, y, z), p(x + w, y + d, z), p(x + w, y + d, z + h), p(x + w, y, z + h)], right);
      poly([p(x, y, z + h), p(x + w, y, z + h), p(x + w, y + d, z + h), p(x, y + d, z + h)], top);
    }
    function shell(r) {
      const p = (a, b, c) => P(r, a, b, c), rnd = seeded(bid + r.f);
      /* the slab: its two front edges, then the floor with a faint tile grid */
      poly([p(0, Ld, 0), p(Lw, Ld, 0), [p(Lw, Ld, 0)[0], p(Lw, Ld, 0)[1] + 7], [p(0, Ld, 0)[0], p(0, Ld, 0)[1] + 7]], IC.lip);
      poly([p(Lw, 0, 0), p(Lw, Ld, 0), [p(Lw, Ld, 0)[0], p(Lw, Ld, 0)[1] + 7], [p(Lw, 0, 0)[0], p(Lw, 0, 0)[1] + 7]], IC.lip2);
      poly([p(0, 0, 0), p(Lw, 0, 0), p(Lw, Ld, 0), p(0, Ld, 0)], IC.floor);
      g.strokeStyle = IC.grid; g.lineWidth = 1; g.beginPath();
      for (let gx = 20; gx < Lw; gx += 20) { const a = p(gx, 0, 0), b = p(gx, Ld, 0); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
      for (let gy = 20; gy < Ld; gy += 20) { const a = p(0, gy, 0), b = p(Lw, gy, 0); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
      g.stroke();
      /* the two back walls, cut open at the front, with windows onto the night city */
      poly([p(0, 0, 0), p(0, Ld, 0), p(0, Ld, HW), p(0, 0, HW)], IC.wallL);
      poly([p(0, 0, 0), p(Lw, 0, 0), p(Lw, 0, HW), p(0, 0, HW)], IC.wallR);
      const win = (a0, a1, alongX) => {
        const q = (t, z) => (alongX ? p(t, 0, z) : p(0, t, z));
        poly([q(a0, 14), q(a1, 14), q(a1, HW - 6), q(a0, HW - 6)], IC.sky);
        for (let t = a0 + 2; t < a1 - 4; t += 5 + rnd() * 8) { const th = 3 + rnd() * (HW - 24), tw = 3 + rnd() * 5; poly([q(t, 14), q(t + tw, 14), q(t + tw, 14 + th), q(t, 14 + th)], IC.town); }
        for (let i = 0; i < (a1 - a0) / 9; i++) { const t = a0 + rnd() * (a1 - a0), z = 16 + rnd() * (HW - 26), pt = q(t, z), on = Math.sin(T * 0.5 + i * 5.1 + r.f) > 0.55; g.fillStyle = on ? IC.litCool : IC.litWarm; g.fillRect(pt[0], pt[1], 1.3, 1.3); }
        g.strokeStyle = IC.edge; g.lineWidth = 1.2; g.beginPath();
        for (let t = a0; t <= a1 + 0.1; t += (a1 - a0) / Math.max(1, Math.round((a1 - a0) / 26))) { const u = q(t, 14), v = q(t, HW - 6); g.moveTo(u[0], u[1]); g.lineTo(v[0], v[1]); }
        const s0 = q(a0, 14), s1 = q(a1, 14), t0 = q(a0, HW - 6), t1 = q(a1, HW - 6); g.moveTo(s0[0], s0[1]); g.lineTo(s1[0], s1[1]); g.moveTo(t0[0], t0[1]); g.lineTo(t1[0], t1[1]); g.stroke();
      };
      if (r.f >= 0) { win(EW + 8, Lw - 8, true); win(EW + 6, Ld - 8, false); }
      else { win(EW + 8, Lw * 0.45, true); poly([p(Lw * 0.62, 0, 0), p(Lw * 0.82, 0, 0), p(Lw * 0.82, 0, HW - 8), p(Lw * 0.62, 0, HW - 8)], IC.door); }
      g.strokeStyle = IC.edge; g.lineWidth = 2; g.beginPath();
      [[p(0, Ld, HW), p(0, 0, HW)], [p(0, 0, HW), p(Lw, 0, HW)], [p(0, 0, 0), p(0, 0, HW)]].forEach(([u, v]) => { g.moveTo(u[0], u[1]); g.lineTo(v[0], v[1]); }); g.stroke();
      /* light pools under working desks */
      people.filter(q => q.home === r.f && (q.a.s === 'run' || q.a.s === 'need')).forEach(q => {
        const d = desk(q), c = P(r, d.x, d.y, 0), lg = g.createRadialGradient(c[0], c[1], 2, c[0], c[1], 46);
        lg.addColorStop(0, q.a.s === 'need' ? IC.poolNeed : IC.poolRun); lg.addColorStop(1, 'transparent');
        g.fillStyle = lg; g.beginPath(); g.ellipse(c[0], c[1], 48, 26, 0, 0, 7); g.fill();
      });
      if (r.f >= 0 && !lv[r.f].length) { g.fillStyle = IC.empty; g.font = `500 12px ${font}`; g.textAlign = 'center'; const c = P(r, Lw / 2, Ld / 2, 0); g.fillText('Open floor', c[0], c[1] + 4); }
    }
    /* the things on a floor, each with a depth key so nearer things draw over farther ones */
    function things(r) {
      const out = [], rnd = seeded(bid + 'p' + r.f);
      const add = (key, fn) => out.push({ key, fn });
      /* the lift: a glass cab in the back corner */
      add(0, () => {
        box(r, 0, 0, 0, EW, EW, 0.5, IC.lift, IC.lift, IC.lift);
        g.strokeStyle = IC.liftGlass; g.lineWidth = 1; const p = (a, b, c) => P(r, a, b, c), e = [p(EW, 0, 0), p(EW, EW, 0), p(0, EW, 0), p(EW, EW, HW), p(EW, 0, HW), p(0, EW, HW)];
        g.beginPath(); [[0, 4], [1, 3], [2, 5], [4, 3], [3, 5]].forEach(([i, j]) => { g.moveTo(e[i][0], e[i][1]); g.lineTo(e[j][0], e[j][1]); }); g.stroke();
        g.fillStyle = IC.ink; g.font = `500 10px ${font}`; g.textAlign = 'center'; const lab = p(EW / 2, 0, HW + 4); g.fillText(r.f < 0 ? 'L' : String(r.f + 1), lab[0], lab[1]);
      });
      if (r.f >= 0) {
        /* a rug under the desks, and a meeting table with chairs where agents gather */
        add(-1, () => { const p = (a, b) => P(r, a, b, 0.2), x0 = meet() ? Lw * 0.38 : EW + 18; poly([p(x0, 14), p(Lw - 14, 14), p(Lw - 14, Ld - 8), p(x0, Ld - 8)], IC.rug); });
        if (meet()) {
          const mx = EW + 22, my = Ld * 0.42, mw = Lw * 0.38 - EW - 34;
          [[0.2, -1], [0.55, -1], [0.2, 1], [0.55, 1]].forEach(([t, side]) => { const cx = mx + mw * t + 4, cy = side < 0 ? my - 8 : my + 22; add(cx + cy, () => box(r, cx - 3.5, cy - 3, 0, 7, 6, 6, IC.chair, IC.chairL, IC.chairR)); });
          add(mx + mw / 2 + my + 10, () => { box(r, mx, my, 0, mw, 16, 10, IC.tableTop, IC.tableL, IC.tableR); const c = P(r, mx + mw / 2, my + 8, 10.2); g.fillStyle = IC.tableItem; g.fillRect(c[0] - 4, c[1] - 1, 8, 2); });
        }
        add(Lw - 12 + 10, () => { box(r, Lw - 18, 6, 0, 10, 10, 6, IC.potTop, IC.potL, IC.potR); const c = P(r, Lw - 13, 11, 13); g.fillStyle = IC.plant; [[0, 0, 6], [-4, 3, 4.5], [4, 3, 4.5]].forEach(([dx, dy, rr]) => { g.beginPath(); g.arc(c[0] + dx, c[1] + dy, rr, 0, 7); g.fill(); }); });
        if (rnd() < 0.7) add(2 + Ld * 0.5, () => { box(r, 2, Ld * 0.38, 0, 6, 26, 32, IC.shelfTop, IC.shelfL, IC.shelfR); for (let z = 6; z < 30; z += 8) { const a = P(r, 8, Ld * 0.38 + 3, z), b = P(r, 8, Ld * 0.38 + 23, z); g.strokeStyle = IC.books; g.lineWidth = 3; g.setLineDash([2, 1.5]); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]); } });
        if (rnd() < 0.6) add(EW + 10 + Ld - 14, () => { box(r, EW + 8, Ld - 18, 0, 30, 10, 5, IC.sofaTop, IC.sofaL, IC.sofaR); box(r, EW + 8, Ld - 18, 5, 30, 3, 8, IC.sofaTop, IC.sofaL, IC.sofaR); });
        add(Lw - 16 + Ld * 0.5, () => { box(r, Lw - 20, Ld * 0.42, 0, 9, 9, 14, IC.kitTop, IC.kitL, IC.kitR); const c = P(r, Lw - 16, Ld * 0.46, 19); g.fillStyle = rnd() < 0.5 ? IC.ledCool : IC.ledWarm; g.fillRect(c[0] - 1.5, c[1] - 2, 3, 3); });
      } else {
        add(Lw * 0.5 + Ld * 0.5, () => { box(r, Lw * 0.42, Ld * 0.42, 0, 40, 12, 12, IC.kitTop, IC.kitL, IC.kitR); });
        add(Lw - 12 + 10, () => { box(r, Lw - 18, 6, 0, 10, 10, 6, IC.potTop, IC.potL, IC.potR); const c = P(r, Lw - 13, 11, 13); g.fillStyle = IC.plant; g.beginPath(); g.arc(c[0], c[1], 6, 0, 7); g.fill(); });
      }
      /* a desk per agent: a monitor at the back lit by what the agent is doing, a chair in front */
      people.filter(p => p.home === r.f).forEach(p => {
        const d = desk(p), st = p.a.s, [cx, cy] = seat(p);
        add(d.x + d.y + d.d / 2, () => {
          box(r, d.x - d.w / 2, d.y - d.d / 2, 0, d.w, d.d, 11, IC.top, IC.desk, IC.side);
          const mw = Math.min(18, d.w * 0.5);
          if (st === 'run' || st === 'need') { const c = P(r, d.x, d.y, 18), sg = g.createRadialGradient(c[0], c[1], 1, c[0], c[1], 24); sg.addColorStop(0, st === 'need' ? IC.glowNeed : IC.glowRun); sg.addColorStop(1, 'transparent'); g.fillStyle = sg; g.fillRect(c[0] - 24, c[1] - 24, 48, 48); }
          box(r, d.x - mw / 2, d.y - d.d / 2 + 1, 11, mw, 1.5, 12, IC.screenBack, SCREEN[st], IC.screenBack);
          if (st === 'run' && !still) { const a = P(r, d.x - mw / 2 + 2, d.y - d.d / 2 + 2.5, 13 + ((T * 6) % 6)); g.fillStyle = IC.screenLine; g.fillRect(a[0], a[1], mw * 0.5, 1); }
          box(r, d.x - d.w / 2 + 2, d.y - 1, 11, 6, 4, 0.6, IC.paper, IC.paperSide, IC.paperSide);   /* papers */
        });
        add(cx + cy - 0.5, () => { box(r, cx - 5, cy - 3, 0, 10, 7, 7, IC.chair, IC.chairL, IC.chairR); box(r, cx - 5, cy + 3, 7, 10, 1.5, 9, IC.chair, IC.chairL, IC.chairR); });
      });
      /* people, by where they stand */
      people.forEach(p => {
        if (p.mode === 'ride') return;
        if (p.f !== r.f) return;
        add(p.x + p.y + 0.4, () => person(p, P(r, p.x, p.y, p.mode === 'sit' || p.a.s === 'off' ? 5 : 0)));
      });
      return out.sort((a, b) => a.key - b.key);
    }
    const local = (x, y, fn) => { g.save(); g.translate(x, y); g.scale(K, K); fn(); g.restore(); };
    function person(p, pt) {
      const st = p.a.s, cloth = CLOTH[st] || CLOTH.sched, sit = p.mode === 'sit' || st === 'off', me = p.a.id === sel;
      let head;
      local(pt[0], pt[1], () => {
        g.lineCap = 'round'; g.lineJoin = 'round';
        if (me) { g.strokeStyle = IC.sel; g.lineWidth = 1.4; g.beginPath(); g.ellipse(0, sit ? 5 : 0, 10, 5, 0, 0, 7); g.stroke(); }
        if (sit) {   /* seated with their back to us, facing the screen; shoulders move as they type */
          const bob = st === 'run' && !still ? Math.sin(T * 14 + p.k) * 0.7 : 0, slump = st === 'off' ? 2 : 0;
          g.strokeStyle = cloth; g.lineWidth = 6; g.beginPath(); g.moveTo(0, -1); g.lineTo(0, -12 + slump); g.stroke();
          g.lineWidth = 2.4; g.beginPath(); g.moveTo(-3, -10 + slump); g.lineTo(-4, -6 + bob); g.moveTo(3, -10 + slump); g.lineTo(4, -6 - bob); g.stroke();
          head = [0, -17 + slump];
        } else {   /* standing or walking, legs and arms swinging with the stride */
          const sw = p.mode === 'walk' ? Math.sin(p.ph) * 3.2 : 0, dir = p.dir || 1;
          g.strokeStyle = IC.leg; g.lineWidth = 3; g.beginPath(); g.moveTo(-sw - 1, 0); g.lineTo(0, -11); g.lineTo(sw + 1, 0); g.stroke();
          g.strokeStyle = cloth; g.lineWidth = 6; g.beginPath(); g.moveTo(0, -11); g.lineTo(0, -23); g.stroke();
          g.lineWidth = 2.4; g.beginPath(); g.moveTo(0, -20); g.lineTo(p.carry ? 6 * dir : -sw, p.carry ? -18 : -12); g.stroke();
          if (p.carry) { g.fillStyle = IC.carry; g.fillRect(6 * dir - 3, -23, 6, 8); g.fillStyle = IC.carryInk; g.fillRect(6 * dir - 2, -21, 4, 1); g.fillRect(6 * dir - 2, -19, 3, 1); }
          head = [0, -28];
        }
        g.fillStyle = st === 'off' ? IC.headOff : IC.head; g.beginPath(); g.arc(head[0], head[1], 4.3, 0, 7); g.fill();
        g.strokeStyle = IC.headLine; g.lineWidth = 0.8; g.stroke();   /* by day a light head needs an edge against light floors; transparent at night */
      });
      const hx = pt[0] + head[0] * K, hy = pt[1] + head[1] * K;
      if (st === 'need') {   /* waiting on you: an ember marker that breathes */
        const k = still ? 1 : 0.65 + 0.35 * Math.sin(T * 3); g.globalAlpha = k; g.fillStyle = IC.mark; g.beginPath(); g.arc(hx, hy - 15, 6, 0, 7); g.fill();
        g.globalAlpha = 1; g.fillStyle = IC.markInk; g.fillRect(hx - 1, hy - 19, 2, 4.6); g.fillRect(hx - 1, hy - 13, 2, 1.7);
      } else if (st === 'sched' && sit && !still) { const z = (T * 0.5 + p.k * 0.37) % 1; g.globalAlpha = 1 - z; g.fillStyle = IC.ink; g.font = `600 ${9 + z * 3}px ${font}`; g.textAlign = 'left'; g.fillText('z', hx + 6 + z * 4, hy - 6 - z * 10); g.globalAlpha = 1; }
      g.font = `${me ? 600 : 500} 11px ${font}`; g.textAlign = 'center'; g.fillStyle = me ? IC.labelMe : IC.ink;
      /* Shared floors keep full names in the tile list; label the selected or hovered figure when desks are close. */
      if (p.n <= 2 || me || hovered === p.a.id) g.fillText(p.a.n, hx, hy - (st === 'need' ? 25 : 9));
      p.hit = [hx, hy];
    }
    function draw() {
      g.clearRect(0, 0, W, Hh);
      const rs = Object.values(R).sort((a, b) => a.cell.y - b.cell.y);
      if (!rs.length) return;
      /* the lift's cables run between the stacked floors, behind them; the car rides them */
      g.strokeStyle = IC.cable; g.lineWidth = 1; g.beginPath();
      for (let i = 0; i < rs.length - 1; i++) { [[4, 4], [EW - 4, EW - 4]].forEach(([a, b]) => { const u = P(rs[i], a, b, 0), v = P(rs[i + 1], a, b, HW); g.moveTo(u[0], u[1] + 7); g.lineTo(v[0], v[1]); }); }
      g.stroke();
      rs.forEach(r => { shell(r); things(r).forEach(t => t.fn()); });
      const c = carPt(car.y), r0 = rs[0];
      g.save(); g.translate(c[0] - P(r0, EW / 2, EW / 2, 0)[0], c[1] - P(r0, EW / 2, EW / 2, 0)[1]);
      box(r0, 5, 5, 0, EW - 10, EW - 10, 34, IC.carTop, IC.carL, IC.carR);
      const strip = P(r0, EW - 5, EW / 2, 30); g.fillStyle = IC.carStrip; g.fillRect(strip[0] - 4, strip[1], 8, 1.5);
      g.restore();
      people.filter(p => p.mode === 'ride').forEach(p => person(p, [c[0], c[1] - 2]));
    }
    const frame = (ms) => { const dt = Math.min(0.05, (ms - (last || ms)) / 1000); last = ms; step(dt); draw(); raf = requestAnimationFrame(frame); };
    measure(); draw();
    if (!still) raf = requestAnimationFrame(frame);
    const ro = new ResizeObserver(() => { measure(); draw(); }); ro.observe(stack);
    /* click a person to select them */
    const at = (e) => { const b = stack.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; return people.find(p => p.hit && Math.abs(p.hit[0] - x) < 11 && y > p.hit[1] - 9 && y < p.hit[1] + 30); };
    const click = (e) => { const p = at(e); if (p) { S().sel[bid] = p.a.id; H.rerender(); } };
    const hover = (e) => { const p = at(e), id = p ? p.a.id : null; stack.style.cursor = p ? 'pointer' : ''; if (hovered !== id) { hovered = id; if (still) draw(); } };
    const leave = () => { hovered = null; stack.style.cursor = ''; if (still) draw(); };
    stack.addEventListener('click', click); stack.addEventListener('pointermove', hover);
    stack.addEventListener('pointerleave', leave);
    return { handoff, stop: () => { cancelAnimationFrame(raf); ro.disconnect(); stack.removeEventListener('click', click); stack.removeEventListener('pointermove', hover); stack.removeEventListener('pointerleave', leave); } };
  }
  /* what a room holds, for screen readers */
  const roomLabel = (bid, fl, i) => `${floorName(bid, i)}${floorAt(bid, i).project ? ', for ' + floorAt(bid, i).project : ''}: ` + (fl.length ? fl.map(a => `${a.n} ${stWord(a)}`).join(', ') : 'open floor, no agents yet');
  /* an agent on a floor plate: a compact tile that selects it; drag it to another floor */
  function tile(a, on) {
    const k = linksOf(a.id).length;
    return `<button type="button" class="bd-tile ${a.s}" draggable="true" data-ac="sel" data-id="${a.id}" aria-pressed="${on}"${aiAgent(a)}>` +
      `${h.avatar(ini(a.n), tone(a.s), 'sm')}<span class="t"><b>${esc(a.n)}</b><small>${esc(a.role)}</small></span>` +
      (k ? `<span class="bd-lk" aria-label="${k} ${k === 1 ? 'connection' : 'connections'}">${h.icon('link', 's16')}${k}</span>` : '') + `<span class="dot ${dotFor(a)}" aria-hidden="true"></span></button>`;
  }
  /* where the selected agent sits, and what it shares or receives */
  function place(a) {
    const opt = (v, l, on) => `<option value="${v}"${on ? ' selected' : ''}>${esc(l)}</option>`;
    const conn = linksOf(a.id).map(l => {
      const out = l.f === a.id, o = ag(out ? l.t : l.f);
      return `<li class="${out ? 'out' : 'in'}"><span>${out ? 'Shares with' : 'Gets from'} <b>${esc(o.n)}</b> in ${esc(B[o.b].name)}</span><small>${esc(l.what)}</small></li>`;
    }).join('');
    return `<div class="bd-place"><label class="bd-sel"><span>Floor</span><select class="input" data-move="fl" data-id="${a.id}">` +
      floorOptions(a.b, a.fl) + `</select></label>` +
      `<label class="bd-sel"><span>Building</span><select class="input" data-move="b" data-id="${a.id}">${ORDER.map(b => opt(b, B[b].name, b === a.b)).join('')}</select></label>` +
      (conn ? `<ul class="bd-conn">${conn}</ul>` : `<p class="bd-conn-none">No connections. Connect ${esc(a.n)} to an agent that needs its work, or one it learns from.</p>`) + `</div>`;
  }
  const buildingSummary = (bid) => {
    const b = B[bid], projects = [...new Set(b.floors.map(f => f.project).filter(Boolean))];
    return projects.length ? `Workspaces for ${projects.join(', ')}. Each floor brings agents together around a shared task.` : b.about;
  };
  function buildingView(ctx) {
    const bid = ctx.page, b = B[bid], list = b.agents.map(ag), n = list.length, lv = onFloors(bid), L = lv.length;
    const w = list.filter(a => a.s === 'run').length, qa = list.filter(a => a.s === 'need').length, drafts = !H.live && bHas(bid, 'recruiter') && !S().reviewed && !S().paused.recruiter;
    /* the selected agent: your last pick here, else whoever waits on you, else the top floor's first */
    const sel = list.find(a => a.id === S().sel[bid]) || list.find(a => a.s === 'need') || lv.slice().reverse().flat()[0];
    /* the building in section: each floor row is the room itself beside its strip of agent tiles; the lobby at the bottom */
    const plates = lv.map((fl, i) => [fl, i]).reverse().map(([fl, i]) =>
      `<section class="bd-plate${fl.length ? '' : ' vacant'}" data-level="${i}" aria-label="${esc(roomLabel(bid, fl, i))}">` +
      `<div class="bd-win" data-drop="${i}" role="img" aria-label="${esc(roomLabel(bid, fl, i))}"></div><div class="bd-side">` +
      `<header class="bd-ph"><div class="bd-floor-title"><b>Floor ${i + 1}</b><strong>${esc(floorAt(bid, i).name)}</strong></div><span class="bd-floor-count">${fl.length} ${fl.length === 1 ? 'agent' : 'agents'}${fl.some(a => a.s === 'run') ? ' · ' + fl.filter(a => a.s === 'run').length + ' working' : ''}${fl.some(a => a.s === 'need') ? ' · needs you' : ''}</span>` +
      h.button('Edit', { variant: 'ghost', size: 'sm', attrs: `data-ac="edit-floor" data-i="${i}" aria-label="Edit floor ${i + 1}"` }) +
      ((H.live ? L > 1 : !fl.length && L > 1) ? h.button('Remove floor', { variant: 'ghost', size: 'sm', attrs: `data-ac="drop-floor" data-i="${i}"` }) : '') + `</header>` +
      (floorAt(bid, i).project ? `<p class="bd-focus">${esc(floorAt(bid, i).project)}</p>` : '') +
      `<div class="bd-tiles" data-drop="${i}">${fl.length ? fl.map(a => tile(a, sel && a.id === sel.id)).join('') : '<p class="bd-hint">Add agents to this workspace, or drag them here.</p>'}</div>` +
      `<div class="bd-fa">${h.button('Add agent', { variant: 'ghost', size: 'sm', icon: 'plus', attrs: `data-ac="add" data-i="${i}" aria-label="Add agent to floor ${i + 1}"` })}</div></div></section>`).join('');
    const [, bst] = bStatus(bid);
    const roof = `<div class="bd-roof"><div class="bd-crown${bid === 'b-hq' ? ' hq' : ''}">` +
      (bid === 'b-hq' ? `<span class="bd-padl"></span><canvas class="bd-orb" aria-hidden="true"></canvas>` : `<span class="bd-mastl"></span><span class="bd-beacon ${bst}"></span>`) + `</div></div>`;
    const lobby = `<div class="bd-plate lobby"><div class="bd-win" data-lobby="1" role="img" aria-label="Lobby"></div><div class="bd-side bd-base">` +
      `<span>${esc(model(bid).name)} model</span>${h.button('Add floor', { variant: 'ghost', size: 'sm', icon: 'plus', attrs: 'data-ac="add-floor"' })}</div></div>`;
    const cut = `<div class="bd-house">${roof}<div class="bd-stack"><canvas class="bd-int" aria-hidden="true"></canvas>${plates}${lobby}</div></div>` +
      (sel ? `<div class="bd-detail">${room(sel, place(sel))}</div>` : `<p class="bd-hint">No agents here yet. Add one to a shared workspace.</p>`);
    const meta = `${n} ${n === 1 ? 'agent' : 'agents'} on ${L} ${L === 1 ? 'floor' : 'floors'}` + (n ? ': ' + [w && `${w} working`, qa && `${qa} waiting on you`, list.filter(a => a.s === 'sched').length && `${list.filter(a => a.s === 'sched').length} scheduled`,
      list.filter(a => a.s === 'off').length && `${list.filter(a => a.s === 'off').length} paused`].filter(Boolean).join(', ') : '') + (drafts ? '. 3 drafts to review' : '');
    const mine = LINKS.map((l, i) => [l, i]).filter(([l]) => A[l.f].b === bid || A[l.t].b === bid);
    const who = (id) => { const a = A[id]; return `<span class="bd-who"><b>${esc(a.n)}</b><small>${esc(B[a.b].name)}</small></span>`; };
    const links = mine.length ? `<div class="bd-links">${mine.map(([l, i]) =>
      `<div class="bd-lrow" tabindex="0"${ai(`${A[l.f].n} shares with ${A[l.t].n}\n${l.what}. From ${B[A[l.f].b].name} to ${B[A[l.t].b].name}.`, 'agent')}>${who(l.f)}` +
      `<svg class="bd-arrow" viewBox="0 0 24 12" aria-label="shares with"><path d="M1 6h20M16 1.5 21 6l-5 4.5"/></svg>${who(l.t)}<p>${esc(l.what)}</p>` +
      h.button('Remove', { variant: 'ghost', size: 'sm', attrs: `data-ac="unlink" data-i="${i}" aria-label="Remove the connection from ${esc(A[l.f].n)} to ${esc(A[l.t].n)}"` }) + `</div>`).join('')}</div>`
      : `<p class="bd-hint">No connections yet. Connect an agent here to one in another building, so research reaches the work that needs it.</p>`;
    return h.pageHead(esc(b.name), esc(buildingSummary(bid)), (b.link ? `<a class="btn" href="${b.link[1]}">${b.link[0]}</a>` : '') +
      (bid === 'b-hq' ? '' : h.button('Change model', { variant: 'ghost', icon: 'building', attrs: 'data-ac="model"' }) + (H.live ? h.button('Delete building', { variant: 'ghost', size: 'sm', attrs: 'data-ac="delete-building"' }) : '')) +
      h.button('Connect agents', { variant: 'ghost', icon: 'link', attrs: 'data-ac="connect"' }) + h.button('Add an agent', { variant: 'ai', attrs: 'data-ac="add"' })) +
      h.panel('Floors', meta, cut, { status: qa ? 'need' : w ? 'run' : 'ok', cls: 'bd', foot: 'Floors are shared workspaces. Group agents by task and label the project they support.' }) +
      h.panel('Connections', `${mine.length} ${mine.length === 1 ? 'connection' : 'connections'}`, links, { foot: h.button('Connect agents', { variant: 'ghost', size: 'sm', icon: 'link', attrs: 'data-ac="connect"' }) });
  }

  /* ================= Live activity ================= */
  const FILTERS = () => [['all', 'All']].concat(ORDER.map(bid => [bid, B[bid].name]));
  const inB = (e, k) => k === 'all' || A[e.id].b === k || (e.to && A[e.to].b === k);
  const shown = (e) => { const s = S(); return inB(e, s.filter) && (s.who === 'all' || e.id === s.who || e.to === s.who); };
  function nowCell(a) {
    const v = a.pct != null ? `<div class="ac-now-v num">${a.pct}<small>%</small></div>${h.progress(a.pct, { steps: a.steps, label: `${a.n} progress` })}`
      : `<div class="ac-now-v num">${a.read.split(' ')[0]}<small> ${a.read.split(' ').slice(1).join(' ')}</small></div><div class="ac-now-bar" aria-hidden="true"></div>`;
    return `<div class="ac-now" tabindex="0" data-agent="${a.id}"${aiAgent(a)}><div class="ac-now-h"><b>${esc(a.n)}</b><span>${esc(B[a.b].name)}</span></div>${v}<div class="ac-now-t">${esc(a.meta || a.task)}</div></div>`;
  }
  function activityView() {
    const s = S(), all = allLog(), rows = all.filter(shown), c = counts();
    const chips = `<div class="chips ac-chips" role="group" aria-label="Filter by building">${FILTERS().map(([k, l]) =>
      `<button type="button" class="chip" data-ac="filter" data-f="${k}" aria-pressed="${s.filter === k}">${l} <span class="count">${all.filter(e => inB(e, k)).length}</span></button>`).join('')}</div>`;
    const who = `<label class="ac-who"><span class="sr-only">Show one agent</span><select class="input" data-who><option value="all">All agents</option>` +
      IDS.filter(id => s.filter === 'all' || A[id].b === s.filter).map(id => `<option value="${id}"${s.who === id ? ' selected' : ''}>${esc(A[id].n)}</option>`).join('') + `</select></label>`;
    let day = '', body = '';
    rows.forEach(e => { if (e.d !== day) { day = e.d; body += `<div class="day">${DAYS[day] || day}</div>`; } body += logRow(e); });
    const log = h.panel('Feed', `${rows.length} events`, `<div class="ac-tools">${chips}</div><div class="ac-log ac-full" aria-live="polite">` +
      (body || h.empty('Nothing from this agent in this building yet. Pick another agent or show everything.', `<button type="button" class="btn sm" data-ac="filter" data-f="all">Show everything</button>`)) + `</div>`,
      { status: s.hold ? 'off' : 'run', cls: 'ac-logd', head: who });
    const working = IDS.map(ag).filter(a => a.s === 'run');
    const now = h.panel('Working now', `${working.length} agents`, `<div class="ac-nowrow" style="--n:${working.length || 1}">` +
      (working.map(nowCell).join('') || h.empty('Nothing is running. Resume an agent on Schedules, or start a job.', '<a class="btn sm" href="#/agents/schedules">Open schedules</a>')) + `</div>`,
      { status: working.length ? 'run' : 'off' });
    return h.pageHead('Live activity', `${word(c.w)} ${c.w === 1 ? 'agent is' : 'agents are'} working right now${c.q ? ', and ' + (c.q === 1 ? 'one waits' : c.q + ' wait') + ' on you' : ''}. ${H.live ? dayRuns() : '107 runs in the last 24 hours, none failed.'}`,
      h.button(s.hold ? 'Resume feed' : 'Pause feed', { variant: 'ghost', icon: s.hold ? 'play' : 'pause', attrs: 'data-ac="hold"' })) + now + log;
  }

  function dayRuns() {
    const r = H.data.list('runs').filter(x => x.d === 0), bad = r.filter(x => x.out === 'fail').length;
    return `${word(r.length)} ${r.length === 1 ? 'run' : 'runs'} today${r.length ? bad ? `, ${bad} failed.` : ', none failed.' : '.'}`;
  }
  /* ================= Schedules: the next 26 hours as a timeline, then every agent in plain language ================= */
  const TL0 = 465, TL1 = 2040; /* Tue 7:45 AM to Wed 10:00 AM, in minutes from Tue 0:00; the 15 spare minutes give 8:00 AM runs room */
  const X = (m) => ((Math.max(TL0, Math.min(TL1, m)) - TL0) / (TL1 - TL0) * 100).toFixed(3);
  /* marks: band [from, to, tone, tip], run [at, minutes, tip, label], comb [from, to, every, tip], mark [at, tip], off [text] */
  const PLAN = {
    scout: [['band', 485, 640, 'run', 'Price ladders, done about 10:40 AM']],
    ledger: [['comb', 480, 1320, 60, 'Checks supplier replies every hour until 10:00 PM']],
    sketch: [['off', 'Next run Thu 9:00 PM']],
    builder: [['band', 554, 700, 'run', 'Portfolio site, step 7 about 11:40 AM'], ['mark', 640, 'Your review at step 5, about 10:40 AM']],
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
    return (PLAN[id] || [['off', a.next]]).map(m => {
      const k = m[0];
      if (k === 'off') return `<span class="ac-tl-off">${a.paused ? 'Paused' : esc(m[1])}</span>`;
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
      return `<div class="ac-tl-lab" tabindex="0"${ai(`${a.n} schedule\n${a.cadence}. Next: ${a.next}. ${B[a.b].name} building.`, 'agent')}><b>${esc(a.n)}</b><span>${esc(B[a.b].name)}</span></div>` +
        `<div class="ac-tl-trk${a.paused ? ' paused' : ''}">${marks(id)}</div>`;
    }).join('')).join('');
    return `<div class="ac-tl" style="--now:${X(NOW0)}%" role="img" aria-label="Agent runs from 7:45 AM today to 10:00 AM tomorrow. Now is ${fm(NOW0)}.">` +
      `<div></div><div class="ac-tl-axis" aria-hidden="true">${axis}</div>${rows}` +
      `<div class="ac-tl-layer" aria-hidden="true">${quiet}<div class="ac-tl-now" style="left:${X(NOW0)}%"></div></div></div>`;
  }
  /* Which model and how hard it thinks, per agent: the options are the ones that agent's own tool offers. */
  function modelDialog(a) {
    H.call('GET', '/api/agent-models').then(o => {
      const t = o[a.toolId], known = t.models.some(m => m.id === a.model), other = !!a.model && !known;
      const model = t.models.length ? `<label class="field"><span>Model</span><select class="input" name="model"><option value="">Tool default</option>${t.models.map(m => `<option value="${esc(m.id)}"${m.id === a.model ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}<option value="other"${other ? ' selected' : ''}>Another model…</option></select></label>` : '';
      H.openDialog({ title: `${a.n}’s model`, text: `Runs on ${a.tool}. Tool default uses whatever ${a.tool} is set to.`,
        fields: model + `<label class="field" data-other${t.models.length && !other ? ' hidden' : ''}><span>Model name</span><input class="input" name="custom" value="${esc(a.model)}" autocomplete="off" spellcheck="false" placeholder="${a.toolId === 'opencode' ? 'provider/model' : 'Exactly as the tool lists it'}"></label>` +
          (t.efforts.length ? `<label class="field"><span>Thinking</span><select class="input" name="effort"></select></label>` : `<p class="bd-sub">${esc(a.tool)} has no thinking setting. Pick a model name that includes it, if your plan has one.</p>`),
        submit: 'Save', init(d) {
          const m = d.querySelector('[name="model"]'), e = d.querySelector('[name="effort"]'), row = d.querySelector('[data-other]');
          const sync = () => {
            if (m) row.hidden = m.value !== 'other';
            if (!e) return;
            const was = e.value || a.effort, levels = (t.models.find(x => m && x.id === m.value) || t).efforts;
            e.innerHTML = '<option value="">Tool default</option>' + levels.map(l => `<option value="${l}"${l === was ? ' selected' : ''}>${LEVEL_NAME(l)}</option>`).join('');
          };
          if (m) m.addEventListener('change', sync); sync();
        },
        onSubmit(form) {
          const pick = form.querySelector('[name="model"]'), custom = form.querySelector('[name="custom"]').value.trim();
          const next = !pick || pick.value === 'other' ? custom : pick.value, effort = form.querySelector('[name="effort"]');
          if (pick && pick.value === 'other' && !next) return 'Type the model name.';
          H.call('PATCH', '/api/agents/' + encodeURIComponent(a.id), { model: next, effort: effort ? effort.value : '' }).then(() => H.toast(`Saved ${a.n}’s model`), err => H.toast(err.message));
          return true;
        } });
    }, e => H.toast(e.message));
  }
  const GROUPS = [['always', 'Always on'], ['sched', 'Runs on a timer'], ['ask', 'Runs when you approve']];
  function schedTable() {
    const body = GROUPS.map(([g, label]) => {
      const list = IDS.filter(id => A[id].grp === g).map(ag);
      return `<tbody><tr class="ac-g"><th colspan="5" scope="colgroup">${label}<span class="num">${list.length}</span></th></tr>` + list.map(a => {
        const on = !a.paused, next = a.s === 'need' ? '<span class="ember">Waiting on you</span>' : a.paused ? '<span class="faint">Paused</span>'
          : a.s === 'run' && !a.always ? '<span class="arc">Running now</span>' : esc(a.next);
        return `<tr tabindex="0"${aiAgent(a)}><td><span class="ac-tn"><span class="dot ${dotFor(a)}" aria-hidden="true"></span><span><b>${esc(a.n)}</b><small>${esc(B[a.b].name)}</small></span></span></td>` +
          `<td>${esc(a.cadence)}</td><td class="nw">${next}</td><td class="ac-last${a.warn ? ' down' : ''}"><span class="num">${a.last[0]}</span>${esc(a.last[1])}</td>` +
          `<td class="r"><button type="button" class="ac-sw" role="switch" aria-checked="${on}" data-ac="pause" data-id="${a.id}" aria-label="Run ${esc(a.n)}" data-tip="${on ? 'Pause' : 'Resume'} ${esc(a.n)}"><i></i></button></td></tr>`;
      }).join('') + `</tbody>`;
    }).join('');
    return h.panel('Every agent', `${IDS.length} agents`, `<div class="ac-tablewrap"><table class="table ac-table"><thead><tr><th>Agent</th><th>Runs</th><th>Next run</th><th>Last result</th><th class="r">On</th></tr></thead>${body}</table></div>`, { status: 'none' });
  }
  function schedulesView() {
    if (H.live) {
      const next = IDS.map(ag).filter(a => !a.paused && a.at).sort((x, y) => x.at.localeCompare(y.at))[0];
      return h.pageHead('Schedules', next ? `Next up: ${next.n}, ${next.next}.` : 'Nothing is scheduled. Agents that run when you ask wait for a job.',
        h.button('Change a schedule', { variant: 'ai', attrs: 'data-ac="edit"' })) + schedTable();
    }
    const tl = h.panel('Next 26 hours', `Now ${fm(NOW0)}`, timeline(), {
      status: 'run', cls: 'ac-tld',
      foot: `<span class="ac-keys"><span class="ac-key"><i class="run"></i>Working</span><span class="ac-key"><i class="ahead"></i>Expected</span><span class="ac-key"><i class="pt"></i>Scheduled run</span><span class="ac-key"><i class="long"></i>Longer run</span><span class="ac-key"><i class="cmb"></i>Recurring check</span><span class="ac-key"><i class="need"></i>Needs you</span><span class="ac-key"><i class="now"></i>Now</span></span><span>Agents hold messages during quiet hours, 11:15 PM to 7:00 AM.</span>`
    });
    return h.pageHead('Schedules', 'Next up: Triage at 10:00 AM, then Tailor at 11:00 AM once you review the drafts. Librarian is always on.',
      h.button('Change a schedule', { variant: 'ai', attrs: 'data-ac="edit"' })) + tl + schedTable();
  }

  /* ================= behaviour ================= */
  const NS = 'http://www.w3.org/2000/svg';
  /* New agents join a shared floor, or start a new workspace or building. */
  const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
  const field = (label, name, value = '', placeholder = '') => `<label class="field"><span>${label}</span><input class="input" name="${name}" value="${esc(value)}" autocomplete="off" placeholder="${esc(placeholder)}"></label>`;
  const floorFields = (f = {}) => field('Floor name', 'fname', f.name || '', 'Pricing & user analytics') + field('Project / business (optional)', 'project', f.project || '', 'Ivy West');
  const floorOptions = (bid, selected = 0) => onFloors(bid).map((list, i) => {
    const f = floorAt(bid, i), label = `${floorName(bid, i)}${f.project ? ' · ' + f.project : ''} (${list.length} ${list.length === 1 ? 'agent' : 'agents'})`;
    return `<option value="${i}"${i === selected ? ' selected' : ''}>${esc(label)}</option>`;
  }).join('') + `<option value="new"${selected === 'new' ? ' selected' : ''}>New floor</option>`;
  const floorValue = (form, bid) => {
    const value = form.querySelector('[name="floor"]').value;
    return value === 'new' ? levels(bid) : Number(value);
  };
  const readFloor = (form) => ({ name: form.querySelector('[name="fname"]').value.trim(), project: form.querySelector('[name="project"]').value.trim() });
  function editFloor(bid, i) {
    const existing = Number.isInteger(i) && !!floorAt(bid, i);
    H.openDialog({
      title: existing ? `Edit floor ${i + 1}` : 'Add floor',
      text: 'Give this workspace a shared focus. Its project can have agents in other buildings too.',
      fields: floorFields(existing ? floorAt(bid, i) : {}), submit: existing ? 'Save floor' : 'Add floor',
      onSubmit(form) {
        const f = readFloor(form);
        if (!f.name) return 'Give the floor a name so its agents share a clear focus.';
        if (existing) Object.assign(B[bid].floors[i], f); else B[bid].floors.push(f);
        cityChanged(); return true;
      }
    });
  }
  /* The floor picker includes occupied floors; creating another floor is always an explicit choice. */
  function floorPickerSync(d, bid, selected = 0) {
    const picker = d.querySelector('[name="floor"]'), extra = d.querySelector('.cv-newfloor');
    picker.innerHTML = B[bid] ? floorOptions(bid, selected) : '<option value="new">New floor</option>';
    const sync = () => { extra.hidden = picker.value !== 'new'; };
    picker.onchange = sync; sync();
  }
  /* the model library as a picker; models with more floors than the building just fold the rest into the top window band */
  function modelGrid(on) {
    return `<div class="field"><span class="field-label" id="cv-md-l">Model</span><div class="cv-models" role="group" aria-labelledby="cv-md-l">` +
      Object.keys(MODELS()).filter(m => m !== 'hq').map(m => { const md = MODELS()[m], n = floorsOf(m);
        return `<button type="button" data-pick="model" data-value="${m}" aria-pressed="${m === on}" aria-label="${esc(md.name)}, ${n} window ${n === 1 ? 'band' : 'bands'}"><img src="${md.src}" alt=""><b>${esc(md.name)}</b><small>${n} window ${n === 1 ? 'band' : 'bands'}</small></button>`; }).join('') + `</div></div>`;
  }
  const pickedModel = (d) => (d.querySelector('[data-pick="model"][aria-pressed="true"]') || {}).dataset.value;
  function changeModel(bid) {
    const was = B[bid].model;
    H.openDialog({
      title: `Change ${B[bid].name}’s model`,
      text: 'The building keeps its agents, floors and connections. Only how it looks in the city changes.',
      fields: modelGrid(was), submit: 'Change model',
      onSubmit(form, d) {
        const m = pickedModel(d);
        if (m === was) return true;
        B[bid].model = m; cityChanged();
        H.toast(`Changed ${B[bid].name} to the ${MODELS()[m].name} model`, { action: { label: 'Undo', run: () => { B[bid].model = was; cityChanged(); } } });
        return true;
      }
    });
  }
  /* agents grouped by building, for the connect dialog's menus */
  const agentOpts = (on) => ORDER.map(b => `<optgroup label="${esc(B[b].name)}">${B[b].agents.map(id => `<option value="${id}"${id === on ? ' selected' : ''}>${esc(A[id].n)}</option>`).join('')}</optgroup>`).join('');
  function connect(bid) {
    const here = B[bid] ? B[bid].agents : [], f0 = (B[bid] && S().sel[bid] && here.includes(S().sel[bid])) ? S().sel[bid] : here[0] || IDS[0];
    const t0 = IDS.find(id => A[id].b !== A[f0].b) || IDS.find(id => id !== f0);
    H.openDialog({
      title: 'Connect agents',
      text: 'Share context between workspaces. An Ivy West research agent can send pricing findings to an agent in the Ivy West building.',
      fields: `<label class="field"><span>Shares from</span><select class="input" name="f">${agentOpts(f0)}</select></label>` +
        `<label class="field"><span>With</span><select class="input" name="t">${agentOpts(t0)}</select></label>` +
        `<label class="field"><span>What it shares</span><input class="input" name="what" autocomplete="off" placeholder="Which designs runners rate highest, from review sentiment"></label>`,
      submit: 'Connect',
      onSubmit(form) {
        const v = (n) => form.querySelector(`[name="${n}"]`).value.trim(), f = v('f'), t = v('t'), what = v('what');
        if (f === t) return 'Pick two different agents.';
        if (!what) return `Say what ${A[f].n} shares, so ${A[t].n} knows what to use it for.`;
        if (LINKS.some(l => l.f === f && l.t === t)) return `${A[f].n} already shares with ${A[t].n}. Remove that connection first to change it.`;
        LINKS.push({ f, t, what }); cityChanged();
        H.toast(`Connected ${A[f].n} to ${A[t].n}`, { action: { label: 'Undo', run: () => { const i = LINKS.findIndex(l => l.f === f && l.t === t); if (i >= 0) LINKS.splice(i, 1); cityChanged(); } } });
        return true;
      }
    });
  }
  function moveFloor(id, i) {
    const a = A[id];
    if (!a || !Number.isInteger(i) || !floorAt(a.b, i) || a.fl === i) return;
    a.fl = i; S().sel[a.b] = id; cityChanged();
  }
  function moveDialog(id, to, selected = 0) {
    const a = A[id]; if (!a || !B[to]) return;
    H.openDialog({
      title: `Move ${a.n}`, text: `Choose a shared workspace in ${B[to].name}. Existing floors can hold multiple agents.`,
      fields: `<label class="field"><span>Floor</span><select class="input" name="floor"></select></label><div class="cv-newfloor">${floorFields()}</div>`, submit: 'Move agent',
      init(d) { floorPickerSync(d, to, selected); },
      onSubmit(form) {
        const i = floorValue(form, to), f = readFloor(form), isNew = form.querySelector('[name="floor"]').value === 'new';
        if (isNew && !f.name) return 'Give the new floor a name.';
        if (!Number.isInteger(i) || i < 0 || i > levels(to)) return 'Choose a floor.';
        const from = a.b, old = a.fl, originalFloor = floorAt(from, old);
        if (isNew) B[to].floors.push(f);
        const go = (bid, fl) => {
          const source = B[a.b].agents; source.splice(source.indexOf(id), 1);
          B[bid].agents.push(id); a.b = bid; a.fl = fl; S().sel[bid] = id; cityChanged();
        };
        go(to, i);
        H.toast(`Moved ${a.n} to ${B[to].name}, ${floorName(to, i)}`, { action: { label: 'Undo', run: () => {
          let restore = B[from].floors.indexOf(originalFloor);
          if (restore < 0) {
            /* Restore its workspace too if the now-empty floor was removed after the move. */
            restore = Math.min(old, levels(from)); B[from].floors.splice(restore, 0, originalFloor);
            B[from].agents.forEach(k => { if (A[k].fl >= restore) A[k].fl++; });
          }
          go(from, restore);
        } } });
        return true;
      }
    });
  }
  function moveBuilding(id, to) {
    if (A[id] && to !== A[id].b) { H.rerender(); moveDialog(id, to); }
  }
  function newBuilding() {
    const used = new Set(ORDER.map(b => B[b].model)), mids = Object.keys(MODELS()).filter(m => m !== 'hq');
    H.openDialog({ title: 'New building', text: 'Group a business or specialty. Agents can move in whenever you like.',
      fields: field('Name', 'bname', '', 'Ivy West') + modelGrid(mids.find(m => !used.has(m)) || mids[0]) + floorFields(), submit: 'Build it',
      onSubmit(form, d) {
        const name = form.querySelector('[name="bname"]').value.trim(), f = readFloor(form);
        if (!name) return 'Give the building a name.';
        if (!f.name) return 'Give its first floor a name.';
        H.call('POST', '/api/city/buildings', { name, style: pickedModel(d), floor: { task: f.name, ...(f.project ? { project: f.project } : {}) } })
          .then(async r => { await saving; await pulling; await pullCity(); H.navigate('agents', r.id); H.toast(`Built ${name}`); }).catch(e => H.toast(e.message));
        return true;
      } });
  }
  function newAgent(pre, preFloor = 0) {
    const used = new Set(ORDER.map(b => B[b].model)), mids = Object.keys(MODELS()).filter(m => m !== 'hq');
    const first = mids.find(m => !used.has(m)) || mids[0];
    const opts = ORDER.map(b => `<option value="${b}"${b === pre ? ' selected' : ''}>${esc(B[b].name)}</option>`).join('') +
      `<option value="new"${pre === 'new' ? ' selected' : ''}>New building</option>`;
    H.openDialog({
      title: 'New agent',
      text: 'Buildings group a business or specialty. Floors group the work, with as many agents as you need.',
      fields: field('Name', 'name', '', 'Scout, Ledger, Courier') + field('Job', 'role', '', 'Research tutoring prices') +
        `<label class="field"><span>Building</span><select class="input" name="bldg">${opts}</select></label>` +
        `<div class="cv-newb">${field('Building name', 'bname', '', 'Ivy West')}${modelGrid(first)}</div>` +
        (H.live ? `<label class="field"><span>Runs on</span><select class="input" name="tool">${[['claude', 'Claude Code'], ['codex', 'Codex'], ['cursor', 'Cursor'], ['opencode', 'OpenCode'], ['hermes', 'Hermes Agent'], ['local-coder', 'Helios Coder (local)'], ['local-general', 'Helios General (local)']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>` : '') +
        `<label class="field"><span>Floor</span><select class="input" name="floor"></select><span class="cv-floor-help">Join an existing workspace or create one for a new task.</span></label>` +
        `<div class="cv-newfloor">${floorFields()}</div>`,
      submit: 'Add agent',
      init(d) {
        const sel = d.querySelector('[name="bldg"]'), nb = d.querySelector('.cv-newb'), sync = () => { nb.hidden = sel.value !== 'new'; floorPickerSync(d, sel.value, sel.value === pre ? preFloor : 0); };
        sel.addEventListener('change', sync); sync();
      },
      onSubmit(form, d) {
        const v = (n) => form.querySelector(`[name="${n}"]`).value.trim(), name = v('name'), role = v('role') || 'General help';
        if (!name) return 'Give the agent a name.';
        let bid = v('bldg');
        const isNew = bid === 'new', newFloor = isNew || v('floor') === 'new', f = readFloor(form);
        if (newFloor && !f.name) return 'Give the new floor a name.';
        if (!isNew && !B[bid]) return 'Choose a building.';
        const targetFloor = isNew ? 0 : floorValue(form, bid);
        if (!Number.isInteger(targetFloor) || targetFloor < 0 || (!isNew && targetFloor > levels(bid))) return 'Choose a floor.';
        if (H.live) {   /* the brain writes the agent note, its workspace and any new building or floor; the city reloads from it */
          const bn = v('bname');
          if (isNew && !bn) return 'Give the new building a name.';
          const body = Object.assign({ n: name, role, tool: v('tool') }, isNew ? { building: { name: bn, style: pickedModel(d) } } : { b: bid },
            newFloor ? { floor: Object.assign({ task: f.name }, f.project ? { project: f.project } : {}) } : { fl: targetFloor });
          H.call('POST', '/api/agents', body).then(r => H.toast(`Added ${r.n}`)).catch(e => H.toast(e.message));
          return true;
        }
        if (bid === 'new') {
          const bn = v('bname'), mid = pickedModel(d);
          if (!bn) return 'Give the new building a name.';
          if (ORDER.some(b => B[b].name.toLowerCase() === bn.toLowerCase())) return `You already have a building called ${bn}.`;
          bid = 'b-' + slug(bn);
          for (let i = 2; B[bid]; i++) bid = 'b-' + slug(bn) + '-' + i;
          B[bid] = { model: mid, name: bn, agents: [], floors: [], about: `${bn}: shared workspaces for your agents.` };
          ORDER.push(bid);
          /* its own page, and a row under Buildings in the sidebar */
          H.addViews('agents', { [bid]: view(buildingView) });
          const grp = H.sections.find(x => x.id === 'agents').tree.find(n => n.group && n.label === 'Buildings');
          grp.items.push({ id: bid, label: bn, icon: 'building', kind: 'building', isNew: true });
          H.buildTree(false);
        }
        if (newFloor) B[bid].floors.push(f);
        let id = slug(name);
        for (let i = 2; A[id]; i++) id = slug(name) + '-' + i;
        A[id] = { n: name, b: bid, role, s: 'sched', tool: 'Claude Code', read: 'When you ask', task: role, cadence: 'When you ask', grp: 'ask', next: 'When you ask',
          last: ['Not yet', 'No runs yet'], uses: 'Nothing connected yet', fl: targetFloor };
        IDS.push(id); B[bid].agents.push(id); S().sel[bid] = id; H.data.touch('agents',A[id]);
        cityChanged();
        H.toast(`Added ${name} to ${B[bid].name}, ${floorName(bid, targetFloor)}`);
        return true;
      }
    });
  }
  H.agents = {list: () => IDS.map(ag), get:ag, pause:(id,on) => { if (!Object.hasOwn(A,id)) return false; pause(id,on); return true; }, open(id) { if (!A[id]) return; S().sel[A[id].b]=id; H.navigate('agents',A[id].b); H.rerender(); }};
  H.data.live('agents', () => IDS.map(ag));
  /* live: buildings, floors and each agent's state (working, needs you, next run) come from /api/city */
  const whenNext = (iso, a) => { if (!iso) return a.grp === 'always' ? 'Always on' : a.grp === 'ask' ? 'When you ask' : 'Not scheduled';
    const d = new Date(iso), today = new Date().toDateString() === d.toDateString(), t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return today ? t : `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${t}`; };
  let pulling = null, pullAgain = false;
  async function pullCity() {
    if (pendingSeats) return;
    const version = layoutVersion;
    const [city, links] = await Promise.all([H.call('GET', '/api/city'), H.call('GET', '/api/city/links')]);
    if (version !== layoutVersion) return;
    LINKS.splice(0, LINKS.length, ...links);
    ORDER.splice(0, ORDER.length, ...city.map(b => b.id));
    Object.keys(B).forEach(k => { if (!ORDER.includes(k)) delete B[k]; });
    city.forEach(b => {
      const was = B[b.id] || {};
      B[b.id] = { model: b.style, name: b.name, agents: [], link: was.link, about: `${b.name}: shared workspaces for your agents.`, floors: b.floors.map(f => ({ name: f.task, project: f.project || '' })) };
      if (!was.name) H.addViews('agents', { [b.id]: view(buildingView) });
      b.floors.forEach(f => f.agents.forEach(x => { if (A[x.id]) Object.assign(A[x.id], { b: b.id, fl: f.fl, s: x.s, task: x.task, at: x.next || '', next: whenNext(x.next, A[x.id]),
        read: x.s === 'off' ? 'Paused' : x.s === 'need' ? 'Needs you' : x.s === 'run' ? 'Working' : whenNext(x.next, A[x.id]) }); }));
    });
    placeAgents(true);
  }
  function syncPaused() {
    S().paused = Object.fromEntries(IDS.filter(id => pauseWrites.get(id)?.paused ?? A[id].paused).map(id => [id, true]));
  }
  function placeAgents(authoritative = false) {
    if (pendingSeats) for (const [id, seat] of Object.entries(pendingSeats)) if (A[id]) Object.assign(A[id], seat);
    IDS.splice(0, IDS.length, ...Object.keys(A).filter(id => B[A[id].b] && B[A[id].b].floors[A[id].fl]));
    LINKS.splice(0, LINKS.length, ...LINKS.filter(l => IDS.includes(l.f) && IDS.includes(l.t)));
    ORDER.forEach(bid => { B[bid].agents = IDS.filter(id => A[id].b === bid); });
    if (H.live) syncPaused();
    if (authoritative) savedLayout = JSON.stringify(cityLayout());
    syncBuildings(); if (H.current.section === 'agents') H.rerender();
  }
  function refreshCity() {
    if (pendingSeats) return;
    if (pulling) { pullAgain = true; return; }
    pulling = pullCity().catch(e => H.toast('Couldn’t load Agent city: ' + e.message)).finally(() => {
      pulling = null;
      if (pullAgain) { pullAgain = false; refreshCity(); }
    });
  }
  H.data.guard('agents', rows => { if (H.live) return; /* live agents may name buildings /api/city hasn't sent yet; placeAgents shows them once it has */ rows.forEach(a => { if (!Object.hasOwn(B,a.b) || !Number.isInteger(a.fl) || !B[a.b].floors[a.fl]) throw new TypeError('Agent needs a known building and floor'); }); });
  H.on('data', ({type}) => {
    if (H.data.status(type).status !== 'ready') return;
    if (type === 'agents') placeAgents();
    if (H.live && ['agents', 'jobs', 'runs', 'notifications'].includes(type)) refreshCity();
  });
  function setPauses(pauses) {
    S().paused = pauses;
    if (H.live) {
      IDS.forEach(id => {
        const previous = pauseWrites.get(id), paused = !!pauses[id];
        if (paused === (previous?.paused ?? !!A[id].paused)) return;
        const write = { paused };
        write.done = Promise.resolve(previous?.done).then(async () => {
          try { const record = await H.call('PATCH', '/api/agents/' + id, { paused }); if (A[id]) A[id].paused = record.paused; }
          catch (e) { H.toast(e.message); }
          if (pauseWrites.get(id) !== write) return;
          pauseWrites.delete(id); syncPaused();
          syncBuildings(); if (H.current.section === 'agents') H.rerender();
        });
        pauseWrites.set(id, write);
      });
    } else saveCity();
    syncBuildings(); H.rerender();
  }
  function pause(id, on) {
    const pauses = { ...S().paused };
    if (on) pauses[id] = true; else delete pauses[id];
    setPauses(pauses);
  }
  function act(b, el, ctx) {
    const s = S(), a = b.dataset.ac, id = b.dataset.id, item = b.closest('[data-ai]');
    if (a === 'approve') {
      H.approveMcp(() => H.rerender());
    } else if (a === 'review') {
      s.reviewed = true; H.rerender();
      const t = document.querySelector('#main-scroll [data-ai^="Review 3 internship"]') || document.querySelector('#main-scroll [data-agent="recruiter"]');
      H.openMiniChat({ anchor: t || b.getBoundingClientRect(), title: 'Review 3 internship applications', context: 'Fathom Systems, Brightline Energy and Northbeam Analytics, drafted by Recruiter and tailored by Tailor.', question: 'Walk me through the 3 applications' });
    } else if (a === 'pause') {
      const on = !s.paused[id];
      pause(id, on);
      H.toast(`${on ? 'Paused' : 'Resumed'} ${A[id].n}`, { action: { label: 'Undo', run: () => pause(id, !on) } });
    } else if (a === 'pause-all') {
      const all = IDS.every(k => s.paused[k]), before = Object.assign({}, s.paused);
      setPauses(all ? {} : Object.fromEntries(IDS.map(k => [k, true])));
      H.toast(`${all ? 'Resumed' : 'Paused'} all ${IDS.length} agents`, { action: { label: 'Undo', run: () => setPauses(before) } });
    } else if (a === 'delete') {
      const who = A[id]; H.openDialog({ title: `Delete ${who.n}?`, text: 'It stops running and moves to Trash in Command center, so you can still restore it.', fields: '', submit: 'Delete agent', onSubmit() { H.call('DELETE', '/api/agents/' + encodeURIComponent(id)).then(() => H.toast(`Deleted ${who.n}`), e => H.toast(e.message)); return true; } });
    } else if (a === 'engine') {
      modelDialog(A[id]);
    } else if (a === 'tell') {
      H.openMiniChat({ anchor: item || b, question: 'Give instructions' });
    } else if (a === 'chat') {
      const g = ag(id);
      H.panel.ask(`Catch me up on ${g.n}`, { title: g.n, context: `${g.role} agent in the ${B[g.b].name} building. ${workplace(g)}. ${g.task}.` });
    } else if (a === 'filter') {
      s.filter = b.dataset.f;
      if (s.who !== 'all' && s.filter !== 'all' && A[s.who].b !== s.filter) s.who = 'all';
      H.rerender();
      const f = document.querySelector(`#main-scroll .ac-chips [data-f="${s.filter}"]`); if (f) f.focus();
    } else if (a === 'hold') {
      s.hold = !s.hold; H.rerender();
      H.toast(s.hold ? 'Paused the feed' : 'Resumed the feed');
    } else if (a === 'new-building') {
      newBuilding();
    } else if (a === 'delete-building') {
      const bid = ctx.page, b0 = B[bid];
      if (b0.agents.length) return H.toast(`Move or delete the ${b0.agents.length === 1 ? 'agent' : b0.agents.length + ' agents'} in ${b0.name} first`);
      H.openDialog({ title: `Delete ${b0.name}?`, text: 'Its floors go with it. No agents are affected.', fields: '', submit: 'Delete building', onSubmit() {
        H.call('DELETE', '/api/city/buildings/' + encodeURIComponent(bid)).then(async () => { H.navigate('agents', 'city'); H.toast(`Deleted ${b0.name}`); await saving; await pulling; await pullCity(); }).catch(e => H.toast(e.message));
        return true;
      } });
    } else if (a === 'add' || a === 'new') {
      newAgent(B[ctx.page] ? ctx.page : 'new', b.dataset.i == null ? 0 : Number(b.dataset.i));
    } else if (a === 'sel') {
      s.sel[ctx.page] = id; H.rerender();
      const t = document.querySelector(`#main-scroll .bd-tile[data-id="${id}"]`); if (t) t.focus();
    } else if (a === 'add-floor') {
      editFloor(ctx.page);
    } else if (a === 'edit-floor') {
      editFloor(ctx.page, Number(b.dataset.i));
    } else if (a === 'drop-floor') {
      const bid = ctx.page, i = Number(b.dataset.i);
      if (!Number.isInteger(i) || !floorAt(bid, i) || levels(bid) <= 1) return;
      if (onFloors(bid)[i].length) return H.toast(`Move or delete the agents on ${floorAt(bid, i).name} first`);
      B[bid].floors.splice(i, 1); B[bid].agents.forEach(k => { if (A[k].fl > i) A[k].fl--; }); cityChanged();
    } else if (a === 'model') {
      changeModel(ctx.page);
    } else if (a === 'connect') {
      connect(ctx.page);
    } else if (a === 'unlink') {
      const i = Number(b.dataset.i), [l] = LINKS.splice(i, 1); cityChanged();
      H.toast(`Removed the connection from ${A[l.f].n} to ${A[l.t].n}`, { action: { label: 'Undo', run: () => { LINKS.splice(i, 0, l); cityChanged(); } } });
    } else if (a === 'edit') {
      H.panel.ask('Change an agent’s schedule', { title: 'Schedules', context: `${IDS.length} agents across ${ORDER.length} buildings` });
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
    const SLOTS = (bid) => (bid === 'b-hq' ? ['bc', 'tl', 'tr'] : P(SITE[bid][0], SITE[bid][1], 0)[0] < CX ? ['tl', 'bl', 'tr'] : ['tr', 'br', 'tl']);
    const show = (hot) => {
      const bid = hot.dataset.b, sr = stage.getBoundingClientRect();
      stage.dataset.hover = bid;
      stage.querySelectorAll('[data-b]').forEach(x => x.classList.toggle('on', x.dataset.b === bid));
      stage.querySelectorAll('.cv-link').forEach(x => x.classList.toggle('on', x.dataset.f === bid || x.dataset.t === bid));
      if (orb) orb.classList.toggle('on', bid === 'b-hq');
      co.innerHTML = callout(bid); co.hidden = false;
      const cw = co.offsetWidth, ch = co.offsetHeight, W = sr.width, Ht = sr.height;
      const obs = [...stage.querySelectorAll('.cv-b, .cv-lab, .cv-orb, .cv-nowt')].map(x => {
        const r = x.getBoundingClientRect(), i = x.classList.contains('cv-orb') ? r.width * 0.12 : 0;
        return [r.left - sr.left + i, r.top - sr.top + i, r.right - sr.left - i, r.bottom - sr.top - i];
      });
      const pos = { tl: [0, 0], tr: [W - cw, 0], bl: [0, Ht - ch], br: [W - cw, Ht - ch], bc: [(W - cw) / 2, Ht - ch] };
      let best = null, cost = Infinity;
      SLOTS(bid).forEach((k, n) => {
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
    const life = interior(el, ctx.page);
    const tick = () => {
      const ev = nextEvent(ctx.page);
      if (!ev) return;
      if (ev.to && life) life.handoff(ev.id, ev.to);
      prependLog(el.querySelector(`[data-log="${ev.id}"]`), logLine(ev, true), 3, ev.replace);
      if (ev.to && !S().paused[ev.to]) prependLog(el.querySelector(`[data-log="${ev.to}"]`), logLine(Object.assign({}, ev, { x: ev.rx, k: 'got' }), true), 3);
      refresh(el);
    };
    const first = setTimeout(tick, 1200), iv = setInterval(tick, 4200);
    /* drag a tile onto a floor plate; the Floor and Building menus do the same from the keyboard */
    const drag = (e) => { const t = e.target.closest('.bd-tile'); if (t) { e.dataTransfer.setData('text/plain', t.dataset.id); e.dataTransfer.effectAllowed = 'move'; t.classList.add('lift'); } };
    const over = (e) => { const z = e.target.closest('[data-drop]'); el.querySelectorAll('.bd-plate.over').forEach(p => p.classList.toggle('over', !!z && p.contains(z))); if (z) { e.preventDefault(); z.closest('.bd-plate').classList.add('over'); } };
    const drop = (e) => { const z = e.target.closest('[data-drop]'), id = e.dataTransfer.getData('text/plain'); if (!z || !A[id] || A[id].b !== ctx.page) return; e.preventDefault(); moveFloor(id, Number(z.dataset.drop)); };
    const end = () => { el.querySelectorAll('.lift, .over').forEach(x => x.classList.remove('lift', 'over')); };
    const change = (e) => { const m = e.target.closest('[data-move]'); if (!m) return; if (m.dataset.move === 'fl') {
      if (m.value === 'new') { H.rerender(); moveDialog(m.dataset.id, A[m.dataset.id].b, 'new'); } else moveFloor(m.dataset.id, Number(m.value));
    } else moveBuilding(m.dataset.id, m.value); };
    const on = [['dragstart', drag], ['dragover', over], ['drop', drop], ['dragend', end], ['change', change]];
    on.forEach(([k, f]) => el.addEventListener(k, f));
    return () => { clearTimeout(first); clearInterval(iv); on.forEach(([k, f]) => el.removeEventListener(k, f)); if (life) life.stop(); };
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
  const byName = (t) => IDS.find(id => t === A[id].n || t === A[id].n + ' schedule' || t.startsWith(A[id].n + ','));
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
      return `${doing} Workspace: ${workplace(a)} in ${b}. Last: ${lc(a.last[1])}, ${a.last[0]}.`;
    }
    const bid = t && ORDER.find(k => `${B[k].name} building` === t || (B[k].name === t && /agent|building|who here/.test(q)));
    if (bid) {
      const list = B[bid].agents.map(ag);
      return `${B[bid].name} has ${list.length} agents. ` + list.map(a => `${a.n} ${a.s === 'run' ? 'is working' + (a.pct != null ? ', ' + a.pct + '%' : '') : a.s === 'need' ? 'needs you' : a.s === 'off' ? 'is paused' : 'runs next ' + a.next}`).join('; ') + '.';
    }
    return base.apply(this, arguments);
  };

  const view = (render) => ({ render, mount, live: true });
  const views = { city: view(cityView), activity: view(activityView), schedules: view(schedulesView) };
  ORDER.forEach(bid => { views[bid] = view(buildingView); });
  H.addViews('agents', views);
  H.on('start', () => { restoreCity(); H.addViews('agents', Object.fromEntries(ORDER.map(bid => [bid, view(buildingView)]))); syncBuildings(); });
})();
