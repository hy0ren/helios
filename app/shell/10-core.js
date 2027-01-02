/* Helios shell core: events, icons, helpers, sections, routing, tree, tooltips, toasts, dialogs, generic view.
   Defines window.Helios. Other shell parts (20-orb, 30-panel, 40-assist) extend it; sections call Helios.addViews. */
(function () {
  'use strict';
  const H = window.Helios = window.Helios || {};
  if (/Electron\//.test(navigator.userAgent)) document.documentElement.classList.add('electron');
  const record = (m) => (window.__heliosRecord ? window.__heliosRecord(m) : console.error(m));
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  /* ---------- events ---------- */
  const subs = {};
  H.on = (evt, fn) => { (subs[evt] || (subs[evt] = [])).push(fn); return () => { const at=(subs[evt]||[]).indexOf(fn); if(at>=0)subs[evt].splice(at,1); }; };
  H.emit = (evt, data) => {
    (subs[evt] || []).slice().forEach(fn => {
      try { fn(data); } catch (e) { record(`Helios '${evt}' handler failed: ${e && (e.stack || e.message) || e}`); }
    });
  };

  /* ---------- icons (viewBox 24, stroke 1.5, round caps, currentColor) ---------- */
  const F = 'fill="currentColor" stroke="none"';
  const PATHS = {
    command: `<circle cx="12" cy="12" r="3"/><path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5M12 20.5A8.5 8.5 0 0 1 3.5 12M17 7a7 7 0 0 0-10 0" opacity=".55"/>`,
    briefing: `<path d="M5 17a7 7 0 0 1 14 0M2 17h20M5 21h14M12 4v3M4.2 9.2l2 2M19.8 9.2l-2 2"/>`,
    pillars: `<path d="M4 20h16M6 4h3M10.5 4h3M15 4h3M7.5 4v16M12 4v16M16.5 4v16"/>`,
    projects: `<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>`,
    flag: `<path d="M5.5 21V4M5.5 4.5h11l-2.2 4 2.2 4h-11"/>`,
    agents: `<path d="M2.5 21h19M4 21v-7l3-2.5 3 2.5v7M10 21V7l3.5-2.5L17 7v14M13.5 4.5V2M17 21v-9h3.5v9M7 16.5v.01M13.5 10v.01M13.5 13.5v.01M13.5 17v.01"/>`,
    building: `<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M9 7.5h1M14 7.5h1M9 11h1M14 11h1M9 14.5h1M14 14.5h1M10.5 20.5V18h3v2.5"/>`,
    plus: `<path d="M12 5v14M5 12h14"/>`,
    minus: `<path d="M5 12h14"/>`,
    'chevron-right': `<path d="m9.5 6 6 6-6 6"/>`,
    'chevron-left': `<path d="m14.5 6-6 6 6 6"/>`,
    'chevron-down': `<path d="m6 9.5 6 6 6-6"/>`,
    x: `<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>`,
    key: `<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2"/>`,
    keyboard: `<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8 14h8"/>`,
    send: `<path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5"/>`,
    mic: `<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>`,
    reticle: `<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1" ${F}/>`,
    lines: `<path d="M4 6h16M4 10h16M4 14h10M4 18h7"/>`,
    help: `<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17v.01"/>`,
    'folder-plus': `<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5zM12 11v6M9 14h6"/>`,
    'eye-off': `<path d="M4 4l16 16M9.9 5.3A10 10 0 0 1 12 5c6.5 0 10 7 10 7a18 18 0 0 1-3 3.9M6.4 6.9A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 4.9-1.3M10 10.2a3 3 0 0 0 4 4"/>`,
    eye: `<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`,
    search: `<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>`,
    folder: `<path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2.2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>`,
    note: `<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5M9 12.5h6M9 16h4"/>`,
    'panel-right': `<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M14.5 4.5v15"/>`,
    sidebar: `<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9.5 4.5v15"/>`,
    copy: `<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>`,
    check: `<path d="m5 12.5 4.5 4.5L19 7.5"/>`,
    'arrow-up': `<path d="M12 19V5M6 11l6-6 6 6"/>`,
    'arrow-down': `<path d="M12 5v14M6 13l6 6 6-6"/>`,
    external: `<path d="M14 4.5h5.5V10M19.5 4.5l-8 8M18 14v4a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>`,
    pause: `<path d="M9 6.5v11M15 6.5v11"/>`,
    play: `<path d="M8 5.5v13l10.5-6.5z"/>`,
    message: `<path d="M5.5 5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3.5V17h-1a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/>`,
    user: `<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>`,
    users: `<circle cx="9" cy="9" r="3.25"/><path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.9a3.25 3.25 0 0 1 0 6.2M17.5 14.2a6 6 0 0 1 3.5 5.3"/>`,
    mail: `<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4.5 7.5 7.5 5.5 7.5-5.5"/>`,
    calendar: `<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>`,
    card: `<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>`,
    chart: `<path d="M4 19.5h16M5 15l4.5-4.5 3.5 3 6-6.5"/>`,
    clock: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`,
    pin: `<path d="M9 4.5h6M10 4.5v5.2L7 13h10l-3-3.3V4.5M12 13v6.5"/>`,
    location: `<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.25"/>`,
    comms: `<path d="M9.5 4 7.5 20M16.5 4l-2 16M4.5 9h16M3.5 15h16"/>`,
    settings: `<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>`,
    more: `<circle cx="6" cy="12" r="1.3" ${F}/><circle cx="12" cy="12" r="1.3" ${F}/><circle cx="18" cy="12" r="1.3" ${F}/>`,
    heart: `<path d="M12 19.5s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10Z"/>`,
    star: `<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/>`,
    bookmark: `<path d="M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v15.5L12 16.5l-6.5 4V5A1.5 1.5 0 0 1 7 3.5Z"/>`,
    smile: `<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14a4 4 0 0 0 7 0M9.5 9.5v.01M14.5 9.5v.01"/>`,
    at: `<circle cx="12" cy="12" r="3.5"/><path d="M15.5 8.5v4.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.4 6.8"/>`,
    bold: `<path d="M7.5 5h5.5a3.5 3.5 0 0 1 0 7H7.5zM7.5 12h6.5a3.5 3.5 0 0 1 0 7H7.5z"/>`,
    code: `<path d="m9 7.5-4.5 4.5L9 16.5M15 7.5l4.5 4.5-4.5 4.5"/>`,
    'code-block': `<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="m10 9.5-2.5 2.5 2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"/>`,
    quote: `<path d="M5.5 5.5v13M10 8h8.5M10 12h8.5M10 16h5.5"/>`,
    wallet: `<path d="M4 8a2.5 2.5 0 0 1 2.5-2.5h10.5v3"/><rect x="4" y="8.5" width="16.5" height="11" rx="2.5"/><path d="M16 14h1.5"/>`,
    activity: `<path d="M3.5 12h4l2.5-6 4 12 2.5-6h4"/>`,
    book: `<path d="M5 18.5V6a2.5 2.5 0 0 1 2.5-2.5H19v13H7.5A2.5 2.5 0 0 0 5 19a2.5 2.5 0 0 0 2.5 2.5H19"/>`,
    cpu: `<rect x="6" y="6" width="12" height="12" rx="2.5"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3"/>`,
    database: `<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>`,
    globe: `<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5s1.2-6.1 3.5-8.5Z"/>`,
    warning: `<path d="M10.3 4.6a2 2 0 0 1 3.4 0l7 12.1a2 2 0 0 1-1.7 3H5a2 2 0 0 1-1.7-3z"/><path d="M12 10v3.5M12 16.5v.01"/>`,
    info: `<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>`,
    refresh: `<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9"/><path d="M19.5 4.5V9H15"/>`,
    filter: `<path d="M4 6.5h16M7 12h10M10 17.5h4"/>`,
    grid: `<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>`,
    sun: `<circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6"/>`,
    moon: `<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>`,
    briefcase: `<rect x="3.5" y="7" width="17" height="12.5" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12.5h17"/>`,
    tools: `<path d="M14.6 6.4a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3-3a5.5 5.5 0 0 1-7.3 7.3l-6.6 6.6a2 2 0 0 1-2.9-2.9l6.6-6.6a5.5 5.5 0 0 1 7.3-7.3z"/>`,
    shirt: `<path d="M8.5 4 4 6.5l1.5 4 2-.6V20h9V9.9l2 .6 1.5-4L15.5 4c-.6 1.4-1.9 2.3-3.5 2.3S9.1 5.4 8.5 4Z"/>`,
    video: `<rect x="3.5" y="6" width="12.5" height="12" rx="2.5"/><path d="m16 10.5 4.5-2.5v8L16 13.5"/>`,
    map: `<path d="M9 5 3.5 7v12L9 17l6 2 5.5-2V5L15 7z"/><path d="M9 5v12M15 7v12"/>`,
    archive: `<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>`,
    plane: `<path d="m10 13.5-6-2.3 1.4-1.4 6.6.4 4.2-4.4a1.8 1.8 0 0 1 2.5 2.5L14.3 12l.4 6.6-1.4 1.4L11 14z"/>`,
    home: `<path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z"/><path d="M9.5 20.5v-6h5v6"/>`,
    camera: `<path d="M4 8.5a2 2 0 0 1 2-2h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/>`,
    link: `<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>`,
    pen: `<path d="M15 5.5l3.5 3.5L8.5 19H5v-3.5z"/>`,
    attach: `<path d="M19 11.5l-7 7a4.5 4.5 0 0 1-6.4-6.4l7.5-7.5a3 3 0 0 1 4.2 4.2L9.9 16.2a1.5 1.5 0 0 1-2.1-2.1l6.8-6.8"/>`,
    bolt: `<path d="M13 3 5.5 13.5h6L10.5 21 18 10.5h-6z"/>`,
    history: `<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9M12 8v4l2.5 1.5"/>`,
    trash: `<path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.8 11.5a2 2 0 0 0 2 1.5h5.4a2 2 0 0 0 2-1.5L17.5 7"/>`,
    dot: `<circle cx="12" cy="12" r="2.5" ${F}/>`,
    plug: `<path d="M9 3.5V8M15 3.5V8M6.5 8h11v3a5.5 5.5 0 0 1-11 0zM12 16.5v4"/>`,
    puzzle: `<path d="M5 8.5h3.5a2 2 0 1 1 4 0H16v3.5a2 2 0 1 1 0 4V19.5H12.5a2 2 0 1 0-4 0H5V16a2 2 0 1 0 0-4z"/>`,
    terminal: `<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4"/>`,
    bell: `<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5zM10 20.5h4"/>`,
    studio: `<rect x="3.5" y="9" width="17" height="9.5" rx="2"/><path d="M7 15h2M15.5 15h1.5M6 9l1-3h10l1 3"/>`,
    download: `<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>`,
    upload: `<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14"/>`
  };
  PATHS.sparkle = PATHS.reticle;
  H.icon = (name, extraClass) =>
    `<svg class="ic${extraClass ? ' ' + extraClass : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${PATHS[name] || PATHS.dot}</svg>`;
  const icon = H.icon;

  /* ---------- helpers (all take HTML strings; pass user text through h.esc) ---------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ai = (desc, kind, actions) => desc ? ` data-ai="${esc(desc)}"${kind ? ` data-ai-kind="${esc(kind)}"` : ''}${actions ? ` data-ai-actions="${esc([].concat(actions).join('|'))}"` : ''}` : '';
  function rng(seed) {
    let s = typeof seed === 'number' ? (seed * 2654435761) >>> 0 : String(seed).split('').reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
    const VARIANT = { primary: 'btn-primary', ai: 'btn-arc', ghost: 'btn-ghost', quiet: '', secondary: '', danger: 'btn-danger', icon: 'btn-icon' };

  H.h = {
    esc,
    ai,
    icon,
    pageHead(title, sub, actionsHtml) {
      return `<header class="page-head"><div class="page-head-text"><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>` +
        (actionsHtml ? `<div class="actions">${actionsHtml}</div>` : '') + `</header>`;
    },
    /* A display (MFD). opts: status ok|run|you|warn|off|none (title dot; 'you' also adds the ember border),
       cls, ai, kind (data-ai-kind), actions (data-ai-actions), head (HTML at the head's right), id, foot (HTML footer line) */
    panel(title, meta, bodyHtml, opts) {
      const o = opts || {};
      const st = o.status || 'ok';
      const cls = ['mfd', st === 'you' ? 'attn' : '', o.cls || ''].filter(Boolean).join(' ');
      const tone = st === 'you' ? ' ember' : '';
      const head = (title || meta || o.head) ? `<header class="mfd-head">${title ? `<h2>${title}</h2>` : '<span></span>'}${meta ? `<span class="ro${tone}">${meta}</span>` : ''}${o.head ? `<div class="mfd-actions">${o.head}</div>` : ''}</header>` : '';
      return `<section class="${cls}" data-s="${esc(st)}"${o.id ? ` id="${esc(o.id)}"` : ''}${ai(o.ai, o.kind, o.actions)}${o.ai ? ' tabindex="0"' : ''}>${head}${bodyHtml || ''}${o.foot ? `<div class="mfd-foot">${o.foot}</div>` : ''}</section>`;
    },
    /* Utility pages: a titled group of rows (DESIGN.md 3). opts: sub (one line under the title), actions (HTML at the right), id */
    group(title, rowsHtml, opts) {
      const o = opts || {};
      const head = title || o.sub || o.actions ? `<header class="lgroup-head"><div>${title ? `<h2>${title}</h2>` : ''}${o.sub ? `<p>${o.sub}</p>` : ''}</div>${o.actions ? `<div class="actions">${o.actions}</div>` : ''}</header>` : '';
      return `<section class="lgroup"${o.id ? ` id="${esc(o.id)}"` : ''}>${head}<div class="lgroup-body">${rowsHtml || ''}</div></section>`;
    },
    /* One row in a group: title, a short description, and a trailing control or value.
       opts: href (makes it a link with a chevron), button (makes the whole row a button with a chevron; put data-* hooks in attrs),
       lead (HTML before the text), cls, attrs (raw attribute string, e.g. data-ai) */
    lrow(title, desc, trailHtml, opts) {
      const o = opts || {}, tag = o.href ? 'a' : o.button ? 'button' : 'div', go = o.href || o.button;
      return `<${tag} class="lrow${o.cls ? ' ' + o.cls : ''}"${o.href ? ` href="${esc(o.href)}"` : ''}${o.button ? ' type="button"' : ''}${o.attrs ? ' ' + o.attrs : ''}>` +
        (o.lead ? `<span class="lrow-lead">${o.lead}</span>` : '') +
        `<span class="lrow-main"><span class="lrow-title">${title}</span>${desc ? `<span class="lrow-desc">${desc}</span>` : ''}</span>` +
        (trailHtml || go ? `<span class="lrow-trail">${trailHtml || ''}${go ? icon('chevron-right', 's16 chev') : ''}</span>` : '') + `</${tag}>`;
    },
    /* status word with a dot. tone: (none)=nominal, run, need, done, block, warn, sched, tag */
    pill(text, tone) {
      return `<span class="pill${tone && /^(run|need|done|block|warn|sched|tag)$/.test(tone) ? ' ' + tone : ''}">${esc(text)}</span>`;
    },
    /* opts: variant primary|ai|ghost|quiet|danger|icon, size sm|lg, icon (name), glyph (Helios mark before label), attrs (raw), cls */
    button(label, opts) {
      const o = opts || {};
      const cls = ['btn', VARIANT[o.variant || 'quiet'], o.size || '', o.cls || ''].filter(Boolean).join(' ');
      /* every "ask Helios" button (variant ai) carries the ember ring glyph; the reticle is reserved for the assist field */
      const askMark = o.variant === 'ai' && (!o.icon || o.icon === 'reticle' || o.icon === 'sparkle');
      const ic = askMark ? '' : o.icon;
      return `<button type="button" class="${cls}"${o.attrs ? ' ' + o.attrs : ''}>${o.glyph || askMark ? '<span class="glyph" aria-hidden="true"></span>' : ''}${ic ? icon(ic) : ''}${label || ''}</button>`;
    },
    avatar(initials, tone, size) {
      return `<span class="avatar${tone ? ' ' + tone : ''}${size ? ' ' + size : ''}" aria-hidden="true">${esc(initials)}</span>`;
    },
    /* inline entity (reads as underlined text, right-clickable). opts: ai, kind */
    token(label, opts) {
      const o = opts || {};
      return `<span class="token" tabindex="0" role="button"${ai(o.ai || label, o.kind)}>${label}</span>`;
    },
    /* sparkline with a dashed baseline at the reference value (the first point, e.g. previous close); end dot green or red */
    spark(seed, up) {
      const w = 56, h = 22, r = rng(seed), n = 24, vals = [];
      let v = 0;
      for (let i = 0; i < n; i++) { v += (r() - .5) * 1.4 + (up ? .14 : -.14); vals.push(v); }
      if ((vals[n - 1] > 0) !== !!up) vals[n - 1] = up ? Math.abs(vals[n - 1]) + .3 : -Math.abs(vals[n - 1]) - .3;
      const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), y = p => (h - 2 - (p - lo) / (hi - lo || 1) * (h - 4)).toFixed(1);
      const pts = vals.map((p, i) => `${(i * w / (n - 1)).toFixed(1)},${y(p)}`).join(' ');
      return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">` +
        `<line x1="0" x2="${w}" y1="${y(0)}" y2="${y(0)}" style="stroke:var(--tick);stroke-width:1;stroke-dasharray:2 2"/>` +
        `<polyline points="${pts}" style="fill:none;stroke:var(--ink-2);stroke-width:1.2;stroke-linejoin:round"/>` +
        `<circle cx="${w}" cy="${y(vals[n - 1])}" r="2" style="fill:${up ? 'var(--go)' : 'var(--stop)'}"/></svg>`;
    },
    /* job progress with step ticks. opts: steps (one tick per step, else every 10%), label (aria), meta (line under the bar), size 'sm' */
    progress(pct, opts) {
      const o = opts || {}, p = Math.max(0, Math.min(100, Math.round(Number(pct) || 0))), n = o.steps || 10;
      return `<div class="pl${o.size ? ' ' + o.size : ''}"><div class="prog" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100"${o.label ? ` aria-label="${esc(o.label)}"` : ''}>` +
        `<i style="width:${p}%"></i><span class="ticks">${'<b></b>'.repeat(n + 1)}</span></div><b class="pct num">${p}%</b>` +
        `${o.meta ? `<div class="pmeta">${o.meta}</div>` : ''}</div>`;
    },
    /* capacity arc gauge (270 degree sweep, ticks every 5%, redline 90-100%, white index needle). frac 0..1 */
    gauge(frac, value, unit, label, attrs) {
      return `<div class="gauge" data-frac="${Number(frac) || 0}"${attrs ? ' ' + attrs : ''}>${gaugeSvg(Number(frac) || 0)}<div class="v num">${value}${unit ? `<small>${unit}</small>` : ''}</div>${label ? `<div class="l">${label}</div>` : ''}</div>`;
    },
    /* segment strip for counts of discrete things: strip({w: working, q: waiting, x: failed, n: idle}) */
    strip(c) {
      c = c || {};
      const seg = (k, n) => `<i${k ? ` class="${k}"` : ''}></i>`.repeat(Math.max(0, n || 0));
      return `<div class="strip" aria-hidden="true">${seg('w', c.w)}${seg('q', c.q)}${seg('x', c.x)}${seg('', c.n)}</div>`;
    },
    /* items: [[text, done, aiDescription?]] */
    checklist(items) {
      return `<div class="checklist">` + (items || []).map(([t, done, d]) =>
        `<label class="check"${ai(d || 'Task: ' + String(t).replace(/<[^>]+>/g, ''))}><input type="checkbox"${done ? ' checked' : ''}><span class="check-box">${icon('check')}</span><span class="check-text">${t}</span></label>`
      ).join('') + `</div>`;
    },
    /* tone: run | need (colours the value), lg (34px value); combine with a space */
    stat(value, label, sub, tone) {
      /* instrument readout: the value first, its label under it */
      return `<div class="stat${tone ? ' ' + tone : ''}"><div class="stat-value">${value}</div>${label ? `<div class="stat-label">${label}</div>` : ''}${sub ? `<div class="stat-sub">${sub}</div>` : ''}</div>`;
    },
    /* empty state: one line of direction plus the action that fixes it */
    /* Placeholder lines while data is on its way; hidden from screen readers, which get the page's status instead. */
    skeletonRows(n = 4) {
      return `<div class="sk-rows" aria-hidden="true">` + Array.from({ length: n }, (_, i) => `<div class="sk-row"><span class="sk" style="width:${[46, 62, 38, 54][i % 4]}%"></span><span class="sk sk-thin" style="width:${[72, 58, 66, 80][i % 4]}%"></span></div>`).join('') + `</div>`;
    },
    skeleton(title, actionsHtml) {
      const t = esc(title);
      return h.pageHead(t, '', actionsHtml) + `<div class="sk-page" role="status" aria-busy="true"><span class="sr-only">Loading ${t}</span>` +
        `<div class="sk-cards" aria-hidden="true">${'<div class="sk-card"><span class="sk sk-thin" style="width:44%"></span><span class="sk sk-big"></span></div>'.repeat(3)}</div>` +
        h.panel('', '', h.skeletonRows(5), { status: 'none' }) + `</div>`;
    },
    empty(text, actionHtml) {
      return `<div class="empty"><p>${text}</p>${actionHtml ? `<div class="acts">${actionHtml}</div>` : ''}</div>`;
    },
    /* $1,284.17 with the cents in --ink-2. opts: cents (default true), sign (prefix + for positives) */
    money(n, opts) {
      const o = opts || {};
      const abs = Math.abs(Number(n) || 0);
      const s = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const neg = n < 0 && s !== '0.00';
      const [whole, cents] = s.split('.');
      return `<span class="num">${neg ? '−' : (o.sign ? '+' : '')}$${whole}${o.cents === false ? '' : `<span class="cents">.${cents}</span>`}</span>`;
    },
    /* signed percent delta, green up / red down: delta(0.42) -> +0.42% */
    /* opts.tile puts it in a tinted tile (17-kit.css) */
    delta(pct, digits, suffix, opts) {
      const d = digits == null ? 2 : digits, v = Number(pct) || 0;
      const dir = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
      const txt = (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + (suffix == null ? '%' : suffix);
      return `<span class="delta ${dir}${opts && opts.tile ? ' tile' : ''}">${txt}</span>`;
    },
    /* the shared kit (17-kit.css). badge: tinted label, tone go|stop|warn|arc|ember, cls adds e.g. 'dot sm num' plus a section hook */
    badge(text, tone, cls) {
      return `<span class="badge${tone ? ' ' + tone : ''}${cls ? ' ' + cls : ''}">${text}</span>`;
    },
    /* meter: frac 0..1; opts: tone stop, thin, cls, attrs (e.g. role/aria) */
    meter(frac, opts) {
      const o = opts || {};
      return `<span class="meter${o.tone ? ' ' + o.tone : ''}${o.thin ? ' thin' : ''}${o.cls ? ' ' + o.cls : ''}"${o.attrs ? ' ' + o.attrs : ''}><i style="width:${(Math.max(0, Math.min(1, Number(frac) || 0)) * 100).toFixed(1)}%"></i></span>`;
    },
    /* segbar: parts [[count, tone]]; label is the whole bar's accessible text */
    segbar(parts, label, cls) {
      return `<span class="segbar${cls ? ' ' + cls : ''}" role="img" aria-label="${esc(label || '')}">${parts.filter(p => p[0] > 0).map(([n, t]) => `<i class="${t || ''}" style="flex:${n}"></i>`).join('')}</span>`;
    },
    el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; },
    plural: (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`,
    /* minutes after midnight as "9:52 AM" */
    clock(m) { const d = ((m % 1440) + 1440) % 1440, hh = Math.floor(d / 60); return `${hh % 12 || 12}:${String(d % 60).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`; },
    /* an ISO time as a clock time today, else a date; other text stays as it is */
    syncedAt(last) {
      const d = new Date(last);
      if (!/^\d{4}-\d{2}-\d{2}T/.test(last) || Number.isNaN(d.getTime())) return last || '';
      return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
  };
  /* gauge drawing shared by h.gauge and the sidebar footer */
  function arcPath(cx, cy, r, a0, a1) {
    const p = a => [(cx + r * Math.cos(a)).toFixed(2), (cy + r * Math.sin(a)).toFixed(2)], [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `M${x0} ${y0}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1}`;
  }
  function gaugeSvg(f, inner) {
    const cx = 50, cy = 44, r = 33, A0 = Math.PI * .75, SW = Math.PI * 1.5, ang = v => A0 + SW * Math.max(0, Math.min(1, v));
    let out = `<path d="${arcPath(cx, cy, r, A0, A0 + SW)}" style="stroke:var(--line);stroke-width:3;fill:none;stroke-linecap:round"/>` +
      `<path d="${arcPath(cx, cy, r + 6, ang(.9), ang(1))}" style="stroke:var(--stop);stroke-width:1.5;fill:none;opacity:.7"/>` +
      (f > 0 ? `<path d="${arcPath(cx, cy, r, A0, ang(f))}" style="stroke:var(--arc);stroke-width:3;fill:none;stroke-linecap:round"/>` : '');
    for (let i = 0; i <= 20; i++) {
      const a = ang(i / 20), major = i % 10 === 0, r0 = r + 4, r1 = r + (major ? 10 : i % 2 ? 6 : 8);
      out += `<line x1="${(cx + r0 * Math.cos(a)).toFixed(2)}" y1="${(cy + r0 * Math.sin(a)).toFixed(2)}" x2="${(cx + r1 * Math.cos(a)).toFixed(2)}" y2="${(cy + r1 * Math.sin(a)).toFixed(2)}" style="stroke:${major ? 'var(--tick-hi)' : 'var(--tick)'};stroke-width:${major ? 1.2 : .8}"/>`;
    }
    const a = ang(f);
    out += `<path d="M${(cx + (r + 3) * Math.cos(a)).toFixed(2)} ${(cy + (r + 3) * Math.sin(a)).toFixed(2)}L${(cx + (r + 11) * Math.cos(a)).toFixed(2)} ${(cy + (r + 11) * Math.sin(a)).toFixed(2)}" style="stroke:var(--ink);stroke-width:1.6;stroke-linecap:round"/>`;
    return inner ? out : `<svg viewBox="0 0 100 80" aria-hidden="true">${out}</svg>`;
  }
  H.gaugeSvg = gaugeSvg;
  const h = H.h;

  /* ---------- sections ----------
     section: {id, label, icon, def, tree, user?}
     tree node: page {id, label, icon?, badge?: {text, tone run|need|warn, live?, label}, kids?: [page], desc?, isNew?, ai?, kind?}
                group {group: true, label, items: [page], key?, icon?, tip?, badge?} (Chats nests them for project folders)
                add row {add: 'pillar'|'project', label} */
  const kids = (parent, labels) => labels.map(l => ({ id: parent + ':' + l, label: l }));
  H.sections = [
    { id: 'command', label: 'Command center', icon: 'command', def: 'overview', tree: [
      { id: 'overview', label: 'Overview', icon: 'grid' },
      { id: 'system', label: 'Studio health', icon: 'studio' },
      { id: 'models', label: 'Local models', icon: 'cpu' },
      { id: 'knowledge', label: 'Offline knowledge', icon: 'book' },
      { id: 'inbox', label: 'Notifications', icon: 'bell' },
      { id: 'log', label: 'Activity log', icon: 'history' },
      { id: 'missions', label: 'Mission control', icon: 'reticle' },
      { id: 'timeline', label: 'Time Machine', icon: 'activity' },
      { id: 'trash', label: 'Trash', icon: 'trash' },
      { id: 'usage', label: 'Usage', icon: 'chart' },
      { id: 'about', label: 'About Helios', icon: 'book' }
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
    /* no ⌘ number: all nine were taken before it came (Settings, Keyboard can give it a shortcut) */
    { id: 'map', label: 'Map', icon: 'map', def: 'all', unnumbered: true, tree: [{ id: 'all', label: 'All notes', icon: 'map' }] },
    { id: 'comms', label: 'Comms', icon: 'comms', def: 'general', tree: [] },
    { id: 'briefing', label: 'Briefings', icon: 'briefing', def: 'today', tree: [
      { id: 'today', label: 'Today', icon: 'sun' },
      { id: 'alerts', label: 'Needs attention', icon: 'bell' },
      { id: 'meetings', label: 'Meetings', icon: 'users' },
      { id: 'scenarios', label: 'What if', icon: 'chart' },
      { id: 'week', label: 'This week', icon: 'calendar' },
      { id: 'year', label: '2026 so far', icon: 'chart' },
      { id: 'weather', label: 'Weather', icon: 'sun' },
      /* Jobs moved here from Command center (Dec 1): Briefings is where everything that runs on its own lives */
      { group: true, label: 'Jobs', key: 'jobs', items: [
        { id: 'jobs', label: 'All jobs', icon: 'activity', kind: 'job', badge: { text: '2 running', tone: 'run' } },
        { id: 'overnight', label: 'Overnight', icon: 'clock' },
        { id: 'watches', label: 'Watches', icon: 'search' },
        { id: 'schedule', label: 'Schedule', icon: 'clock' }
      ] },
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
    { id: 'pillars', label: 'Pillars', icon: 'pillars', def: 'overview', tree: [
      { id: 'overview', label: 'Overview', icon: 'grid' },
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
      { id: 'control', label: 'Agent control', icon: 'grid' },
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
      { id: 'personalization', label: 'Personalization', icon: 'user' },
      { id: 'memory', label: 'Memory', icon: 'note' },
      { id: 'appearance', label: 'Appearance', icon: 'moon' },
      { id: 'models', label: 'Models', icon: 'cpu' },
      { id: 'voice', label: 'Voice', icon: 'mic' },
      { id: 'keyboard', label: 'Keyboard', icon: 'keyboard' },
      { id: 'accounts', label: 'Accounts', icon: 'plug' },
      { id: 'keys', label: 'API keys', icon: 'key' },
      { id: 'privacy', label: 'Privacy', icon: 'eye' },
      { id: 'remote', label: 'Remote access', icon: 'globe' },
      { id: 'studio', label: 'Studio', icon: 'studio' }
    ] }
  ];
  /* old hashes that moved: '<section>/<page>' -> [section, page] */
  const MOVED = { 'command/tools': ['plugins', 'overview'], 'command/chat-print': ['chats', 'chat-print'], 'command/chat-intern': ['chats', 'chat-intern'], 'command/chat-tri': ['chats', 'chat-tri'], 'command/settings': ['settings', 'general'], 'markets/overview': ['briefing', 'markets'], 'command/jobs': ['briefing', 'jobs'] };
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

  const loading = new Map(), loaded = new Set();
  let navigation = 0, failedScript = false;
  function loadSection(url) {
    if (!loading.has(url)) {
      const script = document.createElement('script');
      const done = new Promise(resolve => {
        script.onload = () => { loaded.add(url); resolve(true); };
        script.onerror = () => { script.remove(); resolve(false); };
      });
      loading.set(url, done.finally(() => loading.delete(url)));
      script.src = url;
      document.head.append(script);
    }
    return loading.get(url);
  }

  function route() {
    const ticket = ++navigation;
    const main = $('#main-scroll');
    main.removeAttribute('aria-busy');
    failedScript = false;
    let { sid, pid, query, qs } = parseHash();
    const moved = MOVED[sid + '/' + pid];
    if (moved) [sid, pid] = moved;
    const sec = section(sid) || H.sections[0];
    const page = pid || lastPage[sec.id] || sec.def;
    const scripts = H.sectionScripts;
    const url = scripts?.[sec.id + '/' + page.split(':')[0]] || scripts?.[sec.id];
    if (typeof url === 'string' && !loaded.has(url)) {
      const hash = location.hash;
      main.setAttribute('aria-busy', 'true');
      loadSection(url).then(ok => {
        if (navigation !== ticket || location.hash !== hash) return;
        main.removeAttribute('aria-busy');
        if (ok) route();
        else { failedScript = true; showPage(sec, page, query, qs); }
      });
      return;
    }
    showPage(sec, page, query, qs);
  }

  function showPage(sec, page, query, qs) {
    /* Settings is a modal over the page it was opened from; opened by link, that page renders underneath first. */
    if (sec.id === 'settings' && !$('#main-scroll').firstElementChild) {
      const f = H.settingsFrom || { section: 'command', page: 'overview' };
      H.current = { section: f.section, page: f.page }; buildTree(); render(true);
    }
    if (sec.id !== 'settings' && settingsDlg && settingsDlg.open) settingsDlg.close();
    const canonical = hashFor(sec.id, page) + (qs ? '?' + qs : '');
    if (location.hash !== canonical) history.replaceState(null, '', canonical);
    H.query = query;
    const changed = H.current.section !== sec.id || H.current.page !== page;
    const switching = changed && H.current.section !== null;
    navDir = travel(sec.id, page);
    H.current = { section: sec.id, page };
    lastPage[sec.id] = page;
    if (query.noagent) closePanel(true);
    if (sec.id !== 'settings') H.settingsFrom = { section: sec.id, page };
    if (changed) H.emit('navigate', { section: sec.id, page });
    if (sec.id !== 'settings' && sec.id !== treeSec) buildTree(true);
    render(true, switching && sec.id !== 'settings');
  }

  /* which way a page change moves: down (1) or up (-1) the rail for a new section, the tree within one */
  let navDir = 1;
  function travel(sid, page) {
    const { section: was, page: from } = H.current;
    if (was !== sid) {
      const ids = H.sections.filter(s => !s.hidden).map(s => s.id);
      return ids.indexOf(sid) < ids.indexOf(was) ? -1 : 1;
    }
    const rows = $$('#tree .t-row[data-page]').map(r => r.dataset.page);
    return rows.indexOf(page) > -1 && rows.indexOf(page) < rows.indexOf(from) ? -1 : 1;
  }

  /* ---------- rendering ---------- */
  const rootClass = (pid) => (String(pid).split(':')[0].replace(/[^a-zA-Z0-9]+/g, '-') || 'page');
  function labelFor(sec, page, hit) {
    if (hit) return hit.node.label;
    const sub = page.includes(':') ? page.slice(page.indexOf(':') + 1) : page;
    return sub.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase());
  }

  function render(fromNav, switching = false) {
    const sec = section(H.current.section);
    if (!sec) return;
    const page = H.current.page;
    const booting = H.live && H.booting, skKey = sec.id + '/' + page;
    if (booting && $('#main-scroll').dataset.sk === skKey) return;   /* each collection that lands re-renders: leave the shimmer running */
    const ci = page.indexOf(':');
    const root = ci < 0 ? page : page.slice(0, ci), sub = ci < 0 ? '' : page.slice(ci + 1);
    const hit = findNode(sec, page);
    const ctx = { section: sec.id, page, root, sub, state: H.state, navigate: H.navigate,
      sectionLabel: sec.label, node: hit ? hit.node : null, parent: hit ? hit.parent : null, label: labelFor(sec, page, hit) };

    if (cleanup) { try { cleanup(); } catch (e) { record('View cleanup failed: ' + (e.stack || e.message)); } cleanup = null; }
    const view = failedScript ? { live: true, render: c => h.pageHead(c.label, 'Couldn’t load this page. Check your connection and try again.',
      h.button('Try again', { variant: 'quiet', icon: 'refresh', attrs: 'data-retry-section' })) }
      : booting ? { live: true, render: c => h.skeleton(c.label) } : H.viewFor(sec.id, page);
    let html;
    try { html = view.render(ctx); }
    catch (e) { record(`View ${sec.id}/${page} failed: ${e.stack || e.message}`); html = errorView(ctx, e); }

    const scroller = sec.id === 'settings' ? settingsLayer() : $('#main-scroll');
    const keep = fromNav ? 0 : scroller.scrollTop;
    // Local updates retain keyboard focus instead of throwing it back to the body.
    const focused = !fromNav && scroller.contains(document.activeElement) ? document.activeElement : null;
    // ui-sdk marks its elements up (data-slot, and states such as data-checked="") only once they are on the page, so a fresh copy doesn't have them yet.
    const uiPart = !!focused && focused.localName.startsWith('ui-');
    const identity = focused ? Array.from(focused.attributes).filter(a => a.name === 'id' || a.name === 'name' || (a.name.startsWith('data-') && !['data-slot', 'data-checked', 'data-unchecked'].includes(a.name) && (a.value || !uiPart))) : [];
    const selection = focused && typeof focused.selectionStart === 'number' ? [focused.selectionStart, focused.selectionEnd] : null;
    const el = document.createElement('div');
    /* view.cls: a page that moved section keeps its old section's styles (Jobs keeps sec-command) */
    el.className = `page sec-${sec.id}${sec.cls ? ' ' + sec.cls : ''}${view.cls ? ' ' + view.cls : ''} view-${rootClass(page)}`;
    el.innerHTML = html || '';
    if (H.live && !view.live) {
      const b = document.createElement('span');
      b.className = 'page-sample'; b.textContent = 'Sample'; b.dataset.tip = SAMPLE_TIP;
      const h1 = el.querySelector('.page-head h1');
      if (h1) h1.append(' ', b); else el.prepend(b);
    }
    /* the page being left becomes hollow copies of its displays behind the new one while they blur away (H.motion.pageSwap) */
    scroller.parentElement.querySelectorAll(':scope > .page-ghost').forEach(g => g.remove());
    const ghost = switching && !booting && H.motion && scroller.firstElementChild ? H.motion.ghostOf(scroller.firstElementChild, scroller.parentElement) : null;
    /* the same page re-rendering with fresh data: its readouts run from their old values (H.motion.settle) */
    const figures = !switching && H.motion && scroller.firstElementChild ? H.motion.figures(scroller.firstElementChild) : null;
    scroller.getAnimations({ subtree: true }).forEach(a => a.cancel());
    scroller.replaceChildren(el);
    scroller.dataset.sk = booting ? skKey : '';
    scroller.scrollTop = keep;

    if (view.mount) {
      try { const c = view.mount(el, ctx); if (typeof c === 'function') cleanup = c; }
      catch (e) { record(`View ${sec.id}/${page} mount failed: ${e.stack || e.message}`); }
    }
    // A view that keeps its nodes (the chat windows) has the focused one itself: a lookalike may sit in another window.
    if (focused && (identity.length || el.contains(focused))) {
      const replacement = el.contains(focused) ? focused : Array.from(el.querySelectorAll(focused.tagName)).find(node =>
        identity.every(a => node.getAttribute(a.name) === a.value));
      if (replacement) {
        replacement.focus({ preventScroll: true });
        if (uiPart && document.activeElement !== replacement) queueMicrotask(() => replacement.focus({ preventScroll: true }));   /* focusable once marked up */
        if (selection && replacement.setSelectionRange) replacement.setSelectionRange(...selection);
      }
    }
    if (H.motion && sec.id !== 'settings') {
      if (switching && !booting) H.motion.pageSwap(ghost, el, navDir);
      else if (!switching) { H.motion.carry(el); H.motion.settle(el, figures); }
    }
    document.title = ctx.label + ' - Helios';
    markCurrent();
    H.emit('render', { section: sec.id, page, el, query: H.query });
  }

  /* Settings renders into a modal dialog (like Claude Code's), the page it came from stays underneath. Closing it any way
     (Esc, the backdrop, the close button) goes back to that page; leaving for another page closes it. */
  let settingsDlg = null;
  function settingsLayer() {
    if (!settingsDlg) {
      settingsDlg = document.createElement('dialog');
      settingsDlg.className = 'settings-dlg';
      settingsDlg.setAttribute('aria-label', 'Settings');
      settingsDlg.innerHTML = '<div class="settings-layer"></div>';
      document.body.appendChild(settingsDlg);
      settingsDlg.addEventListener('close', () => {
        if (settingsDlg.open) return; // A queued close may arrive after Settings reopened.
        if (H.current.section === 'settings') H.closeSettings();
        /* opened with no focused trigger (palette, menu): keyboard focus lands on the page, not the body */
        requestAnimationFrame(() => { if (document.activeElement === document.body) { const m = $('#main-scroll'); m.focus({ preventScroll: true }); } });
      });
      settingsDlg.addEventListener('mousedown', (e) => { if (e.target === settingsDlg) settingsDlg.close(); });
    }
    if (!settingsDlg.open) { settingsDlg.showModal(); settingsDlg.dataset.fresh = '1'; }
    return settingsDlg.firstElementChild;
  }

  function errorView(ctx, e) {
    return `<div class="err-view">${h.pageHead(esc(ctx.label), 'This page hit an error while rendering. The rest of Helios still works.',
      h.button('Reload page', { variant: 'quiet', icon: 'refresh', attrs: 'data-reload' }))}<pre class="inset code">${esc(e && (e.message || e))}</pre></div>`;
  }

  /* ---------- icon rail (sections; user-added ones sit above the "+") ---------- */
  function buildSwitcher() {
    const numbered = H.sections.filter(s => !s.hidden && !s.unnumbered);
    $('#rail-secs').innerHTML = '<span class="rail-ink off" aria-hidden="true"></span>' + H.sections.filter(s => !s.hidden).map(s => [s, numbered.indexOf(s)]).map(([s, i]) =>
      `<button type="button" class="rail-btn" data-sec="${esc(s.id)}" aria-label="${esc(s.label)}" data-tip="${esc(s.label)}"${i >= 0 && i < 9 ? ` data-keys="⌘ ${i + 1}"` : ''}>${icon(s.icon)}</button>`
    ).join('') + `<span class="rail-sep" role="separator"></span>` +
      `<button type="button" class="rail-btn rail-add" data-add="section" aria-label="Add section" data-tip="Add section">${icon('plus')}</button>`;
    markCurrent();
  }

  /* the sliding selection behind the current section's button; it jumps without sliding the first time it appears */
  function placeInk() {
    const ink = $('#rail-secs .rail-ink'), on = $('#rail-secs .rail-btn[aria-current="page"]');
    if (!ink) return;
    if (!on) { ink.classList.add('off'); return; }
    const first = ink.classList.contains('off');
    ink.classList.toggle('still', first);
    ink.style.translate = `${on.offsetLeft}px ${on.offsetTop}px`;
    ink.classList.remove('off');
    if (first) requestAnimationFrame(() => ink.classList.remove('still'));
  }

  /* ---------- tree ---------- */
  const collapsed = new Set();   // "<section>/<node id or group label>"
  const initializedClosedGroups = new Set();
  // parents with kids start folded; the one holding the current page opens itself (markCurrent)
  H.sections.forEach(s => s.tree.forEach(n => { if (n.kids) collapsed.add(s.id + '/' + n.id); }));
  const badgeHtml = b => b ? `<span class="t-count ${b.tone || ''}">${esc(b.text)}${b.label ? `<span class="sr-only">, ${esc(b.label)}</span>` : ''}</span>` : '';
  function rowHtml(sec, n, kid) {
    const b = n.badge, badge = badgeHtml(b);
    const desc = n.ai || `${sec.label}: ${kid ? kid.label + ', ' : ''}${n.label}`;
    const projectChat = H.live && sec.id === 'chats' && /^chat-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(n.id) && H.workspace?.projects?.().some(s => s.id === n.id);
    const row = `<a class="t-row${kid ? ' kid' : ''}${n.dim ? ' dim' : ''}" href="${hashFor(sec.id, n.id)}" data-page="${esc(n.id)}"${projectChat ? ' draggable="true" data-project-chat-drag' : ''}${b && b.label ? ` data-tip="${esc(b.label)}"` : ''}${ai(desc, n.kind, n.actions)}>` +
      `${kid ? '' : icon(n.icon || 'note')}<span class="t-label">${esc(n.label)}</span>${badge}</a>`;
    return H.live && sec.id === 'chats' ? `<div class="t-item t-chat">${row}<button class="t-chat-trash" type="button" data-chat-trash="${esc(n.id)}" aria-label="Move ${esc(n.label)} to Trash" data-tip="Move to Trash">${icon('trash')}</button></div>` : row;
  }
  function nodeHtml(sec, n) {
    if (n.add) return `<button type="button" class="t-row new" data-add="${esc(n.add)}">${icon('plus')}<span class="t-label">${esc(n.label)}</span></button>`;
    if (n.group) {
      const key = sec.id + '/' + (n.key || n.label);
      if (n.defaultClosed && !initializedClosedGroups.has(key)) {
        initializedClosedGroups.add(key);
        collapsed.add(key);
      }
      const open = !collapsed.has(key);
      const body = (n.items || []).length ? n.items.map(x => nodeHtml(sec, x)).join('') : `<div class="t-empty">Nothing here yet</div>`;
      return `<div class="tree-group"><button type="button" class="tree-ghead" data-key="${esc(key)}" aria-expanded="${open}"${n.tip ? ` data-tip="${esc(n.tip)}"` : ''}>${icon('chevron-right')}${n.icon ? icon(n.icon) : ''}<span>${esc(n.label)}</span>${badgeHtml(n.badge)}</button>` +
        `<div class="t-gbody"${n.defaultClosed ? ' data-manual-reveal' : ''}${open ? '' : ' hidden'}>${body}</div></div>`;
    }
    if (n.kids && n.kids.length) {
      const key = sec.id + '/' + n.id, open = !collapsed.has(key);
      return `<div class="t-item">${rowHtml(sec, n)}<button type="button" class="t-toggle" data-key="${esc(key)}" aria-expanded="${open}" aria-label="${open ? 'Collapse' : 'Expand'} ${esc(n.label)}">${icon('chevron-right')}</button>` +
        `<div class="t-kids" role="group"${open ? '' : ' hidden'}>${n.kids.map(k => rowHtml(sec, k, n)).join('')}</div></div>`;
    }
    return rowHtml(sec, n);
  }
  /* reveal false: a rebuild that isn't a navigation leaves folds as Daniel set them */
  let treeSec = null;
  function buildTree(fade, reveal) {
    const sec = section(H.current.section), tree = $('#tree');
    if (!sec || !tree) return;
    treeSec = sec.id;
    $('#side-name').textContent = sec.label;
    closeFind();
    tree.innerHTML = (H.favorites ? H.favorites.html() : '') + sec.tree.map(n => nodeHtml(sec, n)).join('');
    if (fade && H.motion) H.motion.animate(tree, [
      { opacity: .3, transform: 'translateX(-4px)' },
      { opacity: 1, transform: 'translateX(0)' }
    ]);
    markCurrent(reveal);
  }
  /* tree filter: the search button in the tree head swaps the section name for a field */
  function filterTree(q) {
    q = q.trim().toLowerCase();
    const tree = $('#tree');
    tree.classList.toggle('filtering', !!q);
    $$('.t-row[data-page]', tree).forEach(r => r.classList.toggle('miss', !!q && !r.querySelector('.t-label').textContent.toLowerCase().includes(q)));
  }
  function closeFind() {
    const head = $('#side-head'), f = $('#side-find');
    if (!head.classList.contains('finding')) return;
    head.classList.remove('finding'); f.value = ''; filterTree('');
  }
  function openFind() {
    $('#side-head').classList.add('finding');
    $('#side-find').focus();
  }
  function setOpen(btn, open) {
    const key = btn.dataset.key;
    if (open) collapsed.delete(key); else collapsed.add(key);
    btn.setAttribute('aria-expanded', open);
    if (btn.classList.contains('t-toggle')) btn.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + btn.parentElement.querySelector('.t-label').textContent);
    const body = btn.nextElementSibling;
    if (body) {
      if (!open && body.contains(document.activeElement)) btn.focus({ preventScroll: true });
      if (H.motion) H.motion.disclosure(body, open);
      else body.hidden = !open;
    }
  }
  function markCurrent(reveal) {
    const { section: sid, page } = H.current;
    const favoriteButton = $('#tree [data-favorite-current]');
    if (favoriteButton && H.favorites) {
      favoriteButton.disabled = !H.favorites.canToggle();
      favoriteButton.setAttribute('aria-label', (H.favorites.contains() ? 'Remove current page from favorites' : 'Add current page to favorites'));
    }
    $$('#tree [data-favorite-section]').forEach(row => {
      row.toggleAttribute('data-current', row.dataset.favoriteSection === sid && row.dataset.favoritePage === page);
    });
    $$('#rail .rail-btn[data-sec]').forEach(b => {
      if (b.dataset.sec === sid) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    placeInk();
    /* where the tree's selection is now (a pill still gliding counts), so it can slide to the new row like the rail's */
    const tree = $('#tree'), was = tree && (tree.querySelector(':scope > .tree-ink') || tree.querySelector('.t-row[aria-current="page"]'));
    const from = was && was.getClientRects().length ? was.getBoundingClientRect() : null;
    if (from) tree.classList.add('gliding');
    $$('#tree .t-row[data-page]').forEach(r => {
      const on = r.dataset.page === page;
      if (on) {
        r.setAttribute('aria-current', 'page');
        // open whatever folds hide the current row
        let p = r.parentElement;
        while (p && p.id !== 'tree') {
          if (reveal !== false && p.hidden && !p.hasAttribute('data-manual-reveal') && p.previousElementSibling?.dataset.key) setOpen(p.previousElementSibling, true);
          p = p.parentElement;
        }
      } else r.removeAttribute('aria-current');
    });
    if (from) glideTree(tree, from);
  }
  /* A pill of the selection's fill slides from the row left to the row picked, then hands the fill back to the row.
     .gliding holds the rows' own fill still meanwhile, so neither row fades in or out under it. */
  function glideTree(tree, from) {
    tree.querySelectorAll(':scope > .tree-ink').forEach(i => i.remove());
    tree.querySelectorAll('.t-row.inked').forEach(r => r.classList.remove('inked'));
    const to = tree.querySelector('.t-row[aria-current="page"]'), r = to && to.getBoundingClientRect();
    const stop = () => { if (to) { to.classList.remove('inked'); getComputedStyle(to).backgroundColor; } tree.classList.remove('gliding'); };
    if (!r || !r.height || (from.top === r.top && from.left === r.left) || !H.motion || H.motion.reduced()) { stop(); return; }
    const t = tree.getBoundingClientRect(), ink = document.createElement('span');
    ink.className = 'tree-ink'; ink.setAttribute('aria-hidden', 'true');
    ink.style.cssText = `left:${r.left - t.left + tree.scrollLeft}px;top:${r.top - t.top + tree.scrollTop}px;width:${r.width}px;height:${r.height}px`;
    tree.prepend(ink);
    to.classList.add('inked');
    const a = H.motion.animate(ink, [
      { translate: `${from.left - r.left}px ${from.top - r.top}px`, width: from.width + 'px', height: from.height + 'px' },
      { translate: '0 0', width: r.width + 'px', height: r.height + 'px' }
    ], { duration: 460, easing: 'cubic-bezier(.32,.72,0,1)' });
    const done = () => { if (ink.isConnected) { stop(); ink.remove(); } };
    if (a) a.finished.then(done, done); else done();
  }

  /* ---------- tooltips: any [data-tip], optional data-keys="⌘ 1" ---------- */
  let tipEl = null, tipFor = null, tipTimer = 0, tipHiddenAt = 0;
  function showTip(el) {
    if (!el.isConnected) return;
    if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'tip'; tipEl.setAttribute('role', 'tooltip'); }
    const keys = el.dataset.keys ? `<span class="keys">${el.dataset.keys.split(' ').map(k => `<span class="kbd">${esc(k)}</span>`).join('')}</span>` : '';
    tipEl.innerHTML = `<span>${esc(el.dataset.tip)}</span>${keys}`;
    ($('#layer') || document.body).appendChild(tipEl);
    const r = el.getBoundingClientRect(), t = tipEl.getBoundingClientRect();
    let x, y;
    if (el.closest('.rail')) { x = r.right + 8; y = r.top + (r.height - t.height) / 2; }
    else {
      x = r.left + (r.width - t.width) / 2;
      y = r.bottom + 8;
      if (y + t.height > innerHeight - 8) y = r.top - t.height - 8;
    }
    x = Math.max(8, Math.min(innerWidth - t.width - 8, x));
    tipEl.style.left = x + 'px'; tipEl.style.top = Math.max(8, y) + 'px';
    tipFor = el;
  }
  function hideTip() {
    clearTimeout(tipTimer);
    if (tipEl && tipEl.isConnected) { tipEl.remove(); tipHiddenAt = Date.now(); }
    tipFor = null;
  }
  function wireTips() {
    document.addEventListener('pointerover', (e) => {
      const el = e.target.closest && e.target.closest('[data-tip]');
      if (el === tipFor) return;
      hideTip();
      if (!el) return;
      const warm = Date.now() - tipHiddenAt < 300;
      tipTimer = setTimeout(() => showTip(el), warm ? 0 : 400);
    });
    document.addEventListener('pointerout', (e) => {
      if (tipFor && (!e.relatedTarget || !tipFor.contains(e.relatedTarget))) hideTip();
      else if (!tipFor) clearTimeout(tipTimer);
    });
    document.addEventListener('focusin', (e) => {
      const el = e.target.closest && e.target.closest('[data-tip]');
      hideTip();
      if (el && el.matches(':focus-visible')) showTip(el);
    });
    ['pointerdown', 'keydown', 'focusout'].forEach(t => document.addEventListener(t, hideTip, true));
    addEventListener('scroll', hideTip, true);
  }

  /* ---------- hold Control to talk: Helios.holdCtrl(when, start, stop, cancel) -> off ----------
     a short delay so Ctrl+T / Ctrl+W chords never open the mic; any other key, a click or leaving the window cancels */
  H.holdCtrl = (when, start, stop, cancel = stop) => {
    let t = 0, held = false, control = null;
    const end = (done) => {
      clearTimeout(t); control = null;
      const started = held; held = false;
      if (started) done?.();
    };
    const chord = () => end(cancel);
    const kd = (e) => {
      if (e.key !== 'Control') return chord();
      if (e.repeat || control !== null || !when(e)) return;
      control = e.code;
      t = setTimeout(() => { if (when(e)) { held = true; start(); } }, 200);
    };
    const ku = (e) => { if (e.key === 'Control' && e.code === control) end(stop); };
    const pd = (e) => { if (e.ctrlKey) chord(); };
    document.addEventListener('keydown', kd); document.addEventListener('keyup', ku); document.addEventListener('pointerdown', pd, true); addEventListener('blur', chord);
    return () => { end(); document.removeEventListener('keydown', kd); document.removeEventListener('keyup', ku); document.removeEventListener('pointerdown', pd, true); removeEventListener('blur', chord); };
  };
  H.inPanel = () => { const p = $('#helios-panel'); return !!p && (p.contains(document.activeElement) || p.matches(':hover')); };

  /* ---------- toasts: Helios.toast(msg, {action: {label, run}, ms}) ---------- */
  H.toast = (msg, opts) => {
    const box = $('#toasts');
    if (!box) return;
    const sheet = ($('dialog.settings-dlg[open]') || $('#main-sheet')).getBoundingClientRect();
    box.style.left = (sheet.left + sheet.width / 2) + 'px';
    box.style.bottom = (innerHeight - sheet.bottom + 24) + 'px';
    const a = opts && opts.action;
    const t = document.createElement('div');
    /* A popover, inside the Settings modal while it is open, so toasts paint above it and stay clickable (everything outside
       a modal is inert). Other dialogs close right after their toast, so toasts never live in them. Re-showing moves it to the top. */
    const host = $('dialog.settings-dlg[open]:not([inert])') || document.body;
    if (box.parentNode !== host) host.append(box);
    if (box.popover) { if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); }
    t.className = 'toast liquid thick' + (a ? '' : ' solo');
    t.innerHTML = `<span class="toast-msg">${esc(msg)}</span>` + (a ? `<button type="button" class="btn btn-ghost sm">${esc(a.label)}</button>` : '');
    box.appendChild(t);
    while (box.children.length > 3) box.firstElementChild.remove();
    let left = opts && opts.ms || 5000, started = Date.now(), timer = 0;
    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      clearTimeout(timer);
      t.inert = true;
      if (H.motion) H.motion.exit(t, () => t.remove());
      else t.remove();
    };
    const arm = () => { started = Date.now(); timer = setTimeout(dismiss, left); };
    t.addEventListener('mouseenter', () => { clearTimeout(timer); left -= Date.now() - started; });
    t.addEventListener('mouseleave', () => { if (!dismissed) { left = Math.max(left, 1200); arm(); } });
    if (a) t.querySelector('button').addEventListener('click', () => { dismiss(); try { a.run && a.run(); } catch (e) { record(e.stack || e.message); } });
    arm();
    return { dismiss };
  };

  /* ---------- panel helpers (the panel part owns the real behaviour) ---------- */
  function closePanel(instant) {
    if (H.panel && H.panel.close) H.panel.close({ instant });
    else $('#app').classList.add('panel-hidden');
  }
  function togglePanel() {
    if (H.panel && H.panel.toggle) H.panel.toggle();
    else $('#app').classList.toggle('panel-hidden');
  }
  function syncChrome() {
    const app = $('#app'), hidden = app.classList.contains('panel-hidden');
    const pb = $('#tb-panel');
    pb.setAttribute('aria-pressed', String(!hidden));
    pb.setAttribute('aria-label', hidden ? 'Show Helios panel' : 'Hide Helios panel');
    const side = $('#side');
    const sideHidden = innerWidth < 820 ? !side.classList.contains('tree-open') : app.classList.contains('side-hidden');
    if (sideHidden && side.contains(document.activeElement)) $('#tb-side').focus({ preventScroll: true });
    side.inert = sideHidden;
    $('#panel-wrap').inert = hidden;
    const sb = $('#tb-side');
    sb.setAttribute('aria-pressed', String(!sideHidden));
    sb.setAttribute('aria-label', sideHidden ? 'Show sidebar' : 'Hide sidebar');
    const divider = $('#sidebar-divider');
    divider.setAttribute('aria-valuenow', sideHidden ? '0' : String(parseInt(app.style.getPropertyValue('--side-w'), 10) || 200));
    if (sideHidden) divider.setAttribute('aria-valuetext', 'Hidden');
    else divider.removeAttribute('aria-valuetext');
  }
  function setSidebarHidden(hidden, remember = true) {
    $('#app').classList.toggle('side-hidden', hidden);
    if (remember) try { localStorage.setItem('helios.sidebarHidden', hidden ? '1' : '0'); } catch (e) {}
  }
  function toggleSide() {
    if (innerWidth < 820) { $('#side').classList.toggle('tree-open'); return; }
    setSidebarHidden(!$('#app').classList.contains('side-hidden'));
  }
  function wireSidebarResize() {
    const app = $('#app'), side = $('#side'), divider = $('#sidebar-divider'), panel = $('#panel-wrap');
    const desktop = matchMedia('(min-width:820px)');
    const minWidth = 160, maxWidth = 440;
    let preferredWidth = 200, drag;
    try {
      const savedWidth = Number(localStorage.getItem('helios.sidebarWidth'));
      if (Number.isFinite(savedWidth) && savedWidth >= minWidth && savedWidth <= maxWidth) preferredWidth = savedWidth;
      setSidebarHidden(localStorage.getItem('helios.sidebarHidden') === '1', false);
    } catch (e) {}
    const hidden = () => app.classList.contains('side-hidden');
    const limit = () => Math.max(minWidth, Math.min(maxWidth,
      Math.floor(innerWidth - $('#rail').offsetWidth - (innerWidth >= 1100 ? panel.offsetWidth : 0) - 320)));
    function paint(width = preferredWidth) {
      const maximum = limit(), shown = Math.round(Math.max(minWidth, Math.min(maximum, width)));
      app.style.setProperty('--side-w', shown + 'px');
      divider.setAttribute('aria-valuemax', String(maximum));
      syncChrome();
      return shown;
    }
    function saveWidth(width) {
      preferredWidth = paint(width);
      try { localStorage.setItem('helios.sidebarWidth', String(preferredWidth)); } catch (e) {}
    }
    function finish(keep) {
      if (!drag) return;
      const {id, wasHidden, width, hide} = drag;
      drag = undefined;
      if (divider.hasPointerCapture(id)) divider.releasePointerCapture(id);
      setSidebarHidden(keep ? hide : wasHidden, keep);
      if (keep && !hide) saveWidth(width);
      else paint();
      app.classList.remove('sidebar-resizing');
    }
    divider.addEventListener('pointerdown', e => {
      if (!desktop.matches || !e.isPrimary || e.button !== 0 || drag) return;
      e.preventDefault();
      divider.focus({preventScroll:true});
      const wasHidden = hidden(), startWidth = wasHidden ? 0 : side.offsetWidth;
      drag = {id:e.pointerId, x:e.clientX, startWidth, wasHidden, width:startWidth, hide:wasHidden};
      divider.setPointerCapture(e.pointerId);
      app.classList.add('sidebar-resizing');
    });
    divider.addEventListener('pointermove', e => {
      if (drag?.id !== e.pointerId) return;
      drag.width = drag.startWidth + e.clientX - drag.x;
      drag.hide = drag.width < (drag.wasHidden ? 22 : minWidth - 24);
      setSidebarHidden(drag.hide, false);
      paint(drag.hide ? preferredWidth : drag.width);
    });
    divider.addEventListener('pointerup', e => { if (drag?.id === e.pointerId) finish(true); });
    divider.addEventListener('lostpointercapture', () => finish(false));
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !drag) return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    }, true);
    divider.addEventListener('keydown', e => {
      if (drag || !['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key)) return;
      e.preventDefault();
      const wasHidden = hidden();
      if (e.key === 'Enter' || e.key === 'Home') setSidebarHidden(e.key === 'Home' || !wasHidden);
      else if (e.key === 'End') { setSidebarHidden(false); saveWidth(limit()); }
      else if (wasHidden) { if (e.key === 'ArrowRight') setSidebarHidden(false); }
      else saveWidth(parseInt(app.style.getPropertyValue('--side-w'), 10) + (e.key === 'ArrowLeft' ? -16 : 16));
    });
    desktop.addEventListener('change', () => {
      finish(false);
      side.classList.remove('tree-open');
      paint();
    });
    addEventListener('resize', () => { if (!drag) paint(); });
    new ResizeObserver(() => { if (!drag && desktop.matches) paint(); }).observe(panel);
    paint();
  }

  /* ---------- dialogs ---------- */
  let dlgN = 0;
  /* onSubmit returns true to close, or an error message. It can return a promise. */
  function openDialog(opt) {
    const id = 'dlg-t' + (++dlgN);
    const d = document.createElement('dialog');
    d.className = 'dlg';
    d.setAttribute('aria-labelledby', id);
    d.innerHTML = `<form novalidate><h2 id="${id}">${esc(opt.title)}</h2>${opt.textHtml ? `<p class="dlg-text">${opt.textHtml}</p>` : opt.text ? `<p class="dlg-text">${esc(opt.text)}</p>` : ''}` +
      `<div class="dlg-fields">${opt.fields}</div><p class="field error dlg-error" role="alert" hidden></p>` +
      `<div class="dlg-foot"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">${esc(opt.submit)}</button></div></form>`;
    document.body.appendChild(d);
    if (H.motion) H.motion.dialog(d);
    const back = document.activeElement;
    const form = d.querySelector('form'), err = d.querySelector('.dlg-error');
    const submit = form.querySelector('[type=submit]'), cancel = form.querySelector('[data-cancel]');
    let saving = false;
    d.addEventListener('close', () => { d.remove(); if (back && back.isConnected && back.focus) back.focus(); });
    d.addEventListener('cancel', e => { if (saving) e.preventDefault(); });
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-cancel]')) { if (!saving) d.close(); return; }
      if (e.target === d) {
        const r = d.getBoundingClientRect();
        if (!saving && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close();
      }
      const pick = e.target.closest('[data-pick]');
      if (pick) {
        $$(`[data-pick="${pick.dataset.pick}"]`, d).forEach(b => b.setAttribute('aria-pressed', String(b === pick)));
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (saving) return;
      let res = opt.onSubmit(form, d);
      if (res?.then) {
        saving = submit.disabled = cancel.disabled = true;
        submit.textContent = 'Saving…';
        err.hidden = true;
        try { res = await res; }
        catch (error) { res = error.message; }
        finally {
          saving = submit.disabled = cancel.disabled = false;
          submit.textContent = opt.submit;
        }
      }
      if (res === true) { d.close(); return; }
      if (!res) return;   /* the form has already said why */
      err.textContent = res; err.hidden = false;
      const first = form.querySelector('input'); if (first) first.focus();
    });
    form.addEventListener('input', () => { err.hidden = true; });
    d.showModal();
    const first = d.querySelector('input'); if (first) first.focus();
    if (opt.init) opt.init(d);
    return d;
  }
  const val = (form, name) => (form.querySelector(`[name="${name}"]`) || {}).value || '';
  const picked = (d, group) => { const b = d.querySelector(`[data-pick="${group}"][aria-pressed="true"]`); return b ? b.dataset.value : ''; };
  const field = (label, name, ph, hint, value) => `<label class="field"><span>${label}</span><input class="input" name="${name}" autocomplete="off" placeholder="${esc(ph)}"${value ? ` value="${esc(value)}"` : ''}>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
  function uniqueId(sec, base) {
    const ids = new Set(); eachPage(sec, n => ids.add(n.id));
    let id = base, i = 2;
    while (ids.has(id)) id = base + '-' + i++;
    return id;
  }
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'new';

  const NEW_ICONS = ['folder', 'book', 'globe', 'plane', 'home', 'heart', 'users', 'wallet', 'activity', 'note', 'camera', 'map'];
  const STARTS = {
    blank: () => [{ id: 'home', label: 'Home', icon: 'note' }],
    people: () => [{ id: 'home', label: 'Overview', icon: 'grid' }, { id: 'people', label: 'People', icon: 'users' }, { id: 'notes', label: 'Notes', icon: 'note' }],
    money: () => [{ id: 'home', label: 'Overview', icon: 'grid' }, { id: 'accounts', label: 'Accounts', icon: 'wallet' }, { id: 'budget', label: 'Budget', icon: 'chart' }],
    projects: () => [{ id: 'home', label: 'Overview', icon: 'grid' }, { id: 'active', label: 'Active', icon: 'flag' }, { id: 'ideas', label: 'Ideas', icon: 'bolt' }]
  };

  function addSectionDialog() {
    openDialog({
      title: 'Add section',
      text: 'A section gets its own icon, page tree and folder in your vault. Fill it in yourself or let Helios set it up.',
      fields: field('Name', 'name', 'Travel, Reading, Car') +
        `<div class="field"><span class="field-label" id="dlg-ic-l">Icon</span><div class="icon-grid" role="group" aria-labelledby="dlg-ic-l">` +
        NEW_ICONS.map((n, i) => `<button type="button" data-pick="icon" data-value="${n}" aria-pressed="${i === 0}" aria-label="${n}">${icon(n)}</button>`).join('') +
        (H.live ? '' : `<button type="button" data-upload aria-label="Upload your own icon" data-tip="Upload your own">${icon('upload')}</button>` +
        `<input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif" hidden>`) + `</div></div>` +
        `<div class="field"><span class="field-label" id="dlg-st-l">Start from</span><div class="seg" role="group" aria-labelledby="dlg-st-l">` +
        [['blank', 'Blank'], ['people', 'People'], ['money', 'Money'], ['projects', 'Projects']].map(([v, l], i) =>
          `<button type="button" data-pick="start" data-value="${v}" aria-pressed="${i === 0}">${l}</button>`).join('') + `</div></div>`,
      submit: 'Add section',
      init(d) {
        /* an uploaded image becomes a named icon, so the rail, menus and tree draw it like any other */
        if (H.live) return;
        const file = d.querySelector('.icon-grid input[type=file]'), err = d.querySelector('.dlg-error');
        d.querySelector('[data-upload]').addEventListener('click', () => file.click());
        file.addEventListener('change', () => {
          const f = file.files[0]; file.value = '';
          if (!f) return;
          if (!/^image\//.test(f.type) || f.size > 512 * 1024) { err.textContent = 'Pick an image under 512 KB.'; err.hidden = false; return; }
          const r = new FileReader();
          r.onload = () => {
            const name = 'up-' + (++dlgN);
            PATHS[name] = `<image href="${esc(r.result)}" x="2" y="2" width="20" height="20" preserveAspectRatio="xMidYMid meet"/>`;
            const b = document.createElement('button');
            b.type = 'button'; b.dataset.pick = 'icon'; b.dataset.value = name; b.setAttribute('aria-label', f.name); b.innerHTML = icon(name);
            d.querySelector('[data-upload]').before(b);
            b.click();
          };
          r.readAsDataURL(f);
        });
      },
      onSubmit(form, d) {
        const name = val(form, 'name').trim();
        if (!name) return 'Give the section a name.';
        if (H.sections.some(s => s.label.toLowerCase() === name.toLowerCase())) return `You already have a section called ${name}.`;
        let id = 'u-' + slug(name), i = 2;
        while (section(id)) id = 'u-' + slug(name) + '-' + i++;
        const tree = STARTS[picked(d, 'start') || 'blank']();
        if (H.live) return H.spaces.create('section', name, picked(d, 'icon') || 'folder', tree.map(({ label, icon }) => ({ label, icon })));
        tree.forEach(n => { n.isNew = true; });
        H.sections.push({ id, label: name, icon: picked(d, 'icon') || 'folder', def: 'home', tree, user: true });
        buildSwitcher();
        H.navigate(id, 'home');
        H.toast(`Added ${name} to your sections`);
        return true;
      }
    });
  }

  function addPillarDialog() {
    const sec = section('pillars');
    openDialog({
      title: 'Add pillar',
      text: 'Each pillar gets a folder in your vault.',
      fields: field('Name', 'name', 'Creative, Faith, Learning') +
        field('Pages (optional)', 'areas', 'Writing, Photography', 'Separate page names with commas.'),
      submit: 'Add pillar',
      onSubmit(form) {
        const name = val(form, 'name').trim();
        if (!name) return 'Give the pillar a name.';
        const areas = val(form, 'areas').split(',').map(s => s.trim()).filter(Boolean);
        if (H.live) return H.spaces.create('pillar', name, 'pillars', areas.map(label => ({ label })));
        const id = uniqueId(sec, slug(name));
        const node = { id, label: name, icon: 'pillars', isNew: true, kids: areas.map(a => ({ id: id + ':' + a, label: a, isNew: true })) };
        const at = sec.tree.findIndex(n => n.add);
        sec.tree.splice(at < 0 ? sec.tree.length : at, 0, node);
        H.navigate('pillars', id);
        if (H.current.section === 'pillars') buildTree(false);
        H.toast(`Added ${name} to Pillars`);
        return true;
      }
    });
  }

  function addProjectDialog() {
    const sec = section('projects');
    openDialog({
      title: 'Add project',
      text: 'A project gets a page, a folder in your vault and a spot in Agent city when you give it agents.',
      fields: field('Name', 'name', 'Race-day nutrition guide') + field('What it is', 'desc', 'One line, so Helios knows what to help with', 'Optional.'),
      submit: 'Add project',
      onSubmit(form) {
        const name = val(form, 'name').trim();
        if (!name) return 'Give the project a name.';
        if (H.live) {   /* the brain makes Projects/<Name>/Project.md; the sidebar and page follow from the projects collection */
          H.call('POST', '/api/projects', Object.assign({ name }, val(form, 'desc').trim() ? { line: val(form, 'desc').trim() } : {}))
            .then(p => { H.toast(`Added ${p.name} to Projects`); H.navigate('projects', p.id); }, e => H.toast(e.message));
          return true;
        }
        const id = uniqueId(sec, 'p-' + slug(name));
        let active = sec.tree.find(n => n.group && n.label === 'Active');
        if (!active) { active = { group: true, label: 'Active', items: [] }; sec.tree.unshift(active); }
        active.items.push({ id, label: name, icon: 'folder', kind: 'project', isNew: true, desc: val(form, 'desc').trim() });
        if(H.data)H.data.replace('projects',[...H.data.list('projects'),{id,name,icon:'folder',status:['Planning','sched'],line:val(form,'desc').trim(),ctx:name,next:'Set the first milestone',steps:[],notes:[],files:[]}],'user');
        H.navigate('projects', id);
        if (H.current.section === 'projects') buildTree(false);
        H.toast(`Added ${name} to Projects`);
        return true;
      }
    });
  }
  H.dialogs = { addSection: addSectionDialog, addPillar: addPillarDialog, addProject: addProjectDialog };
  H.openDialog = openDialog; H.dialogField = field; H.buildSwitcher = buildSwitcher;   /* sections build their own dialogs on the shell's (Agent city's New agent) */
  H.buildTree = buildTree;   /* after a section adds a page to its own tree */

  /* ---------- generic vault-folder view (new or unbuilt pages) ---------- */
  const SUGGEST = {
    pillars: ['A weekly check-in for {x}', 'Goals for the rest of 2026', 'People and threads to keep up with'],
    projects: ['Goals and first milestones', 'A task list for this week', 'Links, files and research'],
    briefing: ['A summary of this period', 'Wins and open loops', 'What to carry into next week'],
    agents: ['A list of the agents here', 'Today’s handoffs', 'A schedule for each agent'],
    command: ['A short overview of {x}', 'Related notes from the vault', 'A checklist to get started'],
    connectors: ['What each account shares with Helios', 'When each account last synced', 'Accounts worth linking next'],
    plugins: ['What each tool has installed', 'Settings that differ between tools', 'A checklist to sync them']
  };
  function noteKey(ctx) { return ctx.section + '/' + ctx.page; }
  const GENERIC = {
    live: true,   /* vault notes in this folder (H.data notes) */
    render(ctx) {
      const sec = section(ctx.section);
      const label = esc(ctx.label);
      const isNew = (ctx.node && ctx.node.isNew) || sec.user;
      const crumbs = ['Helios vault', sec.label, ctx.parent && ctx.parent.label, ctx.node || !ctx.sub ? ctx.label : ctx.sub]
        .filter((x, i, a) => x && a.indexOf(x) === i);
      const notes = H.data ? H.data.list('notes').filter(n=>n.folder===noteKey(ctx)) : (H.state.gvNotes && H.state.gvNotes[noteKey(ctx)]) || [];
      const desc = ctx.node && ctx.node.desc ? esc(ctx.node.desc)
        : isNew ? `New in ${esc(sec.label)}. Add notes here, or let Helios lay it out from what is already in your vault.`
        : `This folder in your vault doesn’t have its own view yet.`;
      const sugg = (SUGGEST[ctx.section] || SUGGEST.command).map(s => s.replace('{x}', ctx.label));

      const count = notes.length ? notes.length + (notes.length === 1 ? ' note' : ' notes') : 'Empty';
      const noteBody = notes.length
        ? `<div class="rows">` + notes.map((n, i) =>
          `<div class="row" tabindex="0"${H.live ? ` data-gv="open" data-note-id="${esc(n.id)}"` : ''}${ai(`Note in ${ctx.label}: ${n.title}`, 'note')}><span class="row-lead gv-ic">${icon('note', 's16')}</span>` +
          `<div class="row-main"><div class="row-title">${esc(n.title)}</div><div class="row-meta">${H.live ? '' : 'Created '}${esc(n.when)}</div></div>` +
          `<div class="row-trail">${h.button('', { variant: 'icon', size: 'sm', icon: 'trash', cls: 'on-hover', attrs: `data-gv="del" data-note-id="${esc(n.id)}" aria-label="Delete ${esc(n.title)}"` })}</div></div>`
        ).join('') + `</div>`
        : '';
      const acts = h.button('New note', { variant: 'primary', size: notes.length ? 'sm' : '', icon: 'plus', attrs: 'data-gv="note"' }) +
        h.button('Ask Helios to set this up', { variant: 'ai', size: notes.length ? 'sm' : '', attrs: 'data-gv="setup"' });
      /* empty: direction plus the actions in the body; with notes: the actions move up into the header */
      const folder = h.panel('Notes', count, noteBody || h.empty(`Notes you add here land in this folder. Helios can also lay it out for you from related notes, people, events and links already in your vault.`, acts), {
        status: notes.length ? 'ok' : 'off', ai: `${ctx.label} folder\n${sec.label}, ${notes.length ? count.toLowerCase() : 'no notes yet'}`, kind: 'note',
        head: notes.length ? acts : ''
      });

      const side = h.panel('Folder', isNew ? 'Created today' : '', `<div class="gv-path">${crumbs.map((c, i) => i === crumbs.length - 1 ? `<b>${esc(c)}</b>` : `<span>${esc(c)}</span>`).join(icon('chevron-right', 's12 gv-sep'))}</div>`, { status: 'none' }) +
        h.panel('Helios could start with', '', `<div class="rows">` + sugg.map(s =>
          `<button type="button" class="row click" data-gv="suggest" data-text="${esc(s)}"${ai(`Suggested start for ${ctx.label}: ${s}`, 'note')}>` +
          `<span class="row-main"><span class="row-title">${esc(s)}</span></span><span class="row-lead">${icon('chevron-right', 's16')}</span></button>`
        ).join('') + `</div>`, { status: 'none' });

      return h.pageHead(label, desc, H.live ? H.spaces.actions(ctx) : '') +
        `<div class="gv"><div class="gv-main">${folder}</div><aside class="gv-side">${side}</aside></div>`;
    },
    mount(el, ctx) {
      const onClick = (e) => {
        const b = e.target.closest('[data-gv]');
        if (!b) return;
        const kind = b.dataset.gv, key = noteKey(ctx);
        if (H.live) {
          const n = H.data.list('notes').find(x => x.id === b.dataset.noteId);
          if (kind === 'note') { H.spaces.note(key); return; }
          if (kind === 'open' && n) { H.spaces.note(key, n); return; }
          if (kind === 'del' && n) { e.stopPropagation(); H.spaces.delNote(n); return; }
          if (H.spaces.act(kind, ctx)) return;
        }
        const store = H.state.gvNotes || (H.state.gvNotes = {});
        const list = store[key] || (store[key] = []);
        if (kind === 'note') {
          const id = 'note-' + crypto.randomUUID();
          list.unshift({ id, folder: key, title: `Untitled note ${list.length + 1}`, when: 'just now', createdAt:new Date().toISOString(), updatedAt:new Date().toISOString(), provenance:{kind:'user',ref:key} });
          H.data.touch('notes');
          H.rerender();
          H.toast(`Created a note in ${ctx.label}`, { action: { label: 'Undo', run: () => { const i = list.findIndex(n => n.id === id); if (i >= 0) list.splice(i, 1); H.data.touch('notes'); H.rerender(); } } });
        } else if (kind === 'del') {
          const source = list.some(n=>n.id===b.dataset.noteId) ? list : H.data.stored('notes');
          const at=source.findIndex(n=>n.id===b.dataset.noteId);if(at<0)return;
          const [gone] = source.splice(at, 1);
          H.rerender();
          H.toast(`Deleted ${gone.title}`, { action: { label: 'Undo', run: () => { source.splice(at, 0, gone); H.rerender(); } } });
        } else {
          const what = kind === 'setup'
            ? `Setting up ${ctx.label}. I’ll pull related notes, people and dates from your vault into this folder and suggest a layout you can edit.`
            : `Drafting ${b.dataset.text.charAt(0).toLowerCase() + b.dataset.text.slice(1)} in ${ctx.label}. I’ll drop it in the folder when it’s ready.`;
          if (H.panel && H.panel.open && !H.panel.isOpen()) H.panel.open();
          if (H.say) H.say(what, { context: `${ctx.sectionLabel}: ${ctx.label}` });
          else H.toast(what);
        }
      };
      el.addEventListener('click', onClick);
      return () => el.removeEventListener('click', onClick);
    }
  };

  /* ---------- wiring ---------- */
  function wire() {
    const app = $('#app'), side = $('#side');
    $$('[data-icon]').forEach(el => { el.outerHTML = icon(el.dataset.icon); });
    $$('#side-foot .gauge').forEach(g => { const s = g.querySelector('svg'); if (s) s.innerHTML = gaugeSvg(+g.dataset.frac || 0, true); });

    const rail = $('#rail');
    const menu = (anchor, items, pick) => H.popMenu ? H.popMenu(anchor, items, pick) : null;
    rail.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.add) { addSectionDialog(); return; }
      if (b.id === 'rail-sync') { H.conn.sync(); return; }
      if (b.id === 'rail-usage') { H.navigate('command', 'usage'); return; }
      if (b.id === 'rail-me') {
        const T = window.HeliosTheme, now = T.get() === 'auto' ? `Auto, ${T.NAMES[T.resolved()]} now` : T.NAMES[T.get()];
        menu(b, [{ label: 'Settings', icon: 'settings' }, { label: 'Theme', icon: 'moon', sub: now }, { label: 'Sign out', icon: 'user', disabled: !H.live || !!window.heliosDesktop }], (it) => {
          if (it.label !== 'Theme') { if (it.label === 'Settings') H.openSettings(); else if (it.label === 'Sign out') H.signOut(); return; }
          /* the themes, as a second menu on the same button */
          menu(b, T.options
            .map(([id, sub]) => ({ id, label: T.NAMES[id], sub, checked: T.get() === id })), (t) => {
            T.set(t.id);
            H.toast(t.id === 'auto' ? `Theme follows the clock: ${T.NAMES[T.resolved()]} now` : `Switched to ${t.label}`);
          });
        });
        return;
      }
      const same = b.dataset.sec === H.current.section;
      if (innerWidth < 820) side.classList.toggle('tree-open', same ? !side.classList.contains('tree-open') : true);
      if (!same) H.navigate(b.dataset.sec);
    });
    $('#side-head').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.id === 'side-title') {
        menu(b, H.sections.filter(s => !s.hidden).map(s => ({ label: s.label, icon: s.icon, id: s.id, checked: s.id === H.current.section })), (it) => H.navigate(it.id));
      } else if (b.id === 'side-bell') {
        H.navigate('command', 'inbox');
      } else if (b.id === 'side-search') openFind();
    });
    const find = $('#side-find');
    find.addEventListener('input', () => filterTree(find.value));
    find.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeFind(); $('#side-search').focus(); }
      else if (e.key === 'Enter') {
        const hit = $('#tree .t-row[data-page]:not(.miss)');
        if (hit) { location.hash = hit.getAttribute('href'); closeFind(); }
      }
    });
    find.addEventListener('blur', () => { if (!find.value) closeFind(); });
    $('#tree').addEventListener('dragstart', e => {
      const row = e.target.closest('[data-project-chat-drag]');
      if (!row || !e.dataTransfer) return;
      H.draggedProjectChat = row.dataset.page;
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.clearData();
      e.dataTransfer.setData('application/x-helios-project-chat', row.dataset.page);
    });
    $('#tree').addEventListener('dragend', () => { H.draggedProjectChat = ''; });
    $('#tree').addEventListener('click', (e) => {
      if (e.target.closest('[data-favorite-current]')) { H.favorites?.toggle(); return; }
      const fold = e.target.closest('.tree-ghead, .t-toggle');
      if (fold) { setOpen(fold, fold.getAttribute('aria-expanded') !== 'true'); return; }
      const add = e.target.closest('[data-add]');
      if (add) { const k = add.dataset.add; if (H.addRows[k]) H.addRows[k](); else if (k === 'page') H.spaces.addPage(); else (k === 'pillar' ? addPillarDialog : addProjectDialog)(); return; }
      if (e.target.closest('.t-row')) side.classList.remove('tree-open');
    });
    document.addEventListener('click', (e) => {
      if (side.classList.contains('tree-open') && !side.contains(e.target) && !rail.contains(e.target) && !e.target.closest('.menu,#tb-side')) side.classList.remove('tree-open');
      if (e.target.closest('[data-retry-section]')) route();
      if (e.target.closest('[data-reload]')) H.rerender();
    });
    $('#tb-side').addEventListener('click', toggleSide);
    wireSidebarResize();
    $('#tb-panel').addEventListener('click', togglePanel);
    $('#tb-back').addEventListener('click', () => history.back());
    $('#tb-fwd').addEventListener('click', () => history.forward());
    $('#scrim').addEventListener('click', () => closePanel(false));
    new MutationObserver(syncChrome).observe(app, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(syncChrome).observe(side, { attributes: true, attributeFilter: ['class'] });
    matchMedia('(max-width:819px)').addEventListener('change', syncChrome);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && side.classList.contains('tree-open')) { side.classList.remove('tree-open'); return; }
    });
    wireTips();
  }

  /* ---------- start ---------- */
  H.start = () => {
    try {
      wire();
      buildSwitcher();
      H.emit('start');
      if (innerWidth < 1100) closePanel(true);   // the panel is an overlay drawer at this width
      syncChrome();
      addEventListener('hashchange', route);
      route();
    } catch (e) { record('Helios start failed: ' + (e.stack || e.message)); }
  };
})();
