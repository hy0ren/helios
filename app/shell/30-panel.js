/* Helios shell: the Helios panel (right dock), Helios.say, Helios.compose and Helios.panel.
   Builds into #helios-panel on 'start'. Owns .app.panel-hidden, #orb-fab, #panel-grip
   and .helios-panel.collapsed. Emits 'panel' {open} whenever the panel opens or closes. */
(function () {
  var H = window.Helios = window.Helios || {};
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function $(s, r) { return (r || document).querySelector(s); }
  const esc = H.h.esc;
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
    build: 'Builder is on step 4 of 7 of the photography portfolio in Claude Code, laying out the portfolio grid. You’ll get a preview link after step 5, the client booking form.',
    status: 'All systems nominal. The Mac Studio is online with the local model loaded, and 5 agents are working. Builder is on step 4 of 7 of the landing page, and Recruiter has scanned 12 of 40 boards. One thing waits on you: which photo leads the portfolio hero.',
    calendar: 'Three events today: research sync with Dr. Reyes at 10:00 in Lab 214, career fair prep at 1:30 on Zoom, and an easy 6 miles on the River loop at 6:00. You’re free from 11:00 to 1:30 if you want to get the replies done.',
    fallback: 'Got it. I’ll check your vault and calendar and come back with a short answer. If you want it handled end to end, say so and I’ll hand it to an agent.'
  };
  var KEYS = [
    ['status', /^(status|system status)\b/],
    ['invest', /\b(invest|stock|portfolio|brokerage|fidelity|s&p|nasdaq|dow|market|gold|buy|sell)\b/],
    ['progress', /\b(how far|far along|progress|waiting on|how (much )?long(er)?|eta|status)\b/],
    ['bill', /\b(bills?|statements?|pay(ment|ing)?|minimum due)\b/],
    ['email', /\b(e-?mails?|inbox|repl(y|ies)|mail|thread|chris|novak)\b/],
    ['run', /\b(run|runs|running|train|training|marathon|miles?|triathlon|race|pace|workout|sleep|protein|supplements?)\b/],
    ['money', /(\$|\bmoney\b|balance|budget|card|chase|amex|spend|net worth|sav(e|ing)|hysa|ally|checking|roth|ira|401|due\b|bill)/],
    ['people', /\b(marcus|priya|jordan|sam|taylor|mom|dad|alex|reyes|birthday|friend|friends|people|text|call)\b/],
    /* after email and people, so "meeting with Marcus" or "Chris's meeting" reach the person, not the day's calendar */
    ['calendar', /\b(calendar|events?|meetings?)\b/],
    ['agents', /\b(agents?|scout|sketch|ledger|lister|builder|recruiter|tailor|reader|scribe|herald|librarian|sync|triage|city)\b/],
    ['build', /\b(build|landing|page|site|website|code|deploy|claude code|codex|cursor|job)\b/],
    ['briefing', /\b(today|brief( me)?|briefing|morning|schedule|calendar|day|plan|agenda|what'?s on)\b/]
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

  /* Project actions keep their workspace context ahead of the general demo reply buckets. */
  function projectReply(prompt, c) {
    var title = c.title.toLowerCase().trim(), text = String(prompt || '');
    var projects = ['current projects', 'vyce / solace', 'ivy west', 'roblox games', 'drone', 'personal brand', 'faceless reels + instagram', 'amazon ai books', 'photography business', 'project helios'];
    if (projects.indexOf(title) < 0) return '';
    if (title === 'current projects') return 'Choose one concrete outcome for each project, then give the next work block to the earliest decision.\n\nStart with the VYCE / Solace direction, Ivy West’s diagnostic lesson, and the Social pillar in Project HELIOS. Keep the other steps small: one Roblox core loop, one Drone practice flight, one Personal Brand update, three Faceless scripts, one Amazon AI Books outline, and the Photography portfolio selects. Pick one to finish before opening the next.';
    if (/suggest an agent/i.test(text)) {
      var agents = {
        'vyce / solace': 'Scout can compare positioning while Ledger tracks sample costs. Give Sketch the chosen direction and one capsule brief.',
        'ivy west': 'A lesson-prep agent can turn each student’s topic into a diagnostic, worked example and exit ticket for your review.',
        'roblox games': 'A playtest agent can organize observations by tutorial friction, first reward and reasons to replay.',
        'drone': 'A footage librarian can label clips by location, shot type and camera settings after each practice session.',
        'personal brand': 'An editorial agent can turn one project note into a draft update in your voice, ready for your review.',
        'faceless reels + instagram': 'A production agent can keep source notes, hook variants, scripts and edit checklists together for each piece.',
        'amazon ai books': 'An editorial agent can check the outline for missing steps and repetition, then flag claims that need sources.',
        'photography business': 'Builder can finish the portfolio and inquiry flow. Lister can prepare gallery titles and image descriptions.',
        'project helios': 'Give Librarian the project notes and Sync the tool configuration checks; keep the next build task focused on the Social pillar.'
      };
      return agents[title] + '\n\nStart with one repeatable task and review its output before expanding the brief.';
    }
    if (title === 'vyce / solace') {
      var direction = (c.text.match(/(?:Working|Selected) direction:\s*([^\n.]+)/i) || [])[1] || 'undecided';
      var concept = (c.text.match(/(?:Shortlist|Selected (?:name|concept)):\s*([^\n.]+)/i) || [])[1] || 'none';
      var picked = /^(VYCE|Solace)$/i.test(direction), named = concept !== 'none';
      var state = 'Working direction: ' + direction + '. Name shortlist: ' + concept + '.';
      if (/compare/i.test(text)) return 'VYCE suits sharper streetwear, bolder graphics and statement pieces. Solace suits quieter essentials, softer color and everyday comfort.\n\n' + state + '\n\n' + (picked ? 'Use ' + direction + ' as the visual test for the heavyweight tee, relaxed hoodie and cap.' : 'Build the same tee, hoodie and cap moodboard in each direction, then choose the one you would wear consistently.') + (named ? ' Test “' + concept + '” on the neck label and one graphic treatment before committing.' : 'Shortlist two name concepts after comparing the moodboards.');
      return state + '\n\n' + (!picked ? 'Choose VYCE or Solace as the working direction, then shortlist one name concept.' : !named ? 'Choose a name concept that fits ' + direction + ', then apply it to a tee, hoodie and cap moodboard.' : 'Create one ' + direction + ' capsule moodboard around “' + concept + '”: a heavyweight tee, relaxed hoodie and cap. Set fit, palette and graphic treatment, then request the tee samples.');
    }
    if (title === 'ivy west') {
      var lesson = text.match(/one-hour (.*?) lesson for (.*?), focused on (.*?)\.?$/i);
      if (!lesson) return 'For Ivy West, finish the intake questions and prepare one diagnostic lesson. Capture the student’s goal, current topic and availability; use a short independent problem to choose the next four lessons. Then confirm the weekly session format.';
      var subject = lesson[1], student = lesson[2], focus = lesson[3].replace(/\.$/, '');
      var practice = /calculus/i.test(subject) ? 'Compare a table and graph near a point, then explain the difference between a limit and the value at that point. Use one removable discontinuity as the worked example.' : /algebra/i.test(subject) ? 'Model each step of a linear equation, then ask the student to explain why the same operation applies to both sides. Finish with a fresh multi-step equation.' : 'Turn the coming week’s deadlines into a realistic study plan. Practice breaking one assignment into short blocks and choosing a specific time for the first block.';
      return 'Ivy West: ' + student + ' / ' + subject + '\nFocus: ' + focus + '.\n\n0–5 min: recap and goal.\n5–15 min: short diagnostic.\n15–30 min: one worked example.\n30–50 min: independent practice with feedback.\n50–60 min: exit ticket and the next practice task.\n\n' + practice;
    }
    if (title === 'roblox games') {
      var game = (text.match(/playtest for (.*?)\. Focus/i) || c.text.match(/Selected game:\s*([^\n.]+)/i) || [])[1] || 'Checkpoint rush';
      var goal = /tycoon/i.test(game) ? 'make the first purchase and understand how it leads to the next upgrade' : /hangout/i.test(game) ? 'find an activity and start one social interaction' : 'reach the first checkpoint, understand failure and retry without help';
      return game + ': run a five-minute first-session test with 3–5 new players. Ask them to ' + goal + '.\n\nWatch silently before offering help. Record time to the first action, unclear instructions, the first reward, and whether they choose to keep playing. Ask “What did you think the goal was?” and “Where did you get stuck?” Fix the most repeated obstacle before the next test.';
    }
    if (title === 'drone') return 'Prepare one 25-minute Drone practice session: 5 minutes for setup, 15 for the slow reveal, controlled orbit and steady tracking, then 5 to review the clips.\n\nConfirm the practice location and conditions, charged batteries, memory-card space and return-to-home setup. In the log, record the location, settings, best clip from each shot, and one movement to improve next time.';
    if (title === 'personal brand') return 'Positioning draft: “I build businesses, tools and creative projects in public, sharing the experiments and lessons behind the work.”\n\nUse three starting pillars: building, learning and creative work. For the first update, show one specific decision from a current project, the reason behind it, and what you will test next. Keep the same promise in your bio and the next three posts.';
    if (title === 'faceless reels + instagram') {
      var piece = (text.match(/[“"]([^”"]+)[”"]/) || c.text.match(/Selected (?:content|piece):\s*([^\n.]+)/i) || [])[1] || '';
      if (/batch/i.test(text) || !piece) return 'Plan a batch of three pieces around one researched topic. Keep the source notes with each script.\n\n1. Write two hooks per piece and choose the clearest.\n2. Draft a short script with one useful idea and a concrete example.\n3. Record the voice and collect matching visuals.\n4. Edit a Reels version and adapt the captions or carousel for Instagram.\n5. Review the facts, pacing, captions and final frame before scheduling.\n\nFinish one complete piece before duplicating the template across the batch.';
      var production = /first three seconds/i.test(piece) ? 'Write two openings: “Here is a simpler way to [specific outcome]” and “Why does [common problem] keep happening?” Keep the rest of the script identical and compare which opening makes the point clearer.' : /one idea, one story/i.test(piece) ? 'Use a three-part voice draft: “I used to [problem]. Then I tried [one change]. Here is what happened: [specific result].” Pair each sentence with a simple visual and matching captions.' : /loop worth watching/i.test(piece) ? 'Set the opening and closing frames side by side. Match their composition and motion, then trim the final transition so the return to the opening feels continuous. Check captions at normal playback speed.' : 'Draft a four-slide carousel: the problem, one clear explanation, a practical example, and a short checklist. Check the source notes and read each slide on a phone before scheduling.';
      return piece + ': next production step\n\n' + production;
    }
    if (title === 'amazon ai books') {
      var book = text.match(/Help move (.*?), a (.*?), through the (.*?) stage\.?$/i);
      var selectedBook = c.text.match(/Selected title:\s*([^,\n]+),\s*([^,\n]+),\s*([^\n.]+)/i);
      var format = book ? book[2] : selectedBook ? selectedBook[2] : 'practical guide', name = book ? book[1] : selectedBook ? selectedBook[1] : 'First title';
      if (/journal/i.test(format)) return name + ': define the guided journal’s reader and intended habit first. Research comparable formats, then sketch a daily prompt, a weekly reflection and a progress page. Test one week of prompts before expanding the manuscript.';
      if (/story/i.test(format)) return name + ': choose the short story collection’s theme, audience and point of view. Draft three original story premises with a character, conflict and change; compare them for variety before writing the first complete story.';
      return name + ': start the practical guide outline with a specific reader and one outcome.\n\n1. The problem and the result the reader can expect.\n2. The essential ideas and tools.\n3. A step-by-step method.\n4. A worked example and common mistakes.\n5. A checklist for putting it into practice.\n\nGive each chapter a reader outcome and one example. Mark factual claims for source checking before drafting.';
    }
    if (title === 'photography business') {
      if (!/shoot|session|booking|brief/i.test(text)) return 'For Photography Business, choose the first portfolio images and finish the client inquiry form. Keep portraits, personal brand and product work in distinct collections. Builder is on the portfolio grid; review the preview when the booking form is ready, then confirm the package scope and delivery process.';
      var selectedPackage = (c.text.match(/Selected package:\s*([^\n.]+)/i) || [])[1] || 'Portraits';
      var pack = /product/i.test(text) ? 'Product' : /personal brand/i.test(text) ? 'Personal brand' : /portrait/i.test(text) ? 'Portraits' : selectedPackage;
      var shots = pack === 'Product' ? 'hero angles, detail frames, scale, packaging and one lifestyle setup' : pack === 'Personal brand' ? 'a clean headshot, an environmental portrait, working scenes, useful details and horizontal crops for the website' : 'a wide environmental portrait, a natural mid-shot, a close-up, movement and a few expression variations';
      return pack + ' shoot brief\n\nConfirm the client, purpose, location, visual references and where the images will be used. Plan ' + shots + '.\n\nAgree the session length, final edited-image count, proofing process and delivery date before confirming the booking. After the shoot: back up the files, make selects, share proofs, edit the agreed images and deliver the gallery.';
    }
    return 'Project HELIOS: finish the Social pillar before opening the next build phase. Verify last-seen tracking, birthdays and the people detail flow, then wire Recruiter into Jobs and define the agent job schema.\n\nKeep the next build brief to one working interaction and record what changed in the project notes.';
  }

  /* Believable canned reply for a prompt, optionally about an item ({title, context} or a title string). */
  H.compose = function (prompt, context) {
    var c = normCtx(context), p = String(prompt || '').toLowerCase();
    var project = projectReply(prompt, c);
    if (project) return project;
    var b = bucket(p) || bucket((c.title + ' ' + c.text).toLowerCase());
    var body = REPLIES[b] || REPLIES.fallback;
    if (!c.title && /^draft[.!]?$/.test(p.trim())) {   /* "Draft" on its own drafts the most pressing reply */
      return 'Here’s a first draft of your reply to Chris Novak, the one due before noon:\n\n“' + DRAFTS.email + '”\n\nWant it warmer, shorter, or sent as is?';
    }
    if (!c.title && /^draft\b/.test(p)) {   /* "draft a note to Marcus": a draft for what it's about, never the Chris Novak reply */
      return 'Here’s a first draft:\n\n“' + (DRAFTS[b] || DRAFTS.fallback) + '”\n\nWant it warmer, shorter, or sent as is?';
    }
    if (!c.title) return body;
    var detail = c.text ? ' ' + c.text.replace(/\s+$/, '').replace(/([^.!?])$/, '$1.') : '';
    var t = c.title.replace(/([^.!?])$/, '$1.');   /* a title that ends in ? or . keeps its own mark */
    if (/^summar/.test(p)) return 'Here’s the short version of ' + t + detail + (b ? ' ' + body : '');
    if (/^explain/.test(p)) return c.title + ', explained.' + detail + ' ' + body;
    if (/^(draft|write)\b/.test(p)) return 'Here’s a first draft about ' + c.title + ':\n\n“' + (DRAFTS[b] || DRAFTS.fallback) + '”\n\nWant it warmer, shorter, or sent as is?';
    if (!b) return 'About ' + c.title + ':' + (detail || ' I have it in your vault.') + ' Tell me what you need and I’ll take it from there.';
    return body;
  };

  document.addEventListener('click', function (event) {
    var note = event.target.closest('button[data-vault-source]');
    if (note) { H.readNote({ path: note.dataset.vaultSource, title: note.dataset.title, snippet: note.dataset.s }); return; }
    var link = event.target.closest('a[data-chat-source]');
    if (!link) return;
    event.preventDefault(); H.chat.readSource(link.getAttribute('href'), link.dataset.title);
  });

  /* One streaming transport and Markdown reply renderer (H.markdown) for all three chat surfaces. */
  /* The / and @ previews: a menu above the box while the word is typed. Enter or Tab takes the top row, the arrows walk it.
     Esc hides it until that word is gone, and leaves the text alone. */
  function typeahead(input, id, trigger, load, done) {
    var revision = 0, hidden = -1, at = -1, mine = null, pending = false;   /* / and @ share a box: each only touches the menu it opened */
    function open() { return openMenu && openMenu.node === mine; }
    function close() { if (open()) closeMenu(false, true); }   /* instant: it is rebuilt on every key */
    function cancel() { ++revision; pending = false; close(); }
    function reset() { hidden = -1; cancel(); }
    async function update() {
      cancel();
      var current = revision, end = input.selectionStart, before = input.value.slice(0, end), match = before.match(trigger);
      if (!match) { hidden = -1; return; }
      var start = end - match[1].length - 1;
      if (hidden === start) return;
      hidden = -1;
      at = start;
      pending = true;
      var items = [];
      try { items = await load(match[1]); } catch (_) { /* no suggestions */ }
      if (current !== revision) return;
      pending = false;
      if (!input.isConnected || document.activeElement !== input || input.value.slice(0, input.selectionStart) !== before || !items.length) return;
      popMenu(input, items, function (item) {
        input.value = input.value.slice(0, start) + input.value.slice(end);
        input.setSelectionRange(start, start);
        input.dispatchEvent(new Event('input', { bubbles: true })); input.focus();
        done(item);
      });
      mine = openMenu.node; mine.id = id; input.setAttribute('aria-controls', id);
      mine.querySelector('.menu-item').classList.add('open');
      mine.addEventListener('keydown', function (e) { if (e.key === 'Escape') hidden = start; }, true);
      input.focus();
    }
    function key(event) {
      if (event.isComposing) return;
      if (event.key === 'Escape' && (open() || pending)) {
        event.preventDefault(); event.stopPropagation(); hidden = at; cancel(); return;
      }
      if (!open()) return;
      var first = mine.querySelector('.menu-item');
      if (event.key === 'ArrowDown') { event.preventDefault(); first.focus(); }
      else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) { event.preventDefault(); first.click(); }
    }
    function blur(event) {
      if (openMenu && openMenu.anchor === input && openMenu.node.contains(event.relatedTarget)) return;
      cancel();
    }
    input.addEventListener('input', update); input.addEventListener('keydown', key);
    input.addEventListener('focusout', blur); input.addEventListener('helios:composer-reset', reset);
    return function () {
      reset(); input.removeEventListener('input', update); input.removeEventListener('keydown', key);
      input.removeEventListener('focusout', blur); input.removeEventListener('helios:composer-reset', reset);
    };
  }

  function chooseReviewers(input, selection) {
    const option = (key, label) => '<label class="review-option"><ui-checkbox data-review="' + esc(key) + '" aria-label="' + esc(label) + '">' +
      '<ui-checkbox-indicator>' + ic('check', 's12') + '</ui-checkbox-indicator></ui-checkbox><span>' + esc(label) + '</span></label>';
    const dialog = H.openDialog({
      title: 'Choose reviewers', submit: 'Use reviewers',
      text: 'Choose two or three models. They share drafts and critique each other for up to three rounds.',
      fields: H.dialogField('Search models', 'filter', 'Provider or model') +
        '<div class="review-models">Loading models…</div><div class="review-selected faint" aria-live="polite"></div>' +
        option('slides', 'Create Google Slides after agreement'),
      onSubmit(form) {
        const selected = choices();
        if (selected.length < 2 || selected.length > 3) return 'Select two or three different models.';
        input.value = '/debate ' + selected.join('+') + (form.querySelector('[data-review="slides"]').checked ? ' --slides ' : ' ') + input.value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      }
    });
    const list = dialog.querySelector('.review-models'), filter = dialog.querySelector('[name=filter]');
    const choices = () => [...list.querySelectorAll('ui-checkbox')].filter(box => box.checked).map(box => box.dataset.review);
    function search() {
      const query = filter.value.trim().toLowerCase();
      for (const row of list.querySelectorAll('label')) row.hidden = !row.textContent.toLowerCase().includes(query);
      const empty = list.querySelector('.review-empty');
      if (empty) empty.hidden = !!list.querySelector('label:not([hidden])');
    }
    filter.addEventListener('input', search);
    dialog.addEventListener('checkedchange', () => queueMicrotask(() => {
      const selected = choices();
      dialog.querySelector('.review-selected').textContent = selected.length ? selected.join(' + ') : '';
      dialog.querySelector('.dlg-error').hidden = true;
    }), true);
    Promise.all(['/api/model-choices', '/api/agent-models', '/api/settings/keys'].map(path => H.call('GET', path).catch(() => null))).then(([catalog, registry, status]) => {
      if (!dialog.open) return;
      const rows = new Map();
      for (const [key, prefix, provider] of [['codex','gpt','Codex'], ['claude','claude','Claude'], ['antigravity','gemini','Gemini']]) {
        if (key === 'antigravity' && status?.keys?.find(item => item.name === 'GEMINI_API_KEY')?.set === false) continue;
        const source = key === 'antigravity' ? 'Antigravity' : provider;
        const add = (id, label) => {
          if (!H.acceptsChatModel(source, id)) return;
          const value = prefix + ':' + id;
          if (!rows.has(value)) rows.set(value, provider + ' · ' + (label && label !== id ? label + ' (' + id + ')' : id));
        };
        for (const item of registry?.[key]?.models || []) add(item.id, item.label);
        for (const id of catalog?.[key] || []) add(id);
        add(catalog?.choices?.[key]);
        if (selection?.model === source) add(selection.version);
        if (catalog && !catalog.choices?.[key] && ![...rows.keys()].some(id => id.startsWith(prefix + ':'))) rows.set(prefix, provider + ' · Provider default');
      }
      for (const item of catalog?.local || []) {
        if (item.loaded) rows.set((item.role === 'coder' ? 'coder:' : 'local:') + item.id, 'Local · ' + item.name);
      }
      list.innerHTML = rows.size ? [...rows].map(([key, label]) => option(key, label)).join('') +
        '<span class="review-empty faint" hidden>No matching models.</span>' : 'No models available.';
      search();
    });
  }

  H.chat = {
    noteChip: function (box, note, remove) {
      box.replaceChildren();
      if (!note) return;
      var c = document.createElement('span'), x = document.createElement('button');
      c.className = 'comp-chip ctx'; c.textContent = note.title;
      x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Remove note context'); x.onclick = remove;
      c.appendChild(x); box.appendChild(c);
    },
    header: function (meta, forceLocal) {
      var target = { 'local-general': 'Local model', 'local-coder': 'Local model', free: 'Free', claude: 'Claude', codex: 'Codex' }[meta.target] || meta.target || 'Helios';
      return target + (forceLocal ? ' · stays on the Studio' : meta.reason ? ' · ' + meta.reason : '');
    },
    sources: function (sources) {
      return (sources || []).map(function (source, i) {
        var ref = String(source.ref || ''), title = esc(source.t || source.lib || ref), url;
        /* the number matches the reply's [n]; it shows only under a reply, not on knowledge rows */
        var label = '<span class="chat-n">[' + (i + 1) + '] </span>' + title;
        if (source.lib === 'Vault' && ref && source.s) return '<button type="button" data-vault-source="' + esc(ref) + '" data-title="' + title + '" data-s="' + esc(source.s) + '">' + label + '</button> ';
        try { url = new URL(ref, 'https://helios.invalid'); } catch (_) {}
        var local = H.chat.sourcePath(ref);
        if (local) return '<a href="' + esc(local) + '" data-chat-source="true" data-title="' + title + '">' + label + '</a> ';
        return url && url.protocol === 'https:' && !url.username && !url.password && /^https:\/\//i.test(ref) ? '<a href="' + esc(url.href) + '" target="_blank" rel="noopener noreferrer">' + label + '</a> ' : '<span>' + label + '</span> ';
      }).join('');
    },
    sourcePath: function (ref) {
      if (typeof ref !== 'string' || !ref.startsWith('/kiwix/content/') || /[\\\x00-\x20]/.test(ref)) return null;
      try { var url = new URL(ref, 'https://helios.invalid'); return url.origin === 'https://helios.invalid' && url.pathname.startsWith('/kiwix/content/') ? url.pathname + url.search + url.hash : null; } catch (_) { return null; }
    },
    readSource: function (ref, title) {
      var path = H.chat.sourcePath(ref); if (!path) return;
      document.querySelector('.chat-source-reader')?.remove();
      var dialog = document.createElement('dialog'); dialog.className = 'chat-source-reader'; dialog.setAttribute('aria-label', 'Library source');
      var bar = document.createElement('div'), heading = document.createElement('h2'), close = document.createElement('button'), frame = document.createElement('iframe');
      heading.textContent = title || 'Library source'; close.textContent = 'Close'; close.type = 'button';
      frame.title = heading.textContent; frame.setAttribute('sandbox', 'allow-same-origin'); frame.referrerPolicy = 'no-referrer'; frame.src = path;
      close.addEventListener('click', function () { dialog.close(); }); dialog.addEventListener('close', function () { dialog.remove(); });
      bar.append(heading, close); dialog.append(bar, frame); document.body.appendChild(dialog); dialog.showModal(); close.focus();
    },
    context: function (text, section) {
      section = section || [H.current.section, H.current.page].join('/');
      /* briefings include people derived from Messages: local models only (the brain enforces this too) */
      var local = /financial|wellness|social|romantic|people|briefing|^pillars\/(?:overview$|u-)/i.test(section);
      return { context: [], forceLocal: local, inlineContext: text ? [{ text: text, section: section, sensitivity: local ? 'local' : /mail|calendar|event/i.test(section) ? 'summary' : 'cloud' }] : [] };
    },
    notes: async function (query) {
      if (H.live && query.trim().length >= 2) {
        try {
          var data = await H.call('GET', '/api/search?q=' + encodeURIComponent(query.trim()));
          return (data.notes || []).map(function (note) { return { id: note.path, title: note.title, provenance: { kind: 'vault', ref: note.path } }; });
        } catch (_) { /* canonical notes remain available when search is offline */ }
      }
      return H.data.list('notes').filter(function (note) {
        return note.provenance && /\.md$/i.test(note.provenance.ref) && String(note.title || note.id).toLowerCase().includes(query.toLowerCase());
      }).slice(0, 8);
    },
    bindNotes: function (input, id, pick) {
      return typeahead(input, id, /(?:^|\s)@([^\s@]*)$/, async function (word) {
        return (await H.chat.notes(word)).map(function (note) { return { label: note.title || note.id, sub: note.provenance.ref, note: note }; });
      }, function (item) { pick({ title: item.label, ref: item.note.provenance.ref }); });
    },
    /* What / offers in a chat box. act: model, effort, local, send, and newChat or project where a box can start one. */
    bindCommands: function (input, id, act) {
      var list = [['/model', 'Choose a model and how hard it thinks', act.model], ['/effort', 'Change how hard Helios thinks', act.effort], ['/local', 'Keep this chat on the Mac Studio', act.local]]
        .concat([['/research', 'Search your notes in rounds and cite them', function () { input.value = '/research '; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); }]])
        .concat([['/watch', 'Keep checking a page or a question for news', function () { input.value = '/watch '; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); }]])
        .concat([['/debate', 'Choose reviewers from your models', () => chooseReviewers(input, act.selection?.())]])
        .concat(act.newChat ? [['/new', 'Start a new chat', act.newChat]] : [])
        .concat(act.project ? [['/project', 'Start a project in a folder', act.project]] : [])
        .concat(QUICK.map(function (q) { return ['/' + q[0].split(' ')[0].toLowerCase(), q[1], function () { input.value = q[1]; act.send(); }]; }));
      return typeahead(input, id, /^\/(watch\s[\s\S]+|\S*)$/i, function (word) {
        var watch = /^watch\s+([\s\S]*\S)/i.exec(word);
        if (watch) return [{ label: 'Draft this watch', sub: 'Opens Watches. Nothing starts until you add it', run: function () { H.state.watchDraft = watch[1]; H.navigate('briefing', 'watches'); } }];
        return list.filter(function (c) { return c[0].indexOf('/' + word.toLowerCase()) === 0; }).map(function (c) { return { label: c[0], sub: c[1], run: c[2] }; });
      }, function (item) { item.run(); });
    },
    request: async function (body, receive, signal) {
      var caps = body.model && await H.loadExactModelCaps(body.choice, body.model);
      var view = H.effortView(body.choice, body.effort, caps ? { capabilities: caps } : undefined);
      body = Object.assign({}, body, view.shown && body.effort ? { effort: view.shown } : {});
      view.toggles.forEach(function (t) { body[t.key] = t.on; });
      var response = await fetch('/api/chat', { method: 'POST', credentials: 'same-origin', headers: Object.assign({ 'content-type': 'application/json' }, H.auth.headers()), body: JSON.stringify(body), signal: signal });
      if (response.status === 401) { if (H.auth && H.auth.expired) H.auth.expired(); throw new Error('Signed out'); }
      if (!response.ok) {
        var errBody = await response.json().catch(function () { return {}; });
        throw new Error(errBody.error || 'Chat request failed (' + response.status + ')');
      }
      var reader = response.body.getReader(), decoder = new TextDecoder(), buffer = '', terminal = false, chatId = '', seen = 0;
      function frame(raw) {
        var event = '', data = [];
        raw.split('\n').forEach(function (line) { if (line.startsWith('event:')) event = line.slice(6).trim(); else if (line.startsWith('data:')) data.push(line.slice(5).trimStart()); });
        if (!data.length) return;
        var payload = JSON.parse(data.join('\n'));
        if (event === 'done' || event === 'error') terminal = true;
        if (event === 'meta') chatId = payload.chatId;
        seen++; receive(event, payload);
      }
      try {
        while (true) {
          var chunk = await reader.read(); buffer += decoder.decode(chunk.value, { stream: !chunk.done });
          buffer = buffer.replace(/\r\n/g, '\n');
          var split;
          while ((split = buffer.indexOf('\n\n')) >= 0) { frame(buffer.slice(0, split)); buffer = buffer.slice(split + 2); }
          if (terminal) return;
          /* an invisible reply is never held by the brain, so it's read here to the end */
          if (chatId && !body.invisible || chunk.done) break;
        }
        if (!chatId || body.invisible) throw new Error('Reply ended before completion');
      } finally { reader.cancel().catch(function () {}); }
      /* The turn is saved: the reply is the brain's now. Free this connection and follow it over the shared stream;
         Stop asks the brain to stop it (closing a request no longer does). */
      H.chat.mux = H.chat.mux || H.mux('/api/chat/events', 'c');
      await new Promise(function (resolve, reject) {
        var stop = H.chat.mux.follow(chatId, seen, function (event, payload) {
          if (event === 'gone') { stop(); reject(new Error('Reply ended before completion')); return; }
          receive(event, payload);
          if (event === 'done' || event === 'error') { stop(); resolve(); }
        });
        function abort() { stop(); H.call('POST', '/api/chat/stop', { chatId: chatId }).catch(function () {}); reject(new DOMException('Reply stopped', 'AbortError')); }
        if (signal && signal.aborted) abort(); else if (signal) signal.addEventListener('abort', abort, { once: true });
      });
    },
    controls: function (composer, state) {
      if (!composer) return;
      var busy = !!state.busy, button = composer.querySelector('#hp-send, [data-cx="send"]');
      composer.classList.toggle('thinking', busy);
      if (!button) return;
      var label = busy ? 'Stop reply' : 'Send';
      button.setAttribute('aria-label', label); button.setAttribute('data-tip', label);
      button.innerHTML = busy ? '<span class="comp-stop-mark" aria-hidden="true"></span>' : ic('arrow-up');
      button.disabled = busy && !state.controller;
    },
    /* the model's reasoning, live: one line shows its latest thought, the fold keeps all of it. Never saved.
       Hidden until the first thought; settle() folds it to "Thought for Ns" once the answer starts. */
    thought: function (review) {
      var el = document.createElement('details'); el.className = 'chat-thought'; el.hidden = true;
      el.innerHTML = '<summary><span class="ct-state">Thinking</span><span class="ct-gist"></span></summary><div class="ct-body"></div>';
      var label = el.querySelector('.ct-state'), gist = el.querySelector('.ct-gist'), body = el.querySelector('.ct-body'), start = 0;
      return {
        el: el,
        think: function (t) {
          if (!start) { start = Date.now(); el.hidden = false; el.classList.add('live'); }
          H.markdown(body, (body._md || '') + t);
          var lines = body._md.split('\n').map(function (l) { return l.replace(/[*_#`]+/g, '').trim(); }).filter(Boolean);
          gist.textContent = lines.length ? lines[lines.length - 1] : '';
          if (el.open) body.scrollTop = body.scrollHeight;
        },
        settle: function () {
          if (!start || !el.classList.contains('live')) return;
          el.classList.remove('live'); gist.textContent = ''; H.markdown(body, body._md, true);
          label.textContent = review ? 'View debate' : 'Thought for ' + Math.max(1, Math.round((Date.now() - start) / 1000)) + 's';
        },
        reset: function () { el.hidden = true; el.open = false; el.classList.remove('live'); H.markdown(body, '', true); gist.textContent = ''; label.textContent = review ? 'Debating' : 'Thinking'; start = 0; }
      };
    },
    reply: async function (state, body, host, scroll, onAnswer, again) {
      /* Ask locally starts a turn below, so the first answer stays; a surface passes `again` to add it its own way */
      again = again || function (next) {
        var me = document.createElement('div'); me.className = 'entry me';
        var p = me.appendChild(document.createElement('p')); p.style.whiteSpace = 'pre-wrap'; p.textContent = next.text; host.appendChild(me);
        return H.chat.reply(state, next, host, scroll, onAnswer);
      };
      var node = document.createElement('div'); node.className = 'entry ai chat-reply';
      var head = document.createElement('div'); head.className = 'who'; head.textContent = 'Helios · Working on it';
      var text = document.createElement('div'); text.className = 'md';   /* H.markdown paints here; node._md keeps the raw reply */
      var sources = document.createElement('div'); sources.className = 'chat-sources';
      var thought = H.chat.thought(/^\s*\/debate(?:\s|$)/i.test(body.text));
      node.append(head, thought.el, text, sources); host.appendChild(node);
      async function run(local) {
        if (state.busy) return;
        state.busy = true; state.controller = new AbortController();
        var controller = state.controller;
        H.markdown(node, '', true); sources.replaceChildren(); node.querySelectorAll(':scope > button, :scope > .chat-private').forEach(function (x) { x.remove(); });
        thought.reset();
        if (scroll) scroll();
        var request = Object.assign({}, body, { chatId: state.chatId || body.chatId });
        if (local) request.forceLocal = true;
        if (request.invisible) { delete request.chatId; request.level = state.level; }
        var failed, hidden = 0, memoryTopics = [], heard = false, lost = false;
        try {
          await H.chat.request(request, function (event, data) {
            heard = true;
            if (event === 'meta') {
              if (request.invisible) state.level = data.level; else state.chatId = data.chatId;
              if (state === active && H.emit) H.emit('desktop-selection');
              head.textContent = H.chat.header(data, request.forceLocal);
              if (data.discussion) thought.think(data.discussion);
              if (data.memoryTopics && !request.invisible) memoryTopics = data.memoryTopics;
              sources.innerHTML = H.chat.sources(data.sources);
              if (memoryTopics.length) {
                const info = document.createElement('button');
                info.type = 'button';
                info.textContent = 'Memory in context · ' + memoryTopics.join(', ');
                info.onclick = () => H.openSettings('memory');
                sources.appendChild(info);
              }
              hidden = data.privateMatches || hidden;
            } else if (event === 'thinking') thought.think(data.t);
            else if (event === 'text') { thought.settle(); H.markdown(node, node._md + data.t); }
            else if (event === 'error') failed = data.message;
            if (scroll) scroll();
          }, controller.signal);
        } catch (error) {
          lost = !heard && !controller.signal.aborted && (error.away || error instanceof TypeError);
          failed = controller.signal.aborted ? 'Reply stopped' : lost ? 'Can’t reach the Mac Studio' : error.message;
        }
        finally { state.busy = false; state.controller = null; thought.settle(); H.markdown(node, node._md, true); }
        if (controller.signal.aborted) failed = 'Reply stopped';
        /* It may still have arrived, so it is never sent again by itself: the words go back in the box for Daniel to decide. */
        if (lost && state.unsent && state.unsent(request, node)) { H.toast('Can’t reach the Mac Studio. Your message is back in the box'); if (scroll) scroll(); return; }
        if (failed) {
          var error = document.createElement('span'); error.className = 'faint'; error.textContent = failed; sources.append(error);
          if (!controller.signal.aborted && !/^\s*\/debate(?:\s|$)/i.test(request.text)) {
            if (lost) { var again1 = document.createElement('button'); again1.type = 'button'; again1.className = 'btn sm'; again1.textContent = 'Try again'; again1.onclick = function () { run(local); }; node.appendChild(again1); }
            var retry = document.createElement('button'); retry.type = 'button'; retry.className = 'btn sm'; retry.textContent = 'Retry locally'; retry.onclick = function () { run(true); }; node.appendChild(retry);
          }
        } else if (onAnswer && node._md.trim()) onAnswer(head);
        /* never saved with the chat; a direct-child button also keeps a chat window from swapping this turn for the record */
        if (hidden && !node.querySelector(':scope > button')) {   /* a failed turn offers Retry locally alone */
          var note = document.createElement('p'); note.className = 'chat-private'; note.textContent = hidden + (hidden === 1 ? ' private note' : ' private notes') + ' also matched.';
          var ask = document.createElement('button'); ask.type = 'button'; ask.className = 'btn sm'; ask.textContent = 'Ask locally'; ask.onclick = function () {
            if (state.busy) return;
            note.remove(); ask.remove(); again(Object.assign({}, body, { forceLocal: true }));
          };
          node.append(note, ask);
        }
        if (scroll) scroll();
      }
      await run(false);
      return node;
    }
  };

  /* ---------- markup ---------- */
  var NOW = '9:52 AM'; /* the prototype's sample clock (Tuesday, October 20, 2026) */
  function token(name, nav, ai, kind, pid) {
    return '<a class="token" href="#" data-nav="' + esc(nav) + '"' + (pid ? ' data-person="' + esc(pid) + '"' : '') + ' data-ai="' + esc(ai) + '" data-ai-kind="' + (kind || 'person') +
      '" data-ai-label="' + esc(name) + '" data-ai-context="' + esc(ai) + '">' + esc(name) + '</a>';
  }
  /* message actions: show on hover or focus of a Helios entry, beside its timestamp */
  /* icons the shared set (H.icon) lacks. They belong in 10-core.js's icon set; kept here while another session owns that file */
  var SVG = function (d) { return '<svg class="ic s14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + d + '</svg>'; };
  var PANEL_ICONS = {
    branch: SVG('<circle cx="7" cy="5.5" r="2"/><circle cx="7" cy="18.5" r="2"/><circle cx="17" cy="8.5" r="2"/><path d="M7 7.5v9M17 10.5c0 4-10 2.5-10 6"/>'),
    speaker: SVG('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>')
  };
  var MSG_ACTS = [
    ['copy', 'Copy', ic('copy', 's14')],
    ['branch', 'Branch to a new tab', PANEL_ICONS.branch],
    ['pin', 'Pin to vault', ic('pin', 's14')],
    ['read', 'Read aloud', PANEL_ICONS.speaker]
  ];
  function actionButtons(actions) {
    return '<span class="msg-acts">' + actions.map(function (a) {
      return '<button class="msg-act" type="button" data-act="' + a[0] + '" aria-label="' + a[1] + '" data-tip="' + a[1] + '">' + a[2] + '</button>';
    }).join('') + '</span>';
  }
  var ACTS_HTML = actionButtons(MSG_ACTS), LIVE_ACTS_HTML = actionButtons(MSG_ACTS.filter(function (a) { return a[0] !== 'pin'; }));
  function who(name, time) {
    var ai = !name || name === 'Helios';
    return '<div class="who"><b>' + esc(name || 'Helios') + '</b>' + (ai ? ACTS_HTML : '') + '<span class="ts">' + esc(time || NOW) + '</span></div>';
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
    ['Antigravity', 'Google Antigravity & Gemini models'],
    ['Local general', 'Private, on the Mac Studio'],
    ['Free', 'Free cloud models, the last backup']
  ];
  var MODELS_WITH_CODER = [...MODELS.slice(0, -1), ['Local coder', 'Runs on the Mac Studio'], MODELS.at(-1)];
  var EFFORTS = [['Low', 'Fast answers for quick questions'], ['Medium', 'Balanced, the default'], ['High', 'Slower, thinks it through'], ['Extra high', 'For hard problems'], ['Max', 'Takes as long as it needs']];
  var saved = function (k, d) { try { return localStorage.getItem('helios.' + k) || d; } catch (e) { return d; } };
  H.prefs = { model: function () { return saved('model', 'Auto'); }, effort: function () { return saved('effort', 'Medium'); },
    localPermissions: function () {
      var v = saved('localPermissions', 'default');
      return ['review', 'default', 'auto', 'turbo', 'acceptEdits', 'plan'].includes(v) ? v : 'default';
    },
    set: function (k, v) { try { localStorage.setItem('helios.' + k, v); } catch (e) {} H.emit('prefs', { key: k, value: v }); },
    /* Flags use '1' for on and '' for off. */
    flag: function (k) { var on = k === 'thinking' || k === 'workingGroup' || k === 'projectMarkdown'; try { var v = localStorage.getItem('helios.' + k); return v == null ? on : v === '1'; } catch (e) { return on; } } };
  H.LOCAL_PERMISSIONS = [
    ['review', 'Request Review', 'Every command requires approval.'],
    ['default', 'Default', 'Ask before sensitive operations.'],
    ['auto', 'Auto', 'Automatically decide if commands run.'],
    ['turbo', 'Turbo', 'Run all commands without restrictions.'],
    ['acceptEdits', 'Accept edits', 'Allow file edits automatically; ask for commands.'],
    ['plan', 'Plan only', 'Read-only: inspect and plan without edits or commands.']
  ];
  H.PERM_SVG = {
    review: '<svg class="perm-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
    default: '<svg class="perm-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1"/></svg>',
    auto: '<svg class="perm-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3Z"/></svg>',
    turbo: '<svg class="perm-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3Z"/><path d="M12 8v5"/><circle cx="12" cy="16" r=".8" fill="currentColor"/></svg>',
    acceptEdits: '<svg class="perm-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3Z"/><path d="M9 12l2 2 4-4"/></svg>',
    plan: '<svg class="perm-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/></svg>'
  };
  H.openPermissionsMenu = function (anchor, currentMode, onPick) {
    var settingsDefault = H.prefs.localPermissions();
    var toItem = function (m) {
      return {
        label: m[1], sub: m[2], value: m[0], checked: m[0] === currentMode,
        badge: m[0] === settingsDefault ? 'From settings' : undefined,
        badgeInfo: m[0] === settingsDefault ? 'Configured in Settings → General (Default local permissions).' : undefined,
        logo: '<span class="perm-logo">' + (H.PERM_SVG[m[0]] || H.PERM_SVG.default) + '</span>'
      };
    };
    var primary = H.LOCAL_PERMISSIONS.slice(0, 4).map(toItem);
    var extra = H.LOCAL_PERMISSIONS.slice(4).map(toItem);
    popMenu(anchor, [{ head: 'Local Permissions' }].concat(primary, [{ sep: true }], extra), function (it) { onPick(it.value); }, { cls: 'perm-menu', label: 'Local Permissions' });
  };
  Object.defineProperty(H, 'MODELS', { get: () => H.caps().local.coderName ? MODELS_WITH_CODER : MODELS });
  H.EFFORTS = EFFORTS;
  /* What each model offers, from the brain (GET /api/models/capabilities); a sample in mock mode, the brain's own fallback until it answers. */
  var LEVEL = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }, ALL = Object.keys(LEVEL);
  var CAPS_SAMPLE = { claude: { levels: ALL, fast: 'Uses extra usage credits' }, codex: { levels: ALL, ultra: true, fast: '1.5x speed' }, free: { levels: ['low', 'medium', 'high'] }, local: { name: 'Qwen3.8 Flash Next', levels: [], thinking: true } };
  var CAPS_FALLBACK = { claude: { levels: ALL, fast: null }, codex: { levels: ['low', 'medium', 'high'], ultra: false, fast: null }, free: { levels: ['low', 'medium', 'high'] }, local: { levels: [], thinking: true } };
  var caps = null;
  H.caps = function () { return caps || (H.live ? CAPS_FALLBACK : CAPS_SAMPLE); };
  function loadCaps() {
    if (H.live) return H.call('GET', '/api/models/capabilities').then(function (c) { caps = c; H.emit('prefs', { key: 'caps' }); }, function () {});
  }
  H.modelLabel = function (name) {
    if (!/^Local (general|coder)$/.test(name)) return name;
    var local = H.caps().local;
    return (name === 'Local coder' && local.coderName) || local.name || 'Local model';
  };
  H.refreshModelCaps = loadCaps;
  if (H.on) H.on('start', loadCaps);
  /* model + saved effort -> the levels it offers (labels), the nearest one at or below the saved one, and its switches */
  H.effortView = function (model, effort, win) {   /* win: { flag(key) } reads a project window's own switches instead of the chat prefs */
    var c = H.caps(), exact = win && win.capabilities, toggle = function (key, label, note) { return { key: key, label: label, note: note || '', on: win && win.flag ? !!win.flag(key) : H.prefs.flag(key) }; };
    var p = model === 'Claude' ? c.claude : model === 'Codex' ? c.codex : model === 'Antigravity' ? (c.antigravity || { levels: ALL }) : model === 'Free' ? c.free : /^Local /.test(model) ? c.local : { levels: ALL };
    p = exact || p;
    var levels = ALL.filter(function (l) { return (p.levels || []).includes(l); }).map(function (l) { return LEVEL[l]; });
    var want = EFFORTS.findIndex(function (e) { return e[0] === effort; });
    var below = levels.filter(function (l) { return EFFORTS.findIndex(function (e) { return e[0] === l; }) <= want; });
    var toggles = [].concat(p.ultra ? [toggle('ultra', 'Ultra')] : [], p.fast ? [toggle('fast', 'Fast', p.fast)] : [], p.thinking ? [toggle('thinking', 'Thinking')] : []);
    return { levels: levels, shown: below.length ? below[below.length - 1] : exact ? '' : levels[0] || '', toggles: toggles };
  };
  /* the chip's level text: "High · Fast", "Max · Ultra", "Thinking off" */
  H.effortText = function (model, effort, win) {
    var v = H.effortView(model, effort, win);
    return [v.shown].concat(v.toggles.map(function (t) { return t.key === 'thinking' ? (t.on ? '' : 'Thinking off') : t.on ? t.label : ''; })).filter(Boolean).join(' · ');
  };
  /* One chip for every chat box: provider logo, model name, thinking level, and caret. H.modelMenu opens it. */
  var logoFor = function (name) { return H.modelLogo ? H.modelLogo(name) : ''; };
  H.modelChip = function (attrs, model, effort, effortId, version) {
    return '<button class="comp-chip model-chip" type="button" aria-expanded="false" aria-label="Model: ' + esc(H.modelLabel(model)) +
      (version ? ', ' + esc(version) : '') + (effort ? (version ? ', intelligence: ' : ' ') + esc(effort) : '') + '" ' + attrs + '>' +
      '<span class="cc-logo" aria-hidden="true">' + logoFor(model) + '</span>' +
      '<span class="cc-m">' + esc(H.modelLabel(model)) + '</span>' + (version ? '<span class="cc-version">' + esc(version) + '</span>' : '') +
      ' <span class="cc-e"' + (effortId ? ' id="' + effortId + '"' : '') + '>' + esc(effort) + '</span>' +
      '<span class="cc-caret" aria-hidden="true">' + ic('chevron-down', 's12') + '</span></button>';
  };
  /* A chat box's chip: it keeps the model and saved effort, shows the level and switches that model gets, and repaints on any pref change. */
  H.effortChip = function (attrs, model, effort, effortId) {
    return H.modelChip('data-model="' + esc(model) + '" data-effort="' + esc(effort) + '" ' + attrs, model, H.effortText(model, effort), effortId);
  };
  H.paintModelChip = function (chip, model, effort, version = chip.dataset.modelVersion) {
    var caps = version && H.exactModelCaps?.(model, version);
    var text = H.effortText(model, effort, caps ? { capabilities: caps } : undefined), l = chip.querySelector('.cc-logo');
    chip.dataset.model = model; chip.dataset.effort = effort;
    if (version) chip.dataset.modelVersion = version;
    else delete chip.dataset.modelVersion;
    if (l) l.innerHTML = logoFor(model);
    chip.querySelector('.cc-m').textContent = version || H.modelLabel(model); chip.querySelector('.cc-e').textContent = text;
    chip.setAttribute('aria-label', 'Model: ' + H.modelLabel(model) + (version ? ', ' + version : '') + (text ? (version ? ', intelligence: ' : ' ') + text : ''));
  };
  if (H.on) H.on('prefs', function () {   /* a switch flipped anywhere, or the capabilities arrived */
    document.querySelectorAll('.model-chip[data-effort]').forEach(function (c) { H.paintModelChip(c, c.dataset.model, c.dataset.effort); });
  });
  var QUICK = [['Brief me', 'Brief me'], ['Status', 'Status'], ['Agents', 'What are my agents doing?'], ['Calendar', 'What’s on my calendar today?'], ['Draft', 'Draft']];
  var ATTACH = [
    ['VYCE - Solace tech pack.pdf', 'VYCE / Solace, edited yesterday', 'note'],
    ['Photography shot list.csv', 'Photography Business, edited Oct 16', 'note'],
    ['Resume, fall 2026.pdf', 'Career, edited Oct 14', 'note']
  ];
  var RECENT = [['Photography portfolio', 'chat-print'], ['Internship research', 'chat-intern'], ['Triathlon base plan', 'chat-tri']];

  /* seeded tabs 2 and 3: a running job that needs one decision, and a live research thread */
  function card(title, meta, pct, steps, nav) {
    var pr = H.h && H.h.progress ? H.h.progress(pct, { steps: steps, size: 'sm', label: title + ' progress' }) : '';
    return '<div class="task-card" tabindex="0" data-ai="' + esc(title + '\n' + meta) + '" data-ai-kind="job">' +
      '<div class="tc-top"><span class="tc-title">' + esc(title) + '</span></div><div class="tc-meta">' + esc(meta) + '</div>' + pr +
      '<div class="acts"><button class="btn sm" type="button" data-nav="' + nav + '">Open job</button></div></div>';
  }
  function seedPrint() {
    return '<div class="day">Today</div>' +
      entry(true, '9:12 AM') + '<p>Build the photography portfolio in Claude Code. Portfolio grid, client booking form, mobile first.</p></div>' +
      entry(false, '9:14 AM') + '<p>Builder picked it up in Claude Code. It’s seven steps, and you’ll get a preview link after step 5, the client booking form.</p>' +
        card('Photography portfolio build', 'Builder in Claude Code, step 4 of 7', 58, 7, 'briefing|jobs') + '</div>' +
      entry(false, '9:48 AM') + '<p>Builder needs one decision before step 5: which photo leads the hero? The portrait collection has 8 selects ready to review.</p>' +
        '<div class="acts"><button class="btn sm" type="button" data-q="Use the portrait collection for the hero">Use portraits</button>' +
        '<button class="btn sm" type="button" data-q="Show me the hero options">Show options</button></div></div>';
  }
  function seedIntern() {
    return '<div class="day">Today</div>' +
      entry(true, '9:30 AM') + '<p>Find summer 2027 quant and fintech internships. Austin, NYC or remote.</p></div>' +
      entry(false, '9:31 AM') + '<p>Recruiter is scanning 40 job boards in Codex. I’ll post matches here as they land.</p>' +
        card('Internship search', 'Recruiter in Codex, 12 of 40 boards', 30, 0, 'briefing|jobs') + '</div>';
  }
  var INTERN_UPDATE = 'Two new matches since 9:30: the quant research intern at Kestrel Partners, where Chris Novak recruits, and a payments data intern at Meridian Clearing in Austin. Want both on the board?';

  var el = {}, model = H.prefs.model(), effort = H.prefs.effort(), pending = 0, built = false;
  var tabs = [], active = null, tabSeq = 0, closed = null;

  function build() {
    if (built) return; built = true;
    var panel = $('#helios-panel');
    if (!panel) return;
    panel.innerHTML =
      '<div class="hp-head">' +
        '<h2 class="hp-title">Helios</h2>' +
        '<span class="hp-st" id="hp-state" aria-live="polite"><span class="dot"></span><span class="hp-st-t">Ready</span></span><span class="spacer"></span>' +
        '<span class="hp-cm" id="hp-cm" role="meter" aria-label="Context used" aria-valuemin="0" aria-valuemax="100" data-tip="How much of this chat’s memory is in use">' +
          '<span class="hp-cm-bar"><i></i></span><span class="hp-cm-t">Context <b>0%</b></span></span>' +
        '<button class="btn btn-icon sm" type="button" id="hp-history" aria-label="Recent chats" aria-haspopup="menu" data-tip="Recent chats">' + ic('clock') + '</button>' +
      '</div>' +
      '<div class="hp-tabs" id="hp-tabs">' +
        '<div class="hp-tabs-list" id="hp-tabs-list" role="tablist" aria-label="Chats"></div>' +
        '<button class="hp-tabs-btn" type="button" id="hp-tabs-more" aria-haspopup="menu" aria-label="All chats" data-tip="All chats" hidden>' + ic('chevron-down', 's16') + '</button>' +
        '<button class="hp-tabs-btn" type="button" id="hp-new" aria-label="New chat" data-tip="New chat">' + ic('plus', 's16') + '</button>' +
      '</div>' +
      '<div class="hp-orb" aria-hidden="true"><canvas class="orb"></canvas><canvas class="bars"></canvas></div>' +
      '<div class="hp-threads" id="hp-threads"></div>' +
      '<div class="hp-quick" id="hp-quick" role="group" aria-label="Quick commands">' + QUICK.map(function (q) {
        return '<button class="hp-qc" type="button" data-q="' + esc(q[1]) + '">' + esc(q[0]) + '</button>';
      }).join('') + '</div>' +
      '<div class="composer chat-compose" id="hp-composer">' +
        '<div id="hp-ctx"></div>' +
        '<div class="comp-input">' +
        '<button class="round-btn" type="button" id="hp-attach" aria-haspopup="menu" aria-label="Attach context" data-tip="Attach a file or this page">' + ic('plus') + '</button>' +
        '<label class="sr-only" for="hp-input">Message Helios</label>' +
        '<textarea id="hp-input" rows="1" placeholder="Ask Helios…" aria-describedby="hp-compose-hint"></textarea>' +
        '<button class="round-btn send" type="button" id="hp-send" aria-label="Send" data-tip="Send">' + ic('arrow-up') + '</button>' +
        '<button class="round-btn mic" type="button" id="hp-mic" aria-pressed="false" aria-label="Talk to Helios" data-tip="Talk to Helios">' + ic('mic') + '</button>' +
        '</div>' +
        '<div class="comp-foot">' +
          '<button class="comp-chip" type="button" id="hp-force-local" aria-pressed="false">Force local</button><span class="spacer"></span>' +
          H.effortChip('id="hp-model"', model, effort, 'hp-effort') +
        '</div>' +
      '</div>' +
      '<p class="hp-hint" id="hp-compose-hint">/ for commands, @ for context</p>';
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
    el.cm = $('#hp-cm');
    if (H.makeOrb) H.makeOrb($('.hp-orb .orb', panel), $('.hp-orb .bars', panel), { count: 1100 });
    var today = newTab(H.live ? '' : 'Today', H.live ? null : SEED, { activate: true });
    if (!H.live) newTab('Photography', seedPrint(), { status: 'need' });
    var intern = !H.live && newTab('Internships', seedIntern());
    wire();
    dock();
    fab();
    grip();
    const restored = H.live && restorePanel(today);
    activate(restored || today);
    if (restored) refreshPanelChats({ type: "chats" });
    /* Helios posts Recruiter's latest matches into the background tab: its dot runs arc, then turns ember */
    if (!H.live) setTimeout(function () { stream(INTERN_UPDATE, null, intern, true); }, reduced ? 0 : 1400);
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
      '<p class="hp-start">Use <span class="kbd">@</span> to add a page, person or file.</p>';
    if (el.threads) el.threads.appendChild(t.thread);
    watchScroll(t.thread);
    tabs.splice(opts.at != null ? opts.at : tabs.length, 0, t);
    if (opts.activate && el.input) activate(t);
    else renderTabs();
    return t;
  }
  function activate(t) {
    if (!t) return;
    var switching = active !== t;
    var direction = active && switching ? Math.sign(tabs.indexOf(t) - tabs.indexOf(active)) : 0;
    if (switching) el.input.dispatchEvent(new Event('helios:composer-reset'));
    if (active && active !== t) {
      active.draft = el.input.value;
      active.scroll = active.thread.scrollTop;
      active.thread.hidden = true;
      active.thread.id = 'hp-thread-' + active.id;
    }
    active = t;
    if (H.emit) H.emit('desktop-selection');
    t.thread.hidden = false;
    t.thread.id = 'hp-thread';          /* #hp-thread is always the visible conversation */
    el.thread = t.thread;
    if (t.status === 'need') t.status = '';
    if (switching && H.hold) H.hold.cancel(el.input);   /* the box now shows another tab; the message stays there as its draft */
    el.input.value = t.draft || '';
    grow();
    renderCtx();
    renderMeter();
    renderTabs();
    H.chat.controls(el.composer, t);
    if (t.scroll == null) toLatest(t); else t.thread.scrollTop = t.scroll;
    if (switching && H.motion) H.motion.switchView(t.thread, direction ? direction * 6 + 'px' : undefined);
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
        '<button class="hp-tab-b" type="button" role="tab" id="hp-tab-' + t.id + '" aria-selected="' + on + '" aria-keyshortcuts="Delete" aria-controls="' + t.thread.id + '"' +
          ' tabindex="' + (on ? 0 : -1) + '" data-tip="' + esc(name) + '" aria-label="' + esc(name + word) + '">' +
          (st ? '<span class="dot ' + st + '" aria-hidden="true"></span>' : '') + '<span class="hp-tab-t">' + esc(name) + '</span></button>' +
        '<span class="hp-tab-x" aria-hidden="true" data-tip="Close">' + ic('x', 's14') + '</span></div>';
    }).join('');
    H.commands?.updateHints(el.tabs);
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
  function setStatus(t) { if (t) renderTabs(); if (active) H.chat.controls(el.composer, active); }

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
  /* context meter: a fixed base (instructions and vault memory) plus the thread's length.
     ponytail: characters stand in for tokens, swap in a real token count when a model is wired up */
  var CTX_BASE = 23, CTX_CHARS = 55;
  function ctxPct(t) { return Math.min(99, Math.round(CTX_BASE + t.thread.textContent.replace(/\s+/g, ' ').length / CTX_CHARS)); }
  function renderMeter() {
    if (!el.cm || !active) return;
    var p = ctxPct(active);
    el.cm.setAttribute('aria-valuenow', String(p));
    el.cm.classList.toggle('hi', p >= 80);
    el.cm.querySelector('i').style.width = p + '%';
    el.cm.querySelector('b').textContent = p + '%';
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
    if (t === active && H.motion) H.motion.enter(node);
    toBottom(t);
    if (t === active) renderMeter();
    return node;
  }
  function addMe(text, t) {
    t = t || active;
    var n = add(entry(true) + '<p></p></div>', t); n.querySelector('p').textContent = text; toBottom(t);
    if (t === active) renderMeter();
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
        if (t === active) { toBottom(t); renderMeter(); } else t.scroll = null;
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

  /* typed and spoken turns share context and Force local (the chip, or a private section) */
  function routing(t) {
    var context = (t && t.ctx) || {}, inline = H.chat.context(context.context || context.title || '', context.section);
    if (context.ref) { inline.context = [context.ref]; inline.inlineContext = []; }
    inline.forceLocal = inline.forceLocal || $('#hp-force-local').getAttribute('aria-pressed') === 'true';
    return inline;
  }

  function unsent(t, request, node) {
    if (request.forceLocal && !routing(t).forceLocal) return false;   /* asked locally: back in the box it could go to the cloud */
    node.previousElementSibling.remove(); node.remove();
    t.draft = [request.text, t === active ? el.input.value : t.draft].filter(Boolean).join('\n\n');
    if (t === active) { el.input.value = t.draft; grow(); }
    return true;
  }
  function liveReply(t, request) {
    t.unsent = function (request, node) { return unsent(t, request, node); };
    pending++; setPill();
    H.chat.reply(t, request, t.thread, function () { if (t === active) toBottom(t); setStatus(t); }, function (head) {
      head.insertAdjacentHTML('beforeend', LIVE_ACTS_HTML);
    }, function (next) { addMe(next.text, t); liveReply(t, next); }).finally(function () { pending--; setPill(); setStatus(t); });
  }

  function reply(prompt, t) {
    t = t || active;
    if (H.live) {
      if (t.busy) return;
      /* "ask <agent> to …" starts a job for that agent instead of a chat reply */
      var job = /^ask\s+([a-z]+)\s+to\s+([\s\S]+)$/i.exec(prompt.trim());
      var agent = job && H.data.list('agents').filter(function (a) { return a.n.toLowerCase() === job[1].toLowerCase(); })[0];
      if (agent) { startJob(agent, job[2].trim(), t); return; }
      liveReply(t, Object.assign(routing(t), { text: prompt, choice: model, effort: effort }));
      return;
    }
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

  function startJob(agent, task, t) {
    H.call('POST', '/api/jobs', { agent: agent.id, task: task })
      .then(function () { stream('Started a job for ' + agent.n + ': ' + task + '. Follow it in Jobs.', null, t, true); },
        function (e) { stream('Couldn’t start that job. ' + e.message, null, t, true); });
  }
  function send() {
    if (H.live && active.busy) return;
    var text = el.input.value.trim();
    if (!text) { el.input.focus(); return; }
    if (H.hold && H.hold(el.input, send)) return;
    addMe(text);
    el.input.value = '';
    active.draft = '';
    grow();
    reply(text);
  }
  function grow() { el.input.style.height = 'auto'; el.input.style.height = Math.min(el.input.scrollHeight, 160) + 'px'; }

  function setCtx(c, t) {
    t = t || active;
    if (c && !c.section) c.section = [H.current.section, H.current.page].join('/');
    t.ctx = c && c.title ? c : null;
    if (t === active) { renderCtx(); if (H.emit) H.emit('desktop-selection'); }
  }
  function renderCtx() {
    var c = active && active.ctx;
    el.ctx.innerHTML = c ? '<span class="comp-chip ctx" title="' + esc(c.context || c.title) + '"><span>' + esc(c.title) + '</span>' +
      '<button class="x" type="button" aria-label="Remove ' + esc(c.title) + ' from context">' + ic('x', 's14') + '</button></span>' : '';
  }
  /* ---------- message actions ---------- */
  /* a Markdown reply hands on its raw source (_md); scripted entries are read from their paragraphs and lists */
  function msgText(entryEl) {
    if (entryEl._md != null) return entryEl._md.trim();
    return [].map.call(entryEl.querySelectorAll(':scope > p, :scope > ul > li'), function (n) {
      return n.tagName === 'LI' ? [].map.call(n.childNodes, function (c) { return c.textContent.trim(); }).join(' ') : n.textContent.trim();
    }).filter(Boolean).join('\n');
  }
  function msgAct(kind, entryEl) {
    if (!entryEl || !active) return;
    var text = msgText(entryEl);
    if (kind === 'copy') {
      var said = function (msg) { return function () { if (H.toast) H.toast(msg); }; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(said('Copied message'), said('Couldn’t copy'));
      else said('Couldn’t copy')();
    } else if (kind === 'pin') {
      if (H.toast) H.toast('Pinned to Helios/Pinned');
    } else if (kind === 'read') {
      var body = entryEl.querySelector(':scope > .md');
      talk(body ? body.innerText : text);   /* the words as read, not the Markdown markers */
    } else if (kind === 'branch') {
      var from = active, html = '', top = entryEl;
      while (top && top.parentNode !== from.thread) top = top.parentNode;   /* the entry may sit inside a wrapper */
      if (!top) return;
      for (var n = from.thread.firstElementChild; n; n = n.nextElementSibling) {
        var copy = n.cloneNode(true);
        copy.querySelectorAll('.chat-thought, .chat-private, .chat-reply > button').forEach(function (x) { x.remove(); });
        html += copy.outerHTML;
        if (n === top) break;
      }
      var t = newTab('Branch of ' + tabTitle(from), html +
        '<div class="day">Branched from ' + esc(tabTitle(from)) + '</div>', { activate: true, at: tabs.indexOf(from) + 1 });
      [].forEach.call(t.thread.querySelectorAll('.caret'), function (p) { p.classList.remove('caret'); });
      var was = from.thread.querySelectorAll('.entry');   /* the copies keep their raw Markdown for Copy */
      [].forEach.call(t.thread.querySelectorAll('.entry'), function (e, i) { if (was[i]._md != null) e._md = was[i]._md; });
      t.ctx = from.ctx; renderCtx(); renderMeter();
      if (H.toast) H.toast('Branched to a new tab');
    }
  }

  /* ---------- pop menus (model, recent chats) ---------- */
  var openMenu = null;
  function closeMenu(refocus, instant) {
    if (!openMenu) return;
    var m = openMenu; openMenu = null;
    m.anchor.setAttribute('aria-expanded', 'false');
    m.node.inert = true;
    if (H.motion && !instant) H.motion.exit(m.node, function () { m.node.remove(); });
    else m.node.remove();
    document.removeEventListener('pointerdown', m.outside, true);
    if (refocus) m.anchor.focus();
  }
  function popMenu(anchor, items, pick, opts) {
    if (openMenu && openMenu.anchor === anchor) { closeMenu(true); return; }
    closeMenu();
    var node = document.createElement('div');
    node.className = 'menu float' + (opts && opts.cls ? ' ' + opts.cls : '');
    node.setAttribute('role', 'menu');
    if (opts && opts.label) node.setAttribute('aria-label', opts.label);
    node.innerHTML = items.map(function (it, i) {
      if (it.sep) return '<div class="menu-sep" role="separator"></div>';
      if (it.head) return '<div class="cm-sub" role="presentation">' + esc(it.head) + '</div>';
      return '<button class="menu-item' + (it.sub ? ' tall' : '') + (it.logo ? ' has-logo' : '') + '" type="button" role="menuitem' + (it.toggle ? 'checkbox' : it.checked != null ? 'radio' : '') + '"' +
        (it.checked != null ? ' aria-checked="' + !!it.checked + '"' : '') + (it.more ? ' aria-haspopup="menu"' : '') + (it.disabled ? ' disabled' : '') + ' data-i="' + i + '">' + (it.logo || (it.icon ? ic(it.icon) : '')) +
        '<span class="mi-text"><span class="mi-label">' + esc(it.label) +
        (it.badge ? '<span class="mi-badge"' + (it.badgeInfo ? ' title="' + esc(it.badgeInfo) + '"' : '') + '>' + esc(it.badge) +
          (it.badgeInfo ? '<svg class="mi-badge-info" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 7v4"/><circle cx="8" cy="5" r=".6" fill="currentColor" stroke="none"/></svg>' : '') +
          '</span>' : '') +
        '</span>' + (it.sub ? '<span class="mi-sub">' + esc(it.sub) + '</span>' : '') + '</span>' +
        (it.note ? '<span class="mi-note">' + esc(it.note) + '</span>' : '') + (it.key ? '<span class="mi-key">' + esc(it.key) + '</span>' : '') +
        (it.checked && !it.toggle ? '<span class="mi-check" aria-hidden="true">' + ic('check', 's12') + '</span>' : '') +
        (it.more ? ic('chevron-right', 'mi-more') : '') + (it.toggle ? '<span class="mi-switch" aria-hidden="true"></span>' : '') + '</button>';
    }).join('');
    ($('#layer') || document.body).appendChild(node);
    var r = anchor.getBoundingClientRect(), w = node.offsetWidth, h = node.offsetHeight;
    var left = Math.max(8, Math.min(r.left, innerWidth - w - 8)), above = r.top - h - 6 > 8 || r.top > innerHeight - r.bottom;
    node.style.left = left + 'px';
    node.style.top = Math.max(8, Math.min(above ? r.top - h - 6 : r.bottom + 6, innerHeight - h - 8)) + 'px';
    node.style.setProperty('--ox', (r.left - left + 12) + 'px');
    node.style.setProperty('--oy', above ? '100%' : '0');
    var btns = [].slice.call(node.querySelectorAll('.menu-item:not(:disabled)'));
    node.addEventListener('click', function (e) {
      var b = e.target.closest('.menu-item'); if (!b) return;
      var it = items[+b.dataset.i];
      if (it.toggle) { it.checked = !it.checked; b.setAttribute('aria-checked', String(it.checked)); pick(it); return; }   /* a switch flips in place */
      closeMenu(true); pick(it);
    });
    node.addEventListener('keydown', function (e) {
      var i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length].focus();
      } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); btns[e.key === 'Home' ? 0 : btns.length - 1].focus(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
      else {
        var keyed = items.filter(function (it) { return it.key && it.key === e.key; })[0];
        if (keyed) { e.preventDefault(); closeMenu(true); pick(keyed); }
      }
    });
    var outside = function (e) { if (!node.contains(e.target) && !anchor.contains(e.target)) closeMenu(); };
    document.addEventListener('pointerdown', outside, true);
    anchor.setAttribute('aria-expanded', 'true');
    openMenu = { node: node, anchor: anchor, outside: outside };
    (node.querySelector('[aria-checked="true"]:not([role="menuitemcheckbox"])') || btns[0] || node).focus();   /* a menu of only disabled items still takes focus */
  }
  function paintChip() { if (el.model) H.paintModelChip(el.model, model, effort); }
  function setEffort(v) { effort = v; paintChip(); }
  function setModel(v) { model = v; paintChip(); }
  H.on('prefs', function (p) {
    if (p.key === 'effort') setEffort(p.value);
    else if (p.key === 'model') { loadCaps(); if (el.model) setModel(p.value); }
  });
  /* A chat continued on the Chats page shows up in its open tab here too. */
  H.on('data', refreshPanelChats);
  function refreshPanelChats(d) {
    if (d.type !== 'chats' || !H.live || pending) return;
    tabs.forEach(function (t) {
      if (!t.chatId || !t.thread) return;
      var rec = H.data.list('chats').find(function (c) { return c.id === t.chatId; });
      if (!rec || !Array.isArray(rec.messages) || rec.messages.length <= t.thread.querySelectorAll('.entry').length) return;
      t.thread.innerHTML = rec.messages.map(function (m) { return entry(m.role === 'user') + '</div>'; }).join('');
      rec.messages.forEach(function (m, i) {
        var n = t.thread.children[i];
        if (m.role !== 'user') {
          H.markdown(n, m.text, true);
          if (m.sources) { var src = n.appendChild(document.createElement('div')); src.className = 'chat-sources'; src.innerHTML = H.chat.sources(m.sources); }
          return;
        }
        var p = n.appendChild(document.createElement('p')); p.style.whiteSpace = 'pre-wrap'; p.textContent = m.text;
      });
    });
  }
  H.popMenu = popMenu;   /* the shell's rail (avatar, section name) reuses these menus */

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
    if (H.live) H.chat.bindNotes(el.input, 'hp-note-picker', function (note) { setCtx(note); });
    /* before Enter-to-send below: an open preview takes the key */
    H.chat.bindCommands(el.input, 'hp-slash-picker', {
      model: function () { H.modelMenu(el.model, model, setModel, effort, saveEffort); },
      effort: function () { H.effortMenu(el.model, model, effort, saveEffort, setModel); },
      local: function () { $('#hp-force-local').click(); },
      newChat: newChat, send: send
    });
    el.input.addEventListener('input', function () { grow(); if (active) active.draft = el.input.value; });
    el.input.addEventListener('keydown', function (e) { H.chatKeys.handle(e, send); });
    if (H.prefs.flag('local')) $('#hp-force-local').setAttribute('aria-pressed', 'true');   /* Settings: Force local by default */
    H.on('prefs', function (p) { if (p.key === 'local') $('#hp-force-local').setAttribute('aria-pressed', String(p.value === '1')); });
    $('#hp-force-local').addEventListener('click', function () { this.setAttribute('aria-pressed', String(this.getAttribute('aria-pressed') !== 'true')); });
    $('#hp-send').addEventListener('click', function () { if (H.live && active.busy) active.controller?.abort(); else send(); });
    $('#hp-new').addEventListener('click', newChat);
    $('#hp-history').addEventListener('click', function () {
      popMenu(this, (H.live ? H.data.list('chats').slice().sort(function(a,b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); }).slice(0,5).map(function(c) { return [c.title,c.id]; }) : RECENT).map(function (r) { return { label: r[0], id: r[1], icon: 'message' }; }), function (it) {
        if (H.navigate) H.navigate('chats', it.id);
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
    /* quick commands send their prompt in the current tab */
    $('#hp-quick').addEventListener('click', function (e) {
      var q = e.target.closest('[data-q]'); if (!q || (H.live && active.busy)) return;
      addMe(q.getAttribute('data-q')); reply(q.getAttribute('data-q'));
    });
    function saveEffort(v) { setEffort(v); H.prefs.set('effort', v); }
    el.model.addEventListener('click', function () { H.modelMenu(el.model, model, setModel, effort, saveEffort); });
    /* A new local model from Hugging Face: the brain pins the commit, checks the file and downloads it in the background. */
    H.addLocalModel = function () {
      H.openDialog({ title: 'Add a local model', text: 'A GGUF model from Hugging Face. Helios downloads it to the Mac Studio, then you can choose it.',
        fields: '<label class="field">Repository<input class="input" name="repo" placeholder="owner/name-GGUF" autocomplete="off" spellcheck="false" required></label>' +
          '<label class="field">File<input class="input" name="file" placeholder="model-Q4_K_M.gguf, or the first shard" autocomplete="off" spellcheck="false" required></label>' +
          '<label class="field">Name<input class="input" name="name" placeholder="What Helios calls it" autocomplete="off" required></label>',
        submit: 'Add and download',
        onSubmit: function (form) {
          var get = function (n) { return form.querySelector('[name="' + n + '"]').value.trim(); }, body = { repo: get('repo'), file: get('file'), name: get('name'), role: 'general' };
          if (!body.repo || !body.file || !body.name) return 'Fill in the repository, file and name.';
          if (!/\.gguf$/i.test(body.file)) return 'Helios runs GGUF files: the file name ends in .gguf.';
          H.call('POST', '/api/models', body).then(function (m) { H.toast('Downloading ' + m.name + '. Choose it once it’s in.'); }, function (e) { H.toast(e.message); });
          return true;
        } });
    };
    $('#hp-attach').addEventListener('click', function () {
      var here = H.current && H.findPage ? H.findPage(H.current.section, H.current.page) : null;
      var items = H.live ? H.data.list('notes').filter(function(n) { return n.provenance && /\.md$/i.test(n.provenance.ref); }).map(function(n) { return { label:n.title || n.id, ref:n.provenance.ref, icon:'note' }; }) : ATTACH.map(function (a) { return { label: a[0], sub: a[1], icon: a[2] }; });
      /* the Map lists private titles, so its text never goes to a chat (it can also sit under Settings) */
      if (here && !document.querySelector('#main-scroll .sec-map')) items.unshift({ label: 'This page: ' + here.node.label, sub: 'What you are looking at now', icon: 'note', page: here.node.label });
      if (!items.length) items.push({ label: 'Nothing to attach here', icon: 'note', disabled: true });
      popMenu(this, items, function (it) {
        setCtx({ title: it.page || it.label, context: it.page && H.live ? $('#main-scroll').textContent : it.sub, ref: it.ref });
        el.input.focus();
      });
    });
    /* sample mode only: live voice (41-voice.js) owns the mic and Ctrl */
    el.mic.addEventListener('click', function () {
      if (H.live) return;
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
    /* hold Control in the chat to dictate, let go to stop */
    var micOn = function () { return el.mic.getAttribute('aria-pressed') === 'true'; };
    H.holdCtrl(function () { return !H.live && H.panel.isOpen() && H.inPanel() && !document.querySelector('dialog[open]'); },
      function () { if (!micOn()) el.mic.click(); }, function () { if (micOn()) el.mic.click(); });
    el.ctx.addEventListener('click', function (e) { if (e.target.closest('.x')) { setCtx(null); el.input.focus(); } });
    el.threads.addEventListener('click', function (e) {
      var act = e.target.closest('.msg-act');
      if (act) { msgAct(act.getAttribute('data-act'), act.closest('.entry')); return; }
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
    const main = $('#main-scroll');
    let frame = 0;
    function position() {
      frame = 0;
      if (b.hidden || !b.offsetWidth || b === document.activeElement) return;
      const focused = document.activeElement;
      const r = b.getBoundingClientRect(), sheet = b.parentElement.getBoundingClientRect();
      const edge = Math.min(r.left - sheet.left, sheet.right - r.right);
      const left = sheet.left + edge, right = sheet.right - edge - r.width;
      const preferred = H.prefs.flag('orbLeft');
      const protectedArea = main.contains(focused) && focused !== main ? focused.getBoundingClientRect() : null;
      const base = r.top + (Number(b.dataset.lift) || 0);
      function covered(x, y) {
        if (protectedArea && protectedArea.bottom > y && protectedArea.top < y + r.height &&
            protectedArea.right > x && protectedArea.left < x + r.width) return true;
        return document.elementsFromPoint(x + r.width/2,y + r.height/2)
          .some(n => main.contains(n) && n.matches('button,a,input,select,textarea,[role=button],[contenteditable=true]'));
      }
      // Try another row before yielding both corners to controls on a dense page.
      for (let lift = 0; lift <= 2 * (r.height + 8) && base - lift >= sheet.top; lift += r.height + 8) {
        for (const useLeft of [preferred, !preferred]) {
          if (covered(useLeft ? left : right, base - lift)) continue;
          b.classList.toggle('orb-left', useLeft);
          b.classList.remove('orb-yield');
          b.dataset.lift = String(lift);
          b.style.translate = lift ? '0 -' + lift + 'px' : '';
          return;
        }
      }
      b.classList.add('orb-yield');
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(position); }
    function configure() {
      b.hidden = H.prefs.flag('orbHidden');
      b.classList.toggle('orb-small', H.prefs.flag('orbSmall'));
      b.classList.toggle('orb-left', H.prefs.flag('orbLeft'));
      schedule();
    }
    configure();
    H.on('prefs', e => { if (e.key.startsWith('orb')) configure(); });
    H.on('render', () => { b.classList.remove('orb-yield'); schedule(); });
    H.on('panel', schedule);
    main.addEventListener('focusin', schedule);
    main.addEventListener('focusout', schedule);
    main.addEventListener('scroll', schedule, {passive:true});
    window.addEventListener('resize', schedule);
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
    }
    function syncWidth() {
      g.setAttribute('aria-valuenow', String(parseInt(getComputedStyle(app).getPropertyValue('--panel-w'), 10)));
    }
    syncWidth();
    window.addEventListener('resize', syncWidth);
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
    g.addEventListener('dblclick', function () { app.style.removeProperty('--panel-w'); syncWidth(); });
    g.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      setW(wrap.offsetWidth + (e.key === 'ArrowLeft' ? 16 : -16));
    });
  }

  /* ---------- public API ---------- */
  function app() { return $('#app'); }
  var focusTimer = 0;
  // The desktop process exits on upgrade. A browser reload only needs this tab's storage.
  const restartKey = 'helios.panelRestart';
  function restartStorage() { return window.heliosDesktop ? localStorage : sessionStorage; }
  function cancelRestart() {
    try { restartStorage().removeItem(restartKey); } catch {}
  }
  function preparePanelRestart() {
    if (!H.live || !active) return true;
    if (pending || tabs.some(t => t.busy || t.ctx || t.invisible || (!t.chatId && t.thread.querySelector('.entry')))) return false;
    const rows = tabs.map(t => ({ title: t.title, chatId: t.chatId, draft: t === active ? el.input.value : t.draft }));
    try {
      restartStorage().setItem(restartKey, JSON.stringify({ rows, index: tabs.indexOf(active), until: Date.now() + 600000 }));
      return true;
    } catch { return false; }
  }
  function restorePanel(first) {
    let saved;
    try {
      saved = JSON.parse(restartStorage().getItem(restartKey));
      cancelRestart();
    } catch { cancelRestart(); return; }
    if (!saved || !(saved.until > Date.now()) || !Array.isArray(saved.rows) || !Number.isInteger(saved.index)
        || !saved.rows[saved.index] || !saved.rows.every(row => row && typeof row.title === 'string'
          && typeof row.draft === 'string' && (!row.chatId || typeof row.chatId === 'string'))) return;
    saved.rows.forEach((row, i) => {
      const tab = i ? newTab(row.title, null) : first;
      tab.title = row.title;
      tab.thread.setAttribute('aria-label', 'Conversation: ' + tabTitle(tab));
      tab.draft = row.draft;
      tab.chatId = row.chatId;
    });
    el.input.value = first.draft;
    return tabs[saved.index];
  }
  H.panel = {
    prepareRestart: preparePanelRestart, cancelRestart,
    voiceTurn: function () {
      var t = active;
      if (!t) return;
      var r = routing(t), reply, thought;
      return {
        request: { chatId: t.chatId, choice: model, effort: effort, context: r.context, inlineContext: r.inlineContext, forceLocal: r.forceLocal || undefined },
        receive: function (event, data) {
          if (!tabs.includes(t)) return;
          if (event === 'heard' && data.text) addMe(data.text, t);
          if (event === 'meta') {
            t.chatId = data.chatId;
            if (t === active) H.emit('desktop-selection');
          }
          if ((event === 'text' || event === 'thinking') && !reply) { reply = add(entry(false) + '</div>', t); reply._md = ''; thought = H.chat.thought(); reply.insertBefore(thought.el, reply.querySelector(':scope > .md')); }
          if (event === 'thinking') { thought.think(data.t); if (t === active) toBottom(t); }
          if (event === 'done' || event === 'error') thought?.settle();
          if (event === 'text') {
            thought.settle();
            H.markdown(reply, reply._md + data.t, true);   /* spoken replies come in a few sentences: paint each at once */
            if (t === active) toBottom(t);
          }
        }
      };
    },
    selection: function () { return active ? { chatId: active.chatId, projectRef: active.ctx && /^Projects\//.test(active.ctx.ref || '') ? active.ctx.ref : undefined } : {}; },
    isOpen: function () { var a = app(); return !!a && !a.classList.contains('panel-hidden'); },
    open: function (opts) {
      var a = app(); if (!a) return;
      var was = H.panel.isOpen();
      clearTimeout(focusTimer);
      $('#panel-wrap').inert = false;
      a.classList.remove('panel-hidden');
      if (opts && opts.focus && el.input) focusTimer = setTimeout(function () {
        if (H.panel.isOpen()) el.input.focus({ preventScroll: true });
      }, H.motion && H.motion.reduced() ? 0 : 60);
      if (!was && H.emit) H.emit('panel', { open: true });
    },
    close: function (opts) {
      var a = app(); if (!a) return;
      var was = H.panel.isOpen();
      clearTimeout(focusTimer);
      if (opts && opts.instant) {
        a.classList.add('instant');
        requestAnimationFrame(function () { requestAnimationFrame(function () { a.classList.remove('instant'); }); });
      }
      el.input?.dispatchEvent(new Event('helios:composer-reset'));
      closeMenu();
      var hadFocus = el.panel && el.panel.contains(document.activeElement);
      a.classList.add('panel-hidden');
      $('#panel-wrap').inert = true;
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
        setCtx({ title: opts.title, context: opts.context || '', section: opts.section, ref: opts.ref }, t);
      }
      if (question && !(H.live && t.busy)) { addMe(question, t); reply(question, t); }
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
