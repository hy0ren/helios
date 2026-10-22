# Helios design system for section authors (Flight deck)

Read this with `style/FLIGHTDECK.md` (the approved direction) and `style/flightdeck.html` (the approved Command center screen). The shell already implements everything below. `DIRECTION.md` describes the rejected v2 look and is superseded. Ignore it.

Your files are `sections/<unit>.css` and `sections/<unit>.js`. Never edit `shell.html` or `shell/*`. Build with `python3 assemble.py --only <unit>`. Verify with `bash check.sh dist/helios.html '#/<section>/<page>'` (it must print OK) and `bash shot.sh dist/helios.html '#/<section>/<page>' shots/x.png [w] [h]`.

## 1. The rules that matter on every page

**Feel.** It should read as a glass-cockpit display, flat and very dark, with high contrast, confident type and data first. One bold element per screen at most. On Command center > Overview that element is the orb. Everything else stays quiet.

**Never.** Gradients (only the orb renderer has them), glow, neon, drop shadows on displays, blur or glass, tinted capsule badges, gradient pill buttons, sparkle icons, chat bubbles, chamfered or square-cut corners, hard brutalist boxes, scanlines, glitch, decorative grids, fake coordinates, monospace data labels, ALL CAPS or tracked-out eyebrows, "→" on buttons, middle-dot meta strings (`A · B`), lorem ipsum, or any name for the assistant other than Helios.

### Colour means something

| Colour | Token | Means | Use it for |
|---|---|---|---|
| Neutrals | `--void` `--bezel` `--display` `--raised` `--ink*` | Everything else (about 90% of the screen) | Surfaces and text |
| Ember | `--ember` `#FF8A1F`, `--ember-hi` `#FFB15C` | **Helios and you** | Things that need Daniel's action, the primary button, Helios speaking, "ask Helios" actions, the lock-on |
| Arc | `--arc` `#3FA9FF`, `--arc-hi` `#8CCBFF` | **The machine** | Running jobs, progress, gauges, telemetry, Helios listening, focus rings, links |
| Go | `--go` `#3DDC97` | Nominal | Online dots, market up, a "done" or "on track" dot |
| Stop | `--stop` `#FF5C5C` | Warning | Redlines, market down, failures, overdue. Never fill a whole display red |

Proportions are about 6% arc, 3% ember and 1% go/stop. **At most two ember-filled buttons are visible per screen**; demote the rest to secondary.

### Status hierarchy (every display says its level)

| Level | Treatment | How |
|---|---|---|
| Nominal | Green title dot, flat display, no border | `h.panel(t, m, b)`, the default `status:'ok'` |
| In progress | Arc title dot, arc fill on progress or gauges, arc-hi readout | `status:'run'` |
| Needs you | Ember dot, ember readout (`2 waiting`), ember-tinted border (the only bordered display), one ember primary button | `status:'you'` |
| Warning | Stop dot, `--stop` text or a redline | `status:'warn'` |
| Idle or empty | Hollow dot | `status:'off'` |
| No dot | Utility displays (folder path, a list of links) | `status:'none'` |

Time-critical items (the next event within 15 minutes) set their time in `--ember-hi` and add a short ember phrase: `.ev.next` with `<em>in 8 min</em>`.

### Type roles

Use only two families. **Barlow** (400/500/600, `--ui`) sets all UI text. **Barlow Semi Condensed** (`--num`, via `.num`) sets every numeral: clocks, prices, times, percentages and counts, always tabular. Use sentence case everywhere.

| Size | Role | Class or helper |
|---|---|---|
| 34px/600 | Page title or greeting, clock | `h.pageHead` h1, `.t-2xl` |
| 24px/600 num | Primary readout (job %, counters) | `h.stat`, `.t-xl`, `.pl .pct` |
| 18px | Status line under the title, live caption, event times, market values, gauge values | `.page-head .sub`, `.t-lg`, `.ev time`, `.mk .n b` |
| 15px | Body and rows | default, `.t-md`, `.t-body` (68ch max) |
| 14px/600 | Display titles. Keep them small so values carry the hierarchy | `.mfd-head h3`, `.t-title` |
| 13px | Meta, readouts, buttons (600) | `.t-sm`, `.t-meta`, `.ro`, `.btn` |
| 12px | Units, instrument labels, timestamps | `.t-xs` |

Names, times and short phrases that must not split get `.nw` (`<span class="nw">Dr. Ana Reyes</span>`). `--ink-3` is for labels and placeholders, never body copy.

### Shape, surface and line

- **Radii**: controls 8px (`--r-ctl`); displays, menus, dialogs and mini chat 12px (`--r-display`); dots, avatars and the mic are fully round. Nothing is square-cut.
- **Surfaces**: `--void` canvas, then `.mfd` displays on `--display`, then `--raised` for selected rows, secondary buttons and menus. Don't nest displays. Inside a display, separate rows with 1px `--line` dividers, never with cards.
- **Lines**: 1px borders and dividers. Primary data strokes (gauge fill, progress) are 3–6px with round caps. Instrument ticks are 0.8–1.4px in `--tick` or `--tick-hi`.
- **Shadow**: only floating layers (menus, mini chat, dialogs, toasts) carry `--shadow-float`.

### Precision-instrument seasoning: where and how much

Use it only where the thing really is a measurement, and **at most one device per display**:

1. The calibrated ring around the big orb (Command center Overview only).
2. Arc gauges for capacity: `h.gauge`.
3. Step ticks on job progress: `h.progress`.
4. Segment strips for counts of discrete things: `h.strip`.
5. Sparklines with a dashed baseline at the reference value: `h.spark`.
6. The lock-on reticle (the shell owns it).

Annotations must be real values. A page with no measurements gets no seasoning.

### Motion

- Only the orbs (and the overview ring) move continuously. Nothing animates on page load; no fade-and-slide entrances, no hover animations on cards.
- Motion that answers an action is fine: opening, expanding, confirming, a caption typing at 45–70ms per two characters.
- `prefers-reduced-motion`: the shell cuts all CSS animations and transitions to 1ms and the orbs redraw at 8fps only while listening or speaking. If your JS animates (typing, counters, timers), check `matchMedia('(prefers-reduced-motion: reduce)').matches` and render the final state at once.

### Copy

- Buttons say exactly what happens: "Review", "Approve", "Draft a message", "Add account". The resulting toast reuses the verb ("Added Ally HYSA").
- Empty states give direction plus the action that fixes it (`h.empty`). Never a mood line or illustration.
- Keep meta short enough to sit beside its button ("From Recruiter"). Join with a comma or put it on a second line, never with a middle dot.
- Sample data is marked once, in the title bar. Don't mark it again on your page.

## 2. Page anatomy and scoping

The shell renders your view inside `#main-scroll` (an inline-size container named `main`), wrapped in

```html
<div class="page sec-<sectionId> view-<root>"> …your html… </div>
```

Here `root` is the page id before `:` with every run of non-alphanumerics turned into `-`: `social:Friendship` becomes `view-social`, `p-clothing` becomes `view-p-clothing`, and `day-1019` becomes `view-day-1019`.

**Every selector in your CSS starts with `.sec-<id>` or `.view-<root>`.** To be safe, use both: `.sec-command.view-overview .clock {…}`. Never restyle a shell class globally. Scoped overrides are fine (`.sec-agents .mfd {…}`). For responsive layout inside the canvas, prefer `@container main (max-width: …px)` over media queries. The canvas is about 936px wide at 1440 and 824px at 1280 with the panel open, and 1200px or more with it hidden.

Start a page with `h.pageHead(title, statusLine, actions)`. Then lay out displays with `.cols`, `.stack` or your own scoped grid. `.page` already pads 22px 24px (16px at 1360 or less).

## 3. Component reference (shared CSS classes)

### Display (the one surface)

```html
<section class="mfd" data-s="ok|run|you|warn|off|none">
  <header class="mfd-head"><h3>Today</h3><span class="ro">3 events</span><div class="mfd-actions">…buttons…</div></header>
  …body…
  <div class="mfd-foot">Next run: <b>Herald at 5:30 AM</b> tomorrow</div>
</section>
```

`data-s` colours the title dot. `.mfd.attn` adds the ember border (`h.panel` sets it for `you`). `.mfd.bare` drops the surface and padding. `.ro.ember` and `.ro.arc` colour the readout. `.mfd-foot` is a quiet line pinned to the bottom with a divider. `.mfd` is a flex column, so a child with `flex:1` takes the leftover height.

### Items, events, markets, rows, table

```html
<!-- item: title, meta, optional action line -->
<div class="item" tabindex="0" data-ai="…" data-ai-kind="job">
  <div class="t">Send 3 internship applications</div>
  <div class="act"><span class="s">From Recruiter</span><button class="btn btn-primary sm" type="button">Review</button></div>
</div>

<!-- event (Today): 48px time column; .next = within 15 min -->
<div class="ev next" tabindex="0" data-ai="Research sync with Dr. Ana Reyes" data-ai-kind="event">
  <time>10:00</time><div><div class="t">Research sync with <span class="nw">Dr. Ana Reyes</span></div><div class="s">Lab 214, <em>in 8 min</em></div></div>
</div>

<!-- market or metric: name over 18px value, delta, 56px sparkline -->
<div class="mk" tabindex="0" data-ai="S&amp;P 500, 6,812.40, up 0.42% at the Oct 19 close" data-ai-kind="metric">
  <div class="n">S&amp;P 500<b>6,812.40</b></div>${h.delta(0.42)}${h.spark('sp500', true)}
</div>

<!-- clickable rows: 44px, hover fill, dividers between -->
<div class="rows">
  <a class="row" href="#/pillars/social%3AFriendship" data-ai="Marcus Lee" data-ai-kind="person">
    <span class="row-lead">${h.avatar('ML')}</span>
    <span class="row-main"><span class="row-title">Marcus Lee</span><span class="row-meta">Birthday Friday</span></span>
    <span class="row-trail">${h.pill('Needs you', 'need')}</span>
  </a>
</div>

<table class="table"><thead><tr><th>Account</th><th class="r">Balance</th></tr></thead>
  <tbody><tr tabindex="0" data-ai="Chase Sapphire Preferred ••4412" data-ai-kind="account">
    <td>Chase Sapphire Preferred<span class="mask">••4412</span></td><td class="r">${h.money(1284.17)}</td></tr></tbody></table>
```

- `.item`: divided by a 1px line, no divider on the first item. Inside it, `.t` is a 500 title and `.s` is 13px meta. `.act` puts the meta and a button on one line.
- `.rows > .row`: `a`, `button`, `.row.click` or `.row[data-open]` get the hover fill. Children are `.row-lead`, `.row-main` (holding `.row-title` and `.row-meta`, both ellipsized) and `.row-trail` (numeric face). `.on-hover` children appear on hover or focus.
- `table.table`: sticky 13px header, 40px rows. Right-align numbers with `.r` or `.num`. Use `.mask` for card digits.

### Controls

```html
<button class="btn btn-primary" type="button">Approve</button>     <!-- ember fill: one or two per screen -->
<button class="btn" type="button">Open briefing</button>           <!-- secondary (default) -->
<button class="btn btn-arc" type="button">Ask Helios to plan it</button>  <!-- ember outline: "ask Helios" actions -->
<button class="btn btn-ghost" type="button">Cancel</button>
<button class="btn btn-danger" type="button">Remove</button>
<button class="btn btn-icon" type="button" aria-label="More">${Helios.icon('more')}</button>
<!-- sizes: .sm (28px), default 32px, .lg (40px) -->
<div class="seg" role="group"><button type="button" aria-pressed="true">Week</button><button type="button" aria-pressed="false">Month</button></div>
<div class="chips"><button class="chip" type="button" aria-pressed="true">All <span class="count">12</span></button></div>
<label class="field"><span>Name</span><input class="input" placeholder="Travel, Reading"><span class="hint">Optional.</span></label>
<span class="kbd">⌘</span><span class="kbd">K</span>
```

Heights line up: `.btn.sm` and the tab strip are 28px, `.btn`, `.chip` and `.seg` (outer) are 32px, `.input` is 36px and `.btn.lg` 40px. Buttons nudge down 1px while pressed; disabled controls dim to 45% and ignore hover. The shell does not toggle `aria-pressed` on `.seg` or `.chip` buttons. Do that in your `mount`. `.field .error` is a 13px stop-coloured message. `textarea.input` grows from 76px.

### Status, people, inline entities

- `.dot`: a 7px dot. Tones are `.ok`/`.go` (green), `.run`/`.live` (arc), `.need` (ember), `.warn`/`.bad` (stop) and `.off` (hollow).
- `.pill`: a dot plus a word, with no fill. Tones are none (nominal, green), `.run`, `.need`, `.done`, `.block`/`.warn`, `.sched` (hollow, dim) and `.tag` (an outlined 22px label for categories like "Pace Club", with no dot).
- `.avatar`: a 28px outlined circle with initials. `.avatar.ember` and `.avatar.arc` tint it; `.avatar.xs` is 18px and `.avatar.lg` is 40px.
- `.token`: an inline entity that reads as underlined text and is right-clickable.

### Instruments

- `.pl`: a progress line holding `.prog` (a 6px track; `i` is the arc fill, `.ticks > b` are step ticks), then `.pct` (24px arc-hi) and `.pmeta`. `.pl.sm` makes `.pct` 18px.
- `.gauge`: a 270° capacity gauge with `svg`, then `.v` (value, with `small` for the unit) and `.l` (label).
- `.strip > i`: 14px segments. `.w` is working (arc), `.q` is waiting on you (ember), `.x` is failed (stop) and a bare `i` is idle (outlined).
- `svg.spark`: a sparkline.

Build all of these with the helpers in section 4, not by hand.

### Readouts, empty states, layout, transcript

- `.stat` holds `.stat-value` (24px num), `.stat-label` and `.stat-sub`. `.stat.run` and `.stat.need` colour the value; `.stat.lg` makes it 34px.
- `.empty` holds a `p` (direction) and `.acts` (buttons).
- `.stack` is a flex column with `--gap`. `.hstack` is a centred row with a 12px gap. `.deck` is a grid with `--gap` and no columns, so set `grid-template-columns` in your scoped CSS. `.cols.cols-2|3|4` is an equal-column grid (use both classes). 3 and 4 columns become 2 when the canvas is 760px or narrower, and everything becomes 1 at 560px or narrower. `.span-2` and `.span-all` span columns.
- Text helpers: `.t-2xl .t-xl .t-lg .t-md .t-sm .t-xs .t-title .t-body .t-meta .num .muted .faint .ember .arc .up .down .nw .cents`, plus `.delta.up|down|flat` and `code`.
- Composer context: an attached item shows as a full-width chip above the composer text (`#hp-ctx`), never squeezed into the button row.
- Transcript (any conversation on a page): a `.day` divider, then `.entry.ai` or `.entry.me`, each holding `.who` (`<b>Helios</b><span>9:41 AM</span>`) and `p`. Use `ul > li > b` for counted lists and `.acts` for secondary buttons. `.task-card` is a job card inside a transcript, holding `.tc-title`, `.tc-meta` and `h.progress(…, {size:'sm'})`. Never use bubbles.
- `.sr-only` hides text visually but keeps it for screen readers.

## 4. `Helios.h` helpers (all return HTML strings)

Pass any text that did not come from you through `h.esc`. Every helper below is implemented in `shell/10-core.js`.

| Signature | Output |
|---|---|
| `esc(str)` | HTML-escaped string |
| `ai(desc, kind?, actions?)` | Attribute string with a leading space: ` data-ai="…" data-ai-kind="…" data-ai-actions="A\|B"` (`actions` may be an array). Returns `''` when `desc` is empty |
| `icon(name, cls?)` | `<svg class="ic [cls]">`. 18px, stroke 1.5, `currentColor`. Size classes are `s14`, `s16` and `s20` |
| `pageHead(title, sub?, actionsHtml?)` | `<header class="page-head">` with an h1 (34px; 30px at 1360 or less), `p.sub` (18px status line, balanced, 62ch max) and `.actions` on the right. `title` is not escaped |
| `panel(title, meta?, bodyHtml?, opts?)` | `<section class="mfd" data-s="ok">` with `.mfd-head` (`h3` plus `.ro` meta) and the body. opts: `status` (`ok` default, `run`, `you` (adds `.attn` and an ember readout), `warn`, `off`, `none`); `head` (HTML in `.mfd-actions`); `foot` (HTML in `.mfd-foot`); `bare`; `cls`; `id`; `ai`, `kind` and `actions` (makes the display itself right-clickable and focusable). The head is omitted when title, meta and head are all empty |
| `button(label, opts?)` | `<button type="button" class="btn …">`. variant: `quiet` or `secondary` (default), `primary`, `ai` or `arc` (ember outline), `ghost`, `danger`, `icon` (32px square; add `aria-label` via attrs). Other opts: `size` (`sm` or `lg`), `icon` (name, drawn before the label), `glyph` (small ember ring mark), `attrs` (raw attribute string, e.g. `'data-act="send" aria-label="…"'`), `cls` |
| `pill(text, tone?)` | `<span class="pill [tone]">`, a dot plus a word. tone: none, `run`, `need`, `done`, `block`, `warn`, `sched`, `tag` |
| `avatar(initials, tone?, size?)` | `<span class="avatar">`, `aria-hidden`. tone `ember` or `arc`; size `xs` or `lg` |
| `token(label, {ai, kind, attrs}?)` | `<span class="token" tabindex="0" role="button" data-ai>`. `ai` defaults to the label |
| `spark(seed, up=true, w=56, h=22)` | `<svg class="spark">` with a deterministic series for `seed` (number or string), a dashed baseline at the start value, and the end point above or below it as `up` says, with a green or red end dot |
| `progress(pct, {steps, meta, label, size}?)` | `.pl`: the 6px arc bar with one tick per step (`steps`, else every 10%), a 24px `pct%` and an optional `.pmeta` line. `label` sets the `aria-label` on `role="progressbar"`. `size:'sm'` gives an 18px pct |
| `gauge(frac, value, unit?, label?, attrs?)` | `.gauge`: a 270° arc (fill to `frac` 0..1, ticks every 5%, majors at 0/50/100, redline 90–100%, white needle), the value over the unit, and the label. Add `role="meter" aria-label aria-valuenow…` via `attrs` |
| `strip({w, q, x, n})` | `.strip`, `aria-hidden`: `w` working, `q` waiting on you, `x` failed, `n` idle segments. Always pair it with readable counts (`h.stat`) |
| `checklist([[text, done, aiDesc?], …])` | `.checklist` of `label.check` rows with real checkboxes (arc when checked; done text dims and strikes through). Each row is right-clickable (`data-ai` defaults to "Task: text") |
| `stat(value, label?, sub?, tone?)` | `.stat`: the 24px numeric value over its label, then `sub`. tone `run`, `need`, `lg`, combinable (`'lg run'`) |
| `empty(text, actionsHtml?)` | `.empty`: one line of direction plus actions. No art, no card |
| `money(n, {cents=true, sign}?)` | `<span class="num">$1,284<span class="cents">.17</span></span>`; negatives use `−`, and `sign` prefixes `+` |
| `delta(pct, digits=2, suffix='%')` | `<span class="delta up\|down\|flat">+0.42%</span>` |

`Helios.gaugeSvg(frac)` returns the bare gauge `<svg>` if you need it at another size.

## 5. Helios API

| API | What it does |
|---|---|
| `Helios.addViews(sectionId, {pageId: fn \| {render(ctx), mount?(el, ctx)}})` | Registers views. Lookup order is `views[page]`, then `views[root]` (`'social'` serves every `social:*` page), then the shell's generic folder view. `render` returns HTML. `mount` runs after insertion with the `.page` element and may return a cleanup function, which runs before the next render. A throw in render shows an error view and lands in `#helios-errors` |
| `ctx` | `{section, page, root, sub, label, sectionLabel, node, parent, state, navigate}`. For `pillars/social:Friendship`, `root` is `'social'`, `sub` is `'Friendship'`, `node` is the tree node and `parent` is the Social node |
| `Helios.navigate(section, page?)` | Sets the hash. Without `page` it goes to the last page visited in that section, else its default. In-page links can use plain hrefs: `href="#/pillars/financial%3ACredit%20cards"` |
| `Helios.rerender()` | Re-renders the current page and keeps the scroll position (cleanup, then render, then mount) |
| `Helios.state` | A plain in-memory object shared by all views. Namespace your keys (`state.pillars = {...}`) |
| `Helios.current`, `Helios.query` | `{section, page}` and the parsed `?a=1` flags of the hash |
| `Helios.sections`, `findPage(sec, page)`, `listPages(sec)` | The tree data (read-only for sections), the `{node, parent}` lookup, and a flat `[{id, label}]` list |
| `Helios.toast(msg, {action: {label, run}}?)` | Bottom-centre toast over the canvas, 5s, at most 3. Returns `{dismiss}`. Reuse the button's verb ("Added", "Paused") |
| `Helios.say(text, {context}?)` | Streams a Helios message into the panel word by word (a blank line starts a new paragraph) and makes every orb talk for its length. `context` (string or `{title}`) adds an "About …" line. Returns a Promise. It doesn't open a hidden panel, so call `Helios.panel.open()` first if you need it seen |
| `Helios.compose(prompt, context?)` | A believable canned reply for a prompt, optionally about `{title, context}`. Use it to fill mini chats or say() calls |
| `Helios.panel` | `isOpen()`, `open({focus})`, `close({instant})`, `toggle()`, and `ask(question, {title, context})`. With a `title`, `ask` asks in that item's own chat tab (it reuses an open tab with the same title, else opens one named after the item), attaches `{title, context}` as the context chip above the composer and returns the tab id. Without a title it asks in the current tab. An empty `question` just focuses the composer. See section 5a for `Helios.panel.tabs` |
| `Helios.openMiniChat({title, context, anchor, kind, question})` | A floating mini chat. `anchor` is an element, a DOMRect or `{x, y}`. Passing a `[data-ai]` element reuses its label and context and draws the lock-on and tether. `question` is asked at once. Returns `{el, close(), ask(q)}` |
| `Helios.assist` | `open(el, {x, y}?)` opens the right-click menu for an element, `close()`, and `info(el)` returns `{label, ctx, kind, custom}` as the menu reads it |
| `Helios.makeOrb(canvas, barsCanvas \| null, {count})` | Starts the locked orb renderer on a canvas you size with CSS. `count` defaults to 1100 particles; use about 320 for orbs under 60px. The bars canvas draws the voice bars. It disposes itself when the canvas leaves the DOM. Never restyle or re-implement it |
| `Helios.orb` | `state` (`idle`, `talking` or `listening`), `talk(seconds)`, `stop()`, `listen(on)`, `isListening()`. Every orb follows the global state |
| `Helios.on(evt, fn)`, `Helios.emit(evt, data)` | Events: `start`; `navigate` `{section, page}`; `render` `{section, page, el, query}`; `orb` (state string); `panel` `{open}`. Handlers that throw are recorded, never fatal. `on` has no `off`, so subscribe once at file load, not inside `mount` |
| `Helios.icon(name, cls?)`, `Helios.icons[name]` | Inline SVG strings |
| `Helios.dialogs` | `addSection()`, `addPillar()`, `addProject()` (the shell's own dialogs) |

**Icons** (24px grid, 1.5 stroke, round caps): `command briefing pillars projects agents building flag plus chevron-right chevron-left chevron-down chevron-up x send arrow-up arrow-down mic reticle lines help folder folder-plus note eye search panel-right sidebar maximize minimize copy check external pause play message user users mail calendar card chart clock pin location settings more heart wallet activity book cpu database globe warning info refresh filter grip grid sun moon briefcase tools shirt video map archive plane home camera link pen attach bolt history trash dot`. `sparkle` is an alias that draws the reticle, and unknown names draw `dot`. Reserve `reticle` for "ask Helios" affordances.

## 5a. Helios panel chat tabs

The panel holds several conversations, like browser or Cursor agent tabs. A 38px strip sits under the panel header:

- Each tab is 28px tall with an 8px radius: an optional 6px status dot, the title (ellipsized, full title in its tooltip) and a close button. The selected tab gets `--raised` and always shows its close button; other tabs show it on hover. Middle-click also closes.
- The dot follows the status colours: **arc** while Helios is answering in that tab, **ember** when a reply landed in a tab you are not looking at (it clears when you open the tab). No dot means nothing new.
- When the tabs don't fit, the strip scrolls sideways (the wheel works), the hidden edge fades, and an "All chats" chevron appears with a menu of every tab. The chevron carries an arc or ember dot when a tab scrolled out of view is busy or has a new reply.
- `+` opens a new chat. A new chat is named after the first thing you ask in it.
- Each tab keeps its own thread, composer draft, context chip and scroll position. Closing a tab shows a toast with Undo. Closing the last tab opens a fresh one.
- Keys: Cmd/Ctrl+T new chat, Cmd/Ctrl+W close the current chat (only while the panel is open), Cmd/Ctrl+Shift+[ and ] switch tabs. In the strip, Left/Right switch, Home/End jump, Delete closes and Down moves to the composer.
- Seeded tabs: **Today** (Herald's briefing and "What's on today?"), **Print shop landing page** (Builder's job card at step 4 of 7 and a hero-image decision, so it starts with an ember dot) and **Internship research** (Recruiter's job card; about 1.4s after load Helios posts two new matches into it, so its dot runs arc and then turns ember).

| API | What it does |
|---|---|
| `Helios.panel.tabs.list()` | `[{id, title, status, active}]`, where `status` is `''`, `'run'` or `'need'` |
| `Helios.panel.tabs.open(title?, {activate}?)` | Opens a new chat tab (selected unless `activate:false`) and returns its id |
| `Helios.panel.tabs.select(id)`, `close(id)` | Select or close a tab. Both return `false` for an unknown id |
| `Helios.panel.tabs.next()`, `prev()` | Cycle through tabs |

`#hp-thread` is always the visible tab's thread, so a section that appends its own `.entry.me` to `#hp-thread` writes into the current tab. `Helios.say()` streams into the current tab too. The mini chat's "Open in Helios panel" button calls `Helios.panel.ask` with the item's label, so the conversation continues in a tab named after the item.

## 5b. Floating layers the shell owns

- **Assist menu and lock-on**: see section 6. Menus are `--raised` with a `--line-2` border, `--shadow-float`, 12px radius and 34px items (46px when they carry a sub line). A radio item that is selected shows a small ember dot on the right.
- **Mini chat** (`Helios.openMiniChat`): a 360×460 window with a 46px draggable header (ember dot, the item name, Pin, Open in Helios panel, Close), a one-line Context row, the transcript and a compact composer. Up to a few can be open; the oldest unpinned one closes first. A dashed ember tether links it to the locked item.
- **Dialogs** (`Helios.dialogs.*`): 480px, 24px padding, a 24px title, a 15px explanation, `.field` rows and a right-aligned footer with Cancel (ghost) and one primary button named for the result ("Add pillar").
- **Toasts** (`Helios.toast`): bottom centre over the canvas, 38px, `--raised`. The message reuses the verb ("Closed Internship research") and an optional action button ("Undo"). They last 5s, and at most 3 show at once.
- **Tooltips**: any element with `data-tip="…"` gets one after a short hover or on keyboard focus. Add `data-keys="⌘ T"` to show the shortcut as keycaps. Keep tips to a few words.
- **Generic view**: any page without a registered view (including pillars, projects and sections Daniel adds) renders as a vault folder: the page head, a Notes display with an empty state that says what to add, a Folder display with the vault path and a short "Helios could start with" list.

## 6. Right-click assist: `data-ai`

Put `data-ai` on **every meaningful item**: emails, people, events, accounts, jobs, agents, notes, projects, products, metrics and buildings. Add `tabindex="0"` to anything that isn't already a link or button, so the keyboard can reach it (the context-menu key or Shift+F10 opens the menu).

```html
<div class="item" tabindex="0"
     data-ai="Marcus Lee&#10;College and Gym crew. Birthday Fri Oct 23, last seen 5 weeks ago."
     data-ai-kind="person"
     data-ai-actions="Plan his birthday|Send a race-day gift idea">…</div>
```

- **Label and context**: the first line of `data-ai` is the item's name, shown in the menu and as the mini chat title. Later lines are context Helios receives. A single line longer than 44 characters is split at its first `: `, `; `, ` — `, `. ` or `, `. To be exact, set `data-ai-label` and `data-ai-context` instead. With `h.ai`, write the newline as `\n`.
- **`data-ai-kind`** adds kind-specific actions:
  - email: Draft a reply, Summarize the thread, Turn into a task
  - person: Plan something, What should I bring up?, Draft a text
  - event: Prep me for this, Reschedule
  - account: Show the current bill, Explain this balance, Set a reminder. Helios reads balances and statements but never pays, moves or transfers money, so no section offers a pay action as a Helios action
  - job and agent: Check on progress, Give instructions, Pause
  - note: Open note, Turn into tasks
  - project: What's next?, Hand to an agent
  - product: Reorder, Find alternatives
  - metric: Why did this change?
  - building: Add an agent, Pause all agents
  - without a kind: Open
- **`data-ai-actions="A|B"`** lists custom actions first. Clicking one opens a mini chat that asks it (a one-word label gets " this" appended). Labels starting with "Pause" show a toast with Undo instead.
- **Menu order**: an "Ask about this…" field, the item name, the item's actions, a divider, then Summarize, Explain, "Draft a note about this" (only when no Draft or Write action exists), "Add to a project ›" and "Copy ⌘C".
- **Lock-on**: the reticle outlines the item 4px out. Inside a non-bare `.mfd` it is clamped to the display and kept below its header. Give items enough padding that the outline doesn't touch text.
- **QA flags**: `?assist=1` opens the menu on the **first `[data-ai]` in your page's DOM**, and `?minichat=1` opens a mini chat on it. Put a representative item first. Pass a kind instead of `1` (`?assist=email`, `?minichat=agent`) to target the first item of that kind. `?noagent=1` hides the panel.
- Don't put `data-ai` on inputs. Right-clicking in an editable field keeps the browser's menu.

## 7. Porting from the reference screen

`style/flightdeck.html` is a standalone page, and some of its class names mean different things in the shell:

- Use **`data-ai-kind`**, not the reference's `data-kind`.
- Make displays with `h.panel` or `.mfd > header.mfd-head`, not the reference's bare `<header>`.
- The reference's tree `.row` is the shell's `.t-row`. In the shell, `.row` is the 44px clickable list row, so don't reuse `.row` for anything else.
- These are already shell classes, so don't redefine them: `.mfd`, `.item`, `.act`, `.ev`, `.mk`, `.pl`/`.prog`, `.gauge`, `.strip`, `.entry`/`.who`, `.dot`, `.btn`, `.kbd`, `.nw`, `.up`/`.down`.
- These are page-specific to the Command center overview and must be ported **scoped** under `.sec-command.view-overview`: `.deck` columns, `.col`, `.console`, `.stage`, the calibrated ring, `.caption`, `.mic`, `.talk`, `.clock`, `.also`, the greeting row.
- The shell docks the panel's orb into the panel header on Command center > Overview, because that page owns the big voice console.

## 8. Shared canon the shell already shows

So pages agree with the shell (tree badges, panel transcript, title bar):

- **Agents (13)**:
  - 5 working: Scout and Ledger (Clothing line), Builder (Print shop, landing page step 4 of 7, 58%), Recruiter (Career office, internship search 30%) and Librarian (Helios HQ).
  - 1 waiting on you: Sync, which wants to install the Google Calendar MCP in Cursor.
  - 7 scheduled: Sketch, Lister, Tailor, Reader, Scribe, Herald (5:30 AM) and Triage (every 15 min).
  - Recruiter also has "Send 3 internship applications" waiting for Daniel's review.
  - The reference screen's "Scheduler", "Coach" and "12 agents" predate this canon. Use Sync, Librarian and 13.
- **Tree badges**: Jobs "2 running"; Tool hub "3 differ"; Clothing line "2 working"; Print shop "1 working"; Career office and Helios HQ "Needs you".
- **Panel transcript**: the sample clock is **9:52 AM, Tuesday, October 20, 2026**. Herald's 5:30 AM briefing counts 2 emails needing replies, 3 events and 1 birthday this week.
- **Mac Studio**: 171 of 256 GB memory, 1.9 of 4 TB storage, Helios General 235B loaded.
- **Agent schedules** (Agent city owns them; other pages quote them): Scout Mondays 4:00 PM, Ledger hourly supplier checks (3 of 5 quotes back, Atlas Knit $14.20), Sketch Thu 9:00 PM (last 3 of 9 mockups), Builder on approved jobs, Lister Fri 7:00 AM (12 listings, retries Saturday's failed photo upload), Recruiter nightly 1:00 AM, Tailor 11:00 AM after your review, Reader 2:00 AM index and 6:00 AM digest, Scribe 9:00 PM (Results section), Herald 5:30 AM, Librarian round the clock (214 notes today), Sync daily 8:00 AM, Triage every 15 min. 107 runs in the last 24 hours, none failed.
- **Career**: Chris Novak recruits for **Kestrel Partners** (quant research intern). Recruiter's 3 drafts go to **Fathom Systems, Brightline Energy and Northbeam Analytics**. One offer: Harbor & Pine, reply by Nov 6. Lattice Pay round 2 is Thu 2:00 PM.
- **Training this week**: 44 mi planned, long run 19 mi on Sat Oct 24; 20 mi peaks on Oct 31 and Nov 14. Last week's 18 mi long run was Sunday Oct 18.
- **Shared state**: `Helios.state.command.mcpApproved` is the one Calendar MCP approval (Overview, Jobs, Projects and Agent city all read it). `Helios.state.command.boards` is Recruiter's live board count (12 of 40 at load).
- **Person links**: any link with `data-person="marcus"` (also priya, jordan, sam, taylor, mom, dad, reyes, chris, elena) opens that person on their Social page.

## 9. Layout and breakpoints the shell handles

| Width | Shell behaviour |
|---|---|
| More than 1360 | 240px sidebar, 264px panel, 24px page padding, 16px gaps |
| 1360 or less | 224px sidebar, 232px panel (status word hidden), 16px padding, 12px gaps, 30px page title |
| 1099 or less | The panel becomes an overlay drawer (closed by default) with a scrim |
| 819 or less | The sidebar becomes a 58px icon rail, and the tree opens as a popover |
| 639 or less | The drawer is full width and the title bar status is hidden |
| Height 840 or less | Displays tighten their padding |

Focus is always a 2px arc outline with a 2px offset (`:focus-visible`). Don't remove it. If you build a custom control, make it a real `button` or give it `tabindex="0"`, a role and key handling.
