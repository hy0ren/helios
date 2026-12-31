(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const KINDS = [['conflict', 'Overlapping events', 'calendar'], ['deadline', 'Deadlines and overdue tasks', 'clock'], ['mission', 'Blocked or stalled missions', 'reticle'], ['project', 'Projects left alone', 'projects'],
    ['job', 'Failed agent jobs', 'activity'], ['connector', 'Connections that need you', 'refresh'], ['backup', 'Backups', 'database']];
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
  function rules(s) {
    const hours = Array.from({ length: 24 }, (_, i) => i), pick = (name, label) => `<label>${label}<select class="input" data-alert-set="${name}">${hours.map(n => `<option value="${n}"${s[name] === n ? ' selected' : ''}>${hour(n)}</option>`).join('')}</select></label>`;
    const days = (name, label, low, high) => `<label>${label}<input class="input" type="number" inputmode="numeric" min="${low}" max="${high}" required value="${s[name]}" data-alert-set="${name}"></label>`;
    return `<div class="alert-rules">${KINDS.map(([id, label]) => toggle(id, label, s.kinds[id])).join('')}
      <div class="night-fields">${days('deadlineDays', 'Days before a deadline', 0, 30)}${days('projectDays', 'Days a project can sit', 1, 365)}</div>
      ${toggle('notify', 'Notify me about urgent alerts', s.notify)}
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
      let settings, version = 0;
      function draw(data) {
        status.textContent = data.unavailable.length ? 'Couldn’t check: ' + data.unavailable.join(', ') + '.' : '';
        list.innerHTML = h.group('Needs you', data.items.length ? data.items.map(row).join('') : '<p class="set-empty">Nothing needs you right now.</p>');
        history.innerHTML = data.history.length ? `<details${history.querySelector('details')?.open ? ' open' : ''}><summary>Earlier alerts (${data.history.length})</summary>${data.history.map(past).join('')}</details>` : '';
        if (!settings) form.innerHTML = `<details><summary>Choose what to watch</summary>${rules(data.settings)}</details>`;
        settings = data.settings;
      }
      async function load(input) {
        const mine = ++version;
        try { const data = await (input ? H.call('POST', '/api/attention', input) : H.call('GET', '/api/attention')); if (input || mine === version) draw(data); return true; }
        catch (e) { if (mine === version) status.textContent = e.message; return false; }
      }
      async function set(control, value) {
        const name = control.dataset.alertSet, next = name in settings.kinds ? { ...settings, kinds: { ...settings.kinds, [name]: value } } : { ...settings, [name]: value };
        if (!await load({ action: 'settings', settings: next })) { if (control.localName === 'ui-switch') control.checked = !value; else control.value = settings[name]; }
      }
      form.addEventListener('checkedchange', e => { const name = e.target.dataset.alertSet; if (e.detail.value !== (settings.kinds[name] ?? settings[name])) void set(e.target, e.detail.value); }, true);   // ui-sdk events don't bubble
      form.addEventListener('change', e => { if (e.target.matches('input,select') && e.target.reportValidity()) void set(e.target, Number(e.target.value)); });
      el.addEventListener('click', async e => {
        const b = e.target.closest('[data-alert]');
        if (!b || b.disabled) return;
        const act = b.dataset.alert;
        b.disabled = true;
        const ok = await load({ action: act === 'week' ? 'snooze' : act, id: b.dataset.id, ...(act === 'week' ? { days: 7 } : act === 'snooze' ? { days: 1 } : {}) });
        if (!ok) { b.disabled = false; return; }
        status.textContent = act === 'restore' ? 'Alert brought back.' : act === 'dismiss' ? 'Alert dismissed.' : 'Alert snoozed.';
        const next = list.querySelector('[data-alert]') || history.querySelector('summary');
        next?.focus();
      });
      const off = H.on('source', ({ type }) => { if (['events', 'notes', 'projects', 'jobs', 'runs', 'connectors', 'reconnect'].includes(type)) void load(); });
      const timer = setInterval(() => { if (!document.hidden) void load(); }, 60000);
      void load();
      return () => { version++; off(); clearInterval(timer); };
    }
  } });
})();
