/* Projects: portfolio overview, nine tailored workspaces and the previous project archive. */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc;
  const TODAY = new Date(2026, 9, 23);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const D = (m, d, y) => new Date(y || 2026, m - 1, d);
  const fmt = d => MON[d.getMonth()] + ' ' + d.getDate();
  const st = () => (H.state.projects = H.state.projects || { checks: {} });
  const pendingSteps = new Map();
  let savingSteps = Promise.resolve();
  function stepDone(id, i, label, done) {
    const key = id + ':' + i;
    if (!H.live) return st().checks[key] ?? done;
    const pending = pendingSteps.get(key);
    return pending?.label === label ? pending.done : done;
  }
  function saveStep(id, i, label, done) {
    const key = id + ':' + i, change = { label, done };
    pendingSteps.set(key, change);
    savingSteps = savingSteps.then(async () => {
      try {
        await H.call('PATCH', '/api/projects/' + encodeURIComponent(id), { step: [i, label, done] });
        await H.data.load('projects', { list: () => H.call('GET', '/api/projects') });
      } catch (error) { H.toast(error.message); }
      finally {
        if (pendingSteps.get(key) === change) {
          pendingSteps.delete(key);
          if (H.current.section === 'projects') H.rerender();
        }
      }
    });
  }
  /* the Calendar MCP approval is shared with Command center and Agent city */
  const cmd = () => H.state.command || (H.state.command = {});

  /* ---------- shared pieces ---------- */
  function head(p, actions) {
    const title = `<span class="pj-title" tabindex="0"${h.ai(p.name + '\n' + p.ctx, 'project')}><span class="pj-mark">${h.icon(p.icon)}</span>${esc(p.name)}</span>`;
    return h.pageHead(title, `<span class="pj-status">${h.pill(p.status[0], p.status[1])}</span>${esc(p.line)}`, actions || (
      h.button('View vault notes', { attrs: 'data-pj="vault"' }) +
      h.button('Hand to Helios', { variant: 'ai', glyph: true, attrs: 'data-pj="hand"' }) +
      (H.live ? h.button('Edit project', { variant: 'ghost', attrs: `data-pj="edit" data-id="${esc(p.id)}"` }) + h.button('Delete project', { variant: 'ghost', attrs: `data-pj="delete" data-id="${esc(p.id)}"` }) : '')));
  }

  function readouts(list) {
    return `<div class="pj-read">${list.map(([v, l, s, tone, d]) =>
      `<div class="pj-ro" tabindex="0"${h.ai(d || (l + ': ' + String(v).replace(/<[^>]+>/g, '')), 'metric')}>${h.stat(v, l, s, tone)}</div>`).join('')}</div>`;
  }

  /* milestones on a measured time axis: month ticks, elapsed fill, white "today" needle */
  function track(ms, from, to) {
    const span = to - from, pos = d => Math.max(0, Math.min(100, (d - from) / span * 100));
    const now = pos(TODAY);
    let months = '';
    for (let d = new Date(from.getFullYear(), from.getMonth() + 1, 1); d <= to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const x = pos(d);
      months += `<i class="pj-tk" style="left:${x}%"></i>`;
      if (Math.abs(x - now) < 1.5) continue; /* only when the month tick sits on the needle */
      months += `<span class="pj-mo" style="left:${x}%">${MON[d.getMonth()]}${d.getMonth() === 0 ? ` <small class="num pj-yr">${d.getFullYear()}</small>` : ''}</span>`;
    }
    const pts = ms.map((m, i) => {
      const x = pos(m.d), side = i % 2 ? 'dn' : 'up', rt = x > 70 ? ' rt' : '';
      return `<div class="pj-ms ${m.s} ${side}${rt}" style="left:${x}%" tabindex="0"${h.ai(m.t + '\n' + (m.s === 'done' ? 'Done ' : m.s === 'now' ? 'In progress, due ' : 'Planned for ') + fmt(m.d) + (m.d.getFullYear() > 2026 ? ', ' + m.d.getFullYear() : '') + '. ' + (m.c || ''), 'project')}>` +
        `<i class="pj-node"></i><span class="pj-ml"><time class="num">${fmt(m.d)}</time><span>${m.t}</span></span></div>`;
    }).join('');
    return `<div class="pj-track" role="img" aria-label="Milestones from ${fmt(from)} to ${fmt(to)}, today is Oct 23">` +
      `<div class="pj-line"><i style="width:${now}%"></i></div>${months}` +
      `<span class="pj-today" style="left:${now}%"><i></i><span>Today</span></span>${pts}</div>`;
  }

  /* the same milestones as a vertical rail, for displays too narrow for the time axis */
  function msList(ms) {
    return `<ol class="pj-msl">${ms.map(m => `<li class="pj-ms ${m.s}" tabindex="0"${h.ai(m.t + '\n' + (m.s === 'done' ? 'Done ' : m.s === 'now' ? 'In progress, due ' : 'Planned for ') + fmt(m.d) + (m.d.getFullYear() > 2026 ? ', ' + m.d.getFullYear() : '') + '. ' + (m.c || ''), 'project')}>` +
      `<time class="num">${fmt(m.d)}</time><i class="pj-node"></i><span class="pj-mt">${m.t}${m.c ? `<small>${m.c}</small>` : ''}${m.a || ''}</span></li>`).join('')}</ol>`;
  }

  /* line chart; series values in data units, x = index. Labels live in HTML so they never stretch. */
  function chart(o) {
    const W = 1000, Hh = o.h || 140, n = o.n, max = o.max;
    const X = i => (i / (n - 1) * W), Y = v => (Hh - 4 - v / max * (Hh - 12));
    const lines = o.series.map(s => `<polyline class="${s.cls}" points="${s.vals.map((v, i) => `${X(i + (s.at || 0)).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}" vector-effect="non-scaling-stroke"/>`).join('');
    const grid = (o.grid || []).map(g => `<line class="g" x1="0" x2="${W}" y1="${Y(g)}" y2="${Y(g)}" vector-effect="non-scaling-stroke"/>`).join('');
    const needle = o.now != null ? `<line class="now" x1="${X(o.now)}" x2="${X(o.now)}" y1="0" y2="${Hh}" vector-effect="non-scaling-stroke"/>` : '';
    const glab = (o.grid || []).map(g => `<span class="pj-gl num" style="top:${(Y(g) / Hh * 100).toFixed(1)}%">${o.fmtY ? o.fmtY(g) : g}</span>`).join('');
    const xlab = (o.xlabels || []).map(([i, t]) => `<span class="pj-xl" style="left:${(X(i) / W * 100).toFixed(2)}%">${t}</span>`).join('');
    const ends = (o.ends || []).map(e => `<span class="pj-end ${e.cls || ''}" style="left:${(X(e.i) / W * 100).toFixed(2)}%;top:${(Y(e.v) / Hh * 100).toFixed(1)}%"><i></i><b class="num">${e.t}</b></span>`).join('');
    return `<div class="pj-chart" style="--ch:${Hh}px" role="img" aria-label="${esc(o.label)}"><div class="pj-plot">${o.under || ''}<svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" aria-hidden="true">${grid}${needle}${lines}</svg>${glab}${ends}</div><div class="pj-xaxis">${xlab}</div></div>`;
  }
  const cum = a => a.reduce((o, v) => (o.push((o.length ? o[o.length - 1] : 0) + v), o), []);

  function stepsPanel(p) {
    const items = p.steps.map(([t, done], i) => [esc(t), stepDone(p.id, i, t, done), 'Next step for ' + p.name + ': ' + t]);
    const open = items.filter(x => !x[1]).length;
    return h.panel('Next steps', `${open} open`, `<div class="pj-checks" data-pj-checks="${esc(p.id)}">${h.checklist(items)}</div>`,
      { foot: h.button('Ask Helios for the next step', { variant: 'ghost', size: 'sm', glyph: true, attrs: 'data-pj="next"' }) });
  }

  function notesPanel(p) {
    return h.panel('Notes from the vault', `${p.notes.length} notes`, `<div class="rows">${p.notes.map(([t, m, c]) =>
      `<button class="row" type="button" data-pj="note" data-title="${esc(t)}"${h.ai(t + '\nNote in Projects/' + p.name + ', ' + m + '. ' + (c || ''), 'note')}>` +
      `<span class="row-lead">${h.icon('note', 's16')}</span><span class="row-main"><span class="row-title">${esc(t)}</span><span class="row-meta">${esc(m)}</span></span></button>`).join('')}</div>`,
      { status: 'none', foot: `Projects/${esc(p.name)} in your Obsidian vault` });
  }

  function filesPanel(p) {
    return h.panel('Files', `${p.files.length} files`, `<div class="rows">${p.files.map(([t, size, m, ic]) =>
      `<button class="row" type="button" data-pj="file" data-title="${esc(t)}"${h.ai(t + '\nFile in ' + p.name + ', ' + size + ', ' + m, '', ['Summarize this file', 'Show me where it is used'])}>` +
      `<span class="row-lead">${h.icon(ic || 'attach', 's16')}</span><span class="row-main"><span class="row-title">${esc(t)}</span><span class="row-meta">${esc(m)}</span></span><span class="row-trail t-sm muted">${esc(size)}</span></button>`).join('')}</div>`,
      { status: 'none' });
  }

  function agentsPanel(p) {
    if (!p.agents.length) {
      return h.panel('Agents on it', 'None yet', h.empty(p.noAgents,
        h.button('Set up an agent', { attrs: 'data-pj="city"' }) + h.button('Ask Helios to suggest an agent', { variant: 'ghost', glyph: true, attrs: 'data-pj="suggest"' })), { status: 'off' });
    }
    const b = p.building, href = `#/agents/${b[0]}`;
    const list = p.agents.map(source => {
      const a = Object.assign({}, source), id = a.n.toLowerCase();
      if (id === 'sync' && cmd().mcpApproved) Object.assign(a, { s: 'run', task: 'Installing the Google Calendar MCP in Cursor' });
      if (id === 'scout') a.pct = Math.round(((H.state.agents || {}).brands || 9) / 14 * 100);
      if (((H.state.agents || {}).paused || {})[id]) a.s = 'off';
      return a;
    });
    const working = list.filter(a => a.s === 'run').length, needs = list.filter(a => a.s === 'need').length;
    const rows = list.map(a => {
      const tone = a.s === 'run' ? 'arc' : ''; /* the Needs you pill carries the ember, not the avatar */
      const pill = a.s === 'run' ? h.pill('Working', 'run') : a.s === 'need' ? h.pill('Needs you', 'need') : h.pill(a.s === 'off' ? 'Paused' : a.when || 'Scheduled', 'sched');
      return `<a class="row pj-agent" href="${esc(href)}"${h.ai(a.n + '\n' + a.role + ' agent in the ' + b[1] + ' building. ' + a.task + '.' + (a.meta ? ' ' + a.meta + '.' : ''), 'agent')}>` +
        `<span class="row-lead">${h.avatar(a.n[0], tone)}</span>` +
        `<span class="row-main"><span class="row-title">${esc(a.n)} <span class="pj-role">${esc(a.role)}</span></span><span class="row-meta">${esc(a.task)}</span>` +
        (a.pct != null ? `<span class="pj-ap">${h.progress(a.pct, { steps: a.steps, size: 'sm', meta: a.meta, label: a.n + ' progress' })}</span>` : '') +
        `</span><span class="row-trail">${pill}</span></a>`;
    }).join('');
    return h.panel('Agents on it', `${working} working` + (needs ? `, <span class="ember">${needs} needs you</span>` : ''), `<div class="rows">${rows}</div>`, {
      status: working ? 'run' : 'ok', head: `<a class="btn sm" href="${esc(href)}">Open the building</a>`,
      foot: p.nextRun ? `Next run: ${esc(p.nextRun)}` : ''
    });
  }

  function cols(left, right) {
    return `<div class="pj-cols"><div class="stack">${left}</div><div class="stack">${right}</div></div>`;
  }

  /* ---------- data ---------- */
  const projectSeed = H.fixtures.projects();
  const P = H.data.object('projects', projectSeed.P), ACTIVE = projectSeed.ACTIVE, CONCEPTS = projectSeed.CONCEPTS;
  function table(headers, rows) {
    return `<div class="pj-table-wrap"><table class="table pj-content-table"><thead><tr>${headers.map(t => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${rows.map(cells => `<tr>${cells.map(t => `<td>${t}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function workspace(p, hero, work) {
    return `<a class="pj-project-nav" href="#/projects/p-overview">${h.icon('chevron-left', 's14')}Current projects</a>` + head(p) + hero + cols(work, stepsPanel(p) + notesPanel(p) + filesPanel(p));
  }
  function item(title, text, button) {
    return `<div class="item"><div class="t">${esc(title)}</div><p class="s">${esc(text)}</p>${button ? `<div class="act">${button}</div>` : ''}</div>`;
  }
  function details(title, text, action, attrs) {
    return `<div class="pj-detail"><div class="pj-detail-head"><b>${esc(title)}</b>${action ? h.button(action, {size:'sm',attrs}) : ''}</div><p class="t-body muted">${esc(text)}</p></div>`;
  }
  function currentProjects() {
    const section=H.sections.find(s=>s.id==='projects'),group=section&&section.tree.find(n=>n.group&&n.label==='Active');
    const records=Object.values(P).filter(p=>!p.span);
    (group?group.items:[]).filter(n=>n.isNew&&!P[n.id]).forEach(n=>records.push({id:n.id,name:n.label,icon:n.icon||'folder',status:['Planning','sched'],next:n.desc||'Set the first milestone',ctx:n.label+'. '+(n.desc||'Set the first milestone')}));
    return records;
  }
  function overview() {
    const projects = currentProjects();
    const rows = projects.map(p => {
      const id = p.id;
      return `<a class="pj-project-row" href="#/projects/${id}"><span class="pj-project-icon">${h.icon(p.icon)}</span><span class="pj-project-info"><b>${esc(p.name)}</b><small>${esc(({ 'p-clothing':'Clothing line','p-tutor':'Tutoring service','p-roblox':'Game development','p-drone':'Aerial footage','p-brand':'Public presence','p-faceless':'Short-form content','p-books':'Publishing','p-photo':'Client photography','p-posting':'Medium, Substack and LinkedIn','p-helios':'Personal AI hub' })[id] || 'Personal project')}</small></span><span class="pj-project-stage">${h.pill(p.status[0],p.status[1])}</span><span class="pj-project-next">${esc(p.next)}</span>${h.icon('chevron-right','s14')}</a>`;
    }).join('');
    const focus = ['p-clothing','p-tutor','p-helios'].filter(id=>P[id]).map(id => item(P[id].name, P[id].next, `<a class="btn sm" href="#/projects/${id}">Open project</a>`)).join('');
    return h.pageHead('Current projects', 'Your businesses, creative work and builds, together in HELIOS.', h.button('Plan my next steps',{variant:'ai',attrs:'data-pj="portfolio-plan"'})) +
      h.panel('Project portfolio', projects.length+' active', readouts([[String(projects.length),'current projects','One workspace for each','lg'],['2','clothing directions','VYCE and Solace'],['10','name concepts','Explore the clothing shortlist'],['1','shared hub','Project HELIOS']]) + `<div class="pj-portfolio">${rows}</div>`, {status:'run'}) +
      cols(h.panel('Next decisions', 'Start here', `<div class="pj-overview-focus">${focus}</div>`,{status:'you'}), h.panel('Connected by HELIOS','',item('One place to keep moving','Each project has its own working view, next steps, notes and files. Ask Helios with the project context already attached.') + item('Previous projects','Your earlier work is still available in Past, including the original calculus tutoring project.'),{status:'none'}));
  }
  function clothing() {
    const p=P['p-clothing'], s=st(), direction=s.direction || '', concept=s.concept || '';
    const names=CONCEPTS.map(([n,t]) => `<button type="button" class="pj-concept" data-pj="concept" data-value="${esc(n)}" aria-pressed="${concept===n}"><b>${esc(n)}</b><small>${esc(t || 'Name concept')}</small><span class="pj-choice" aria-hidden="true">${h.icon(concept===n ? 'check' : 'plus','s14')}</span></button>`).join('');
    const hero=h.panel('Brand direction', direction ? esc(direction)+' selected' : 'Decision open',
      `<div class="pj-identity">${['VYCE','Solace'].map(n=>`<button class="pj-identity-option" type="button" data-pj="direction" data-value="${n}" aria-pressed="${direction===n}"><span class="pj-wordmark">${n}</span><small>${n==='VYCE'?'Sharper streetwear. Statement pieces.':'Quiet essentials. Everyday comfort.'}</small><span class="pj-caption">${direction===n?'Selected direction':'Explore this direction'}</span></button>`).join('')}</div>` +
      `<div class="pj-decision"><p>${direction ? `<b>${esc(direction)}</b> is the working direction. ${concept ? `<b>${esc(concept)}</b> is on your shortlist.` : 'Choose a name concept below.'}` : 'Two directions, one clothing line. Choose a working direction to shape the first capsule.'}</p>${h.button('Compare with Helios',{variant:'ai',size:'sm',attrs:'data-pj="compare"'})}</div>`,{cls:'pj-hero',status:direction?'run':'you'});
    const concepts=h.panel('Names in exploration','10 concepts',`<div class="pj-concepts">${names}</div>`,{foot:concept ? `Current shortlist: <b>${esc(concept)}</b>. Select another concept to compare.` : 'Select a concept to put it on your working shortlist.',status:'none'});
    const capsule=h.panel('First capsule','3 pieces',table(['Piece','Fit / material','Next step'],[
      ['Heavyweight tee','Relaxed, cotton','Request samples'],['Everyday hoodie','Boxy, brushed fleece','Choose weight'],['Studio cap','Unstructured, cotton twill','Explore embroidery']
    ]),{foot:'The collection brief follows the selected brand direction.',status:'off'});
    return workspace(p,hero,concepts+capsule+agentsPanel(p));
  }
  const SESSIONS = [
    ['Mon','26','16:00','Alex M.','Algebra','Linear equations'],['Tue','27','17:00','Jamie K.','Calculus','Limits and continuity'],
    ['Wed','28','16:30','Taylor R.','Study skills','Weekly study plan'],['Thu','29','17:00','Alex M.','Algebra','Practice and review'],['Fri','30','','','','']
  ];
  function tutor() {
    const p=P['p-tutor'], selected=Number.isInteger(st().session)?st().session:1, session=SESSIONS[selected];
    const days=SESSIONS.map(([day,date,time,name,subject],i)=>`<div class="pj-day"><h4>${day} <span class="num">${date}</span></h4>${time ? `<button class="pj-session" type="button" data-pj="session" data-value="${i}" aria-pressed="${selected===i}"><span class="pj-session-time num">${time}</span><b>${name}</b><small>${subject}</small></button>` : '<span class="pj-caption">Open for intake</span>'}</div>`).join('');
    const hero=h.panel('Session planner','Oct 26–30',readouts([['3','students','In the sample roster','lg'],['4','sessions','Planned next week'],['4h','teaching time','One-hour sessions'],['1','open afternoon','Friday intake']])+`<div class="pj-week-grid">${days}</div>`+details(session[3]+' / '+session[4], session[5]+'. Recap the last session, work through examples and finish with independent practice.','Prepare lesson','data-pj="lesson"'),{cls:'pj-hero',status:'run'});
    const roster=h.panel('Learning plans','3 students',table(['Student','Focus','Next milestone'],[['Alex M.','Algebra','Solve multi-step equations'],['Jamie K.','Calculus','Explain a limit in their own words'],['Taylor R.','Study skills','Follow a weekly study plan']]),{status:'none'});
    return workspace(p,hero,roster+h.panel('Service setup','Before the first intake',item('A clear first session','Start with the student’s goals and a short diagnostic. Use the result to agree on the next four lessons.')+item('Availability and packages','Define a weekly schedule and lesson packages before opening intake.'),{status:'off'})+agentsPanel(p));
  }
  function board(lanes, cards, action) {
    return `<div class="pj-board">${lanes.map((lane,i)=>`<div class="pj-lane"><h4>${esc(lane)}</h4><span class="pj-lane-meta num">${cards.filter(c=>c.stage===i).length} ${action==='game'?'games':'items'}</span>${cards.filter(c=>c.stage===i).map(c=>`<button type="button" class="pj-work-card" data-pj="${action}" data-value="${esc(c.id)}" aria-pressed="${(st()[action] || (action==='game'?'obby':''))===c.id}"><small class="pj-card-type">${esc(c.type)}</small><b>${esc(c.name)}</b><p>${esc(c.desc)}</p><span class="pj-card-foot">${esc(c.next)}</span></button>`).join('')}${!cards.some(c=>c.stage===i)?'<p class="pj-caption">Nothing here yet</p>':''}</div>`).join('')}</div>`;
  }
  const GAMES=[
    {id:'tycoon',stage:0,name:'Neighborhood tycoon',type:'Tycoon concept',desc:'Build a small business, reinvest and expand.',next:'Define the first upgrade'},
    {id:'obby',stage:1,name:'Checkpoint rush',type:'Obby prototype',desc:'Short stages, clear checkpoints, one more try.',next:'Core loop in progress'},
    {id:'hangout',stage:2,name:'After-school hangout',type:'Social prototype',desc:'A small shared space with activities.',next:'Collect first-session feedback'}
  ];
  function roblox() {
    const p=P['p-roblox'], selected=GAMES.find(g=>g.id===st().game)||GAMES[1], tested=!!(st().playtests||{})[selected.id];
    const hero=h.panel('Development board','From idea to playable',readouts([['3','game concepts','One loop at a time','lg'],['1','in development','Checkpoint rush'],['1','ready for feedback','After-school hangout'],['0','published games','First release ahead']])+board(['Concept','Building','Playtest','Live'],GAMES,'game')+details(selected.name,selected.desc+' Next: '+selected.next.toLowerCase()+'.','Plan playtest','data-pj="playtest-plan"'),{cls:'pj-hero',status:'run'});
    const play=h.panel('Next playtest',tested?'Notes saved':'Feedback to collect',item('First five minutes','Can a new player understand the objective without help? Watch the tutorial, first reward and restart loop.',h.button(tested?'Review playtest notes':'Save playtest notes',{size:'sm',attrs:'data-pj="playtest-notes"'})),{status:tested?'ok':'off'});
    return workspace(p,hero,play+h.panel('Release checklist','First public build',h.checklist([['Core loop works from start to finish',true],['Tutorial tested with a new player',false],['Save and rejoin flow reviewed',false],['Thumbnail and description ready',false]].map(([t,d],i)=>[t,('release:'+i) in st().checks?st().checks['release:'+i]:d])).replace('class="checklist"','class="checklist" data-pj-list="release"'),{status:'off'})+agentsPanel(p));
  }
  function drone() {
    const p=P['p-drone'], ready=!!st().flightReady;
    const hero=h.panel('Next flight','Practice session',readouts([['3','planned shots','Reveal, orbit, tracking','lg'],['2','batteries','Charge before departure'],['25m','session plan','Includes setup and review'],[ready?'Ready':'4 checks','preflight','Equipment preparation']])+`<div class="pj-mission">${[['eye','Slow reveal','Rise slowly to reveal the scene'],['reticle','Controlled orbit','Keep the subject centered'],['video','Steady tracking','Match a slow walking pace']].map(([ic,t,d])=>`<div class="pj-mission-step">${h.icon(ic)}<b>${t}</b><small>${d}</small></div>`).join('')}</div>`,{cls:'pj-hero',status:ready?'ok':'off'});
    const gear=h.panel('Preflight','Equipment and location',`<div class="pj-gear">${[['bolt','Batteries','Charged and seated'],['database','Memory card','Space checked'],['location','Flight area','Area and conditions reviewed'],['home','Return to home','Set and confirmed']].map(([ic,t,d],i)=>`<label class="pj-gear-row">${h.icon(ic,'s16')}<span><b>${t}</b><small>${d}</small></span><input type="checkbox" data-pj-preflight="${i}" aria-label="${t}"${(st().preflight||{})[i]?' checked':''}></label>`).join('')}</div><div class="pj-decision"><p>${ready?'All equipment checks are complete. Review the location before flying.':'Complete the four checks to prepare the session.'}</p>${h.button('Prepare flight log',{size:'sm',attrs:'data-pj="flight-log"'})}</div>`,{status:ready?'ok':'off'});
    const log=h.panel('Flight log','Recent practice',table(['Session','Focus','Footage'],[['Oct 18','Smooth motion','12 clips to review'],['Oct 11','Framing and exposure','8 clips organized']]),{status:'none'});
    return workspace(p,hero,gear+log+agentsPanel(p));
  }
  const BRAND_CONTENT=[['Build-in-public update','Building','Draft'],['What tutoring taught me','Learning','Outline'],['A week of creative work','Creative work','Idea']];
  function brand() {
    const p=P['p-brand'];
    const channels=[['Instagram','12','posts planned',40],['YouTube','3','video ideas',20],['LinkedIn','4','draft updates',30]];
    const hero=h.panel('Public presence','Voice and consistency',`<div class="pj-channel-grid">${channels.map(([n,v,l,pct])=>`<div class="pj-channel"><h4>${n}</h4><strong class="num">${v}</strong><small>${l}</small>${h.progress(pct,{size:'sm',label:n+' content preparation'})}</div>`).join('')}</div>`+details('Build. Learn. Share.','Document the work behind your projects. Turn useful lessons and finished work into a consistent public presence.','Draft positioning','data-pj="positioning"'),{cls:'pj-hero',status:'run'});
    const queue=h.panel('Content plan','3 starting pieces',table(['Piece','Pillar','Stage'],BRAND_CONTENT.map(([t,c,s])=>[t,c,h.pill(s,'sched')])),{head:h.button('Add idea',{size:'sm',attrs:'data-pj="add-brand-idea"'})});
    const ideas=(st().brandIdeas||[]).map(t=>item(t,'Added to the content backlog')).join('');
    return workspace(p,hero,queue+(ideas?h.panel('Idea backlog',`${st().brandIdeas.length} ideas`,ideas,{status:'none'}):'')+h.panel('Voice guide','Three principles',item('Show the process','Share the decision, experiment or lesson behind the result.')+item('Be specific','Use a real example from a project you are working on.')+item('Make it useful','Give the reader one idea they can put to work.'),{status:'none'})+agentsPanel(p));
  }
  const CONTENT=[
    {id:'hook',stage:0,name:'The first three seconds',type:'Faceless Reels',desc:'Test a direct hook against a question.',next:'Write two openings'},
    {id:'story',stage:1,name:'One idea, one story',type:'Faceless Instagram',desc:'A short narrated story with simple captions.',next:'Voice draft ready'},
    {id:'loop',stage:2,name:'A loop worth watching',type:'Faceless Reels',desc:'Match the final frame to the opening.',next:'Caption pass'},
    {id:'carousel',stage:3,name:'Save this for later',type:'Faceless Instagram',desc:'A useful visual breakdown of one topic.',next:'Review before scheduling'}
  ];
  function faceless() {
    const p=P['p-faceless'], platform=st().platform||'All channels', list=CONTENT.filter(c=>platform==='All channels'||c.type===platform), selected=CONTENT.find(c=>c.id===st().content);
    const switcher=`<div class="seg pj-platform-switch" role="group" aria-label="Content channel">${['All channels','Faceless Reels','Faceless Instagram'].map(n=>`<button type="button" class="${platform===n?'active':''}" data-pj="platform" data-value="${n}" aria-pressed="${platform===n}">${n}</button>`).join('')}</div>`;
    const hero=h.panel('Production queue',`${list.length} pieces`,switcher+board(['Script','Voice','Edit','Review'],list,'content')+(selected&&list.includes(selected)?details(selected.name,selected.desc,'Draft next step','data-pj="content-next"'):''),{cls:'pj-hero',status:'run'});
    const channelPanel=h.panel('Channel briefs','2 channels',item('Faceless Reels','Short videos built around a strong opening, clear narration and tight pacing.')+item('Faceless Instagram','A consistent visual identity across short videos, carousels and captioned posts.'),{status:'none'});
    return workspace(p,hero,channelPanel+h.panel('Batch workflow','Keep production moving',item('Research once, adapt with care','Keep source notes with the script, adapt the pacing for each channel and review captions before scheduling.',h.button('Plan the next batch',{variant:'ai',size:'sm',attrs:'data-pj="batch"'})),{status:'off'})+agentsPanel(p));
  }
  const BOOKS=[['First title','Practical guide',1,'Outline'],['Second title','Guided journal',0,'Research'],['Third title','Short story collection',0,'Research']];
  function books() {
    const p=P['p-books'], selected=Number.isInteger(st().book)?st().book:0, book=BOOKS[selected];
    const hero=h.panel('Publishing desk',book[0],readouts([['3','book concepts','In the title pipeline','lg'],['1','outline in progress','First title'],['0','published','Editorial review comes first'],['6','release stages','Research through publishing']])+`<div class="pj-book-strip">${['Research','Outline','Draft','Edit','Design','Publish'].map((t,i)=>`<div class="pj-book-step ${i<book[2]?'done':i===book[2]?'now':''}"><b>${t}</b><small>${i<book[2]?'Complete':i===book[2]?'In progress':'Upcoming'}</small></div>`).join('')}</div>`+details(book[0]+' / '+book[1],'Keep the outline, manuscript, editorial notes and cover brief together. The current stage is '+book[3].toLowerCase()+'.','Work on this title','data-pj="book-next"'),{cls:'pj-hero',status:'run'});
    const catalog=h.panel('Title pipeline','3 concepts',table(['Title','Format','Stage',''],BOOKS.map(([t,f,,stage],i)=>[t,f,h.pill(stage,i===selected?'run':'sched'),h.button(i===selected?'Selected':'Open title',{size:'sm',attrs:`data-pj="book" data-value="${i}" aria-pressed="${i===selected}"`})])),{status:'none'});
    return workspace(p,hero,catalog+h.panel('Editorial review','Before publication',item('Structure and usefulness','Read for clarity, repetition and a coherent chapter sequence.')+item('Accuracy and originality','Check sources, claims and rights for the full manuscript and artwork.')+item('Final reading pass','Proofread the formatted edition and inspect every page before release.'),{status:'off'})+agentsPanel(p));
  }
  const PACKAGES=[['Portraits','60 min','One person, one location'],['Personal brand','90 min','Portraits and working scenes'],['Product','Half day','A small product collection']];
  function photo() {
    const p=P['p-photo'], pack=st().photoPackage||'Portraits';
    const hero=h.panel('Studio planner','Inquiries to delivery',readouts([['3','sample inquiries','In the booking pipeline','lg'],['1','shoot planned','Portfolio session'],['2','galleries','In selection and editing'],['3','package drafts','Choose a starting offer']])+`<div class="pj-package-options" role="group" aria-label="Photography package">${PACKAGES.map(([n,d,t])=>`<button class="pj-package" type="button" data-pj="package" data-value="${n}" aria-pressed="${pack===n}"><b>${n}</b><span class="num">${d}</span><small>${t}</small></button>`).join('')}</div>`+details(pack+' session',PACKAGES.find(x=>x[0]===pack)[2]+'. Prepare the client brief, shot list and delivery plan.','Prepare shoot brief','data-pj="shoot"'),{cls:'pj-hero',status:'run'});
    const bookings=h.panel('Booking pipeline','Next sessions',`<div class="rows">${[['26','Oct','Portfolio portraits','Planning','Confirm location'],['28','Oct','Personal brand session','Inquiry','Review the client brief'],['30','Oct','Product collection','Inquiry','Confirm the shot list']].map(([d,m,n,status,next])=>`<button class="row pj-booking" type="button" data-pj="booking" data-title="${n}"><span class="pj-booking-date"><b class="num">${d}</b><small>${m}</small></span><span class="row-main"><span class="row-title">${n}</span><span class="row-meta">${next}</span></span><span class="row-trail">${h.pill(status,status==='Planning'?'run':'sched')}</span></button>`).join('')}</div>`,{status:'none'});
    const galleries=h.panel('Client galleries','Delivery workflow',table(['Gallery','Stage','Next step'],[['Portrait selects','Selection','Choose the final images'],['Brand story','Editing','Color and retouch pass']]),{foot:'Brief, shoot, select, edit, deliver.'});
    return workspace(p,hero,bookings+galleries+agentsPanel(p));
  }

  function workingAgents() {
    const paused = (H.state.agents || {}).paused || {};
    return ['scout','ledger','builder','recruiter','librarian'].concat(cmd().mcpApproved ? ['sync'] : []).filter(id=>!paused[id]).length;
  }

  function helios() {
    const p = P['p-helios'], approved = !!cmd().mcpApproved;
    const rail = p.phases.map(([t, s, w, c], i) =>
      `<li class="pj-ph ${s}" tabindex="0"${h.ai('Phase ' + (i + 1) + ': ' + t + '\n' + w + '. ' + c + '.', 'project')}>` +
      `<span class="pj-seg"><i${s === 'now' ? ' style="width:70%"' : ''}></i></span>` +
      `<span class="pj-ph-n num">${i + 1}</span><b>${t}</b>` +
      `<span class="pj-ph-s">${s === 'done' ? h.pill(w, 'done') : s === 'now' ? h.pill(w + ' done', 'run') : h.pill(w, 'sched')}</span>` +
      `<span class="pj-ph-c">${c}</span></li>`).join('');
    const hero = h.panel('Build order', 'Phase 4 of 7',
      readouts([
        ['3 of 7', 'phases done', 'Since Aug 14', 'lg', 'Helios build: 3 of 7 phases done'],
        ['70%', 'Social pillar', 'Phase 4, in progress', 'run', 'Phase 4, Social pillar: 70% done'],
        ['3,412', 'notes in the vault', '214 filed today by Librarian', '', 'Obsidian vault: 3,412 notes'],
        ['13', 'agents built', workingAgents()+' working right now', '', '13 agents across 5 buildings in Agent city, '+workingAgents()+' working right now']
      ]) + `<ol class="pj-phases">${rail}</ol>`, { cls: 'pj-hero', status: 'run' });

    const need = approved
      ? h.panel('Needs you', 'All clear', `<div class="item" tabindex="0"${h.ai('Install Google Calendar MCP in Cursor\nApproved. Sync is installing it.', 'job')}><div class="t">Install Google Calendar MCP in Cursor</div><div class="s">Approved. Sync is installing it now.</div></div>`)
      : h.panel('Needs you', '1 waiting', `<div class="item" tabindex="0"${h.ai('Install Google Calendar MCP in Cursor\nFrom Sync. It keeps Cursor’s calendar access the same as Claude Code’s and Codex’s.', 'job')}>` +
        `<div class="t">Install Google Calendar MCP in Cursor</div><div class="s">Cursor is the only coding tool without it.</div>` +
        `<div class="act"><span class="s">From Sync</span>${h.button('Approve', { variant: 'primary', attrs: 'data-pj="approve"' })}</div></div>`, { status: 'you' });

    const stack = h.panel('What Helios runs', 'On the Mac Studio', `<div class="rows">` + [
      ['tools', 'Coding tools', 'Claude Code, Codex, Cursor, Antigravity, OpenCode', '5', 'tools', '3 differ'],
      ['cpu', 'Local models', 'Helios General 235B, Helios Coder 80B, Whisper large, voice', '4', 'models', ''],
      ['book', 'Offline knowledge', 'Wikipedia, Stack Overflow, WikiMed, Gutenberg and 3 more', '7', 'knowledge', '']
    ].map(([ic, t, m, n, pg, warn]) => `<a class="row" href="#/command/${pg}"${h.ai(t + '\n' + m + '.' + (warn ? ' ' + warn + '.' : ''), 'metric')}>` +
      `<span class="row-lead">${h.icon(ic, 's16')}</span><span class="row-main"><span class="row-title">${t}</span><span class="row-meta">${m}</span></span>` +
      `<span class="row-trail">${warn ? `<span class="t-sm ember nw">${warn}</span>` : ''}<span class="t-lg">${n}</span></span></a>`).join('') + `</div>`, { status: 'none' });

    return head(p) + hero + cols(need + agentsPanel(p) + stack, stepsPanel(p) + notesPanel(p) + filesPanel(p));
  }

  function past(id) {
    const p = P[id], c = cum(p.monthly), total = c[c.length - 1], n = c.length;
    const [m0, y0] = p.start, at = i => new Date(y0, m0 + i, 1);
    const ix = []; for (let i = 0; i < n; i += 3) ix.push(i); if ((n - 1) % 3 >= 2) ix.push(n - 1);
    /* year on the first label and wherever the year changes */
    const xl = ix.map((i, k) => { const d = at(i); return [i, MON[d.getMonth()] + (!k || at(ix[k - 1]).getFullYear() !== d.getFullYear() ? ' ' + d.getFullYear() : '')]; });
    const top = Math.ceil(total * 1.1 / 1000) * 1000, best = Math.max(...p.monthly), bi = p.monthly.indexOf(best);
    const hero = h.panel('What it earned', p.span,
      readouts(p.read.map(([v, l, s], i) => [v, l, s, i === 0 ? 'lg' : '', l + ': ' + v + (s ? ', ' + s : '')])) +
      chart({
        n, max: top, h: 130, grid: [top / 4, top / 2, top * 3 / 4, top], fmtY: v => '$' + v.toLocaleString('en-US'),
        label: `Cumulative earnings, ${esc(p.span)}, ending at $${total.toLocaleString('en-US')}`,
        series: [{ cls: 'main', vals: c }],
        xlabels: xl, ends: [{ i: n - 1, v: total, t: '$' + total.toLocaleString('en-US'), cls: 'main' }],
        under: `<div class="pj-months" style="--bw:${(100 / (n - 1)).toFixed(3)}%" aria-hidden="true">${p.monthly.map((v, i) => `<i style="height:${Math.max(1, v / best * 32).toFixed(2)}%"${v ? (i === bi ? ' class="b"' : '') : ' class="z"'}></i>`).join('')}</div>`
      }) + `<div class="pj-legend"><span class="k main">Total earned</span><span class="k bars">Profit by month (scaled to the best month)</span><span class="pj-best">Best month <b class="num">$${best}</b>, ${(() => { const d = new Date(y0, m0 + bi, 1); return MON[d.getMonth()] + ' ' + d.getFullYear(); })()}</span></div>`,
      { cls: 'pj-hero pj-past-hero', status: 'off' });

    const retro = h.panel('Retrospective', '', `<dl class="pj-retro">${p.retro.map(([k, v]) =>
      `<div tabindex="0"${h.ai(k + ': ' + p.name + '\n' + v, 'note')}><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`,
      { status: 'none', foot: `Carried into <a href="#/projects/${p.carry[1]}">${p.carry[0]}</a>. ${p.carry[2]}` });

    const isTerms = id === 'p-tutor-past';
    const ledger = h.panel(isTerms ? 'By semester' : 'The numbers', '', `<table class="table pj-table"><tbody>${
      p.ledger.map(([k, v]) => `<tr tabindex="0"${h.ai(k + ': ' + (v < 0 ? 'minus ' : '') + '$' + Math.abs(v).toLocaleString('en-US') + '\n' + p.name, 'metric')}><td>${k}</td><td class="r">${h.money(v, { cents: false })}</td></tr>`).join('') +
      `<tr class="pj-total" tabindex="0"${h.ai(`${isTerms ? 'Total' : 'Net profit'}: $${total.toLocaleString('en-US')}\n${esc(p.name)}, ${esc(p.span)}`, 'metric')}><td>${isTerms ? 'Total' : 'Net profit'}</td><td class="r">${h.money(total, { cents: false })}</td></tr>`
    }</tbody></table>`, { status: 'none' });

    return head(p, h.button('Ask Helios what to reuse', { variant: 'ai', glyph: true, attrs: 'data-pj="reuse"' })) +
      hero + cols(retro, ledger + notesPanel(Object.assign({ name: p.name }, { notes: p.notes })));
  }

  /* State is shared across rerenders within this static prototype. */
  function mount(el, ctx) {
    const p=P[ctx.page];
    function refresh(control) {
      const keys=['data-pj','data-value','data-pj-preflight'], saved=control&&keys.filter(k=>control.hasAttribute(k)).map(k=>[k,control.getAttribute(k)]);
      H.rerender();
      if (saved && saved.length) {
        const candidates=document.querySelectorAll('.sec-projects button, .sec-projects input');
        const match=[...candidates].find(n=>saved.every(([k,v])=>n.getAttribute(k)===v));
        if(match) match.focus({preventScroll:true});
      }
    }
    function projectContext() {
      if (!p) return currentProjects().map(project=>project.ctx).join('\n');
      const s = st(), extra = [];
      if (p.id === 'p-clothing') extra.push('Working direction: '+(s.direction||'undecided')+'. Shortlist: '+(s.concept||'none')+'.');
      if (p.id === 'p-tutor') {const session=SESSIONS[Number.isInteger(s.session)?s.session:1];extra.push('Selected session: '+session[3]+', '+session[4]+', '+session[5]+'.');}
      if (p.id === 'p-roblox') {const game=GAMES.find(g=>g.id===s.game)||GAMES[1];extra.push('Selected game: '+game.name+'. '+game.desc);}
      if (p.id === 'p-drone') extra.push('Preflight checks complete: '+Object.values(s.preflight||{}).filter(Boolean).length+' of 4.');
      if (p.id === 'p-brand' && s.brandIdeas) extra.push('Saved ideas: '+s.brandIdeas.join('; '));
      if (p.id === 'p-faceless') extra.push('Selected channel: '+(s.platform||'All channels')+'.');
      if (p.id === 'p-books') {const book=BOOKS[Number.isInteger(s.book)?s.book:0];extra.push('Selected title: '+book[0]+', '+book[1]+', '+book[3]+'.');}
      if (p.id === 'p-photo') extra.push('Selected package: '+(s.photoPackage||'Portraits')+'.');
      if (p.steps) extra.push('Open next steps: '+p.steps.filter(([t,d],i)=>!stepDone(p.id,i,t,d)).map(([t])=>t).join('; '));
      return p.ctx+'\n'+extra.join('\n');
    }
    function ask(prompt, context) {
      H.panel.ask(prompt,{title:p?p.name:'Current projects',context:context||projectContext()});
    }
    function preview(title,text) {
      H.openDialog({title,text:esc(text),fields:'',submit:'Done',onSubmit:()=>true});
    }
    const onClick=e=>{
      if(e.target.closest('[data-new-project]')){if(H.dialogs)H.dialogs.addProject();return;}
      const b=e.target.closest('[data-pj]');
      if(!b || !el.contains(b)) return;
      const act=b.dataset.pj, value=b.dataset.value, title=b.dataset.title, s=st();
      if(act==='edit'){const p=P[b.dataset.id];if(!p)return;const f=H.dialogField;H.openDialog({title:'Edit project',fields:f('Name','name','','',p.name)+f('What it is','line','','',p.line)+f('Stage','stage','','',p.status[0])+f('Next step','next','','',p.next),submit:'Save',onSubmit(form){const v=k=>form.querySelector(`[name=${k}]`).value.trim();if(!v('name'))return 'Give the project a name.';const patch={name:v('name'),line:v('line'),next:v('next'),...(v('stage')?{stage:v('stage')}:{})};H.call('PATCH','/api/projects/'+encodeURIComponent(p.id),patch).then(()=>H.toast('Saved'),e=>H.toast(e.message));return true;}});}
      else if(act==='delete'){const p=P[b.dataset.id];if(!p)return;H.openDialog({title:`Delete ${p.name}?`,text:'Its notes and files go with it. It moves to Trash in Command center, so you can still restore it.',fields:'',submit:'Delete project',onSubmit(){H.navigate('projects','p-overview');H.call('DELETE','/api/projects/'+encodeURIComponent(p.id)).then(()=>H.toast(`Deleted ${p.name}`),err=>H.toast(`Couldn't delete ${p.name}: ${err.message}`));return true;}});}
      else if(act==='portfolio-plan') ask('Help me choose the next concrete step across my current projects.');
      else if(act==='direction' || act==='concept') {s[act]=s[act]===value?'':value;s.checks['p-clothing:'+(act==='direction'?0:1)]=!!s[act];refresh(b);}
      else if(['session','book'].includes(act)) {s[act]=Number(value); refresh(b);}
      else if(['game','content','package','platform'].includes(act)) {s[act==='package'?'photoPackage':act]=value; if(act==='platform') s.content=''; refresh(b);}
      else if(act==='compare') ask('Compare VYCE and Solace as directions for the clothing line. Consider the name concepts and help me choose a cohesive first capsule.',p.ctx+'\nName concepts: '+CONCEPTS.map(c=>c.join(' / ')).join(', ')+'. Working direction: '+(s.direction||'undecided')+'. Shortlist: '+(s.concept||'none')+'.');
      else if(act==='lesson') {const session=SESSIONS[Number.isInteger(s.session)?s.session:1]; ask('Prepare a one-hour '+session[4]+' lesson for '+session[3]+', focused on '+session[5]+'.');}
      else if(act==='playtest-plan') {const game=GAMES.find(g=>g.id===s.game)||GAMES[1]; ask('Plan a small first-time-player playtest for '+game.name+'. Focus on '+game.desc);}
      else if(act==='playtest-notes') {const game=GAMES.find(g=>g.id===s.game)||GAMES[1];H.openDialog({title:game.name+' / Playtest notes',text:'Record what a new player understood and where they got stuck.',fields:`<label class="field"><span>Observations</span><textarea class="input" name="notes" rows="5" required>${esc((s.playtests||{})[game.id]||'')}</textarea></label>`,submit:'Save notes',onSubmit:form=>{const value=form.elements.notes.value.trim();if(!value)return 'Add an observation before saving.';(s.playtests||(s.playtests={}))[game.id]=value;H.toast('Saved playtest notes');refresh(b);return true;}});}
      else if(act==='flight-log') preview('Next flight log','Practice session: slow reveal, controlled orbit and steady tracking. Preflight: '+Object.values(s.preflight||{}).filter(Boolean).length+' of 4 checks complete. Add footage notes after the session.');
      else if(act==='positioning') ask('Help draft a clear one-sentence positioning statement for my personal brand, grounded in my current projects.');
      else if(act==='add-brand-idea') H.openDialog({title:'Add content idea',text:'Save a topic for your Personal Brand content plan.',fields:'<label class="field"><span>Idea</span><input class="input" name="idea" autocomplete="off" placeholder="What do you want to share?" required maxlength="140"></label>',submit:'Add idea',onSubmit:form=>{const value=form.elements.idea.value.trim();if(!value)return 'Enter a content idea.';(s.brandIdeas||(s.brandIdeas=[])).push(value);H.toast('Added content idea');refresh(b);return true;}});
      else if(act==='content-next') {const content=CONTENT.find(c=>c.id===s.content);if(content)ask('Draft the next production step for “'+content.name+'” on '+content.type+'. '+content.desc);}
      else if(act==='batch') ask('Plan a small weekly batch for Faceless Reels and Faceless Instagram, with research, hooks, scripts, voice, edit and review steps.');
      else if(act==='book-next') {const book=BOOKS[Number.isInteger(s.book)?s.book:0];ask('Help move '+book[0]+', a '+book[1].toLowerCase()+', through the '+book[3].toLowerCase()+' stage.');}
      else if(act==='shoot') ask('Prepare a client brief and shot list for a '+(s.photoPackage||'Portraits').toLowerCase()+' photography session.');
      else if(act==='booking') ask('Help prepare the photography booking: '+title+'.');
      else if(act==='hand') ask('Take the next steps on '+p.name+' and tell me what you need from me.');
      else if(act==='next') ask('What should I do next on '+p.name+'?');
      else if(act==='reuse') ask('What from '+p.name+' should I reuse in my current projects?');
      else if(act==='vault') preview(p.name+' / Vault notes',p.notes.map(n=>n[0]+': '+(n[2]||n[1])).join('\n\n'));
      else if(act==='note') {const note=p.notes.find(n=>n[0]===title);preview(title,note?(note[2]||note[1]):p.ctx);}
      else if(act==='file') {const file=p.files.find(f=>f[0]===title);preview(title,file?file[2]+' / '+p.name:p.ctx);}
      else if(act==='chat') H.navigate('chats','chat-print');
      else if(act==='city') H.navigate('agents','city');
      else if(act==='suggest') ask('Suggest an agent that could help with '+p.name+'.');
      else if(act==='approve') { H.approveMcp(() => refresh(b)); }
    };
    const onChange=e=>{
      const control=e.target;
      if(control.matches('[data-pj-preflight]')) {
        const s=st();(s.preflight||(s.preflight={}))[control.dataset.pjPreflight]=control.checked;
        s.flightReady=[0,1,2,3].every(i=>s.preflight[i]);refresh(control);return;
      }
      const list=control.closest('[data-pj-list]');
      if(list&&control.matches('input[type=checkbox]')) {
        const index=[...list.querySelectorAll('input')].indexOf(control);
        st().checks['release:'+index]=control.checked;return;
      }
      const box=control.closest('.pj-checks input[type=checkbox]');
      if(!box)return;
      const wrap=box.closest('[data-pj-checks]'),i=[...wrap.querySelectorAll('input[type=checkbox]')].indexOf(box);
      const id = wrap.dataset.pjChecks;
      if (H.live) {
        const step = P[id]?.steps[i];
        if (step) saveStep(id, i, step[0], box.checked);
      } else st().checks[id+':'+i]=box.checked;
      const ro=wrap.closest('.mfd').querySelector('.mfd-head .ro');
      if(ro)ro.textContent=wrap.querySelectorAll('input:not(:checked)').length+' open';
    };
    el.addEventListener('click',onClick);el.addEventListener('change',onChange);
    return()=>{el.removeEventListener('click',onClick);el.removeEventListener('change',onChange);};
  }
  /* live: every project is its folder in the vault (Projects/<Name>/), so each page is the same workspace: status, metrics
     from Etsy or YouTube, next steps (checks write back), notes and files. The sidebar groups them Active and Past. */
  const METRIC = { orders30d: 'orders, 30 days', revenue30d: 'revenue, 30 days', subscribers: 'subscribers', views30d: 'views, 30 days', views: 'views, all time' };
  function liveProject(p) {
    const m = p.metrics && Object.keys(METRIC).filter(k => typeof p.metrics[k] === 'number');
    const metrics = m && m.length ? h.panel(p.metrics.source === 'etsy' ? 'Etsy' : 'YouTube', p.metrics.at ? 'Updated ' + new Date(p.metrics.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '',
      readouts(m.map(k => [k === 'revenue30d' ? '$' + p.metrics[k].toLocaleString('en-US', { maximumFractionDigits: 0 }) : p.metrics[k].toLocaleString('en-US'), METRIC[k]])), { status: 'none' }) : '';
    return `<a class="pj-project-nav" href="#/projects/p-overview">${h.icon('chevron-left', 's14')}Current projects</a>` + head(p) + metrics +
      cols(stepsPanel(p), (p.notes.length ? notesPanel(p) : h.panel('Notes from the vault', '0 notes', h.empty(`Notes you add to Projects/${esc(p.name)} show here.`), { status: 'none' })) + (p.files.length ? filesPanel(p) : ''));
  }
  function liveOverview() {
    const all = H.data.list('projects'), active = all.filter(p => !p.past), past = all.filter(p => p.past);
    const rows = list => list.map(p => `<a class="pj-project-row" href="#/projects/${p.id}"><span class="pj-project-icon">${h.icon(p.icon)}</span><span class="pj-project-info"><b>${esc(p.name)}</b><small>${esc(p.line)}</small></span><span class="pj-project-stage">${h.pill(p.status[0], p.status[1])}</span><span class="pj-project-next">${esc(p.next)}</span>${h.icon('chevron-right', 's14')}</a>`).join('');
    return h.pageHead('Current projects', all.length ? `${active.length} active, ${past.length} past. Each lives in a folder under Projects in your vault.` : 'No projects yet.', h.button('New project', { attrs: 'data-new-project="1"' })) +
      h.panel('Active', `${active.length}`, active.length ? `<div class="pj-portfolio">${rows(active)}</div>` : h.empty('Add a project to get started.'), { status: 'run' }) +
      (past.length ? h.panel('Past', `${past.length}`, `<div class="pj-portfolio">${rows(past)}</div>`, { status: 'off' }) : '');
  }
  function liveTree() {
    const section = H.sections.find(x => x.id === 'projects'); if (!section) return;
    const all = H.data.list('projects'), item = p => ({ id: p.id, label: p.name, icon: p.icon || 'folder', kind: 'project' });
    section.tree = [section.tree.find(n => n.id === 'p-overview'), { group: true, label: 'Active', items: all.filter(p => !p.past).map(item) },
      ...(all.some(p => p.past) ? [{ group: true, label: 'Past', items: all.filter(p => p.past).map(item) }] : []), section.tree.find(n => n.add === 'project')].filter(Boolean);
    if (H.current.section === 'projects') H.buildTree(false);
  }
  const view=render=>({live:true,render(ctx){
    if(H.live){if(ctx.page==='p-overview')return liveOverview();return P[ctx.page]?liveProject(P[ctx.page]):h.empty('This project is no longer in your vault.');}
    if(ctx.page!=='p-overview'&&ctx.page.startsWith('p-')&&!P[ctx.page])return h.empty('This project is no longer available from the source.');return render(ctx);},mount});
  const knownProjects=new Set(Object.keys(P));
  H.on('data',({type})=>{if(type!=='projects')return;if(H.live)liveTree();H.data.list('projects').forEach(p=>{if(!knownProjects.has(p.id))H.addViews('projects',{[p.id]:view(()=>head(P[p.id])+stepsPanel(P[p.id])+notesPanel(P[p.id])+filesPanel(P[p.id]))});});});
  H.addViews('projects',{
    'p-overview':view(overview),'p-clothing':view(clothing),'p-tutor':view(tutor),
    'p-roblox':view(roblox),'p-drone':view(drone),'p-brand':view(brand),
    'p-faceless':view(faceless),'p-books':view(books),'p-photo':view(photo),
    'p-posting':view(()=>head(P['p-posting'])+stepsPanel(P['p-posting'])+notesPanel(P['p-posting'])+filesPanel(P['p-posting'])),
    'p-helios':view(()=>`<a class="pj-project-nav" href="#/projects/p-overview">${h.icon('chevron-left','s14')}Current projects</a>`+helios()),
    'p-resale':view(()=>past('p-resale')),'p-tutor-past':view(()=>past('p-tutor-past'))
  });
})();
