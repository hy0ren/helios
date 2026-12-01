/* Comms: Daniel talks with his agents the way a team talks in Slack. Channels and DMs are the sidebar tree.
   The page shows the open channel (or search results), a composer with @-mentions, and a right pane for a thread or the members.
   Live: GET /api/comms, /api/comms/<id>/messages and /api/comms/search; POST messages, channels and jobs/<id>/stop; PATCH and DELETE
   channels and messages. A 'comms' source event refetches. Mock (?mock=1 or file://): a built-in sample; edits stay in the page. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const h = H.h, esc = h.esc;
  const GROUP_MS = 5 * 60000, NEAR = 40, DAY = 864e5, READ_KEY = 'helios.comms.read.v1', DRAFT_KEY = 'helios.comms.drafts.v1';
  const C = { channels: [], agents: [], working: [], msgs: {}, loaded: false, inited: false, thread: null, drawer: false, stick: true,
    search: null, jump: null, unread: null, started: new Map() };
  let root = null, page = null, lastPage = null, seq = 0, searchTimer = 0, searchSeq = 0;

  /* ---------- time and identity ---------- */
  const ms = v => (typeof v === 'number' ? v : Date.parse(v));
  const dkey = v => { const d = new Date(v); return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate(); };
  const clock = v => { const t = ms(v); return isNaN(t) ? '' : new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
  const iso = v => { const t = ms(v); return isNaN(t) ? '' : new Date(t).toISOString(); };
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
    const d = drafts();
    if (text) d[key] = text; else delete d[key];
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (e) { /* no session storage: the draft lasts this view */ }
  }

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
    const i = workInfo(w), n = esc(i.name), where = inChannel && w.thread ? ` <button type="button" class="cm-work-where" data-open-thread="${esc(w.thread)}">in a thread</button>` : '';
    return `<div class="cm-work${w.sub ? ' sub' : ''}" role="status"><div class="cm-work-line"><span class="dot run" aria-hidden="true"></span>` +
      `<span class="cm-work-t">${n} is working${where}</span><time class="num cm-elapsed" data-since="${i.since}">${fmtElapsed(Date.now() - i.since)}</time>` +
      `<button type="button" class="btn btn-ghost sm" data-stop="${esc(w.job)}" aria-label="Stop ${n}">Stop</button></div>` +
      (i.prog ? `<p class="cm-work-prog">${esc(i.prog)}</p>` : '') + (kids ? `<div class="cm-work-kids">${kids}</div>` : '') + '</div>';
  }
  /* a subagent nests under its parent's row; one whose parent is not in view stands alone */
  function parentJob(w) {
    if (!w.sub) return null;
    const j = jobRow(w.job), pid = (j && j.parent) || w.parent, who = String(w.name || '').split('›')[0].trim();
    return C.working.find(p => !p.sub && (pid ? p.job === pid : p.name === who)) || null;
  }
  function workHtml(list, inChannel) {
    const under = w => { const p = parentJob(w); return !!p && list.some(x => x.job === p.job); };
    return list.filter(w => !under(w)).map(w => workRow(w, list.filter(k => under(k) && parentJob(k).job === w.job).map(k => workRow(k)).join(''), inChannel)).join('');
  }
  function repliesOf(list, id) { return list.filter(r => r.thread === id).sort(byTs); }
  const bodyHtml = m => (m.deleted ? '<div class="cm-text cm-gone">Message deleted</div>' : `<div class="cm-text" data-raw="${esc(m.text)}"></div>`);
  function actsHtml(m) {
    const mine = m.from === 'daniel' && !m.deleted, id = esc(m.id);
    const btn = (act, label, icon) => `<button type="button" class="btn btn-icon sm" data-act="${act}" data-id="${id}" aria-label="${label}" data-tip="${label}">${H.icon(icon)}</button>`;
    return `<div class="cm-acts" role="group" aria-label="Message actions">${btn('thread', 'Reply in thread', 'message')}` +
      (m.deleted ? '' : btn('copy', 'Copy text', 'copy')) + (mine ? btn('delete', 'Delete message', 'trash') : '') + '</div>';
  }
  function msgHtml(m, list) {
    const rs = repliesOf(list, m.id);
    let s = `<div class="cm-msg${m.deleted ? ' gone' : ''}" data-mid="${esc(m.id)}">${actsHtml(m)}${bodyHtml(m)}`;
    if (rs.length) s += `<button type="button" class="cm-replies" data-open-thread="${esc(m.id)}">${rs.length} ${rs.length === 1 ? 'reply' : 'replies'}, last at ${clock(rs[rs.length - 1].ts)}</button>`;
    return s + '</div>';
  }
  function flat(m) {
    const who = whoOf(m);
    return `<div class="cm-flat${who.sub ? ' sub' : ''}" data-mid="${esc(m.id)}">${actsHtml(m)}<div class="${tileOf(who, m)}" aria-hidden="true">${esc(who.ini)}</div>` +
      `<div class="cm-col"><div class="cm-meta"><b class="cm-name">${esc(who.name)}</b><time class="num" datetime="${iso(m.ts)}">${clock(m.ts)}</time></div>${bodyHtml(m)}</div></div>`;
  }
  function logHtml(c, list) {
    const tops = list.filter(m => !m.thread), work = C.working.filter(w => w.channel === c.id), u = C.unread;
    let html = '', day = null, grp = null, open = false, divided = false;
    if (!tops.length) {
      const n = agentName(c.agent);
      html = c.kind === 'dm' ? `<p class="cm-empty">Message ${esc(n)}. ${esc(n)} answers here.</p>`
        : `<div class="cm-intro"><h2>#${esc(c.name)}</h2>${c.topic ? `<p>${esc(c.topic)}</p>` : ''}<p>Mention @scout or any agent to bring them in.</p></div>`;
    }
    tops.forEach(m => {
      const k = dkey(ms(m.ts)), who = whoOf(m), key = m.from + '|' + (m.name || '');
      if (k !== day) {
        if (open) { html += '</div></div>'; open = false; }
        html += `<div class="cm-day"><span>${esc(dayLabel(m.ts))}</span></div>`; day = k; grp = null;
      }
      if (!divided && u && u.page === page && u.at != null && m.from !== 'daniel' && ms(m.ts) > u.at) {
        if (open) { html += '</div></div>'; open = false; }
        html += '<div class="cm-new" role="separator" aria-label="New messages"><span>New messages</span></div>';
        divided = true; grp = null;
      }
      if (!grp || grp.key !== key || ms(m.ts) - grp.last > GROUP_MS) {
        if (open) html += '</div></div>';
        html += `<div class="cm-grp${who.sub ? ' sub' : ''}"><div class="${tileOf(who, m)}" aria-hidden="true">${esc(who.ini)}</div>` +
          `<div class="cm-col"><div class="cm-meta"><b class="cm-name">${esc(who.name)}</b><time class="num" datetime="${iso(m.ts)}">${clock(m.ts)}</time></div>`;
        open = true;
      }
      grp = { key, last: ms(m.ts) };
      html += msgHtml(m, list);
    });
    if (open) html += '</div></div>';
    return html + workHtml(work, true);
  }
  function memberRow(a) {
    const working = isWorking(a.id), st = working ? '<span class="dot run" aria-hidden="true"></span><span class="sr-only">working</span>'
      : a.paused ? '<span class="dot off" aria-hidden="true"></span><span class="sr-only">paused</span>' : '';
    const dm = dmOf(a.id), inner = `<span class="${tileOf({ cls: 'ai' }, { from: a.id })}" aria-hidden="true">${esc(ini(a.n))}</span>` +
      `<span class="cm-mem-main"><span class="cm-mem-n">${esc(a.n)}</span><span class="cm-mem-r">${esc([a.role, a.tool].filter(Boolean).join(', '))}</span></span>` +
      `<span class="cm-mem-s">${st}</span>`;
    return dm ? `<a class="cm-member" href="#/comms/${encodeURIComponent(pageIdOf(dm))}">${inner}</a>` : `<div class="cm-member">${inner}</div>`;
  }
  /* Search hits: the match is wrapped in <mark> (arc text, set in CSS); the text is escaped first */
  function markText(text, q) {
    const s = String(text), low = s.toLowerCase(), needle = q.toLowerCase();
    let out = '', i = 0, at;
    while ((at = low.indexOf(needle, i)) >= 0) { out += esc(s.slice(i, at)) + '<mark>' + esc(s.slice(at, at + needle.length)) + '</mark>'; i = at + needle.length; }
    return out + esc(s.slice(i));
  }
  function searchHtml() {
    const { q, hits } = C.search;
    if (!hits.length) return `<p class="cm-empty">Nothing matches “${esc(q)}”.</p>`;
    const groups = new Map();
    hits.forEach(x => { if (!groups.has(x.channel)) groups.set(x.channel, []); groups.get(x.channel).push(x); });
    return `<p class="cm-hits-n">${hits.length} ${hits.length === 1 ? 'result' : 'results'}</p>` + [...groups].map(([cid, xs]) => {
      const c = C.channels.find(ch => ch.id === cid), label = c ? (c.kind === 'dm' ? agentName(c.agent) : '#' + c.name) : '#' + (xs[0].channelName || cid);
      return `<section class="cm-hits"><h2 class="cm-hits-h">${esc(label)}<span class="ro">${xs.length}</span></h2>` + xs.map(x =>
        `<button type="button" class="cm-hit" data-hit="${esc(x.id)}" data-ch="${esc(x.channel)}"${x.thread ? ` data-thread="${esc(x.thread)}"` : ''}>` +
        `<span class="cm-hit-meta"><b>${esc(nameOf(x))}</b><time class="num">${esc(dayLabel(x.ts))}, ${clock(x.ts)}</time>${x.thread ? '<span>in a thread</span>' : ''}</span>` +
        `<span class="cm-hit-t">${markText(x.text, q)}</span></button>`).join('') + '</section>';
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
      log.innerHTML = `<p class="cm-empty">${wait ? 'Loading your channels.' : 'No channel or agent by that name. Pick one on the left.'}</p>`;
      paintSide(null, []);
      return;
    }
    captureUnread(c);
    const dm = c.kind === 'dm', ag = dm ? agentOf(c.agent) : null, list = (C.msgs[c.id] || []).slice().sort(byTs);
    const name = dm ? (ag ? ag.n : c.agent) : c.name, place = dm ? `Message ${name}` : `Message #${name}`;
    title.textContent = dm ? name : '#' + name;
    topic.textContent = c.topic || (dm && ag ? [ag.role, ag.tool].filter(Boolean).join(', ') : '');
    const input = root.querySelector('.cm-compose textarea');
    input.placeholder = place; input.setAttribute('aria-label', place);
    const keep = log.scrollTop;
    log.innerHTML = C.search ? searchHtml() : logHtml(c, list);
    if (!C.search) paintMd(log);
    log.scrollTop = C.stick ? log.scrollHeight : keep;
    paintSide(c, list);
  }
  function paintSide(c, list) {
    const body = root.querySelector('.cm-side-body'), tf = root.querySelector('.cm-thread');
    const th = c && C.thread && C.thread.ch === c.id ? list.find(m => m.id === C.thread.root) : null;
    if (C.thread && !th) C.thread = null;
    if (th) {
      body.innerHTML = `<div class="cm-side-head"><h2>Thread</h2><button type="button" class="btn btn-icon" data-close-thread aria-label="Close thread">${H.icon('x')}</button></div>` +
        `<div class="cm-thread-root">${flat(th)}</div>` +
        `<div class="cm-thread-replies" role="log" aria-label="Replies">${repliesOf(list, th.id).map(flat).join('')}</div>` +
        workHtml(C.working.filter(w => w.channel === c.id && w.thread === th.id));
      paintMd(body);
      tf.hidden = false;
      tf.querySelector('textarea').placeholder = 'Reply in thread';
    } else {
      body.innerHTML = `<div class="cm-side-head"><h2>Members</h2><span class="ro">${C.agents.length}</span>` +
        `<button type="button" class="btn btn-icon cm-close-narrow" data-cm="close-drawer" aria-label="Close members">${H.icon('x')}</button></div>` +
        C.agents.map(memberRow).join('');
      tf.hidden = true;
    }
  }
  /* Markdown from H.markdown (nodes only, never HTML), then @mentions of known agents get their own span */
  function paintMd(scope) {
    scope.querySelectorAll('[data-raw]').forEach(el => {
      const raw = el.dataset.raw;
      el.replaceChildren(...(H.markdown && H.markdown.render ? H.markdown.render(raw) : [document.createTextNode(raw)]));
      mentions(el);
    });
  }
  function mentions(el) {
    const known = new Set(C.agents.flatMap(a => [a.id.toLowerCase(), a.n.toLowerCase()]));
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
  function apply() {
    if (!root) return;
    root.querySelector('.cm').classList.toggle('drawer', C.drawer);
    root.querySelector('.cm-side-toggle').setAttribute('aria-expanded', String(C.drawer));
  }

  /* ---------- composer: Enter sends, Shift+Enter a new line, @ opens the agent list ---------- */
  const autosize = ta => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
  const mention = ta => { const pos = ta.selectionStart, m = /(^|\s)@([A-Za-z0-9_-]*)$/.exec(ta.value.slice(0, pos)); return m ? { start: pos - m[2].length - 1, pos, q: m[2].toLowerCase() } : null; };
  function bindComposer(ta, pop, form, draftKey) {
    let list = [], i = 0, off = false;
    const send = form.querySelector('button[type="submit"]');
    ta._sync = () => { send.disabled = !ta.value.trim(); };
    const saved = () => { ta._sync(); if (draftKey) setDraft(draftKey, ta.value); };
    const hide = () => { list = []; pop.hidden = true; pop.innerHTML = ''; ta.setAttribute('aria-expanded', 'false'); ta.removeAttribute('aria-activedescendant'); };
    const mark = () => {
      pop.querySelectorAll('[role="option"]').forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
      ta.setAttribute('aria-activedescendant', pop.id + '-' + i);
    };
    const show = () => {
      const at = mention(ta);
      const found = at && !off ? C.agents.filter(a => !at.q || a.id.toLowerCase().startsWith(at.q) || a.n.toLowerCase().startsWith(at.q)) : [];
      if (!found.length) return hide();
      list = found; i = 0;
      pop.innerHTML = found.map((a, k) => `<button type="button" role="option" id="${pop.id}-${k}" tabindex="-1" data-pick="${esc(a.id)}">` +
        `<span class="cm-tile ai" aria-hidden="true">${esc(ini(a.n))}</span><span class="cm-pop-n">@${esc(a.id)}</span><span class="cm-pop-r">${esc(a.role || '')}</span></button>`).join('');
      pop.hidden = false; ta.setAttribute('aria-expanded', 'true'); mark();
    };
    const pick = id => {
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
  async function send(text, thread) {
    const c = chanOf(page); if (!c) return;
    C.stick = true;
    if (!H.live) {
      addMsg(c.id, { id: 'local-' + (++seq), ts: Date.now(), channel: c.id, from: 'daniel', text, thread: thread || undefined, hop: 0, level: 'local' });
      markRead(c.id); paint(); return;
    }
    try {
      const m = await H.call('POST', `/api/comms/${encodeURIComponent(c.id)}/messages`, thread ? { text, thread } : { text });
      if (m && m.id) addMsg(c.id, m);
      paint();
    } catch (e) { H.toast(e.message); }
  }
  function addMsg(cid, m) { C.msgs[cid] = (C.msgs[cid] || []).filter(x => x.id !== m.id).concat(m).sort(byTs); }
  function stopJob(job) {
    const w = C.working.find(x => x.job === job), name = w ? (w.name || agentName(w.agent)) : 'agent';
    if (!H.live) { C.working = C.working.filter(x => x.job !== job); syncTree(); paint(); H.toast(`Stopped ${name}`); return; }
    H.call('POST', `/api/comms/jobs/${encodeURIComponent(job)}/stop`).then(() => { H.toast(`Stopped ${name}`); return refresh(); }, e => H.toast(e.message));
  }

  /* ---------- message actions: reply in thread, copy, delete (Daniel's own only) ---------- */
  function msgAct(kind, id, c) {
    const m = (C.msgs[c.id] || []).find(x => x.id === id);
    if (!m) return;
    if (kind === 'thread') { C.thread = { ch: c.id, root: m.thread || m.id }; C.drawer = true; paint(); apply(); root.querySelector('.cm-thread textarea').focus(); }
    else if (kind === 'copy') {
      const ok = () => H.toast('Copied message'), no = () => H.toast('Couldn’t copy. Select the text and copy it.');
      if (navigator.clipboard) navigator.clipboard.writeText(m.text).then(ok, no); else no();
    } else if (kind === 'delete') {
      H.openDialog({ title: 'Delete message?', text: 'It stays in the thread as “Message deleted”. Replies stay.', fields: '', submit: 'Delete message',
        onSubmit() { removeMsg(c, m); return true; } });
    }
  }
  function removeMsg(c, m) {
    const done = () => { m.deleted = true; m.text = ''; paint(); H.toast('Deleted message'); };
    if (!H.live) return done();
    H.call('DELETE', `/api/comms/${encodeURIComponent(c.id)}/messages/${encodeURIComponent(m.id)}`).then(done, e => H.toast(e.message));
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
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    const f = e.target; searchSeq++; clearTimeout(searchTimer);
    if (f.value) { f.value = ''; C.search = null; paint(); } else f.blur();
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
    if (!j || !c || c.id !== j.ch) return;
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
    const items = [{ label: 'Edit topic', icon: 'pen', act: 'topic' }];
    if (c.kind === 'dm') items.push({ sep: true }, { label: 'Open in Agent city', icon: 'building', act: 'city' });
    else {
      items.push({ label: 'Rename', icon: 'pen', act: 'rename' });
      if (c.id !== 'general') items.push({ sep: true }, { label: 'Archive', icon: 'archive', act: 'archive' });
    }
    const run = { topic: editTopic, rename: renameChannel, archive: archiveChannel, city: ch => H.agents && H.agents.open(ch.agent) };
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
  function saveChannel(c, body, done) {
    if (!H.live) { Object.assign(c, body); syncTree(); paint(); H.toast(done); return; }
    H.call('PATCH', `/api/comms/channels/${encodeURIComponent(c.id)}`, body).then(() => { H.toast(done); return refresh(); }, e => H.toast(e.message));
  }

  /* ---------- the sidebar: channels, a New channel row, and direct messages ---------- */
  function itemOf(c) {
    const dm = c.kind === 'dm', w = C.working.filter(x => x.channel === c.id), node = { id: pageIdOf(c), label: dm ? agentName(c.agent) : c.name, icon: dm ? 'user' : 'comms' };
    if (dm) node.kind = 'agent';
    const n = unreadOf(c);
    if (w.length) node.badge = { text: 'working', tone: 'run', label: w.map(x => x.name || agentName(x.agent)).join(', ') + ' working' };
    else if (n) node.badge = { text: String(n), tone: 'need', label: n + ' unread' };
    return node;
  }
  function syncTree() {
    const sec = H.sections.find(s => s.id === 'comms');
    if (!sec) return;
    const chans = C.channels.filter(c => c.kind !== 'dm'), dms = C.channels.filter(c => c.kind === 'dm');
    sec.tree = [
      { group: true, label: 'Channels', items: chans.map(itemOf) },
      { add: 'comms-channel', label: 'New channel' },
      { group: true, label: 'Direct messages', items: dms.map(itemOf) }
    ];
    const first = chans.find(c => c.id === 'general') || chans[0] || dms[0];
    if (first) sec.def = pageIdOf(first);
    const views = { general: VIEW };
    C.channels.forEach(c => { views[pageIdOf(c)] = VIEW; });
    H.addViews('comms', views);
    if (H.current.section === 'comms') H.buildTree(false);
  }
  function newChannel() {
    H.openDialog({
      title: 'New channel', text: 'Channels hold talk across agents and with you. Mention an agent to put it to work.',
      fields: H.dialogField('Name', 'name', 'research', 'Lowercase, with dashes for spaces.') + H.dialogField('Topic', 'topic', 'What this channel is for'),
      submit: 'Create channel',
      onSubmit(form) {
        const name = slug(form.querySelector('[name="name"]').value), topic = form.querySelector('[name="topic"]').value.trim();
        if (!name) return 'Give the channel a name.';
        if (C.channels.some(c => c.id === name)) return `#${name} already exists.`;
        createChannel(name, topic);
        return true;
      }
    });
  }
  function createChannel(name, topic) {
    if (!H.live) {
      C.channels.push({ id: name, name, topic, kind: 'channel', count: 0, last: null }); C.msgs[name] = []; markRead(name);
      syncTree(); H.navigate('comms', name); H.toast(`Created #${name}`); return;
    }
    H.call('POST', '/api/comms/channels', { name, topic }).then(c => {
      H.toast(`Created #${(c && c.name) || name}`);
      return refresh().then(() => H.navigate('comms', (c && c.id) || name));
    }, e => H.toast(e.message));
  }

  /* ---------- events on the page (delegated; the page is rebuilt on each navigation) ---------- */
  function onClick(e) {
    const t = e.target, c = chanOf(page);
    const act = t.closest('[data-act]');
    if (act && c) return msgAct(act.dataset.act, act.dataset.id, c);
    const hit = t.closest('[data-hit]');
    if (hit) return openHit(hit.dataset.hit, hit.dataset.ch, hit.dataset.thread);
    if (t.closest('[data-cm="more"]') && c) return headMenu(t.closest('[data-cm="more"]'));
    const open = t.closest('[data-open-thread]');
    if (open && c) { C.thread = { ch: c.id, root: open.dataset.openThread }; C.drawer = true; paint(); apply(); root.querySelector('.cm-thread textarea').focus(); return; }
    if (t.closest('[data-close-thread]')) { C.thread = null; C.drawer = false; paint(); apply(); return; }
    if (t.closest('[data-cm="close-drawer"]')) { C.drawer = false; apply(); return; }
    if (t.closest('[data-cm="side"]')) { C.drawer = !C.drawer; apply(); return; }
    const stop = t.closest('[data-stop]');
    if (stop) stopJob(stop.dataset.stop);
  }
  function onSubmit(e) {
    const f = e.target;
    if (!f.matches || !f.matches('form[data-cm]')) return;
    e.preventDefault();
    const ta = f.querySelector('textarea'), text = ta.value.trim();
    if (!text) return;
    ta.value = ''; autosize(ta); if (ta._hide) ta._hide(); if (ta._sync) ta._sync();
    if (f.dataset.cm === 'compose') setDraft(page, '');
    send(text, f.dataset.cm === 'thread' && C.thread ? C.thread.root : null);
    ta.focus();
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
      try { o = await H.call('GET', '/api/comms'); } catch (e) { return; }
      if (gen !== refreshGen) return;
      C.channels = o.channels || []; C.agents = o.agents || []; C.working = o.working || []; C.loaded = true;
      const open = chanOf(page);
      if (open) captureUnread(open);
      await Promise.all(C.channels.map(async c => {
        ensureSeen(c);
        if (c !== open && !(c.last && ms(c.last.ts) > seen(c.id))) return;   /* only what is open or has something new */
        try {
          const list = (await H.call('GET', `/api/comms/${encodeURIComponent(c.id)}/messages`)).slice().sort(byTs);
          if (gen === refreshGen) C.msgs[c.id] = list;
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
      { id: 'scout', n: 'Scout', role: 'Market research', tool: 'Claude Code', paused: false },
      { id: 'ledger', n: 'Ledger', role: 'Suppliers and unit costs', tool: 'Codex', paused: false },
      { id: 'builder', n: 'Builder', role: 'Portfolio and booking site', tool: 'Claude Code', paused: false },
      { id: 'herald', n: 'Herald', role: 'Morning briefing', tool: 'Claude Code', paused: false }
    ];
    C.channels = [
      { id: 'general', name: 'general', topic: 'The VYCE / Solace line and the photography business. Ask the team here.', kind: 'channel' },
      { id: 'dm-scout', kind: 'dm', agent: 'scout' }, { id: 'dm-ledger', kind: 'dm', agent: 'ledger' },
      { id: 'dm-builder', kind: 'dm', agent: 'builder' }, { id: 'dm-herald', kind: 'dm', agent: 'herald' }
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
      'dm-herald': [M('h1', 'dm-herald', 'herald', 420, 'Morning briefing is ready. Two emails need replies and three events are this week.')]
    };
    C.channels.forEach(c => { const l = (C.msgs[c.id] || []).sort(byTs); c.count = l.length; c.last = l.length ? l[l.length - 1] : null; });
    C.working = [
      { job: 'job-scout-7', agent: 'scout', name: 'Scout', channel: 'general', thread: null, sub: false, prog: 'Shorts pass: 4 of 9 brands priced', started: at(14) },
      { job: 'job-scout-7-r', agent: 'scout', name: SUB, channel: 'general', thread: null, sub: true, parent: 'job-scout-7', prog: 'Reading the size charts of six brands', started: at(3) }
    ];
    C.loaded = true;
    if (seen('general') == null) markRead('general', at(90));
    if (seen('dm-scout') == null) markRead('dm-scout', at(175));
  }

  /* ---------- the view ---------- */
  function render() {
    return `<div class="cm" id="cm">` +
      `<section class="cm-main" aria-labelledby="cm-title"><header class="cm-head"><div class="cm-id"><h1 class="cm-title" id="cm-title"></h1><p class="cm-topic"></p></div>` +
      `<div class="cm-tools"><input type="search" class="input cm-find" placeholder="Search" aria-label="Search Comms" autocomplete="off" data-tip="Search" data-keys="/">` +
      `<button type="button" class="btn btn-icon cm-more" data-cm="more" aria-label="Channel actions" aria-haspopup="menu" data-tip="Channel actions">${H.icon('more')}</button>` +
      `<button type="button" class="btn btn-ghost sm cm-side-toggle" data-cm="side" aria-controls="cm-side" aria-expanded="false">Members</button></div></header>` +
      `<div class="cm-log" role="log" aria-label="Messages" tabindex="-1"></div>` +
      `<form class="cm-compose" data-cm="compose"><div class="cm-box"><div class="cm-pop" id="cm-pop" role="listbox" aria-label="Agents" hidden></div>` +
      `<textarea class="cm-input" rows="1" placeholder="Message" aria-label="Message" aria-autocomplete="list" aria-controls="cm-pop" aria-expanded="false"></textarea></div>` +
      `<button type="submit" class="btn btn-primary cm-send">Send</button></form>` +
      `<p class="cm-hint" hidden>Shift+Enter for a new line</p></section>` +
      `<aside class="cm-side" id="cm-side" aria-label="Thread and members"><div class="cm-side-body"></div>` +
      `<form class="cm-thread" data-cm="thread" hidden><div class="cm-box"><div class="cm-pop" id="cm-tpop" role="listbox" aria-label="Agents" hidden></div>` +
      `<textarea class="cm-input" rows="1" placeholder="Reply in thread" aria-label="Reply in thread" aria-autocomplete="list" aria-controls="cm-tpop" aria-expanded="false"></textarea></div>` +
      `<button type="submit" class="btn cm-send">Reply</button></form></aside></div>`;
  }
  function mount(el, ctx) {
    root = el; page = ctx.page;
    ensure();
    if (lastPage !== page) {
      lastPage = page; C.thread = null; C.drawer = false; C.stick = true; C.search = null; C.unread = null; searchSeq++;
      const c = chanOf(page);
      if (C.jump && (!c || C.jump.ch !== c.id)) C.jump = null;
    }
    const log = el.querySelector('.cm-log'), main = el.querySelector('.cm-compose textarea'), find = el.querySelector('.cm-find'), hint = el.querySelector('.cm-hint');
    log.addEventListener('scroll', () => { C.stick = log.scrollHeight - log.scrollTop - log.clientHeight < NEAR; });
    bindComposer(main, el.querySelector('#cm-pop'), el.querySelector('.cm-compose'), page);
    bindComposer(el.querySelector('.cm-thread textarea'), el.querySelector('#cm-tpop'), el.querySelector('.cm-thread'), null);
    main.value = draftOf(page); autosize(main); main._sync();
    main.addEventListener('focus', () => { hint.hidden = false; });
    main.addEventListener('blur', () => { hint.hidden = true; });
    find.addEventListener('input', onSearchInput);
    find.addEventListener('keydown', onSearchKey);
    el.addEventListener('click', onClick);
    el.addEventListener('submit', onSubmit);
    el.querySelector('.cm-side').addEventListener('keydown', e => {
      if (e.key === 'Escape' && C.drawer) { e.stopPropagation(); C.drawer = false; apply(); el.querySelector('.cm-side-toggle').focus(); }
    });
    document.addEventListener('keydown', onKey);
    const timer = setInterval(tick, 1000);
    apply(); paint(); applyJump(); refresh();
    return () => { clearInterval(timer); clearTimeout(searchTimer); document.removeEventListener('keydown', onKey); };
  }
  const VIEW = { live: true, render, mount };
  H.addViews('comms', { general: VIEW });

  H.addRows['comms-channel'] = newChannel;
  H.on('start', () => { refresh(); });
  H.on('source', ({ type } = {}) => { if (type === 'comms' || type === 'reconnect') refresh(); });
})();
