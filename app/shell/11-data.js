/* Repository/source boundary. Canonical objects are shared by views, search and adapters. */
(function () {
  'use strict';
  const H = window.Helios, stores = new Map(), readers = new Map(), guards = new Map(), generations = new Map();
  const stamp = '2026-10-20T09:52:00-05:00';
  const required = { agents: ['n','role','task','s'], people: ['name','circle','last','cadence'], jobs: ['t','agent','st'], notifications: ['title','source'], knowledge: ['t','s','lib'], transactions: ['merchant','amount','currency','date'], events: ['title','date','cal'], proposals: ['agent','ev'], runs: ['key','id','tool','out','x'], projects: ['name','line'], chats: ['title'], cards: ['name','bank'], holdings: ['t','sh','px'] };
  const keyOf = (type, r) => type === 'runs' ? r.key : r.id;
  function validate(type, rows) {
    if (!Array.isArray(rows)) throw new TypeError(type + ': expected an array');
    const ids = new Set();
    rows.forEach(r => {
      const id = r && keyOf(type, r);
      if (!r || typeof r !== 'object' || Array.isArray(r) || typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(id) || ['__proto__','constructor','prototype'].includes(id) || ids.has(id)) throw new TypeError(type + ': invalid or duplicate ID');
      ids.add(id);
      (required[type] || []).forEach(k => { if (!(k in r) || r[k] == null) throw new TypeError(type + '/' + id + ': missing ' + k); });
      for (const [k,v] of Object.entries(r)) if (typeof v === 'number' && !Number.isFinite(v)) throw new TypeError(type + '/' + id + ': invalid ' + k);
      if (type === 'transactions' && (typeof r.amount !== 'number' || r.currency !== 'USD' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date))) throw new TypeError('Invalid transaction');
      if (type === 'events' && (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || (!r.allDay && !(Number.isInteger(r.s) && Number.isInteger(r.e) && r.s >= 0 && r.e > r.s && r.e <= 1440)))) throw new TypeError('Invalid event');
      if(typeof r.createdAt!=='string'||typeof r.updatedAt!=='string'||!Number.isFinite(Date.parse(r.createdAt))||!Number.isFinite(Date.parse(r.updatedAt)))throw new TypeError('Invalid record timestamp');
      const extraRequired={mail:['from','when','subj','sum','due'],connectors:['name','logo','what','access','tier','last','next','expiry'],tools:['g','name','sub','kind','upd','what'],training:['k','unit','now','plan','note','next','race'],cards:['mask','bal','min','due','days','auto','last','apr','closed','dueS','aprNote','fee','feeNext','pts','ptsName','ptsVal']};
      (extraRequired[type]||[]).forEach(k=>{if(!(k in r)||r[k]==null)throw new TypeError(type+'/'+id+': missing '+k);});
      if(['mail','connectors','tools'].includes(type))(extraRequired[type]||[]).forEach(k=>{if(typeof r[k]!=='string')throw new TypeError(type+': invalid '+k);});
      const extraArrays={connectors:['pillars','err'],tools:['st'],training:['wk']};
      (extraArrays[type]||[]).forEach(k=>{if(!Array.isArray(r[k]))throw new TypeError(type+': invalid '+k);});
      if(type==='connectors'&&(!['local','summary','cloud'].includes(r.tier)||r.pillars.some(x=>typeof x!=='string')||r.err.some(x=>typeof x!=='number')))throw new TypeError('Invalid connector');
      if(type==='tools'&&(r.st.length!==5||r.st.some(x=>!['ok','diff','miss','wait','off'].includes(x))))throw new TypeError('Invalid tool status');
      if(type==='training'&&(![r.now,r.plan,...r.wk].every(v=>typeof v==='number'&&Number.isFinite(v))))throw new TypeError('Invalid training');
      if(type==='accounts' && (typeof r.name!=='string'||r.currency!=='USD'||typeof r.cash!=='number'||!Number.isFinite(r.cash)))throw new TypeError('Invalid account');
      if(type==='runs' && (!Array.isArray(r.go)||r.go.length!==2||typeof r.go[0]!=='string'||typeof r.go[1]!=='string'||!/^#\/[a-z0-9-]+\//.test(r.go[1])))throw new TypeError('Run navigation must be an internal route');
      if(type==='notifications' && r.link && (!Array.isArray(r.link)||r.link.length!==2||r.link.some(v=>typeof v!=='string')||!H.sections.some(s=>s.id===r.link[0])))throw new TypeError('Invalid notification route');
      if(type==='notes' && (typeof r.title!=='string'||typeof r.folder!=='string'||!/^[-a-z0-9]+\/.+/.test(r.folder)))throw new TypeError('Invalid vault note');
      if(type==='projects') { const prior=stores.has(type)&&stores.get(type).value.find(x=>x.id===id); if(prior) Object.entries(prior).forEach(([k,v])=>{if(Array.isArray(v)&&!Array.isArray(r[k]))throw new TypeError('Project extension '+k+' must remain an array');}); }
      const stringFields = {agents:['n','b','role','s','tool','read','task','cadence','grp','next','uses'],people:['name','ini','circle','last','lastWhat','verb','line'],jobs:['t','agent','proj','tool','cat','st','prog','appr','when','ctx'],notifications:['title','source'],knowledge:['t','s','lib','m'],events:['title','date','cal','loc','notes','repeat'],proposals:['agent','why'],runs:['key','id','tool','out','x','t'],projects:['name','line','ctx','icon'],chats:['title','sub'],cards:['name','bank'],holdings:['t','n']};
      (stringFields[type] || []).forEach(k=>{if(typeof r[k] !== 'string')throw new TypeError(type+'/'+id+': invalid '+k);});
      const arrays = {agents:['last'],people:['groups','bring','updates','log'],runs:['steps','touched','go'],projects:['status','steps','notes','files']};
      (arrays[type] || []).forEach(k=>{if(!Array.isArray(r[k]))throw new TypeError(type+'/'+id+': invalid '+k);});
      const enums={agents:['s',['run','need','sched','off']],jobs:['st',['run','need','sched','done','fail']],runs:['out',['run','done','fail','need','cancel','pause']]};
      if(enums[type]&&!enums[type][1].includes(r[enums[type][0]]))throw new TypeError(type+': invalid status');
      if(type==='holdings' && (typeof r.sh!=='number'||r.sh<0||typeof r.px!=='number'||r.px<0||typeof r.d!=='number'||(r.plaid!==null&&(!Array.isArray(r.plaid)||r.plaid.some(l=>!l||typeof l.sh!=='number'||l.sh<0||typeof l.px!=='number'||l.px<0||typeof l.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(l.date))))))throw new TypeError('Invalid holding lots');
      if(type==='cards' && (!['bal','min','days','ptsVal'].every(k=>typeof r[k]==='number')||typeof r.auto!=='boolean'||!Array.isArray(r.last)||r.last.length!==2||typeof r.last[0]!=='number'||typeof r.last[1]!=='string'||!['mask','due','apr','closed','dueS','aprNote','fee','feeNext','pts','ptsName'].every(k=>typeof r[k]==='string')))throw new TypeError('Invalid card');
      if(type==='projects' && (r.status.length!==2||r.status.some(v=>typeof v!=='string')||r.steps.some(v=>!Array.isArray(v)||typeof v[0]!=='string'||typeof v[1]!=='boolean')||r.notes.some(v=>!Array.isArray(v)||v.some(x=>typeof x!=='string'))||r.files.some(v=>!Array.isArray(v)||v.some(x=>typeof x!=='string'))||!Array.isArray(r.agents)||(r.building!==null&&(!Array.isArray(r.building)||r.building.length!==2||r.building.some(x=>typeof x!=='string')))))throw new TypeError('Invalid project fields');
      if(type==='notifications' && (!['agent','job','connector','system'].includes(r.source)||!['need','done','warn','info'].includes(r.tone)))throw new TypeError('Invalid notification type');
      if(type==='people' && (![7,14,21,30,60].includes(r.cadence)||typeof r.cadence!=='number'||(r.last!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(r.last))||r.bring.some(x=>!Array.isArray(x)||typeof x[0]!=='string')||r.log.some(x=>!Array.isArray(x)||typeof x[0]!=='string')))throw new TypeError('Invalid person');
      if(type==='agents' && (r.last.length!==2||r.last.some(x=>typeof x!=='string')))throw new TypeError('Invalid agent last result');
      if(type==='proposals')validate('events',[r.ev]);
      if(type==='chats' && r.messages && (!Array.isArray(r.messages)||r.messages.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.text!=='string')))throw new TypeError('Invalid chat message');
      if (r.provenance && (!['mock','vault','service','user'].includes(r.provenance.kind) || typeof r.provenance.ref !== 'string')) throw new TypeError('Invalid provenance');
    });
    if(guards.has(type))guards.get(type)(rows);
    return rows;
  }
  function normalize(type, rows, origin = 'mock') {
    return rows.map((r, i) => {
      const previous=type==='projects' && stores.has(type) ? stores.get(type).value.find(x=>x.id===r.id) : null;
      const localExtensions=previous ? Object.fromEntries(Object.entries(previous).filter(([k])=>!['id','name','icon','status','line','ctx','next','building','agents','steps','notes','files','past','stage','metrics','createdAt','updatedAt','provenance'].includes(k))) : {};
      const wireProject=origin==='mock'?r:Object.fromEntries(Object.entries(r).filter(([k])=>['id','name','icon','status','line','ctx','next','building','agents','steps','notes','files','past','stage','metrics','createdAt','updatedAt','provenance'].includes(k)));
      const x = type === 'projects' ? {...localExtensions,building:null,agents:[],steps:[],notes:[],files:[],...wireProject} : {...r};
      if(type==='proposals' && x.ev)x.ev=normalize('events',[x.ev],origin)[0];
      if (type !== 'runs' && !x.id) x.id = type === 'holdings' ? x.t : type + '-' + (i + 1);
      x.createdAt = x.createdAt || stamp; x.updatedAt = x.updatedAt || stamp;
      x.provenance = x.provenance || {kind: origin, ref: type + '/' + keyOf(type, x)};
      return x;
    });
  }
  function collection(type, seed) {
    if (!stores.has(type)) { const rows = normalize(type, seed); validate(type, rows); stores.set(type, {value: rows, status: 'ready', error: null}); }
    return stores.get(type).value;
  }
  function object(type, seed) {
    const rows = Object.entries(seed).map(([id,r]) => ({...r,id}));
    collection(type, rows);
    const store = stores.get(type);
    if (!store.object) store.object = Object.fromEntries(store.value.map(r => [r.id,r]));
    readers.set(type, () => Object.values(store.object));
    return store.object;
  }
  function list(type) { return readers.has(type) ? readers.get(type)() : (stores.get(type) || {value: []}).value; }
  // A re-render between press and release replaces the button under the pointer and loses the click: wait for the release.
  let pressed = false, press = 0, refreshLater = false;
  addEventListener('pointerdown', () => { pressed = true; press++; }, true);
  const released = () => { pressed = false; if (refreshLater) { refreshLater = false; refreshView(); } };
  for (const type of ['pointerup', 'pointercancel', 'contextmenu']) addEventListener(type, () => { const mine = press; setTimeout(() => { if (mine === press) released(); }); }, true);
  addEventListener('blur', released);
  function refreshView() {
    if (pressed) { refreshLater = true; return; }
    if (!H.current.section) return;
    const view = H.viewFor(H.current.section, H.current.page);
    if (view.refresh && !H.booting) view.refresh();   /* the page updates itself in place */
    else if (view.renderOnData !== false) H.rerender();
  }
  function replace(type, rows, origin = 'service') {
    // Validate the entire response before touching visible data. Keep reference identity for existing renderers.
    if (origin !== 'mock') { if (!Array.isArray(rows) || rows.some(r => !r || typeof keyOf(type,r) !== 'string' || !keyOf(type,r))) throw new TypeError(type + ': source must supply stable IDs'); }
    const next = normalize(type, rows, origin); validate(type, next);
    const store = stores.get(type) || {value: []};
    if (store.object) { Object.keys(store.object).forEach(k => delete store.object[k]); next.forEach(r => { store.object[r.id] = r; }); }
    store.value.splice(0, store.value.length, ...next); store.status = 'ready'; store.error = null; stores.set(type, store);
    H.emit('data', {type});
    // Notification data updates the badges and inbox through their own listener.
    // Views that fetch their own records keep their editors mounted during unrelated collection updates.
    if (type !== 'notifications') refreshView();
    return list(type);
  }
  async function load(type, source) {
    const generation=(generations.get(type)||0)+1;generations.set(type,generation);
    const store = stores.get(type) || {value: []}; stores.set(type, store); store.status = 'loading'; H.emit('data', {type});
    try { const rows=await source.list(type); if(generations.get(type)!==generation)return null; return replace(type, rows); }
    catch (error) { if(generations.get(type)!==generation)return null; store.status = 'error'; store.error = String(error.message || error); H.emit('data', {type}); return null; }
  }
  /* Events between two dates, a repeating one once for each day it falls on. The brain sends those days (`on`); sample events step by day or week. */
  H.eventsBetween = (rows, from, to) => {
    const at = k => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); }, key = ms => new Date(ms).toISOString().slice(0, 10), DAY = 864e5;
    return rows.flatMap(o => {
      const step = o.repeat === 'daily' ? 1 : o.repeat === 'weekly' ? 7 : 0;
      if (o.on || !step) return (o.on || [o.date]).filter(d => d >= from && d <= to).map(date => ({ ...o, date }));
      const out = [], start = at(o.date);
      for (let t = start + Math.max(0, Math.ceil((at(from) - start) / DAY / step)) * step * DAY; t <= at(to); t += step * DAY) out.push({ ...o, date: key(t) });
      return out;
    });
  };
  H.data = {stored(type){return (stores.get(type)||{value:[]}).value;}, guard(type,fn){guards.set(type,fn);}, collection, object, list, replace, load, validate, keyOf,
    live(type, read) { readers.set(type, read); },
    status(type) { const s = stores.get(type); return s ? {status:s.status,error:s.error} : {status:'ready',error:null}; },
    types() { return [...new Set([...stores.keys(),...readers.keys()])]; },
    touch(type, row) { if (row) { row.updatedAt = new Date().toISOString(); row.createdAt ||= row.updatedAt; row.provenance ||= {kind:'user',ref:type+'/'+(row.id || row.key)}; } H.emit('data',{type}); }
  };
})();
