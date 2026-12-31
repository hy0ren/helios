(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const day = d => d ? new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric', year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' }) : 'Over a year';
  const usd = n => Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const RISK = { late: ['Misses it', 'warn'], tight: ['Could miss it', 'need'], fits: ['Fits', 'done'] };
  const field = (name, label, value, attrs) => `<label>${label}<input class="input" type="number" inputmode="decimal" name="${name}" value="${value}" required ${attrs}></label>`;
  const START = { work: { hoursPerDay: 4, weekends: false, hoursPerTask: 2, changes: {} }, money: { start: 0, monthly: 500, years: 10, low: 1, expected: 4, high: 7 } };

  const FORMS = {
    work: i => `<div class="night-fields">${field('hoursPerDay', 'Focus hours a day', i.hoursPerDay, 'min="0.5" max="16" step="0.5"')}${field('hoursPerTask', 'Hours per task', i.hoursPerTask, 'min="0.25" max="200" step="0.25"')}</div>
      <label class="br-check"><input type="checkbox" name="weekends"${i.weekends ? ' checked' : ''}> Work weekends</label>`,
    money: i => `<div class="night-fields">${field('start', 'Starting amount', i.start, 'min="0" max="1000000000" step="any"')}${field('monthly', 'Added each month', i.monthly, 'min="-1000000" max="1000000" step="any"')}${field('years', 'Years', i.years, 'min="1" max="50" step="1"')}
      ${field('low', 'Low return, % a year', i.low, 'min="-50" max="50" step="0.1"')}${field('expected', 'Expected return, % a year', i.expected, 'min="-50" max="50" step="0.1"')}${field('high', 'High return, % a year', i.high, 'min="-50" max="50" step="0.1"')}</div>`
  };
  function work(r, i) {
    if (!r.missions.length) return '<p class="set-empty">Start a mission with tasks to see when it could finish.</p>';
    const top = Math.max(1, ...r.weeks.map(w => Math.max(w.free, w.due)));
    return `<div class="plan-scroll" tabindex="0" role="region" aria-label="Missions in this scenario"><table class="plan-table"><thead><tr><th scope="col">Mission</th><th scope="col">Hours left</th><th scope="col">Move deadline by days</th><th scope="col">Deadline</th><th scope="col">Likely done</th><th scope="col">Range</th><th scope="col">Include</th></tr></thead><tbody>${r.missions.map(m => {
      const c = i.changes[m.id] || {}, name = esc(m.title), [word, tone] = RISK[m.risk] || [];
      return `<tr><th scope="row">${name}</th><td><input class="input" type="number" min="0" max="5000" step="0.5" value="${m.hours}" data-plan="hours" data-id="${m.id}" aria-label="Hours left: ${name}"></td>
        <td><input class="input" type="number" min="-365" max="365" step="1" value="${c.shift || 0}" data-plan="shift" data-id="${m.id}" aria-label="Move deadline by days: ${name}"${m.actual ? '' : ' disabled'}></td>
        <td>${m.deadline ? day(m.deadline) + (m.deadline !== m.actual ? ` <span class="plan-hypo">(really ${day(m.actual)})</span>` : '') : 'None'} ${word ? h.pill(word, tone) : ''}</td>
        <td>${m.skip || !m.hours ? 'Not counted' : day(m.likely)}</td><td>${m.skip || !m.hours ? '' : `${day(m.early)} to ${day(m.late)}`}</td>
        <td><input type="checkbox" data-plan="skip" data-id="${m.id}" aria-label="Include: ${name}"${m.skip ? '' : ' checked'}></td></tr>`;
    }).join('')}</tbody></table></div>
      <h3 class="meet-title">Next eight weeks</h3><ul class="plan-weeks">${r.weeks.map(w => `<li class="${w.due > w.free ? 'over' : ''}"><i style="--load:${Math.round(w.due / top * 100)}%" aria-hidden="true"></i><span>${day(w.from)}</span><span>${w.due} h due, ${w.free} h free</span></li>`).join('')}</ul>
      <p class="plan-hypo">Free hours are your focus hours minus timed events, given to whichever deadline comes first. The range is a quarter less work to half as much again.</p>`;
  }
  function money(r) {
    const n = r.high.length - 1, top = Math.max(1, ...r.high), x = i => (i / n * 600).toFixed(1), y = v => (200 - v / top * 190).toFixed(1);
    const line = rows => rows.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${y(v)}`).join('');
    return `<svg class="plan-chart" viewBox="0 0 600 200" preserveAspectRatio="none" role="img" aria-label="After ${n} years: ${usd(r.low[n])} at the low return, ${usd(r.expected[n])} expected, ${usd(r.high[n])} at the high return">
        <path class="band" d="${line(r.high)}${r.low.map((v, i) => [v, i]).reverse().map(([v, i]) => `L${x(i)} ${y(v)}`).join('')}Z"/><path class="line" d="${line(r.expected)}"/></svg>
      <div class="plan-scroll" tabindex="0" role="region" aria-label="Savings by year"><table class="plan-table"><thead><tr><th scope="col">Year</th><th scope="col">Low</th><th scope="col">Expected</th><th scope="col">High</th></tr></thead><tbody>${r.expected.map((v, i) => i === 0 || i === n || i % Math.ceil(n / 8) === 0 ? `<tr><th scope="row">${i ? i : 'Now'}</th><td>${usd(r.low[i])}</td><td>${usd(v)}</td><td>${usd(r.high[i])}</td></tr>` : '').join('')}</tbody></table></div>
      <p class="plan-hypo">You’d have put in ${usd(r.paidIn)}. This is arithmetic on your numbers, before tax and inflation. It isn’t a prediction or advice, and Helios can’t move money.</p>`;
  }
  const headline = s => s.kind === 'money' ? `${usd(s.result.expected.at(-1))} expected after ${s.inputs.years} years (${usd(s.result.low.at(-1))} to ${usd(s.result.high.at(-1))})` :
    `${s.inputs.hoursPerDay} hours a day. ${s.result.missions.filter(m => m.risk === 'late').length} of ${s.result.missions.filter(m => m.deadline && !m.skip).length} deadlines missed`;

  H.addViews('briefing', { scenarios: {
    live: true,
    renderOnData: false,
    render: () => h.pageHead('What if', 'Try a different schedule or savings plan. Nothing here changes your missions, calendar or accounts.') +
      `<div class="u-col night-work meet-work"><ui-toggle-group aria-label="Kind of scenario" default-value="work">${[['work', 'Workload'], ['money', 'Savings']].map(([id, label]) => `<ui-toggle value="${id}"><button type="button" class="btn sm">${label}</button></ui-toggle>`).join('')}</ui-toggle-group>
        <p role="status" data-night-status></p><form class="night-form" data-plan-form novalidate></form><div data-plan-result aria-live="off"></div>
        <form class="night-form" data-plan-save><label>Save this what-if as<input class="input" name="name" maxlength="80" required placeholder="Four-day weeks"></label><div><button class="btn btn-primary" type="submit">Save scenario</button></div></form><div data-plan-saved></div></div>`,
    mount(el) {
      const status = el.querySelector('[data-night-status]'), form = el.querySelector('[data-plan-form]'), out = el.querySelector('[data-plan-result]'), keep = el.querySelector('[data-plan-save]'), list = el.querySelector('[data-plan-saved]');
      const group = el.querySelector('ui-toggle-group'), inputs = structuredClone(START);
      if (!H.live) { status.textContent = 'Connect to the brain to try a scenario.'; return; }
      let kind = 'work', version = 0, saved = [];
      const drawForm = () => { form.innerHTML = FORMS[kind](inputs[kind]); };
      async function run() {
        const mine = ++version, at = kind;
        try {
          const { result } = await H.call('POST', '/api/scenarios', { action: 'run', kind, inputs: inputs[kind] });
          if (mine !== version) return;
          const focus = document.activeElement, spot = out.contains(focus) && focus.dataset.plan ? `[data-plan="${focus.dataset.plan}"][data-id="${focus.dataset.id}"]` : null;
          out.innerHTML = h.group('Hypothetical result', at === 'work' ? work(result, inputs.work) : money(result)); status.textContent = '';
          if (spot) out.querySelector(spot)?.focus();
        } catch (e) { if (mine === version) status.textContent = e.message; }
      }
      const drawSaved = () => { list.innerHTML = saved.length ? h.group('Compare saved scenarios', saved.map(s => h.lrow(esc(s.name), esc(headline(s)), h.button('Open', { size: 'sm', attrs: `data-plan-open="${s.id}" aria-label="Open ${esc(s.name)}"` }) + h.button('Delete', { size: 'sm', attrs: `data-plan-delete="${s.id}" aria-label="Delete ${esc(s.name)}"` }))).join(''), { sub: 'Worked out again from today’s missions and calendar.' }) : ''; };
      form.addEventListener('change', e => { const { name, type, checked, value } = e.target; if (!e.target.reportValidity()) return; inputs[kind][name] = type === 'checkbox' ? checked : Number(value); void run(); });
      form.onsubmit = e => e.preventDefault();
      out.addEventListener('change', e => {
        const { plan, id } = e.target.dataset;
        if (!plan || !e.target.reportValidity()) return;
        const c = inputs.work.changes[id] ||= {};
        c[plan] = plan === 'skip' ? !e.target.checked : Number(e.target.value);
        if (!c[plan] && plan !== 'hours') delete c[plan];
        void run();
      });
      group.addEventListener('valuechange', e => {
        const next = e.detail.value[0];
        if (!next) { group.value = [kind]; return; }
        if (next === kind) return;
        kind = next; drawForm(); void run();
      });
      keep.onsubmit = async e => {
        e.preventDefault();
        try { ({ saved } = await H.call('POST', '/api/scenarios', { action: 'save', name: keep.elements.name.value, kind, inputs: inputs[kind] })); keep.reset(); drawSaved(); status.textContent = 'Scenario saved on this Mac.'; }
        catch (error) { status.textContent = error.message; }
      };
      list.onclick = async e => {
        const { planOpen, planDelete } = e.target.closest('button')?.dataset || {}, s = saved.find(x => x.id === (planOpen || planDelete));
        if (!s) return;
        if (planOpen) { kind = s.kind; inputs[kind] = structuredClone(s.inputs); group.value = [kind]; drawForm(); await run(); form.querySelector('input').focus(); return; }
        try { ({ saved } = await H.call('POST', '/api/scenarios', { action: 'remove', id: s.id })); drawSaved(); status.textContent = 'Scenario moved to the trash.'; keep.elements.name.focus(); }
        catch (error) { status.textContent = error.message; }
      };
      customElements.whenDefined('ui-toggle-group').then(() => { group.value = [kind]; });
      drawForm(); void run();
      H.call('GET', '/api/scenarios').then(r => { saved = r.saved; drawSaved(); }, e => { status.textContent = e.message; });
      // Savings start from what's already in savings, when a bank is connected.
      H.call('GET', '/api/finance').then(f => { if (f.hysa > 0 && inputs.money.start === 0) { inputs.money.start = Math.round(f.hysa); if (kind === 'money') { drawForm(); void run(); } } }, () => {});
      return () => { version++; };
    }
  } });
})();
