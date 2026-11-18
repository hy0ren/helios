/* Plaid Link: Connect on a bank opens Plaid's own window. Helios asks the brain for a link token, Plaid returns a
   one-time public token, and the brain exchanges it and keeps the access token in its .env file. Read-only products
   only; the page never sees a credential. Plaid's script loads on first use, from the one URL the CSP allows. */
(function () {
  'use strict';
  const H = window.Helios;
  const SRC = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
  let loading;
  const load = () => loading ??= new Promise((ok, bad) => {
    const s = document.createElement('script'); s.src = SRC; s.onload = ok; s.onerror = () => { loading = undefined; bad(new Error('Plaid Link could not load. Check the internet connection.')); };
    document.head.appendChild(s);
  });
  H.plaidLink = async () => {
    if (!H.live) { H.toast('Connecting a bank needs the live brain.'); return; }
    try {
      const [{ linkToken }] = await Promise.all([H.call('POST', '/api/plaid/link-token', {}), load()]);
      window.Plaid.create({
        token: linkToken,
        onSuccess: async (publicToken) => {
          try { await H.call('POST', '/api/plaid/exchange', { publicToken }); H.toast('Bank connected. First sync starts now.'); await H.call('POST', '/api/connectors/plaid/sync', {}); }
          catch (err) { H.toast(`Couldn't finish connecting: ${err.message}`); }
        },
        onExit: (err) => { if (err) H.toast('Plaid closed before connecting.'); },
      }).open();
    } catch (err) { H.toast(err.message); }
  };
})();
