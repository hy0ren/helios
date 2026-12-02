/* Passkey sign-in. Helios.auth = { signIn(), stepUp(), gate(start), mock(), headers(), forget() }.
   Sign-in returns a session token kept in localStorage (scoped to this exact origin, port included, unlike the
   cookie) and sent as X-Helios-Session on every /api call; the brain needs both. forget() drops it on a 401.
   gate() runs before the shell renders: GET /api/auth/session 401 shows the full-screen sign-in;
   mock mode (?mock=1, or a file:// build) skips it. The brain is the security boundary, not this screen. */
(function () {
  'use strict';
  const H = window.Helios = window.Helios || {};
  const W = () => window.SimpleWebAuthnBrowser;
  const KEY = 'helios.session';
  const keep = (t) => { try { if (t) localStorage.setItem(KEY, t); } catch (e) { /* storage blocked: the gate signs in again */ } };
  const forget = () => { try { localStorage.removeItem(KEY); } catch (e) { /* nothing stored */ } };
  const headers = () => { let t = null; try { t = localStorage.getItem(KEY); } catch (e) { /* blocked */ } return t ? { 'X-Helios-Session': t } : {}; };

  async function post(path, body, headers) {
    const r = await fetch(path, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: Object.assign({ 'content-type': 'application/json' }, headers), body: JSON.stringify(body || {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Helios answered ' + r.status);
    return j;
  }
  const signIn = async () => {
    const o = await post('/api/auth/login/options');
    keep((await post('/api/auth/login/verify', await W().startAuthentication({ optionsJSON: o }))).session);
  };
  const setUp = async (extra) => {
    const o = await post('/api/auth/register/options', {}, extra);
    keep((await post('/api/auth/register/verify', await W().startRegistration({ optionsJSON: o }), extra)).session);
  };
  // A fresh passkey assertion for one approval: single-use token, valid 60 s, sent as X-Helios-StepUp.
  const stepUp = async () => {
    const session = headers();
    const o = await post('/api/auth/stepup/options', {}, session);
    return (await post('/api/auth/stepup/verify', await W().startAuthentication({ optionsJSON: o }), session)).stepUpToken;
  };

  const mock = () => location.protocol === 'file:' ||
    new URLSearchParams(location.search).get('mock') === '1' ||
    new URLSearchParams(location.hash.split('?')[1] || '').get('mock') === '1';

  const reason = (e) => e && e.name === 'NotAllowedError' ? 'Sign-in was cancelled or timed out. Try again.' : (e && e.message) || 'Sign-in failed. Try again.';

  function screen(registered, start, needCode) {
    const onMac = location.hostname === 'localhost';
    const el = document.createElement('div');
    el.className = 'signin';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'signin-title');
    /* a pairing link from the Mac (Settings, Add phone): #/pair/<one-time code> */
    const pairing = !onMac ? (/^#\/pair\/([A-Za-z0-9_-]{20,100})$/.exec(location.hash) || [])[1] : undefined;
    if (pairing) registered = false;
    const pairFirst = !registered && !onMac && !pairing;
    el.innerHTML =
      `<div class="signin-card">
        <div class="signin-mark"></div>
        <p class="signin-status"><i class="dot"></i>Locked</p>
        <h1 id="signin-title">${registered ? 'Sign in to Helios' : pairFirst || pairing ? 'Pair this device' : 'Set up Helios'}</h1>
        <p class="signin-sub">${registered ? 'Your passkey unlocks Helios on this device.'
          : pairing ? 'Create a passkey on this phone. From then on, Face ID unlocks Helios.'
          : pairFirst ? 'On your Mac, open Settings and choose Add phone, then open the link here.'
          : 'Create a passkey on this Mac. From then on, it unlocks Helios.'}</p>
        ${!registered && !pairFirst && needCode ? `<label class="signin-code">Setup code<input class="input" type="text" autocomplete="one-time-code" spellcheck="false" aria-describedby="signin-code-hint"></label>
        <p class="signin-hint" id="signin-code-hint">Helios printed a one-time code in its log when it started.</p>` : ''}
        ${pairFirst ? '' : `<button type="button" class="btn btn-primary lg signin-go">${registered ? 'Sign in with passkey' : pairing ? 'Set up Face ID' : 'Create passkey'}</button>`}
        <p class="signin-err" role="alert"></p>
      </div>`;
    const mark = document.querySelector('.tb-wordmark');
    if (mark) el.querySelector('.signin-mark').append(mark.cloneNode(true));
    const app = document.getElementById('app');
    if (app) app.inert = true;
    document.body.append(el);
    const go = el.querySelector('.signin-go'), err = el.querySelector('.signin-err'), code = el.querySelector('.signin-code input');
    if (!go) return;
    go.addEventListener('click', async () => {
      go.disabled = true; err.textContent = '';
      try {
        await (registered && !pairing ? signIn() : setUp(pairing ? { 'X-Helios-Pair': pairing } : code && code.value.trim() ? { 'X-Helios-Setup': code.value.trim() } : {}));
        if (pairing) history.replaceState(null, '', location.pathname + '#/command/overview'); /* the one-time code leaves the address bar */
        el.remove();
        if (app) app.inert = false;
        start();
      } catch (e) { err.textContent = reason(e); go.disabled = false; go.focus(); }
    });
    (code || go).focus();
  }

  async function gate(start) {
    if (mock()) return start();
    let r;
    try { r = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store', headers: headers() }); }
    catch { return start(); }   // no brain behind this page (static prototype hosting)
    if (r.status !== 401) return start();
    forget();
    // WebAuthn needs a domain RP ID, and the session cookie lives on localhost.
    if (location.hostname === '127.0.0.1') { location.replace(location.href.replace('//127.0.0.1', '//localhost')); return; }
    const body = await r.json().catch(() => ({}));
    screen(!!body.registered, start, !!body.setupCode);
  }

  H.auth = { signIn, stepUp, gate, mock, headers, forget };
})();
