/* Settings: every preference in one column of groups. Each control saves itself. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const VOICES = [['af_heart', 'Heart'], ['af_bella', 'Bella'], ['af_nicole', 'Nicole'], ['am_adam', 'Adam'], ['am_michael', 'Michael'], ['bf_emma', 'Emma (British)'], ['bm_george', 'George (British)']];
  const LEVEL = { local: 'Stays on this Mac', summary: 'Cloud sees a local summary only', cloud: 'Cloud models can read it' };
  const THEMES = [['helios', 'Dark, the flight deck'], ['luna', 'Darker, for night'], ['apollo', 'Light, for day'], ['auto', 'Follows the clock']];
  const S = { models: null, agentModels: null, voice: null, privacy: null, health: null };
  const SOURCES = { models: '/api/model-choices', agentModels: '/api/agent-models', voice: '/api/voice/settings', privacy: '/api/settings/privacy', health: '/api/health' };
  const saving = new Set();
  let loading = false, attempted = false;
  const onSettings = () => H.current.section === 'command' && H.current.page === 'settings';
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
  function modelRows() {
    const m = S.models, am = S.agentModels;
    if (!m || !am) return H.live ? waiting() : h.lrow('Which models', 'Available when connected to Helios.', '');
    const claude = am.claude.models.map(x => [x.id, x.label]).concat(m.claude.map(x => [x, x.charAt(0).toUpperCase() + x.slice(1) + ' (latest)']));
    const codex = [['', 'Codex default']].concat(am.codex.models.map(x => [x.id, x.label]));
    const local = (role) => m.local.filter(x => x.role === role).map(x => [x.id, x.name]);
    return h.lrow('Claude model', 'Used when a chat runs on Claude.', select('m:claude', claude, m.choices.claude, 'Claude model')) +
      h.lrow('Codex model', 'Used when a chat runs on Codex.', select('m:codex', codex, m.choices.codex, 'Codex model')) +
      (local('general').length ? h.lrow('Local general model', 'Answers private questions on this Mac.', select('m:general', local('general'), m.choices.general, 'Local general model')) : '') +
      (local('coder').length ? h.lrow('Local coding model', 'Writes code on this Mac.', select('m:coder', local('coder'), m.choices.coder, 'Local coding model')) : '');
  }
  const view = { live: true,
    render() {
      const T = window.HeliosTheme, v = S.voice, hl = S.health, agents = H.data.list('agents');
      const push = H.notify && H.notify.canPush && H.notify.canPush();
      const notice = typeof Notification === 'undefined' ? 'unavailable' : Notification.permission;
      const retry = H.live && attempted && Object.values(S).some(value => !value) ? h.button(loading ? 'Loading…' : 'Retry loading', { attrs: `data-set-act="retry"${loading ? ' disabled' : ''}` }) : '';
      const groups = [
        h.group('Appearance', h.lrow('Theme', 'Changes the whole app.', select('theme', THEMES.map(([id, sub]) => [id, `${T.NAMES[id]}: ${sub}`]), T.get(), 'Theme'))),
        h.group('Chat', h.lrow('Default model', 'What new chats use. You can still change it in any chat.', select('p:model', H.MODELS.map(([l]) => [l, l]), H.prefs.model(), 'Default model')) +
          h.lrow('Thinking level', 'How hard Helios thinks by default.', select('p:effort', H.EFFORTS.map(([l]) => [l, l]), H.prefs.effort(), 'Thinking level')) + modelRows())
      ];
      if (H.live) groups.push(h.group('Voice', v ? h.lrow('Voice', '', select('v:voice', VOICES, v.voice, 'Voice')) +
        h.lrow('Speaking speed', '', `<span class="num" data-speed>${v.speed}×</span><input type="range" min="0.5" max="2" step="0.1" value="${v.speed}" data-set="v:speed" aria-label="Speaking speed"${saving.has('v:speed') ? ' disabled' : ''}>`) +
        h.lrow('Talking to Helios', 'Click the mic, or hold Control.', '') : waiting()));
      if (S.privacy) groups.push(h.group('Privacy', Object.entries(S.privacy.folders).sort().map(([f, l]) => h.lrow(esc(f), '', esc(LEVEL[l] || l))).join(''), { sub: 'What each folder may share. Local-only notes are read only by models on this Mac.' }));
      groups.push(h.group('Notifications',
        h.lrow('Alerts on this device', notice === 'granted' ? 'On.' : notice === 'denied' ? 'Blocked. Turn them on in your browser or system settings.' : notice === 'unavailable' ? 'This device can’t show them.' : 'Get told when something needs you.', push ? h.button('Turn on', { size: 'sm', attrs: 'data-set-act="push"' }) : '') +
        h.lrow('Open notifications', 'Everything Helios has asked you about.', '', { href: '#/command/inbox' })));
      groups.push(h.group('Agents and permissions', agents.map(a => h.lrow(esc(a.n), esc(a.role || ''), '', { button: true, attrs: `data-permission-open="${esc(a.id)}"` })).join('') +
        h.lrow('Agent city', 'See every agent and what it is doing.', '', { href: '#/agents/city' }),
        { sub: 'Installs always need your approval. Finances are read-only: no agent buys, pays, moves money or trades.' }));
      if (H.live) groups.push(h.group('Devices and sign-in',
        h.lrow('Add your iPhone', 'Opens Helios over Tailscale and signs in with Face ID.', `<div class="set-stack">${h.button('Add phone', { size: 'sm', attrs: 'data-pair' })}<div class="set-pair" aria-live="polite"></div></div>`) +
        (window.heliosDesktop ? '' : h.lrow('This browser', 'Signs this browser out of Helios.', h.button('Sign out', { size: 'sm', attrs: 'data-set-act="signout"' })))));
      if (H.live) groups.push(h.group('This Mac', hl ? (hl.internet === false ? h.lrow('Offline', 'No internet connection right now.', '') : '') +
        (hl.restartNeeded ? h.lrow('Newer code is waiting', 'Restart Helios to use it.', '') : '') +
        h.lrow('Helios version', '', `<span class="num">${esc(hl.version || 'Unknown')}</span>`) +
        h.lrow('Running since', '', esc(new Date(hl.brainStartedAt).toLocaleString())) +
        h.lrow('Your data', 'Plain files in ~/Helios/Vault. Open that folder in Obsidian any time.', '') : waiting()));
      groups.push(h.group('Keyboard shortcuts', [['Search everything', '⌘ K'], ['New chat', '⌘ T'], ['Close chat tab', '⌘ W'], ['Switch section', '⌘ 1 to 9'], ['Talk to Helios', 'Hold Control']].map(([l, k]) => h.lrow(l, '', `<kbd>${k}</kbd>`)).join('')));
      groups.push(h.group('Everything else', [['Usage', 'command', 'usage', 'Subscription limits and resets'], ['Connectors', 'connectors', 'linked', 'Linked accounts and their health'], ['Plugins', 'plugins', 'overview', 'Skills, MCP servers and tools'], ['Local models', 'command', 'models', 'Load or add models on this Mac'], ['Offline knowledge', 'command', 'knowledge', 'Libraries Helios can search'], ['Trash', 'command', 'trash', 'Restore or permanently delete']].map(([l, s, p, sub]) => h.lrow(l, sub, '', { href: `#/${s}/${p}` })).join('')));
      return h.pageHead('Settings', 'Changes save as you make them.', retry) + '<div class="u-col">' + groups.join('') + '</div>';
    },
    mount(el) {
      if (!attempted) loadAll();
      const change = (e) => {
        const c = e.target.closest('[data-set]'); if (!c) return;
        const [kind, key] = c.dataset.set.split(':'), value = c.value;
        if (kind === 'theme') window.HeliosTheme.set(value);
        else if (kind === 'p') { H.prefs.set(key, value); H.toast('Saved'); }
        else if (kind === 'm' || kind === 'v') save(c, kind, key, key === 'speed' ? Number(value) : value);
      };
      const input = (e) => { if (e.target.matches('[data-set="v:speed"]')) el.querySelector('[data-speed]').textContent = e.target.value + '×'; };
      const click = (e) => {
        const b = e.target.closest('[data-set-act]'); if (!b) return;
        if (b.dataset.setAct === 'signout') H.signOut();
        else if (b.dataset.setAct === 'retry') { b.disabled = true; b.textContent = 'Loading…'; loadAll(); }
        else H.notify.enablePush().then(() => H.rerender(), err => H.toast(err.message));
      };
      el.addEventListener('change', change); el.addEventListener('input', input); el.addEventListener('click', click);
    } };
  H.signOut = async () => { try { await H.call('POST', '/api/auth/logout'); } catch (e) { /* the local session goes either way */ } H.auth.forget(); location.reload(); };
  H.addViews('command', { settings: view });
})();
