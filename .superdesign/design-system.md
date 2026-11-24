# Helios design system for section authors (Flight deck)

Read this with `style/FLIGHTDECK.md` (the approved direction) and `style/flightdeck.html` (the approved Command center screen). The shell already implements everything below. `DIRECTION.md` describes the rejected v2 look and is superseded. Ignore it.

Your files are `sections/<unit>.css` and `sections/<unit>.js`. Never edit `shell.html` or `shell/*`. Build with `python3 assemble.py --only <unit>`. Verify with `bash check.sh dist/helios.html '#/<section>/<page>'` (it must print OK) and `bash shot.sh dist/helios.html '#/<section>/<page>' shots/x.png [w] [h]`.

## 1. The rules that matter on every page

**Feel.** It should read as a glass-cockpit display, flat and very dark, with high contrast, confident type and data first. One bold element per screen at most. On Command center > Overview that element is the orb. Everything else stays quiet.

**Never.** Gradients (only the orb renderer has them), glow, neon, drop shadows on displays, blur or glass, tinted capsule badges, gradient pill buttons, sparkle icons, chat bubbles, chamfered corners, hard brutalist boxes (heavy outlines, thick borders), scanlines, glitch, decorative grids, fake coordinates, monospace data labels, ALL CAPS or tracked-out eyebrows, "→" on buttons, middle-dot meta strings (`A · B`), lorem ipsum, or any name for the assistant other than Helios.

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
| 32px/600 | Command center greeting, clock (30px at 1360 or less) | Overview h1, `.t-2xl` (`--t-2xl`) |
| 22px/600 | Page title (20px at 1360 or less) | `h.pageHead` h1 (`--t-h1`) |
| 24px/600 num | Primary readout (job %, counters); `.stat.lg` is 28px. Big figures stay 24 to 28px | `h.stat`, `.t-xl`, `.pl .pct` |
| 15px | Live caption, event times, market values, gauge values, dialog titles | `.t-lg`, `.ev time`, `.mk .n b` |
| 13px | Body, rows, tree rows, menu items, status line under the title, display titles (600) | default, `.t-md`, `.t-body` (68ch max), `.page-head .sub`, `.mfd-head h3`, `.t-title` |
| 12px | Dense text: meta, row meta, buttons (600), chips, seg | `.t-sm`, `.t-meta`, `.btn` |
| 11px | Readouts, units, instrument labels, timestamps, table headers, tree group heads | `.t-xs`, `.ro` |

The scale was tightened on Oct 23 (about 15 to 20% smaller than before). Don't size section text above these roles; a hard-coded 15px body or 34px title in a section is a bug.

Names, times and short phrases that must not split get `.nw` (`<span class="nw">Dr. Ana Reyes</span>`). `--ink-3` is for labels and placeholders, never body copy.

### Shape, surface and line

- **Corners by role.** Not everything is rounded. Pick the radius from what the thing is:

| Role | Radius | Token | Examples |
|---|---|---|---|
| Sharp | 0 to 2px | `--r-sharp` 2px, `--r-display` 2px | `.mfd` displays and instrument panels, tables, readouts, meters, `.prog` bars, `.strip` segments, gauges, chart wells, `.task-card`, `.pill.tag` |
| Small | 4 to 6px | `--r-ctl` 5px | Buttons, inputs, chips, `.seg` (6px outer, 4px inner), tabs, menu items, row and tree hovers, rail buttons, tooltips, keycaps and checkboxes (3px) |
| Group | 8px | `--r-group` 8px | The bordered list surface on utility pages (`h.group`) |
| Medium | 10 to 12px | `--r-float` 10px | Floating layers: menus, submenus, mini chat, dialogs, toasts, the narrow tree popover, and the composer |
| Round | full | `50%`, `--r-pill` | Only the orb, avatars, dots and the mic |

  Never chamfer or cut corners, and never use a radius larger than 12px.
- **Surfaces**: `--void` canvas, then `.mfd` displays on `--display`, then `--raised` for selected rows, secondary buttons and menus. Don't nest displays. Inside a display, separate rows with 1px `--line` dividers, never with cards.
- **Lines**: 1px borders and dividers. Primary data strokes (gauge fill, progress) are 3–6px with square ends (sharp corners, like the meters they belong to). Instrument ticks are 0.8–1.4px in `--tick` or `--tick-hi`.
- **Shadow**: only floating layers (menus, mini chat, dialogs, toasts) carry `--shadow-float`.
- **Motion**: use `--motion-fast` (160ms) for controls, `--motion-ui` (220ms) for small surfaces, and `--motion-panel` (320ms) for columns, with `--ease-out`. Keep movement small and animate explicit properties. `shell/90-motion.css` applies these across all sections.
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
- `prefers-reduced-motion`: the shell cuts all CSS animations and transitions to 1ms and the orbs redraw at 8fps only while listening or speaking. If your JS animates (typing, counters, timers), check `matchMedia('(prefers-reduced-motion: reduce)').matches` and render the final state at once.

### Copy

- Buttons say exactly what happens: "Review", "Approve", "Draft a message", "Add account". The resulting toast reuses the verb ("Added Ally HYSA").
- Empty states give direction plus the action that fixes it (`h.empty`). Never a mood line or illustration.
- Keep meta short enough to sit beside its button ("From Recruiter"). Join with a comma or put it on a second line, never with a middle dot.
- Sample data is marked once, in the title bar. Don't mark it again on your page.


The selected Weather forecast is an existing exception for a decorative animated sky. Keep motion and color within that panel and keep the forecast data and controls as the foreground.
