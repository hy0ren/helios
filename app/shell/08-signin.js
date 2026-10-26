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
  const setUp = async () => {
    const o = await post('/api/auth/register/options');
    keep((await post('/api/auth/register/verify', await W().startRegistration({ optionsJSON: o }))).session);
  };
  // A fresh passkey assertion for one approval: single-use token, valid 60 s, sent as X-Helios-StepUp.
  const stepUp = async () => {
    const o = await post('/api/auth/stepup/options');
    return (await post('/api/auth/stepup/verify', await W().startAuthentication({ optionsJSON: o }))).stepUpToken;
  };

  const mock = () => location.protocol === 'file:' ||
    new URLSearchParams(location.search).get('mock') === '1' ||
    new URLSearchParams(location.hash.split('?')[1] || '').get('mock') === '1';

  const reason = (e) => e && e.name === 'NotAllowedError' ? 'Touch ID was cancelled or timed out. Try again.' : (e && e.message) || 'Sign-in failed. Try again.';

  function screen(registered, start) {
    const onMac = location.hostname === 'localhost';
    const el = document.createElement('div');
    el.className = 'signin';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'signin-title');
    const pairFirst = !registered && !onMac;
    el.innerHTML =
      `<div class="signin-card">
        <div class="signin-mark"></div>
        <p class="signin-status"><i class="dot"></i>Locked</p>
        <h1 id="signin-title">${registered ? 'Sign in to Helios' : pairFirst ? 'Pair this device' : 'Set up Helios'}</h1>
        <p class="signin-sub">${registered ? 'Touch ID unlocks Helios on this device.'
          : pairFirst ? 'Add this device from Helios on your Mac first.'
          : 'Create a passkey on this Mac. From then on, Touch ID unlocks Helios.'}</p>
        ${pairFirst ? '' : `<button type="button" class="btn btn-primary lg signin-go">${registered ? 'Sign in with Touch ID' : 'Set up Touch ID'}</button>`}
        <p class="signin-err" role="alert"></p>
      </div>`;
    const mark = document.querySelector('.tb-wordmark');
    if (mark) el.querySelector('.signin-mark').append(mark.cloneNode(true));
    const app = document.getElementById('app');
    if (app) app.inert = true;
    document.body.append(el);
    const go = el.querySelector('.signin-go'), err = el.querySelector('.signin-err');
    if (!go) return;
    go.addEventListener('click', async () => {
      go.disabled = true; err.textContent = '';
      try {
        await (registered ? signIn() : setUp());
        el.remove();
        if (app) app.inert = false;
        start();
      } catch (e) { err.textContent = reason(e); go.disabled = false; go.focus(); }
    });
    go.focus();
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
    screen(!!body.registered, start);
  }

  H.auth = { signIn, stepUp, gate, mock, headers, forget };
})();
