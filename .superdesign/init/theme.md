# Helios theme

Barlow UI, Barlow Semi Condensed numerals, graphite surface, arc blue charts, ember primary actions. Rounded controls and 1px dividers.

```css
/* ================= Flight deck tokens (style/FLIGHTDECK.md) ================= */
:root{
  color-scheme:dark;
  --void:#05080C; --bezel:#0A0E13; --display:#0E141B; --raised:#151D26; --hover:#1A232D;
  --line:#1B2530; --line-2:#2A3744; --tick:#3A4856; --tick-hi:#64727F;
  --ink:#EAF0F5; --ink-2:#93A1AE; --ink-3:#7D8A97;
  --ember:#FF8A1F; --ember-hi:#FFB15C; --ember-ink:#1A0C00; --ember-wash:rgba(255,138,31,.12); --ember-line:rgba(255,138,31,.38);
  --arc:#3FA9FF; --arc-hi:#8CCBFF; --arc-ink:#04121F; --arc-wash:rgba(63,169,255,.12);
  --go:#3DDC97; --stop:#FF5C5C;
  --r-sharp:2px; --r-ctl:5px; --r-display:2px; --r-group:8px; --r-float:10px; --r-pill:999px;  /* corners by role: DESIGN.md 1 */
  --ui:'Barlow',system-ui,-apple-system,sans-serif; --num:'Barlow Semi Condensed','Barlow',system-ui,sans-serif;
  --t-xs:11px; --t-sm:12px; --t-md:13px; --t-lg:15px; --t-h1:22px; --t-xl:24px; --t-figure-lg:28px; --t-2xl:32px;
  --shadow-float:0 18px 48px rgba(0,0,0,.55);
  --rail-w:48px; --side-w:200px; --panel-w:340px; --pad-x:20px; --gap:12px;
  /* v2 names kept as aliases so older markup still reads correctly */
  --text:var(--ink); --text-2:var(--ink-2); --text-3:var(--ink-3); --sheet:var(--void); --slab:var(--display); --lift:var(--raised);
}

/* ---------- base ---------- */
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;height:100%}
body{background:var(--void);color:var(--ink);font:400 var(--t-md)/1.4 var(--ui);overflow:hidden;
  -webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;font-variant-numeric:tabular-nums}
h1,h2,h3,h4,h5,p,ul,ol,figure{margin:0}
ul,ol{padding:0;list-style:none}
button,input,textarea,select{font:inherit;color:inherit;letter-spacing:inherit}
button{background:none;border:0;padding:0;margin:0;cursor:pointer;text-align:inherit;-webkit-tap-highlight-color:transparent}
button:disabled{cursor:default;opacity:.45}
a{color:var(--arc-hi);text-decoration:none}
a:hover{text-decoration:underline}
:focus{outline:none}
:focus-visible{outline:2px solid var(--arc);outline-offset:2px;border-radius:var(--r-ctl)}
::selection{background:color-mix(in srgb,var(--arc) 30%,transparent);color:var(--ink)}
::-webkit-scrollbar{width:8px;height:8px}
::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
::-webkit-scrollbar-thumb{background:var(--line-2);border-radius:999px}
::-webkit-scrollbar-thumb:hover{background:var(--tick)}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
[hidden]{display:none!important}
.ic{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.ic.s14{width:14px;height:14px}.ic.s16{width:16px;height:16px}.ic.s20{width:20px;height:20px}

/* ---------- type roles ---------- */
.num{font-family:var(--num);font-variant-numeric:tabular-nums}
.t-2xl{font:600 var(--t-2xl)/1.05 var(--ui);letter-spacing:-.01em}
.t-xl{font:600 var(--t-xl)/1.1 var(--num)}
.t-lg{font-size:var(--t-lg);line-height:1.35}
.t-md{font-size:var(--t-md)}
.t-sm{font-size:var(--t-sm)}
.t-xs{font-size:var(--t-xs)}
.t-title{font:600 var(--t-md)/1.2 var(--ui)}
.t-body{font:400 var(--t-md)/1.5 var(--ui);max-width:68ch}
.t-meta{font-size:var(--t-sm);color:var(--ink-2)}
.muted{color:var(--ink-2)} .faint{color:var(--ink-3)}
.ember{color:var(--ember-hi)} .arc{color:var(--arc-hi)} .up{color:var(--go)} .down{color:var(--stop)}
.nw{white-space:nowrap}
.cents{color:var(--ink-2)}
.delta{font-family:var(--num);font-weight:500;font-variant-numeric:tabular-nums;white-space:nowrap}
.delta.up{color:var(--go)} .delta.down{color:var(--stop)} .delta.flat{color:var(--ink-2)}
code,.code{font:500 var(--t-sm)/1.5 var(--num);font-variant-ligatures:none;color:var(--ink-2)}

/* ================= window frame ================= */
.app{display:grid;grid-template-rows:40px minmax(0,1fr);height:100vh;height:100dvh}
.titlebar{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:16px;padding:0 10px 0 14px;background:var(--bezel);
  border-bottom:1px solid var(--line);user-select:none;-webkit-user-select:none;-webkit-app-region:drag}
.titlebar button,.titlebar [data-tip]{-webkit-app-region:no-drag}
.tb-left,.tb-right{display:flex;align-items:center;min-width:0}
.tb-left{gap:2px}
.tb-right{justify-content:flex-end;gap:18px}
.lights{display:flex;gap:8px;margin-right:14px}
html.electron .lights{visibility:hidden}  /* native traffic lights sit here */
.lights i{width:12px;height:12px;border-radius:50%;background:#FF5F57}  /* macOS window controls keep Apple's colours in every theme */
.lights i:nth-child(2){background:#FEBC2E}.lights i:nth-child(3){background:#28C840}
/* Angular HUD lettering stays vector-sharp without loading another font. */
.tb-title{display:flex;align-items:center;justify-content:center;color:var(--arc-hi);pointer-events:none}
.tb-wordmark{display:block;width:116px;height:24px;filter:drop-shadow(0 0 4px var(--glow-title))}
@media(max-width:480px){
  .tb-wordmark{width:100px}
  #tb-back,#tb-fwd{display:none}
}
.tb-status{display:inline-flex;align-items:center;gap:7px;font-size:var(--t-sm);color:var(--ink-2);white-space:nowrap;border-radius:var(--r-ctl)}
.tb-status .ic{width:15px;height:15px}
.tb-sample,.page-sample{border:1px dashed var(--line-2);border-radius:var(--r-pill);padding:2px 9px;color:var(--ink-3);font-size:var(--t-xs);white-space:nowrap}
.page-sample{display:inline-block;vertical-align:middle;font-weight:400;letter-spacing:0;line-height:1.4;margin:0 0 8px}
.page-head h1 .page-sample{margin:0 0 0 6px}
.titlebar .btn-icon{width:28px;height:28px;color:var(--ink-3)}
.titlebar .btn-icon:hover{color:var(--ink)}
.titlebar .btn.btn-icon[aria-pressed="true"]{background:transparent;color:var(--ink-2)}
.titlebar .btn.btn-icon[aria-pressed="true"]:hover{background:var(--hover);color:var(--ink)}

.shell{display:flex;min-height:0}
.app.side-hidden .side:not(.tree-open){display:none}

/* icon rail (sections, Codex-style), then the tree column: section name, tree, instrument gauges */
.rail{width:var(--rail-w);flex:none;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:6px 0 8px;
  background:var(--bezel);border-right:1px solid var(--line);min-height:0}
.rail-secs,.rail-foot{display:flex;flex-direction:column;align-items:center;gap:4px}
.rail-secs{min-height:0;overflow-y:auto;scrollbar-width:none}
.rail-foot{gap:10px}
.rail-btn{position:relative;width:32px;height:32px;flex:none;display:grid;place-items:center;border-radius:var(--r-ctl);color:var(--ink-3)}
.rail-btn .ic{width:18px;height:18px}
.rail-btn:hover{background:var(--hover);color:var(--ink)}
.rail-btn[aria-current="page"]{background:var(--raised);color:var(--ink)}
.rail-btn[aria-current="page"]::before{content:"";position:absolute;left:-8px;top:7px;bottom:7px;width:2px;background:var(--ember)}
.rail-sep{width:24px;height:1px;margin:4px 0;background:var(--line-2);flex:none}
.rail-add{color:var(--ink-3)}
.rail-sync{width:26px;height:26px;border-radius:var(--r-ctl);color:var(--arc-hi);background:var(--arc-wash)}
.rail-sync .ic{width:16px;height:16px}
.rail-sync:hover{background:var(--arc-wash);color:var(--ink);box-shadow:0 0 0 1px var(--arc) inset}
.rail-me{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;background:var(--ember);color:var(--ember-ink);
  font:600 11px/1 var(--num);letter-spacing:.02em}
.rail-me:hover,.rail-me[aria-expanded="true"]{box-shadow:0 0 0 2px var(--bezel),0 0 0 3px var(--ember-line)}

.side{width:var(--side-w);flex:none;display:flex;flex-direction:column;min-height:0;position:relative;background:var(--bezel);border-right:1px solid var(--line)}
.side-head{flex:none;display:flex;align-items:center;gap:2px;height:40px;padding:0 6px 0 8px}
.side-title{display:flex;align-items:center;gap:3px;min-width:0;height:26px;margin-right:auto;padding:0 5px;border-radius:var(--r-ctl);font:600 var(--t-md)/1 var(--ui);color:var(--ink)}
.side-title span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.3}
.side-title .ic{width:12px;height:12px;color:var(--ink-3)}
.side-title:hover{background:var(--hover)}
.side-head .btn-icon{width:24px;height:24px;border-radius:var(--r-ctl);color:var(--ink-3);position:relative}
.side-head .btn-icon .ic{width:15px;height:15px}
.side-head .btn-icon:hover{color:var(--ink)}
.side-bell-dot{position:absolute;top:4px;right:4px;width:6px;height:6px;border-radius:50%;background:var(--ember);box-shadow:0 0 0 2px var(--bezel)}
.side-find{display:none;flex:1;min-width:0;height:26px;margin-right:4px;padding:0 8px;border:1px solid var(--line-2);border-radius:var(--r-ctl);background:var(--display);
  font-size:var(--t-sm);color:var(--ink);outline:none}
.side-find:focus{border-color:var(--ember)}
.side-head.finding .side-title,.side-head.finding #side-bell{display:none}
.side-head.finding .side-find{display:block}

.tree{flex:1;min-height:0;overflow-y:auto;padding:2px 6px 12px}
.tree.filtering .t-gbody[hidden],.tree.filtering .t-kids[hidden]{display:block!important}
.tree.filtering .tree-ghead,.tree.filtering .t-toggle,.tree.filtering .t-row.new,.tree.filtering .t-row.miss{display:none}
.tree-group{margin-top:10px}
.tree-ghead{display:flex;align-items:center;gap:6px;width:100%;height:24px;padding:0 8px;border-radius:var(--r-ctl);font:500 var(--t-xs)/1 var(--ui);color:var(--ink-3)}
.tree-ghead:hover{color:var(--ink-2)}
.tree-ghead .ic{width:12px;height:12px;transform:rotate(90deg)}
.tree-ghead[aria-expanded="false"] .ic{transform:none}
.t-item{position:relative}
.t-row{display:flex;align-items:center;gap:8px;width:100%;height:28px;padding:0 8px;border-radius:var(--r-ctl);color:var(--ink-2);font-size:var(--t-md);
  text-align:left;text-decoration:none;cursor:pointer}
.t-row:hover{background:var(--hover);color:var(--ink);text-decoration:none}
.t-row[aria-current="page"]{background:var(--raised);color:var(--ink)}
.t-row .ic{width:16px;height:16px}
.t-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.t-row.kid{padding-left:32px;height:28px}
.t-item>.t-row{padding-right:28px}
.t-row.new{color:var(--ink-3)}
.t-row.new:hover{color:var(--ink)}
.t-count{flex:none;font-size:var(--t-xs);color:var(--ink-3);white-space:nowrap}
.t-count.run{color:var(--arc-hi)} .t-count.need{color:var(--ember-hi)} .t-count.warn{color:var(--stop)}
.t-item>.t-row .t-count{margin-right:-4px}
.t-toggle{position:absolute;right:4px;top:5px;width:18px;height:18px;border-radius:var(--r-ctl);display:grid;place-items:center;color:var(--ink-3)}
.t-toggle:hover{background:var(--hover);color:var(--ink)}
.t-toggle .ic{width:12px;height:12px}
.t-toggle[aria-expanded="true"] .ic{transform:rotate(90deg)}
.t-empty{padding:6px 8px;color:var(--ink-3);font-size:var(--t-sm)}

.side-foot{flex:none;display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:10px 10px 12px;border-top:1px solid var(--line)}

/* main canvas */
.main-sheet{flex:1 1 auto;min-width:0;position:relative;display:flex;flex-direction:column;overflow:hidden;background:var(--void)}
.main-scroll{flex:1;min-height:0;overflow:auto;container:main / inline-size}
.page{padding:18px var(--pad-x) 32px;max-width:1320px}

/* Helios panel frame (contents are styled further down) */
.panel-wrap{position:relative;flex:none;width:var(--panel-w);border-left:1px solid var(--line);background:var(--bezel)}
.helios-panel{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;background:var(--bezel)}
.app.panel-hidden .panel-wrap{width:0;border-left:0}
.app.panel-hidden .helios-panel{visibility:hidden}
.panel-grip{position:absolute;left:-4px;top:0;bottom:0;width:7px;cursor:col-resize;z-index:3}
.panel-grip:hover,.panel-grip.dragging{background:linear-gradient(90deg,transparent 3px,var(--arc) 3px,var(--arc) 4px,transparent 4px)}
.app.resizing{cursor:col-resize;user-select:none}
.scrim{position:fixed;inset:0;z-index:38;background:var(--scrim);display:none}

/* ================= Helios panel ================= */
.hp-head{position:relative;height:44px;flex:none;display:flex;align-items:center;gap:6px;padding:0 6px 0 12px;border-bottom:1px solid var(--line)}
.hp-title{font:600 var(--t-md)/1 var(--ui)}
.hp-st{display:inline-flex;align-items:center;gap:6px;font-size:var(--t-xs);color:var(--ink-2);white-space:nowrap}
.hp-st .dot{background:var(--go)}
.hp-head[data-state="listening"] .hp-st .dot{background:var(--arc)}
.hp-head[data-state="thinking"] .hp-st .dot,.hp-head[data-state="talking"] .hp-st .dot{background:var(--ember)}
.hp-head .spacer{flex:1}
.hp-head .btn-icon{width:26px;height:26px;color:var(--ink-2)}
.hp-head .hp-st{margin-left:4px}
.hp-head .btn-icon:hover{color:var(--ink)}
/* chat tabs: compact strip under the header. Dot = state (arc while Helios answers, ember for a reply you haven't seen) */
.hp-tabs{flex:none;display:flex;align-items:center;gap:2px;height:34px;padding:0 6px;border-bottom:1px solid var(--line)}
.hp-tabs-list{flex:1;min-width:0;display:flex;align-items:center;gap:2px;height:100%;overflow-x:auto;scrollbar-width:none}
.hp-tabs-list::-webkit-scrollbar{display:none}
.hp-tabs.fade-r .hp-tabs-list{-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 36px),transparent);mask-image:linear-gradient(to right,#000 calc(100% - 36px),transparent)}
.hp-tabs.fade-l .hp-tabs-list{-webkit-mask-image:linear-gradient(to left,#000 calc(100% - 24px),transparent);mask-image:linear-gradient(to left,#000 calc(100% - 24px),transparent)}
.hp-tabs.fade-l.fade-r .hp-tabs-list{-webkit-mask-image:linear-gradient(to right,transparent,#000 24px,#000 calc(100% - 24px),transparent);mask-image:linear-gradient(to right,transparent,#000 24px,#000 calc(100% - 24px),transparent)}
.hp-tab{position:relative;flex:1 1 0;min-width:56px;max-width:200px;border-radius:var(--r-ctl)}
.hp-tab.on{flex:1.6 1 0;min-width:84px;max-width:220px;background:var(--raised)}
.hp-tab:not(.on):hover{background:var(--hover)}
.hp-tab-b{display:flex;align-items:center;gap:6px;width:100%;height:24px;padding:0 8px;border-radius:var(--r-ctl);
  font:500 var(--t-sm)/1 var(--ui);color:var(--ink-2);white-space:nowrap}
.hp-tab-b:focus-visible{outline-offset:-2px}
.hp-tab.on .hp-tab-b{color:var(--ink);padding-right:24px}
.hp-tab:not(.on):hover .hp-tab-b{color:var(--ink)}
.hp-tab-b .dot{width:6px;height:6px}
.hp-tab-t{min-width:0;overflow:hidden;text-overflow:ellipsis;line-height:1.3}
.hp-tab-x{position:absolute;right:3px;top:4px;width:16px;height:16px;display:grid;place-items:center;border-radius:3px;color:var(--ink-3);opacity:0}
.hp-tab-x .ic{width:12px;height:12px;stroke-width:1.8}
.hp-tab.on .hp-tab-x,.hp-tab:hover .hp-tab-x{opacity:1}
.hp-tab:not(.on):hover .hp-tab-x{background:var(--hover);box-shadow:-8px 0 6px -2px var(--hover)}  /* masks the title end, flat */
.hp-tab-x:hover{color:var(--ink);background:var(--line-2)!important}
.hp-tabs-btn{flex:none;width:24px;height:24px;display:grid;place-items:center;border-radius:var(--r-ctl);color:var(--ink-2)}
.hp-tabs-btn:hover{background:var(--hover);color:var(--ink)}
.hp-tabs-btn[aria-expanded="true"]{background:var(--raised);color:var(--ink)}
.hp-tabs-btn{position:relative}
.hp-tabs-btn[data-st]::after{content:"";position:absolute;top:5px;right:5px;width:6px;height:6px;border-radius:50%;background:var(--arc);box-shadow:0 0 0 2px var(--bezel)}
.hp-tabs-btn[data-st="need"]::after{background:var(--ember)}
.hp-threads{flex:1;min-height:0;display:flex;flex-direction:column}
.hp-orb{flex:none;display:flex;flex-direction:column;align-items:center;padding:8px 12px 2px;border-bottom:1px solid var(--line)}
.hp-orb .orb{display:block;width:100%;height:92px}
.hp-orb .bars{display:block;width:100%;height:22px;margin-top:-4px}
.hp-orb .anno{display:flex;justify-content:space-between;width:100%;margin-top:4px;padding-bottom:6px;font-size:var(--t-xs);color:var(--ink-3);white-space:nowrap}
.hp-orb .anno b{font:500 var(--t-xs)/1 var(--num);color:var(--ink-2);margin-left:4px}
/* docked: the orb sits small in the header (Overview has the big console; scrolling the thread does the same) */
.helios-panel.collapsed .hp-orb,.helios-panel.docked .hp-orb{padding:0;border:0;height:0}
.helios-panel.collapsed .hp-orb .orb,.helios-panel.docked .hp-orb .orb{position:absolute;z-index:2;top:6px;left:8px;width:32px;height:32px;pointer-events:none}
.helios-panel.collapsed .hp-orb .bars,.helios-panel.docked .hp-orb .bars,
.helios-panel.collapsed .hp-orb .anno,.helios-panel.docked .hp-orb .anno{display:none}
.helios-panel.collapsed .hp-head,.helios-panel.docked .hp-head{padding-left:46px}
.hp-thread{flex:1;min-height:0;overflow-y:auto;padding:12px 12px 8px;display:flex;flex-direction:column;gap:16px;
  -webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 16px);mask-image:linear-gradient(to bottom,transparent 0,#000 16px)}  /* scrolled text fades under the edge instead of being sliced */
/* context meter in the header: a sharp 3px instrument bar, arc (machine), ember once the chat is nearly full */
.hp-cm{display:inline-flex;align-items:center;gap:6px;margin-right:4px;font-size:var(--t-xs);color:var(--ink-3);white-space:nowrap}
.hp-cm-bar{width:36px;height:3px;background:var(--line-2);border-radius:var(--r-sharp);overflow:hidden}
.hp-cm-bar i{display:block;height:100%;width:0;background:var(--arc);transition:width .3s ease}
.hp-cm.hi .hp-cm-bar i{background:var(--ember)}
.hp-cm b{font:500 var(--t-xs)/1 var(--num);color:var(--ink-2);font-variant-numeric:tabular-nums}
/* quick commands: one row of small chips above the composer */
.hp-quick{flex:none;display:flex;gap:4px;padding:8px 10px 0;overflow-x:auto;scrollbar-width:none}
.hp-quick::-webkit-scrollbar{display:none}
.hp-qc{flex:none;height:24px;padding:0 8px;border:1px solid var(--line-2);border-radius:var(--r-ctl);font:500 var(--t-xs)/1 var(--ui);color:var(--ink-2);white-space:nowrap}
.hp-qc:hover{background:var(--hover);color:var(--ink)}
.hp-quick+.composer{margin-top:6px}
.comp-chip .cc-e{color:var(--ink-3)}
.comp-chip .cc-e:empty{display:none}
.comp-chip.model-chip{gap:6px}
.composer.compact .model-chip{flex:none;height:26px;align-self:center}
.hp-hint{flex:none;font-size:var(--t-xs);color:var(--ink-2);padding:0 12px 10px}
.hp-hint .kbd{min-width:18px;padding:0 5px}

/* transcript entries (panel and mini chats): speaker and time over plain text, never bubbles */
.day{display:flex;align-items:center;gap:10px;font-size:var(--t-xs);color:var(--ink-3)}
.day::after{content:"";flex:1;border-top:1px solid var(--line)}
.entry{min-width:0}
.entry .who{display:flex;justify-content:space-between;gap:8px;font-size:var(--t-xs);color:var(--ink-3);margin-bottom:3px}
.entry .who b{font-weight:600;font-size:var(--t-sm)}
.entry .who .ts{font-family:var(--num);font-variant-numeric:tabular-nums}
/* message actions (panel, Helios entries): hidden until the entry is hovered or focused, then sit beside the time */
.msg-acts{display:flex;gap:1px;margin:-3px 4px -3px auto;opacity:0;transition:opacity .12s}
.entry:hover .msg-acts,.entry:focus-within .msg-acts{opacity:1}
.entry:has(.caret) .msg-acts{display:none}   /* nothing to copy or branch until the reply has finished typing */
.msg-act{display:grid;place-items:center;width:20px;height:20px;border-radius:var(--r-ctl);color:var(--ink-3)}
.msg-act:hover{background:var(--hover);color:var(--ink)}
.entry.ai .who b{color:var(--ember-hi)}
.entry.me .who b{color:var(--arc-hi)}
.entry p{font-size:var(--t-md);line-height:1.45;color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere}
.entry.me p{color:var(--ink-2)}
.entry p+p{margin-top:8px}
.entry p b,.entry p strong{font-weight:500;color:var(--ink)}
.entry ul{margin-top:6px}
.entry li{display:flex;gap:8px;font-size:var(--t-sm);color:var(--ink-2);line-height:1.5}
.entry li b{font:500 var(--t-sm)/1.5 var(--num);color:var(--ink);min-width:12px}
.entry .acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.entry .about{font-size:var(--t-xs);color:var(--ink-3);margin-bottom:6px}
.entry .about b{color:var(--ink-2);font-weight:500}
.caret::after{content:"";display:inline-block;width:2px;height:13px;margin-left:2px;vertical-align:-2px;background:var(--ember);animation:caret 1s steps(2) infinite}
@keyframes caret{50%{opacity:0}}
/* job card inside a transcript */
.task-card{margin-top:8px;padding:8px 10px;background:var(--display);border-radius:var(--r-display)}
.task-card .tc-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.task-card .tc-title{font-weight:500;font-size:var(--t-sm);color:var(--ink)}
.task-card .tc-meta{font-size:var(--t-xs);color:var(--ink-2);margin-top:2px}
.task-card .acts{margin-top:8px}

/* composer */
.composer{flex:none;margin:8px 10px;border:1px solid var(--line-2);border-radius:var(--r-float);background:var(--display)}
.composer:focus-within{border-color:var(--arc)}
.composer.listening{border-color:var(--arc)}
.composer.thinking{border-color:var(--ember-line)}
.composer textarea{display:block;width:100%;min-height:44px;max-height:160px;resize:none;border:0;background:none;padding:10px 10px 2px;outline:none;
  font:400 var(--t-md)/1.4 var(--ui);color:var(--ink)}
.composer textarea::placeholder{color:var(--ink-3)}
.comp-foot{display:flex;align-items:center;gap:2px;padding:4px}
.comp-foot .spacer{flex:1}
.comp-chip{display:inline-flex;align-items:center;gap:4px;height:24px;max-width:100%;padding:0 6px;border-radius:var(--r-ctl);font-size:var(--t-sm);color:var(--ink-2);white-space:nowrap}
.comp-chip:hover{background:var(--hover);color:var(--ink)}
.comp-chip .ic{width:14px;height:14px}
.comp-chip.ctx{border:1px solid var(--line-2);color:var(--ink);padding-right:4px;min-width:0}
.comp-chip.ctx>span{overflow:hidden;text-overflow:ellipsis}
.comp-chip .x{display:grid;place-items:center;width:18px;height:18px;border-radius:3px;color:var(--ink-3)}
.comp-chip .x:hover{background:var(--raised);color:var(--ink)}
#hp-ctx{min-width:0;display:flex;padding:8px 8px 0}  /* the attached item sits above the text, full width */
#hp-ctx .comp-chip.ctx{max-width:100%;height:24px;background:var(--raised)}
#hp-ctx+label+textarea{padding-top:8px}
#hp-ctx:empty{display:none}
.round-btn{display:grid;place-items:center;width:28px;height:28px;flex:none;border-radius:var(--r-ctl);color:var(--ink-2)}
.round-btn:hover{background:var(--hover);color:var(--ink)}
.round-btn.send{background:var(--raised);color:var(--ink);border:1px solid var(--line-2)}
.round-btn.send:hover{background:var(--ember);border-color:var(--ember);color:var(--ember-ink)}
.round-btn.mic{border-radius:50%}
.round-btn.mic[aria-pressed="true"]{background:var(--arc);color:var(--arc-ink)}
.composer.compact{margin:0 8px 8px;display:flex;align-items:flex-end;gap:2px;padding:4px 4px 4px 0}
.composer.compact textarea{min-height:30px;max-height:80px;padding:7px 0 5px 10px}
.composer.compact .round-btn{width:26px;height:26px}

/* ================= shared components ================= */
/* Helios mark: a small ember ring (the orb's own glyph is the canvas) */
.glyph{display:inline-block;flex:none;width:10px;height:10px;border-radius:50%;border:1.5px solid var(--ember)}
.glyph.lg{width:12px;height:12px}

/* buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 12px;flex:none;border-radius:var(--r-ctl);
  border:1px solid var(--line-2);background:var(--raised);color:var(--ink);font:600 var(--t-sm)/1 var(--ui);white-space:nowrap;text-decoration:none}
.btn:hover{background:var(--hover);text-decoration:none}
.btn .ic{width:14px;height:14px}
.btn.sm{height:24px;padding:0 8px;font-size:var(--t-xs)}
.btn.lg{height:32px;padding:0 14px;font-size:var(--t-md)}
.btn-primary{background:var(--ember);border-color:var(--ember);color:var(--ember-ink)}
.btn-primary:hover{background:var(--ember-hi);border-color:var(--ember-hi)}
.btn-arc{background:transparent;border-color:var(--ember-line);color:var(--ember-hi)}  /* "ask Helios" actions */
.btn-arc:hover{background:var(--ember-wash)}
.btn-ghost,.btn-icon{border-color:transparent;background:transparent;color:var(--ink-2)}
.btn-ghost:hover,.btn-icon:hover{background:var(--hover);color:var(--ink)}
.btn-danger{background:transparent;border-color:color-mix(in srgb,var(--stop) 40%,transparent);color:var(--stop)}
.btn-danger:hover{background:color-mix(in srgb,var(--stop) 10%,transparent)}
.btn-icon{width:28px;padding:0}
.btn-icon.sm{width:24px}
.btn:active:not(:disabled){transform:translateY(1px)}
.btn:disabled,.chip:disabled,.seg>button:disabled{pointer-events:none}
.btn[aria-pressed="true"]:not(.btn-primary){background:var(--raised);color:var(--ink)}

/* status: a dot and a word, never a tinted capsule */
.dot{display:inline-block;width:7px;height:7px;flex:none;border-radius:50%;background:var(--ink-3)}
.dot.ok,.dot.go{background:var(--go)} .dot.live,.dot.run{background:var(--arc)} .dot.need{background:var(--ember)}
.dot.bad,.dot.warn{background:var(--stop)} .dot.off{background:transparent;box-shadow:inset 0 0 0 1.5px var(--tick)}
.pill{display:inline-flex;align-items:center;gap:6px;flex:none;font-size:var(--t-sm);color:var(--ink-2);white-space:nowrap;line-height:1.2}
.pill::before{content:"";width:6px;height:6px;flex:none;border-radius:50%;background:var(--go)}
.pill.run{color:var(--arc-hi)} .pill.run::before{background:var(--arc)}
.pill.need{color:var(--ember-hi)} .pill.need::before{background:var(--ember)}
.pill.done::before{background:var(--go)}
.pill.block,.pill.warn{color:var(--stop)} .pill.block::before,.pill.warn::before{background:var(--stop)}
.pill.sched{color:var(--ink-3)} .pill.sched::before{background:transparent;box-shadow:inset 0 0 0 1.5px var(--tick-hi)}
.pill.tag{height:20px;padding:0 6px;border:1px solid var(--line-2);border-radius:var(--r-sharp);font-size:var(--t-xs)}
.pill.tag::before{display:none}
.pill .ic{display:none}

.kbd,kbd{display:inline-block;min-width:20px;padding:0 6px;border:1px solid var(--line-2);border-bottom-width:2px;border-radius:3px;
  font:500 var(--t-xs)/1.5 var(--ui);color:var(--ink);background:var(--raised);text-align:center}
.kbd+.kbd{margin-left:2px}

.avatar{width:26px;height:26px;flex:none;border-radius:50%;display:inline-grid;place-items:center;border:1px solid var(--line-2);background:var(--raised);
  color:var(--ink-2);font:600 11px/1 var(--ui);letter-spacing:.02em;user-select:none}
.avatar.lg{width:36px;height:36px;font-size:13px}
.avatar.xs{width:18px;height:18px;font-size:8.5px;letter-spacing:0}
.avatar.ember{border-color:var(--ember-line);color:var(--ember-hi)}
.avatar.arc{border-color:color-mix(in srgb,var(--arc) 45%,transparent);color:var(--arc-hi)}

/* inline entity: reads as text, right-clickable */
.token{display:inline;color:var(--ink);font-weight:500;cursor:pointer;text-decoration:underline;text-decoration-color:var(--tick);text-underline-offset:3px;border-radius:4px}
.token:hover{text-decoration-color:var(--ink-2);text-decoration-line:underline}
.token .avatar,.token .ic{display:none}

/* display (MFD): the one surface. Flat, sharp 2px corners, no border unless it needs you */
.mfd{position:relative;min-width:0;background:var(--display);border:1px solid transparent;border-radius:var(--r-display);padding:12px 12px 10px;display:flex;flex-direction:column}
.mfd.bare{background:transparent;padding:0;border:0}
.mfd.attn{border-color:var(--ember-line)}
.mfd-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px;min-height:16px}
.mfd-head h3{display:flex;align-items:center;gap:7px;font:600 var(--t-md)/1.2 var(--ui);color:var(--ink);min-width:0;margin-right:auto}
.mfd-head h3::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--go);flex:none}
.mfd[data-s="run"]>.mfd-head h3::before{background:var(--arc)}
.mfd[data-s="you"]>.mfd-head h3::before{background:var(--ember)}
.mfd[data-s="warn"]>.mfd-head h3::before{background:var(--stop)}
.mfd[data-s="off"]>.mfd-head h3::before{background:transparent;box-shadow:inset 0 0 0 1.5px var(--tick-hi)}
.mfd[data-s="none"]>.mfd-head h3::before{display:none}
.mfd-head .ro,.ro{font-size:var(--t-xs);color:var(--ink-2);white-space:nowrap}
.ro.ember{color:var(--ember-hi)} .ro.arc{color:var(--arc-hi)}
.mfd-head .mfd-actions{display:flex;gap:6px;align-self:center;margin-left:10px}
.mfd-foot{font-size:var(--t-sm);color:var(--ink-2);margin-top:auto;padding-top:8px;border-top:1px solid var(--line)}
.mfd-foot b{color:var(--ink);font-weight:500}

/* items inside a display: divided by 1px lines, never nested cards */
.item{padding:7px 0;border-top:1px solid var(--line)}
.item:first-child,.mfd-head+.item{border-top:0;padding-top:2px}
.item .t{font-weight:500;color:var(--ink);line-height:1.3}
.item .s{font-size:var(--t-sm);color:var(--ink-2);margin-top:2px}
.act{display:flex;align-items:center;justify-content:space-between;gap:10px}
/* event row (reference "Today"): time numeral, then title and place. .next = within 15 min (ember time + <em>in 8 min</em>) */
.ev{display:grid;grid-template-columns:42px minmax(0,1fr);gap:8px;padding:6px 0;border-top:1px solid var(--line)}
.ev:first-child,.mfd-head+.ev{border-top:0;padding-top:2px}
.ev time{font:600 var(--t-lg)/1.1 var(--num);color:var(--ink);font-variant-numeric:tabular-nums}
.ev.next time{color:var(--ember-hi)}
.ev .t{color:var(--ink);line-height:1.3}
.ev .s{font-size:var(--t-sm);color:var(--ink-2);margin-top:2px}
.ev .s em{font-style:normal;color:var(--ember-hi);white-space:nowrap}
/* market / metric row (reference "Markets"): name over value, delta, sparkline */
.mk{display:grid;grid-template-columns:minmax(0,1fr) auto 52px;align-items:center;gap:8px;padding:5px 0;border-top:1px solid var(--line)}
.mk:first-child,.mfd-head+.mk{border-top:0;padding-top:0}
.mk .n{font-size:var(--t-sm);color:var(--ink-2);line-height:1.2;min-width:0}
.mk .n b{display:block;font:500 var(--t-lg)/1.15 var(--num);color:var(--ink);font-variant-numeric:tabular-nums}
.mk .c{font:500 var(--t-sm)/1 var(--num);text-align:right}
.mk .spark{width:52px}

.rows{display:grid;grid-template-columns:minmax(0,1fr);margin:0 -6px}
.row{position:relative;display:flex;align-items:center;gap:10px;min-height:34px;padding:5px 6px;border-radius:var(--r-ctl);color:var(--ink);text-decoration:none;width:100%;text-align:left}
.row+.row::before{content:"";position:absolute;left:6px;right:6px;top:0;border-top:1px solid var(--line)}
a.row,.row[data-open],.row.click,button.row{cursor:pointer}
a.row:hover,.row[data-open]:hover,.row.click:hover,button.row:hover{background:var(--hover);text-decoration:none}
.row:hover::before,.row:hover+.row::before{opacity:0}
.row:focus-visible{outline-offset:-2px}
.row-lead{flex:none;display:grid;place-items:center;color:var(--ink-2)}
.row-main{flex:1;min-width:0}
.row-title{display:block;font-weight:500;line-height:1.3;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row-meta{display:block;font-size:var(--t-sm);color:var(--ink-2);margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row-trail{flex:none;display:flex;align-items:center;gap:10px;font-family:var(--num);font-size:var(--t-md)}
.row .on-hover{opacity:0}
.row:hover .on-hover,.row:focus-within .on-hover{opacity:1}

.table{width:100%;border-collapse:collapse;font-size:var(--t-md)}
.table th{position:sticky;top:0;z-index:1;height:28px;padding:0 8px;text-align:left;white-space:nowrap;background:var(--display);
  border-bottom:1px solid var(--line-2);font-weight:500;font-size:var(--t-xs);color:var(--ink-3)}
.table td{height:32px;padding:0 8px;border-bottom:1px solid var(--line);color:var(--ink)}
.table tbody tr:last-child td{border-bottom:0}
.table tbody tr:hover td{background:var(--hover)}
.table .r,.table .num{text-align:right;font-family:var(--num);font-variant-numeric:tabular-nums}
.table .mask{color:var(--ink-3);margin-left:6px}
.table th:first-child,.table td:first-child{padding-left:0}
.table th:last-child,.table td:last-child{padding-right:0}

.seg{display:inline-flex;align-self:flex-start;justify-self:start;gap:2px;padding:2px;border:1px solid var(--line-2);border-radius:6px;background:var(--display)}
.seg>button{height:22px;padding:0 10px;border-radius:4px;font-size:var(--t-sm);font-weight:500;color:var(--ink-2);display:inline-flex;align-items:center;gap:6px}
.seg>button:hover{color:var(--ink)}
.seg>button[aria-pressed="true"]{background:var(--raised);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line-2)}

.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:var(--r-ctl);border:1px solid var(--line-2);
  color:var(--ink-2);font-size:var(--t-sm);font-weight:500;white-space:nowrap}
.chip:hover{background:var(--hover);color:var(--ink)}
.chip[aria-pressed="true"]{background:var(--raised);color:var(--ink);border-color:var(--tick)}
.chip .count{font-family:var(--num);color:var(--ink-3)}

.input{display:block;width:100%;height:28px;padding:0 10px;border-radius:var(--r-ctl);background:var(--display);border:1px solid var(--line-2);
  color:var(--ink);font:400 var(--t-md)/1.3 var(--ui);outline:none}
textarea.input{height:auto;min-height:64px;padding:7px 10px;resize:vertical;line-height:1.45}
.input::placeholder{color:var(--ink-3)}
.input:focus,.input:focus-visible{border-color:var(--arc);outline:none}
.field{display:grid;gap:5px}
.field>span,.field-label{font-size:var(--t-xs);font-weight:500;color:var(--ink-2)}
.field .hint{font-size:var(--t-xs);color:var(--ink-3)}
.field .error,.error{font-size:var(--t-sm);font-weight:500;color:var(--stop)}

.checklist{display:grid;grid-template-columns:minmax(0,1fr)}
.check{position:relative;display:flex;align-items:flex-start;gap:8px;padding:6px 0;border-top:1px solid var(--line);cursor:pointer;color:var(--ink);line-height:1.35}
.check:first-child{border-top:0}
.check input{position:absolute;opacity:0;width:1px;height:1px}
.check-box{width:16px;height:16px;flex:none;margin-top:1px;border-radius:3px;border:1.5px solid var(--tick-hi);display:grid;place-items:center;color:transparent}
.check:hover .check-box{border-color:var(--ink-2)}
.check-box .ic{width:11px;height:11px;stroke-width:2.4}
.check input:checked+.check-box{background:var(--arc);border-color:var(--arc);color:var(--arc-ink)}
.check input:checked~.check-text{color:var(--ink-3);text-decoration:line-through;text-decoration-color:var(--tick-hi)}
.check input:focus-visible+.check-box{outline:2px solid var(--arc);outline-offset:2px}

.stat{display:grid;gap:2px;min-width:0}
.stat-label{font-size:var(--t-xs);color:var(--ink-2)}
.stat-value{font:600 var(--t-xl)/1 var(--num);color:var(--ink);white-space:nowrap}
.stat.lg .stat-value{font-size:var(--t-figure-lg);font-weight:500}
.stat.run .stat-value{color:var(--arc-hi)} .stat.need .stat-value{color:var(--ember-hi)}
.stat-sub{font-size:var(--t-xs);color:var(--ink-2)}

.empty{display:grid;justify-items:start;gap:10px;padding:4px 0;max-width:52ch}
.empty p{font-size:var(--t-md);color:var(--ink-2);line-height:1.45}
.empty .acts{display:flex;flex-wrap:wrap;gap:8px}

/* instrument seasoning: only where the thing is a measurement */
.spark{display:block;overflow:visible}
.prog{position:relative;height:5px;border-radius:var(--r-sharp);background:var(--line)}
.prog>i{position:absolute;inset:0 auto 0 0;border-radius:var(--r-sharp);background:var(--arc)}
.prog .ticks{position:absolute;inset:-3px 0;display:flex;justify-content:space-between;pointer-events:none}
.prog .ticks b{width:1px;background:var(--tick)}
.prog .ticks b:first-child,.prog .ticks b:last-child{opacity:0}
.pl{display:grid;grid-template-columns:1fr auto;column-gap:10px;align-items:center;margin-top:6px}
.pl .pct{grid-row:span 2;font:600 var(--t-xl)/1 var(--num);color:var(--arc-hi)}
.pl .pmeta{font-size:var(--t-xs);color:var(--ink-2);margin-top:4px}
.pl.sm .pct{font-size:var(--t-lg)}
.gauge{position:relative;text-align:center;border-radius:var(--r-sharp)}
.gauge svg{display:block;width:100%;max-width:88px;height:auto;margin:0 auto}
.gauge .v{position:absolute;left:0;right:0;top:30%;font:600 var(--t-lg)/1 var(--num);color:var(--ink)}
.gauge .v small{display:block;font-weight:400;font-size:var(--t-xs);color:var(--ink-2);margin-top:2px}
.gauge .l{font-size:var(--t-xs);color:var(--ink-2);margin-top:-8px}
.strip{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:3px;margin:4px 0 8px}
.strip i{height:12px;border-radius:1px;border:1px solid var(--line-2)}
.strip i.w{background:var(--arc);border-color:var(--arc)}
.strip i.q{background:var(--ember);border-color:var(--ember)}
.strip i.x{background:var(--stop);border-color:var(--stop)}

/* page head */
/* Utility pages (settings, usage, logs, connectors, plugins, system): one calm column of grouped lists, like Claude Code's own settings. DESIGN.md 3 */
.u-col{max-width:780px}
.lgroup{margin-top:26px}
.lgroup:first-child{margin-top:6px}
.lgroup-head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin:0 2px 8px}
.lgroup-head h2{font:600 var(--t-md)/1.3 var(--ui);color:var(--ink)}
.lgroup-head p{color:var(--ink-2);font-size:var(--t-sm);line-height:1.45;margin-top:2px;max-width:64ch}
.lgroup-head .actions{display:flex;gap:6px;flex:none}
.lgroup-body{border:1px solid var(--line);border-radius:var(--r-group);background:var(--bezel);overflow:clip}
.lgroup-body>.empty{padding:18px 14px}
.lrow{display:flex;align-items:center;gap:16px;min-height:48px;padding:10px 14px;color:inherit;text-decoration:none;width:100%;text-align:left;font:inherit;background:none;border:0}
.lrow+.lrow{border-top:1px solid var(--line)}
.lrow-lead{flex:none;display:grid;place-items:center;color:var(--ink-2)}
.lrow-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.lrow-title{color:var(--ink);font-weight:500;line-height:1.35}
.lrow-desc{color:var(--ink-2);font-size:var(--t-sm);line-height:1.45}
.lrow-trail{flex:none;display:flex;align-items:center;gap:8px;color:var(--ink-2);font-size:var(--t-sm)}
.lrow-trail .input{min-width:180px}
a.lrow,button.lrow,.lrow.click{cursor:pointer;transition:background var(--motion-fast) var(--ease-out)}
a.lrow:hover,button.lrow:hover,.lrow.click:hover{background:var(--hover)}
.lrow .chev{color:var(--ink-3)}
@container main (max-width:560px){.lrow{flex-wrap:wrap}.lrow-trail{width:100%;justify-content:flex-start}}
.page-head{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin-bottom:14px}
.page-head-text{min-width:0}
.page-head h1{font:600 var(--t-h1)/1.15 var(--ui);letter-spacing:-.005em;color:var(--ink)}
.page-head .sub{color:var(--ink-2);font-size:var(--t-md);line-height:1.4;margin-top:4px;max-width:62ch;text-wrap:balance}
.page-head .actions{display:flex;align-items:center;gap:8px;flex:none}
.page-head .back{margin:-4px 0 6px -8px}

/* layout */
.deck{display:grid;gap:var(--gap);align-items:start}
.stack{display:flex;flex-direction:column;gap:var(--gap)}
.hstack{display:flex;align-items:center;gap:10px}
.cols{display:grid;gap:var(--gap);align-items:start}
.cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}
.cols-3{grid-template-columns:repeat(3,minmax(0,1fr))}
.cols-4{grid-template-columns:repeat(4,minmax(0,1fr))}
.span-2{grid-column:span 2}
.span-all{grid-column:1/-1}
/* main is about 852px at 1440 and 732px at 1280 with the panel open; both keep 3 and 4 columns */
@container main (max-width:760px){.cols-3,.cols-4{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container main (max-width:560px){.cols-2,.cols-3,.cols-4{grid-template-columns:minmax(0,1fr)}.span-2{grid-column:auto}}

/* generic vault-folder view */
.gv{display:grid;grid-template-columns:minmax(0,1fr) minmax(200px,248px);gap:var(--gap);align-items:start}
.gv-main,.gv-side{display:grid;gap:var(--gap)}
.gv-path{font-size:var(--t-sm);color:var(--ink-2);overflow-wrap:anywhere;line-height:1.5}
.gv-path b{color:var(--ink);font-weight:500}
@container main (max-width:760px){.gv{grid-template-columns:minmax(0,1fr)}}
.err-view pre{margin-top:12px;padding:10px;border-radius:var(--r-sharp);background:var(--display);font:500 var(--t-sm)/1.5 var(--num);color:var(--ink-2);white-space:pre-wrap}

/* ================= floating layers ================= */
.float{background:var(--raised);border:1px solid var(--line-2);box-shadow:var(--shadow-float)}
.glass{background:var(--raised);border:1px solid var(--line-2);box-shadow:var(--shadow-float)}  /* v2 name, now flat */

.orb-fab{position:absolute;right:14px;bottom:14px;z-index:6;width:44px;height:44px;border-radius:50%;display:none;place-items:center;
  background:var(--bezel);border:1px solid var(--line-2)}
.orb-fab:hover{border-color:var(--ember-line)}
.orb-fab canvas{width:42px;height:42px;display:block;border-radius:50%}
.app.panel-hidden .orb-fab{display:grid}

/* menus (assist, model picker, recent chats) */
.menu{position:fixed;z-index:60;width:260px;padding:4px;border-radius:var(--r-float)}
.menu.float{max-height:min(440px,calc(100vh - 16px));overflow-y:auto}
.cm-ask{display:flex;align-items:center;gap:8px;height:30px;padding:0 4px 0 8px;border:1px solid var(--line-2);border-radius:var(--r-ctl);background:var(--display);margin-bottom:4px}
.cm-ask:focus-within{border-color:var(--ember)}
.cm-ask>.ic{color:var(--ember)}
.cm-ask input{flex:1;min-width:0;height:100%;border:0;background:none;outline:none;font-size:var(--t-sm);color:var(--ink)}
.cm-ask input::placeholder{color:var(--ink-3)}
.cm-ask .kbd{min-width:18px;padding:0 4px;color:var(--ink-3)}
.cm-sub{font-size:var(--t-xs);color:var(--ink-3);padding:5px 8px 3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.menu-sep{border-top:1px solid var(--line-2);margin:4px}
.menu-item{position:relative;display:flex;align-items:center;gap:8px;width:100%;height:28px;padding:0 8px;border-radius:var(--r-ctl);
  font-size:var(--t-md);color:var(--ink);white-space:nowrap;text-align:left}
.menu-item:hover,.menu-item:focus-visible,.menu-item.open{background:var(--hover);outline:none}
.menu-item>.ic{width:16px;height:16px;color:var(--ink-2)}
.menu-item .hint{margin-left:auto;display:flex;align-items:center;gap:2px;color:var(--ink-3);font-size:var(--t-xs)}
.menu-item .hint .ic{width:12px;height:12px}
.menu-item .mi-text{display:grid;gap:1px;text-align:left;min-width:0}
.menu-item .mi-sub{font-size:var(--t-xs);color:var(--ink-3);overflow:hidden;text-overflow:ellipsis}
.menu-item.tall{height:auto;min-height:38px;padding:5px 8px}
.menu-item .mi-note{margin-left:auto;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink-3);font-size:var(--t-xs)}
.menu-item .mi-key{margin-left:auto;min-width:10px;text-align:right;color:var(--ink-3);font-size:var(--t-xs)}
.menu-item .mi-note+.mi-key,.menu-item .mi-note+.mi-more{margin-left:0}
.menu-item>.ic.mi-more{margin-left:auto;width:14px;height:14px;color:var(--ink-3)}
.menu-item[aria-checked="true"] .mi-key{display:none}
.menu-item:has(.mi-note)[aria-checked="true"]::after{margin-left:0}
.menu-item[aria-checked="true"]::after{content:"";width:6px;height:6px;margin-left:auto;border-radius:50%;background:var(--ember);flex:none}
/* a switch row (menuitemcheckbox): a small rounded track, arc when on */
.menu-item[role="menuitemcheckbox"]::after{content:none}
.menu-item .mi-switch{position:relative;flex:none;margin-left:auto;width:26px;height:14px;border-radius:7px;background:var(--line-2);transition:background 120ms linear}
.menu-item .mi-switch::before{content:"";position:absolute;top:2px;left:2px;width:10px;height:10px;border-radius:50%;background:var(--ink-2);transition:transform 120ms var(--ease-out,ease-out)}
.menu-item[aria-checked="true"] .mi-switch{background:var(--arc)}
.menu-item[aria-checked="true"] .mi-switch::before{transform:translateX(12px);background:var(--arc-ink)}
.submenu{position:absolute;z-index:2;width:208px;padding:4px;border-radius:var(--r-float);background:var(--raised);border:1px solid var(--line-2);box-shadow:var(--shadow-float)}

/* lock-on reticle: 1px ember outline, four corner brackets, no glow */
.lock-ring{position:fixed;z-index:45;pointer-events:none;border:1px solid color-mix(in srgb,var(--ember) 60%,transparent);border-radius:3px;transition:opacity 120ms linear}
.lock-ring i{position:absolute;width:10px;height:10px;border:0 solid var(--ember)}
.lock-ring i:nth-child(1){left:-1px;top:-1px;border-left-width:2px;border-top-width:2px;border-top-left-radius:3px}
.lock-ring i:nth-child(2){right:-1px;top:-1px;border-right-width:2px;border-top-width:2px;border-top-right-radius:3px}
.lock-ring i:nth-child(3){left:-1px;bottom:-1px;border-left-width:2px;border-bottom-width:2px;border-bottom-left-radius:3px}
.lock-ring i:nth-child(4){right:-1px;bottom:-1px;border-right-width:2px;border-bottom-width:2px;border-bottom-right-radius:3px}
.lock-ring.dim{opacity:.55}
.lock-ring.out{opacity:0}
.tethers{position:fixed;inset:0;z-index:44;pointer-events:none;width:100%;height:100%}
.tethers path{fill:none;stroke:color-mix(in srgb,var(--ember) 40%,transparent);stroke-width:1;stroke-dasharray:3 3}

/* mini chat */
.minichat{position:fixed;z-index:50;width:340px;height:440px;display:flex;flex-direction:column;border-radius:var(--r-float);overflow:hidden;
  background:var(--bezel);border:1px solid var(--line-2);box-shadow:var(--shadow-float)}
.minichat.focused{border-color:var(--tick)}
.mc-head{height:38px;flex:none;display:flex;align-items:center;gap:8px;padding:0 6px 0 12px;border-bottom:1px solid var(--line);cursor:grab;user-select:none}
.mc-head:active{cursor:grabbing}
.mc-head .dot{background:var(--ember)}
.mc-title{flex:1;min-width:0;font:600 var(--t-md)/1.2 var(--ui);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mc-head .btn-icon{width:24px;height:24px;color:var(--ink-3)}
.mc-head .btn-icon:hover{color:var(--ink)}
.mc-head .btn-icon[aria-pressed="true"]{color:var(--ember-hi)}
.mc-ctx{flex:none;display:flex;align-items:baseline;gap:6px;padding:6px 12px;border-bottom:1px solid var(--line);font-size:var(--t-xs);color:var(--ink-3);min-width:0}
.mc-ctx b{font-weight:500;color:var(--ink-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.mc-body{flex:1;min-height:0;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:14px}
.mc-suggest{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.mc-suggest .btn{max-width:100%;overflow:hidden;text-overflow:ellipsis;font-weight:500}

/* dialog */
.dlg{width:440px;max-width:calc(100vw - 32px);padding:18px;border-radius:var(--r-float);color:var(--ink);margin:auto;background:var(--bezel);border:1px solid var(--line-2);box-shadow:var(--shadow-float)}
.dlg::backdrop{background:var(--scrim-strong)}
.dlg h2{font:600 var(--t-lg)/1.2 var(--ui)}
.dlg .dlg-text{margin-top:4px;color:var(--ink-2);max-width:60ch;line-height:1.45}
.dlg-fields{display:grid;gap:12px;margin-top:14px}
.dlg-foot{display:flex;justify-content:flex-end;gap:6px;margin-top:18px}
.dlg .seg{justify-self:start}
.icon-grid{display:grid;grid-template-columns:repeat(6,32px);gap:4px}
.icon-grid button{position:relative;width:32px;height:32px;border-radius:var(--r-ctl);display:grid;place-items:center;color:var(--ink-3);border:1px solid var(--line)}
.icon-grid button:hover{background:var(--hover);color:var(--ink)}
.icon-grid button[aria-pressed="true"]{background:var(--raised);color:var(--ink);border-color:var(--line-2)}
.icon-grid button[aria-pressed="true"]::after{content:"";position:absolute;bottom:3px;left:50%;width:14px;height:2px;margin-left:-7px;border-radius:2px;background:var(--ember)}

/* toast */
.toasts{position:fixed;z-index:70;display:flex;flex-direction:column-reverse;align-items:center;gap:8px;pointer-events:none;transform:translateX(-50%)}
.toast{pointer-events:auto;display:flex;align-items:center;gap:10px;max-width:460px;min-height:32px;padding:3px 3px 3px 12px;border-radius:var(--r-float);
  background:var(--raised);border:1px solid var(--line-2);box-shadow:var(--shadow-float);font-size:var(--t-sm);color:var(--ink)}
.toast .toast-msg{padding:5px 6px 5px 0}
.toast.solo{padding-right:12px}
.toast .btn{height:24px}

/* tooltip */
.tip{position:fixed;z-index:80;pointer-events:none;display:flex;align-items:center;gap:8px;max-width:280px;padding:4px 8px;border-radius:var(--r-ctl);
  background:var(--raised);border:1px solid var(--line-2);box-shadow:var(--shadow-float);font-size:var(--t-xs);line-height:1.35;color:var(--ink)}
.tip .keys{display:flex;gap:2px}
.tip .kbd{min-width:18px;padding:0 5px}

/* [data-ai] items get a focus ring that matches the reticle */
[data-ai]:focus-visible{border-radius:var(--r-sharp)}

/* ================= breakpoints ================= */
@media (max-width:1360px){
  :root{--panel-w:300px;--pad-x:16px;--gap:10px;--t-h1:20px;--t-2xl:30px}
  .page{padding-top:14px}
  .hp-st-t{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}  /* the dot colour carries the state */
  .hp-thread{gap:14px}
  .tb-right{gap:14px}
}
@media (max-height:840px){
  .mfd{padding:10px 10px 8px}.mfd-head{margin-bottom:5px}
  .item{padding:6px 0}
}
@media (max-width:1099px){
  :root{--panel-w:320px}
  .panel-wrap{position:fixed;z-index:40;top:40px;right:0;bottom:0;width:var(--panel-w);box-shadow:var(--shadow-float)}
  .app.panel-hidden .panel-wrap{width:var(--panel-w);visibility:hidden;transform:translateX(100%)}
  .panel-wrap{transition:transform 180ms cubic-bezier(.2,.8,.2,1),visibility 0s}
  .app.panel-hidden .panel-wrap{transition:transform 180ms cubic-bezier(.2,.8,.2,1),visibility 0s 180ms}
  .app.instant .panel-wrap{transition:none}
  .app:not(.panel-hidden)~.scrim{display:block}
  .panel-grip{display:none}
  .hp-st-t{position:static;width:auto;height:auto;clip:auto}
}
@media (max-width:819px){
  .side{display:none;position:fixed;z-index:42;left:calc(var(--rail-w) + 6px);top:46px;width:240px;max-height:calc(100vh - 60px);border-radius:var(--r-float);
    background:var(--raised);border:1px solid var(--line-2);box-shadow:var(--shadow-float)}
  .side.tree-open{display:flex}
  .side-foot{display:none}
  .tb-status.model,.tb-sample{display:none}
}
@media (max-width:639px){
  :root{--pad-x:16px}
  .panel-wrap{left:0;width:auto}
  .app.panel-hidden .panel-wrap{width:auto}
  .tb-status{display:none}
  .page-head{flex-wrap:wrap;align-items:flex-start}
}

/* ================= reduced motion ================= */
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:1ms!important;animation-iteration-count:1!important;transition-duration:1ms!important;scroll-behavior:auto!important}
  .caret::after{animation:none!important}
}

/* ---------- shell parts (shell/*.css) ---------- */
/*@@SHELL_CSS@@*/

/* ---------- sections ---------- */
/*@@SECTION_CSS@@*/
```

## app/shell/06-themes.css

```css
/* ================= Themes (shell/06-theme.js sets <html data-theme>) =================
   Helios is the base in shell.html's :root. Luna and Apollo override the same tokens; every name keeps its role in all three
   (--arc is "working" and links, --ember is "needs you", --ink the text), so components never ask which theme is on.
   Sections with their own drawing tokens keep their theme blocks in their own CSS. */

/* Luna: darker, for night. True black for OLED, moonlight silver-blue for arc, a banked ember */
:root[data-theme="luna"]{
  color-scheme:dark;
  --void:#000000; --bezel:#030507; --display:#07090C; --raised:#0D1116; --hover:#12171D;
  --line:#12181F; --line-2:#1C242D; --tick:#2A333D; --tick-hi:#56606B;
  --ink:#DCE3EA; --ink-2:#8A96A2; --ink-3:#6F7B87;
  --ember:#E07A24; --ember-hi:#F0A35E; --ember-ink:#160A00; --ember-wash:rgba(224,122,36,.10); --ember-line:rgba(224,122,36,.34);
  --arc:#9CC3E6; --arc-hi:#C8DEF2; --arc-ink:#06101A; --arc-wash:rgba(156,195,230,.10);
  --go:#4BC08E; --stop:#E85A5A;
  --shadow-float:0 18px 48px rgba(0,0,0,.7);
}

/* Apollo: light, for day. Cool porcelain surfaces (raised panels are the lightest), deep navy ink, cobalt arc, gold ember.
   On light, the -hi variants are the stronger, darker ones, because they carry text: --arc-hi and --ember-hi pass 4.5:1 on --raised */
:root[data-theme="apollo"]{
  color-scheme:light;
  --void:#E6EAEF; --bezel:#DCE2E8; --display:#F4F6F9; --raised:#FFFFFF; --hover:#EBEFF4;
  --line:#D6DDE4; --line-2:#C0CAD3; --tick:#A1ACB8; --tick-hi:#6B7783;
  --ink:#0E1A26; --ink-2:#3D4B59; --ink-3:#5A6774;
  --ember:#E5A01E; --ember-hi:#94560A; --ember-ink:#1A0F00; --ember-wash:rgba(229,160,30,.14); --ember-line:rgba(180,112,10,.45);
  --arc:#1F6FD6; --arc-hi:#1659B0; --arc-ink:#FFFFFF; --arc-wash:rgba(31,111,214,.10);
  --go:#13895A; --stop:#C93434;
  --shadow-float:0 18px 48px rgba(14,26,38,.16), 0 2px 6px rgba(14,26,38,.08);
}

/* ---------- shell extras: tokens for colours the shell used to hard-code (Helios values first, then each theme) ---------- */
/* scrims dim the page under the narrow-screen panel and dialogs; the title glow is a dark-only lamp, so Apollo drops it.
   Orb: canvas has no CSS, so 20-orb.js reads these and re-reads on 'helios-theme'. Triples are r,g,b (alpha is the orb's own);
   --orb-p-* are "hue hue-spread saturation lightness lightness-spread" for the particle shell; *-2 is where a lerp ends.
   'lighter' blending vanishes on white, so Apollo paints over (source-over) in darker, saturated cobalt and gold. */
:root{
  --scrim:rgba(2,4,8,.6); --scrim-strong:rgba(2,4,8,.7); --glow-title:rgba(140,203,255,.25);
  --orb-blend:lighter; --orb-ring:rgba(255,138,31,.28);
  --orb-p-arc:200 14 100 52 22; --orb-p-ember:22 16 100 52 22;
  --orb-arc-blue:120,200,255; --orb-arc-ember:255,170,70;
  --orb-core-0:rgba(255,252,240,1); --orb-core-1:rgba(255,190,80,.85); --orb-core-2:rgba(255,120,20,0);
  --orb-core-line:255,215,150; --orb-core-line-2:255,255,210;
  --orb-bar-arc:90,180,255; --orb-bar-ember:255,140,40; --orb-bar-ember-2:255,210,40;
}
:root[data-theme="luna"]{
  --scrim:rgba(0,0,0,.7); --scrim-strong:rgba(0,0,0,.78); --glow-title:rgba(200,222,242,.2);
  --orb-ring:rgba(224,122,36,.2);
  --orb-p-arc:208 10 45 66 16; --orb-p-ember:24 10 60 34 10;
  --orb-arc-blue:156,195,230; --orb-arc-ember:200,108,36;
  --orb-core-0:rgba(236,242,250,.95); --orb-core-1:rgba(156,195,230,.6); --orb-core-2:rgba(90,120,160,0);
  --orb-core-line:190,208,230; --orb-core-line-2:230,240,250;
  --orb-bar-arc:156,195,230; --orb-bar-ember:200,100,36; --orb-bar-ember-2:224,150,80;
}
:root[data-theme="apollo"]{
  --scrim:rgba(14,26,38,.28); --scrim-strong:rgba(14,26,38,.36); --glow-title:transparent;
  --orb-blend:source-over; --orb-ring:rgba(180,112,10,.4);
  --orb-p-arc:214 12 85 40 12; --orb-p-ember:36 10 92 42 10;
  --orb-arc-blue:31,111,214; --orb-arc-ember:200,130,20;
  --orb-core-0:rgba(255,214,110,1); --orb-core-1:rgba(240,170,40,.8); --orb-core-2:rgba(229,160,30,0);
  --orb-core-line:214,140,20; --orb-core-line-2:180,105,10;
  --orb-bar-arc:31,111,214; --orb-bar-ember:200,120,20; --orb-bar-ember-2:229,160,30;
}
```
