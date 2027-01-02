(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const DAY = 86400000;
  const localDate = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const here = () => H.current.section === 'briefing' && H.current.page === 'today';
  const starter = 'Draft a short project review checklist covering milestones, blockers, open decisions and a concrete next step. Use only this prompt. Do not access files, send messages or make changes.';
  const QUIET = ['Notification', 'System', 'File'];   // counted, but the rows go to what they belong to
  let snapshot, pending, version = 0, expanded = false;

  function refresh() {
    const mine = ++version;
    const get = path => H.call('GET', path).catch(() => null);
    pending = Promise.all([get('/api/briefing/commitments'), get('/api/approvals'), get('/api/overnight'), get('/api/attention'), get('/api/missions')])
      .then(async ([tasks, asks, night, alerts, missions]) => {
        const since = alerts?.checkedAt || new Date(Date.now() - DAY).toISOString();
        const changes = alerts && await H.call('POST', '/api/activity', { after: since, skip: QUIET }).catch(() => null);
        if (mine !== version) return;
        pending = null;
        // An older brain may not know these two: leave them out rather than break the page.
        const known = Array.isArray(alerts?.items);
        snapshot = { tasks, asks, night, missions, alerts: known ? alerts : null, changes: known && changes?.counts && changes.rows ? changes : null, since };
        if (here()) H.rerender();
      });
  }
  H.on('navigate', () => { version++; snapshot = pending = null; expanded = false; });
  H.on('source', ({type}) => {
    if (here() && ['notes','jobs','approvals','overnight','mail','events','projects','reconnect'].includes(type)) refresh();
  });

  function render() {
    if (!snapshot && !pending) refresh();
    if (!snapshot) return h.panel('Priorities', '', h.skeletonRows(2), { status: 'run' });
    const { tasks, asks, night, alerts, missions } = snapshot;
    const now = new Date(), today = localDate(now), tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const rows = [], evening = now.getHours() >= 17, horizon = evening ? localDate(tomorrow) : today;
    const row = (icon, title, detail, target, tone = '', rank = 3) => {
      const link = target.startsWith('#/');
      const opts = link ? { href: target } : { button: true, attrs: 'data-priority="' + esc(target) + '"' };
      const html = h.lrow(esc(title), esc(detail), '', { ...opts, cls: tone, lead: H.icon(icon) });
      rows.push({html:link ? html : '<ui-button>' + html + '</ui-button>',rank});
    };
    // A date-only task is due at the end of its day, after any timed commitments.
    const deadline = task => !task.due ? '9999' : task.due.length === 10 ? task.due + ' 24:00' : task.due;
    const open = (tasks?.items || []).filter(task => !task.due || task.due.slice(0, 10) <= horizon)
      .sort((a, b) => deadline(a).localeCompare(deadline(b)));
    for (const task of open) {
      const overdue = task.due && (task.due.slice(0, 10) < today || (task.due.length > 10 && Date.parse(task.due.replace(' ', 'T')) < +now));
      const day = task.due && new Date(task.due.slice(0, 10) + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' });
      const when = task.due?.slice(0, 10) === today ? 'today' : task.due?.slice(0, 10) === localDate(tomorrow) ? 'tomorrow' : day;
      const time = task.due?.slice(11);
      const label = !task.due ? 'Open task' : (overdue ? 'Overdue since ' : 'Due ') + when + (time ? ' at ' + time : '');
      row('note', task.title, label + '. View in ' + task.source, 'task-' + tasks.items.indexOf(task), overdue ? 'br-late' : '', overdue ? 0 : task.due ? 2 : 5);
    }
    if (open.length > 2) {
      const extra = rows.splice(2);
      rows.push({rank:5,html:`<ui-collapsible${expanded ? ' default-open' : ''}>
        <ui-collapsible-trigger><button type="button" class="btn btn-ghost" data-more-tasks>
          ${H.icon('chevron-down')}${extra.length} more ${extra.length === 1 ? 'task' : 'tasks'}
        </button></ui-collapsible-trigger>
        <ui-collapsible-panel${expanded ? '' : ' hidden'}><div class="br-more-tasks">${extra.map(x=>x.html).join('')}</div></ui-collapsible-panel>
      </ui-collapsible>`});
    }
    // Overdue tasks and connector sign-ins are listed below from their own sources.
    for (const a of (alerts?.items || []).filter(a => a.kind !== 'job' && a.href !== '#/briefing/today').slice(0, 3))
      row(a.kind === 'conflict' ? 'calendar' : 'clock', a.title, a.why + ' ' + a.next, a.href, a.urgent ? 'br-late' : '', a.urgent ? 0 : 3);
    if (asks?.length) {
      const first = asks[0];
      row('activity', 'Review ' + first.by + '’s request', first.detail + (asks.length > 1 ? ' and ' + (asks.length - 1) + ' more in Jobs' : ' in Jobs'), 'jobs', 'br-action', 1);
    } else {
      const job = H.data.list('jobs').find(j => j.st === 'need');
      if (job) row('activity', job.t, job.agent + ' is waiting for a decision in Jobs', 'jobs', 'br-action', 1);
    }
    const proposals = H.data.list('proposals');
    if (proposals.length) row('calendar', 'Review a calendar change', proposals[0].ev.title + ', proposed by ' + proposals[0].agent, '#/briefing/calendar', 'br-action', 1);
    const next = H.calendarAgenda(today, localDate(tomorrow)).find(e => !e.prop && !e.allDay && Number.isFinite(e.s) &&
      (e.date > today || e.s > now.getHours() * 60 + now.getMinutes()));
    if (next) {
      const time = (next.date === today ? 'Today' : 'Tomorrow') + ' at ' + Math.floor(next.s / 60) + ':' + String(next.s % 60).padStart(2, '0');
      const prep = String(next.notes || '').trim().split('\n')[0].slice(0, 140) ||
        (next.loc ? 'Check the location at ' + next.loc : 'Review the agenda and choose one outcome');
      snapshot.event = next;
      row('calendar', 'Prepare for ' + next.title, time + '. ' + prep, 'calendar', '', 2);
    }
    const mail = H.data.list('mail').filter(m => (m.hand || m.urgent || m.due) && m.status !== 'sent' &&
      Number.isFinite(Date.parse(m.when)) && Date.parse(m.when) <= +now && +now - Date.parse(m.when) < 3 * DAY)
      .sort((a,b) => Number(!!b.urgent)-Number(!!a.urgent) || Date.parse(b.when)-Date.parse(a.when)).slice(0,2);
    mail.forEach((m,i) => row('mail', m.subj || 'Email needing a reply', [m.from, m.sum || 'Review this email', m.due && 'Due '+m.due].filter(Boolean).join('. '), 'mail-'+i, m.urgent ? 'br-action' : '', m.urgent ? 1 : 3));
    snapshot.mail = mail;
    const mission = (missions?.missions || []).filter(m => m.status === 'active' && m.summary?.next && !m.summary?.blocked && !m.summary?.stalled)
      .sort((a,b) => Number(b.priority === 'high') - Number(a.priority === 'high') || String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')))[0];
    if (mission) row('reticle', 'Continue ' + mission.title, `${mission.summary.done} of ${mission.summary.total} tasks done. Next: ${mission.summary.next}`, '#/command/missions?mission='+encodeURIComponent(mission.id), '', 3);
    const recentProject = H.data.list('projects').filter(p => !p.past && Date.parse(p.updatedAt) <= +now && +now-Date.parse(p.updatedAt) < DAY)
      .sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt))[0];
    if (recentProject) row('projects', 'Project updated: '+recentProject.name, (recentProject.next ? 'Next: '+recentProject.next+'. ' : '') + 'Updated '+new Date(recentProject.updatedAt).toLocaleString()+'.', '#/projects/'+encodeURIComponent(recentProject.id), '', 4);
    const reports = (night?.items || []).filter(i => !i.reviewed && ['done', 'failed'].includes(i.state));
    if (reports.length) {
      const failed = reports.filter(i => i.state === 'failed').length;
      row('clock', 'Review overnight work', (failed ? failed + ' failed. ' : '') + reports.length + ' to review, including “' +
        reports[0].task.slice(0, 90) + '”' + (reports[0].result ? '. ' + reports[0].result.replace(/\s+/g, ' ').slice(0, 140) : reports[0].detail ? '. ' + reports[0].detail.replace(/\s+/g, ' ').slice(0, 140) : ''), '#/briefing/overnight', failed ? 'br-late' : '');
    }
    const start = new Date(now), end = new Date(now);
    start.setDate(start.getDate() - 1); start.setHours(20, 0, 0, 0); end.setHours(8, 0, 0, 0);
    const jobs = new Set((night?.items || []).map(i => i.jobId));
    const runs = H.data.list('runs').filter(r => !jobs.has(r.key) && r.go?.[1] !== '#/briefing/watches' && ['done', 'fail'].includes(r.out) &&
      Date.parse(r.updatedAt) >= +start && Date.parse(r.updatedAt) <= Math.min(+end, +now));
    if (runs.length) {
      const failures = runs.filter(r => r.out === 'fail').length;
      row('activity', 'Overnight activity', (runs.length - failures) + ' completed, ' + failures + ' failed. Open the activity log', '#/command/log', failures ? 'br-late' : '');
    }
    const project = H.data.list('projects').filter(p => !p.past && (+now - Date.parse(p.updatedAt)) >= 7 * DAY &&
      (p.next || p.steps?.some(s => !s[1]))).sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))[0];
    if (project) row('projects', 'Revisit ' + project.name, 'Plan unchanged for ' + Math.floor((+now - Date.parse(project.updatedAt)) / DAY) +
      ' days. ' + (project.next || project.steps.find(s => !s[1])[0]), '#/projects/' + encodeURIComponent(project.id));
    if (night?.choices?.length && project) row('clock', 'Draft a project review checklist', 'Open a draft in Overnight without project data.', 'draft');
    const missing = [...(tasks?.unavailable || [])];
    if (!tasks) missing.push('Commitments');
    if (!asks) missing.push('Approvals');
    if (!night) missing.push('Overnight');
    if (!alerts) missing.push('Alerts');
    if (!missions) missing.push('Missions'); else if (missions.unreadable) missing.push('Some missions');
    if (missing.length) row('refresh', 'Check again', 'Unavailable now — ' + missing.join(', '), 'refresh');
    const title = evening ? 'Tonight and tomorrow' : now.getHours() >= 12 ? 'This afternoon' : 'Priorities';
    return rows.length ? h.group(title, rows.sort((a,b)=>a.rank-b.rank).map(x=>x.html).join(''), { id: 'briefing-priorities', actions: '<a class="btn sm" href="#/briefing/alerts">See everything</a>' }) : '';
  }

  /* What happened since Daniel last pressed "Mark as seen", kept in the brain so the phone and the Mac agree. */
  function changed() {
    const report = snapshot?.changes;
    if (!report) return '';
    const noun = { Mission: 'mission update', System: 'system event' }, seen = snapshot.alerts.checkedAt;
    const counts = Object.entries(report.counts).filter(([kind]) => kind !== 'Notification').map(([kind, n]) => { const name = noun[kind] || kind.toLowerCase(); return n + ' ' + name + (n === 1 ? '' : 's'); });
    const rows = report.rows.filter(r => !QUIET.includes(r.kind)).slice(0, 5);
    const day = Date.now() - Date.parse(snapshot.since) < 6 * DAY ? { weekday: 'short' } : { month: 'short', day: 'numeric' };
    const since = new Date(snapshot.since).toLocaleString([], { ...day, hour: 'numeric', minute: '2-digit' });
    const empty = report.counts.File ? 'Only file changes.' : report.counts.System ? 'Only system events.' : 'Nothing new.';
    return h.group('What changed since you last checked', (rows.length ? rows.map(r => h.lrow(esc(r.title), esc([r.kind, r.source === r.kind ? '' : r.source, r.outcome].filter(Boolean).join(', ')), '', { href: r.href })).join('') : `<p class="set-empty">${empty}</p>`),
      { id: 'briefing-changes', sub: esc((counts.length ? counts.join(', ') + ' ' : 'Quiet ') + (seen ? 'since ' + since : 'in the past day') + '.'),
        actions: '<a class="btn sm" href="#/command/timeline">Timeline</a>' + h.button('Mark as seen', { size: 'sm', attrs: 'data-priority="seen"' }) });
  }

  function mount(el) {
    const tick = setInterval(() => { if (!document.hidden && !pending) refresh(); }, 60000);
    el.querySelector('#briefing-priorities ui-collapsible')?.addEventListener('openchange', e => { expanded = e.detail.value; });
    el.addEventListener('click', e => {
      const action = e.target.closest('[data-priority]')?.dataset.priority;
      if (!action) return;
      if (action.startsWith('mail-')) {
        const mail = snapshot?.mail?.[Number(action.slice(5))];
        if (mail?.provenance?.ref) H.search.readNote({path:mail.provenance.ref,title:mail.subj || 'Email',snippet:mail.sum || ''});
        else H.toast('The source email is unavailable.');
      } else if (action.startsWith('task-')) {
        const note = snapshot?.tasks?.items?.[Number(action.slice(5))];
        if (note) H.search.readNote(note);
      } else if (action === 'jobs') {
        H.state.command.jobFilter = { tool: 'all', status: 'need' };
        H.navigate('briefing', 'jobs');
      } else if (action === 'calendar') {
        if (snapshot?.event) H.openCalendarEvent(snapshot.event);
      } else if (action === 'draft') {
        H.state.overnightDraft = starter;
        H.navigate('briefing', 'overnight');
      } else if (action === 'seen') {
        H.call('POST', '/api/attention', { action: 'checked', at: snapshot?.alerts?.at }).then(async () => {
          refresh();
          await pending;
          if (document.activeElement === document.body) document.querySelector('[data-priority="seen"]')?.focus();   // the redraw replaced the button
        }, error => H.toast(error.message));
      } else if (action === 'refresh') refresh();
    });
    return () => clearInterval(tick);
  }
  H.briefingPriorities = { render, changed, mount };
})();
