/* Ticker lookup at the top of every Markets page: H.mk.searchBox() is the HTML, H.mk.wireSearch(root) makes it work. */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc, mk = H.mk = H.mk || {};
  const TYPES = { EQUITY: 'Stock', ETF: 'ETF', FUTURE: 'Future', INDEX: 'Index', CRYPTOCURRENCY: 'Crypto', CURRENCY: 'Currency', MUTUALFUND: 'Fund' };
  const SAMPLE = [['AAPL', 'Apple Inc.', 'EQUITY', 'NMS'], ['MSFT', 'Microsoft Corporation', 'EQUITY', 'NMS'], ['NVDA', 'NVIDIA Corporation', 'EQUITY', 'NMS'], ['BRK-B', 'Berkshire Hathaway Inc.', 'EQUITY', 'NYQ'], ['SPY', 'SPDR S&P 500 ETF Trust', 'ETF', 'PCX'], ['^GSPC', 'S&P 500', 'INDEX', 'SNP'], ['GC=F', 'Gold futures', 'FUTURE', 'CMX'], ['BTC-USD', 'Bitcoin USD', 'CRYPTOCURRENCY', 'CCC']];
  const lookup = q => H.live ? H.call('GET', '/api/markets/search?q=' + encodeURIComponent(q)).then(v => v.results)
    : Promise.resolve(SAMPLE.filter(r => (r[0] + ' ' + r[1]).toLowerCase().includes(q.toLowerCase())).map(([symbol, name, type, exchange]) => ({ symbol, name, type, exchange })));

  /* a data update re-renders the page while you type: the text survives that, but not moving to another page */
  let held = '';
  H.on('navigate', () => { held = ''; });

  mk.searchBox = () => `<div class="mk-search" data-mk-search>${H.icon('search', 's16')}<input class="input" data-mk-search-input type="text" inputmode="search" enterkeyhint="search" role="combobox" aria-label="Find a ticker" aria-autocomplete="list" aria-expanded="false" aria-controls="mk-results" maxlength="64" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Find a ticker, like AAPL or gold" value="${esc(held)}"><div class="mk-results" id="mk-results" data-mk-results role="listbox" aria-label="Tickers" hidden></div></div>`;

  mk.wireSearch = root => {
    const box = root.querySelector('[data-mk-search]'); if (!box) return;
    const input = box.querySelector('[data-mk-search-input]'), list = box.querySelector('[data-mk-results]');
    let items = [], active = -1, timer = 0, seq = 0, pending = false, enter = false;
    const text = () => input.value.trim();
    const show = on => { list.hidden = !on; input.setAttribute('aria-expanded', String(on)); if (!on) { active = -1; input.removeAttribute('aria-activedescendant'); } };
    const note = msg => { list.innerHTML = `<div class="mk-note" role="option" aria-disabled="true">${esc(msg)}</div>`; show(true); };
    const open = r => { clearTimeout(timer); seq++; pending = enter = false; show(false); mk.go(r.symbol); };
    const mark = () => {
      list.querySelectorAll('[role="option"]').forEach((o, i) => o.setAttribute('aria-selected', String(i === active)));
      if (active < 0) return input.removeAttribute('aria-activedescendant');
      input.setAttribute('aria-activedescendant', 'mk-opt-' + active); list.children[active].scrollIntoView({ block: 'nearest' });
    };
    const paint = () => {
      list.innerHTML = items.map((r, i) => `<a class="mk-opt" id="mk-opt-${i}" role="option" aria-selected="false" tabindex="-1" href="${esc(mk.href(r.symbol))}" data-i="${i}"><b>${esc(r.symbol)}</b><span class="mk-opt-main"><span>${esc(r.name || r.symbol)}</span><small>${esc([TYPES[r.type] || r.type, r.exchange].filter(Boolean).join(', '))}</small></span></a>`).join('');
      active = -1; show(true); mark();
    };
    async function run() {
      const q = text(), mine = ++seq;
      if (!items.length) note('Searching…');
      let found = null;
      try { found = await lookup(q); } catch { /* said below */ }
      if (mine !== seq || !input.isConnected) return;   /* a newer search owns the list now */
      pending = false; items = found || [];
      if (enter && items[0]) return open(items[0]);
      enter = false;
      if (!found) note('Search isn’t available right now.');
      else if (!items.length) note(`No tickers match “${q}”.`);
      else paint();
    }
    const now = () => { clearTimeout(timer); run(); };

    input.addEventListener('input', () => {
      held = input.value; clearTimeout(timer); seq++; enter = false; active = -1; mark();
      if (!text()) { pending = false; items = []; list.innerHTML = ''; show(false); return; }
      pending = true; timer = setTimeout(run, 200);
    });
    input.addEventListener('click', () => { if (items.length && text() && !pending) show(true); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!items.length) return;
        e.preventDefault();
        if (list.hidden) paint();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        active = active < 0 ? (d > 0 ? 0 : items.length - 1) : (active + d + items.length) % items.length; mark();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!list.hidden && active >= 0) open(items[active]);
        else if (items[0] && !pending) open(items[0]);
        else if (text()) { enter = true; now(); }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (!list.hidden) e.stopPropagation();
        clearTimeout(timer);
        if (pending) { seq++; pending = false; items = []; }
        enter = false; show(false);
      }
    });
    list.addEventListener('mousedown', e => e.preventDefault());   /* keeps the input focused while a result is clicked */
    list.addEventListener('click', e => {
      const o = e.target.closest('[data-i]'); if (!o) return;
      e.preventDefault(); open(items[Number(o.dataset.i)]);
    });
    box.addEventListener('focusout', e => { if (!box.contains(e.relatedTarget)) show(false); });
  };
})();
