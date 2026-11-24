/* Settings: its own section, one page per category. Each page is one centered column: a search field, then groups of rows. Each control saves itself. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const VOICES = [['af_heart', 'Heart'], ['af_bella', 'Bella'], ['af_nicole', 'Nicole'], ['am_adam', 'Adam'], ['am_michael', 'Michael'], ['bf_emma', 'Emma (British)'], ['bm_george', 'George (British)']];
  const LEVEL = { local: 'Stays on this Mac', summary: 'Cloud sees a local summary only', cloud: 'Cloud models can read it' };
  const THEMES = [['helios', 'Dark, the flight deck'], ['luna', 'Darker, for night'], ['apollo', 'Light, for day'], ['auto', 'Follows the clock']];
  const S = { models: null, agentModels: null, voice: null, privacy: null, health: null };
  const SOURCES = { models: '/api/model-choices', agentModels: '/api/agent-models', voice: '/api/voice/settings', privacy: '/api/settings/privacy', health: '/api/health' };
  const saving = new Set();
  const motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let loading = false, attempted = false, query = '';
  const onSettings = () => H.current.section === 'settings';
  const opts = (list, on) => list.map(([v, l]) => `<option value="${esc(v)}"${v === on ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const select = (key, list, on, label) => `<select class="input" data-set="${key}" aria-label="${label}"${saving.has(key) ? ' disabled' : ''}>${opts(list, on)}</select>`;
  async function loadAll() {
    if (!H.live || loading) return;
    loading = true;
    await Promise.all(Object.entries(SOURCES).filter(([key]) => !S[key]).map(async ([key, path]) => {
      try { S[key] = await H.call('GET', path); } catch (_) { /* leave the failed section available for retry */ }
    }));
    attempted = true; loading = false;
    if (onSettings()) H.rerender();
  }
  async function save(control, kind, key, value) {
    const id = control.dataset.set;
    if (saving.has(id)) return;
    const target = kind === 'm' ? S.models.choices : S.voice, previous = target[key];
    saving.add(id); control.disabled = true; target[key] = value;
    try {
      const saved = await H.call(kind === 'm' ? 'PATCH' : 'POST', kind === 'm' ? SOURCES.models : SOURCES.voice, { [key]: value });
      target[key] = (kind === 'm' ? saved.choices : saved)[key];
      H.toast('Saved');
    } catch (error) {
      target[key] = previous;
      H.toast(error.message);
    } finally {
      saving.delete(id);
      if (onSettings()) H.rerender();
    }
  }
  const waiting = () => attempted && !loading ? h.empty('Helios couldn’t load these settings.') : h.skeletonRows(2);
  const offline = (title) => H.live ? waiting() : h.lrow(title, 'Available when connected to Helios.', '');
  function modelRows() {
    const m = S.models, am = S.agentModels;
    if (!m || !am) return offline('Which models');
    const claude = am.claude.models.map(x => [x.id, x.label]).concat(m.claude.map(x => [x, x.charAt(0).toUpperCase() + x.slice(1) + ' (latest)']));
    const codex = [['', 'Codex default']].concat(am.codex.models.map(x => [x.id, x.label]));
    const local = (role) => m.local.filter(x => x.role === role).map(x => [x.id, x.name]);
    return h.lrow('Claude model', 'Used when a chat runs on Claude.', select('m:claude', claude, m.choices.claude, 'Claude model')) +
      h.lrow('Codex model', 'Used when a chat runs on Codex.', select('m:codex', codex, m.choices.codex, 'Codex model')) +
      (local('general').length ? h.lrow('Local general model', 'Answers private questions on this Mac.', select('m:general', local('general'), m.choices.general, 'Local general model')) : '') +
      (local('coder').length ? h.lrow('Local coding model', 'Writes code on this Mac.', select('m:coder', local('coder'), m.choices.coder, 'Local coding model')) : '');
  }
  function voiceRows() {
    const v = S.voice;
    return v ? h.lrow('Voice', '', select('v:voice', VOICES, v.voice, 'Voice')) +
      h.lrow('Speaking speed', '', `<span class="num" data-speed>${v.speed}×</span><input type="range" min="0.5" max="2" step="0.1" value="${v.speed}" data-set="v:speed" aria-label="Speaking speed"${saving.has('v:speed') ? ' disabled' : ''}>`) +
      h.lrow('Talking to Helios', 'Click the mic, or hold Control.', '') : offline('Voice');
  }
  function notificationRows() {
    const push = H.notify && H.notify.canPush && H.notify.canPush();
    const notice = typeof Notification === 'undefined' ? 'unavailable' : Notification.permission;
    return h.lrow('Alerts on this device', notice === 'granted' ? 'On.' : notice === 'denied' ? 'Blocked. Turn them on in your browser or system settings.' : notice === 'unavailable' ? 'This device can’t show them.' : 'Get told when something needs you.', push ? h.button('Turn on', { size: 'sm', attrs: 'data-set-act="push"' }) : '') +
      h.lrow('Open notifications', 'Everything Helios has asked you about.', '', { href: '#/command/inbox' });
  }
  function agentRows() {
    const agents = H.data.list('agents');
    return agents.map(a => h.lrow(esc(a.n), esc(a.role || ''), '', { button: true, attrs: `data-permission-open="${esc(a.id)}"` })).join('') +
      h.lrow('Agent city', 'See every agent and what it is doing.', '', { href: '#/agents/city' });
  }
  function deviceRows() {
    return h.lrow('Add your iPhone', 'Opens Helios over Tailscale and signs in with Face ID.', `<div class="set-stack">${h.button('Add phone', { size: 'sm', attrs: 'data-pair' })}<div class="set-pair" aria-live="polite"></div></div>`) +
      (window.heliosDesktop ? '' : h.lrow('This browser', 'Signs this browser out of Helios.', h.button('Sign out', { size: 'sm', attrs: 'data-set-act="signout"' })));
  }
  function motionRow() {
    const on = !!(motion && motion.matches);
    return h.lrow('Reduce motion', `Follows your Mac’s setting: ${on ? 'on' : 'off'}`, '');
  }
  function aboutRows(hl) {
    return h.lrow('Helios version', '', `<span class="num">${esc(hl.version || 'Unknown')}</span>`) +
      h.lrow('Running since', '', hl.brainStartedAt ? esc(new Date(hl.brainStartedAt).toLocaleString()) : 'Unknown') +
      h.lrow('Data location', 'Plain files you can open in Obsidian any time.', '~/Helios/Vault');
  }
  function statusRows(hl) {
    return (hl.internet === false ? h.lrow('Offline', 'No internet connection right now.', '') : '') +
      (hl.restartNeeded ? h.lrow('Newer code is waiting', 'Restart Helios to use it.', '') : '');
  }
  /* Plain text for a bug report: health fields only, no tokens, paths beyond the vault name, or sign-in data. */
  function diagnostics(hl) {
    const line = (label, value) => `${label}: ${value}`;
    return ['Helios diagnostics',
      line('Helios version', hl.version || 'unknown'),
      line('Running since', hl.brainStartedAt || 'unknown'),
      line('Internet', hl.internet === false ? 'offline' : 'online'),
      line('Restart waiting', hl.restartNeeded ? 'yes' : 'no'),
      line('Data location', '~/Helios/Vault'),
      line('Copied', new Date().toISOString())].join('\n');
  }
  function copyDiagnostics() {
    const text = diagnostics(S.health || {});
    Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => H.toast('Diagnostics copied'), () => H.toast('Couldn’t copy diagnostics'));
  }
  function head(title, sub) {
    const retry = H.live && attempted && Object.values(S).some(value => !value) ? h.button(loading ? 'Loading…' : 'Retry loading', { attrs: `data-set-act="retry"${loading ? ' disabled' : ''}` }) : '';
    return h.pageHead(title, sub, retry + h.button('Close', { variant: 'ghost', size: 'sm', attrs: 'data-settings-close' }));
  }

  /* Search: every category's body is built, its rows are matched on title and description, and the hits keep their
     controls (same HTML, same data-set hooks). Hits are grouped under "<Category>: <Group>". */
  const needle = () => query.trim().toLowerCase();
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function highlight(row, q) {
    row.querySelectorAll('.lrow-title, .lrow-desc').forEach(node => {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      texts.forEach(t => {
        const parts = t.data.split(new RegExp(`(${escRe(q)})`, 'i'));
        if (parts.length < 3) return;
        t.replaceWith(...parts.map((part, i) => i % 2 ? Object.assign(document.createElement('mark'), { textContent: part }) : document.createTextNode(part)));
      });
    });
  }
  function searchHits(q) {
    const hits = [];
    Object.values(pages).forEach(p => {
      const tpl = document.createElement('template');
      tpl.innerHTML = p.body();
      tpl.content.querySelectorAll('.lgroup').forEach(group => {
        const title = group.querySelector('.lgroup-head h2'), sub = group.querySelector('.lgroup-head p');
        const groupHit = [title, sub].some(n => n && n.textContent.toLowerCase().includes(q));
        const rows = Array.from(group.querySelectorAll('.lrow')).filter(row => groupHit || Array.from(row.querySelectorAll('.lrow-title, .lrow-desc')).some(n => n.textContent.toLowerCase().includes(q)));
        if (!groupHit) rows.forEach(row => highlight(row, q));
        if (rows.length) hits.push({ label: `${p.title}: ${title ? title.textContent.trim() : p.title}`, rows });
      });
    });
    return hits;
  }
  function results(q) {
    const hits = searchHits(q);
    return hits.length
      ? hits.map(hit => h.group(esc(hit.label), hit.rows.map(row => row.outerHTML).join(''))).join('')
      : `<p class="set-empty">No settings match “${esc(query.trim())}”.</p>`;
  }
  const content = (key) => needle() ? results(needle()) : pages[key].body();
  const searchField = () => `<input class="input set-search" type="search" data-settings-search placeholder="Search settings" aria-label="Search settings" autocomplete="off" spellcheck="false" value="${esc(query)}">`;
  function shortcutRows() {
    const actions = H.commands.all().filter(c => c.key != null).map(c => h.lrow(esc(c.title),esc(c.group),
      `<div class="shortcut-setting"><kbd>${esc(c.shortcut || 'Unassigned')}</kbd><button type="button" class="btn sm" data-shortcut="${esc(c.id)}" aria-label="Change ${esc(c.title)} shortcut">Change</button></div>`));
    const fixed = [['Close settings','Esc'],['Search settings','Command or Control F'],['Talk to Helios','Hold Control']];
    if (window.heliosDesktop) fixed.push(['Toggle project terminal','Control `']);
    return actions.concat(fixed.map(([label,key])=>h.lrow(label,'',`<kbd>${esc(key)}</kbd>`))).join('');
  }

  function mount(el, key) {
    if (!attempted) loadAll();
    const search = el.querySelector('[data-settings-search]'), body = el.querySelector('[data-settings-body]');
    const change = (e) => {
      const c = e.target.closest('[data-set]'); if (!c) return;
      const [kind, field] = c.dataset.set.split(':'), value = c.value;
      if (kind === 'theme') window.HeliosTheme.set(value);
      else if (kind === 'p') { H.prefs.set(field, value); H.toast('Saved'); }
      else if (kind === 'm' || kind === 'v') save(c, kind, field, field === 'speed' ? Number(value) : value);
    };
    const input = (e) => {
      if (e.target.matches('[data-settings-search]')) { query = e.target.value; body.innerHTML = content(key); }
      else if (e.target.matches('[data-set="v:speed"]')) el.querySelector('[data-speed]').textContent = e.target.value + '×';
    };
    /* Esc in the field clears it; a second Esc (field already empty) closes Settings. The shell skips Esc inside inputs. */
    const keydown = (e) => {
      if (e.key !== 'Escape' || !e.target.matches('[data-settings-search]')) return;
      if (query) { e.preventDefault(); e.stopPropagation(); query = ''; search.value = ''; body.innerHTML = content(key); }
      else H.closeSettings();
    };
    const click = (e) => {
      if (e.target.closest('[data-settings-close]')) { H.closeSettings(); return; }
      const shortcut = e.target.closest('[data-shortcut]');
      if (shortcut) {
        const id = shortcut.dataset.shortcut;
        H.commands.edit(id, () => {
          body.innerHTML = content(key);
          body.querySelector('[data-shortcut="'+id+'"]')?.focus();
        });
        return;
      }
      const b = e.target.closest('[data-set-act]'); if (!b) return;
      if (b.dataset.setAct === 'signout') H.signOut();
      else if (b.dataset.setAct === 'retry') { b.disabled = true; b.textContent = 'Loading…'; loadAll(); }
      else if (b.dataset.setAct === 'diagnostics') copyDiagnostics();
      else H.notify.enablePush().then(() => H.rerender(), err => H.toast(err.message));
    };
    el.addEventListener('change', change); el.addEventListener('input', input); el.addEventListener('keydown', keydown); el.addEventListener('click', click);
  }
  const pages = {
    general: { title: 'General', sub: 'Notifications, shortcuts, and links to Usage, Plugins and Trash.', body: () =>
      h.group('Notifications', notificationRows()) +
      h.group('Keyboard shortcuts', shortcutRows(), {sub:'Changes apply on this device.'}) +
      h.group('Everything else', [['Usage', 'command', 'usage', 'Subscription limits and resets'], ['Connectors', 'connectors', 'linked', 'Linked accounts and their health'], ['Plugins', 'plugins', 'overview', 'Skills, MCP servers and tools'], ['Local models', 'command', 'models', 'Load or add models on this Mac'], ['Offline knowledge', 'command', 'knowledge', 'Libraries Helios can search'], ['Trash', 'command', 'trash', 'Restore or permanently delete']].map(([l, s, p, sub]) => h.lrow(l, sub, '', { href: `#/${s}/${p}` })).join('')) },
    appearance: { title: 'Appearance', sub: 'Theme, and whether motion follows your Mac’s setting.', body: () =>
      h.group('Display', h.lrow('Theme', 'Changes the whole app.', select('theme', THEMES.map(([id, sub]) => [id, `${window.HeliosTheme.NAMES[id]}: ${sub}`]), window.HeliosTheme.get(), 'Theme')) + motionRow()) },
    models: { title: 'Models', sub: 'Chat defaults, and the Claude, Codex and local models Helios uses.', body: () =>
      h.group('Chats', h.lrow('Default model', 'What new chats use. You can still change it in any chat.', select('p:model', H.MODELS.map(([l]) => [l, l]), H.prefs.model(), 'Default model')) +
        h.lrow('Thinking level', 'How hard Helios thinks by default.', select('p:effort', H.EFFORTS.map(([l]) => [l, l]), H.prefs.effort(), 'Thinking level'))) +
      h.group('Models', modelRows()) },
    voice: { title: 'Voice', sub: 'Voice, speaking speed, and how you talk to Helios.', body: () => h.group('Voice', voiceRows()) },
    privacy: { title: 'Privacy', sub: 'What each folder may share, and what agents may do.', body: () =>
      h.group('Folders', S.privacy ? Object.entries(S.privacy.folders).sort().map(([f, l]) => h.lrow(esc(f), '', esc(LEVEL[l] || l))).join('') : offline('Folder sharing'),
        { sub: 'What each folder may share. Local-only notes are read only by models on this Mac.' }) +
      h.group('Agents and permissions', agentRows(), { sub: 'Installs always need your approval. Finances are read-only: no agent buys, pays, moves money or trades.' }) },
    studio: { title: 'Studio', sub: 'Phone pairing, sign-in, this Helios version and diagnostics.', body: () => {
      const hl = S.health, status = hl ? statusRows(hl) : '';
      return (H.live ? h.group('Devices and sign-in', deviceRows()) : '') +
        (hl ? h.group('About Helios', aboutRows(hl), { actions: h.button('Copy diagnostics', { variant: 'ghost', size: 'sm', attrs: 'data-set-act="diagnostics"' }) }) : h.group('About Helios', offline('About Helios'))) +
        (status ? h.group('This Mac', status) : '');
    } },
  };
  function view(key) {
    const p = pages[key];
    return { live: true, render: () => head(p.title, p.sub) + '<div class="u-col">' + searchField() + '<div data-settings-body>' + content(key) + '</div></div>', mount: el => mount(el, key) };
  }
  /* ⌘F on a settings page focuses the search field instead of the browser's find. */
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || (e.key || '').toLowerCase() !== 'f' || !onSettings() || document.querySelector('dialog[open]')) return;
    const search = document.querySelector('[data-settings-search]');
    if (!search) return;
    e.preventDefault(); search.focus(); search.select();
  });
  /* Reduce motion is read from the Mac; the page follows if it changes while Settings is open. */
  if (motion && motion.addEventListener) motion.addEventListener('change', () => { if (onSettings()) H.rerender(); });
  H.signOut = async () => { try { await H.call('POST', '/api/auth/logout'); } catch (e) { /* the local session goes either way */ } H.auth.forget(); location.reload(); };
  const views = {};
  Object.keys(pages).forEach(key => { views[key] = view(key); });
  H.addViews('settings', views);
})();
