# Helios application shell

## app/shell/body.html

```html
<div class="app" id="app">
  <header class="titlebar" id="titlebar">
    <div class="tb-left">
      <div class="lights" aria-hidden="true"><i></i><i></i><i></i></div>
      <button type="button" class="btn btn-icon" id="tb-side" aria-label="Hide sidebar" aria-pressed="true" data-tip="Sidebar" data-keys="⌘ B"><i data-icon="sidebar"></i></button>
      <button type="button" class="btn btn-icon" id="tb-back" aria-label="Back" data-tip="Back"><i data-icon="chevron-left"></i></button>
      <button type="button" class="btn btn-icon" id="tb-fwd" aria-label="Forward" data-tip="Forward"><i data-icon="chevron-right"></i></button>
    </div>
    <div class="tb-title" role="img" aria-label="HELIOS">
      <!--@@HELIOS_MARK@@-->
      <svg class="tb-wordmark" viewBox="0 0 124 24" fill="none" aria-hidden="true" focusable="false">
        <g fill="currentColor">
          <path d="M4 4H8V10H17V4H21V20H17V14H8V20H4Z"/>
          <path d="M27 4H43L40 8H31V10H40V14H31V16H43L40 20H27Z"/>
          <path d="M49 4H53V16H65L62 20H49Z"/>
          <path d="M70 4H74V20H70Z"/>
          <path fill-rule="evenodd" d="M83 4H95L99 8V16L95 20H83L79 16V8ZM85 8L83 10V14L85 16H93L95 14V10L93 8Z"/>
          <path d="M108 4H122L119 8H109V10H117L121 14V17L118 20H104L107 16H117V14H109L105 10V7Z"/>
        </g>
      </svg>
    </div>
    <div class="tb-right">
      <button type="button" class="btn btn-icon" id="tb-search" aria-label="Search everything (Command or Control K)" data-tip="Search everything" aria-haspopup="dialog"><i data-icon="search"></i></button>
      <span class="tb-sample" data-tip="Every name and number here is sample data for the prototype">Sample data</span>
      <button type="button" class="tb-status tb-conn" id="tb-conn" aria-haspopup="dialog" aria-expanded="false" data-tip="Mac Studio reachable, cloud agents online, synced 2 min ago" data-ai="Connection status: Studio online&#10;Mac Studio reachable over Tailscale, cloud agents online, Helios General 235B and Helios Coder 80B loaded, synced 2 min ago" data-ai-kind="metric" tabindex="0"><span class="dot ok"></span><span class="tc-l">Studio online</span></button>
      <button type="button" class="btn btn-icon" id="tb-panel" aria-label="Hide Helios panel" aria-pressed="true" data-tip="Helios panel" data-keys="⌘ J"><i data-icon="panel-right"></i></button>
    </div>
  </header>
  <div class="shell">
    <nav class="rail" id="rail" aria-label="Sections">
      <div class="rail-secs" id="rail-secs"></div>
      <div class="rail-foot">
        <button type="button" class="rail-btn rail-usage" id="rail-usage" aria-label="Usage limits"><i data-icon="chart"></i></button>
        <button type="button" class="rail-btn rail-sync" id="rail-sync" aria-label="Sync now. Synced 2 min ago" data-tip="Synced 2 min ago, click to sync now"><i data-icon="download"></i></button>
        <button type="button" class="rail-me" id="rail-me" aria-label="Daniel Mastick" aria-haspopup="menu" aria-expanded="false" data-tip="Daniel Mastick">DM</button>
      </div>
    </nav>
    <aside class="side" id="side" aria-label="Pages">
      <div class="side-head" id="side-head">
        <button type="button" class="side-title" id="side-title" aria-haspopup="menu" aria-expanded="false"><span id="side-name">Helios</span><i data-icon="chevron-down"></i></button>
        <input class="side-find" id="side-find" type="search" placeholder="Filter pages" aria-label="Filter pages" autocomplete="off">
        <button type="button" class="btn btn-icon" id="side-bell" aria-label="Alerts, 1 new" data-tip="Alerts"><i data-icon="bell"></i><span class="side-bell-dot"></span></button>
        <button type="button" class="btn btn-icon" id="side-search" aria-label="Filter pages" data-tip="Filter pages"><i data-icon="search"></i></button>
      </div>
      <div class="tree" id="tree"></div>
      <div class="side-foot" id="side-foot">
        <div class="gauge" tabindex="0" data-frac="0.668" data-tip="Helios General 235B and Helios Coder 80B use most of it" data-ai="Mac Studio memory: 171 of 256 GB in use, mostly Helios General 235B and Helios Coder 80B" data-ai-kind="metric" role="meter" aria-label="Memory in use" aria-valuemin="0" aria-valuemax="256" aria-valuenow="171"><svg viewBox="0 0 100 80" aria-hidden="true"></svg><div class="v num">171<small>of 256 GB</small></div><div class="l">Memory</div></div>
        <div class="gauge" tabindex="0" data-frac="0.475" data-tip="Models, the vault and offline libraries" data-ai="Mac Studio storage: 1.9 of 4 TB used by local models, the Obsidian vault and offline libraries" data-ai-kind="metric" role="meter" aria-label="Storage used" aria-valuemin="0" aria-valuemax="4" aria-valuenow="1.9"><svg viewBox="0 0 100 80" aria-hidden="true"></svg><div class="v num">1.9<small>of 4 TB</small></div><div class="l">Storage</div></div>
      </div>
    </aside>
    <main class="sheet main-sheet" id="main-sheet">
      <div class="main-scroll" id="main-scroll"></div>
      <button type="button" class="orb-fab" id="orb-fab" aria-label="Show Helios" data-tip="Show Helios" data-keys="⌘ J"><canvas aria-hidden="true"></canvas></button>
    </main>
    <div class="panel-wrap" id="panel-wrap">
      <div class="panel-grip" id="panel-grip"></div>
      <aside class="sheet helios-panel" id="helios-panel" aria-label="Helios"></aside>
    </div>
  </div>
</div>
<div class="scrim" id="scrim"></div>
<div id="layer"></div>
<div class="toasts" id="toasts" role="status" aria-live="polite"></div>
<div id="helios-errors" hidden></div>

```

## app/shell/15-frame.css

```css
/* frame extras: everything now lives in shell.html. Kept so assemble.py order stays stable. */

.t-chat>.t-row{padding-right:32px}
.t-chat-trash{position:absolute;right:2px;top:0;display:grid;place-items:center;width:28px;height:28px;border-radius:var(--r-ctl);color:var(--ink-3);opacity:0}
.t-chat:hover .t-chat-trash,.t-chat:focus-within .t-chat-trash{opacity:1}
.t-chat-trash:hover{background:var(--hover);color:var(--ember)}
.t-chat-trash .ic{width:15px;height:15px}
.t-chat-trash:disabled{opacity:.4;cursor:wait}
.tree.filtering .t-chat:has(>.miss){display:none}
@media (hover:none),(max-width:819px){.t-chat-trash{opacity:1}}
@media (max-width:639px){.t-chat>.t-row{padding-right:44px}.t-chat-trash{width:44px;height:44px}}

```

## app/shell/95-phone.css

```css
/* Helios on a phone (under 640px). The rail becomes a bottom tab bar (shell/96-phone.js builds it),
   the titlebar shrinks to the wordmark, the page list and the Helios panel become sheets,
   and navigation is at least 44px to touch, every other control at least 36px. Safe-area insets keep it clear of the notch and home bar. */
.ph-tabs{display:none}

@media (max-width:639px){
  .btn{min-height:40px;min-width:40px}
  .btn.sm,.seg button,.chip{min-height:36px}
  .page-head .actions{flex-wrap:wrap;max-width:100%}
  .input{min-height:40px}
  .mfd-head{flex-wrap:wrap}
  .main-scroll .mfd table:not(.sr-only){display:block;max-width:100%;overflow-x:auto;overscroll-behavior-inline:contain}
  :root{--ph-bar:56px}
  html,body{overscroll-behavior:none}
  .app{grid-template-rows:calc(44px + env(safe-area-inset-top)) minmax(0,1fr) auto}

  /* titlebar: page list on the left, wordmark in the middle, room for one status chip on the right */
  .titlebar{position:relative;z-index:39;gap:8px;padding:env(safe-area-inset-top) max(6px,env(safe-area-inset-right)) 0 max(6px,env(safe-area-inset-left));-webkit-app-region:no-drag}
  .lights,#tb-back,#tb-fwd,.tb-sample{display:none}
  .titlebar .btn-icon{width:44px;height:44px}
  .titlebar .btn-icon .ic{width:20px;height:20px}
  .tb-wordmark{width:96px;height:20px}
  .tb-right{gap:4px;overflow:hidden}
  /* the connection chip (shell/16-conn.css) keeps its own look; it just needs a 44px tap height here */
  .titlebar .tb-conn{min-height:44px;min-width:28px;justify-content:center;gap:0;font-size:0}   /* the dot says it; search needs the room */

  /* the rail's job moves to the tab bar */
  .rail{display:none}
  .main-scroll{overscroll-behavior:contain;padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)}

  .ph-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));position:relative;z-index:30;
    padding:0 max(4px,env(safe-area-inset-right)) env(safe-area-inset-bottom) max(4px,env(safe-area-inset-left));
    background:var(--bezel);border-top:1px solid var(--line)}
  .ph-tab{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;height:var(--ph-bar);
    color:var(--ink-3);font:500 var(--t-xs)/1 var(--ui)}
  .ph-tab .ic{width:22px;height:22px}
  .ph-ic{position:relative;display:grid;place-items:center;width:44px;height:28px;border-radius:var(--r-pill)}
  .ph-tab:active .ph-ic{background:var(--hover)}
  .ph-tab[aria-current="page"]{color:var(--ink)}
  .ph-tab[aria-current="page"] .ph-ic{background:var(--raised)}
  /* the rail's ember marker, turned to sit on the bar's top edge */
  .ph-tab[aria-current="page"]::before{content:"";position:absolute;top:-1px;left:50%;width:28px;height:2px;margin-left:-14px;background:var(--ember)}
  .ph-tab[aria-expanded="true"]{color:var(--ink)}
  .ph-dot{position:absolute;top:2px;right:9px;width:8px;height:8px;border-radius:50%;background:var(--ember);box-shadow:0 0 0 2px var(--bezel)}

  /* the section's page list: a sheet above the tab bar */
  .side{left:8px;right:8px;top:auto;bottom:calc(var(--ph-bar) + env(safe-area-inset-bottom) + 8px);width:auto;max-height:min(70dvh,560px)}
  .side-head{height:52px}
  .side-head .btn-icon{width:44px;height:44px}
  .side-title{height:40px;padding:0 10px;font-size:var(--t-lg)}
  .side-find{height:40px;font-size:16px}   /* 16px stops iOS zooming in on focus */
  .t-row{height:44px;font-size:var(--t-lg)}
  .tree-ghead{height:36px}

  /* menus: thumb-sized rows */
  .menu{width:min(300px,calc(100vw - 16px))}
  .menu-item{height:44px;font-size:var(--t-lg)}
  .menu-item.tall{min-height:52px}

  /* Helios: a sheet below the hero bar, which owns the panel toggle. */
  .panel-wrap,.app.panel-hidden .panel-wrap{top:calc(44px + env(safe-area-inset-top));bottom:0;left:0;right:0;width:auto;z-index:50;border-left:0;
    padding:0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
  .app.panel-hidden .panel-wrap{transform:translateY(100%)}
  .helios-panel input,.helios-panel textarea{font-size:16px}

  /* the floating Helios button rides above the tab bar; Overview has the orb itself, so it stays out of the way there */
  .orb-fab{right:12px;bottom:12px;width:52px;height:52px}
  .orb-fab canvas{width:50px;height:50px}
  .app.panel-hidden:has(.sec-command.view-overview) .orb-fab{display:none}

  .toasts{width:calc(100vw - 24px)}   /* core places it above the main sheet, so above the tab bar */
  .toast{max-width:100%}
  .dlg input,.dlg textarea,.dlg select{font-size:16px}
}
@media (max-width:639px){
  /* pages scroll clear of the floating Helios button */
  .app.panel-hidden .main-scroll>.page{padding-bottom:84px}
}
@media (max-width:639px){
  .hp-head .btn-icon{width:40px;height:40px}
}

```
