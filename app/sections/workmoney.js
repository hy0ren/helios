/* Pillars: Professional and Financial (unit "workmoney").
   Registers professional, professional:<kid>, financial, financial:<kid> in section "pillars".
   Charts follow the dataviz rules: thin marks, one axis, hairline grid, a readout on hover and focus, a table for screen readers. */
(function () {
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ai = h.ai, money = h.money;

  /* ---------- small utilities ---------- */
  const usd = (n, c) => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: c === false ? 0 : 2, maximumFractionDigits: c === false ? 0 : 2 });
  const pg = (id) => '#/pillars/' + encodeURIComponent(id);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAY0 = Date.UTC(2026, 9, 20); // today: Tue, Oct 20, 2026
  const off = (m, d) => Math.round((Date.UTC(2026, m - 1, d) - DAY0) / 864e5);
  const S = () => (H.state.workmoney = H.state.workmoney || { range: '1Y', txFilter: 'all' });
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  function lcg(seed) { let s = seed >>> 0; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
  /* deterministic path from a to b (a Brownian bridge), so charts look the same on every load */
  function walk(seed, n, a, b, vol) {
    const r = lcg(seed), w = [0];
    for (let i = 1; i < n; i++) w.push(w[i - 1] + (r() - 0.5) * 2);
    return w.map((x, i) => { const t = i / (n - 1); return +(a + (b - a) * t + (x - w[n - 1] * t) * vol).toFixed(2); });
  }
  function nice(min, max, n) {
    const span = max - min || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
    return [Math.floor(min / step) * step, Math.ceil(max / step) * step, step];
  }
  /* a page action button: data-ask opens a mini chat on the nearest item, data-toast confirms, data-go navigates */
  const btn = (label, variant, attrs, size) => h.button(label, { variant, size: size === undefined ? 'sm' : size, attrs });
  const ask = (label, q, variant) => btn(label, variant || 'ghost', `data-ask="${esc(q)}"`);
  const act = (label, toast, variant) => btn(label, variant, `data-toast="${esc(toast)}"`);
  /* h.stat made right-clickable and focusable */
  const aiStat = (desc, ...a) => h.stat(...a).replace('<div class="stat', `<div tabindex="0"${ai(desc, 'metric')} class="stat`);

  /* ---------- line chart (one axis; readout on hover, focus and arrow keys) ---------- */
  const CH = {};
  function lineChart(id, o) {
    const all = [].concat(...o.series.map(s => s.values));
    const [lo, hi, step] = nice(Math.min(...all), Math.max(...all), o.ticks || 4);
    const n = o.labels.length;
    o.Y = v => (1 - (v - lo) / (hi - lo)) * 100;
    CH[id] = o;
    const X = i => i / (n - 1) * 1000;
    let grid = '';
    for (let v = lo; v <= hi + step / 1e6; v += step) grid += `<div class="wm-gl" style="top:${o.Y(v).toFixed(2)}%"><span class="num">${o.tick(v)}</span></div>`;
    const lines = o.series.map(s => `<polyline class="${s.tone}" points="${s.values.map((v, i) => X(i).toFixed(1) + ',' + o.Y(v).toFixed(2)).join(' ')}"/>`).join('');
    const base = o.base != null ? `<div class="wm-base" style="top:${o.Y(o.base).toFixed(2)}%"></div>` : '';
    const dots = o.series.map((s, k) => `<i class="wm-dot ${s.tone}" data-k="${k}" style="left:100%;top:${o.Y(s.values[n - 1]).toFixed(2)}%"></i>`).join('');
    const xl = o.xticks.map(i => `<span style="left:${(i / (n - 1) * 100).toFixed(2)}%"${i === n - 1 ? ' class="end"' : i === 0 ? ' class="start"' : ''}>${o.xlabel ? o.xlabel(i) : o.labels[i]}</span>`).join('');
    const table = `<table class="sr-only"><caption>${esc(o.aria)}</caption><tr><th>Date</th>${o.series.map(s => `<th>${esc(s.label)}</th>`).join('')}</tr>` +
      o.labels.map((l, i) => `<tr><td>${esc(l)}</td>${o.series.map(s => `<td>${esc(o.fmt(s.values[i]))}</td>`).join('')}</tr>`).join('') + `</table>`;
    return `<div class="wm-chart${o.idle === false ? ' wm-ro-hover' : ''}" data-chart="${id}">` +
      `<div class="wm-ro">${readout(o, n - 1)}</div>` +
      `<div class="wm-plot" tabindex="0" role="img" aria-label="${esc(o.aria)}. Use the arrow keys to read values." style="height:${o.height || 160}px">` +
      `${grid}${base}<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg><div class="wm-x" hidden></div>${dots}</div>` +
      `<div class="wm-xl" aria-hidden="true">${xl}</div>${table}</div>`;
  }
  function readout(o, i) {
    return `<span class="wm-ro-d">${esc(o.labels[i])}</span>` + o.series.map(s =>
      `<span class="wm-ro-s"><i class="key ${s.tone}"></i><b class="num">${esc(o.fmt(s.values[i]))}</b>${o.series.length > 1 ? `<span>${esc(s.label)}</span>` : ''}</span>`).join('');
  }
  function mountChart(c) {
    const o = CH[c.dataset.chart];
    if (!o) return;
    const plot = c.querySelector('.wm-plot'), x = c.querySelector('.wm-x'), ro = c.querySelector('.wm-ro'), dots = c.querySelectorAll('.wm-dot');
    const n = o.labels.length;
    let cur = n - 1;
    const show = (i, live) => {
      const lp = (i / (n - 1) * 100).toFixed(2) + '%';
      x.style.left = lp; x.hidden = !live;
      dots.forEach(d => { d.style.left = lp; d.style.top = o.Y(o.series[d.dataset.k].values[i]).toFixed(2) + '%'; });
      ro.innerHTML = readout(o, i);
      ro.classList.toggle('live', !!live);
    };
    plot.addEventListener('pointermove', e => {
      const r = plot.getBoundingClientRect();
      cur = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (n - 1));
      show(cur, true);
    });
    plot.addEventListener('pointerleave', () => { cur = n - 1; show(cur, false); });
    plot.addEventListener('keydown', e => {
      const k = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key];
      if (!k) return;
      e.preventDefault(); cur = Math.max(0, Math.min(n - 1, cur + k)); show(cur, true);
    });
    plot.addEventListener('blur', () => { cur = n - 1; show(cur, false); });
  }

  /* ---------- column chart (bars <= 24px, 4px rounded caps, square at the baseline) ---------- */
  function columns(items, o) {
    const max = o.max || Math.max(...items.map(d => d.v));
    const [, top, step] = nice(0, max, 3);
    let grid = '';
    for (let v = step; v <= top + step / 1e6; v += step) grid += `<div class="wm-gl" style="top:${((1 - v / top) * 100).toFixed(2)}%"><span class="num">${o.tick(v)}</span></div>`;
    return `<div class="wm-colchart" role="img" aria-label="${esc(o.aria)}" style="--h:${o.height || 120}px">` +
      `<div class="wm-colplot">${grid}${items.map(d =>
        `<div class="wm-col ${d.state || ''}" tabindex="0" data-tip="${esc(d.tip)}" aria-label="${esc(d.tip)}"${ai(d.tip, 'metric')}><i style="height:${(d.v / top * 100).toFixed(2)}%">${d.cap ? `<b class="num">${d.cap}</b>` : ''}</i></div>`).join('')}</div>` +
      `<div class="wm-colx" aria-hidden="true">${items.map(d => `<span>${d.l}</span>`).join('')}</div></div>`;
  }

  /* ---------- common mount: buttons, charts, segmented controls ---------- */
  function wire(el, extra) {
    el.querySelectorAll('.wm-chart').forEach(mountChart);
    const onClick = e => {
      const b = e.target.closest('[data-ask],[data-toast],[data-go],[data-set],[data-remind],[data-basis]');
      if (!b || !el.contains(b)) return;
      if (b.dataset.basis) { editBasis(b.dataset.basis); return; }
      if (b.dataset.remind) {
        const r = (S().remind = S().remind || {}), id = b.dataset.remind, on = !r[id];
        r[id] = on; H.rerender();
        if (on) H.toast(`Reminder set for ${b.dataset.when}, 9:00 AM: ${b.dataset.label}`, { action: { label: 'Undo', run: () => { r[id] = false; H.rerender(); } } });
        else H.toast(`Removed the ${b.dataset.when} reminder`);
        return;
      }
      if (b.dataset.set) {
        const [k, v] = b.dataset.set.split('=');
        S()[k] = v; H.rerender(); return;
      }
      if (b.dataset.go) { const [s, p] = b.dataset.go.split('/'); H.navigate(s, decodeURIComponent(p || '')); return; }
      if (b.dataset.toast) H.toast(b.dataset.toast);
      if (b.dataset.ask) {
        const item = b.closest('[data-ai]');
        H.openMiniChat({ title: b.textContent.trim(), context: item ? item.getAttribute('data-ai') : '', anchor: item || b, question: b.dataset.ask });
      }
    };
    el.addEventListener('click', onClick);
    const more = extra ? extra(el) : null;
    return () => { el.removeEventListener('click', onClick); if (typeof more === 'function') more(); };
  }
  const view = (render, extra) => ({ render, mount: (el) => wire(el, extra) });

  /* =====================================================================
     PROFESSIONAL
     ===================================================================== */
  const APPS = {
    Saved: [
      { firm: 'Fathom Systems', role: 'Data science intern', meta: 'Deadline Nov 1', draft: true },
      { firm: 'Brightline Energy', role: 'Quant analyst intern', meta: 'Deadline Nov 8', draft: true },
      { firm: 'Northbeam Analytics', role: 'Analytics intern', meta: 'Deadline Nov 15', draft: true }
    ],
    Applied: [
      { firm: 'Halyard Capital', role: 'Quant trading intern', meta: 'Applied Oct 2, no reply in 18 days', follow: true },
      { firm: 'Meridian Health Labs', role: 'ML research intern', meta: 'Applied Oct 9' },
      { firm: 'Cobalt Ridge', role: 'Software engineering intern', meta: 'Applied Oct 12, online test sent' },
      { firm: 'Pinecrest Research', role: 'Research analyst intern', meta: 'Applied Oct 14' },
      { firm: 'Atlas Freight AI', role: 'Data engineering intern', meta: 'Applied Oct 16' }
    ],
    Interviewing: [
      { firm: 'Lattice Pay', role: 'Software engineering intern, Austin', meta: 'Technical round Thu 2:00 PM', round: '2 of 3', note: 'Referral from Marcus Lee' },
      { firm: 'Kestrel Partners', role: 'Quant research intern', meta: 'Chris Novak asked for times next week', need: true }
    ],
    Offer: [
      { firm: 'Harbor & Pine Advisory', role: 'Summer analyst', meta: '$42/hr, 10 weeks, Chicago', reply: 'Reply by Nov 6' }
    ]
  };
  const appCount = sum(Object.keys(APPS).map(k => APPS[k].length)); // 11

  function appItem(a, lane) {
    const desc = `${a.firm}: ${a.role}\nStage: ${lane}.${a.draft ? ' Drafted by Recruiter, tailored by Tailor, waiting for your review.' : ''} ${a.meta}.${a.note ? ' ' + a.note + '.' : ''}${a.reply ? ' ' + a.reply + '.' : ''}`;
    const actions = lane === 'Interviewing' ? 'Prep me for this interview|Draft a thank-you note' : lane === 'Offer' ? 'Weigh this offer|Draft a reply' : lane === 'Applied' ? 'Draft a follow-up|Check the status' : 'Tailor my resume for this|Start the application';
    return `<div class="wm-app${a.need ? ' need' : ''}" tabindex="0"${ai(desc, null, actions)}>` +
      `<div class="t">${a.firm}</div><div class="s">${a.role}</div>` +
      (a.draft ? `<div class="wm-app-m need">Draft ready, needs your review</div>` : '') +
      (a.draft ? `<div class="wm-app-act"><span class="wm-app-m">${a.meta}</span>${btn('Review', 'quiet', `data-toast="Opened the ${esc(a.firm)} draft from Recruiter"`)}</div>`
        : `<div class="wm-app-m${a.need ? ' need' : ''}">${a.meta}</div>`) +
      (a.follow ? `<div class="wm-app-act">${btn('Follow up', 'quiet', 'data-ask="Draft a short follow-up to Halyard Capital about my quant trading internship application from Oct 2."')}</div>` : '') +
      (a.round ? `<div class="wm-app-m">Round <span class="num">${a.round}</span>, ${a.note.charAt(0).toLowerCase() + a.note.slice(1)}</div>` : '') +
      (a.reply ? `<div class="wm-app-m need">${a.reply}, <span class="nw">in 17 days</span></div><div class="wm-app-act">${ask('Weigh this offer', 'Help me weigh the Harbor & Pine offer against waiting on Lattice Pay and Kestrel.', 'quiet')}</div>` : '') +
      `</div>`;
  }

  const RESUMES = [
    { name: 'Master resume', meta: 'Version 14, edited Oct 18, one page', master: true },
    { name: 'Quant research', meta: 'For Kestrel and Halyard' },
    { name: 'Data science', meta: 'For Fathom and Northbeam' },
    { name: 'Fintech', meta: 'For Lattice Pay', st: h.pill('2 edits behind', 'need'), fix: true }
  ];

  function careerView() {
    const CAP = 3;
    const lanes = Object.keys(APPS).map(k => {
      const n = APPS[k].length, open = S().lane === k;
      const list = open ? APPS[k] : APPS[k].slice(0, CAP);
      const more = n > CAP ? `<button type="button" class="wm-more" data-set="lane=${open ? '' : k}" aria-expanded="${open}">${open ? 'Show fewer' : `Show ${n - CAP} more`}</button>` : '';
      const stage = k === 'Interviewing' ? 'interview' : k.toLowerCase();
      return `<div class="wm-lane" id="work-lane-${stage}" tabindex="-1" data-work-stage="${stage}" role="group" aria-label="${k}, ${n}"><div class="wm-lane-h"><span>${k}</span><b class="num">${n}</b></div>${list.map(a => appItem(a, k)).join('')}${more}</div>`;
    }).join('');
    const board = h.panel('Applications', `${appCount} roles for summer 2027`, `<div class="wm-board">${lanes}</div>`, { status: 'ok', cls: 'wm-boardd', head: ask('Paste a posting', 'Here is a posting link. Have Recruiter add it to Saved with its deadline.', 'ghost') });

    const next = h.panel('Next steps', '4 need you',
      `<div class="item" tabindex="0"${ai('Chris Novak\nRecruiter at Kestrel Partners (quant firm). Asked on Oct 19 for times to chat next week about the quant research internship.', 'person', 'Suggest three times|Draft a reply')}>` +
        `<div class="t"><span class="nw">Chris Novak</span> wants times next week</div><div class="act"><span class="s">Kestrel Partners, asked Oct 19</span>${btn('Send times', 'primary', 'data-ask="Suggest three 30-minute slots next week around my classes and draft the reply to Chris Novak."')}</div></div>` +
      `<div class="item" tabindex="0"${ai('Review 3 internship applications\nRecruiter drafted applications to Fathom Systems, Brightline Energy and Northbeam Analytics, tailored by Tailor. Waiting for your review.', 'job', 'Show me the three drafts|Open source app to send')}>` +
        `<div class="t">Recruiter drafted 3 applications</div><div class="act"><span class="s">Fathom, Brightline, Northbeam</span>${btn('Review', 'secondary', 'data-toast="Opened the 3 drafts from Recruiter"')}</div></div>` +
      `<div class="item" tabindex="0"${ai('Lattice Pay technical interview\nRound 2 of 3, Thursday Oct 22 at 2:00 PM. Software engineering intern, Austin. Referral from Marcus Lee.', 'event', 'Prep me for this interview')}>` +
        `<div class="t">Lattice Pay technical round</div><div class="act"><span class="s">Thu 2:00 PM, round 2 of 3</span>${ask('Prep me', 'Prep me for the Lattice Pay technical round on Thursday: likely questions, my weak spots and a 2-day plan.', 'secondary')}</div></div>` +
      `<div class="item" tabindex="0"${ai('Halyard Capital follow-up\nApplied Oct 2 for the quant trading internship. No reply in 18 days.', 'job', 'Draft a follow-up|Check the status')}>` +
        `<div class="t">No reply from Halyard Capital</div><div class="act"><span class="s">Applied Oct 2, 18 days ago</span>${ask('Follow up', 'Draft a short follow-up to Halyard Capital about my quant trading internship application from Oct 2.', 'secondary')}</div></div>` +
      `<div class="ev" tabindex="0"${ai('Career fair prep\nToday 1:30 PM on Zoom. Bring the quant and data science resumes.', 'event')}><time>13:30</time><div><div class="t">Career fair prep</div><div class="s">Zoom, bring two resumes</div></div></div>`,
      { status: 'you', cls: 'wm-next' });

    const net = h.panel('Networking', '2 people',
      `<div class="item" tabindex="0"${ai('Marcus Lee\nReferred you to Lattice Pay, his fintech employer in Austin. Technical round is Thursday.', 'person', 'Draft a thank-you text')}>` +
        `<div class="t">Thank <span class="nw">Marcus Lee</span> for the referral</div><div class="act"><span class="s">Lattice Pay referral</span>${btn('Draft a text', 'secondary', 'data-ask="Draft a short thank-you text to Marcus for the Lattice Pay referral. His birthday is Friday."')}</div></div>` +
      `<div class="item" tabindex="0"${ai('Recommendation letter from Dr. Ana Reyes\nFor the Halvorsen research fellowship. She agreed Oct 13; the application is due Nov 20.', 'note')}>` +
        `<div class="t">Letter from <span class="nw">Dr. Ana Reyes</span></div><div class="s">Halvorsen fellowship, agreed Oct 13, due Nov 20</div></div>`,
      { status: 'ok' });

    const res = h.panel('Resumes', null,
      `<div class="rows">${RESUMES.map(r =>
        `<div class="row click" tabindex="0"${ai(`${r.name} resume\n${r.meta}.`, 'note', r.master ? 'Compare with a tailored version|Tighten to one page' : 'Update from master|Compare with master')}>` +
        `<span class="row-lead">${h.icon(r.master ? 'note' : 'copy')}</span><span class="row-main"><span class="row-title">${r.name}</span><span class="row-meta">${r.meta}</span></span>` +
        `${r.st ? `<span class="row-trail">${r.st}</span>` : ''}</div>`).join('')}</div>`,
      { head: ask('Tailor resume', 'Tailor my resume for the Brightline Energy quant analyst posting, starting from the quant research version.'), foot: 'Tailor updates versions when you approve a posting' });

    const rec = h.panel('Recruiter', 'Running in Codex',
      `<div class="item" tabindex="0"${ai('Internship search\nRecruiter, running in Codex. Scanning job boards, 30% done. 9 new matches today.', 'job')}>` +
        `<div class="t">Internship search</div><div class="s">Scanning job boards</div>${h.progress(30, { label: 'Internship search progress', meta: '9 new matches today, 3 drafted' })}</div>` +
      `<div class="item" tabindex="0"${ai('Tailor\nScheduled sub-agent that tailors your resume per posting. Runs when you approve a posting.', 'agent')}>` +
        `<div class="t">Tailor</div><div class="s">Waits for a posting you approve</div></div>`,
      { status: 'run', foot: `<a href="#/agents/b-career">Open Career office</a>` });

    return h.pageHead('Career', `${appCount} roles in play and one offer to answer by Nov 6. Career fair prep is at 1:30, and <span class="nw">Chris Novak</span> is waiting on times.`,
      btn('Ask Helios for a plan', 'ghost', `data-ask="${esc('Plan my recruiting week: Lattice Pay prep, the Harbor & Pine decision and the three drafts from Recruiter.')}"`, '')) +
      `<div class="stack"><div class="wm-trio"><div class="stack">${next}${net}</div><div class="stack">${res}${rec}</div></div>${board}</div>`;
  }

  /* ---------- runway: deadlines on a date ruler ---------- */
  const SPAN = 55; // Oct 20 to Dec 14
  const DEADLINES = [
    { d: off(10, 22), l: 'Lattice Pay interview', area: 'Career', desc: 'Lattice Pay technical interview, round 2 of 3, Thu Oct 22 at 2:00 PM' },
    { d: off(10, 22), l: 'Teach options workshop', area: 'Clubs', desc: 'Options pricing workshop you teach for the Quant finance society, Thu Oct 22 at 6:30 PM' },
    { d: off(10, 27), l: 'Stochastic midterm', area: 'Academic', desc: 'STAT 4100 Stochastic processes midterm, Tue Oct 27' },
    { d: off(10, 28), l: 'Treasurer report', area: 'Clubs', desc: 'Triathlon club treasurer report for the board meeting, Wed Oct 28' },
    { d: off(11, 1), l: 'Fathom application', area: 'Career', desc: 'Fathom Systems data science internship deadline, Sun Nov 1' },
    { d: off(11, 6), l: 'Reply to Harbor & Pine', area: 'Career', desc: 'Harbor & Pine Advisory summer analyst offer, reply by Fri Nov 6', need: true },
    { d: off(11, 15), l: 'Paper draft due', area: 'Research', desc: 'Full paper draft to Dr. Ana Reyes, due Sun Nov 15', need: true },
    { d: off(11, 20), l: 'Fellowship application', area: 'Research', desc: 'Halvorsen research fellowship application, due Fri Nov 20' },
    { d: off(12, 4), l: 'Symposium poster', area: 'Research', desc: 'Fall research symposium poster with Taylor Kim, Fri Dec 4' },
    { d: off(12, 11), l: 'Finals', area: 'Academic', desc: 'Final exams begin Fri Dec 11' }
  ];
  const dateOf = (d) => { const t = new Date(DAY0 + d * 864e5); return MON[t.getUTCMonth()] + ' ' + t.getUTCDate(); };
  const ROW = 26;
  /* Stack labels so none overlaps another label or crosses another marker's leader line.
     Right to left: a label that spans later markers sits above them. items: {d, w, i}; W in px. */
  function place(items, W) {
    const placed = [], MAXR = 12, xs = items.map(o => o.d / SPAN * W);
    items.slice().sort((a, b) => b.d - a.d || b.i - a.i).forEach(it => {
      it.x = it.d / SPAN * W;
      const fits = (right, r, strict) => {
        const a = right ? it.x - it.w : it.x, b = right ? it.x : it.x + it.w;
        if (a < 0 || b > W) return false;
        /* a label hanging left would sit on the leader lines of earlier deadlines, which are placed later */
        if (strict && right && xs.some(x => x > a - 3 && x < it.x - 0.5)) return false;
        return !placed.some(p => (p.r === r && a < p.b + 10 && b > p.a - 10) ||
          (strict && p.r < r && it.x >= p.a - 3 && it.x <= p.b + 3) || (p.r > r && p.x >= a - 3 && p.x <= b + 3));
      };
      /* lowest row on either side; if a leader line must cross a label, relax that rule rather than loop forever */
      let pick = null;
      for (const strict of [true, false]) {
        for (let r = 0; r < MAXR && !pick; r++) for (const right of [false, true]) if (!pick && fits(right, r, strict)) pick = { r, right };
        if (pick) break;
      }
      pick = pick || { r: MAXR - 1, right: it.x + it.w > W };
      it.r = pick.r; it.right = pick.right;
      it.a = it.right ? it.x - it.w : it.x; it.b = it.right ? it.x : it.x + it.w;
      placed.push(it);
    });
    return Math.max(...placed.map(p => p.r)) + 1;
  }
  function mountRunway(el) {
    const rw = el.querySelector('.wm-runway');
    if (!rw) return;
    const fit = () => {
      const marks = [...rw.querySelectorAll('.wm-rw-m')];
      const W = rw.clientWidth;
      if (!W) return;
      const items = marks.map((m, i) => ({ d: +m.dataset.d, i, w: m.querySelector('.lab').offsetWidth + 6, m }));
      const rows = place(items, W);
      rw.style.setProperty('--rows', rows);
      items.forEach(it => { it.m.style.height = ((it.r + 1) * ROW + 10) + 'px'; it.m.classList.toggle('right', it.right); });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(rw);
    return () => ro.disconnect();
  }
  function runway() {
    const placed = DEADLINES.map((it, i) => ({ ...it, i, w: (it.l.length + dateOf(it.d).length + 1) * 6.4 + 14 }));
    const rows = place(placed, 860);
    let ticks = '';
    for (let d = 0; d <= SPAN; d++) {
      const t = new Date(DAY0 + d * 864e5), mon = t.getUTCDay() === 1;
      ticks += `<i class="${mon ? 'maj' : ''}" style="left:${(d / SPAN * 100).toFixed(3)}%"></i>`;
      if (mon) ticks += `<span class="num" style="left:${(d / SPAN * 100).toFixed(3)}%">${dateOf(d)}</span>`;
    }
    const marks = placed.map(p =>
      `<div class="wm-rw-m${p.need ? ' need' : ''}${p.right ? ' right' : ''}" data-d="${p.d}" style="left:${(p.d / SPAN * 100).toFixed(3)}%;height:${(p.r + 1) * ROW + 10}px" tabindex="0"${ai(p.l + '\n' + p.desc + '. Area: ' + p.area + '.', 'event')}>` +
      `<span class="lab"><b class="num">${dateOf(p.d)}</b> ${p.l}</span></div>`).join('');
    return `<div class="wm-runway" style="--rows:${rows};--rowh:${ROW}px" role="list" aria-label="Deadlines from Oct 20 to Dec 14">` +
      `<div class="wm-rw-marks">${marks}</div><div class="wm-rw-ruler" aria-hidden="true"><b class="today"></b><span class="today-l">Today</span>${ticks}</div></div>`;
  }

  function professionalView() {
    const run = h.panel('Next 8 weeks', `${DEADLINES.length} deadlines`, runway(), { status: 'ok', cls: 'wm-rwd', head: ask('Plan around these', 'Lay out a week-by-week plan for these professional deadlines, around marathon training.') });

    const career = h.panel(`<a class="wm-tl" href="${pg('professional:Career')}">Career${h.icon('chevron-right', 's16')}</a>`, '1 offer to answer',
      `<p class="wm-p" tabindex="0"${ai('Summer 2027 roles in play: 11\n3 saved, 5 applied, 2 interviewing, 1 offer.', 'metric')}>11 roles in play: <b class="num">2</b> interviewing, and <b class="num">1</b> offer to answer by Nov 6.</p>` +
      `<div class="item" tabindex="0"${ai('Lattice Pay technical interview\nRound 2 of 3, Thursday Oct 22 at 2:00 PM. Referral from Marcus Lee.', 'event', 'Prep me for this interview')}><div class="t">Lattice Pay, round 2 on Thursday</div><div class="s">Software engineering intern, Austin</div></div>` +
      `<div class="item" tabindex="0"${ai('Harbor & Pine Advisory offer\nSummer analyst, $42/hr, 10 weeks in Chicago. Reply by Nov 6.', null, 'Weigh this offer')}><div class="t">Harbor & Pine offer</div><div class="s">Reply by <span class="ember nw">Nov 6</span></div></div>`,
      { status: 'you' });

    const research = h.panel(`<a class="wm-tl" href="${pg('professional:Research')}">Research${h.icon('chevron-right', 's16')}</a>`, 'Due Nov 15',
      `<div class="item" tabindex="0"${ai('Paper draft with Dr. Ana Reyes\nState-space estimation of lactate threshold from wrist heart-rate data. 61% written, due Nov 15.', 'project')}>` +
        `<div class="t">Lactate threshold paper</div><div class="s">With <span class="nw">Dr. Ana Reyes</span>, 4,920 of about 8,000 words</div><p class="wm-p">61% written. Section 4 of 6, Results.</p></div>` +
      `<div class="ev next" tabindex="0"${ai('Research sync with Dr. Ana Reyes\nToday 10:00 AM in Lab 214.', 'event')}><time>10:00</time><div><div class="t">Sync with <span class="nw">Dr. Reyes</span></div><div class="s">Lab 214, <em>in 8 min</em></div></div></div>`,
      { status: 'run' });

    const academic = h.panel(`<a class="wm-tl" href="${pg('professional:Academic')}">Academic${h.icon('chevron-right', 's16')}</a>`, 'Fall 2026',
      `<p class="wm-p" tabindex="0"${ai('Projected term GPA 3.81\nFall 2026. Every class an A or A− except Stochastic processes at a B+.', 'metric')}>Projected GPA <b class="num">3.81</b> this term, <b class="num">3.78</b> cumulative. <b class="num">88</b> of 120 credits.</p>` +
      `<div class="item" tabindex="0"${ai('STAT 4100 Stochastic processes\nCurrent grade 86.7%, B+. Midterm Tue Oct 27.', null, 'Make me a study plan')}><div class="t">Stochastic processes midterm</div><div class="s">Next Tue, Oct 27, sitting at a B+</div></div>`);

    const clubs = h.panel(`<a class="wm-tl" href="${pg('professional:Clubs')}">Clubs${h.icon('chevron-right', 's16')}</a>`, '3 roles',
      `<div class="ev" tabindex="0"${ai('Options pricing workshop\nYou teach it for the Quant finance society, Thu Oct 22 at 6:30 PM, Room 3B.', 'event')}><time>Thu</time><div><div class="t">Teach the options workshop</div><div class="s">Quant finance society, 6:30 PM</div></div></div>` +
      `<div class="ev" tabindex="0"${ai('Triathlon club board meeting\nWed Oct 28 at 7:00 PM. Your treasurer report is due.', 'event')}><time>Oct 28</time><div><div class="t">Treasurer report</div><div class="s">Triathlon club board meeting</div></div></div>`);

    return h.pageHead('Professional', 'Sync with <span class="nw">Dr. Reyes</span> in 8 minutes. Lattice Pay’s technical round is Thursday, and the paper draft is due in 26 days.') +
      `<div class="stack">${run}<div class="wm-pro-grid"><div class="stack">${career}${academic}</div><div class="stack">${research}${clubs}</div></div></div>`;
  }

  /* ---------- academic ---------- */
  const COURSES = [
    { code: 'CS 4780', name: 'Machine learning', prof: 'Prof. Okafor', g: 94.2, L: 'A', next: 'Problem set 5', due: 'Thu Oct 22' },
    { code: 'STAT 4100', name: 'Stochastic processes', prof: 'Prof. Haddad', g: 86.7, L: 'B+', next: 'Midterm', due: 'Tue Oct 27', warn: true },
    { code: 'MATH 4610', name: 'Numerical analysis', prof: 'Prof. Lindqvist', g: 91.4, L: 'A−', next: 'Project checkpoint', due: 'Thu Oct 29' },
    { code: 'ECON 3340', name: 'Financial economics', prof: 'Prof. Marsh', g: 95.0, L: 'A', next: 'Case write-up', due: 'Tue Nov 3' },
    { code: 'MATH 4970', name: 'Independent study', prof: 'Dr. Ana Reyes', g: null, L: 'Pass', next: 'Paper draft', due: 'Sun Nov 15' }
  ];
  const scalePct = (g) => Math.max(0, Math.min(100, (g - 70) / 30 * 100));
  function gradeScale(c) {
    if (c.g == null) return `<span class="faint t-sm">Graded pass or fail</span>`;
    return `<div class="wm-scale${c.warn ? ' warn' : ''}" role="meter" aria-valuemin="70" aria-valuemax="100" aria-valuenow="${esc(c.g)}" aria-label="${esc(c.name)} grade ${esc(c.g)}%">` +
      `<i class="fill" style="width:${scalePct(c.g).toFixed(1)}%"></i><b style="left:33.333%"></b><b style="left:66.667%"></b><span class="needle" style="left:${scalePct(c.g).toFixed(1)}%"></span></div>`;
  }
  function academicView() {
    const rows = COURSES.map(c =>
      `<tr tabindex="0"${ai(`${esc(c.code)} ${esc(c.name)}\n${esc(c.prof)}. ${c.g != null ? 'Current grade ' + c.g + '%, ' + c.L + '.' : 'Pass or fail, tied to the paper with Dr. Reyes.'} Next: ${esc(c.next)}, ${esc(c.due)}.`, null, c.warn ? 'Make me a study plan|Book office hours' : 'What would move this grade?')}>` +
      `<td><div class="wm-course"><b>${esc(c.name)}</b><span>${esc(c.code)}, ${esc(c.prof)}</span></div></td>` +
      `<td class="wm-sc">${gradeScale(c)}</td>` +
      `<td class="r">${c.g != null ? `<span class="wm-g${c.warn ? ' warn' : ''}">${c.g.toFixed(1)}%</span>` : '<span class="faint">—</span>'}</td>` +
      `<td class="wm-l">${esc(c.L)}</td>` +
      `<td><div class="wm-course"><b>${esc(c.next)}</b><span class="${c.warn ? 'ember' : ''}">${esc(c.due)}</span></div></td></tr>`).join('');
    const table = h.panel('Courses', '5 courses, 16 credits',
      `<table class="table wm-courses"><thead><tr><th>Course</th><th class="wm-sc"><span class="wm-scale-h"><span style="left:0">70</span><span style="left:33.333%">B 80</span><span style="left:66.667%">A 90</span><span style="left:100%">100</span></span></th><th class="r">Grade</th><th>Letter</th><th>Next</th></tr></thead><tbody>${rows}</tbody></table>`,
      { status: 'ok', cls: 'wm-coursesd' });

    const due = [
      ['Thu Oct 22', 'Problem set 5', 'Machine learning', false],
      ['Tue Oct 27', 'Midterm', 'Stochastic processes', true],
      ['Thu Oct 29', 'Project checkpoint', 'Numerical analysis', false],
      ['Tue Nov 3', 'Case write-up', 'Financial economics', false],
      ['Thu Nov 5', 'Problem set 6', 'Machine learning', false],
      ['Tue Nov 10', 'Homework 6, Poisson processes', 'Stochastic processes', false],
      ['Sun Nov 15', 'Paper draft', 'Independent study', false]
    ];
    const dl = h.panel('Deadlines', 'Next 4 weeks',
      due.map(([d, t, c, w]) => `<div class="wm-dl" tabindex="0"${ai(`${t}, ${c}\nDue ${d}.`, 'event')}><span class="num wm-dl-d${w ? ' ember' : ''}">${d}</span><span><span class="t">${t}</span><span class="s">${c}</span></span></div>`).join(''));

    const plan = h.panel('Stochastic processes', 'Midterm in 7 days',
      `<p class="t-body muted wm-p">You’re at 86.7%, 3.3 points under the A line. The midterm is 30% of the grade, so a 98 gets you there.</p>` +
      h.checklist([['Redo problem sets 3 and 4 (Markov chains)', true], ['Office hours with Prof. Haddad, Thu 3:00 PM', false], ['Timed practice midterm on Sunday', false]]) +
      `<div class="wm-acts">${btn('Book office hours', 'primary', 'data-toast="Added office hours with Prof. Haddad, Thu 3:00 PM"')}${ask('Make a study plan', 'Make me a 7-day study plan for the stochastic processes midterm that fits around my runs.')}</div>`,
      { status: 'you' });

    const deg = h.panel('Degree', 'Applied math and CS',
      `<p class="wm-p" tabindex="0"${ai('Cumulative GPA 3.78\nApplied math and CS, 88 of 120 credits.', 'metric')}>Cumulative GPA <b class="num">3.78</b>, projected <b class="num">3.81</b> this term.</p><p class="wm-p">88 of 120 credits, graduating May 2028.</p>`, { status: 'ok' });

    return h.pageHead('Academic', 'Projected term GPA is 3.81. Stochastic processes is the one class under an A, and its midterm is next Tuesday.') +
      `<div class="stack">${table}<div class="wm-acad"><div class="stack">${plan}${deg}</div>${dl}</div></div>`;
  }

  /* ---------- clubs ---------- */
  function clubsView() {
    const teach = h.panel('You’re teaching Thursday', 'Options pricing workshop',
      `<div class="ev" tabindex="0"${ai('Options pricing workshop\nQuant finance society, Thu Oct 22 at 6:30 PM in Room 3B. You teach it as VP of education. 34 RSVPs.', 'event')}><time>18:30</time><div><div class="t">Options pricing workshop</div><div class="s">Room 3B, 34 RSVPs</div></div></div>` +
      h.checklist([['Outline: Black-Scholes intuition, then a binomial tree', true], ['Slides (12 drafted, 6 to go)', false], ['Python notebook for the live pricing demo', false], ['Book the projector with facilities', true]]) +
      `<div class="wm-acts">${ask('Draft the last 6 slides', 'Draft the last 6 slides of my options pricing workshop from the outline, plain and visual.')}${act('Send reminder to members', 'Scheduled a reminder to 34 members for Thursday 9:00 AM')}</div>`,
      { status: 'you', cls: 'wm-teach' });

    const ev = [
      ['Thu Oct 22', '6:30 PM', 'Options pricing workshop', 'Quant finance society, Room 3B'],
      ['Sat Oct 24', '8:00 AM', 'Brick workout, bike to run', 'Triathlon club, aquatics center lot'],
      ['Sun Oct 25', '7:30 AM', 'Long run, you lead the 8-minute-mile group', 'Running club, River loop'],
      ['Wed Oct 28', '7:00 PM', 'Board meeting, treasurer report due', 'Triathlon club, Union 210'],
      ['Thu Nov 5', '6:00 PM', 'Trading competition kickoff', 'Quant finance society']
    ];
    const up = h.panel('Upcoming', '5 events',
      ev.map(([d, t, n, w]) => `<div class="wm-dl" tabindex="0"${ai(`${n}\n${d} at ${t}. ${w}.`, 'event')}><span class="wm-dl-d num">${d}<small>${t}</small></span><span><span class="t">${n}</span><span class="s">${w}</span></span></div>`).join(''));

    const roles = [
      { club: 'Triathlon club', role: 'Treasurer', meta: 'Budget, reimbursements, race fees', hrs: 2, extra: h.progress(71, { label: 'Club budget spent', meta: '$2,140 of $3,000 spent, 4 reimbursements to file' }) },
      { club: 'Quant finance society', role: 'VP of education', meta: 'Runs the workshop series, 6 this term', hrs: 3 },
      { club: 'Running club', role: 'Pace group lead', meta: 'Sunday long runs, 8-minute-mile group', hrs: 2 }
    ];
    const r = h.panel('Roles', '7 hours a week',
      '<div class="wm-roles">' + roles.map(x => `<div class="item" tabindex="0"${ai(`${esc(x.role)}, ${esc(x.club)}\n${esc(x.meta)}. About ${esc(x.hrs)} hours a week.`, null, 'Draft a handoff note|What needs me this week?')}>` +
        `<div class="wm-role"><div><div class="t">${esc(x.role)}</div><div class="s">${esc(x.club)}</div></div><span class="num wm-hrs">${esc(x.hrs)}<small> h/wk</small></span></div>` +
        `<div class="s">${esc(x.meta)}</div>${x.extra || ''}</div>`).join('') + '</div>');

    return h.pageHead('Clubs', 'Three roles, about seven hours a week. You teach the options workshop Thursday, and the treasurer report is due Oct 28.') +
      `<div class="wm-two">${teach}${up}</div><div class="wm-gap">${r}</div>`;
  }

  /* ---------- research ---------- */
  const SECTIONS = [
    { n: 'Abstract', w: 180, of: 250, st: h.pill('Draft', 'sched') },
    { n: 'Introduction', w: 1120, of: 1200, st: h.pill('Done', 'done') },
    { n: 'Methods', w: 1640, of: 1800, st: h.pill('With Dr. Reyes', 'run') },
    { n: 'Results', w: 1980, of: 3000, st: h.pill('Scribe drafting tonight', 'run') },
    { n: 'Discussion', w: 0, of: 1750, st: h.pill('Not started', 'sched') },
    { n: 'References', w: 0, of: 0, st: h.pill('38 sources', 'done'), refs: true }
  ];
  function researchView() {
    const words = sum(SECTIONS.map(s => s.w)), target = sum(SECTIONS.map(s => s.of));
    const paper = h.panel('Paper draft', 'Due Nov 15, in 26 days',
      `<div class="wm-paper" tabindex="0"${ai('Paper: State-space estimation of lactate threshold from wrist heart-rate data\nWith Dr. Ana Reyes. ' + words + ' of about ' + target + ' words, due Nov 15.', 'project', 'What should I write next?|Check the methods against the results')}>` +
        `<h2>State-space estimation of lactate threshold from wrist heart-rate data</h2><p class="s"><span class="nw">Daniel</span>, <span class="nw">Dr. Ana Reyes</span>, target venue: <i>Journal of Sports Sciences</i></p><p class="wm-wc"><b class="num">${words.toLocaleString()}</b> of about ${target.toLocaleString()} words, <b class="num">${Math.floor(words / target * 100)}%</b></p></div>` +
      `<table class="table wm-secs"><thead><tr><th>Section</th><th class="r">Words</th><th>Status</th></tr></thead><tbody>` +
      SECTIONS.map(s => `<tr tabindex="0"${ai(`${s.n} section\n${s.refs ? '38 sources, synced by Librarian' : s.w + ' of about ' + s.of + ' words'}.`, 'note', 'Draft this section|Tighten this section')}>` +
        `<td>${s.n}</td><td class="r">${s.refs ? '<span class="faint">—</span>' : `${s.w.toLocaleString()}<span class="faint"> / ${s.of.toLocaleString()}</span>`}</td>` +
        `<td>${s.st}</td></tr>`).join('') +
      `</tbody></table>`,
      { status: 'run', head: ask('Ask Helios what’s next', 'Given 26 days and the section status, what should I write next and when?') });

    const sync = h.panel('Today’s sync', 'Lab 214',
      `<div class="ev next" tabindex="0"${ai('Research sync with Dr. Ana Reyes\nToday 10:00 AM in Lab 214. Agenda: methods feedback, results figures, letter for the Halvorsen fellowship.', 'event')}><time>10:00</time><div><div class="t">Sync with <span class="nw">Dr. Ana Reyes</span></div><div class="s">Lab 214, <em>in 8 min</em></div></div></div>` +
      h.checklist([['Her notes on the methods section', false], ['Figure 3: threshold error by pace band', false], ['Remind her: fellowship letter due Nov 20', false]]) +
      `<div class="wm-acts">${btn('Prep me for this', 'primary', 'data-ask="Prep me for the 10:00 sync with Dr. Reyes: her open comments, what I changed and what to ask."')}</div>`,
      { status: 'you' });

    const reads = [
      ['Online changepoint detection for heart-rate drift in endurance athletes', 'arXiv, Oct 19', 'Same drift problem as your Results', true],
      ['Lactate threshold agreement between lab testing and wearable estimates', 'PubMed, Oct 18', 'A comparison set for Methods'],
      ['Kalman smoothing for noisy optical heart-rate signals', 'arXiv, Oct 16', 'Cited by two of your sources'],
      ['Training load and threshold shifts across a marathon block', 'PubMed, Oct 15', 'Useful for Discussion']
    ];
    const reader = h.panel('Reading list', 'From Reader, daily at 6:00 AM',
      `<div class="rows">${reads.map(([t, src, why, isNew]) =>
        `<div class="row click" tabindex="0"${ai(`${t}\n${src}. ${why}. Picked by the Reader agent.`, 'note', 'Summarize this paper|Add to the paper’s sources')}>` +
        `<span class="row-lead">${h.icon('book')}</span><span class="row-main"><span class="row-title">${t}</span><span class="row-meta">${src}, ${why.charAt(0).toLowerCase() + why.slice(1)}</span></span>` +
        `${isNew ? '<span class="row-trail">' + h.pill('New', 'run') + '</span>' : ''}</div>`).join('')}</div>`,
      { status: 'ok', foot: '4 of 11 picks this week are on topic', ai: null });

    const poster = h.panel('Poster', 'Symposium Dec 4',
      `<div class="item" tabindex="0"${ai('Research symposium poster with Taylor Kim\nFall research symposium, Fri Dec 4. Taylor is making the figures; abstract accepted Oct 9.', 'project', 'Draft the poster layout|Message Taylor about figures')}>` +
        `<div class="t">With <span class="nw">Taylor Kim</span></div><div class="s">Fall research symposium, Friday Dec 4</div></div>` +
      h.checklist([['Abstract accepted, Oct 9', true], ['Figures (Taylor, from the paper)', false], ['Layout draft, 36 × 48 in', false], ['Print at the library by Nov 30', false]]),
      { status: 'ok' });

    return h.pageHead('Research', 'Sync with <span class="nw">Dr. Reyes</span> in 8 minutes. The draft is 61% written and due Nov 15.') +
      `<div class="wm-res">${paper}<div class="stack">${sync}${poster}</div></div><div class="wm-gap">${reader}</div>`;
  }

  /* ---------- personal projects ---------- */
  const PROJ = [
    { id: 'p-clothing', name: 'VYCE / Solace', meta: 'Clothing line, exploring 10 naming concepts', k: 'Brand direction', kl: 'Shortlist the name and first collection', st: h.pill('Planning', 'sched'), resume: 'Developing a clothing brand from identity and product concepts to a launch plan' },
    { id: 'p-tutor', name: 'Ivy West', meta: 'Tutoring service, lessons and student progress', k: 'Intake', kl: 'Shape the offer and first lesson plan', st: h.pill('Building', 'run'), resume: 'Building a tutoring service with structured lessons and individual student plans' },
    { id: 'p-roblox', name: 'Roblox Games', meta: 'Game concepts, development and playtests', k: 'Prototype', kl: 'Choose the first core game loop', st: h.pill('Building', 'run'), resume: '' },
    { id: 'p-drone', name: 'Drone', meta: 'Flight practice, equipment and aerial projects', k: 'Flight plan', kl: 'Plan the next practice session', st: h.pill('Planning', 'sched'), resume: '' },
    { id: 'p-brand', name: 'Personal Brand', meta: 'Positioning, content and audience', k: 'Positioning', kl: 'Define the story and content pillars', st: h.pill('Building', 'run'), resume: '' },
    { id: 'p-faceless', name: 'Faceless Reels + Instagram', meta: 'Short-form content without appearing on camera', k: 'Production', kl: 'Script and queue the first content batch', st: h.pill('Building', 'run'), resume: '' },
    { id: 'p-books', name: 'Amazon AI Books', meta: 'Book ideas, manuscripts and Amazon publishing', k: 'Outline', kl: 'Validate a niche and outline the first book', st: h.pill('Planning', 'sched'), resume: '' },
    { id: 'p-photo', name: 'Photography Business', meta: 'Portfolio, bookings and client delivery', k: 'Portfolio', kl: 'Select the first client-ready collection', st: h.pill('Building', 'run'), resume: '' },
    { id: 'p-posting', name: 'Posting', meta: 'Writing for Medium, Substack and LinkedIn', k: 'Setup', kl: 'Pick the first topics and a weekly cadence', st: h.pill('Planning', 'sched'), resume: '' },
    { id: 'p-helios', name: 'Project HELIOS', meta: 'This app, a local AI hub on the Mac Studio', k: 'Building', kl: 'Bring the project workspaces together', st: h.pill('Building', 'run'), resume: 'Building a local multi-agent assistant with project workspaces and a shared command center' },
    { id: 'p-resale', name: 'Sneaker resale', meta: '2023 to 2024', k: '$2,860', kl: 'net profit, wrapped', st: h.pill('Past', 'sched'), past: true, resume: '' },
    { id: 'p-tutor-past', name: 'Calc tutoring', meta: '2023 to 2024', k: '9', kl: 'students, wrapped', st: h.pill('Past', 'sched'), past: true, resume: '' }
  ];
  function projectsView() {
    const list = (arr) => `<div class="rows">${arr.map(p =>
      `<a class="row wm-prow" href="#/projects/${p.id}"${ai(`${p.name}\n${p.meta}. ${p.k} ${p.kl}.`, 'project')}>` +
      `<span class="row-main"><span class="row-title">${p.name}</span><span class="row-meta">${p.meta}</span></span>` +
      `<span class="wm-pk"><b class="num">${p.k}</b><span>${p.kl}</span></span><span class="row-trail">${h.icon('chevron-right', 's16')}</span></a>`).join('')}</div>`;
    const active = h.panel('Active', '9 projects', list(PROJ.filter(p => !p.past)), { status: 'run', head: btn('New project', 'ghost', 'data-new-project="1"') });
    const past = h.panel('Past', '2 wrapped', list(PROJ.filter(p => p.past)), { status: 'off' });
    const lines = h.panel('On your resume', 'Master version 14',
      PROJ.filter(p => p.resume).map(p => `<div class="item" tabindex="0"${ai(`Resume line: ${p.name}\n${p.resume}.`, 'note', 'Make this line stronger|Add a metric')}><div class="t">${p.resume}</div><div class="s">${p.name}</div></div>`).join('') +
      `<div class="wm-acts">${ask('Strengthen these lines', 'Rewrite my three project resume lines for quant and data roles. Ask for evidence before adding metrics.')}</div>`, { status: 'none' });
    return h.pageHead('Personal projects', 'Nine active projects across business, creative work and technology, with two past projects in the archive.', btn('Open Projects', null, 'data-go="projects/p-overview"', '')) +
      `<div class="wm-projgrid"><div class="stack">${active}${past}</div>${lines}</div>`;
  }

  /* =====================================================================
     FINANCIAL
     ===================================================================== */
  /* Access model: every account connects through Plaid's read-only products (Balance, Transactions,
     Investments, Liabilities). Nothing here pays, transfers, trades or changes a bank setting. */
  const SYNC = '9:41 AM';
  const access = (what) => `<span class="wm-quiet" tabindex="0"${ai(`Read-only via Plaid\n${what}, last synced ${SYNC}. Helios can see balances, transactions, holdings and bills. It can't pay, transfer, trade or change anything at your bank.`, null, 'What can Helios see?|What can’t it do?')}>` +
    `Read-only via Plaid, ${what}, synced ${SYNC}</span>`;
  const plaidFoot = (txt) => `<span class="wm-pf">${h.icon('eye', 's14')}<span>${txt}</span></span>`;
  /* a "Remind me" button that turns into a confirmed state; Helios only reminds, the bank's own app pays */
  const remindBtn = (id, when, label, variant) => S().remind && S().remind[id]
    ? btn(`Reminder set for ${when}`, 'quiet', `data-remind="${id}" data-when="${when}" data-label="${esc(label)}" aria-pressed="true"`)
    : btn(`Remind me ${when}`, variant || 'quiet', `data-remind="${id}" data-when="${when}" data-label="${esc(label)}"`);

  const ACCTS = [
    { name: 'Ally HYSA', mask: '', type: 'Savings', bal: 11240.00, note: '4.10% APY', page: 'HYSA', via: 'Balance, Transactions' },
    { name: 'Checking', mask: '••2290', type: 'Cash', bal: 3380.55, note: 'Chase, autopays Sapphire', page: 'Checking', via: 'Balance, Transactions' },
    { name: 'Fidelity brokerage', mask: '', type: 'Investments', bal: 18430.12, note: '+1.10% Oct 19', page: 'Brokerage', d: 1.10, via: 'Investments' },
    { name: 'Roth IRA', mask: '', type: 'Retirement', bal: 9870.33, note: '$4,200 of $7,000 in for 2026', page: 'Retirement', via: 'Investments' },
    { name: '401(k)', mask: '', type: 'Retirement', bal: 600.00, note: 'Calder Analytics internship', page: 'Retirement', via: 'Investments' },
    { name: 'Etsy payout', mask: '', type: 'Pending', bal: 621.57, note: 'Lands in checking Oct 23', page: '', via: 'Seen in checking' },
    { name: 'Chase Sapphire Preferred', mask: '••4412', type: 'Credit card', bal: -1284.17, note: 'Due Nov 3, autopay on', page: 'Credit cards', via: 'Liabilities' },
    { name: 'Amex Gold', mask: '••1007', type: 'Credit card', bal: -678.40, note: 'Due Nov 9, autopay off', page: 'Credit cards', need: true, via: 'Liabilities' }
  ];
  const NET = sum(ACCTS.map(a => a.bal)); // 42,180.00
  const NW = [31420, 32050, 33310, 32880, 34120, 35460, 36010, 37240, 38900, 39870, 40950, NET];
  const NWL = ['November 2025', 'December 2025', 'January 2026', 'February 2026', 'March 2026', 'April 2026', 'May 2026', 'June 2026', 'July 2026', 'August 2026', 'September 2026', 'October 2026'];
  const kfmt = v => '$' + (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'K';

  function acctTable() {
    return `<table class="table wm-accts"><thead><tr><th>Account</th><th>Type</th><th>Details</th><th>Plaid access</th><th class="r">Balance</th></tr></thead><tbody>` +
      ACCTS.map(a => `<tr tabindex="0"${ai(`${a.name}${a.mask ? ' ' + a.mask : ''}\n${a.type}. Balance ${usd(a.bal)}. ${a.note}. Read-only through Plaid (${a.via}), synced ${SYNC}.`, 'account')}${a.page ? ` data-href="${pg('financial:' + a.page)}"` : ''}>` +
        `<td class="wm-cut wm-name" title="${esc(a.name + (a.mask ? ' ' + a.mask : ''))}">${a.page ? `<a href="${pg('financial:' + a.page)}">${a.name}</a>` : a.name}${a.mask ? `<span class="mask">${a.mask}</span>` : ''}</td>` +
        `<td class="muted">${a.type}</td><td class="wm-cut ${a.need ? 'ember' : 'muted'}" title="${esc(a.note)}">${a.note}</td><td class="muted wm-via wm-cut" title="${esc(a.via)}">${a.via}</td><td class="r num">${money(a.bal)}</td></tr>`).join('') +
      `</tbody><tfoot><tr><td>Net worth</td><td></td><td colspan="2"></td><td class="r">${money(NET)}</td></tr></tfoot></table>`;
  }

  function financialView() {
    const chart = lineChart('nw', {
      labels: NWL, series: [{ label: 'Net worth', values: NW, tone: 'arc' }], fmt: v => usd(v, false), tick: kfmt,
      xticks: [0, 3, 6, 9, 11], xlabel: i => NWL[i].slice(0, 3) + (i === 0 ? ' ' + NWL[i].slice(-4) : ''), idle: false,
      aria: 'Net worth by month, November 2025 to October 2026', height: 214, ticks: 3
    });
    const cash = 11240 + 3380.55 + 621.57, cards = 1284.17 + 678.40;
    const nw = h.panel('Net worth', 'As of Oct 19 close',
      `<div class="wm-hero" tabindex="0" data-ai="Net worth" data-ai-label="Net worth" data-ai-context="${usd(NET)} at the Oct 19 close. Up $1,230 since September and $10,760 over 12 months. Assets $44,142.57, card balances $1,962.57." data-ai-kind="metric" data-ai-actions="What drove the last 12 months?">` +
        `<span class="wm-hero-v num">${money(NET, { cents: false })}</span><span class="wm-hero-d">${h.delta(3.0, 1)} <span class="muted">+$1,230 since September</span></span></div>` +
      chart +
      `<div class="wm-kpis four">${aiStat(`Cash ${usd(cash)}\nAlly HYSA $11,240.00, checking $3,380.55, Etsy payout $621.57.`, money(cash, { cents: false }), 'Cash')}${aiStat('Invested $18,430.12\nFidelity brokerage, up 1.10% at the Oct 19 close.', money(18430.12, { cents: false }), 'Invested')}${aiStat('Retirement $10,470.33\nRoth IRA $9,870.33 and 401(k) $600.00.', money(10470.33, { cents: false }), 'Retirement')}${aiStat(`Owed on cards ${usd(-cards)}\nChase Sapphire $1,284.17 due Nov 3, Amex Gold $678.40 due Nov 9.`, money(-cards, { cents: false }), 'Owed on cards')}</div>`,
      { status: 'ok', cls: 'wm-nwd' });

    const soon = h.panel('Coming up', '1 needs you',
      `<div class="item wm-due need" tabindex="0"${ai('Amex Gold ••1007 bill\n$678.40 statement balance due Mon Nov 9, minimum $40.00. Autopay is off at Amex. Helios can remind you; you pay in the Amex app.', 'account', 'Explain the minimum payment')}>` +
        `<div class="wm-due-h"><span class="t">Amex Gold</span>${money(678.40)}</div><div class="s"><span class="ember">Due Nov 9, in 20 days, autopay off</span></div>` +
        `<div class="wm-acts">${remindBtn('amex', 'Nov 6', 'Pay Amex Gold, $678.40 due Nov 9', 'primary')}<span class="wm-paynote">Pay in the Amex app</span></div></div>` +
      `<div class="item wm-due" tabindex="0"${ai('Chase Sapphire Preferred ••4412 bill\n$1,284.17 statement balance due Tue Nov 3. Autopay at Chase pays the statement balance from checking.', 'account')}>` +
        `<div class="wm-due-h"><span class="t">Chase Sapphire</span>${money(1284.17)}</div><div class="s">Due Nov 3, Chase autopays it</div></div>` +
      `<div class="item wm-due" tabindex="0"${ai('Roth IRA contribution room\n$2,800 left for 2026, deadline Apr 15, 2027.', 'account')}>` +
        `<div class="wm-due-h"><span class="t">Roth IRA room</span>${money(2800)}</div><div class="s">Left for 2026, until Apr 15</div></div>` +
      `<div class="item wm-due" tabindex="0"${ai('Etsy payout\n$621.57 from the print shop, pending. Lands in checking Fri Oct 23.', 'account')}>` +
        `<div class="wm-due-h"><span class="t">Etsy payout</span><span class="up">${money(621.57, { sign: true })}</span></div><div class="s">Into checking Oct 23</div></div>` +
      `<div class="item wm-due" tabindex="0"${ai('TA stipend\n$1,450.00 into checking on Sun Nov 1.', 'account')}>` +
        `<div class="wm-due-h"><span class="t">TA stipend</span><span class="up">${money(1450, { sign: true })}</span></div><div class="s">Into checking Nov 1</div></div>`,
      { status: 'you', foot: 'Checking covers both bills, <b class="num">$1,418</b> to spare' });

    const accts = h.panel('Accounts', `8 accounts, all read-only`, acctTable(), {
      status: 'ok', head: act('Link an account', 'Opened Plaid Link with read-only access', 'ghost'),
      foot: plaidFoot(`Read-only via Plaid, synced ${SYNC}. Helios can’t pay, transfer or trade.`)
    });

    return h.pageHead('Financial', `Net worth is ${usd(NET, false)}, up $1,230 since September. Chase autopays Nov 3, and the Amex bill is due Nov 9.`) +
      `<div class="stack"><div class="wm-fin-top">${nw}${soon}</div>${accts}</div>`;
  }

  /* ---------- credit cards: the current bill from Plaid Liabilities ---------- */
  const CARDS = H.data.collection('cards', H.fixtures.cards);
  function cardsView() {
    const cards = CARDS.map(c => {
      const util = c.limit ? c.bal / c.limit : null;
      const desc = `${esc(c.name)} ${esc(c.mask)} bill\nStatement balance ${usd(c.bal)} (closed ${esc(c.closed)}), minimum ${usd(c.min)}, due ${esc(c.due)}, in ${esc(c.days)} days. Last payment ${usd(c.last[0])} on ${esc(c.last[1])}. APR ${esc(c.apr)}. Autopay ${c.auto ? 'on at ' + c.bank : 'off'}. Read-only from Plaid Liabilities; payments happen in the ${esc(c.bank)} app.`;
      return h.panel(`${esc(c.name)}<span class="wm-mask">${esc(c.mask)}</span>`, c.auto ? 'Autopay on' : 'Autopay off',
        `<div class="wm-card" tabindex="0"${ai(desc, 'account', 'Explain the minimum payment|What if I only paid the minimum?')}>` +
          `<div class="wm-card-main"><div><div class="wm-bal num">${money(c.bal)}</div><div class="s">Statement balance, closed ${esc(c.closed)}</div></div>` +
          (util != null ? h.gauge(util, Math.round(util * 100) + '%', 'of $12K', 'Utilization', `role="meter" aria-label="Utilization ${Math.round(util * 100)} percent" aria-valuenow="${Math.round(util * 100)}" aria-valuemin="0" aria-valuemax="100"`)
            : `<div class="wm-card-side" tabindex="0"${ai('Amex Gold new charges since the statement\n$214.00 posted since the Oct 12 statement closed. They go on next month’s bill.', 'metric')}><span class="l">New charges</span><b class="num">$214.00</b><span class="l">since the statement</span></div>`) + `</div>` +
          `<dl class="wm-dl2">` +
            `<div><dt>Due</dt><dd><b class="num${c.auto ? '' : ' ember'}">${esc(c.due)}</b><span class="${c.auto ? '' : 'ember'}">In ${esc(c.days)} days</span></dd></div>` +
            `<div><dt>Minimum</dt><dd><b class="num">${usd(c.min)}</b><span>Pay the full ${usd(c.bal)} to avoid interest</span></dd></div>` +
            `<div><dt>Last payment</dt><dd><b class="num">${usd(c.last[0])}</b><span>On ${esc(c.last[1])}, from checking ••2290</span></dd></div>` +
            `<div><dt>APR</dt><dd><b class="num">${esc(c.apr)}</b><span>${esc(c.aprNote)}</span></dd></div></dl>` +
          `<div class="wm-acts">${remindBtn(c.id, c.remind, `Pay ${esc(c.name)}, ${usd(c.bal)} due ${esc(c.dueS)}`, c.auto ? 'quiet' : 'primary')}${btn(`Open the ${esc(c.bank)} app`, 'ghost', `data-toast="Opened the ${esc(c.bank)} app" data-tip="Payments happen there, not in Helios"`)}</div>` +
        `</div>`, { status: c.auto ? 'ok' : 'you', foot: plaidFoot(`Read-only bill from Plaid. Pay it in the ${esc(c.bank)} app.`) });
    }).join('');

    const rewards = h.panel('Rewards and fees', null,
      `<table class="table wm-rew"><thead><tr><th>Card</th><th class="r">Points</th><th class="r">Worth</th><th class="r">Annual fee</th></tr></thead><tbody>${CARDS.map(c =>
        `<tr tabindex="0"${ai(`${esc(c.name)} rewards\n${esc(c.pts)} ${esc(c.ptsName)} points, worth about $${esc(c.ptsVal)}. Annual fee ${esc(c.fee)}, next charged ${esc(c.feeNext)}.`, 'account', 'Is the annual fee worth it?')}><td class="nw">${c.bank === 'Chase' ? 'Sapphire' : esc(c.name)}<span class="wm-mask">${esc(c.mask)}</span></td><td class="r">${esc(c.pts)}</td><td class="r">$${esc(c.ptsVal)}</td><td class="r">${esc(c.fee)}<span class="muted"> in ${esc(c.feeNext.slice(0, 3))}</span></td></tr>`).join('')}</tbody></table>`,
      { status: 'ok', head: ask('Is the $95 fee worth it?', 'Is the $95 Chase Sapphire Preferred annual fee worth it for how I spend? Show the math.'), foot: 'Sapphire earned about <b class="num">$412</b> in value this year against its $95 fee' });

    const which = [
      ['Dining out', 'Amex Gold', '4x'], ['Groceries', 'Amex Gold', '4x'], ['Flights', 'Amex Gold', '3x'],
      ['Hotels and transit', 'Sapphire', '2x'], ['Race entries, gear', 'Sapphire', '1x'], ['Everything else', 'Sapphire', '1x']
    ];
    const guide = h.panel('Which card to use', 'By category',
      `<table class="table wm-which"><thead><tr><th>Spending</th><th>Card</th><th class="r">Points per $</th></tr></thead><tbody>${which.map(([s, c, x]) =>
        `<tr tabindex="0"${ai(`${s}: use ${c}\nEarns ${x} points per dollar.`, null, 'Why this card?')}><td>${s}</td><td class="muted nw">${c}</td><td class="r">${x}</td></tr>`).join('')}</tbody></table>`, { status: 'ok' });

    /* largest first; "Other" stays last */
    const spend = [['Travel', 402.80], ['Dining', 312.40], ['Groceries', 286.15], ['Running gear', 284.00], ['Shopping', 214.00], ['Race entries', 180.00], ['Rideshare', 96.00], ['Subscriptions', 41.97]]
      .sort((a, b) => b[1] - a[1]).concat([['Other', 145.25]]);
    const cyc = h.panel('On these statements', `${usd(sum(spend.map(s => s[1])))} on both cards`,
      `<div class="wm-hbars">${spend.map(([k, v]) =>
        `<div class="wm-hb" tabindex="0"${ai(`${k} on the current statements\n${usd(v)} across Chase Sapphire and Amex Gold.`, 'metric')}><span class="k">${k}</span><span class="v num">${usd(v)}</span></div>`).join('')}</div>`,
      { status: 'ok', foot: 'From Plaid Transactions, statement periods ending Oct 9 and Oct 12' });

    return h.pageHead('Credit cards', '$1,962.57 across two bills. Chase autopays Nov 3. Amex is due Nov 9 with autopay off, so pay it in the Amex app.') +
      `<div class="stack"><div class="cols cols-2 wm-cardpair">${cards}</div><div class="wm-cardsub">${cyc}<div class="stack">${rewards}${guide}</div></div></div>`;
  }

  /* ---------- HYSA ---------- */
  const INT = [31.02, 29.40, 33.15, 33.70, 35.12, 35.88, 37.60, 38.42, 37.20, 23.99];
  function hysaView() {
    const ytd = sum(INT);
    const cols = columns(INT.map((v, i) => ({ v, l: MON[i].charAt(0), tip: `${MON[i]} 2026, ${usd(v)}${i === 9 ? ' so far' : ''}`, state: i === 9 ? 'partial' : '', cap: i === 8 ? usd(v) : '' })),
      { tick: v => '$' + v, aria: `Interest earned by month in 2026, ${usd(ytd)} so far`, height: 120 });
    const bal = h.panel('Ally high-yield savings', '4.10% APY',
      `<div class="wm-hero" tabindex="0"${ai('Ally HYSA balance $11,240.00\n4.10% APY. Earns about $38 a month. Emergency fund target $15,000.', 'account', 'How long until I hit $15,000?')}>` +
        `<span class="wm-hero-v num">${money(11240)}</span><span class="wm-hero-d muted">About <b class="num ink">$38</b> a month in interest at today’s rate</span></div>` +
      `<div class="wm-kpis two wm-hysa-k">${aiStat(`Interest this year ${usd(ytd)}\nAlly HYSA, January to October 19, 2026.`, usd(ytd), 'Interest this year')}${aiStat('Rate 4.10% APY\nAlly cut it from 4.35% on Sep 18.', '4.10%', 'Rate', 'Was 4.35% until Sep 18')}</div>` +
      `<div class="wm-sub-h"><span>Emergency fund</span><span class="num muted">$11,240 of $15,000</span></div>` +
      `<p class="wm-p">$3,760 to go. At $400 a month that’s July 2027.</p>`,
      { status: 'run', cls: 'wm-hysad', foot: plaidFoot(`Read-only via Plaid, synced ${SYNC}. Helios can’t move money.`) });
    const int = h.panel('Interest earned', `${usd(ytd)} in 2026`, cols, { status: 'ok', ai: `Interest earned by month in 2026\n${usd(ytd)} so far. The rate dropped from 4.35% to 4.10% on Sep 18.`, kind: 'metric', foot: 'October is 19 days in. The rate dropped from 4.35% on Sep 18.' });
    const moves = [['Oct 16', 'Transfer from checking', 400], ['Oct 1', 'Interest', 37.20], ['Sep 16', 'Transfer from checking', 400], ['Sep 1', 'Interest', 38.42], ['Aug 16', 'Transfer from checking', 400]];
    const act2 = h.panel('Recent activity', 'Automatic, $400 on the 16th',
      `<div class="rows">${moves.map(([d, t, v]) => `<div class="row" tabindex="0"${ai(`${t} ${usd(v)}\n${d}, Ally HYSA.`, 'account')}><span class="row-main"><span class="row-title">${t}</span><span class="row-meta">${d}</span></span><span class="row-trail up">+${usd(v)}</span></div>`).join('')}</div>`,
      { status: 'ok', foot: plaidFoot('The $400 transfer is set up at Chase. Change it in the Chase app.') });
    return h.pageHead('HYSA', `${usd(11240)} at 4.10% APY. It has earned ${usd(ytd)} this year and covers 75% of a six-month cushion.`) +
      `<div class="stack"><div class="wm-two">${bal}${int}</div>${act2}</div>`;
  }

  /* ---------- checking ---------- */
  const TX = H.data.collection('transactions', H.fixtures.transactions);
  function checkingView() {
    const f = S().txFilter;
    let run = 3380.55;
    const withBal = TX.map(t => { const r = { t, bal: run }; run -= t.amount; return r; });
    const shown = withBal.filter(r => f === 'all' || (f === 'in' ? r.t.amount > 0 : r.t.amount < 0));
    const inSum = sum(TX.filter(t => t.amount > 0).map(t => t.amount)), outSum = -sum(TX.filter(t => t.amount < 0).map(t => t.amount));
    const seg = `<div class="seg" role="group" aria-label="Filter transactions">${[['all', 'All'], ['in', 'Money in'], ['out', 'Money out']].map(([k, l]) =>
      `<button type="button" aria-pressed="${f === k}" data-set="txFilter=${k}">${l}</button>`).join('')}</div>`;
    const dup = h.panel('Possible duplicate', 'Needs you',
      `<div class="wm-dupr" tabindex="0"${ai('Two Trailhead Running Co. charges\n$142.00 twice on Oct 17, same card and minute. You bought one pair of race shoes.', 'account', 'Draft the dispute for the Chase app|Draft a message to the store')}>` +
        `<div><div class="t">Trailhead Running Co. charged $142.00 twice</div><div class="s">Oct 17, one minute apart. You bought one pair of shoes.</div></div>` +
        `<div class="wm-acts">${btn('Draft the dispute', 'primary', 'data-ask="Draft the dispute text for the second $142.00 Trailhead Running Co. charge on Oct 17, so I can paste it into the Chase app."')}${act('Mark as fine', 'Marked both Trailhead charges as fine', 'ghost')}</div></div>`,
      { status: 'you', foot: plaidFoot('Disputes happen in the Chase app. Helios drafts the text.') });
    const flow = h.panel('Last 12 days', 'Oct 8 to Oct 19',
      `<div class="wm-kpis four">${aiStat('Checking ••2290 balance\n$3,380.55 at the Oct 19 close.', money(3380.55), 'Balance')}` +
        `${aiStat(`Money in ${usd(inSum)}\nPaycheck, stipend and payouts from Oct 8 to Oct 19.`, `<span class="up">${money(inSum, { sign: true })}</span>`, 'Money in')}` +
        `${aiStat(`Money out ${usd(outSum)}\nRent, groceries, cards and transfers from Oct 8 to Oct 19.`, money(-outSum), 'Money out')}` +
        `${aiStat('Left after bills $1,417.98\nAfter the Chase (Nov 3) and Amex (Nov 9) payments, before the $1,450 stipend on Nov 1.', money(1417.98), 'Left after bills')}</div>`,
      { status: 'ok' });
    const ledger = h.panel('Transactions', 'Oct 8 to Oct 19',
      `<table class="table wm-tx"><thead><tr><th>Date</th><th>Description</th><th>Category</th><th class="r">Amount</th><th class="r">Balance</th></tr></thead><tbody>` +
      shown.map(({ t, bal }) => `<tr tabindex="0"${ai(`${esc(t.merchant)} ${usd(t.amount)}\n${esc(t.displayDate)}, ${esc(t.category)}, checking ••2290.${t.flag === 'dup' ? ' Possible duplicate charge.' : ''}${t.flag === 'up' ? ' Price went up from $11.99.' : ''}`, null, t.flag === 'dup' ? 'Draft the dispute for the Chase app|Is this a duplicate?' : 'Recategorize|Find similar charges')}>` +
        `<td class="muted wm-date">${esc(t.displayDate)}</td><td>${esc(t.merchant)}</td><td class="muted">${t.flag === 'dup' ? '<span class="ember">Possible duplicate</span>' : t.flag === 'up' ? 'Up $3 a month' : esc(t.category)}</td>` +
        `<td class="r${t.amount > 0 ? ' up' : ''}">${money(t.amount, { sign: true })}</td><td class="r muted">${money(bal)}</td></tr>`).join('') +
      `</tbody></table>`,
      { status: 'ok', head: seg, cls: 'wm-txd', foot: plaidFoot(`Read-only via Plaid, synced ${SYNC}. Helios can’t pay, transfer or trade.`) });
    return h.pageHead('Checking', `${usd(3380.55)} in checking. One charge looks doubled, and Strava went up $3 a month.`) +
      `<div class="stack">${dup}${flow}${ledger}</div>`;
  }

  /* ---------- brokerage ---------- */
  /* plaid: the lots Fidelity sent through Plaid Investments; null when the broker has no cost basis (NVDA transferred in) */
  const HOLD = H.data.collection('holdings', H.fixtures.holdings);
  const ACCOUNTS = H.data.collection('accounts',H.fixtures.accounts);
  /* your own lots override Plaid's; NVDA starts with the two buys you entered */
  const userLots = () => (S().lots = S().lots || { NVDA: [{ sh: 8, px: 118.40, date: '2024-03-14' }, { sh: 6, px: 142.75, date: '2024-11-04' }] });
  const lotsOf = (x) => { if (H.live) return { lots: x.plaid, you: x.basisSource === 'you' }; const u = userLots()[x.t]; return u ? { lots: u, you: true } : { lots: x.plaid, you: false }; };
  const basisOf = (x) => { if(!x)return {cost:null,you:false}; const L = lotsOf(x); return L.lots ? { cost: sum(L.lots.map(l => l.sh * l.px)), you: L.you } : { cost: null, you: false }; };
  const srcTag = (you) => `<span class="wm-src${you ? ' you' : ''}">${you ? 'entered by you' : 'from Plaid'}</span>`;
  const fmtDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${MON[m - 1]} ${d}, ${y}`; };

  function editBasis(t) {
    const x = HOLD.find(y => y.t === t);
    if (!x) return;
    const cur = lotsOf(x), start = (cur.lots || [{ sh: x.sh, px: '', date: '' }]).map(l => ({ ...l }));
    const d = document.createElement('dialog');
    d.className = 'dlg sec-pillars wm-dlg';
    d.setAttribute('aria-labelledby', 'wm-dlg-t');
    const lotRow = (l, i) => `<tr><td><input class="input num" name="sh" type="number" min="0" step="any" inputmode="decimal" value="${l.sh}" aria-label="Lot ${i + 1} shares"></td>` +
      `<td><span class="wm-cur"><span aria-hidden="true">$</span><input class="input num" name="px" type="number" min="0" step="0.01" inputmode="decimal" value="${l.px === '' ? '' : (+l.px).toFixed(2)}" placeholder="0.00" aria-label="Lot ${i + 1} cost per share"></span></td>` +
      `<td><input class="input num" name="date" type="date" value="${esc(l.date)}" max="2026-10-20" aria-label="Lot ${i + 1} purchase date"></td>` +
      `<td>${h.button('', { variant: 'icon', size: 'sm', icon: 'x', attrs: `data-del="${i}" aria-label="Remove lot ${i + 1}"` })}</td></tr>`;
    const intro = x.plaid ? `Fidelity sent this cost basis through Plaid. Change a lot if it’s wrong; your figures are labeled “entered by you” everywhere.`
      : `${esc(x.why)}. Enter each purchase and Helios uses your figures, labeled “entered by you”.`;
    d.innerHTML = `<form novalidate><h2 id="wm-dlg-t">Edit cost basis for ${esc(x.t)}</h2><p class="dlg-text">${intro}</p>` +
      `<table class="wm-lots"><thead><tr><th>Shares</th><th>Cost per share</th><th>Bought</th><th><span class="sr-only">Remove</span></th></tr></thead><tbody></tbody></table>` +
      `<div class="wm-lots-add">${h.button('Add lot', { variant: 'ghost', size: 'sm', icon: 'plus', attrs: 'data-add="1"' })}<span class="wm-lots-sum" aria-live="polite"></span></div>` +
      `<p class="field error dlg-error" role="alert" hidden></p>` +
      `<div class="dlg-foot">${cur.you && x.plaid ? `<button type="button" class="btn btn-ghost wm-revert" data-revert="1">Use Plaid’s figures</button>` : ''}<button type="button" class="btn btn-ghost" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">Save cost basis</button></div></form>`;
    document.body.appendChild(d);
    const back = document.activeElement, tb = d.querySelector('tbody'), err = d.querySelector('.dlg-error'), out = d.querySelector('.wm-lots-sum');
    let lots = start;
    const read = () => [...tb.rows].map(r => ({ sh: r.querySelector('[name=sh]').value, px: r.querySelector('[name=px]').value, date: r.querySelector('[name=date]').value }));
    const total = () => {
      const ls = read(), n = sum(ls.map(l => +l.sh || 0)), c = sum(ls.map(l => (+l.sh || 0) * (+l.px || 0)));
      out.innerHTML = `<b class="num">${+n.toFixed(4)}</b> of ${esc(x.sh)} shares, cost basis <b class="num">${usd(c)}</b>`;
      out.classList.toggle('off', Math.abs(n - x.sh) > 1e-6);
    };
    const draw = () => { tb.innerHTML = lots.map(lotRow).join(''); total(); };
    draw();
    d.addEventListener('close', () => { d.remove(); if (back && back.isConnected) back.focus(); });
    d.addEventListener('input', () => { err.hidden = true; total(); });
    d.addEventListener('click', e => {
      if (e.target === d) { d.close(); return; }
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-cancel')) d.close();
      else if (b.dataset.add) { lots = read().concat({ sh: '', px: '', date: '' }); draw(); tb.rows[tb.rows.length - 1].querySelector('input').focus(); }
      else if (b.dataset.del) { lots = read(); lots.splice(+b.dataset.del, 1); if (!lots.length) lots = [{ sh: '', px: '', date: '' }]; draw(); }
      else if (b.dataset.revert) {
        if (H.live) { H.call('PATCH', `/api/holdings/${encodeURIComponent(x.id)}/basis`, { lots: null }).then(() => { d.close(); H.toast(`Using Plaid’s cost basis for ${x.t}`); }, e2 => { err.textContent = e2.message; err.hidden = false; }); return; }
        delete userLots()[x.t]; d.close(); H.rerender(); H.toast(`Using Plaid’s cost basis for ${esc(x.t)}`);
      }
    });
    d.querySelector('form').addEventListener('submit', e => {
      e.preventDefault();
      const ls = read();
      const bad = ls.findIndex(l => !(+l.sh > 0) || !(+l.px > 0) || !l.date);
      const n = sum(ls.map(l => +l.sh || 0));
      const msg = bad >= 0 ? `Lot ${bad + 1} needs shares, a cost per share and a date.`
        : Math.abs(n - x.sh) > 1e-6 ? `The lots add up to ${+n.toFixed(4)} shares. Fidelity reports ${esc(x.sh)}, so they need to match.` : '';
      if (msg) { err.textContent = msg; err.hidden = false; return; }
      const lots = ls.map(l => ({ sh: +l.sh, px: +l.px, date: l.date }));
      if (H.live) { H.call('PATCH', `/api/holdings/${encodeURIComponent(x.id)}/basis`, { lots }).then(() => { d.close(); H.toast(`Saved the ${x.t} cost basis`); }, e2 => { err.textContent = e2.message; err.hidden = false; }); return; }
      userLots()[x.t] = lots;
      d.close(); H.rerender(); H.toast(`Saved the ${esc(x.t)} cost basis`);
    });
    d.showModal();
    const f = tb.querySelector('[name=px]'); if (f) f.focus();
  }

  const RANGES = {
    '1M': { n: 21, port: 3.1, spx: 1.9, step: 'day' },
    'YTD': { n: 42, port: 12.4, spx: 10.1, step: 'week' },
    '1Y': { n: 52, port: 18.2, spx: 14.6, step: 'week' }
  };
  function rangeLabels(R) {
    const out = [];
    let t = Date.UTC(2026, 9, 19);
    while (out.length < R.n) {
      const d = new Date(t);
      if (R.step === 'week' || (d.getUTCDay() !== 0 && d.getUTCDay() !== 6)) out.unshift(MON[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear());
      t -= (R.step === 'week' ? 7 : 1) * 864e5;
    }
    return out;
  }
  function brokerageView() {
    const cash = (ACCOUNTS.find(a=>a.id==='fidelity-brokerage') || {cash:0}).cash;
    const BROK = sum(HOLD.map(x=>x.sh*x.px)) + cash;
    const rk = RANGES[S().range] ? S().range : '1Y', R = RANGES[rk];
    const labels = rangeLabels(R);
    const port = walk(rk.length * 97 + 11, R.n, 0, R.port, R.port / 7), spx = walk(rk.length * 53 + 5, R.n, 0, R.spx, R.spx / 9);
    const pf = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%';
    const nTicks = 4, xt = []; for (let i = 0; i < nTicks; i++) xt.push(Math.round(i * (R.n - 1) / (nTicks - 1)));
    const chart = lineChart('brk-' + rk, {
      labels, series: [{ label: 'Your brokerage', values: port, tone: 'arc' }, { label: 'S&P 500', values: spx, tone: 'dim' }],
      fmt: pf, tick: v => (v > 0 ? '+' : '') + Math.round(v) + '%', base: 0, xticks: xt, xlabel: i => labels[i].replace(/, \d{4}$/, ''),
      aria: `Brokerage return versus the S&P 500, ${rk === '1M' ? 'last month' : rk === 'YTD' ? 'year to date' : 'last 12 months'}`, height: 250
    });
    const seg = `<div class="seg" role="group" aria-label="Time range">${Object.keys(RANGES).map(k => `<button type="button" aria-pressed="${k === rk}" data-set="range=${k}">${k}</button>`).join('')}</div>`;
    const perf = h.panel('Performance', null,
      chart,
      { status: 'ok', head: seg, cls: 'wm-perfd', ai: `Brokerage performance, ${rk}: ${pf(R.port)} vs S&P 500 ${pf(R.spx)}`, kind: 'metric', actions: 'Why did this change?' });


    const dayChg = sum(HOLD.map(x => x.sh * x.px * (x.d / 100) / (1 + x.d / 100)));
    const B = HOLD.map(x => ({ x, v: x.sh * x.px, ...basisOf(x) }));
    const costAll = sum(B.map(r => r.cost || 0)), valAll = sum(B.map(r => r.v)), gainAll = valAll - costAll;
    const pct = v => (v / (BROK || 1) * 100);
    const rows = B.map(({ x, v, cost, you }) => {
      const g = cost == null ? null : v - cost, gp = cost ? g / cost * 100 : null;
      const lotsTxt = (lotsOf(x).lots || []).map(l => `${l.sh} at ${usd(l.px)} on ${fmtDate(l.date)}`).join('; ');
      return `<tr tabindex="0"${ai(`${x.t}, ${x.n}\n${x.sh} shares at ${usd(x.px)}, worth ${usd(v)}. ` + (cost == null ? 'No cost basis yet. ' : `Cost basis ${usd(cost)} (${usd(cost / x.sh)} a share, ${you ? 'entered by you' : 'from Plaid'}${lotsTxt ? ': ' + lotsTxt : ''}). Unrealized ${g >= 0 ? 'gain' : 'loss'} ${usd(g)}, ${gp == null ? 'unavailable' : gp.toFixed(1)}%. `) + `${pct(v).toFixed(1)}% of the account.${x.plaid ? '' : ' ' + x.why + '.'}`, 'metric', 'Why did this move?|Show the tax lots')}>` +
        `<td><div class="wm-course"><b>${esc(x.t)}</b><span>${esc(x.n)}</span></div></td>` +
        `<td class="r">${esc(x.sh)}</td>` +
        `<td class="r wm-gl2">${cost == null ? '<span class="ember">Missing</span>' : `${money(cost)}<small class="num muted">${usd(cost / x.sh)} a share</small>`}</td>` +
        `<td class="r">${money(x.px)}</td>` +
        `<td class="r">${money(v)}</td>` +
        `<td class="r wm-gl2">${g == null ? '<span class="faint">—</span>' : `<span class="${g >= 0 ? 'up' : 'down'}">${money(g, { sign: true })}</span><small class="num ${g >= 0 ? 'up' : 'down'}">${gp >= 0 ? '+' : '−'}${Math.abs(gp).toFixed(1)}%</small>`}</td>` +
        `<td class="r num">${pct(v).toFixed(0)}%</td>` +
        `<td class="wm-srccell">${srcTag(you)}${h.button('', { variant: 'icon', size: 'sm', icon: 'pen', attrs: `data-basis="${esc(x.t)}" aria-label="Edit cost basis for ${esc(x.t)}" data-tip="Edit cost basis"` })}</td></tr>`;
    }).join('') + `<tr tabindex="0"${ai('Cash in brokerage (SPAXX)\n' + usd(cash) + ', the money market sweep. From Plaid.', 'account')}><td><div class="wm-course"><b>Cash</b><span>Money market sweep</span></div></td><td class="r faint">—</td><td class="r faint">—</td><td class="r faint">—</td><td class="r">${money(cash)}</td><td class="r faint">—</td>` +
      `<td class="r num">${pct(cash).toFixed(0)}%</td><td class="wm-srccell">${srcTag(false)}<span class="wm-iconpad"></span></td></tr>`;
    const nvda = basisOf(HOLD[2]);
    const hold = h.panel('Holdings', '4 positions and cash',
      `<div class="wm-tscroll"><table class="table wm-hold"><thead><tr><th>Holding</th><th class="r">Shares</th><th class="r">Cost basis</th><th class="r">Price</th><th class="r">Market value</th><th class="r">Unrealized</th><th class="r">Allocation</th><th>Source</th></tr></thead><tbody>${rows}</tbody>` +
      `<tfoot><tr><td colspan="2">Total</td><td class="r">${money(costAll)}</td><td></td><td class="r">${money(valAll + cash)}</td><td class="r wm-gl2"><span class="up">${money(gainAll, { sign: true })}</span><small class="num up">+${(gainAll / costAll * 100).toFixed(1)}%</small></td><td colspan="2"></td></tr></tfoot></table></div>`,
      { status: nvda.cost == null ? 'you' : 'ok', foot: plaidFoot(`Shares, prices and values from Plaid Investments, synced ${SYNC}. Fidelity had no cost basis for NVDA, so the figures you entered are used.`) });

    const val = t => { const x = HOLD.find(y => y.t === t); return x ? x.sh * x.px : 0; };
    const alloc = [['US stocks', val('VTI') + val('QQQM'), 'VTI and QQQM'], ['International', val('VXUS'), 'VXUS'], ['Single stock', val('NVDA'), 'NVDA'], ['Cash', cash, 'Money market sweep']];
    const sum1 = h.panel('Fidelity brokerage', 'Oct 19 close',
      `<div class="wm-hero" tabindex="0"${ai('Fidelity brokerage '+usd(BROK)+'\nUp 1.10% ($' + dayChg.toFixed(2) + ') at the Oct 19 close. Up 18.2% over 12 months versus 14.6% for the S&P 500.', 'account', 'What moved today?')}>` +
        `<span class="wm-hero-v num">${money(BROK)}</span><span class="wm-hero-d">${h.delta(1.10)} <span class="muted">+${usd(dayChg)} on Oct 19</span></span></div>` +
      `<div class="wm-sub-h"><span>Allocation</span></div><div class="wm-hbars wm-cmp">${alloc.map(([k, v, d]) =>
        `<div class="wm-hb" tabindex="0"${ai(`${k}, ${Math.round(v / (BROK || 1) * 100)}% of the brokerage\n${usd(v)}. ${d}.`, 'metric')}><span class="k">${esc(k)}</span><span class="v num">${Math.round(v / (BROK || 1) * 100)}%</span></div>`).join('')}</div>` +
      `<div class="wm-kpis two">${aiStat(`Unrealized gain ${usd(gainAll)}\n${(gainAll / costAll * 100).toFixed(1)}% on a cost basis of ${usd(costAll)}. NVDA's basis was entered by you.`, `+${usd(gainAll, false)}`, 'Unrealized gain', `${(gainAll / costAll * 100).toFixed(1)}% on cost basis`)}${aiStat(`Cost basis ${usd(costAll)}\nThree holdings from Plaid, NVDA entered by you.`, usd(costAll, false), 'Cost basis', 'NVDA entered by you')}</div>`,
      { status: 'ok', cls: 'wm-brk-sum' });
    return h.pageHead('Brokerage', `${usd(BROK)} at Fidelity, up 1.10% on Oct 19. Over 12 months it’s up 18.2%, ahead of the S&P 500’s 14.6%.`) +
      `<div class="stack"><div class="wm-fin-top rev">${perf}${sum1}</div>${hold}</div>`;
  }

  /* ---------- retirement ---------- */
  function retirementView() {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr'];
    const amt = [350, 350, 350, 1050, 350, 350, 350, 350, 350, 350, 467, 467, 467, 467, 467, 465];
    const cols = columns(months.map((m, i) => ({
      v: amt[i], l: m.charAt(0), state: i < 10 ? '' : 'plan',
      tip: `${m} ${i < 12 ? 2026 : 2027}, ${i < 10 ? 'put in ' : 'planned '}${usd(amt[i], false)}`, cap: i === 3 ? '$1,050' : ''
    })), { tick: v => '$' + v.toLocaleString(), aria: 'Roth IRA contributions toward 2026: $4,200 put in from January to October, $2,800 planned from November to April 15, 2027', height: 110, max: 1050 });
    const roth = h.panel('Roth IRA, 2026 contributions', 'Deadline Apr 15, 2027',
      `<div class="wm-hero" tabindex="0"${ai('Roth IRA 2026 contributions\n$4,200 of $7,000 put in. $2,800 left before April 15, 2027. $350 goes in automatically on the 1st.', 'account', 'How do I fill the rest?')}>` +
        `<span class="wm-hero-v num">${money(4200, { cents: false })}<span class="wm-of"> of $7,000</span></span><span class="wm-hero-d"><span class="ember">$2,800 left</span> <span class="muted">for 2026</span></span></div>` +
      `<p class="wm-p">$350 goes in on the 1st each month. April included $700 from your tax refund.</p>` +
      `<div class="wm-sub-h"><span>By month</span><span class="wm-legend"><span><i class="sw"></i>Put in</span><span><i class="sw plan"></i>Planned at $467</span></span></div>` + cols +
      `<div class="wm-acts">${remindBtn('roth', 'Nov 1', 'Raise the Roth IRA transfer to $467 in Fidelity', 'primary')}${ask('Raise now or wait?', 'Should I raise the monthly Roth transfer to $467 or wait for my tax refund? Explain the trade-off, no advice.')}</div>`,
      { status: 'you', cls: 'wm-rothd', foot: plaidFoot('The $350 monthly transfer is set up at Fidelity. Change it there; Helios only reminds you.') });
    const bal = h.panel('Roth IRA', 'Fidelity',
      `<div class="wm-hero sm" tabindex="0"${ai('Roth IRA balance $9,870.33\nFidelity. FZROX $7,410.20 and FZILX $2,460.13. Opened 2023.', 'account', 'How has this grown?')}><span class="wm-hero-v num">${money(9870.33)}</span></div>` +
      `<div class="mk" tabindex="0"${ai('FZROX, Fidelity ZERO total market index\n$7,410.20 in the Roth IRA.', 'metric')}><div class="n">FZROX, total market<b>${money(7410.20)}</b></div>${h.delta(0.44)}</div>` +
      `<div class="mk" tabindex="0"${ai('FZILX, Fidelity ZERO international index\n$2,460.13 in the Roth IRA.', 'metric')}><div class="n">FZILX, international<b>${money(2460.13)}</b></div>${h.delta(0.28)}</div>`,
      { status: 'ok', foot: plaidFoot(`Read-only via Plaid, synced ${SYNC}.`) });
    const k = h.panel('401(k)', 'Calder Analytics',
      `<div class="wm-hero sm" tabindex="0"${ai('401(k) $600.00\nFrom the summer 2026 internship at Calder Analytics. Held at Empower in a target-date fund. No new contributions since August.', 'account', 'Explain my rollover options')}><span class="wm-hero-v num">${money(600)}</span></div>` +
      `<p class="t-body muted wm-p">From your summer internship. No new money since August. You can leave it, or roll it into an IRA at Fidelity.</p>` +
      `<div class="wm-acts">${ask('Explain my options', 'Explain my options for the $600 401(k) from my Calder Analytics internship, including fees and taxes.')}</div>`,
      { status: 'off' });
    return h.pageHead('Retirement', '$10,470.33 across the Roth IRA and the internship 401(k). You’ve put $4,200 of $7,000 into the Roth for 2026.') +
      `<div class="wm-ret">${roth}<div class="stack">${bal}${k}</div></div>`;
  }

  /* ---------- register ---------- */
  const navNew = (el) => {
    const b = el.querySelector('[data-new-project]');
    if (!b) return;
    const f = () => H.dialogs && H.dialogs.addProject && H.dialogs.addProject();
    b.addEventListener('click', f);
    return () => b.removeEventListener('click', f);
  };
  /* rows in the accounts table open their account page on click (links inside still work) */
  const rowLinks = (el) => {
    const f = (e) => {
      const tr = e.target.closest('tr[data-href]');
      if (!tr || e.target.closest('a,button') || e.button !== 0) return;
      location.hash = tr.dataset.href;
    };
    el.addEventListener('click', f);
    return () => el.removeEventListener('click', f);
  };

  /* =====================================================================
     PROFESSIONAL, live: /api/professional builds every page from Daniel's notes under Pillars/Professional
     (Career/Roles, Academic/Classes, Clubs, Research) and the GitHub connector's Projects notes.
     ===================================================================== */
  /* at: the gen that v was read for; an older v stays on screen while a newer one loads */
  const PRO = { v: null, at: -1, err: '', loading: false, gen: 0 };
  H.on('source', ({ type }) => { if (['notes', 'people', 'connectors', 'reconnect'].includes(type)) { PRO.gen++; PRO.err = ''; PRO.loading = false; /* a newer request replaces one in flight */ if (/^professional/.test(H.current.page || '')) H.rerender(); } });
  function pro() {
    if (PRO.at !== PRO.gen && !PRO.loading && !PRO.err) {
      const gen = PRO.gen; PRO.loading = true;
      H.call('GET', '/api/professional').then(v => { if (gen === PRO.gen) { PRO.v = v; PRO.at = gen; } }, e => { if (gen === PRO.gen) PRO.err = e.message; })
        .finally(() => { if (gen !== PRO.gen) return; PRO.loading = false; if (/^professional/.test(H.current.page || '')) H.rerender(); });
    }
    return PRO.v;
  }
  const TPL = 'Copy a template from Pillars/Professional/Templates into';
  const inDays = (n) => n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
  const dmd = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${MON[m - 1]} ${dd}`; };
  function proPage(title, body) {
    const v = pro();
    if (PRO.err) return h.pageHead(title, `Couldn’t load this page: ${esc(PRO.err)}`);
    if (!v) return h.skeleton(title);
    return H.pillarPlot.afterHeading(body(v), professionalPlot(title, v));
  }
  const rowsOf = (items, row) => `<div class="rows">${items.map(row).join('')}</div>`;
  const row = (title, meta, trail, desc) => `<div class="row" tabindex="0"${ai(desc || title, 'note')}><span class="row-main"><span class="row-title">${esc(title)}</span>${meta ? `<span class="row-meta">${esc(meta)}</span>` : ''}</span>${trail ? `<span class="row-trail">${trail}</span>` : ''}</div>`;
  const answerPanel = (v) => h.panel('Answer by', v.answerBy.length ? `${v.answerBy.length} due in two weeks` : 'Nothing due',
    v.answerBy.length ? rowsOf(v.answerBy, r => row(r.name, `${r.stage[0].toUpperCase()}${r.stage.slice(1)}${r.contact ? ', ' + r.contact : ''}`, h.pill(`${dmd(r.deadline)}, ${inDays(r.days)}`, r.days <= 3 ? 'need' : ''), `${r.name}\nAnswer by ${dmd(r.deadline)}.`))
      : h.empty('No role needs an answer in the next two weeks.'), { status: v.answerBy.length ? 'you' : 'ok' });
  const STAGES = [['applied', 'Applied'], ['interview', 'Interviewing'], ['offer', 'Offer'], ['accepted', 'Accepted'], ['rejected', 'Rejected']];
  const countOf = (n, item) => `${n} ${item}${n === 1 ? '' : 's'}`;
  function professionalPlot(title, data) {
    const { plot } = H.pillarPlot;
    const v = data || {
      roles: STAGES.flatMap(([stage, label]) => (APPS[label] || []).map(r => ({ stage, name: r.firm }))),
      classes: COURSES.map(c => ({ name: c.name, pct: c.g, letter: c.L })),
      clubs: [{ name: 'Triathlon club', hoursPerWeek: 2 }, { name: 'Quant finance society', hoursPerWeek: 3 }, { name: 'Running club', hoursPerWeek: 2 }],
      papers: SECTIONS.filter(s => s.of).map(s => ({ name: s.n, words: s.w, targetWords: s.of })),
      repos: PROJ.map(p => ({ name: p.name, description: p.kl }))
    };
    const stages = title === 'Career';
    if (title === 'Professional' || stages) {
      const points = STAGES.map(([id, label]) => {
        const roles = v.roles.filter(role => role.stage === id);
        return { id, label, value: roles.length, compact: String(roles.length), reading: countOf(roles.length, 'role'),
          action: stages ? 'work-stage' : '', target: stages && (data || APPS[label]) ? 'work-lane-' + id : '',
          detail: roles.slice(0, 5).map(role => role.name).join(' · '),
          body: stages ? '' : `<a href="${pg('professional:Career')}">Open Career</a>` };
      });
      if (!data && stages && APPS.Saved.length) points.unshift({ id: 'saved', label: 'Saved', value: APPS.Saved.length, reading: countOf(APPS.Saved.length, 'role'), action: 'work-stage' });
      return plot({ id: stages ? 'career-stages' : 'professional-stages', title: 'Work by stage', points: v.roles.length ? points : [],
        initial: 'applied', note: stages ? 'Select a stage to highlight its lane.' : 'Applications and decisions across Career.',
        empty: 'Career roles appear here once you add them.' });
    }
    const horizontal = (id, heading, rows, point, extra = {}) => plot({
      id, title: heading, kind: 'horizontal', points: rows.slice(0, 10).map((row, i) => ({ id: String(i), label: row.name, ...point(row) })), ...extra
    });
    if (title === 'Academic') return horizontal('academic-grades', 'Grades by class', v.classes, c => ({
      value: c.pct, reading: c.pct == null ? 'Ungraded' : `${c.pct}%`, detail: c.letter ? `Grade ${c.letter}` : ''
    }), { max: 100, empty: 'Add classes to compare their grades.' });
    if (title === 'Clubs') return horizontal('club-hours', 'Weekly commitments', v.clubs, c => ({
      value: c.hoursPerWeek, reading: `${c.hoursPerWeek} h/wk`, detail: c.role
    }), { empty: 'Add a club role to see its weekly hours.' });
    if (title === 'Research') return horizontal('research-drafts', 'Draft progress', v.papers, p => ({
      value: p.targetWords ? Math.round(p.words / p.targetWords * 100) : null, reading: p.targetWords ? `${Math.round(p.words / p.targetWords * 100)}%` : 'No target',
      detail: `${p.words.toLocaleString()} words${p.targetWords ? ` of ${p.targetWords.toLocaleString()}` : ''}${p.due ? ` · Due ${dmd(p.due)}` : ''}`
    }), { max: 100, empty: 'Add a paper and its word target to track your draft.' });
    return horizontal('projects', 'Repository activity', v.repos, r => ({
      value: r.openPRs, reading: r.openPRs == null ? 'Project' : countOf(r.openPRs, 'open pull request'),
      compact: r.openPRs == null ? '—' : String(r.openPRs), detail: r.description,
      body: /^https:\/\/github\.com\//.test(r.url || '') ? `<a rel="noopener noreferrer" target="_blank" href="${esc(r.url)}">View on GitHub</a>` : ''
    }), { empty: 'Connect GitHub to see repository activity.' });
  }

  document.addEventListener('pillar:select', event => {
    const { id, action } = event.detail;
    if (action !== 'work-stage') return;
    highlightStage(event.target.closest?.('.sec-pillars'), id);
  });
  function highlightStage(page, id) {
    page.querySelectorAll('[data-work-stage]').forEach(lane => { lane.dataset.highlight = String(lane.dataset.workStage === id); });
  }
  function mountCareer(page) {
    const mark = page.querySelector('[data-pillar-plot="career-stages"] [aria-pressed="true"]');
    if (mark) highlightStage(page, mark.dataset.pillarPoint);
  }
  document.addEventListener('click', event => {
    const trigger = event.target.closest?.('[data-work-move]');
    const role = trigger && PRO.v?.roles.find(r => r.id === trigger.dataset.workMove);
    if (!role) return;
    H.openDialog({
      title: 'Move stage', text: role.name, submit: 'Move role',
      fields: `<ui-select name="stage" default-value="${esc(role.stage)}"><ui-select-label>Stage</ui-select-label>
        <ui-select-trigger><button type="button" class="input"><ui-select-value></ui-select-value></button></ui-select-trigger>
        <ui-select-content>${STAGES.map(([id, label]) => `<ui-select-item value="${id}">${label}</ui-select-item>`).join('')}</ui-select-content></ui-select>`,
      async onSubmit(form) {
        const stage = new FormData(form).get('stage');
        if (!STAGES.some(([id]) => id === stage)) return 'Choose a stage.';
        await H.call('POST', '/api/professional/stage', { id: role.id, stage, from: role.stage });
        PRO.gen++; PRO.err = ''; PRO.loading = false;
        if (H.current.page === 'professional:Career') H.rerender();
        H.toast('Role moved');
        return true;
      }
    });
  });
  function proCareer() {
    return proPage('Career', v => {
      const open = v.roles.filter(r => ['applied', 'interview', 'offer'].includes(r.stage));
      const lanes = STAGES.map(([k, l]) => { const list = v.roles.filter(r => r.stage === k);
        return `<div class="wm-lane" id="work-lane-${k}" tabindex="-1" data-work-stage="${k}" role="group" aria-label="${l}, ${list.length}"><div class="wm-lane-h"><span>${l}</span><b class="num">${list.length}</b></div>` +
          list.map(r => `<div class="wm-app" tabindex="0"${ai(`${r.name}\nStage: ${l}.${r.deadline ? ' Deadline ' + dmd(r.deadline) + '.' : ''}`, null)}><div class="t">${esc(r.name)}</div>${r.deadline ? `<div class="wm-app-m">Deadline ${dmd(r.deadline)}</div>` : ''}${r.id ? `<ui-button>${h.button('Move stage', { variant: 'ghost', size: 'sm', attrs: `data-work-move="${esc(r.id)}" aria-label="Move stage for ${esc(r.name)}"` })}</ui-button>` : ''}</div>`).join('') + `</div>`; }).join('');
      const board = h.panel('Applications', `${open.length} roles in play`, v.roles.length ? `<div class="wm-board pillar-live-board">${lanes}</div>` : h.empty(`${TPL} Career/Roles, one note per role.`), { status: 'ok', cls: 'wm-boardd' });
      const linkedin = h.panel('Network', 'LinkedIn', `<p class="faint">Upload your LinkedIn data export (the zip). New connections join People in Professional network; people you already have keep their circle.</p>` +
        `<label class="btn sm ghost">Import LinkedIn export<input type="file" accept=".zip,application/zip" data-linkedin hidden></label>`, { status: 'none' });
      return h.pageHead('Career', `${word(open.length)} ${open.length === 1 ? 'role' : 'roles'} in play${v.answerBy.length ? `, ${v.answerBy.length} to answer within two weeks` : ''}.`) +
        `<div class="stack">${board}<div class="wm-trio"><div class="stack">${answerPanel(v)}</div><div class="stack">${linkedin}</div></div></div>`;
    });
  }
  const word = (n) => n === 0 ? 'No' : String(n);
  function proAcademic() {
    return proPage('Academic', v => {
      const g = v.gpa, tbl = v.classes.length ? `<div class="ac-tablewrap"><table class="table"><thead><tr><th>Class</th><th class="r">Credits</th><th class="r">So far</th><th class="r">Grade</th></tr></thead><tbody>` +
        v.classes.map(c => `<tr tabindex="0"${ai(`${c.name}\n${c.credits} credits${c.pct === null ? ', nothing graded yet' : `, ${c.pct}% so far (${c.letter})`}.`, 'note')}><td>${esc(c.name)}</td><td class="r num">${c.credits}</td><td class="r num">${c.pct === null ? '—' : c.pct + '%'}</td><td class="r">${esc(c.letter || '—')}</td></tr>`).join('') + `</tbody></table></div>`
        : h.empty(`${TPL} Academic/Classes, one note per course with its credits and grades.`);
      return h.pageHead('Academic', g.projected ? `Projected term GPA is ${g.projected.toFixed(2)}.${g.lowest ? ` ${esc(g.lowest)} is your lowest class.` : ''}` : 'No grades yet this term.') +
        `<div class="stack">${h.panel('This term', '', `<div class="wm-kpis two">${aiStat(`Projected term GPA ${g.projected.toFixed(2)}`, g.projected.toFixed(2), 'Projected GPA')}${aiStat(`${v.classes.length} classes`, String(v.classes.length), 'Classes')}</div>`, { status: 'none' })}${h.panel('Classes', `${v.classes.length}`, tbl, { status: 'none' })}</div>`;
    });
  }
  function proClubs() {
    return proPage('Clubs', v => {
      const hrs = v.clubs.reduce((n, c) => n + c.hoursPerWeek, 0);
      return h.pageHead('Clubs', v.clubs.length ? `${v.clubs.length} ${v.clubs.length === 1 ? 'role' : 'roles'}, about ${hrs} hours a week.` : 'No clubs yet.') +
        h.panel('Roles', `${hrs} h a week`, v.clubs.length ? rowsOf(v.clubs, c => row(c.name, c.role, `<span class="num">${c.hoursPerWeek} h/wk</span>`)) : h.empty(`${TPL} Clubs, one note per club.`), { status: 'none' });
    });
  }
  function proResearch() {
    return proPage('Research', v => h.pageHead('Research', v.papers.length ? v.papers.map(p => `${esc(p.name)}: ${p.targetWords ? Math.round(p.words / p.targetWords * 100) + '% written' : p.words + ' words'}${p.due ? `, due ${dmd(p.due)}` : ''}.`).join(' ') : 'No papers yet.') +
      h.panel('Papers', `${v.papers.length}`, v.papers.length ? v.papers.map(p => `<div class="item" tabindex="0"${ai(`${p.name}\n${p.words} of ${p.targetWords} words.${p.due ? ' Due ' + dmd(p.due) + '.' : ''}`, 'note')}><div class="t">${esc(p.name)}</div>` +
        `<div class="s">${p.due ? `Due ${dmd(p.due)}, ${p.days < 0 ? 'past due' : inDays(p.days)}` : 'No due date'}</div>${p.targetWords ? h.progress(Math.min(100, Math.round(p.words / p.targetWords * 100)), { label: `${p.name} progress`, meta: `${p.words.toLocaleString()} of ${p.targetWords.toLocaleString()} words` }) : ''}</div>`).join('')
        : h.empty(`${TPL} Research, with draftPath pointing at the draft note.`), { status: 'none' }));
  }
  function proProjects() {
    return proPage('Personal projects', v => h.pageHead('Personal projects', v.repos.length ? `${v.repos.length} repositories on GitHub. Side projects live in Projects.` : 'Connect GitHub in Connectors to list your repositories.') +
      h.panel('Repositories', 'From GitHub', v.repos.length ? rowsOf(v.repos, r => row(r.name, r.description || (r.lastPush ? 'Pushed ' + new Date(r.lastPush).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''), r.openPRs ? h.pill(`${r.openPRs} open PR${r.openPRs === 1 ? '' : 's'}`, '') : ''))
        : h.empty('No repositories yet.', '<a class="btn sm" href="#/connectors/overview">Open Connectors</a>'), { status: 'none', foot: '<a href="#/projects/p-overview">Open Projects</a>' }));
  }
  function proOverview() {
    return proPage('Professional', v => {
      const open = v.roles.filter(r => ['applied', 'interview', 'offer'].includes(r.stage)).length, hrs = v.clubs.reduce((n, c) => n + c.hoursPerWeek, 0);
      return h.pageHead('Professional', `${word(open)} ${open === 1 ? 'role' : 'roles'} in play${v.gpa.projected ? `, projected GPA ${v.gpa.projected.toFixed(2)}` : ''}.`) +
        `<div class="stack">${h.panel('At a glance', '', `<div class="wm-kpis">${aiStat(`${open} roles in play`, String(open), 'Roles in play')}${aiStat(`Projected GPA ${v.gpa.projected.toFixed(2)}`, v.gpa.projected ? v.gpa.projected.toFixed(2) : '—', 'Projected GPA')}${aiStat(`${hrs} hours a week on clubs`, String(hrs), 'Club hours a week')}</div>`, { status: 'none' })}${answerPanel(v)}</div>`;
    });
  }
  /* =====================================================================
     FINANCIAL, live: the Plaid collections (accounts, cards, holdings, transactions) plus /api/finance (flags, cushion,
     interest, the S&P 500 comparison, yearly limits from System/Goals.md). Read-only: nothing here pays or moves money.
     ===================================================================== */
  /* at: the gen that v was read for; an older v stays on screen while a newer one loads */
  const FIN = { v: null, at: -1, err: '', loading: false, gen: 0 };
  H.on('source', ({ type }) => { if (['accounts', 'cards', 'holdings', 'transactions', 'notes', 'reconnect'].includes(type)) { FIN.gen++; FIN.err = ''; FIN.loading = false; /* a newer request replaces one in flight */ if (/^financial/.test(H.current.page || '')) H.rerender(); } });
  function fin() {
    if (FIN.at !== FIN.gen && !FIN.loading && !FIN.err) {
      const gen = FIN.gen; FIN.loading = true;
      H.call('GET', '/api/finance').then(v => { if (gen === FIN.gen) { FIN.v = v; FIN.at = gen; } }, e => { if (gen === FIN.gen) FIN.err = e.message; })
        .finally(() => { if (gen !== FIN.gen) return; FIN.loading = false; if (/^financial/.test(H.current.page || '')) H.rerender(); });
    }
    return FIN.v;
  }
  /* the read-only promise on every Financial page; its context also keeps assist on these pages local */
  const liveAccess = (what) => `<span class="wm-quiet" tabindex="0"${ai(`Read-only via Plaid\n${what}. Helios can see balances, transactions, holdings and bills. It can't pay, transfer, trade or change anything at your bank.`, null, 'What can Helios see?|What can’t it do?')}>` +
    `Read-only via Plaid, ${what}</span>`;
  const PLAID_WHAT = { Financial: 'Balance, Transactions, Investments and Liabilities', 'Credit cards': 'Liabilities', HYSA: 'Balance and Transactions', Checking: 'Balance and Transactions', Brokerage: 'Investments', Retirement: 'Investments' };
  function finPage(title, body) {
    const v = fin(), what = PLAID_WHAT[title];
    if (FIN.err) return h.pageHead(title, `Couldn’t load this page: ${esc(FIN.err)}`) + (what ? `<div class="u-col">${liveAccess(what)}</div>` : '');
    if (!v) return h.skeleton(title);
    return H.pillarPlot.afterHeading(body(v, liveAccess(what)), financialPlot(title, v));
  }
  const noPlaid = () => h.empty('Connect your bank through Plaid (read-only) in Connectors.', '<a class="btn sm" href="#/connectors/overview">Open Connectors</a>');
  const roOnly = 'Read-only: Helios can’t pay, transfer or trade.';
  const roPlaid = plaidFoot('Read-only via Plaid. Helios can’t pay, transfer or trade.');
  const isRet = (a) => /ira|401|403|retirement|pension/i.test(a.sub + ' ' + a.name);
  const pctTxt = (p) => p == null ? '—' : `${p > 0 ? '+' : ''}${p.toFixed(1)}%`;
  function financialPlot(title, data) {
    const { plot, dateText } = H.pillarPlot;
    const accounts = data ? ACCOUNTS : ACCTS.map((a, i) => ({
      id: String(i), name: a.name, mask: a.mask, current: a.bal, kind: a.page === 'Credit cards' ? 'credit' : '',
      sub: a.page === 'HYSA' ? 'savings' : a.type, detail: a.note
    }));
    const amount = value => usd(value);
    const accountPoints = (rows) => rows.filter(a => Number.isFinite(a.current)).slice(0, 12).map(a => ({
      id: a.id, label: [a.name, a.mask].filter(Boolean).join(' '),
      value: Math.abs(a.current), reading: a.kind === 'credit' ? `${amount(Math.abs(a.current))} owed` : amount(a.current),
      compact: amount(a.current), detail: a.detail || a.sub || a.kind
    }));
    const horizontal = (id, heading, points, note, empty) => plot({ id, title: heading, points, kind: 'horizontal', note, empty, format: amount });
    if (title === 'Financial') return horizontal('account-balances', 'Account balances', accountPoints(accounts),
      'Latest balances from connected accounts.', 'Connect an account in Connectors to see its balance.');
    if (title === 'Credit cards') return horizontal('card-statements', 'Statement balances', CARDS.map(c => ({
      id: c.id, label: [c.name, c.mask].filter(Boolean).join(' '), value: c.bal,
      detail: `Minimum ${amount(c.min)} · Due ${c.due}${c.auto ? ' · Autopay on' : ''}`
    })), 'Select a card to see its due date and minimum.', 'Connect a credit card to see its statement.');
    if (title === 'HYSA') return horizontal('savings-balances', 'Savings by account', accountPoints(accounts.filter(a => a.sub === 'savings')),
      data?.cushion != null ? `Current cushion covers about ${data.cushion} months.` : '', 'Connect a savings account to see its balance.');
    if (title === 'Retirement') return horizontal('retirement-balances', 'Retirement balances', accountPoints(accounts.filter(isRet)),
      'Latest reported balances by account.', 'Connect a retirement account to see its balance.');
    if (title === 'Brokerage') {
      const holdings = HOLD.filter(x => x.sh * x.px > 0).sort((a, b) => b.sh * b.px - a.sh * a.px);
      const total = sum(holdings.map(x => x.sh * x.px));
      const points = holdings.slice(0, 5).map(x => ({
        id: x.id, label: x.t, value: x.sh * x.px, detail: `${x.n} · ${+x.sh.toFixed(4)} shares`
      }));
      if (holdings.length > 5) points.push({ id: 'other-holdings', label: 'Other holdings',
        value: sum(holdings.slice(5).map(x => x.sh * x.px)), detail: countOf(holdings.length - 5, 'holding') });
      for (const p of points) {
        p.compact = `${(p.value / total * 100).toFixed(1)}%`;
        p.reading = `${amount(p.value)} · ${p.compact} of holdings`;
      }
      return plot({ id: 'holdings-allocation', title: 'Holdings by market value', points, kind: 'allocation', format: n => usd(n, false),
        initial: points[0]?.id, empty: 'Connect an investment account to see your holdings.' });
    }

    const now = data ? new Date() : new Date(DAY0);
    const { daysEnding, localDay } = H.pillarPlot;
    const months = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 11 + i, 1)).toISOString().slice(0, 7);
      return d;
    });
    const recentDays = daysEnding(data ? localDay(now) : '2026-10-20', 30);
    const reportedMonths = new Set(TX.map(t => t.date.slice(0, 7)).filter(m => months.includes(m)));
    const daily = reportedMonths.size < 2 && TX.some(t => t.date >= recentDays[0] && t.date <= recentDays.at(-1));
    const dates = daily ? recentDays : months;
    const bins = new Map(dates.map(date => [date, []]));
    const covered = new Set();
    for (const t of TX) {
      const key = daily ? t.date : t.date.slice(0, 7);
      if (!bins.has(key)) continue;
      covered.add(key);
      if (t.amount < 0 && !/^(INCOME|TRANSFER_IN|TRANSFER_OUT|LOAN_PAYMENTS)$/.test(t.category)) bins.get(key).push(t);
    }
    const points = Array.from(bins, ([date, charges]) => ({
      id: date, label: daily ? dateText(date) : dateText(date + '-01', { month: 'long', year: 'numeric' }),
      short: daily ? dateText(date, { day: 'numeric' }) : dateText(date + '-01', { month: 'short' }),
      value: covered.has(date) ? -sum(charges.map(t => Math.round(t.amount * 100))) / 100 : null, compact: '',
      detail: covered.has(date) ? countOf(charges.length, 'charge') : 'No transactions reported for this period.',
      body: charges.length ? `<ul>${charges.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4).map(t => `<li>${esc(t.merchant)} · ${esc(amount(-t.amount))}</li>`).join('')}</ul>` : ''
    }));
    const initial = points.findLast(point => Number.isFinite(point.value))?.id;
    return plot({ id: 'monthly-spending', title: daily ? 'Recent spending' : 'Monthly spending', kind: daily ? 'columns' : 'line',
      points: covered.size ? points : [], initial, ranges: daily ? [7, 30] : [6, 12], format: amount,
      note: 'Charges across connected accounts, excluding transfers and loan payments.',
      empty: TX.length ? 'No transactions reported in the last 12 months.' : 'Spending appears when transactions are available.' });
  }
  function finOverview() {
    return finPage('Financial', (v, acc) => {
      const dep = ACCOUNTS.filter(a => a.kind === 'depository'), cash = sum(dep.map(a => a.current)), inv = sum(HOLD.map(x => x.sh * x.px)), owed = sum(CARDS.map(c => c.bal));
      const flagged = v.flags.dup.length + v.flags.up.length;
      const bills = CARDS.slice().sort((a, b) => a.days - b.days);
      return h.pageHead('Financial', ACCOUNTS.length ? `${usd(cash, false)} in cash, ${usd(inv, false)} invested${owed ? `, ${usd(owed, false)} owed on cards` : ''}. ${roOnly}` : `Nothing connected yet. ${roOnly}`) +
        `<div class="stack">${h.panel('At a glance', '', `<div class="wm-kpis four">${aiStat(`Cash ${usd(cash)}`, money(cash, { cents: false }), 'Cash')}${aiStat(`Invested ${usd(inv)}`, money(inv, { cents: false }), 'Invested')}${aiStat(`Owed on cards ${usd(owed)}`, money(owed, { cents: false }), 'Owed on cards')}${aiStat(`Emergency cushion ${v.cushion ?? '—'} months`, v.cushion == null ? '—' : String(v.cushion), 'Months of cushion')}</div>`, { status: 'none' })}` +
        h.panel('Bills', bills.length ? `${bills.length} cards` : '', bills.length ? rowsOf(bills, c => row(`${c.name} ${c.mask}`, `Minimum ${usd(c.min)}${c.auto ? ', autopay on' : ''}`, h.pill(`Due ${c.due}, in ${c.days} days`, !c.auto && c.days <= 5 ? 'need' : ''))) : noPlaid(), { status: 'none', foot: 'Pay in your bank’s own app.' }) +
        h.panel('Flagged charges', flagged ? `${flagged} to look at` : 'Nothing flagged', flagged ? `<a href="${pg('financial:Checking')}">Open Checking</a>` : h.empty('No duplicate charges or price rises.'), { status: flagged ? 'you' : 'ok' }) +
        h.panel('Accounts', `${ACCOUNTS.length}`, ACCOUNTS.length ? rowsOf(ACCOUNTS, a => row(`${a.name}${a.mask ? ' ' + a.mask : ''}`, a.sub || a.kind, `<span class="num">${usd(a.current)}</span>`)) : noPlaid(), { status: 'none', foot: roPlaid }) + `</div>`;
    });
  }
  function finCards() {
    return finPage('Credit cards', (v, acc) => h.pageHead('Credit cards', CARDS.length ? `${CARDS.length} ${CARDS.length === 1 ? 'card' : 'cards'}, ${usd(sum(CARDS.map(c => c.bal)))} on statements. ${roOnly}` : `No cards yet. ${roOnly}`) +
      (CARDS.length ? `<div class="stack">${CARDS.map(c => h.panel(`${esc(c.name)}<span class="wm-mask">${esc(c.mask)}</span>`, c.auto ? 'Autopay on' : 'Autopay off',
        `<div class="wm-card" tabindex="0"${ai(`${c.name} ${c.mask}\nStatement ${usd(c.bal)}, minimum ${usd(c.min)}, due ${c.due}. APR ${c.apr}.`, 'account')}><div class="wm-bal num">${money(c.bal)}</div>` +
        `<dl class="wm-dl2"><div><dt>Due</dt><dd><b class="num">${esc(c.due)}</b><span>In ${esc(c.days)} days</span></dd></div><div><dt>Minimum</dt><dd><b class="num">${usd(c.min)}</b></dd></div><div><dt>APR</dt><dd><b class="num">${esc(c.apr)}</b></dd></div></dl></div>`, { status: 'none' })).join('')}</div>` : h.panel('', '', noPlaid(), { status: 'none' })));
  }
  function finHysa() {
    return finPage('HYSA', (v, acc) => {
      const sav = ACCOUNTS.filter(a => a.sub === 'savings'), goal = v.monthlySpend * v.goals.emergencyMonths;
      const earned = sum(Object.values(v.interestYTD));
      return h.pageHead('HYSA', sav.length ? `${usd(v.hysa)} in savings${v.cushion != null ? `, about ${v.cushion} months of spending` : ''}. It has earned ${usd(earned)} in interest this year.` : 'No savings account connected.') +
        h.panel('Savings', sav.length ? `${sav.length}` : '', sav.length ? `<div class="wm-kpis two">${aiStat(`Interest this year ${usd(earned)}`, usd(earned), 'Interest this year')}${aiStat(`Monthly spending ${usd(v.monthlySpend)}`, usd(v.monthlySpend, false), 'Spent a month')}</div>` +
          (goal ? h.progress(Math.min(100, Math.round(v.hysa / goal * 100)), { label: 'Emergency cushion', meta: `${usd(v.hysa, false)} of ${usd(goal, false)}, ${v.goals.emergencyMonths} months of spending` }) : '') +
          rowsOf(sav, a => row(a.name, a.mask, `<span class="num">${usd(a.current)}</span>`)) : noPlaid(), { status: 'none' });
    });
  }
  function finChecking() {
    return finPage('Checking', (v, acc) => {
      const dup = new Set(v.flags.dup), up = new Map(v.flags.up.map(u => [u.merchant, u]));
      const recent = TX.slice().sort((a, b) => b.date.localeCompare(a.date));
      const state = (S().checking ||= { reviewOnly: false, reviewed: new Set() });
      const flag = t => dup.has(t.id) ? 'Possible duplicate' : up.has(t.merchant) && t.amount === -up.get(t.merchant).to ? `Up from ${usd(up.get(t.merchant).from)}` : '';
      const forReview = recent.filter(t => flag(t) && !state.reviewed.has(t.id));
      const shown = (state.reviewOnly ? forReview : recent).slice(0, 60);
      const selected = shown.find(t => t.id === state.selected) || shown[0];
      const filters = TX.length ? `<div class="pillar-ledger-filter" role="group" aria-label="Transactions to show">${[['all', 'Recent'], ['review', `Needs review (${forReview.length})`]].map(([key, label]) =>
        `<ui-button>${h.button(label, { size: 'sm', variant: 'ghost', attrs: `data-ledger-filter="${key}" aria-pressed="${state.reviewOnly === (key === 'review')}"` })}</ui-button>`).join('')}</div>` : '';
      const table = shown.length ? `<div class="ac-tablewrap"><table class="table"><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th class="r">Amount</th></tr></thead><tbody>` +
        shown.map(t => `<tr${ai(`${t.merchant} ${usd(t.amount)}\n${t.displayDate || t.date}, ${t.category}.${dup.has(t.id) ? ' Possible duplicate charge.' : ''}`, null)}><td class="muted wm-date">${esc(t.displayDate || t.date)}</td>
          <td><ui-button><button class="pillar-ledger-row" type="button" data-ledger-row="${esc(t.id)}" aria-label="${esc(`${t.merchant}, ${usd(t.amount)}, ${t.displayDate || t.date}`)}" aria-pressed="${selected?.id === t.id}">${esc(t.merchant)}</button></ui-button></td>` +
          `<td class="muted">${flag(t) ? `<span class="ember">${esc(flag(t))}</span>` : esc(t.category)}</td><td class="r num">${usd(t.amount)}</td></tr>`).join('') + `</tbody></table></div>` :
        state.reviewOnly ? h.empty('No flagged entries left to review.') : noPlaid();
      const detail = selected ? h.panel('Selected transaction', '', `<div class="pillar-ledger-detail"><strong>${esc(selected.merchant)}</strong>
        <b class="num">${usd(selected.amount)}</b><span>${esc(selected.displayDate || selected.date)} · ${esc(selected.category)}</span>
        ${flag(selected) ? `<p>${esc(flag(selected))}</p><ui-button>${h.button(state.reviewed.has(selected.id) ? 'Undo review' : 'Mark reviewed', { size: 'sm', variant: 'ghost',
          attrs: `data-ledger-review="${esc(selected.id)}"` })}</ui-button><small>Review status is saved for this session.</small>` : ''}</div>`, { status: 'none' }) : '';
      const flagged = h.panel('Flagged', `${dup.size + up.size}`, dup.size || up.size ? rowsOf([...TX.filter(t => dup.has(t.id)).map(t => [`${t.merchant} ${usd(t.amount)}`, `Possible duplicate, ${t.displayDate || t.date}`]), ...[...up.values()].map(u => [u.merchant, `Price went from ${usd(u.from)} to ${usd(u.to)}`])], ([a, b]) => row(a, b))
        : h.empty('No duplicate charges or price rises.'), { status: dup.size || up.size ? 'you' : 'ok', foot: 'Dispute a charge in your bank’s app.' });
      return h.pageHead('Checking', `${TX.length} transactions in the last two years. ${roOnly}`) +
        `<div class="stack">${flagged}<div class="pillar-ledger">${h.panel('Transactions', '', filters + table, { status: 'none', foot: acc })}${detail}</div></div>`;
    });
  }
  function finBrokerage() {
    return finPage('Brokerage', (v, acc) => {
      const total = sum(HOLD.map(x => x.sh * x.px)), b = v.benchmark;
      const table = HOLD.length ? `<div class="ac-tablewrap"><table class="table"><thead><tr><th>Holding</th><th class="r">Shares</th><th class="r">Value</th><th class="r">Cost basis</th><th>Source</th></tr></thead><tbody>` +
        HOLD.map(x => { const bs = basisOf(x); return `<tr tabindex="0"${ai(`${x.t} ${x.n}\n${x.sh} shares, ${usd(x.sh * x.px)}.`, 'metric')}><td><b>${esc(x.t)}</b> <span class="muted">${esc(x.n)}</span></td><td class="r num">${+x.sh.toFixed(4)}</td><td class="r num">${usd(x.sh * x.px)}</td>` +
          `<td class="r num">${bs.cost == null ? '—' : usd(bs.cost)}</td><td class="wm-srccell">${bs.cost == null ? '<span class="muted">Missing</span>' : srcTag(bs.you)}${h.button('', { variant: 'icon', size: 'sm', icon: 'pen', attrs: `data-basis="${esc(x.t)}" aria-label="Edit cost basis for ${esc(x.t)}" data-tip="Edit cost basis"` })}</td></tr>`; }).join('') + `</tbody></table></div>` : noPlaid();
      return h.pageHead('Brokerage', HOLD.length ? `${usd(total)} across ${HOLD.length} holdings. Over 12 months ${pctTxt(b.portfolioPct)} against the S&P 500’s ${pctTxt(b.spxPct)}. ${roOnly}` : `No holdings yet. ${roOnly}`) +
        `<div class="stack">${h.panel('Against the S&P 500', '12 months, at today’s shares', `<div class="wm-kpis two">${aiStat(`Your holdings ${pctTxt(b.portfolioPct)}`, pctTxt(b.portfolioPct), 'Your holdings')}${aiStat(`S&P 500 ${pctTxt(b.spxPct)}`, pctTxt(b.spxPct), 'S&P 500')}</div>`, { status: 'none' })}${h.panel('Holdings', `${HOLD.length}`, table, { status: 'none', foot: 'Your cost basis wins over Plaid’s and is labeled “entered by you”.' })}</div>`;
    });
  }
  function finRetirement() {
    return finPage('Retirement', (v, acc) => {
      const ret = ACCOUNTS.filter(isRet), limit = v.goals.limits.iraContribution;
      return h.pageHead('Retirement', ret.length ? `${usd(sum(ret.map(a => a.current)))} across ${ret.length} retirement ${ret.length === 1 ? 'account' : 'accounts'}.${limit ? ` The IRA limit this year is ${usd(limit, false)}.` : ''}` : 'No retirement account connected.') +
        h.panel('Accounts', `${ret.length}`, ret.length ? rowsOf(ret, a => row(a.name, a.sub, `<span class="num">${usd(a.current)}</span>`)) : noPlaid(), { status: 'none', foot: limit ? `Limits come from System/Goals.md; update them each January.` : 'Add limits to System/Goals.md.' });
    });
  }
  /* LinkedIn export upload: the zip goes to the brain as is */
  document.addEventListener('change', async (e) => {
    const input = e.target.closest && e.target.closest('[data-linkedin]'); if (!input || !input.files[0]) return;
    try {
      const r = await fetch('/api/import/linkedin', { method: 'POST', credentials: 'same-origin', headers: Object.assign({ 'content-type': 'application/zip' }, H.auth.headers()), body: input.files[0] });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Helios answered ' + r.status);
      H.toast(`Imported LinkedIn: ${j.created} new in Professional network, ${j.matched} already in People`);
    } catch (err) { H.toast(err.message); } finally { input.value = ''; }
  });
  document.addEventListener('click', event => {
    const control = event.target.closest?.('[data-ledger-filter], [data-ledger-row], [data-ledger-review]');
    if (!control) return;
    const state = S().checking;
    const { ledgerFilter, ledgerRow, ledgerReview } = control.dataset;
    if (ledgerFilter) state.reviewOnly = ledgerFilter === 'review';
    if (ledgerRow) state.selected = ledgerRow;
    if (ledgerReview) {
      if (state.reviewed.has(ledgerReview)) state.reviewed.delete(ledgerReview);
      else state.reviewed.add(ledgerReview);
    }
    H.rerender();
    if (ledgerReview && state.reviewOnly) document.querySelector('[data-ledger-filter="review"]')?.focus({ preventScroll: true });
  });
  const live = (mock, real, extra) => Object.assign(view(() => {
    if (H.live) return real();
    const [branch, sub] = H.current.page.split(':');
    const title = sub || (branch === 'professional' ? 'Professional' : 'Financial');
    const chart = branch === 'professional' ? professionalPlot(title) : financialPlot(title);
    return H.pillarPlot.afterHeading(mock(), chart);
  }, extra), { live: true });

  H.addViews('pillars', {
    'professional': live(professionalView, proOverview, mountRunway),
    'professional:Career': live(careerView, proCareer, mountCareer),
    'professional:Academic': live(academicView, proAcademic),
    'professional:Clubs': live(clubsView, proClubs),
    'professional:Research': live(researchView, proResearch),
    'professional:Personal projects': live(projectsView, proProjects, navNew),
    'financial': live(financialView, finOverview, rowLinks),
    'financial:Credit cards': live(cardsView, finCards),
    'financial:HYSA': live(hysaView, finHysa),
    'financial:Checking': live(checkingView, finChecking),
    /* QA flag: ?basis=NVDA opens the cost basis dialog for headless screenshots */
    'financial:Brokerage': live(brokerageView, finBrokerage, () => { const q = H.query && H.query.basis; if (q && !document.querySelector('.wm-dlg')) setTimeout(() => editBasis(String(q).toUpperCase()), 0); }),
    'financial:Retirement': live(retirementView, finRetirement)
  });
})();
