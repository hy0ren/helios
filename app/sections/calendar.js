/* Briefings > Calendar: day, week and month views of Daniel's Google Calendar. Add, edit and delete events, and approve
   what agents propose. Live, edits go to Google through the brain and approvals need a passkey; in mock mode sync is
   simulated: each change reads "Syncing" for about a second, then "Synced".
   The tree node is added in sections/briefing.js. */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc, ai = h.ai;
  const HH = 44;                                   // px per hour in day and week views
  // Live: the real clock, read again on every render and click (the app stays open for days). Mock: the shared sample
  // clock, Tue Oct 20, 9:52 AM.
  let NOW_M = 9 * 60 + 52, TODAY = '2026-10-20';
  const tick = () => { if (!H.live) return; const n = new Date(); NOW_M = n.getHours() * 60 + n.getMinutes(); const was = TODAY; TODAY = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    const st = H.state.calendar; if (st && st.anchor === was) st.anchor = TODAY; };   /* past midnight, follow today unless Daniel moved away */
  tick();
  const CALS = { personal: 'Personal', training: 'Training', school: 'School and research', social: 'Social' };
  const calKey = c => Object.hasOwn(CALS, c) ? c : 'personal';
  const fmt = (d, o) => d.toLocaleDateString('en-US', o), md = d => fmt(d, { month: 'short', day: 'numeric' });

  /* ---------- dates: events keep 'YYYY-MM-DD' keys and minutes after midnight ---------- */
  const pad = n => String(n).padStart(2, '0');
  const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addD = (k, n) => { const d = parse(k); d.setDate(d.getDate() + n); return key(d); };
  const monday = k => { const d = parse(k); return addD(k, -((d.getDay() + 6) % 7)); };
  const diff = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const hm = m => `${Math.floor(m / 60)}:${pad(m % 60)}`;                       // 24-hour, for grids and .ev columns
  const t12 = m => { const hr = Math.floor(m / 60) % 24; return `${hr % 12 || 12}:${pad(m % 60)} ${hr < 12 ? 'AM' : 'PM'}`; };
  const toTime = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`, fromTime = s => { const [a, b] = s.split(':').map(Number); return a * 60 + b; };
  const dayShort = k => fmt(parse(k), { weekday: 'short', month: 'short', day: 'numeric' });
  const dayRel = k => k === TODAY ? 'Today' : k === addD(TODAY, 1) ? 'Tomorrow' : dayShort(k);
  const when = o => `${dayShort(o.date)}, ${o.allDay ? 'all day' : `${t12(o.s)} to ${t12(o.e)}`}`;

  /* ---------- sample calendar (agrees with Today, This week and the shared canon) ---------- */
  const seed = H.fixtures.calendar();
  const SEED = () => H.data.collection('events', seed.events);
  const PROPS = () => H.data.collection('proposals', seed.proposals);
  const S = () => (tick(), H.state.calendar) || (H.state.calendar = { events: SEED(), props: PROPS(), view: 'week', anchor: TODAY, sync: 'ok', syncing: {}, scroll: 7 * HH, n: 0 });

  H.data.live('events', () => S().events);
  H.data.live('proposals', () => S().props);

  /* occurrences of every event (repeats expanded) between two date keys, inclusive */
  function between(from, to) {
    const st = S(), out = H.eventsBetween(st.events, from, to);
    st.props.forEach(p => { if (p.ev.date >= from && p.ev.date <= to) out.push({ ...p.ev, prop: p }); });
    return out.sort((a, b) => a.date.localeCompare(b.date) || (a.allDay ? -1 : b.allDay ? 1 : a.s - b.s));
  }
  H.calendarAgenda = between;
  H.openCalendarEvent = event => {
    const st = S();
    st.view = 'day';
    st.anchor = event.date;
    st.scroll = Math.max(0, (event.s / 60 - 1) * HH);
    H.navigate('briefing', 'calendar');
  };
  const isPast = o => o.date < TODAY || (o.date === TODAY && !o.allDay && o.e <= NOW_M);
  const soon = o => o.date === TODAY && !o.allDay && o.s > NOW_M && o.s - NOW_M <= 15;
  const desc = o => o.prop
    ? `Proposed: ${o.title}\n${o.prop.agent} proposes ${when(o)}${o.loc ? ', ' + o.loc : ''}. ${o.prop.why} Not on Google Calendar until you approve it.`
    : `${o.title}\n${when(o)}${o.loc ? ', ' + o.loc : ''}. ${CALS[calKey(o.cal)]} calendar.${o.notes ? ' ' + o.notes : ''}`;
  const cls = o => `c-${calKey(o.cal)}${o.prop ? ' prop' : ''}${isPast(o) ? ' past' : ''}${soon(o) ? ' next' : ''}${S().syncing[o.id] ? ' syncing' : ''}`;
  const attrs = o => `data-ev="${esc(o.id)}" data-date="${esc(o.date)}"${o.prop ? ` data-prop="${esc(o.prop.id)}"` : ''}${ai(desc(o), 'event')}`;
  const spin = `<span class="cal-spin" role="img" aria-label="Syncing">${h.icon('refresh', 's14')}</span>`;

  /* ---------- day and week grid ---------- */
  /* side-by-side lanes for overlapping timed events (greedy, per cluster) */
  function lanes(list) {
    let cluster = [], ends = [], end = -1;
    const flush = () => { cluster.forEach(o => { o.n = ends.length; }); cluster = []; ends = []; };
    list.forEach(o => {
      if (o.s >= end) flush();
      let i = ends.findIndex(x => x <= o.s);
      if (i < 0) { i = ends.length; ends.push(0); }
      ends[i] = o.e; o.lane = i; cluster.push(o); end = Math.max(end, o.e);
    });
    flush();
    return list;
  }
  const block = (o, wide) => `<button type="button" class="cal-ev ${cls(o)}${o.e - o.s <= 60 && !wide ? ' short' : ''}" ${attrs(o)} style="top:${o.s / 60 * HH}px;height:${Math.max((o.e - o.s) / 60 * HH, 20) - 2}px;left:calc(${o.lane} * 100% / ${o.n});width:calc(100% / ${o.n} - 3px)">` +
    `<span class="t">${o.prop ? '<b>Proposed</b> ' : ''}${esc(o.title)}</span>` +
    `<span class="m"><span class="num">${hm(o.s)}</span>${o.loc ? `<span>, ${esc(o.loc)}</span>` : ''}${soon(o) ? ` <em>in ${o.s - NOW_M} min</em>` : ''}</span>` +
    (wide && o.notes ? `<span class="m n">${esc(o.notes)}</span>` : '') + spin + '</button>';
  const chip = o => `<button type="button" class="cal-chip ${cls(o)}" ${attrs(o)}>${o.allDay ? '' : `<span class="num">${hm(o.s)}</span>`}<span class="t">${esc(o.title)}</span>${spin}</button>`;

  function grid(days) {
    const evs = between(days[0], days[days.length - 1]);
    const hours = Array.from({ length: 23 }, (_, i) => i + 1).filter(x => Math.abs(x * 60 - NOW_M) > 15 || !days.includes(TODAY))
      .map(x => `<span style="top:${x * HH}px">${x}:00</span>`).join('');
    /* hour lines, and a fainter half-hour line between them so the grid reads by the half hour without a wall of rules */
    const lines = Array.from({ length: 24 }, (_, i) => `<i style="top:${i * HH}px"></i><i class="half" style="top:${i * HH + HH / 2}px"></i>`).join('');
    const wide = days.length === 1;
    return `<div tabindex="0" role="region" aria-label="Calendar days" class="cal-wk${wide ? ' one' : ''}" style="--days:${days.length}"><div class="cal-wk-in">
      <div class="cal-row cal-dh-row"><span class="cal-gut"></span>${days.map(k => {
        const d = parse(k);
        return `<div class="cal-dh${k === TODAY ? ' today' : ''}${k < TODAY ? ' past' : ''}"><span>${fmt(d, { weekday: wide ? 'long' : 'short' })}</span><b class="num">${d.getDate()}</b></div>`;
      }).join('')}</div>
      <div class="cal-row cal-ad-row"><span class="cal-gut">All day</span>${days.map(k =>
        `<div class="cal-ad" data-slot="${k}" data-allday="1">${evs.filter(o => o.allDay && o.date === k).map(chip).join('')}</div>`).join('')}</div>
      <div class="cal-scroll" data-cal-scroll tabindex="0" role="region" aria-label="Calendar hours"><div class="cal-body cal-row" style="height:${24 * HH}px">
        <div class="cal-gut cal-hours" aria-hidden="true">${hours}${days.includes(TODAY) ? `<span class="now num" style="top:${NOW_M / 60 * HH}px">${hm(NOW_M)}</span>` : ''}</div>
        <div class="cal-lines" aria-hidden="true">${lines}</div>
        ${days.map(k => `<div class="cal-col${k === TODAY ? ' today' : ''}" data-slot="${k}">` +
          lanes(evs.filter(o => !o.allDay && o.date === k)).map(o => block(o, wide)).join('') +
          (k === TODAY ? `<div class="cal-now" style="top:${NOW_M / 60 * HH}px" aria-hidden="true"></div>` : '') + '</div>').join('')}
      </div></div></div></div>`;
  }

  /* ---------- month grid, plus the agenda it collapses to on a narrow canvas ---------- */
  function month(anchor) {
    const d = parse(anchor), first = key(new Date(d.getFullYear(), d.getMonth(), 1)), last = key(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    const start = monday(first), weeks = Math.ceil((diff(start, last) + 1) / 7), end = addD(start, weeks * 7 - 1);
    const evs = between(start, end);
    const cells = Array.from({ length: weeks * 7 }, (_, i) => {
      const k = addD(start, i), list = evs.filter(o => o.date === k), out = k < first || k > last;
      return `<div class="cal-mc${out ? ' out' : ''}${k === TODAY ? ' today' : ''}${k < TODAY ? ' past' : ''}" data-slot="${k}" data-month="1">` +
        `<button type="button" class="cal-mc-d num" data-c="day" data-date="${k}" aria-label="Open ${dayShort(k)}">${parse(k).getDate()}</button>` +
        list.slice(0, 3).map(chip).join('') +
        (list.length > 3 ? `<button type="button" class="cal-more" data-c="day" data-date="${k}">${list.length - 3} more</button>` : '') + '</div>';
    }).join('');
    const inMonth = evs.filter(o => o.date >= first && o.date <= last);
    const days = [...new Set(inMonth.map(o => o.date))];
    const agenda = days.length ? days.map(k => `<div class="cal-ag-day${k === TODAY ? ' today' : ''}">${dayRel(k)}</div>` +
      inMonth.filter(o => o.date === k).map(row).join('')).join('') : h.empty('Nothing this month. Add an event and it syncs to Google Calendar.');
    return `<div class="cal-mo" style="--weeks:${weeks}"><div class="cal-mo-head" aria-hidden="true">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<span>${x}</span>`).join('')}</div>` +
      `<div class="cal-mo-grid">${cells}</div></div><div class="cal-agenda">${agenda}</div>`;
  }

  /* a list row in the shell's .ev shape: 48px time column */
  const row = o => `<button type="button" class="ev cal-row-ev ${cls(o)}" ${attrs(o)}><time>${o.allDay ? '<small>All day</small>' : hm(o.s)}</time>` +
    `<div><div class="t"><i class="cal-sw" aria-hidden="true"></i>${o.prop ? '<b class="cal-pw">Proposed</b> ' : ''}${esc(o.title)}</div>` +
    `<div class="s">${o.loc ? esc(o.loc) : CALS[calKey(o.cal)]}${soon(o) ? `, <em>in ${o.s - NOW_M} min</em>` : ''}</div></div>${spin}</button>`;

  /* ---------- page ---------- */
  const VIEWS = { day: 'Day', week: 'Week', month: 'Month' };
  function range(st) {
    if (st.view === 'day') return [st.anchor, st.anchor];
    if (st.view === 'week') { const m = monday(st.anchor); return [m, addD(m, 6)]; }
    const d = parse(st.anchor);
    return [key(new Date(d.getFullYear(), d.getMonth(), 1)), key(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
  }
  function rangeLabel(st) {
    const [a, b] = range(st), da = parse(a), db = parse(b);
    if (st.view === 'day') return fmt(da, { weekday: 'long', month: 'long', day: 'numeric' });
    if (st.view === 'month') return fmt(da, { month: 'long', year: 'numeric' });
    return `${md(da)} to ${da.getMonth() === db.getMonth() ? db.getDate() : md(db)}, ${db.getFullYear()}`;
  }
  let pendingWrites = 0, writeFailed = false;
  function syncInner(st) {
    if (H.live ? pendingWrites : st.sync === 'run') return `<span class="dot run" aria-hidden="true"></span><span>Syncing with Google Calendar…</span>`;
    if (H.live && writeFailed) return `<span class="dot warn" aria-hidden="true"></span><span>Changes couldn’t sync with Google Calendar.</span>`;
    return `<span class="dot ok" aria-hidden="true"></span><span>Synced with Google Calendar</span><span class="cal-sync-t">just now</span>`;
  }

  function render() {
    const st = S(), q = H.query || {};
    if (q.view && VIEWS[q.view] && st.qv !== q.view) { st.view = st.qv = q.view; }
    const [a, b] = range(st), unit = VIEWS[st.view].toLowerCase();
    const inRange = between(a, b).filter(o => !o.prop).length;
    const todays = between(TODAY, TODAY).filter(o => !o.prop), next = todays.find(o => !o.allDay && o.s > NOW_M);
    const visProps = st.props;
    const sub = (todays.length ? `You have ${todays.length} event${todays.length === 1 ? '' : 's'} today${next ? `, and the next is at ${hm(next.s)}${next.loc ? ' in ' + esc(next.loc) : ''}` : ''}.` : 'Nothing on the calendar today.') +
      (visProps.length ? ` ${visProps.length} ${visProps.length === 1 ? 'change' : 'changes'} from your agents ${visProps.length === 1 ? 'is' : 'are'} waiting for you.` : '');
    const head = h.button('', { variant: 'icon', icon: 'chevron-left', attrs: `data-c="prev" aria-label="Previous ${unit}" data-tip="Previous ${unit}"` }) +
      h.button('Today', { attrs: 'data-c="today"' }) +
      h.button('', { variant: 'icon', icon: 'chevron-right', attrs: `data-c="next" aria-label="Next ${unit}" data-tip="Next ${unit}"` }) +
      `<div class="seg" role="group" aria-label="Calendar view">${Object.keys(VIEWS).map(v => `<button type="button" data-c="view" data-view="${v}" aria-pressed="${st.view === v}">${VIEWS[v]}</button>`).join('')}</div>`;
    const body = st.view === 'month' ? month(st.anchor) : grid(st.view === 'day' ? [st.anchor] : Array.from({ length: 7 }, (_, i) => addD(a, i)));
    const legend = `<span class="cal-legend">${Object.keys(CALS).map(c => `<span class="c-${c}"><i class="cal-sw" aria-hidden="true"></i>${CALS[c]}</span>`).join('')}</span>`;
    const main = h.panel(rangeLabel(st), `${inRange} event${inRange === 1 ? '' : 's'}`, body, { cls: 'cal-main', head,
      foot: `${legend}<span>Changes you make here sync to Google Calendar both ways. Agents ask you before adding or moving events.</span>` });

    const props = h.panel('Proposed by agents', visProps.length ? `${visProps.length} waiting` : '', visProps.length ? visProps.map(p => {
      const o = { ...p.ev, prop: p };
      return `<div class="item cal-prop c-${calKey(o.cal)}" tabindex="0"${ai(desc(o), 'event')}>
        <div class="t">${esc(o.title)}</div><div class="s"><span class="num">${when(o)}</span>${o.loc ? `, ${esc(o.loc)}` : ''}</div>
        <p class="cal-why">${h.token(esc(p.agent), { kind: 'agent', ai: `${p.agent}\nAgent that proposed this event.` })} ${esc(p.why)}</p>
        <div class="cal-acts">${h.button('Approve', { size: 'sm', icon: 'check', attrs: `data-c="approve" data-prop="${esc(p.id)}"` })}${h.button('Dismiss', { variant: 'ghost', size: 'sm', attrs: `data-c="dismiss" data-prop="${esc(p.id)}"` })}</div></div>`;
    }).join('') : h.empty('Nothing waiting. When an agent wants to add or move an event, it asks here first.'), { status: visProps.length ? 'you' : 'off' });

    const up = between(TODAY, addD(TODAY, 6)).filter(o => !o.prop && !isPast(o));
    const days = [...new Set(up.map(o => o.date))];
    const upcoming = h.panel('Next 7 days', `${up.length} event${up.length === 1 ? '' : 's'}`, `<div class="cal-up">${days.map(k =>
      `<div class="cal-ag-day${k === TODAY ? ' today' : ''}">${dayRel(k)}</div>` + up.filter(o => o.date === k).map(row).join('')).join('')}</div>`, { status: 'none' });

    return h.pageHead('Calendar', sub, `<span class="cal-sync" data-cal-sync role="status">${syncInner(st)}</span>` +
      h.button('New event', { variant: 'primary', icon: 'plus', attrs: 'data-c="new"' })) +
      `<div class="cal-layout"><div class="cal-main-col">${main}</div><div class="cal-side">${props}${upcoming}</div></div>`;
  }

  /* ---------- sync: flip the readout and the touched events, then settle ---------- */
  let syncTimer = 0;
  function paintSync() {
    const st = S(), r = document.querySelector('[data-cal-sync]');
    if (r) r.innerHTML = syncInner(st);
    document.querySelectorAll('.view-calendar [data-ev]').forEach(n => n.classList.toggle('syncing', !!st.syncing[n.dataset.ev]));
  }
  function sync(id) {
    const st = S();
    st.sync = 'run'; if (id) st.syncing[id] = 1;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { st.sync = 'ok'; st.syncing = {}; paintSync(); }, 1000);
    paintSync();
  }

  /* ---------- add and edit ---------- */
  const seg = (group, opts, on) => `<div class="seg" role="group">${Object.keys(opts).map(v =>
    `<button type="button" data-pick="${group}" data-value="${v}" aria-pressed="${v === on}">${opts[v]}</button>`).join('')}</div>`;
  /* `typed` is what a failed save held: the form opens with it again */
  function editDialog(orig, preset, typed) {
    const st = S(), before = orig || { title: '', date: TODAY, s: 600, e: 660, allDay: false, cal: 'personal', loc: '', notes: '', repeat: 'none', ...preset }, o = { ...before, ...typed };
    const s = o.allDay ? 540 : o.s, e = o.allDay ? 600 : o.e;
    let was = { ...before, cal: calKey(before.cal) };   /* the event as this form found it */
    H.openDialog({
      title: orig ? 'Edit event' : 'New event',
      text: 'Saves to Google Calendar as soon as you add it.',
      submit: orig ? 'Save changes' : 'Add event',
      fields: `<label class="field"><span>Title</span><input class="input" name="title" autocomplete="off" placeholder="Coffee with Marcus" value="${esc(o.title)}"></label>
        <div class="cal-when"><label class="field"><span>Date</span><input class="input" type="date" name="date" value="${o.date}"></label>
          <label class="field"><span>Starts</span><input class="input" type="time" name="s" step="300" value="${toTime(s)}"${o.allDay ? ' disabled' : ''}></label>
          <label class="field"><span>Ends</span><input class="input" type="time" name="e" step="300" value="${toTime(e)}"${o.allDay ? ' disabled' : ''}></label></div>
        <label class="check cal-allday"><input type="checkbox" name="allday"${o.allDay ? ' checked' : ''}><span class="check-box">${h.icon('check')}</span><span class="check-text">All day</span></label>
        <div class="field"><span>Calendar</span>${seg('cal', CALS, calKey(o.cal))}</div>
        <label class="field"><span>Location</span><input class="input" name="loc" autocomplete="off" placeholder="Optional" value="${esc(o.loc)}"></label>
        <label class="field"><span>Notes</span><textarea class="input" name="notes" placeholder="Optional">${esc(o.notes)}</textarea></label>
        <div class="field"><span>Repeat</span>${seg('rep', { none: 'Does not repeat', daily: 'Daily', weekly: 'Weekly' }, o.repeat)}</div>`,
      init(d) {
        d.classList.add('cal-dlg');
        const all = d.querySelector('[name="allday"]');
        all.addEventListener('change', () => d.querySelectorAll('[name="s"],[name="e"]').forEach(i => { i.disabled = all.checked; }));
      },
      onSubmit(f, d) {
        const v = n => f.querySelector(`[name="${n}"]`).value.trim(), pick = g => d.querySelector(`[data-pick="${g}"][aria-pressed="true"]`).dataset.value;
        const allDay = f.querySelector('[name="allday"]').checked;
        if (!v('title')) return 'Add a title.';
        if (!/^\d{4}-\d\d-\d\d$/.test(v('date'))) return 'Pick a date.';
        const ns = allDay ? null : fromTime(v('s') || '00:00'), ne = allDay ? null : fromTime(v('e') || '00:00') || 1440;   // ending at 00:00 is midnight that night
        if (!allDay && ne <= ns) return 'The event has to end after it starts.';
        const data = { title: v('title'), date: v('date'), s: ns, e: ne, allDay, cal: pick('cal'), loc: v('loc'), notes: v('notes'), repeat: pick('rep') };
        if (H.live) {
          const now = orig && st.events.find(x => x.id === orig.id), newer = now && { ...now, cal: calKey(now.cal) };
          const { value, clash } = newer ? H.newer.merge(was, newer, data, [['title'], ['date', 's', 'e', 'allDay'], ['cal'], ['loc'], ['notes'], ['repeat']]) : { value: data, clash: [] };
          if (clash.length) {
            was = newer;
            const k = clash[0], said = k === 'date' ? `${newer.date}${newer.allDay ? ', all day' : `, ${toTime(newer.s)} to ${toTime(newer.e)}`}` : newer[k] || 'empty';
            return `The ${k === 'date' ? 'time' : { loc: 'location', cal: 'calendar' }[k] || k} changed somewhere else after you opened this. It is now: ${said}. Save again to replace it with yours.`;
          }
          saveLive(orig, value, () => editDialog(orig && (st.events.find(x => x.id === orig.id) || orig), null, data)); return true;
        }
        let id;
        if (orig) { Object.assign(st.events.find(x => x.id === orig.id), data); id = orig.id; }
        else { id = 'event-' + crypto.randomUUID(); st.events.push({ id, ...data }); }
        H.data.touch('events',st.events.find(e=>e.id===id));
        if (st.view !== 'month' && !allDay) st.scroll = Math.max(0, ns / 60 * HH - 2 * HH);
        st.anchor = data.date;
        H.rerender(); sync(id);
        H.toast(`${orig ? 'Saved' : 'Added'} ${data.title}. Syncing to Google Calendar.`);
        return true;
      }
    });
  }

  /* Live: Google first, then the brain rewrites the note and the stream refreshes this page. */
  async function writeLive(operation, success, failure, again) {
    if (!pendingWrites) writeFailed = false;
    pendingWrites++; paintSync();
    try {
      await operation(); H.toast(success);
    } catch (err) {
      writeFailed = true; H.toast(failure(err.message), again && { action: { label: 'Edit again', run: again }, ms: 30000 });
    } finally { pendingWrites--; paintSync(); }
  }
  function saveLive(orig, data, again) {
    S().anchor = data.date;
    writeLive(() => orig ? H.call('PATCH', `/api/events/${encodeURIComponent(orig.id)}`, data) : H.call('POST', '/api/events', data),
      `${orig ? 'Saved' : 'Added'} ${data.title} to Google Calendar.`, message => `Couldn't save ${data.title}: ${message}`, again);
  }
  function remove(id) {
    const st = S(), i = st.events.findIndex(x => x.id === id), o = st.events[i];
    if (i < 0) return;
    if (H.live) {
      writeLive(() => H.call('DELETE', `/api/events/${encodeURIComponent(id)}`), `Deleted ${o.title} from Google Calendar.`, message => `Couldn't delete ${o.title}: ${message}`);
      return;
    }
    st.events.splice(i, 1);
    H.rerender(); sync();
    H.toast(`Deleted ${o.title}`, { action: { label: 'Undo', run: () => { st.events.splice(i, 0, o); if (H.current.page === 'calendar') H.rerender(); sync(o.id); } } });
  }
  function approve(pid) {
    const st = S(), p = st.props.find(x => x.id === pid);
    if (!p) return;
    if (H.live) {
      /* An agent's event needs a fresh passkey; the brain checks it and records the approval. */
      const failure = message => `Not approved: ${/not found|404/i.test(message) ? 'approve agent events in the browser with your passkey' : message}`;
      H.auth.stepUp().then(token => writeLive(() => H.call('POST', `/api/proposals/${encodeURIComponent(pid)}/approve`, {}, { 'X-Helios-StepUp': token }),
        `Approved ${p.ev.title}. Added to Google Calendar.`, failure), err => H.toast(failure(err.message)));
      return;
    }
    if (!H.policy.execute(p.agent.toLowerCase(), 'calendar.write', {approved: true, detail: p.ev.title}, () => {
      st.props.splice(st.props.indexOf(p), 1);
      st.events.push(p.ev);
    }).ok) return;
    H.rerender(); sync(p.ev.id);
    H.toast(`Approved ${p.ev.title}. Added to Google Calendar.`);
  }
  function dismiss(pid) {
    const st = S(), i = st.props.findIndex(x => x.id === pid), p = st.props[i];
    if (i < 0) return;
    st.props.splice(i, 1); H.rerender();
    const restoreLocal = () => {
      if (!st.props.some(x => x.id === p.id)) st.props.splice(Math.min(i, st.props.length), 0, p);
      if (H.current.page === 'calendar') H.rerender();
    };
    if (H.live) {
      H.call('POST', `/api/proposals/${encodeURIComponent(pid)}/dismiss`, {}).then(() => {
        H.toast(`Dismissed ${p.ev.title}`, { action: { label: 'Undo', run: () => {
          H.call('POST', `/api/proposals/${encodeURIComponent(pid)}/restore`, {}).then(restoreLocal, err => H.toast(`Couldn't restore ${p.ev.title}: ${err.message}`));
        } } });
      }, err => { restoreLocal(); H.toast(`Couldn't dismiss ${p.ev.title}: ${err.message}`); });
      return;
    }
    H.toast(`Dismissed ${p.ev.title}`, { action: { label: 'Undo', run: restoreLocal } });
  }

  /* ---------- event popover (a floating layer, so it lives on body) ---------- */
  let pop = null;
  function closePop(refocus) {
    if (!pop) return;
    const { el, back, off } = pop; pop = null; off(); el.remove();
    if (refocus && back && back.isConnected) back.focus();
  }
  function openPop(anchor) {
    closePop();
    const st = S(), id = anchor.dataset.ev, p = anchor.dataset.prop && st.props.find(x => x.id === anchor.dataset.prop);
    const base = p ? p.ev : st.events.find(x => x.id === id);
    if (!base) return;
    const o = { ...base, date: anchor.dataset.date, prop: p || null };
    const el = document.createElement('div');
    el.className = `cal-pop liquid thick c-${calKey(o.cal)}`; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', o.title);
    const rep = o.repeat === 'daily' ? 'Every day' : o.repeat === 'weekly' ? `Every ${fmt(parse(base.date), { weekday: 'long' })}` : '';
    el.innerHTML = `<div class="cal-pop-head"><i class="cal-sw" aria-hidden="true"></i><h3>${esc(o.title)}</h3>${h.button('', { variant: 'icon', icon: 'x', attrs: 'data-p="close" aria-label="Close"' })}</div>
      <dl><dt>When</dt><dd class="num">${when(o)}</dd>${rep ? `<dt>Repeats</dt><dd>${rep}</dd>` : ''}${o.loc ? `<dt>Where</dt><dd>${esc(o.loc)}</dd>` : ''}
      <dt>Calendar</dt><dd>${CALS[calKey(o.cal)]}</dd>${o.notes ? `<dt>Notes</dt><dd>${esc(o.notes)}</dd>` : ''}</dl>
      ${p ? `<p class="cal-pop-note"><b>${esc(p.agent)}</b> ${esc(p.why)} It goes on Google Calendar when you approve it.</p>`
          : `<p class="cal-pop-note">On Google Calendar.${rep ? ' Edits and deletes apply to every repeat.' : ''}</p>`}
      <div class="cal-pop-acts">${p
        ? h.button('Approve', { variant: 'primary', size: 'sm', icon: 'check', attrs: 'data-p="approve"' }) + h.button('Dismiss', { variant: 'ghost', size: 'sm', attrs: 'data-p="dismiss"' })
        : h.button('Edit', { size: 'sm', icon: 'pen', attrs: 'data-p="edit"' }) + h.button('Delete', { variant: 'danger', size: 'sm', icon: 'trash', attrs: 'data-p="delete"' })}</div>`;
    document.body.appendChild(el);
    const r = anchor.getBoundingClientRect(), w = el.offsetWidth, ht = el.offsetHeight;
    let x = r.right + 8 + w > innerWidth - 8 ? r.left - 8 - w : r.right + 8;
    if (x < 8) x = Math.min(Math.max(8, r.left), innerWidth - w - 8);
    el.style.left = x + 'px';
    el.style.top = Math.max(8, Math.min(r.top, innerHeight - ht - 8)) + 'px';
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      const a = b.dataset.p;
      closePop(a === 'close');
      if (a === 'edit') editDialog(base);
      else if (a === 'delete') remove(base.id);
      else if (a === 'approve') approve(p.id);
      else if (a === 'dismiss') dismiss(p.id);
    });
    const down = e => { if (!el.contains(e.target) && !e.target.closest('[data-ev]')) closePop(); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); closePop(true); } };
    document.addEventListener('pointerdown', down, true); document.addEventListener('keydown', key, true);
    pop = { el, back: anchor, off: () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key, true); } };
    el.querySelector('.cal-pop-acts .btn').focus();
  }

  /* ---------- behaviour ---------- */
  function mount(el) {
    const st = S(), q = H.query || {};
    const sc = el.querySelector('[data-cal-scroll]');
    if (sc) { sc.scrollTop = st.scroll; sc.addEventListener('scroll', () => { st.scroll = sc.scrollTop; }, { passive: true }); }
    el.addEventListener('click', e => {
      const c = e.target.closest('[data-c]');
      if (c) {
        const a = c.dataset.c, [from] = range(st);
        const step = n => st.view === 'day' ? addD(st.anchor, n) : st.view === 'week' ? addD(from, 7 * n)
          : key(new Date(parse(st.anchor).getFullYear(), parse(st.anchor).getMonth() + n, 1));
        if (a === 'prev' || a === 'next') { st.anchor = step(a === 'prev' ? -1 : 1); H.rerender(); }
        else if (a === 'today') { st.anchor = TODAY; st.scroll = 7 * HH; H.rerender(); }
        else if (a === 'view') { st.view = c.dataset.view; H.rerender(); }
        else if (a === 'day') { st.view = 'day'; st.anchor = c.dataset.date; H.rerender(); }
        else if (a === 'new') { const [x, y] = range(st); editDialog(null, { date: TODAY >= x && TODAY <= y ? TODAY : x, s: 600, e: 660 }); }
        else if (a === 'approve') approve(c.dataset.prop);
        else if (a === 'dismiss') dismiss(c.dataset.prop);
        return;
      }
      const ev = e.target.closest('[data-ev]');
      if (ev) { pop && pop.back === ev ? closePop() : openPop(ev); return; }
      const slot = e.target.closest('[data-slot]');
      if (!slot) return;
      if (slot.dataset.allday) editDialog(null, { date: slot.dataset.slot, allDay: true });
      else if (slot.dataset.month) editDialog(null, { date: slot.dataset.slot, s: 600, e: 660 });
      else {
        const m = Math.min(23 * 60, Math.max(0, Math.floor((e.clientY - slot.getBoundingClientRect().top) / HH * 2) * 30));
        editDialog(null, { date: slot.dataset.slot, s: m, e: m + 60 });
      }
    });
    /* QA flag: ?new=1 opens the add-event dialog */
    if (q.new && !document.querySelector('dialog[open]')) editDialog(null, { date: TODAY, s: 900, e: 960 });
    return () => closePop();
  }

  H.addViews('briefing', { calendar: { render, mount, live: true } });
})();
