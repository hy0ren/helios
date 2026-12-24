/* Briefings: Weather. The forecast where Daniel is (his home city when location is off) leads, then one board of cities on a
   shared temperature scale, and the small readout beside the Overview clock. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc;
  const S = H.state.weather || (H.state.weather = {});
  const REFRESH = 10 * 60_000, TICK = 20_000;
  const RAD = Math.PI / 180;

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
  const skyKind = (icon) => KIND[String(icon).slice(0, 2)] || 'cloud';
  const glyph = (icon) => {
    const k = skyKind(icon), night = String(icon).endsWith('n') && SKY[k + '-night'];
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

  /* temperature ramp, cold to hot: muted stops so it reads as data. Ember stays for things that need Daniel, never for heat */
  const RAMP = [[24, [127, 167, 217]], [40, [108, 192, 196]], [56, [156, 203, 138]], [70, [226, 193, 114]], [82, [232, 154, 108]], [90, [224, 104, 90]]];
  const SCALE = [24, 90];   /* the board's one scale: every city's range and dot sit on it */
  const tone = (t) => {
    const v = Math.min(SCALE[1], Math.max(SCALE[0], t));
    let i = 0; while (i < RAMP.length - 2 && v > RAMP[i + 1][0]) i++;
    const [a, ca] = RAMP[i], [b, cb] = RAMP[i + 1], k = (v - a) / (b - a);
    return `rgb(${ca.map((c, j) => Math.round(c + (cb[j] - c) * k)).join(', ')})`;
  };
  /* one range on the shared scale, pill-ended and coloured from its low to its high; the dot is right now */
  function track(lo, hi, mark) {
    const [min, max] = SCALE, span = max - min, x = (v) => (Math.min(max, Math.max(min, v)) - min) / span * 100;
    const a = x(lo), w = Math.max(x(hi) - a, 2);
    return `<span class="wx-track"><i style="left:${a.toFixed(1)}%;width:${w.toFixed(1)}%;background:linear-gradient(90deg,${tone(lo)},${tone(hi)})"></i>` +
      `${mark === undefined ? '' : `<u style="left:${x(mark).toFixed(1)}%;--t:${tone(mark)}"></u>`}</span>`;
  }
  const summary = (c) => `${c.city}\n${c.desc}, ${c.temp}°, feels like ${c.feels}°. Next 24 hours ${c.low}° to ${c.high}°. Humidity ${c.humidity}%, wind ${c.wind} mph.`;

  /* ---------- the board ---------- */
  const place = (c) => `${c.city},${c.country}`;   /* London GB and London, Ontario are different rows */
  const ordered = (list) => [...list].sort((a, b) => b.home - a.home || b.tz - a.tz || a.city.localeCompare(b.city));   /* home, then the day moving west */
  function board(list, open, head, more = '') {
    const rows = list.map(c => `<button type="button" class="wx-row" data-wx-city="${esc(place(c))}" aria-expanded="${place(c) === open}"${h.ai(summary(c), 'metric')}>` +
      `<span class="wx-where"><b>${esc(c.city)}${c.home ? '<small>Home</small>' : ''}</b><span class="num wx-meta">${liveClock(c.tz)}, <span class="wx-desc">${esc(c.desc)}</span></span></span>` +
      glyph(c.icon) + `<b class="num wx-now">${c.temp}°</b>` +
      `<span class="num wx-lo">${c.low}°</span>${track(c.low, c.high, c.temp)}<span class="num wx-hi">${c.high}°</span></button>` +
      `${place(c) === open ? forecast(c, 'wx-open') : ''}`).join('');
    return h.panel('Cities', `Next 24 hours, ${SCALE[0]}° to ${SCALE[1]}°${more}`, `<div class="wx-rows">${rows}</div>`, { status: 'none', cls: 'wx-board', head });
  }

  /* ---------- one city's forecast: the lead display and a board row's opened detail share it ---------- */
  function skyPositions(lat, lon, time) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const { sin, cos, atan2, hypot } = Math;
    const days = (time - Date.UTC(2000, 0, 1, 12)) / 864e5;
    const tilt = (23.439 - .00000036 * days) * RAD;
    const latitude = lat * RAD, sidereal = (280.46061837 + 360.98564736629 * days + lon) * RAD;

    function horizontal(longitude, latitudeEcliptic, parallax) {
      const x = cos(longitude) * cos(latitudeEcliptic);
      const y = sin(longitude) * cos(latitudeEcliptic);
      const z = sin(latitudeEcliptic);
      const equatorY = y * cos(tilt) - z * sin(tilt);
      const equatorZ = y * sin(tilt) + z * cos(tilt);
      const meridian = x * cos(sidereal) + equatorY * sin(sidereal);
      const east = equatorY * cos(sidereal) - x * sin(sidereal);
      const north = equatorZ * cos(latitude) - meridian * sin(latitude);
      const up = meridian * cos(latitude) + equatorZ * sin(latitude) - parallax;
      return { azimuth: (atan2(east, north) / RAD + 360) % 360, altitude: atan2(up, hypot(north, east)) / RAD };
    }

    // USNO approximate solar coordinates (aa.usno.navy.mil/faq/sun_approx).
    const solarAnomaly = (357.529 + .98560028 * days) * RAD;
    const meanSun = (280.459 + .98564736 * days) * RAD;
    const sun = horizontal(meanSun + (1.915 * sin(solarAnomaly) + .020 * sin(2 * solarAnomaly)) * RAD, 0, 0);

    // Schlyter's lunar orbit and largest perturbations (stjarnhimlen.se/comp/ppcomp.html).
    const lunarDays = days + 1.5; // Elements use 1999 Dec 31 at 00:00 UTC.
    const node = (125.1228 - .0529538083 * lunarDays) * RAD;
    const periapsis = (318.0634 + .1643573223 * lunarDays) * RAD;
    const anomaly = (115.3654 + 13.0649929509 * lunarDays) * RAD;
    const eccentricity = .0549, inclination = 5.1454 * RAD;
    const eccentricAnomaly = anomaly + eccentricity * sin(anomaly) * (1 + eccentricity * cos(anomaly));
    const orbitalX = cos(eccentricAnomaly) - eccentricity;
    const orbitalY = Math.sqrt(1 - eccentricity ** 2) * sin(eccentricAnomaly);
    const orbitalAngle = atan2(orbitalY, orbitalX) + periapsis;
    const elongation = node + periapsis + anomaly - meanSun, argument = periapsis + anomaly;
    const evection = anomaly - 2 * elongation;
    const longitude = node + atan2(sin(orbitalAngle) * cos(inclination), cos(orbitalAngle)) +
      (-1.274 * sin(evection) + .658 * sin(2 * elongation) - .186 * sin(solarAnomaly)) * RAD;
    const lunarLatitude = Math.asin(sin(orbitalAngle) * sin(inclination)) - .173 * sin(argument - 2 * elongation) * RAD;
    const distance = 60.2666 * hypot(orbitalX, orbitalY) - .58 * cos(evection) - .46 * cos(2 * elongation);
    return { sun, moon: horizontal(longitude, lunarLatitude, 1 / distance) };
  }

  const SUN_HORIZON = -.833, DUSK = 8;   // degrees of sun altitude either side of the horizon that warm the sky band
  function discStyle(position, horizon) {
    if (!position || position.altitude < horizon) return '';
    // Compass panorama with east at the left, south in the middle, and west at the right.
    const x = 6 + 88 * position.azimuth / 360, y = 86 - 74 * Math.max(0, position.altitude) / 90;
    return `--wx-x:${x.toFixed(3)}%;--wx-y:${y.toFixed(3)}%;--wx-disc-visible:visible`;
  }

  function updateSky(scene, time) {
    const positions = skyPositions(Number(scene.dataset.wxLat), Number(scene.dataset.wxLon), time);
    if (!positions) return;
    scene.dataset.wxLight = positions.sun.altitude >= SUN_HORIZON ? 'day' : 'night';
    scene.toggleAttribute('data-wx-dusk', Math.abs(positions.sun.altitude) <= DUSK);
    scene.querySelector('.wx-sun').style.cssText = discStyle(positions.sun, SUN_HORIZON);
    scene.querySelector('.wx-moon').style.cssText = discStyle(positions.moon, -.57);
  }

  function skyScene(c) {
    const kind = skyKind(c.icon), positions = skyPositions(c.lat, c.lon, Date.now());
    const night = positions ? positions.sun.altitude < SUN_HORIZON : String(c.icon).endsWith('n');
    const clear = kind === 'clear', stars = clear || kind === 'partly';
    const falling = ['rain', 'storm', 'snow'].includes(kind);
    const count = falling ? (kind === 'storm' ? 60 : 44) : stars ? 42 : 0;
    const dots = Array.from({ length: count }, (_, i) =>
      `<i class="wx-particle" style="--x:${(i * 37 + 5) % 101}%;--y:${(i * 23 + 7) % 97}%;--i:${i % 17}"></i>`).join('');
    const coords = positions ? ` data-wx-lat="${c.lat}" data-wx-lon="${c.lon}"` : '';
    const dusk = positions && Math.abs(positions.sun.altitude) <= DUSK ? ' data-wx-dusk' : '';
    return `<div class="wx-scene" data-wx-sky="${kind}" data-wx-light="${night ? 'night' : 'day'}"${dusk}${coords} aria-hidden="true">` +
      `<i class="wx-disc wx-sun" style="${discStyle(positions?.sun, SUN_HORIZON)}"></i>` +
      `<i class="wx-disc wx-moon" style="${discStyle(positions?.moon, -.57)}"></i>` +
      `${clear ? '' : '<i class="wx-clouds"><i class="wx-cloud"></i><i class="wx-cloud"></i></i>'}` +
      (stars ? `<div class="wx-stars">${dots}</div>` : dots) +
      '<i class="wx-hills"></i></div>';
  }
  let curves = 0;
  function hours(c) {
    const n = c.hours.length, temps = c.hours.map(x => x.temp), min = Math.min(...temps), span = Math.max(Math.max(...temps) - min, 1), id = `wx-hg${++curves}`;
    const x = (i) => (i + .5) / n * 100, y = (t) => 88 - (t - min) / span * 58;
    const line = c.hours.map((p, i) => `${x(i).toFixed(2)},${y(p.temp).toFixed(2)}`).join(' ');
    /* the line and its soft area run cool to warm along the day: one gradient, one stop per hour */
    const area = `M${x(0).toFixed(2)},100 ` + c.hours.map((p, i) => `L${x(i).toFixed(2)},${y(p.temp).toFixed(2)}`).join(' ') + ` L${x(n - 1).toFixed(2)},100Z`;
    const stops = c.hours.map((p, i) => `<stop offset="${x(i).toFixed(2)}%" stop-color="${tone(p.temp)}"/>`).join('');
    return `<div class="wx-curve"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="100" y1="0" y2="0">${stops}</linearGradient></defs>` +
      `<path class="wx-area" d="${area}" style="fill:url(#${id})"/><polyline points="${line}" style="stroke:url(#${id})" vector-effect="non-scaling-stroke"/></svg>` +
      c.hours.map((p, i) => `<i class="wx-dot" style="left:${x(i).toFixed(2)}%;top:${y(p.temp).toFixed(2)}%;--t:${tone(p.temp)}"></i><span class="num" style="left:${x(i).toFixed(2)}%;top:${y(p.temp).toFixed(2)}%">${p.temp}°</span>`).join('') + `</div>` +
      `<div class="wx-hours">${c.hours.map(p => `<div><span>${hour(at(p.at, c.tz))}</span>${glyph(p.icon)}${p.pop >= 20 ? `<span class="badge arc sm num wx-pop">${p.pop}%</span>` : '<span class="num wx-pop"></span>'}</div>`).join('')}</div>`;
  }
  function week(c) {
    /* every day's range sits on one scale for the week, so the bars compare like Apple Weather's */
    const lo = Math.min(...c.days.map(d => d.low)), hi = Math.max(...c.days.map(d => d.high)), span = Math.max(hi - lo, 1), x = (v) => (v - lo) / span * 100;
    return c.days.map(d => {
      const name = dayName(d.date, c);
      return `<div class="wx-day" tabindex="0"${h.ai(`${c.city}, ${name}\n${d.desc}. ${d.low}° to ${d.high}°.${d.pop >= 20 ? ` ${d.pop}% chance of rain or snow.` : ''}`, 'metric')}>` +
        `<b>${name}</b>${glyph(d.icon)}<span class="wx-day-d">${esc(d.desc)}</span>${d.pop >= 20 ? `<span class="badge arc sm num wx-pop">${d.pop}%</span>` : '<span class="num wx-pop"></span>'}` +
        `<span class="num wx-lo">${d.low}°</span><span class="wx-range" aria-hidden="true"><i style="left:${x(d.low).toFixed(1)}%;width:${Math.max(x(d.high) - x(d.low), 4).toFixed(1)}%;background:linear-gradient(90deg,${tone(d.low)},${tone(d.high)})"></i></span>` +
        `<span class="num wx-hi">${d.high}°</span></div>`;
    }).join('');
  }
  function forecast(c, cls) {
    const facts = [['Humidity', c.humidity + '%'], ['Wind', c.wind + ' mph'], ['Pressure', c.pressure + ' hPa'], ['Visibility', c.visibility === null ? '—' : c.visibility + ' mi'], ['Sunrise', clock(at(c.sunrise, c.tz))], ['Sunset', clock(at(c.sunset, c.tz))]];
    const sky = cls === 'wx-lead-body' ? '' : skyScene(c);
    return `<div class="wx-fore ${cls}">${sky}<div>` +
      `<div class="wx-hero">${glyph(c.icon)}<b class="num">${c.temp}°</b><div><div class="wx-sky">${esc(c.desc)}</div>` +
      `<div class="wx-feels"><span class="badge wx-pill liquid">Feels like <span class="num">${c.feels}°</span></span><span class="badge wx-pill liquid">Low <span class="num">${c.low}°</span></span><span class="badge wx-pill liquid">High <span class="num">${c.high}°</span></span></div></div></div>` +
      `<h4 class="wx-sub">Next 24 hours</h4>${hours(c)}</div>` +
      `<div><h4 class="wx-sub">Next ${c.days.length} days</h4><div class="wx-week liquid">${week(c)}</div></div>` +
      `<div class="wx-facts">${facts.map(([l, v]) => `<div class="liquid"><span>${l}</span><b class="num">${v}</b></div>`).join('')}</div></div>`;
  }
  const marker = (c, cls) => H.icon(c.here ? 'location' : 'home', cls);
  /* ---------- your sky: the next day as a line, the temperature standing on it, lit by the real sun or moon ---------- */
  const WORDS = { clear: 'Clear', partly: 'Few clouds', cloud: 'Cloudy', rain: 'Rain', storm: 'Thunderstorm', snow: 'Snow', fog: 'Fog' };
  const sameDay = (a, b) => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
  const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const compass = (az) => COMPASS[Math.round(az / 45) % 8];
  function lightLine(sky) {
    if (!sky) return '';
    if (sky.sun.altitude > SUN_HORIZON) return `Sun ${Math.round(sky.sun.altitude)}° up in the ${compass(sky.sun.azimuth)}`;
    if (sky.moon.altitude > 0) return `Sun down, moon ${Math.round(sky.moon.altitude)}° up in the ${compass(sky.moon.azimuth)}`;
    return 'Sun and moon both down';
  }
  /* The page's one light. A shadow on the ground falls toward you when the light is south of you (the sky faces south), away
     when it is north, slants away from it sideways and lengthens as it sinks. At night the moon casts a fainter one. */
  function castOf(sky) {
    const src = !sky ? null : sky.sun.altitude > SUN_HORIZON ? sky.sun : sky.moon.altitude > 0 ? sky.moon : null;
    if (!src) return { sy: -.12, sk: 0, a: .16 };
    const run = Math.min(1 / Math.tan(Math.max(src.altitude, 5) * RAD), 4), az = src.azimuth * RAD;
    const sy = Math.max(-1.1, Math.min(1.1, Math.cos(az) * run * .28)) || -.1;
    return { sy, sk: Math.max(-60, Math.min(60, Math.sin(az) * run * 25)) * (sy < 0 ? 1 : -1), a: src === sky.sun ? .5 : .24 };
  }
  /* the same light for everything else on the page: drop shadows slant away from it, highlights sit on its side, and the
     week's columns lay a short shadow on the ground */
  function lightVars(sky) {
    const L = castOf(sky), src = !sky ? null : sky.sun.altitude > SUN_HORIZON ? sky.sun : sky.moon.altitude > 0 ? sky.moon : null;
    const side = src ? Math.sin(src.azimuth * RAD) : 0, run = src ? Math.min(1 / Math.tan(Math.max(src.altitude, 5) * RAD), 5) : .3;
    return `--wx-sx:${(side * run * 4).toFixed(1)}px;--wx-sy:${(4 + run * 1.2).toFixed(1)}px;--wx-sa:${L.a};--wx-hl:${side > .1 ? 2 : side < -.1 ? -2 : 0}px;--wx-sk:${L.sk.toFixed(1)}deg;--wx-cy:${(L.sy * .25).toFixed(3)}`;
  }
  /* compass panorama: east at the left, south in the middle, west at the right; the horizon sits at 60% */
  const disc = (p) => !p || p.altitude < -8 ? '' : `--wx-x:${(6 + 88 * p.azimuth / 360).toFixed(3)}%;--wx-y:${(60 - 54 * p.altitude / 90).toFixed(3)}%;--wx-v:visible`;

  const X0 = 30, XW = 940, FLOOR = 720, RISE = 200;   /* viewBox units: the line runs between 52% and 72% of the sky's height */
  function dayLine(c) {
    const now = Date.now() / 1000, slot = (c.hours || []).find(p => p.at > now - 5400);
    const pts = [{ at: now, temp: c.temp, pop: slot ? slot.pop : 0, icon: c.icon, desc: c.desc },
      ...(c.hours || []).filter(p => p.at > now + 1800).map(p => ({ ...p, desc: WORDS[skyKind(p.icon)] }))];
    const t0 = now, span = Math.max(pts[pts.length - 1].at - t0, 3600);
    const temps = pts.map(p => p.temp), lo = Math.min(...temps) - 2, range = Math.max(Math.max(...temps) - lo + 2, 6);
    const xy = pts.map(p => [X0 + (p.at - t0) / span * XW, FLOOR - (p.temp - lo) / range * RISE]);
    /* Catmull-Rom through the points, sampled densely: the figure stands exactly on the drawn line and its number matches */
    const curve = [[0, xy[0][1]]];
    for (let i = 0; i < xy.length - 1; i++) {
      const p0 = xy[i - 1] || xy[i], p1 = xy[i], p2 = xy[i + 1], p3 = xy[i + 2] || p2;
      for (let s = 0; s < 24; s++) {
        const t = s / 24, t2 = t * t, t3 = t2 * t;
        const pt = [0, 1].map(k => .5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3));
        pt[0] = Math.max(pt[0], curve[curve.length - 1][0]);
        curve.push(pt);
      }
    }
    curve.push(xy[xy.length - 1], [1000, xy[xy.length - 1][1]]);
    return { c, pts, t0, span, lo, range, curve };
  }
  function yAt(curve, x) {
    let i = 1; while (i < curve.length - 1 && curve[i][0] < x) i++;
    const [ax, ay] = curve[i - 1], [bx, by] = curve[i];
    return bx === ax ? by : ay + (by - ay) * (x - ax) / (bx - ax);
  }
  /* everything the sky shows at one point along the day, p from 0 (now) to 1 */
  function frame(D, p) {
    const c = D.c, when = D.t0 + p * D.span, x = X0 + p * XW, y = yAt(D.curve, x);
    const temp = Math.round(D.lo + (FLOOR - y) / RISE * D.range);
    const slot = D.pts.reduce((a, q) => (Math.abs(q.at - when) < Math.abs(a.at - when) ? q : a));
    const sky = skyPositions(c.lat, c.lon, when * 1000), L = castOf(sky), kind = skyKind(slot.icon);
    const alt = sky ? sky.sun.altitude : String(slot.icon).endsWith('n') ? -20 : 30;
    const d = at(when, c.tz), today = sameDay(d, nowIn(c.tz));
    const label = p < .01 ? 'Now' : `${today ? 'Today' : 'Tomorrow'}, ${clock(d)}`;
    const desc = p < .01 ? c.desc : slot.desc;
    return {
      phase: alt > 6 ? 'day' : alt > -6 ? 'dusk' : 'night',
      fall: slot.pop >= 30 || ['rain', 'storm', 'snow'].includes(kind) ? (kind === 'snow' ? 'snow' : 'rain') : '',
      cloud: kind !== 'clear', sun: disc(sky && sky.sun), moon: disc(sky && sky.moon), label,
      mast: `--x:${x / 10}%;--y:${y / 10}%;--k:${(.04 + p * .92).toFixed(3)};--sy:${L.sy.toFixed(3)};--sk:${L.sk.toFixed(1)}deg;--ma:${L.a}`,
      read: `<div class="wxs-when"><b>${label}</b>${p < .01 ? `, ${clock(d)}` : ''}</div>` +
        `<div class="wxs-sky">${glyph(p < .01 ? c.icon : slot.icon)}${esc(desc)}${slot.pop >= 20 ? `<span class="badge arc sm num">${slot.pop}% rain</span>` : ''}</div>` +
        `${sky ? `<div class="wxs-light">${lightLine(sky)}</div>` : ''}` +
        `<span class="wxs-fig num"><span class="wxs-cast" aria-hidden="true">${temp}°</span><span class="wxs-txt">${temp}°</span></span>`,
      aria: `${label}, ${temp} degrees, ${lower(desc)}${slot.pop >= 20 ? `, ${slot.pop}% chance of rain` : ''}`,
    };
  }
  const STARS = Array.from({ length: 46 }, (_, i) => `<i style="left:${(i * 37 + 5) % 100}%;top:${(i * 23 + 7) % 52}%"></i>`).join('');
  const DROPS = Array.from({ length: 60 }, (_, i) => `<i style="--x:${(i * 29 + 3) % 104}%;--i:${i % 17}"></i>`).join('');
  function skyStage(D) {
    const F = frame(D, 0), c = D.c;
    const path = 'M' + D.curve.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L');
    const ticks = D.pts.map((p, i) => i === 0 ? `<span class="wxs-tick now" style="left:${X0 / 10 + 1}%">Now</span>` :
      `<span class="wxs-tick" style="left:${(X0 + (p.at - D.t0) / D.span * XW) / 10}%">${hour(at(p.at, c.tz))}</span>`).join('');
    return `<div class="wxs-stage" data-wx-phase="${F.phase}" data-wx-fall="${F.fall}"${F.cloud ? ' data-wx-cloud' : ''} role="img" tabindex="0" aria-label="${esc(F.aria)}"${h.ai(summary(c), 'metric')}>` +
      `<div class="wxs-stars">${STARS}</div><i class="wxs-band"></i><i class="wxs-disc wxs-sun" style="${F.sun}"></i><i class="wxs-disc wxs-moon" style="${F.moon}"></i>` +
      `<i class="wxs-cloud" style="--cx:44%"></i><i class="wxs-cloud" style="--cx:12%"></i><div class="wxs-fall">${DROPS}</div>` +
      `<svg class="wxs-land" viewBox="0 0 1000 1000" preserveAspectRatio="none"><polygon class="wxs-far" points="0,640 70,600 150,630 240,560 330,610 420,575 510,630 600,585 690,540 780,600 870,570 940,615 1000,590 1000,1000 0,1000"/>` +
      `<path class="wxs-mid" d="${path}L1000,1000L0,1000Z"/><path class="wxs-rim" d="${path}" vector-effect="non-scaling-stroke"/></svg>` +
      `<div class="wxs-near">${ticks}</div><div class="wxs-mast" style="${F.mast}"><i class="wxs-foot"></i><div class="wxs-obj">${F.read}</div></div></div>`;
  }
  function paintSky(el, p) {
    const D = S.day, stage = el.querySelector('.wxs-stage');
    if (!D || !stage) return;
    const F = frame(D, p);
    stage.dataset.wxPhase = F.phase; stage.dataset.wxFall = F.fall; stage.toggleAttribute('data-wx-cloud', F.cloud);
    stage.setAttribute('aria-label', F.aria);
    stage.querySelector('.wxs-sun').style.cssText = F.sun; stage.querySelector('.wxs-moon').style.cssText = F.moon;
    stage.querySelector('.wxs-mast').style.cssText = F.mast; stage.querySelector('.wxs-obj').innerHTML = F.read;
    el.querySelector('.wxs-at').textContent = F.label;
    el.querySelector('.wxs-scrub').setAttribute('aria-valuetext', F.aria);
  }

  /* the timeline you drag, with Daniel's own plans staked along it at their hour */
  function stakes(D) {
    const now = Date.now(), end = (D.t0 + D.span) * 1000 - 3600e3, day = t => new Date(t).toLocaleDateString('en-CA');
    const list = H.data ? H.eventsBetween(H.data.list('events').filter(o => o.date), day(now), day(end)) : [];
    const ms = (o) => { const [y, m, d] = String(o.date).split('-').map(Number); return new Date(y, m - 1, d).getTime() + (o.s || 0) * 60e3; };
    const up = list.filter(o => !o.allDay && o.date && Number.isFinite(o.s)).map(o => ({ o, t: ms(o) })).filter(e => e.t >= now && e.t <= end).sort((a, b) => a.t - b.t).slice(0, 6);
    return up.map((e, i) => {
      const x = (e.t / 1000 - D.t0) / D.span * 100, next = up[i + 1], tight = next && ((next.t - e.t) / 1000 / D.span) < .15;
      return `<div class="wxs-stake${e.t - now <= 15 * 60e3 ? ' soon' : ''}${tight ? ' tight' : ''}" style="--x:${x.toFixed(2)}%"><b class="num">${clock(at(e.t / 1000, D.c.tz)).replace(':00 ', ' ')}</b><span>${esc(e.o.title)}</span></div>`;
    }).join('');
  }
  function facts(c) {
    const now = Date.now() / 1000;
    const next = [c.sunrise, c.sunset, c.sunrise + 86400, c.sunset + 86400].filter(t => Number.isFinite(t) && t > now).sort((a, b) => a - b)[0];
    const sun = next ? (() => { const m = Math.round((next - now) / 60); return [[(next - c.sunrise) % 86400 === 0 ? 'Sunrise' : 'Sunset', `${clock(at(next, c.tz))}, in ${Math.floor(m / 60)} h ${m % 60} min`]]; })() : [];
    return [['Feels like', `${c.feels}°`], ['Wind', `${c.wind} mph`], ['Humidity', `${c.humidity}%`], ...(c.visibility === null ? [] : [['Visibility', `${c.visibility} mi`]]), ...sun]
      .map(([l, v]) => `<div><dt>${l}</dt><dd class="num">${v}</dd></div>`).join('');
  }
  function headline(D) {
    const c = D.c, wet = D.pts.reduce((a, p) => (p.pop > a.pop ? p : a));
    const n = Math.round(D.span / 3600);
    if (wet.pop < 30) return `Dry for the next ${n} hour${n === 1 ? '' : 's'}`;
    const d = at(wet.at, c.tz);
    return `${String(wet.icon).startsWith('13') ? 'Snow' : 'Rain'} ${wet.pop >= 60 ? 'likely' : 'possible'} around ${hour(d)}${sameDay(d, nowIn(c.tz)) ? '' : ' tomorrow'}`;
  }


  /* ---------- where Daniel is ---------- */
  /* The last fix answers at once and a fresh one is asked for behind it, for next time; a refusal is remembered so Helios
     never asks again on its own ("Use my location" does). ponytail: one stale read after travelling, until the next refresh. */
  const FIX = 'helios.weather.fix', MOCK_FIX = { lat: 41.88, lon: -87.63 };
  const recall = () => { try { return JSON.parse(localStorage.getItem(FIX)); } catch { return null; } };
  const remember = (v) => { try { if (v) localStorage.setItem(FIX, JSON.stringify(v)); else localStorage.removeItem(FIX); } catch {} };
  const canLocate = () => H.live && !!navigator.geolocation;
  let asking = null;
  function locate() {
    asking = asking || new Promise((resolve) => navigator.geolocation.getCurrentPosition(
      (p) => { const fix = { lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2) }; remember(fix); resolve(fix); },
      (e) => { if (e.code === 1) remember({ denied: true }); resolve(null); },
      { enableHighAccuracy: false, maximumAge: 30 * 60_000, timeout: 10_000 })).finally(() => { asking = null; });
    return asking;
  }
  async function where() {
    if (!H.live) return MOCK_FIX;
    if (!canLocate()) return null;
    const last = recall();
    if (last && last.denied) return null;
    if (last && Number.isFinite(last.lat) && Number.isFinite(last.lon)) { locate(); return last; }
    return Promise.race([locate(), new Promise(r => setTimeout(() => r(null), 8000))]);   /* an unanswered prompt or a Mac that never finds itself still gets home weather */
  }
  /* coords the brain refuses fall back to the home city */
  const near = (path, fix) => !fix ? H.call('GET', path) :
    H.call('GET', `${path}?lat=${fix.lat}&lon=${fix.lon}`).catch((e) => { if (e.message !== 'Bad location') throw e; return H.call('GET', path); });

  /* every mounted reader; a saved home city or a new fix reloads them all, and gen drops answers that left before it */
  const reloads = new Set();
  let gen = 0;
  const reloadAll = () => { gen++; reloads.forEach(f => f()); };
  async function useLocation() {
    remember(null);
    const fix = await locate();
    if (!fix) return H.toast('Couldn’t get your location. Allow location for Helios, then try again.');
    S.fix = fix; reloadAll();
  }

  /* ---------- sample board for mock mode ---------- */
  function sample() {
    const places = [['Chicago', 'US', -6, 41, 41.88, -87.63, 1], ['Tokyo', 'JP', 9, 58, 35.68, 139.69], ['Seoul', 'KR', 9, 47, 37.57, 126.98], ['Shanghai', 'CN', 8, 60, 31.23, 121.47], ['Singapore', 'SG', 8, 84, 1.29, 103.85], ['Hong Kong', 'HK', 8, 74, 22.29, 114.16],
      ['Moscow', 'RU', 3, 30, 55.75, 37.62], ['Paris', 'FR', 1, 49, 48.85, 2.35], ['London', 'GB', 0, 50, 51.51, -0.13], ['New York', 'US', -5, 46, 40.71, -74.01], ['Miami', 'US', -5, 78, 25.77, -80.19], ['San Francisco', 'US', -8, 60, 37.77, -122.42]];
    const skies = [['01d', 'Clear sky'], ['02d', 'Few clouds'], ['04d', 'Overcast clouds'], ['10d', 'Light rain'], ['13d', 'Light snow'], ['50d', 'Mist']];
    const t0 = Math.floor(Date.now() / 1000), slot = (i, n, base) => { const k = skies[(i + n) % skies.length]; return k[1] === 'Light snow' && base > 36 ? skies[3] : k; };
    return { cities: places.map(([city, country, off, base, lat, lon, home], i) => {
      const hrs = Array.from({ length: 8 }, (_, n) => ({ at: t0 + n * 10800, temp: Math.round(base + 6 * Math.sin((n + i) / 2.4)), pop: (n + i) % 4 ? 0 : 40, icon: slot(i, n >> 1, base)[0] }));
      const temps = hrs.map(x => x.temp), tz = off * 3600, day0 = Math.floor((t0 + tz) / 86400) * 86400 - tz;
      return { city, country, lat, lon, home: !!home, here: !!home, tz, temp: temps[0], feels: temps[0] - 3, desc: slot(i, 0, base)[1], icon: slot(i, 0, base)[0], low: Math.min(...temps), high: Math.max(...temps), humidity: 62, wind: 7 + i, pressure: 1016, visibility: 6, sunrise: day0 + 7 * 3600 + 300, sunset: day0 + 18 * 3600 + 600, hours: hrs,
        days: Array.from({ length: 5 }, (_, n) => ({ date: new Date((t0 + tz) * 1000 + n * 864e5).toISOString().slice(0, 10), low: base - 5 + (n * 3 % 5), high: base + 6 + (n * 2 % 5), pop: n % 2 ? 50 : 0, icon: slot(i, n, base)[0], desc: slot(i, n, base)[1] })) };
    }) };
  }

  /* ---------- home city; the OpenWeather key lives only in .env, never in the app ---------- */
  const data = () => (H.live ? S.data : sample());
  let settingUp = false;
  const checking = 'Checking with OpenWeather…';
  function setupDialog() {
    if (settingUp) return;
    const home = S.data && S.data.cities && S.data.cities.find(c => c.home);
    H.openDialog({
      title: 'Home city',
      text: 'Helios shows this city when your location is off, and keeps it at the top of the board.',
      fields: H.dialogField('Home city', 'city', 'Chicago, IL, US', 'City, state and country work best', home ? `${home.city}, ${home.country}` : ''),
      submit: 'Save',
      onSubmit(form, d) {
        if (settingUp) return checking;
        const submit = form.querySelector('button[type="submit"]');
        settingUp = true; submit.disabled = true;
        H.call('POST', '/api/weather/setup', { city: form.querySelector('[name="city"]').value })
          .then((home) => { if (!S.fix) S.reading = home; delete S.city; d.close(); H.toast('Saved home city'); reloadAll(); })
          .catch((e) => { const err = d.querySelector('.dlg-error'); err.textContent = e.message; err.hidden = false; })
          .finally(() => { settingUp = false; submit.disabled = false; });
        return checking;
      },
    });
  }

  /* ---------- the board's cities: remove any, add any OpenWeather knows (checked before saving) ---------- */
  const named = (q) => String(q).replace(/,/g, ', ');
  function citiesDialog() {
    if (settingUp) return;
    const row = (q) => `<li data-q="${esc(q)}"><span>${esc(named(q))}</span><button type="button" class="btn btn-ghost sm" data-wx-drop aria-label="Remove ${esc(named(q))}">Remove</button></li>`;
    const save = (d, body) => {
      const submit = d.querySelector('button[type="submit"]'), err = d.querySelector('.dlg-error');
      settingUp = true; submit.disabled = true;
      H.call('POST', '/api/weather/list', body)
        .then(() => { d.close(); H.toast(body.reset ? 'Restored the default cities' : 'Saved cities'); reloadAll(); })
        .catch((e) => { err.textContent = e.message; err.hidden = false; })
        .finally(() => { settingUp = false; submit.disabled = false; });
    };
    H.openDialog({
      title: 'Cities',
      text: 'Where you are and your home city always show. The board holds up to 40 more.',
      fields: H.dialogField('Add a city', 'add', 'Berlin, DE', 'City and country work best. Press Enter to add another.') +
        `<ul class="wx-ed" aria-label="Cities on the board">${((S.data && S.data.list) || []).map(row).join('')}</ul>` +
        `<button type="button" class="btn btn-ghost sm wx-ed-reset" data-wx-reset>Restore the default cities</button>`,
      submit: 'Save',
      init(d) {
        const add = d.querySelector('[name="add"]'), ul = d.querySelector('.wx-ed');
        add.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' || !add.value.trim()) return;
          e.preventDefault(); ul.insertAdjacentHTML('afterbegin', row(add.value.trim().replace(/\s*,\s*/g, ','))); add.value = '';
        });
        d.addEventListener('click', (e) => {
          const drop = e.target.closest('[data-wx-drop]');
          if (drop) { const li = drop.closest('li'), next = li.nextElementSibling || li.previousElementSibling; li.remove(); (next ? next.querySelector('button') : add).focus(); }
          if (e.target.closest('[data-wx-reset]') && !settingUp) save(d, { reset: true });
        });
      },
      onSubmit(form, d) {
        if (settingUp) return checking;
        const extra = form.querySelector('[name="add"]').value.trim();
        save(d, { cities: [...(extra ? [extra] : []), ...[...d.querySelectorAll('.wx-ed li')].map(li => li.dataset.q)] });
        return checking;
      },
    });
  }

  /* ---------- global view: every city on one map, with night where it is night right now ---------- */
  const MODE = 'helios.weather.view';
  const mode = () => { try { return localStorage.getItem(MODE) === 'map' && H.weatherMap ? 'map' : 'list'; } catch { return 'list'; } };
  const seg = (m) => `<div class="seg" role="group" aria-label="Show cities as">${[['list', 'List'], ['map', 'Global']].map(([v, l]) => `<button type="button" data-wx-mode="${v}" aria-pressed="${m === v}">${l}</button>`).join('')}</div>`;
  const lower = (s) => String(s).charAt(0).toLowerCase() + String(s).slice(1);
  const pinLabel = (c) => `${c.city}, ${c.temp}°, ${lower(c.desc)}, ${clock(nowIn(c.tz))}${c.here ? ', where you are' : c.home ? ', home city' : ''}`;
  const mapped = (list) => list.filter(c => Number.isFinite(c.lat) && Number.isFinite(c.lon));

  /* The night side from the subsolar point (declination by day of year, no equation of time: a few minutes off at most). Along
     each meridian the terminator sits at atan(-cos(hour angle) / tan(declination)); night runs from it to the pole turned away
     from the sun, closed down the 180th meridian so the clip to the outline leaves no sliver. */
  function night(M, t = Date.now()) {
    const y = new Date(t).getUTCFullYear(), day = (t - Date.UTC(y, 0, 1)) / 864e5;
    let dec = -23.44 * Math.cos(2 * Math.PI / 365 * (day + 10));
    if (Math.abs(dec) < 0.1) dec = dec < 0 ? -0.1 : 0.1;   /* at the equinox the terminator is a meridian pair; keep tan finite */
    const sun = -15 * ((t / 36e5) % 24 - 12), pole = dec < 0 ? 90 : -90;
    const edge = (lon) => Math.atan(-Math.cos((lon - sun) * RAD) / Math.tan(dec * RAD)) / RAD;
    const ring = [], along = (lon, a, b) => { for (let i = 0; i <= 24; i++) ring.push([lon, a + (b - a) * i / 24]); };
    for (let lon = -180; lon <= 180; lon += 2) ring.push([lon, edge(lon)]);
    along(180, edge(180), pole); along(-180, pole, edge(-180));
    return 'M' + ring.map(([lo, la]) => M.project(lo, la).map(v => v.toFixed(1)).join(' ')).join('L') + 'Z';
  }
  const dot = (cls) => `<i class="wx-key ${cls}" aria-hidden="true"></i>`;
  function globe(list) {
    const M = H.weatherMap, all = mapped(list), sel = all.find(c => place(c) === S.city), home = all.find(c => c.home && !c.here);
    return `<div class="wx-globe"><div class="wx-map" data-wx-map><svg viewBox="0 0 ${M.w} ${M.h}" aria-hidden="true">` +
      `<defs><clipPath id="wx-clip"><path d="${M.sphere}"/></clipPath></defs><path class="wx-sea" d="${M.sphere}"/><path class="wx-land" d="${M.land}"/>` +
      `<path class="wx-night" clip-path="url(#wx-clip)" d="${night(M)}"/><path class="wx-rim" d="${M.sphere}"/></svg>` +
      `<div class="wx-mks" role="group" aria-label="Cities on the map"></div><div class="wx-tip" hidden></div></div>` +
      `<div class="wx-zoom">${[['in', 'plus', 'Zoom in'], ['out', 'minus', 'Zoom out'], ['world', 'globe', 'Show the whole world']].map(([z, ic, l]) =>
        `<button type="button" class="btn btn-icon" data-wx-zoom="${z}" aria-label="${l}" data-tip="${z === 'world' ? 'World' : l}">${ic === 'minus' ? '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12h14"/></svg>' : H.icon(ic)}</button>`).join('')}</div>` +
      `<p class="wx-legend"><span>${dot('here')}Where you are</span>${home ? `<span>${dot('home')}Home city</span>` : ''}<span><i class="wx-key" style="width:18px;border-radius:var(--r-sharp);background:linear-gradient(90deg,${tone(SCALE[0])},${tone(60)},${tone(SCALE[1])})" aria-hidden="true"></i>City, colored by temperature</span><span><i class="wx-key night" aria-hidden="true"></i>Night now</span></p></div>` +
      (sel ? picked(sel) : '');
  }
  const picked = (c) => `<div class="wx-sel"><div class="wx-sel-head"><b>${esc(c.city)}</b><span class="num">${liveClock(c.tz)}</span>` +
    `<button type="button" class="btn btn-icon sm" data-wx-unpick aria-label="Close ${esc(c.city)}" data-tip="Close">${H.icon('x')}</button></div>${forecast(c, 'wx-sel-body')}</div>`;

  /* markers live in screen space over the SVG, so they keep their size while the map zooms and stay real buttons */
  const GAP = 14, KMAX = 8, NAMES = 2.5;
  function wireGlobe(el) {
    const box = el.querySelector('[data-wx-map]');
    if (!box) return () => {};
    const M = H.weatherMap, wrap = box.parentElement, svg = box.querySelector('svg'), layer = box.querySelector('.wx-mks'), tip = box.querySelector('.wx-tip');
    const cities = mapped(data().cities).map(c => ({ c, id: place(c), p: M.project(c.lon, c.lat) }));
    const v = S.map || (S.map = { x: 0, y: 0, k: 1 });
    let drawn = '', groups = new Map(), raf = 0, drag = null, swallow = false;
    const px = () => box.clientWidth / (M.w / v.k);
    const clamp = () => {
      v.k = Math.min(KMAX, Math.max(1, v.k));
      v.x = Math.min(Math.max(v.x, 0), M.w - M.w / v.k); v.y = Math.min(Math.max(v.y, 0), M.h - M.h / v.k);
    };
    /* merge the closest pair until none overlap: two dots closer than GAP px, or a cluster ring (22px) within 24px of anything.
       At full zoom nothing merges any more and a tight group fans out around its centre instead. ponytail: O(n³), fine for a
       board of a few dozen cities */
    function cluster() {
      const s = px(), at = (p) => [(p[0] - v.x) * s, (p[1] - v.y) * s];
      let gs = cities.map(m => ({ near: [{ ...m, at: at(m.p) }], at: at(m.p) }));
      for (;;) {
        let best = null;
        gs.forEach((a, i) => gs.slice(i + 1).forEach(b => {
          const d = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]);
          if (d < (a.near.length + b.near.length > 2 ? 24 : GAP) && (!best || d < best.d)) best = { a, b, d };
        }));
        if (!best) break;
        const near = [...best.a.near, ...best.b.near];
        gs = gs.filter(g => g !== best.a && g !== best.b).concat({ near, at: [0, 1].map(k => near.reduce((t, m) => t + m.at[k], 0) / near.length) });
      }
      /* the lock-on never hides inside a cluster: it keeps its own spot and whatever it gathered sits just beside it */
      const out = [], mine = gs.find(g => g.near.length > 1 && g.near.some(m => m.c.here));
      if (mine) {
        const you = mine.near.find(m => m.c.here), rest = mine.near.filter(m => m !== you);
        out.push({ id: you.id, m: you, at: you.at });
        gs = gs.filter(g => g !== mine).concat({ near: rest, at: [you.at[0] + 22, you.at[1] + 14], moved: true });
      }
      gs.forEach(({ near, at: [cx, cy], moved }) => {
        if (near.length === 1) out.push({ id: near[0].id, m: near[0], at: moved ? [cx, cy] : near[0].at });
        else if (v.k >= KMAX) near.forEach((m, i) => out.push({ id: m.id, m, at: [cx + 11 * Math.cos(2 * Math.PI * i / near.length), cy + 11 * Math.sin(2 * Math.PI * i / near.length)] }));
        else out.push({ id: near.map(m => m.id).sort().join('|'), near, at: [cx, cy] });
      });
      return out.sort((a, b) => a.at[0] - b.at[0]);   /* Tab moves west to east */
    }
    const pin = (g) => {
      if (g.near) {
        const names = g.near.map(m => m.c.city), you = g.near.some(m => m.c.here);
        return `<button type="button" class="wx-mk wx-cl${you ? ' here' : ''}" data-wx-group="${esc(g.id)}" aria-label="${esc(`${names.length} cities: ${names.join(', ')}. Zoom in`)}"><b class="num">${names.length}</b></button>`;
      }
      const c = g.m.c;
      return `<button type="button" class="wx-mk${c.here ? ' here' : c.home ? ' home' : ''}" data-wx-pick="${esc(g.id)}" aria-pressed="${g.id === S.city}" aria-label="${esc(pinLabel(c))}" style="--t:${tone(c.temp)}"${h.ai(summary(c), 'metric')}>` +
        `<i></i><b class="num">${c.temp}°</b><span>${esc(c.city)}</span></button>`;
    };
    function draw() {
      clamp();
      svg.setAttribute('viewBox', `${v.x} ${v.y} ${M.w / v.k} ${M.h / v.k}`);
      box.classList.toggle('wx-named', v.k >= NAMES); box.classList.toggle('wx-zoomed', v.k > 1);
      wrap.querySelector('[data-wx-zoom="in"]').disabled = v.k >= KMAX;
      wrap.querySelector('[data-wx-zoom="out"]').disabled = wrap.querySelector('[data-wx-zoom="world"]').disabled = v.k <= 1;
      const list = cluster(), key = list.map(g => g.id).join(',');
      if (key !== drawn) {
        const focus = document.activeElement && layer.contains(document.activeElement) ? document.activeElement.dataset.wxPick || document.activeElement.dataset.wxGroup : null;
        layer.innerHTML = list.map(pin).join(''); drawn = key; hideTip();
        if (focus) { const back = [...layer.children].find(b => (b.dataset.wxPick || b.dataset.wxGroup) === focus); if (back) back.focus({ preventScroll: true }); }
      }
      groups = new Map(list.map(g => [g.id, g]));
      /* a label goes right of its dot, or left when a neighbour sits there; with both sides taken only the dot shows */
      const named = v.k >= NAMES, taken = (g, x0, x1) => list.some(o => o !== g && Math.abs(o.at[1] - g.at[1]) < 12 && o.at[0] > x0 && o.at[0] < x1);
      [...layer.children].forEach(b => {
        const g = groups.get(b.dataset.wxPick || b.dataset.wxGroup), [x, y] = g.at;
        let side = '';
        if (g.m) {
          const c = g.m.c, w = 8 + `${c.temp}°`.length * 6.5 + (named || g.id === S.city ? 4 + c.city.length * 6 : 0);
          side = !taken(g, x + 4, x + 10 + w) ? '' : !taken(g, x - 10 - w, x - 4) ? 'flip' : 'mute';
        }
        b.classList.toggle('flip', side === 'flip'); b.classList.toggle('mute', side === 'mute');
        b.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)${side === 'flip' ? ' translateX(calc(20px - 100%))' : ''}`;
      });
    }
    const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    /* animate the viewBox rectangle itself (left, top, width), so zoom and pan arrive together */
    function go(k, cx, cy) {
      cancelAnimationFrame(raf);
      k = Math.min(KMAX, Math.max(1, k));
      const to = { k, x: cx - M.w / k / 2, y: cy - M.h / k / 2 }, from = { w: M.w / v.k, x: v.x, y: v.y };
      if (still()) { Object.assign(v, to); return draw(); }
      const t0 = performance.now(), ease = (t) => 1 - Math.pow(1 - t, 3);
      const step = (now) => {
        const t = Math.min(1, (now - t0) / 260), e = ease(t), w = from.w + (M.w / k - from.w) * e;
        Object.assign(v, { k: M.w / w, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
        draw(); if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }
    const centre = () => [v.x + M.w / v.k / 2, v.y + M.h / v.k / 2];
    /* keep the map point under the pointer where it is */
    function zoomAt(k, clientX, clientY) {
      const r = box.getBoundingClientRect(), fx = (clientX - r.left) / r.width, fy = (clientY - r.top) / r.height;
      const mx = v.x + fx * M.w / v.k, my = v.y + fy * M.h / v.k;
      v.k = Math.min(KMAX, Math.max(1, k)); v.x = mx - fx * M.w / v.k; v.y = my - fy * M.h / v.k; draw();
    }
    /* a cluster opens to the zoom that pulls its two closest cities GAP+ px apart, at least twice the current zoom */
    function open(g) {
      const pts = g.near.map(m => m.p), s1 = box.clientWidth / M.w;
      let close = Infinity;
      pts.forEach((a, i) => pts.slice(i + 1).forEach(b => { close = Math.min(close, Math.hypot(a[0] - b[0], a[1] - b[1])); }));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      go(Math.max(v.k * 2, (GAP + 10) / (close * s1)), (Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
    }

    function showTip(b) {
      const g = groups.get(b.dataset.wxPick);
      if (!g) return;
      const c = g.m.c;
      tip.innerHTML = `<b>${esc(c.city)}</b><span class="num">${clock(nowIn(c.tz))}</span><span><b class="num">${c.temp}°</b> ${esc(c.desc)}</span>`;
      tip.hidden = false;
      const w = tip.offsetWidth, hgt = tip.offsetHeight, x = Math.min(Math.max(g.at[0] - w / 2, 4), box.clientWidth - w - 4);
      const y = g.at[1] - hgt - 12 >= 4 ? g.at[1] - hgt - 12 : g.at[1] + 14;
      tip.style.transform = `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`;
    }
    function hideTip() { tip.hidden = true; }
    const overPin = (e) => { const b = e.target.closest('[data-wx-pick]'); if (b && !drag) showTip(b); };
    const outPin = (e) => { if (e.target.closest('[data-wx-pick]') && !(e.relatedTarget && e.target.closest('[data-wx-pick]').contains(e.relatedTarget))) hideTip(); };

    function select(id) {
      S.city = S.city === id ? null : id;
      layer.querySelectorAll('[data-wx-pick]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.wxPick === S.city))); draw();
      const board = box.closest('.wx-board'), was = board.querySelector('.wx-sel'), c = cities.find(m => m.id === S.city);
      if (was) was.remove();
      if (!c) return;
      board.insertAdjacentHTML('beforeend', picked(c.c));
      const now = board.querySelector('.wx-sel');
      if (H.motion) H.motion.enter(now);
      now.querySelector('.wx-sel-head').scrollIntoView({ block: 'nearest' });
    }
    const onClick = (e) => {
      if (swallow) { swallow = false; return; }
      const z = e.target.closest('[data-wx-zoom]');
      if (z) { const [cx, cy] = centre(); return z.dataset.wxZoom === 'world' ? go(1, M.w / 2, M.h / 2) : go(v.k * (z.dataset.wxZoom === 'in' ? 2 : .5), cx, cy); }
      const g = e.target.closest('[data-wx-group]');
      if (g && groups.get(g.dataset.wxGroup)) return open(groups.get(g.dataset.wxGroup));
      const p = e.target.closest('[data-wx-pick]');
      if (p) return select(p.dataset.wxPick);
      if (e.target.closest('[data-wx-unpick]')) { const id = S.city; select(id); const b = layer.querySelector(`[data-wx-pick="${CSS.escape(id)}"]`); if (b) b.focus({ preventScroll: true }); }
    };
    const onDouble = (e) => {
      if (e.target.closest('.wx-mk')) return;
      const r = box.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      go(v.k * 2, v.x + fx * M.w / v.k, v.y + fy * M.h / v.k);
    };
    /* wheel zooms around the pointer; at either limit a plain wheel scrolls the page again. ctrl+wheel is a trackpad pinch,
       always kept from zooming the whole window */
    const onWheel = (e) => {
      const k = Math.min(KMAX, Math.max(1, v.k * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? .01 : .002))));
      if (e.ctrlKey || k !== v.k) e.preventDefault();
      if (k === v.k) return;
      cancelAnimationFrame(raf); zoomAt(k, e.clientX, e.clientY);
    };
    /* a press only becomes a drag past 4px, so a click on a marker stays a click */
    const onDown = (e) => {
      if (e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, vx: v.x, vy: v.y, on: false };
    };
    const onMove = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.on) {
        if (Math.hypot(dx, dy) < 4 || v.k <= 1) return;
        drag.on = true; box.setPointerCapture(e.pointerId); box.classList.add('wx-drag'); hideTip(); cancelAnimationFrame(raf);
      }
      const s = px(); v.x = drag.vx - dx / s; v.y = drag.vy - dy / s; draw();
    };
    const onUp = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.on) { swallow = true; setTimeout(() => { swallow = false; }, 0); box.classList.remove('wx-drag'); }
      drag = null;
    };
    const board = box.closest('.wx-board');
    board.addEventListener('click', onClick);
    box.addEventListener('dblclick', onDouble);
    box.addEventListener('wheel', onWheel, { passive: false });
    box.addEventListener('pointerdown', onDown); box.addEventListener('pointermove', onMove);
    box.addEventListener('pointerup', onUp); box.addEventListener('pointercancel', onUp);
    layer.addEventListener('pointerover', overPin); layer.addEventListener('pointerout', outPin);
    layer.addEventListener('focusin', overPin); layer.addEventListener('focusout', hideTip);
    const sized = new ResizeObserver(() => draw());
    sized.observe(box);
    const ticks = setInterval(() => layer.querySelectorAll('[data-wx-pick]').forEach(b => { const g = groups.get(b.dataset.wxPick); if (g) b.setAttribute('aria-label', pinLabel(g.m.c)); }), TICK);
    draw();
    return () => {
      cancelAnimationFrame(raf); sized.disconnect(); clearInterval(ticks);
      board.removeEventListener('click', onClick); box.removeEventListener('dblclick', onDouble); box.removeEventListener('wheel', onWheel);
      box.removeEventListener('pointerdown', onDown); box.removeEventListener('pointermove', onMove); box.removeEventListener('pointerup', onUp); box.removeEventListener('pointercancel', onUp);
    };
  }

  /* ---------- page ---------- */
  const same = (a, b) => a.city === b.city && a.country === b.country;
  function cityBoard(cities, first) {
    const m = mode(), rest = ordered(cities.filter(c => !same(c, first))), d = data();
    const head = seg(m) + (H.live ? h.button('Edit cities', { attrs: 'data-wx-edit' }) : ''), more = d.pending ? `, ${d.pending} more loading` : '';
    if (m === 'list') return rest.length ? board(rest, S.city, head, more) : h.panel('Cities', 'None on the board', h.empty('Add cities to compare their weather with yours.', h.button('Edit cities', { attrs: 'data-wx-edit' })), { status: 'off', head });
    const all = mapped(cities), light = all.filter(c => !String(c.icon).endsWith('n')).length;
    return h.panel('Cities', `${light} of ${all.length} in daylight${more}`, globe(cities), { status: 'none', cls: 'wx-board wx-global', head });
  }
  function page() {
    const d = data();
    if (S.error && !d) return h.pageHead('Weather', '') + h.panel('Weather', '', h.empty(`Weather didn’t load: ${esc(S.error)}`, h.button('Try again', { attrs: 'data-wx-retry' })), { status: 'warn' });
    if (!d) return h.pageHead('Weather', '') + `<div class="stack">${h.panel('', '', h.skeletonRows(4), { status: 'none' })}${h.panel('Cities', '', h.skeletonRows(8), { status: 'none' })}</div>`;
    if (d.need === 'setup') return h.pageHead('Weather', '') + h.panel('Weather', '', h.empty('Add <code>OPENWEATHER_API_KEY</code> to the <code>.env</code> file in the Helios folder, then try again.', h.button('Try again', { attrs: 'data-wx-retry' })), { status: 'off' });
    const cities = d.cities || [], first = cities.find(c => c.here) || cities.find(c => c.home);
    const locateBtn = canLocate() && !S.fix ? h.button('Use my location', { icon: 'location', attrs: 'data-wx-locate' }) : '';
    if (!first) return h.pageHead('Weather', '') + h.panel('Weather', '', h.empty('Set your home city, or use your location, to see your weather here.', h.button('Set home city', { variant: 'primary', attrs: 'data-wx-setup' }) + locateBtn), { status: 'off' });
    const D = S.day = dayLine(first), updated = new Date(S.at || Date.now()).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const lead = `<section class="wxs-act wxs-lead"><div class="wxs-kicker">${marker(first, 's16')}<span class="wxs-where"><b>${esc(first.city)}</b>, ${first.here ? 'where you are' : 'your home city'}</span>` +
      `<span class="num wxs-updated">Updated ${updated}</span><span class="wxs-acts">${locateBtn}${H.live ? h.button('Home city', { icon: 'home', attrs: 'data-wx-setup' }) : ''}</span></div>` +
      `<h1 class="wxs-h">${headline(D)}</h1><p class="wxs-cue">Drag the timeline under the sky to see any hour.</p>${skyStage(D)}` +
      `<div class="wxs-timeline"><div class="wxs-stakes">${stakes(D)}</div><input type="range" class="wxs-scrub" min="0" max="96" step="1" value="0" aria-label="Time in the next ${Math.round(D.span / 3600)} hours" aria-valuetext="${esc(frame(D, 0).aria)}"></div>` +
      `<div class="wxs-under"><span class="wxs-at num">Now</span><dl class="wxs-facts">${facts(first)}</dl></div></section>`;
    const days = first.days && first.days.length ? h.panel(`Next ${first.days.length} days`, esc(first.city), `<div class="wx-week">${week(first)}</div>`, { status: 'none', cls: 'wx-days' }) : '';
    return `<div class="wxs-page" style="${lightVars(skyPositions(first.lat, first.lon, Date.now()))}">${lead}</div><div class="stack wx-below">${days}${cityBoard(cities, first)}</div>`;
  }
  H.addViews('briefing', { weather: {
    live: true,
    render: page,
    mount(el) {
      let alive = true, unglobe = wireGlobe(el), more = 0;
      const paint = () => { if (!alive) return; unglobe(); el.innerHTML = page(); unglobe = wireGlobe(el); };
      const load = async () => {
        const g = gen;
        const fix = await where();
        try {
          const d = await near('/api/weather/cities', fix);
          if (g === gen) { S.fix = fix; S.data = d; S.error = null; S.at = Date.now(); }
        } catch (e) { if (g === gen) S.error = e.message; }
        clearTimeout(more);
        if (alive && S.data && S.data.pending) more = setTimeout(load, 15_000);   /* cities still loading behind OpenWeather's rate limit */
        paint();
      };
      reloads.add(load);
      if (H.live) load();
      const onClick = (e) => {
        if (e.target.closest('[data-wx-setup]')) return setupDialog();
        if (e.target.closest('[data-wx-edit]')) return citiesDialog();
        if (e.target.closest('[data-wx-locate]')) return useLocation();
        if (e.target.closest('[data-wx-retry]')) return load();
        const pick = e.target.closest('[data-wx-mode]');
        if (pick) { if (pick.getAttribute('aria-pressed') !== 'true') { try { localStorage.setItem(MODE, pick.dataset.wxMode); } catch {} paint(); el.querySelector(`[data-wx-mode="${pick.dataset.wxMode}"]`).focus(); } return; }
        const row = e.target.closest('[data-wx-city]');
        if (!row) return;
        const opening = row.getAttribute('aria-expanded') !== 'true', city = data().cities.find(c => place(c) === row.dataset.wxCity);
        el.querySelectorAll('.wx-open').forEach(n => n.remove());
        el.querySelectorAll('[data-wx-city]').forEach(b => b.setAttribute('aria-expanded', String(opening && b === row)));
        S.city = opening ? place(city) : null;
        if (!opening) return;
        row.insertAdjacentHTML('afterend', forecast(city, 'wx-open'));
        if (H.motion) H.motion.enter(row.nextElementSibling);
        row.scrollIntoView({ block: 'nearest' });
      };
      const onInput = (e) => { if (e.target.matches('.wxs-scrub')) paintSky(el, e.target.value / 96); };
      el.addEventListener('click', onClick);
      el.addEventListener('input', onInput);
      const clocks = setInterval(() => {
        el.querySelectorAll('[data-wx-clock]').forEach(n => { n.textContent = clock(nowIn(Number(n.dataset.wxClock))); });
        const scene = el.querySelector('.wx-scene');
        if (scene) updateSky(scene, Date.now());
      }, TICK);
      const refresh = H.live ? setInterval(load, REFRESH) : 0;
      return () => { alive = false; clearTimeout(more); unglobe(); reloads.delete(load); el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); clearInterval(clocks); clearInterval(refresh); };
    },
  } });

  /* ---------- Overview readout: a thermometer tape, the reading, and where it is, beside the clock ---------- */
  const MOCK = { city: 'Chicago', here: true, temp: 41, feels: 37, desc: 'Few clouds', low: 36, high: 48, humidity: 62, wind: 8 };
  function readout() {
    const w = H.live ? S.reading : MOCK;
    if (w === undefined) return `<span class="ov-wx ov-wx-wait" aria-hidden="true"><span class="sk"></span><span class="sk sk-thin"></span></span>`;
    if (!w) return '';   /* the clock stands alone until the brain can answer */
    if (w.need === 'setup') return '';   /* no key in .env: the Weather page says so; the Overview stays quiet */
    if (w.need) return `<button type="button" class="btn sm ov-wx-add" data-wx-setup>Set weather city</button>`;
    const fill = Math.round((w.temp - w.low) / Math.max(w.high - w.low, 1) * 100);
    return `<a class="ov-wx" href="#/briefing/weather"${h.ai(summary(w) + ' Open Weather for the forecast.', 'metric')} aria-label="${esc(w.desc)}, ${w.temp} degrees in ${esc(w.city)}, ${w.here ? 'where you are' : 'your home city'}. Open Weather.">` +
      `<span class="ov-tape" aria-hidden="true"><span class="ov-tape-l num"><span>${w.high}°</span><span>${w.low}°</span></span><span class="ov-tape-t"><i style="height:${fill}%"></i></span></span>` +
      `<span class="ov-wx-now"><b class="num">${w.temp}°</b><span class="ov-wx-at">${marker(w, 's14')}<span>${esc(w.city)}, ${esc(lower(w.desc))}</span></span></span></a>`;
  }
  H.weather = {
    slot: () => `<div class="ov-wx-slot">${readout()}</div>`,
    watch(el) {
      if (!H.live) return () => {};
      let alive = true;
      const load = async () => {
        const g = gen;
        const fix = await where();
        let w;
        try { w = await near('/api/weather', fix); } catch (e) { w = S.reading || null; }
        if (!alive || g !== gen) return;   /* left the page, or a newer home city or fix is already on its way */
        S.fix = fix; S.reading = w;
        const slot = el.querySelector('.ov-wx-slot');
        if (slot) slot.innerHTML = readout();
      };
      const onClick = (e) => { if (e.target.closest('[data-wx-setup]')) setupDialog(); };
      el.addEventListener('click', onClick);
      reloads.add(load);
      load();
      const t = setInterval(load, REFRESH);
      return () => { alive = false; reloads.delete(load); el.removeEventListener('click', onClick); clearInterval(t); };
    },
  };
})();
