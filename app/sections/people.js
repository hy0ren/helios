/* Helios section unit "people": Social and Romantic pillars.
   Pages: social, social:Friendship, social:Family, social:Professional network, social:Mentorship, romantic, romantic:Alex.
   Sample clock: Tuesday, October 20, 2026, 9:52 AM. Live (H.live): people come from the brain, today is today, and
   cadence, bring-up, log and circle changes go to PATCH /api/people/:id; nothing sample is shown. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;

  /* ---------- dates ---------- */
  /* live: read the clock on each use, so a window left open past midnight stays right */
  const today = () => H.live ? (d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))(new Date()) : Date.UTC(2026, 9, 20);
  const todayS = () => new Date(today()).toISOString().slice(0, 10);
  const DAY = 864e5;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  /* never contacted (live, fresh from Contacts) counts as infinitely long ago */
  const since = (s) => s ? Math.round((today() - parse(s)) / DAY) : Infinity;
  const utc = (s, o) => new Date(parse(s)).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
  const md = (s) => utc(s, { month: 'short', day: 'numeric' }), wmd = (s) => utc(s, { weekday: 'short', month: 'short', day: 'numeric' });
  const ago = (d) => d === Infinity ? 'no contact yet' : d === 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`;
  /* the next birthday as a date: fixtures store it that way; the brain stores MM-DD or YYYY-MM-DD (birth year) */
  const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  function nb(p) {
    if (!p.bday || !H.live) return p.bday || null;
    const [m, d] = p.bday.slice(-5).split('-'), y = +todayS().slice(0, 4);
    const at = (yy) => `${yy}-${m}-${m === '02' && d === '29' && !leap(yy) ? '28' : d}`;
    return parse(at(y)) >= today() ? at(y) : at(y + 1);
  }
  const turns = (p) => H.live ? (/^\d{4}-/.test(p.bday || '') ? +nb(p).slice(0, 4) - +p.bday.slice(0, 4) : 0) : p.turns;
  const until = (n) => n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 14 ? `in ${n} days` : `in ${Math.round(n / 7)} weeks`;
  const CAD = { 7: 'Every week', 14: 'Every 2 weeks', 21: 'Every 3 weeks', 30: 'Every month', 60: 'Every 2 months' };

  /* ---------- sample cast ---------- */
  const SEED = H.data.collection('people', H.fixtures.people);
  const GROUPS = { Friendship: ['College', 'Hometown', 'Gym crew', 'Research lab'], Family: ['Family'], 'Professional network': ['Professional network'], Mentorship: ['Mentorship'] };
  /* live: groups are whatever Contacts says the people in that circle belong to */
  const groupsOf = (c) => H.live ? [...new Set(people().filter(p => p.circle === c).flatMap(p => p.groups))].sort() : GROUPS[c] || [];
  const DEF_SEL = { Friendship: 'marcus', Family: 'mom', 'Professional network': 'chris', Mentorship: 'reyes' };

  function S() {
    if (!H.state.people) H.state.people = { list: SEED, sel: Object.assign({}, DEF_SEL), filter: {}, custom: [], memories: null };
    return H.state.people;
  }
  const people = () => S().list;
  H.data.live('people', people);
  H.people = { list: people, open(id) { const p = byId(id); if (!p) return; S().sel[p.circle] = id; H.navigate('pillars', 'social:' + p.circle); H.rerender(); } };
  const byId = (id) => people().find(p => p.id === id);
  const ratio = (p) => since(p.last) / p.cadence;
  /* live uses the briefing's rule (brain/src/social.ts rhythm): due at the goal, drifting at twice it */
  const status = (p) => { const r = ratio(p); return H.live ? (r >= 2 ? 'drift' : r >= 1 ? 'due' : 'ok') : (r > 1.3 ? 'drift' : r > 1 ? 'due' : 'ok'); };
  const first = (p) => p.name.startsWith('Dr.') ? 'Dr. ' + p.name.split(' ').pop() : p.name.split(' ')[0];
  const bdaySoon = (p) => p.bday && (parse(nb(p)) - today()) / DAY <= 7 && parse(nb(p)) >= today();
  const aiPerson = (p) => `${p.name}\n${p.groups.join(' and ')}. ${p.line} Last ${p.verb === 'saw' ? 'saw' : p.verb} ${ago(since(p.last))}${p.last ? ` (${p.lastWhat}, ${md(p.last)})` : ''}; wants to ${p.verb === 'saw' ? 'see' : 'talk'} ${CAD[p.cadence].toLowerCase()}.${p.bday ? ' Birthday ' + md(nb(p)) + '.' : ''}`;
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
    if (!p.last) return `<div class="pp-meter drift"><div class="pp-m-read"><b class="num">–</b><span>No contact with ${esc(first(p))} yet<em>Messages and hangouts show here once Helios sees them</em></span></div>
      <p class="pp-m-note">${CAD[p.cadence]} is the goal. <button type="button" class="pp-link" data-pp="goal" data-id="${p.id}">Change goal</button></p></div>`;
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
        <div class="pp-m-track meter"><i class="in" style="width:${pc(Math.min(d, t))}"></i>${over ? `<b class="over" style="left:${pc(t)};width:calc(${pc(d)} - ${pc(t)})"></b>` : ''}<s style="left:${pc(d)}"></s></div>
        <div class="pp-m-ticks">${ticks}</div>
      </div>
      <p class="pp-m-note">${note} <button type="button" class="pp-link" data-pp="goal" data-id="${p.id}">Change goal</button></p>
    </div>`;
  }

  /* ---------- dossier: one display per person, sections divided by lines ---------- */
  function dossier(p) {
    const st = status(p);
    const personal = p.circle === 'Friendship' || p.circle === 'Family';
    /* facts are [label, value, sub] in one row under the meter, not big numbers in a side column */
    const facts = [];
    if (p.bday) facts.push(['Birthday', wmd(nb(p)), bdaySoon(p) ? `<span class="ember">In ${(parse(nb(p)) - today()) / DAY} days</span>${turns(p) ? `, turns ${turns(p)}` : ''}` : `${Math.round((parse(nb(p)) - today()) / DAY / 7)} weeks out${turns(p) ? `, turns ${turns(p)}` : ''}`]);
    else if (p.fact) facts.push([esc(p.fact[1]), esc(p.fact[0]), esc(p.fact[2])]);
    else if (!personal) facts.push(['Your goal', CAD[p.cadence], '']);
    else facts.push(['Birthday', '<span class="faint">Not saved</span>', `<button type="button" class="pp-link" data-pp="bday" data-id="${p.id}">Add birthday</button>`]);
    if (p.next) facts.push([esc(p.next[1]), esc(p.next[0]), `<span class="ember">${esc(p.next[2])}</span>`]);
    /* the meta line: relation and groups as plain words, then the status word only when it isn't nominal */
    const words = [p.relation, ...p.groups].filter(Boolean).map(esc).join(', ');
    const stWord = { drift: 'Drifting', due: 'Due', ok: '' }[st];
    const upd = p.updates.length ? `<ol class="pp-tl">${p.updates.map(([d, t]) =>
      `<li tabindex="0"${h.ai(`${first(p)}: ${t}\nLife update, ${md(d)}, ${d.slice(0, 4)}`, '', 'Bring it up next time|Draft a reply')}><time class="num">${md(d)}</time><span>${esc(t)}</span></li>`).join('')}</ol>`
      : h.empty(`Nothing new from ${esc(first(p))} yet. Updates you mention to Helios land here.`);
    const log = `<table class="table pp-log"><thead><tr><th>Date</th><th>What</th><th>Where or how</th></tr></thead><tbody>${p.log.map(([d, w, at]) =>
      `<tr tabindex="0"${h.ai(`${w} with ${p.name}\n${wmd(d)}, ${at}`, '', 'Log another like this|Plan the next one')}><td class="pp-d nw">${md(d)}</td><td>${esc(w)}</td><td class="muted">${esc(at)}</td></tr>`).join('')}</tbody></table>`;
    const thisYear = p.log.filter(([d]) => d.startsWith(todayS().slice(0, 4))).length;
    return `<section class="mfd pp-dossier" data-s="none" data-id="${p.id}" tabindex="0"${h.ai(aiPerson(p), 'person', p.circle === 'Friendship' && bdaySoon(p) ? 'Plan his birthday' : '')} aria-label="${esc(p.name)}">
      <header class="pp-who">
        ${h.avatar(p.ini, '', 'lg')}
        <div class="pp-who-t">
          <h2>${esc(p.name)}</h2>
          <div class="pp-meta">${words ? `<span>${words}</span>` : ''}${stWord ? `<span class="pp-st ${st}">${stWord}</span>` : ''}<button type="button" class="pp-link" data-pp="rel" data-id="${p.id}">${p.relation ? 'Change' : 'How you know them'}</button></div>
        </div>
        <div class="pp-who-acts">
          ${h.button('Draft a text', { variant: 'quiet', attrs: `data-pp="text" data-id="${p.id}"` })}
          ${h.button('Plan something', { variant: 'ghost', attrs: `data-pp="plan" data-id="${p.id}"` })}
          ${H.live ? h.button('Delete', { variant: 'ghost', attrs: `data-pp="delete" data-id="${p.id}"` }) : ''}
        </div>
      </header>
      <p class="pp-line">${esc(p.line)}</p>
      ${meter(p)}
      <dl class="pp-facts">${facts.map(([l, v, s]) => `<div class="pp-fact"><dt>${l}</dt><dd>${v}</dd>${s ? `<em>${s}</em>` : ''}</div>`).join('')}</dl>
      <div class="pp-block"><h3>Bring up next time</h3>${p.bring.length ? h.checklist(p.bring.map(([t, done]) => [esc(t), done, `Bring up with ${p.name}: ${t}`])) : h.empty(`Nothing saved yet. Tell Helios what to ask ${esc(first(p))} next time.`)}</div>
      <div class="pp-block"><h3>Life updates</h3>${upd}</div>
      <div class="pp-block pp-logwrap"><h3>${lv(p.circle).table} <span class="ro">${thisYear} this year</span></h3>${log}</div>
    </section>`;
  }

  /* ---------- roster ---------- */
  function rosterRow(p, sel) {
    const st = status(p), d = since(p.last);
    const trail = st === 'ok' ? `<span class="badge sm num pp-days">${d}d</span>` : STATUS_PILL[st]();
    const meta = bdaySoon(p) ? `Birthday ${utc(nb(p), { weekday: 'long' })}` : cap(ago(d));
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
    d.innerHTML = `<form novalidate><h2>${esc(title)}</h2>${text ? `<p class="dlg-text">${esc(text)}</p>` : ''}<div class="dlg-fields">${fields}</div>` +
      `<p class="field error" role="alert" hidden></p><div class="dlg-foot"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">${esc(submit)}</button></div></form>`;
    document.body.appendChild(d);
    const back = document.activeElement, form = d.querySelector('form'), err = d.querySelector('.error');
    d.addEventListener('close', () => { d.remove(); if (back && back.isConnected) back.focus(); });
    d.addEventListener('click', (e) => { if (e.target.closest('[data-cancel], a[data-person]')) d.close(); });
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
  /* live: Daniel's fields go to the brain, which writes the note; the brain's record replaces the row */
  async function save(p, patch, done) {
    try { Object.assign(p, await H.call('PATCH', '/api/people/' + encodeURIComponent(p.id), patch)); H.toast(done); }
    catch (e) { H.toast(`Couldn’t save: ${e.message}`); }
    H.rerender();
  }
  const fromContacts = (what) => { H.toast(`${what} in Contacts. Helios picks it up on the next sync.`); return true; };

  function logHangout(preId, circle) {
    const L = lv(circle);
    const opts = people().map(p => `<option value="${p.id}"${p.id === preId ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    dialog(L.btn, 'Helios updates when you last connected and adds it to their log.',
      field('Who', `<select class="input" name="who">${opts}</select>`) +
      field('When', `<input class="input" type="date" name="when" value="${todayS()}" max="${todayS()}">`) +
      field('What you did', `<input class="input" name="what" autocomplete="off" placeholder="${L.ph}">`) +
      field('Where or how', `<input class="input" name="where" autocomplete="off" placeholder="Optional">`),
      `Log ${L.noun}`, (v) => {
        const p = byId(v('who'));
        if (!p) return 'Pick who you saw.';
        if (!v('what')) return 'Say what you did, like “Coffee”.';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v('when')) || parse(v('when')) > today()) return 'Pick a date on or before today.';
        if (H.live) { save(p, { log: [[v('when'), v('what'), v('where') || 'Not noted'], ...p.log].sort((a, b) => parse(b[0]) - parse(a[0])) }, `Logged a ${L.noun} with ${p.name}`); return true; }
        p.log.unshift([v('when'), v('what'), v('where') || 'Not noted']);
        p.log.sort((a, b) => parse(b[0]) - parse(a[0]));
        if (parse(v('when')) >= parse(p.last)) { p.last = v('when'); p.lastWhat = v('what'); }
        H.rerender();
        H.toast(`Logged a ${L.noun} with ${p.name}`);
        return true;
      });
  }
  /* Contacts owns live groups; mock groups stay in the prototype session. */
  function newGroup() {
    if (H.live) {
      dialog('Manage groups in Contacts', 'Open Contacts on your Mac, create or edit a list, and add its members. Helios shows Contacts lists as groups after the next Contacts sync.', '', 'Done', () => true);
      return;
    }
    dialog('New group', 'Groups filter your people, like College or Gym crew. Add people to it from their profile.',
      field('Name', `<input class="input" name="name" autocomplete="off" placeholder="Run club, Book club">`),
      'Add group', (v) => {
        const n = v('name');
        if (!n) return 'Give the group a name.';
        const all = Object.keys(GROUPS).flatMap(groupsOf).concat(S().custom);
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
        if (H.live) return fromContacts(`Add ${p.name}’s birthday`);
        const [, m, d] = v('d').split('-');
        const y = Date.UTC(2026, m - 1, d) >= today() ? 2026 : 2027;
        p.bday = `${y}-${m}-${d}`;
        H.rerender();
        H.toast(`Saved ${p.name}’s birthday`);
        return true;
      });
  }

  const cadOpts = (cur) => Object.entries(CAD).map(([d, l]) => `<option value="${d}"${+d === cur ? ' selected' : ''}>${l}</option>`).join('');
  function goal(p) {
    dialog(`Change ${first(p)}’s goal`, `Helios nudges you once you pass it, and marks them drifting ${H.live ? 'at twice' : 'a third past'} it.`,
      field(`How often you want to ${p.verb === 'saw' ? 'see' : p.verb === 'met' ? 'meet' : 'talk to'} ${esc(first(p))}`, `<select class="input" name="cad">${cadOpts(p.cadence)}</select>`),
      'Change goal', (v) => {
        if (H.live) { save(p, { cadence: +v('cad') }, `Changed ${first(p)}’s goal to ${CAD[+v('cad')].toLowerCase()}`); return true; }
        p.cadence = +v('cad');
        H.rerender();
        H.toast(`Changed ${first(p)}’s goal to ${CAD[p.cadence].toLowerCase()}`);
        return true;
      });
  }
  /* ---------- adding people and their relationship ----------
     Daniel adds people himself (and partners from the sidebar's Romantic, right-click). A name already in People is
     that person: they move into the circle. Hangouts on the calendar with them log themselves (brain: people.ts). */
  const ADD = { Friendship: 'Add a friend', Family: 'Add a family member', 'Professional network': 'Add to your network', Mentorship: 'Add a mentor', Romantic: 'Add romantic partner' };
  const REL = {
    Friendship: ['Best friend', 'Close friend', 'Friend', 'College friend', 'Childhood friend', 'Roommate'],
    Family: ['Mother', 'Father', 'Sister', 'Brother', 'Grandmother', 'Grandfather', 'Aunt', 'Uncle', 'Cousin', 'Son', 'Daughter', 'In-law'],
    'Professional network': ['Coworker', 'Manager', 'Recruiter', 'Classmate', 'Client', 'Collaborator'],
    Mentorship: ['Mentor', 'Mentee', 'Advisor', 'Coach', 'Professor'],
    Romantic: ['Partner', 'Girlfriend', 'Boyfriend', 'Fiancée', 'Fiancé', 'Wife', 'Husband']
  };
  const relField = (circle, cur) => field('Relationship', `<input class="input" name="relation" list="pp-rel" autocomplete="off" maxlength="40" placeholder="${esc(REL[circle][0])}"${cur ? ` value="${esc(cur)}"` : ''}><datalist id="pp-rel">${REL[circle].map(r => `<option value="${esc(r)}">`).join('')}</datalist>`, 'Pick one or type your own.');
  function addPerson(circle) {
    const romantic = circle === 'Romantic', month = todayS().slice(0, 7);
    dialog(ADD[circle], romantic ? 'Helios builds their page from your notes and calendar. Someone already in People becomes your partner.'
      : `Someone already in People moves into ${circle}. Hangouts on your calendar with them log themselves.`,
      field('Name', `<input class="input" name="name" list="pp-known" autocomplete="off" maxlength="100"><datalist id="pp-known">${people().map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>`) +
      relField(circle) +
      (romantic ? field('Together since', `<input class="input" type="month" name="since" max="${month}">`, 'Optional.')
        : field('How often you want to connect', `<select class="input" name="cad">${cadOpts(circle === 'Family' ? 14 : 30)}</select>`)) +
      field('Birthday', `<input class="input" type="date" name="bday" max="${todayS()}">`, 'Optional. Contacts keeps the birthday of anyone from Contacts.') +
      field('Email', `<input class="input" type="email" name="email" autocomplete="off">`, 'Optional. Lets Helios spot them in calendar invites.'),
      'Add', (v) => {
        const name = v('name');
        if (!name) return 'Give their name.';
        if (v('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('email'))) return 'That email doesn’t look right.';
        if (H.live) {
          const body = { name, circle, ...(v('relation') ? { relation: v('relation') } : {}), ...(romantic ? (v('since') ? { since: v('since') } : {}) : { cadence: +v('cad') }),
            ...(v('bday') ? { bday: v('bday') } : {}), ...(v('email') ? { email: v('email') } : {}) };
          H.call('POST', '/api/people', body).then(rec => {
            H.toast(`Added ${rec.name}`);
            if (romantic) H.navigate('pillars', 'romantic:' + rec.id); else { S().sel[circle] = rec.id; S().filter[circle] = 'All'; H.navigate('pillars', 'social:' + circle); }
          }, e => H.toast(`Couldn’t add ${name}: ${e.message}`));
          return true;
        }
        const id = 'person-' + crypto.randomUUID(), when = todayS();
        people().push({ id, name, ini: name.replace(/^Dr\.\s*/, '').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(), circle, groups: [circle], verb: circle === 'Mentorship' ? 'met' : 'talked',
          relation: v('relation'), line: 'Added by you.', last: when, lastWhat: 'Added', cadence: romantic ? 7 : +v('cad'), bday: v('bday') || null, bring: [], updates: [], log: [], romantic });
        H.data.touch('people', people().find(p => p.id === id));
        S().sel[circle] = id;
        if (!romantic) H.navigate('pillars', 'social:' + circle); else H.rerender();
        H.toast(`Added ${name}`);
        return true;
      });
  }
  function relation(p) {
    dialog(`How you know ${first(p)}`, 'Shown on their profile and used when Helios suggests plans.', relField(p.circle, p.relation),
      'Save', (v) => {
        if (H.live) { save(p, { relation: v('relation') }, v('relation') ? `${first(p)}: ${v('relation')}` : `Cleared ${first(p)}’s relationship`); return true; }
        p.relation = v('relation'); H.rerender(); return true;
      });
  }
  /* the sidebar: right-click a circle or Romantic to add someone; Romantic lists the partners in the vault */
  const pillarsTree = () => H.sections.find(s => s.id === 'pillars').tree;
  pillarsTree().find(n => n.id === 'romantic').actions = [ADD.Romantic];
  pillarsTree().find(n => n.id === 'social').kids.forEach(k => { k.actions = [ADD[k.label]]; });
  H.menuActions = Object.assign(H.menuActions || {}, Object.fromEntries(Object.entries(ADD).map(([c, l]) => [l, () => addPerson(c)])));
  function syncPartners() {
    if (!H.live) return;
    const node = pillarsTree().find(n => n.id === 'romantic');
    const kids = H.data.list('people').filter(p => p.romantic).map(p => ({ id: 'romantic:' + p.id, label: p.name, actions: [ADD.Romantic] }));
    if (JSON.stringify(kids) === JSON.stringify(node.kids)) return;
    node.kids = kids;
    if (H.current.section === 'pillars') H.buildTree();
  }
  H.on('start', syncPartners);
  H.on('data', ({ type }) => { if (type === 'people') syncPartners(); });

  /* ---------- shared click handling ---------- */
  const refocus = (sel) => { const n = document.querySelector('#main-scroll ' + sel); if (n) n.focus(); };
  function wire(el, ctx) {
    el.addEventListener('pillar:select', (e) => {
      if (e.detail.action !== 'contact-profile') return;
      const p = byId(e.detail.id);
      if (!p || p.circle !== ctx.sub) return;
      S().sel[ctx.sub] = p.id;
      H.rerender();
      refocus(`[data-pillar-point="${CSS.escape(p.id)}"]`);
    });
    el.addEventListener('change', (e) => {
      const filt = e.target.closest('select[data-pp-filter]');
      if (filt) { S().filter[ctx.sub] = filt.value; H.rerender(); refocus('select[data-pp-filter]'); return; }
      const box = e.target.closest('.pp-dossier .check input'), card = box && box.closest('.pp-dossier'), p = card && byId(card.dataset.id);
      if (!p || !H.live) return;
      const i = [...card.querySelectorAll('.check input')].indexOf(box);
      save(p, { bring: p.bring.map((b, j) => j === i ? [b[0], box.checked] : b) }, box.checked ? 'Marked as brought up' : 'Back on the list');
    });
    el.addEventListener('click', (e) => {
      const scope = e.target.closest('[data-contact-scope]');
      if (scope) {
        S().contactScope = scope.dataset.contactScope;
        H.rerender();
        return;
      }
      const b = e.target.closest('[data-pp]');
      if (!b) return;
      const a = b.dataset.pp, p = b.dataset.id ? byId(b.dataset.id) : null;
      const card = el.querySelector('.pp-dossier');
      if (a === 'sel') { S().sel[ctx.sub] = p.id; H.rerender(); refocus(`[data-pp="sel"][data-id="${p.id}"]`); }
      else if (a === 'chip') { S().filter[ctx.sub] = b.dataset.v; H.rerender(); refocus(`[data-pp="chip"][data-v="${CSS.escape(b.dataset.v)}"]`); }
      else if (a === 'log') logHangout(b.dataset.id || (S().sel[ctx.sub] || ''), ctx.sub);
      else if (a === 'group') newGroup();
      else if (a === 'delete') H.openDialog({ title: `Delete ${p.name}?`, text: 'They leave Helios and won’t be imported from Contacts again. It moves to Trash in Command center, so you can still restore them.', fields: '', submit: 'Delete', onSubmit() { H.call('DELETE', '/api/people/' + encodeURIComponent(p.id)).then(() => { delete S().sel[ctx.sub]; H.toast(`Deleted ${p.name}`); }, e => H.toast(e.message)); return true; } });
      else if (a === 'bday') birthday(p);
      else if (a === 'goal') goal(p);
      else if (a === 'add') addPerson(ctx.sub);
      else if (a === 'rel') relation(p);
      else if (a === 'plan') H.openMiniChat({ anchor: card && card.contains(b) ? card : b.closest('[data-ai]') || b, question: b.dataset.q || `Plan something with ${p.name}` });
      else if (a === 'text') H.openMiniChat({ anchor: card && card.contains(b) ? card : b.closest('[data-ai]') || b, question: `Draft a text to ${p.name}` });
      else if (a === 'nav' && H.live) {
        const members = people().filter(p => p.groups.includes(b.dataset.g));
        dialog(b.dataset.g, `${members.length} people across all circles. Group membership is managed in Contacts.`,
          `<div class="rows">${members.map(p => `<a class="row" href="#/pillars/${encodeURIComponent('social:' + p.circle)}" data-person="${esc(p.id)}"><span class="row-main"><span class="row-title">${esc(p.name)}</span><span class="row-meta">${esc(p.circle)}</span></span></a>`).join('')}</div>`, 'Done', () => true);
      }
      else if (a === 'nav') { const c = b.dataset.page.slice(7); if (groupsOf(c).length > 1) S().filter[c] = b.dataset.g; H.navigate('pillars', b.dataset.page); }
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
    const groups = groupsOf(c).concat(!H.live && c === 'Friendship' ? st.custom : []);
    const f = groups.length > 1 ? (st.filter[c] || 'All') : 'All';
    const shown = (f === 'All' ? inCircle : f === 'Drifting' ? inCircle.filter(p => status(p) === 'drift') : inCircle.filter(p => p.groups.includes(f)))
      .slice().sort((a, b) => ratio(b) - ratio(a));
    let sel = st.sel[c];
    if (!shown.some(p => p.id === sel)) sel = shown.length ? shown[0].id : null;
    const drifting = inCircle.filter(p => status(p) === 'drift').length;
    const count = `${inCircle.length} ${inCircle.length === 1 ? 'person' : 'people'}`;
    const detail = sel ? dossier(byId(sel)) : h.panel('', '', h.empty('Pick a person to see their profile.'), { status: 'none' });
    /* hangouts come from the calendar on their own; logging by hand is there for what the calendar never saw */
    const head = h.pageHead(esc(c), (!H.live && SUBLINE[c]) || `${count} in ${esc(c)}. Hangouts on your calendar log themselves.`,
      h.button(lv(c).btn, { variant: 'quiet', attrs: `data-pp="log" data-id="${sel || ''}"` }) +
      h.button(ADD[c], { variant: 'primary', icon: 'plus', attrs: 'data-pp="add"' }));
    const rhythm = contactPlot(shown, c, sel);
    if (!inCircle.length) return head + rhythm + h.panel('', '', h.empty(`No one in ${esc(c)} yet. Add someone, or move them here from another circle.`, `<button type="button" class="btn sm" data-pp="add">${ADD[c]}</button>`), { status: 'none' });
    if (inCircle.length === 1) return head + rhythm + detail;
    /* one-group circles (Family, Mentorship, Network) get no filter; friend groups get one select, not a wall of chips */
    const single = groups.length <= 1;
    const opts = [['All', inCircle.length], ...groups.map(g => [g, inCircle.filter(p => p.groups.includes(g)).length]), ...(drifting ? [['Drifting', drifting]] : [])];
    const filter = single ? '' : `<select class="input pp-filter" data-pp-filter aria-label="Show people in">${opts.map(([v, n]) => `<option value="${esc(v)}"${f === v ? ' selected' : ''}>${esc(v)} (${n})</option>`).join('')}</select>` +
      h.button(H.live ? 'Manage groups' : 'New group', { variant: 'ghost', attrs: 'data-pp="group"' });
    const empty = f === 'Drifting' ? h.empty('Nobody is drifting. Everyone here is inside the rhythm you set.', `<button type="button" class="btn sm" data-pp="chip" data-v="All">Show everyone</button>`)
      : h.empty(H.live ? `No one is in ${esc(f)}. Manage this group’s members in Contacts, then let Helios sync.` : `No one is in ${esc(f)} yet. Open a person and add the group to their profile, or log a hangout with someone new.`, `<button type="button" class="btn sm" data-pp="chip" data-v="All">Show everyone</button>`);
    const roster = h.group(esc(c === 'Friendship' ? 'Friends' : c),
      shown.length ? `<div class="rows">${shown.map(p => rosterRow(p, sel)).join('')}</div>` : empty,
      { sub: f === 'All' ? count : `${shown.length} of ${inCircle.length}`, actions: filter });
    return head + `<div class="pillar-circle"><div>${rhythm}${roster}</div>${detail}</div>`;
  }

  /* ---------- Social overview ---------- */
  function contactPlot(list, circle, selectedId) {
    const scope = circle ? 'all' : S().contactScope || 'all';
    const waiting = list.filter(p => status(p) !== 'ok');
    const shown = scope === 'due' ? waiting : list;
    const controls = !circle && list.length ? `<div class="pillar-plot-ranges" role="group" aria-label="Show contacts">${[['all', 'All'], ['due', `Due (${waiting.length})`]].map(([key, label]) =>
      `<ui-button>${h.button(label, { size: 'sm', variant: 'ghost', attrs: `data-contact-scope="${key}" aria-pressed="${scope === key}"` })}</ui-button>`).join('')}</div>` : '';
    const points = shown.slice().sort((a, b) => ratio(b) - ratio(a)).slice(0, 8).map(p => {
      const days = p.last ? Math.max(0, since(p.last)) : null;
      return {
        id: p.id, label: p.name, value: days, goal: p.cadence, compact: days == null ? '—' : `${days}d`,
        reading: days == null ? 'No contact yet' : days === 0 ? 'Connected today' : `${days} ${days === 1 ? 'day' : 'days'} since contact`,
        detail: `${p.circle} · ${CAD[p.cadence]}${p.last && p.lastWhat ? ' · ' + p.lastWhat : ''}`,
        action: circle ? 'contact-profile' : '',
        body: !circle ? `<a href="#/pillars/${encodeURIComponent('social:' + p.circle)}" data-person="${esc(p.id)}">Open profile</a>` : ''
      };
    });
    return H.pillarPlot.plot({ id: 'contact-cadence', title: 'Contact cadence', kind: 'horizontal', points,
      max: Math.max(0, ...points.map(p => p.goal)), initial: selectedId || points[0]?.id, controlled: Boolean(circle), controls,
      note: 'The line on each bar marks that person’s contact goal.',
      empty: scope === 'due' ? 'Everyone is inside their contact goal.' : 'Add someone to track when you last connected.' });
  }
  function socialView() {
    const L = people();
    const drift = L.filter(p => status(p) === 'drift').sort((a, b) => ratio(b) - ratio(a));
    const nudge = {
      jordan: 'You’ve only texted since the engagement. A call this week would mean more than another text.',
      marcus: 'His birthday on Friday is the easy opening, and he moves to Austin in January.'
    };
    const driftBody = drift.map(p => `<div class="item" tabindex="0"${h.ai(aiPerson(p), 'person')}>
        <div class="pp-d-top">${h.avatar(p.ini)}<div><div class="t">${esc(p.name)}</div><div class="s">${p.last ? `${esc(p.lastWhat)}, ${ago(since(p.last))}` : 'No contact yet'}</div></div></div>
        <p class="pp-d-why">${nudge[p.id] || ''}</p>
        <div class="pp-d-acts">${p.id === 'jordan'
          ? h.button('Find a time to call', { variant: 'ghost', size: 'sm', attrs: `data-pp="plan" data-id="jordan" data-q="Find a time to call Jordan this week"` })
          : h.button('Plan something', { variant: 'ghost', size: 'sm', attrs: `data-pp="plan" data-id="${p.id}"` })}</div></div>`).join('');
    const soon = L.filter(p => p.bday && parse(nb(p)) - today() <= 60 * DAY).sort((a, b) => parse(nb(a)) - parse(nb(b)));
    const liveUp = soon.map(p => `<div class="ev" tabindex="0"${h.ai(`${p.name}’s birthday\n${wmd(nb(p))}${turns(p) ? `, turns ${turns(p)}` : ''}.`, 'event')}><time>${md(nb(p))}</time><div><div class="t">${esc(first(p))}’s birthday</div><div class="s">${turns(p) ? `Turns ${turns(p)}, ` : ''}${until(-since(nb(p)))}</div></div></div>`).join('');
    const up = H.live ? liveUp : [
      ['10:00', 'Research sync with <span class="nw">Dr. Ana Reyes</span>', 'Lab 214, <em>in 8 min</em>', 'Research sync with Dr. Ana Reyes\nToday 10:00 in Lab 214. Ask about the recommendation letter.', true],
      ['Oct 23', 'Marcus turns 24', 'Friday, nothing planned yet', 'Marcus Lee’s birthday\nFriday, Oct 23. He turns 24. Nothing planned yet.'],
      ['Oct 27', 'Intro call with <span class="nw">Chris Novak</span>', '<em>Send him your times</em>', 'Intro call with Chris Novak\nRecruiter at Kestrel Partners; asked for times next week.'],
      ['Nov 15', 'Paper draft due to <span class="nw">Dr. Reyes</span>', 'Results and discussion still open', 'Paper draft due Nov 15\nFor Dr. Ana Reyes. Results and discussion still open.'],
      ['Nov 26', 'Thanksgiving with Mom and Dad', 'Alex is coming; kitchen permitting', 'Thanksgiving with Mom and Dad\nNov 26. Alex is coming. At home if the kitchen is done, Aunt Carol’s if not.']
    ].map(([t, a, s, d, next]) => `<div class="ev${next ? ' next' : ''}" tabindex="0"${h.ai(d, 'event')}><time>${t}</time><div><div class="t">${a}</div><div class="s">${s}</div></div></div>`).join('');
    const news = L.flatMap(p => p.updates.map(([d, t]) => ({ p, d, t }))).sort((a, b) => parse(b.d) - parse(a.d)).slice(0, 6)
      .map(({ p, d, t }) => `<div class="pp-f" tabindex="0"${h.ai(`${first(p)}: ${t}\nLife update, ${md(d)}, ${d.slice(0, 4)}`, '', 'Bring it up next time|Draft a reply')}><time class="num">${md(d)}</time><div><b>${esc(first(p))}</b> ${esc(t.charAt(0).toLowerCase() + t.slice(1))}</div></div>`).join('');
    const gl = Object.keys(GROUPS).flatMap(c => groupsOf(c).map(g => [c, g])).filter(([, g], i, a) => a.findIndex(x => x[1] === g) === i).concat(H.live ? [] : S().custom.map(g => ['Friendship', g]));
    const groups = gl.map(([c, g]) => {
      const m = L.filter(p => p.groups.includes(g));
      return `<button type="button" class="row" data-pp="nav" data-page="social:${esc(c)}" data-g="${esc(g)}"${h.ai(`${g} group\n${m.length ? m.map(p => p.name).join(', ') : 'No one in it yet'}`, '')}>
        <span class="row-main"><span class="row-title">${esc(g)}</span><span class="row-meta">${m.length ? m.map(p => esc(first(p))).join(', ') : 'No one yet. Add people from a profile'}</span></span>
        <span class="row-trail num">${m.length}</span></button>`;
    }).join('');
    const driftLine = drift.length ? `${numw(drift.length)} ${drift.length === 1 ? 'friend is' : 'friends are'} drifting` : 'Nobody is drifting';
    const next = soon.find(bdaySoon), WDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const bdayLine = !H.live ? ', and Marcus’s birthday is Friday' : next ? `, and ${first(next)}’s birthday is ${since(nb(next)) === 0 ? 'today' : WDAY[new Date(parse(nb(next))).getUTCDay()]}` : '';
    return h.pageHead('Social', `${L.length} ${L.length === 1 ? 'person' : 'people'} across ${numw(gl.length).toLowerCase()} ${gl.length === 1 ? 'group' : 'groups'}. ${driftLine}${bdayLine}.`,
      h.button(H.live ? 'Manage groups' : 'New group', { variant: 'quiet', attrs: 'data-pp="group"' }) + h.button('Log a hangout', { variant: 'quiet', attrs: `data-pp="log" data-id="${H.live ? '' : 'marcus'}"` })) +
      `<div class="pp-ov"><div class="pp-ov-main">${contactPlot(L)}<div class="pp-ov-pair">` +
      h.panel('Coming up', H.live ? `${soon.length} ${soon.length === 1 ? 'date' : 'dates'}` : '5 dates', up || h.empty('No birthdays in the next two months.'), { cls: 'pp-up' }) +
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
  function journal(items) {
    const { plot, dateText } = H.pillarPlot;
    const shown = Boolean(S().journalExpanded?.[H.current.page]);
    const points = (shown ? items : items.slice(0, 6)).map(i => ({
      id: i.id, label: i.title, value: 1, reading: dateText(i.date, { month: 'short', day: 'numeric', year: 'numeric' }),
      compact: dateText(i.date), detail: i.note
    }));
    return `<div class="pillar-journal">${plot({ id: 'shared-memories', title: 'Shared memories', kind: 'timeline',
      points, initial: points[0]?.id, empty: 'Add a memory to start your timeline.',
      actions: items.length <= 6 ? '' : `<ui-button>${h.button(shown ? 'Show fewer' : `Show all ${items.length} recent memories`,
        { size: 'sm', variant: 'ghost', attrs: `data-al="journal-toggle" aria-expanded="${shown}"` })}</ui-button>` })}
      <img src="icons/pillars/romantic.jpg" alt="" width="500" height="400" decoding="async"></div>`;
  }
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
      h.button('Add a memory', { variant: 'quiet', icon: 'plus', attrs: 'data-al="mem"' }) + h.button('Plan a date', { variant: 'ghost', attrs: 'data-al="plan" data-q="Plan a date with Alex this month"' })) +
      journal(st.memories.map(([date, title, note], i) => ({ id: String(i), date, title, note }))) +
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
  /* Invalidate on actual source changes, never on collection loading/rerender events. */
  let romanticRefreshTimer;
  function invalidateRomantic(defer = false) {
    const st = S(); st.romGeneration = (st.romGeneration || 0) + 1;
    st.romLoaded = false; st.romLoading = false; st.romErr = ''; st.romRefreshing = defer;
    clearTimeout(romanticRefreshTimer);
    const render = () => { st.romRefreshing = false; if (/^romantic/.test(H.current.page || '')) H.rerender(); };
    if (defer) romanticRefreshTimer = setTimeout(render, 50); else render();
  }
  H.on('source', ({ type }) => { if (['notes', 'people', 'reconnect'].includes(type)) invalidateRomantic(true); });
  /* the partner on this page: romantic:<person id>, or the first partner on plain Romantic */
  const partnerId = () => { const id = String(H.current.page || '').split(':')[1]; return id && H.data.list('people').some(p => p.romantic && p.id === id) ? id : ''; };
  function alexLive() {
    const st = S(), pid = partnerId();
    if (st.romFor !== pid) { st.romFor = pid; invalidateRomantic(); }
    if (!st.romRefreshing && !st.romLoaded && !st.romLoading && !st.romErr) {
      const generation = st.romGeneration;
      st.romLoading = true;
      H.call('GET', '/api/romantic' + (pid ? '?person=' + encodeURIComponent(pid) : '')).then(v => {
        if (generation !== st.romGeneration) return;
        st.rom = v; st.romLoaded = true; st.romErr = '';
      }, e => { if (generation === st.romGeneration) st.romErr = e.message; }).finally(() => {
        if (generation !== st.romGeneration) return;
        st.romLoading = false; if (/^romantic/.test(H.current.page || '')) H.rerender();
      });
    }
    if (st.romErr) return h.pageHead('Romantic', `Couldn’t load this page: ${esc(st.romErr)}`,
      h.button('Retry', { attrs: 'data-al="retry"' }));
    const r = st.rom;
    if (!st.romLoaded || !r) return h.skeleton('Romantic');
    if (!r.person) return h.pageHead('Romantic', 'No partner here yet.', h.button(ADD.Romantic, { variant: 'primary', icon: 'plus', attrs: 'data-al="add"' })) +
      journal([]) + h.panel('', '', h.empty('Add your partner, or right-click Romantic in the sidebar. Their page fills in from your notes and calendar.'), { status: 'none' });
    const name = r.person.name, fn = esc(name.split(/\s+/)[0]), [y, m] = String(r.since || '').split('-').map(Number);
    const line = r.since ? `Together since ${utc(`${y}-${m}-1`, { month: 'long', year: 'numeric' })}, ${esc(r.together)}.` : `Add <code>since: YYYY-MM</code> to ${fn}’s note to count your time together.`;
    const up = r.upcoming[0];
    const list = (items, empty) => items.length ? `<div class="rows">${items.map(i => `<div class="row" tabindex="0"${h.ai(i.title + (i.date ? '\n' + wmd(i.date) : ''), i.date ? 'event' : '')}>
        <span class="row-main"><span class="row-title">${esc(i.title)}</span></span>${i.date ? `<span class="row-trail">${md(i.date)}</span>` : ''}</div>`).join('')}</div>` : h.empty(empty);
    const kind = (k) => `Add a note to Pillars/Romantic with <code>kind: ${k}</code>.`;
    return h.pageHead(h.token(esc(name), { ai: `${name}\n${line.replace(/<[^>]+>/g, '')}`, kind: 'person' }), line + (up ? ` Next up: ${esc(up.title)}, ${md(up.date)}.` : ''),
      `<ui-button>${h.button('Add a memory', { variant: 'primary', icon: 'plus', attrs: 'data-al="journal-memory"' })}</ui-button>` +
      h.button('Plan a date', { variant: 'ghost', attrs: `data-al="plan" data-q="${esc(`Plan a date with ${name} this month`)}"` })) +
      journal(r.memories || []) +
      `<div class="pp-alex">` +
      h.panel('Coming up', 'Next 30 days', list(r.upcoming, 'Nothing dated in the next 30 days.'), { status: r.upcoming.length ? 'you' : 'none', cls: 'pp-coming' }) +
      `<div class="pp-a-main">` +
      h.panel('Date ideas', `${r.ideas.length} saved`, list(r.ideas, 'No date ideas saved.'), { status: 'none', cls: 'pp-ideas',
        foot: `<ui-button>${h.button('Save an idea', { size: 'sm', variant: 'ghost', attrs: 'data-al="journal-idea"' })}</ui-button>` }) +
      h.panel('Gift ideas', `${r.gifts.length} saved`, list(r.gifts, kind('gift')), { status: 'none' }) +
      `</div><div class="pp-a-side">` +
      h.panel('Things to remember', `${r.remember.length} notes`, list(r.remember, kind('remember')), { status: 'none' }) +
      `</div></div>`;
  }
  function addJournalEntry(person, kind) {
    const memory = kind === 'memory', today = H.pillarPlot.localDay();
    H.openDialog({
      title: memory ? 'Add a memory' : 'Save a date idea', submit: memory ? 'Save memory' : 'Save idea',
      fields: field(memory ? 'What happened' : 'Date idea', '<ui-input><input class="input" name="title" maxlength="120" autocomplete="off"></ui-input>') +
        (memory ? field('Date', `<ui-input><input class="input" type="date" name="date" value="${today}" max="${today}"></ui-input>`) +
          field('Worth remembering', '<textarea class="input" name="note" maxlength="2000"></textarea>') : ''),
      async onSubmit(form) {
        const values = new FormData(form), title = values.get('title').trim();
        if (!title) return memory ? 'Enter what happened.' : 'Enter a date idea.';
        if (memory && !form.elements.date.value) return 'Pick a date.';
        await H.call('POST', '/api/romantic/entries', { person: person.id, kind, title,
          ...(memory ? { date: values.get('date'), note: values.get('note') } : {}) });
        invalidateRomantic();
        H.toast(memory ? 'Memory saved' : 'Date idea saved');
        return true;
      }
    });
  }
  function alexMount(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-al]');
      if (!b) return;
      const rom = H.live && S().rom && S().rom.person;
      if (b.dataset.al === 'journal-toggle') {
        const expanded = (S().journalExpanded ||= {});
        expanded[H.current.page] = !expanded[H.current.page];
        H.rerender();
        return;
      }
      if (rom && b.dataset.al.startsWith('journal-')) { addJournalEntry(rom, b.dataset.al.slice(8)); return; }
      if (b.dataset.al === 'retry') { invalidateRomantic(); return; }
      if (b.dataset.al === 'add') { addPerson('Romantic'); return; }
      if (b.dataset.al === 'plan') H.openMiniChat(rom ? { title: rom.name, context: S().rom.since ? 'Partner since ' + S().rom.since : 'Partner', anchor: b.closest('[data-ai]') || b, question: b.dataset.q }
        : { title: 'Alex', context: 'Partner since June 2024. Likes live jazz, film photography, mystery novels, farmers markets. Oat flat white. Big presentation Nov 12.', anchor: b.closest('[data-ai]') || b, question: b.dataset.q });
      if (b.dataset.al === 'memall') { S().memAll = !S().memAll; H.rerender(); const n = document.querySelector('#main-scroll [data-al="memall"]'); if (n) n.focus(); }
      if (b.dataset.al === 'mem') {
        dialog('Add a memory', 'Saved to Alex’s page in your vault. Helios uses these for date and gift ideas.',
          field('When', `<input class="input" type="date" name="when" value="${todayS()}" max="${todayS()}">`) +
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

  /* live: true — in live mode these render only brain data (mock mode never shows the Sample badge) */
  const social = { render: socialView, mount: socialMount, live: true };
  const circle = { render: circleView, mount: wire, live: true };
  const alex = { render: () => H.live ? alexLive() : alexView(), mount: alexMount, live: true };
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
