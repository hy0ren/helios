(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const { time, replaceSelect, mountDetails, value } = H.timeMachine;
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

  function activityFeed(root, signal) {
    const scroller=root.closest('#main-scroll'), blockSize=16, compactLimit=80;
    const blocks=[], visible=new Map(), gaps=new Map(), drafts=new Map();
    let frame=0, total=0;
    const closestBlock=node=>node?.closest?.('[data-feed-block]');
    const tabStops=node=>Array.from(node.querySelectorAll('a[href],summary,input:not(:disabled),button:not(:disabled)'))
      .filter(control=>control.getClientRects().length&&control.tabIndex>=0);
    function schedule() {
      if(!frame) frame=requestAnimationFrame(()=>{ frame=0; paint(); });
    }
    const sizes=new ResizeObserver(entries=>{
      for(const {target,contentRect} of entries) {
        if (target.parentNode!==root || target.dataset.feedBlock===undefined) continue;
        const block=blocks[Number(target.dataset.feedBlock)];
        if(block) block.height=contentRect.height;
      }
      schedule();
    });
    function remember(node) {
      for(const review of node.querySelectorAll('details[data-job]')) {
        const text=review.querySelector('input').value;
        if(review.open||text) drafts.set(review.dataset.job,{open:review.open,text});
        else drafts.delete(review.dataset.job);
      }
    }
    function showBlock(index) {
      if(visible.has(index)) return visible.get(index);
      const node=document.createElement('div');
      node.dataset.feedBlock=index;
      node.innerHTML=blocks[index].items.map(record).join('');
      for(const review of node.querySelectorAll('details[data-job]')) {
        const draft=drafts.get(review.dataset.job);
        if(!draft) continue;
        review.open=draft.open;
        review.querySelector('input').value=draft.text;
      }
      visible.set(index,node);
      sizes.observe(node);
      return node;
    }
    function paint(include=-1) {
      const top=root.getBoundingClientRect().top, viewport=scroller.getBoundingClientRect();
      const start=viewport.top-top-480, end=viewport.bottom-top+480;
      const focused=closestBlock(document.activeElement);
      const pin=focused?.parentNode===root?Number(focused.dataset.feedBlock):-1;
      const kept=[], nextGaps=new Map(), nodes=[];
      let offset=0, gapHeight=0;
      function flushGap(before) {
        if(!gapHeight) return;
        const gap=gaps.get(before)??document.createElement('div');
        gap.setAttribute('aria-hidden','true');
        gap.style.height=gapHeight+'px';
        nextGaps.set(before,gap);
        nodes.push(gap);
        gapHeight=0;
      }
      for(const [i,block] of blocks.entries()) {
        if(total<=compactLimit||i===pin||i===include||offset<=end&&offset+block.height>=start) {
          flushGap(i);
          kept.push(i);
          nodes.push(showBlock(i));
        } else gapHeight+=block.height;
        offset+=block.height;
      }
      flushGap(blocks.length);
      const keep=new Set(kept);
      for(const [index,node] of visible) {
        if(keep.has(index)) continue;
        remember(node);
        sizes.unobserve(node);
        node.remove();
        visible.delete(index);
      }
      for(const [key,node] of gaps) if(!nextGaps.has(key)) node.remove();
      for(const key of gaps.keys()) if(!nextGaps.has(key)) gaps.delete(key);
      for(const [key,node] of nextGaps) gaps.set(key,node);
      let cursor=root.firstChild;
      for(const node of nodes) {
        if(node===cursor) cursor=cursor.nextSibling;
        else root.insertBefore(node,cursor);
      }
    }
    function focus(index, last=false) {
      const block=Math.floor(index/blockSize);
      if(!blocks[block]) return;
      paint(block);
      const controls=tabStops(visible.get(block).children[index%blockSize]);
      (last?controls.at(-1):controls[0])?.focus();
      schedule();
    }
    root.addEventListener('keydown',event=>{
      if(event.key!=='Tab'||event.altKey||event.ctrlKey||event.metaKey) return;
      const node=closestBlock(event.target);
      if(node?.parentNode!==root) return;
      const index=Number(node.dataset.feedBlock), controls=tabStops(node), backwards=event.shiftKey;
      if(event.target!==(backwards?controls[0]:controls.at(-1))) return;
      const adjacent=index+(backwards?-1:1);
      if(!blocks[adjacent]||visible.has(adjacent)) return;
      event.preventDefault();
      const next=adjacent*blockSize+(backwards?blocks[adjacent].items.length-1:0);
      focus(next,backwards);
    },{signal});
    root.addEventListener('focusout',schedule,{signal});
    scroller.addEventListener('scroll',schedule,{signal,passive:true});
    sizes.observe(scroller);
    sizes.observe(root);
    signal.addEventListener('abort',()=>{ cancelAnimationFrame(frame); sizes.disconnect(); },{once:true});
    return {
      show(items, append) {
        if(!append) {
          for(const node of visible.values()) sizes.unobserve(node);
          root.replaceChildren();
          visible.clear();
          gaps.clear();
          blocks.length=0;
          drafts.clear();
          total=0;
        }
        for(const item of items) {
          if(total%blockSize===0) blocks.push({items:[],height:0});
          const block=blocks.at(-1);
          block.items.push(item);
          block.height+=item.jobId&&item.outcome==='done'?105:61;
          const node=visible.get(blocks.length-1);
          if(node) node.insertAdjacentHTML('beforeend',record(item));
          total++;
        }
        paint();
      },
      focus
    };
  }
  const plural = (n, one, many = one+'s') => `${n} ${n===1 ? one : many}`;
  function periodSummary(s) {
    const group = (title, list, row) => list.total ? h.group(list.total>list.top.length ? `${title} (${list.top.length} of ${list.total})` : title, list.top.map(row).join('')) : '';
    const linked = r => h.lrow(esc(r.title),esc([r.source,time(r.at)].filter(Boolean).join(' / ')),'',{href:r.href});
    const said = [s.done && plural(s.done,'job')+' finished', s.failed && s.failed+' failed', s.decisions.total && plural(s.decisions.total,'decision')+' made', s.files.total && plural(s.files.total,'file')+' changed'].filter(Boolean);
    if (!said.length) return '';
    return `<section aria-labelledby="history-summary"><h2 id="history-summary">Summary</h2><p>${said.join(', ')}.</p>
      ${group('Decisions',s.decisions,linked)}${group('Failed jobs',s.failures,linked)}
      ${group('Files changed most',s.files,f=>h.lrow(esc(f.title),plural(f.times,'change'),'',{href:f.href}))}
      ${group('Who did the work',s.agents,a=>h.lrow(esc(a.name),`${a.done} finished, ${a.failed} failed, ${plural(a.files,'file')} changed`))}</section><h2>All events</h2>`;
  }

  H.addViews('command', { timeline: {
    live:true,
    renderOnData: false,
    render() {
      return h.pageHead('Time Machine', 'Explore saved decisions, project checkpoints and activity across Helios.',
        `<a class="btn" href="#/command/log">Activity log</a>${H.live?button('Record decision','new-decision'):''}`) +
        `<div class="u-col history-view">
          <form><label>Search history<input class="input" type="search" name="query" maxlength="240" placeholder="What changed in my project?"></label>
          <label>Since<input class="input" type="datetime-local" name="since"></label>
          <label>Until<input class="input" type="datetime-local" name="until"></label>
          <div data-history-filter="mission"></div>
          <div data-history-filter="project"></div>
          <div data-history-filter="agent"></div>
          <button class="btn" type="submit">Search</button></form>
          <div class="history-periods" role="group" aria-label="Period">${[['Today',0],['Past 7 days',7],['Past 30 days',30]].map(([label,days])=>h.button(label,{size:'sm',attrs:`data-period="${days}"`})).join('')}</div>
          <section data-decision-detail aria-label="Decision details" hidden></section>
          <details class="history-checkpoints">
            <summary>Project checkpoints</summary>
            <div data-checkpoint-picker></div>
            <p data-checkpoint-status role="status">Choose a project conversation to see its saved checkpoints. Restoration requires a saved checkpoint.</p>
            <div data-checkpoint-rows></div>
          </details>
          <div data-kinds></div>
          <p data-history-status role="status"></p>
          <p data-history-summary></p>
          <p data-history-compare></p>
          <div data-suggestions></div>
          <div data-agents></div>
          <div data-summary></div>
          <div data-history-rows></div>
          <div data-more></div>
        </div>`;
    },
    mount(el) {
      const form=el.querySelector('.history-view form'), status=el.querySelector('[data-history-status]');
      const rows=el.querySelector('[data-history-rows]'), more=el.querySelector('[data-more]');
      if (!H.live) { status.textContent='Connect to the brain to search activity.'; return; }
      let current=0, count=0, q='', after='', before='', mission='', project='', agent='', kind='', lastCounts='';
      const abort=new AbortController(), signal=abort.signal;
      const details=mountDetails(el,signal), kinds=el.querySelector('[data-kinds]');
      const feed=activityFeed(rows,signal);
      const setFilter=(name,label,choices)=>replaceSelect(el.querySelector(`[data-history-filter="${name}"]`),name,label,choices);
      setFilter('mission','Mission',[['','Any mission']]);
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
        const previousCount=append?count:0;
        const previousMore=more.querySelector('button');
        const continued=append&&el.ownerDocument.activeElement===previousMore;
        status.textContent='Searching…';
        try {
          const report=await H.call('POST','/api/activity',{q,after,before,mission,project,agent,kind,offset:previousCount,period:!append&&!!(after||mission)},undefined,signal);
          if (request!==current) return;
          filters(report.counts);
          const facets=report.facets??{projects:[],agents:[],sessions:[]};
          setFilter('project','Project',[['','Any project'],...facets.projects.map(k=>[k,k])]);
          setFilter('agent','Agent',[['','Any agent'],...facets.agents.map(k=>[k,k])]);
          details.sessions(facets.sessions.filter(s=>!project||s.project===project));
          const summary=report.summary;
          const categories=summary ? [[summary.fileChanges,'recorded file change'],[summary.decisions,'decision'],
            [summary.jobs,'job'],[summary.projectSessions,'project conversation']] : [];
          el.querySelector('[data-history-summary]').textContent=categories.filter(([n])=>n)
            .map(([n,name])=>n+' '+name+(n===1?'':'s')).join(' · ');
          count=previousCount+report.rows.length;
          status.textContent=report.total ? `Showing ${count} of ${report.total} ${report.total===1?'event':'events'}.` : 'No matching events.';
          el.querySelector('[data-history-compare]').textContent=!report.previous ? '' : 'Compared with the same length of time before: '+
            ([...new Set([...Object.keys(report.counts),...Object.keys(report.previous)])].sort().flatMap(k=>{
              const now=report.counts[k]||0, was=report.previous[k]||0;
              return now===was ? [] : [`${k.toLowerCase()} ${now} (was ${was})`];
            }).join(', ')||'no difference')+'.';
          if (!append) el.querySelector('[data-summary]').innerHTML=report.period ? periodSummary(report.period) : '';
          el.querySelector('[data-history-summary]').hidden=!!el.querySelector('[data-summary]').firstElementChild;
          const suggestions=report.suggestions;
          el.querySelector('[data-suggestions]').innerHTML=suggestions.length ? h.group('Agents for similar work',
            suggestions.map(s=>h.lrow(esc(s.name+' on '+[s.tool,s.model].filter(Boolean).join(' / ')),esc(`${s.done} completed, ${s.failed} failed for ${s.kind} tasks`),
              `<a class="btn sm" href="#/briefing/overnight" data-assign="${esc(s.agent)}">Schedule</a>`)).join('')) : '';
          el.querySelector('[data-agents]').innerHTML=report.agents.length ?
            `<details class="history-stats"><summary>Agent history (${report.agents.length})</summary>${report.agents.map(agentRow).join('')}</details>` : '';
          const retainFocus=continued&&el.ownerDocument.activeElement===previousMore;
          feed.show(report.rows,append);
          if(count<report.total) {
            if(!previousMore) more.innerHTML=button('Show more','more');
          } else more.replaceChildren();
          if(retainFocus&&report.rows.length) feed.focus(previousCount);
        } catch(error) { if(request===current) status.textContent=error.message; }
      };
      form.onsubmit=e=>{
        e.preventDefault();
        kind=lastCounts='';
        q=form.elements.query.value.trim();
        after=form.elements.since.value ? new Date(form.elements.since.value).toISOString() : '';
        before=form.elements.until.value ? new Date(form.elements.until.value).toISOString() : '';
        mission=value(form,'mission');
        project=value(form,'project');
        agent=value(form,'agent');
        load();
      };
      H.call('GET','/api/missions',undefined,undefined,signal).then(({missions})=>{
        if(!signal.aborted) setFilter('mission','Mission',[['','Any mission'],...missions.map(m=>[m.id,m.title])]);
      },()=>{});
      el.addEventListener('click',async e=>{
        const assign=e.target.closest('[data-assign]');
        if (assign) { H.state.overnightAgent=assign.dataset.assign; return; }
        const checkpoint=e.target.closest('[data-checkpoint]');
        if(checkpoint) return details.previewCheckpoint(checkpoint);
        const period=e.target.closest('[data-period]');
        if (period) {
          const from=new Date(); from.setHours(0,0,0,0); from.setDate(from.getDate()-period.dataset.period);
          form.elements.since.value=new Date(from-from.getTimezoneOffset()*60000).toISOString().slice(0,16);
          form.elements.until.value='';
          form.requestSubmit();
          return;
        }
        const control=e.target.closest('[data-history]');
        if(!control)return;
        if(control.dataset.history==='new-decision') return details.editDecision();
        if(control.dataset.history==='revise-decision') return details.editDecision(details.active());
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
      return ()=>{current++; abort.abort();};
    }
  }});
})();
