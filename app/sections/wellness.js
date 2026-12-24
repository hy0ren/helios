/* Wellness pillar: the overview plus Health, Fitness, Appearance and Mental.
   Sample clock: Tuesday, October 20, 2026 at 9:52. Charts are plain HTML + one SVG polyline,
   so text stays crisp at any width; every mark has a hover/focus tooltip and a table twin. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc, ai = h.ai;

  /* ---------- utils ---------- */
  const pad2 = n => String(n).padStart(2, '0');
  const toMin = s => { const [a, b] = s.split(':').map(Number); return a * 60 + b; };
  const dur = m => `${Math.floor(m / 60)}h ${pad2(Math.round(m % 60))}m`;
  const href = sub => '#/pillars/' + encodeURIComponent(sub ? 'wellness:' + sub : 'wellness');
  const fmt = n => Number(n).toLocaleString('en-US');
  const NOW = toMin('9:52');
  const tip = (v, l) => ` data-tv="${esc(v)}" data-tl="${esc(l)}"`;

  /* ---------- sample data (agrees with the shared cast) ---------- */
  // Nights Oct 6 to Oct 19; b and w are minutes after 21:00
  const NIGHTS = [
    ['Tue', 6, '23:05', '6:45'], ['Wed', 7, '23:40', '6:50'], ['Thu', 8, '0:25', '6:50'], ['Fri', 9, '23:55', '7:30'],
    ['Sat', 10, '0:40', '8:05'], ['Sun', 11, '22:55', '6:45'], ['Mon', 12, '23:10', '6:45'], ['Tue', 13, '23:20', '6:50'],
    ['Wed', 14, '0:50', '6:55'], ['Thu', 15, '23:15', '6:45'], ['Fri', 16, '22:40', '5:55'], ['Sat', 17, '22:30', '7:20'],
    ['Sun', 18, '23:25', '6:50'], ['Mon', 19, '23:20', '6:52']
  ].map(([wd, d, bed, wake]) => {
    const b = (toMin(bed) - 1260 + 1440) % 1440, w = (toMin(wake) - 1260 + 1440) % 1440;
    return { wd, d, bed, wake, b, w, m: w - b };
  });
  const LAST = NIGHTS[NIGHTS.length - 1];
  const AVG = NIGHTS.reduce((s, n) => s + n.m, 0) / NIGHTS.length;
  const BED_MEAN = NIGHTS.reduce((s, n) => s + n.b, 0) / NIGHTS.length;
  const SPREAD = Math.round(Math.sqrt(NIGHTS.reduce((s, n) => s + (n.b - BED_MEAN) ** 2, 0) / NIGHTS.length));
  const BED_TARGET = toMin('23:15') - 1260;
  const ON_TIME = NIGHTS.filter(n => n.b <= BED_TARGET).length;
  const BED_AVG = (m => `${Math.floor(m / 60) % 24}:${pad2(m % 60)}`)(Math.round(BED_MEAN) + 1260);
  const LATE = NIGHTS.filter(n => n.b > BED_TARGET);
  const LATEST = LATE.reduce((a, n) => n.b > a.b ? n : a);
  const andList = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const SHORT = NIGHTS.reduce((a, n) => n.m < a.m ? n : a), LONG = NIGHTS.reduce((a, n) => n.m > a.m ? n : a);

  // 18-week marathon block, Aug 3 to Dec 6: [week of, planned mi, run mi | null, long run mi]
  const WEEKS = [
    ['Aug 3', 24, 24, 10], ['Aug 10', 26, 25, 11], ['Aug 17', 28, 28, 12], ['Aug 24', 22, 22, 10],
    ['Aug 31', 30, 31, 13], ['Sep 7', 32, 30, 14], ['Sep 14', 35, 35, 15], ['Sep 21', 28, 26, 12],
    ['Sep 28', 37, 37, 16], ['Oct 5', 40, 38, 16], ['Oct 12', 42, 42, 18], ['Oct 19', 44, 4, 19],
    ['Oct 26', 46, null, 20], ['Nov 2', 36, null, 14], ['Nov 9', 48, null, 20], ['Nov 16', 40, null, 16],
    ['Nov 23', 32, null, 12], ['Nov 30', 36, null, 26.2]
  ];
  const WK = 11;  // this week (Oct 19 to 25)
  const SESSIONS = [
    ['Mon', 19, 'Recovery run', '9:18/mi, easy and flat', 4, 'done'],
    ['Tue', 20, 'Easy run', 'River loop, 9:00 to 9:20/mi', 6, 'today'],
    ['Wed', 21, 'Tempo run', '4 mi at 8:05/mi, then 20 min strength', 7, 'plan'],
    ['Thu', 22, 'Easy run and swim', 'Then 1,800 yd easy at the rec pool', 5, 'plan'],
    ['Fri', 23, 'Rest', 'Mobility, 20 min', 0, 'plan'],
    ['Sat', 24, 'Long run', 'Last 3 mi at goal pace, 8:34/mi', 19, 'plan'],
    ['Sun', 25, 'Recovery and bike', '20 mi easy spin after', 3, 'plan']
  ];
  const TRI = H.data.collection('training', H.fixtures.training);
  const MACROS = [['Calories', 1240, 2900, 'kcal'], ['Protein', 64, 160, 'g'], ['Carbs', 172, 380, 'g'], ['Fat', 41, 85, 'g']];
  const MEALS = [
    ['7:20', 'Breakfast', 'Oats, whey and a banana', 42, true], ['9:30', 'Snack', 'Greek yogurt and berries', 22, true],
    ['12:15', 'Lunch', 'Chicken rice bowl', 45, false], ['16:45', 'Pre-run', 'Toast with honey', 4, false],
    ['19:30', 'Dinner', 'Salmon, potatoes and greens', 40, false], ['22:30', 'Before bed', 'Casein shake', 25, false]
  ];
  const SUPPS = [
    ['Creatine', '5 g', '7:20 with breakfast', true], ['Vitamin D', '2,000 IU', '7:20 with breakfast', true],
    ['Fish oil', '2 capsules', '7:20 with breakfast', true], ['Magnesium glycinate', '400 mg', '21:30, 24 capsules left', false]
  ];
  const AM = [
    ['Brush teeth, 2 min', 'Sensodyne Pronamel', 'Oral care', true], ['Tongue scraper', 'Stainless steel', 'Oral care', true],
    ['Cleanse', 'CeraVe hydrating cleanser', 'Skin', true], ['Vitamin C serum', '3 drops', 'Skin', true],
    ['Moisturize', 'Vanicream facial moisturizer', 'Skin', true], ['Sunscreen', 'Anthelios SPF 50, two fingers', 'Skin', true],
    ['Style hair', 'Matte clay, pea-sized', 'Hair', true]
  ];
  const PM = [
    ['Shower after the run', 'Body wash, lukewarm', 'Shower and body', false], ['Shampoo and condition', 'Tuesdays and Saturdays', 'Shower and body', false],
    ['Body lotion', 'Aveeno, on damp skin', 'Shower and body', false], ['Cleanse', 'CeraVe hydrating cleanser', 'Skin', false],
    ['Niacinamide serum', 'Retinol nights are Mon, Wed, Fri', 'Skin', false], ['Moisturize', 'Vanicream facial moisturizer', 'Skin', false],
    ['Floss', 'Before brushing', 'Oral care', false], ['Brush teeth, 2 min', 'Sensodyne Pronamel', 'Oral care', false]
  ];
  // 28 days ending Oct 19: current streak length plus earlier misses (days ago)
  // A routine counts only when every step is done, so each step miss is also a routine miss
  const STREAKS = [['Morning routine', 23, [26]], ['Night routine', 9, [16, 19]], ['Floss', 41, []], ['Sunscreen', 26, []], ['Body lotion', 9, [19]]];
  const daysAgo = i => { const d = new Date(2026, 9, 19 - i); return d.toLocaleString('en-US', { month: 'short' }) + ' ' + d.getDate(); };
  const streakNote = (len, miss) => { const m = (len < 28 ? [len] : []).concat(miss).sort((a, b) => b - a).map(daysAgo); return m.length ? 'Missed ' + andList(m) : 'No misses, your longest run this year'; };
  const SHELF = [
    ['La Roche-Posay Anthelios SPF 50', 'Sunscreen fluid', 'Mornings', 12, 'Oct 25', 5],
    ['Oral-B Glide floss', 'Dental floss, 40 m', 'Nights', 15, 'Nov 2', 13],
    ['Timeless 20% vitamin C serum', 'Antioxidant serum', 'Mornings', 22, 'Nov 4', 15],
    ['Sensodyne Pronamel', 'Enamel toothpaste', 'Morning and night', 30, 'Nov 12', 23],
    ['CeraVe hydrating cleanser', 'Gentle face wash', 'Morning and night', 35, 'Nov 18', 29],
    ['Cetaphil gentle body wash', 'Body wash', 'After the run', 40, 'Nov 24', 35],
    ['Vanicream facial moisturizer', 'Fragrance-free moisturizer', 'Morning and night', 48, 'Nov 30', 41],
    ['Kiehl’s amino acid conditioner', 'Conditioner', 'Tue and Sat nights', 45, 'Dec 9', 50],
    ['Niacinamide 10% serum', 'Oil and redness control', 'Off-retinol nights', 55, 'Dec 20', 61],
    ['Aveeno daily moisturizing lotion', 'Body lotion', 'After the shower', 70, 'Dec 28', 69],
    ['Matte styling clay', 'Hair clay, low shine', 'Mornings', 55, 'Jan 3', 75],
    ['Kiehl’s amino acid shampoo', 'Shampoo', 'Tue and Sat nights', 62, 'Jan 8', 80],
    ['Retinol 0.5% in squalane', 'Retinoid serum', 'Mon, Wed, Fri nights', 60, 'Jan 12', 84]
  ];
  const MOOD = [4, 4, 3, 4, 4, 5, 4, 3, 2, 3, 4, 5, 4, 4];  // Oct 7 to Oct 20
  const MOOD_W = ['', 'Low', 'Flat', 'Okay', 'Good', 'Great'];
  const MED = [10, 10, 0, 15, 10, 20, 10, 10, 0, 15, 10, 10, 12, 0];  // minutes, Oct 7 to Oct 20
  const DAYS14 = Array.from({ length: 14 }, (_, i) => 7 + i);
  const WD14 = ['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'];
  const STRESS = [
    ['Paper draft due Nov 15', 'With Dr. Ana Reyes. Results and discussion are still open.', 3, 'Oct 18'],
    ['Career fair prep at 13:30', 'The resume is due tonight, and the pitch isn’t practiced yet.', 2, 'Today'],
    ['Chris Novak wants times next week', 'Kestrel Partners recruiter. Not sure the role fits.', 2, 'Oct 19'],
    ['Thanksgiving plans', 'Mom and Dad want dates; the kitchen remodel runs into November.', 1, 'Oct 17']
  ];
  const STRESS_W = ['', 'Low', 'Medium', 'High'];

  /* ---------- chart kit: HTML columns, floating bars and lines on one shared frame ---------- */
  const yPos = (o, v) => {
    const f = (v - o.lo) / (o.hi - o.lo) * 100;
    return +(o.invert ? f : 100 - f).toFixed(2);
  };
  /* o: {lo, hi, invert, h, ticks: [[v, label]], ref: {v, label}, items: [{x, now}], label, noX, yw} */
  function frame(o, inner) {
    const gl = (o.ticks || []).map(([v, l]) => `<i class="wl-gl" style="top:${yPos(o, v)}%"><span class="num">${l}</span></i>`).join('');
    const ref = o.ref ? `<i class="wl-ref${o.ref.gutter ? ' gutter' : ''}${o.ref.left ? ' left' : ''}" style="top:${yPos(o, o.ref.v)}%"><span>${o.ref.label}</span></i>` : '';
    const xs = o.noX ? '' : `<div class="wl-xax num" aria-hidden="true">${o.items.map(it => `<span${it.now ? ' class="now"' : ''}>${it.x}</span>`).join('')}</div>`;
    return `<figure class="wl-fig${o.ticks && o.ticks.length ? '' : ' no-y'}" style="--n:${o.items.length};--ph:${o.h || 160}px" role="group" aria-label="${esc(o.label || '')}">` +
      `<div class="wl-plot">${gl}${ref}${inner}</div>${xs}</figure>`;
  }
  /* items: {x, v, from?, plan?, tone?, lab?, tv, tl, ai, kind, now} */
  function bars(o) {
    const cols = o.items.map(it => {
      let m = '';
      if (it.plan != null) {
        const t = yPos(o, it.plan), b = yPos(o, o.lo);
        m += `<b class="wl-b plan" style="top:${t}%;height:${(b - t).toFixed(2)}%"></b>`;
      }
      let top = null;
      if (it.v != null && it.v !== it.from) {
        const a = yPos(o, it.from != null ? it.from : o.lo), c = yPos(o, it.v);
        top = Math.min(a, c);
        m += `<b class="wl-b${it.from != null ? ' float' : ''}${it.tone ? ' ' + it.tone : ''}" style="top:${top}%;height:${Math.abs(a - c).toFixed(2)}%"></b>`;
      }
      const labTop = it.plan != null && (top == null || yPos(o, it.plan) < top) ? yPos(o, it.plan) : top;
      if (it.lab && labTop != null) m += `<span class="wl-lab num" style="top:${labTop}%">${it.lab}</span>`;
      return `<div class="wl-c" tabindex="0"${tip(it.tv, it.tl)}${ai(it.ai, it.kind || 'metric')}>${m}</div>`;
    }).join('');
    return frame(o, `<div class="wl-cols">${cols}</div>`);
  }
  /* series: [{pts: [[i, v]], cls: '' | 'plan'}]; marks: [{i, v, cls, lab}]; items carry the per-column tooltips */
  function lines(o, series, marks) {
    const n = o.items.length, X = i => +((i + .5) / n * 100).toFixed(2);
    const svg = `<svg class="wl-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">` +
      series.map(s => `<polyline class="${s.cls || ''}" points="${s.pts.map(([i, v]) => `${X(i)},${yPos(o, v)}`).join(' ')}"/>`).join('') + `</svg>`;
    const dots = (marks || []).map(d => `<i class="wl-pt${d.cls ? ' ' + d.cls : ''}" style="left:${X(d.i)}%;top:${yPos(o, d.v)}%"></i>` +
      (d.lab ? `<span class="wl-plab num${d.below ? ' below' : ''}" style="left:${X(d.i)}%;top:${yPos(o, d.v)}%">${d.lab}</span>` : '')).join('');
    const cols = o.items.map(it => `<div class="wl-c ln" tabindex="0"${tip(it.tv, it.tl)}${ai(it.ai, it.kind || 'metric')}></div>`).join('');
    return frame(o, `${svg}${dots}<div class="wl-cols">${cols}</div>`);
  }
  /* a display whose body can flip between the chart and its table twin */
  function viz(chartHtml, head, rows, legend) {
    return `<div class="wl-viz" data-view="chart"><div class="wl-viz-chart">${chartHtml}${legend ? `<div class="wl-legend">${legend}</div>` : ''}</div>` +
      `<div class="wl-viz-table" hidden><table class="table"><thead><tr>${head.map((c, i) => `<th${i ? ' class="r"' : ''}>${c}</th>`).join('')}</tr></thead>` +
      `<tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${i ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
  }
  const flip = `<div class="seg" role="group" aria-label="Show as"><button type="button" aria-pressed="true" data-wl-view="chart">Chart</button><button type="button" aria-pressed="false" data-wl-view="table">Table</button></div>`;
  const swatch = (cls, label) => `<span><i class="sw ${cls}" aria-hidden="true"></i>${label}</span>`;

  /* a daily total as a plain line, value over goal; no bar, since one instrument per page */
  const mline = (name, v, max, unit, aiDesc) =>
    `<div class="wl-mrow" tabindex="0"${ai(aiDesc, 'metric')}><div class="wl-mtop"><span>${name}</span><span class="num"><b>${fmt(v)}</b> of ${fmt(max)} ${unit}</span></div></div>`;

  /* checklist rows with a second line, built on the shell's .check markup; a group change starts a small sub-head */
  function checks(list, kind) {
    return `<div class="checklist wl-checks" data-wl-count>` + list.map(([t, meta, group, done], i) =>
      (group && group !== (list[i - 1] || [])[2] ? `<div class="wl-group">${group}</div>` : '') +
      `<label class="check"${ai(`${t}\n${kind}: ${meta}${group ? ', ' + group.toLowerCase() : ''}`, kind === 'Supplement' ? 'product' : '')}><input type="checkbox"${done ? ' checked' : ''}><span class="check-box">${h.icon('check')}</span>` +
      `<span class="check-text">${t}<span class="wl-cmeta">${meta}</span></span></label>`).join('') + `</div>`;
  }
  const countOf = list => list.filter(r => r[3]).length;

  /* ---------- pieces ---------- */
  function sleepChart(h_) {
    const o = {
      lo: 30, hi: 690, invert: true, h: h_ || 220, label: 'Sleep window for the last 14 nights, bedtime to wake time',
      ticks: [[60, '22:00'], [180, '0:00'], [300, '2:00'], [420, '4:00'], [540, '6:00'], [660, '8:00']],
      ref: { v: BED_TARGET, label: '' },
      items: NIGHTS.map((n, i) => ({
        x: i === 0 ? 'Oct ' + n.d : n.d, now: n === LAST, from: n.b, v: n.w, tone: n === LAST ? 'now' : '',
        lab: (n === LAST || n === SHORT || n === LONG) ? dur(n.m) : '',
        tv: dur(n.m), tl: `${n.wd}, Oct ${n.d}: ${n.bed} to ${n.wake}`,
        ai: `Sleep, night of ${n.wd} Oct ${n.d}\n${dur(n.m)} asleep, ${n.bed} to ${n.wake}.`
      }))
    };
    return viz(bars(o), ['Night', 'Bedtime', 'Wake', 'Asleep'],
      NIGHTS.map(n => [`${n.wd}, Oct ${n.d}`, n.bed, n.wake, dur(n.m)]),
      swatch('', 'Asleep, bedtime at the top') + swatch('now', 'Last night') + swatch('line ref', 'In bed by 23:15') + `<span class="wl-lnote">${ON_TIME} of 14 nights on time</span>`);
  }
  function mileageChart() {
    const o = {
      lo: 0, hi: 56, h: 188, label: 'Weekly mileage for the 18-week marathon block',
      ticks: [[0, '0'], [10, '10'], [20, '20'], [30, '30'], [40, '40'], [50, '50']],
      items: WEEKS.map(([wk, plan, run], i) => {
        const future = run == null, cur = i === WK;
        return {
          x: i === 17 ? 'Race' : i + 1, now: cur, v: future ? null : run, plan: (future || cur) ? plan : null, tone: cur ? 'now' : '',
          lab: cur ? `${run} of ${plan}` : i === 14 ? `Peak ${plan}` : i === 10 ? String(run) : '',
          tv: future ? `${plan} mi planned` : cur ? `${run} of ${plan} mi` : `${run} mi`,
          tl: `Week ${i + 1}, from ${wk}${future ? '' : cur ? ', this week' : `, planned ${plan}`}`,
          ai: `Marathon block week ${i + 1}, week of ${wk}\n${future ? `${plan} mi planned` : cur ? `${run} of ${plan} mi so far` : `${run} mi run of ${plan} planned`}.`
        };
      })
    };
    return viz(bars(o), ['Week', 'Week of', 'Planned', 'Run'],
      WEEKS.map(([wk, plan, run], i) => [i + 1, wk, `${plan} mi`, run == null ? '' : `${run} mi`]),
      swatch('', 'Run') + swatch('now', 'This week') + swatch('plan', 'Planned') + `<span class="wl-lnote">Weeks 4, 8 and 14 are cutbacks; the taper starts Nov 16.</span>`);
  }
  function moodChart() {
    const o = {
      lo: .6, hi: 5.4, h: 176, label: 'Mood check-ins for the last 14 days',
      ticks: [1, 2, 3, 4, 5].map(v => [v, MOOD_W[v]]),
      items: MOOD.map((m, i) => ({
        x: DAYS14[i], now: i === 13, tv: MOOD_W[m], tl: `${WD14[i]}, Oct ${DAYS14[i]}`,
        ai: `Mood check-in, ${WD14[i]} Oct ${DAYS14[i]}\n${MOOD_W[m]}, ${m} of 5.`
      }))
    };
    const pts = MOOD.map((m, i) => [i, m]);
    const marks = pts.map(([i, v]) => ({ i, v, cls: i === 13 ? 'hi' : '', lab: i === 8 ? 'Oct 15' : '', below: true }));
    return viz(lines(o, [{ pts }], marks), ['Day', 'Mood'], MOOD.map((m, i) => [`${WD14[i]}, Oct ${DAYS14[i]}`, `${MOOD_W[m]} (${m})`]));
  }
  function medTable() {
    const rows = MED.map((m, i) => ({ m, i })).slice(7).reverse();
    return `<table class="table wl-medt"><thead><tr><th>Day</th><th class="r">Minutes</th></tr></thead><tbody>` +
      rows.map(({ m, i }) => `<tr tabindex="0"${ai(`Meditation, ${WD14[i]} Oct ${DAYS14[i]}\n${i === 13 ? '10 min planned at 12:40' : m ? m + ' min' : 'No session'}.`, 'metric')}><td>${WD14[i]}, Oct ${DAYS14[i]}${i === 13 ? ', planned' : ''}</td><td class="r num">${i === 13 ? '10 planned' : m ? m + ' min' : 'None'}</td></tr>`).join('') +
      `</tbody></table>`;
  }

  /* the overview's day line: a 24-hour ruler with what the body did and what's planned.
     Anything under 30 minutes is a pin (stem plus cap), not a box; filled caps are done. */
  const LANES = [['Body', 'body'], ['Intake', 'intake'], ['Mind and care', 'mind'], ['Calendar', 'cal']];
  const BLOCKS = [
    { lane: 'body', s: '0:00', e: LAST.wake, tone: 'sleep', lab: `Slept ${dur(LAST.m)}`, cont: true, tv: dur(LAST.m), tl: `Asleep ${LAST.bed} to ${LAST.wake}`, ai: `Sleep last night\n${dur(LAST.m)}, ${LAST.bed} to ${LAST.wake}. Resting heart rate 48.`, kind: 'metric' },
    { lane: 'mind', s: '7:40', pin: 'done', lab: 'Mood', side: 'r', tv: 'Good', tl: 'Mood check-in at 7:40', ai: 'Mood check-in\nGood (4 of 5), logged at 7:40.', kind: 'metric' },
    { lane: 'mind', s: '12:40', pin: 'plan', lab: 'Meditation', side: 'r', tv: 'Meditation', tl: '12:40, 10 min planned', ai: 'Meditation, 10 min\nPlanned at 12:40.', kind: 'event' },
    { lane: 'body', s: '18:00', e: '19:00', tone: 'plan', tv: 'Easy run, 6 mi', lab: 'Run, 6 mi', side: 'r', tl: '18:00 on the River loop', ai: 'Easy run, 6 mi\n18:00 on the River loop, 9:00 to 9:20/mi.', kind: 'event' },
    { lane: 'body', s: '23:15', pin: 'plan', lab: 'Bed', side: 'r', tv: 'Bed by 23:15', tl: 'Goal 7h 30m asleep', ai: 'Bedtime goal\nIn bed by 23:15.', kind: 'event' },
    { lane: 'mind', s: '7:05', pin: 'done', lab: 'Morning routine', side: 'l', tv: 'Done', tl: 'Morning routine, 7:05 to 7:14', ai: 'Morning routine\nDone 7:05 to 7:14, 7 of 7 steps.', kind: 'note' },
    { lane: 'cal', s: '10:00', e: '11:30', tone: 'cal', tv: 'Research sync', lab: 'Lab', side: 'r', tl: '10:00 to 11:30 with Dr. Ana Reyes, Lab 214', ai: 'Research sync with Dr. Ana Reyes\n10:00 to 11:30 in Lab 214.', kind: 'event' },
    { lane: 'cal', s: '13:30', e: '15:00', tone: 'cal', tv: 'Career fair prep', lab: 'Career fair prep', side: 'r', tl: '13:30 to 15:00 on Zoom', ai: 'Career fair prep\n13:30 to 15:00 on Zoom.', kind: 'event' },
    { lane: 'mind', s: '22:45', pin: 'plan', lab: 'Night routine', side: 'l', tv: 'Night routine', tl: '22:45, 8 steps', ai: 'Night routine\nStarts 22:45, 8 steps.', kind: 'note' }
  ];
  const MARKS = [
    ['7:20', true, 'Breakfast, creatine, vitamin D, fish oil', '42 g protein'],
    ['9:30', true, 'Greek yogurt', '22 g protein'], ['12:15', false, 'Lunch', 'Aim for 45 g protein', 'Lunch'],
    ['16:45', false, 'Pre-run toast', 'Light carbs'], ['19:30', false, 'Dinner', '40 g protein'],
    ['21:30', false, 'Magnesium glycinate', '400 mg'], ['22:30', false, 'Casein shake', '25 g protein']
  ];
  function dayLine() {
    const X = m => +(m / 1440 * 100).toFixed(3);
    const lane = id => {
      const bl = BLOCKS.filter(b => b.lane === id).map(b => {
        const s = toMin(b.s), lab = b.lab ? `<span>${b.lab}</span>` : '', side = b.side ? ' lab-' + b.side : '';
        if (b.pin) return `<div class="wl-pin ${b.pin}${side}" tabindex="0" style="left:${X(s)}%"${tip(b.tv, b.tl)}${ai(b.ai, b.kind)}>${lab}</div>`;
        const e = toMin(b.e);
        return `<div class="wl-blk ${b.tone}${side}${b.cont ? ' cont-l' : ''}" tabindex="0" style="left:${X(s)}%;width:${(X(e) - X(s)).toFixed(3)}%"${tip(b.tv, b.tl)}${ai(b.ai, b.kind)}>${lab}</div>`;
      }).join('');
      const next = MARKS.find(m => !m[1]);
      const mk = id !== 'intake' ? '' : MARKS.map(m => { const [t, done, l, s, short] = m;
        return `<div class="wl-mk${done ? ' done' : ''}${m === next ? ' lab-r' : ''}" tabindex="0" style="left:${X(toMin(t))}%"${tip(l, `${t}, ${s}${done ? '' : ', planned'}`)}${ai(`${l}\n${t}, ${s}${done ? ', done' : ', planned'}.`, done ? 'metric' : 'event')}>${m === next ? `<span class="num">${short} ${t}</span>` : ''}</div>`; }).join('');
      return bl + mk;
    };
    let ticks = '';
    for (let i = 0; i <= 24; i++) ticks += `<i class="${i % 3 ? '' : 'mj'}" style="left:${X(i * 60)}%">${i % 3 || i === 24 ? '' : `<span class="num">${i}:00</span>`}</i>`;
    const next = [['12:15', 'Lunch', 'Aim for 45 g protein'], ['18:00', 'Easy run, 6 mi', 'River loop'], ['21:30', 'Magnesium glycinate', 'Evening check-in'], ['23:15', 'Bed', 'Up at 6:45 for 7h 30m']];
    const protein = MEALS.filter(m => m[4]).reduce((a, m) => a + m[3], 0);
    const end = { intake: `<b>${protein}</b> of 160 g` };
    return `<div class="wl-day">` +
      `<div class="wl-lanes">${LANES.map(([l, id]) => `<div class="wl-lane"><span class="wl-ll">${l}</span><div class="wl-track" data-lane="${id}">${lane(id)}</div><span class="wl-le num">${end[id] || ''}</span></div>`).join('')}` +
      `<div class="wl-now" style="--x:${X(NOW)}" aria-hidden="true"><span class="num">9:52</span></div></div>` +
      `<div class="wl-ruler" aria-hidden="true">${ticks}</div>` +
      `<div class="wl-legend">${swatch('sleep', 'Asleep')}${swatch('cal', 'Calendar')}${swatch('plan', 'Planned run')}` +
      `<span><i class="sw dot" aria-hidden="true"></i>Meal or supplement</span><span><i class="sw pinsw" aria-hidden="true"></i>Routine or check-in</span>` +
      `<span class="wl-lnote">Filled marks are done</span></div>` +
      `<div class="wl-next">${next.map(([t, l, s]) => `<div class="ev" tabindex="0"${ai(`${l}\nToday at ${t}. ${s}.`, 'event')}><time>${t}</time><div><div class="t">${l}</div><div class="s">${s}</div></div></div>`).join('')}</div></div>`;
  }

  /* ---------- pages ---------- */
  const askBtn = (label, q, title) => h.button(label, { variant: 'ghost', attrs: `data-wl-ask="${esc(q)}" data-wl-title="${esc(title || '')}"` });

  function overview() {
    const weekRun = WEEKS[WK][2], weekPlan = WEEKS[WK][1];
    const protein = MEALS.filter(m => m[4]).reduce((s, m) => s + m[3], 0);

    const sleep = h.panel('Sleep', 'Last night', `<div class="wl-sleep">
        <div class="wl-hero" tabindex="0"${ai(`Last night's sleep\n${dur(LAST.m)}, ${LAST.bed} to ${LAST.wake}. 14-night average ${dur(AVG)}.`, 'metric')}>
          <div class="wl-big num">${Math.floor(LAST.m / 60)}<small>h</small> ${pad2(LAST.m % 60)}<small>m</small></div>
          <div class="wl-hsub">${LAST.bed} to ${LAST.wake}</div></div>
        <div class="wl-readouts">
          <div class="wl-ro" tabindex="0"${ai('Resting heart rate\n48 bpm this morning, 30-day average 51.', 'metric')}><span>Resting HR</span><b class="num">48<small> bpm</small></b></div>
          <div class="wl-ro" tabindex="0"${ai('Heart rate variability\n72 ms this morning, 30-day average 65.', 'metric')}><span>HRV</span><b class="num">72<small> ms</small></b></div>
          <div class="wl-ro" tabindex="0"${ai(`14-night sleep average\n${dur(AVG)}; in bed by 23:15 on ${ON_TIME} of 14 nights.`, 'metric')}><span>14-night avg</span><b class="num">${dur(AVG)}</b><em>In bed by 23:15<br>${ON_TIME} of 14 nights</em></div>
        </div></div>`,
      { cls: 'c-6', foot: `Goal is 7h 30m. <a href="${href('Health')}">Open sleep and heart</a>` });

    const needs = h.panel('Needs you', '2 waiting', `
      <div class="item" tabindex="0"${ai('Reorder sunscreen\nLa Roche-Posay Anthelios SPF 50, about 5 days left. Runs out Oct 25.', 'product')}>
        <div class="t">Reorder sunscreen</div>
        <div class="act"><span class="s">Runs out <span class="nw">Oct 25</span></span>${h.button('Reorder', { variant: 'primary', attrs: 'data-wl-reorder="Anthelios SPF 50"' })}</div></div>
      <div class="item" tabindex="0"${ai('Book a dental cleaning\nLast cleaning Apr 14; the six-month cleaning is due this month.', 'event')}>
        <div class="t">Book a dental cleaning</div>
        <div class="act"><span class="s">Last one <span class="nw">Apr 14</span></span>${h.button('Find a time', { variant: 'secondary', attrs: 'data-wl-ask="Find a dental cleaning slot in the next two weeks that avoids my runs and classes." data-wl-title="Dental cleaning"' })}</div></div>
      <div class="item" tabindex="0"${ai('Physio check, left Achilles\nThu Oct 29 at 16:15, Riverside Physio. Booked.', 'event')}>
        <div class="t">Physio check, left Achilles</div>
        <div class="s">Booked for Thu Oct 29 at 16:15</div></div>`,
      { status: 'you', cls: 'c-6' });

    const training = h.panel(`<a href="${href('Fitness')}">Training</a>`, `Week ${WK + 1} of 18`, `
      <div class="wl-wk" tabindex="0"${ai(`Marathon block, week ${WK + 1} of 18\n${weekRun} of ${weekPlan} mi this week. Marathon Sun Dec 6, goal under 3:45.`, 'metric')}>
        <div class="wl-wkro"><b class="num">${weekRun}</b><span class="num">of ${weekPlan} mi</span></div>
        <div class="wl-wkmeta">Tonight adds 6 mi</div></div>
      <div class="ev" tabindex="0"${ai('Easy run, 6 mi\nToday at 18:00 on the River loop, 9:00 to 9:20/mi.', 'event')}><time>18:00</time><div><div class="t">Easy run, 6 mi</div><div class="s">River loop, 9:00 to 9:20/mi</div></div></div>
      <div class="ev" tabindex="0"${ai('Long run, 19 mi\nSat Oct 24, last 3 mi at goal pace 8:34/mi.', 'event')}><time>Sat</time><div><div class="t">Long run, 19 mi</div><div class="s">Last 3 at goal pace</div></div></div>`,
      { status: 'run', cls: 'c-4', foot: `Marathon in <b>47 days</b>, goal under 3:45` });

    const intake = h.panel(`<a href="${href('Health')}">Intake</a>`, 'So far today', `
      ${mline('Protein', protein, 160, 'g', `Protein today\n${protein} of 160 g. Lunch should add about 45 g.`)}
      ${mline('Water', 1.6, 3.5, 'L', 'Water today\n1.6 of 3.5 L. Run day, add 0.5 L after.')}
      <div class="wl-supp" tabindex="0"${ai('Supplements today\nCreatine, vitamin D and fish oil taken at 7:20. Magnesium glycinate at 21:30.', 'metric')}>
        <div class="wl-mtop"><span>Supplements</span><span class="num"><b>3</b> of 4</span></div>
        <div class="s">Magnesium glycinate at 21:30</div></div>`,
      { cls: 'c-4' });

    const crow = (sub, done, title, meta, trail, aiDesc, kind) =>
      `<a class="row" href="${href(sub)}"${ai(aiDesc, kind)}><span class="row-lead"><i class="dot ${done ? 'ok' : 'off'}" aria-label="${done ? 'Done' : 'Not yet'}"></i></span><span class="row-main"><span class="row-title">${title}</span><span class="row-meta">${meta}</span></span><span class="row-trail">${trail}</span></a>`;
    const care = h.panel('Routines and mind', '2 of 4 done', `<div class="rows wl-care">
      ${crow('Appearance', true, 'Morning routine', '23-day streak', '7 of 7', 'Morning routine\nDone 7:05 to 7:14, 7 of 7 steps. Streak 23 days.', 'note')}
      ${crow('Appearance', false, 'Night routine', 'Starts at 22:45', '0 of 8', 'Night routine\nStarts 22:45, 8 steps. Streak 9 days.', 'note')}
      ${crow('Mental', true, 'Mood', 'Good, at 7:40', '4 of 5', 'Mood check-in\nGood (4 of 5), logged at 7:40.', 'metric')}
      ${crow('Mental', false, 'Meditation', '10 min at 12:40', '12 of 70 min', 'Meditation\n10 min planned at 12:40. 12 of 70 min this week.', 'metric')}
    </div>`, { cls: 'c-4' });

    return h.pageHead('Wellness', 'Recovered and on plan. Easy 6 tonight, bed by 23:15.',
      h.button('Log a check-in', { attrs: `data-wl-go="Mental"` }) + askBtn('Ask Helios to plan tomorrow', 'Plan tomorrow around the tempo run, protein and bed by 23:15.', 'Tomorrow')) +
      `<div class="wl-grid">` +
      h.panel('Today', 'As of 9:52', dayLine(), { cls: 'c-12' }) +
      sleep + needs + training + intake + care +
      `</div>`;
  }

  function health() {
    const stats = `<div class="wl-sstats">
      <div class="wl-hero" tabindex="0"${ai(`Last night's sleep\n${dur(LAST.m)}, ${LAST.bed} to ${LAST.wake}.`, 'metric')}>
        <div class="wl-hl">Last night</div><div class="wl-big num">${Math.floor(LAST.m / 60)}<small>h</small> ${pad2(LAST.m % 60)}<small>m</small></div><div class="wl-hsub">${LAST.bed} to ${LAST.wake}</div></div>
      <div class="wl-ro" tabindex="0"${ai(`14-night sleep average\n${dur(AVG)} against a 7h 30m goal.`, 'metric')}><span>14-night average</span><b class="num">${dur(AVG)}</b><em>Goal 7h 30m</em></div>
      <div class="wl-ro" tabindex="0"${ai(`Bedtime consistency\nBedtime varies by about ${SPREAD} minutes either way; average ${BED_AVG}.`, 'metric')}><span>Bedtime spread</span><b class="num">±${SPREAD}<small> min</small></b><em>Average ${BED_AVG}</em></div>
      <div class="wl-ro" tabindex="0"${ai(`Nights in bed by 23:15\n${ON_TIME} of the last 14. Late on ${LATE.length}: ${andList(LATE.map(n => 'Oct ' + n.d))}, including the last 2. Latest was ${LATEST.bed} on Oct ${LATEST.d}.`, 'metric')}><span>In bed by 23:15</span><b class="num">${ON_TIME}<small> of 14</small></b><em>Latest: Oct ${LATEST.d}, ${LATEST.bed}</em></div></div>`;

    const sleep = h.panel('Sleep', 'Last 14 nights', `<div class="wl-sleepwide">${stats}<div class="wl-sleepchart">${sleepChart(232)}</div></div>`,
      { cls: 'c-12', head: flip, foot: `Your two shortest nights followed late lab work. ${h.token('Ask Helios why', { ai: 'Short sleep on Oct 8 and Oct 14\nBoth followed late nights in the lab before deadlines.', kind: 'metric' })}` });

    const heart = h.panel('Body readings', 'This morning', `
      <div class="mk wl-hk" tabindex="0"${ai('Resting heart rate\n48 bpm this morning, down from a 30-day average of 51. Lowest since August.', 'metric')}><div class="n">Resting heart rate<b>48<small> bpm</small></b></div><span class="delta up">−3 vs avg</span></div>
      <div class="mk wl-hk" tabindex="0"${ai('Heart rate variability\n72 ms this morning, above a 30-day average of 65.', 'metric')}><div class="n">Heart rate variability<b>72<small> ms</small></b></div><span class="delta up">+7 vs avg</span></div>
      <div class="mk wl-hk" tabindex="0"${ai('Weight\n168.4 lb this morning, flat over 14 days.', 'metric')}><div class="n">Weight<b>168.4<small> lb</small></b></div><span class="delta flat">Flat</span></div>
      <div class="mk wl-hk" tabindex="0"${ai('VO2 max\n54 ml/kg/min, the watch estimate. Up 1 since September.', 'metric')}><div class="n">VO2 max<b>54<small> ml/kg/min</small></b></div><span class="delta up">+1 since Sep</span></div>
      <div class="mk wl-hk" tabindex="0"${ai('Breathing rate asleep\n13.8 breaths a minute last night, steady for 14 nights.', 'metric')}><div class="n">Breathing rate asleep<b>13.8<small> breaths/min</small></b></div><span class="delta flat">Steady</span></div>`,
      { cls: 'c-4', foot: '14 days; dashed line is your 30-day average' });

    const supps = SUPPS.map(([n, dose, when, done]) => [n, `${dose}, ${when}`, '', done]);
    const protein = MEALS.filter(m => m[4]).reduce((s, m) => s + m[3], 0);
    const intake = h.panel('Intake', `<span data-wl-out>${countOf(supps)} of ${supps.length}</span> supplements`, `
      ${checks(supps, 'Supplement')}
      <div class="wl-msplit">
        ${mline('Protein', protein, 160, 'g', `Protein today\n${protein} of 160 g so far. Planned meals add about 114 g.`)}
        ${mline('Water', 1.6, 3.5, 'L', 'Water today\n1.6 of 3.5 L. Run day, so add 0.5 L after the run.')}
      </div>`,
      { cls: 'c-4', foot: `Magnesium has <b>24 capsules</b> left, about 3 weeks` });

    const appt = (d, t, s, aiDesc, extra) => `<div class="ev" tabindex="0"${ai(aiDesc, 'event')}><time>${d}</time><div><div class="t">${t}</div><div class="s">${s}</div>${extra || ''}</div></div>`;
    const checkups = h.panel('Checkups', '1 to book', `
      <div class="wl-appts">
      ${appt('Due', 'Dental cleaning', 'Last one Apr 14. No visit booked.', 'Dental cleaning\nSix-month cleaning is due; last one Apr 14. Not booked yet.',
        `<div class="wl-apact">${h.button('Find a time', { variant: 'secondary', size: 'sm', attrs: 'data-wl-ask="Find a dental cleaning slot in the next two weeks that avoids my runs and classes." data-wl-title="Dental cleaning"' })}</div>`)}
      ${appt('Oct 29', 'Physio check, left Achilles', 'Thu 16:15, Riverside Physio', 'Physio check, left Achilles\nThu Oct 29 at 16:15, Riverside Physio. Tightness after the 18-mile run.')}
      ${appt('Nov 12', 'Annual physical and blood work', 'Thu 9:30, campus health. Fast from midnight.', 'Annual physical and blood work\nThu Nov 12 at 9:30, campus health center. Recheck vitamin D (34 ng/mL in March).')}
      ${appt('Jan 4', 'Eye exam', 'Reminder set, nothing booked', 'Eye exam\nReminder set for Mon Jan 4, 2027.')}
      ${appt('Oct 2', 'Flu shot', 'Done at the campus pharmacy', 'Flu shot\nDone Oct 2 at the campus pharmacy.')}
      </div>`,
      { status: 'you', cls: 'c-4' });

    return h.pageHead('Health', `${dur(LAST.m)} of sleep. Resting heart rate 48, your lowest since August.`,
      askBtn('Ask Helios about my sleep', 'What is driving my sleep this month, and what should I change this week?', 'Sleep')) +
      `<div class="wl-grid">${sleep}${heart}${intake}${checkups}</div>`;
  }

  function fitness() {
    const run = WEEKS[WK][2], plan = WEEKS[WK][1];
    const count = `<div class="wl-count" tabindex="0"${ai('Marathon, Sun Dec 6\n47 days away. Goal under 3:45, or 8:34/mi. Long run is up to 18 mi.', 'event')}>
      <b class="num">47</b><span>days to the marathon<br>Sun, Dec 6, goal under 3:45</span></div>`;

    const mileage = h.panel('Weekly mileage', `Week ${WK + 1} of 18`, mileageChart(), { status: 'run', cls: 'c-12', head: flip, foot: 'Long runs peak at 20 mi in weeks 13 and 15, then taper. The race is 26.2 mi on Dec 6.' });

    const sess = SESSIONS.map(([wd, d, t, s, mi, st]) =>
      `<div class="wl-sess${st === 'today' ? ' today' : ''}${st === 'done' ? ' done' : ''}" tabindex="0"${ai(`${t}${mi ? ', ' + mi + ' mi' : ''}\n${wd} Oct ${d}. ${s}.`, 'event')}>
        <div class="wl-sd"><span>${wd}</span><b class="num">${d}</b></div>
        <div class="wl-sm"><div class="t">${t}</div><div class="s">${s}</div></div>
        <div class="wl-st"><b class="num">${mi ? mi + '<small> mi</small>' : ''}</b>${st === 'done' ? h.pill('Done', 'done') : st === 'today' ? h.pill('Tonight', 'run') : ''}</div></div>`).join('');
    const week = h.panel('This week', `${run} of ${plan} mi`, `<div class="wl-sessions">${sess}</div>`,
      { status: 'run', cls: 'c-7', foot: `Goal pace <b>8:34/mi</b> for a sub-3:45 finish` });


    const tri = h.panel('Triathlon base', 'Sprint, Sun Apr 25', `<div class="wl-tri">` + TRI.map(t => {
      return `<div class="wl-trow" tabindex="0"${ai(`${t.k} base\n${fmt(t.now)} of ${fmt(t.plan)} ${t.unit} this week. ${t.note}. Race leg ${t.race}.`, 'metric')}>
        <div class="wl-tn"><b>${t.k}</b><span>${t.note}</span></div>
        <div class="wl-tv num"><b>${fmt(t.now)} of ${fmt(t.plan)} ${t.unit}</b><span>${t.next}</span></div>
        </div>`;
    }).join('') + `</div>`, { cls: 'c-5 wl-trip', foot: 'Base phase until the marathon, then two swims a week' });

    const macros = h.panel('Diet and macros', 'Run day, 2,900 kcal', `<div class="wl-macros">
      <div class="wl-mlist">${MACROS.map(([n, v, max, u]) => mline(n, v, max, u, `${n} today\n${fmt(v)} of ${fmt(max)} ${u} on a run-day target.`)).join('')}</div>
      <div class="wl-meals">${MEALS.map(([t, n, d, p, done]) => `<div class="ev${done ? ' wl-past' : ''}" tabindex="0"${ai(`${n}, ${t}\n${d}, ${p} g protein${done ? ', eaten' : ', planned'}.`, 'event')}><time>${t}</time><div><div class="t">${n}<span class="wl-p num">${p} g protein</span></div><div class="s">${d}</div></div></div>`).join('')}</div>
      </div>`, { cls: 'c-12 wl-macp', foot: `Planned meals reach <b>178 g</b> of protein. Carb up Friday for the long run.` });

    return h.pageHead('Fitness', `Week ${WK + 1} of 18. ${run} of ${plan} miles done; easy 6 on the River loop tonight.`, count) +
      `<div class="wl-grid">${mileage}${week}${tri}${macros}</div>`;
  }

  function appearance() {
    const routine = (title, list, meta, aiDesc, foot, status) => h.panel(title, `<span data-wl-out>${countOf(list)} of ${list.length}</span> ${meta}`,
      checks(list, title), { cls: 'c-4', ai: aiDesc, kind: 'note', foot, status });
    const am = routine('Morning routine', AM, 'done', 'Morning routine\n7 steps: oral care, skin care with SPF 50, hair. Done 7:05 to 7:14 today.', 'Done 7:05 to 7:14', 'ok');
    const pm = routine('Night routine', PM, 'done', 'Night routine\n8 steps: shower, hair wash night, body lotion, skin care, floss and brush. Starts 22:45.', 'Starts at <b>22:45</b>, after the run and dinner', 'off');

    const strip = (len, misses) => {
      let s = '';
      for (let i = 27; i >= 0; i--) { const miss = i === len || misses.includes(i); s += `<i${miss ? ' class="x"' : ''}></i>`; }
      return `<div class="strip wl-strip" aria-hidden="true">${s}</div>`;
    };
    const streaks = h.panel('Streaks', 'Sep 22 to Oct 19', STREAKS.map(([n, len, miss], k) => {
      const note = streakNote(len, miss);
      return `<div class="wl-streak" tabindex="0"${ai(`${n} streak\n${len} days in a row. ${note}.`, 'metric')}>
        <div class="wl-stop"><span class="t">${n}</span><span class="num"><b>${len}</b> days</span></div>${strip(len, miss)}${k ? '' : '<div class="wl-sends num" aria-hidden="true"><span>Sep 22</span><span>Oct 19</span></div>'}<div class="s">${note}</div></div>`;
    }).join(''), { cls: 'c-4', foot: 'A day counts when every step is done. Red outline is a miss' });

    const rows = SHELF.map(([n, what, when, left, out, days]) => {
      const low = days <= 7, soon = days <= 21;
      return `<tr tabindex="0"${ai(`${n}\n${what}, used ${when.toLowerCase()}. About ${left}% left, runs out ${out} (${days} days).`, 'product')}>
        <td><span class="wl-pn">${n}</span><span class="wl-pw">${what}</span></td><td class="wl-when">${when}</td>
        <td class="r wl-left"><span class="num${low ? ' ember' : ''}">${left}%</span></td>
        <td class="r"><span class="${low ? 'ember' : ''}">${out}</span><span class="wl-pw num">${days} days</span></td>
        <td class="r wl-ra">${low ? h.button('Reorder', { variant: 'primary', size: 'sm', attrs: `data-wl-reorder="${esc(n)}"` }) : soon ? h.button('Reorder', { size: 'sm', attrs: `data-wl-reorder="${esc(n)}"` }) : ''}</td></tr>`;
    }).join('');
    const shelf = h.panel('Product shelf', `${SHELF.length} products, ${SHELF.filter(r => r[5] <= 7).length} running low`, `<div class="wl-tablewrap"><table class="table wl-shelf"><thead><tr><th>Product</th><th>Used</th><th class="r">Left</th><th class="r">Runs out</th><th class="r"><span class="sr-only">Action</span></th></tr></thead><tbody>${rows}</tbody></table></div>`,
      { cls: 'c-12', status: 'you', head: h.button('Add from a photo', { variant: 'ghost', size: 'sm', icon: 'camera', attrs: 'data-wl-add' }) });

    return h.pageHead('Appearance', 'Morning routine done at 7:14. Sunscreen runs out in about 5 days.',
      askBtn('Ask Helios to review my routine', 'Review my morning and night skin care routine for conflicts and gaps.', 'Skin care routine')) +
      `<div class="wl-grid">${am}${pm}${streaks}${shelf}</div>`;
  }

  function mental() {
    const st = H.state.wellness || (H.state.wellness = { mood: 4 });
    const scale = [1, 2, 3, 4, 5].map(v => `<button type="button" class="wl-mood" aria-pressed="${st.mood === v}" data-wl-mood="${v}"><b class="num">${v}</b><span>${MOOD_W[v]}</span></button>`).join('');
    const checkin = h.panel('Check-in', 'Logged at 7:40', `
      <div class="wl-scale" role="group" aria-label="Mood today">${scale}</div>
      <label class="field wl-note"><span>Note</span><textarea class="input" rows="2" placeholder="Anything on your mind? Optional."></textarea></label>
      <div class="wl-cact">${h.button('Update check-in', { variant: 'primary', attrs: 'data-wl-save' })}<span class="t-sm muted">Evening check-in at 21:30</span></div>`,
      { cls: 'c-5', ai: `Mood check-in, Tue Oct 20\n${MOOD_W[st.mood]}, ${st.mood} of 5, logged at 7:40.`, kind: 'metric' });

    const mood = h.panel('Mood', 'Oct 7 to 20', moodChart(), {
      cls: 'c-7', head: flip,
      foot: `Your lowest day, Oct 15, followed your shortest night (6h 05m). ${h.token('Ask Helios about it', { ai: 'Mood dip on Oct 15\nLowest mood in 14 days (Flat, 2 of 5), the morning after 6h 05m of sleep.', kind: 'metric' })}`
    });

    const lvl = n => `<span class="wl-lvl">${STRESS_W[n]}</span>`;
    const stress = h.panel('Stress notes', '4 open', `<div class="wl-stress">${STRESS.map(([t, s, n, d]) =>
      `<div class="item" tabindex="0"${ai(`${t}\nStress note from ${d}, ${STRESS_W[n].toLowerCase()}. ${s}`, 'note', 'Break this into steps|Find time for it')}>
        <div class="wl-srow"><div><div class="t">${t}</div><div class="s">${s}</div></div><div class="wl-sr">${lvl(n)}<span class="wl-sdate">${d}</span></div></div></div>`).join('')}</div>
      <div class="wl-addnote"><input class="input" placeholder="Add a stress note" aria-label="Add a stress note"><button type="button" class="btn" data-wl-addnote>Add note</button></div>`,
      { cls: 'c-7', status: 'none' });

    const med = h.panel('Meditation', '12 of 70 min this week', medTable(), {
      cls: 'c-5 wl-medp', head: h.button('Start 10 min', { size: 'sm', icon: 'play', attrs: 'data-wl-med' }),
      foot: 'Box breathing before the career fair helps; try it at 13:15'
    });

    const prompts = [
      ['What would make the paper draft feel manageable by Nov 15?', 'From your stress notes'],
      ['What do you want to remember from Sunday’s 18-mile run?', 'From your training log'],
      ['Who have you been meaning to reach out to?', 'Marcus Lee’s birthday is Friday']
    ];
    const entries = [['Oct 19', 'Long run, and finally sleeping well', 312], ['Oct 16', 'Paper outline anxiety', 448], ['Oct 12', 'Alex and the farmers market', 205]];
    const journal = h.panel('Journal', '3 prompts today', `<div class="wl-journal">
      <div class="wl-prompts">${prompts.map(([q, s], i) => `<div class="wl-prompt" tabindex="0"${ai(`Journal prompt\n${q} (${s.toLowerCase()})`, 'note')}>
        <div class="wl-pq"><div class="t">${q}</div><div class="s">${s}</div></div>${h.button('Write', { size: 'sm', attrs: `data-wl-write="${i}" aria-expanded="false"` })}
        <div class="wl-draft" hidden><textarea class="input" rows="3" aria-label="${esc(q)}" placeholder="Start anywhere."></textarea><div class="wl-cact">${h.button('Save entry', { size: 'sm', attrs: 'data-wl-saveentry' })}${h.button('Cancel', { variant: 'ghost', size: 'sm', attrs: `data-wl-write="${i}"` })}</div></div></div>`).join('')}</div>
      <div class="wl-entries"><div class="wl-eh">Recent entries</div><div class="rows">${entries.map(([d, t, w]) =>
        `<button type="button" class="row" data-wl-open-entry${ai(`Journal entry, ${d}\n${t}, ${w} words.`, 'note')}><span class="row-main"><span class="row-title">${t}</span><span class="row-meta">${d}</span></span><span class="row-trail faint">${w} words</span></button>`).join('')}</div></div>
      </div>`, { cls: 'c-12' });

    return h.pageHead('Mental', 'Mood is good today. The Nov 15 paper draft is the main stressor.',
      askBtn('Ask Helios for a weekly reflection', 'Write a short reflection on my mood, sleep and stress this week.', 'Weekly reflection')) +
      `<div class="wl-grid">${checkin}${mood}${stress}${med}${journal}</div>`;
  }

  /* ---------- behaviour shared by every wellness page ---------- */
  function mount(root) {
    const tipEl = document.createElement('div');
    tipEl.className = 'wl-tip';
    tipEl.setAttribute('role', 'tooltip');
    tipEl.hidden = true;
    const tv = document.createElement('b'), tl = document.createElement('span');
    tipEl.append(tv, tl);
    root.appendChild(tipEl);

    const show = el => {
      const mark = el.querySelector('.wl-b:not(.plan)') || el.querySelector('.wl-b') || el;
      const r = mark.getBoundingClientRect(), pr = root.getBoundingClientRect();
      const line = el.classList.contains('ln');
      tv.textContent = el.dataset.tv; tl.textContent = el.dataset.tl;
      tipEl.hidden = false;
      const x = r.left + r.width / 2 - pr.left;
      const half = tipEl.offsetWidth / 2 + 4;
      tipEl.style.left = Math.max(half, Math.min(root.clientWidth - half, x)) + 'px';
      tipEl.style.top = (line ? r.top + r.height * .12 : r.top) - pr.top + 'px';
    };
    const hide = () => { tipEl.hidden = true; };
    const over = e => { const el = e.target.closest && e.target.closest('[data-tv]'); if (el && root.contains(el)) show(el); else hide(); };
    root.addEventListener('pointerover', over);
    root.addEventListener('focusin', over);
    root.addEventListener('pointerleave', hide);
    root.addEventListener('focusout', hide);

    root.addEventListener('change', e => {
      const list = e.target.closest('[data-wl-count]');
      if (!list) return;
      const out = list.closest('.mfd') && list.closest('.mfd').querySelector('[data-wl-out]');
      const boxes = list.querySelectorAll('input[type=checkbox]');
      if (out) out.textContent = `${[...boxes].filter(b => b.checked).length} of ${boxes.length}`;
    });

    root.addEventListener('click', e => {
      const b = e.target.closest('button, [data-wl-go]');
      if (!b || !root.contains(b)) return;
      const d = b.dataset;
      if (d.wlView) {
        const mfd = b.closest('.mfd'), table = d.wlView === 'table';
        b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        mfd.querySelectorAll('.wl-viz-chart').forEach(x => { x.hidden = table; });
        mfd.querySelectorAll('.wl-viz-table').forEach(x => { x.hidden = !table; });
      } else if (d.wlAsk) {
        H.panel.ask(d.wlAsk, d.wlTitle ? { title: d.wlTitle } : undefined);
      } else if (d.wlReorder) {
        b.disabled = true; b.textContent = 'Ordered';
        H.toast(`Reordered ${d.wlReorder}, arriving Thu Oct 22`, { action: { label: 'Undo', run: () => { b.disabled = false; b.textContent = 'Reorder'; } } });
      } else if (d.wlGo) {
        H.navigate('pillars', 'wellness:' + d.wlGo);
      } else if (d.wlMood) {
        const st = H.state.wellness || (H.state.wellness = {});
        st.mood = Number(d.wlMood);
        root.querySelectorAll('[data-wl-mood]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      } else if (d.wlSave !== undefined) {
        const st = H.state.wellness || { mood: 4 };
        H.toast(`Updated check-in: ${MOOD_W[st.mood]}`);
      } else if (d.wlWrite !== undefined) {
        const p = b.closest('.wl-prompt'), draft = p.querySelector('.wl-draft'), open = draft.hidden;
        draft.hidden = !open;
        p.querySelector('.wl-pq + .btn').setAttribute('aria-expanded', String(open));
        if (open) draft.querySelector('textarea').focus(); else p.querySelector('.wl-pq + .btn').focus();
      } else if (d.wlSaveentry !== undefined) {
        const p = b.closest('.wl-prompt'), ta = p.querySelector('textarea');
        const words = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
        if (!words) { ta.focus(); H.toast('Write something first, then save the entry'); return; }
        p.querySelector('.wl-draft').hidden = true;
        H.toast(`Saved a journal entry, ${words} word${words === 1 ? '' : 's'}`);
      } else if (d.wlAddnote !== undefined) {
        const inp = b.previousElementSibling;
        if (!inp.value.trim()) { inp.focus(); return; }
        H.toast(`Added a stress note: ${inp.value.trim()}`);
        inp.value = '';
      } else if (d.wlMed !== undefined) {
        H.toast('Started a 10 min session. Helios will chime when it ends');
        if (H.orb && H.orb.talk) H.orb.talk(1.2);
      } else if (d.wlAdd !== undefined) {
        H.openMiniChat({ title: 'Add a product', anchor: b, question: 'Add a product from a photo or receipt' });
      } else if (d.wlOpenEntry !== undefined) {
        H.openMiniChat({ anchor: b, question: 'Summarize this entry' });
      }
    });

    return () => tipEl.remove();
  }

  /* =====================================================================
     Live: /api/wellness (each day's local-only note: Health, Garmin, routine checks, mood; routines; products) and the
     `training` collection. Daniel's checks and mood post back to the brain.
     ===================================================================== */
  /* at: the gen that v was read for; an older v stays on screen while a newer one loads */
  const WEL = { v: null, at: -1, err: '', loading: false, gen: 0 };
  function refreshWellness() {
    WEL.gen++; WEL.err = ''; WEL.loading = false;
    if (/^wellness/.test(H.current.page || '')) H.rerender();
  }
  H.on('source', ({ type }) => { if (['notes', 'training', 'reconnect'].includes(type)) refreshWellness(); });
  function wel() {
    if (WEL.at !== WEL.gen && !WEL.loading && !WEL.err) {
      const gen = WEL.gen; WEL.loading = true;
      H.call('GET', '/api/wellness').then(v => { if (gen === WEL.gen) { WEL.v = v; WEL.at = gen; } }, e => { if (gen === WEL.gen) WEL.err = e.message; })
        .finally(() => { if (gen !== WEL.gen) return; WEL.loading = false; if (/^wellness/.test(H.current.page || '')) H.rerender(); });
    }
    return WEL.v;
  }
  const page = (title, body) => {
    const v = wel();
    return WEL.err ? h.pageHead(title, `Couldn’t load this page: ${esc(WEL.err)}`) : !v ? h.skeleton(title) :
      H.pillarPlot.afterHeading(body(v), wellnessPlot(title, v));
  };
  const md = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const last = (v, k) => { for (let i = v.days.length - 1; i >= 0; i--) if (v.days[i][k] != null) return v.days[i]; return null; };
  const none = text => h.empty(text);
  const HAE = 'Set up Health Auto Export on your phone (see ops/README.md) and each day lands here.';
  const kpi = (desc, value, label) => h.stat(value, label).replace('<div class="stat', `<div tabindex="0"${ai(desc, 'metric')} class="stat`);
  function wellnessPlot(title, data) {
    const { plot, dateText, daysEnding } = H.pillarPlot;
    const today = data?.today || '2026-10-20';
    const area = title.toLowerCase();
    const days = new Map((data?.days || NIGHTS.map((n, i) => ({
      date: '2026-10-' + pad2(n.d + 1), sleepMin: n.m, mood: MOOD[i], routines: n.d === 19 ?
        AM.filter(s => s[3]).map(s => 'morning:' + s[0]) : undefined,
      workouts: n.d === 19 ? [{ type: 'Recovery run', min: 37 }] : []
    }))).map(d => [d.date, d]));
    const count = (n, name) => `${n} ${name}${n === 1 ? '' : 's'}`;
    const healthLines = d => [
      d.sleepMin != null && `Sleep ${dur(d.sleepMin)}`, d.steps != null && `${fmt(d.steps)} steps`,
      d.rhr != null && `Resting heart rate ${d.rhr} bpm`, d.hrv != null && `HRV ${d.hrv} ms`,
      d.weightKg != null && `${d.weightKg} kg`
    ].filter(Boolean);
    const healthMetric = ['sleepMin', 'steps', 'rhr', 'hrv', 'weightKg'].find(k => [...days.values()].some(d => d[k] != null)) || 'sleepMin';
    const healthNames = { sleepMin: 'Sleep', steps: 'Steps', rhr: 'Resting heart rate', hrv: 'Heart rate variability', weightKg: 'Weight' };
    const configs = {
      Wellness: { id: 'wellness-days', title: 'Check-in calendar', kind: 'days',
        point(d) {
          const records = [healthLines(d).length || d.checkins?.health ? 'Health' : '', d.workouts?.length || d.checkins?.fitness ? 'Fitness' : '',
            d.routines?.length || d.checkins?.appearance ? 'Appearance' : '', d.mood != null || d.checkins?.mental ? 'Mental' : ''].filter(Boolean);
          return { value: records.length || null, reading: records.length ? `${count(records.length, 'area')} logged` : 'No check-in', detail: records.join(' · ') };
        } },
      Health: { id: 'health-days', title: healthNames[healthMetric] + ' by day', kind: 'line',
        point: d => ({ value: d[healthMetric], reading: healthMetric === 'sleepMin' && d.sleepMin != null ? dur(d.sleepMin) : undefined, detail: healthLines(d).join(' · ') }) },
      Fitness: { id: 'fitness-days', title: 'Workout minutes',
        point(d) {
          const workouts = d.workouts || [];
          return { value: workouts.length ? workouts.reduce((minutes, w) => minutes + w.min, 0) : null,
            detail: workouts.map(w => `${w.type} · ${w.min} min`).join(' / ') };
        }, format: n => `${n} min` },
      Appearance: { id: 'appearance-days', title: 'Routine consistency', kind: 'columns',
        point(d) {
          const checked = d.routines || [];
          return { value: checked.length || null, reading: checked.length ? `${count(checked.length, 'step')} completed` : 'No steps logged',
            detail: checked.map(step => step.replace(/^(morning|night):/, '')).join(' · ') };
        } },
      Mental: { id: 'mental-days', title: 'Mood over time', kind: 'line', max: 5,
        point: d => ({ value: d.mood, reading: MOOD_W[d.mood], detail: d.moodNote }) }
    };
    const { point, ...config } = configs[title];
    const points = daysEnding(today, 30).map(date => {
      const entry = days.get(date) || {};
      const sample = point(entry);
      const note = data ? entry.checkins?.[area] : H.state.wellnessEntries?.[area + '/' + date];
      return { id: date, label: dateText(date, { weekday: 'long', month: 'short', day: 'numeric' }),
        short: dateText(date, { weekday: 'short' }), compact: config.kind === 'days' ? date.slice(-2).replace(/^0/, '') : '',
        ...sample, ...(note ? { body: `<p class="pillar-log-note">${esc(note)}</p>` } : {}) };
    });
    const initial = points.slice(-7).findLast(p => Number.isFinite(p.value) || p.body)?.id || today;
    return plot({ ...config, points: config.kind === 'days' ? points.slice(-7) : points, initial,
      ranges: config.kind === 'days' ? undefined : [7, 30],
      actions: `<ui-button>${h.button('Write check-in', { size: 'sm', variant: 'ghost', attrs: `data-wellness-entry="${area}"` })}</ui-button>` });
  }
  function liveOverview() {
    return page('Wellness', v => {
      const s = last(v, 'sleepMin'), r = last(v, 'rhr'), st = v.days.find(d => d.date === v.today), m = last(v, 'mood');
      return h.pageHead('Wellness', v.days.length ? `${s ? `Slept ${dur(s.sleepMin)} on ${md(s.date)}. ` : ''}${r ? `Resting heart rate ${r.rhr}.` : ''}` : 'No health data yet.') +
        h.panel('Today', md(v.today), `<div class="wm-kpis four">${kpi('Last night’s sleep', s ? dur(s.sleepMin) : '—', 'Sleep')}${kpi('Resting heart rate', r ? String(r.rhr) : '—', 'Resting HR')}${kpi('Steps today', st && st.steps != null ? fmt(st.steps) : '—', 'Steps')}${kpi('Latest mood', m ? MOOD_W[m.mood] : '—', 'Mood')}</div>` +
          (v.days.length ? '' : none(HAE)), { status: 'none' }) +
        h.panel('Pages', '', '<div class="chips">' + ['Health', 'Fitness', 'Appearance', 'Mental'].map(p => `<a class="btn sm ghost" href="${href(p)}">${p}</a>`).join('') + '</div>', { status: 'none' });
    });
  }
  function liveHealth() {
    return page('Health', v => {
      const rows = v.days.slice().reverse().filter(d => d.sleepMin != null || d.rhr != null || d.steps != null);
      const sleeps = v.days.filter(d => d.sleepMin != null), avg = sleeps.length ? sleeps.reduce((a, d) => a + d.sleepMin, 0) / sleeps.length : null;
      const table = rows.length ? `<div class="ac-tablewrap"><table class="table"><thead><tr><th>Day</th><th class="r">Sleep</th><th class="r">Resting HR</th><th class="r">HRV</th><th class="r">Steps</th><th class="r">Weight</th></tr></thead><tbody>` +
        rows.map(d => `<tr tabindex="0"${ai(`${md(d.date)}\n${d.sleepMin != null ? 'Slept ' + dur(d.sleepMin) + '. ' : ''}${d.rhr != null ? 'Resting HR ' + d.rhr + '.' : ''}`, 'metric')}><td>${md(d.date)}</td><td class="r num">${d.sleepMin != null ? dur(d.sleepMin) : '—'}</td><td class="r num">${d.rhr ?? '—'}</td><td class="r num">${d.hrv ?? '—'}</td><td class="r num">${d.steps != null ? fmt(d.steps) : '—'}</td><td class="r num">${d.weightKg != null ? d.weightKg + ' kg' : '—'}</td></tr>`).join('') + `</tbody></table></div>` : none(HAE);
      return h.pageHead('Health', avg ? `You’ve averaged ${dur(avg)} of sleep over the last ${sleeps.length} nights.` : 'No sleep data yet.') + h.panel('Last 30 days', 'From Apple Health and Garmin', table, { status: 'none' });
    });
  }
  function liveFitness() {
    return page('Fitness', v => {
      const tri = H.data.list('training'), work = v.days.flatMap(d => d.workouts).slice(-10).reverse();
      const sports = tri.length ? tri.map(t => h.panel(esc(t.k), t.note || '', `<div class="wm-kpis two">${kpi(`${t.k} this week`, `${t.now} ${t.unit}`, 'This week')}${kpi(`${t.k} plan`, t.plan ? `${t.plan} ${t.unit}` : '—', 'Planned')}</div>` +
        `<p class="faint">Last six weeks: ${t.wk.map(x => `${x}`).join(', ')} ${esc(t.unit)}${t.next ? '. ' + esc(t.next) : ''}</p>`, { status: 'none' })).join('') : h.panel('Training', '', none('Connect Strava or Garmin in Connectors, and add Pillars/Wellness/Training/Plan.md for your plan.'), { status: 'none' });
      const race = tri.find(t => t.race);
      return h.pageHead('Fitness', race ? `${esc(race.note)}. Training for ${esc(race.race)}.` : 'Your training from Strava and Garmin.') + `<div class="stack">${sports}` +
        h.panel('Recent workouts', 'From Apple Health', work.length ? `<div class="rows">${work.map(w => `<div class="row"><span class="row-main"><span class="row-title">${esc(w.type)}</span><span class="row-meta">${md(w.start)}, ${w.min} min${w.km ? ', ' + w.km + ' km' : ''}</span></span></div>`).join('')}</div>` : none('No workouts yet.'), { status: 'none' }) + `</div>`;
    });
  }
  function liveAppearance() {
    return page('Appearance', v => {
      const list = k => v.routines[k].length ? `<div class="rows">${v.routines[k].map(([step, done]) => `<label class="check"><input type="checkbox" data-wl-check="${k}" data-step="${esc(step)}"${done ? ' checked' : ''}><span class="check-box">${h.icon('check')}</span><span>${esc(step)}</span></label>`).join('')}</div>`
        : none(`Add ${k} steps to Pillars/Wellness/Appearance/Routines.md.`);
      const prods = v.products.length ? `<div class="rows">${v.products.map(p => `<div class="row" tabindex="0"${ai(`${p.name}\n${p.runsOut ? 'Runs out ' + md(p.runsOut) + '.' : 'Add size, use and opened date to estimate when it runs out.'}`, 'product')}><span class="row-main"><span class="row-title">${esc(p.name)}</span><span class="row-meta">${p.runsOut ? 'Runs out ' + md(p.runsOut) : 'No estimate'}</span></span>${p.remindOn && v.today >= p.remindOn ? `<span class="row-trail">${h.pill('Reorder', 'need')}</span>` : ''}</div>`).join('')}</div>`
        : none('Add products to Pillars/Wellness/Appearance/Products with sizeMl, perUseMl, usesPerDay and openedOn.');
      const n = k => v.routines[k].filter(x => x[1]).length;
      return h.pageHead('Appearance', `Morning ${n('morning')} of ${v.routines.morning.length}, night ${n('night')} of ${v.routines.night.length} today.`) +
        `<div class="stack">${h.panel('Morning', `${n('morning')} of ${v.routines.morning.length}`, list('morning'), { status: 'none' })}${h.panel('Night', `${n('night')} of ${v.routines.night.length}`, list('night'), { status: 'none' })}${h.panel('Products', `${v.products.length}`, prods, { status: 'none', foot: 'Helios reminds you five days before one runs out.' })}</div>`;
    });
  }
  function liveMental() {
    return page('Mental', v => {
      const today = v.days.find(d => d.date === v.today), moods = v.days.filter(d => d.mood != null).slice(-14).reverse();
      const picker = `<form class="pillar-mood-form"><label class="field"><span>Note (optional)</span><textarea class="input" name="mood-note" maxlength="2000">${esc(today?.moodNote || '')}</textarea></label>
        <div class="chips" role="group" aria-label="Save today’s mood">${[1, 2, 3, 4, 5].map(n => `<ui-button><button type="button" class="chip" data-wl-setmood="${n}" aria-label="Log mood: ${MOOD_W[n]}" aria-pressed="${today?.mood === n}">${MOOD_W[n]}</button></ui-button>`).join('')}</div></form>`;
      return h.pageHead('Mental', today && today.mood ? `Today: ${MOOD_W[today.mood]}.` : 'How are you today?') +
        `<div class="stack">${h.panel('Check in', md(v.today), picker, { status: 'none' })}${h.panel('Recent', `${moods.length} days`, moods.length ? `<div class="rows">${moods.map(d => `<div class="row"><span class="row-main"><span class="row-title">${md(d.date)}: ${MOOD_W[d.mood]}</span>${d.moodNote ? `<span class="row-meta">${esc(d.moodNote)}</span>` : ''}</span></div>`).join('')}</div>` : none('No check-ins yet.'), { status: 'none' })}</div>`;
    });
  }
  document.addEventListener('change', e => {
    const c = e.target.closest && e.target.closest('[data-wl-check]'); if (!c || !H.live) return;
    H.call('POST', '/api/routines/check', { routine: c.dataset.wlCheck, step: c.dataset.step, done: c.checked }).catch(err => { c.checked = !c.checked; H.toast(err.message); });
  });
  document.addEventListener('click', e => {
    const writer = e.target.closest('[data-wellness-entry]');
    if (writer) {
      const date = writer.closest('[data-pillar-plot]').querySelector('[data-pillar-point][aria-pressed="true"]').dataset.pillarPoint;
      const area = writer.dataset.wellnessEntry;
      const previous = H.live ? WEL.v?.days.find(d => d.date === date)?.checkins?.[area] : H.state.wellnessEntries?.[area + '/' + date];
      H.openDialog({
        title: previous ? 'Edit check-in' : 'Write check-in', text: H.pillarPlot.dateText(date, { weekday: 'long', month: 'long', day: 'numeric' }),
        fields: `<label class="field"><span>Note</span><textarea class="input" name="wellness-note" maxlength="2000">${esc(previous || '')}</textarea></label>`,
        submit: 'Save check-in',
        init(d) { d.querySelector('textarea').focus(); },
        async onSubmit(form) {
          const note = form.elements['wellness-note'].value.trim();
          if (!note) return 'Enter a note.';
          if (H.live) { await H.call('POST', '/api/wellness/checkin', { area, date, note }); refreshWellness(); }
          else { (H.state.wellnessEntries ||= {})[area + '/' + date] = note; H.rerender(); }
          H.toast('Check-in saved');
          return true;
        }
      });
      return;
    }
    const b = e.target.closest && e.target.closest('[data-wl-setmood]'); if (!b || !H.live) return;
    const form = b.closest('form');
    if (form.dataset.saving) return;
    form.dataset.saving = 'true';
    b.setAttribute('aria-busy', 'true');
    const score = Number(b.dataset.wlSetmood);
    H.call('POST', '/api/mood', { score, note: form.elements['mood-note'].value.trim() })
      .then(() => H.toast(`Checked in: ${MOOD_W[score]}`), err => H.toast(err.message))
      .finally(() => { delete form.dataset.saving; b.removeAttribute('aria-busy'); });
  });

  const view = (title, render, real) => ({ render: () => (H.live ? real() : H.pillarPlot.afterHeading(render(), wellnessPlot(title))), mount, live: true });
  H.addViews('pillars', {
    wellness: view('Wellness', overview, liveOverview),
    'wellness:Health': view('Health', health, liveHealth),
    'wellness:Fitness': view('Fitness', fitness, liveFitness),
    'wellness:Appearance': view('Appearance', appearance, liveAppearance),
    'wellness:Mental': view('Mental', mental, liveMental)
  });
})();
