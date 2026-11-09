/* Settings: every preference in one page. Each control saves itself. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const VOICES = [['af_heart', 'Heart'], ['af_bella', 'Bella'], ['af_nicole', 'Nicole'], ['am_adam', 'Adam'], ['am_michael', 'Michael'], ['bf_emma', 'Emma (British)'], ['bm_george', 'George (British)']];
  const LEVEL = { local: 'Stays on this Mac', summary: 'Cloud sees a local summary only', cloud: 'Cloud models can read it' };
  const THEMES = [['helios', 'Dark, the flight deck'], ['luna', 'Darker, for night'], ['apollo', 'Light, for day'], ['auto', 'Follows the clock']];
  const S = { models: null, agentModels: null, voice: null, privacy: null, health: null };
  const opts = (list, on) => list.map(([v, l]) => `<option value="${esc(v)}"${v === on ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const row = (label, help, control) => `<div class="set-row"><div class="set-l"><b>${label}</b>${help ? `<span>${help}</span>` : ''}</div><div class="set-c">${control}</div></div>`;
  const select = (key, list, on, label) => `<select class="input" data-set="${key}" aria-label="${label}">${opts(list, on)}</select>`;
  const panel = (title, body, foot) => h.panel(title, '', body, { status: 'none', ...(foot ? { foot } : {}) });
  const links = (rows) => '<div class="set-links">' + rows.map(([l, s, p, sub]) => `<a class="row" href="#/${s}/${p}"><span class="row-main"><span class="row-title">${l}</span><span class="row-meta">${sub}</span></span>${h.icon('chevron-right', 's16')}</a>`).join('') + '</div>';
  async function loadAll() {
    if (!H.live) return;
    const get = (p) => H.call('GET', p).catch(() => null);
    [S.models, S.agentModels, S.voice, S.privacy, S.health] = await Promise.all([get('/api/model-choices'), get('/api/agent-models'), get('/api/voice/settings'), get('/api/settings/privacy'), get('/api/health')]);
    if (H.current.page === 'settings') H.rerender();
  }
  function modelRows() {
    const m = S.models, am = S.agentModels;
    if (!m || !am) return H.live ? h.skeletonRows(2) : row('Which models', 'Available when connected to Helios.', '');
    const claude = am.claude.models.map(x => [x.id, x.label]).concat(m.claude.map(x => [x, x.charAt(0).toUpperCase() + x.slice(1) + ' (latest)']));
    const codex = [['', 'Codex default']].concat(am.codex.models.map(x => [x.id, x.label]));
    const local = (role) => m.local.filter(x => x.role === role).map(x => [x.id, x.name]);
    return row('Claude model', 'Used when a chat runs on Claude.', select('m:claude', claude, m.choices.claude, 'Claude model')) +
      row('Codex model', 'Used when a chat runs on Codex.', select('m:codex', codex, m.choices.codex, 'Codex model')) +
      (local('general').length ? row('Local general model', 'Answers private questions on this Mac.', select('m:general', local('general'), m.choices.general, 'Local general model')) : '') +
      (local('coder').length ? row('Local coding model', 'Writes code on this Mac.', select('m:coder', local('coder'), m.choices.coder, 'Local coding model')) : '');
  }
  const view = { live: true,
    render() {
      const T = window.HeliosTheme, v = S.voice, hl = S.health, agents = H.data.list('agents');
      const push = H.notify && H.notify.canPush && H.notify.canPush();
      const notice = typeof Notification === 'undefined' ? 'unavailable' : Notification.permission;
      return h.pageHead('Settings', 'Changes save as you make them.') + `<div class="set-grid">` +
        panel('Appearance', row('Theme', '', select('theme', THEMES.map(([id, sub]) => [id, `${T.NAMES[id]}: ${sub}`]), T.get(), 'Theme'))) +
        panel('Chat', row('Default model', 'What new chats use. You can still change it in any chat.', select('p:model', H.MODELS.map(([l]) => [l, l]), H.prefs.model(), 'Default model')) +
          row('Thinking level', 'How hard Helios thinks by default.', select('p:effort', H.EFFORTS.map(([l]) => [l, l]), H.prefs.effort(), 'Thinking level')) + modelRows()) +
        (H.live ? panel('Voice', v ? row('Voice', '', select('v:voice', VOICES, v.voice, 'Voice')) + row('Speaking speed', `<span class="num" data-speed>${v.speed}×</span>`, `<input type="range" min="0.5" max="2" step="0.1" value="${v.speed}" data-set="v:speed" aria-label="Speaking speed">`) + row('Talking to Helios', 'Click the mic, or hold Control.', '') : h.skeletonRows(2)) : '') +
        panel('Notifications', row('Alerts on this device', notice === 'granted' ? 'On.' : notice === 'denied' ? 'Blocked. Turn them on in your browser or system settings.' : notice === 'unavailable' ? 'This device can’t show them.' : 'Get told when something needs you.', push ? h.button('Turn on', { size: 'sm', attrs: 'data-set-act="push"' }) : '') , h.button ? '<a href="#/command/inbox">Open notifications</a>' : '') +
        panel('Agents and permissions', '<p class="set-p">Installs always need your approval. Finances are read-only: no agent buys, pays, moves money or trades.</p><div class="set-agents">' + agents.map(a => `<button type="button" class="chip" data-permission-open="${esc(a.id)}">${esc(a.n)}</button>`).join('') + '</div>', '<a href="#/agents/city">Open Agent city</a>') +
        (H.live ? panel('Devices and sign-in', '<div class="set-row"><div class="set-l"><b>Add your iPhone</b><span>It opens Helios over Tailscale and signs in with Face ID.</span></div><div class="set-c set-stack"><button type="button" class="btn sm" data-pair>Add phone</button><div class="set-pair" aria-live="polite"></div></div></div>' + (window.heliosDesktop ? '' : row('This browser', '', h.button('Sign out', { size: 'sm', attrs: 'data-set-act="signout"' })))) : '') +
        (S.privacy ? panel('Privacy', '<p class="set-p">What each folder may share. Local-only notes are read only by models on this Mac.</p><div class="set-priv">' + Object.entries(S.privacy.folders).sort().map(([f, l]) => `<div><span>${esc(f)}</span><span class="faint">${esc(LEVEL[l] || l)}</span></div>`).join('') + '</div>') : '') +
        panel('Everything else', links([['Usage', 'command', 'usage', 'Subscription limits and resets'], ['Connectors', 'connectors', 'linked', 'Linked accounts and their health'], ['Plugins', 'plugins', 'overview', 'Skills, MCP servers and tools'], ['Local models', 'command', 'models', 'Load or add models on this Mac'], ['Offline knowledge', 'command', 'knowledge', 'Libraries Helios can search'], ['Trash', 'command', 'trash', 'Restore or permanently delete']])) +
        (H.live ? panel('This Mac', hl ? row('Helios version', '', `<span class="num">${esc(hl.version || 'Unknown')}</span>`) + row('Running since', '', esc(new Date(hl.brainStartedAt).toLocaleString())) + row('Internet', '', hl.internet === false ? 'Offline' : 'Online') + row('Code', '', hl.restartNeeded ? 'Newer code is waiting. Restart Helios to use it.' : 'Up to date') + row('Your data', 'Plain files in ~/Helios/Vault. Open that folder in Obsidian any time.', '') : h.skeletonRows(3)) : '') +
        panel('Keyboard shortcuts', [['Search everything', '⌘ K'], ['New chat', '⌘ T'], ['Close chat tab', '⌘ W'], ['Switch section', '⌘ 1 to 9'], ['Talk to Helios', 'Hold Control']].map(([l, k]) => row(l, '', `<kbd>${k}</kbd>`)).join('')) + `</div>`;
    },
    mount(el) {
      if (H.live && !S.models && !S.voice) loadAll();
      const change = (e) => {
        const c = e.target.closest('[data-set]'); if (!c) return;
        const [kind, key] = c.dataset.set.split(':'), value = c.value, done = (p) => p.then(() => H.toast('Saved'), err => H.toast(err.message));
        if (kind === 'theme') window.HeliosTheme.set(value);
        else if (kind === 'p') { H.prefs.set(key, value); H.toast('Saved'); }
        else if (kind === 'm') { S.models.choices[key] = value; done(H.call('PATCH', '/api/model-choices', { [key]: value })); }
        else if (kind === 'v') { const v = key === 'speed' ? Number(value) : value; S.voice[key] = v; done(H.call('POST', '/api/voice/settings', { [key]: v })); }
      };
      const input = (e) => { if (e.target.matches('[data-set="v:speed"]')) el.querySelector('[data-speed]').textContent = e.target.value + '×'; };
      const click = (e) => { const b = e.target.closest('[data-set-act]'); if (!b) return; if (b.dataset.setAct === 'signout') H.signOut(); else H.notify.enablePush().then(() => H.rerender(), err => H.toast(err.message)); };
      el.addEventListener('change', change); el.addEventListener('input', input); el.addEventListener('click', click);
    } };
  H.signOut = async () => { try { await H.call('POST', '/api/auth/logout'); } catch (e) { /* the local session goes either way */ } H.auth.forget(); location.reload(); };
  H.addViews('command', { settings: view });
})();
