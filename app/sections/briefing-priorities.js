(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const DAY = 86400000;
  const localDate = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const here = () => H.current.section === 'briefing' && H.current.page === 'today';
  const starter = 'Draft a short project review checklist covering milestones, blockers, open decisions and a concrete next step. Use only this prompt. Do not access files, send messages or make changes.';
  let snapshot, pending, version = 0, expanded = false;

  function refresh() {
    const mine = ++version;
    const get = path => H.call('GET', path).catch(() => null);
    pending = Promise.all([get('/api/briefing/commitments'), get('/api/approvals'), get('/api/overnight')])
      .then(([tasks, asks, night]) => {
        if (mine !== version) return;
        pending = null;
        snapshot = { tasks, asks, night };
        if (here()) H.rerender();
      });
  }
  H.on('navigate', () => { version++; snapshot = pending = null; expanded = false; });
  H.on('source', ({type}) => {
    if (here() && ['notes','jobs','approvals','overnight','reconnect'].includes(type)) refresh();
  });

  function render() {
    if (!snapshot && !pending) refresh();
    if (!snapshot) return h.panel('Priorities', '', h.skeletonRows(2), { status: 'run' });
    const { tasks, asks, night } = snapshot;
    const now = new Date(), today = localDate(now), tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const rows = [];
    const row = (icon, title, detail, target, tone = '') => {
      const link = target.startsWith('#/');
      const opts = link ? { href: target } : { button: true, attrs: 'data-priority="' + esc(target) + '"' };
      const html = h.lrow(esc(title), esc(detail), '', { ...opts, cls: tone, lead: H.icon(icon) });
      rows.push(link ? html : '<ui-button>' + html + '</ui-button>');
    };
    // A date-only task is due at the end of its day, after any timed commitments.
    const deadline = task => !task.due ? '9999' : task.due.length === 10 ? task.due + ' 24:00' : task.due;
    const open = (tasks?.items || []).filter(task => !task.due || task.due.slice(0, 10) <= today)
      .sort((a, b) => deadline(a).localeCompare(deadline(b)));
    for (const task of open) {
      const overdue = task.due && (task.due.slice(0, 10) < today || (task.due.length > 10 && Date.parse(task.due.replace(' ', 'T')) < +now));
      const day = task.due && new Date(task.due.slice(0, 10) + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' });
      const when = task.due?.slice(0, 10) === today ? 'today' : day;
      const time = task.due?.slice(11);
      const label = !task.due ? 'Open task' : (overdue ? 'Overdue since ' : 'Due ') + when + (time ? ' at ' + time : '');
      row('note', task.title, label + '. View in ' + task.source, 'task-' + tasks.items.indexOf(task), overdue ? 'br-late' : '');
    }
    if (open.length > 2) {
      const extra = rows.splice(2);
      rows.push(`<ui-collapsible${expanded ? ' default-open' : ''}>
        <ui-collapsible-trigger><button type="button" class="btn btn-ghost" data-more-tasks>
          ${H.icon('chevron-down')}${extra.length} more ${extra.length === 1 ? 'task' : 'tasks'}
        </button></ui-collapsible-trigger>
        <ui-collapsible-panel${expanded ? '' : ' hidden'}><div class="br-more-tasks">${extra.join('')}</div></ui-collapsible-panel>
      </ui-collapsible>`);
    }
    if (asks?.length) {
      const first = asks[0];
      row('activity', 'Review ' + first.by + '’s request', first.detail + (asks.length > 1 ? ' and ' + (asks.length - 1) + ' more in Jobs' : ' in Jobs'), 'jobs', 'br-action');
    } else {
      const job = H.data.list('jobs').find(j => j.st === 'need');
      if (job) row('activity', job.t, job.agent + ' is waiting for a decision in Jobs', 'jobs', 'br-action');
    }
    const proposals = H.data.list('proposals');
    if (proposals.length) row('calendar', 'Review a calendar change', proposals[0].ev.title + ', proposed by ' + proposals[0].agent, '#/briefing/calendar', 'br-action');
    const next = H.calendarAgenda(today, localDate(tomorrow)).find(e => !e.prop && !e.allDay && Number.isFinite(e.s) &&
      (e.date > today || e.s > now.getHours() * 60 + now.getMinutes()));
    if (next) {
      const time = (next.date === today ? 'Today' : 'Tomorrow') + ' at ' + Math.floor(next.s / 60) + ':' + String(next.s % 60).padStart(2, '0');
      const prep = String(next.notes || '').trim().split('\n')[0].slice(0, 140) ||
        (next.loc ? 'Check the location at ' + next.loc : 'Review the agenda and choose one outcome');
      snapshot.event = next;
      row('calendar', 'Prepare for ' + next.title, time + '. ' + prep, 'calendar');
    }
    const reports = (night?.items || []).filter(i => !i.reviewed && ['done', 'failed'].includes(i.state));
    if (reports.length) {
      const failed = reports.filter(i => i.state === 'failed').length;
      row('clock', 'Review overnight work', (failed ? failed + ' failed. ' : '') + reports.length + ' to review, including “' +
        reports[0].task.slice(0, 90) + '”', '#/briefing/overnight', failed ? 'br-late' : '');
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
    if (missing.length) row('refresh', 'Check again', 'Unavailable now — ' + missing.join(', '), 'refresh');
    if (!rows.length) return '';
    return h.group('Priorities', rows.join(''), { id: 'briefing-priorities' });
  }

  function mount(el) {
    const tick = setInterval(() => { if (!document.hidden && !pending) refresh(); }, 60000);
    el.querySelector('#briefing-priorities ui-collapsible')?.addEventListener('openchange', e => { expanded = e.detail.value; });
    el.addEventListener('click', e => {
      const action = e.target.closest('[data-priority]')?.dataset.priority;
      if (!action) return;
      if (action.startsWith('task-')) {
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
      } else if (action === 'refresh') refresh();
    });
    return () => clearInterval(tick);
  }
  H.briefingPriorities = { render, mount };
})();
