/* Briefings: Weather. One board of cities on a shared temperature scale, the full forecast for the picked city beside it,
   and the small readout beside the Overview clock. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc;
  const S = H.state.weather || (H.state.weather = {});
  const REFRESH = 10 * 60_000, TICK = 20_000;

  /* ---------- sky glyphs, drawn to match the shell's line icons ---------- */
  const CLOUD = `<path d="M7 15h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 8 3.5 3.5 0 0 0 7 15Z"/>`;
  const LOW_CLOUD = `<path d="M9.5 20h7.8a3.6 3.6 0 0 0 .5-7.15 5.2 5.2 0 0 0-10-.05A3.7 3.7 0 0 0 9.5 20Z"/>`;
  const SKY = {
    clear: `<circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6"/>`,
    'clear-night': `<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>`,
    partly: `<circle cx="7.5" cy="7.5" r="2.4"/><path d="M7.5 2.2v1.3M2.2 7.5h1.3M3.8 3.8l.9.9M11.2 3.8l-.9.9M3.8 11.2l.9-.9"/>${LOW_CLOUD}`,
    'partly-night': `<path d="M11.2 7.8A4.2 4.2 0 0 1 6 2.8a4.4 4.4 0 1 0 5.2 5Z"/>${LOW_CLOUD}`,
    cloud: `<path d="M7 19h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 12 3.5 3.5 0 0 0 7 19Z"/>`,
    rain: `${CLOUD}<path d="m9 18-1 3M13 18l-1 3M17 18l-1 3"/>`,
    storm: `${CLOUD}<path d="m13 15-3 3.6h3.4L11.4 22"/>`,
    snow: `${CLOUD}<path d="M8 19h.01M12 18h.01M16 19h.01M10 21.5h.01M14 21.5h.01"/>`,
    fog: `<path d="M4 8h16M6.5 12h11M4 16h16M8 20h8"/>`,
  };
  const KIND = { '01': 'clear', '02': 'partly', '03': 'cloud', '04': 'cloud', '09': 'rain', '10': 'rain', '11': 'storm', '13': 'snow', '50': 'fog' };
  const glyph = (icon) => {
    const k = KIND[String(icon).slice(0, 2)] || 'cloud', night = String(icon).endsWith('n') && SKY[k + '-night'];
    return `<svg class="wx-g" viewBox="0 0 24 24" aria-hidden="true">${SKY[night ? k + '-night' : k]}</svg>`;
  };

  /* ---------- each city keeps its own clock ---------- */
  const at = (unix, tz) => new Date((unix + tz) * 1000);
  const nowIn = (tz) => at(Date.now() / 1000, tz);
  const ampm = (d) => (d.getUTCHours() >= 12 ? 'PM' : 'AM');
  const clock = (d) => `${d.getUTCHours() % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${ampm(d)}`;
  const hour = (d) => `${d.getUTCHours() % 12 || 12} ${ampm(d)}`;
  const dayName = (date, c) => date === nowIn(c.tz).toISOString().slice(0, 10) ? 'Today' : new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const liveClock = (tz) => `<span data-wx-clock="${tz}">${clock(nowIn(tz))}</span>`;

  /* one range on a scale shared by every row above and below it, so rows compare at a glance; the tick is right now */
  function track(lo, hi, min, max, mark) {
    const span = Math.max(max - min, 1), x = (v) => ((v - min) / span * 100).toFixed(1);
    return `<span class="wx-track"><i style="left:${x(lo)}%;width:${Math.max((hi - lo) / span * 100, 1.5).toFixed(1)}%"></i>${mark === undefined ? '' : `<u style="left:${x(mark)}%"></u>`}</span>`;
  }
  const summary = (c) => `${c.city}\n${c.desc}, ${c.temp}°, feels like ${c.feels}°. Next 24 hours ${c.low}° to ${c.high}°. Humidity ${c.humidity}%, wind ${c.wind} mph.`;

  /* ---------- the board ---------- */
  const ordered = (list) => [...list].sort((a, b) => b.home - a.home || b.tz - a.tz || a.city.localeCompare(b.city));   /* home, then the day moving west */
  const shortDay = (date) => new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const ahead = (c) => c.days.slice(1, 5).map(d => `<span class="wx-mini">${glyph(d.icon)}<span><small>${shortDay(d.date)}</small><b class="num">${d.high}°</b></span></span>`).join('');
  function board(list, open) {
    const min = Math.min(...list.map(c => c.low)), max = Math.max(...list.map(c => c.high));
    const rows = list.map(c => `<button type="button" class="wx-row" data-wx-city="${esc(c.city)}" aria-expanded="${c.city === open}"${h.ai(summary(c), 'metric')}>` +
      `<span class="wx-where"><b>${esc(c.city)}${c.home ? '<small>Home</small>' : ''}</b><span class="num wx-meta">${liveClock(c.tz)}, <span class="wx-desc">${esc(c.desc)}</span></span></span>` +
      glyph(c.icon) + `<b class="num wx-now">${c.temp}°</b>` +
      `<span class="num wx-lo">${c.low}°</span>${track(c.low, c.high, min, max, c.temp)}<span class="num wx-hi">${c.high}°</span>` +
      `<span class="wx-ahead">${ahead(c)}</span></button>${c.city === open ? detail(c) : ''}`).join('');
    return h.panel('Cities', `Next 24 hours, ${min}° to ${max}°`, `<div class="wx-rows">${rows}</div>`, { status: 'none', cls: 'wx-board' });
  }

  /* ---------- the picked city ---------- */
  function hours(c) {
    const n = c.hours.length, temps = c.hours.map(x => x.temp), min = Math.min(...temps), span = Math.max(Math.max(...temps) - min, 1);
    const x = (i) => (i + .5) / n * 100, y = (t) => 88 - (t - min) / span * 58;
    const line = c.hours.map((p, i) => `${x(i).toFixed(2)},${y(p.temp).toFixed(2)}`).join(' ');
    return `<div class="wx-curve"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${line}" vector-effect="non-scaling-stroke"/></svg>` +
      c.hours.map((p, i) => `<span class="num" style="left:${x(i).toFixed(2)}%;top:${y(p.temp).toFixed(2)}%">${p.temp}°</span>`).join('') + `</div>` +
      `<div class="wx-hours">${c.hours.map(p => `<div><span>${hour(at(p.at, c.tz))}</span>${glyph(p.icon)}<span class="num wx-pop">${p.pop >= 20 ? p.pop + '%' : ''}</span></div>`).join('')}</div>`;
  }
  function week(c) {
    const min = Math.min(...c.days.map(d => d.low)), max = Math.max(...c.days.map(d => d.high));
    return c.days.map(d => {
      const name = dayName(d.date, c);
      return `<div class="wx-day" tabindex="0"${h.ai(`${c.city}, ${name}\n${d.desc}. ${d.low}° to ${d.high}°.${d.pop >= 20 ? ` ${d.pop}% chance of rain or snow.` : ''}`, 'metric')}>` +
        `<b>${name}</b>${glyph(d.icon)}<span class="wx-day-d">${esc(d.desc)}</span><span class="num wx-pop">${d.pop >= 20 ? d.pop + '%' : ''}</span>` +
        `<span class="num wx-lo">${d.low}°</span>${track(d.low, d.high, min, max)}<span class="num wx-hi">${d.high}°</span></div>`;
    }).join('');
  }
  function detail(c) {
    const facts = [['Humidity', c.humidity + '%'], ['Wind', c.wind + ' mph'], ['Pressure', c.pressure + ' hPa'], ['Visibility', c.visibility === null ? '—' : c.visibility + ' mi'], ['Sunrise', clock(at(c.sunrise, c.tz))], ['Sunset', clock(at(c.sunset, c.tz))]];
    return `<div class="wx-open"><div>` +
      `<div class="wx-hero">${glyph(c.icon)}<b class="num">${c.temp}°</b><div><div class="wx-sky">${esc(c.desc)}</div><div class="wx-feels">Feels like <span class="num">${c.feels}°</span></div></div></div>` +
      `<h4 class="wx-sub">Next 24 hours</h4>${hours(c)}</div>` +
      `<div><h4 class="wx-sub">Next ${c.days.length} days</h4><div class="wx-week">${week(c)}</div></div>` +
      `<div class="wx-facts">${facts.map(([l, v]) => `<div><span>${l}</span><b class="num">${v}</b></div>`).join('')}</div></div>`;
  }

  /* ---------- sample board for mock mode ---------- */
  function sample() {
    const places = [['Chicago', 'US', -6, 41, 1], ['Tokyo', 'JP', 9, 58], ['Seoul', 'KR', 9, 47], ['Shanghai', 'CN', 8, 60], ['Singapore', 'SG', 8, 84], ['Hong Kong', 'HK', 8, 74], ['Moscow', 'RU', 3, 30], ['Paris', 'FR', 1, 49], ['London', 'GB', 0, 50], ['New York', 'US', -5, 46], ['Miami', 'US', -5, 78], ['San Francisco', 'US', -8, 60]];
    const skies = [['01d', 'Clear sky'], ['02d', 'Few clouds'], ['04d', 'Overcast clouds'], ['10d', 'Light rain'], ['13d', 'Light snow'], ['50d', 'Mist']];
    const t0 = Math.floor(Date.now() / 1000), slot = (i, n) => skies[(i + n) % skies.length];
    return { cities: places.map(([city, country, off, base, home], i) => {
      const hrs = Array.from({ length: 8 }, (_, n) => ({ at: t0 + n * 10800, temp: Math.round(base + 6 * Math.sin((n + i) / 2.4)), pop: (n + i) % 4 ? 0 : 40, icon: slot(i, n >> 1)[0] }));
      const temps = hrs.map(x => x.temp), tz = off * 3600;
      return { city, country, home: !!home, tz, temp: temps[0], feels: temps[0] - 3, desc: slot(i, 0)[1], icon: slot(i, 0)[0], low: Math.min(...temps), high: Math.max(...temps), humidity: 62, wind: 7 + i, pressure: 1016, visibility: 6, sunrise: t0 - 3 * 3600, sunset: t0 + 6 * 3600, hours: hrs,
        days: Array.from({ length: 5 }, (_, n) => ({ date: new Date((t0 + tz) * 1000 + n * 864e5).toISOString().slice(0, 10), low: base - 5 + (n * 3 % 5), high: base + 6 + (n * 2 % 5), pop: n % 2 ? 50 : 0, icon: slot(i, n)[0], desc: slot(i, n)[1] })) };
    }) };
  }

  /* ---------- page ---------- */
  const data = () => (H.live ? S.data : sample());
  function setupDialog() {
    const home = S.data && S.data.cities && S.data.cities.find(c => c.home);
    H.openDialog({
      title: home ? 'Change home city' : 'Add weather',
      text: home ? 'Your home city leads the board and shows beside the Overview clock.' : 'Helios keeps your OpenWeather key in the Keychain and asks OpenWeather for the forecast.',
      fields: (home ? '' : `<label class="field"><span>OpenWeather key</span><input class="input" name="key" type="password" autocomplete="off"></label>`) +
        H.dialogField('Home city', 'city', 'Chicago, IL, US', 'City, state and country work best', home ? `${home.city}, ${home.country}` : ''),
      submit: 'Save',
      onSubmit(form, d) {
        const value = (name) => (form.querySelector(`[name="${name}"]`) || {}).value || '';
        H.call('POST', '/api/weather/setup', { key: value('key'), city: value('city') })
          .then((home) => { S.home = home; delete S.city; d.close(); H.toast('Saved weather'); S.reload && S.reload(); })
          .catch((e) => { const err = d.querySelector('.dlg-error'); err.textContent = e.message; err.hidden = false; });
        return 'Checking with OpenWeather…';
      },
    });
  }
  function page() {
    const d = data();
    if (S.error && !d) return h.pageHead('Weather', '') + h.panel('Cities', '', h.empty(`OpenWeather isn’t answering. ${esc(S.error)}`, h.button('Try again', { attrs: 'data-wx-retry' })), { status: 'warn' });
    if (!d) return h.pageHead('Weather', '') + h.panel('Cities', '', h.skeletonRows(10), { status: 'none' });
    if (d.need) return h.pageHead('Weather', '') + h.panel('Cities', '', h.empty('Add an OpenWeather key and your home city to fill this board.', h.button('Add weather', { variant: 'primary', attrs: 'data-wx-setup' })), { status: 'off' });
    const list = ordered(d.cities), by = [...list].sort((a, b) => b.temp - a.temp), hot = by[0], cold = by[by.length - 1];
    return h.pageHead('Weather', `Warmest is ${esc(hot.city)} at <span class="num">${hot.temp}°</span>. Coldest is ${esc(cold.city)} at <span class="num">${cold.temp}°</span>.`, H.live ? h.button('Change home city', { attrs: 'data-wx-setup' }) : '') +
      board(list, S.city);
  }
  H.addViews('briefing', { weather: {
    live: true,
    render: page,
    mount(el) {
      let alive = true;
      const paint = () => { if (alive) el.innerHTML = page(); };
      const load = async () => {
        try { S.data = await H.call('GET', '/api/weather/cities'); S.error = null; }
        catch (e) { S.error = e.message; }
        paint();
      };
      S.reload = load;
      if (H.live) load();
      const onClick = (e) => {
        if (e.target.closest('[data-wx-setup]')) return setupDialog();
        if (e.target.closest('[data-wx-retry]')) return load();
        const row = e.target.closest('[data-wx-city]');
        if (!row) return;
        const opening = row.getAttribute('aria-expanded') !== 'true', city = data().cities.find(c => c.city === row.dataset.wxCity);
        el.querySelectorAll('.wx-open').forEach(n => n.remove());
        el.querySelectorAll('[data-wx-city]').forEach(b => b.setAttribute('aria-expanded', String(opening && b === row)));
        S.city = opening ? city.city : null;
        if (!opening) return;
        row.insertAdjacentHTML('afterend', detail(city));
        if (H.motion) H.motion.enter(row.nextElementSibling);
        row.scrollIntoView({ block: 'nearest' });
      };
      el.addEventListener('click', onClick);
      const clocks = setInterval(() => el.querySelectorAll('[data-wx-clock]').forEach(n => { n.textContent = clock(nowIn(Number(n.dataset.wxClock))); }), TICK);
      const refresh = H.live ? setInterval(load, REFRESH) : 0;
      return () => { alive = false; S.reload = null; el.removeEventListener('click', onClick); clearInterval(clocks); clearInterval(refresh); };
    },
  } });

  /* ---------- Overview readout: a thermometer tape beside the clock ---------- */
  function readout() {
    const w = H.live ? S.home : { city: 'Chicago', temp: 41, feels: 37, desc: 'Few clouds', low: 36, high: 48, humidity: 62, wind: 8 };
    if (!w) return '';
    if (w.need) return `<a class="btn sm ov-wx-add" href="#/briefing/weather">Add weather</a>`;
    const fill = Math.round((w.temp - w.low) / Math.max(w.high - w.low, 1) * 100);
    return `<a class="ov-wx" href="#/briefing/weather"${h.ai(summary(w) + ' Open Weather for the forecast.', 'metric')} aria-label="${esc(w.desc)}, ${w.temp} degrees in ${esc(w.city)}. Open Weather.">` +
      `<span class="ov-tape" aria-hidden="true"><span class="ov-tape-l num"><span>${w.high}°</span><span>${w.low}°</span></span><span class="ov-tape-t"><i style="height:${fill}%"></i></span></span>` +
      `<span class="ov-wx-now"><b class="num">${w.temp}°</b><span>${esc(w.desc)}</span></span></a>`;
  }
  H.weather = {
    slot: () => `<div class="ov-wx-slot">${readout()}</div>`,
    watch(el) {
      if (!H.live) return () => {};
      let alive = true;
      const load = async () => {
        try { S.home = await H.call('GET', '/api/weather'); } catch (e) { return; }   /* the clock stands alone until the brain can answer */
        const slot = alive && el.querySelector('.ov-wx-slot');
        if (slot) slot.innerHTML = readout();
      };
      load();
      const t = setInterval(load, REFRESH);
      return () => { alive = false; clearInterval(t); };
    },
  };
})();
