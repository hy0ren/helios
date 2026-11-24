# Hash routes

The registry and hash router live in app/shell/10-core.js. Weather is #/briefing/weather.

```js
H.sections = [
    { id: 'command', label: 'Command center', icon: 'command', def: 'overview', tree: [
      { id: 'overview', label: 'Overview', icon: 'grid' },
      { id: 'jobs', label: 'Jobs', icon: 'activity', kind: 'job', badge: { text: '2 running', tone: 'run' } },
      { id: 'system', label: 'Studio health', icon: 'studio' },
      { id: 'models', label: 'Local models', icon: 'cpu' },
      { id: 'knowledge', label: 'Offline knowledge', icon: 'book' },
      { id: 'inbox', label: 'Notifications', icon: 'bell' },
      { id: 'log', label: 'Activity log', icon: 'history' },
      { id: 'trash', label: 'Trash', icon: 'trash' },
      { id: 'usage', label: 'Usage', icon: 'chart' }
    ] },
    /* cls: chat transcripts reuse Command center's styles */
    { id: 'chats', label: 'Chats', icon: 'message', def: 'chat-print', cls: 'sec-command', tree: [
      { group: true, label: 'Recent', items: [
        { id: 'chat-print', label: 'Photography portfolio', icon: 'message', kind: 'note' },
        { id: 'chat-intern', label: 'Internship research', icon: 'message', kind: 'note' },
        { id: 'chat-tri', label: 'Triathlon base plan', icon: 'message', kind: 'note' }
      ] }
    ] },
    /* Comms: Daniel and his agents in channels and DMs. sections/comms.js fills the tree from /api/comms. */
    { id: 'comms', label: 'Comms', icon: 'comms', def: 'general', tree: [] },
    { id: 'briefing', label: 'Briefings', icon: 'briefing', def: 'today', tree: [
      { id: 'today', label: 'Today', icon: 'sun' },
      { id: 'week', label: 'This week', icon: 'calendar' },
      { id: 'year', label: '2026 so far', icon: 'chart' },
      { id: 'weather', label: 'Weather', icon: 'sun' },
      /* Markets lives in Briefings (Nov 22); its views register here from sections/markets*.js */
      { group: true, label: 'Markets', key: 'markets', items: [
        { id: 'markets', label: 'Overview', icon: 'activity' },
        { id: 'heatmap', label: 'Heat map', icon: 'grid' },
        { id: 'real-estate', label: 'Real estate', icon: 'building' },
        { id: 'domestic', label: 'Domestic', icon: 'flag' },
        { id: 'international', label: 'International', icon: 'globe' },
        { id: 'oil', label: 'Oil and energy', icon: 'bolt' },
        { id: 'materials', label: 'Materials', icon: 'tools' },
        { id: 'metals', label: 'Precious metals', icon: 'database' },
        { id: 'crypto', label: 'Crypto', icon: 'cpu' }
      ] },
      { group: true, label: 'Past briefings', items: [
        { id: 'day-1019', label: 'Mon, Oct 19', icon: 'note', kind: 'note' },
        { id: 'day-1018', label: 'Sun, Oct 18', icon: 'note', kind: 'note' },
        { id: 'day-1017', label: 'Sat, Oct 17', icon: 'note', kind: 'note' }
      ] }
    ] },
    { id: 'pillars', label: 'Pillars', icon: 'pillars', def: 'social:Friendship', tree: [
      { id: 'professional', label: 'Professional', icon: 'briefcase', kids: kids('professional', ['Career', 'Academic', 'Clubs', 'Research', 'Personal projects']) },
      { id: 'social', label: 'Social', icon: 'users', kids: kids('social', ['Friendship', 'Family', 'Professional network', 'Mentorship']) },
      { id: 'romantic', label: 'Romantic', icon: 'heart', kids: kids('romantic', ['Alex']) },
      { id: 'financial', label: 'Financial', icon: 'wallet', kids: kids('financial', ['Credit cards', 'HYSA', 'Checking', 'Brokerage', 'Retirement']) },
      { id: 'wellness', label: 'Wellness', icon: 'activity', kids: kids('wellness', ['Health', 'Fitness', 'Appearance', 'Mental']) },
      { add: 'pillar', label: 'New pillar' }
    ] },
    { id: 'projects', label: 'Projects', icon: 'projects', def: 'p-overview', tree: [
      { id: 'p-overview', label: 'Overview', icon: 'grid' },
      { group: true, label: 'Active', items: [
        { id: 'p-clothing', label: 'VYCE / Solace', icon: 'shirt', kind: 'project' },
        { id: 'p-tutor', label: 'Ivy West', icon: 'book', kind: 'project' },
        { id: 'p-roblox', label: 'Roblox Games', icon: 'grid', kind: 'project' },
        { id: 'p-drone', label: 'Drone', icon: 'plane', kind: 'project' },
        { id: 'p-brand', label: 'Personal Brand', icon: 'user', kind: 'project' },
        { id: 'p-faceless', label: 'Faceless Reels + Instagram', icon: 'video', kind: 'project' },
        { id: 'p-books', label: 'Amazon AI Books', icon: 'book', kind: 'project' },
        { id: 'p-photo', label: 'Photography Business', icon: 'camera', kind: 'project' },
        { id: 'p-posting', label: 'Posting', icon: 'pen', kind: 'project' },
        { id: 'p-helios', label: 'Project HELIOS', icon: 'command', kind: 'project' }
      ] },
      { group: true, label: 'Past', items: [
        { id: 'p-resale', label: 'Sneaker resale', icon: 'archive', kind: 'project' },
        { id: 'p-tutor-past', label: 'Calc tutoring', icon: 'archive', kind: 'project' }
      ] },
      { add: 'project', label: 'New project' }
    ] },
    { id: 'agents', label: 'Agent city', icon: 'agents', def: 'city', tree: [
      { id: 'city', label: 'City view', icon: 'agents' },
      { group: true, label: 'Buildings', items: [
        /* agent canon (13): working Scout, Ledger, Builder, Recruiter, Librarian; waiting on you Sync; the other 7 scheduled */
        { id: 'b-clothing', label: 'VYCE / Solace', icon: 'building', kind: 'building', badge: { text: '2 working', tone: 'run', label: '3 agents: Scout and Ledger working, Sketch scheduled' } },
        { id: 'b-print', label: 'Photography', icon: 'building', kind: 'building', badge: { text: '1 working', tone: 'run', label: '2 agents: Builder working, Lister scheduled' } },
        { id: 'b-career', label: 'Career office', icon: 'building', kind: 'building', badge: { text: 'Needs you', tone: 'need', label: '2 agents: Recruiter has 3 applications for you to review, Tailor scheduled' } },
        { id: 'b-research', label: 'Research lab', icon: 'building', kind: 'building' },
        { id: 'b-hq', label: 'Helios HQ', icon: 'building', kind: 'building', badge: { text: 'Needs you', tone: 'need', label: '4 agents: Sync is waiting on you, Librarian working, Herald and Triage scheduled' } }
      ] },
      { id: 'activity', label: 'Live activity', icon: 'activity' },
      { id: 'schedules', label: 'Schedules', icon: 'clock' }
    ] },
    { id: 'connectors', label: 'Connectors', icon: 'plug', def: 'linked', tree: [
      { id: 'linked', label: 'Linked accounts', icon: 'link' },
      { id: 'health', label: 'Connection health', icon: 'activity', badge: { text: '1 issue', tone: 'need', label: 'Garmin Connect needs you to sign in again' } },
      { id: 'recommended', label: 'Recommended', icon: 'bolt' },
      { group: true, label: 'By pillar', items: [
        { id: 'pillar-briefing', label: 'Briefing', icon: 'briefing' },
        { id: 'pillar-social', label: 'Social', icon: 'users' },
        { id: 'pillar-wellness', label: 'Wellness', icon: 'heart' },
        { id: 'pillar-financial', label: 'Financial', icon: 'wallet' },
        { id: 'pillar-professional', label: 'Professional', icon: 'briefcase' },
        { id: 'pillar-projects', label: 'Projects', icon: 'projects' }
      ] }
    ] },
    { id: 'plugins', label: 'Plugins', icon: 'puzzle', def: 'overview', tree: [
      { id: 'overview', label: 'Overview', icon: 'grid', badge: { text: '3 differ', tone: 'need', label: '3 tools have settings that differ' } },
      { id: 'mcp', label: 'MCP servers', icon: 'database' },
      { id: 'skills', label: 'Skills', icon: 'book' },
      { id: 'tools', label: 'Tools', icon: 'tools' },
      { id: 'instructions', label: 'Instructions', icon: 'note' },
      { group: true, label: 'Coding tools', items: [
        { id: 'tool-claude', label: 'Claude Code', icon: 'terminal' },
        { id: 'tool-codex', label: 'Codex', icon: 'terminal' },
        { id: 'tool-cursor', label: 'Cursor', icon: 'terminal' },
        { id: 'tool-antigravity', label: 'Antigravity', icon: 'terminal' },
        { id: 'tool-opencode', label: 'OpenCode', icon: 'terminal' }
      ] }
    ] },
    /* Settings is its own page, like other tools' settings: out of the switcher, opened from the avatar menu or ⌘, */
    { id: 'settings', label: 'Settings', icon: 'settings', def: 'general', hidden: true, tree: [
      { id: 'general', label: 'General', icon: 'settings' },
      { id: 'appearance', label: 'Appearance', icon: 'moon' },
      { id: 'models', label: 'Models', icon: 'cpu' },
      { id: 'voice', label: 'Voice', icon: 'mic' },
      { id: 'privacy', label: 'Privacy', icon: 'eye' },
      { id: 'studio', label: 'Studio', icon: 'studio' }
    ] }
  ];
  /* old hashes that moved: '<section>/<page>' -> [section, page] */
  const MOVED = { 'command/tools': ['plugins', 'overview'], 'command/chat-print': ['chats', 'chat-print'], 'command/chat-intern': ['chats', 'chat-intern'], 'command/chat-tri': ['chats', 'chat-tri'], 'command/settings': ['settings', 'general'], 'markets/overview': ['briefing', 'markets'] };
  ['heatmap', 'real-estate', 'domestic', 'international', 'oil', 'materials', 'metals', 'crypto', 'quote'].forEach(p => { MOVED['markets/' + p] = ['briefing', p]; });
  const section = (id) => H.sections.find(s => s.id === id);
  /* walk every page node of a section: fn(node, parent) */
  function eachPage(sec, fn) {
    (function walk(list, parent) {
      (list || []).forEach(n => {
        if (n.group) walk(n.items, parent);
        else if (!n.add) { fn(n, parent); if (n.kids) walk(n.kids, n); }
      });
    })(sec && sec.tree, null);
  }
  function findNode(sec, pageId) {
    let hit = null;
    eachPage(sec, (n, parent) => { if (!hit && n.id === pageId) hit = { node: n, parent }; });
    return hit;
  }
  H.findPage = (sectionId, pageId) => findNode(section(sectionId), pageId);
  /* flat [{id, label}] of a section's pages, e.g. H.listPages('projects') */
  H.listPages = (sectionId) => { const out = []; eachPage(section(sectionId), n => out.push({ id: n.id, label: n.label })); return out; };

  /* ---------- views ---------- */
  const views = {};
  H.addViews = (sectionId, map) => {
    const v = views[sectionId] || (views[sectionId] = {});
    Object.keys(map || {}).forEach(k => {
      const x = map[k];
      v[k] = typeof x === 'function' ? { render: x } : x;
    });
  };
  /* The view that renders a page. A view sets live: true only when everything it shows comes from H.data
     collections; in live mode every other view gets a "Sample" badge (it still renders prototype content). */
  H.viewFor = (sectionId, page) => { const v = views[sectionId] || {}; return v[page] || v[String(page).split(':')[0]] || GENERIC; };
  const SAMPLE_TIP = 'Built-in sample content. This page is not driven by your vault or the brain yet';

  /* ---------- routing ---------- */
  H.state = H.state || {};
  H.query = {};
  H.current = { section: null, page: null };
  const lastPage = {};
  let cleanup = null;

  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const qi = raw.indexOf('?');
    const path = qi < 0 ? raw : raw.slice(0, qi), qs = qi < 0 ? '' : raw.slice(qi + 1);
    const slash = path.indexOf('/');
    const sid = slash < 0 ? path : path.slice(0, slash);
    let pid = slash < 0 ? '' : path.slice(slash + 1);
    try { pid = decodeURIComponent(pid); } catch (e) { /* keep raw */ }
    const query = {};
    new URLSearchParams(qs).forEach((v, k) => { query[k] = v; });
    return { sid, pid, query, qs };
  }
  const hashFor = (sid, pid) => '#/' + sid + '/' + encodeURIComponent(pid);

  H.navigate = (sectionId, pageId) => {
    const sec = section(sectionId) || H.sections[0];
    const pid = pageId || lastPage[sec.id] || sec.def;
    const target = hashFor(sec.id, pid);
    if (location.hash === target) render(true);
    else location.hash = target;
  };
  H.rerender = () => render(false);
  /* sections' own tree add rows: {add: '<key>'} calls H.addRows[key] (Comms' New channel) */
  H.addRows = {};
  /* Settings closes back to the page Daniel opened it from */
  H.closeSettings = () => { const f = H.settingsFrom || { section: 'command', page: 'overview' }; H.navigate(f.section, f.page); };

  function route() {
    let { sid, pid, query, qs } = parseHash();
    const moved = MOVED[sid + '/' + pid];
    if (moved) [sid, pid] = moved;
    const sec = section(sid) || H.sections[0];
    const page = pid || lastPage[sec.id] || sec.def;
    const canonical = hashFor(sec.id, page) + (qs ? '?' + qs : '');
    if (location.hash !== canonical) history.replaceState(null, '', canonical);
    H.query = query;
    const changed = H.current.section !== sec.id || H.current.page !== page;
    const secChanged = H.current.section !== sec.id;
    const switching = changed && H.current.section !== null;
    H.current = { section: sec.id, page };
    lastPage[sec.id] = page;
    if (query.noagent) closePanel(true);
    if (sec.id !== 'settings') H.settingsFrom = { section: sec.id, page };
    if (changed) H.emit('navigate', { section: sec.id, page });
    if (secChanged) buildTree(true);
    render(true, switching);
  }

  /* ---------- rendering ---------- */
  const rootClass = (pid) => (String(pid).split(':')[0].replace(/[^a-zA-Z0-9]+/g, '-') || 'page');
  function labelFor(sec, page, hit) {
    if (hit) return hit.node.label;
    const sub = page.includes(':') ? page.slice(page.indexOf(':') + 1) : page;
    return sub.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase());
  }
```
