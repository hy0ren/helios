Shared shell: titlebar, rail, sidebar, main sheet, Helios panel.

## .superpowers/brainstorm/33920-1792503359/build/shell/body.html
```html
<div class="app" id="app">
  <header class="titlebar" id="titlebar">
    <div class="tb-left">
      <div class="lights" aria-hidden="true"><i></i><i></i><i></i></div>
      <button type="button" class="btn btn-icon" id="tb-side" aria-label="Hide sidebar" aria-pressed="true" data-tip="Sidebar" data-keys="⌘ B"><i data-icon="sidebar"></i></button>
      <button type="button" class="btn btn-icon" id="tb-back" aria-label="Back" data-tip="Back"><i data-icon="chevron-left"></i></button>
      <button type="button" class="btn btn-icon" id="tb-fwd" aria-label="Forward" data-tip="Forward"><i data-icon="chevron-right"></i></button>
    </div>
    <div class="tb-title">Helios</div>
    <div class="tb-right">
      <span class="tb-sample" data-tip="Every name and number here is sample data for the prototype">Sample data</span>
      <span class="tb-status" data-tip="M5 Mac Studio, reachable from your phone" data-ai="Mac Studio: online, 171 of 256 GB memory in use, 1.9 of 4 TB storage used" data-ai-kind="metric" tabindex="0"><span class="dot ok"></span>Mac Studio online</span>
      <span class="tb-status model" data-tip="Helios General 235B is in memory and answering" data-ai="Local model: Helios General 235B loaded on the Mac Studio" data-ai-kind="metric" tabindex="0"><i data-icon="cpu"></i>Local model loaded</span>
      <button type="button" class="btn btn-icon" id="tb-panel" aria-label="Hide Helios panel" aria-pressed="true" data-tip="Helios panel" data-keys="⌘ J"><i data-icon="panel-right"></i></button>
    </div>
  </header>
  <div class="shell">
    <nav class="rail" id="rail" aria-label="Sections">
      <div class="rail-secs" id="rail-secs"></div>
      <div class="rail-foot">
        <button type="button" class="rail-btn rail-sync" id="rail-sync" aria-label="Sync status: everything synced 2 minutes ago" data-tip="Synced 2 min ago"><i data-icon="download"></i></button>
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
