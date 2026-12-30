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
        const report=await H.call('GET','/api/releases');
        const changes=H.releaseChanges(report);
        if (changes.length && notified!==report.available.source && H.prefs.flag(key)) {
          notified=report.available.source;
          H.toast('Newer code is waiting. See About Helios.');
        }
      } catch {} finally { schedule(); }
    },300000);
  }
  H.releaseChanges=report=>{
    const pending=new Set(report.pending);
    const installed=report.ui, current=H.build;
    if (installed && (current?.components.ui!==installed.components.ui || current?.components.shared!==installed.components.shared)) pending.add('reload');
    if (report.available.latest>(current?.latest||0)) pending.add('release');
    return [...pending];
  };
  H.on('prefs',event=>{if(event.key===key) schedule();});
  document.addEventListener('visibilitychange',schedule);
  schedule();
})();
