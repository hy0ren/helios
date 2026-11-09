# Helios prototype: icon rail, Connectors, Plugins, density and top-pick features

## As built (checked Nov 9, 2026)

**Status: done.** All seven tasks and the cleanup pass landed in the prototype on Oct 23, before the app moved to `app/`.

- Agent city was left out because another session was editing it, so `.ac-who` and `.bd-sel` inputs stayed at 30px against the new 28px.
- Connectors shows 18 linked accounts because Plaid counts as three rows (bank, cards, investments). Rows with a name and description are about 43px, not 36px.
- Parked: the third tag on the Google Calendar row in Connectors is cut off mid-word.
- `app/DESIGN.md` still had a few old sizes when this pass ended (tabs, toasts, progress caps).

This note is the status record; the step checkboxes below were never ticked. Full log, local and not in git: `.superpowers/sdd/2026-10-23-ui-density-pass/progress.md`.

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md`. Daniel's requests of Oct 23 (binding):
1. "a lot of the fonts and boxes are too big. also not everything needs a rounded edge. some things can have sharper corners." The *style* of the UI stays his: this is a size and corner fix, not a redesign.
2. "add your top picks":
   - Mac Studio health panel (Figma)
   - Readouts on rings around the orb, with a state word and sub-meters (Figma)
   - Quick-command chips above the chat composer (Figma)
   - Connector health (Claude)
   - Message actions: copy, branch to new tab, pin to vault, read aloud (Claude)
   - A per-chat context meter (Claude)
3. "look at the Codex UI. on the left bar there exists all the icons for different things... move our Command Center, Briefings, Pillars, Projects, Agent City there". Two new sections are added:
   - **Connectors:** "a list of the accounts I've linked it to, a logo, as well as potential additional recommendation of things I could or should add".
   - **Plugins:** where the Tool hub UI moves (MCPs, tools, skills and instructions).

**Prototype root `$P`:** `/Users/danielmastick/Documents/GitHub/helios/.superpowers/brainstorm/33920-1792503359/build`

**Tooling:**
- `python3 $P/assemble.py --out $P/dist/index.html` (all units) or `--only a,b --out ...`
- `bash $P/check.sh <html> '<hash>'` must print OK
- `bash $P/shot.sh <html> '<hash>' <png> [w] [h]`, then view PNGs with Read

**References** (view with Read):
- Codex: `$P/shots/reference/codex-ui-ref.webp`
- Claude: `$P/shots/reference/claude-ui-ref.webp`
- Figma: `$P/shots/reference/figma-ref-1440.png`
- Current look: `$P/style/flightdeck.html`
- Docs: `$P/DESIGN.md`

## Global constraints

- **Keep:**
  - Daniel's current look and identity: the Flight deck dark palette, the ember = Helios / you and arc = machine meanings, the locked orb renderer (never edit the drawing code in `shell/20-orb.js`), the name Helios (never "Jarvis").
  - Every `Helios.*` API, data-ai right-click, and the QA hash flags `?assist=1`, `?minichat=1`, `?noagent=1`.
  - Do not adopt the Figma's purple / green accents, its grid and star background, or its app dock.
- **Density (about 15–20% smaller):**
  - Body / UI text 13px, dense 12px, meta 11px.
  - Page title 20–22px, big figures 24–28px, overview greeting 30–34px.
  - Controls 28px (compact 24px), list rows 32–36px, sidebar / tree rows 28px.
  - Panel padding 12px, grid gaps 10–12px.
- **Corners by role:**
  - **Sharp (0–2px):** data displays and instrument panels, tables, readouts, meters and progress, chart wells.
  - **Small (4–6px):** buttons, inputs, chips, tabs, menu items, row hovers.
  - **Medium (10–12px):** floating layers (menus, mini chat, dialogs, toasts) and the composer.
  - **Round:** only the orb, avatars, dots and the mic.
- **Section tree spec changes:**
  - New section `connectors` "Connectors", 6th in the rail, after Agent city: pages `linked` "Linked accounts" (default), `health` "Connection health", `recommended` "Recommended"; group "By pillar" with `pillar-briefing` "Briefing", `pillar-social` "Social", `pillar-wellness` "Wellness", `pillar-financial` "Financial", `pillar-professional` "Professional", `pillar-projects` "Projects".
  - New section `plugins` "Plugins", 7th in the rail: pages `overview` "Overview" (default; the former Tool hub matrix), `mcp` "MCP servers", `skills` "Skills", `tools` "Tools", `instructions` "Instructions"; group "Coding tools" with `tool-claude` "Claude Code", `tool-codex` "Codex", `tool-cursor` "Cursor", `tool-antigravity` "Antigravity", `tool-opencode` "OpenCode".
  - Command center loses `tools` "Tool hub" and gains `system` "Studio health". The old hash `#/command/tools` redirects to `#/plugins/overview`.
- **Linked accounts** (sample data, consistent with the spec):
  - Gmail, Google Calendar, Obsidian vault (local), Plaid (read-only: Chase, Amex, Ally, Fidelity)
  - Apple Contacts, iMessage (local, read-only), Apple Health (Health Auto Export)
  - Strava, Garmin Connect, GitHub, LinkedIn export, Etsy, YouTube Analytics
  - Claude (subscription), Codex (subscription), Tailscale
  - Shopify is "Not linked yet: link when Pace Club launches"
  - Garmin needs re-auth (token expired 2 days ago); everything else is healthy
  - Each shows a recognizable logo (inline SVG; simple-icons paths are fine) or a clean monogram tile
- **Recommended:**
  - Spotify (mood and focus context)
  - Oura or Whoop (only if he gets one)
  - Notion import (one-time)
  - Readwise (reading highlights into the vault)
  - Weather (morning briefing and run planning)
  - Todoist or Apple Reminders
  - Venmo read-only (shared expenses)
  - Each with why, which pillar it feeds, and data stays local / summary-only / cloud-ok
- **Git:** never run `git add`, `git commit` or `git push`. Edit files only.
- **Skills:** invoke the Skill tool with "frontend-design:frontend-design" before designing.
- **Verification for every task:**
  - check.sh OK on every page touched
  - shot.sh at 1440x900 and 1280x800 of touched pages, viewed with Read

## Tasks

### Task 1: Codex-style icon rail and new section scaffolding

Files: `$P/shell/body.html`, `$P/shell/10-core.js`, `$P/shell.html` CSS, `$P/shell/15-frame.css`, `$P/DESIGN.md`.

- Replace the horizontal section switcher at the top of the sidebar with a **vertical icon rail on the far left**, like Codex: about 52px wide, full height, under the title bar.
  - **Top:** the 7 section icons (Command center, Briefings, Pillars, Projects, Agent city, Connectors, Plugins), each with a tooltip and the ⌘1–⌘7 hint.
  - **Then:** a divider and the "+" for adding a section; user-added sections appear above the "+".
  - **Bottom:** an avatar "DM" (opens a small menu: Settings, Theme, Sign out (disabled)), and above it a sync / download status icon.
  - **Active section:** an ember indicator on the rail edge plus a filled icon background.
- The tree column sits to the right of the rail:
  - At the top: the section name with a chevron, plus bell and search icon buttons, like Codex's "Codex ⌄  🔔 🔍".
  - Then the tree.
  - Memory and storage gauges stay at the bottom.
- Update the section/tree spec exactly as in Global constraints. Add the `#/command/tools` redirect. Provide icons for connectors (plug) and plugins (puzzle / blocks).
- `Helios.sections` and `⌘1–⌘7` must follow the new order. The new pages render the generic view until Tasks 4–5.
- Update DESIGN.md to describe the rail.
- Verify on: `#/command/overview`, `#/briefing/today`, `#/pillars/social%3AFriendship`, `#/agents/city`, `#/connectors/linked`, `#/plugins/overview`, `#/command/tools`. The last one must land on the plugins overview.

### Task 2: Density and corner fix (shell)

Files: `$P/shell.html` CSS, `$P/shell/*.css`, `$P/DESIGN.md`.

- Re-tune the tokens and every shared component to the Density and Corners values: buttons, pills, chips, inputs, seg, rows, tables, .mfd displays, stats, progress, gauges, checklist, empty states, page head, rail, tree, Helios panel, composer, menus, mini chat, dialogs, toasts, tooltips.
- The look must stay recognizably the same product, only tighter and crisper.
- Update DESIGN.md's scale and add a corner-by-role table.
- Verify on: `#/command/overview`, `#/briefing/today`, `#/pillars/financial%3ACredit%20cards`, `#/agents/city`, `#/projects/p-clothing`, at both sizes.

### Task 3: Helios panel top picks

Files: `$P/shell/30-panel.js`, `$P/shell.html` CSS, `$P/shell/40-assist.js` (only if needed), `$P/DESIGN.md`.

- **Quick-command chips** in a row above the composer: "Brief me", "Status", "Agents", "Calendar", "Draft". Clicking one sends that prompt in the current tab, and Helios.compose answers it sensibly.
- **Message actions:** on hover or focus of a Helios entry, show small icon buttons: Copy (copies and toasts), Branch (opens a new tab seeded with the thread up to that message), Pin to vault (toasts "Pinned to Helios/Pinned"), Read aloud (makes the orb talk via Helios.orb.talk for the message length). Show the mono timestamp beside them.
- **Context meter** for the active tab: a thin meter with "Context 31%" in the panel header row or under the tabs. Its value is based on the thread length and goes up as messages are added.
- **Composer:** "+" attach stays on the left. A model chip "Auto ⌄" and an effort label "Medium" sit under the input, like Codex's "GPT-6.1 Sol Medium ⌄". Mic and send stay on the right.
- Verify: `#/briefing/today` (panel visible), plus `?minichat=1`. Click-test chips, branch and context growth with a small headless script or by reasoning through the code. Report what was verified and how.

### Task 4: Command center: orb readouts and Studio health

Files: `$P/sections/command.js`, `$P/sections/command.css`.

- **Overview:**
  - Around the locked orb, add an SVG overlay with 2 thin concentric rings and 6 small value readouts: memory 67%, load 42%, agents 5/13, inbox 31, next event 8 min, uptime 4d 6h. Use the mono readout style. The orb renderer stays untouched.
  - Under the orb: a state word from Helios.orb state ("Standing by" / "Listening" / "Speaking") in small letter-spaced uppercase, plus 4 segmented sub-meters (Voice, Model, Agents, Network).
  - Keep the mic and caption. The surrounding displays shrink per Task 2.
- **New `system` page, "Studio health"** (Figma system-monitor idea, Helios content):
  - a health ring with uptime and chip temperature
  - live mini-cards with waveforms for GPU, unified memory (171 of 256 GB), CPU and network
  - a "Top processes" table: Helios General 235B (122 GB), Helios Coder (44 GB), Kiwix (3.1 GB), brain service, Builder (Claude Code), Recruiter (Codex), with CPU % and memory
  - services status: brain, model server, Kiwix, Tailscale, backup (last Time Machine + off-site run)
  - Streaming values use intervals cleaned up on unmount.
- Remove the old `tools` view from command.js. Plugins takes it in Task 5, so keep its code available for Task 5 by moving it, not deleting it.
- Verify `#/command/overview` (and the listening state if a QA flag exists), `#/command/system`, both sizes.

### Task 5: Plugins section (Tool hub moves here)

Files: new `$P/sections/plugins.js` and `$P/sections/plugins.css`. Move the tool-hub code out of `command.js` and re-scope its CSS to `.sec-plugins`.

- **overview:** the former Tool hub matrix (items × 5 coding tools: installed / differs / missing / needs approval), "Sync all" and "Import from tools", plus a detail drawer.
- **mcp:** MCP servers list with name, transport, which tools have it, status, env / secrets "in Keychain", and an "Add MCP server" dialog.
- **skills:** SKILL.md skills with description, source (yours / imported / Hermes-written), and the tools each is linked into.
- **tools:** CLI and agent tools Helios can call: Claude Code, Codex, OpenCode, local coder, Hermes. Each shows auth state (subscription), version and default realm.
- **instructions:** the AGENTS.md / CLAUDE.md editor view with a diff against each tool's copy.
- **tool-\* pages:** a per-tool view of everything installed there, with its config path.
- data-ai on every item. Respect the density and corner rules.
- Verify every plugins page with check.sh, plus screenshots of overview, mcp and skills at 1440 and 1280.

### Task 6: Connectors section (new)

Files: new `$P/sections/connectors.js` and `$P/sections/connectors.css`.

- **linked** (the default; the focal page):
  - A list or grid of every linked account from Global constraints. Each shows its logo, name, what it provides, the pillar(s) it feeds, its access level as a clear pill ("Read-only", "Local only", "Summary to cloud", "Subscription"), last sync and status.
  - Garmin shows "Reconnect" (ember). Shopify shows "Link when you launch".
  - A header summary: "18 linked, 1 needs attention".
- **health:** connection health over time: per-connector last sync, next sync, errors in the last 7 days, token expiry dates, and a "Test all connections" action.
- **recommended:** the Recommended list from Global constraints. Each card shows why, the pillar it feeds, where its data goes, setup effort and a "Link" button that toasts "Opens setup in the real app".
- **pillar-\* pages:** the connectors that feed that pillar, plus recommendations for it.
- Make it obvious that money connectors can never pay or trade.
- data-ai with data-ai-kind="connector" on each item. Respect the density and corner rules.
- Verify every connectors page with check.sh, and screenshot linked, recommended and health at 1440 and 1280.

### Task 7: Section density and corner conformance (batch)

Files: `$P/sections/{briefing,people,wellness,workmoney,projects,agents}.css` and `.js` (markup only where needed).

- Remove section-level hard-coded sizes that fight the new scale (font sizes, paddings, radii, heights) and apply the corner-by-role system.
- Nothing may overflow or clip at 1280x800. Agent city keeps its visual and only its chrome tightens.
- Verify every page id in the tree spec with check.sh, and screenshot at least two pages per section at 1440x900 and one at 1280x800.
