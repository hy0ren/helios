# Helios flight deck style

Reference build: `flightdeck.html` (Command center overview). Shots: `../shots/fd-fix2-1440.png`, `fd-fix2-1280.png`, `fd-fix2-assist.png`, `fd-fix2-assist-1280.png`, `fd-fix2-listen.png`, `fd-fix2-listen-1280.png`.

**Direction:** a glass-cockpit display with a mild touch of precision instrument. It is flat, very dark and high-contrast, with large confident type and rounded touch-size controls, and it puts data first. Colour carries meaning; it is never decoration. Fine technical line work appears in only a few places. The orb is the one bold element. Everything else stays quiet.

## Colour

| Token | Hex | Role |
|---|---|---|
| `--void` | `#05080C` | Main canvas behind displays |
| `--bezel` | `#0A0E13` | Window chrome: title bar, sidebar, Helios panel |
| `--display` | `#0E141B` | Display (module) surfaces, inputs |
| `--raised` | `#151D26` | Selected rows, secondary buttons, menus |
| `--hover` | `#1A232D` | Hover fill |
| `--line` | `#1B2530` | Row dividers, gauge tracks |
| `--line-2` | `#2A3744` | Control borders, menu borders |
| `--tick` | `#3A4856` | Minor instrument ticks, sparkline baselines |
| `--ink` | `#EAF0F5` | Primary text, values |
| `--ink-2` | `#93A1AE` | Secondary text, readouts (7:1 on display) |
| `--ink-3` | `#7D8A97` | Tertiary text, placeholders, small labels (5.2:1 on display, 4.8:1 on raised). Never body copy. Ticks and baselines use the dimmer `#64727F` / `--tick` |
| `--ember` | `#FF8A1F` (hi `#FFB15C`) | **Helios and you.** Helios speaking, things that need your action, the primary button, the mic at rest (ember outline), the assist lock-on |
| `--arc` | `#3FA9FF` (hi `#8CCBFF`) | **The machine.** Telemetry, running jobs, gauges, progress, Helios listening to you (ring, state dot and the filled mic), focus rings |
| `--go` | `#3DDC97` | Nominal: online dots, market up |
| `--stop` | `#FF5C5C` | Warning: redline zones, market down, failures |

Proportions: about 90% neutrals, 6% arc blue, 3% ember, 1% go/stop. Ember fill is reserved for one or two actions per screen. If more than two ember fills are visible, demote the rest to secondary buttons.

### Status hierarchy

Every display title starts with a 6px status dot that says its level at a glance: green for nominal (Today, Markets, People), arc for in progress (Running now, Agent city), ember for needs you (Needs you).

| Level | Treatment |
|---|---|
| Nominal | Neutral text and a green dot. Flat `--display` surface, no border |
| In progress | Arc-blue fill on progress or gauges, with an arc-hi readout value |
| Attention (needs you) | Ember readout text (`2 waiting`), an ember-tinted display border (`rgba(255,138,31,.38)`) and an ember primary button. This is the only bordered display |
| Warning | `--stop` text or a redline arc. Never fill a whole display red |

Time-critical items (the next event within 15 minutes) set their time numeral in `--ember-hi` and add a short ember phrase ("in 8 min").

## Type

- **Barlow** 400/500/600: all UI text. It is a DIN-like sans with instrument-panel clarity.
- **Barlow Semi Condensed** 400/500/600 (`.num`): numerals and readouts, such as clocks, gauge values, prices, times and percentages. Always `tabular-nums`.
- No monospace face, no all caps, no tracked-out eyebrows, and no sci-fi display fonts.

| Step | Size | Use |
|---|---|---|
| `--t-2xl` | 34px / 600 | Page greeting, clock |
| `--t-xl` | 24px / 600 num | Primary readouts: job percentage, Agent city counters |
| `--t-lg` | 18px | Status line, live caption (16px at 1360 or less, `text-wrap: balance`, at most 2 lines), event times, market values, gauge values |
| `--t-md` | 15px | Body, rows |
| 14px | 14px / 600 | Display titles (kept small so values carry the hierarchy) |
| `--t-sm` | 13px | Meta, readouts, buttons (600) |
| `--t-xs` | 12px | Units, instrument labels |

Use sentence case everywhere. Buttons say what happens ("Review", "Approve", "Draft a message"), with no "→". Keep meta short enough to sit beside its button ("From Recruiter"). Names, times and short phrases that must not split get `white-space: nowrap` ("Dr. Ana Reyes", "in 8 min", "Herald at 5:30 AM"). Don't join meta strings with middle dots; use a comma or a second line.

## Shape and line

- Radii: controls `8px`, displays and menus `12px`, the mic and status dots fully round. Nothing is chamfered or square-cut.
- Lines: 1px borders and dividers. Primary data strokes (gauge fill, progress) are 3–6px with round caps. Instrument ticks are 0.8–1.4px.
- No drop shadows or glows on displays or the lock-on. The only shadow is on floating menus (`0 18px 48px rgba(0,0,0,.55)`).
- No gradients except inside the orb renderer.

## Layout

- The window follows Cursor: a 40px title bar (Helios centred, then "Sample data", system status and the panel toggle on the right). The sidebar is 240px, with section icons on top, the tree in the middle and gauges at the bottom. The main canvas sits in the middle, and the Helios panel docks right at 264px (232px at 1360px wide or less, where its status word is hidden and the dot colour carries the state) and can be hidden. The panel log starts at the top with a quiet "Today" divider and the day's earlier context (Herald's 5:30 AM briefing with three counts and an "Open briefing" button), then the latest exchange, so it never shows a dead void above the composer. The composer placeholder is just "Ask Helios"; the `/` and `@` hints sit in a line under it.
- Command center: a greeting row with the status line on the left and the clock on the right. Below it, a three-column deck: `minmax(214,252) | 1fr | minmax(214,252)` (`minmax(208,216)` at 1360 or less, which keeps the centre at about 336px at 1280). The left column holds action and machine displays (Needs you, Running now, Agent city). The right column holds the day (Today, Markets, People); Markets takes the leftover height and spreads its rows. Running now takes the left column's leftover height; Agent city's footer follows its content. Running now lists the 2 jobs (matching Jobs in the tree) and ends with a quiet line naming the 3 agents on background tasks, so the 5 working agents add up (at 1360 or less it shortens to "3 more running." with the names in a tooltip). The centre is the voice console. Never stack displays above or below the orb.
- A display is a flat `--display` surface with a 12px radius and no border (attention displays only add the ember border). Its header row has a 14px/600 title on the left and a 13px readout on the right (count or as-of time). Each display has one primary readout in the numeric face (job %, 24px; market value, 18px; event time, 18px; agent counts, 24px). Rows are separated by 1px `--line` dividers, not by nested cards.

## The voice console (the bold element)

- The orb renderer (`makeOrb`, `drawOrb`, `loop`, `proj`, `sph`) is copied verbatim from `content/app-v1.html`. Do not restyle it.
- The stage is sized with container queries: `height: min(100cqh - 236px, 100cqw + 24px)`, so the orb is as large as the column allows.
- The calibrated ring sits at 1.4× the orb radius. It has 120 ticks (3°), with majors every 30° and an index mark at 12 o'clock. A 112° level sector at 6 o'clock lights up with voice amplitude. A state label sits above the index.
- Below the ring, the voice bars get their own full-width row (36px tall, up to 560px wide) so the renderer's bar width comes out at about 3px at 1440 and 2px at 1280. Under them, one line of readouts: Mic input in dB on the left, Wake word status on the right. Then come the live caption (speaker name plus one or two balanced lines) and the 64px round mic, alone on the orb's vertical axis, with a one-line centred hint under it ("Click or hold Space, or say “Helios”"; while listening, "Click again or let go of Space to stop"). The ring, index mark, bars, caption and mic all share one centre line.
- The idle caption carries one forward-looking line that appears nowhere else ("I’ll nudge you at 9:57 to head over to Lab 214."). The greeting status line stays the only summary; don't repeat it in the caption.
- States change the ring colour and the dot. Idle is neutral ticks and a grey dot, labelled "Standing by". Listening is arc blue, with the mic filled arc blue (dark ink icon) and an arc halo, and the caption speaker becomes "You". Working and speaking are ember.

## Precision-instrument seasoning (rules)

Use it only where the thing really is a measurement. Allowed places:
1. **Calibrated ring** around the orb (above).
2. **Arc gauges** for capacity (memory, storage): a 270° sweep, a 3px arc-blue fill, outer ticks every 5% with majors at 0/50/100, a redline arc at 90–100% and a white index needle at the value.
3. **Step ticks** on job progress: one tick per step when steps are known (7), otherwise every 10%.
4. **Segment strips** for counts of discrete things (12 agents: filled arc for working, ember for waiting, outlined for scheduled).
5. **Sparklines** with a dashed baseline at the reference value (previous close). The end dot is green or red.
6. **Lock-on reticle**: a 1px ember outline (8px radius, 4px pad) with four 12px, 2px ember corner brackets drawn on its exact corners, no glow. The rect is clamped inside the parent display and below its header row.

Limit: at most one seasoning device per display. No decorative grids, crosshair backgrounds, scanlines, hex noise, glitch, neon glow or fake coordinates. Annotations must be real values.

## Components

- **Primary button**: ember fill, `#1A0C00` text, 32px tall, 8px radius. **Secondary**: `--raised` fill with a `--line-2` border.
- **Tree row**: 34px, 8px radius. Selected rows get `--raised`. Counts sit on the right (arc-hi for running, ember-hi for attention).
- **Section switcher**: 36px icon buttons, each with a `title` tooltip and `aria-label`. The selected one gets `--raised` and a 14×2px ember underline. Glyphs: Command center is a core with two orbit arcs (echoing the orb; the crosshair reticle is reserved for the assist field), Pillars is three plain columns without a pediment, Agent city is a skyline with peaked roofs and an antenna.
- **Helios panel**: a transcript log, not chat bubbles. The speaker name (ember for Helios, arc-hi for Daniel) and time sit above plain text. Suggested actions are secondary buttons. The composer has a textarea, a model picker (Auto), mic and send.
- **Assist menu** (right-click on any `[data-ai]`, or the context-menu key): lock-on on the item, then an "Ask about this…" field with an ember reticle icon. Below it come the item name and item-specific actions, a divider, then Summarize, Explain, Add to a project ›, Copy. Arrow keys move between entries; Escape or an outside click closes the menu and returns focus. With `#assist` in the URL it opens on "Send 3 internship applications", below the item's left edge, so the orb stays visible. When the menu opens from a display, its width is capped at the display's right edge plus 12px (280px max, 216px min), so it never covers the console's readouts.
- **Focus**: a 2px arc-blue outline with a 2px offset on everything.

## Motion

- Only the orb and ring move continuously. Nothing else animates on load.
- Mic halo: 1.6s ease-out pulse while listening.
- Caption text types in at 45–70ms per two characters.
- `prefers-reduced-motion`: the halo stops. The orb and ring redraw at 8fps only while listening or speaking, and stay as still frames otherwise.
