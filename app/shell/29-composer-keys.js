/* The main app and the desktop companion share the same chat send setting. */
(function () {
  'use strict';
  const H = window.Helios = window.Helios || {};
  const mac = /Mac|iP/.test(navigator.platform);
  const preference = () => {
    try { return localStorage.getItem('helios.sendShortcut')==='modifier' ? 'modifier' : 'enter'; }
    catch { return 'enter'; }
  };
  H.chatKeys = {
    preference,
    modifierLabel: mac ? 'Command + Enter' : 'Ctrl + Enter',
    handle(event, send) {
      if (event.defaultPrevented || event.isComposing || event.key!=='Enter' || event.shiftKey || event.altKey) return false;
      const modified = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!modified && (event.ctrlKey || event.metaKey || preference()==='modifier')) return false;
      event.preventDefault();
      if (!event.repeat) send();
      return true;
    }
  };
})();
