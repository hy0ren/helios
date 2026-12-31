/* Briefings section: Today (Herald's 5:30 AM briefing), This week, 2026 so far, and archived days.
   Views only; the tree, panel, assist menu and helpers come from the shell. */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc, ai = h.ai;
  const S = () => H.state.briefing || (H.state.briefing = { sent: {}, open: null, handed: false, supp: {} });

  /* the Past briefings group by name: the Markets group sits above it in the same tree */
  const pastGroup = n => n.group && n.label === 'Past briefings';
  /* Calendar page (sections/calendar.js) sits right after Today. Section scripts run before Helios.start() builds the tree,
     so adding the node here is enough for the tree, routing (#/briefing/calendar) and findPage. */
  const brief = H.sections.find(s => s.id === 'briefing');
  if (brief && !brief.tree.some(n => n.id === 'calendar')) {
    brief.tree.splice(brief.tree.findIndex(n => n.id === 'today') + 1, 0, { id: 'calendar', label: 'Calendar', icon: 'calendar' });
  }

  /* ---------- day ruler: one line from 6:00 to 24:00, events hang below it ---------- */
  const R0 = 6 * 60, R1 = 24 * 60;
  const pos = m => +(((m - R0) / (R1 - R0)) * 100).toFixed(2);
  const hm = m => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`;
  /* 24-hour numerals only on the ruler and .ev time columns; prose and readouts use 12-hour */
  const h12 = m => { const hr = Math.floor(m / 60) % 24; return `${hr % 12 || 12}:${String(m % 60).padStart(2, '0')} ${hr < 12 ? 'AM' : 'PM'}`; };

  function ruler(o) {
    const now = o.now == null ? null : o.now;
    let ticks = '';
    for (let m = R0; m <= R1; m += 15) {
      const x = m - R0, hour = m % 60 === 0;
      ticks += `<line x1="${x}" x2="${x}" y1="${hour ? 0 : 5}" y2="10" style="stroke:var(${hour ? '--tick-hi' : '--tick'})"/>`;
    }
    const bed = (o.marks || [])[0];
    let scale = '';
    for (let m = R0; m < R1; m += 120) {
      /* keep the now label clear: it hangs to the left of the needle, so clear more room on that side */
      if (now != null && pos(m) - pos(now) > -16 && pos(m) - pos(now) < 5) continue;
      /* the bedtime label hangs to the left of its mark in this row and replaces the scale label it would crowd */
      if (bed && pos(bed.t) - pos(m) < 12) continue;
      scale += `<span style="left:${pos(m)}%">${hm(m)}</span>`;
    }
    const bars = o.events.map(e => `<i class="${e.next ? 'next' : ''}${now != null && e.t + e.d <= now ? ' past' : ''}${now == null ? ' past' : ''}" style="left:${pos(e.t)}%;width:${pos(e.t + e.d) - pos(e.t)}%"></i>`).join('');
    /* label lanes (events only): a label that would crowd the previous one drops to the next lane */
    const last = [];
    const items = o.events.map(e => {
      const x = pos(e.t);
      let lane = 0;
      while (last[lane] != null && x - last[lane] < 13) lane++;
      last[lane] = x;
      return { e, x, lane };
    });
    const lanes = Math.max(1, ...items.map(i => i.lane + 1));
    /* room to the right: lane 0 stops at the next leader in any lane (lower lanes' leaders cross it), lower lanes at the next label in their lane */
    items.forEach(it => {
      const after = items.filter(o => o !== it && o.x > it.x && (it.lane === 0 || o.lane === it.lane));
      it.w = (after.length ? Math.min(...after.map(o => o.x)) : 100) - it.x;
    });
    const label = ({ e, x, lane, w }) =>
      `<div class="br-lab${e.next ? ' next' : ''}" style="--x:${x};--lane:${lane};--w:${w.toFixed(2)}" tabindex="0"${ai(e.ai, 'event')}>` +
      `<time class="num">${hm(e.t)}</time><div class="t">${e.title}</div>${e.meta ? `<div class="s">${e.meta}</div>` : ''}</div>`;
    const list = o.events.concat(o.marks || []).map(e =>
      `<div class="ev${e.next ? ' next' : ''}" tabindex="0"${ai(e.ai, e.mark ? 'metric' : 'event')}><time>${hm(e.t)}</time><div><div class="t">${e.title}</div>${e.meta ? `<div class="s">${e.meta}</div>` : ''}</div></div>`).join('');
    return `<div class="br-ruler" style="--lanes:${lanes}">` +
      `<div class="br-scale" aria-hidden="true">${scale}</div>` +
      (bed ? `<div class="br-bed" style="right:${(100 - pos(bed.t)).toFixed(2)}%" tabindex="0"${ai(bed.ai, 'metric')}>${bed.title} <span class="num">${hm(bed.t)}</span></div>` : '') +
      `<svg class="br-ticks" viewBox="0 0 ${R1 - R0} 10" preserveAspectRatio="none" aria-hidden="true">${ticks}</svg>` +
      `<div class="br-track" aria-hidden="true">${now != null ? `<b style="width:${pos(now)}%"></b>` : ''}${bars}${(o.marks || []).map(m => `<u style="left:${pos(m.t)}%"></u>`).join('')}</div>` +
      (now != null ? `<div class="br-now" style="left:${pos(now)}%" aria-hidden="true"><span class="num">Now ${hm(now)}</span></div>` : '') +
      `<div class="br-labels">${items.map(label).join('')}</div>` +
      `<div class="br-list">${list}</div></div>`;
  }

  /* ---------- shared bits ---------- */
  /* a market row opens its board (Markets lives in Briefings); the Markets panel header opens the overview */
  const mk = (name, val, d, desc, href, tile = true) => {
    const tag = href ? 'a' : 'div';
    return `<${tag} class="mk"${href ? ` href="${href}"` : ' tabindex="0"'}${ai(desc, 'metric')}><div class="n">${name}<b>${val}</b></div>${h.delta(d, null, null, tile ? { tile: true } : null)}</${tag}>`;
  };
  const OPEN_MARKETS = '<a class="btn btn-ghost sm" href="#/briefing/markets">Open markets</a>';
  const BOARD_OF = { 'S&amp;P 500': 'domestic', Nasdaq: 'domestic', Dow: 'domestic', Gold: 'metals' };
  const boardHref = name => BOARD_OF[name] ? '#/briefing/' + BOARD_OF[name] : '';
  const readLabel = reading => reading ? 'Stop reading' : 'Read it to me';
  const readBtn = (text, note) => {
    const reading = !!note && H.voice?.reading() === note;
    return h.button(`<span>${readLabel(reading)}</span>`, { variant: 'primary', icon: 'play', attrs: `data-act="read" aria-pressed="${reading}" data-say="${esc(text)}"${note ? ` data-note="${esc(note)}"` : ''}` });
  };
  const news = ([t, s, why]) => `<div class="item br-news" tabindex="0"${ai(`${t}\n${s} Why it matters to Daniel: ${why}`, '', ['What does this mean for me?', 'Find more coverage'])}>
        <div class="t">${t}</div><div class="s">${s}</div><p class="br-why"><b>For you</b>${why}</p></div>`;
  const agent = (name, where) => h.token(name, { ai: `${name}\nAgent in ${where}.`, kind: 'agent' });
  /* a slim rounded bar under a readout: cur of goal, arc fill, reads as a meter for Today and This week */
  const meter = (cur, goal, label) => { const p = Math.min(100, Math.round(cur / goal * 100));
    return h.meter(cur / goal, { thin: true, cls: 'br-meter', attrs: `role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"` }); };
  /* one spending row: the track runs to 1.5 times the plan and the plan tick sits at two-thirds; the overage past the tick is stop */
  const spendRow = (name, s, p, desc) => {
    const over = p != null && s > p, pos = p ? Math.min(s / p / 1.5, 1) * 100 : 0;
    const trk = p ? `<span class="trk" aria-hidden="true"><i style="width:${Math.min(pos, 66.67)}%"></i>${pos > 66.67 ? `<i class="over" style="left:66.67%;width:${pos - 66.67}%"></i>` : ''}<u></u></span>` : '<span class="trk" aria-hidden="true"></span>';
    return `<div class="br-sp${over ? ' over' : ''}" tabindex="0"${ai(desc, 'metric')}><span class="n">${name}</span>${trk}<span class="v num">$${s}${p != null ? `<span class="muted"> of $${p}</span>` : ''}</span></div>`;
  };

  /* ================= Today ================= */
  const MAIL = H.data.collection('mail', H.fixtures.mail);

  function mailItem(m, st) {
    const sent = st.sent[m.id], open = st.open === m.id;
    const desc = `Email from ${m.from}: ${m.subj}\nReceived ${m.when}. ${m.due}. ${m.sum}${m.draft ? ' Helios has a draft reply ready.' : ''}`;
    /* urgent replies get the full summary; the rest are quiet one-line rows. The display's readout carries the deadline */
    /* a quiet row is one click target: its action runs from anywhere on the row, and its button leaves the tab order */
    const quiet = !m.urgent, tx = quiet ? ' tabindex="-1"' : '';
    let btn, rowAct = '';
    if (sent) btn = h.pill(`Sent at ${sent}`, 'done');
    else if (m.hand) { btn = st.handed ? h.pill('Tailor is on it', 'run') : h.button('Hand to Tailor', { variant: 'ghost', size: 'sm', attrs: `data-act="hand"${tx}` }); if (!st.handed) rowAct = ' data-act="hand"'; }
    else { btn = h.button(open ? 'Hide draft' : 'Review draft', { variant: 'ghost', size: 'sm', attrs: `data-act="draft" data-id="${m.id}" aria-expanded="${open}" aria-controls="br-d-${m.id}"${tx}` }); rowAct = ` data-act="draft" data-id="${m.id}"`; }
    const draft = m.draft && !sent ? `<div class="br-draft" id="br-d-${m.id}"${open ? '' : ' hidden'}>
      ${m.urgent ? '' : `<p class="br-sum">${m.sum}</p>`}
      <div class="br-draft-who">Draft by Helios, in your voice</div>
      <p>${esc(m.draft)}</p>
      <div class="acts">${h.button('Send reply', { size: 'sm', icon: 'send', attrs: `data-act="send" data-id="${m.id}"` })}${h.button('Revise with Helios', { variant: 'ghost', size: 'sm', attrs: `data-act="chat" data-q="Help me revise this draft reply"` })}</div>
    </div>` : '';
    if (quiet) return `<div class="item br-mail br-mini${sent ? ' sent' : ''}" tabindex="0"${rowAct}${ai(desc, 'email')}>
      <div class="br-line"><span class="row-main"><span class="row-title t">${m.subj}</span><span class="row-meta">${m.from}. ${m.due}</span></span>
      <span class="br-trail">${btn}</span></div>${draft}</div>`;
    return `<div class="item br-mail${sent ? ' sent' : ''}" tabindex="0"${ai(desc, 'email')}>
      <div class="br-mail-top"><span class="br-from">${m.from}</span><time class="num">${m.when}</time></div>
      <div class="br-urgent"><div><div class="t">${m.subj}</div><p class="br-sum">${m.sum}</p></div><span class="br-trail">${btn}</span></div>${draft}</div>`;
  }

  const TODAY_SAY = 'Good morning, Daniel. It’s Tuesday, October 20.\n\nYou have a research sync with Dr. Reyes at 10 in Lab 214, career fair prep at 1:30, and an easy six miles at 6.\n\nTwo emails need replies before noon: Chris Novak wants times to chat next week, and Dr. Reyes asked for highlights for your recommendation letter. Drafts for both are ready.\n\nMarkets closed up, and your brokerage gained 1.1 percent. Marcus’s birthday is Friday, and you haven’t seen him in five weeks. Lights out by 11:15.';

  function today() {
    const st = S();
    const left = MAIL.filter(m => m.urgent && !st.sent[m.id]).length;
    const events = [
      { t: 600, d: 60, next: true, title: 'Research sync with <span class="nw">Dr. Reyes</span>', meta: 'Lab 214, <em>in 8 min</em>',
        ai: 'Research sync with Dr. Ana Reyes\nToday 10:00 to 11:00 AM in Lab 214. Paper draft due Nov 15; she is also writing your recommendation letter.' },
      { t: 810, d: 60, title: 'Career fair prep', meta: 'Zoom',
        ai: 'Career fair prep\nToday 1:30 PM on Zoom. The career fair is Thursday; resume upload due tonight.' },
      { t: 1080, d: 50, title: 'Easy run, 6&nbsp;mi', meta: 'River loop',
        ai: 'Easy run, 6 mi\nToday 6:00 PM on the River loop. Zone 2, about 9:15 a mile. Marathon Dec 6, goal under 3:45.' }
    ];
    const marks = [{ t: 1395, mark: true, title: 'In bed', ai: 'Bedtime target 11:15 PM\nAlarm at 6:45 AM gives 7 h 30 min of sleep.' }];

    const cal = h.panel('Calendar', '3 events', ruler({ now: 592, events, marks }), { cls: 'br-day',
      foot: `Overnight, ${agent('Reader', 'Research lab')} picked 3 papers from 186 new abstracts, ${agent('Librarian', 'Helios HQ')} filed 214 notes, and ${agent('Recruiter', 'Career office')} found 4 new internship postings. <a class="nw" href="#/agents/activity">See live activity</a>` });

    const mail = h.panel('Email to act on', `${left ? `${left} before noon, ` : ''}5 of 31 unread`, MAIL.map(m => mailItem(m, st)).join(''), {
      status: left ? 'you' : 'ok',
      foot: `${agent('Triage', 'Helios HQ')} sorted the other 26: 19 newsletters, 5 receipts, 2 shipping updates.`
    });

    const world = h.panel('Politics and world', '3 stories', [
      ['Fed meets next week; markets expect a quarter-point cut', 'Policymakers meet Oct 27 and 28. Futures put the odds of a cut at about 70%.',
        'Savings rates tend to follow. Your Ally HYSA at 4.10% APY could slip within weeks.'],
      ['Congress extends government funding to Dec 12', 'The stopgap passed both chambers with votes from both parties, so agencies stay open into December.',
        'Federal research grants keep paying out, including the grant that funds Dr. Reyes’s lab.'],
      ['Airlines expect record Thanksgiving travel', 'Carriers project about 3% more passengers than last year, and fares for the Wednesday before are rising.',
        'Mom asked about dates. Booking this week will likely cost less than waiting.']
    ].map(news).join(''), { status: 'none' });

    const markets = h.panel('Markets', 'Oct 19 close',
      `<div class="br-hero" tabindex="0"${ai('Your brokerage\nFidelity brokerage $18,430.12, up 1.10% (+$200.52) at the Oct 19 close.', 'account')}>
        <div class="n">Your brokerage<b>${h.money(18430.12)}</b><span class="num"><span class="delta up">+1.10%</span> <span class="muted">+$200.52 today</span></span></div></div>` +
      `<div class="br-tiles">` +
      mk('S&amp;P 500', '6,812.40', 0.42, 'S&P 500\n6,812.40, up 0.42% at the Oct 19 close.', boardHref('S&amp;P 500')) +
      mk('Nasdaq', '22,915.06', 0.71, 'Nasdaq\n22,915.06, up 0.71% at the Oct 19 close.', boardHref('Nasdaq')) +
      mk('Dow', '48,120.55', 0.18, 'Dow\n48,120.55, up 0.18% at the Oct 19 close.', boardHref('Dow')) +
      mk('Gold', '$4,212.30<small>/oz</small>', -0.35, 'Gold\n$4,212.30 an ounce, down 0.35% at the Oct 19 close.', boardHref('Gold')) + '</div>',
      { cls: 'br-mkt', head: OPEN_MARKETS, foot: '<span class="br-moved"><b>Why it moved.</b> Chip makers led after strong earnings, lifting the Nasdaq most. Gold slipped as the dollar firmed.</span>' });

    const supp = [['Creatine', '5 g', true], ['Vitamin D', '2,000 IU', true], ['Fish oil', '1 g', true], ['Magnesium glycinate', 'at bedtime', false]];
    const wellness = h.panel('Wellness', 'Marathon in 47 days',
      `<div class="br-goals">
        ${[['6 <small>mi</small>', 'Easy run at 6:00 PM', 'Zone 2, about 9:15 a mile', 'Easy run, 6 mi\nToday at 6:00 PM on the River loop, zone 2.'],
           ['1.6 <small>of 3.5 L</small>', 'Water', '1.9 L to go on a run day', 'Water today\n1.6 of 3.5 L so far.', [1.6, 3.5]],
           ['64 <small>of 160 g</small>', 'Protein', 'Breakfast and a snack', 'Protein today\n64 of 160 g so far.', [64, 160]],
           ['11:15 <small>PM</small>', 'In bed by', 'Alarm 6:45 AM, <span class="nw">7 h 30 min</span>', 'Bedtime target\nIn bed by 11:15 PM.']]
          .map(([v, l, s, d, goal]) => `<div class="stat-card" tabindex="0"${ai(d, 'metric')}>${h.stat(v, l, s)}${goal ? meter(goal[0], goal[1], l) : ''}</div>`).join('')}
      </div>
      <div class="checklist br-supp">${supp.map(([n, dose, done], i) => {
        const on = st.supp[i] != null ? st.supp[i] : done;
        return `<label class="check"${ai(`${n}, ${dose}\nDaily supplement.`, 'product')}><input type="checkbox" data-supp="${i}"${on ? ' checked' : ''}><span class="check-box">${h.icon('check')}</span><span class="check-text">${n} <span class="muted">${dose}</span></span></label>`;
      }).join('')}</div>`);

    const people = h.panel('Reach out', '3 people', `<div class="rows br-people">${[
      ['marcus', 'ML', 'Marcus Lee', 'Birthday Friday. <span class="nw">Last seen 5 weeks ago.</span>', 'Draft a text', 'Draft a birthday text to Marcus and suggest a plan for Friday',
        'Marcus Lee\nCollege and Gym crew. Birthday Fri Oct 23, last seen 5 weeks ago. New fintech job in Austin, training for his first half marathon.'],
      ['jordan', 'JE', 'Jordan Ellis', 'Engaged in August. <span class="nw">Last seen 3 months ago.</span>', 'Plan a call', 'Help me plan a catch-up call with Jordan this week',
        'Jordan Ellis\nHometown friend. Engaged in August, last seen 3 months ago.'],
      ['chris', 'CN', 'Chris Novak', 'Wants a call <span class="nw">next week.</span>', 'Suggest times', 'Suggest times next week for a call with Chris Novak',
        'Chris Novak\nProfessional network. Recruiter at Kestrel Partners; asked for times to chat next week.']
    ].map(([id, ini, n, m, b, q, d]) => `<div class="row" tabindex="0" data-act="chat" data-q="${esc(q)}"${ai(d, 'person')}><span class="row-lead">${h.avatar(ini)}</span>
        <span class="row-main"><a class="row-title br-plink" href="#/pillars/${encodeURIComponent(id === 'chris' ? 'social:Professional network' : 'social:Friendship')}" data-person="${id}">${n}</a><span class="row-meta">${m}</span></span>
        <span class="row-trail">${h.button(b, { variant: 'ghost', size: 'sm', attrs: `data-act="chat" data-q="${esc(q)}" tabindex="-1"` })}</span></div>`).join('')}</div>`);

    const bills = h.panel('Card bills', '$1,962.57 due by Nov 9', `<div class="rows br-bills">${[
      ['Chase Sapphire Preferred', '4412', 1284.17, 'Nov 3', 14, 'Statement closed Oct 7. $95 annual fee posts in February.'],
      ['Amex Gold', '1007', 678.40, 'Nov 9', 20, 'Statement closed Oct 13.']
    ].map(([n, last4, amt, due, days, note]) => `<div class="row" tabindex="0"${ai(`${n} ••${last4}\nStatement balance $${amt.toFixed(2)}. Due ${due}, in ${days} days. ${note} Helios can read the bill but cannot pay it.`, 'account')}>
        <span class="row-lead">${h.icon('card')}</span>
        <span class="row-main"><span class="row-title">${n}<span class="br-mask">••${last4}</span></span><span class="row-meta">Due ${due}<span class="badge sm num br-days">in ${days} days</span></span></span>
        <span class="row-trail">${h.money(amt)}${h.button('Show bill', { variant: 'ghost', size: 'sm', attrs: `data-act="chat" data-q="${esc(`Show me the current ${n} bill`)}"` })}</span></div>`).join('')}</div>`,
      { foot: 'Helios reads your statements but never pays them. Pay in the Chase or Amex app.' });

    return h.pageHead('Tuesday, October 20',
      `Good morning. ${left ? `${left} ${left === 1 ? 'reply is' : 'replies are'} due before noon` : 'No replies are due before noon'}. You have 3 events today and 1 birthday this week. The marathon is 47 days away.`,
      readBtn(TODAY_SAY) + h.button('Ask about this briefing', { icon: 'reticle', attrs: 'data-act="ask" data-q="What should I focus on today?"' })) +
      cal + people + mail + wellness + markets + bills + world;
  }

  /* ================= This week ================= */
  const WEEK_SAY = 'Here’s your review of October 12 to 18.\n\nTraining hit 42 of 43 planned miles, including an 18-mile long run, your longest yet. Wednesday’s tempo came up a mile short.\n\nYou spent $342 of a $390 plan. Dining ran $14 over.\n\nYou saw Alex, Sam, Taylor and Priya, but not Marcus or Jordan. This week is 44 miles with 19 on Saturday, plus the career fair Thursday and Marcus’s birthday Friday.';

  function week() {
    const days = [['Mon', 12, 0, 0, 'Rest'], ['Tue', 13, 6, 6], ['Wed', 14, 8, 7, 'Tempo'], ['Thu', 15, 6, 6], ['Fri', 16, 0, 0, 'Swim 2,000\u00a0m'], ['Sat', 17, 5, 5], ['Sun', 18, 18, 18, 'Long run']];
    const Y = 20;
    const chart = `<div class="br-chart" role="group" aria-label="Miles run each day, Oct 12 to 18: 42 of 43 planned">
      <div class="br-axis" aria-hidden="true">${[20, 15, 10, 5, 0].map(v => `<span style="bottom:${v / Y * 100}%">${v}</span>`).join('')}</div>
      <div class="br-cols">${days.map(([d, n, plan, act, note]) =>
        `<div class="br-col" tabindex="0"${ai(`${d}, Oct ${n}\n${note ? note + '. ' : ''}${act} of ${plan} miles planned.`, 'metric')}>
          <div class="br-bar">${plan ? `<i class="plan" style="height:${plan / Y * 100}%"></i>` : ''}${act ? `<i class="act" style="height:${act / Y * 100}%"></i>` : `<em>${note.split(' ')[0]}</em>`}${act ? `<b class="num" style="bottom:${Math.max(act, plan) / Y * 100}%">${act}${act < plan ? `<small> of ${plan}</small>` : ''}</b>` : ''}</div>
          <div class="br-dl">${d} <span class="num">${n}</span></div></div>`).join('')}</div></div>`;
    const training = h.panel('Training', '42 of 43 mi', `<div class="br-train"><div>${chart}<p class="br-legend"><i class="act"></i>Run<i class="plan"></i>Planned</p></div><div class="br-train-stats">
        <div class="stat-card" tabindex="0"${ai('Run last week\n42 of 43 planned miles, Oct 12 to 18. 1 mile short on Wednesday’s tempo.', 'metric')}>${h.stat('42 <small>mi</small>', 'Run last week', '1 mi short on Wednesday’s tempo', 'lg')}${meter(42, 43, 'Miles run against the 43-mile plan')}</div>
        <div class="stat-card" tabindex="0"${ai('Longest run yet\n18 miles on Sunday, Oct 18, at 8:49 a mile.', 'metric')}>${h.stat('18 <small>mi</small>', 'Longest run yet', 'Sunday, 8:49 a mile')}</div>
        <div class="stat-card" tabindex="0"${ai('Easy pace\n9:12 a mile this week, 6 seconds faster than last week.', 'metric')}>${h.stat('9:12', 'Easy pace a mile', '6 sec faster than last week')}</div>
      </div></div>`, { status: 'ok' });

    const cats = [['Groceries', 86, 90], ['Dining out', 74, 60], ['VYCE / Solace samples', 76, 100], ['Fun', 45, 60], ['Running gear', 39, 40], ['Transport', 22, 40]];
    const spending = h.panel('Spending', '$342 of $390', `<div class="br-spend">${cats.map(([n, s, p]) => {
      const over = s > p, w = Math.min(s / p, 1.5) / 1.5 * 100;
      return spendRow(n, s, p, `${n}\n$${s} spent of a $${p} weekly plan${over ? `, $${s - p} over` : ''}.`);
    }).join('')}</div>`, { foot: 'The tick marks each plan. Dining ran <b class="down">$14 over</b>; everything else came in under.' });

    const hangouts = h.panel('Hangouts', '7 with 4 people', `<div class="rows br-people">${[
      ['A', 'Alex', 'Dinner Wednesday, farmers market Saturday, brunch Sunday', 3, 'Alex\nPartner, together since June 2024.'],
      ['SO', 'Sam Ortiz', 'Gym Tuesday and Thursday', 2, 'Sam Ortiz\nGym crew. Cutting for a December meet.'],
      ['TK', 'Taylor Kim', 'Bouldering Saturday', 1, 'Taylor Kim\nResearch lab, poster co-author. Loves bouldering.'],
      ['PS', 'Priya Shah', 'Call Sunday about her PhD applications', 1, 'Priya Shah\nCollege. Applying to PhD programs; does pottery.']
    ].map(([i, n, m, c, d]) => `<div class="row" tabindex="0"${ai(d, 'person')}><span class="row-lead">${h.avatar(i)}</span><span class="row-main"><span class="row-title">${n}</span><span class="row-meta">${m}</span></span><span class="row-trail"><span class="badge br-count">${['Once', 'Twice', '3 times'][c - 1]}</span></span></div>`).join('')}</div>`,
      { foot: `Not this week: <a class="token" href="#/pillars/social%3AFriendship" data-person="marcus" data-ai="Marcus Lee&#10;Last seen 5 weeks ago. Birthday Fri Oct 23." data-ai-kind="person">Marcus</a>, 5 weeks, and <a class="token" href="#/pillars/social%3AFriendship" data-person="jordan" data-ai="Jordan Ellis&#10;Last seen 3 months ago. Engaged in August." data-ai-kind="person">Jordan</a>, 3 months.` });

    const wl = (cls, list) => `<ul class="br-wl">${list.map(([t, d]) => `<li tabindex="0"${ai(`${t}\n${d}`, 'note')}><span class="br-mk ${cls}" aria-hidden="true">${h.icon(cls === 'ok' ? 'check' : 'x')}</span><span><b>${t}</b><span>${d}</span></span></li>`).join('')}</ul>`;
    const wins = h.panel('Wins and misses', '4 wins, 3 misses', `<div class="br-wm">
      <div><h4>Wins</h4>${wl('ok', [['18-mile long run', 'Your longest yet, at 8:49 a mile.'], ['Methods section sent', 'Dr. Reyes has it ahead of the Nov 15 draft.'], ['Photography: 23 portfolio selects', 'Portrait, brand and event collections shortlisted.'], ['$400 saved', 'Savings for 2026 at $11,920 of $15,000.']])}</div>
      <div><h4>Misses</h4>${wl('warn', [['In bed by 11:15 PM on 4 of 7 nights', 'Wednesday ran to 12:50 AM after lab work.'], ['Tempo run cut short', '7 of 8 miles on Wednesday.'], ['Dining $14 over plan', 'Two takeout nights during lab crunch.']])}</div>
    </div>`, { status: 'none' });

    const ahead = h.panel('This week, Oct 19 to 25', '44 mi planned', [
      ['Mon', 19, 'Recovery run 4 mi, lab meeting', 'Done', 'done'],
      ['Tue', 20, 'Research sync and an easy 6 mi', 'Today. Upload your resume by tonight', 'need'],
      ['Thu', 22, 'Career fair 10:00 AM to 1:00 PM, Lattice Pay at 2:00 PM', 'Six firms on your list', ''],
      ['Fri', 23, 'Marcus’s birthday', 'Nothing planned yet', 'need'],
      ['Sat', 24, 'Long run, 19 mi', 'Last 3 at goal pace', '']
    ].map(([d, n, t, m, tone]) => `<div class="ev br-ahead${tone === 'done' ? ' done' : ''}${n === 20 ? ' today' : ''}" tabindex="0"${ai(`${d}, Oct ${n}: ${t}\n${m}.`, 'event')}><time class="daybadge${n === 20 ? ' today' : ''}${tone === 'done' ? ' past' : ''}">${n}<small>${d}</small></time><div><div class="t">${t}</div><div class="s${tone === 'need' ? ' ember' : ''}">${m}</div></div></div>`).join(''));

    return h.pageHead('Week in review',
      'Oct 12 to 18, from Herald’s Sunday night review. You hit 42 of 43 miles, and dining ran $14 over.',
      readBtn(WEEK_SAY)) +
      training +
      `<div class="br-pair">${spending}${hangouts}</div><div class="br-pair wide">${wins}${ahead}</div>`;
  }

  /* ================= 2026 so far ================= */
  const DOY = 293, EXP = DOY / 365;   // Oct 20 is day 293
  const MSTART = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = MON.map((m, i) => new Date(2026, i, 1).toLocaleString('en-US', { month: 'long' }));
  /* the year line: a month scale over the goal rows; the notch marks today, a stop-tinted stretch shows how far behind a goal is */
  const yearHead = todayText => `<div class="br-yl-row br-yl-head" aria-hidden="true"><span></span><span class="trk">${MON.map((m, i) => `<span data-s="${m[0]}" style="left:${MSTART[i] / 365 * 100}%;width:${(MSTART[i + 1] - MSTART[i]) / 365 * 100}%">${m}</span>`).join('')}<em class="num">${todayText}</em></span><span></span><span></span></div>`;
  const goalRow = (name, detail, p, s, tone, desc, EXP) => {
    const lag = s === 'Behind' ? `<i class="gap" style="left:${(p * 100).toFixed(1)}%;width:${Math.max(0, EXP - p) * 100}%"></i>` : '';
    return `<div class="br-yl-row" tabindex="0"${ai(desc, 'metric')}><span class="n"><b>${name}</b><span>${detail}</span></span>
      <span class="trk"><i style="width:${(p * 100).toFixed(1)}%"></i>${lag}</span>
      <span class="v num">${Math.round(p * 100)}%</span><span class="st">${h.badge(s, tone === 'warn' ? 'stop' : tone === 'off' ? '' : 'go')}</span></div>`;
  };

  function year() {
    const goals = [
      ['Run 1,500 miles', '1,212 mi run', 1212 / 1500],
      ['Save and invest $15,000', '$11,920 put away across accounts', 11920 / 15000],
      ['Max the Roth IRA', '$4,200 of $7,000', 4200 / 7000, '$2,800 left; $467 a month gets you there by Apr 15'],
      ['Photography: publish the portfolio', '3 of 7 build stages complete', 3 / 7],
      ['Read 20 books', '14 read', 14 / 20],
      ['In bed by 11:15 PM on 200 nights', '151 nights', 151 / 200]
    ];
    const status = p => p >= EXP + 0.03 ? ['Ahead', 'done'] : p >= EXP - 0.03 ? ['On pace', ''] : ['Behind', 'warn'];
    const behind = goals.filter(g => status(g[2])[0] === 'Behind').length;
    const yline = h.panel('2026 goals', `${behind} of ${goals.length} behind`, `<div class="br-yl" style="--today:${(EXP * 100).toFixed(2)}%">${yearHead('Oct 20')}
      ${goals.map(([n, m, p, note]) => {
        const [s, tone] = status(p);
        return goalRow(n, s === 'Behind' && note ? note : m, p, s, tone === 'done' ? 'done' : tone === 'warn' ? 'warn' : '', `${n}\n${m}, ${Math.round(p * 100)}% of the goal with ${Math.round(EXP * 100)}% of the year gone. ${s}.${note ? ' ' + note + '.' : ''}`, EXP);
      }).join('')}
    </div>`, { status: behind ? 'warn' : 'ok', foot: 'The notch marks today. A bar that reaches it is on pace, and the red stretch shows how far behind.' });

    const months = [82, 95, 110, 121, 128, 118, 140, 156, 172, 90];
    const marathon = h.panel('Marathon under 3:45', 'Dec 6', `<div class="br-mara">
        <div class="stat-card">${h.stat('47 <small>days</small>', 'To race day', 'Week 12 of an 18-week block', 'lg')}</div>
        <div class="stat-card">${h.stat('3:41', 'Predicted finish', '4 min under goal, from Sunday’s 18', 'lg run')}</div>
        <div class="stat-card">${h.stat('18 <small>mi</small>', 'Longest run', 'Peak 20 mi on Oct 31', 'lg')}</div>
      </div>
      <div class="br-months-l">Miles each month</div>
      <div class="br-months" role="group" aria-label="Miles run each month in 2026, January to October so far">${months.map((v, i) =>
        `<div class="${i === 9 ? 'now' : ''}" tabindex="0"${ai(`${MONTH[i]}\n${v} miles${i === 9 ? ' so far, through Oct 20' : ''}.`, 'metric')}><i style="height:${Math.round(v / 180 * 72)}px"></i><b class="num">${v}</b><span>${MON[i]}</span></div>`).join('')}
        ${MON.slice(10).map(m => `<div class="future"><i></i><b></b><span>${m}</span></div>`).join('')}</div>`,
      { status: 'run', ai: 'Marathon under 3:45\nDec 6, 47 days out. Predicted 3:41 from recent long runs. Longest run 18 mi; peak 20 mi on Oct 31.', kind: 'project' });

    const intern = h.panel('Internships', 'Recruiter is searching', `
      <div class="item" tabindex="0"${ai('Summer 2026 internship\nDone. Data analytics intern, June to August; started a 401(k) with $600.', 'job')}>
        <div class="act"><span class="t">Summer 2026 internship</span>${h.badge('Done', 'go')}</div>
        <div class="s">Data analytics intern, June to August.</div></div>
      <div class="item" tabindex="0"${ai('Summer 2027 internship\n8 applications, 2 interviews and 1 offer, from Harbor & Pine, to answer by Nov 6. Recruiter is searching in Codex; Tailor tailors each resume.', 'job')}>
        <div class="act"><span class="t">Summer 2027 internship</span>${h.badge('In progress', 'arc')}</div>
        <div class="br-funnel">${h.stat('8', 'Applied')}${h.stat('2', 'Interviews')}${h.stat('1', 'Offer')}</div>
        <div class="s">Next: Lattice Pay round 2 on Thursday. Chris Novak at Kestrel Partners wants to talk.</div></div>`,
      { status: 'run', cls: 'br-intern' });

    const friends = [['Marcus', 'Marcus Lee', '1111101110'], ['Priya', 'Priya Shah', '1101111111'], ['Jordan', 'Jordan Ellis', '1001011000'], ['Sam', 'Sam Ortiz', '1111111111'], ['Taylor', 'Taylor Kim', '1111110111']];
    const seen = friends.reduce((a, f) => a + f[2].split('').filter(c => c === '1').length, 0);
    const matrix = h.panel('Every close friend, every month', `${seen} of 50 so far`, `<div class="br-mx">
      <div class="br-mx-row br-mx-head" aria-hidden="true"><span></span>${MON.map(m => `<span data-s="${m[0]}">${m}</span>`).join('')}<span></span></div>
      ${friends.map(([n, full, s]) => {
        const c = s.split('').filter(x => x === '1').length;
        const cells = MON.map((m, i) => i < 9 ? `<i class="${s[i] === '1' ? 'y' : ''}"></i>` : i === 9 ? `<i class="${s[i] === '1' ? 'y' : 'q'}"></i>` : '<i class="f"></i>').join('');
        return `<div class="br-mx-row"${n === 'Marcus' ? ' id="br-mx-marcus"' : ''} tabindex="0"${ai(`${full}\nSeen in ${c} of 10 months this year.${s[9] === '1' ? '' : ' Not seen yet in October.'}`, 'person')}><span class="n">${n}</span>${cells}<span class="v num">${c}/10</span></div>`;
      }).join('')}</div>`, { status: 'you', foot: `<span>Marcus and Jordan are still open for October. Marcus’s birthday Friday covers one.</span>${h.button('Plan Friday with Marcus', { attrs: 'data-act="chat" data-anchor="#br-mx-marcus" data-q="Plan Friday with Marcus for his birthday"' })}`, cls: 'br-mx-panel' });

    const hl = h.panel('Highlights so far', '', `<div class="br-hl">${[
      ['Apr', 'Half marathon PR, 1:41:20', 'note'], ['Jun', 'Two years with Alex', 'note'], ['Aug', 'Finished the summer internship', 'job'],
      ['Jul', 'Started building Helios', 'project'], ['Aug', 'VYCE / Solace: first capsule planned', 'project'], ['Oct', 'Longest run yet, 18 mi', 'note']
    ].sort((a, b) => MON.indexOf(a[0]) - MON.indexOf(b[0])).map(([m, t, k]) => `<div class="ev${m === 'Oct' ? ' now' : ''}" tabindex="0"${ai(`${t}\n${m} 2026.`, k)}><time>${m}</time><div class="t">${t}</div></div>`).join('')}</div>`, { status: 'none' });

    return h.pageHead('2026 so far',
      `Day ${DOY} of 365. Miles and savings are on pace. The Roth, the portfolio, reading and bedtime need a push.`,
      h.button('Ask Helios to plan the rest of 2026', { variant: 'ghost', icon: 'reticle', attrs: 'data-act="ask" data-q="Plan the rest of 2026 so I catch up on the goals that are behind"' })) +
      yline + marathon + intern + matrix + hl;
  }

  /* ================= Archived days ================= */
  const CLOSE16 = { label: 'Oct 16 close', rows: [['S&amp;P 500', '6,783.91', -0.21, 'sp500-16'], ['Nasdaq', '22,753.51', -0.34, 'nasdaq-16'], ['Dow', '48,034.09', 0.05, 'dow-16'], ['Gold', '$4,227.10<small>/oz</small>', 0.62, 'gold-16'], ['Your brokerage', '$18,229.60', -0.40, 'brk-16']] };
  const DAYS = {
    'day-1019': { title: 'Monday, October 19', prev: 'day-1018', next: 'today',
      sub: 'Herald wrote this at 5:30 AM. A light Monday: a lecture, lab meeting at <span class="nw">3:00 PM</span> and an easy 4 miles. Reply to Dr. Reyes about figure 2 before lab meeting.',
      say: 'Good morning, Daniel. It’s Monday, October 19.\n\nA light day: stochastic processes at 9:30, lab meeting at 3 in Lab 214, and a four-mile recovery run at 5:30. Dr. Reyes left comments on figure 2, so reply before lab meeting. Career fair registration closes tonight.\n\nMarkets dipped on Friday and your brokerage gave back 0.4 percent. Marcus’s birthday is Friday. Lights out by 11:15.',
      world: [['Senate votes this week on funding through Dec 12', 'The House passed the stopgap on Friday. Leaders of both parties expect it to clear the Senate by Wednesday.',
          'Federal research grants keep paying out, including the grant that funds Dr. Reyes’s lab.'],
        ['Chip makers report earnings this week', 'Three of the largest report Tuesday through Thursday, after a soft Friday for tech stocks.',
          'Your brokerage’s index funds lean on tech, so expect bigger swings than usual.']],
      night: [['Reader', 'Research lab', 'picked 2 papers from 141 new abstracts'], ['Librarian', 'Helios HQ', 'filed 176 notes'], ['Recruiter', 'Career office', 'found 3 new internship postings']],
      events: [[570, 75, 'Lecture: Stochastic processes', 'Hall 3'], [900, 60, 'Lab meeting', 'Lab 214'], [1050, 40, 'Recovery run, 4 mi', 'River loop']],
      went: [['Replied to Dr. Reyes about figure 2 before lab meeting', 'Done', 'done'], ['Registered for Thursday’s career fair', 'Done', 'done'],
        ['Recovery run, 4 mi at 9:18 a mile', 'Done', 'done'], ['In bed at 11:20 PM, 5 minutes late', 'Missed', 'warn'], ['Marcus’s birthday is Friday; nothing planned yet', 'Carried to today', 'need']],
      mail: [['Dr. Ana Reyes', 'Figure 2 comments', 'Replied 8:40 AM'], ['Career Center', 'Fair registration closes tonight', 'Registered'], ['Etsy', '3 new orders', 'Queued to pack']],
      markets: { ...CLOSE16, note: 'Friday was a soft day for tech; gold rose on rate-cut talk.' },
      well: [['4 mi', 'Recovery run', '9:18 a mile', true], ['11:20 <small>PM</small>', 'In bed', 'Goal 11:15 PM', false], ['2.6 L', 'Water', 'Goal 3.5 L on a run day', false], ['152 g', 'Protein', 'Goal 160 g', false]] },
    'day-1018': { title: 'Sunday, October 18', prev: 'day-1017', next: 'day-1019',
      sub: 'Herald wrote this at 5:30 AM. Long run day: 18 easy miles at <span class="nw">8:00 AM</span>, brunch with Alex, then a call with Priya. Mom is waiting on Thanksgiving dates.',
      say: 'Good morning, Daniel. It’s Sunday, October 18.\n\nLong run day: 18 easy miles on the Greenway trail at 8, about 2 hours 40. Take two gels and finish with fuel for brunch with Alex at 1. You have a call with Priya at 7 about her PhD applications.\n\nMom asked about Thanksgiving dates last night. Your Chase statement is ready: $1,284.17, due November 3. Lights out by 11:15.',
      world: [['September inflation came in cooler than expected', 'Prices rose 0.2% for the month. Economists now see a rate cut at the Fed’s late-October meeting as likely.',
          'A cut would lower savings rates. Your Ally HYSA at 4.10% APY would likely follow within weeks.'],
        ['Gas prices fall for a fourth straight week', 'The national average is down about 9 cents since late September as demand eases after summer.',
          'Your transport spending is running under plan this month.']],
      night: [['Reader', 'Research lab', 'picked 4 papers from 97 new abstracts'], ['Librarian', 'Helios HQ', 'filed 152 notes'], ['Triage', 'Helios HQ', 'cleared 22 emails']],
      events: [[480, 159, 'Long run, 18 mi', 'Greenway trail'], [780, 75, 'Brunch with Alex', 'Juniper Café'], [1140, 45, 'Call with Priya', 'Phone']],
      went: [['18-mile long run in 2:38:46, your longest yet', 'Done', 'done'], ['Brunch with Alex', 'Done', 'done'], ['45-minute call with Priya about her PhD applications', 'Done', 'done'],
        ['Mom’s Thanksgiving question', 'Snoozed to Tuesday', 'need'], ['Weekly review written', 'Done', 'done', 'week']],
      mail: [['Mom', 'Thanksgiving dates?', 'Snoozed to Tuesday', 'need'], ['Chase', 'Statement ready: $1,284.17 due Nov 3', 'Reminder set for Nov 1']],
      markets: { ...CLOSE16, label: 'Closed, Friday’s close', note: 'Markets were closed for the weekend.' },
      well: [['18 mi', 'Long run', '8:49 a mile', true], ['11:25 <small>PM</small>', 'In bed', 'Goal 11:15 PM', false], ['3.6 L', 'Water', 'Goal 3.5 L on a run day', true], ['171 g', 'Protein', 'Goal 160 g', true]] },
    'day-1017': { title: 'Saturday, October 17', prev: null, next: 'day-1018',
      sub: 'Herald wrote this at 5:30 AM. An easy 5 miles, the farmers market with Alex, then 7 print shop orders to pack before bouldering with Taylor.',
      say: 'Good morning, Daniel. It’s Saturday, October 17.\n\nAn easy five miles on the River loop at 7:30, then the farmers market with Alex at 10. Seven print shop orders are ready to pack at 1, and bouldering with Taylor is at 4.\n\nTaylor sent edits to the poster abstract. Tomorrow is your 18-mile long run, so get to bed early tonight.',
      world: [['House passes stopgap funding through Dec 12', 'The bill passed with votes from both parties and now goes to the Senate next week.',
          'Federal research grants keep paying out, including the grant that funds Dr. Reyes’s lab.'],
        ['September retail sales beat forecasts', 'Sales rose 0.6%, led by online shopping, ahead of the holiday season.',
          'Holiday orders for the print shop usually pick up in early November.']],
      night: [['Reader', 'Research lab', 'picked 2 papers from 88 new abstracts'], ['Librarian', 'Helios HQ', 'filed 131 notes'], ['Recruiter', 'Career office', 'found 2 new internship postings']],
      events: [[450, 45, 'Recovery run, 5 mi', 'River loop'], [600, 90, 'Farmers market with Alex', 'Main Street'], [780, 90, 'Pack 7 print shop orders', 'Home'], [960, 120, 'Bouldering with Taylor', 'Granite gym']],
      went: [['Packed and shipped 7 print shop orders', 'Done', 'done'], ['Sent poster abstract edits to Taylor after bouldering', 'Done', 'done'],
        ['In bed at 10:30 PM, early for Sunday’s long run', 'Done', 'done'], ['Chase statement flagged for Sunday', 'Carried over', 'need']],
      mail: [['Etsy', '7 orders ready to ship', 'Shipped'], ['Taylor Kim', 'Poster abstract edits', 'Replied 5:50 PM']],
      markets: { ...CLOSE16, label: 'Closed, Friday’s close', note: 'Markets were closed for the weekend.' },
      well: [['5 mi', 'Recovery run', '9:40 a mile', true], ['10:30 <small>PM</small>', 'In bed', 'Goal 11:15 PM', true], ['2.2 L', 'Water', 'Goal 3.5 L on a run day', false], ['138 g', 'Protein', 'Goal 160 g', false]] }
  };

  function day(ctx) {
    const d = DAYS[ctx.page];
    const short = d.title.replace(/,.*/, '');
    const events = d.events.map(([t, dur, title, place]) => ({ t, d: dur, title, meta: place, ai: `${title}\n${short} at ${h12(t)}, ${place}. Done.` }));
    const nav = h.button('Previous day', { icon: 'chevron-left', attrs: d.prev ? `data-act="go" data-page="${d.prev}"` : 'disabled aria-disabled="true"' }) +
      h.button(d.next === 'today' ? 'Today' : 'Next day', { icon: 'chevron-right', cls: 'br-next', attrs: `data-act="go" data-page="${d.next}"` });
    const night = d.night.map(([n, w, did]) => `${agent(n, w)} ${did}`);
    const cal = h.panel('Calendar', `${events.length} events`, ruler({ events }), { cls: 'br-day', status: 'off',
      foot: `Overnight, ${night.slice(0, -1).join(', ')}, and ${night[night.length - 1]}.` });
    const world = h.panel('Politics and world', `${d.world.length} stories`, d.world.map(news).join(''), { status: 'none' });
    const went = h.panel('How it went', 'Written 11:40 PM', d.went.map(([t, s, tone, link]) =>
      `<div class="item" tabindex="0"${ai(`${t}\n${short}: ${s}.`, 'note')}><div class="act"><span class="t">${t}</span>${link ? `<a class="pill done" href="#/briefing/${link}">${s}</a>` : h.pill(s, tone === 'done' ? 'done' : tone)}</div></div>`).join(''));
    const mail = h.panel('Email that morning', `${d.mail.length} flagged`, d.mail.map(([f, s, o, tone = 'done']) =>
      `<div class="item" tabindex="0"${ai(`Email from ${f}: ${s}\n${o}.`, 'email')}><div class="br-mail-top"><span class="br-from">${f}</span></div><div class="act"><span class="t">${s}</span>${h.pill(o, tone)}</div></div>`).join(''), { status: 'none' });
    const markets = h.panel('Markets', d.markets.label, d.markets.rows.map(([n, v, dl]) =>
      mk(n, v, dl, `${n.replace('&amp;', '&')}\n${v.replace(/<[^>]+>/g, '')}, ${dl >= 0 ? 'up' : 'down'} ${Math.abs(dl)}% at the Oct 16 close.`, boardHref(n), false)).join(''),
      { cls: 'br-past-mkt', head: OPEN_MARKETS, foot: d.markets.note });
    const well = h.panel('Wellness', `${d.well.filter(w => w[3]).length} of ${d.well.length} goals met`, `<div class="br-goals">${d.well.map(([v, l, s, ok]) =>
      `<div tabindex="0"${ai(`${l} on ${short}\n${v.replace(/<[^>]+>/g, '')}. ${s}. ${ok ? 'Met' : 'Missed'}.`, 'metric')}>${h.stat(v.replace(/ (mi|L|g)$/, ' <small>$1</small>'), `<span class="dot ${ok ? 'ok' : 'off'}" aria-hidden="true"></span>${l}`, s)}</div>`).join('')}</div>`);
    return h.pageHead(d.title, d.sub, readBtn(d.say) + nav) + cal + mail + well + went + markets + world;
  }


  /* ================= Live: Herald's notes from the brain ================= */
  /* Today, This week, 2026 so far and past days render the briefing notes Herald writes into the vault
     (Briefings/Daily, Weekly, Yearly). Nothing here is sample data; a missing note says when the next one comes. */
  const LS = () => S().live || (S().live = { notes: {}, loading: {}, errors: {}, generation: 0 });
  let refreshTimer;
  /* not Overnight or Watches: a redraw there would wipe a half-typed form */
  const redraw = () => { if (H.current.section === 'briefing' && H.viewFor('briefing', H.current.page).renderOnData !== false) H.rerender(); };
  function invalidate(defer = false) {
    const L = LS();
    L.generation++; L.notes = {}; L.loading = {}; L.errors = {}; L.refreshing = defer;
    clearTimeout(refreshTimer);
    const render = () => { L.refreshing = false; redraw(); };
    if (defer) refreshTimer = setTimeout(render, 50); else render();
  }
  H.on('source', ({ type }) => { if (type === 'notes' || type === 'reconnect') invalidate(true); });
  function notes(kind) {
    const L = LS();
    if (L.refreshing) return;
    if (!L.notes[kind] && !L.loading[kind] && !L.errors[kind]) {
      const generation = L.generation;
      L.loading[kind] = true;
      H.call('GET', `/api/notes?folder=Briefings/${encodeURIComponent(kind)}`).then(list => {
        if (generation !== L.generation) return;
        L.notes[kind] = list; if (kind === 'Daily') pastTree(list);
      }, err => {
        if (generation === L.generation) { L.notes[kind] = []; L.errors[kind] = err.message; }
      }).finally(() => {
        if (generation !== L.generation) return;
        L.loading[kind] = false; redraw();
      });
    }
    return L.notes[kind];
  }
  const dateTitle = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const paras = text => String(text || '').trim().split(/\n{2,}/).map(p => `<p>${esc(p)}</p>`).join('');
  const pct = v => v == null ? '<span class="muted">unavailable</span>' : `<span class="delta ${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : ''}${v.toFixed(2)}%</span>`;
  const SYM = { '^spx': 'S&amp;P 500', '^ndq': 'Nasdaq', '^dji': 'Dow' };
  const waiting = (title, when, kind = 'Daily') => h.pageHead(title, LS().errors[kind] ? `Briefings are unavailable: ${esc(LS().errors[kind])}` : when) + h.empty('Nothing here yet.', LS().errors[kind] ? h.button('Retry', { attrs: 'data-act="retry-notes"' }) : '');
  const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  function pastTree(list) {
    const brief = H.sections.find(x => x.id === 'briefing'), group = brief && brief.tree.find(pastGroup);
    if (!group) return;
    const days = list.filter(n => n.date < localDate()).slice(0, 7);
    group.items = days.map(n => ({ id: 'past-' + n.date, label: new Date(n.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), icon: 'note', kind: 'note' }));
    H.addViews('briefing', Object.fromEntries(days.map(n => ['past-' + n.date, { render: () => { const current = notes('Daily'); const found = current && current.find(x => x.date === n.date); return found ? liveDay(found, false) : waiting('Past briefing', 'This briefing is no longer available.'); }, mount, live: true }])));
    if (H.current.section === 'briefing') H.buildTree();
  }

  function liveDay(n, isToday) {
    const st = S();
    const events = H.eventsBetween(H.data.collection('events', []), n.date, n.date).filter(e => !e.allDay && e.s != null)
      .sort((a, b) => a.s - b.s).map(e => ({ t: e.s, d: Math.max(15, e.e - e.s), title: esc(e.title), meta: esc(e.loc), ai: `${e.title}\n${h12(e.s)}${e.loc ? ', ' + e.loc : ''}.` }));
    const cal = h.panel('Calendar', `${events.length} event${events.length === 1 ? '' : 's'}`, events.length ? ruler({ events }) : h.empty('Nothing on the calendar.'), { cls: 'br-day' });
    const mailRows = (n.mail || []).map(x => {
      const m = MAIL.find(r => r.id === x.id) || x, sent = st.sent[x.id] || m.status === 'sent';
      const draft = x.draft && !sent ? `<div class="br-draft"><div class="br-draft-who">Draft by Helios, in your voice</div><p>${esc(x.draft)}</p>
        <div class="acts">${isToday ? h.button('Send reply', { size: 'sm', icon: 'send', attrs: `data-act="send-live" data-id="${esc(x.id)}"` }) : ''}</div></div>` : '';
      return `<div class="item br-mail${sent ? ' sent' : ''}" tabindex="0"${ai(`Email from ${x.from}: ${x.subj}`, 'email')}>
        <div class="br-mail-top"><span class="br-from">${esc(x.from)}</span>${x.due ? `<time class="num">Due ${esc(x.due)}</time>` : ''}</div>
        <div class="act"><span class="t">${esc(x.subj)}</span>${sent ? h.pill('Sent', 'done') : ''}</div>${draft}</div>`;
    }).join('');
    const mail = h.panel('Email to act on', `${(n.mail || []).length} flagged`, mailRows || h.empty('No email needs you.'), { status: (n.mail || []).length ? 'you' : 'ok' });
    const marketRows = (n.markets || []).map(m => `<a class="mk" href="#/briefing/domestic"><div class="n">${SYM[m.sym] || esc(m.sym)}</div>${pct(m.pct)}</a>`).join('') +
      `<a class="mk" href="#/briefing/metals"><div class="n">Gold</div>${pct(n.gold)}</a>`;
    const hold = n.holdings || {};
    const markets = h.panel('Markets', 'Last close', `<div class="br-hero" tabindex="0"><div class="n">Your holdings<b>${h.money(hold.total || 0)}</b><span class="num">${pct(hold.dayPct)} today</span></div></div>` + `<div class="br-tiles">${marketRows}</div>`, { cls: 'br-mkt', head: OPEN_MARKETS });
    const world = h.panel('News', `${(n.news || []).length} stories`, (n.news || []).map(x =>
      `<div class="item br-news" tabindex="0"${ai(`${x.title}\n${x.source}. ${x.why}`, '', ['What does this mean for me?'])}><div class="t">${/^https?:\/\//.test(x.link) ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>` : esc(x.title)}</div>
        <div class="s">${esc(x.source || '')}</div>${x.why ? `<p class="br-why"><b>For you</b>${esc(x.why)}</p>` : ''}</div>`).join('') || h.empty('No news came in.'), { status: 'none' });
    const roster = H.data.collection('people', []), reach = n.people || [];
    const people = h.panel('Reach out', `${reach.length} ${reach.length === 1 ? 'person' : 'people'}`, reach.length ? `<div class="rows br-people">${reach.map(x => {
      const p = roster.find(r => r.id === x.id), ini = p ? p.ini : String(x.name || '').split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('');
      return `<div class="row" tabindex="0"${ai(`${x.name}\n${x.why}`, 'person')}><span class="row-lead">${h.avatar(ini)}</span>
        <span class="row-main"><a class="row-title br-plink" href="#/pillars/${encodeURIComponent('social:' + (p ? p.circle : 'Friendship'))}" data-person="${esc(x.id)}">${esc(x.name)}</a><span class="row-meta">${esc(x.why)}</span></span></div>`;
    }).join('')}</div>` : h.empty('Nobody to reach out to today.'));
    const prose = h.panel("Herald's briefing", 'Written by the local model', `<div class="br-prose">${paras(n.body)}</div>`, { status: 'none' });
    return h.pageHead(dateTitle(n.date), esc(n.headline || ''), readBtn(n.body || '', H.live && n.path) + h.button('Ask about this briefing', { icon: 'reticle', attrs: `data-act="ask" data-q="What should I focus on today?" data-ref="${esc(n.path || '')}"` })) +
      (isToday ? H.briefingPriorities.render() : '') +
      SECTIONS.filter(([id]) => !isToday || !H.prefs.flag('briefHide-' + id)).map(([id]) => id === 'changed' ? (isToday ? H.briefingPriorities.changed() : '') : { cal, prose, mail, people, markets, world }[id]).join('') + (isToday ? sections() : '');
  }
  const SECTIONS = [['changed', 'What changed'], ['cal', 'Calendar'], ['prose', 'Herald’s briefing'], ['mail', 'Email to act on'], ['people', 'Reach out'], ['markets', 'Markets'], ['world', 'News']];
  const sections = () => `<details class="br-sections"${document.querySelector('.br-sections')?.open ? ' open' : ''}><summary>Choose sections</summary>${SECTIONS.map(([id, label]) =>
    `<label><input type="checkbox" data-brief-section="${id}"${H.prefs.flag('briefHide-' + id) ? '' : ' checked'}> ${label}</label>`).join('')}</details>`;
  function liveToday() {
    const list = notes('Daily');
    if (!list) return h.skeleton('Today');
    const n = list.find(n => n.date === localDate());
    if (!n) return waiting('Today', "Herald hasn't written a briefing yet. The next one arrives at 5:30 AM.") + H.briefingPriorities.render() + H.briefingPriorities.changed();
    return liveDay(n, true);
  }
  function liveWeek() {
    const list = notes('Weekly');
    if (!list) return h.skeleton('This week');
    const n = list[0]; if (!n) return waiting('This week', 'The weekly review is written Sunday night.', 'Weekly');
    const rows = (n.spending || []).map(x => {
      const s = Math.round(x.spent), p = x.budget == null ? null : Math.round(x.budget), name = esc(x.category);
      return spendRow(name, s, p, `${name}\n$${s} spent${p == null ? '' : ` of a $${p} weekly budget${s > p ? `, $${s - p} over` : ''}`}.`);
    }).join('');
    return h.pageHead('This week', `${esc(n.weekStart)} to ${esc(n.weekEnd)}. ${n.events} event${n.events === 1 ? '' : 's'} on the calendar.`) +
      h.panel('Spending', 'Against your weekly budget', rows ? `<div class="br-spend">${rows}</div>` : h.empty('No spending recorded.')) +
      h.panel('Review', 'Written by Herald', `<div class="br-prose">${paras(n.body)}</div>`, { status: 'none' });
  }
  function liveYear() {
    const list = notes('Yearly');
    if (!list) return h.skeleton('2026 so far');
    const n = list[0]; if (!n) return waiting('2026 so far', 'Refreshed with the weekly review on Sunday night.', 'Yearly');
    const EXP = (n.day || 0) / 365;
    /* the same year line as the mock: bars against the day's notch, behind goals tinted stop, status as a pill */
    const rows = (n.goals || []).map(g => {
      const none = g.actual == null, p = none ? 0 : Math.min(1, g.actual / g.target), st = String(g.status || '');
      const s = none ? 'No data yet' : st.charAt(0).toUpperCase() + st.slice(1);
      const tone = none ? 'off' : /behind|over/.test(st) ? 'warn' : st === 'on pace' ? '' : 'done';
      return goalRow(esc(g.label), none ? 'No data yet' : esc(`${g.actual} of ${g.target} ${g.unit}`), p, esc(s), tone, `${g.label}\n${none ? 'No data yet' : `${g.actual} of ${g.target} ${g.unit}, ${st}`}.`, EXP);
    }).join('');
    return h.pageHead('2026 so far', `Day ${n.day} of 365.`) + h.panel('Goals', 'Pace against the year', rows ? `<div class="br-yl" style="--today:${(EXP * 100).toFixed(2)}%">${yearHead(`Day ${n.day}`)}${rows}</div>` : h.empty('Add goals in System/Goals.md.'));
  }
  async function sendLive(m) {
    try {
      const token = await H.auth.stepUp();
      await H.call('POST', `/api/mail/${encodeURIComponent(m.id)}/send`, { version: m.version }, { 'X-Helios-StepUp': token });
      S().sent[m.id] = true; H.rerender(); H.toast(`Sent your reply to ${m.send.to}`);
    } catch (err) { H.toast(/not found|404/i.test(err.message) ? 'Send replies from the browser, where your passkey works.' : `Not sent: ${err.message}`); }
  }
  /* The exact account, recipient, subject and body the brain will send, shown before the passkey. */
  function confirmSend(id) {
    const m = MAIL.find(r => r.id === id);
    if (!m || !m.send) { H.toast('This draft is no longer available.'); return; }
    H.openDialog({ title: 'Send this reply?', text: `Sends from ${m.send.account} after your passkey.`, submit: 'Send with passkey',
      fields: `<dl class="br-send"><dt>To</dt><dd>${esc(m.send.to)}</dd><dt>Subject</dt><dd>${esc(m.send.subject)}</dd></dl><p class="br-send-body">${esc(m.send.body)}</p>`,
      onSubmit() { sendLive(m); return true; } });
  }

  /* ================= behaviour ================= */
  function mount(el) {
    el.addEventListener('change', e => {
      const id = e.target.dataset.briefSection;
      if (!id) return;
      H.prefs.set('briefHide-' + id, e.target.checked ? '' : '1');
      H.rerender();
      document.querySelector(`[data-brief-section="${id}"]`)?.focus();
    });
    const stopPriorities = H.live && H.current.page === 'today' ? H.briefingPriorities.mount(el) : null;
    const onClick = (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || !el.contains(b)) return;
      if (e.target.closest('a[href]') || (b.matches('.row,.br-mini') && e.target.closest('.br-draft'))) return;
      const st = S(), act = b.dataset.act, item = b.closest('[data-ai]');
      if (act === 'retry-notes') { invalidate();
      } else if (act === 'read') {
        const note = b.dataset.note;
        if (note && H.voice) {
          if (H.voice.reading() === note) H.voice.stop();
          else H.voice.read(note);
          return;
        }
        if (b.getAttribute('aria-pressed') === 'true') return;
        const lab = b.querySelector('span');
        b.setAttribute('aria-pressed', 'true'); lab.textContent = 'Reading aloud';
        if (!H.panel.isOpen() && innerWidth > 1099) H.panel.open();
        const spoken = H.say(b.dataset.say, { context: 'Briefing: ' + document.querySelector('.page-head h1').textContent });
        Promise.resolve(spoken)
          .finally(() => { if (b.isConnected) { b.setAttribute('aria-pressed', 'false'); lab.textContent = 'Read it to me'; } });
      } else if (act === 'draft') {
        st.open = st.open === b.dataset.id ? null : b.dataset.id;
        H.rerender();
        const d = st.open && el.ownerDocument.getElementById('br-d-' + st.open);
        if (d) d.scrollIntoView({ block: 'nearest', behavior: H.motion.reduced() ? 'auto' : 'smooth' });
      } else if (act === 'send') {
        const m = MAIL.find(x => x.id === b.dataset.id);
        if (!m || !H.policy.execute('triage','send',{approved:true,detail:'Send reply to '+m.from},()=>{ st.sent[m.id] = '9:52 AM'; st.open = null; }).ok) return;
        H.rerender();
        H.toast(`Sent your reply to ${m.from}`, { action: { label: 'Undo', run: () => { delete st.sent[m.id]; H.rerender(); } } });
      } else if (act === 'send-live') {
        confirmSend(b.dataset.id);
      } else if (act === 'hand') {
        st.handed = true; H.rerender();
        H.toast('Handed to Tailor. Your resume will be ready by 3:00 PM.');
      } else if (act === 'chat') {
        H.openMiniChat({ anchor: (b.dataset.anchor && el.querySelector(b.dataset.anchor)) || item || b, question: b.dataset.q });
      } else if (act === 'ask') {
        H.panel.ask(b.dataset.q, { title: document.querySelector('.page-head h1').textContent, context: 'Briefing page', ref: b.dataset.ref || undefined });
      } else if (act === 'go') {
        H.navigate('briefing', b.dataset.page);
      }
    };
    const onChange = (e) => { const i = e.target.dataset && e.target.dataset.supp; if (i != null) S().supp[i] = e.target.checked; };
    el.addEventListener('click', onClick);
    /* rows that act as one target respond to Enter and Space like a button */
    el.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.row[data-act],.br-mini[data-act]')) { e.preventDefault(); e.target.click(); }
    });
    el.addEventListener('change', onChange);
    const offVoice = H.on('voice', () => {
      el.querySelectorAll('[data-act="read"][data-note]').forEach(b => {
        const reading = H.voice.reading() === b.dataset.note;
        b.setAttribute('aria-pressed', String(reading));
        b.querySelector('span').textContent = readLabel(reading);
      });
    });
    return () => { stopPriorities?.(); offVoice(); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); };
  }

  H.addViews('briefing', {
    today: { render: () => H.live ? liveToday() : today(), mount, live: true },
    week: { render: () => H.live ? liveWeek() : week(), mount, live: true },
    year: { render: () => H.live ? liveYear() : year(), mount, live: true },
    ...Object.fromEntries(['day-1019', 'day-1018', 'day-1017'].map(id => [id, { render: ctx => H.live ? waiting('Past briefing', 'This briefing isn’t in your vault.') : day(ctx), mount, live: true }]))
  });
  /* live: past briefings are Herald's notes (pastTree fills the group); the prototype's sample days never show */
  if (H.live) H.on('start', () => { const g = H.sections.find(x => x.id === 'briefing').tree.find(pastGroup); if (g && g.items.some(n => /^day-/.test(n.id))) g.items = []; });
})();
