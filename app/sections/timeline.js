(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const time = at => new Date(at).toLocaleString([], { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' });
  const button = (label, name) => h.button(label, {size:'sm',attrs:`data-history="${name}"`});
  function record(row) {
    const label = [row.kind, row.source === row.kind ? '' : row.source, row.outcome, time(row.at)].filter(Boolean).join(' / ');
    const review = row.jobId && row.outcome === 'done' ? `<details data-job="${esc(row.jobId)}">
      <summary>${esc(row.feedback || 'Review result')}</summary>
      <label>Correction or note<input class="input" maxlength="500" required placeholder="What did you verify?"></label>
      ${button('Accepted','accepted')}${button('Reverted','reverted')}
      <p>Records your decision. Files stay unchanged.</p></details>` : '';
    return `<article>${h.lrow(esc(row.title),esc(label),'',{href:row.href})}${review}</article>`;
  }
  function agentRow(agent) {
    const issues = Object.entries(agent.issues).sort((a,b)=>b[1]-a[1]).slice(0,5);
    const tools = Object.entries(agent.tools).map(([k,v])=>esc(k)+' × '+v).join(', ');
    const models = Object.entries(agent.models).map(([k,v])=>esc(k)+' × '+v).join(', ');
    const minutes = Math.floor(agent.seconds/60), duration = minutes+'m '+agent.seconds%60+'s';
    return `<details><summary>${esc(agent.name)} — ${agent.done} completed, ${agent.failed} failed</summary>
      <p>${agent.retries} retries, ${duration} elapsed. ${agent.accepted} accepted, ${agent.reverted} reverted.</p>
      <p>${tools}</p>${models ? '<p>Selected models · '+models+'</p>' : ''}${issues.length ? '<ul>'+issues.map(([issue,n])=>`<li>${esc(issue)} (${n})</li>`).join('')+'</ul>' : ''}</details>`;
  }

  H.addViews('command', { timeline: {
    live:true,
    renderOnData: false,
    render() {
      return h.pageHead('Timeline', 'Search chats, projects, missions, jobs, files and approvals on this Mac.',
        '<a class="btn" href="#/command/log">Activity log</a>') +
        `<div class="u-col history-view">
          <form><label>Search history<input class="input" type="search" name="query" maxlength="240" placeholder="What changed in my project?"></label>
          <label>Since<input class="input" type="datetime-local" name="since"></label>
          <label>Until<input class="input" type="datetime-local" name="until"></label>
          <label>Mission<select class="input" name="mission"><option value="">Any mission</option></select></label>
          <button class="btn" type="submit">Search</button></form>
          <div data-kinds></div>
          <p data-history-status role="status"></p>
          <p data-history-compare></p>
          <div data-suggestions></div>
          <div data-agents></div>
          <div data-history-rows></div>
          <div data-more></div>
        </div>`;
    },
    mount(el) {
      const form=el.querySelector('.history-view form'), status=el.querySelector('[data-history-status]');
      const rows=el.querySelector('[data-history-rows]'), more=el.querySelector('[data-more]');
      if (!H.live) { status.textContent='Connect to the brain to search activity.'; return; }
      let current=0, count=0, q='', after='', before='', mission='', kind='', lastCounts='';
      const kinds=el.querySelector('[data-kinds]');
      function filters(counts) {
        const labels=Object.keys(counts).sort();
        const key=JSON.stringify(labels.map(k=>[k,counts[k]]));
        if(key===lastCounts) return;
        lastCounts=key;
        kinds.replaceChildren();
        if(labels.length<2 && !kind) return;
        kinds.innerHTML=`<ui-toggle-group aria-label="Filter by event type">${labels.map(k=>
          `<ui-toggle value="${esc(k)}"><button type="button" class="btn sm">${k==='System'?'System':esc(k)+'s'} ${counts[k]}</button></ui-toggle>`).join('')}</ui-toggle-group>`;
        const group=kinds.firstElementChild;
        // ui-sdk loads these the first time they appear, and a press before then does nothing: show them once they work.
        group.style.visibility='hidden';
        Promise.all(['ui-toggle-group','ui-toggle'].map(tag=>customElements.whenDefined(tag))).then(()=>{ group.style.visibility=''; });
        if(kind) group.value=[kind];
        group.addEventListener('valuechange',e=>{
          kind=e.detail.value[0]||'';
          load();
        });
      }
      const load = async (append=false) => {
        const request = ++current;
        status.textContent='Searching…';
        try {
          const report=await H.call('POST','/api/activity',{q,after,before,mission,kind,offset:append?count:0});
          if (request!==current) return;
          filters(report.counts);
          if (!append) { rows.replaceChildren(); count=0; }
          count+=report.rows.length;
          status.textContent=report.total ? `Showing ${count} of ${report.total} ${report.total===1?'event':'events'}.` : 'No matching events.';
          el.querySelector('[data-history-compare]').textContent=!report.previous ? '' : 'Compared with the same length of time before: '+
            ([...new Set([...Object.keys(report.counts),...Object.keys(report.previous)])].sort().flatMap(k=>{
              const now=report.counts[k]||0, was=report.previous[k]||0;
              return now===was ? [] : [`${k.toLowerCase()} ${now} (was ${was})`];
            }).join(', ')||'no difference')+'.';
          const suggestions=report.suggestions;
          el.querySelector('[data-suggestions]').innerHTML=suggestions.length ? h.group('Agents for similar work',
            suggestions.map(s=>h.lrow(esc(s.name+' on '+[s.tool,s.model].filter(Boolean).join(' / ')),esc(`${s.done} completed, ${s.failed} failed for ${s.kind} tasks`),
              `<a class="btn sm" href="#/briefing/overnight" data-assign="${esc(s.agent)}">Schedule</a>`)).join('')) : '';
          el.querySelector('[data-agents]').innerHTML=report.agents.length ?
            `<details class="history-stats"><summary>Agent history (${report.agents.length})</summary>${report.agents.map(agentRow).join('')}</details>` : '';
          rows.insertAdjacentHTML('beforeend',report.rows.map(record).join(''));
          more.innerHTML=count<report.total ? button('Show more','more') : '';
        } catch(error) { if(request===current) status.textContent=error.message; }
      };
      form.onsubmit=e=>{
        e.preventDefault();
        kind=lastCounts='';
        q=form.elements.query.value.trim();
        after=form.elements.since.value ? new Date(form.elements.since.value).toISOString() : '';
        before=form.elements.until.value ? new Date(form.elements.until.value).toISOString() : '';
        mission=form.elements.mission.value;
        load();
      };
      H.call('GET','/api/missions').then(({missions})=>form.elements.mission.append(...missions.map(m=>new Option(m.title,m.id))),()=>{});
      el.addEventListener('click',async e=>{
        const assign=e.target.closest('[data-assign]');
        if (assign) { H.state.overnightAgent=assign.dataset.assign; return; }
        const control=e.target.closest('[data-history]');
        if(!control)return;
        if(control.dataset.history==='more') return load(true);
        const review=control.closest('[data-job]');
        control.disabled=true;
        try {
          await H.call('POST','/api/activity/review',{jobId:review.dataset.job,review:control.dataset.history,detail:review.querySelector('input').value});
          await load();
        } catch(error) {status.textContent=error.message;}
        finally {control.disabled=false;}
      });
      load();
      return ()=>{current++;};
    }
  }});
})();
