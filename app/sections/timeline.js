(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const time = at => new Date(at).toLocaleString([], { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' });
  const button = (label, name) => h.button(label, {size:'sm',attrs:`data-history="${name}"`});
  function record(row) {
    const label = [row.kind, row.source === row.kind ? '' : row.source, row.outcome, time(row.at)].filter(Boolean).join(' / ');
    const review = row.jobId && row.outcome === 'done' ? `<details data-job="${esc(row.jobId)}">
      <summary>${esc(row.feedback || 'Review result')}</summary>
      <label>Correction or note<input class="input" maxlength="500" placeholder="Optional"></label>
      ${button('Accepted','accepted')}${button('Reverted','reverted')}
      <p>Records your decision. Files stay unchanged.</p></details>` : '';
    return `<article>${h.lrow(esc(row.title),esc(label),`<a class="btn sm" href="${esc(row.href)}" aria-label="Open ${esc(row.title)}">Open</a>`)}${review}</article>`;
  }
  function agentRow(agent) {
    const issues = Object.entries(agent.issues).sort((a,b)=>b[1]-a[1]).slice(0,5);
    const tools = Object.entries(agent.tools).map(([k,v])=>esc(k)+' × '+v).join(', ');
    const minutes = Math.floor(agent.seconds/60), duration = minutes+'m '+agent.seconds%60+'s';
    return `<details><summary>${esc(agent.name)} — ${agent.done} completed, ${agent.failed} failed</summary>
      <p>${agent.retries} retries, ${duration} elapsed. ${agent.accepted} accepted, ${agent.reverted} reverted.</p>
      <p>${tools}</p>${issues.length ? '<ul>'+issues.map(([issue,n])=>`<li>${esc(issue)} (${n})</li>`).join('')+'</ul>' : ''}</details>`;
  }

  H.addViews('command', { timeline: {
    live:true,
    render() {
      return h.pageHead('Timeline', 'Search chats, projects, jobs, files and approvals on this Mac.',
        '<a class="btn" href="#/command/log">Activity log</a>') +
        `<div class="u-col history-view">
          <form><label>Search history<input class="input" type="search" name="query" maxlength="240" placeholder="What changed in my project?"></label>
          <label>Since<input class="input" type="datetime-local" name="since"></label>
          <button class="btn" type="submit">Search</button></form>
          <p data-history-status role="status"></p>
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
      let current=0, count=0, q='', after='';
      const load = async (append=false) => {
        const request = ++current;
        status.textContent='Searching…';
        try {
          const report=await H.call('POST','/api/activity',{q,after,offset:append?count:0});
          if (request!==current) return;
          if (!append) { rows.replaceChildren(); count=0; }
          count+=report.rows.length;
          status.textContent=report.total ? `Showing ${count} of ${report.total} events.` : 'No matching events.';
          const suggestions=report.suggestions;
          el.querySelector('[data-suggestions]').innerHTML=suggestions.length ? h.group('Agents for similar work',
            suggestions.map(s=>h.lrow(esc(s.name+' on '+s.tool),esc(`${s.done} completed, ${s.failed} failed for ${s.kind} tasks`),
              `<a class="btn sm" href="#/briefing/overnight" data-assign="${esc(s.agent)}">Schedule</a>`)).join('')) : '';
          el.querySelector('[data-agents]').innerHTML=report.agents.length ?
            `<details class="history-stats"><summary>Agent history (${report.agents.length})</summary>${report.agents.map(agentRow).join('')}</details>` : '';
          rows.insertAdjacentHTML('beforeend',report.rows.map(record).join(''));
          more.innerHTML=count<report.total ? button('Show more','more') : '';
        } catch(error) { if(request===current) status.textContent=error.message; }
      };
      form.onsubmit=e=>{
        e.preventDefault();
        q=form.elements.query.value.trim();
        after=form.elements.since.value ? new Date(form.elements.since.value).toISOString() : '';
        load();
      };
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
