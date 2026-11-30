/* Connectors: the accounts Helios reads from, their health, and what is worth linking next.
   Every connector is read-only unless Daniel approves more. Linked accounts are grouped by where the data may go:
   Local only, Summary to cloud, Cloud OK. Plaid counts as 3 links (bank, cards, investments), so 18 linked. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ic = H.icon;
  const S = H.state.connectors || (H.state.connectors = {});

  /* ---------- logos: the shared plate (shell/16-plates.js). A real brand mark where one exists, else these line marks or the monogram ---------- */
  const svg = (inner, fill) => `<svg viewBox="0 0 24 24" class="cn-mark" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"'}>${inner}</svg>`;
  const MARKS = {
    gmail: svg('<path d="M4 18V7.5l8 6 8-6V18"/><path d="M4 7.5 12 13.5 20 7.5"/>'),
    gcal: svg('<rect x="4" y="5.5" width="16" height="14" rx="1.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/><path d="M9 14.5h2M13 14.5h2M9 17h2"/>'),
    strava: svg('<path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169"/>', true),
    tailscale: svg([[5, 5, .35], [12, 5, .35], [19, 5, .35], [5, 12, 1], [12, 12, 1], [19, 12, 1], [5, 19, .35], [12, 19, 1], [19, 19, .35]]
      .map(([x, y, o]) => `<circle cx="${x}" cy="${y}" r="2.3" opacity="${o}"/>`).join(''), true),
    youtube: svg('<rect x="3" y="6" width="18" height="12" rx="3.5"/><path d="M10.5 9.6v4.8l4-2.4z" fill="currentColor"/>'),
    spotify: svg('<circle cx="12" cy="12" r="8.5"/><path d="M7.6 9.6c3-1 6.4-.8 8.9.6M8.2 12.5c2.4-.7 5-.5 7 .5M8.8 15.2c1.8-.4 3.7-.3 5.2.4"/>'),
    drive: svg('<path d="M8.5 4h7l5.5 9.5-3.5 6h-11L3 13.5z"/><path d="M8.5 4l6 10.5M15.5 4l-6 10.5M3 13.5h12"/>'),
    notes: svg('<path d="M6 3.5h9l3 3v14H6z"/><path d="M9 9.5h6M9 13h6M9 16.5h4"/>'),
    todoist: svg('<path d="M5 7.5l3.5 2 7.5-4.5M5 12.5l3.5 2 7.5-4.5M5 17.5l3.5 2 7.5-4.5"/>'),
    health: ic('heart'), imessage: ic('message'), contacts: ic('user'), weather: ic('sun'), reminders: ic('check')
  };
  const logo = (c) => H.plate(c.name, { id: c.id, real: true, glyph: MARKS[c.logo] || (c.logo && c.logo.length <= 3 ? `<b>${esc(c.logo)}</b>` : '') });

  /* ---------- data ---------- */
  const TIERS = [
    ['local', 'Local only', 'Stays on the Mac Studio: finances, health, iMessage and private social details.'],
    ['summary', 'Summary to cloud', 'Raw mail and events stay local. Cloud models only see short summaries.'],
    ['cloud', 'Cloud OK', 'Projects, coding, research and public data.']
  ];
  const TIER = Object.fromEntries(TIERS.map(([k, l]) => [k, l]));
  /* where the data may go, in a few words (pillar pages) */
  const LEVEL = { local: 'Stays on this Mac', summary: 'Cloud sees a local summary only', cloud: 'Cloud models can read it' };
  const PILLARS = { briefing: 'Briefing', social: 'Social', wellness: 'Wellness', financial: 'Financial', professional: 'Professional', projects: 'Projects' };
  /* err: errors per day for the last 7 days, oldest first */
  const LINKED = H.data.collection('connectors', H.fixtures.connectors);
  const PENDING = { id: 'shopify', name: 'Shopify', logo: 'Sh', what: 'Orders and inventory for VYCE / Solace', pillars: ['projects', 'financial'] };
  const RECS = [
    { id: 'weather', name: 'Weather', logo: 'weather', why: 'Rain and heat in the morning briefing, and the best window for your run.', pillars: ['briefing', 'wellness'], tier: 'cloud', effort: '1 min, no account' },
    { id: 'spotify', name: 'Spotify', logo: 'spotify', why: 'What you play hints at mood and focus, so Helios can time deep work and check-ins.', pillars: ['wellness', 'briefing'], tier: 'summary', effort: '2 min, sign in' },
    { id: 'reminders', name: 'Apple Reminders', logo: 'reminders', why: 'Your to-dos in the briefing beside the calendar, so nothing lives in two places.', pillars: ['briefing', 'projects'], tier: 'summary', effort: '2 min, Reminders needs no account' },
    { id: 'readwise', name: 'Readwise', logo: 'Rw', why: 'Reading highlights land in the vault and show up in research and project notes.', pillars: ['professional', 'projects'], tier: 'cloud', effort: '3 min, paste a token' },
    { id: 'notion', name: 'Notion import', logo: 'N', why: 'A one-time import of your old Notion pages into the vault, then you can close the account.', pillars: ['projects'], tier: 'cloud', effort: 'One time, about 10 min' },
    { id: 'venmo', name: 'Venmo, read-only', logo: 'V', why: 'Shared expenses from runs, trips and dinners, matched to your card statements.', pillars: ['financial', 'social'], tier: 'local', effort: '5 min, sign in', money: true },
    { id: 'oura', name: 'Oura or Whoop', logo: 'O', why: 'Only if you get one: readiness and overnight HRV for marathon training.', pillars: ['wellness'], tier: 'local', effort: 'Needs the ring or strap first' }
  ];
  /* a recommendation drops off once that account is linked */
  const recs = () => RECS.filter(r => !LINKED.some(c => c.id === r.id));
  const errs = (c) => c.err.reduce((a, b) => a + b, 0);
  const needs = () => LINKED.filter(c => c.need);
  const realApp = (what) => H.toast(what);
  const andList = (a) => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a.join('');
  const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const signIn = (c) => `Opens ${esc(c.name)} sign-in in the real app`;
  /* Live: Google accounts (Gmail, Calendar, Drive, YouTube) sign in through Google's own page; banks through Plaid Link. */
  const GOOGLE = ['gmail', 'gcal', 'gdrive', 'youtube'], PLAID = ['plaid', 'bank', 'banks'];
  async function connect(id, name) {
    if (GOOGLE.includes(id)) {
      try { const { url } = await H.call('GET', '/api/google/connect'); window.open(url, '_blank', 'noopener'); H.toast('Finish signing in with Google in the window that opened.'); }
      catch (err) { H.toast(`Couldn't start Google sign-in: ${err.message}`); }
    } else if (PLAID.includes(id) || /bank|plaid/i.test(name || '')) H.plaidLink();
    else H.toast(`Linking ${name || 'this account'} comes in a later version of Helios.`);
  }
  /* "Garmin Connect needs you to sign in again", or the count when more than one does */
  const needSay = () => needs().length === 1 ? `${esc(needs()[0].name)} needs you to sign in again` : `${needs().length} accounts need you to sign in again`;

  /* ---------- shared pieces ---------- */
  const NO_PAY = 'Helios can see balances, due dates and holdings, but can never pay, move money or trade.';
  /* "Helios reads it, pillars it feeds, access": the plain-words line under each account */
  const feedWords = (c) => c.pillars.length ? sentence(andList(c.pillars.map(p => (PILLARS[String(p).toLowerCase()] || p).toLowerCase()))) : 'System';
  const baseDesc = (c, mode) => `${mode === 'data' ? LEVEL[c.tier] : feedWords(c)}, ${c.access.toLowerCase()}`;
  const rowAttrs = (c) => h.ai(`${esc(c.name)}\n${esc(c.what)}. Feeds ${c.pillars.length ? andList(c.pillars.map(p => PILLARS[String(p).toLowerCase()] || p)) : 'the system'}. ${esc(c.access)}, ${TIER[c.tier].toLowerCase()}. Last sync ${esc(c.last)}.${c.need ? ' ' + c.need + '.' : ''}${c.money ? ' ' + NO_PAY : ''}`,
    'connector', c.need ? 'Reconnect|Test this connection' : 'Test this connection|What does it share?');
  const reconnect = (c) => h.button('Reconnect', { variant: 'primary', size: 'sm', attrs: `data-cn="reconnect" data-id="${esc(c.id)}"` });
  /* one account row. Only a problem shows in the row (stop text plus a Reconnect button); otherwise the trail is the last sync */
  const row = (c, desc, mode) => h.lrow(esc(c.name), desc || (c.need ? `<span class="cn-stop">${esc(c.need)}.</span> ` : '') + esc(baseDesc(c, mode)),
    c.need ? reconnect(c) : `<span class="num">${esc(c.last)}</span>`,
    { lead: logo(c), cls: c.need ? 'need' : '', attrs: `tabindex="0"${rowAttrs(c)}` });
  /* the money promise, once, after the last money row of a list */
  const quiet = h.lrow('Plaid is read-only', NO_PAY, '', { cls: 'cn-quiet' });
  const rows = (list, mode) => list.map((c, i) => row(c, '', mode) + (c.money && !(list[i + 1] || {}).money ? quiet : '')).join('');
  const pending = () => h.lrow(esc(PENDING.name), `${esc(PENDING.what)}, read-only`, h.button('Link when you launch', { attrs: 'data-cn="later"' }),
    { lead: logo(PENDING), cls: 'pending', attrs: `tabindex="0"${h.ai(`${PENDING.name}\nNot linked yet. ${PENDING.what}. Link it when VYCE / Solace launches.`, 'connector', 'Remind me at launch')}` });

  const recRow = (r) => h.lrow(esc(r.name), `${esc(r.why)}${r.money ? ' Helios can never send or request money.' : ''}`,
    `<span class="cn-effort">${esc(r.effort)}</span>` + h.button('Set up', { attrs: `data-cn="link" data-id="${r.id}"` }),
    { lead: logo(r), attrs: `tabindex="0"${h.ai(`${r.name}\nRecommended. ${r.why} Feeds ${r.pillars.map(p => PILLARS[p]).join(' and ')}. ${TIER[r.tier]}. Setup: ${r.effort}.`, 'connector', 'Set up|Why this one?')}` });

  /* buttons on every connectors page */
  function mount(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cn]');
      if (!b) return;
      const act = b.dataset.cn;
      if (H.live && (act === 'reconnect' || act === 'link' || act === 'add')) {
        const c = LINKED.find(x => x.id === b.dataset.id) || (act === 'reconnect' ? needs()[0] : null) || RECS.find(r => r.id === b.dataset.id);
        connect(b.dataset.id || (c && c.id), c && c.name);
      } else if (act === 'reconnect') realApp(signIn(LINKED.find(c => c.id === b.dataset.id) || needs()[0]));
      else if (act === 'link' || act === 'add') realApp('Opens setup in the real app');
      else if (act === 'later') realApp(`Reminder set: link ${PENDING.name} when VYCE / Solace launches`);
      else if (act === 'test') testAll();
    });
  }
  function testAll() {
    if (S.testing) return;
    S.testing = true; H.rerender();
    if (H.live) {
      /* A real sync of each linked account; the brain records health and any sign-in need. */
      Promise.allSettled(LINKED.map(c => H.call('POST', `/api/connectors/${c.id}/sync`, {}))).then(results => {
        S.testing = false; S.tested = true;
        if (H.current.section === 'connectors') H.rerender();
        const failed = results.filter(r => r.status === 'rejected').length;
        H.toast(`Tested ${LINKED.length} connections: ${LINKED.length - failed} passed${failed ? `, ${failed} need attention` : ''}`);
      });
      return;
    }
    const done = () => {
      S.testing = false; S.tested = true;
      if (H.current.section === 'connectors') H.rerender();
      H.toast(`Tested ${LINKED.length} connections: ${LINKED.length - needs().length} passed` + (needs().length ? `, ${needSay()}` : ''),
        needs().length ? { action: { label: 'Reconnect', run: () => realApp(signIn(needs()[0])) } } : undefined);
    };
    matchMedia('(prefers-reduced-motion: reduce)').matches ? done() : setTimeout(done, 1200);
  }

  /* ---------- Google calendars: which ones Helios syncs, and what kind each one is ---------- */
  const KINDS = [['', 'Don\u2019t sync'], ['personal', 'Personal'], ['training', 'Training'], ['school', 'School'], ['social', 'Social']];
  const MOCK_CALS = [{ googleId: 'daniel@example.com', name: 'Daniel', primary: true, cal: 'personal' }, { googleId: 'runs@group', name: 'Marathon block', primary: false, cal: 'training' }, { googleId: 'holidays@group', name: 'Holidays in United States', primary: false, cal: null }];
  function loadCals() {
    if (S.cals || S.calsLoading) return;
    if (!H.live) { S.cals = MOCK_CALS.map(c => ({ ...c })); return; }
    S.calsLoading = true;
    H.call('GET', '/api/calendars').then(r => { S.cals = r.calendars; S.calsErr = ''; }, err => { S.calsErr = err.message; })
      .finally(() => { S.calsLoading = false; if (H.current.section === 'connectors') H.rerender(); });
  }
  function chooseCal(id, kind) {
    const before = S.cals, next = S.cals.map(c => c.googleId === id ? { ...c, cal: kind || null } : c);
    S.cals = next;
    if (!H.live) { H.rerender(); return H.toast('Saved. The next sync pulls these calendars.'); }
    H.call('POST', '/api/calendars', { calendars: next.filter(c => c.cal).map(c => ({ googleId: c.googleId, cal: c.cal })) })
      .then(r => { S.cals = r.calendars; H.toast('Saved. Syncing your calendars now.'); },
        err => { S.cals = before; H.toast(`Couldn't save calendars: ${err.message}`); })
      .finally(() => { if (H.current.section === 'connectors') H.rerender(); });
  }
  const calRow = (c) => h.lrow(esc(c.name), c.primary ? 'Your main calendar' : esc(c.cal ? 'Synced both ways' : 'Not synced'),
    `<select class="input cn-cal" data-gid="${esc(c.googleId)}" aria-label="${esc(c.name)}: what kind of calendar">${KINDS.map(([v, l]) => `<option value="${v}"${(c.cal || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`);
  function calendarsGroup() {
    if (!LINKED.some(c => c.id === 'gcal')) return '';
    loadCals();
    const sub = 'Pick which Google calendars Helios syncs and what kind each one is.';
    if (S.calsErr) return h.group('Google calendars', h.lrow('Couldn\u2019t load your calendars', `<span class="cn-stop">${esc(S.calsErr)}.</span>`,
      h.button('Reconnect', { variant: 'primary', size: 'sm', attrs: 'data-cn="reconnect" data-id="gcal"' })), { sub });
    if (!S.cals) return h.group('Google calendars', h.lrow('Loading your calendars\u2026', '', ''), { sub });
    return h.group('Google calendars', S.cals.length ? S.cals.map(calRow).join('') : h.empty('Google shows no calendars on this account.'), { sub });
  }

  /* ---------- Linked accounts ---------- */
  const linked = {
    render() {
      const groups = TIERS.map(([k, label, desc]) => {
        const list = LINKED.filter(c => c.tier === k);
        return h.group(label, rows(list, 'feeds'), { sub: desc });
      }).join('') + calendarsGroup() + h.group('Not linked yet', pending());
      return h.pageHead('Linked accounts', `${LINKED.length} accounts are linked${needs().length ? `, and ${needs().length} needs attention` : ''}. Each one is read-only unless you approve more.`,
        h.button('Add account', { icon: 'plus', attrs: 'data-cn="add"' })) +
        `<div class="u-col">${groups}</div>`;
    },
    mount(el) {
      mount(el);
      el.addEventListener('change', (e) => { const s = e.target.closest('select.cn-cal'); if (s) chooseCal(s.dataset.gid, s.value); });
    }
  };

  /* ---------- Connection health ---------- */
  /* problems first: a sign-in need or any error this week. Everything else folds into one row that opens to the list */
  const errText = (c) => { const n = errs(c); return n ? `${n} error${n > 1 ? 's' : ''} in the last 7 days.` : ''; };
  const health = {
    render() {
      const bad = LINKED.filter(c => c.need || errs(c)), fine = LINKED.filter(c => !c.need && !errs(c));
      const problems = bad.map(c => row(c, `${c.need ? `<span class="cn-stop">${esc(c.need)}.</span> ` : ''}${esc(errText(c))}`.trim())).join('');
      const others = fine.length ? `<details class="cn-others"${bad.length ? '' : ' open'}><summary class="lrow"><span class="lrow-main"><span class="lrow-title">${bad.length ? 'All others healthy' : 'All connections healthy'}</span>` +
        `<span class="lrow-desc">${fine.length} ${fine.length === 1 ? 'connection' : 'connections'}, nothing to do</span></span><span class="lrow-trail">${ic('chevron-right', 's16 chev')}</span></summary>` +
        `<div class="cn-others-body">${fine.map(c => row(c, '', 'feeds')).join('')}</div></details>` : '';
      const btn = S.testing ? h.button(`Testing ${LINKED.length} connections…`, { icon: 'refresh', attrs: 'disabled' }) : h.button('Test all connections', { icon: 'refresh', attrs: 'data-cn="test"' });
      return h.pageHead('Connection health', `${LINKED.length - needs().length} healthy${needs().length ? ', ' + needSay() : ''}. ${S.tested ? 'Tested all just now.' : H.live ? '' : 'Last full test Oct 22, 9:00 PM.'}`, btn) +
        `<div class="u-col">${bad.length ? h.group('Needs attention', problems) : ''}${others ? h.group('', others) : ''}</div>`;
    },
    mount
  };

  /* ---------- Recommended ---------- */
  const recommended = {
    render() {
      return h.pageHead('Recommended', `${recs().length} accounts worth linking next. Each starts read-only, and you choose where its data may go.`) +
        `<div class="u-col">${h.group('', recs().map(recRow).join(''))}</div>`;
    },
    mount
  };

  /* ---------- By pillar ---------- */
  const pillarView = (p) => ({
    live: true,
    render() {
      const P = PILLARS[p], list = LINKED.filter(c => feeds(c, p)), worth = recs().filter(r => r.pillars.includes(p));
      const pend = PENDING.pillars.includes(p);
      return h.pageHead(`${P} connectors`, `${list.length} linked accounts feed ${P}${worth.length ? `, and ${worth.length} more ${worth.length === 1 ? 'is' : 'are'} worth adding` : ''}.`) +
        `<div class="u-col">` +
        h.group('Linked', rows(list, 'data') + (pend ? pending() : '')) +
        h.group('Worth adding', worth.length ? worth.map(recRow).join('') : h.empty(`Nothing to add for ${P} right now.`, h.button('See all recommendations', { attrs: 'data-nav="recommended"' }))) +
        `</div>`;
    },
    mount(el) { mount(el); el.addEventListener('click', (e) => { if (e.target.closest('[data-nav]')) H.navigate('connectors', 'recommended'); }); }
  });
  /* live records name pillars as the brain does ("Financial"); the prototype's are ids ("financial") */
  const feeds = (c, p) => c.pillars.some(x => String(x).toLowerCase() === p);

  linked.live = health.live = recommended.live = true;   /* the brain's real connector records when live; recommendations are suggestions, not data */
  H.addViews('connectors', Object.assign({ linked, health, recommended },
    Object.fromEntries(Object.keys(PILLARS).map(p => ['pillar-' + p, pillarView(p)]))));
})();
