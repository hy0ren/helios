/* Global search and command palette. Reads canonical repositories and live page state on every query. */
(function () {
  'use strict';
  const H = window.Helios, esc = H.h.esc;
  const text = value => String(value || '').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
  // The words that matched, marked in text that is escaped piece by piece.
  function marked(value, q) {
    const words=q.replace(/^>\s*/,'').match(/[\p{L}\p{N}]{2,}/gu);
    if(!words)return esc(value);
    return String(value).split(new RegExp('('+words.sort((a,b)=>b.length-a.length).join('|')+')','giu')).map((part,i)=>i%2?'<mark>'+esc(part)+'</mark>':esc(part)).join('');
  }
  function pages() {
    const out=[];
    H.sections.forEach(section=>{
      function walk(nodes) { (nodes || []).forEach(n=>{
        if(n.id && !n.add) out.push({id:section.id+'/'+n.id,title:n.label,section:section.id,page:n.id,node:n});
        walk(n.items);walk(n.kids);
      }); }
      walk(section.tree);
    });return out;
  }
  H.data.live('pages',pages);
  H.data.collection('notes',[]);
  H.data.live('notes',()=>{
    const notes=H.data.stored('notes').slice();
    Object.entries(H.state.gvNotes || {}).forEach(([folder,list])=>list.forEach((n,i)=>{n.id ||= 'note-'+folder.replace(/[^a-z0-9]/gi,'-')+'-'+i;notes.push({...n,folder});}));
    H.data.list('projects').forEach(p=>(p.notes || []).forEach(([title,when,body],i)=>notes.push({id:p.id+'/note-'+i,title,body,when,folder:'projects/'+p.id})));
    return notes;
  });
  function conversations(onlyConversations) {
    const sessions = new Map((H.workspace?.projects?.() || []).map(session=>[session.id,session]));
    const archivedProjects = new Set((H.workspace?.projectOrganization?.() || []).filter(project=>project.archived).map(project=>project.folder));
    const rows = H.data.list('chats').flatMap(chat=>{
      const session = sessions.get(chat.id), project = !!session || chat.type==='harness';
      const archived = chat.archived || session?.archived || (session && archivedProjects.has(session.projectRoot || session.cwd));
      if (onlyConversations && archived) return [];
      const title = session?.title || chat.title || 'Untitled chat';
      const type = project ? 'Session' : 'Chat';
      const folder = session?.cwd?.split('/').filter(Boolean).at(-1);
      const detail = project ? [folder,session?.backend,archived && 'Archived'].filter(Boolean).join(', ') : onlyConversations ? '' :
        (chat.sub || '')+' '+(H.chatText ? H.chatText(chat.id) : (chat.messages || []).map(message=>message.text).join(' '));
      return [{id:'conversation:'+chat.id,page:chat.id,type,title,detail,terms:[session?.projectRoot,session?.cwd].filter(Boolean).join(' '),
        updated:session?.updatedAt || chat.updatedAt || '',run:()=>{
          if (H.live && H.current.section==='chats' && H.workspace?.open({kind:project?'project':'chat',id:chat.id},'tab')) return;
          H.navigate('chats',chat.id);
        }}];
    });
    return rows.sort((a,b)=>b.updated.localeCompare(a.updated));
  }
  function index() {
    const out=[], add=(id,type,title,detail,run,updated)=>out.push({id:type+':'+id,type,title:String(title||''),detail:String(detail||''),run,updated});
    H.data.list('agents').forEach(a=>add(a.id,'Agent',a.n,a.role+' · '+(a.paused?'Paused':a.s==='run'?'Working':a.s==='need'?'Needs you':'Scheduled'),()=>H.agents.open(a.id)));
    H.data.list('people').forEach(p=>add(p.id,'Person',p.name,p.circle+' · '+p.line,()=>H.people.open(p.id)));
    add('alex','Person','Alex','Romantic · Your partner',()=>H.navigate('pillars','romantic:Alex'));
    H.data.list('projects').forEach(p=>add(p.id,'Project',p.name,p.line,()=>H.navigate('projects',p.id)));
    (H.panel && H.panel.tabs ? H.panel.tabs.list() : []).forEach(c=>add(c.id,'Chat',c.title || 'New chat',c.status+' · Helios panel',()=>{H.panel.tabs.select(c.id);H.panel.open({focus:true});}));
    const chats=conversations(false), chatPages=new Set(chats.map(chat=>chat.page));
    out.push(...chats);
    H.data.list('notes').forEach(n=>add(n.id,'Vault note',n.title,text(n.body || n.when),()=>{if(n.provenance && /\.md$/i.test(n.provenance.ref)){readNote({path:n.provenance.ref,title:n.title,snippet:n.body || n.when || ''});return;}if(!n.folder)return;const i=n.folder.indexOf('/');H.navigate(n.folder.slice(0,i),n.folder.slice(i+1));}));
    H.data.list('jobs').forEach(j=>add(j.id,'Job',j.t,j.agent+' · '+j.ctx,()=>H.navigate('briefing','jobs')));
    H.data.list('events').forEach(e=>add(e.id,'Event',e.title,e.date+' · '+e.loc,()=>{H.state.calendar.anchor=e.date;H.navigate('briefing','calendar');H.rerender();},e.date));
    H.data.list('notifications').forEach(n=>add(n.id,'Notification',n.title,n.detail,()=>H.navigate(...(n.link||['command','inbox']))));
    H.data.list('transactions').forEach(t=>add(t.id,'Transaction',t.merchant,t.date+' · '+t.category+' · '+t.amount+' '+t.currency,()=>H.navigate('pillars','financial:Checking')));
    H.data.list('runs').forEach(r=>add(r.key,'Agent run',r.x,r.id+' · '+r.t,()=>H.navigate('command','log')));
    H.data.list('knowledge').forEach(r=>add(r.id,'Knowledge',r.t,r.s,()=>{const s=H.state.command||(H.state.command={});s.kn={q:r.t,scope:r.lib};H.navigate('command','knowledge');}));
    pages().filter(p=>p.section!=='chats'||!chatPages.has(p.page)).forEach(p=>add(p.id,'Page',p.title,'Open '+p.section,()=>H.navigate(p.section,p.page)));
    add('permissions','Command','Agent permissions','Review every agent’s limits',()=>H.openSettings());
    return out;
  }
  // What the "Show" filter covers; anything unlisted is only in Everything.
  const GROUPS={Notes:['Vault note','Vault notes'],Chats:['Chat','Session'],Missions:['Mission','Task'],Decisions:['Decision'],Memories:['Memory'],'Agent work':['Agent work','Agent run','Job','File','Approval'],People:['Person'],Events:['Event','Meeting'],Pages:['Page','Command']};
  const LEVELS={'Only this Mac':'local','Summary only':'summary','Cloud allowed':'cloud'};
  const SPANS={'Past week':7,'Past month':30,'Past year':365};
  const allowed=(row,show,since,filters={})=>{
    if ((GROUPS[show] && !GROUPS[show].includes(row.type)) || (SPANS[since] && !(Date.parse(row.updated)>=Date.now()-SPANS[since]*86400000))) return false;
    if (filters.source && row.source !== filters.source) return false;
    if (filters.sensitivity && row.sensitivity !== filters.sensitivity) return false;
    const content=[row.title,row.detail,row.terms].join(' ').toLowerCase();
    return [filters.person,filters.project].every(value=>!value || content.includes(value.toLowerCase()));
  };
  // The page a note has in Helios, by the note's path: a person, project, event or chat opens there, not as text.
  function pagesByNote() {
    const rows=new Map(index().map(r=>[r.id,r])), out=new Map();
    for(const [type,prefix] of [['people','Person:'],['projects','Project:'],['events','Event:'],['chats','conversation:']])
      H.data.list(type).forEach(r=>{const row=rows.get(prefix+r.id);if(row && r.provenance?.ref)out.set(r.provenance.ref,row);});
    return out;
  }
  function query(q, onlyConversations = false, show, since, filters) {
    const onlyCommands=!onlyConversations && q.trimStart().startsWith('>');
    const value=(onlyCommands ? q.trim().replace(/^>\s*/,'') : q.trim()).toLowerCase();
    const words=(onlyConversations ? value : value.replace(/^open\s+/,'')).split(/\s+/).filter(Boolean);
    const commands=[];
    if(!onlyConversations){
      H.commands.all().filter(c=>c.available&&c.id!=='palette').forEach(c=>commands.push({
        id:'command:'+c.id,type:'Command',title:c.title,detail:c.group,shortcut:c.shortcut,run:()=>H.commands.run(c.id)
      }));
      const match=value.match(/^(pause|resume)\s+(.+)$/);
      if(match) H.data.list('agents').filter(a=>a.n.toLowerCase().includes(match[2])).forEach(a=>commands.push({id:'command:'+match[1]+a.id,type:'Command',title:match[1][0].toUpperCase()+match[1].slice(1)+' '+a.n,detail:a.paused?'Currently paused':'Change agent schedule',run:()=>{H.agents.pause(a.id,match[1]==='pause');H.toast((match[1]==='pause'?'Paused ':'Resumed ')+a.n);}}));
    }
    const candidates=onlyConversations?conversations(true):onlyCommands?commands:index().concat(commands);
    const rank=r=>r.title.toLowerCase()===value?0:r.title.toLowerCase().startsWith(value)?1:2;
    return candidates.filter(r=>{
      if(!allowed(r,show,since,filters))return false;
      const text=[r.title,r.detail,r.type,r.terms].join(' ').toLowerCase();
      return words.every(w=>text.includes(w));
    })
      .sort((a,b)=>rank(a)-rank(b)).slice(0,60);
  }
  function readNote(note) {
    const d=document.createElement('dialog');d.className='dlg search-note-reader';d.setAttribute('aria-label','Vault note');
    const title=document.createElement('h2'),path=document.createElement('p'),body=document.createElement('p'),close=document.createElement('button');
    title.textContent=note.title;path.textContent=note.path;body.textContent=note.snippet;body.style.whiteSpace='pre-wrap';close.textContent='Close';close.type='button';close.className='btn btn-ghost';
    const gone=document.createElement('p');gone.className='note-gone';gone.setAttribute('role','status');
    close.onclick=()=>d.close();d.addEventListener('close',()=>d.remove());d.append(title,path,gone,body,close);document.body.appendChild(d);d.showModal();close.focus();
    // ponytail: no read-one-note route, so ask search for the title. A full page (8) that misses the path proves nothing.
    const noText=()=>{if(!note.snippet&&!body.textContent)gone.textContent='Helios can’t show this note’s text here.';};
    if(H.live && /[\p{L}\p{N}]{2}/u.test(note.title)) H.call('GET','/api/search?q='+encodeURIComponent(note.title.slice(0,2000))).then(found=>{
      const hit=found.notes.find(n=>n.path===note.path);
      if(hit && !note.snippet) body.textContent=hit.snippet;
      if(!hit && found.notes.length<8) gone.textContent='Search can’t find this note. It may have been moved, renamed or deleted.';
      else noText();
    }).catch(noText);
    else noText();
  }
  H.readNote=readNote;
  let dialog=null, closeCurrent=null;
  function open(initial='', onlyConversations = false) {
    if(dialog?.open && dialog.classList.contains('conversation-search')===onlyConversations){const input=dialog.querySelector('input');input.value=initial;input.dispatchEvent(new Event('input'));input.focus();return;}
    if(closeCurrent)closeCurrent(false);
    const back=document.activeElement, d=dialog=document.createElement('dialog');d.className='dlg global-search';
    d.classList.toggle('conversation-search',onlyConversations);
    d.setAttribute('aria-labelledby','global-search-title');
    d.innerHTML='<div class="search-head"><h2 id="global-search-title">Search Helios</h2><button type="button" class="btn btn-ghost sm" data-search-mode>Commands</button></div><label class="sr-only" for="global-search-input">Search everything or type a command</label><input id="global-search-input" class="input" type="search" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="global-search-results" autocomplete="off"><div class="search-filters"'+(onlyConversations?' hidden':'')+'><label>Show <select class="input" data-search-show><option>Everything</option>'+Object.keys(GROUPS).map(g=>'<option>'+g+'</option>').join('')+'</select></label><label>Changed <select class="input" data-search-since><option>Any time</option>'+Object.keys(SPANS).map(g=>'<option>'+g+'</option>').join('')+'</select></label>'+(H.live?'<label>About <select class="input" data-search-about></select></label><label>Privacy <select class="input" data-search-level><option>Any level</option>'+Object.keys(LEVELS).map(g=>'<option>'+g+'</option>').join('')+'</select></label>':'')+'<label>Person mentioned <input class="input" data-search-person type="text"></label><label>Project mentioned <input class="input" data-search-project type="text"></label><label>Source <select class="input" data-search-source><option value="">Any source</option><option value="vault">Vault</option><option value="records">Helios records</option><option value="knowledge">Offline knowledge</option></select></label><label>Sensitivity <select class="input" data-search-sensitivity><option value="">Any sensitivity</option><option value="local">Local only</option><option value="summary">Summary to cloud</option><option value="cloud">Cloud</option></select></label></div><p class="search-help">↑ ↓ to choose · Enter to run · Esc to close</p><p class="search-status" role="status" aria-live="polite"></p><div id="global-search-results" role="listbox" aria-label="Search results"></div><button type="button" class="btn btn-ghost search-close">Close</button>';
    document.body.appendChild(d);const input=d.querySelector('input'),results=d.querySelector('[role=listbox]'),status=d.querySelector('[role=status]');let hits=[],active=0;
    const select=()=>{[...results.children].forEach((el,i)=>el.setAttribute('aria-selected',String(i===active)));input.setAttribute('aria-activedescendant',hits.length?'search-result-'+active:'');if(hits.length)results.children[active].scrollIntoView({block:'nearest'});};
    const show=d.querySelector('[data-search-show]'),since=d.querySelector('[data-search-since]');
    const about=d.querySelector('[data-search-about]'),level=d.querySelector('[data-search-level]');
    const person=d.querySelector('[data-search-person]'),project=d.querySelector('[data-search-project]'),source=d.querySelector('[data-search-source]'),sensitivity=d.querySelector('[data-search-sensitivity]');
    const fillAbout=()=>{
      if(!about || about.value || document.activeElement===about)return;
      const group=(label,type,kind)=>{
        const list=H.data.list(type).filter(r=>r.provenance?.ref).sort((a,b)=>a.name.localeCompare(b.name));
        return list.length?'<optgroup label="'+label+'">'+list.map(r=>'<option value="'+esc(kind+':'+r.id)+'">'+esc(r.name)+'</option>').join('')+'</optgroup>':'';
      };
      about.innerHTML='<option value="">Anything</option>'+group('People','people','person')+group('Projects','projects','project');
    };
    fillAbout();
    // Who or what a row is about and its level are the brain's to say, so with either chosen only its answers show.
    const strict=()=>!!(about?.value || LEVELS[level?.value]);
    const remoteParams=()=>(about?.value?'&about='+encodeURIComponent(about.value):'')+(LEVELS[level?.value]?'&level='+LEVELS[level.value]:'')+
      (SPANS[since.value]?'&since='+new Date(Date.now()-SPANS[since.value]*86400000).toISOString():'');
    const asked=q=>[q,about?.value,level?.value,since.value].join('\n');
    let remote=[],records=[],lastQuery=null,timer=null,controller=null,revision=0,remoteError=false,busy=false;
    const draw=()=>{
      const q=input.value.trim();
      const onlyCommands=!onlyConversations && q.startsWith('>');
      const key=asked(q), selected=key===lastQuery ? hits[active]?.id : undefined;
      d.querySelector('h2').textContent=onlyConversations?'Switch conversation':onlyCommands?'Command palette':'Search Helios';
      input.placeholder=onlyConversations?'Search titles, project folders, or models':onlyCommands?'Type a command':'Search everything or type > for commands';
      const mode=d.querySelector('[data-search-mode]');
      mode.textContent=onlyCommands||onlyConversations?'Search everything':'Commands';
      if(key!==lastQuery){
        lastQuery=key;remote=[];records=[];remoteError=false;clearTimeout(timer);controller?.abort();const current=++revision;
        busy=!onlyCommands && !onlyConversations && H.live && (q.length>=2 || !q && !!about?.value);
        if(busy) timer=setTimeout(async()=>{
          controller=new AbortController();const signal=controller.signal, extra=remoteParams();
          H.call('GET','/api/search/records?q='+encodeURIComponent(q)+extra).then(data=>{
            if(disposed || current!==revision)return;
            records=data.records.map(r=>({id:'record:'+r.id,type:r.type,title:r.title,detail:r.detail+' · '+r.why,updated:r.at,source:'records',sensitivity:r.sensitivity,run:()=>{if(r.type==='Memory')H.openSettings('memory');else location.hash=r.href.slice(1);}}));draw();
          }).catch(()=>{if(!disposed && current===revision){remoteError=true;draw();}});
          try{
            const response=await fetch('/api/search?q='+encodeURIComponent(q)+extra,{credentials:'same-origin',cache:'no-store',headers:H.auth.headers(),signal});
            if(!response.ok)throw new Error('Search unavailable');
            const data=await response.json();
            if(disposed || current!==revision || input.value.trim()!==q)return;
            const homes=strict()?pagesByNote():new Map();
            remote=(data.notes || []).map(n=>({id:'note:'+n.path,type:'Vault notes',title:n.title,run:()=>readNote(n),...homes.get(n.path),detail:n.snippet || homes.get(n.path)?.detail || n.path,terms:n.path,source:'vault',sensitivity:n.sensitivity,updated:n.updated})).concat((data.knowledge || []).map(k=>({id:'knowledge:'+k.id,type:'Offline knowledge',title:k.t,detail:k.s,source:'knowledge',sensitivity:'cloud',run:()=>{
              if(H.chat.sourcePath(k.ref))H.chat.readSource(k.ref,k.t);
              else {const link=document.createElement('div');link.innerHTML=H.chat.sources([k]);const a=link.querySelector('a');if(a)a.click();}
            }})));
          }catch(e){if(e.name==='AbortError' || disposed || current!==revision)return;remoteError=true;}
          if(!disposed && current===revision){busy=false;draw();}
        },180);
      }
      d.querySelector('.search-filters').hidden=onlyConversations||onlyCommands;
      const filters={person:person.value.trim(),project:project.value.trim(),source:source.value,sensitivity:sensitivity.value};
      const local=!onlyCommands && !onlyConversations && strict()?[]:query(input.value,onlyConversations,...(onlyCommands?[]:[show.value,since.value,filters]));
      // The page already lists recent jobs; the brain's older ones join them, not repeat them.
      const listed=new Set(local.filter(r=>r.type==='Job'||r.type==='Agent run').map(r=>r.title));
      hits=local.concat(records.concat(remote).filter(r=>allowed(r,show.value,since.value,filters) && !(r.type==='Agent work' && listed.has(r.title))));
      active=Math.max(0,hits.findIndex(hit=>hit.id===selected));
      const states=H.data.types().map(t=>H.data.status(t));
      status.textContent=onlyConversations?(hits.length?(q ? hits.length+(hits.length===1?' result':' results') : 'Recent conversations'):'No matching conversations.'):
        onlyCommands?(hits.length?hits.length+' commands':'No matching commands.'):
        strict() && !hits.length?(busy?'Searching…':q||about.value?'No results. Try fewer filters.':'Type to search with this filter.'):
        strict()?hits.length+(hits.length===1?' result':' results'):states.some(s=>s.status==='loading')?'Loading connected data… Showing available results.':states.some(s=>s.status==='error')?'Some sources could not load. Showing the last available data.':!q?'Search notes, agents, chats, people, projects and more.':hits.length?hits.length+' results':'No results. Try a name or fewer words.';
      if(remoteError)status.textContent='Search unavailable. Showing available results.';
      if(source.value || sensitivity.value)status.textContent+=' Results without verified source or sensitivity are omitted.';
      results.innerHTML=hits.map((r,i)=>'<div role="option" tabindex="-1" id="search-result-'+i+'" data-index="'+i+'" aria-selected="'+(i===active)+'"><span class="search-type">'+esc(r.type)+'</span><b>'+marked(r.title,q)+'</b>'+(r.shortcut?'<kbd>'+esc(r.shortcut)+'</kbd>':'')+'<small>'+marked(text(r.detail),q)+'</small></div>').join('');select();
    };
    let disposed=false;
    const dispose=(restoreFocus=true)=>{
      if(disposed)return;
      disposed=true;clearTimeout(timer);controller?.abort();revision++;
      subscriptions.forEach(off=>off());
      d.remove();
      // A queued native close event belongs only to this instance.
      if(dialog===d){dialog=null;closeCurrent=null;}
      if(restoreFocus&&!dialog&&back&&back.isConnected)back.focus();
    };
    const close=(restoreFocus=true)=>{if(d.open)d.close();dispose(restoreFocus);};
    closeCurrent=close;
    const choose=i=>{const hit=hits[i];if(!hit)return;close();hit.run();};
    input.value=initial;input.addEventListener('input',draw);for(const s of [show,since,about,level,source,sensitivity])s?.addEventListener('change',draw);
    person.addEventListener('input',draw);project.addEventListener('input',draw);
    d.querySelector('[data-search-mode]').onclick=()=>{
      if(onlyConversations){open(input.value);return;}
      input.value=input.value.trimStart().startsWith('>')?'':'> ';draw();input.focus();
    };
    d.addEventListener('keydown',e=>{if(e.target===input && (e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();active=hits.length?(active+(e.key==='ArrowDown'?1:-1)+hits.length)%hits.length:0;select();}else if(e.key==='Enter' && !e.isComposing && e.target===input){e.preventDefault();choose(active);}else if(e.key==='Escape'){e.preventDefault();close();}});
    results.addEventListener('click',e=>{const option=e.target.closest('[data-index]');if(option)choose(Number(option.dataset.index));});d.querySelector('.search-close').onclick=()=>close();
    d.addEventListener('cancel',e=>{e.preventDefault();close();});
    d.addEventListener('close',()=>dispose());
    const onData=()=>{if(dialog===d){fillAbout();draw();}};
    const subscriptions=['data','render','notify','project-sessions'].map(event=>H.on(event,onData));
    d.showModal();draw();input.focus();
  }
  H.search={open,openConversations:()=>open('',true),query,readNote,close:()=>{if(closeCurrent)closeCurrent();}};
  H.on('start',()=>{document.getElementById('tb-search').addEventListener('click',()=>open());});
})();
