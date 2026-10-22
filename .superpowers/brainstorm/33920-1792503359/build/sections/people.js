/* Helios section unit "people": Social and Romantic pillars.
   Pages: social, social:Friendship, social:Family, social:Professional network, social:Mentorship, romantic, romantic:Alex.
   Sample clock: Tuesday, October 20, 2026, 9:52 AM. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;

  /* ---------- dates ---------- */
  const TODAY = Date.UTC(2026, 9, 20);
  const DAY = 864e5;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const since = (s) => Math.round((TODAY - parse(s)) / DAY);
  const md = (s) => { const t = new Date(parse(s)); return `${MON[t.getUTCMonth()]} ${t.getUTCDate()}`; };
  const wmd = (s) => { const t = new Date(parse(s)); return `${WD[t.getUTCDay()]}, ${md(s)}`; };
  const ago = (d) => d === 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`;
  const CAD = { 7: 'Every week', 14: 'Every 2 weeks', 21: 'Every 3 weeks', 30: 'Every month', 60: 'Every 2 months' };

  /* ---------- sample cast ---------- */
  const SEED = [
    { id: 'marcus', name: 'Marcus Lee', ini: 'ML', circle: 'Friendship', groups: ['College', 'Gym crew'], verb: 'saw',
      line: 'New fintech job in Austin. Training for his first half marathon.',
      last: '2026-09-15', lastWhat: 'Coffee at Blue Bottle', cadence: 21, bday: '2026-10-23', turns: 24,
      bring: [['Birthday Friday: dinner with the Gym crew, or just the two of you?', false], ['How the half training is going; offer your 10-week plan', false], ['Austin move in January. Does he want help packing?', false]],
      updates: [['2026-10-12', 'Signed up for his first half marathon, Austin, Feb 21'], ['2026-09-30', 'Accepted a fintech job in Austin. Starts remote Nov 2, moves in January'], ['2026-08-21', 'Finished his summer internship']],
      log: [['2026-09-15', 'Coffee at Blue Bottle', 'Downtown'], ['2026-08-29', 'Long run, 14 mi', 'River loop'], ['2026-08-08', 'Gym crew barbecue', 'Sam’s place'], ['2026-07-11', 'Climbing day', 'The Spot']] },
    { id: 'priya', name: 'Priya Shah', ini: 'PS', circle: 'Friendship', groups: ['College'], verb: 'saw',
      line: 'Applying to PhD programs. Pottery class on Thursdays.',
      last: '2026-10-09', lastWhat: 'Study session and tacos', cadence: 21, bday: '2027-03-14', turns: 23,
      bring: [['Which programs she’s most excited about', false], ['Offer to read her statement of purpose', true], ['Ask to see the mugs from pottery', false]],
      updates: [['2026-10-15', 'Submitted the first of six PhD applications'], ['2026-09-10', 'Started a wheel-throwing class on Thursdays']],
      log: [['2026-10-09', 'Study session and tacos', 'Library, then Taqueria Sol'], ['2026-09-19', 'Farmers market', 'Old town'], ['2026-08-30', 'Board game night', 'Her apartment']] },
    { id: 'jordan', name: 'Jordan Ellis', ini: 'JE', circle: 'Friendship', groups: ['Hometown'], verb: 'saw',
      line: 'Got engaged to Casey in August. You’ve only texted since.',
      last: '2026-07-18', lastWhat: 'Lake day back home', cadence: 60, bday: '2027-05-02', turns: 24,
      bring: [['Congratulate properly on the engagement; ask how Casey asked', false], ['Wedding date and where', false], ['Thanksgiving: you’re both home that week', false]],
      updates: [['2026-08-22', 'Got engaged to Casey'], ['2026-06-01', 'Started as a physical therapist at the clinic back home']],
      log: [['2026-07-18', 'Lake day', 'Hometown'], ['2025-12-26', 'Holiday bar night', 'Hometown']] },
    { id: 'sam', name: 'Sam Ortiz', ini: 'SO', circle: 'Friendship', groups: ['Gym crew'], verb: 'saw',
      line: 'Cutting for a powerlifting meet on Dec 12.',
      last: '2026-10-15', lastWhat: 'Thursday lift', cadence: 7, bday: '2027-07-09', turns: 25,
      bring: [['Weigh-in progress, and skip food-centric plans until the meet', false], ['Whether you can make the meet on Dec 12', false]],
      updates: [['2026-10-01', 'Registered for the Dec 12 meet, 83 kg class']],
      log: [['2026-10-15', 'Thursday lift', 'Iron Works gym'], ['2026-10-13', 'Tuesday lift', 'Iron Works gym'], ['2026-10-08', 'Thursday lift', 'Iron Works gym']] },
    { id: 'taylor', name: 'Taylor Kim', ini: 'TK', circle: 'Friendship', groups: ['Research lab'], verb: 'saw',
      line: 'Co-author on your poster. Bouldering most weekends.',
      last: '2026-10-17', lastWhat: 'Bouldering', cadence: 7, bday: '2027-04-27', turns: 24,
      bring: [['Figure 3 revisions before the Dec 4 symposium', false], ['Bouldering Saturday?', false]],
      updates: [['2026-10-09', 'Shared the news: your joint poster is in the Dec 4 symposium']],
      log: [['2026-10-17', 'Bouldering', 'Granite gym'], ['2026-10-02', 'Poster session dry run', 'Lab 214']] },
    { id: 'mom', name: 'Mom', ini: 'M', circle: 'Family', groups: ['Family'], verb: 'talked',
      line: 'Running the kitchen remodel. Planning Thanksgiving around it.',
      last: '2026-10-11', lastWhat: 'Sunday call', cadence: 7, bday: '2027-02-08',
      bring: [['Confirm Alex is coming for Thanksgiving', false], ['Ask whether the cabinets arrived', false], ['Your flight or drive home, Nov 25', false]],
      updates: [['2026-10-06', 'Ordered the cabinets; the kitchen should be done mid-November'], ['2026-09-20', 'Decided on Thanksgiving at home if the kitchen is done, Aunt Carol’s if not']],
      log: [['2026-10-11', 'Sunday call', 'Phone, 40 min'], ['2026-10-04', 'Sunday call', 'Phone, 25 min'], ['2026-08-15', 'Weekend visit', 'Home']] },
    { id: 'dad', name: 'Dad', ini: 'D', circle: 'Family', groups: ['Family'], verb: 'talked',
      line: 'Tiling the new kitchen himself. Wants to see your marathon.',
      last: '2026-10-11', lastWhat: 'Sunday call', cadence: 7, bday: '2027-06-19',
      bring: [['How the tiling is going', false], ['Dec 6 marathon: where to stand, mile 20', false]],
      updates: [['2026-10-11', 'Booked a hotel for your Dec 6 marathon']],
      log: [['2026-10-11', 'Sunday call', 'Phone, 40 min'], ['2026-08-15', 'Weekend visit', 'Home']] },
    { id: 'reyes', name: 'Dr. Ana Reyes', ini: 'AR', circle: 'Mentorship', groups: ['Mentorship', 'Research lab'], verb: 'met',
      line: 'Your research mentor. Paper draft due Nov 15; she’s writing your recommendation letter.',
      last: '2026-10-13', lastWhat: 'Weekly research sync', cadence: 7, bday: null,
      next: ['Today, 10:00', 'Research sync, Lab 214', 'in 8 min'],
      fact: ['Nov 15', 'Paper draft due', 'Methods still open'],
      bring: [['Methods section status for the Nov 15 draft', false], ['Recommendation letter: send her your resume and the Nov 1 deadline', false], ['Poster with Taylor for Dec 4', false]],
      updates: [['2026-10-13', 'Agreed to write your recommendation letter'], ['2026-09-29', 'Set the paper draft deadline for Nov 15']],
      log: [['2026-10-13', 'Weekly research sync', 'Lab 214'], ['2026-10-06', 'Weekly research sync', 'Lab 214'], ['2026-09-29', 'Weekly research sync', 'Lab 214']] },
    { id: 'chris', name: 'Chris Novak', ini: 'CN', circle: 'Professional network', groups: ['Professional network'], verb: 'met',
      line: 'Recruiter at Kestrel Partners, a quant firm. Asked for times to chat next week.',
      last: '2026-09-24', lastWhat: 'Career fair', cadence: 30, bday: null,
      next: ['Next week', 'Intro call, not scheduled', 'reply needed'],
      fact: ['Summer 2027', 'Quant research internship', 'Ask on the call'],
      bring: [['Send times: Tuesday or Thursday after 2', false], ['Ask about the summer 2027 quant research internship', false]],
      updates: [['2026-10-19', 'Asked for times to chat next week'], ['2026-09-24', 'Met you at the fall career fair']],
      log: [['2026-09-24', 'Career fair', 'Student center']] },
    { id: 'elena', name: 'Elena Park', ini: 'EP', circle: 'Professional network', groups: ['Professional network'], verb: 'talked',
      line: 'Your manager from the summer internship.',
      last: '2026-08-14', lastWhat: 'Farewell coffee', cadence: 60, bday: null,
      fact: ['Sep 1', 'Promoted to engineering lead', 'Congratulate her'],
      bring: [['Ask her to be a reference before recruiting season', false], ['Share the poster acceptance', false]],
      updates: [['2026-09-01', 'Got promoted to engineering lead']],
      log: [['2026-08-14', 'Farewell coffee', 'Office café']] }
  ];
  const GROUPS = { Friendship: ['College', 'Hometown', 'Gym crew', 'Research lab'], Family: ['Family'], 'Professional network': ['Professional network'], Mentorship: ['Mentorship'] };
  const SHORT = { 'Professional network': 'Network' };
  const DEF_SEL = { Friendship: 'marcus', Family: 'mom', 'Professional network': 'chris', Mentorship: 'reyes' };

  function S() {
    if (!H.state.people) H.state.people = { list: JSON.parse(JSON.stringify(SEED)), sel: Object.assign({}, DEF_SEL), filter: {}, custom: [], memories: null };
    return H.state.people;
  }
  const people = () => S().list;
  const byId = (id) => people().find(p => p.id === id);
  const ratio = (p) => since(p.last) / p.cadence;
  const status = (p) => { const r = ratio(p); return r > 1.3 ? 'drift' : r > 1 ? 'due' : 'ok'; };
  const first = (p) => p.name.startsWith('Dr.') ? 'Dr. ' + p.name.split(' ').pop() : p.name.split(' ')[0];
  const bdaySoon = (p) => p.bday && (parse(p.bday) - TODAY) / DAY <= 7 && parse(p.bday) >= TODAY;
  const aiPerson = (p) => `${p.name}\n${p.groups.join(' and ')}. ${p.line} Last ${p.verb === 'saw' ? 'saw' : p.verb} ${ago(since(p.last))} (${p.lastWhat}, ${md(p.last)}); wants to ${p.verb === 'saw' ? 'see' : 'talk'} ${CAD[p.cadence].toLowerCase()}.${p.bday ? ' Birthday ' + md(p.bday) + '.' : ''}`;
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const STATUS_PILL = { drift: () => h.pill('Drifting', 'need'), due: () => h.pill('Due', 'sched'), ok: () => '' };
  const NUMW = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
  const numw = (n) => NUMW[n] || String(n);
  /* the log's vocabulary follows the circle: hangouts with friends, calls with family, meetings with mentors */
  const LOGV = {
    Friendship: { btn: 'Log a hangout', table: 'Hangout log', noun: 'hangout', ph: 'Coffee, long run, dinner' },
    Family: { btn: 'Log a call or visit', table: 'Calls and visits', noun: 'call or visit', ph: 'Sunday call, weekend visit' },
    Mentorship: { btn: 'Log a meeting', table: 'Meetings', noun: 'meeting', ph: 'Research sync, coffee chat' }
  };
  LOGV['Professional network'] = LOGV.Mentorship;
  const lv = (c) => LOGV[c] || LOGV.Friendship;

  /* ---------- cadence meter (the one instrument on a person) ---------- */
  function meter(p) {
    const d = since(p.last), t = p.cadence;
    const max = Math.max(t * 2, Math.ceil(d * 1.15 / 7) * 7);
    const pc = (x) => (Math.min(x, max) / max * 100).toFixed(2) + '%';
    const months = max > 70;
    const step = months ? 15 : 7;
    let ticks = '';
    for (let x = 0; x <= max; x += step) {
      const major = months ? x % 30 === 0 : true;
      const lab = x === 0 ? '0' : months ? (x % 30 === 0 ? `${x / 30} mo` : '') : `${x / 7} wk`;
      ticks += `<i class="${major ? 'mj' : ''}" style="left:${pc(x)}"></i>${lab ? `<span style="left:${pc(x)}">${lab}</span>` : ''}`;
    }
    const st = status(p), over = Math.max(0, d - t);
    const word = d === 1 ? 'day' : 'days';
    const verb = p.verb === 'saw' ? 'saw' : p.verb === 'met' ? 'met with' : 'talked to';
    const left = t - d;
    const note = `${CAD[t]} is the goal; ` + (over ? `this is ${over} ${over === 1 ? 'day' : 'days'} past it.` : left ? `${left} ${left === 1 ? 'day' : 'days'} to spare.` : 'you’re right at it today.');
    return `<div class="pp-meter ${st}" role="meter" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${d}" aria-label="${d} ${word} since you last ${verb} ${esc(first(p))}, goal ${CAD[t].toLowerCase()}">
      <div class="pp-m-read"><b class="num">${d}</b><span>${word} since you last ${verb} ${esc(first(p))}<em>${esc(p.lastWhat)}, ${md(p.last)}</em></span></div>
      <div class="pp-m-scale" aria-hidden="true">
        <div class="pp-m-goal" style="left:${pc(t)}"><span>${CAD[t]}</span></div>
        <div class="pp-m-track"><b class="in" style="width:${pc(Math.min(d, t))}"></b>${over ? `<b class="over" style="left:${pc(t)};width:calc(${pc(d)} - ${pc(t)})"></b>` : ''}<s style="left:${pc(d)}"></s></div>
        <div class="pp-m-ticks">${ticks}</div>
      </div>
      <p class="pp-m-note">${note} <button type="button" class="pp-link" data-pp="goal" data-id="${p.id}">Change goal</button></p>
    </div>`;
  }

  /* ---------- dossier: one display per person, sections divided by lines ---------- */
  function dossier(p) {
    const st = status(p);
    const personal = p.circle === 'Friendship' || p.circle === 'Family';
    const bd = p.bday
      ? h.stat(wmd(p.bday), 'Birthday', bdaySoon(p) ? `<span class="ember">In ${(parse(p.bday) - TODAY) / DAY} days</span>${p.turns ? `, turns ${p.turns}` : ''}` : `${Math.round((parse(p.bday) - TODAY) / DAY / 7)} weeks out${p.turns ? `, turns ${p.turns}` : ''}`)
      : p.fact ? h.stat(esc(p.fact[0]), esc(p.fact[1]), esc(p.fact[2]))
      : !personal ? h.stat(CAD[p.cadence], 'Your goal', '')
      : `<div class="stat"><div class="stat-value faint">Not saved</div><div class="stat-label">Birthday</div><div class="stat-sub"><button type="button" class="pp-link" data-pp="bday" data-id="${p.id}">Add birthday</button></div></div>`;
    const nx = p.next ? `<div class="stat"><div class="stat-value pp-next">${esc(p.next[0])}</div><div class="stat-label">${esc(p.next[1])}</div><div class="stat-sub"><span class="ember">${esc(p.next[2])}</span></div></div>` : '';
    const upd = p.updates.length ? `<ol class="pp-tl">${p.updates.map(([d, t]) =>
      `<li tabindex="0"${h.ai(`${first(p)}: ${t}\nLife update, ${md(d)}, 2026`, '', 'Bring it up next time|Draft a reply')}><time class="num">${md(d)}</time><span>${esc(t)}</span></li>`).join('')}</ol>`
      : h.empty(`Nothing new from ${esc(first(p))} yet. Updates you mention to Helios land here.`);
    const log = `<table class="table pp-log"><thead><tr><th>Date</th><th>What</th><th>Where or how</th></tr></thead><tbody>${p.log.map(([d, w, at]) =>
      `<tr tabindex="0"${h.ai(`${w} with ${p.name}\n${wmd(d)}, ${at}`, '', 'Log another like this|Plan the next one')}><td class="pp-d nw">${md(d)}</td><td>${esc(w)}</td><td class="muted">${esc(at)}</td></tr>`).join('')}</tbody></table>`;
    const thisYear = p.log.filter(([d]) => d.startsWith('2026')).length;
    return `<section class="mfd pp-dossier" data-s="none" tabindex="0"${h.ai(aiPerson(p), 'person', p.circle === 'Friendship' && bdaySoon(p) ? 'Plan his birthday' : '')} aria-label="${esc(p.name)}">
      <header class="pp-who">
        ${h.avatar(p.ini, '', 'lg')}
        <div class="pp-who-t">
          <h2>${esc(p.name)}</h2>
          <div class="pp-tags">${p.groups.map(g => h.pill(esc(g), 'tag')).join('')}${STATUS_PILL[st]()}</div>
        </div>
        <div class="pp-who-acts">
          ${h.button('Draft a text', { variant: 'quiet', attrs: `data-pp="text" data-id="${p.id}"` })}
          ${h.button('Plan something', { variant: 'ai', icon: 'reticle', attrs: `data-pp="plan" data-id="${p.id}"` })}
        </div>
      </header>
      <p class="pp-line">${esc(p.line)}</p>
      <div class="pp-gauge-row">${meter(p)}<div class="pp-facts">${nx}${bd}</div></div>
      <div class="pp-two">
        <div class="pp-block"><h3>Bring up next time</h3>${p.bring.length ? h.checklist(p.bring.map(([t, done]) => [esc(t), done, `Bring up with ${p.name}: ${t}`])) : h.empty(`Nothing saved yet. Tell Helios what to ask ${esc(first(p))} next time.`)}</div>
        <div class="pp-block"><h3>Life updates</h3>${upd}</div>
      </div>
      <div class="pp-block pp-logwrap"><h3>${lv(p.circle).table} <span class="ro">${thisYear} this year</span></h3>${log}</div>
    </section>`;
  }

  /* ---------- roster ---------- */
  function rosterRow(p, sel) {
    const st = status(p), d = since(p.last);
    const trail = st === 'ok' ? `<span class="pp-days num">${d}d</span>` : STATUS_PILL[st]();
    const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const meta = bdaySoon(p) ? `Birthday ${DAYS[new Date(parse(p.bday)).getUTCDay()]}` : cap(ago(d));
    return `<button type="button" class="row" data-pp="sel" data-id="${p.id}" aria-current="${p.id === sel}"${h.ai(aiPerson(p), 'person')}>
      <span class="row-lead">${h.avatar(p.ini)}</span>
      <span class="row-main"><span class="row-title">${esc(p.name)}</span><span class="row-meta">${meta}</span></span>
      <span class="row-trail">${trail}</span></button>`;
  }

  /* ---------- dialogs (the shell keeps its own private; same markup and classes) ---------- */
  function dialog(title, text, fields, submit, onSubmit) {
    const d = document.createElement('dialog');
    d.className = 'dlg';
    d.setAttribute('aria-label', title);
    d.innerHTML = `<form novalidate><h2>${esc(title)}</h2>${text ? `<p class="dlg-text">${text}</p>` : ''}<div class="dlg-fields">${fields}</div>` +
      `<p class="field error" role="alert" hidden></p><div class="dlg-foot"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">${esc(submit)}</button></div></form>`;
    document.body.appendChild(d);
    const back = document.activeElement, form = d.querySelector('form'), err = d.querySelector('.error');
    d.addEventListener('close', () => { d.remove(); if (back && back.isConnected) back.focus(); });
    d.addEventListener('click', (e) => { if (e.target.closest('[data-cancel]')) d.close(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = (n) => (form.elements[n] ? form.elements[n].value.trim() : '');
      const res = onSubmit(v);
      if (res === true) d.close(); else { err.textContent = res; err.hidden = false; }
    });
    d.showModal();
    const f = d.querySelector('input,select'); if (f) f.focus();
  }
  const field = (label, inner, hint) => `<label class="field"><span>${label}</span>${inner}${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;

  function logHangout(preId, circle) {
    const L = lv(circle);
    const opts = people().map(p => `<option value="${p.id}"${p.id === preId ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    dialog(L.btn, 'Helios updates when you last connected and adds it to their log.',
      field('Who', `<select class="input" name="who">${opts}</select>`) +
      field('When', `<input class="input" type="date" name="when" value="2026-10-20" max="2026-10-20">`) +
      field('What you did', `<input class="input" name="what" autocomplete="off" placeholder="${L.ph}">`) +
      field('Where or how', `<input class="input" name="where" autocomplete="off" placeholder="Optional">`),
      `Log ${L.noun}`, (v) => {
        const p = byId(v('who'));
        if (!v('what')) return 'Say what you did, like “Coffee”.';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v('when')) || parse(v('when')) > TODAY) return 'Pick a date on or before today.';
        p.log.unshift([v('when'), v('what'), v('where') || 'Not noted']);
        p.log.sort((a, b) => parse(b[0]) - parse(a[0]));
        if (parse(v('when')) >= parse(p.last)) { p.last = v('when'); p.lastWhat = v('what'); }
        H.rerender();
        H.toast(`Logged a ${L.noun} with ${p.name}`);
        return true;
      });
  }
  /* groups are friend groups: a new one lives on Friendship, so the page always shows it (empty, with directions) */
  function newGroup() {
    dialog('New group', 'Groups filter your people, like College or Gym crew. Add people to it from their profile.',
      field('Name', `<input class="input" name="name" autocomplete="off" placeholder="Run club, Book club">`),
      'Add group', (v) => {
        const n = v('name');
        if (!n) return 'Give the group a name.';
        const all = Object.values(GROUPS).flat().concat(S().custom);
        if (all.some(g => g.toLowerCase() === n.toLowerCase())) return `You already have a group called ${n}.`;
        S().custom.push(n);
        S().filter.Friendship = n;
        if (H.current && H.current.page === 'social:Friendship') H.rerender(); else H.navigate('pillars', 'social:Friendship');
        H.toast(`Added the ${n} group`);
        return true;
      });
  }
  function birthday(p) {
    dialog(`Add ${p.name}’s birthday`, 'Helios reminds you a week ahead and suggests a plan.',
      field('Birthday', `<input class="input" type="date" name="d">`),
      'Save birthday', (v) => {
        if (!v('d')) return 'Pick a date.';
        const [, m, d] = v('d').split('-');
        const y = Date.UTC(2026, m - 1, d) >= TODAY ? 2026 : 2027;
        p.bday = `${y}-${m}-${d}`;
        H.rerender();
        H.toast(`Saved ${p.name}’s birthday`);
        return true;
      });
  }

  const cadOpts = (cur) => Object.entries(CAD).map(([d, l]) => `<option value="${d}"${+d === cur ? ' selected' : ''}>${l}</option>`).join('');
  function goal(p) {
    dialog(`Change ${first(p)}’s goal`, 'Helios nudges you once you pass it, and marks them drifting a third past it.',
      field(`How often you want to ${p.verb === 'saw' ? 'see' : p.verb === 'met' ? 'meet' : 'talk to'} ${esc(first(p))}`, `<select class="input" name="cad">${cadOpts(p.cadence)}</select>`),
      'Change goal', (v) => {
        p.cadence = +v('cad');
        H.rerender();
        H.toast(`Changed ${first(p)}’s goal to ${CAD[p.cadence].toLowerCase()}`);
        return true;
      });
  }
  function addMentor(circle) {
    dialog('Add a mentor', 'Helios tracks when you last met and what to bring up next time.',
      field('Name', `<input class="input" name="name" autocomplete="off" placeholder="Coach Rivera">`) +
      field('Who they are', `<input class="input" name="line" autocomplete="off" placeholder="Running coach, former professor">`, 'Optional.') +
      field('Last time you met', `<input class="input" type="date" name="when" value="2026-10-20" max="2026-10-20">`) +
      field('How often you want to meet', `<select class="input" name="cad">${cadOpts(30)}</select>`),
      'Add mentor', (v) => {
        const name = v('name');
        if (!name) return 'Give their name.';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v('when')) || parse(v('when')) > TODAY) return 'Pick a date on or before today.';
        const id = 'm' + people().length;
        people().push({ id, name, ini: name.replace(/^Dr\.\s*/, '').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(), circle, groups: [circle], verb: 'met',
          line: v('line') || 'One of the people you learn from.', last: v('when'), lastWhat: 'Meeting', cadence: +v('cad'), bday: null,
          bring: [], updates: [], log: [[v('when'), 'Meeting', 'Not noted']] });
        S().sel[circle] = id;
        H.rerender();
        H.toast(`Added ${name}`);
        return true;
      });
  }

  /* ---------- shared click handling ---------- */
  const refocus = (sel) => { const n = document.querySelector('#main-scroll ' + sel); if (n) n.focus(); };
  function wire(el, ctx) {
    el.addEventListener('click', (e) => {
      const row = e.target.closest('[data-pp-person]');
      if (row) { const p = byId(row.dataset.ppPerson); S().sel[p.circle] = p.id; S().filter[p.circle] = 'All'; return; }
      const b = e.target.closest('[data-pp]');
      if (!b) return;
      const a = b.dataset.pp, p = b.dataset.id ? byId(b.dataset.id) : null;
      const card = el.querySelector('.pp-dossier');
      if (a === 'sel') { S().sel[ctx.sub] = p.id; H.rerender(); refocus(`[data-pp="sel"][data-id="${p.id}"]`); }
      else if (a === 'chip') { S().filter[ctx.sub] = b.dataset.v; H.rerender(); refocus(`[data-pp="chip"][data-v="${CSS.escape(b.dataset.v)}"]`); }
      else if (a === 'log') logHangout(b.dataset.id || (S().sel[ctx.sub] || ''), ctx.sub);
      else if (a === 'group') newGroup();
      else if (a === 'bday') birthday(p);
      else if (a === 'goal') goal(p);
      else if (a === 'mentor') addMentor(ctx.sub);
      else if (a === 'plan') H.openMiniChat({ anchor: card && card.contains(b) ? card : b.closest('[data-ai]') || b, question: b.dataset.q || `Plan something with ${p.name}` });
      else if (a === 'text') H.openMiniChat({ anchor: card && card.contains(b) ? card : b.closest('[data-ai]') || b, question: `Draft a text to ${p.name}` });
      else if (a === 'nav') { const c = b.dataset.page.slice(7); if (GROUPS[c].length > 1) S().filter[c] = b.dataset.g; H.navigate('pillars', b.dataset.page); }
    });
  }

  /* ---------- circle page: Friendship, Family, Professional network, Mentorship ---------- */
  const SUBLINE = {
    Friendship: 'Marcus’s birthday is Friday, and you haven’t seen Jordan since July. Everyone else is inside their rhythm.',
    Family: 'Your Sunday call is two days late. Thanksgiving depends on whether the kitchen is done.',
    'Professional network': 'Chris Novak is waiting on times for next week. Elena is due a check-in before recruiting season.',
    Mentorship: 'Research sync with Dr. Reyes in 8 minutes. Ask about the recommendation letter while you’re there.'
  };
  function circleView(ctx) {
    const c = ctx.sub, st = S();
    const inCircle = people().filter(p => p.circle === c);
    const groups = (GROUPS[c] || []).concat(c === 'Friendship' ? st.custom : []);
    const f = groups.length > 1 ? (st.filter[c] || 'All') : 'All';
    const shown = (f === 'All' ? inCircle : f === 'Drifting' ? inCircle.filter(p => status(p) === 'drift') : inCircle.filter(p => p.groups.includes(f)))
      .slice().sort((a, b) => ratio(b) - ratio(a));
    let sel = st.sel[c];
    if (!shown.some(p => p.id === sel)) sel = shown.length ? shown[0].id : null;
    const drifting = inCircle.filter(p => status(p) === 'drift').length;
    const chip = (v, n) => `<button type="button" class="chip" data-pp="chip" data-v="${esc(v)}" aria-pressed="${f === v}">${esc(v)} <span class="count">${n}</span></button>`;
    /* one-group circles (Family, Mentorship, Network) get no filter row; new groups are friend groups (Friendship, Social) */
    const single = groups.length <= 1;
    const chips = single ? '' : `<div class="chips pp-chips" role="group" aria-label="Filter by group">` + chip('All', inCircle.length) +
      groups.map(g => chip(g, inCircle.filter(p => p.groups.includes(g)).length)).join('') +
      (drifting ? chip('Drifting', drifting) : '') +
      `<button type="button" class="chip pp-addchip" data-pp="group">${h.icon('plus', 's16')}New group</button></div>`;
    const count = `${inCircle.length} ${inCircle.length === 1 ? 'person' : 'people'}`;
    const detail = sel ? dossier(byId(sel)) : h.panel('', '', h.empty('Pick a person to see their profile.'), { status: 'none' });
    const head = h.pageHead(esc(c), SUBLINE[c] || `${count} in ${esc(c)}.`,
      (c === 'Mentorship' ? h.button('Add a mentor', { variant: 'quiet', icon: 'plus', attrs: 'data-pp="mentor"' }) : '') +
      h.button(lv(c).btn, { variant: 'primary', icon: 'plus', attrs: `data-pp="log" data-id="${sel || ''}"` }));
    if (inCircle.length === 1) return head + detail;
    /* small circles: a person switcher above a full-width dossier instead of a mostly empty list column */
    if (inCircle.length <= 3) {
      return head + chips + `<div class="pp-switch" role="group" aria-label="People in ${esc(c)}">${shown.map(p => rosterRow(p, sel)).join('')}</div>${detail}`;
    }
    const roster = h.panel(esc(c === 'Friendship' ? 'Friends' : c), f === 'All' ? count : `${shown.length} of ${inCircle.length}`,
      shown.length ? `<div class="rows">${shown.map(p => rosterRow(p, sel)).join('')}</div>`
        : f === 'Drifting' ? h.empty('Nobody is drifting. Everyone here is inside the rhythm you set.', `<button type="button" class="btn sm" data-pp="chip" data-v="All">Show everyone</button>`)
          : h.empty(`No one is in ${esc(f)} yet. Open a person and add the group to their profile, or log a hangout with someone new.`, `<button type="button" class="btn sm" data-pp="chip" data-v="All">Show everyone</button>`),
      { status: 'none', cls: 'pp-roster' });
    const bdays = inCircle.filter(p => p.bday).sort((a, b) => parse(a.bday) - parse(b.bday)).slice(0, 3).map(p => {
      const n = Math.round((parse(p.bday) - TODAY) / DAY);
      const when = n <= 7 ? `<span class="ember">In ${n} days</span>` : n < 60 ? `In ${Math.round(n / 7)} weeks` : `In ${Math.round(n / 30)} months`;
      return `<div class="row" tabindex="0"${h.ai(`${p.name}’s birthday\n${wmd(p.bday)}${p.turns ? `, turns ${p.turns}` : ''}.`, '', 'Plan something|Find a gift idea')}>
        <span class="row-main"><span class="row-title">${esc(p.name)}</span><span class="row-meta">${when}</span></span><span class="row-trail">${md(p.bday)}</span></div>`;
    }).join('');
    const side = `<div class="pp-col">${roster}${bdays ? h.panel('Birthdays', 'Next three', `<div class="rows">${bdays}</div>`, { status: 'none', cls: 'pp-bdays' }) : ''}</div>`;
    return head + chips + `<div class="pp-split">${side}${detail}</div>`;
  }

  /* ---------- Social overview ---------- */
  function board() {
    const list = people().slice().sort((a, b) => ratio(b) - ratio(a));
    const MAX = 100, pc = (x) => (Math.min(x, MAX) / MAX * 100).toFixed(2) + '%';
    let axis = '';
    for (let x = 0; x <= MAX; x += 10) axis += `<i class="${x % 30 === 0 ? 'mj' : ''}" style="left:${pc(x)}"></i>`;
    [[0, '0'], [30, '1 mo'], [60, '2 mo'], [90, '3 mo']].forEach(([x, l]) => { axis += `<span style="left:${pc(x)}">${l}</span>`; });
    const rows = list.map(p => {
      const d = since(p.last), t = p.cadence, st = status(p);
      return `<a class="pp-b-row ${st}" href="#/pillars/${encodeURIComponent('social:' + p.circle)}" data-pp-person="${p.id}"${h.ai(aiPerson(p), 'person')}>
        <span class="pp-b-name"><b>${esc(p.name)}</b><small>${esc(SHORT[p.groups[0]] || p.groups[0])}</small></span>
        <span class="pp-b-track" aria-hidden="true"><i class="goal" style="left:${pc(t)}"></i><b class="in" style="width:${pc(Math.min(d, t))}"></b>${d > t ? `<b class="over" style="left:${pc(t)};width:calc(${pc(d)} - ${pc(t)})"></b>` : ''}<s style="left:${pc(d)}"></s></span>
        <span class="pp-b-val num">${d}<small>d</small></span>
        <span class="sr-only">${d} days, goal ${CAD[t].toLowerCase()}, ${st === 'ok' ? 'on track' : st === 'due' ? 'due' : 'drifting'}</span></a>`;
    }).join('');
    return h.panel('Time since you last connected', 'Sorted by drift',
      `<div class="pp-board"><div class="pp-b-head" aria-hidden="true"><span></span><span class="pp-b-axis">${axis}</span><span></span></div>${rows}</div>`,
      { cls: 'pp-board-mfd', foot: `<span class="pp-key"><i class="in"></i>Inside your goal</span><span class="pp-key"><i class="due"></i>Past it</span><span class="pp-key"><i class="over"></i>Drifting</span><span class="pp-key"><i class="goal"></i>Your goal for that person</span>` });
  }
  function socialView() {
    const L = people();
    const drift = L.filter(p => status(p) === 'drift').sort((a, b) => ratio(b) - ratio(a));
    const nudge = {
      jordan: 'You’ve only texted since the engagement. A call this week would mean more than another text.',
      marcus: 'His birthday on Friday is the easy opening, and he moves to Austin in January.'
    };
    const driftBody = drift.map(p => `<div class="item" tabindex="0"${h.ai(aiPerson(p), 'person')}>
        <div class="pp-d-top">${h.avatar(p.ini)}<div><div class="t">${esc(p.name)}</div><div class="s">${esc(p.lastWhat)}, ${ago(since(p.last))}</div></div></div>
        <p class="pp-d-why">${nudge[p.id] || ''}</p>
        <div class="pp-d-acts">${p.id === 'jordan'
          ? h.button('Find a time to call', { variant: 'ai', icon: 'reticle', size: 'sm', attrs: `data-pp="plan" data-id="jordan" data-q="Find a time to call Jordan this week"` })
          : h.button('Plan something', { variant: 'ai', icon: 'reticle', size: 'sm', attrs: `data-pp="plan" data-id="${p.id}"` })}</div></div>`).join('');
    const up = [
      ['10:00', 'Research sync with <span class="nw">Dr. Ana Reyes</span>', 'Lab 214, <em>in 8 min</em>', 'Research sync with Dr. Ana Reyes\nToday 10:00 in Lab 214. Ask about the recommendation letter.', true],
      ['Oct 23', 'Marcus turns 24', 'Friday, nothing planned yet', 'Marcus Lee’s birthday\nFriday, Oct 23. He turns 24. Nothing planned yet.'],
      ['Oct 27', 'Intro call with <span class="nw">Chris Novak</span>', '<em>Send him your times</em>', 'Intro call with Chris Novak\nRecruiter at Kestrel Partners; asked for times next week.'],
      ['Nov 15', 'Paper draft due to <span class="nw">Dr. Reyes</span>', 'Results and discussion still open', 'Paper draft due Nov 15\nFor Dr. Ana Reyes. Results and discussion still open.'],
      ['Nov 26', 'Thanksgiving with Mom and Dad', 'Alex is coming; kitchen permitting', 'Thanksgiving with Mom and Dad\nNov 26. Alex is coming. At home if the kitchen is done, Aunt Carol’s if not.']
    ].map(([t, a, s, d, next]) => `<div class="ev${next ? ' next' : ''}" tabindex="0"${h.ai(d, 'event')}><time>${t}</time><div><div class="t">${a}</div><div class="s">${s}</div></div></div>`).join('');
    const news = L.flatMap(p => p.updates.map(([d, t]) => ({ p, d, t }))).sort((a, b) => parse(b.d) - parse(a.d)).slice(0, 6)
      .map(({ p, d, t }) => `<div class="pp-f" tabindex="0"${h.ai(`${first(p)}: ${t}\nLife update, ${md(d)}, 2026`, '', 'Bring it up next time|Draft a reply')}><time class="num">${md(d)}</time><div><b>${esc(first(p))}</b> ${esc(t.charAt(0).toLowerCase() + t.slice(1))}</div></div>`).join('');
    const gl = Object.entries(GROUPS).flatMap(([c, gs]) => gs.map(g => [c, g])).concat(S().custom.map(g => ['Friendship', g]));
    const groups = gl.map(([c, g]) => {
      const m = L.filter(p => p.groups.includes(g));
      return `<button type="button" class="row" data-pp="nav" data-page="social:${esc(c)}" data-g="${esc(g)}"${h.ai(`${g} group\n${m.length ? m.map(p => p.name).join(', ') : 'No one in it yet'}`, '')}>
        <span class="row-main"><span class="row-title">${esc(g)}</span><span class="row-meta">${m.length ? m.map(p => esc(first(p))).join(', ') : 'No one yet. Add people from a profile'}</span></span>
        <span class="row-trail num">${m.length}</span></button>`;
    }).join('');
    const driftLine = drift.length ? `${numw(drift.length)} ${drift.length === 1 ? 'friend is' : 'friends are'} drifting` : 'Nobody is drifting';
    return h.pageHead('Social', `${L.length} people across ${numw(gl.length).toLowerCase()} groups. ${driftLine}, and Marcus’s birthday is Friday.`,
      h.button('New group', { variant: 'quiet', attrs: 'data-pp="group"' }) + h.button('Log a hangout', { variant: 'primary', icon: 'plus', attrs: 'data-pp="log" data-id="marcus"' })) +
      `<div class="pp-ov"><div class="pp-ov-main">${board()}<div class="pp-ov-pair">` +
      h.panel('Coming up', '5 dates', up, { cls: 'pp-up' }) +
      h.panel('Life updates', 'Latest first', news, { cls: 'pp-news' }) +
      `</div></div><div class="pp-ov-side">` +
      h.panel('Drifting', `${drift.length} people`, driftBody || h.empty('Nobody is drifting. Everyone is inside the rhythm you set.'), { status: 'you', cls: 'pp-drift', foot: (() => { const due = L.filter(p => status(p) === 'due'); return due.length ? `Past your rhythm: <b>${due.map(p => esc(first(p))).join(', ')}</b>. Not drifting yet.` : ''; })() }) +
      h.panel('Groups', `${gl.length} groups`, `<div class="rows">${groups}</div>`, { status: 'none', cls: 'pp-groups' }) + `</div></div>`;
  }
  function socialMount(el, ctx) {
    wire(el, ctx);
  }

  /* ---------- Romantic: Alex ---------- */
  const MEM0 = [
    ['2026-10-17', 'Farmers market, then shakshuka at home', 'Alex bought far too many pears. Pear galette on Sunday.'],
    ['2026-10-10', 'Ridge trail hike', 'First fire of the season after. Alex finished the mystery novel in one sitting.'],
    ['2026-09-28', 'Jazz night downtown', 'The trio at the Lantern Room. Alex asked to go back before the year is out.'],
    ['2026-09-05', 'Portland for Alex’s cousin’s wedding', 'You met the whole family. Grandma Rose wants the trail-map print of Forest Park.'],
    ['2026-06-14', 'Two years', 'Dinner at Osteria Nove, the same table as the first date.']
  ];
  function alexView() {
    const st = S();
    if (!st.memories) st.memories = MEM0.slice();
    /* ribbon: the next 13 weeks */
    const SPAN = 91, x = (s) => (since(s) * -1 / SPAN * 100);
    const pos = (s) => Math.max(0, Math.min(100, x(s))).toFixed(2) + '%';
    /* [date, when, title, sub, side, tone, right-click text, span end] */
    const ev = [
      ['2026-10-24', 'Sat, Oct 24', 'Dinner, 7:30', 'Not booked yet', 'up', 'need', 'Dinner with Alex\nSat, Oct 24 at 7:30. Not booked yet. Alex is allergic to cashews.'],
      ['2026-11-01', 'Nov 1 to 3', 'Maya visits', 'Alex’s sister', 'dn', '', 'Maya visits\nNov 1 to 3. Alex’s sister is staying with you both.', '2026-11-03'],
      ['2026-11-12', 'Thu, Nov 12', 'Alex’s big presentation', 'Quiet night before', 'up', '', 'Alex’s big presentation\nThu, Nov 12, to leadership. Alex wants a quiet night before and a celebration after.'],
      ['2026-11-26', 'Thu, Nov 26', 'Thanksgiving', 'With your parents', 'dn', '', 'Thanksgiving with Alex and your parents\nThu, Nov 26. At home if the kitchen is done, Aunt Carol’s if not.'],
      ['2026-12-06', 'Sun, Dec 6', 'Your marathon', 'Alex at mile 20', 'up', '', 'Your marathon\nSun, Dec 6, goal under 3:45. Alex is cheering at mile 20 with your dad.'],
      ['2027-01-17', 'Sun, Jan 17', 'Alex’s birthday', '13 weeks out', 'dn', 'end', 'Alex’s birthday\nSun, Jan 17, 2027, 13 weeks out. Gift ideas are saved on this page.']
    ];
    let ticks = '';
    for (let i = 0; i <= 13; i++) ticks += `<i style="left:${(i * 7 / SPAN * 100).toFixed(2)}%"></i>`;
    /* month labels sit just above the axis, below the up-labels and clear of the down-labels */
    [['2026-11-01', 'Nov'], ['2026-12-01', 'Dec'], ['2027-01-01', 'Jan']].forEach(([d, l]) => {
      const hit = ev.some(([e]) => Math.abs(x(e) - x(d)) < 1);
      ticks += `${hit ? '' : `<i class="mo" style="left:${pos(d)}"></i>`}<span style="left:${pos(d)}">${l}</span>`;
    });
    ev.forEach(([d, , , , , , , end]) => { if (end) ticks += `<b class="span" style="left:${pos(d)};width:${((parse(end) - parse(d)) / DAY / SPAN * 100).toFixed(2)}%"></b>`; });
    const marks = ev.map(([d, when, t, s, side, tone, ai]) =>
      `<div class="pp-r-ev ${side} ${tone}" style="left:${pos(d)}" role="listitem" tabindex="0"${h.ai(ai, 'event')}>
        <i></i><div class="lab"><time class="num">${when}</time><span class="t">${t}</span><span class="s">${s}</span></div></div>`).join('');
    const ribbon = `<div class="pp-ribbon" role="list" aria-label="Next 13 weeks with Alex"><div class="pp-r-axis" aria-hidden="true">${ticks}</div>
      <div class="pp-r-today" aria-hidden="true"><span>Today</span></div>${marks}</div>`;
    const ideas = [
      ['Live jazz, Thursday at 8', 'The trio from Sep 28 is back at the Lantern Room. Alex asked to go again before the year is out.', '$40 for two'],
      ['Pasta class, Fri, Nov 13', 'The night after the presentation. A low-key way to celebrate, since Alex wants the night before quiet.', '$90 for two'],
      ['Film photo walk, Sunday afternoon', 'The Contax is back from repair. Two rolls of Portra, ending at the bakery on 5th.', '$32 in film']
    ].map(([t, why, cost]) => `<div class="item pp-idea" tabindex="0"${h.ai(`${t}\nDate idea for you and Alex. ${why} ${cost}.`, '', 'Plan it|Check our calendars')}>
        <div><div class="t">${t}</div><div class="s">${why}</div></div>
        <div class="pp-idea-r"><span class="num">${cost}</span>${h.button('Plan it', { size: 'sm', attrs: `data-al="plan" data-q="${esc('Plan this date: ' + t)}"` })}</div></div>`).join('');
    const remember = [
      ['Coffee', 'Oat flat white, extra hot'],
      ['Work', 'Big presentation on Nov 12 to leadership. Wants a quiet night before, a celebration after'],
      ['Allergy', 'Cashews, a real one. Check sauces'],
      ['Flowers', 'Ranunculus. Never red roses'],
      ['Surprises', 'Small ones yes, surprise parties no'],
      ['Comfort food', 'Pho from the place on 5th, extra basil']
    ].map(([k, v]) => `<div class="pp-kv" tabindex="0"${h.ai(`About Alex: ${k}\n${v}`, '', 'Remind me before plans')}><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    const gifts = [
      ['Portra 400, five rolls', 'Mentioned running low, Oct 3', '$72'],
      ['Handmade pour-over set', 'Priya can throw it; ask her by Nov 15', '$58'],
      ['Two nights at the Big Sur cabin', 'Where you went in Oct 2024, Jan 16 to 18', '$340'],
      ['Hardcover of the new Hollis Crane mystery', 'Out Nov 4. Alex reread the last one twice', '$29']
    ].map(([t, why, pr]) => `<div class="row pp-gift" tabindex="0"${h.ai(`Gift idea for Alex: ${t}\n${why}. ${pr}.`, '', 'Buy it|Find alternatives|Remind me in December')}>
        <span class="row-main"><span class="row-title">${t}</span><span class="row-meta">${why}</span></span><span class="row-trail">${pr}</span></div>`).join('');
    const memAll = !!st.memAll;
    const mems = (memAll ? st.memories : st.memories.slice(0, 3)).map(([d, t, s]) => `<li tabindex="0"${h.ai(`Memory: ${t}\n${wmd(d)}, ${d.slice(0, 4)}. ${s}`, '', 'Use for a date idea')}>
        <time class="num">${md(d)}${d.startsWith('2026') ? '' : ', ' + d.slice(0, 4)}</time><div><div class="t">${esc(t)}</div>${s ? `<div class="s">${esc(s)}</div>` : ''}</div></li>`).join('');

    const alexTok = h.token('Alex', { ai: 'Alex\nPartner since June 2024. Oat flat white; cashew allergy; big presentation Nov 12; birthday Jan 17.', kind: 'person' });
    return h.pageHead(alexTok, 'Together since June 2024, two years and four months. Maya visits Nov 1, and Alex’s big presentation is Nov 12.',
      h.button('Add a memory', { variant: 'quiet', icon: 'plus', attrs: 'data-al="mem"' }) + h.button('Plan a date', { variant: 'ai', icon: 'reticle', attrs: 'data-al="plan" data-q="Plan a date with Alex this month"' })) +
      `<div class="pp-alex">` +
      h.panel('Coming up', '1 to book', ribbon, { status: 'you', cls: 'pp-coming', foot: h.button('Book a table', { variant: 'primary', size: 'sm', attrs: 'data-al="plan" data-q="Book a table for two on Saturday, Oct 24 at 7:30"' }) + `<span class="pp-c-note">Dinner on Sat, Oct 24 at 7:30 isn’t booked yet</span>` }) +
      `<div class="pp-a-main">` +
      h.panel('Date ideas', 'From what Alex likes', ideas, { status: 'none', cls: 'pp-ideas' }) +
      h.panel('Gift ideas', 'Birthday Jan 17', `<div class="rows">${gifts}</div>`, { status: 'none' }) +
      `</div><div class="pp-a-side">` +
      h.panel('Things to remember', '6 notes', `<dl class="pp-kvs">${remember}</dl>`, { status: 'none' }) +
      h.panel('Recent memories', `${st.memories.length} saved`, `<ol class="pp-mem">${mems}</ol>`, { status: 'none', cls: 'pp-mems',
        foot: st.memories.length > 3 ? h.button(memAll ? 'Show fewer' : `Show all ${st.memories.length}`, { variant: 'ghost', size: 'sm', attrs: 'data-al="memall"' }) : '' }) +
      `</div></div>`;
  }
  function alexMount(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-al]');
      if (!b) return;
      if (b.dataset.al === 'plan') H.openMiniChat({ title: 'Alex', context: 'Partner since June 2024. Likes live jazz, film photography, mystery novels, farmers markets. Oat flat white. Big presentation Nov 12.', anchor: b.closest('[data-ai]') || b, question: b.dataset.q });
      if (b.dataset.al === 'memall') { S().memAll = !S().memAll; H.rerender(); const n = document.querySelector('#main-scroll [data-al="memall"]'); if (n) n.focus(); }
      if (b.dataset.al === 'mem') {
        dialog('Add a memory', 'Saved to Alex’s page in your vault. Helios uses these for date and gift ideas.',
          field('When', `<input class="input" type="date" name="when" value="2026-10-20" max="2026-10-20">`) +
          field('What happened', `<input class="input" name="what" autocomplete="off" placeholder="Sunday pancakes, the new bakery">`) +
          field('Worth remembering', `<textarea class="input" name="note" placeholder="Optional"></textarea>`),
          'Add memory', (v) => {
            if (!v('what')) return 'Say what happened, like “Sunday pancakes”.';
            if (!/^\d{4}-\d{2}-\d{2}$/.test(v('when'))) return 'Pick a date.';
            S().memories.unshift([v('when'), v('what'), v('note')]);
            S().memories.sort((a, b2) => parse(b2[0]) - parse(a[0]));
            H.rerender();
            H.toast('Added a memory');
            return true;
          });
      }
    });
  }

  /* ---------- person-aware replies ----------
     The shell's H.compose answers every person with Marcus's canned reply. Until it builds person replies
     from the item's context, answer for the people on these pages from their own data; everything else
     goes to the shell unchanged. */
  const DRAFT = {
    marcus: 'Happy early birthday! Dinner Friday, or a run Saturday if you’d rather save the legs? Want to hear how the half training is going.',
    priya: 'How did the first application feel? Happy to read your statement of purpose whenever, and I still need to see those mugs.',
    jordan: 'Still so happy for you two. Can I call this week? I want the full proposal story, not the text version.',
    sam: 'Thursday lift still on? I’ll keep dinner plans off the table until after Dec 12.',
    taylor: 'Bouldering Saturday? I can bring the figure 3 changes so we can look before the symposium.',
    mom: 'Did the cabinets come in? Alex and I are planning on Thanksgiving. I’ll call Sunday as usual.',
    dad: 'How’s the tiling going? For Dec 6, mile 20 is the spot. Thanks for booking the hotel.',
    reyes: 'Thanks again for agreeing to the letter. I’ll send my resume and the Nov 1 deadline today.',
    chris: 'Thanks for reaching out. I’m free Tuesday or Thursday after 2 next week. Does either work for you?',
    elena: 'Congrats on the promotion! Recruiting season is starting. Would you be open to being a reference?'
  };
  /* item replies on Alex's page: [prepare, before and after, a better time] */
  const ALEX_ITEMS = {
    'Dinner with Alex': ['Nothing is booked yet. Osteria Nove has a table for two at 7:30, the room from your anniversary. I’d flag the cashew allergy in the booking note and pick up ranunculus on the way. Want me to book it?',
      'Saturday morning is your 19-mile long run, so keep the afternoon easy. Sunday is open for both of you.',
      'Sunday at 7:00 also works at Osteria Nove and gives your legs a day after the 19-miler. Want me to ask Alex which one?'],
    'Maya visits': ['Maya stays Nov 1 to 3. Alex mentioned the farmers market on Sunday morning. Want me to plan a dinner for three on Saturday?',
      'Your 20-mile long run is Oct 31, the day before she arrives, so make Saturday an easy recovery day.',
      'This is Maya’s plan, so the dates stay. I can draft a note to Alex about what the weekend should look like.'],
    'Alex’s big presentation': ['Keep Nov 11 quiet: pho from the place on 5th, extra basil, and no plans. Then celebrate on Fri, Nov 13 with the pasta class.',
      'Nov 11 is clear on your side. The pasta class on Fri, Nov 13 makes a good after.',
      'This date is Alex’s, so it stays. I can move anything of yours on Nov 11 to keep that night free.'],
    'Thanksgiving with Alex and your parents': ['Mom wants to confirm Alex is coming, and it’s at home only if the kitchen is done. Remind Mom about the cashew allergy for the stuffing and desserts.',
      'You travel on Nov 25. Your marathon taper starts the weekend before.',
      'Your family sets this one. I can ask Mom whether Friday would work if you need it.'],
    'Your marathon': ['Alex will be at mile 20 with your dad. Want me to send them both the course map and your pace chart for a 3:45 finish?',
      'Keep Saturday, Dec 5 quiet. A pasta dinner at home with Alex works well the night before.',
      'Race day is fixed. I can move the dinner the night before if it runs late.'],
    'Alex’s birthday': ['The Big Sur cabin is free Jan 16 to 18, and Priya can throw the pour-over set if you ask her by Nov 15. Want me to hold the cabin?',
      'Jan 16 to 18 is a long weekend for both of you, which is why the cabin fits.',
      'Want me to plan the celebration for the weekend before instead?']
  };
  function alexReply(q, title, ctx) {
    if (/book a table/i.test(q)) return 'Osteria Nove has a table for two at 7:30 on Saturday, the same room as your anniversary. I’ll flag the cashew allergy in the booking note. Want me to book it?';
    const m = q.match(/^plan this date:\s*(.+)$/i) || (/^plan it/i.test(q) && title && title !== 'Alex' ? [0, title] : null);
    if (m) return `${m[1]} works with Alex’s week. I’d keep Nov 11 free, since the presentation is Nov 12. Want me to put it on both calendars and handle tickets?`;
    if (/^(draft|write)\b/i.test(q)) return 'Here’s a first draft for Alex:\n\n“Saturday dinner at Osteria Nove, 7:30? I’ll book it if you’re in.”\n\nWant it warmer, shorter, or sent as is?';
    const it = ALEX_ITEMS[title];
    if (it) return /prep|prepare/i.test(q) ? it[0] : /before and after|right before/i.test(q) ? it[1] : /better time|reschedule|move/i.test(q) ? it[2] : it[0];
    if (title && title !== 'Alex') return `${title}. ${String(ctx || '').replace(/\s+/g, ' ').trim().replace(/([^.!?])$/, '$1.')} I’ll keep it on Alex’s page and use it for date and gift ideas. Want me to plan around it?`;
    return 'Two easy wins this month: live jazz at the Lantern Room on Thursday, and a pasta class on Fri, Nov 13 to celebrate the presentation. Saturday’s dinner still needs a table. Want me to start there?';
  }
  const baseCompose = H.compose;
  if (baseCompose) H.compose = function (prompt, context) {
    const t = context && (typeof context === 'string' ? context : context.title || context.label);
    const cx = context && typeof context === 'object' ? String(context.context || '') : '';
    const onAlex = H.current && /^romantic/.test(H.current.page || '');
    if (t === 'Alex' || (onAlex && /Alex/.test(`${t || ''} ${cx}`))) return alexReply(String(prompt || ''), t, cx);
    const p = t && people().find(x => x.name === t);
    if (!p) return baseCompose.apply(this, arguments);
    const q = String(prompt || '').toLowerCase(), d = since(p.last), fn = first(p);
    const open = p.bring.find(([, done]) => !done);
    const verb = p.verb === 'saw' ? 'saw' : p.verb === 'met' ? 'met with' : 'talked to';
    if (/^(draft|write)\b/.test(q)) return `Here’s a first draft for ${fn}:\n\n“${DRAFT[p.id] || `Hi ${fn}, it’s been a little while. Do you have time to catch up in the next couple of weeks?`}”\n\nWant it warmer, shorter, or sent as is?`;
    if (/when did|last (see|saw|talk|meet)/.test(q)) return `You last ${verb} ${fn} ${ago(d)}: ${p.lastWhat.toLowerCase()} on ${wmd(p.last)}. Your goal is ${CAD[p.cadence].toLowerCase()}, so ${d > p.cadence ? `that’s ${d - p.cadence} days past it.` : 'you’re inside it.'}`;
    if (/^find a time/.test(q)) return `Thursday after 7 and Sunday afternoon are both open on your calendar this week. Want me to text ${fn} asking which works, and hold both slots until you hear back?`;
    if (/^plan\b/.test(q)) return `Here’s a start for ${fn}. ${open ? open[0].replace(/([^.?!])$/, '$1.') + ' ' : ''}${p.next ? `Next up is ${p.next[0].toLowerCase()}, ${p.next[1].toLowerCase()}. ` : ''}Want me to find a time that fits your week and draft the invite?`;
    const u = p.updates[0];
    return `${u ? `Latest from ${fn} (${md(u[0])}): ${u[1].charAt(0).toLowerCase() + u[1].slice(1)}. ` : ''}${p.line} ${open ? `Next time, bring up: ${open[0].charAt(0).toLowerCase() + open[0].slice(1).replace(/[.?]$/, '')}.` : ''}`.trim();
  };

  /* other sections and the panel link to a person with data-person="id" on a link; select them before the page renders */
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-person], [data-nav][data-person]');
    const p = a && byId(a.getAttribute('data-person'));
    if (p) { S().sel[p.circle] = p.id; S().filter[p.circle] = 'All'; }
  }, true);

  const social = { render: socialView, mount: socialMount };
  const circle = { render: circleView, mount: wire };
  const alex = { render: alexView, mount: alexMount };
  H.addViews('pillars', {
    social,
    'social:Friendship': circle,
    'social:Family': circle,
    'social:Professional network': circle,
    'social:Mentorship': circle,
    romantic: alex,
    'romantic:Alex': alex
  });
})();
