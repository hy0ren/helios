/* Comms: Daniel talks with his agents the way a team talks in Slack. Channels and DMs are the sidebar tree.
   The page shows the open channel (or search results), a composer with @-mentions, and a right pane for a thread or the members.
   Live: GET /api/comms, /api/comms/<id>/messages and /api/comms/search; POST messages, channels and jobs/<id>/stop; PATCH and DELETE
   channels and messages. A 'comms' source event refetches. Mock (?mock=1 or file://): a built-in sample; edits stay in the page. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc;
  const GROUP_MS = 5 * 60000, NEAR = 40, DAY = 864e5, MAX = 20000, WARN = 18000, READ_KEY = 'helios.comms.read.v1', DRAFT_KEY = 'helios.comms.drafts.v1',
    SIDE_KEY = 'helios.comms.side.v1', STAR_KEY = 'helios.comms.star.v1', MUTE_KEY = 'helios.comms.mute.v1', SAVED_KEY = 'helios.comms.saved.v1';
  /* the six reactions the brain accepts (REACTIONS in brain/src/comms.ts); @channel is the everyone entry of the agent list */
  const REACT = { '👍': 'Thumbs up', '✅': 'Done', '👀': 'Looking', '❤️': 'Love', '🎉': 'Celebrate', '❓': 'Question' };
  const EVERYONE = { id: 'channel', n: 'Everyone', role: 'Everyone in this channel', everyone: true };
  const C = { channels: [], agents: [], working: [], msgs: {}, loaded: false, inited: false, thread: null, drawer: false, stick: true,
    search: null, jump: null, unread: null, started: new Map(), open: new Set(), fresh: 0, stopping: new Set(), dels: new Map(), editing: null,
    profile: null, error: null };
  const SUGGEST = ['What are you working on?', 'Summarize what you did today', 'What’s blocking you?'];
  /* the composer's formatting row; null draws a separator */
  const FMT = [['mention', 'Mention an agent', 'at'], null, ['bold', 'Bold', 'bold'], ['code', 'Code', 'code'], ['block', 'Code block', 'code-block'], ['quote', 'Quote', 'quote']];
  const held = () => !!(H.live && H.conn && H.conn.readOnly);
  let root = null, page = null, lastPage = null, seq = 0, searchTimer = 0, searchSeq = 0, seenFor = null, seenIds = null;

  /* ---------- time and identity ---------- */
  const ms = v => (typeof v === 'number' ? v : Date.parse(v));
  const dkey = v => { const d = new Date(v); return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate(); };
  const clock = v => { const t = ms(v); return isNaN(t) ? '' : new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
  const iso = v => { const t = ms(v); return isNaN(t) ? '' : new Date(t).toISOString(); };
  const full = v => { const d = new Date(ms(v)); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + ' at ' + clock(v); };
  const byTs = (a, b) => ms(a.ts) - ms(b.ts);
  function dayLabel(v) {
    const k = dkey(ms(v)), now = Date.now();
    if (k === dkey(now)) return 'Today';
    if (k === dkey(now - DAY)) return 'Yesterday';
    return new Date(ms(v)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }
  const fmtElapsed = t => { const s = Math.max(0, Math.floor(t / 1000)), m = Math.floor(s / 60), p2 = n => String(n).padStart(2, '0');
    return m >= 60 ? `${Math.floor(m / 60)}:${p2(m % 60)}:${p2(s % 60)}` : `${m}:${p2(s % 60)}`; };
  const ini = s => { const t = String(s).split('›').pop().trim(); return (t.charAt(0).toUpperCase() + t.charAt(1)).slice(0, 2); };
  const agentOf = id => C.agents.find(a => a.id === id) || null;
  const agentName = id => { const a = agentOf(id); return a ? a.n : id; };
  const nameOf = m => (m.from === 'daniel' ? 'Daniel' : m.from === 'helios' ? 'Helios' : (m.name || agentName(m.from)));
  const isWorking = id => C.working.some(w => w.agent === id);
  const pageIdOf = c => (c.kind === 'dm' ? 'dm-' + (c.agent || c.id) : c.id);
  const chanOf = pid => C.channels.find(c => pageIdOf(c) === pid) || null;
  const dmOf = id => C.channels.find(c => c.kind === 'dm' && c.agent === id) || null;
  const slug = s => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  /* localStorage: a missing or unreadable value reads as the default; a failed write lasts this visit only */
  const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } };
  const narrow = () => matchMedia('(max-width:1099px)').matches;
  const chanLabel = c => (c.kind === 'dm' ? agentName(c.agent) : '#' + c.name);
  /* a channel's agents: its list, or every agent when it has none (an empty list counts as none; #general and DMs never have one) */
  const hasList = c => !!c && c.kind !== 'dm' && Array.isArray(c.members) && c.members.length > 0;
  const membersOf = c => (hasList(c) ? C.agents.filter(a => c.members.includes(a.id)) : C.agents).filter(a => a.id !== 'helios' && a.id !== 'duet');
  const listable = c => c.kind !== 'dm' && c.id !== 'general';
  const msgPath = (c, m) => `/api/comms/${encodeURIComponent(c.id)}/messages/${encodeURIComponent(m.id)}`;
  /* saving every agent means no list at all */
  const asList = ids => (ids.length === C.agents.length ? [] : ids);
  const starred = id => lsGet(STAR_KEY, []).includes(id), muted = id => lsGet(MUTE_KEY, []).includes(id);
  /* the per-channel right-pane fold and the Members group folds share one map: channel id, or channel:group */
  const sideMap = () => lsGet(SIDE_KEY, {});
  function toggleIn(key, id) { const xs = lsGet(key, []), on = !xs.includes(id); lsSet(key, on ? xs.concat(id) : xs.filter(x => x !== id)); return on; }
  const savedList = () => lsGet(SAVED_KEY, []);
  /* Hermes, Muse and Dot: the three Daniel talks to first, in their own sidebar group */
  const isMain = c => c.kind === 'dm' && !!(agentOf(c.agent) || {}).main;
  /* sidebar order, which Alt+Arrow follows: starred first, then the main three, channels, then DMs */
  function ordered() { const top = C.channels.filter(c => starred(c.id)), rest = C.channels.filter(c => !starred(c.id)); return top.concat(rest.filter(isMain), rest.filter(c => c.kind !== 'dm'), rest.filter(c => c.kind === 'dm' && !isMain(c))); }

  /* ---------- read state: per channel, the last-read time in localStorage ---------- */
  function readMap() { try { return JSON.parse(localStorage.getItem(READ_KEY)) || {}; } catch (e) { return {}; } }
  const seen = id => { const v = readMap()[id]; return typeof v === 'number' ? v : null; };
  function markRead(id, at) {
    const m = readMap(); m[id] = Math.max(m[id] || 0, at || Date.now());
    try { localStorage.setItem(READ_KEY, JSON.stringify(m)); } catch (e) { /* private window: read state lasts this visit */ }
  }
  const ensureSeen = c => { if (seen(c.id) == null) markRead(c.id, c.last ? ms(c.last.ts) : Date.now()); };
  const unreadOf = c => { const at = seen(c.id); return at == null ? 0 : (C.msgs[c.id] || []).filter(m => m.from !== 'daniel' && ms(m.ts) > at).length; };
  /* the divider marks the first message that arrived after the last visit; it stays until the page changes */
  function captureUnread(c) { if (C.unread && C.unread.page === page) return; C.unread = { page, ch: c.id, at: seen(c.id) }; }

  /* ---------- drafts: one per channel, in sessionStorage ---------- */
  function drafts() { try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY)) || {}; } catch (e) { return {}; } }
  const draftOf = key => drafts()[key] || '';
  function setDraft(key, text) {
    const d = drafts(), had = !!d[key];
    if (text) d[key] = text; else delete d[key];
    if (!!text !== had) syncTreeSoon();   /* the sidebar's draft badge follows a draft starting or emptying, not each key */
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (e) { /* no session storage: the draft lasts this view */ }
  }
  let treeTimer = 0;
  const syncTreeSoon = () => { clearTimeout(treeTimer); treeTimer = setTimeout(syncTree, 400); };

  /* ---------- rows ---------- */
  function whoOf(m) {
    if (m.from === 'daniel') return { name: 'Daniel', cls: 'me', ini: 'DM' };
    if (m.from === 'helios') return { name: 'Helios', cls: 'hx', ini: 'H' };
    if (m.sub) return { name: m.name || agentName(m.from), cls: 'ai', ini: ini(m.name || agentName(m.from)), sub: true };
    return { name: agentName(m.from), cls: 'ai', ini: ini(agentName(m.from)) };
  }
  const tileOf = (who, m) => `cm-tile ${who.cls}${isWorking(m.from) ? ' is-working' : ''}`;
  const jobRow = id => H.data.list('jobs').find(j => j.id === id) || null;
  /* the working row reads the job's live progress line and counts up from when this page first saw it */
  function workInfo(w) {
    if (!C.started.has(w.job)) C.started.set(w.job, ms(w.since || w.started) || Date.now());
    const j = jobRow(w.job);
    return { name: w.name || agentName(w.agent), prog: (j && j.prog) || w.prog || '', since: C.started.get(w.job) };
  }
  /* in the channel view, an agent working in a thread says so and opens it */
  function workRow(w, kids, inChannel) {
    /* deep in a crew the rows above already say whose it is */
    const i = workInfo(w), up = parentJob(w), n = esc(up && up.sub ? i.name.split('›').pop().trim() : i.name), busy = C.stopping.has(w.job), where = inChannel && w.thread ? ` <button type="button" class="cm-work-where" data-open-thread="${esc(w.thread)}">in a thread</button>` : '';
    return `<div class="cm-work${w.sub ? ' sub' : ''}" role="status"><div class="cm-work-line"><span class="dot run" aria-hidden="true"></span>` +
      `<span class="cm-work-t">${n} is working${where}</span><time class="num cm-elapsed" data-since="${i.since}" title="${full(i.since)}">${fmtElapsed(Date.now() - i.since)}</time>` +
      `<button type="button" class="btn btn-ghost sm" data-stop="${esc(w.job)}" aria-label="Stop ${n}"${busy ? ' disabled aria-busy="true"' : ''}>${busy ? 'Stopping' : 'Stop'}</button></div>` +
      (i.prog ? `<p class="cm-work-prog">${esc(i.prog)}</p>` : '') + (kids ? `<div class="cm-work-kids">${kids}</div>` : '') + '</div>';
  }
  /* a subagent nests under its parent's row, and a crew nests as deep as it goes; one whose parent is not in view stands alone */
  function parentJob(w) {
    if (!w.sub) return null;
    const j = jobRow(w.job), pid = (j && j.parent) || w.parent, who = String(w.name || '').split('›')[0].trim();
    return C.working.find(p => (pid ? p.job === pid : !p.sub && p.name === who)) || null;
  }
  const rootJob = w => { const p = parentJob(w); return p ? rootJob(p) : w; };
  const KIDS = 6;   /* a big crew shows its first few and a count; Jobs lists every one */
  function workHtml(list, inChannel) {
    const kidsOf = new Map(), tops = [];
    list.forEach(w => { const p = parentJob(w); if (p && list.some(x => x.job === p.job)) kidsOf.set(p.job, (kidsOf.get(p.job) || []).concat(w)); else tops.push(w); });
    const row = (w, top) => {
      const kids = kidsOf.get(w.job) || [], more = kids.length - KIDS;
      return workRow(w, kids.slice(0, KIDS).map(k => row(k)).join('') + (more > 0 ? `<a class="cm-work-more" href="#/command/jobs">${more} more working</a>` : ''), top && inChannel);
    };
    return tops.map(w => row(w, true)).join('');
  }
  function repliesOf(list, id) { return list.filter(r => r.thread === id).sort(byTs); }
  /* the editor takes the body of the message being edited: in the log for a top-level message, in the thread pane for a reply */
  const editing = (m, where) => !!C.editing && C.editing.id === m.id && C.editing.where === where;
  const editorHtml = () => `<div class="cm-edit"><div class="cm-box"><textarea class="cm-input" rows="1" aria-label="Edit message">${esc(C.editing.text)}</textarea></div>` +
    `<div class="cm-edit-acts"><button type="button" class="btn btn-ghost sm" data-edit-cancel>Cancel</button><button type="button" class="btn btn-primary sm" data-edit-save>Save</button></div></div>`;
  const bodyHtml = (m, where) => (m.deleted ? '<div class="cm-text cm-gone">Message deleted</div>' : editing(m, where) ? editorHtml() :
    `<div class="cm-text" data-raw="${esc(m.text)}"${m.edited ? ` data-edited="${esc(full(m.edited))}"` : ''}></div>`);
  const pinnedHtml = m => (m.pinned && !m.deleted ? `<div class="cm-pinned">${H.icon('pin')}<span>Pinned</span></div>` : '');
  /* reaction chips: Daniel's own are outlined in ember; a click takes them back or adds one */
  function reactsHtml(m) {
    const r = m.reactions || {}, keys = Object.keys(r).filter(k => r[k] && r[k].length);
    if (m.deleted || !keys.length) return '';
    return '<div class="cm-reacts">' + keys.map(k => {
      const on = r[k].includes('daniel'), label = `${REACT[k] || k}, ${r[k].length}`;
      return `<button type="button" class="cm-react${on ? ' on' : ''}" data-react="${esc(k)}" data-id="${esc(m.id)}" aria-pressed="${on}" aria-label="${esc(label)}" data-tip="${on ? 'Take back your reaction' : 'React with ' + esc(REACT[k] || k)}">${esc(k)} <span class="num">${r[k].length}</span></button>`;
    }).join('') + '</div>';
  }
  function actsHtml(m) {
    if (m.pending || m.failed) return '';
    const mine = m.from === 'daniel' && !m.deleted, id = esc(m.id);
    const btn = (act, label, icon, on) => `<button type="button" class="btn btn-icon sm" data-act="${act}" data-id="${id}" aria-label="${label}" data-tip="${label}"${on != null ? ` aria-pressed="${on}"` : ''}>${H.icon(icon)}</button>`;
    const live = !m.deleted, sv = live && savedList().some(x => x.id === m.id);
    return `<div class="cm-acts" role="group" aria-label="Message actions">${btn('thread', 'Reply in thread', 'message')}` +
      (live ? btn('react', 'Add reaction', 'smile') + btn('pin', m.pinned ? 'Unpin' : 'Pin to channel', 'pin', !!m.pinned) +
        btn('save', sv ? 'Remove from saved' : 'Save for later', 'bookmark', sv) + btn('quote', 'Quote', 'lines') + btn('link', 'Copy link', 'link') + btn('copy', 'Copy text', 'copy') : '') +
      (live && !m.queued ? btn('plan', 'Plan a mission from this message', 'flag') : '') +
      (mine ? btn('edit', 'Edit', 'pen') + btn('delete', 'Delete message', 'trash') : '') + '</div>';
  }
  /* A lost response can follow a successful delivery. */
  const stateHtml = m => (m.queued ? `<div class="cm-unsent wait"><span>Sends when the Mac Studio is back</span><button type="button" class="btn btn-ghost sm" data-remove="${esc(m.id)}">Remove</button></div>` : m.failed ? `<div class="cm-unsent"><span>Delivery uncertain. Check the conversation before sending again.</span>` +
    `<button type="button" class="btn btn-ghost sm" data-remove="${esc(m.id)}">Remove</button></div>` : m.pending ? '<span class="cm-state">Sending</span>' : '');
  /* a reply count shows up to three distinct repliers as tiny tiles before the count */
  function msgHtml(m, list, cont) {
    const rs = repliesOf(list, m.id), gut = cont ? `<time class="num cm-gut" datetime="${iso(m.ts)}" title="${full(m.ts)}">${clock(m.ts)}</time>` : '';
    let s = `<div class="cm-msg${m.deleted ? ' gone' : ''}${m.pending ? ' pending' : ''}" data-mid="${esc(m.id)}">${gut}${actsHtml(m)}${pinnedHtml(m)}${bodyHtml(m, 'log')}${reactsHtml(m)}${stateHtml(m)}`;
    if (rs.length) {
      const tiles = [...new Map(rs.map(r => [r.from, r])).values()].slice(0, 3).map(r => { const w = whoOf(r); return `<span class="cm-tile ${w.cls}" aria-hidden="true">${esc(w.ini)}</span>`; }).join('');
      s += `<button type="button" class="cm-replies" data-open-thread="${esc(m.id)}"><span class="cm-who">${tiles}</span>${rs.length} ${rs.length === 1 ? 'reply' : 'replies'}, last at ${clock(rs[rs.length - 1].ts)}</button>`;
    }
    return s + '</div>';
  }
  function flat(m) {
    const who = whoOf(m);
    return `<div class="cm-flat${who.sub ? ' sub' : ''}${m.pending ? ' pending' : ''}" data-mid="${esc(m.id)}">${actsHtml(m)}<div class="${tileOf(who, m)}" aria-hidden="true">${esc(who.ini)}</div>` +
      `<div class="cm-col"><div class="cm-meta"><b class="cm-name">${esc(who.name)}</b><time class="num" datetime="${iso(m.ts)}" title="${full(m.ts)}">${clock(m.ts)}</time></div>${pinnedHtml(m)}${bodyHtml(m, 'thread')}${reactsHtml(m)}${stateHtml(m)}</div></div>`;
  }
  function logHtml(c, list) {
    const tops = list.filter(m => !m.thread), work = C.working.filter(w => w.channel === c.id), u = C.unread;
    let html = '', day = null, grp = null, open = false, divided = false;
    /* the brain sends the latest 500; below that the whole history is here, so it opens with the channel's intro */
    html = list.length < 500 ? introHtml(c, tops.length) : '<p class="cm-older">Showing the latest 500 messages. Search finds older ones.</p>';
    tops.forEach(m => {
      const k = dkey(ms(m.ts)), who = whoOf(m), key = m.from + '|' + (m.name || '');
      if (k !== day) {
        if (open) { html += '</div></div>'; open = false; }
        html += `<div class="cm-day"><span>${esc(dayLabel(m.ts))}</span></div>`; day = k; grp = null;
      }
      if (!divided && u && u.page === page && u.at != null && m.from !== 'daniel' && ms(m.ts) > u.at) {
        if (open) { html += '</div></div>'; open = false; }
        html += '<div class="cm-new" role="separator" aria-label="New messages"><span>New messages</span><button type="button" class="cm-mark" data-mark-read>Mark as read</button></div>';
        divided = true; grp = null;
      }
      const head = !grp || grp.key !== key || ms(m.ts) - grp.last > GROUP_MS;
      if (head) {
        if (open) html += '</div></div>';
        const nm = who.cls === 'ai' && !who.sub && agentOf(m.from) ? `<button type="button" class="cm-name" data-profile="${esc(m.from)}">${esc(who.name)}</button>` : `<b class="cm-name">${esc(who.name)}</b>`;
        html += `<div class="cm-grp${who.sub ? ' sub' : ''}"><div class="${tileOf(who, m)}" aria-hidden="true">${esc(who.ini)}</div>` +
          `<div class="cm-col"><div class="cm-meta">${nm}<time class="num" datetime="${iso(m.ts)}" title="${full(m.ts)}">${clock(m.ts)}</time></div>`;
        open = true;
      }
      grp = { key, last: ms(m.ts) };
      html += msgHtml(m, list, !head);
    });
    if (open) html += '</div></div>';
    return html + workHtml(work, true);
  }
  const statusOf = a => (a.outside && !a.ready ? '<span class="cm-mem-r">Not set up</span>' : isWorking(a.id) ? '<span class="dot run" aria-hidden="true"></span><span class="sr-only">working</span>'
    : a.paused ? '<span class="dot off" aria-hidden="true"></span><span class="sr-only">paused</span>' : '');
  function memberRow(a, c) {
    const st = statusOf(a), w = C.working.find(x => x.agent === a.id), prog = w ? workInfo(w).prog : '';
    const rm = hasList(c) ? `<button type="button" class="btn btn-icon sm cm-mem-x" data-remove-member="${esc(a.id)}" aria-label="Remove ${esc(a.n)} from #${esc(c.name)}" data-tip="Remove from channel">${H.icon('x')}</button>` : '';
    const inner = `<span class="${tileOf({ cls: 'ai' }, { from: a.id })}" aria-hidden="true">${esc(ini(a.n))}</span>` +
      `<span class="cm-mem-main"><span class="cm-mem-n">${esc(a.n)}</span><span class="cm-mem-r">${esc([a.role, a.tool].filter(Boolean).join(', '))}</span>` +
      (prog ? `<span class="cm-mem-p">${esc(prog)}</span>` : '') + `</span>` +
      `<span class="cm-mem-s">${st}</span>`;
    /* a row opens the agent's profile; the remove control sits beside it, never inside it */
    return `<div class="cm-member"><button type="button" class="cm-mem-open" data-profile="${esc(a.id)}">${inner}</button>` + rm + '</div>';
  }
  /* the start of a channel's history: what it is for, who is in it, and a way in */
  function introHtml(c, n) {
    if (c.kind === 'dm') {
      const a = agentOf(c.agent), nm = esc(agentName(c.agent)), sub = a ? [a.role, a.tool].filter(Boolean).join(', ') : '';
      return `<div class="cm-intro dm"><span class="${tileOf({ cls: 'ai' }, { from: c.agent })} lg" aria-hidden="true">${esc(ini(agentName(c.agent)))}</span>` +
        `<h2>${nm}</h2>${sub ? `<p class="cm-intro-sub">${esc(sub)}</p>` : ''}<p>This is the start of your conversation with ${nm}. ` +
        (c.agent === 'duet' ? 'Claude Duet is not connected. No messages can be sent.' : a && a.outside ? `${nm} is outside your Mac. Only what you write here is sent, and ${nm} can’t see your notes or your other agents.${a.ready ? '' : ` ${nm} isn’t set up yet. Send a message to see what’s missing.`}`
          : c.agent === 'helios' ? 'Your messages and memory stay local. Ask for a morning digest or select a message to plan a mission. You choose the executor and confirm each brief.'
          : a && a.main ? `${nm} answers here and can hand big jobs to the orchestrator, which runs a lead and a crew of agents.` : `${nm} answers here and can start subagents for parts of a job.`) + '</p>' +
        (n ? '' : '<div class="cm-intro-row">' + SUGGEST.map(s => `<button type="button" class="btn btn-ghost sm cm-suggest" data-suggest="${esc(s)}">${esc(s)}</button>`).join('') + '</div>') + '</div>';
    }
    const mem = membersOf(c), nm = esc(c.name);
    const tiles = mem.slice(0, 4).map(a => `<span class="cm-tile ai" aria-hidden="true" data-initials="${esc(ini(a.n))}"></span>`).join('');
    return `<div class="cm-intro"><span class="cm-intro-mark" aria-hidden="true">#</span><h2>#${nm}</h2>` +
      `<p>This is the start of #${nm}.${c.topic ? ' ' + esc(c.topic) : ''}</p>${n ? '' : '<p>Mention @scout or any agent to bring them in.</p>'}` +
      `<div class="cm-intro-row"><button type="button" class="cm-stack" data-cm="side-open" aria-label="Show ${mem.length} ${mem.length === 1 ? 'member' : 'members'}"><span class="cm-who">${tiles}</span><span class="num">${mem.length}</span></button>` +
      `<button type="button" class="btn btn-ghost sm" data-cm="topic">${c.topic ? 'Edit topic' : 'Add a topic'}</button>` +
      (listable(c) ? '<button type="button" class="btn btn-ghost sm" data-cm="agents">Add agents</button>' : '') + '</div></div>';
  }
  /* an agent's profile in the right pane: status, what it is doing, what it said lately, where it is */
  function profileHtml(a, c) {
    const n = esc(a.n), inDm = c.kind === 'dm', dm = dmOf(a.id);
    const work = C.working.filter(w => w.agent === a.id || rootJob(w).agent === a.id), top = work.find(w => !w.sub) || work[0];
    const wc = top && C.channels.find(ch => ch.id === top.channel);
    const st = isWorking(a.id) ? `<span class="dot run" aria-hidden="true"></span>Working${wc ? ' in ' + esc(chanLabel(wc)) : ''}`
      : a.outside && !a.ready ? '<span class="dot off" aria-hidden="true"></span>Not set up'
      : a.outside ? 'Configured' : a.id === 'helios' ? 'Local model required'
      : a.paused ? '<span class="dot off" aria-hidden="true"></span>Paused' : '<span class="dot ok" aria-hidden="true"></span>Available';
    const recent = Object.values(C.msgs).flat().filter(m => m.from === a.id && !m.sub && !m.deleted).sort(byTs).slice(-4).reverse();
    const rooms = C.channels.filter(ch => ch.kind !== 'dm' && (!hasList(ch) || ch.members.includes(a.id)));
    const facts = [['Handle', '@' + a.id], ['Role', a.role], ['Runs on', a.tool]].filter(f => f[1]);
    if (a.id === 'helios') facts.push(['Privacy','Local model and scoped memory'],['Work','Plans, reminders and reviewed assignments']);
    else if (a.id === 'hermes') facts.push(['Work','Crew delegation and progress in this conversation']);
    else if (a.id === 'duet') facts.push(['Connection','Empty preview. Sending is disabled.']);
    else if (a.outside) facts.push(['Connection',a.ready ? 'Configured. Reachability checked when sending.' : 'Setup required'],
      ['Privacy','Only messages you address directly'],['Work','External replies. No control of local agents.']);
    const head = (t, x) => `<h3 class="cm-prof-h">${t}${x != null ? `<span class="ro">${x}</span>` : ''}</h3>`;
    return `<div class="cm-side-head">${inDm ? '' : `<button type="button" class="btn btn-icon" data-profile-back aria-label="Back to members" data-tip="Back to members">${H.icon('chevron-left')}</button>`}` +
      `<h2>Profile</h2><button type="button" class="btn btn-icon cm-close-narrow" data-cm="close-drawer" aria-label="Close profile">${H.icon('x')}</button></div>` +
      `<div class="cm-prof"><span class="${tileOf({ cls: 'ai' }, { from: a.id })} lg" aria-hidden="true">${esc(ini(a.n))}</span>` +
      `<h3 class="cm-prof-n" tabindex="-1">${n}</h3><p class="cm-prof-s">${st}</p><div class="cm-prof-acts">` +
      (!inDm && dm ? `<a class="btn btn-primary sm" href="#/comms/${encodeURIComponent(pageIdOf(dm))}">Message</a>` : '') +
      (inDm ? '' : `<button type="button" class="btn sm" data-mention="${esc(a.id)}">Mention</button>`) +
      (!a.outside && H.agents && H.agents.get && H.agents.get(a.id) ? `<button type="button" class="btn btn-ghost sm" data-open-agent="${esc(a.id)}">Open in Agents</button>` : '') + '</div></div>' +
      `<dl class="cm-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` +
      (work.length ? head('Working on') + workHtml(work) : '') +
      (recent.length ? head('Recent messages') + recent.map(x => `<button type="button" class="cm-hit" data-hit="${esc(x.id)}" data-ch="${esc(x.channel)}"${x.thread ? ` data-thread="${esc(x.thread)}"` : ''}>` +
        `<span class="cm-hit-meta"><b>${esc(chanLabel(C.channels.find(ch => ch.id === x.channel) || { name: x.channel }))}</b><time class="num" title="${full(x.ts)}">${esc(dayLabel(x.ts))}, ${clock(x.ts)}</time></span>` +
        `<span class="cm-hit-t">${esc(x.text)}</span></button>`).join('') : '') +
      (rooms.length ? head('Channels', rooms.length) + '<div class="cm-rooms">' + rooms.map(ch => `<a class="cm-room" href="#/comms/${encodeURIComponent(pageIdOf(ch))}"${ch.id === c.id ? ' aria-current="page"' : ''}>#${esc(ch.name)}</a>`).join('') + '</div>' : '');
  }
  const toolbarHtml = () => FMT.map(f => f ? `<ui-toolbar-button><button type="button" class="btn btn-icon sm" data-fmt="${f[0]}" aria-label="${f[1]}" data-tip="${f[1]}">${H.icon(f[2])}</button></ui-toolbar-button>`
    : '<ui-toolbar-separator></ui-toolbar-separator>').join('');
  /* Search hits: the match is wrapped in <mark> (arc text, set in CSS); the text is escaped first */
  function markText(text, q) {
    const s = String(text), low = s.toLowerCase(), needle = q.toLowerCase();
    let out = '', i = 0, at;
    while ((at = low.indexOf(needle, i)) >= 0) { out += esc(s.slice(i, at)) + '<mark>' + esc(s.slice(at, at + needle.length)) + '</mark>'; i = at + needle.length; }
    return out + esc(s.slice(i));
  }
  function searchHtml() {
    const { q, hits, saved, pins } = C.search;
    if (!hits.length) return `<p class="cm-empty">${saved ? 'Nothing saved yet. Use Save for later on a message.' : pins ? 'Nothing pinned here. Pin a message from its actions.' : `Nothing matches “${esc(q)}”.`}</p>`;
    const groups = new Map();
    hits.forEach(x => { if (!groups.has(x.channel)) groups.set(x.channel, []); groups.get(x.channel).push(x); });
    return `<p class="cm-hits-n">${saved ? hits.length + ' saved' : pins ? hits.length + ' pinned' : `${hits.length} ${hits.length === 1 ? 'result' : 'results'}`}</p>` + [...groups].map(([cid, xs]) => {
      const c = C.channels.find(ch => ch.id === cid), label = c ? (c.kind === 'dm' ? agentName(c.agent) : '#' + c.name) : '#' + (xs[0].channelName || cid);
      return `<section class="cm-hits"><h2 class="cm-hits-h">${esc(label)}<span class="ro">${xs.length}</span></h2>` + xs.map(x =>
        `<button type="button" class="cm-hit" data-hit="${esc(x.id)}" data-ch="${esc(x.channel)}"${x.thread ? ` data-thread="${esc(x.thread)}"` : ''}>` +
        `<span class="cm-hit-meta"><b>${esc(nameOf(x))}</b><time class="num" title="${full(x.ts)}">${esc(dayLabel(x.ts))}, ${clock(x.ts)}</time>${x.thread ? '<span>in a thread</span>' : ''}</span>` +
        `<span class="cm-hit-t">${q ? markText(x.text, q) : esc(x.text)}</span></button>`).join('') + '</section>';
    }).join('');
  }

  /* ---------- painting: the log and the right pane; the composers keep their drafts ---------- */
  function paint() {
    if (!root || !root.isConnected) return;
    const c = chanOf(page), log = root.querySelector('.cm-log'), title = root.querySelector('.cm-title'), topic = root.querySelector('.cm-topic');
    if (!c) {
      const wait = H.live && !C.loaded;
      title.textContent = wait ? 'Comms' : 'Not found';
      topic.textContent = '';
      log.innerHTML = wait && C.error ? `<div class="cm-empty cm-failed" role="alert"><p>Couldn’t load Comms. ${esc(C.error)}</p><button type="button" class="btn sm" data-cm="reload">Try again</button></div>`
        : `<p class="cm-empty">${wait ? 'Loading your channels.' : 'No channel or agent by that name. Pick one on the left.'}</p>`;
      paintSide(null, []);
      paintJump();
      root.querySelector('.cm-pins').hidden = true;
      root.querySelector('.cm-memory-button').hidden = true;
      return;
    }
    captureUnread(c);
    root.querySelector('.cm-memory-button').hidden = c.agent !== 'helios';
    const dm = c.kind === 'dm', ag = dm ? agentOf(c.agent) : null, list = (C.msgs[c.id] || []).slice().sort(byTs);
    const name = dm ? (ag ? ag.n : c.agent) : c.name, place = dm ? `Message ${name}` : `Message #${name}`;
    title.textContent = dm ? name : '#' + name;
    const w = dm && ag ? C.working.find(x => x.agent === ag.id) : null, prog = w ? workInfo(w).prog : '';
    if (w) topic.innerHTML = `<span class="dot run" aria-hidden="true"></span>Working${prog ? ': ' + esc(prog) : ''}`;
    else if (dm && ag && ag.paused) topic.innerHTML = '<span class="dot off" aria-hidden="true"></span>Paused';
    else topic.textContent = c.topic || (dm && ag ? [ag.role, ag.tool].filter(Boolean).join(', ') : '');
    const select = root.querySelector('.cm-scope');
    select.hidden = c.agent !== 'helios';
    if (!select.hidden && !select.dataset.loaded) {
      const projects = (H.data?.list('projects') || []).filter(p => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(p.id));
      select.items = [{ value: 'personal', label: 'Personal' }, ...projects.map(p => ({ value: 'project:' + p.id, label: p.name || p.title || p.id }))];
      select.querySelector('ui-select-content').insertAdjacentHTML('beforeend', projects.map(p => `<ui-select-item value="project:${esc(p.id)}">${esc(p.name || p.title || p.id)}</ui-select-item>`).join(''));
      select.dataset.loaded = 'true';
    }
    const input = root.querySelector('.cm-compose textarea');
    input.disabled = c.agent === 'duet';
    if (c.agent === 'duet') root.querySelector('.cm-compose .cm-send').disabled = true;
    else input._sync?.();
    input.placeholder = c.agent === 'duet' ? 'Claude Duet is not connected' : place; input.setAttribute('aria-label', place);
    const keep = log.scrollTop;
    /* arrivals since the last paint of this channel: each enters once, and counts while the user is scrolled up */
    const prev = !C.search && seenFor === c.id ? seenIds : null, news = prev ? list.filter(m => !prev.has(m.id) && !m.thread) : [];
    seenFor = C.search ? null : c.id; seenIds = new Set(list.map(m => m.id));
    if (!C.stick) C.fresh += news.length;
    log.innerHTML = C.search ? searchHtml() : logHtml(c, list);
    if (!C.search) paintMd(log);
    log.scrollTop = C.stick ? log.scrollHeight : keep;
    news.forEach(m => { const el = log.querySelector(`[data-mid="${CSS.escape(m.id)}"]`); if (el) H.motion.enter(el); });
    paintSide(c, list);
    paintJump();
    paintPins(list);
    if (C.editing && document.activeElement === document.body) focusEdit();
  }
  /* the header's Pinned button counts the channel's pins and hides at none */
  function paintPins(list) {
    const b = root.querySelector('.cm-pins'), n = list.filter(m => m.pinned && !m.deleted).length;
    b.hidden = !n; b.querySelector('.cm-pin-n').textContent = n; b.setAttribute('aria-label', `Pinned messages, ${n}`);
  }
  /* the jump pill shows while the log is scrolled up; it says how many messages arrived since */
  function paintJump() {
    const j = root.querySelector('.cm-jump');
    j.hidden = !chanOf(page) || C.stick || !!C.search;
    j.querySelector('span').textContent = C.fresh ? `${C.fresh} new ${C.fresh === 1 ? 'message' : 'messages'}` : 'Jump to latest';
  }
  let memoryOpen = false, workOpen = false, workCleanup;
  function paintSide(c, list) {
    const body = root.querySelector('.cm-side-body'), tf = root.querySelector('.cm-thread');
    if (!c || c.agent !== 'helios') memoryOpen = false;
    const scope = c?.agent === 'helios' ? root.querySelector('.cm-scope').value : '';
    const project = scope?.startsWith('project:') ? scope.slice(8) : undefined;
    const workKey = c && workOpen ? c.id + ':' + (project || '') + ':' + (C.thread?.ch === c.id ? C.thread.root : '') : '';
    if (body.dataset.workKey && body.dataset.workKey !== workKey) { workCleanup?.(); workCleanup = null; delete body.dataset.workKey; }
    if (workKey) {
      tf.hidden = true;
      if (body.dataset.workKey !== workKey) {
        body.dataset.mode = 'work'; body.dataset.workKey = workKey;
        body.innerHTML = `<div class="cm-side-head"><h2>Missions</h2><button type="button" class="btn btn-icon" data-cm="work-close" aria-label="Close missions">${H.icon('x')}</button></div><div class="cm-work-panel"></div>`;
        workCleanup = H.commsWork?.mount(body.querySelector('.cm-work-panel'), { channel: c.id, project, thread: C.thread?.ch === c.id ? C.thread.root : undefined });
      }
      return;
    }
    if (memoryOpen) {
      tf.hidden = true;
      if (body.dataset.mode !== 'memory') {
        body.dataset.mode = 'memory';
        body.innerHTML = `<div class="cm-side-head"><h2>Memory</h2><button type="button" class="btn btn-icon" data-cm="memory-close" aria-label="Close memory">${H.icon('x')}</button></div><div class="cm-memory"></div>`;
        if (H.commsMemory) H.commsMemory.mount(body.querySelector('.cm-memory'));
      }
      return;
    }
    const th = c && C.thread && C.thread.ch === c.id ? list.find(m => m.id === C.thread.root) : null;
    if (C.thread && !th) C.thread = null;
    /* a DM's pane is its agent's profile; in a channel a member's name opens theirs */
    const pid = !th && c ? (C.profile && C.profile.ch === c.id ? C.profile.agent : c.kind === 'dm' ? c.agent : null) : null, pa = pid ? agentOf(pid) : null;
    const mode = th ? 'thread' : pa ? 'profile' : 'members', flip = !!body.dataset.mode && body.dataset.mode !== mode;
    body.dataset.mode = mode;
    if (th) {
      body.innerHTML = `<div class="cm-side-head"><h2>Thread</h2><button type="button" class="btn btn-icon" data-close-thread aria-label="Close thread">${H.icon('x')}</button></div>` +
        `<div class="cm-thread-root">${flat(th)}</div>` +
        `<div class="cm-thread-replies" role="log" aria-label="Replies">${repliesOf(list, th.id).map(flat).join('')}</div>` +
        workHtml(C.working.filter(w => w.channel === c.id && w.thread === th.id));
      paintMd(body);
      tf.hidden = false;
      tf.querySelector('textarea').placeholder = 'Reply in thread';
    } else if (pa) {
      body.innerHTML = profileHtml(pa, c);
      tf.hidden = true;
    } else {
      const shown = membersOf(c), working = shown.filter(a => isWorking(a.id)), paused = shown.filter(a => !isWorking(a.id) && a.paused), free = shown.filter(a => !isWorking(a.id) && !a.paused);
      const ck = c ? c.id : '';
      const group = (label, key, xs) => {
        if (!xs.length) return '';
        const open = !sideMap()[ck + ':' + key];
        return `<h3 class="cm-mem-h"><button type="button" class="cm-mem-b" data-mem="${key}" aria-expanded="${open}">${label}<span class="ro">${xs.length}</span></button></h3>` + (open ? xs.map(a => memberRow(a, c)).join('') : '');
      };
      body.innerHTML = `<div class="cm-side-head"><h2>Members</h2><span class="ro">${shown.length}</span>` +
        `<button type="button" class="btn btn-icon cm-close-narrow" data-cm="close-drawer" aria-label="Close members">${H.icon('x')}</button></div>` +
        group('Working', 'working', working) + group('Available', 'available', free) + group('Paused', 'paused', paused) +
        (c && listable(c) ? '<div class="cm-mem-foot"><button type="button" class="btn btn-ghost sm" data-cm="agents">Add agents</button></div>' : '');
      tf.hidden = true;
    }
    if (flip) H.motion.switchView(body);
  }
  /* Markdown from H.markdown (nodes only, never HTML), then @mentions of known agents get their own span */
  function paintMd(scope) {
    scope.querySelectorAll('[data-raw]').forEach(el => {
      const raw = el.dataset.raw;
      el.replaceChildren(...(H.markdown && H.markdown.render ? H.markdown.render(raw) : [document.createTextNode(raw)]));
      if (el.dataset.edited) { const t = document.createElement('span'); t.className = 'cm-edited'; t.title = el.dataset.edited; t.textContent = ' (edited)'; const last = el.lastElementChild; (last && last.tagName === 'P' ? last : el).append(t); }
      mentions(el);
      clampLong(el);
    });
  }
  /* a message taller than 14 lines collapses until opened; C.open keeps the expanded ones open across repaints */
  function clampLong(el) {
    const mid = el.closest('[data-mid]'), lh = parseFloat(getComputedStyle(el).lineHeight);
    if (!mid || !(el.offsetHeight > 14 * lh)) return;
    const open = C.open.has(mid.dataset.mid);
    el.classList.toggle('clamp', !open);
    el.insertAdjacentHTML('afterend', `<button type="button" class="cm-more-text" data-expand="${esc(mid.dataset.mid)}">${open ? 'Show less' : 'Show more'}</button>`);
  }
  function mentions(el) {
    const known = new Set(C.agents.flatMap(a => [a.id.toLowerCase(), a.n.toLowerCase()]).concat('channel', 'here'));
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    nodes.forEach(t => {
      const s = t.nodeValue, frag = document.createDocumentFragment();
      let last = 0, hit = false;
      for (const m of s.matchAll(/@([A-Za-z][\w-]*)/g)) {
        if (!known.has(m[1].toLowerCase())) continue;
        hit = true; frag.append(s.slice(last, m.index));
        const b = document.createElement('span'); b.className = 'cm-at'; b.textContent = m[0]; frag.append(b);
        last = m.index + m[0].length;
      }
      if (hit) { frag.append(s.slice(last)); t.replaceWith(frag); }
    });
  }
  /* the right pane folds away on a wide canvas when Members is closed for this channel, unless a thread is open in it */
  const folded = () => { const c = chanOf(page); return !!c && !C.thread && !C.profile && !memoryOpen && !workOpen && !!sideMap()[c.id]; };
  function apply() {
    if (!root) return;
    const cm = root.querySelector('.cm');
    cm.classList.toggle('drawer', C.drawer); cm.classList.toggle('side-off', folded());
    const tg = root.querySelector('.cm-side-toggle'), oc = chanOf(page);
    tg.setAttribute('aria-expanded', String(narrow() ? C.drawer : !folded()));
    tg.textContent = oc && oc.kind === 'dm' ? 'Profile' : 'Members';
    root.querySelector('.cm-offline').hidden = !held();
    root.querySelector('.cm-saved').setAttribute('aria-pressed', String(!!(C.search && C.search.saved)));
    root.querySelector('.cm-pins').setAttribute('aria-pressed', String(!!(C.search && C.search.pins)));
  }

  /* ---------- composer: Enter sends, Shift+Enter a new line, @ opens the agent list ---------- */
  const autosize = ta => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
  const mention = ta => { const pos = ta.selectionStart, m = /(^|\s)@([A-Za-z0-9_-]*)$/.exec(ta.value.slice(0, pos)); return m ? { start: pos - m[2].length - 1, pos, q: m[2].toLowerCase() } : null; };
  function bindComposer(ta, pop, form, draftKey, slash) {
    let list = [], i = 0, off = false;
    const send = form.querySelector('button[type="submit"]'), count = form.querySelector('.cm-count');
    /* the brain takes up to MAX characters; the count shows near the limit and Send stops past it */
    ta._sync = () => {
      const n = ta.value.trim().length;
      send.disabled = !n || n > MAX;
      if (count) { count.hidden = n < WARN; count.textContent = `${n.toLocaleString()} / ${MAX.toLocaleString()}`; count.classList.toggle('over', n > MAX); }
    };
    const saved = () => { ta._sync(); if (draftKey) setDraft(draftKey, ta.value); };
    const hide = () => { list = []; pop.hidden = true; pop.innerHTML = ''; ta.removeAttribute('aria-activedescendant'); };
    const mark = () => {
      pop.querySelectorAll('[role="option"]').forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
      ta.setAttribute('aria-activedescendant', pop.id + '-' + i);
    };
    const show = () => {
      const c = chanOf(page), cmd = slash && !off && /^\/[a-z]*$/i.test(ta.value) ? ta.value.slice(1).toLowerCase() : null;
      /* a command line (starts with /) takes its arguments as typed: no agent list, so Enter runs it */
      const at = slash && ta.value.startsWith('/') ? null : mention(ta);
      if (cmd != null) {
        list = Object.keys(slash).filter(k => k.startsWith(cmd) && !(k === cmd && !slash[k].arg) && (!slash[k].ok || !c || slash[k].ok(c))).map(k => ({ id: k }));
        if (!list.length) return hide();
        i = 0;
        pop.innerHTML = list.map((it, k) => `<button type="button" role="option" id="${pop.id}-${k}" tabindex="-1" data-pick="${it.id}">` +
          `<span class="cm-pop-n">/${it.id}${slash[it.id].arg ? ' ' + esc(slash[it.id].arg) : ''}</span><span class="cm-pop-r">${esc(slash[it.id].tip)}</span></button>`).join('');
        pop.hidden = false; mark();
        return;
      }
      /* the channel's agents come first, then the rest; a channel also offers @channel */
      const mem = membersOf(c), pool = (c && c.kind !== 'dm' ? [EVERYONE] : []).concat(mem, C.agents.filter(a => !mem.includes(a))).filter(a => a.id !== 'helios' && a.id !== 'duet');
      const found = at && !off ? pool.filter(a => !at.q || a.id.toLowerCase().startsWith(at.q) || a.n.toLowerCase().startsWith(at.q)) : [];
      if (!found.length) return hide();
      list = found; i = 0;
      pop.innerHTML = found.map((a, k) => `<button type="button" role="option" id="${pop.id}-${k}" tabindex="-1" data-pick="${esc(a.id)}">` +
        `<span class="cm-tile ai" aria-hidden="true">${esc(a.everyone ? '#' : ini(a.n))}</span><span class="cm-pop-n">@${esc(a.id)}</span><span class="cm-pop-r">${esc(a.role || '')}</span>${statusOf(a)}</button>`).join('');
      pop.hidden = false; mark();
    };
    const pick = id => {
      if (slash && slash[id] && /^\/[a-z]*$/i.test(ta.value)) {   /* a command name: fill it in; an argument follows a space */
        ta.value = '/' + id + (slash[id].arg ? ' ' : '');
        ta.setSelectionRange(ta.value.length, ta.value.length);
        hide(); ta.dispatchEvent(new Event('input')); ta.focus(); return;
      }
      const at = mention(ta); if (!at) return hide();
      const ins = '@' + id + ' ', after = ta.value.slice(at.pos);
      ta.value = ta.value.slice(0, at.start) + ins + after;
      const p = at.start + ins.length; ta.setSelectionRange(p, p);
      hide(); saved(); ta.focus();
    };
    ta._hide = () => { off = false; hide(); };
    ta.addEventListener('input', () => { off = false; autosize(ta); show(); saved(); });
    ta.addEventListener('blur', hide);
    ta.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (!pop.hidden && list.length) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = (i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length; mark(); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(list[i].id); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); off = true; hide(); return; }
      }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
    });
    pop.addEventListener('mousedown', e => e.preventDefault());
    pop.addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) pick(b.dataset.pick); });
    ta._sync();
  }
  async function send(text, thread, cid, savedScope) {
    const c = cid ? C.channels.find(x => x.id === cid) : chanOf(page); if (!c) return;
    if (!cid) C.stick = true;
    const scope = c.agent === 'helios' ? (savedScope ?? root.querySelector('.cm-scope')?.value) : '';
    const wait = held(), local = { id: (H.live ? 'pending-' : 'local-') + (++seq), ts: Date.now(), channel: c.id, from: 'daniel', text, thread: thread || undefined, hop: 0, level: 'local', scope, pending: H.live && !wait, queued: wait };
    addMsg(c.id, local); markRead(c.id); paint();
    if (!H.live || wait) return;
    try {
      const m = await H.call('POST', `/api/comms/${encodeURIComponent(c.id)}/messages`, { text, ...(thread ? { thread } : {}), ...(scope && scope !== 'personal' ? { scope } : {}) });
      C.msgs[c.id] = (C.msgs[c.id] || []).filter(x => x !== local);
      if (m && m.id) addMsg(c.id, m);
      paint();
    } catch (e) { local.pending = false; local.failed = true; paint(); }
  }
  /* messages held while the Studio was unreachable go out, oldest first, once it is back */
  function flushQueued() {
    if (held()) return;
    Object.values(C.msgs).flat().filter(m => m.queued).sort(byTs).forEach(m => { dropMsg(m.channel, m.id); send(m.text, m.thread || null, m.channel, m.scope); });
  }
  function addMsg(cid, m) { C.msgs[cid] = (C.msgs[cid] || []).filter(x => x.id !== m.id).concat(m).sort(byTs); }
  function dropMsg(cid, id) { const m = (C.msgs[cid] || []).find(x => x.id === id); C.msgs[cid] = (C.msgs[cid] || []).filter(x => x.id !== id); return m; }
  /* Stop shows Stopping until the job leaves C.working; a failed stop restores the button */
  function stopJob(job) {
    const w = C.working.find(x => x.job === job), name = w ? (w.name || agentName(w.agent)) : 'agent';
    C.stopping.add(job); paint();
    if (!H.live) { C.working = C.working.filter(x => x.job !== job); C.stopping.delete(job); syncTree(); paint(); H.toast(`Stopped ${name}`); return; }
    H.call('POST', `/api/comms/jobs/${encodeURIComponent(job)}/stop`).then(() => { H.toast(`Stopped ${name}`); return refresh(); },
      e => { C.stopping.delete(job); paint(); H.toast(e.message); });
  }

  /* ---------- message actions: reply in thread, copy, delete (Daniel's own only) ---------- */
  function msgAct(kind, id, c, anchor) {
    const m = (C.msgs[c.id] || []).find(x => x.id === id);
    if (!m) return;
    if (kind === 'thread') { C.thread = { ch: c.id, root: m.thread || m.id }; C.drawer = true; paint(); apply(); root.querySelector('.cm-thread textarea').focus(); }
    else if (kind === 'plan') {
      C.thread = m.thread ? {ch:c.id,root:m.thread} : null;
      memoryOpen = false; workOpen = true; C.drawer = true; paint(); apply();
      const panel = root.querySelector('.cm-work-panel');
      panel?.querySelector('[data-work=create]')?.click();
      const brief = panel?.querySelector('textarea[name=title]');
      if (brief) {
        brief.value = m.text.slice(0,4000);
        panel.querySelector('[role=status]').textContent = (m.text.length > 4000 ? 'First 4,000 characters copied. ' : '') +
          'Review the selected text and remove any instructions you do not trust.';
        brief.focus();
      }
    }
    else if (kind === 'copy') copyText(m.text, 'Copied message');
    else if (kind === 'link') copyText(location.origin + location.pathname + '#/comms/' + encodeURIComponent(pageIdOf(c)) + '?m=' + encodeURIComponent(m.id) + (m.thread ? '&thread=' + encodeURIComponent(m.thread) : ''), 'Copied link');
    else if (kind === 'save') toggleSave(c, m);
    else if (kind === 'quote') quote(m);
    else if (kind === 'edit') startEdit(c, m);
    else if (kind === 'pin') togglePin(c, m);
    else if (kind === 'react') reactMenu(anchor, c, m);
    else if (kind === 'delete') removeMsg(c, m);
  }
  /* Edit: Daniel's own message turns into an editor (Enter saves, Escape cancels). The brain keeps the edit time and does not wake agents again. */
  function startEdit(c, m) {
    if (m.thread) { C.thread = { ch: c.id, root: m.thread }; C.drawer = true; }
    C.editing = { id: m.id, where: m.thread ? 'thread' : 'log', text: m.text || '' };
    paint(); apply(); focusEdit();
  }
  function focusEdit() {
    const ta = root.querySelector('.cm-edit textarea'); if (!ta) return;
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  function cancelEdit() { C.editing = null; paint(); }
  async function saveEdit() {
    const ed = C.editing, c = chanOf(page), m = c && ed ? (C.msgs[c.id] || []).find(x => x.id === ed.id) : null;
    if (!m) { C.editing = null; return paint(); }
    const text = ed.text.trim();
    if (!text) return H.toast('Write something, or delete the message.');
    if (text === m.text) return cancelEdit();
    if (!H.live) { m.text = text; m.edited = new Date().toISOString(); C.editing = null; return paint(); }
    try { const r = await H.call('PATCH', msgPath(c, m), { text }); addMsg(c.id, r); C.editing = null; paint(); }
    catch (e) { H.toast(e.message); }
  }
  /* Pin: any message, Daniel's or an agent's; agents read the pins in their briefing */
  function togglePin(c, m) {
    const on = !m.pinned;
    const finish = r => { addMsg(c.id, r); if (C.search && C.search.pins) C.search = pinsSearch(c); H.toast(on ? `Pinned to ${chanLabel(c)}` : 'Unpinned'); paint(); };
    if (!H.live) { if (on) m.pinned = true; else delete m.pinned; return finish(m); }
    H.call('PATCH', msgPath(c, m), { pinned: on }).then(finish, e => H.toast(e.message));
  }
  /* Reactions: a toggle on Daniel's own; the menu lists the six and checks his */
  function toggleReact(c, m, emoji) {
    if (!H.live) {
      const r = { ...(m.reactions || {}) }, xs = r[emoji] || [], next = xs.includes('daniel') ? xs.filter(x => x !== 'daniel') : xs.concat('daniel');
      if (next.length) r[emoji] = next; else delete r[emoji];
      if (Object.keys(r).length) m.reactions = r; else delete m.reactions;
      return paint();
    }
    H.call('POST', msgPath(c, m) + '/reactions', { emoji }).then(r => { addMsg(c.id, r); paint(); }, e => H.toast(e.message));
  }
  function reactMenu(anchor, c, m) {
    if (!H.popMenu) return;
    H.popMenu(anchor, Object.keys(REACT).map(k => ({ label: `${k}  ${REACT[k]}`, checked: !!(m.reactions && m.reactions[k] && m.reactions[k].includes('daniel')), k })),
      it => toggleReact(c, m, it.k));
  }
  function copyText(text, done) {
    const no = () => H.toast('Couldn’t copy. Select the text and copy it.');
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => H.toast(done), no); else no();
  }
  /* Quote: the message as a Markdown quote at the start of the composer, a blank line after it, the caret after that */
  function quote(m) {
    const ta = root.querySelector('.cm-compose textarea'), q = String(m.text).split('\n').map(l => '> ' + l).join('\n') + '\n\n';
    ta.value = q + ta.value; ta.dispatchEvent(new Event('input')); ta.focus(); ta.setSelectionRange(q.length, q.length);
  }
  /* Save for later: a toggle in localStorage; the Saved view lists them */
  function toggleSave(c, m) {
    const xs = savedList(), at = xs.findIndex(x => x.id === m.id && x.ch === c.id);
    if (at >= 0) xs.splice(at, 1);
    else xs.unshift({ id: m.id, ch: c.id, from: m.from, name: nameOf(m), text: String(m.text || '').slice(0, 300), ts: m.ts, thread: m.thread || null });
    lsSet(SAVED_KEY, xs); H.toast(at >= 0 ? 'Removed from saved' : 'Saved for later');
    if (C.search && C.search.saved) C.search = savedSearch();
    paint();
  }
  /* delete hides the message at once; the server call waits 5s so Undo can take it back */
  function removeMsg(c, m) {
    const d = { cid: c.id, text: m.text };
    C.dels.set(m.id, d); m.deleted = true; m.text = ''; paint();
    d.timer = setTimeout(() => flushDel(m.id), 5000);
    H.toast('Deleted message', { action: { label: 'Undo', run: () => undoDel(m.id) } });
  }
  function restoreDel(id, d) { const m = (C.msgs[d.cid] || []).find(x => x.id === id); if (m) { m.deleted = false; m.text = d.text; } paint(); }
  function undoDel(id) { const d = C.dels.get(id); if (!d) return; clearTimeout(d.timer); C.dels.delete(id); restoreDel(id, d); }
  function flushDel(id) {
    const d = C.dels.get(id); if (!d) return;
    C.dels.delete(id);
    if (!H.live) return;
    H.call('DELETE', `/api/comms/${encodeURIComponent(d.cid)}/messages/${encodeURIComponent(id)}`).catch(e => { restoreDel(id, d); H.toast(e.message); });
  }

  /* ---------- search: results replace the log; a hit opens its channel and outlines the message ---------- */
  function localSearch(q) {
    const needle = q.toLowerCase(), out = [];
    C.channels.forEach(c => (C.msgs[c.id] || []).forEach(m => {
      if (!m.deleted && m.text && m.text.toLowerCase().includes(needle)) out.push({ id: m.id, ts: m.ts, channel: c.id, channelName: c.name || c.agent, from: m.from, name: m.name || '', text: m.text, thread: m.thread });
    }));
    return out.sort((a, b) => ms(b.ts) - ms(a.ts)).slice(0, 50);
  }
  function onSearchInput(e) {
    const q = e.target.value.trim(), my = ++searchSeq;
    clearTimeout(searchTimer);
    if (q.length < 2) { C.search = null; paint(); return; }
    searchTimer = setTimeout(() => runSearch(q, my), 180);
  }
  async function runSearch(q, my) {
    let hits;
    try { hits = H.live ? await H.call('GET', '/api/comms/search?q=' + encodeURIComponent(q)) : localSearch(q); }
    catch (e) { H.toast(e.message); return; }
    if (my !== searchSeq || !root || !root.isConnected) return;
    C.search = { q, hits: hits || [] }; paint();
  }
  function onSearchKey(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const hs = root.querySelectorAll('.cm-hit');
      if (hs.length) { e.preventDefault(); (e.key === 'ArrowDown' ? hs[0] : hs[hs.length - 1]).focus(); }
      return;
    }
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    const f = e.target; searchSeq++; clearTimeout(searchTimer);
    if (f.value || C.search) { f.value = ''; C.search = null; paint(); apply(); } else f.blur();
  }
  const savedSearch = () => ({ q: '', saved: true, hits: savedList().map(x => ({ id: x.id, ts: x.ts, channel: x.ch, from: x.from, name: x.name, text: x.text, thread: x.thread })) });
  /* the channel's pins, newest first, in the same list as Saved */
  const pinsSearch = c => ({ q: '', pins: true, hits: (C.msgs[c.id] || []).filter(m => m.pinned && !m.deleted).sort(byTs).reverse()
    .map(x => ({ id: x.id, ts: x.ts, channel: c.id, from: x.from, name: x.name || '', text: x.text, thread: x.thread })) });
  /* the header's Pinned button: the pins replace the log; again returns */
  function togglePins() {
    const c = chanOf(page); if (!c) return;
    searchSeq++; clearTimeout(searchTimer);
    root.querySelector('.cm-find').value = '';
    C.search = C.search && C.search.pins ? null : pinsSearch(c);
    paint(); apply();
  }
  /* the header's Saved button: the saved list replaces the log, like search results; again (or Escape) returns */
  function toggleSaved() {
    searchSeq++; clearTimeout(searchTimer);
    root.querySelector('.cm-find').value = '';
    C.search = C.search && C.search.saved ? null : savedSearch();
    paint(); apply();
  }
  function openHit(id, cid, thread) {
    const c = C.channels.find(x => x.id === cid); if (!c) return;
    C.search = null; searchSeq++;
    C.jump = { id, thread: thread || null, ch: c.id };
    root.querySelector('.cm-find').value = '';
    if (pageIdOf(c) === page) applyJump(); else H.navigate('comms', pageIdOf(c));
  }
  function applyJump() {
    const j = C.jump, c = chanOf(page);
    if (!j || !c || (j.ch && c.id !== j.ch)) return;
    j.ch = c.id;
    if (j.thread) { C.thread = { ch: c.id, root: j.thread }; C.drawer = true; }
    C.stick = false; paint(); apply();
    const el = root.querySelector(`[data-mid="${CSS.escape(j.id)}"]`);
    if (!el) return;   /* not loaded yet: the next refresh tries again */
    C.jump = null;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('is-hit');
    setTimeout(() => el.classList.remove('is-hit'), 1600);
  }

  /* ---------- channel actions: the header's more menu ---------- */
  function headMenu(anchor) {
    const c = chanOf(page); if (!c || !H.popMenu) return;
    const items = [{ label: 'Edit topic', icon: 'pen', act: 'topic' }, { label: starred(c.id) ? 'Unstar channel' : 'Star channel', icon: 'star', act: 'star' },
      { label: muted(c.id) ? 'Unmute channel' : 'Mute channel', icon: 'bell', act: 'mute' }];
    if (c.kind === 'dm' && !(agentOf(c.agent) || {}).outside) items.push({ sep: true }, { label: 'Open in Agent city', icon: 'building', act: 'city' });
    else {
      items.push({ label: 'Rename', icon: 'pen', act: 'rename' });
      if (c.id !== 'general') items.push({ sep: true }, { label: 'Archive', icon: 'archive', act: 'archive' });
    }
    const run = { topic: editTopic, star: toggleStar, mute: toggleMute, rename: renameChannel, archive: archiveChannel, city: ch => H.agents && H.agents.open(ch.agent) };
    H.popMenu(anchor, items, it => run[it.act](c));
  }
  function editTopic(c) {
    const dm = c.kind === 'dm';
    H.openDialog({ title: 'Edit topic', text: dm ? 'A line under the agent’s name.' : 'Shown under the channel name. Agents read it too.',
      fields: H.dialogField('Topic', 'topic', dm ? 'What you talk about' : 'What this channel is for', '', c.topic || ''), submit: 'Save topic',
      onSubmit(form) { saveChannel(c, { topic: form.querySelector('[name="topic"]').value.trim() }, 'Saved topic'); return true; } });
  }
  function renameChannel(c) {
    H.openDialog({ title: 'Rename channel', text: 'Lowercase, with dashes for spaces. Its history stays put.',
      fields: H.dialogField('Name', 'name', 'research', '', c.name), submit: 'Rename',
      onSubmit(form) {
        const name = slug(form.querySelector('[name="name"]').value);
        if (!name) return 'Give the channel a name.';
        if (name !== c.name) saveChannel(c, { name }, `Renamed to #${name}`);
        return true;
      } });
  }
  function archiveChannel(c) {
    H.openDialog({ title: `Archive #${c.name}?`, text: 'Its messages stay in your vault.', fields: '', submit: 'Archive channel',
      onSubmit() {
        if (!H.live) {
          C.channels = C.channels.filter(x => x.id !== c.id); syncTree(); H.toast(`Archived #${c.name}`); H.navigate('comms', 'general');
        } else {
          H.call('DELETE', `/api/comms/channels/${encodeURIComponent(c.id)}`)
            .then(() => { H.toast(`Archived #${c.name}`); return refresh(); }).then(() => H.navigate('comms', 'general'), e => H.toast(e.message));
        }
        return true;
      } });
  }
  function toggleStar(c) { const on = toggleIn(STAR_KEY, c.id); syncTree(); H.toast(`${on ? 'Starred' : 'Unstarred'} ${chanLabel(c)}`); }
  function toggleMute(c) { const on = toggleIn(MUTE_KEY, c.id); syncTree(); H.toast(`${on ? 'Muted' : 'Unmuted'} ${chanLabel(c)}`); }
  function saveChannel(c, body, done) {
    if (!H.live) { Object.assign(c, body); syncTree(); paint(); H.toast(done); return; }
    H.call('PATCH', `/api/comms/channels/${encodeURIComponent(c.id)}`, body).then(() => { H.toast(done); return refresh(); }, e => H.toast(e.message));
  }

  /* ---------- the sidebar: channels, a New channel row, and direct messages ---------- */
  function itemOf(c) {
    const dm = c.kind === 'dm', w = C.working.filter(x => x.channel === c.id), node = { id: pageIdOf(c), label: dm ? agentName(c.agent) : c.name, icon: dm ? 'user' : 'comms' };
    if (dm) node.kind = 'agent';
    if (muted(c.id)) node.dim = true;
    const n = unreadOf(c);
    if (w.length) node.badge = { text: 'working', tone: 'run', label: w.map(x => x.name || agentName(x.agent)).join(', ') + ' working' };
    else if (n && !muted(c.id)) node.badge = { text: String(n), tone: 'need', label: n + ' unread' };
    else if (draftOf(pageIdOf(c))) node.badge = { text: 'draft', label: 'Unsent draft' };
    return node;
  }
  function syncTree() {
    const sec = H.sections.find(s => s.id === 'comms');
    if (!sec) return;
    const top = C.channels.filter(c => starred(c.id)), rest = C.channels.filter(c => !starred(c.id));
    const main = rest.filter(isMain), chans = rest.filter(c => c.kind !== 'dm'), dms = rest.filter(c => c.kind === 'dm' && !isMain(c));
    sec.tree = [
      ...(top.length ? [{ group: true, label: 'Starred', items: top.map(itemOf) }] : []),
      ...(main.length ? [{ group: true, label: 'Main', items: main.map(itemOf) }] : []),
      { group: true, label: 'Channels', items: chans.map(itemOf) },
      { add: 'comms-channel', label: 'New channel' },
      { group: true, label: 'Direct messages', items: dms.map(itemOf) }
    ];
    const all = ordered(), first = all.find(c => c.id === 'general') || all.find(c => c.kind !== 'dm') || all[0];
    if (first) sec.def = pageIdOf(first);
    const views = { general: VIEW };
    C.channels.forEach(c => { views[pageIdOf(c)] = VIEW; });
    H.addViews('comms', views);
    if (H.current.section === 'comms') H.buildTree(false);
  }
  /* the agent checkboxes for the members dialogs (the dialog sits outside .sec-comms, so its styles are scoped to .dlg) */
  const agentsField = (on, hint = '') => '<div class="field"><span>Agents</span><div class="cm-checks">' + C.agents.map(a =>
    `<label class="check"><input type="checkbox" name="member" value="${esc(a.id)}"${on.includes(a.id) ? ' checked' : ''}><span class="check-box">${H.icon('check')}</span>` +
    `<span class="check-text">${esc(a.n)}${a.role ? ` <span class="muted">${esc(a.role)}</span>` : ''}</span></label>`).join('') + '</div>' + (hint ? `<span class="hint">${hint}</span>` : '') + '</div>';
  const pickedAgents = form => [...form.querySelectorAll('[name="member"]:checked')].map(x => x.value);
  /* Members: a channel's list of agent ids; an empty list means everyone */
  function setMembers(c, ids, done) {
    if (!ids.length) return H.toast('A channel needs at least one agent.');
    saveChannel(c, { members: asList(ids) }, done);
  }
  function editAgents(c) {
    H.openDialog({ title: `Agents in #${c.name}`, text: 'Agents here answer to mentions and to @channel. Untick one to take it out.',
      fields: agentsField(membersOf(c).map(a => a.id)), submit: 'Save agents',
      onSubmit(form) { const ids = pickedAgents(form); if (!ids.length) return 'Keep at least one agent ticked.'; setMembers(c, ids, 'Saved agents'); return true; } });
  }
  function removeMember(c, id) {
    const a = agentOf(id);
    setMembers(c, membersOf(c).map(x => x.id).filter(x => x !== id), `Removed ${a ? a.n : id} from #${c.name}`);
  }
  /* /invite and /remove take one agent by id or name; removing from an everyone channel makes a list of the rest */
  function agentCmd(c, arg, add) {
    const id = arg.replace(/^@/, '').toLowerCase(), a = C.agents.find(x => x.id === id || x.n.toLowerCase() === id);
    if (!a) return `No agent named ${arg}`;
    const now = membersOf(c).map(x => x.id), has = now.includes(a.id);
    if (add === has) return add ? `${a.n} is already in #${c.name}` : `${a.n} isn’t in #${c.name}`;
    setMembers(c, add ? now.concat(a.id) : now.filter(x => x !== a.id), add ? `Added ${a.n} to #${c.name}` : `Removed ${a.n} from #${c.name}`);
  }
  function newChannel() {
    H.openDialog({
      title: 'New channel', text: 'Channels hold talk across agents and with you. Mention an agent to put it to work.',
      fields: H.dialogField('Name', 'name', 'research', 'Lowercase, with dashes for spaces.') + H.dialogField('Topic', 'topic', 'What this channel is for') +
        agentsField([], 'Leave them all unticked for everyone.'),
      submit: 'Create channel',
      onSubmit(form) {
        const name = slug(form.querySelector('[name="name"]').value), topic = form.querySelector('[name="topic"]').value.trim();
        if (!name) return 'Give the channel a name.';
        if (C.channels.some(c => c.id === name)) return `#${name} already exists.`;
        createChannel(name, topic, asList(pickedAgents(form)));
        return true;
      }
    });
  }
  function createChannel(name, topic, members = []) {
    if (!H.live) {
      const c = { id: name, name, topic, kind: 'channel', count: 0, last: null };
      if (members.length) c.members = members;
      C.channels.push(c); C.msgs[name] = []; markRead(name);
      syncTree(); H.navigate('comms', name); H.toast(`Created #${name}`); return;
    }
    H.call('POST', '/api/comms/channels', members.length ? { name, topic, members } : { name, topic }).then(c => {
      H.toast(`Created #${(c && c.name) || name}`);
      return refresh().then(() => H.navigate('comms', (c && c.id) || name));
    }, e => H.toast(e.message));
  }

  /* ---------- events on the page (delegated; the page is rebuilt on each navigation) ---------- */
  /* Mark as read (the divider's button, or Escape in the log): the divider goes and the channel reads as seen */
  function markNew() {
    const c = chanOf(page); if (!c) return;
    captureUnread(c); C.unread.at = null; markRead(c.id); syncTree(); paint();
    root.querySelector('.cm-log').focus();
  }
  /* without hover (touch screens) a tap on a message shows its actions; a tap on another row moves them, a tap elsewhere clears them */
  function touchActs(t) {
    if (!matchMedia('(hover:none)').matches || t.closest('a, button, input, textarea')) return;
    const row = t.closest('.cm-msg, .cm-flat');
    root.querySelectorAll('.acts-on').forEach(r => { if (r !== row) r.classList.remove('acts-on'); });
    if (row) row.classList.toggle('acts-on');
  }
  function onClick(e) {
    const t = e.target, c = chanOf(page);
    touchActs(t);
    const act = t.closest('[data-act]');
    if (act && c) return msgAct(act.dataset.act, act.dataset.id, c, act);
    const react = t.closest('[data-react]');
    if (react && c) { const m = (C.msgs[c.id] || []).find(x => x.id === react.dataset.id); return m && toggleReact(c, m, react.dataset.react); }
    if (t.closest('[data-edit-save]')) return saveEdit();
    if (t.closest('[data-edit-cancel]')) return cancelEdit();
    if (t.closest('[data-cm="work"]') && c) { memoryOpen = false; workOpen = true; C.drawer = true; paint(); apply(); return; }
    if (t.closest('[data-cm="work-close"]')) { workOpen = false; C.drawer = false; paint(); apply(); root.querySelector('.cm-work-button').focus(); return; }
    if (t.closest('[data-cm="memory"]') && c?.agent === 'helios') { workOpen = false; memoryOpen = true; C.drawer = true; paint(); apply(); return; }
    if (t.closest('[data-cm="memory-close"]')) { memoryOpen = false; C.drawer = false; paint(); apply(); root.querySelector('.cm-memory-button').focus(); return; }
    if (t.closest('[data-cm="pins"]') && c) return togglePins();
    if (t.closest('[data-cm="agents"]') && c) return editAgents(c);
    const rmm = t.closest('[data-remove-member]');
    if (rmm && c) return removeMember(c, rmm.dataset.removeMember);
    const hit = t.closest('[data-hit]');
    if (hit) return openHit(hit.dataset.hit, hit.dataset.ch, hit.dataset.thread);
    const rm = t.closest('[data-remove]');
    if (rm && c) { dropMsg(c.id, rm.dataset.remove); return paint(); }
    if (t.closest('[data-jump]') && c) {
      const log = root.querySelector('.cm-log');
      C.stick = true; C.fresh = 0; log.scrollTo({ top: log.scrollHeight, behavior: H.motion.reduced() ? 'auto' : 'smooth' });
      return paintJump();
    }
    if (t.closest('[data-mark-read]')) return markNew();
    if (t.closest('[data-cm="saved"]')) return toggleSaved();
    if (t.closest('[data-cm="more"]') && c) return headMenu(t.closest('[data-cm="more"]'));
    const mem = t.closest('[data-mem]');
    if (mem) {
      const sides = sideMap(), k = (c ? c.id : '') + ':' + mem.dataset.mem;
      if (sides[k]) delete sides[k]; else sides[k] = true;
      lsSet(SIDE_KEY, sides); paint();
      return root.querySelector(`[data-mem="${mem.dataset.mem}"]`)?.focus();
    }
    const more = t.closest('[data-expand]');
    if (more && c) {
      const id = more.dataset.expand;
      if (C.open.has(id)) C.open.delete(id); else C.open.add(id);
      paint(); root.querySelector(`[data-expand="${CSS.escape(id)}"]`)?.focus();
      return;
    }
    const open = t.closest('[data-open-thread]');
    if (open && c) { C.thread = { ch: c.id, root: open.dataset.openThread }; C.drawer = true; paint(); apply(); root.querySelector('.cm-thread textarea').focus(); return; }
    if (t.closest('[data-close-thread]')) { C.thread = null; C.drawer = false; paint(); apply(); return; }
    if (t.closest('[data-cm="close-drawer"]')) { C.drawer = false; apply(); root.querySelector('.cm-side-toggle').focus(); return; }
    if (t.closest('[data-cm="side"]')) return toggleSide();
    const stop = t.closest('[data-stop]');
    if (stop) return stopJob(stop.dataset.stop);
    const prof = t.closest('[data-profile]');
    if (prof && c) return openProfile(c, prof.dataset.profile);
    if (t.closest('[data-profile-back]') && c) {
      const was = C.profile && C.profile.agent; C.profile = null; paint(); apply();
      return root.querySelector(`.cm-side [data-profile="${CSS.escape(was || '')}"]`)?.focus();
    }
    const men = t.closest('[data-mention]');
    if (men) return insertText(root.querySelector('.cm-compose textarea'), '@' + men.dataset.mention + ' ');
    const sug = t.closest('[data-suggest]');
    if (sug) { const ta = root.querySelector('.cm-compose textarea'); ta.value = sug.dataset.suggest; autosize(ta); ta.dispatchEvent(new Event('input')); return ta.focus(); }
    const oa = t.closest('[data-open-agent]');
    if (oa && H.agents && H.agents.open) return H.agents.open(oa.dataset.openAgent);
    const fmt = t.closest('[data-fmt]');
    if (fmt) return format(fmt.closest('form').querySelector('textarea'), fmt.dataset.fmt);
    if (t.closest('[data-cm="topic"]') && c) return editTopic(c);
    if (t.closest('[data-cm="side-open"]') && c) {
      C.profile = null;
      if (narrow()) C.drawer = true; else { const sides = sideMap(); delete sides[c.id]; lsSet(SIDE_KEY, sides); }
      paint(); apply(); return;
    }
    if (t.closest('[data-cm="reload"]')) return refresh();
  }
  function openProfile(c, id) {
    if (!agentOf(id)) return;
    C.profile = { ch: c.id, agent: id }; C.thread = null;
    if (narrow()) C.drawer = true;
    paint(); apply();
    root.querySelector('.cm-side [data-profile-back], .cm-side .cm-prof-n')?.focus();
  }
  /* puts text at the cursor (replacing a selection), with a space before it when it would run into a word */
  function insertText(ta, text) {
    const a = ta.selectionStart, pre = a && !/\s/.test(ta.value[a - 1]) ? ' ' : '';
    ta.focus(); ta.setRangeText(pre + text, a, ta.selectionEnd, 'end');
    autosize(ta); ta.dispatchEvent(new Event('input'));
  }
  /* Markdown marks around the selection, or the cursor between them; a quote marks each selected line */
  function format(ta, k) {
    if (k === 'mention') return insertText(ta, '@');
    const a = ta.selectionStart, b = ta.selectionEnd, v = ta.value, sel = v.slice(a, b);
    const wrap = (l, r) => { ta.setRangeText(l + sel + r, a, b); ta.setSelectionRange(a + l.length, a + l.length + sel.length); };
    ta.focus();
    if (k === 'bold') wrap('**', '**');
    else if (k === 'code') wrap('`', '`');
    else if (k === 'block') wrap((a && v[a - 1] !== '\n' ? '\n' : '') + '```\n', '\n```');
    else if (k === 'quote') { const s = v.lastIndexOf('\n', a - 1) + 1; ta.setRangeText(v.slice(s, b).split('\n').map(l => '> ' + l).join('\n'), s, b, 'end'); }
    autosize(ta); ta.dispatchEvent(new Event('input'));
  }
  /* slash commands for the main composer: `arg` is shown in the list, `ok` says where a command works */
  const SLASH = {
    topic: { tip: 'Set the topic', arg: '<text>', run: (c, a) => saveChannel(c, { topic: a }, 'Saved topic') },
    rename: { tip: 'Rename this channel', arg: '<name>', ok: c => c.kind !== 'dm', run: (c, a) => { const name = slug(a); if (!name) return 'Give the channel a name.'; if (name !== c.name) saveChannel(c, { name }, `Renamed to #${name}`); } },
    star: { tip: 'Star this channel', run: c => toggleStar(c) },
    mute: { tip: 'Mute this channel', run: c => toggleMute(c) },
    archive: { tip: 'Archive this channel', ok: c => c.kind !== 'dm' && c.id !== 'general', run: c => archiveChannel(c) },
    invite: { tip: 'Add an agent to this channel', arg: '@agent', ok: listable, run: (c, a) => agentCmd(c, a, true) },
    remove: { tip: 'Take an agent out of this channel', arg: '@agent', ok: listable, run: (c, a) => agentCmd(c, a, false) }
  };
  /* a line that starts with a known /command runs it: '' when it ran, a message when it cannot, null when it is plain text */
  function runSlash(text) {
    const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text), cmd = m && SLASH[m[1].toLowerCase()], c = chanOf(page);
    if (!cmd || !c) return null;
    if (cmd.ok && !cmd.ok(c)) return 'That command doesn’t work in this channel.';
    const arg = (m[2] || '').trim();
    if (cmd.arg && !arg) return `Usage: /${m[1].toLowerCase()} ${cmd.arg}`;
    return cmd.run(c, arg) || '';
  }
  /* Members: a narrow canvas opens the drawer; a wide one folds the pane for this channel (kept per channel, not while a thread is open) */
  function toggleSide() {
    const c = chanOf(page);
    if (narrow() || !c) { C.drawer = !C.drawer; return apply(); }
    const sides = sideMap();
    if (folded()) delete sides[c.id];
    else { sides[c.id] = true; C.thread = null; C.profile = null; C.drawer = false; }
    lsSet(SIDE_KEY, sides); paint(); apply();
  }
  function onSubmit(e) {
    const f = e.target;
    if (!f.matches || !f.matches('form[data-cm]')) return;
    e.preventDefault();
    const ta = f.querySelector('textarea'), text = ta.value.trim();
    if (!text) return;
    if (text.length > MAX) return H.toast(`That message is ${text.length.toLocaleString()} characters. Comms takes up to ${MAX.toLocaleString()}.`);
    const clear = () => { ta.value = ''; autosize(ta); if (ta._hide) ta._hide(); if (ta._sync) ta._sync(); if (f.dataset.cm === 'compose') setDraft(page, ''); };
    if (f.dataset.cm === 'compose') {
      const r = runSlash(text);
      if (r) return H.toast(r);
      if (r === '') return clear();
    }
    clear();
    send(text, f.dataset.cm === 'thread' && C.thread ? C.thread.root : null);
    if (ta._hint) ta._hint();
    ta.focus();
  }
  /* Alt+Arrow moves through the sidebar in order (channels, then DMs); Alt+Shift+Arrow jumps to the next channel with unread */
  function onNav(e) {
    const f = e.target, dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!dir || !e.altKey || e.metaKey || e.ctrlKey || !root || !root.isConnected) return;
    if (f.matches && f.matches('input, select, textarea') && (f.tagName !== 'TEXTAREA' || f.value)) return;
    const order = ordered(), at = order.findIndex(c => pageIdOf(c) === page);
    if (at < 0) return;
    let j = at + dir;
    if (e.shiftKey) while (order[j] && !unreadOf(order[j])) j += dir;
    if (!order[j]) return;
    e.preventDefault();
    H.navigate('comms', pageIdOf(order[j]));
  }
  /* "/" focuses search when no field has focus; it is scoped to the open Comms page */
  function onKey(e) {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || !root || !root.isConnected) return;
    const t = e.target;
    if (t && (t.isContentEditable || (t.closest && t.closest('input, textarea, select')))) return;
    e.preventDefault(); root.querySelector('.cm-find').focus();
  }
  /* live elapsed times, one second apart, only while the tab is visible */
  function tick() {
    if (!root || !root.isConnected || document.hidden) return;
    root.querySelectorAll('.cm-elapsed').forEach(el => { el.textContent = fmtElapsed(Date.now() - Number(el.dataset.since)); });
  }

  /* ---------- data ---------- */
  let refreshGen = 0;
  async function refresh() {
    const gen = ++refreshGen;
    ensure();
    if (H.live) {
      let o;
      try { o = await H.call('GET', '/api/comms'); }
      catch (e) { if (gen === refreshGen) { C.error = (e && e.message) || 'The brain did not answer.'; paint(); } return; }
      if (gen !== refreshGen) return;
      C.error = null;
      C.channels = o.channels || []; C.agents = o.agents || []; C.working = o.working || []; C.loaded = true;
      C.stopping.forEach(j => { if (!C.working.some(w => w.job === j)) C.stopping.delete(j); });
      const open = chanOf(page);
      if (open) captureUnread(open);
      await Promise.all(C.channels.map(async c => {
        ensureSeen(c);
        if (c !== open && !(c.last && ms(c.last.ts) > seen(c.id))) return;   /* only what is open or has something new */
        try {
          const list = (await H.call('GET', `/api/comms/${encodeURIComponent(c.id)}/messages`)).slice().sort(byTs)
            .map(m => (C.dels.has(m.id) ? Object.assign(m, { deleted: true, text: '' }) : m));   /* a pending delete still reads deleted */
          if (gen === refreshGen) C.msgs[c.id] = list.concat((C.msgs[c.id] || []).filter(m => m.pending || m.failed || m.queued));
        }
        catch (e) { /* keep the copy we have */ }
      }));
      if (gen !== refreshGen) return;
    }
    const open = chanOf(page);
    if (open) markRead(open.id);
    syncTree(); paint(); applyJump();
  }
  function ensure() { if (C.inited) return; C.inited = true; if (!H.live) initMock(); }
  function initMock() {
    const T = Date.now(), at = min => T - min * 60000, M = (id, channel, from, min, text, extra) =>
      Object.assign({ id, channel, from, ts: at(min), text, hop: 0, level: 'cloud' }, extra);
    const SUB = 'Scout › researcher';
    C.agents = [
      { id: 'helios', n: 'Helios', role: 'Personal orchestrator', tool: 'Helios', paused: false, main: true },
      { id: 'duet', n: 'Duet', role: 'Claude Duet — not connected', tool: 'Unavailable', paused: false, main: true, outside: true, ready: false },
      { id: 'scout', n: 'Scout', role: 'Market research', tool: 'Claude Code', paused: false },
      { id: 'ledger', n: 'Ledger', role: 'Suppliers and unit costs', tool: 'Codex', paused: false },
      { id: 'builder', n: 'Builder', role: 'Portfolio and booking site', tool: 'Claude Code', paused: false },
      { id: 'herald', n: 'Herald', role: 'Morning briefing', tool: 'Claude Code', paused: false },
      { id: 'hermes', n: 'Hermes', role: 'Open research', tool: 'Hermes Agent', paused: false, main: true },
      { id: 'muse', n: 'Muse', role: 'Meta’s assistant', tool: 'muse.ai', paused: false, main: true, outside: true, ready: true },
      { id: 'dot', n: 'Dot', role: 'OpenAI’s assistant', tool: 'Slack', paused: false, main: true, outside: true, ready: true }
    ];
    C.channels = [
      { id: 'dm-helios', kind: 'dm', agent: 'helios' }, { id: 'dm-duet', kind: 'dm', agent: 'duet' },
      { id: 'general', name: 'general', topic: 'The VYCE / Solace line and the photography business. Ask the team here.', kind: 'channel' },
      { id: 'launch', name: 'launch', topic: 'Shoot dates, studio and the first drop.', kind: 'channel', members: ['scout', 'ledger'] },
      { id: 'dm-scout', kind: 'dm', agent: 'scout' }, { id: 'dm-ledger', kind: 'dm', agent: 'ledger' },
      { id: 'dm-builder', kind: 'dm', agent: 'builder' }, { id: 'dm-herald', kind: 'dm', agent: 'herald' },
      { id: 'dm-hermes', kind: 'dm', agent: 'hermes' }, { id: 'dm-muse', kind: 'dm', agent: 'muse' }, { id: 'dm-dot', kind: 'dm', agent: 'dot' }
    ];
    C.msgs = {
      general: [
        M('g1', 'general', 'daniel', 5 * 1440 + 180, 'Can everyone look at the price ladder for the first capsule? I want a tee under $45 at 150 pieces.'),
        M('g2', 'general', 'ledger', 5 * 1440 + 150, 'Atlas Knit is $14.20 a tee at 150 pieces. That is quote 3 of 5.'),
        M('g3', 'general', 'scout', 26 * 60, 'Pulled 9 of 14 streetwear brands so far. Most price the heavyweight tee between $38 and $52.'),
        M('g4', 'general', 'daniel', 26 * 60 - 8, '@scout keep going. I want the shorts in the same ladder.'),
        M('g5', 'general', 'helios', 25 * 60, 'Queued the shorts pass for Scout. Ledger has the blank costs if you want margin math.'),
        M('g6', 'general', 'scout', 95, "Form & Co's fall prices: tee $48, shorts $56. A $45 tee would sit at the bottom of their range."),
        M('g6a', 'general', 'scout', 90, 'Pulled six product pages and their size charts. Their tee is 240gsm, ours is 220.', { thread: 'g6', sub: true, name: SUB }),
        M('g6b', 'general', 'daniel', 72, 'Keep the 240 in the comparison. It changes the margin.', { thread: 'g6' }),
        M('g6c', 'general', 'scout', 66, 'Added to the ladder. 10 of 14 brands.', { thread: 'g6' }),
        M('g7', 'general', 'scout', 55, 'District Supply ships free over $150. Their shorts run small, so I would note sizing up.', { sub: true, name: SUB }),
        M('g8', 'general', 'builder', 70, 'Portfolio grid is at 3 columns on desktop. Checking mobile next.'),
        M('g9', 'general', 'daniel', 40, '', { deleted: true }),
        M('g9a', 'general', 'ledger', 38, 'Shorts costs are in the sheet. I will post the margin once Scout finishes.', { thread: 'g9' }),
        M('g10', 'general', 'ledger', 25, 'Handed the unit costs to Librarian for filing under VYCE / Solace.'),
        M('g11', 'general', 'helios', 10, 'Scout has five brands left to price. I will write the summary once it is done.')
      ],
      'dm-scout': [M('s1', 'dm-scout', 'daniel', 180, 'Where is the price ladder at?'), M('s2', 'dm-scout', 'scout', 170, "Nine of 14 brands. Ledger's unit costs will decide the margins.")],
      'dm-ledger': [M('l1', 'dm-ledger', 'daniel', 600, 'Send me the Atlas quote when it is final.'), M('l2', 'dm-ledger', 'ledger', 560, 'Quote 3 of 5 is in. Final once they confirm the sleeve trim.')],
      'dm-builder': [M('b1', 'dm-builder', 'builder', 300, 'The portfolio preview is ready to look at: grid, booking and galleries.')],
      'dm-herald': [M('h1', 'dm-herald', 'herald', 420, 'Morning briefing is ready. Two emails need replies and three events are this week.')],
      'dm-hermes': [
        M('r1', 'dm-hermes', 'daniel', 21, 'Compare every heavyweight blank under $15 and build me a page I can sort.'),
        M('r2', 'dm-hermes', 'hermes', 20, 'Handed this to the orchestrator: Blank comparison page', { sub: 'hermes', name: 'Hermes' }),
        M('r3', 'dm-hermes', 'orchestrator', 18, 'Handed this to the lead: Research and build', { sub: 'orchestrator', name: 'Orchestrator' }),
        M('r4', 'dm-hermes', 'lead', 16, 'Started 8 agents: Mills A to F, Mills G to M, Mills N to Z, Shrink tests, Shipping costs, Page layout, Sorting, Copy', { sub: 'lead', name: 'Lead' })
      ],
      'dm-muse': [M('u1', 'dm-muse', 'daniel', 130, 'Find a trail near Griffith that is quiet on Saturday mornings.'), M('u2', 'dm-muse', 'muse', 128, 'Try the Vermont Canyon side before 8. It climbs early, then opens up on the ridge.')],
      'dm-dot': [M('o1', 'dm-dot', 'daniel', 240, 'What did I promise the studio this week?'), M('o2', 'dm-dot', 'dot', 238, 'Final headcount and the call sheet, both by Thursday.')],
      launch: [
        M('L1', 'launch', 'daniel', 3 * 1440, 'Shoot dates for the first drop: the 14th and 15th, at the harbour studio.'),
        M('L2', 'launch', 'ledger', 3 * 1440 - 30, 'Harbour studio quoted $1,100 a day with the stylist. Breakdown is in the sheet.', { reactions: { '✅': ['daniel'] } }),
        M('L3', 'launch', 'scout', 2 * 1440, 'Three competitor drops last month used one location. Two of them shot on film.'),
        M('L4', 'launch', 'daniel', 300, 'Pin the studio quote once it is final.'),
        M('L5', 'launch', 'ledger', 240, 'Final quote is in. Sleeves trimmed to 22 cm for the fit.', { pinned: true })
      ]
    };
    C.channels.forEach(c => { const l = (C.msgs[c.id] || []).sort(byTs); c.count = l.length; c.last = l.length ? l[l.length - 1] : null; });
    C.working = [
      { job: 'job-scout-7', agent: 'scout', name: 'Scout', channel: 'general', thread: null, sub: false, prog: 'Shorts pass: 4 of 9 brands priced', started: at(14) },
      { job: 'job-scout-7-r', agent: 'scout', name: SUB, channel: 'general', thread: null, sub: true, parent: 'job-scout-7', prog: 'Reading the size charts of six brands', started: at(3) },
      { job: 'job-h', agent: 'hermes', name: 'Hermes', channel: 'dm-hermes', thread: null, sub: false, started: at(21) },
      { job: 'job-h-o', agent: 'orchestrator', name: 'Orchestrator', channel: 'dm-hermes', thread: null, sub: true, parent: 'job-h', started: at(20) },
      { job: 'job-h-l', agent: 'lead', name: 'Lead', channel: 'dm-hermes', thread: null, sub: true, parent: 'job-h-o', started: at(18) },
      ...['Mills A to F', 'Mills G to M', 'Mills N to Z', 'Shrink tests', 'Shipping costs', 'Page layout', 'Sorting', 'Copy'].map((r, i) =>
        ({ job: 'job-h-' + i, agent: 'lead-crew-' + i, name: 'Lead › ' + r, channel: 'dm-hermes', thread: null, sub: true, parent: 'job-h-l', started: at(16) })),
      { job: 'job-h-0-a', agent: 'lead-crew-0-a', name: 'Lead › Mills A to F › Price checker', channel: 'dm-hermes', thread: null, sub: true, parent: 'job-h-0', started: at(5) }
    ];
    C.loaded = true;
    if (seen('general') == null) markRead('general', at(90));
    if (seen('dm-scout') == null) markRead('dm-scout', at(175));
  }

  /* ---------- the view ---------- */
  function render() {
    return `<div class="cm" id="cm">` +
      `<section class="cm-main" aria-labelledby="cm-title"><header class="cm-head"><div class="cm-id"><h1 class="cm-title" id="cm-title"></h1><p class="cm-topic"></p></div>` +
      `<div class="cm-tools"><button type="button" class="btn sm cm-work-button" data-cm="work">Missions</button><button type="button" class="btn sm cm-memory-button" data-cm="memory" hidden>Memory</button><input type="search" class="input cm-find" placeholder="Search" aria-label="Search Comms" autocomplete="off" data-tip="Search" data-keys="/">` +
      `<button type="button" class="btn btn-icon cm-saved" data-cm="saved" aria-label="Saved items" aria-pressed="false" data-tip="Saved items">${H.icon('bookmark')}</button>` +
      `<button type="button" class="btn btn-icon cm-pins" data-cm="pins" aria-label="Pinned messages" aria-pressed="false" data-tip="Pinned messages" hidden>${H.icon('pin')}<span class="cm-pin-n"></span></button>` +
      `<button type="button" class="btn btn-icon cm-more" data-cm="more" aria-label="Channel actions" aria-haspopup="menu" data-tip="Channel actions">${H.icon('more')}</button>` +
      `<button type="button" class="btn btn-ghost sm cm-side-toggle" data-cm="side" aria-controls="cm-side" aria-expanded="false">Members</button></div></header>` +
      `<div class="cm-log" role="log" aria-label="Messages" tabindex="-1"></div>` +
      `<form class="cm-compose" data-cm="compose"><button type="button" class="cm-jump liquid thick" data-jump hidden>${H.icon('arrow-down')}<span></span></button>` +
      `<p class="cm-offline" role="status" hidden>Can’t reach the Mac Studio. What you send now goes out when it’s back.</p><div class="cm-box"><div class="cm-pop liquid thick" id="cm-pop" role="listbox" aria-label="Agents" hidden></div>` +
      `<textarea class="cm-input" rows="1" placeholder="Message" aria-label="Message" aria-autocomplete="list" aria-controls="cm-pop" aria-haspopup="listbox"></textarea>` +
      `<button type="submit" class="round-btn send cm-send" aria-label="Send" data-tip="Send">${H.icon('arrow-up')}</button></div>` +
      `<div class="cm-bar"><ui-select class="cm-scope" default-value="personal" hidden><ui-select-label>Memory scope</ui-select-label><ui-select-trigger><button type="button" class="btn sm"><ui-select-value></ui-select-value></button></ui-select-trigger><ui-select-content hidden><ui-select-item value="personal">Personal</ui-select-item></ui-select-content></ui-select><ui-toolbar class="cm-tb" aria-label="Formatting">${toolbarHtml()}</ui-toolbar><p class="cm-hint" hidden>Shift+Enter for a new line</p><span class="cm-count num" aria-live="polite" hidden></span></div></form></section>` +
      `<div class="cm-scrim" data-cm="close-drawer" aria-hidden="true"></div>` +
      `<aside class="cm-side" id="cm-side" aria-label="Thread and members"><div class="cm-side-body"></div>` +
      `<form class="cm-thread" data-cm="thread" hidden><div class="cm-box"><div class="cm-pop liquid thick" id="cm-tpop" role="listbox" aria-label="Agents" hidden></div>` +
      `<textarea class="cm-input" rows="1" placeholder="Reply in thread" aria-label="Reply in thread" aria-autocomplete="list" aria-controls="cm-tpop" aria-haspopup="listbox"></textarea>` +
      `<button type="submit" class="round-btn send cm-send" aria-label="Reply" data-tip="Reply">${H.icon('arrow-up')}</button></div>` +
      `<div class="cm-bar"><ui-toolbar class="cm-tb" aria-label="Formatting">${toolbarHtml()}</ui-toolbar><span class="cm-count num" aria-live="polite" hidden></span></div></form></aside></div>`;
  }
  function mount(el, ctx) {
    root = el; page = ctx.page;
    ensure();
    if (lastPage !== page) {
      lastPage = page; C.thread = null; C.drawer = false; C.stick = true; C.search = null; C.unread = null; C.fresh = 0; seenFor = null; searchSeq++; C.editing = null; C.profile = null;
      const c = chanOf(page);
      if (C.jump && (!c || C.jump.ch !== c.id)) C.jump = null;
    }
    /* a copied message link (#/comms/<page>?m=<id>[&thread=<root>]) jumps to that message once its channel is open */
    if (H.query && H.query.m) C.jump = { id: H.query.m, thread: H.query.thread || null, ch: null };
    const log = el.querySelector('.cm-log'), main = el.querySelector('.cm-compose textarea'), find = el.querySelector('.cm-find'), hint = el.querySelector('.cm-hint');
    log.addEventListener('scroll', () => { C.stick = log.scrollHeight - log.scrollTop - log.clientHeight < NEAR; if (C.stick) C.fresh = 0; paintJump(); });
    log.addEventListener('keydown', e => {
      if (e.key === 'Escape' && log.querySelector('.cm-mark')) return markNew();
      const hit = e.target.closest('.cm-hit');
      if (!hit) return;
      const hs = [...log.querySelectorAll('.cm-hit')], k = hs.indexOf(hit) + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
      if (e.key === 'Escape') { e.preventDefault(); find.focus(); }
      else if (hs[k] && k !== hs.indexOf(hit)) { e.preventDefault(); hs[k].focus(); }
    });
    el.querySelector('.cm-scope').addEventListener('valuechange', () => { if (workOpen) paint(); });
    bindComposer(main, el.querySelector('#cm-pop'), el.querySelector('.cm-compose'), page, SLASH);
    bindComposer(el.querySelector('.cm-thread textarea'), el.querySelector('#cm-tpop'), el.querySelector('.cm-thread'), null);
    /* ArrowUp in an empty main composer edits Daniel's last message in the channel */
    main.addEventListener('keydown', e => {
      const c = chanOf(page);
      if (e.key !== 'ArrowUp' || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing || main.value || !c || !el.querySelector('#cm-pop').hidden) return;
      const last = (C.msgs[c.id] || []).filter(m => m.from === 'daniel' && !m.deleted && !m.pending && !m.failed).sort(byTs).at(-1);
      if (last) { e.preventDefault(); startEdit(c, last); }
    });
    /* the hint names who the message wakes (mentions, or a DM's agent); it shows while the composer has focus or text */
    const hintSync = () => {
      /* a command line's arguments name nothing that wakes; @channel and @here wake the channel */
      const text = main.value.startsWith('/') ? '' : main.value, ids = new Set([...text.matchAll(/@([A-Za-z][\w-]*)/g)].map(m => m[1].toLowerCase())), c = chanOf(page);
      const everyone = !!c && c.kind !== 'dm' && /(^|\s)@(channel|here)\b/i.test(text);
      const who = C.agents.filter(a => ids.has(a.id.toLowerCase()) || ids.has(a.n.toLowerCase())).map(a => a.n);
      const names = who.length ? who : c && c.kind === 'dm' ? [agentName(c.agent)] : [];
      hint.textContent = everyone ? `Wakes everyone in #${c.name}` : names.length ? `Wakes ${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]}` : 'Shift+Enter for a new line';
      hint.hidden = !(document.activeElement === main || main.value.trim());
    };
    main._hint = hintSync;
    main.value = draftOf(page); autosize(main); main._sync(); hintSync();
    main.addEventListener('input', hintSync);
    main.addEventListener('focus', hintSync);
    main.addEventListener('blur', hintSync);
    find.addEventListener('input', onSearchInput);
    find.addEventListener('keydown', onSearchKey);
    el.addEventListener('click', onClick);
    el.addEventListener('submit', onSubmit);
    /* Escape returns from the Saved view to the channel, wherever focus is in the page */
    el.addEventListener('keydown', e => { if (e.key === 'Escape' && C.search && (C.search.saved || C.search.pins)) { const back = C.search.saved ? '.cm-saved' : '.cm-pins'; C.search = null; paint(); apply(); root.querySelector(back).focus(); } });
    /* an open message editor: Enter saves, Escape cancels; captured here, so the pane's own Escape does not also run */
    el.addEventListener('keydown', e => {
      if (!e.target.matches || !e.target.matches('.cm-edit textarea')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelEdit(); }
      else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); saveEdit(); }
    }, true);
    el.addEventListener('input', e => { if (C.editing && e.target.matches && e.target.matches('.cm-edit textarea')) { C.editing.text = e.target.value; autosize(e.target); } });
    /* Escape in the right pane: on a narrow canvas it closes the drawer; on a wide one it closes an open thread */
    const side = el.querySelector('.cm-side');
    side.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (narrow()) { if (!C.drawer) return; e.stopPropagation(); C.drawer = false; apply(); el.querySelector('.cm-side-toggle').focus(); return; }
      if (C.profile && !C.thread) { e.stopPropagation(); return root.querySelector('[data-profile-back]')?.click(); }
      if (!C.thread || e.target.value) return;
      e.stopPropagation(); C.thread = null; C.drawer = false; paint(); apply(); el.querySelector('.cm-compose textarea').focus();
    });
    /* a swipe right on the drawer closes it: it follows the finger, rubber-bands past its left edge, and on release closes past 40% of its width or on a flick */
    let drag = null;
    side.addEventListener('pointerdown', e => {
      if (!C.drawer || !narrow() || e.button || e.target.closest('button, input, textarea, a, select')) return;
      drag = { x: e.clientX, lx: e.clientX, lt: e.timeStamp, v: 0, o: 0, on: false, w: side.offsetWidth };
    });
    side.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.on) { if (Math.abs(dx) < 10) return; drag.on = true; side.setPointerCapture(e.pointerId); side.style.transition = 'none'; }
      drag.v = (e.clientX - drag.lx) / Math.max(1, e.timeStamp - drag.lt) * 1000; drag.lx = e.clientX; drag.lt = e.timeStamp;
      drag.o = dx < 0 ? (dx * drag.w * 0.55) / (drag.w - 0.55 * dx) : dx;
      side.style.transform = `translateX(${drag.o}px)`;
    });
    const release = e => {
      const d = drag; drag = null;
      if (!d || !d.on) return;
      const v = e.timeStamp - d.lt > 100 ? 0 : d.v, close = d.o + (v / 1000) * 0.998 / (1 - 0.998) > 0.4 * d.w;
      void side.offsetWidth;   /* flush the dragged position, so the spring starts from it */
      side.style.transition = '';
      if (close) { C.drawer = false; apply(); el.querySelector('.cm-side-toggle').focus(); }
      side.style.transform = '';
    };
    side.addEventListener('pointerup', release);
    side.addEventListener('pointercancel', release);
    el.querySelector('.cm-thread textarea').addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.target.value) return;
      e.preventDefault(); e.stopPropagation();
      C.thread = null; C.drawer = false; paint(); apply(); el.querySelector('.cm-compose textarea').focus();
    });
    document.addEventListener('keydown', onKey);
    document.addEventListener('keydown', onNav);
    const timer = setInterval(tick, 1000), offConn = H.on('conn', () => { flushQueued(); apply(); });
    apply(); paint(); refresh();   /* refresh ends by painting and then jumping, so a copied link's highlight survives the repaint */
    return () => { workCleanup?.(); workCleanup = null; workOpen = false; memoryOpen = false; offConn(); clearInterval(timer); clearTimeout(searchTimer); document.removeEventListener('keydown', onKey); document.removeEventListener('keydown', onNav); };
  }
  /* fresh shared data repaints the log for a working agent's progress; a full render would take focus and an unsent thread reply with it */
  const VIEW = { live: true, render, mount, refresh: () => { if (C.working.length) paint(); } };
  H.addViews('comms', { general: VIEW });

  H.addRows['comms-channel'] = newChannel;
  H.on('start', () => { refresh(); });
  H.on('source', ({ type } = {}) => { if (type === 'comms' || type === 'reconnect') refresh(); });
  addEventListener('pagehide', () => [...C.dels.keys()].forEach(flushDel));   /* pending deletes go out when the app closes, not on channel switches */
})();
