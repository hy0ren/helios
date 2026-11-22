# Utility pages cleanup: brief

Nov 22, 2026. Daniel: "the UI of a lot of the pages feels a little AI sloppy… it should match more closely to Claude Code, especially the utility pages." Flight deck (app/DESIGN.md) stays the system; this narrows how utility pages use it.

## Diagnosis

Utility pages were built from the dashboard kit: every block a `.mfd` display, laid out in two or three columns of uneven height, each row decorated with a category tag, an access tag, a status dot and a status word, plus telemetry seasoning (sparklines, rings) on pages that are lists. That is the SaaS-card look: busy and templated, and it hides the one thing on each row that matters.

## Direction: Claude Code's settings and lists

- **One column.** Wrap the page body in `<div class="u-col">` (780px, centered). No multi-column display grids on utility pages.
- **Groups, not displays.** `h.group(title, rows, { sub, actions })` gives a plain 13px/600 heading, an optional one-line description, and the rows inside one quiet bordered surface (`--bezel`, 1px `--line`, `--r-group` 8px). Rows are divided by hairlines. Don't use `h.panel`/`.mfd` on utility pages, except a single measurement display when the page really is about a measurement (Usage meters).
- **Rows.** `h.lrow(title, desc, trail, { href, lead, cls, attrs })`. Title in ink 500, description in ink-2 12px, one trailing thing on the right: a control (select, toggle, button), a value, or a status word. A link row gets a chevron. Keep existing `data-ai`, `tabindex`, `data-*` hooks by passing them in `attrs`.
- **One signal per row.** Show status only when it isn't nominal: a healthy connector shows its last sync time, a broken one shows "Token expired" in `--stop` and a Reconnect button. Drop "Healthy", "Running", "Connected" pills on rows that are fine. Category tags (Wellness, Financial…) become plain words in the description, or go away when the group heading already says it.
- **Quiet actions.** At most one `btn-primary` per page, only for something that needs Daniel. "Ask Helios about it" style buttons on utility pages become `btn-ghost` or move into the row's menu. Secondary actions sit at the right of the group header.
- **Tables** stay only for real tabular data (processes, log entries). Plain header row, no bars inside cells unless the bar is the value.
- **No seasoning on lists.** Remove sparklines, rings, tick strips and gauges from pages that aren't measurements. Studio health keeps exactly one instrument (the memory or health readout), the rest become rows with values.
- **Copy.** Sentence case. Descriptions say what the thing does for Daniel in under ~70 characters. No middle-dot meta strings; no ALL CAPS; no "→".
- **Unchanged:** tokens and colours (ember = needs Daniel, arc = machine working, go/stop), fonts, the shell, the title bar, the Helios panel, the orb and Command center Overview, data flow and every live API call, and test hooks (`data-set`, `data-ai`, ids, `aria-*`) that tests or the shell use.

## Pages

| Unit | Pages | Files |
|---|---|---|
| Settings | Command center > Settings | `sections/settings.{js,css}` |
| Usage, Trash | Usage, Trash | `sections/usage.{js,css}`, `sections/trash.{js,css}` |
| Log, Notifications | Activity log, Notifications | `sections/log.{js,css}`, `sections/inbox.{js,css}` |
| Connectors | Linked accounts, Connection health, Recommended, By pillar | `sections/connectors.{js,css}` |
| Plugins | Overview, MCP servers, Skills, Tools, Instructions, per-tool pages | `sections/plugins.{js,css}` |
| Command utilities | Jobs, Studio health, Local models, Offline knowledge | `sections/command.{js,css}` (not Overview) |

Dashboard-style pages (Overview, briefings, pillars, markets, weather, Agent city, chats) are out of scope for this pass.

## Dashboard pages (second pass, same day)

Daniel: "now do the dashboard pages too." Dashboards keep Flight deck displays (`.mfd`) — they are data-first pages — but lose the same templated habits.

Diagnosis from screenshots: ember "Ask Helios / Hand to Helios / Compare with Helios / Plan something" outline buttons on nearly every display; a big-number-small-label stat strip opening Briefings; chip walls (friend groups, category tags on every row); cards nested inside displays (VYCE / Solace boxes); decorative rulers and gauges; two and three columns of uneven height leaving dead space.

Rules:
- **Ember budget.** One ember primary per page, only for the thing that needs Daniel most. Every "ask/hand/compare/plan with Helios" action becomes `btn-ghost` (the Helios panel is where Daniel asks) — keep the action and its hooks, change its weight.
- **No stat strips** of big numbers with small labels unless the numbers are the page's subject; fold them into the page subtitle sentence otherwise.
- **No chip walls.** Filters of more than four options become one `<select class="input">` or a `.seg`; category/tag chips on rows become plain words in the meta line.
- **No nested cards.** Inside a display, separate with 1px dividers and rows, never boxes in boxes.
- **One instrument per page,** and only for a real measurement (the calendar time ruler on Today, a friendship cadence meter on a person, a balance trend on an account). Remove the rest.
- **Columns earn their place.** Two columns only when both hold comparable weight; a lone short display beside a long one goes into the main column. Don't leave a tall empty gutter.
- **Copy and type** as before: sentence case, no middle dots, no ALL CAPS, no "→", no eyebrows; trim description text to one line where possible.
- **Unchanged:** Command center Overview and the orb, Agent city's city art, the chats workspace (another session owns it), colours and tokens, data flow and every hook tests use.

| Unit | Pages | Files |
|---|---|---|
| Briefings | Today, This week, 2026 so far, past days, Calendar | `briefing.{js,css}`, `calendar.{js,css}` |
| Markets | Markets and its boards, quote, mood, real estate, search | `markets*.{js,css}` |
| Weather | Weather | `weather*.{js,css}` |
| People | Social and Romantic pillars | `people.{js,css}` |
| Wellness, Work and money | Wellness, Professional, Financial pillars | `wellness.{js,css}`, `workmoney.{js,css}` |
| Projects | Overview and each project | `projects.{js,css}` |
| Agent city | Live activity, Schedules, buildings (not the city art) | `agents.{js,css}` (not `agents-art*.js`) |
