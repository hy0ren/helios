/* Briefings › Schedule: everything the brain runs on its own (its scheduler), in the order it runs next.
   Each row has a 24-hour strip of today's runs; the strips line up, so the page reads as one timeline with a shared now line.
   Live: GET /api/schedule. Sample: a fixed list whose next runs are worked out from now. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc;
  const S = H.state.schedule || (H.state.schedule = {});

  /* the brain's job ids in words: [name, what it does] */
  const NAMES = {
    'herald-daily': ['Morning briefing', 'Herald writes today’s briefing from your calendar, mail and accounts'],
    'herald-weekly': ['Weekly and yearly review', 'Herald looks back over the week and the year so far'],
    'memory-suggestions': ['Suggested memories', 'Looks for things worth remembering in your chats'],
    markets: ['Markets refresh', 'Prices, indexes and your boards'],
    'sync-check': ['Tool hub check', 'Compares skills and MCP servers across your 5 coding tools'],
    'wellness-reorders': ['Product reorders', 'Reminds you five days before a product runs out']
  };
  function named({ id, name }) {
    if (/^watch-/.test(id)) return ['Watch', name || ''];
    if (NAMES[id]) return NAMES[id];
    const c = /^connector-(.+)$/.exec(id), a = /^agent-(.+)$/.exec(id);
    if (c) { const x = H.data.list('connectors').find(k => k.id === c[1]); return [`${x ? x.name : c[1]} sync`, x ? x.what : 'Reads what’s new from the account']; }
    if (a) { const x = H.agents && H.agents.get(a[1]); return [x && x.n ? x.n : a[1], x && (x.role || x.task) || 'Runs on its own cadence']; }
    return [id, ''];
  }
  /* the plate: a connector shows its brand, everything else its drawn picture */
  const plateFor = (j) => { const c = /^connector-(.+)$/.exec(j.id); return H.plate(c ? named(j)[0].replace(/ sync$/, '') : named(j)[0], { id: c ? c[1] : '', real: !!c }); };

  /* ---------- times ---------- */
  const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  const clock = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const at = (hh, mm) => clock(new Date(2000, 0, 1, hh, mm));
  function cadence(when) {
    let m = /^every (\d+)(m|h)$/.exec(when);
    if (m) return m[1] === '1' ? `Every ${m[2] === 'm' ? 'minute' : 'hour'}` : `Every ${m[1]} ${m[2] === 'm' ? 'minutes' : 'hours'}`;
    if ((m = /^daily (\d\d):(\d\d)$/.exec(when))) return `Every day at ${at(+m[1], +m[2])}`;
    if ((m = /^weekly (\w+) (\d\d):(\d\d)$/.exec(when))) return `${DAYS[DAY.indexOf(m[1])]} at ${at(+m[2], +m[3])}`;
    return when;
  }
  H.cadenceWords = cadence;
  /* the runs that fall today, as epoch ms. "every" slots are epoch multiples (the scheduler's rule), so they're worked out the same way */
  function runsToday(when, now) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), end = start + 864e5;
    let m = /^every (\d+)(m|h)$/.exec(when);
    if (m) { const ms = +m[1] * (m[2] === 'h' ? 3.6e6 : 6e4); if (ms < 3.6e6) return 'band'; const out = []; for (let t = Math.ceil(start / ms) * ms; t < end; t += ms) out.push(t); return out; }
    if ((m = /^daily (\d\d):(\d\d)$/.exec(when))) return [start + (+m[1] * 60 + +m[2]) * 6e4];
    if ((m = /^weekly (\w+) (\d\d):(\d\d)$/.exec(when)) && DAY[now.getDay()] === m[1]) return [start + (+m[2] * 60 + +m[3]) * 6e4];
    return [];
  }
  /* sample only: the next run after now (the live brain sends its own) */
  function nextAfter(when, now) {
    for (let d = 0; d < 8; d++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, 12), runs = runsToday(when, day);
      if (runs === 'band') { const ms = +/\d+/.exec(when)[0] * 6e4; return new Date(Math.ceil((+now + 1) / ms) * ms).toISOString(); }
      const t = runs.find(x => x > +now); if (t) return new Date(t).toISOString();
    }
    return null;
  }
  const until = (iso, now) => {
    const min = Math.max(0, Math.round((Date.parse(iso) - now) / 6e4));
    return min < 1 ? 'now' : min < 60 ? `in ${min} min` : min < 36 * 60 ? `in ${Math.round(min / 60)} h` : `in ${Math.round(min / 1440)} days`;
  };
  const when = (iso, now) => { const d = new Date(iso); return d.toDateString() === now.toDateString() ? clock(d) : `${d.toLocaleDateString([], { weekday: 'short' })} ${clock(d)}`; };

  /* ---------- data ---------- */
  const SAMPLE = [['herald-daily', 'daily 05:30'], ['connector-gmail', 'every 15m'], ['connector-gcal', 'every 5m'], ['connector-strava', 'daily 06:10'],
    ['memory-suggestions', 'daily 03:30'], ['connector-garmin', 'daily 05:15'], ['connector-health', 'daily 04:45'], ['markets', 'every 6h'], ['sync-check', 'daily 08:00'],
    ['wellness-reorders', 'daily 09:00'], ['connector-etsy', 'daily 06:30'], ['herald-weekly', 'weekly sun 21:00']];
  function sample(now) {
    return SAMPLE.map(([id, w]) => ({ id, when: w, next: nextAfter(w, now), running: false,
      last: id === 'connector-garmin' ? { outcome: 'fail', at: new Date(+now - 2 * 864e5).toISOString() } : null }))
      .sort((a, b) => String(a.next).localeCompare(String(b.next)));
  }
  function load() {
    if (S.busy) return;
    S.busy = true;
    H.call('GET', '/api/schedule').then(r => { S.jobs = r.jobs || []; S.err = ''; }, e => { S.err = e.message; })
      .finally(() => { S.busy = false; S.at = Date.now(); if (H.current.page === 'schedule') H.rerender(); });
  }

  /* ---------- page ---------- */
  /* the axis is a row too, so its ticks sit exactly over every row's strip */
  const AXIS = `<div class="lrow sc-row sc-axis" aria-hidden="true"><span class="lrow-main"></span><span class="lrow-trail"><span class="sc-ticks">${['12 AM', '6 AM', '12 PM', '6 PM'].map(t => `<i>${t}</i>`).join('')}</span><span></span></span></div>`;
  function rail(j, now) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), pct = (t) => ((t - start) / 864e3).toFixed(2) + '%';
    const runs = runsToday(j.when, now);
    const marks = runs === 'band' ? `<span class="sc-band"></span>` : runs.map(t => `<b class="${t < +now ? 'past' : ''}" style="left:${pct(t)}"></b>`).join('');
    return `<span class="sc-rail" aria-hidden="true">${marks}<i class="sc-now" style="left:${pct(+now)}"></i></span>`;
  }
  function row(j, now) {
    const [name, what] = named(j), failed = j.last && j.last.outcome === 'fail';
    const next = j.running ? `<span class="sc-next run">Running</span>`
      : j.next ? `<span class="sc-next">${esc(when(j.next, now))}<small>${esc(until(j.next, now))}</small></span>` : `<span class="sc-next">Paused</span>`;
    const desc = (failed ? `<span class="sc-fail">Last run failed ${esc(when(j.last.at, now))}.</span> ` : '') + esc(cadence(j.when)) + (what ? `. ${esc(what)}` : '');
    return h.lrow(esc(name), desc, rail(j, now) + next, { lead: plateFor(j), cls: 'sc-row' + (failed ? ' fail' : ''),
      attrs: `tabindex="0"${h.ai(`${name}\n${cadence(j.when)}. ${what}. ${j.running ? 'Running now.' : j.next ? 'Next run ' + when(j.next, now) + '.' : ''}${failed ? ' The last run failed.' : ''}`, 'job', 'Why did it fail?|Run it now')}` });
  }
  const schedule = {
    live: true,
    render() {
      const now = new Date();
      if (H.live && (!S.at || Date.now() - S.at > 30_000)) load();
      const jobs = H.live ? S.jobs : sample(now);
      if (!jobs) return h.skeleton('Schedule');
      if (!jobs.length) return h.pageHead('Schedule', S.err ? `The schedule is unavailable: ${esc(S.err)}` : 'Nothing runs on its own yet.') +
        h.empty(S.err ? 'Helios couldn’t read the schedule.' : 'Link an account in Connectors and its sync shows up here.', S.err ? h.button('Retry', { attrs: 'data-sc="retry"' }) : '');
      const first = jobs.find(j => j.next), fails = jobs.filter(j => j.last && j.last.outcome === 'fail').length;
      const sub = `${jobs.length} jobs run on their own.${first ? ` Next is ${named(first)[0]}, ${until(first.next, now)}.` : ''}${fails ? ` ${fails === 1 ? 'One' : fails} failed last time.` : ''}`;
      return h.pageHead('Schedule', esc(sub), h.button('All jobs', { icon: 'activity', attrs: 'data-sc="jobs"' })) +
        `<div class="u-col">${h.group('Today and next', AXIS + jobs.map(j => row(j, now)).join(''))}</div>`;
    },
    mount(el) {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sc]'); if (!b) return;
        if (b.dataset.sc === 'jobs') H.navigate('briefing', 'jobs');
        else if (b.dataset.sc === 'retry') { S.at = 0; load(); }
      });
      /* the now line and the "in 12 min" words move with the clock */
      const tick = setInterval(() => { if (H.current.page === 'schedule') H.rerender(); }, 60_000);
      return () => clearInterval(tick);
    }
  };
  H.addViews('briefing', { schedule });
})();
