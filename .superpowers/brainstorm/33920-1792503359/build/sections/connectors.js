/* Connectors: the accounts Helios reads from, their health, and what is worth linking next.
   Every connector is read-only unless Daniel approves more. Rows are grouped by where the data may go:
   Local only, Summary to cloud, Cloud OK. Plaid counts as 3 links (bank, cards, investments), so 18 linked. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ic = H.icon;
  const S = H.state.connectors || (H.state.connectors = {});

  /* ---------- logos: one 28px tile, one ink colour. A simple brand mark where one exists, else a monogram ---------- */
  const svg = (inner, fill) => `<svg viewBox="0 0 24 24" class="cn-mark" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"'}>${inner}</svg>`;
  const MARKS = {
    gmail: svg('<path d="M4 18V7.5l8 6 8-6V18"/><path d="M4 7.5 12 13.5 20 7.5"/>'),
    gcal: svg('<rect x="4" y="5.5" width="16" height="14" rx="1.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/><path d="M9 14.5h2M13 14.5h2M9 17h2"/>'),
    strava: svg('<path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169"/>', true),
    tailscale: svg([[5, 5, .35], [12, 5, .35], [19, 5, .35], [5, 12, 1], [12, 12, 1], [19, 12, 1], [5, 19, .35], [12, 19, 1], [19, 19, .35]]
      .map(([x, y, o]) => `<circle cx="${x}" cy="${y}" r="2.3" opacity="${o}"/>`).join(''), true),
    youtube: svg('<rect x="3" y="6" width="18" height="12" rx="3.5"/><path d="M10.5 9.6v4.8l4-2.4z" fill="currentColor"/>'),
    spotify: svg('<circle cx="12" cy="12" r="8.5"/><path d="M7.6 9.6c3-1 6.4-.8 8.9.6M8.2 12.5c2.4-.7 5-.5 7 .5M8.8 15.2c1.8-.4 3.7-.3 5.2.4"/>'),
    health: ic('heart'), imessage: ic('message'), contacts: ic('user'), weather: ic('sun'), reminders: ic('check')
  };
  const logo = (k, mono) => `<span class="cn-logo" aria-hidden="true">${MARKS[k] || `<b>${esc(mono || k.slice(0, 2))}</b>`}</span>`;

  /* ---------- data ---------- */
  const TIERS = [
    ['local', 'Local only', 'Stays on the Mac Studio: finances, health, iMessage and private social details.'],
    ['summary', 'Summary to cloud', 'Raw mail and events stay local. Cloud models only see short summaries.'],
    ['cloud', 'Cloud OK', 'Projects, coding, research and public data.']
  ];
  const TIER = Object.fromEntries(TIERS.map(([k, l]) => [k, l]));
  const PILLARS = { briefing: 'Briefing', social: 'Social', wellness: 'Wellness', financial: 'Financial', professional: 'Professional', projects: 'Projects' };
  /* err: errors per day for the last 7 days, oldest first */
  const LINKED = [
    { id: 'garmin', name: 'Garmin Connect', logo: 'Ga', what: 'Runs, heart rate, sleep and training load from the watch', pillars: ['wellness'], access: 'Read-only', tier: 'local',
      last: '2 days ago', next: 'Paused', expiry: 'Expired Oct 21', err: [0, 0, 0, 0, 0, 3, 4], need: 'Token expired 2 days ago' },
    { id: 'plaid-bank', name: 'Plaid: bank accounts', logo: 'Pl', what: 'Chase checking and Ally savings. Balances and transactions', pillars: ['financial'], access: 'Read-only', tier: 'local', money: true,
      last: '6:02 AM', next: 'Every 6 hours', expiry: 'No expiry', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'plaid-cards', name: 'Plaid: credit cards', logo: 'Pl', what: 'Chase and Amex statement balance and due date, through Plaid Liabilities', pillars: ['financial'], access: 'Read-only', tier: 'local', money: true,
      last: '6:02 AM', next: 'Every 6 hours', expiry: 'No expiry', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'plaid-invest', name: 'Plaid: investments', logo: 'Pl', what: 'Fidelity holdings through Plaid Investments, with your manual cost-basis overrides', pillars: ['financial'], access: 'Read-only', tier: 'local', money: true,
      last: '6:02 AM', next: 'Every 6 hours', expiry: 'No expiry', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'health', name: 'Apple Health', logo: 'health', what: 'Steps, sleep, HRV and workouts through Health Auto Export', pillars: ['wellness'], access: 'Read-only', tier: 'local',
      last: '9:40 AM', next: 'Every hour', expiry: 'Local, no token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'strava', name: 'Strava', logo: 'strava', what: 'Activities, segments and your running groups', pillars: ['wellness', 'social'], access: 'Read-only', tier: 'local',
      last: '9:12 AM', next: 'After each upload', expiry: 'Refreshes itself', err: [0, 0, 1, 0, 0, 0, 0] },
    { id: 'imessage', name: 'iMessage', logo: 'imessage', what: 'Who you talk to and when, read on this Mac only', pillars: ['social'], access: 'Read-only', tier: 'local',
      last: 'Live', next: 'Live', expiry: 'Local, no token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'contacts', name: 'Apple Contacts', logo: 'contacts', what: 'Names, birthdays and how you know people', pillars: ['social'], access: 'Read-only', tier: 'local',
      last: '8:00 AM', next: 'Daily, 8:00 AM', expiry: 'Local, no token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'obsidian', name: 'Obsidian vault', logo: 'Ob', what: 'Notes, memory and briefings in ~/Helios/Vault', pillars: ['briefing', 'projects'], access: 'Writes with approval', tier: 'local',
      last: 'Live', next: 'Live', expiry: 'Local, no token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'gmail', name: 'Gmail', logo: 'gmail', what: 'Inbox triage and drafts. Never sends without you', pillars: ['briefing', 'professional'], access: 'Read-only', tier: 'summary',
      last: '9:44 AM', next: 'Every 5 min', expiry: 'Refreshes itself', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'gcal', name: 'Google Calendar', logo: 'gcal', what: 'Events, travel time and free blocks', pillars: ['briefing', 'social', 'professional'], access: 'Read + write (your edits)', tier: 'summary',
      last: '9:44 AM', next: 'Every 5 min', expiry: 'Refreshes itself', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'github', name: 'GitHub', logo: 'GH', what: 'Issues, pull requests and commits for Project HELIOS and photography', pillars: ['projects', 'professional'], access: 'Read-only', tier: 'cloud',
      last: '9:30 AM', next: 'Every 15 min', expiry: 'Jan 14, 2027', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'linkedin', name: 'LinkedIn export', logo: 'in', what: 'Your profile, positions and connections from the data export', pillars: ['professional'], access: 'Read-only', tier: 'cloud',
      last: 'Oct 1', next: 'Manual export', expiry: 'No token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'etsy', name: 'Etsy', logo: 'Et', what: 'Archived store orders, views and listing stats', pillars: ['projects', 'financial'], access: 'Read-only', tier: 'cloud',
      last: '9:00 AM', next: 'Every hour', expiry: 'Dec 30', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'youtube', name: 'YouTube Analytics', logo: 'youtube', what: 'Views, watch time and subscribers for your channel', pillars: ['projects'], access: 'Read-only', tier: 'cloud',
      last: '7:00 AM', next: 'Daily, 7:00 AM', expiry: 'Refreshes itself', err: [0, 0, 0, 1, 0, 0, 0] },
    { id: 'claude', name: 'Claude', logo: 'Cl', what: 'Cloud model for drafting, research and coding agents', pillars: ['projects', 'professional'], access: 'Subscription', tier: 'cloud',
      last: '9:41 AM', next: 'On use', expiry: 'Renews Nov 8', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'codex', name: 'Codex', logo: 'Cx', what: 'Coding agents for Photography Business and Project HELIOS', pillars: ['projects'], access: 'Subscription', tier: 'cloud',
      last: '9:20 AM', next: 'On use', expiry: 'Renews Nov 12', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'tailscale', name: 'Tailscale', logo: 'tailscale', what: 'Reach the Mac Studio from your phone and laptop', pillars: [], access: 'Read-only', tier: 'cloud',
      last: 'Live', next: 'Live', expiry: 'Key expires Mar 3, 2027', err: [0, 0, 0, 0, 0, 0, 0] }
  ];
  const PENDING = { id: 'shopify', name: 'Shopify', logo: 'Sh', what: 'Orders and inventory for VYCE / Solace', pillars: ['projects', 'financial'] };
  const RECS = [
    { id: 'weather', name: 'Weather', logo: 'weather', why: 'Rain and heat in the morning briefing, and the best window for your run.', pillars: ['briefing', 'wellness'], tier: 'cloud', effort: '1 min, no account' },
    { id: 'spotify', name: 'Spotify', logo: 'spotify', why: 'What you play hints at mood and focus, so Helios can time deep work and check-ins.', pillars: ['wellness', 'briefing'], tier: 'summary', effort: '2 min, sign in' },
    { id: 'reminders', name: 'Todoist or Apple Reminders', logo: 'reminders', why: 'Your to-dos in the briefing beside the calendar, so nothing lives in two places.', pillars: ['briefing', 'projects'], tier: 'summary', effort: '2 min, Reminders needs no account' },
    { id: 'readwise', name: 'Readwise', logo: 'Rw', why: 'Reading highlights land in the vault and show up in research and project notes.', pillars: ['professional', 'projects'], tier: 'cloud', effort: '3 min, paste a token' },
    { id: 'notion', name: 'Notion import', logo: 'N', why: 'A one-time import of your old Notion pages into the vault, then you can close the account.', pillars: ['projects'], tier: 'cloud', effort: 'One time, about 10 min' },
    { id: 'venmo', name: 'Venmo, read-only', logo: 'V', why: 'Shared expenses from runs, trips and dinners, matched to your card statements.', pillars: ['financial', 'social'], tier: 'local', effort: '5 min, sign in', money: true },
    { id: 'oura', name: 'Oura or Whoop', logo: 'O', why: 'Only if you get one: readiness and overnight HRV for marathon training.', pillars: ['wellness'], tier: 'local', effort: 'Needs the ring or strap first' }
  ];
  const errs = (c) => c.err.reduce((a, b) => a + b, 0);
  const needs = LINKED.filter(c => c.need);
  const realApp = (what) => H.toast(what);
  const andList = (a) => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a.join('');
  const signIn = (c) => `Opens ${c.name} sign-in in the real app`;
  /* "Garmin Connect needs you to sign in again", or the count when more than one does */
  const needSay = needs.length === 1 ? `${needs[0].name} needs you to sign in again` : `${needs.length} accounts need you to sign in again`;
  /* next token expiry: the soonest dated expiry on a token (skips expired rows and subscription renewals).
     ponytail: dates without a year are read as the prototype's year, 2026 */
  const nextExpiry = LINKED.filter(c => !c.need && c.access !== 'Subscription').map(c => {
    const m = /([A-Z][a-z]{2}) (\d{1,2})(?:, (\d{4}))?/.exec(c.expiry);
    return m && { c, label: `${m[1]} ${m[2]}`, t: Date.parse(`${m[1]} ${m[2]}, ${m[3] || 2026}`) };
  }).filter(Boolean).sort((a, b) => a.t - b.t)[0];

  /* ---------- shared pieces ---------- */
  const NO_PAY = 'Read-only: Helios can see balances, due dates and holdings, but can never pay, move money or trade.';
  /* at most 2 pillar tags, then a "+N" chip that names the rest (a third tag would be cut mid-word in the 150px column) */
  const tags = (ps) => {
    if (!ps.length) return '<span class="pill tag">System</span>';
    const names = ps.map(p => PILLARS[p]), more = names.slice(2);
    return names.slice(0, 2).map(n => `<span class="pill tag">${n}</span>`).join('') +
      (more.length ? `<span class="pill tag cn-more" title="${esc(andList(names))}" aria-label="and ${esc(andList(more))}">+${more.length}</span>` : '');
  };
  const tierWord = (t) => `<span class="cn-tier-w ${t}">${TIER[t]}</span>`;
  const status = (c) => c.need
    ? h.button('Reconnect', { variant: 'primary', size: 'sm', attrs: `data-cn="reconnect" data-id="${c.id}"` })
    : h.pill('Healthy');
  const rowAi = (c) => h.ai(`${c.name}\n${c.what}. Feeds ${c.pillars.length ? andList(c.pillars.map(p => PILLARS[p])) : 'the system'}. ${c.access}, ${TIER[c.tier].toLowerCase()}. Last sync ${c.last}.${c.need ? ' ' + c.need + '.' : ''}${c.money ? ' ' + NO_PAY : ''}`,
    'connector', c.need ? 'Reconnect|Test this connection' : 'Test this connection|What does it share?');
  /* one connector row. mode 'feeds' shows the pillars it feeds (Linked), 'data' shows where its data goes (pillar pages) */
  const row = (c, mode) => `<div class="cn-row${c.need ? ' need' : ''}" tabindex="0"${rowAi(c)}>${logo(c.logo)}` +
    `<div class="cn-main"><div class="cn-name">${esc(c.name)}</div><div class="cn-what" title="${esc((c.need ? c.need + '. ' : '') + c.what)}">${c.need ? `<em>${esc(c.need)}.</em>` : esc(c.what)}</div></div>` +
    `<div class="cn-feeds">${mode === 'data' ? tierWord(c.tier) : tags(c.pillars)}</div>` +
    `<div class="cn-acc"><span class="pill tag">${esc(c.access)}</span>${mode === 'data' ? '' : tierWord(c.tier)}</div>` +
    `<div class="cn-sync num">${esc(c.last)}</div><div class="cn-st">${status(c)}</div></div>`;
  const colHead = (mode) => `<div class="cn-row cn-cols" aria-hidden="true"><span></span><span>Account</span><span>${mode === 'data' ? 'Data goes' : 'Feeds'}</span><span>Access</span><span>Last sync</span><span>Status</span></div>`;
  const noPay = `<p class="cn-nopay">${ic('eye', 's14')}<span>${NO_PAY}</span></p>`;
  /* rows, with the can't-pay line right after the last money row */
  const rows = (list, mode) => list.map((c, i) => row(c, mode) + (c.money && !(list[i + 1] || {}).money ? noPay : '')).join('');
  const pending = (mode) => `<div class="cn-row pending" tabindex="0"${h.ai(`${PENDING.name}\nNot linked yet. ${PENDING.what}. Link it when VYCE / Solace launches.`, 'connector', 'Remind me at launch')}>${logo(PENDING.logo)}` +
    `<div class="cn-main"><div class="cn-name">${esc(PENDING.name)}</div><div class="cn-what">${esc(PENDING.what)}. Not linked yet</div></div>` +
    `<div class="cn-feeds">${mode === 'data' ? tierWord('cloud') : tags(PENDING.pillars)}</div><div class="cn-acc"><span class="pill tag">Read-only</span>${mode === 'data' ? '' : tierWord('cloud')}</div>` +
    `<div class="cn-sync">None yet</div><div class="cn-st">${h.button('Link when you launch', { size: 'sm', attrs: 'data-cn="later"' })}</div></div>`;

  const recCard = (r) => `<section class="mfd cn-rec" data-s="none" tabindex="0"${h.ai(`${r.name}\nRecommended. ${r.why} Feeds ${r.pillars.map(p => PILLARS[p]).join(' and ')}. ${TIER[r.tier]}. Setup: ${r.effort}.`, 'connector', 'Link this|Why this one?')}>` +
    `<header class="cn-rec-head">${logo(r.logo)}<h3>${esc(r.name)}</h3></header>` +
    `<p class="cn-why">${esc(r.why)}${r.money ? ' Helios can never send or request money.' : ''}</p>` +
    `<dl class="cn-facts"><div><dt>Feeds</dt><dd>${tags(r.pillars)}</dd></div><div><dt>Data goes</dt><dd>${tierWord(r.tier)}</dd></div><div><dt>Setup</dt><dd>${esc(r.effort)}</dd></div></dl>` +
    `<div class="cn-rec-foot">${h.button('Link', { size: 'sm', icon: 'link', attrs: `data-cn="link" data-id="${r.id}"` })}</div></section>`;
  const recDeck = (list) => `<div class="cn-deck">${list.map(recCard).join('')}</div>`;

  /* buttons on every connectors page */
  function mount(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cn]');
      if (!b) return;
      const act = b.dataset.cn;
      if (act === 'reconnect') realApp(signIn(LINKED.find(c => c.id === b.dataset.id) || needs[0]));
      else if (act === 'link' || act === 'add') realApp('Opens setup in the real app');
      else if (act === 'later') realApp(`Reminder set: link ${PENDING.name} when VYCE / Solace launches`);
      else if (act === 'test') testAll();
    });
  }
  function testAll() {
    if (S.testing) return;
    S.testing = true; H.rerender();
    const done = () => {
      S.testing = false; S.tested = true;
      if (H.current.section === 'connectors') H.rerender();
      H.toast(`Tested ${LINKED.length} connections: ${LINKED.length - needs.length} passed` + (needs.length ? `, ${needSay}` : ''),
        needs.length ? { action: { label: 'Reconnect', run: () => realApp(signIn(needs[0])) } } : undefined);
    };
    matchMedia('(prefers-reduced-motion: reduce)').matches ? done() : setTimeout(done, 1200);
  }

  /* ---------- Linked accounts ---------- */
  const linked = {
    render() {
      const groups = TIERS.map(([k, label, desc]) => {
        const list = LINKED.filter(c => c.tier === k);
        return `<div class="cn-group"><div class="cn-ghead"><h4>${label}</h4><span class="ro">${list.length} accounts</span><p>${desc}</p></div>${rows(list, 'feeds')}</div>`;
      }).join('') + `<div class="cn-group"><div class="cn-ghead"><h4>Not linked yet</h4></div>${pending('feeds')}</div>`;
      return h.pageHead('Linked accounts', `${LINKED.length} linked, ${needs.length} needs attention. Every account is read-only unless you approve more.`,
        h.button('Add account', { icon: 'plus', attrs: 'data-cn="add"' })) +
        h.panel('Accounts', `${LINKED.length} linked`, colHead('feeds') + groups, { status: 'none', cls: 'cn-list' });
    },
    mount
  };

  /* ---------- Connection health ---------- */
  const DAYS = ['Oct 17', 'Oct 18', 'Oct 19', 'Oct 20', 'Oct 21', 'Oct 22', 'Oct 23'];
  const days = (c) => {
    const n = errs(c), say = c.err.map((x, i) => x ? `${x} on ${DAYS[i]}` : '').filter(Boolean).join(', ');
    return `<span class="cn-days" role="img" aria-label="${n ? say : 'No errors'}">${c.err.map(x => `<i class="${x ? 'e' : ''}"></i>`).join('')}</span><span class="cn-ecount${n ? ' bad' : ''}">${n}</span>`;
  };
  const health = {
    render() {
      const total = LINKED.reduce((a, c) => a + errs(c), 0);
      const tbody = LINKED.map(c => `<tr tabindex="0"${rowAi(c)}><td><span class="cn-hname">${logo(c.logo)}${esc(c.name)}</span></td>` +
        `<td class="num">${esc(c.last)}</td><td>${esc(c.next)}</td><td class="cn-dcell">${days(c)}</td>` +
        `<td class="${c.need ? 'cn-exp' : ''}">${esc(c.expiry)}</td><td class="cn-st">${status(c)}</td></tr>`).join('');
      /* "Garmin 7, Strava 1, YouTube 1": first word of each name with errors, most first */
      const errList = LINKED.filter(errs).sort((a, b) => errs(b) - errs(a)).map(c => `${c.name.split(' ')[0]} ${errs(c)}`).join(', ');
      const stats = `<div class="cn-stats">${h.stat(LINKED.length - needs.length, 'Healthy')}${h.stat(needs.length, 'Needs you', esc(andList(needs.map(c => c.name))), needs.length ? 'need' : '')}` +
        `${h.stat(total, 'Errors in 7 days', errList || 'None')}${nextExpiry ? h.stat(nextExpiry.label, 'Next token expiry', esc(nextExpiry.c.name)) : h.stat('None', 'Next token expiry')}</div>`;
      const btn = S.testing ? h.button(`Testing ${LINKED.length} connections…`, { icon: 'refresh', attrs: 'disabled' }) : h.button('Test all connections', { icon: 'refresh', attrs: 'data-cn="test"' });
      return h.pageHead('Connection health', `${LINKED.length - needs.length} healthy${needs.length ? ', ' + needSay : ''}. ${S.tested ? 'Tested all just now.' : 'Last full test Oct 22, 9:00 PM.'}`, btn) +
        h.panel('Last 7 days', '', stats, { status: 'you', cls: 'cn-summary' }) +
        h.panel('Every connection', `${LINKED.length} linked`, `<div class="cn-scroll"><table class="table cn-table"><thead><tr><th>Connector</th><th class="r">Last sync</th><th>Next sync</th><th>Errors, Oct 17 to 23</th><th>Token</th><th>Status</th></tr></thead><tbody>${tbody}</tbody></table></div>`, { status: 'none' });
    },
    mount
  };

  /* ---------- Recommended ---------- */
  const recommended = {
    render() {
      return h.pageHead('Recommended', `${RECS.length} accounts worth linking next. Each starts read-only, and you choose where its data may go.`) + recDeck(RECS);
    },
    mount
  };

  /* ---------- By pillar ---------- */
  const pillarView = (p) => ({
    render() {
      const P = PILLARS[p], list = LINKED.filter(c => c.pillars.includes(p)), recs = RECS.filter(r => r.pillars.includes(p));
      const pend = PENDING.pillars.includes(p);
      return h.pageHead(`${P} connectors`, `${list.length} linked accounts feed ${P}${recs.length ? `, and ${recs.length} more ${recs.length === 1 ? 'is' : 'are'} worth adding` : ''}.`) +
        h.panel('Linked', `${list.length} accounts`, colHead('data') + rows(list, 'data') + (pend ? pending('data') : ''), { status: list.some(c => c.need) ? 'you' : 'none', cls: 'cn-list' }) +
        `<h2 class="cn-h2">Worth adding</h2>` + (recs.length ? recDeck(recs) : h.empty(`Nothing to add for ${P} right now.`, h.button('See all recommendations', { attrs: 'data-nav="recommended"' })));
    },
    mount(el) { mount(el); el.addEventListener('click', (e) => { if (e.target.closest('[data-nav]')) H.navigate('connectors', 'recommended'); }); }
  });

  H.addViews('connectors', Object.assign({ linked, health, recommended },
    Object.fromEntries(Object.keys(PILLARS).map(p => ['pillar-' + p, pillarView(p)]))));
})();
