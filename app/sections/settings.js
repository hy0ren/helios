/* Settings: its own section, one page per category. Each page is one centered column: a search field, then groups of rows. Each control saves itself. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const VOICES = [['af_heart', 'Heart'], ['af_bella', 'Bella'], ['af_nicole', 'Nicole'], ['am_adam', 'Adam'], ['am_michael', 'Michael'], ['bf_emma', 'Emma (British)'], ['bm_george', 'George (British)']];
  const LEVEL = { local: 'Stays on this Mac', summary: 'Cloud sees a local summary only', cloud: 'Cloud models can read it' };
  const THEMES = window.HeliosTheme.options;
  const S = { models: null, agentModels: null, voice: null, privacy: null, health: null, instructions: null, keys: null, remote: null, tokens: null, devices: null, passkeys: null };
  const SOURCES = { models: '/api/model-choices', agentModels: '/api/agent-models', voice: '/api/voice/settings', privacy: '/api/settings/privacy', health: '/api/health',
    instructions: '/api/settings/instructions', keys: '/api/settings/keys', remote: '/api/settings/remote', tokens: '/api/ingest-tokens', devices: '/api/devices', passkeys: '/api/passkeys' };
  const INSTRUCTIONS_MAX = 8000;
  let draft = null, from = '', clash = null;   // unsaved instructions survive re-renders, with the text they started from and the newer text if a save was refused
  let minted = null;  // a new token, shown once until Done
  const saving = new Set(), scrolls = {};
  const motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let loading = false, attempted = false, query = '';
  const onSettings = () => H.current.section === 'settings';
  /* a saved choice that has left the list still shows as the choice, never as the first option */
  const opts = (list, on) => (on && !list.some(([v]) => v === on) ? [[on, on], ...list] : list).map(([v, l]) => `<option value="${esc(v)}"${v === on ? ' selected' : ''}>${esc(l)}</option>`).join('');
  /* A few short choices: a segmented control, like Claude Code's. Same data-set hook as a select; the button carries the value. */
  const seg = (key, list, on, label) => `<div class="seg" role="group" aria-label="${label}">${list.map(([v, l, tip]) => `<button type="button" data-set="${key}" data-value="${esc(v)}" aria-pressed="${v === on}"${tip ? ` title="${esc(tip)}"` : ''}>${esc(l)}</button>`).join('')}</div>`;
  /* the theme picker shows each theme as a small window in its own colours, like macOS Appearance. Still a .seg, so the same click hook saves it */
  const thumb = t => `<span class="set-thumb" data-t="${t}"><i class="s"></i><i class="c"></i><i class="l"></i><b></b></span>`;
  const themes = () => { const on = window.HeliosTheme.get();
    return `<div class="seg set-themes" role="group" aria-label="Theme">${THEMES.map(([id, tip]) => `<button type="button" data-set="theme" data-value="${id}" aria-pressed="${id === on}" title="${esc(tip)}">` +
      (id === 'auto' ? `<span class="set-thumb split">${thumb('helios')}${thumb('apollo')}</span>` : thumb(id)) + `<span>${esc(window.HeliosTheme.NAMES[id])}</span></button>`).join('')}</div>`; };
  const toggle = (key, on, label) => `<ui-switch class="set-pref-switch" data-set="${key}" aria-label="${label}"${on ? ' default-checked' : ''}${saving.has(key) ? ' disabled' : ''}><ui-switch-thumb></ui-switch-thumb></ui-switch>`;
  const preferenceSwitch = (key,label) => `<ui-switch class="set-pref-switch" data-pref="${key}" aria-label="${esc(label)}"${H.prefs.flag(key) ? ' default-checked' : ''}><ui-switch-thumb></ui-switch-thumb></ui-switch>`;
  const select = (key, list, on, label) => `<select class="input" data-set="${key}" aria-label="${label}"${saving.has(key) ? ' disabled' : ''}>${opts(list, on)}</select>`;
  async function loadAll(refreshModels = false) {
    if (!H.live || loading) return;
    loading = true;
    await Promise.all(Object.entries(SOURCES).filter(([key]) => !S[key] || (refreshModels && key === 'models')).map(async ([key, path]) => {
      try { S[key] = await H.call('GET', path); } catch (_) { /* leave the failed section available for retry */ }
    }));
    attempted = true; loading = false;
    if (onSettings()) H.rerender();
  }
  async function save(control, kind, key, value) {
    const id = control.dataset.set;
    if (saving.has(id)) return;
    const target = () => kind === 'm' ? S.models.choices : S.voice;
    const previous = target()[key];
    saving.add(id); control.disabled = true; target()[key] = value;
    try {
      const saved = await H.call(kind === 'm' ? 'PATCH' : 'POST', kind === 'm' ? SOURCES.models : SOURCES.voice, { [key]: value });
      target()[key] = (kind === 'm' ? saved.choices : saved)[key];
      if (kind === 'm') await H.refreshModelCaps?.();
      H.toast('Saved');
    } catch (error) {
      target()[key] = previous;
      H.toast(error.message);
    } finally {
      saving.delete(id);
      if (onSettings()) H.rerender();
    }
  }
  const waiting = () => attempted && !loading ? h.empty('Helios couldn’t load these settings.') : h.skeletonRows(2);
  const offline = () => H.live ? waiting() : '<p class="set-empty">Available when connected to Helios.</p>';
  function modelRows() {
    const m = S.models, am = S.agentModels;
    if (!m || !am) return offline();
    const claude = am.claude.models.map(x => [x.id, x.label]).concat(m.claude.map(x => [x, x.charAt(0).toUpperCase() + x.slice(1) + ' (latest)']));
    const codex = [['', 'Codex default']].concat(am.codex.models.map(x => [x.id, x.label]));
    const local = (role) => m.local.filter(x => x.role === role).map(x => [x.id, x.name]);
    return h.lrow('Claude model', 'Used when a chat runs on Claude.', select('m:claude', claude, m.choices.claude, 'Claude model')) +
      h.lrow('Codex model', 'Used when a chat runs on Codex.', select('m:codex', codex, m.choices.codex, 'Codex model')) +
      (local('general').length ? h.lrow('Local model', 'Used for general tasks on this Mac.', select('m:general', local('general'), m.choices.general, 'Local model')) : '') +
      (local('coder').length ? h.lrow('Local coder model', 'Used for local coding tasks.', select('m:coder', local('coder'), m.choices.coder, 'Local coder model')) : '');
  }
  function voiceRows() {
    const v = S.voice;
    return v ? h.lrow('Voice', '', select('v:voice', VOICES, v.voice, 'Voice')) +
      h.lrow('Speaking speed', '', `<span class="num" data-speed>${v.speed}×</span><input type="range" min="0.5" max="2" step="0.1" value="${v.speed}" data-set="v:speed" aria-label="Speaking speed"${saving.has('v:speed') ? ' disabled' : ''}>`) +
      (v.listenerEnabled || v.wakeWord ? h.lrow('Studio wake word', 'Listen for “Helios” on the Studio mic. Replies play on its speakers.',
        toggle('v:wakeWord', v.wakeWord, 'Studio wake word')) : '') +
      h.lrow('Talking to Helios', 'Click the mic, or hold Control.', '') : offline();
  }
  function notificationRows() {
    const push = H.notify && H.notify.canPush && H.notify.canPush();
    const notice = typeof Notification === 'undefined' ? 'unavailable' : Notification.permission;
    return h.lrow('Alerts on this device', notice === 'granted' ? 'On.' : notice === 'denied' ? 'Blocked. Turn them on in your browser or system settings.' : notice === 'unavailable' ? 'This device can’t show them.' : 'Get told when something needs you.', push ? h.button('Turn on', { size: 'sm', attrs: 'data-set-act="push"' }) : `<span class="pill${notice === 'granted' ? '' : notice === 'denied' ? ' warn' : ' sched'}">${notice === 'granted' ? 'On' : notice === 'denied' ? 'Blocked' : notice === 'unavailable' ? 'Unavailable' : 'Off'}</span>`) +
      h.lrow('Open notifications', 'Everything Helios has asked you about.', '', { href: '#/command/inbox' });
  }
  function agentRows() {
    const agents = H.data.list('agents');
    return agents.map(a => h.lrow(esc(a.n), esc(a.role || ''), '', { button: true, attrs: `data-permission-open="${esc(a.id)}"` })).join('') +
      h.lrow('Agent city', 'See every agent and what it is doing.', '', { href: '#/agents/city' });
  }
  function deviceRows() {
    const phone = S.remote ? S.remote.phone : undefined;
    return (S.remote ? h.lrow('Phone access', phone ? `On at ${esc(phone)}, through Tailscale and only for your own login.` : 'Not set up on this Mac yet. It’s turned on when Helios is installed with a Tailscale address.',
        `<span class="pill${phone ? '' : ' sched'}">${phone ? 'On' : 'Off'}</span>`) : '') +
      h.lrow('Add your iPhone', phone === null ? 'Turn on phone access first.' : 'Makes a one-time link, good for 10 minutes. Open it on your phone and sign in with Face ID.', `<div class="set-stack">${h.button('Add phone', { size: 'sm', attrs: `data-pair${phone === null ? ' disabled' : ''}` })}<div class="set-pair" aria-live="polite"></div></div>`) +
      '';
  }
  const shortDate = (iso) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  /* Signed-in browsers and phones. The desktop app isn't a session: it signs in as your macOS user through the socket. */
  function deviceListRows() {
    if (!S.devices) return offline();
    const app = window.heliosDesktop ? h.lrow('Helios app on this Mac', 'Signed in with your macOS account. Quit the app to sign it out.', '<span class="pill">This device</span>') : '';
    return app + (S.devices.length ? S.devices.map(d => h.lrow(esc(d.label),
      [d.phone ? 'Over Tailscale' : 'On this Mac', d.created ? 'signed in ' + shortDate(d.created) : 'signed in before Nov 27, 2026', 'stays signed in until ' + shortDate(d.expires)].join(', ').replace(/^./, c => c.toUpperCase()),
      d.current ? `<span class="pill">This device</span>${h.button('Sign out', { size: 'sm', attrs: 'data-set-act="signout"' })}`
        : h.button('Sign out', { variant: 'ghost', size: 'sm', attrs: `data-device-out="${esc(d.id)}" data-device-label="${esc(d.label)}"` }))).join('')
      : (app ? '' : '<p class="set-empty">No browsers or phones are signed in.</p>'));
  }
  /* Passkeys by name. The last one for this Mac can't be removed: Helios would reopen first-time setup. */
  function passkeyRows() {
    if (!S.passkeys) return offline();
    const onMac = S.passkeys.filter(k => !k.phone).length;
    return S.passkeys.length ? S.passkeys.map(k => {
      const last = !k.phone && onMac === 1;
      const desc = [k.phone ? 'For your phone over Tailscale' : 'For this Mac', k.created ? 'added ' + shortDate(k.created) : 'added before Nov 29, 2026', k.used ? 'last used ' + shortDate(k.used) : ''].filter(Boolean).join(', ') +
        (last ? '. Your only passkey for this Mac, so it can’t be removed.' : '');
      return h.lrow(esc(k.name), desc, (k.current ? '<span class="pill">Signed in with this</span>' : '') +
        h.button('Rename', { variant: 'ghost', size: 'sm', attrs: `data-passkey-rename="${esc(k.id)}"` }) +
        (last ? '' : h.button('Remove', { variant: 'danger', size: 'sm', attrs: `data-passkey-remove="${esc(k.id)}"` })));
    }).join('') : '<p class="set-empty">No passkeys yet.</p>';
  }
  /* Custom instructions: one text, saved to System/Instructions.md, added to every chat reply. */
  function instructionsBlock() {
    if (!S.instructions) return offline();
    const saved = S.instructions.text || '', text = draft ?? saved;
    return `<div class="set-text"><textarea class="input" data-instructions rows="9" maxlength="${INSTRUCTIONS_MAX}" aria-label="Custom instructions" placeholder="For example: Call me Daniel. Keep answers short and skip the preamble. I work in Python and TypeScript.">${esc(text)}</textarea>` +
      `<div class="set-text-foot"><span class="num" data-instructions-count>${text.length.toLocaleString()} / ${INSTRUCTIONS_MAX.toLocaleString()}</span>${h.button('History', { variant: 'ghost', size: 'sm', attrs: 'data-set-act="instructions-history"' })}${h.button('Save', { variant: 'primary', size: 'sm', attrs: `data-set-act="instructions"${text.trim() === saved.trim() ? ' disabled' : ''}` })}</div></div>`;
  }
  /* Keys: names and whether each is set, grouped by what they're for. Values never reach the app. */
  function keyGroups() {
    if (!S.keys) return h.group('API keys', offline());
    const areas = new Map();
    S.keys.keys.forEach(k => { if (!areas.has(k.area)) areas.set(k.area, []); areas.get(k.area).push(k); });
    const state = (on) => `<span class="pill${on ? '' : ' sched'}">${on ? 'Set' : 'Not set'}</span>`;
    return [...areas].map(([area, keys], i) => h.group(esc(area), keys.map(k => h.lrow(esc(k.what), `<code>${esc(k.name)}</code>`, state(k.set))).join(''),
        i ? {} : { sub: `${S.keys.keys.filter(k => k.set).length} of ${S.keys.keys.length} set. Values stay on this Mac and are never shown here. To add or change a key, edit the .env file in the Helios folder.` })).join('') +
      (S.keys.other.length ? h.group('Other keys', S.keys.other.map(n => h.lrow(`<code>${esc(n)}</code>`, n.startsWith('PLAID_') ? 'A linked bank' : n.startsWith('MCP_') ? 'An MCP server' : '', state(true))).join('')) : '');
  }
  function tokenRows() {
    if (!S.tokens) return offline();
    const host = S.remote && S.remote.phone;
    const fresh = minted ? `<div class="set-minted" role="status"><p class="set-hint">Copy this token now. Helios shows it only once.</p>` +
      `<label class="set-link">Health import token<input class="input" readonly value="${esc(minted.token)}" data-minted></label>` +
      `<p class="set-hint">In the Shortcut, send health data to ${host ? `<code>https://${esc(host)}/api/ingest/health</code>` : 'Helios’s phone address (set up phone access first)'} with the header <code>Authorization: Bearer</code> and this token.</p>` +
      `<div class="set-minted-actions">${h.button('Copy token', { size: 'sm', attrs: 'data-set-act="token-copy"' })}${h.button('Done', { variant: 'ghost', size: 'sm', attrs: 'data-set-act="token-done"' })}</div></div>` : '';
    return fresh + (S.tokens.length ? S.tokens.map(t => h.lrow('Health import token', `Made ${esc(new Date(t.created).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }))}. Lets a Shortcut on your phone send health data.`,
      h.button('Revoke', { variant: 'danger', size: 'sm', attrs: `data-token-revoke="${esc(t.id)}"` }))).join('') : '<p class="set-empty">No tokens. A token lets a Shortcut on your phone send health data to Helios.</p>');
  }
  /* Connected accounts, from the Connectors collection (live or sample): status, last sync, Sync now. */
  function accountRows() {
    const list = H.data.list('connectors');
    if (!list.length) return '<p class="set-empty">No accounts yet. Connect Gmail, Calendar and more from Connectors.</p>';
    return list.map(c => {
      const bad = !!c.need || (c.err || []).slice(-1)[0] > 0;
      const sync = h.syncedAt(c.last);
      const desc = c.need ? esc(c.need) : [c.what, sync ? (sync === 'Live' ? 'Live' : 'Synced ' + sync) : ''].filter(Boolean).map(esc).join('. ');
      return h.lrow(esc(c.name), desc, `<span class="pill${bad ? ' warn' : ''}">${bad ? 'Needs attention' : 'Connected'}</span>` +
        (H.live ? h.button('Sync now', { variant: 'ghost', size: 'sm', attrs: `data-sync="${esc(c.id)}"` }) : ''));
    }).join('');
  }
  function motionRow() {
    const on = !!(motion && motion.matches);
    return h.lrow('Reduce motion', `Follows your Mac’s setting: ${on ? 'on' : 'off'}`, '');
  }
  let updates = 'Checking for updates…';   // the last answer, so a redraw doesn't flash
  async function updateState(el) {
    let next;
    try {
      const [report, mac] = await Promise.all([H.call('GET', '/api/releases'), window.heliosDesktop?.releaseInfo?.()]);
      next = H.releaseChanges(report,mac).length || mac?.canUpdate ? 'Update available' : 'No updates waiting';
    } catch { next = 'Could not check for updates'; }
    updates = next;
    const out = el.querySelector('[data-update-state]');
    if (out && out.textContent !== next) out.textContent = next;
  }
  function aboutRows(hl) {
    const identity = hl.build?.number ? 'Release #'+hl.build.number : hl.build ? 'Development after release #'+hl.build.latest : 'Check versions on this Mac';
    return h.lrow('Releases and updates', esc(identity) + '. <span data-update-state role="status">'+updates+'</span>',
      h.button('About Helios',{size:'sm',attrs:'data-set-act="releases"'})) +
      h.lrow('Helios version', '', `<span class="num">${esc(hl.version || 'Unknown')}</span>`) +
      h.lrow('Build identity', 'Running brain source', esc(hl.build?.source?.slice(0,12) || 'Unknown')) +
      h.lrow('Source revision', '', esc(hl.build?.revision?.slice(0,12) || 'Unknown')) +
      h.lrow('Running since', '', hl.brainStartedAt ? esc(new Date(hl.brainStartedAt).toLocaleString()) : 'Unknown') +
      h.lrow('Data location', 'Plain files you can open in Obsidian any time.', '~/Helios/Vault');
  }
  const gb = (n) => (n / 2 ** 30).toFixed(n >= 100 * 2 ** 30 ? 0 : 1) + ' GB';
  const since = (s) => { const d = Math.floor(s / 86400), hrs = Math.floor(s % 86400 / 3600); return d ? `${d} day${d === 1 ? '' : 's'}, ${hrs} h` : `${hrs} h ${Math.floor(s % 3600 / 60)} min`; };
  function statusRows(hl) {
    const st = hl.studio, backup = hl.backup;
    const label = { ok: 'Backup verified', running: 'Backup in progress', failed: 'Backup failed', overdue: 'Backup overdue', unknown: 'No backup recorded' };
    const issue = ['failed', 'overdue'].includes(backup?.state);
    return (st ? h.lrow('Memory', '', `<span class="num">${gb(st.memUsed)} of ${gb(st.memTotal)}</span>`) +
      h.lrow('Storage', '', `<span class="num">${gb(st.diskUsed)} of ${gb(st.diskTotal)}</span>`) +
      h.lrow('Mac up for', '', `<span class="num">${since(st.uptime)}</span>`) : '') +
      (backup ? h.lrow(label[backup.state] || label.unknown, backup.at ? esc(new Date(backup.at).toLocaleString()) : 'Waiting for the nightly backup.',
        issue ? '<span class="pill warn">Check backup.log</span>' : '') : '') +
      (hl.internet === false ? h.lrow('Offline', 'No internet connection right now.', '') : '') +
      (hl.restarts?.kind === 'crash' ? h.lrow('Brain crashed and restarted', esc(`${new Date(hl.restarts.at).toLocaleString()}${hl.restarts.detail ? `: ${hl.restarts.detail}` : ''}`),
        `<span class="pill warn" data-crashes>${hl.restarts.crashes24h} in the last day</span>`) : '') +
      (hl.restartNeeded ? h.lrow('Newer code is waiting', 'Restart Helios to use it.', '') : '');
  }
  /* Plain text for a bug report: health fields only, no tokens, paths beyond the vault name, or sign-in data. */
  function diagnostics(hl) {
    const line = (label, value) => `${label}: ${value}`;
    return ['Helios diagnostics',
      line('Helios version', hl.version || 'unknown'),
      line('Release', hl.build?.number || 'development'),
      line('Build identity', hl.build?.source || 'unknown'),
      line('Source', hl.build?.revision?.slice(0,12) || 'unknown'),
      line('Uncommitted changes', hl.build?.dirty ?? 'unknown'),
      line('UI build', H.build?.components?.ui?.slice(0,12) || 'unknown'),
      line('Brain build', hl.build?.components?.brain?.slice(0,12) || 'unknown'),
      line('Running since', hl.brainStartedAt || 'unknown'),
      line('Internet', hl.internet === false ? 'offline' : 'online'),
      line('Restart waiting', hl.restartNeeded ? 'yes' : 'no'),
      line('Backup', hl.backup ? [hl.backup.state, hl.backup.at].filter(Boolean).join(' ') : 'unknown'),
      line('Last start', hl.restarts ? `${hl.restarts.kind} at ${hl.restarts.at}${hl.restarts.crashes24h ? `, ${hl.restarts.crashes24h} crash(es) in 24 h` : ''}` : 'unknown'),
      line('Data location', '~/Helios/Vault'),
      line('Copied', new Date().toISOString())].join('\n');
  }
  async function saveInstructions(b) {
    const area = document.querySelector('[data-instructions]'); if (!area) return;
    b.disabled = true; b.textContent = 'Saving…';
    try { S.instructions = await H.call('POST', SOURCES.instructions, { text: area.value, was: draft === null ? S.instructions.text : from }); draft = clash = null; H.toast(S.instructions.text ? 'Saved instructions' : 'Cleared instructions'); }
    catch (err) {
      if (err.now) { draft = area.value; S.instructions = err.now; from = err.now.text; clash = { label: 'Instructions', text: from }; }
      else H.toast(err.message);
    }
    finally { if (onSettings()) H.rerender(); }
  }
  /* Desktop: Electron's main process asks in a native dialog, then mints. Browser: a passkey step-up first. */
  async function newToken(b) {
    b.disabled = true;
    try {
      let r;
      if (window.heliosDesktop && window.heliosDesktop.ingestToken) { r = await window.heliosDesktop.ingestToken(); if (!r.ok) { if (!r.cancelled) throw new Error(r.error); return; } }
      else r = await H.call('POST', SOURCES.tokens, { scope: 'health' }, { 'X-Helios-StepUp': await H.auth.stepUp() });
      minted = { token: r.token };
      S.tokens = await H.call('GET', SOURCES.tokens);
      H.toast('Made a health import token');
    } catch (err) { H.toast(err && err.name === 'NotAllowedError' ? 'The passkey check was cancelled. No token was made.' : (err && err.message) || 'Couldn’t make a token'); }
    finally { if (onSettings()) H.rerender(); }
  }
  /* Desktop: the app has no session, so "others" is every browser and phone; say so, and ask either way. */
  function confirmSignOutAll() {
    const n = S.devices.filter(d => !d.current).length, all = !!window.heliosDesktop;
    H.openDialog({ title: all ? 'Sign out all browsers and phones?' : 'Sign out all other devices?',
      text: `${n} device${n === 1 ? '' : 's'} will need your passkey to sign in again.${all ? ' The Helios app on this Mac stays signed in.' : ' This one stays signed in.'}`, fields: '', submit: 'Sign out',
      onSubmit() {
        H.call('POST', '/api/devices/others', {}).then(r => { S.devices = S.devices.filter(d => d.current); H.toast(`Signed out ${r.signedOut} device${r.signedOut === 1 ? '' : 's'}`); }, err => H.toast(err.message)).finally(() => { if (onSettings()) H.rerender(); });
        return true;
      } });
  }
  const passkey = (id) => (S.passkeys || []).find(k => k.id === id);
  const refreshPasskeys = async () => { S.passkeys = await H.call('GET', SOURCES.passkeys); S.devices = await H.call('GET', SOURCES.devices).catch(() => S.devices); };
  function renamePasskey(id) {
    const k = passkey(id); if (!k) return;
    H.openDialog({ title: 'Rename passkey', fields: H.dialogField('Name', 'name', 'Work Mac', 'Shown only here, to tell your passkeys apart.', k.name), submit: 'Rename',
      onSubmit(form) {
        const name = form.querySelector('[name="name"]').value.trim();
        if (!name || name.length > 60) return 'Use 1 to 60 characters.';
        H.call('PATCH', `/api/passkeys/${encodeURIComponent(id)}`, { name }).then(() => { k.name = name; H.toast('Renamed passkey'); }, err => H.toast(err.message)).finally(() => { if (onSettings()) H.rerender(); });
        return true;
      } });
  }
  /* Desktop: Electron's main process asks in a native dialog. Browser: confirm here, then a fresh passkey check. */
  async function removePasskey(id) {
    const k = passkey(id); if (!k) return;
    const done = (r) => { H.toast(`Removed ${k.name}` + (r.signedOut ? `, signed out ${r.signedOut} device${r.signedOut === 1 ? '' : 's'}` : '')); return refreshPasskeys(); };
    const fail = (err) => H.toast(err && err.name === 'NotAllowedError' ? 'The passkey check was cancelled. Nothing was removed.' : (err && err.message) || 'Couldn’t remove the passkey');
    if (window.heliosDesktop && window.heliosDesktop.removePasskey) {
      try { const r = await window.heliosDesktop.removePasskey(id); if (r.ok) await done(r); else if (!r.cancelled) throw new Error(r.error); }
      catch (err) { fail(err); } finally { if (onSettings()) H.rerender(); }
      return;
    }
    H.openDialog({ title: `Remove ${k.name}?`, text: `It can no longer sign in to Helios, and anything signed in with it is signed out${k.current ? ', including this browser' : ''}. You’ll confirm with a passkey first. Delete it from your password manager too.`, fields: '', submit: 'Remove passkey',
      onSubmit() {
        H.auth.stepUp().then(t => H.call('DELETE', `/api/passkeys/${encodeURIComponent(id)}`, undefined, { 'X-Helios-StepUp': t })).then(done).catch(fail).finally(() => { if (onSettings()) H.rerender(); });
        return true;
      } });
  }
  /* Browser only (the desktop app can't hold passkeys): a passkey check, then the new passkey on this device or a security key. */
  async function addPasskey(b) {
    b.disabled = true;
    try {
      const t = await H.auth.stepUp();
      const o = await H.call('POST', '/api/auth/register/options', {});
      await H.call('POST', '/api/auth/register/verify', await window.SimpleWebAuthnBrowser.startRegistration({ optionsJSON: o }), { 'X-Helios-StepUp': t });
      await refreshPasskeys();
      H.toast('Added a passkey');
    } catch (err) {
      H.toast(err && err.name === 'NotAllowedError' ? 'The passkey check was cancelled. Nothing was added.'
        : err && err.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' ? 'This device already has a Helios passkey. Use another device or a security key.' : (err && err.message) || 'Couldn’t add a passkey');
    } finally { if (onSettings()) H.rerender(); }
  }
  function confirmRevoke(id) {
    H.openDialog({ title: 'Revoke this token?', text: 'Anything using it stops sending health data right away. This can’t be undone; you can make a new token later.', fields: '', submit: 'Revoke token',
      onSubmit() {
        H.call('DELETE', `/api/ingest-tokens/${encodeURIComponent(id)}`).then(() => { S.tokens = (S.tokens || []).filter(t => t.id !== id); H.toast('Revoked token'); }, err => H.toast(err.message)).finally(() => { if (onSettings()) H.rerender(); });
        return true;
      } });
  }
  function copyDiagnostics() {
    const text = diagnostics(S.health || {});
    Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => H.toast('Diagnostics copied'), () => H.toast('Couldn’t copy diagnostics'));
  }
  function head(title, actions) {
    const retry = H.live && attempted && Object.values(S).some(value => !value) ? h.button(loading ? 'Loading…' : 'Retry loading', { size: 'sm', attrs: `data-set-act="retry"${loading ? ' disabled' : ''}` }) : '';
    return `<header class="set-head"><h2>${esc(title)}</h2><div class="actions">${retry}${actions || ''}</div></header>`;
  }
  /* The modal's frame: title bar, a nav with the search on top (like Claude Code's), and the scrolling page. */
  function nav(key) {
    const tree = H.sections.find(s => s.id === 'settings').tree;
    return `<nav class="set-nav" aria-label="Settings sections"><label class="set-find">${h.icon('search')}` +
      `<input type="search" data-settings-search placeholder="Search" aria-label="Search settings" autocomplete="off" spellcheck="false" value="${esc(query)}"></label>` +
      '<div class="set-tabs">' + tree.map(n => `<a class="set-nav-item" href="#/settings/${esc(n.id)}"${n.id === key && !needle() ? ' aria-current="page"' : ''}>${h.icon(n.icon)}<span>${esc(n.label)}</span></a>`).join('') + '</div></nav>';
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
  /* One group per command area (Navigation, View, Chats…), in the order commands are registered; fixed keys last. */
  function shortcutGroups() {
    const byGroup = new Map();
    H.commands.all().filter(c => c.key != null).forEach(c => {
      if (!byGroup.has(c.group)) byGroup.set(c.group, []);
      byGroup.get(c.group).push(h.lrow(esc(c.title), '',
        `<button type="button" class="set-key" data-shortcut="${esc(c.id)}" aria-label="Change ${esc(c.title)} shortcut, ${esc(c.shortcut || 'Unassigned')}" title="Click to change"><kbd${c.shortcut ? '' : ' class="is-empty"'}>${esc(c.shortcut || 'Unassigned')}</kbd></button>`));
    });
    const mac = /Mac|iP/.test(navigator.platform);
    const fixed = [['Close settings', 'Esc'], ['Search settings', mac ? '⌘ F' : 'Ctrl F'], ['Talk to Helios', mac ? 'Hold ⌃' : 'Hold Ctrl']];
    if (window.heliosDesktop) fixed.push(['Toggle project terminal', mac ? '⌃ `' : 'Ctrl `']);
    return [...byGroup].map(([g, rows], i) => h.group(esc(g), rows.join(''), i ? {} : { sub: 'Changes apply on this device. Click a shortcut to change it.' })).join('') +
      h.group('Always', fixed.map(([label, key]) => h.lrow(label, '', `<kbd>${esc(key)}</kbd>`)).join(''), { sub: 'These keys can’t be changed.' });
  }

  function mount(el, key) {
    if (key === 'studio' && H.live) updateState(el);
    if (!attempted && key !== 'memory') loadAll();
    const search = el.querySelector('[data-settings-search]'), body = el.querySelector('[data-settings-body]'), main = el.querySelector('[data-set-main]');
    const dlg = el.closest('dialog');
    main.scrollTop = scrolls[key] || 0;
    const here = el.querySelector('.set-nav [aria-current]'); if (here) here.scrollIntoView({ block: 'nearest', inline: 'nearest' });   // phone: the tab row scrolls
    main.addEventListener('scroll', () => { scrolls[key] = main.scrollTop; }, { passive: true });
    /* Opening focuses the search, like Claude Code; a nav click that re-rendered the page keeps focus on the nav. */
    if (dlg && dlg.dataset.fresh) { delete dlg.dataset.fresh; search.focus({ preventScroll: true }); }
    else if (dlg && !el.contains(document.activeElement)) { main.tabIndex = -1; main.focus({ preventScroll: true }); }
    const sync = () => {
      const area = clash && el.querySelector('[data-instructions]'); if (area) H.newer.show(el.querySelector('.set-text-foot'), [Object.assign(clash, { field: area })]);
      if (key === 'memory') H.memory?.mount(el.querySelector('[data-personal-memory]'));
      const t = el.querySelector('.set-head h2'); if (t) t.textContent = needle() ? 'Search results' : pages[key].title;
      const acts = el.querySelector('.set-head .actions'); if (acts) acts.hidden = !!needle();
      el.querySelectorAll('.set-nav-item').forEach(a => { if (!needle() && a.getAttribute('href') === '#/settings/' + key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }); };
    sync();
    const change = (e) => {
      const c = e.target.closest('[data-set]'); if (!c || c.dataset.value != null) return;
      if (!c.matches('ui-switch')) apply(c, c.value);
    };
    const apply = (c, value) => {
      const [kind, field] = c.dataset.set.split(':');
      if (kind === 'theme') window.HeliosTheme.set(value);
      else if (kind === 'density') window.HeliosTheme.setDensity(value);
      else if (kind === 'p') { H.prefs.set(field, value); H.toast('Saved'); }
      else if (kind === 'm' || kind === 'v') save(c, kind, field, field === 'speed' ? Number(value) : value);
    };
    const input = (e) => {
      if (e.target.matches('[data-settings-search]')) { query = e.target.value; body.innerHTML = content(key); main.scrollTop = 0; sync(); }
      else if (e.target.matches('[data-instructions]')) {
        if (draft === null) from = S.instructions.text || '';
        const v = draft = e.target.value, n = el.querySelector('[data-instructions-count]'), save = el.querySelector('[data-set-act="instructions"]');
        n.textContent = `${v.length.toLocaleString()} / ${INSTRUCTIONS_MAX.toLocaleString()}`; save.disabled = v.trim() === (S.instructions.text || '').trim();
      }
      else if (e.target.matches('[data-set="v:speed"]')) el.querySelector('[data-speed]').textContent = e.target.value + '×';
    };
    /* Esc in the field clears it; a second Esc (field already empty) closes the dialog, and with it Settings. */
    const keydown = (e) => {
      if (e.key !== 'Escape' || !e.target.matches('[data-settings-search]') || !query) return;
      e.preventDefault(); e.stopPropagation(); query = ''; search.value = ''; body.innerHTML = content(key); sync();
    };
    const click = async (e) => {
      if (e.target.closest('[data-settings-close]')) { H.closeSettings(); return; }
      const item = e.target.closest('.set-nav-item, a[href="#/settings/memory"]');
      if (item && query) { query = ''; if (item.getAttribute('href') === '#/settings/' + key) { e.preventDefault(); H.rerender(); } return; }
      const shortcut = e.target.closest('[data-shortcut]');
      if (shortcut) {
        const id = shortcut.dataset.shortcut;
        H.commands.edit(id, () => {
          body.innerHTML = content(key);
          body.querySelector('[data-shortcut="'+id+'"]')?.focus();
        });
        return;
      }
      const pick = e.target.closest('.seg [data-value]');
      if (pick) { pick.parentNode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === pick))); apply(pick, pick.dataset.value); return; }
      const out = e.target.closest('[data-device-out]');
      if (out) { out.disabled = true; H.call('DELETE', `/api/devices/${encodeURIComponent(out.dataset.deviceOut)}`).then(() => { S.devices = S.devices.filter(d => d.id !== out.dataset.deviceOut); H.toast('Signed out ' + out.dataset.deviceLabel); }, err => H.toast(err.message)).finally(() => { if (onSettings()) H.rerender(); }); return; }
      const pkRename = e.target.closest('[data-passkey-rename]');
      if (pkRename) { renamePasskey(pkRename.dataset.passkeyRename); return; }
      const pkRemove = e.target.closest('[data-passkey-remove]');
      if (pkRemove) { removePasskey(pkRemove.dataset.passkeyRemove); return; }
      const revoke = e.target.closest('[data-token-revoke]');
      if (revoke) { confirmRevoke(revoke.dataset.tokenRevoke); return; }
      const sync = e.target.closest('[data-sync]');
      if (sync) { sync.disabled = true; sync.textContent = 'Syncing…'; H.call('POST', `/api/connectors/${encodeURIComponent(sync.dataset.sync)}/sync`, {}).then(list => { if (Array.isArray(list)) H.data.replace('connectors', list); H.toast('Synced'); }, err => H.toast(err.message)).finally(() => { if (onSettings()) H.rerender(); }); return; }
      const b = e.target.closest('[data-set-act]'); if (!b) return;
      if (b.dataset.setAct === 'signout') H.signOut();
      else if (b.dataset.setAct === 'retry') { b.disabled = true; b.textContent = 'Loading…'; loadAll(); }
      else if (b.dataset.setAct === 'releases') { H.closeSettings(); H.navigate('command','about'); }
      else if (b.dataset.setAct === 'diagnostics') copyDiagnostics();
      else if (b.dataset.setAct === 'probe') {
        const result = el.querySelector('[data-probe-status]');
        b.disabled = true;
        result.textContent = 'Checking local services…';
        try {
          const {speech,models} = await H.call('GET','/api/diagnostics/local');
          const status = ok => ok ? 'reachable' : 'unreachable';
          result.textContent = [speech ? 'Speech input ' + status(speech.input) + ', output ' + status(speech.output) + '.' : 'Speech unavailable.',
            speech?.converter ? 'Audio converter available.' : 'Check the ffmpeg installation.',
            models.loaded + ' of ' + models.total + ' local models loaded, ' + models.unavailable + ' unavailable.',
            'A connection check does not test audio quality.'].join(' ');
        } catch { result.textContent = 'Could not check services. Reconnect to the brain and retry.'; }
        finally { b.disabled = false; }
      }
      else if (b.dataset.setAct === 'instructions') saveInstructions(b);
      else if (b.dataset.setAct === 'instructions-history') {
        if (draft !== null && draft.trim() !== (S.instructions.text || '').trim()) H.toast('Save your changes first, then open History.');
        else H.versions.open({ id: 'instructions', title: 'your custom instructions', onRestored: async () => { draft = clash = null; S.instructions = await H.call('GET', SOURCES.instructions); if (onSettings()) H.rerender(); } });
      }
      else if (b.dataset.setAct === 'connectors') H.navigate('connectors', 'linked');
      else if (b.dataset.setAct === 'devices-out') confirmSignOutAll();
      else if (b.dataset.setAct === 'token-new') newToken(b);
      else if (b.dataset.setAct === 'passkey-add') addPasskey(b);
      else if (b.dataset.setAct === 'token-copy') navigator.clipboard.writeText(minted.token).then(() => H.toast('Copied token'), () => H.toast('Couldn’t copy. Select the token and copy it.'));
      else if (b.dataset.setAct === 'token-done') { minted = null; H.rerender(); }
      else if (b.dataset.setAct === 'keys-reset') { H.commands.reset(); H.prefs.set('sendShortcut','enter'); body.innerHTML = content(key); H.toast('Shortcuts reset'); }
      else H.notify.enablePush().then(() => H.rerender(), err => H.toast(err.message));
    };
    el.addEventListener('change', change); el.addEventListener('input', input); el.addEventListener('keydown', keydown); el.addEventListener('click', click);
    el.addEventListener('valuechange', e => {
      if (e.target.matches('[data-set="p:projectFollowup"]') && e.detail.value != null) apply(e.target, e.detail.value);
    }, true);
    el.addEventListener('checkedchange', e => {
      if (e.target.matches('ui-switch[data-set]')) apply(e.target, e.target.dataset.set.startsWith('p:') ? (e.detail.value ? '1' : '') : e.detail.value);
      if (e.target.matches('ui-switch.set-pref-switch[data-pref]')) H.prefs.set(e.target.dataset.pref,e.detail.value ? '1' : '');
    }, true);
  }
  const pages = {
    general: { title: 'General', body: () =>
      h.group('Chats', h.lrow('Working group', 'Group unpinned project chats that are running or watching a pull request.',
        toggle('p:workingGroup', H.prefs.flag('workingGroup'), 'Working group')) +
        h.lrow('Default local permissions', 'Approval policy new chats and project sessions start with.',
          select('p:localPermissions', (H.LOCAL_PERMISSIONS || []).map(([v, l]) => [v, l]), H.prefs.localPermissions(), 'Default local permissions')) +
        h.lrow('Live Markdown', 'Show formatting as you type in project chats.',
          preferenceSwitch('projectMarkdown','Live Markdown'))) +
      h.group('Notifications', notificationRows()) +
      h.group('Everything else', [['Usage', 'command', 'usage', 'Subscription limits and resets'], ['Connectors', 'connectors', 'linked', 'Linked accounts and their health'], ['Plugins', 'plugins', 'overview', 'Skills, MCP servers and tools'], ['Local models', 'command', 'models', 'Load or add models on this Mac'], ['Offline knowledge', 'command', 'knowledge', 'Libraries Helios can search'], ['Trash', 'command', 'trash', 'Restore or permanently delete']].map(([l, s, p, sub]) => h.lrow(l, sub, '', { href: `#/${s}/${p}` })).join('')) },
    memory: { title: 'Memory', body: () => needle()
      ? h.group('Memory', h.lrow('Personal memory', 'Review saved preferences and decisions', '', { href: '#/settings/memory' }))
      : `<div data-personal-memory>${H.live ? h.skeletonRows(2) : offline()}</div>` },
    personalization: { title: 'Personalization', body: () =>
      h.group('Custom instructions', instructionsBlock(), { sub: 'What Helios should know about you and how it should answer. Added to every chat, on every model, including cloud models, so keep private details out.' }) },
    appearance: { title: 'Appearance', body: () =>
      h.group('Display', h.lrow('Theme', 'Choose a palette, or let Auto follow the clock.', themes()) +
        h.lrow('Density', 'Adjust spacing in lists and sections.', seg('density', window.HeliosTheme.densities, window.HeliosTheme.getDensity(), 'Density')) + motionRow()) +
      h.group('Floating Helios button',
        h.lrow('Keep button on left', 'Moves aside for controls.', preferenceSwitch('orbLeft','Keep button on left')) +
        h.lrow('Smaller orb', 'Keeps the same touch target.', preferenceSwitch('orbSmall','Smaller orb')) +
        h.lrow('Hide floating button', 'The toolbar still opens Helios.', preferenceSwitch('orbHidden','Hide floating button'))) +
      h.group('Diffs and pull requests',
        h.lrow('Colorblind-friendly diff colors', 'Use blue for additions and orange for removals.',
          preferenceSwitch('gitColorblindDiff','Colorblind-friendly diff colors')) +
        h.lrow('Open turn changes automatically', 'Show recorded changes when a turn in the focused project chat finishes.',
          preferenceSwitch('gitAutoReviewChanges','Open turn changes automatically')) +
        h.lrow('Open pull requests automatically', 'Show the GitHub pull request when a finished reply in the focused project chat links to one.',
          preferenceSwitch('gitAutoReviewPulls','Open pull requests automatically'))) },
    models: { title: 'Models', body: () =>
      h.group('Chats', h.lrow('Default model', 'What new chats use. You can still change it in any chat.', select('p:model', H.MODELS.map(([l]) => [l, H.modelLabel(l)]), H.prefs.model(), 'Default model')) +
        h.lrow('Thinking level', 'How hard Helios thinks by default.', seg('p:effort', H.EFFORTS.map(([l, tip]) => [l, l, tip]), H.prefs.effort(), 'Thinking level')) +
        h.lrow('Fast mode', 'Claude and Codex answer sooner. On Claude it uses extra usage credits.', toggle('p:fast', H.prefs.flag('fast'), 'Fast mode')) +
        h.lrow('Ultra', 'Codex thinks longest on hard problems. Other models skip it.', toggle('p:ultra', H.prefs.flag('ultra'), 'Ultra')) +
        h.lrow('Show thinking', 'Local models think before they answer. Turn off for quicker replies.', toggle('p:thinking', H.prefs.flag('thinking'), 'Show thinking')) +
        h.lrow('Force local by default', 'The Helios panel starts with Force local on, so replies stay on this Mac.', toggle('p:local', H.prefs.flag('local'), 'Force local by default'))) +
      h.group('Models', modelRows()) },
    keyboard: { title: 'Keyboard', body: () =>
      h.group('Composer', h.lrow('Send shortcut', 'Shift + Enter always starts a new line.',
        select('p:sendShortcut', [['enter','Enter'],['modifier',H.chatKeys.modifierLabel]], H.chatKeys.preference(), 'Send shortcut')) +
        h.lrow('Project chat follow-up', 'Default for messages sent while a project chat is working. Applies on this device.',
          `<ui-select data-set="p:projectFollowup" default-value="${H.chatKeys.projectFollowup()}"><ui-select-trigger><button type="button" class="input" aria-label="Project chat follow-up"><ui-select-value></ui-select-value></button></ui-select-trigger><ui-select-content><ui-select-item value="steer">Steer</ui-select-item><ui-select-item value="queue">Queue</ui-select-item></ui-select-content></ui-select>`)) +
      shortcutGroups(), actions: h.button('Reset to defaults', { variant: 'ghost', size: 'sm', attrs: 'data-set-act="keys-reset"' }) },
    voice: { title: 'Voice', body: () => h.group('', voiceRows()) },
    accounts: { title: 'Accounts', body: () =>
      h.group('Connected accounts', accountRows(), { sub: 'Read-only links Helios syncs from. Finances stay read-only: nothing here can pay or move money.', actions: h.button(H.data.list('connectors').length ? 'Manage' : 'Connect an account', { variant: 'ghost', size: 'sm', attrs: 'data-set-act="connectors"' }) }) },
    keys: { title: 'API keys', body: () => keyGroups() + h.group('Tokens Helios made', tokenRows(), { sub: 'Tokens other devices use to send data to Helios. Revoke one you no longer use.',
      actions: H.live ? h.button('New health token', { variant: 'ghost', size: 'sm', attrs: 'data-set-act="token-new"' }) : '' }) },
    privacy: { title: 'Privacy', body: () =>
      h.group('Folders', S.privacy ? Object.entries(S.privacy.folders).sort().map(([f, l]) => h.lrow(esc(f), '', esc(LEVEL[l] || l))).join('') : offline(),
        { sub: 'What each folder may share. Local-only notes are read only by models on this Mac.' }) +
      h.group('Agents and permissions', agentRows(), { sub: 'Installs always need your approval. Finances are read-only: no agent buys, pays, moves money or trades.' }) },
    remote: { title: 'Remote access', body: () => H.live
      ? h.group('Your phone', deviceRows(), { sub: 'Reach Helios from your iPhone. Nothing listens on the internet; your phone connects through Tailscale, signed in with your passkey.' }) +
        h.group('Passkeys', passkeyRows(), { sub: window.heliosDesktop ? 'What signs you in to Helios in a browser or on your phone. To add one, open Helios in a browser, or use Add phone above.' : 'What signs you in to Helios. Add one on another device or a security key, so losing one device doesn’t lock you out.',
          actions: window.heliosDesktop ? '' : h.button('Add a passkey', { variant: 'ghost', size: 'sm', attrs: 'data-set-act="passkey-add"' }) }) +
        h.group('Signed-in devices', deviceListRows(), { sub: 'Browsers and phones signed in with your passkey. Signing one out ends its session; it can sign in again with your passkey.',
          actions: S.devices && S.devices.filter(d => !d.current).length > 1 ? h.button(window.heliosDesktop ? 'Sign out all browsers and phones' : 'Sign out all others', { variant: 'ghost', size: 'sm', attrs: 'data-set-act="devices-out"' }) : '' })
      : h.group('Your phone', offline()) },
    studio: { title: 'Studio', body: () => {
      const hl = S.health, status = hl ? statusRows(hl) : '';
      return (hl ? h.group('About Helios', aboutRows(hl), { actions: h.button('Copy diagnostics', { variant: 'ghost', size: 'sm', attrs: 'data-set-act="diagnostics"' }) }) : h.group('About Helios', offline())) +
        (status ? h.group('This Mac', status + h.lrow('Speech and local models','<span role="status" data-probe-status>No audio or text is sent.</span>',
          h.button('Check services',{size:'sm',attrs:'data-set-act="probe"'}))) : '');
    } },
  };
  function view(key) {
    const p = pages[key];
    return { live: true, render: () => `<div class="set-top"><h1>Settings</h1>${h.button('', { variant: 'icon', icon: 'x', attrs: 'data-settings-close aria-label="Close settings" data-tip="Close (Esc)"' })}</div>` +
      `<div class="set-shell">${nav(key)}<div class="set-main" data-set-main>${head(p.title, p.actions)}<div data-settings-body>${content(key)}</div></div></div>`, mount: el => mount(el, key) };
  }
  /* ⌘F on a settings page focuses the search field instead of the browser's find. */
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || (e.key || '').toLowerCase() !== 'f' || !onSettings() || document.querySelector('dialog[open]:not(.settings-dlg)')) return;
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
  H.on('navigate', ({ section, page }) => {
    if (section === 'settings' && page === 'models') void loadAll(true);
  });
})();
