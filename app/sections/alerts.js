(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const KINDS = [['conflict', 'Overlapping events', 'calendar'], ['deadline', 'Deadlines and overdue tasks', 'clock'], ['mission', 'Blocked or stalled missions', 'reticle'], ['project', 'Projects left alone', 'projects'],
    ['job', 'Failed agent jobs', 'activity'], ['watch', 'Failed watch checks', 'activity'], ['service', 'Failed scheduled services', 'activity'], ['routine', 'Recurring calendar preparation', 'calendar'], ['connector', 'Connections that need you', 'refresh'], ['backup', 'Backups', 'database']];
  const STATE = { resolved: 'Resolved', dismissed: 'Dismissed', snoozed: 'Snoozed until', off: 'Turned off' };
  const when = at => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const hour = n => new Date(2000, 0, 1, n).toLocaleTimeString([], { hour: 'numeric' });
  const button = (act, label, item) => h.button(label, { size: 'sm', attrs: `data-alert="${act}" data-id="${esc(item.id)}" aria-label="${label}: ${esc(item.title)}"` });
  const toggle = (name, label, on) => `<label class="alert-switch"><span>${label}</span><ui-switch aria-label="${label}" data-alert-set="${name}"${on ? ' default-checked' : ''}><ui-switch-thumb></ui-switch-thumb></ui-switch></label>`;

  function row(item) {
    const icon = KINDS.find(k => k[0] === item.kind)?.[2] || 'bell';
    return `<article aria-label="${esc(item.title)}">` + h.lrow(esc(item.title), `${esc(item.why)} ${esc(item.next)}`, `<a class="btn sm" href="${esc(item.href)}" aria-label="Open: ${esc(item.title)}">Open</a>` +
      button('snooze', 'Snooze a day', item) + button('week', 'Snooze a week', item) + button('dismiss', 'Dismiss', item), { lead: H.icon(icon), cls: item.urgent ? 'br-late' : '' }) + '</article>';
  }
  const past = item => h.lrow(esc(item.title), esc(`${STATE[item.state]}${item.state === 'off' ? '' : ' ' + when(item.at)}. First seen ${when(item.first)}`),
    item.state === 'dismissed' || item.state === 'snoozed' ? button('restore', 'Bring back', item) : '');
  function rules(s, projects) {
    const hours = Array.from({ length: 24 }, (_, i) => i), pick = (name, label) => `<label>${label}<select class="input" data-alert-set="${name}">${hours.map(n => `<option value="${n}"${s[name] === n ? ' selected' : ''}>${hour(n)}</option>`).join('')}</select></label>`;
    const days = (name, label, low, high) => `<label>${label}<input class="input" type="number" inputmode="numeric" min="${low}" max="${high}" required value="${s[name]}" data-alert-set="${name}"></label>`;
    return `<div class="alert-rules">${KINDS.map(([id, label]) => toggle(id, label, s.kinds[id])).join('')}
      <div class="night-fields">${days('conflictDays', 'Days to check for conflicts', 1, 7)}${days('failureHours', 'Hours to keep job failures', 1, 168)}${days('deadlineDays', 'Days before a deadline', 0, 30)}${days('projectDays', 'Days a project can sit', 1, 365)}${days('backupHours', 'Hours since a successful backup', 1, 30)}</div>
      <fieldset class="alert-projects"><legend>Projects to watch</legend><p>Choose projects for inactivity alerts. New projects are included when all projects are selected.</p>
      <button type="button" class="btn sm" data-project-all>Watch all projects</button>${projects.length ? projects.map(p => `<label><input type="checkbox" data-project-id="${esc(p.id)}"${s.projectIds === null || s.projectIds.includes(p.id) ? ' checked' : ''}>${esc(p.name)}</label>`).join('') : '<p>No active projects are available.</p>'}</fieldset>
      ${toggle('notify', 'Enable notifications', s.notify)}
      <details class="alert-notices"><summary>Notification rules</summary><p>Each rule can notify for urgent findings, all findings, or none. Quiet hours and the four-hour overall limit still apply.</p>${KINDS.map(([id,label]) => `<fieldset><legend>${esc(label)}</legend><label>Priority<select class="input" data-notice-priority="${id}">${[['off','Off'],['urgent','Urgent only'],['all','All findings']].map(([v,t]) => `<option value="${v}"${s.notificationRules[id].priority===v?' selected':''}>${t}</option>`).join('')}</select></label><label>Cooldown in hours<input class="input" type="number" min="4" max="168" required value="${s.notificationRules[id].cooldownHours}" data-notice-cooldown="${id}"></label></fieldset>`).join('')}</details>
      <div class="night-fields">${pick('quietFrom', 'Quiet from')}${pick('quietTo', 'Quiet until')}</div>
      <p class="night-empty">At most one notification every four hours. It says how many alerts there are, never what they’re about.</p></div>`;
  }

  H.addViews('briefing', { alerts: {
    live: true,
    renderOnData: false,
    render: () => h.pageHead('Needs attention', 'What needs you, why, and what to do next. Helios works this out from your records without a model.') +
      '<div class="u-col night-work alert-work"><p role="status" data-night-status></p><div data-alerts></div><div data-alert-rules></div><div data-alert-past></div></div>',
    mount(el) {
      const status = el.querySelector('[data-night-status]'), list = el.querySelector('[data-alerts]'), form = el.querySelector('[data-alert-rules]'), history = el.querySelector('[data-alert-past]');
      if (!H.live) { status.textContent = 'Connect to the brain to see alerts.'; return; }
      let settings, projects = [], switchValues = {}, version = 0, acting = 0, late = false, said = false, gone = false;
      function draw(data, refresh) {
        const gaps = data.unavailable.length ? 'Couldn’t check: ' + data.unavailable.join(', ') + '.' : '';
        if (gaps || !refresh || !said) { status.textContent = gaps; said = false; }   // a refresh leaves what his last action said
        list.innerHTML = h.group('Needs you', data.items.length ? data.items.map(row).join('') : '<p class="set-empty">Nothing needs you right now.</p>');
        history.innerHTML = data.history.length ? `<details${history.querySelector('details')?.open ? ' open' : ''}><summary>Earlier alerts (${data.history.length})</summary>${data.history.map(past).join('')}</details>` : '';
        if (!settings) { switchValues = {...data.settings.kinds, notify:data.settings.notify}; form.innerHTML = `<details><summary>Choose what to watch</summary>${rules(data.settings, data.projects || [])}</details>`; }
        settings = data.settings; projects = data.projects || [];
      }
      async function load(input) {
        if (input) acting++; else if (acting) { late = true; return false; }   // a refresh never replaces the answer to an action
        const mine = ++version;
        try { const data = await (input ? H.call('POST', '/api/attention', input) : H.call('GET', '/api/attention')); if (mine === version) draw(data, !input); return true; }
        catch (e) { if (mine === version) { status.textContent = e.message; said = !!input; } return false; }
        finally { if (input && !--acting && late) { late = false; if (!gone) void load(); } }
      }
      async function set(control, value) {
        const name = control.dataset.alertSet, next = name in settings.kinds ? { ...settings, kinds: { ...settings.kinds, [name]: value } } : { ...settings, [name]: value };
        const previous = settings; settings = next;
        if (!await load({ action: 'settings', settings: next })) { settings = previous; if (control.localName === 'ui-switch') { switchValues[name] = !value; control.checked = !value; } else control.value = settings[name]; }
      }
      form.addEventListener('checkedchange', e => { const name = e.target.dataset.alertSet; if (name && e.detail.value !== switchValues[name]) { switchValues[name] = e.detail.value; void set(e.target, e.detail.value); } }, true);   // ui-sdk events don't bubble
      form.addEventListener('change', e => {
        const c = e.target;
        if (c.dataset.noticePriority || c.dataset.noticeCooldown) {
          if (!c.reportValidity()) return;
          const id = c.dataset.noticePriority || c.dataset.noticeCooldown, key = c.dataset.noticePriority ? 'priority' : 'cooldownHours', value = key === 'priority' ? c.value : Number(c.value);
          void load({action:'settings',settings:{...settings,notificationRules:{...settings.notificationRules,[id]:{...settings.notificationRules[id],[key]:value}}}});
        } else if (c.dataset.projectId) {
          const selected = new Set(settings.projectIds ?? projects.map(p=>p.id));
          if (c.checked) selected.add(c.dataset.projectId); else selected.delete(c.dataset.projectId);
          void load({action:'settings',settings:{...settings,projectIds:[...selected]}});
        } else if (c.matches('input[data-alert-set],select[data-alert-set]') && c.reportValidity()) void set(c, Number(c.value));
      });
      form.addEventListener('click', e => { if (!e.target.closest('[data-project-all]')) return; void load({action:'settings',settings:{...settings,projectIds:null}}).then(ok=>{if(ok)form.querySelectorAll('[data-project-id]').forEach(c=>{c.checked=true;});}); });
      el.addEventListener('click', async e => {
        const b = e.target.closest('[data-alert]');
        if (!b || b.disabled) return;
        const act = b.dataset.alert;
        b.disabled = true;
        const ok = await load({ action: act === 'week' ? 'snooze' : act, id: b.dataset.id, ...(act === 'week' ? { days: 7 } : act === 'snooze' ? { days: 1 } : {}) });
        if (!ok) { b.disabled = false; return; }
        status.textContent = act === 'restore' ? 'Alert brought back.' : act === 'dismiss' ? 'Alert dismissed.' : 'Alert snoozed.'; said = true;
        const next = list.querySelector('[data-alert]') || history.querySelector('summary');
        next?.focus();
      });
      const off = H.on('source', ({ type }) => { if (['events', 'notes', 'projects', 'jobs', 'runs', 'connectors', 'reconnect'].includes(type)) void load(); });
      const timer = setInterval(() => { if (!document.hidden) void load(); }, 60000);
      void load();
      return () => { gone = true; version++; off(); clearInterval(timer); };
    }
  } });
})();
