/* The main app and the desktop companion share the same chat send setting. */
(function () {
  'use strict';
  const H = window.Helios = window.Helios || {};
  const mac = /Mac|iP/.test(navigator.platform);
  const modifier = mac ? 'Command' : 'Ctrl';
  const preference = () => {
    try { return localStorage.getItem('helios.sendShortcut')==='modifier' ? 'modifier' : 'enter'; }
    catch { return 'enter'; }
  };
  H.chatKeys = {
    preference,
    projectFollowup() {
      try { return localStorage.getItem('helios.projectFollowup')==='steer' ? 'steer' : 'queue'; }
      catch { return 'queue'; }
    },
    modifierLabel: modifier + ' + Enter',
    alternateShortcut() {
      const shifted = preference()==='modifier';
      return {keys:(mac?'Meta':'Control')+(shifted?'+Shift':'')+'+Enter', label:modifier+(shifted?' + Shift':'')+' + Enter'};
    },
    handle(event, send, alternate) {
      if (event.defaultPrevented || event.isComposing || event.key!=='Enter' || event.altKey) return false;
      const modified = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      const needsModifier = preference()==='modifier';
      const useAlternate = alternate && modified && event.shiftKey===needsModifier;
      if (!useAlternate && (event.shiftKey || !modified && (event.ctrlKey || event.metaKey || needsModifier))) return false;
      event.preventDefault();
      if (!event.repeat) (useAlternate ? alternate : send)();
      return true;
    }
  };
})();
