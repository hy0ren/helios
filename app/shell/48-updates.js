(function () {
  'use strict';
  const H=window.Helios;
  const key='checkReleases';
  let timer, notified='';
  function schedule() {
    clearTimeout(timer);
    if (!H.prefs.flag(key) || document.hidden) return;
    timer=setTimeout(async ()=>{
      try {
        if (!H.live || H.booting) return;
        const [report,mac]=await Promise.all([H.call('GET','/api/releases'),window.heliosDesktop?.releaseInfo?.()]);
        const changes=H.releaseChanges(report,mac);
        if (changes.length && notified!==report.available.source && H.prefs.flag(key)) {
          notified=report.available.source;
          H.toast('Newer code is waiting. See About Helios.');
        }
      } catch {} finally { schedule(); }
    },300000);
  }
  H.releaseChanges=(report,mac)=>{
    const pending=new Set(report.pending);
    const installed=report.ui, current=H.build;
    if (installed && (current?.number!==installed.number || current?.components.ui!==installed.components.ui || current?.components.shared!==installed.components.shared)) pending.add('reload');
    if (report.available.latest>(current?.latest||0)) pending.add('release');
    if (mac) {
      const stale = b => (report.available.number && b?.number !== report.available.number) || b?.components?.desktop !== report.available.components.desktop ||
        b?.components?.shared !== report.available.components.shared;
      if (stale(mac.installed)) pending.add('rebuild desktop');
      if (stale(mac.running)) pending.add('restart desktop');
      const distinct = mac.candidate?.artifact && mac.installed?.artifact
        ? mac.candidate.artifact !== mac.installed.artifact
        : mac.candidate?.source !== mac.installed?.source || mac.candidate?.number !== mac.installed?.number;
      if (mac.canUpdate && distinct) pending.add('prepared');
    }
    return [...pending];
  };
  H.on('prefs',event=>{if(event.key===key) schedule();});
  document.addEventListener('visibilitychange',schedule);
  schedule();
})();
