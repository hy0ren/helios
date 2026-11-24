# Helios UI primitives

Vanilla JavaScript template helpers and CSS.

```js
H.h = {
    esc,
    ai,
    icon,
    pageHead(title, sub, actionsHtml) {
      return `<header class="page-head"><div class="page-head-text"><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>` +
        (actionsHtml ? `<div class="actions">${actionsHtml}</div>` : '') + `</header>`;
    },
    /* A display (MFD). opts: status ok|run|you|warn|off|none (title dot; 'you' also adds the ember border),
       cls, ai, kind (data-ai-kind), actions (data-ai-actions), bare (no surface), head (HTML at the head's right), id, foot (HTML footer line) */
    panel(title, meta, bodyHtml, opts) {
      const o = opts || {};
      const st = o.status || 'ok';
      const cls = ['mfd', o.bare ? 'bare' : '', st === 'you' ? 'attn' : '', o.cls || ''].filter(Boolean).join(' ');
      const tone = st === 'you' ? ' ember' : '';
      const head = (title || meta || o.head) ? `<header class="mfd-head">${title ? `<h3>${title}</h3>` : '<span></span>'}${meta ? `<span class="ro${tone}">${meta}</span>` : ''}${o.head ? `<div class="mfd-actions">${o.head}</div>` : ''}</header>` : '';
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
      const askMark = (o.variant === 'ai' || o.variant === 'arc') && (!o.icon || o.icon === 'reticle' || o.icon === 'sparkle');
      const ic = askMark ? '' : o.icon;
      return `<button type="button" class="${cls}"${o.attrs ? ' ' + o.attrs : ''}>${o.glyph || askMark ? '<span class="glyph" aria-hidden="true"></span>' : ''}${ic ? icon(ic) : ''}${label || ''}</button>`;
    },
    avatar(initials, tone, size) {
      return `<span class="avatar${tone ? ' ' + tone : ''}${size ? ' ' + size : ''}" aria-hidden="true">${esc(initials)}</span>`;
    },
    /* inline entity (reads as underlined text, right-clickable). opts: ai, kind, attrs */
    token(label, opts) {
      const o = opts || {};
      return `<span class="token" tabindex="0" role="button"${ai(o.ai || label, o.kind)}${o.attrs ? ' ' + o.attrs : ''}>${label}</span>`;
    },
    /* sparkline with a dashed baseline at the reference value (the first point, e.g. previous close); end dot green or red */
    spark(seed, up, w, h) {
      w = w || 56; h = h || 22; if (up === undefined) up = true;
      const r = rng(seed), n = 24, vals = [];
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
      return h.pageHead(title, '', actionsHtml) + `<div class="sk-page" role="status" aria-busy="true"><span class="sr-only">Loading ${title}</span>` +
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
    delta(pct, digits, suffix) {
      const d = digits == null ? 2 : digits, v = Number(pct) || 0;
      const dir = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
      const txt = (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + (suffix == null ? '%' : suffix);
      return `<span class="delta ${dir}">${txt}</span>`;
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
  
```
