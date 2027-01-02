(function () {
  'use strict';
  const H=window.Helios,h=H.h,esc=h.esc;
  const date=iso=>new Date(iso).toLocaleString([], {dateStyle:'medium',timeStyle:'short'});
  const label=b=>b.number?'Release #'+b.number:'Development after release #'+b.latest;
  function component(title,build,key,action='') {
    if(!build) return h.lrow(title,'No build information',esc(action));
    const desc=[build.version,build.number?'#'+build.number:'Dev',build.revision?.slice(0,8)||'unknown',
      build.dirty?'Modified':'',date(build.builtAt)].filter(Boolean).join(' · ');
    return h.lrow(title,esc(desc),action?'<span class="pill warn">'+esc(action)+'</span>':esc(build.components[key].slice(0,10)));
  }
  function notes(release) {
    const categories=[['improvements','Improvements'],['fixes','Fixes'],['known','Known issues']];
    return '<article><h3>'+esc('Release #'+release.number+' / '+release.version)+'</h3><p>'+esc(date(release.at)+' / '+release.revision.slice(0,8))+'</p>'+
      categories.filter(([k])=>release.notes[k].length).map(([k,title])=>'<h4>'+title+'</h4><ul>'+release.notes[k].map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>').join('')+'</article>';
  }
  H.addViews('command',{about:{
    live:true,renderOnData:false,
    render() {
      return h.pageHead('About Helios','Builds and releases on this Mac.',h.button('Check for updates',{attrs:'data-release-check'}))+
        `<div class="u-col releases">
          <header class="release-summary">
            <div data-build-label></div>
            <div data-release-status role="status">Checking local builds…</div>
          </header>
          <div data-versions></div>
          <div class="release-auto"><label for="release-checks">Automatic update checks</label>
            <ui-switch id="release-checks" aria-label="Automatic update checks"${H.prefs.flag('checkReleases')?' default-checked':''}><ui-switch-thumb></ui-switch-thumb></ui-switch>
          </div><p>Check this Mac every five minutes while Helios is visible. Installation always requires confirmation.</p>
          <div data-release-actions></div>
          <h2>What’s new</h2><label>Search release history<input class="input" type="search" data-release-query placeholder="Version, change or issue"></label>
          <div data-release-list></div>
        </div>`;
    },
    mount(el) {
      const $=q=>el.querySelector(q), status=$('[data-release-status]'), query=$('[data-release-query]'), check=$('[data-release-check]');
      const desktop=window.heliosDesktop;
      let releases=[],disposed=false;
      function filter(){
        const term=query.value.trim().toLowerCase();
        $('[data-release-list]').innerHTML=releases.filter(r=>['release #'+r.number,r.version,r.revision,...Object.values(r.notes).flat()]
          .join(' ').toLowerCase().includes(term)).map(notes).join('')||'<p>No releases match.</p>';
      }
      async function refresh(){
        if (!H.live) {status.textContent='Connect to the brain to check for updates.'; return;}
        check.disabled=true;
        status.textContent='Checking local builds…';
        try {
          const [report,mac]=await Promise.all([H.call('GET','/api/releases'),desktop?.releaseInfo?.()]);
          if(disposed) return;
          const {running,available,ui,helpers}=report, changes=H.releaseChanges(report,mac);
          const needsBuild=changes.includes('rebuild desktop'), needsRestart=changes.includes('restart desktop');
          const pending=changes.length;
          const helperChanges=helpers.filter(x=>x.state!=='current'&&x.state!=='missing');
          status.textContent=pending?'Updates available on this Mac.':helperChanges.length?'Check the optional helpers below.':
            available.number && available.number===available.latest?'Helios is up to date.':'Running local development code.';
          const current=H.build || running;
          $('[data-build-label]').innerHTML='<strong>Helios '+esc(current.version)+'</strong><span>'+esc(label(current))+'</span>'+
            '<p>Build '+esc(current.revision?.slice(0,8)||'unknown')+(current.dirty?' · Uncommitted changes':'')+'</p>';
          const separate=changes.includes('reload');
          $('[data-versions]').innerHTML=h.group('On this Mac',
            component('Local source',available,'shared')+
            (mac?.candidate?component('Prepared update',mac.candidate,'desktop'):'')+
            (mac?.previous?component('Previous installation',mac.previous,'desktop'):'')+
            component('Running brain',running,'brain',changes.includes('brain')?'Restart brain':'')+
            component('This interface',H.build,'ui',separate?'Reload':'')+
            component('Built interface',ui,'ui',changes.includes('ui')?'Rebuild':'')+
            component('CLI source',available,'cli')+
            (mac?component('Installed desktop',mac.installed,'desktop',needsBuild?'Rebuild':'')+component('Running desktop',mac.running,'desktop',needsRestart?'Restart':''):'')
          )+h.group('Optional Rust helpers',helpers.map(x=>h.lrow(esc(x.name),esc(x.version?'Version '+x.version+' / '+date(x.builtAt):'Node fallback available'),
            esc(({current:'Current',stale:'Rebuild',changed:'Changed',missing:'Not installed',unknown:'Unverified'})[x.state]))).join(''));
          $('[data-release-actions]').innerHTML=(changes.includes('prepared')?h.button('Update and restart',{attrs:'data-update="install"'}):'')+
            (mac?.canRollback?h.button('Restore previous version',{attrs:'data-update="rollback"'}):'')+
            (mac?.reason && pending?'<p>'+esc(mac.reason)+'</p>':'')+
            (separate?h.button('Reload interface',{attrs:'data-update="reload"'}):'')+
            (!mac && pending?'<p>Use the desktop app on the Studio to install updates.</p>':'');
          releases=report.releases;
          filter();
        } catch(error){ status.textContent=error.message; }
        finally {check.disabled=false;}
      }
      check.onclick=refresh;
      query.oninput=filter;
      $('#release-checks').addEventListener('checkedchange',e=>H.prefs.set('checkReleases',e.detail.value?'1':''));
      $('[data-release-actions]').onclick=async event=>{
        const b=event.target.closest('[data-update]');
        if(!b) return;
        if(H.workspace?.prepareRestart && !H.workspace.prepareRestart()) {
          status.textContent='Close invisible conversations and check that your drafts can be saved before restarting.';
          return;
        }
        if(H.panel && !H.panel.prepareRestart()) {
          status.textContent='Finish panel replies, remove attached context and save temporary threads before restarting. Check that storage is available.';
          return;
        }
        if(b.dataset.update==='reload') return location.reload();
        b.disabled=check.disabled=true;
        status.textContent='Waiting for confirmation…';
        const app=document.querySelector('#app');
        app.inert=true;
        let restarting=false;
        try {
          const result=await desktop.updateRelease(b.dataset.update);
          restarting=result.restarting;
          status.textContent=result.message;
        }
        catch {status.textContent='The update did not finish. Check local builds and try again.';}
        finally {
          if(!restarting) {
            H.panel?.cancelRestart();
            b.disabled=check.disabled=app.inert=false;
            b.focus();
          }
        }
      };
      const off=desktop?.onUpdateProgress?.(message=>{status.textContent=message;});
      refresh();
      return ()=>{disposed=true;off?.();};
    }
  }});
})();
