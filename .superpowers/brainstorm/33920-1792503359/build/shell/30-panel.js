/* Helios shell: the Helios panel (right dock), Helios.say, Helios.compose and Helios.panel.
   Builds into #helios-panel on 'start'. Owns .app.panel-hidden, #orb-fab, #panel-grip
   and .helios-panel.collapsed. Emits 'panel' {open} whenever the panel opens or closes. */
(function () {
  var H = window.Helios = window.Helios || {};
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return (H.h && H.h.esc) ? H.h.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ic(name, cls) { return H.icon ? H.icon(name, cls) : ''; }

  /* ---------- canned replies ---------- */
  var REPLIES = {
    briefing: 'Research sync with Dr. Reyes at 10:00 in Lab 214, career fair prep at 1:30 on Zoom, and an easy 6 miles on the River loop at 6:00. Two emails want replies before noon, and Marcus’s birthday is Friday.',
    progress: 'It’s on track. Each step posts to Live activity as it finishes, and anything that needs your approval waits here for you. Nothing goes out on its own.',
    bill: 'Chase Sapphire ••4412 has a $1,284.17 statement due Nov 3, on autopay from checking. Amex Gold ••1007 has $678.40 due Nov 9, and autopay is off. I can read your card statements but can’t make payments, so pay the Amex in its app and I’ll confirm when it posts.',
    email: 'Two need you before noon. Chris Novak wants times to chat next week; I’d offer Tuesday or Thursday after 2. Dr. Reyes wants three highlights for your recommendation letter. Triage sorted the other 12 at 9:45.',
    run: 'Tonight is an easy 6 miles on the River loop, conversational pace. You’re 47 days out from the Dec 6 marathon with an 18 mile long run behind you, so under 3:45 is still realistic. Getting to bed by 11:15 will help more than any extra mile this week.',
    money: 'Net worth is about $42,180. Chase Sapphire has $1,284.17 due Nov 3 and Amex Gold $678.40 due Nov 9, and checking at $3,380.55 covers both. You’ve put $4,200 of $7,000 into the Roth for 2026, so $2,800 of room is left.',
    invest: 'Your Fidelity brokerage closed at $18,430.12 yesterday, up 1.10%, and the S&P 500 was up 0.42%. I can track and explain the numbers, but I’m not a licensed advisor, so I won’t tell you what to buy or sell.',
    people: 'Marcus’s birthday is Friday and it’s been five weeks. He just started the fintech job in Austin and is training for his first half marathon, so a call plus something for race day would land. Want a draft that beats “hbd”?',
    agents: '5 of 13 agents are working and 7 are scheduled. Sync is waiting on you to approve the Google Calendar MCP install in Cursor, and Recruiter has 3 internship applications ready for your review. Herald writes tomorrow’s briefing at 5:30 AM.',
    build: 'Builder is on step 4 of 7 of the print shop landing page in Claude Code, laying out the product grid. You’ll get a preview link after step 5, the checkout embed.',
    fallback: 'Got it. I’ll check your vault and calendar and come back with a short answer. If you want it handled end to end, say so and I’ll hand it to an agent.'
  };
  var KEYS = [
    ['invest', /\b(invest|stock|portfolio|brokerage|fidelity|s&p|nasdaq|dow|market|gold|buy|sell)\b/],
    ['progress', /\b(how far|far along|progress|waiting on|how (much )?long(er)?|eta|status)\b/],
    ['bill', /\b(bills?|statements?|pay(ment|ing)?|minimum due)\b/],
    ['email', /\b(e-?mails?|inbox|repl(y|ies)|mail|thread|chris|novak)\b/],
    ['run', /\b(run|runs|running|train|training|marathon|miles?|triathlon|race|pace|workout|sleep|protein|supplements?)\b/],
    ['money', /(\$|\bmoney\b|balance|budget|card|chase|amex|spend|net worth|sav(e|ing)|hysa|ally|checking|roth|ira|401|due\b|bill)/],
    ['people', /\b(marcus|priya|jordan|sam|taylor|mom|dad|alex|reyes|birthday|friend|friends|people|text|call)\b/],
    ['agents', /\b(agents?|scout|sketch|ledger|lister|builder|recruiter|tailor|reader|scribe|herald|librarian|sync|triage|city)\b/],
    ['build', /\b(build|landing|page|site|website|code|deploy|claude code|codex|cursor|job)\b/],
    ['briefing', /\b(today|briefing|morning|schedule|calendar|day|plan|agenda|what'?s on)\b/]
  ];
  function bucket(text) {
    for (var i = 0; i < KEYS.length; i++) if (KEYS[i][1].test(text)) return KEYS[i][0];
    return '';
  }
  function normCtx(c) {
    if (!c) return { title: '', text: '' };
    if (typeof c === 'string') return { title: c, text: '' };
    return { title: c.title || c.label || '', text: c.context || c.text || c.description || '' };
  }
  var DRAFTS = {
    people: 'Happy early birthday! Free for a run or dinner this weekend? It’s been way too long.',
    email: 'Thanks for reaching out. I’m free Tuesday or Thursday after 2 next week. Does either work for you?',
    run: 'Moving tonight’s easy run to tomorrow morning; keeping it at 6 miles, conversational pace.',
    fallback: 'Quick update: I’m on it and will have more by Friday.'
  };

  /* Believable canned reply for a prompt, optionally about an item ({title, context} or a title string). */
  H.compose = function (prompt, context) {
    var c = normCtx(context), p = String(prompt || '').toLowerCase();
    var b = bucket(p) || bucket((c.title + ' ' + c.text).toLowerCase());
    var body = REPLIES[b] || REPLIES.fallback;
    if (!c.title) return body;
    var detail = c.text ? ' ' + c.text.replace(/\s+$/, '').replace(/([^.!?])$/, '$1.') : '';
    var t = c.title.replace(/([^.!?])$/, '$1.');   /* a title that ends in ? or . keeps its own mark */
    if (/^summar/.test(p)) return 'Here’s the short version of ' + t + detail + (b ? ' ' + body : '');
    if (/^explain/.test(p)) return c.title + ', explained.' + detail + ' ' + body;
    if (/^(draft|write)\b/.test(p)) return 'Here’s a first draft about ' + c.title + ':\n\n“' + (DRAFTS[b] || DRAFTS.fallback) + '”\n\nWant it warmer, shorter, or sent as is?';
    if (!b) return 'About ' + c.title + ':' + (detail || ' I have it in your vault.') + ' Tell me what you need and I’ll take it from there.';
    return body;
  };

  /* ---------- markup ---------- */
  var NOW = '9:52 AM'; /* the prototype's sample clock (Tuesday, October 20, 2026) */
  function token(name, nav, ai, kind, pid) {
    return '<a class="token" href="#" data-nav="' + esc(nav) + '"' + (pid ? ' data-person="' + esc(pid) + '"' : '') + ' data-ai="' + esc(ai) + '" data-ai-kind="' + (kind || 'person') +
      '" data-ai-label="' + esc(name) + '" data-ai-context="' + esc(ai) + '">' + esc(name) + '</a>';
  }
  function who(name, time) {
    return '<div class="who"><b>' + esc(name || 'Helios') + '</b><span>' + esc(time || NOW) + '</span></div>';
  }
  function entry(me, time) { return '<div class="entry ' + (me ? 'me' : 'ai') + '">' + who(me ? 'Daniel' : 'Helios', time); }

  var SEED = [
    '<div class="day">Today</div>',
    '<div class="entry ai" data-ai="Morning briefing from Herald, 5:30 AM: 2 emails need replies, 3 events on your calendar, 1 birthday this week" data-ai-kind="note" tabindex="0">' + who('Helios', '5:30 AM') +
      '<p>Herald’s morning briefing is ready. Markets closed up, and gold slipped.</p>' +
      '<ul><li><b>2</b>emails need replies</li><li><b>3</b>events on your calendar</li><li><b>1</b>birthday this week</li></ul>' +
      '<div class="acts"><button class="btn sm" type="button" data-nav="briefing|today">Open briefing</button></div></div>',
    entry(true, '9:41 AM') + '<p>What’s on today?</p></div>',
    entry(false, '9:41 AM') +
      '<p>Research sync with ' + token('Dr. Ana Reyes', 'pillars|social:Mentorship', 'Dr. Ana Reyes, your mentor and research lab lead. Research sync today at 10:00 in Lab 214; paper draft due Nov 15.', 'person', 'reyes') +
      ' at 10:00 in Lab 214. Two emails want replies before noon, one from ' +
      token('Chris Novak', 'pillars|social:Professional network', 'Chris Novak, recruiter at Kestrel Partners, a quant firm. Asked for times to chat next week.', 'person', 'chris') + '.</p>' +
      '<p>Easy 6 miles on the River loop at 6:00. ' +
      token('Marcus Lee', 'pillars|social:Friendship', 'Marcus Lee, from College and the Gym crew. Birthday Friday, Oct 23. Last seen 5 weeks ago.', 'person', 'marcus') +
      '’s birthday is Friday, and it’s been five weeks.</p>' +
      '<div class="acts"><button class="btn sm" type="button" data-nav="pillars|social:Friendship" data-person="marcus">Plan something with Marcus</button></div></div>'
  ].join('');

  var MODELS = [
    ['Auto', 'Helios picks the best model for each task'],
    ['Claude', 'Claude in the cloud, for long reasoning'],
    ['Codex', 'Codex in the cloud, for code changes'],
    ['Local general', 'Helios General 235B on the Mac Studio'],
    ['Local coder', 'Helios Coder 80B on the Mac Studio']
  ];
  var ATTACH = [
    ['Pace Club tech pack.pdf', 'Clothing line, edited yesterday', 'note'],
    ['Trail map print sizes.csv', 'Print shop, edited Oct 16', 'note'],
    ['Resume, fall 2026.pdf', 'Career, edited Oct 14', 'note']
  ];
  var RECENT = [['Print shop landing page', 'chat-print'], ['Internship research', 'chat-intern'], ['Triathlon base plan', 'chat-tri']];

  /* seeded tabs 2 and 3: a running job that needs one decision, and a live research thread */
  function card(title, meta, pct, steps, nav) {
    var pr = H.h && H.h.progress ? H.h.progress(pct, { steps: steps, size: 'sm', label: title + ' progress' }) : '';
    return '<div class="task-card" tabindex="0" data-ai="' + esc(title + '\n' + meta) + '" data-ai-kind="job">' +
      '<div class="tc-top"><span class="tc-title">' + esc(title) + '</span></div><div class="tc-meta">' + esc(meta) + '</div>' + pr +
      '<div class="acts"><button class="btn sm" type="button" data-nav="' + nav + '">Open job</button></div></div>';
  }
  function seedPrint() {
    return '<div class="day">Today</div>' +
      entry(true, '9:12 AM') + '<p>Build the print shop landing page in Claude Code. Product grid, checkout embed, mobile first.</p></div>' +
      entry(false, '9:14 AM') + '<p>Builder picked it up in Claude Code. It’s seven steps, and you’ll get a preview link after step 5, the checkout embed.</p>' +
        card('Landing page build', 'Builder in Claude Code, step 4 of 7', 58, 7, 'command|jobs') + '</div>' +
      entry(false, '9:48 AM') + '<p>Builder needs one decision before step 5: which print leads the hero? The Mt. Tam trail map sold best this month, 9 of 23 orders.</p>' +
        '<div class="acts"><button class="btn sm" type="button" data-q="Use the Mt. Tam print for the hero">Use Mt. Tam</button>' +
        '<button class="btn sm" type="button" data-q="Show me the hero options">Show options</button></div></div>';
  }
  function seedIntern() {
    return '<div class="day">Today</div>' +
      entry(true, '9:30 AM') + '<p>Find summer 2027 quant and fintech internships. Austin, NYC or remote.</p></div>' +
      entry(false, '9:31 AM') + '<p>Recruiter is scanning 40 job boards in Codex. I’ll post matches here as they land.</p>' +
        card('Internship search', 'Recruiter in Codex, 12 of 40 boards', 30, 0, 'command|jobs') + '</div>';
  }
  var INTERN_UPDATE = 'Two new matches since 9:30: the quant research intern at Kestrel Partners, where Chris Novak recruits, and a payments data intern at Meridian Clearing in Austin. Want both on the board?';

  var el = {}, model = 'Auto', pending = 0, built = false;
  var tabs = [], active = null, tabSeq = 0, closed = null;

  function build() {
    if (built) return; built = true;
    var panel = $('#helios-panel');
    if (!panel) return;
    panel.innerHTML =
      '<div class="hp-head">' +
        '<h2 class="hp-title">Helios</h2>' +
        '<span class="hp-st" id="hp-state" aria-live="polite"><span class="dot"></span><span class="hp-st-t">Ready</span></span><span class="spacer"></span>' +
        '<button class="btn btn-icon sm" type="button" id="hp-history" aria-label="Recent chats" aria-haspopup="menu" data-tip="Recent chats">' + ic('clock') + '</button>' +
        '<button class="btn btn-icon sm" type="button" id="hp-hide" aria-label="Hide Helios" data-tip="Hide Helios" data-keys="⌘ J">' + ic('panel-right') + '</button>' +
      '</div>' +
      '<div class="hp-tabs" id="hp-tabs">' +
        '<div class="hp-tabs-list" id="hp-tabs-list" role="tablist" aria-label="Chats"></div>' +
        '<button class="hp-tabs-btn" type="button" id="hp-tabs-more" aria-haspopup="menu" aria-label="All chats" data-tip="All chats" hidden>' + ic('chevron-down', 's16') + '</button>' +
        '<button class="hp-tabs-btn" type="button" id="hp-new" aria-label="New chat" data-tip="New chat" data-keys="⌘ T">' + ic('plus', 's16') + '</button>' +
      '</div>' +
      '<div class="hp-orb" aria-hidden="true"><canvas class="orb"></canvas><canvas class="bars"></canvas></div>' +
      '<div class="hp-threads" id="hp-threads"></div>' +
      '<div class="composer" id="hp-composer">' +
        '<div id="hp-ctx"></div>' +
        '<label class="sr-only" for="hp-input">Message Helios</label>' +
        '<textarea id="hp-input" rows="2" placeholder="Ask Helios"></textarea>' +
        '<div class="comp-foot">' +
          '<button class="comp-chip" type="button" id="hp-model" aria-haspopup="menu" aria-label="Model: Auto"><span>Auto</span>' + ic('chevron-down') + '</button>' +
          '<span class="spacer"></span>' +
          '<button class="round-btn" type="button" id="hp-attach" aria-haspopup="menu" aria-label="Attach context" data-tip="Attach a file or this page">' + ic('attach') + '</button>' +
          '<button class="round-btn mic" type="button" id="hp-mic" aria-pressed="false" aria-label="Talk to Helios" data-tip="Talk to Helios">' + ic('mic') + '</button>' +
          '<button class="round-btn send" type="button" id="hp-send" aria-label="Send" data-tip="Send">' + ic('arrow-up') + '</button>' +
        '</div>' +
      '</div>' +
      '<p class="hp-hint">Type <span class="kbd">/</span> for skills, <span class="kbd">@</span> for context</p>';
    el.panel = panel;
    el.threads = $('#hp-threads');
    el.tabs = $('#hp-tabs-list');
    el.more = $('#hp-tabs-more');
    el.input = $('#hp-input');
    el.composer = $('#hp-composer');
    el.state = $('#hp-state');
    el.head = $('.hp-head', panel);
    el.mic = $('#hp-mic');
    el.model = $('#hp-model');
    el.ctx = $('#hp-ctx');
    if (H.makeOrb) H.makeOrb($('.hp-orb .orb', panel), $('.hp-orb .bars', panel), { count: 1100 });
    var today = newTab('Today', SEED, { activate: true });
    newTab('Landing page', seedPrint(), { status: 'need' });
    var intern = newTab('Internships', seedIntern());
    wire();
    dock();
    fab();
    grip();
    activate(today);
    /* Helios posts Recruiter's latest matches into the background tab: its dot runs arc, then turns ember */
    setTimeout(function () { stream(INTERN_UPDATE, null, intern, true); }, reduced ? 0 : 1400);
    if (innerWidth < 1100) H.panel.close({ instant: true });
  }

  /* ---------- tabs ---------- */
  function tabTitle(t) { return t.title || 'New chat'; }
  function newTab(title, html, opts) {
    opts = opts || {};
    var t = { id: 't' + (++tabSeq), title: title || '', draft: '', ctx: null, status: opts.status || '', busy: 0, scroll: null };
    t.thread = document.createElement('div');
    t.thread.className = 'hp-thread';
    t.thread.id = 'hp-thread-' + t.id;
    t.thread.setAttribute('role', 'log');
    t.thread.setAttribute('aria-label', 'Conversation: ' + tabTitle(t));
    t.thread.hidden = true;
    t.thread.innerHTML = html != null ? html :
      '<div class="day">New chat</div>' + entry(false) + '<p>Ask anything, or type <span class="kbd">@</span> to bring in a page, a person or a file. This chat stays separate from your other tabs.</p></div>';
    if (el.threads) el.threads.appendChild(t.thread);
    watchScroll(t.thread);
    tabs.splice(opts.at != null ? opts.at : tabs.length, 0, t);
    if (opts.activate && el.input) activate(t);
    else renderTabs();
    return t;
  }
  function activate(t) {
    if (!t) return;
    if (active && active !== t) {
      active.draft = el.input.value;
      active.scroll = active.thread.scrollTop;
      active.thread.hidden = true;
      active.thread.id = 'hp-thread-' + active.id;
    }
    active = t;
    t.thread.hidden = false;
    t.thread.id = 'hp-thread';          /* #hp-thread is always the visible conversation */
    el.thread = t.thread;
    if (t.status === 'need') t.status = '';
    el.input.value = t.draft || '';
    grow();
    renderCtx();
    renderTabs();
    if (t.scroll == null) toLatest(t); else t.thread.scrollTop = t.scroll;
    setPill();
  }
  function closeTab(t, quiet) {
    var i = tabs.indexOf(t);
    if (i < 0) return;
    if (t === active) t.draft = el.input.value;
    tabs.splice(i, 1);
    t.thread.remove();
    if (!tabs.length) newTab('', null);
    if (t === active) { active = null; activate(tabs[Math.min(i, tabs.length - 1)]); }
    else renderTabs();
    closed = { tab: t, at: i };
    if (!quiet && H.toast) H.toast('Closed ' + tabTitle(t), { action: { label: 'Undo', run: reopen } });
  }
  function reopen() {
    if (!closed) return;
    var c = closed; closed = null;
    el.threads.appendChild(c.tab.thread);
    c.tab.thread.hidden = true;
    tabs.splice(Math.min(c.at, tabs.length), 0, c.tab);
    activate(c.tab);
  }
  function step(d) {
    if (tabs.length < 2) return;
    activate(tabs[(tabs.indexOf(active) + d + tabs.length) % tabs.length]);
  }
  function tabState(t) { return t.busy ? 'run' : t.status; }
  function renderTabs() {
    if (!el.tabs) return;
    var focused = el.tabs.contains(document.activeElement);
    el.tabs.innerHTML = tabs.map(function (t) {
      var on = t === active, st = tabState(t), name = tabTitle(t);
      var word = st === 'run' ? ', Helios is answering' : st === 'need' ? ', new reply' : '';
      return '<div class="hp-tab' + (on ? ' on' : '') + '" data-id="' + t.id + '">' +
        '<button class="hp-tab-b" type="button" role="tab" id="hp-tab-' + t.id + '" aria-selected="' + on + '" aria-controls="hp-thread-' + t.id + '"' +
          ' tabindex="' + (on ? 0 : -1) + '" data-tip="' + esc(name) + '" aria-label="' + esc(name + word) + '">' +
          (st ? '<span class="dot ' + st + '" aria-hidden="true"></span>' : '') + '<span class="hp-tab-t">' + esc(name) + '</span></button>' +
        '<button class="hp-tab-x" type="button" tabindex="-1" aria-label="Close ' + esc(name) + '" data-tip="Close" data-keys="⌘ W">' + ic('x', 's14') + '</button></div>';
    }).join('');
    if (active) active.thread.setAttribute('aria-labelledby', 'hp-tab-' + active.id);
    var on = el.tabs.querySelector('.hp-tab.on');
    if (on) {   /* keep the active tab in view without scrolling the page */
      var l = on.offsetLeft, r = l + on.offsetWidth, sl = el.tabs.scrollLeft, w = el.tabs.clientWidth;
      if (l < sl + 28) el.tabs.scrollLeft = l - 28; else if (r > sl + w - 28) el.tabs.scrollLeft = r - w + 28;
    }
    syncOver();
    if (focused && on) on.querySelector('.hp-tab-b').focus();
  }
  /* overflow: show the All chats menu and fade whichever edge hides more tabs */
  function syncOver() {
    var l = el.tabs, over = l.scrollWidth > l.clientWidth + 1;
    el.more.hidden = !over;
    l.parentNode.classList.toggle('fade-r', over && l.scrollLeft + l.clientWidth < l.scrollWidth - 2);
    l.parentNode.classList.toggle('fade-l', over && l.scrollLeft > 2);
    /* the All chats button carries the most urgent state among tabs scrolled out of view */
    var st = '';
    if (over) [].forEach.call(l.children, function (n) {
      var out = n.offsetLeft < l.scrollLeft - 2 || n.offsetLeft + n.offsetWidth > l.scrollLeft + l.clientWidth + 2;
      var t = out && tabs.filter(function (x) { return x.id === n.dataset.id; })[0];
      var s2 = t ? tabState(t) : '';
      if (s2 === 'need' || (s2 === 'run' && !st)) st = s2;
    });
    if (st) el.more.setAttribute('data-st', st); else el.more.removeAttribute('data-st');
  }
  function setStatus(t) { if (t) renderTabs(); }

  /* ---------- thread ---------- */
  function setPill() {
    if (!el.state) return;
    var s = H.orb ? H.orb.state : 'idle', state = 'idle', text = 'Ready';
    if (pending) { state = 'thinking'; text = 'Working on it'; }
    else if (s === 'talking') { state = 'talking'; text = 'Speaking'; }
    else if (s === 'listening') { state = 'listening'; text = 'Listening'; }
    el.head.setAttribute('data-state', state);
    el.state.lastChild.textContent = text;
  }
  /* open a chat at the start of the latest exchange, never mid-message */
  function toLatest(t) {
    var th = t.thread, me = th.querySelectorAll('.entry.me'), last = me[me.length - 1];
    if (th.scrollHeight <= th.clientHeight + 4) { th.scrollTop = 0; return; }
    th.scrollTop = last ? Math.max(0, last.offsetTop - th.offsetTop - 12) : th.scrollHeight;
  }
  function toBottom(t) { var th = t ? t.thread : el.thread; if (th) th.scrollTop = th.scrollHeight; }
  function add(html, t) {
    t = t || active;
    var wrap = document.createElement('div');
    wrap.innerHTML = html;
    var node = wrap.firstChild;
    t.thread.appendChild(node);
    toBottom(t);
    return node;
  }
  function addMe(text, t) {
    t = t || active;
    var n = add(entry(true) + '<p></p></div>', t); n.querySelector('p').textContent = text; toBottom(t);
    if (!t.title) {   /* a new chat takes its name from the first thing you ask */
      t.title = text.replace(/\s+/g, ' ').trim().split(' ').slice(0, 5).join(' ').replace(/[.?!,;:]+$/, '');
      t.thread.setAttribute('aria-label', 'Conversation: ' + t.title);
      renderTabs();
    }
    return n;
  }
  function talk(text) { if (H.orb) H.orb.talk(String(text).split(/\s+/).length * .045 + .4); }

  /* Streams `text` into a new Helios message in tab `t` (default: the active one). Paragraphs split on blank lines.
     `silent` keeps the orbs still (background updates). Resolves when done. */
  function stream(text, msg, t, silent) {
    t = t || active;
    msg = msg || add(entry(false) + '</div>', t);
    var p = msg.querySelector('p.caret') || msg.appendChild(document.createElement('p'));
    p.classList.add('caret');
    var parts = String(text).split(/(\s+)/), i = 0;
    if (!silent) talk(text);
    t.busy++; setStatus(t);
    return new Promise(function (done) {
      function next() {
        var words = 0;
        while (i < parts.length && (reduced || words < 1)) {
          var s = parts[i++];
          if (/\n\s*\n/.test(s)) {
            p.classList.remove('caret');
            p = msg.appendChild(document.createElement('p'));
            p.classList.add('caret');
          } else {
            p.appendChild(document.createTextNode(s));
            if (s.trim()) words++;
          }
        }
        if (t === active) toBottom(t); else t.scroll = null;
        if (i < parts.length) setTimeout(next, 45);
        else {
          p.classList.remove('caret');
          t.busy--;
          if (t !== active) t.status = 'need';
          setStatus(t);
          done();
        }
      }
      next();
    });
  }

  function reply(prompt, t) {
    t = t || active;
    pending++;
    t.busy++;
    setPill(); setStatus(t);
    el.composer.classList.add('thinking');
    var msg = add(entry(false) + '<p class="caret"></p></div>', t);
    var text = H.compose(prompt, t.ctx);
    setTimeout(function () {
      pending--;
      t.busy--;
      if (!pending) el.composer.classList.remove('thinking');
      setPill();
      stream(text, msg, t);
    }, reduced ? 0 : 700);
  }

  function send() {
    var text = el.input.value.trim();
    if (!text) { el.input.focus(); return; }
    addMe(text);
    el.input.value = '';
    active.draft = '';
    grow();
    reply(text);
  }
  function grow() { el.input.style.height = 'auto'; el.input.style.height = Math.min(el.input.scrollHeight, 176) + 'px'; }

  function setCtx(c, t) {
    t = t || active;
    t.ctx = c && c.title ? c : null;
    if (t === active) renderCtx();
  }
  function renderCtx() {
    var c = active && active.ctx;
    el.ctx.innerHTML = c ? '<span class="comp-chip ctx" title="' + esc(c.context || c.title) + '"><span>' + esc(c.title) + '</span>' +
      '<button class="x" type="button" aria-label="Remove ' + esc(c.title) + ' from context">' + ic('x', 's14') + '</button></span>' : '';
  }
  /* ---------- pop menus (model, recent chats) ---------- */
  var openMenu = null;
  function closeMenu(refocus) {
    if (!openMenu) return;
    var m = openMenu; openMenu = null;
    m.anchor.setAttribute('aria-expanded', 'false');
    m.node.classList.add('closing');
    setTimeout(function () { m.node.remove(); }, 90);
    document.removeEventListener('pointerdown', m.outside, true);
    if (refocus) m.anchor.focus();
  }
  function popMenu(anchor, items, pick) {
    if (openMenu && openMenu.anchor === anchor) { closeMenu(true); return; }
    closeMenu();
    var node = document.createElement('div');
    node.className = 'menu float';
    node.setAttribute('role', 'menu');
    node.innerHTML = items.map(function (it, i) {
      return '<button class="menu-item' + (it.sub ? ' tall' : '') + '" type="button" role="menuitem' + (it.checked != null ? 'radio' : '') + '"' +
        (it.checked != null ? ' aria-checked="' + !!it.checked + '"' : '') + ' data-i="' + i + '">' + (it.icon ? ic(it.icon) : '') +
        '<span class="mi-text"><span>' + esc(it.label) + '</span>' + (it.sub ? '<span class="mi-sub">' + esc(it.sub) + '</span>' : '') + '</span></button>';
    }).join('');
    ($('#layer') || document.body).appendChild(node);
    var r = anchor.getBoundingClientRect(), w = node.offsetWidth, h = node.offsetHeight;
    var left = Math.max(8, Math.min(r.left, innerWidth - w - 8)), above = r.top - h - 6 > 8;
    node.style.left = left + 'px';
    node.style.top = (above ? r.top - h - 6 : r.bottom + 6) + 'px';
    node.style.setProperty('--ox', (r.left - left + 12) + 'px');
    node.style.setProperty('--oy', above ? '100%' : '0');
    var btns = [].slice.call(node.querySelectorAll('.menu-item'));
    node.addEventListener('click', function (e) {
      var b = e.target.closest('.menu-item'); if (!b) return;
      closeMenu(true); pick(items[+b.dataset.i]);
    });
    node.addEventListener('keydown', function (e) {
      var i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length].focus();
      } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); btns[e.key === 'Home' ? 0 : btns.length - 1].focus(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
    });
    var outside = function (e) { if (!node.contains(e.target) && !anchor.contains(e.target)) closeMenu(); };
    document.addEventListener('pointerdown', outside, true);
    anchor.setAttribute('aria-expanded', 'true');
    openMenu = { node: node, anchor: anchor, outside: outside };
    (node.querySelector('[aria-checked="true"]') || btns[0]).focus();
  }

  /* ---------- wiring ---------- */
  function newChat() {
    newTab('', null, { activate: true });
    el.panel.classList.remove('collapsed');
    if (!H.panel.isOpen()) H.panel.open();
    el.input.focus();
  }

  /* scrolling a thread by hand docks the orb into the header; programmatic scrolls never do */
  var collapsed = false, handAt = 0;
  function watchScroll(th) {
    ['wheel', 'touchmove', 'keydown', 'pointerdown'].forEach(function (t) {
      th.addEventListener(t, function () { handAt = Date.now(); }, { passive: true });
    });
    th.addEventListener('scroll', function () {
      if (Date.now() - handAt > 800 || !el.panel) return;
      var t = th.scrollTop, room = th.scrollHeight - th.clientHeight;
      if (!collapsed && t > 24 && room > 150) { collapsed = true; el.panel.classList.add('collapsed'); }
      else if (collapsed && t < 4) { collapsed = false; el.panel.classList.remove('collapsed'); }
    }, { passive: true });
  }

  function wire() {
    el.input.addEventListener('input', function () { grow(); if (active) active.draft = el.input.value; });
    el.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
    $('#hp-send').addEventListener('click', send);
    $('#hp-new').addEventListener('click', newChat);
    $('#hp-hide').addEventListener('click', function () { H.panel.close(); });
    $('#hp-history').addEventListener('click', function () {
      popMenu(this, RECENT.map(function (r) { return { label: r[0], id: r[1], icon: 'message' }; }), function (it) {
        if (H.navigate) H.navigate('command', it.id);
      });
    });
    el.more.addEventListener('click', function () {
      popMenu(el.more, tabs.map(function (t) {
        var st = tabState(t);
        return { label: tabTitle(t), sub: st === 'run' ? 'Helios is answering' : st === 'need' ? 'New reply' : '', checked: t === active, tab: t };
      }), function (it) { activate(it.tab); });
    });
    el.tabs.addEventListener('click', function (e) {
      var row = e.target.closest('.hp-tab'); if (!row) return;
      var t = tabs.filter(function (x) { return x.id === row.dataset.id; })[0]; if (!t) return;
      if (e.target.closest('.hp-tab-x')) closeTab(t); else activate(t);
    });
    el.tabs.addEventListener('auxclick', function (e) {   /* middle-click closes, like a browser */
      var row = e.target.closest('.hp-tab');
      if (e.button === 1 && row) { e.preventDefault(); closeTab(tabs.filter(function (x) { return x.id === row.dataset.id; })[0]); }
    });
    el.tabs.addEventListener('keydown', function (e) {
      if (!e.target.closest('.hp-tab-b')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); activate(tabs[e.key === 'Home' ? 0 : tabs.length - 1]); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); closeTab(active); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); el.input.focus(); }
    });
    el.tabs.addEventListener('wheel', function (e) {   /* a vertical wheel scrolls the strip sideways */
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { el.tabs.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
    el.tabs.addEventListener('scroll', syncOver, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(syncOver).observe(el.tabs);
    /* Cmd/Ctrl+T new chat, Cmd/Ctrl+W close chat, Cmd/Ctrl+Shift+[ and ] switch (the desktop app owns these keys) */
    document.addEventListener('keydown', function (e) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || document.querySelector('dialog[open]')) return;
      var k = e.key.toLowerCase();
      if (k === 't' && !e.shiftKey) { e.preventDefault(); newChat(); }
      else if (k === 'w' && !e.shiftKey && H.panel.isOpen()) { e.preventDefault(); closeTab(active); }
      else if (e.shiftKey && (e.code === 'BracketLeft' || e.code === 'BracketRight') && H.panel.isOpen()) {
        e.preventDefault(); step(e.code === 'BracketRight' ? 1 : -1);
      }
    });
    el.model.addEventListener('click', function () {
      popMenu(el.model, MODELS.map(function (m) { return { label: m[0], sub: m[1], checked: m[0] === model }; }), function (it) {
        model = it.label;
        el.model.firstChild.textContent = model;
        el.model.setAttribute('aria-label', 'Model: ' + model);
      });
    });
    $('#hp-attach').addEventListener('click', function () {
      var here = H.current && H.findPage ? H.findPage(H.current.section, H.current.page) : null;
      var items = ATTACH.map(function (a) { return { label: a[0], sub: a[1], icon: a[2] }; });
      if (here) items.unshift({ label: 'This page: ' + here.node.label, sub: 'What you are looking at now', icon: 'note', page: here.node.label });
      popMenu(this, items, function (it) {
        setCtx({ title: it.page || it.label, context: it.sub });
        el.input.focus();
      });
    });
    el.mic.addEventListener('click', function () {
      var on = el.mic.getAttribute('aria-pressed') !== 'true';
      el.mic.setAttribute('aria-pressed', String(on));
      el.mic.setAttribute('aria-label', on ? 'Stop listening' : 'Talk to Helios');
      el.composer.classList.toggle('listening', on);
      if (H.orb) H.orb.listen(on);
      if (!on && !el.input.value.trim()) {
        el.input.value = 'Move tonight’s easy run to tomorrow morning'; /* stands in for Whisper dictation */
        grow();
      }
      if (!on) el.input.focus();
    });
    el.ctx.addEventListener('click', function (e) { if (e.target.closest('.x')) { setCtx(null); el.input.focus(); } });
    el.threads.addEventListener('click', function (e) {
      var q = e.target.closest('[data-q]');
      if (q) { e.preventDefault(); addMe(q.getAttribute('data-q')); reply(q.getAttribute('data-q')); return; }
      var t = e.target.closest('[data-nav]');
      if (!t) return;
      e.preventDefault();
      var nav = t.getAttribute('data-nav').split('|');
      if (H.navigate) H.navigate(nav[0], nav[1]);
      if (innerWidth < 1100) H.panel.close();
    });
    el.threads.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.matches('a.token')) { e.preventDefault(); e.target.click(); }
    });
    requestAnimationFrame(function () { toBottom(); });
    el.panel.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && innerWidth < 1100 && !openMenu) H.panel.close();
    });
    var scrim = $('#scrim');
    if (scrim) scrim.addEventListener('click', function () { if (innerWidth < 1100) H.panel.close(); });
    if (H.on) H.on('orb', setPill);
    if (H.on) H.on('panel', function (d) { if (d && d.open) requestAnimationFrame(renderTabs); });
  }

  function dock() {
    function sync() {
      var c = H.current || {};
      /* the big orb lives in the Command center console; the panel always carries the small live orb in its header */
      el.panel.classList.add('docked');
    }
    if (H.on) { H.on('navigate', sync); H.on('render', sync); }
    sync();
  }

  function fab() {
    var b = $('#orb-fab');
    if (!b) return;
    var cv = b.querySelector('canvas');
    if (!cv) { cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true'); b.appendChild(cv); }
    if (H.makeOrb) H.makeOrb(cv, null, { count: 320 });
    b.setAttribute('data-tip', 'Show Helios');
    b.setAttribute('data-keys', '⌘ J');
    b.addEventListener('click', function () { H.panel.open({ focus: true }); });
  }

  function grip() {
    var g = $('#panel-grip'), wrap = $('#panel-wrap'), app = $('#app');
    if (!g || !wrap || !app) return;
    g.tabIndex = 0;
    g.setAttribute('role', 'separator');
    g.setAttribute('aria-orientation', 'vertical');
    g.setAttribute('aria-label', 'Resize Helios panel');
    g.setAttribute('aria-valuemin', '232');
    g.setAttribute('aria-valuemax', '440');
    function maxW() {
      var side = $('#side'), sw = side ? side.offsetWidth : 256;
      return Math.max(232, Math.min(440, innerWidth - sw - 560));
    }
    function setW(w) {
      w = Math.round(Math.max(232, Math.min(maxW(), w)));
      app.style.setProperty('--panel-w', w + 'px');
      g.setAttribute('aria-valuenow', String(w));
      if (H.state) H.state.panelWidth = w;
    }
    var startX = 0, startW = 0;
    g.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      startX = e.clientX; startW = wrap.offsetWidth;
      g.setPointerCapture(e.pointerId);
      app.classList.add('resizing'); g.classList.add('dragging');
    });
    g.addEventListener('pointermove', function (e) { if (g.classList.contains('dragging')) setW(startW + startX - e.clientX); });
    function end() { app.classList.remove('resizing'); g.classList.remove('dragging'); }
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
    g.addEventListener('dblclick', function () { app.style.removeProperty('--panel-w'); g.removeAttribute('aria-valuenow'); });
    g.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      setW(wrap.offsetWidth + (e.key === 'ArrowLeft' ? 16 : -16));
    });
  }

  /* ---------- public API ---------- */
  function app() { return $('#app'); }
  H.panel = {
    isOpen: function () { var a = app(); return !!a && !a.classList.contains('panel-hidden'); },
    open: function (opts) {
      var a = app(); if (!a) return;
      var was = H.panel.isOpen();
      a.classList.remove('panel-hidden');
      if (opts && opts.focus && el.input) setTimeout(function () { el.input.focus(); }, reduced ? 0 : 60);
      if (!was && H.emit) H.emit('panel', { open: true });
    },
    close: function (opts) {
      var a = app(); if (!a) return;
      var was = H.panel.isOpen();
      if (opts && opts.instant) {
        a.classList.add('instant');
        requestAnimationFrame(function () { requestAnimationFrame(function () { a.classList.remove('instant'); }); });
      }
      closeMenu();
      var hadFocus = el.panel && el.panel.contains(document.activeElement);
      a.classList.add('panel-hidden');
      if (hadFocus) { var f = $('#orb-fab'); if (f) f.focus(); }
      if (was && H.emit) H.emit('panel', { open: false });
    },
    toggle: function () { if (H.panel.isOpen()) H.panel.close(); else H.panel.open({ focus: true }); },
    /* Opens the panel and asks `question`. With a title, the question goes to that item's own tab
       (reused if one with the same title is open, else a new one) with {title, context} attached as a context chip. */
    ask: function (question, opts) {
      build();
      H.panel.open();
      var t = active;
      if (opts && opts.title) {
        t = tabs.filter(function (x) { return x.title === opts.title; })[0] ||
          newTab(opts.title, '<div class="day">About ' + esc(opts.title) + '</div>');
        activate(t);
        setCtx({ title: opts.title, context: opts.context || '' }, t);
      }
      if (question) { addMe(question, t); reply(question, t); }
      else if (el.input) el.input.focus();
      return t && t.id;
    },
    /* Tabs: list() -> [{id, title, status, active}], open(title?, {activate}) -> id, select(id), close(id), next(), prev() */
    tabs: {
      list: function () { return tabs.map(function (t) { return { id: t.id, title: tabTitle(t), status: tabState(t), active: t === active }; }); },
      open: function (title, o) { build(); var t = newTab(title || '', null, { activate: !o || o.activate !== false }); return t.id; },
      select: function (id) { var t = tabs.filter(function (x) { return x.id === id; })[0]; if (t) activate(t); return !!t; },
      close: function (id) { var t = tabs.filter(function (x) { return x.id === id; })[0]; if (t) closeTab(t); return !!t; },
      next: function () { step(1); },
      prev: function () { step(-1); }
    }
  };

  /* Streams a Helios message into the panel and makes every orb talk. Returns a Promise. */
  H.say = function (text, opts) {
    build();
    if (!el.thread) { talk(text); return Promise.resolve(); }
    var c = normCtx(opts && opts.context);
    var msg = add(entry(false) + (c.title ? '<div class="about">About <b>' + esc(c.title) + '</b></div>' : '') + '</div>');
    return stream(text, msg);
  };

  if (H.on) H.on('start', build);
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
