# Helios design system for section authors (Flight deck)

Read this with `style/FLIGHTDECK.md` (the approved direction) and `style/flightdeck.html` (the approved Command center screen). The shell already implements everything below. `DIRECTION.md` describes the rejected v2 look and is superseded. Ignore it.

Your files are `sections/<unit>.css` and `sections/<unit>.js`. Never edit `shell.html` or `shell/*`. Build with `python3 assemble.py`. Verify with `bash check.sh dist/helios.html '#/<section>/<page>'` (it must print OK) and `bash shot.sh dist/helios.html '#/<section>/<page>' shots/x.png [w] [h]`.

## 1. The rules that matter on every page

**Feel.** It should read as a glass-cockpit display, flat and very dark, with high contrast, confident type and data first. One bold element per screen at most. On Command center > Overview that element is the orb. Everything else stays quiet.

**Never.** Gradients (only the orb renderer has them), glow, neon, drop shadows on displays, blur or glass (except the glass frame and `.liquid`, section 10), tinted capsule badges, gradient pill buttons, sparkle icons, chat bubbles, chamfered corners, hard brutalist boxes (heavy outlines, thick borders), scanlines, glitch, decorative grids, fake coordinates, monospace data labels, ALL CAPS or tracked-out eyebrows, "→" on buttons, middle-dot meta strings (`A · B`), lorem ipsum, or any name for the assistant other than Helios.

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
| 32px/600 | Command center greeting, clock (30px at 1360 or less) | Overview h1 (`--t-2xl`) |
| 22px/600 | Page title (20px at 1360 or less) | `h.pageHead` h1 (`--t-h1`) |
| 24px/600 num | Primary readout (job %, counters); `.stat.lg` is 28px. Big figures stay 24 to 28px | `h.stat`, `.pl .pct` |
| 15px | Live caption, event times, market values, gauge values, dialog titles | `.t-lg`, `.ev time`, `.mk .n b` |
| 13px | Body, rows, tree rows, menu items, status line under the title, display titles (600) | default, `.t-body` (68ch max), `.page-head .sub`, `.mfd-head h3` |
| 12px | Dense text: meta, row meta, buttons (600), chips, seg | `.t-sm`, `.btn` |
| 11px | Readouts, units, instrument labels, timestamps, table headers, tree group heads | `.ro` |

The scale was tightened on Oct 23 (about 15 to 20% smaller than before). Don't size section text above these roles; a hard-coded 15px body or 34px title in a section is a bug.

Names, times and short phrases that must not split get `.nw` (`<span class="nw">Dr. Ana Reyes</span>`). `--ink-3` is for labels and placeholders, never body copy.

### Shape, surface and line

- **Corners by role.** Not everything is rounded. Pick the radius from what the thing is:

| Role | Radius | Token | Examples |
|---|---|---|---|
| Sharp | 0 to 2px | `--r-sharp` 2px, `--r-display` 2px | `.mfd` displays and instrument panels, tables, readouts, meters, `.prog` bars, `.strip` segments, gauges, chart wells, `.task-card`, `.pill.tag` |
| Small | 4 to 6px | `--r-ctl` 6px | Buttons, inputs, chips, `.seg` (8px outer, 5px inner), tabs, menu items, row and tree hovers, rail buttons, tooltips, keycaps and checkboxes (3px) |
| Group | 10px | `--r-group` 10px | The bordered list surface on utility pages (`h.group`) |
| Medium | 12px | `--r-float` 12px | Floating layers: menus, submenus, mini chat, dialogs, toasts, the narrow tree popover, and the composer |
| Round | full | `50%` | The orb, avatars, dots, the mic and switch tracks |
| Capsule | full | `--r-pill` | A few soft, borderless things: filter `.chip`s, the panel's quick commands, the Sample data tag, Comms' Jump to latest, member stack, suggestions and channel chips. Never status badges, never primary buttons, never a tinted capsule badge (Daniel's call, Dec 4) |

Squircles (`corner-shape:squircle`) go only on the big rounded surfaces, where the curve reads: floating layers, dialogs, toasts, the composer, grouped surfaces, stat cards, app-icon plates and project windows (the list is in `shell.html`; sections add their own big surfaces). Small controls, chips and capsules keep plain round corners (Daniel's call, Dec 4, replacing squircles everywhere). Browsers without `corner-shape` draw ordinary round corners.

  Never chamfer or cut corners, and never use a radius larger than 12px.
- **Concentric corners** (Daniel's call, Dec 5). Whenever a rounded thing sits inside another rounded thing (a selected item in a segmented control, a button in a composer or field, a thumbnail in a card, a hover fill in a menu, a tile on a plate), the inner radius is the outer radius minus the gap between their edges (the parent's padding plus its border): `inner = outer − gap`, and never below 0. Write it from the parent's token so the pair stays in step: `border-radius:max(0px, calc(var(--r-float) - 4px))` for a menu item in a 12px menu with 4px padding and no border. `.seg` (8px outer, 2px padding plus a 1px border, 5px inner) is the pattern. When the gap is as large as the outer radius or larger, the corners no longer read as a pair: the child keeps its own role radius (a 6px button inside a 2px `.mfd` with 13px padding stays 6px). Round and capsule parents (`50%`, `--r-pill`) are exempt; a capsule inside a capsule stays a capsule. Applies to every feature and section, new or old.
- **No boxes** (Daniel's call, Dec 16; it replaces every older entry here that describes a display, card or tile with a fill, border or divider lines). Content is type on the `--void` page. A display (`.mfd`), a list (`h.group`), a pillar chart and a readout (`.stat-card`) have no surface, border or divider: the heading, alignment and the space around them do the grouping, so displays sit `--gap` apart (36px, 30px at 1360 or less) and text lines up with its heading. What needs Daniel shows with its ember dot and count, never a frame. A fill or an outline means something: a control, a selected or hovered row, a chat bubble, code, a calendar event, a chart's own marks. Inside a display or list `--line` is transparent, so a rule written with it draws nothing; a chart, meter, calendar grid or control that needs the line uses `--hair`. A table keeps one line under its header. A list row's hover fill reaches 10px past the text on both sides. Panes (tree, Helios panel, chat and Comms side panels) and floating layers keep their surfaces; floating layers (menus, toasts, tooltips, section popovers) are frosted: `--material` with `backdrop-filter`, see `shell/91-apple.css`.
- **Lines**: 1px borders and dividers. Progress (`.meter`) and segmented bars (`.segbar`) are 6px (4px `.thin`) with `--r-sharp` ends, like the older `.prog` and `.strip` instruments. Instrument ticks are 0.8–1.4px in `--tick` or `--tick-hi`.
- **Shadow**: only floating layers (menus, mini chat, dialogs, toasts) carry `--shadow-float`.
- **Motion**: use `--motion-fast` (160ms) for controls, `--motion-ui` (220ms) for small surfaces, and `--motion-panel` (380ms) for columns. Colour and opacity changes use `--ease-out`; anything that moves (transform, size, position) uses `--spring`, a critically damped spring. `--spring-bounce` is only for a sheet settling after a flick. Keep movement small and animate explicit properties. `shell/90-motion.css` and `shell/91-apple.css` apply these across all sections.
- **Press feedback**: a clickable row, tile or card shows its pressed state on pointer-down with no transition (`:active{background:var(--hover);transition-duration:0s}`); small chips and toggles scale to .96. Anything shown on `:hover` also shows on `:focus-visible`.
- **Large type**: text of 22px or more gets negative tracking (-.015em at 22px to -.03em at 64px) and leading of 1.05 to 1.15.
- **JavaScript motion**: `Helios.motion.enter(el)`, `animate(el, keyframes, options)`, and `exit(el, onFinish)` cancel an interrupted animation on the same element and honor the current reduced-motion preference. `disclosure(el, open)` handles reversible height changes; dialogs use `dialog(el)` automatically. Update content immediately; never delay an action to wait for its entrance animation.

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
- **Page changes** (`Helios.motion.pageSwap`, Daniel's call Dec 5): the page you left leaves hollow copies of its displays (fill, corners and rim, no content, so nothing in them can be found or focused) in a `.page-ghost` behind the new page, which blur away in 200ms against the direction of travel, while the new page's head and displays slide in one after another (500ms each, 45ms apart, at most 8 steps), rising from below when you move down the rail or tree and dropping from above when you move up. As each display lands its chart lines draw in (open strokes only), its bars grow from their baseline (columns up, meters and progress from the left) and its readouts (`.stat-value`, a gauge's value) run up to their value from the same count of digits, so the text keeps its width; times like 3:41 stay still. A view that fills in after it mounts lands its late blocks the same way while the entrance runs. When fresh data re-renders the page you're on, a readout that changed runs from its old value. The new page is in place and usable at once; reduced motion skips all of it.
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

**Every selector in your CSS starts with `.sec-<id>` or `.view-<root>`.** To be safe, use both: `.sec-command.view-overview .clock {…}`. Never restyle a shell class globally. Scoped overrides are fine (`.sec-agents .mfd {…}`). For responsive layout inside the canvas, prefer `@container main (max-width: …px)` over media queries. The canvas is about 852px wide at 1440 and 732px at 1280 with the panel open, and 1200px or more with it hidden.

Start a page with `h.pageHead(title, statusLine, actions)`. Then lay out displays with `.cols`, `.stack` or your own scoped grid. `.page` already pads 18px 20px (14px 16px at 1360 or less).

## 3. Component reference (shared CSS classes)

### Utility pages: groups and rows (Nov 22)

Settings, Usage, Trash, Activity log, Notifications, Jobs, Studio health, Local models, Offline knowledge, Connectors and Plugins read like Claude Code's own settings: one column, grouped lists, one signal per row. Brief: `docs/superpowers/specs/2026-11-22-utility-pages-cleanup.md`.

```js
h.pageHead('Settings', 'Changes save as you make them.') + `<div class="u-col">` +
  h.group('Chat', h.lrow('Default model', 'What new chats use.', select) + h.lrow('Usage', 'Subscription limits and resets', '', { href: '#/command/usage' }),
    { sub: 'One line on what this group is.', actions: buttons }) + `</div>`
```

- `.u-col` is the 780px column. `h.group` gives a plain heading and its rows, with no surface or hairlines.
- `h.lrow(title, desc, trail, { href, button, lead, cls, attrs })`: title, a short description, one trailing control or value. `href` or `button` make the whole row clickable with a chevron.
- Show status only when it isn't nominal. No category tag chips, no pills on healthy rows, no sparklines or rings on lists. Dashboard pages keep displays (below).

### Display (the one surface)

```html
<section class="mfd" data-s="ok|run|you|warn|off|none">
  <header class="mfd-head"><h3>Today</h3><span class="ro">3 events</span><div class="mfd-actions">…buttons…</div></header>
  …body…
  <div class="mfd-foot">Next run: <b>Herald at 5:30 AM</b> tomorrow</div>
</section>
```

`data-s` colours the title dot. `.mfd.attn` marks one that needs Daniel (`h.panel` sets it for `you`); it draws nothing itself. `.ro.ember` and `.ro.arc` colour the readout. `.mfd-foot` is a quiet line pinned to the bottom. `.mfd` is a flex column, so a child with `flex:1` takes the leftover height.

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
<!-- sizes: .sm (24px), default 28px, .lg (32px) -->
<div class="seg" role="group"><button type="button" aria-pressed="true">Week</button><button type="button" aria-pressed="false">Month</button></div>
<div class="chips"><button class="chip" type="button" aria-pressed="true">All <span class="count">12</span></button></div>
<label class="field"><span>Name</span><input class="input" placeholder="Travel, Reading"><span class="hint">Optional.</span></label>
<span class="kbd">⌘</span><span class="kbd">K</span>
```

Heights line up: `.btn.sm` and panel tabs are 24px, `.btn`, `.seg` (outer) and icon buttons are 28px, `.chip` is 26px, `.input` is 28px and `.btn.lg` 32px. List rows are 34px, tree rows 28px (26px for nested pages), menu items 28px and table rows 32px. Buttons carry no outline: a secondary `.btn` is a quiet translucent fill of `--ink`, `.btn-arc` and `.btn-danger` are tinted fills, `.btn-ghost` and icon buttons are bare until hover, and `.btn-primary` is solid arc. Outlines stay on fields, keycaps and the ember needs-you border. Buttons nudge down 1px while pressed; disabled controls dim to 45% and ignore hover. The shell does not toggle `aria-pressed` on `.seg` or `.chip` buttons. Do that in your `mount`. `.field .error` is a 12px stop-coloured message. `textarea.input` grows from 64px.

### Status, people, inline entities

- `.dot`: a 7px dot. Tones are `.ok`/`.go` (green), `.run`/`.live` (arc), `.need` (ember), `.warn`/`.bad` (stop) and `.off` (hollow).
- `.pill`: a dot plus a word, with no fill. Tones are none (nominal, green), `.run`, `.need`, `.done`, `.block`/`.warn`, `.sched` (hollow, dim) and `.tag` (an outlined 20px label with sharp corners for categories like "Pace Club", with no dot).
- `.avatar`: a 26px outlined circle with initials. `.avatar.ember` and `.avatar.arc` tint it; `.avatar.xs` is 18px and `.avatar.lg` is 36px.
- `.token`: an inline entity that reads as underlined text and is right-clickable.

### Kit: badges, tiles, meters, cards (`shell/17-kit.css`, Dec 2026)

Use these before writing a section-local version. A section keeps only layout (width, margin, grid placement) under its own class. Tints are one formula: the tone at `--tint` (15%) over what's behind.

- `.badge`: a short label in a tinted 22px rounded rectangle (`--r-ctl`). Tones: none (neutral), `.go`, `.stop`/`.warn`, `.arc`, `.ember`; modifiers `.sm` (18px), `.num` (number font). Use it for counts, access levels, "in 14 days", "On pace"/"Behind". `.pill` stays the dot-plus-word status.
- `.delta.tile`: a signed change in a tinted tile (go up, stop down). `h.delta(pct, digits, suffix, {tile:true})`.
- `.meter`: a progress track with `--r-sharp` ends; `i` is the fill (width %). The default tone is arc; `.stop` is the other; `.thin` is 4px.
- `.segbar`: shares of a whole, `i.go|arc|ember|stop|flat` with `flex:N`. Always pair it with readable counts.
- `.stat-card`: an `h.stat` readout, optionally with a `.meter`. No card; give its grid a 20px gap or more.
- `.daybadge`: a date number over its weekday (`small`) in a 46px tile; `.today` adds a hairline ring, `.past` dims it.

### Instruments

- `.pl`: a progress line holding `.prog` (a 5px square-ended track; `i` is the arc fill, `.ticks > b` are step ticks), then `.pct` (24px arc-hi) and `.pmeta`. `.pl.sm` makes `.pct` 18px.
- `.gauge`: a 270° capacity gauge with `svg`, then `.v` (value, with `small` for the unit) and `.l` (label).
- `.strip > i`: 12px segments. `.w` is working (arc), `.q` is waiting on you (ember), `.x` is failed (stop) and a bare `i` is idle (outlined).
- `svg.spark`: a sparkline.

Build all of these with the helpers in section 4, not by hand.

### Readouts, empty states, layout, transcript

- `.stat` holds `.stat-value` (24px num), `.stat-label` and `.stat-sub`. `.stat.run` and `.stat.need` colour the value; `.stat.lg` makes it 28px.
- `.empty` holds a `p` (direction) and `.acts` (buttons).
- `.stack` is a flex column with `--gap`. `.cols.cols-2` is a two-column grid (use both classes); it becomes one column when the canvas is 560px or narrower.
- Text helpers: `.t-lg .t-sm .t-body .num .muted .faint .ember .arc .up .down .nw .cents`, plus `.delta.up|down|flat` and `code`.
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
| `pageHead(title, sub?, actionsHtml?)` | `<header class="page-head">` with an h1 (22px; 20px at 1360 or less; the Command center greeting is 32px), `p.sub` (13px status line, balanced, 62ch max) and `.actions` on the right. `title` is not escaped |
| `panel(title, meta?, bodyHtml?, opts?)` | `<section class="mfd" data-s="ok">` with `.mfd-head` (`h3` plus `.ro` meta) and the body. opts: `status` (`ok` default, `run`, `you` (adds `.attn` and an ember readout), `warn`, `off`, `none`); `head` (HTML in `.mfd-actions`); `foot` (HTML in `.mfd-foot`); `cls`; `id`; `ai`, `kind` and `actions` (makes the display itself right-clickable and focusable). The head is omitted when title, meta and head are all empty |
| `button(label, opts?)` | `<button type="button" class="btn …">`. variant: `quiet` or `secondary` (default), `primary`, `ai` or `arc` (ember outline), `ghost`, `danger`, `icon` (28px square; add `aria-label` via attrs). Other opts: `size` (`sm` or `lg`), `icon` (name, drawn before the label), `glyph` (small ember ring mark), `attrs` (raw attribute string, e.g. `'data-act="send" aria-label="…"'`), `cls` |
| `pill(text, tone?)` | `<span class="pill [tone]">`, a dot plus a word. tone: none, `run`, `need`, `done`, `block`, `warn`, `sched`, `tag` |
| `avatar(initials, tone?, size?)` | `<span class="avatar">`, `aria-hidden`. tone `ember` or `arc`; size `xs` or `lg` |
| `token(label, {ai, kind, attrs}?)` | `<span class="token" tabindex="0" role="button" data-ai>`. `ai` defaults to the label |
| `spark(seed, up)` | `<svg class="spark">` with a deterministic series for `seed` (number or string), a dashed baseline at the start value, and the end point above or below it as `up` says, with a green or red end dot |
| `progress(pct, {steps, meta, label, size}?)` | `.pl`: the 5px arc bar with one tick per step (`steps`, else every 10%), a 24px `pct%` and an optional `.pmeta` line. `label` sets the `aria-label` on `role="progressbar"`. `size:'sm'` gives an 18px pct |
| `gauge(frac, value, unit?, label?, attrs?)` | `.gauge`: a 270° arc (fill to `frac` 0..1, ticks every 5%, majors at 0/50/100, redline 90–100%, white needle), the value over the unit, and the label. Add `role="meter" aria-label aria-valuenow…` via `attrs` |
| `strip({w, q, x, n})` | `.strip`, `aria-hidden`: `w` working, `q` waiting on you, `x` failed, `n` idle segments. Always pair it with readable counts (`h.stat`) |
| `checklist([[text, done, aiDesc?], …])` | `.checklist` of `label.check` rows with real checkboxes (arc when checked; done text dims and strikes through). Each row is right-clickable (`data-ai` defaults to "Task: text") |
| `stat(value, label?, sub?, tone?)` | `.stat`: the 24px numeric value over its label, then `sub`. tone `run`, `need`, `lg`, combinable (`'lg run'`) |
| `empty(text, actionsHtml?)` | `.empty`: one line of direction plus actions. No art, no card |
| `money(n, {cents=true, sign}?)` | `<span class="num">$1,284<span class="cents">.17</span></span>`; negatives use `−`, and `sign` prefixes `+` |
| `delta(pct, digits=2, suffix='%', opts?)` | `<span class="delta up\|down\|flat">+0.42%</span>`; `{tile:true}` adds the tinted `.tile` |
| `badge(text, tone?, cls?)` | `.badge` (kit). tone `go`, `stop`, `warn`, `arc`, `ember`; cls adds `sm`, `num` or a section hook. `text` is not escaped |
| `meter(frac, opts?)` | `.meter` (kit) with fill `frac` (0 to 1). opts: `tone`, `thin`, `cls`, `attrs` (e.g. `role="progressbar"` and aria values) |
| `segbar(parts, label, cls?)` | `.segbar` (kit), `role="img"` with `label`. parts `[[count, tone]]`; empty parts are dropped |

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
| `Helios.markdown(entry, raw, now?)` | Renders a model reply's Markdown into the entry's `.md` (nodes only, never HTML; links open in a new tab, no images) and keeps `raw` on `entry._md` for Copy, Branch and Send to. Streaming calls repaint at most every 80ms; `now` paints at once. `Helios.markdown.render(raw)` returns the nodes. Text the app writes itself (`say`, `compose`) stays plain |
| `Helios.compose(prompt, context?)` | A believable canned reply for a prompt, optionally about `{title, context}`. Use it to fill mini chats or say() calls |
| `Helios.panel` | `isOpen()`, `open({focus})`, `close({instant})`, `toggle()`, and `ask(question, {title, context})`. With a `title`, `ask` asks in that item's own chat tab (it reuses an open tab with the same title, else opens one named after the item), attaches `{title, context}` as the context chip above the composer and returns the tab id. Without a title it asks in the current tab. An empty `question` just focuses the composer. See section 5a for `Helios.panel.tabs` |
| `Helios.openMiniChat({title, context, anchor, kind, question})` | A floating mini chat. `anchor` is an element, a DOMRect or `{x, y}`. Passing a `[data-ai]` element reuses its label and context and draws the lock-on and tether. `question` is asked at once. Returns `{el, close(), ask(q)}` |
| `Helios.assist` | `open(el, {x, y}?)` opens the right-click menu for an element, `close()`, and `info(el)` returns `{label, ctx, kind, custom}` as the menu reads it |
| `Helios.makeOrb(canvas, barsCanvas \| null, {count})` | Starts the locked orb renderer on a canvas you size with CSS. `count` defaults to 1100 particles; use about 320 for orbs under 60px. The bars canvas draws the voice bars. It disposes itself when the canvas leaves the DOM. Never restyle or re-implement it |
| `Helios.orb` | `state` (`idle`, `talking` or `listening`), `talk(seconds)`, `stop()`, `listen(on)`. Every orb follows the global state |
| `Helios.on(evt, fn)`, `Helios.emit(evt, data)` | Events: `start`; `navigate` `{section, page}`; `render` `{section, page, el, query}`; `orb` (state string); `panel` `{open}`. Handlers that throw are recorded, never fatal. `on` has no `off`, so subscribe once at file load, not inside `mount` |
| `Helios.icon(name, cls?)` | Inline SVG string |
| `Helios.dialogs` | `addSection()`, `addPillar()`, `addProject()` (the shell's own dialogs) |

**Icons** (24px grid, 1.5 stroke, round caps): `command briefing pillars projects agents building flag plus chevron-right chevron-left chevron-down x send arrow-up arrow-down mic reticle lines help folder folder-plus note eye search panel-right sidebar copy check external pause play message user users mail calendar card chart clock pin location settings more heart wallet activity book cpu database globe warning info refresh filter grid sun moon briefcase tools shirt video map archive plane home camera link pen attach bolt history trash dot plug puzzle terminal bell studio download`. `sparkle` is an alias that draws the reticle, and unknown names draw `dot`. Reserve `reticle` for "ask Helios" affordances.

## 5a. Helios panel chat tabs

The panel holds several conversations, like browser or Cursor agent tabs. A 34px strip sits under the panel header:

- Each tab is 24px tall with a 5px radius: an optional 6px status dot, the title (ellipsized, full title in its tooltip) and a close button. The selected tab gets `--raised` and always shows its close button; other tabs show it on hover. Middle-click also closes.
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

**Header, messages and composer**

- **Context meter**: in the header row, left of Recent chats, a 36×3px sharp bar plus "Context 31%" (11px, the figure in `--num`). It belongs to the selected tab: a fixed base of 23% (instructions and vault memory) plus the thread's length, so it rises as messages stream in. The bar is arc, and ember at 80% or more. Seeded Today reads 31%.
- **Message actions**: every Helios entry the panel writes carries four 20px icon buttons in its `.who` row, beside the time (the time uses `--num` tabular figures, not monospace): Copy (copies the text, toast "Copied message"), Branch (opens "Branch of <tab>" right after the source tab, seeded with the thread up to and including that message, toast "Branched to a new tab"), Pin to vault (toast "Pinned to Helios/Pinned") and Read aloud (the orb talks for the message's length). They are invisible until the entry is hovered or holds focus. Entries that sections or mini chats build by hand don't get them.
- **Quick commands**: a row of 24px chips with 5px corners between the thread and the composer: Brief me, Status, Agents, Calendar, Draft. A chip sends its prompt in the current tab; `Helios.compose` has a reply for each (Status is a systems and jobs summary, Calendar lists today's three events, and Draft on its own drafts the reply to Chris Novak). The row scrolls sideways if the panel is narrow.
- **Composer foot**, Codex style: "+" (attach a file or this page) on the left; on the right the model chip "Auto ⌄", the dimmer effort label "Medium" (a menu of Low, Medium and High), the mic and send.

`#hp-thread` is always the visible tab's thread, so a section that appends its own `.entry.me` to `#hp-thread` writes into the current tab. `Helios.say()` streams into the current tab too. The mini chat's "Open in Helios panel" button calls `Helios.panel.ask` with the item's label, so the conversation continues in a tab named after the item.

## 5b. Floating layers the shell owns

- **Assist menu and lock-on**: see section 6. Menus are `--raised` with a `--line-2` border, `--shadow-float`, 10px radius and 28px items (38px when they carry a sub line). A radio item that is selected shows a small ember dot on the right.
- **Mini chat** (`Helios.openMiniChat`): a 340×440 window with a 10px radius and a 38px draggable header (ember dot, the item name, Pin, Open in Helios panel, Close), a one-line Context row, the transcript and a compact composer. Up to a few can be open; the oldest unpinned one closes first. A dashed ember tether links it to the locked item.
- **Dialogs** (`Helios.dialogs.*`): 440px, 18px padding, 10px radius, a 15px title, a 13px explanation, `.field` rows and a right-aligned footer with Cancel (ghost) and one primary button named for the result ("Add pillar").
- **Toasts** (`Helios.toast`): bottom centre over the canvas, at least 32px tall, `--raised`, 10px radius. The message reuses the verb ("Closed Internship research") and an optional action button ("Undo"). They last 5s, and at most 3 show at once.
- **Tooltips**: any element with `data-tip="…"` gets one after a short hover or on keyboard focus. Add `data-keys="⌘ T"` to show the shortcut as keycaps. Keep tips to a few words.
- **Icon rail and tree column** (Codex-style): a 48px rail runs the full height on the far left, under the title bar. Top to bottom: the section icons in `Helios.sections` order (Command center, Chats, Map, Comms, Briefings, Pillars, Projects, Agent city, Connectors, Plugins, then any sections Daniel adds), each with a tooltip and its ⌘1–⌘9 keycap (Map has none: `unnumbered`); a divider and the "+" that adds a section; then, pinned to the bottom, an arc sync-status button and the ember "DM" avatar, which opens a menu (Settings, Theme, Sign out, disabled). The active section sits on one piece of glass (`.rail-ink`, placed by `markCurrent`) with a 2px arc bar on the rail's left edge; it slides to the section you pick and the icon pops. Rail buttons are 32px with 5px corners. To the right sits the tree column (200px at every width above 819): a 40px head with the section name and a chevron (a menu of all sections), an Alerts bell with an ember dot and a Filter pages button that swaps the name for a field, then the tree, then the Memory and Storage gauges. ⌘B hides only the tree column; the rail stays. The old hash `#/command/tools` redirects to `#/plugins/overview`.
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
- **Lock-on**: the reticle outlines the item 4px out. Inside a `.mfd` it stays within 6px of the display and below its header. Give items enough padding that the outline doesn't touch text.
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
- **Tree badges**: Jobs "2 running"; Plugins Overview "3 differ"; Connection health "1 issue" (Garmin Connect needs you to sign in again); Clothing line "2 working"; Print shop "1 working"; Career office and Helios HQ "Needs you".
- **Panel transcript**: the sample clock is **9:52 AM, Tuesday, October 20, 2026**. Herald's 5:30 AM briefing counts 2 emails needing replies, 3 events and 1 birthday this week.
- **Mac Studio**: 171 of 256 GB memory, 1.9 of 4 TB storage, Helios General 235B loaded.
- **Agent schedules** (Agent city owns them; other pages quote them): Scout Mondays 4:00 PM, Ledger hourly supplier checks (3 of 5 quotes back, Atlas Knit $14.20), Sketch Thu 9:00 PM (last 3 of 9 mockups), Builder on approved jobs, Lister Fri 7:00 AM (12 listings, retries Saturday's failed photo upload), Recruiter nightly 1:00 AM, Tailor 11:00 AM after your review, Reader 2:00 AM index and 6:00 AM digest, Scribe 9:00 PM (Results section), Herald 5:30 AM, Librarian round the clock (214 notes today), Sync daily 8:00 AM, Triage every 15 min. 107 runs in the last 24 hours, none failed.
- **Career**: Chris Novak recruits for **Kestrel Partners** (quant research intern). Recruiter's 3 drafts go to **Fathom Systems, Brightline Energy and Northbeam Analytics**. One offer: Harbor & Pine, reply by Nov 6. Lattice Pay round 2 is Thu 2:00 PM.
- **Training this week**: 44 mi planned, long run 19 mi on Sat Oct 24; 20 mi peaks on Oct 31 and Nov 14. Last week's 18 mi long run was Sunday Oct 18.
- **Shared state**: `Helios.state.command.mcpApproved` is the one Calendar MCP approval (Overview, Jobs, Projects and Agent city all read it). `Helios.state.command.boards` is Recruiter's live board count (12 of 40 at load).
- **Person links**: any link with `data-person="marcus"` (also priya, jordan, sam, taylor, mom, dad, reyes, chris, elena) opens that person on their Social page.

### Agent city organization

Agent city shows which agents are working and organizes them around their work. A building can represent a business (Ivy West tutoring) or a shared capability (Research). Each floor is a named workspace for a task or area of work and can hold multiple agents. Its optional project or business label is independent of the building: a Research floor named "Pricing and user analytics", labeled "Ivy West", serves the Ivy West business while its agents work in Research.

Choose an existing occupied or empty floor when adding an agent or moving it between buildings; creating another agent must not require another floor. Each floor provides Add agent and Edit floor controls. Keep the existing city models, cutaway rooms and status colors, with a visible tile and desk for each agent. Connections let agents share context across floors and buildings, so research can reach the business agents that use it.

Local saving retains city organization across reloads: custom buildings, named floors and project labels, agent placement, building models, agent connections and pauses. Storage is browser-local; the live work and progress remain prototype data.

## 9. Layout and breakpoints the shell handles

| Width | Shell behaviour |
|---|---|
| More than 1360 | 48px icon rail plus a 200px tree column, 340px panel, 20px page padding, 12px gaps |
| 1360 or less | 48px rail plus a 200px tree column, 300px panel (status word hidden), 16px padding, 10px gaps, 20px page title (30px greeting) |
| 1099 or less | The panel becomes an overlay drawer (closed by default) with a scrim |
| 819 or less | Only the rail shows; clicking a section opens the tree column as a popover beside it |
| 639 or less | The drawer is full width and the title bar status is hidden |
| Height 840 or less | Displays tighten their padding |

Focus is always a 2px arc outline with a 2px offset (`:focus-visible`). Don't remove it. If you build a custom control, make it a real `button` or give it `tabindex="0"`, a role and key handling.

## 10. Section notes (what each newer page holds)

- **Command center > Overview, orb readouts.** Two thin rings sit outside the calibrated dial. Six readouts ride the outer ring at 12, 1:30, 4:30, 6, 7:30 and 10:30 (Next event, Load, Agents, Uptime, Inbox, Memory): an 11px label over a `--num` value, each a `data-ai` metric.
- **Command center > Overview, layout** (Daniel's calls, Dec 16). Three displays on each side (Needs you, Running now, Agent city; Today, Markets, People) with the orb centred between them, 18px above the middle. No boxes: the displays are type on the page, with no surface, border, divider or meter ticks, held together by their headings and the space around them. Needs you is marked by its ember dot and count. The orb is sized from the app window with no fixed limit: the dial with its readouts takes 54% of the console's height (40% of the window's when the page scrolls), held back so its ring stays 16px inside its column. The side columns widen with the pane too. Tried and dropped the same day: an orb filling the space (too big), a dock of tiles along the bottom, and extra cards for email, projects, plan limits and training (too crowded).
- **Command center > Overview, talking** (Daniel's call, Dec 16). The control is the voice line under the orb, with no disc, mic icon or ring: it ripples when idle, follows the mic when listening (arc) and Helios's voice when it speaks (ember). "Click or hold Ctrl to talk to Helios" sits below it and gives way to the words while there are any. Keyboard focus turns the line and the hint white. A phone taps back when listening starts and ends (`haptic` in `41-voice.js`).
- **Command center > Studio health** (`system`). The Mac Studio's live monitor: a Mac Studio display with a ticked health ring (96) and Uptime, Chip and Fans facts; four live mini displays (GPU, Unified memory, CPU, Network), each a value plus a 48-sample waveform on a baseline; a Processes table (CPU and memory, with a sharp inline memory bar); and a Services list with status pills. One action, "Ask Helios about it".
- **Plugins** (`plugins`, 7th in the rail). The former Tool hub. Overview is the sync matrix of instruction files, skills and MCP servers against the 5 coding tools (Claude Code, Codex, Cursor, Antigravity, OpenCode), with a side display for the selected item and a diff for copies that differ (tree badge "3 differ"). MCP servers, Skills, Tools and Instructions are filtered lists of the same data; each Coding tools page shows what the hub installs in that tool. The Calendar MCP approval is shared with Command center through `Helios.state.command`.
- **Map** (`map`, after Chats; no ⌘ number). Search and filters, the graph, and details in three columns with no boxes; details go under the graph below 900px, and on the phone the lists come first. Kinds differ by shape and brightness, never hue: a project is a large filled dot, a person a ring, a note a medium dot, a chat a small one. Lines are solid for linked or cited, dashed and fainter for a mention, since it is a guess from text. Arc blue marks only the chosen note and its lines. The layout stops once it settles; reduced motion draws only the result. Titles can be private, so this page has no `data-ai`, unlike every other.
- **Connectors** (`connectors`, 6th in the rail). Linked accounts lists every account in rows grouped by where the data may go (Local only, Summary to cloud, Cloud OK), each with a 28px logo tile (a one-colour brand mark or a monogram, 5px corners), what it reads, the pillars it feeds, access (`.pill.tag`), last sync and status; Shopify sits under "Not linked yet". A line after the money rows says Helios can never move money. Connection health shows the same rows by status with "Test all connections" (Garmin Connect needs a new sign-in). Recommended is a deck of displays: why, feeds, where data goes, setup and a Link button. The By pillar pages filter both lists.

- **Briefings > Weather** (`weather`, Daniel's call Dec 5). The top is the sky where Daniel is, built with his `daniels-ui` skill: a headline-size line (Big Shoulders Display, falling back to Avenir Next Condensed) saying what's coming, the temperature standing on the next day's temperature line with a shadow cast by the real sun or moon over that city, and a timeline under it that plays the hours and carries his calendar events. It is a deliberate exception to sections 1 and 7, and its classes are `wxs-` so they stay apart from the city skies. Below it the page keeps its usual panels: the next days and the Cities board (List or Global). The 5-day lists (the panel under the sky and the one in a city's forecast) and a city's reading tiles (humidity, wind, pressure, visibility, sunrise, sunset) are liquid glass (`.lg`, below), as are the Feels like, Low and High pills on a city's sky, the one place glass sits inside a display; they stay glass even under Reduce transparency and Increase contrast, which Daniel has on.
- **Glass frame** (Daniel's call, Dec 5; nothing behind it since Dec 6; `shell/15-glass.css`): the title bar, rail, tree column and Helios panel are one continuous frame on `--bezel`, and pages sit in an inset pane inside it (`--r-float` corners, 8px from the right and bottom, a lit rim and top edge). Hover and selected fills inside the chrome are translucent `--ink`, not `--hover` or `--raised`. Displays (`.mfd`) inside the pane stay solid. Don't put `backdrop-filter` on the frame or pane, which re-blurs every frame and stalls rendering without a GPU. Page entrances never scale: sections like the workspace measure themselves while they arrive. It keeps its look under Reduce transparency and Increase contrast.
- **Liquid glass** (`.liquid`, Daniel's call, Dec 5; renamed from `.lg` on Dec 7, which collided with the large size of buttons, stats, avatars and tiles; `shell/91-apple.css` and `shell/91-glass.js`), after Apple's: for small things that float over something worth seeing (a sky, a heat map, a chart line), never over a plain surface, where it shows almost nothing. Nearly clear, a light blur that lifts the colour behind it, the backdrop bent and split into its colours at the rim by an SVG lens (Chromium only, so the Electron window and Chrome; elsewhere the same glass without the bend), an edge lit all the way round and brightest top left, and a soft light under the pointer. It stays glass under Reduce transparency and Increase contrast, which Daniel has on. Used on Weather's 5-day lists, reading tiles and pills, the Markets heat map card, and the chart readout that rides above the cursor. Over busy colour, a card adds a heavier blur and a little shade (`.mm-tip.liquid`). `.liquid.thick` is the same glass for panels that float text over text, with more blur and a shade of `--raised` so it reads like a menu: toasts, the calendar's event popover, Comms' jump-to-latest pill and mention list, and the chat's thinking chip and @-file list. Section rules keep such a panel's place and shape and leave its fill, border, shadow and blur to the glass.
- **Markets corners** (Daniel's call, Dec 5): Markets panels (`.mfd` on every Markets page) are rounded at `--r-group` with squircle corners, an exception to Corners by role; anything flush with a panel's edge follows it (the Pulse cells).
