/* Project window context: the header chip, its panel (what fills the context, when Helios summarizes it) and the divider a compaction leaves. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!H || !H.workspace || !wsp) return;
  const { esc, el, BASE } = wsp;
  const HOT = 80;
  const short = (n, digits = 1) => n < 1000 ? String(n) : n < 999500 ? Number((n / 1000).toFixed(digits)) + 'K' : Number((n / 1e6).toFixed(1)) + 'M';
  const chevron = () => H.icon('chevron-right', 's14');

  /* update rows in place by id, so a refresh never moves focus, scroll or an open list */
  function sync(parent, rows, make, paint) {
    const ids = new Set(rows.map(row => row.id)), kept = new Map();
    for (const node of [...parent.children]) ids.has(node.dataset.id) ? kept.set(node.dataset.id, node) : node.remove();
    rows.forEach((row, i) => {
      const node = kept.get(row.id) || make(row);
      node.dataset.id = row.id;
      paint(node, row);
      if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] || null);
    });
  }

  wsp.projectContext = ({ id, node, win, config, timeline, turns }) => {
    const help = 'ws-context-help-' + id, why = 'ws-context-why-' + id, dividers = new Map();
    let report = null, missing = false, stale = false, sequence = 0, timer;
    let popover, content, select, optionsKey, choosing = 0, returnTo;
    let compacting = false, posting = false, line, problem = '';

    const chip = () => node.closest('.ws-win')?.querySelector('.ws-head [data-wp="context"]');
    const isOpen = () => !!popover?.open;
    /* said in the panel too: on a phone the open panel covers the toast */
    const fail = error => { problem = error.message; H.toast(problem); paint(); };

    async function load() {
      clearTimeout(timer);
      stale = !node.isConnected;
      if (stale) return;
      const mine = ++sequence;
      try {
        const next = await H.call('GET', `${BASE}/${id}/context`);
        if (mine !== sequence) return;
        report = next; missing = false;
        setCompacting(!!next.compacting);
      } catch {   /* an older brain has no such route: the chip stays hidden */
        if (mine !== sequence) return;
        missing = !report;
      }
      paint();
      win.refresh();
    }
    function refresh() {
      sequence++;   /* an answer already on its way is out of date */
      clearTimeout(timer);
      timer = setTimeout(load, 300);
    }
    /* a window in a background tab waits until it is on screen again */
    const offRender = H.on('render', () => { if (stale && node.isConnected) refresh(); });

    /* ---------- panel ---------- */
    function build() {
      popover = el('ui-popover');
      popover.innerHTML = '<ui-popover-content class="float ws-context-panel" side="bottom" align="start" side-offset="6" collision-padding="8" initial-focus=".ws-context-scroll" hidden>' +
        '<div class="ws-context-scroll" tabindex="-1"><header><ui-popover-title>Context</ui-popover-title><span class="faint" data-estimated hidden>Estimated until the next reply</span></header>' +
        '<p class="ws-context-note" data-note hidden></p><div data-body>' +
        '<div class="ws-context-total"><b data-percent></b><span class="num" data-total></span></div>' +
        '<div class="segbar ws-context-bar" role="meter" aria-label="Context used" aria-valuemin="0" aria-valuemax="100" data-bar></div>' +
        '<ui-select><ui-select-label>Auto-compact at</ui-select-label><ui-select-trigger><button type="button" aria-describedby="' + help + '"><ui-select-value></ui-select-value></button></ui-select-trigger>' +
        '<ui-select-content align="end" hidden></ui-select-content></ui-select>' +
        '<p class="ws-context-help" id="' + help + '">Lower uses less of your limit. Helios summarizes older messages sooner.</p>' +
        '<ul class="ws-context-rows" data-categories aria-label="What fills the context"></ul>' +
        '<ul class="ws-context-rows" data-deferred aria-label="Available, not loaded"></ul>' +
        '<div class="ws-context-lists" data-lists></div></div></div>' +
        '<footer data-foot><div><span data-soon>Auto-compacts soon</span><span class="faint" id="' + why + '" data-why></span></div>' +
        '<button class="btn" type="button" data-compact>Compact session</button></footer></ui-popover-content>';
      content = popover.firstElementChild;
      select = part('ui-select');
      node.append(popover);
      part('[data-compact]').onclick = event => {
        if (event.currentTarget.getAttribute('aria-disabled') !== 'true') compact();
      };
      part('[data-categories]').addEventListener('click', event => {
        const list = event.target.closest('button') && part(`[data-lists] > [data-id="${event.target.closest('li').dataset.id}"]`);
        if (!list) return;
        list.open = true;
        list.querySelector('button').focus({ preventScroll: true });
        list.scrollIntoView({ block: 'start' });
      });
      select.addEventListener('valuechange', event => {
        const picked = event.detail.value, value = picked === 'auto' ? null : Number(picked);
        if (choosing === 0 && value === report.autoCompact.value) return;
        choosing++; problem = '';
        void config({ autoCompact: value }, fail).then(saved => {
          choosing--;
          if (saved) report.autoCompact.value = value;
          paint();
          refresh();
        });
      });
      popover.addEventListener('openchange', event => {
        const { value, event: cause } = event.detail, own = chip();
        /* the chip isn't a ui-sdk trigger (each header refresh replaces it), so its own press toggles the panel */
        if (!value && own && [cause?.target, cause?.type === 'keydown' ? null : cause?.relatedTarget].some(target => target && own.contains(target))) { event.preventDefault(); return; }
        queueMicrotask(win.refresh);
      });
    }
    const part = selector => content.querySelector(selector);

    function paintRow(row, { id: key, label, tokens, share }) {
      const listed = report.lists.some(list => list.id === key), tag = listed ? 'BUTTON' : 'SPAN';
      let name = row.children[1];
      if (name?.tagName !== tag) {
        row.innerHTML = `<i aria-hidden="true"></i><${tag}${listed ? ' type="button"' : ''} class="ws-context-name"></${tag}><span class="num"></span><span class="num"></span>`;
        name = row.children[1];
      }
      name.textContent = label;
      if (listed) name.setAttribute('aria-label', `Show the ${label} list`);
      row.children[2].textContent = short(tokens);
      row.children[3].innerHTML = share === undefined ? '<span aria-hidden="true">–</span><span class="sr-only">not counted</span>' : esc(share);
    }
    function paintList(node, { label, items }) {
      const [name, count] = node.querySelectorAll('button > span');
      name.textContent = label;
      count.textContent = items.length;
      const key = JSON.stringify(items);
      if (node._key === key) return;
      node._key = key;
      node.querySelector('ul').innerHTML = items.map(item => `<li><span>${esc(item.name)}</span><span class="num">${short(item.tokens)}</span></li>`).join('');
    }
    function makeList() {
      const list = el('ui-collapsible');
      list.innerHTML = `<ui-collapsible-trigger><button type="button">${chevron()}<span></span><span class="num"></span></button></ui-collapsible-trigger><ui-collapsible-panel hidden><ul></ul></ui-collapsible-panel>`;
      return list;
    }
    function paint() {
      if (!popover) return;
      const note = !report ? 'Loading context…' : report.managed ? `${report.managed} keeps its own context.` : '';
      part('[data-note]').textContent = note;
      part('[data-note]').hidden = !note;
      part('[data-body]').hidden = part('[data-foot]').hidden = !!note;
      part('[data-estimated]').hidden = !!note || !report.estimated;
      if (note) return;
      const { used, limit, percent, categories, deferred, lists, autoCompact } = report;
      const share = tokens => {
        const value = limit ? tokens / limit * 100 : 0;
        return value > 0 && value < .1 ? '<0.1%' : value.toFixed(1) + '%';
      };
      part('[data-percent]').innerHTML = `<span class="num">${percent}%</span> used`;
      part('[data-percent]').classList.toggle('ember', percent >= HOT);
      part('[data-total]').textContent = `${short(used)} / ${short(limit)}`;
      const bar = part('[data-bar]');
      bar.setAttribute('aria-valuenow', Math.min(100, percent));
      bar.setAttribute('aria-valuetext', `${percent}% used, ${short(used)} of ${short(limit)} tokens`);
      sync(bar, categories, () => el('i'), (segment, row) => { segment.style.flex = row.tokens; });
      sync(part('[data-categories]'), categories.map(row => ({ ...row, share: share(row.tokens) })), () => el('li'), paintRow);
      sync(part('[data-deferred]'), deferred, () => el('li'), paintRow);
      sync(part('[data-lists]'), lists, makeList, paintList);
      const key = JSON.stringify([autoCompact.auto, autoCompact.options]);
      if (key !== optionsKey) {
        optionsKey = key;
        part('ui-select-content').innerHTML = [['auto', `Auto (${short(autoCompact.auto)})`], ...autoCompact.options.map(n => [String(n), short(n)])]
          .map(([value, label]) => `<ui-select-item value="${value}" label="${label}">${label}<ui-select-item-indicator></ui-select-item-indicator></ui-select-item>`).join('');
      }
      const chosen = String(autoCompact.value ?? 'auto');
      if (!choosing && select.value !== chosen) select.value = chosen;
      const working = compacting || posting, button = part('[data-compact]'), reason = working ? '' : !report.canCompact && report.why || problem;
      button.textContent = working ? 'Compacting…' : 'Compact session';
      button.setAttribute('aria-disabled', String(working || !report.canCompact));
      part('[data-soon]').hidden = !report.soon;
      part('[data-why]').textContent = reason;
      if (reason) button.setAttribute('aria-describedby', why); else button.removeAttribute('aria-describedby');
    }
    async function open(from) {
      if (!report) await load();
      if (!report && missing) throw Error('Context details aren’t available for this window.');
      if (!popover) build();
      await Promise.all(['ui-popover', 'ui-popover-content', 'ui-select', 'ui-collapsible'].map(tag => customElements.whenDefined(tag)));
      if (!node.isConnected) return;
      returnTo = from; problem = '';
      content.finalFocus = () => returnTo?.isConnected ? returnTo : chip();
      paint();
      void popover.api.open({ anchor: { getBoundingClientRect: () => (chip() || node).getBoundingClientRect() } });
      void load();
    }
    const toggle = () => { if (isOpen()) popover.open = false; else open().catch(error => H.toast(error.message)); };

    /* ---------- compaction ---------- */
    async function compact() {
      if (posting) return;
      posting = true; problem = '';
      paint();
      try { await H.call('POST', `${BASE}/${id}/compact`, {}); }
      catch (error) { fail(error); }
      posting = false;
      paint(); refresh();
    }
    function setCompacting(on) {
      if (compacting === on) return;
      compacting = on;
      if (on) timeline.stick(() => { line = timeline.line('Summarizing earlier messages…', 'faint'); });
      else { line?.remove(); line = null; }
    }
    function divide({ summary, through, before, after }) {
      const divider = el('ui-collapsible', 'ws-compacted');
      divider.innerHTML = `<ui-collapsible-trigger><button type="button" class="ws-context-reset"><span>Earlier messages summarized, <span class="num">${short(before, 0)}</span> to <span class="num">${short(after, 0)}</span></span>${chevron()}</button></ui-collapsible-trigger><ui-collapsible-panel hidden><div class="md"></div></ui-collapsible-panel>`;
      divider.querySelector('.md').append(...H.markdown.render(summary));
      /* opened at the end of the chat, the summary would unfold out of sight */
      divider.addEventListener('openchange', event => { if (event.detail.value) requestAnimationFrame(() => divider.scrollIntoView({ block: 'nearest' })); });
      dividers.get(through)?.remove();
      dividers.set(through, divider);
      /* it marks where the summary ends: turns after it are still sent word for word */
      const covered = turns.get(through)?.group;
      if (covered) covered.after(divider); else timeline.add(divider);
    }

    return {
      refresh, open, compact, toggle, isOpen,
      compacting: () => compacting,
      canCompact: () => !!report?.canCompact && !compacting && !posting,
      ready: () => !!report,
      chipHtml() {
        if (!report) return '';
        const { managed, percent } = report;
        return `<button class="comp-chip ws-context-chip${!managed && percent >= HOT ? ' hot' : ''}" type="button" data-wp="context" aria-haspopup="dialog" aria-expanded="${isOpen()}"` +
          (managed ? '>Context</button>' : ` aria-label="Context ${percent}% used">Context <b class="num">${percent}%</b></button>`);
      },
      apply(e, replay) {
        if (e.t === 'context') {
          if (report) { Object.assign(report, { percent: e.percent, used: e.used, limit: e.limit }); paint(); }
        } else if (e.t === 'compacting') { setCompacting(e.state === 'started'); paint(); }
        else if (e.t === 'compacted') { setCompacting(false); divide(e); }
        else return false;
        if (!replay) refresh();
        return true;
      },
      rewind(removed) { for (const turnId of removed) { dividers.get(turnId)?.remove(); dividers.delete(turnId); } },
      destroy() { clearTimeout(timer); sequence++; offRender(); popover?.remove(); }
    };
  };
})();
