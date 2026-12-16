# Helios: master design

Status: **approved by Daniel** (Oct 23). The clickable prototype in `.superpowers/brainstorm/33920-1792503359/build/` is the visual reference. Later changes are dated where they appear. What each phase actually delivered is recorded at the top of its plan.

## 1. Intent

Helios is Daniel's personal AI hub and second brain. It is where he starts the day and does his work. It runs entirely on his M5 Mac Studio Ultra (256 GB RAM, 4 TB storage), and he reaches it from his phone.

It has four jobs:
1. **Run agents for him.** He gives a command ("build this website", "research internships") from the desk or the phone. The work runs on the Studio, keeps going after he walks away, and asks before doing anything outward-facing. Long-term the feel is Iron Man's JARVIS crossed with Spider-Man's suit AI (Karen / EDITH): a voice back-and-forth with an assistant named **Helios**.
2. **Brief him.** Every morning, plus weekly and yearly summaries: email action items, calendar, markets and his holdings, gold, political news, fitness goals, friends to reach out to.
3. **Keep his life organized** around five pillars: Professional, Social, Romantic (Alex), Financial and Wellness. He can add more.
4. **Track projects and side hustles,** current and past, and hand them to agents.

**Why local:** privacy (friends, money and health never leave the house), offline capability, and the hardware to run large models.

**Resilience principle (Daniel, Oct 22):** if everything were lost, Helios must be rebuildable from three things. The **code** is on GitHub. The **data** is in the Obsidian vault. **Model access** is just Daniel's subscriptions plus open models anyone can re-download. Nothing important may live only inside the app, a connector or a cache.

## 2. Goals, non-goals, anti-goals

**Goals**
- One place for the day: briefing, agents, life tracking and projects.
- Agents keep working when Daniel is away, and he can steer them from his phone.
- Personal data stays on the Studio in plain markdown he owns (an Obsidian vault).
- Works offline: a local model, local knowledge and the vault. Claude and Codex are used when the internet is available.
- One place to manage skills, MCP servers and instructions across all his coding tools.

**Non-goals (for now)**
- Multi-user support, or sharing with anyone else.
- Hosting in the cloud. Cloud is only for backing up code (GitHub).
- Replacing Obsidian. Obsidian stays an optional window onto the same files.

**Anti-goals (a failure even if it works)**
- Personal notes, finances or health data readable by any third party (the encrypted off-site backup, where only Daniel holds the key, is the one exception).
- Agents sending email, spending money, posting or applying anywhere without Daniel's approval.
- A UI that looks brutalist or like generic AI-startup "slop". It must feel like Stark tech while staying a professional tool.
- The assistant being called anything but Helios.

## 3. Constraints

- **Hardware:** the M5 Mac Studio Ultra is always on. The phone is the remote.
- **Model access:** Claude and OpenAI come only through Daniel's **subscriptions**, never API keys. That means the Claude Code CLI and Codex CLI, signed in and run headless. Cursor Agent runs on its own sign-in and remains walled off from local-only notes (Daniel, Nov 7). **DeepSeek Harness (`dsh`) replaces OpenCode as the planned additional coding harness (Daniel, Nov 9; integration pending).** It uses a selected local model; the harness choice does not require choosing DeepSeek model weights. It inherits the third-party-agent boundary: no local-only vault access, and no Anthropic or OpenAI HTTP providers. Local models come from Hugging Face; the general chat model will be an abliterated one, chosen as whatever is strongest at the time and swappable.
- **Coding tools:** Claude Code, Codex, Cursor, Antigravity and DeepSeek Harness (planned replacement for OpenCode).
- **Git policy:** stage only. Daniel commits and pushes himself.
- **Clean rewrite.** The old Python/PySide Helios app was deliberately removed. It's kept in git history and a stash (`pre-wipe backup`), and nothing is ported from it unless a later plan says so.

## 4. Architecture (decided)

```
 Phone (home-screen web app, later native)        Mac Studio
        │  Tailscale (private, encrypted)   ┌──────────────────────────────────┐
        └──────────────────────────────────▶│  Helios brain (always-on service)│
 Desktop app (Electron) ───────────────────▶│  · job runner + scheduler        │
                                            │  · model router                  │
                                            │    Claude Code CLI │ Codex CLI   │
                                            │    local models (MLX/llama.cpp)  │
                                            │  · briefing writer               │
                                            │  · connectors: Gmail, Calendar,  │
                                            │    markets, news                 │
                                            │  · tool-hub sync                 │
                                            │  · voice: STT/TTS, push to talk  │
                                            ├──────────────────────────────────┤
                                            │  Obsidian vault (markdown)       │
                                            │  Offline knowledge (Kiwix etc.)  │
                                            └──────────────────────────────────┘
```

- **Data flow (decided):** connectors only fetch data. The brain writes what they pull into the **Obsidian vault**, as notes and frontmatter (people, events, accounts, holdings, workouts, briefings, project metrics), and keeps it updated. **The vault is the source of truth.** The app reads from and writes to the vault through the brain, never straight from a connector. A connector can be removed without losing anything already in the vault. Fast-changing or bulky raw data, like transaction history and per-second workout streams, may live in a local cache or database next to the vault, with the vault holding the summaries.
- **One codebase, two ways in (decided):** the app is an **Electron** desktop app on the Studio. The brain also serves the same interface over **Tailscale**, so the phone opens it in its browser (installable to the home screen) with the same features. Electron itself only runs on the Mac.
- **The brain** is a background service on the Studio. It owns jobs, schedules, connectors and models, and it keeps running with no window open.
- **The desktop app** is Electron, with a Cursor-like layout (see §6). The phone uses the same UI as a home-screen web app over **Tailscale**; a native Expo app may come later for push notifications. Nothing is exposed to the public internet.
- **The vault** is the single store for personal data: plain markdown on the Studio. Sections, pillars and projects are folders, and a person, product or project is a note. It is never on GitHub. Backups: **Time Machine** on an external drive, plus an **encrypted off-site backup** (decided Oct 23), using Arq or restic to Backblaze B2 or a drive kept elsewhere. It is encrypted on the Studio with a key only Daniel holds, so the provider can't read it. This keeps the resilience principle true even if the house is lost. Syncthing (device to device) is optional if Daniel wants the Obsidian app on his phone.
- **Model routing:** Auto picks Claude, Codex or a local model per task. When offline, it falls back to local: a general model for chat and a coder model for builds. Daniel can force a model from the composer.
- **Offline knowledge:** Kiwix (Wikipedia, Stack Overflow, WikiMed, Gutenberg), DevDocs, OpenStreetMap and arXiv / PubMed abstracts, searched by the agent and fed into prompts as relevant passages.
- **Tool hub:** one master set of MCP servers, skills (SKILL.md) and AGENTS.md instructions. It syncs out to each tool's own config format, shows an inventory of what's installed where and what differs, and keeps secrets in the macOS Keychain.
- **Approvals:** every outward action (send, post, apply, buy, install) becomes a "Needs you" item. Phone notifications fire when something needs Daniel or a job finishes.

## 5. Sections (what's in the app)

This section mirrors the prototype's left icon rail, top to bottom. Each section has a page list in the sidebar; **+** at the bottom of the rail adds a section, and pillars and projects have their own "New" rows. ⌘1 to ⌘8 jump to the sections in this order.

### 5.1 Command center
- **Overview:** the voice console with the **orb at the center**, which Daniel talks to (click or hold Ctrl; tap on the phone). A greeting line says what's running and what needs him, with gauges around the orb (next event, memory, load, inbox, agents, uptime).
- **Jobs:** every agent job, filterable by status: running, waiting on you, scheduled, finished and failed. Approvals happen inline.
- **Studio health:** Mac Studio memory, chip temperature, storage, backups and services (including Tailscale).
- **Local models:** which models are loaded, memory free, load and unload, and which model is the offline default for each kind of work.
- **Offline knowledge:** the libraries kept on the Studio (Kiwix Wikipedia, Stack Overflow, WikiMed, Gutenberg, DevDocs, OpenStreetMap, arXiv / PubMed), their sizes and updates. Helios searches them first for facts.
- **Notifications:** every alert kept in one list, grouped Needs you / Today / Earlier, with filters (All, Needs you, Agents, System), Mark all read and inline Approve / Review. Toasts are recorded here so nothing disappears. The sidebar bell shows the unread count.
- **Activity log:** the system-wide history of what Helios and its agents did. An "Overnight" summary and 11 PM to 7 AM timeline answer "what happened while I slept"; below it, a day-grouped timeline with search and agent / tool / outcome filters. Each entry expands to its steps and what it touched, with "Open result" and "Ask Helios why".

### 5.2 Chats
Past conversations with Helios, moved out of the Command center into their own rail button. Each chat is a full-width transcript with rich blocks (plans, tables, code diffs, job cards), a reply box and "Save to vault". The Helios panel's history menu opens the same chats.

### 5.3 Briefings
- **Today:** Herald's 5:30 AM briefing: email to act on (with drafted replies and an explicit Send), calendar, markets, holdings and gold, politics and world news (neutral, with why it matters), today's wellness goals, and people to reach out to.
- **Calendar:** day, week and month views of Google Calendar with two-way sync. Add, edit and delete events; events that agents propose wait for approval.
- **This week** and **2026 so far:** the weekly and yearly reviews (training, spending, savings, goals on and off pace).
- **Past briefings:** archived daily briefings as notes.

### 5.4 Pillars
Daniel can add more pillars.
- **Professional:** Career (role pipeline, offers, recruiter threads, resume versions), Academic (classes, GPA, exams), Clubs, Research (the paper with Dr. Reyes) and Personal projects (links to Projects).
- **Social:** Friendship, Family, Professional network and Mentorship. People and groups, last hangout, cadence (every 7 to 60 days), birthdays, things to bring up, and drifting friendships.
- **Romantic:** Alex. Relationship timeline, dates, ideas, gifts, things to remember.
- **Financial:** Credit cards, HYSA, Checking, Brokerage and Retirement. Balances, due dates and autopay, fees, APY, flagged charges, holdings against the S&P 500, and contributions.
- **Wellness:** Health (sleep, resting heart rate), Fitness (marathon and triathlon training plan), Appearance (routines, products and reorders) and Mental (mood, stressors).

### 5.5 Projects
Side hustles and creative projects, current and past. Daniel can add more.
- **Overview:** every project with its stage and next step.
- **Active:** VYCE / Solace, Ivy West, Roblox Games, Drone, Personal Brand, Faceless Reels + Instagram, Amazon AI Books, Photography Business, **Posting** (long-form writing for Medium, Substack and LinkedIn from one draft) and Project HELIOS.
- **Past:** Sneaker resale and Calc tutoring, each with a retro and what carries forward.
- Each project has a status, next steps, notes from the vault, files, its agents (linked to its Agent city building), and can be handed to Helios.

### 5.6 Agent city
A live view of every sub-agent (14 to start, counting Hermes). Agents live in **buildings** per domain (VYCE / Solace, Photography, Career office, Research lab, Helios HQ); each building has floors where agents share a task.
- **City view:** the 3D city with each agent's state (working, waiting on you, scheduled, paused), plus Needs you, latest activity and next runs. On the phone it becomes a status list.
- **Buildings:** each agent's task, live log, outputs and schedule. Daniel can pause, redirect or brief it, and **New agent** adds one.
- **Live activity** (right now) and **Schedules** (what runs next, timers and always-on agents).
- **Permissions:** every agent has a written page of what it may do on its own, what needs approval and what it must never do (§7d). Settings links to each.

### 5.7 Connectors
The accounts Helios reads from. Every account is read-only unless Daniel approves more.
- **Linked accounts**, **Connection health** (sign-ins that expired, last full test) and **Recommended** (accounts worth linking next).
- **By pillar:** which linked accounts feed Briefing, Social, Wellness, Financial, Professional and Projects, and what's worth adding to each.

### 5.8 Plugins (tool hub)
One master set of skills, MCP servers and instruction files, synced to Claude Code, Codex, Cursor and Antigravity, with DeepSeek Harness replacing OpenCode as the planned additional sync target.
- **Overview** (what's in sync, differs, missing or waiting on approval), **MCP servers** (secrets in the macOS Keychain), **Skills**, **Tools** (what Helios can hand work to) and **Instructions** (AGENTS.md / CLAUDE.md, edited once and written into each tool's format).
- **Coding tools:** one page per tool showing what the hub installed there.

### 5.9 Across everything
- **The Helios panel** is docked on the right (⌘J): the orb, multiple chat tabs (like Cursor's agent tabs), quick actions (Brief me, Status, Agents, Calendar, Draft), attachments, `/` for skills, `@` for context, and a model and effort picker.
- **Right-click AI assist:** right-click any item for Helios actions (ask, summarize, draft, explain, add to a project) or a floating mini chat about that item.
- **Search and command palette (⌘K):** one box that searches pages, people, projects, agents, notes and chats, and runs commands.
- **One connection status** in the title bar (nominal, syncing, Studio unreachable, or offline on local models), with a banner on every page when something is wrong. Commands queue while the Studio is unreachable. "Sync now" lives in its popover and on the rail.
- **Toasts with Undo** for every change, and empty, loading and error states on every page.
- **Sidebar footer gauges:** Studio memory and storage.
- **Themes:** Helios (dark, the flight deck), Luna (darker, for night), Apollo (light, for day) and Auto, which follows the clock. Reduced motion is respected.
- **Phone layout** (under 640px): a bottom tab bar (Command, Alerts, Agents, Chats, More), a compact title bar, the page list and Helios panel as sheets, and 44px touch targets. Command overview, Jobs, Agent status, Notifications and the Activity log are designed for the phone; other pages just fit. It installs as a home-screen web app.
- **Data and permissions boundary:** pages read shared records rather than their own copies, so swapping mock data for the vault or the brain service doesn't change the UI (`app/DATA-CONTRACTS.md`, `app/models.d.ts`). Every agent action passes the permission check before it runs.

### 5.10 The `helios` CLI (added Oct 26)
An agentic harness in the terminal, working the way Claude Code does: Daniel types a task in a project folder, and Helios reads and edits files, runs commands, searches, and asks before anything risky, streaming every step. On top of that, it is an orchestrator: it can split work across subagents, each on the model that suits it, and save those setups as **teams**.
- **One engine, two clients.** Sessions run inside the brain, so they keep going when the terminal closes and can be reattached (`helios attach`). The terminal UI and the app's chat panel are two views of the same sessions.
- **Models (subscription-only, §3).** Helios runs its own tool loop on the local model (Qwen3.8 Flash Next, the only one by default, through its OpenAI-compatible server). Claude and Codex can't be called as raw APIs, so when a session or subagent uses them, Helios drives a headless Claude Code or Codex session and shows its tool calls and permission prompts in Helios's own UI, as if they were Helios's. The router (§4) and sensitivity rules (§7b) choose and restrict the model exactly as for chat.
- **Tools:** read, write, edit, glob, grep, bash, knowledge search, vault search, then (from Phase 5) the tool hub's skills and MCP servers, and `task` for subagents.
- **Permissions, like Claude Code:** modes `default` (ask before edits and commands), `acceptEdits` and `plan` (read-only); allow and deny rules per project; access limited to the working folder plus folders Daniel adds. Outward actions (send, install, publish) still go through the permission engine and an approval in the app or on the phone (§7d); money is never possible.
- **Teams (after Phase 5):** a team is an orchestrator model plus member roles, each with a model, tools and a review level, saved as a vault note. `helios run --team <name> "<task>"` uses one; Helios can propose a team from the task, its sensitivity, connectivity and how past jobs went, and Daniel edits or approves it. A team run can go to the background as a normal job (agents user, approvals on the phone, everything in the Activity log).
- **Scripting:** `helios -p "<task>" --output json` for one-shot, non-interactive use.

#### Look and feel
The CLI is the flight deck in a terminal: the same restraint, the same two signal colors, and instrument-panel readouts instead of chat bubbles. It must look like the Helios app, not like a generic AI terminal tool.

**Palette** (the app's tokens, 24-bit color, falling back to the nearest 256-color values):

| Token | Hex | Used for |
|---|---|---|
| Ember | `#FF8A1F` | Helios itself, the core glyph, anything that needs Daniel (permission cards, approvals) |
| Arc | `#3FA9FF` | Machines working: a running tool, a subagent in progress, live readouts |
| Ink | `#EAF0F5` | Daniel's text and Helios's replies |
| Ink 2 | `#93A1AE` | Tool lines, labels in the status strip |
| Tick | `#3A4856` | Rails, rules, the context gauge's empty cells |
| Go / Stop | `#3DDC97` / `#FF5C5C` | Passed and failed, used only on a status dot, never as a fill |

The terminal's own background is kept (no painted panels). On a light terminal (detected from the terminal's reported background, or `--theme apollo`), the palette switches to the app's Apollo tokens. `NO_COLOR` and `--plain` drop all color and box drawing, leaving plain text that reads well in logs and screen readers.

**The one memorable thing: the core.** A single braille-cell glyph beside Helios's replies stands in for the locked orb. It breathes slowly in ember while Helios is thinking (with a quiet "thinking on <model>" line before any text arrives), turns arc and steady while a tool runs, holds steady ember while a "Needs you" card waits, and rests in tick when idle. Everything else on screen stays still: no spinners, no animated banners, no color cycling.

**Layout.** Content is left-aligned on one column, with a 7-character gutter for speaker and status marks so text lines up like an instrument panel. Tool steps hang off a hairline rail, with right-aligned readouts (line counts, match counts, elapsed time, `+48 −3`). The status strip at the bottom is a row of readouts, with a dim label and a bright value, separated by spacing, never by dots or pipes.

```
 ⣾ helios                                         ~/code/portfolio  main

 you    add a booking form under the portfolio grid

 ⣷      I'll add the form as its own component and post it to the existing
        contact route.
          read    src/components/PortfolioGrid.tsx                142 lines
          search  "contact" in src/                                6 matches
          edit    src/components/BookingForm.tsx                +48  new file
          run     npm test                                     0:04  passed ●

 ╭ Needs you ───────────────────────────────────────────────────────────╮
 │ Run  npm install react-hook-form                                     │
 │ Adds a dependency to package.json and package-lock.json.             │
 │                                                                      │
 │ y  allow once      a  always allow npm install      n  deny          │
 ╰──────────────────────────────────────────────────────────────────────╯

 ›

 studio online    model local coder    edits ask first    context ▮▮▮▯▯▯▯▯ 31%
```

Teams show as a crew roster, one line per member, with live state and time on task:

```
 team  web-build                                      orchestrator  claude
   builder    claude code    edit, run      light review    ● working   2:14
   tester     local coder    run            no review       ○ waiting
   reviewer   codex          read           full review     ○ queued
```

**Details that keep it quiet:**
- Permission cards are the only boxed element on screen, in ember, so a request is never missed in a long transcript.
- Diffs show line numbers, with added lines in Go and removed lines in Stop at reduced brightness; long diffs fold after 20 lines with "34 more lines".
- Finished tool steps collapse to one line; the latest step stays expanded while it runs. Only commands carry a passed/failed dot; any failed step keeps its one-line reason. While a turn runs, the prompt shows "esc to interrupt" at its right edge.
- `--plain` / `NO_COLOR` writes "helios" in the gutter instead of the glyph, so logs and screen readers read cleanly.
- The wordmark shows once, on the first launch in a folder, as the app's angular HELIOS letters drawn in three rows of block characters; after that the header is one line.
- Works at 80 columns: readouts drop from the right (time first, then counts) rather than wrapping.
- Copy follows the app's voice: sentence case, plain verbs, errors that say what to do next ("The brain isn't running. Start it with `npm start` in the Helios folder.").

#### What makes it useful day to day
- **Project memory:** `HELIOS.md` in a project (plus any `AGENTS.md` / `CLAUDE.md` from the tool hub) is loaded into every session there; `/init` drafts one by reading the project.
- **Context from anywhere in Helios:** `@file`, `@note:<vault note>` (subject to sensitivity), `@briefing`, `@project:<name>` pull Helios's own data into a coding session.
- **Picks up where you left off:** sessions survive closing the terminal; `helios -c`, `--resume`, `attach`; the same session opens in the app's chat panel.
- **Knows the subscription limits:** the status strip shows when Claude or Codex is near or at its cap and which model a turn actually ran on, and why.
- **Tells you when it's done:** a long turn that finishes while the terminal isn't focused rings the terminal bell and posts a macOS notification (and a phone push for background team runs).
- **Small conveniences:** `/copy` copies the last reply, Ctrl+R searches prompt history, `!<command>` runs a shell command yourself without the model.

### 5.11 Added after the first build (November)
- **Mac menu bar:** the Helios icon and application menu offer separate **Restart brain** and **Restart Helios** commands. Brain restart preserves its configuration, closes resources cleanly and reconnects the desktop; app restart relaunches the desktop only. Restart controls belong to Electron's main process, with no renderer or phone restart access.
- **Settings:** every preference on one page; each control saves itself.
- **Usage:** a button by Sync summarizes each coding subscription's limits, and a page shows the detail.
- **Spaces:** sections and pillars added in the app, with their pages and notes, kept in the vault.
- **Trash:** deleted spaces, pages and notes can be restored until purged.
- **Chats** lists the real saved chats, the same store the Helios panel writes to.

## 6. Visual design (decided)

- **Direction:** "Flight deck with a mild touch of Precision instrument." It looks like a modern spacecraft or glass cockpit: very dark, flat and high contrast, with confident type, rounded touch-size controls, and a clear status hierarchy (nominal / attention / action). The seasoning is fine technical line work: gauges, tick marks, telemetry.
- **Colors:** ember orange means Helios or Daniel (and things needing him). Arc blue means machines working and live data.
- **The orb is locked:** a holographic fragment sphere (white-hot orange core, mixed orange and blue shell) with voice bars. Prototype: `.superpowers/brainstorm/*/content/orb-v5.html`.
- **Specs:** `app/style/FLIGHTDECK.md` and `app/DESIGN.md`. Reference screen: `build/style/flightdeck.html` in the frozen prototype.
- **Rejected:** v1 brutalist HUD, v2 soft "AI-startup" look.

## 7. Build order (decided)

1. Brain service, vault folder layout, and the Electron shell (port the prototype's shell).
2. Local models and offline knowledge, with chat in the Helios panel. This is the offline core.
3. Morning briefing: Gmail, Calendar, markets, news, then the weekly and yearly reviews.
4. Social pillar: people, groups and hangouts, from notes.
5. Agent jobs (Claude Code, Codex, local coder), approvals, phone access, and the tool hub.
6. Agent city, the remaining pillars, and projects.
7. Voice: speech-to-text and text-to-speech, push to talk through the orb console. No wake word (Daniel's decision, Nov 9).

## 7a. Financial data access (decided Oct 22)

- **Bank: read-only connection.** Helios can see balances and transactions, and nothing else. It never gets credentials or APIs that can move money. The connection uses Plaid's read-only products (Balance, Transactions, Investments, Liabilities). No payment or transfer products are enabled. The Studio stores the token in the Keychain.
- **Credit card bills: visible, never payable.** Plaid Liabilities shows each card's current statement balance, minimum payment, due date, last payment and APR. Helios shows the bill and reminds Daniel before the due date, but has no way to pay it: no payment product is enabled and no card or bank login is stored. Daniel pays in his bank's own app.
- **Investments: read-only through Plaid Investments.** Helios pulls holdings, share counts, prices, investment transactions and broker-reported cost basis. Plaid has no trading capability, so no trade or purchase is possible. Broker developer APIs (Schwab, Alpaca, IBKR and similar) are never used, because their keys can place orders.
- **Manual cost-basis overrides.** Aggregator cost basis is often missing or wrong, for example on old lots, transfers or reinvested dividends. Daniel can fill in or override cost basis per holding or lot, and his numbers win. Every figure shows its source: "from Plaid" or "entered by you".
- Agents may read financial data for briefings and the Financial pillar. They can never initiate a payment, transfer, purchase or trade, even with Daniel's approval.
- **Later, maybe: a dedicated agent spending account** (decided Oct 24). Daniel may open a separate account just for agents to spend from. Until then everything stays read-only. If it's added, it is the only money agents can touch, it gets its own limits and rules written here first, and every other account stays read-only.

## 7b. What data may leave the Studio (decided Oct 22: "some")

Every vault folder and connector carries a sensitivity level, and the model router enforces it:
- **Local only:** finances (balances, transactions, holdings), health and wellness data, and the private details in Social and Romantic notes. These are processed only by local models.
- **Cloud OK:** projects, coding, research, academics, career materials, Agent city work, and public data (markets, news). These may go to Claude or Codex.
- **Summarize first:** email and calendar. A local model first strips them down to the task ("reply to Dr. Reyes about the abstract"), and only that summary may go to the cloud.

Defaults are my call; Daniel can change the level per folder or source, and a single message can be forced local from the composer.

**Text messages (Daniel, Oct 28, fixed, not a default).** Only a local model may ever access anything from Messages: the text itself, who he messages, handles, dates, counts, "last contacted", and anything computed from them (drifting friends, reach-out reasons, the briefing's people list). None of it is exported, sent to Claude, Codex or any other provider, or summarized for the cloud; summarize-first never applies to it. Anything that carries it (People notes, Social and Romantic pages, the daily briefing) is local-only for chat, assist and the CLI. Only the brain's read-only connector opens the Messages database; CLI and agent tools can never read it, whatever folder they work in. Connector errors and the activity log never include handles, names or dates from Messages. It is stored normally in the Obsidian vault on the Mac (and in Time Machine); it just never goes to an outside service, so the off-site restic backup skips People notes, daily briefings and local-only chats.

## 7c. Data sources

Confirmed: **Gmail, Google Calendar, Obsidian vault** (the vault is Helios's own store, so it's always on), **Plaid** (read-only).

All of the following are confirmed (Oct 22):
- **Social:** Apple Contacts (birthdays, groups) and iMessage history, read-only from the Mac's local message database, for last-contacted dates. Together these make "drifting friends" automatic. iMessage content is local-only (§7b).
- **Wellness:** Apple Health export (sleep, heart rate, workouts), **Strava** (runs, rides, swims) and **Garmin Connect** (training load, HRV, sleep, body battery). Garmin is the source of truth for training metrics, Strava for activities and social; duplicates are merged by time. All local-only.
- **Professional:** GitHub (personal projects) and a LinkedIn data export (network).
- **Projects:** Etsy (print shop orders and revenue), YouTube Analytics (running channel), Shopify (clothing line, once it launches).
- **Briefing:** a market-data feed and a news source (builder's choice).

Every connector is read-only unless a later plan explicitly adds a write action, and any write goes through approval. **One exception, decided Oct 23: Google Calendar is read + write.** Briefings has a Calendar page where Daniel adds, edits and removes events, and those changes sync both ways with Google Calendar automatically, because his own edits count as his approval. An agent that wants to create, move or delete an event still asks first through "Needs you" (§7d).

### Possible future book and media archive (Nov 9; undecided)

Helios may eventually parse Anna's Archive and other sources to identify books and other media that Daniel and Helios consider important to preserve, and save selected material locally for offline access and reference. This remains an exploratory idea: whether to pursue it, which sources to use, what to retain and how to store it are undecided. No parser, connector or automatic download is approved or implemented by this note.

**Movies and flight viewing (Daniel, Nov 9; likely future workflow):** download movies Daniel wants onto the Studio, keep a local library there, then transfer selected movies to the device he takes on flights before departure. The travel copies should play entirely offline, without needing another internet download or a connection to the Studio. Device choice, transfer method, storage budget, playback app and any format conversion remain undecided. A future implementation should account for subtitles, audio tracks, file size and device compatibility, and verify that transferred movies play offline before a trip.

**Movie research reference:** Daniel supplied the [r/Piracy Movies & TV megathread](https://www.reddit.com/r/Piracy/wiki/megathread/movies_and_tv/) (reviewed Nov 9). It groups resources into desktop applications, direct downloads, streaming sites, torrent sites, live TV/sports and regional drama, plus discovery, tracking and subtitle tools. For the local-library workflow, it lists Plex and Jellyfin as media servers and Kodi as a player; Stremio and WebTorrent Desktop are also listed among desktop applications. Discovery/tracking references include JustWatch, Trakt and Letterboxd; subtitle references include OpenSubtitles, Subdl and Addic7ed. These are research leads from that page, with no tool or source selected or independently validated. Downloading, library management and transferring travel copies remain future work.

**Broader project research reference (Daniel, Nov 9; exploratory):** retain the [main r/Piracy megathread](https://www.reddit.com/r/Piracy/wiki/megathread/) as another discovery reference for resources Daniel may want to download or consult when building something. The page indexes books, software, tools, games, emulators, mobile resources, music, movies/TV and other media, and links to broader directories such as FMHY. Potential use in Helios includes saving useful reference material locally so a downloaded, locally running model can retrieve and cite that material while helping build a project (§7f, RAG compatibility). Exact resources, model use and integrations remain undecided; the link is a research reference, not an instruction to download or execute anything. Existing model-access, sensitivity and agent-permission rules still apply.

## 8. Calls made without Daniel (marked as my call; check these)

- **Apple Health export:** the Health Auto Export app (a small one-time cost). It pushes sleep, heart rate and workouts to the Studio automatically every day, which a Shortcut can't do reliably without a tap. Strava and Garmin cover training on their own; Health fills in sleep and everything else.

- **Tool hub takeover:** on first run it imports every tool's existing skills, MCP servers and instructions into the master set. Sync is a merge: it never deletes or overwrites anything it didn't create without showing a diff and getting approval. Tool-specific items that can't be translated stay where they are and are listed as "only in <tool>".
- **Subscription caps:** when Claude or Codex hits a usage cap, jobs fall back to the local models. If a job explicitly needs Claude or Codex, it waits and appears as "Waiting on limit" in Agent city. The scheduler tracks remaining usage, and round-the-clock agents default to local models.
- **Existing Obsidian vault:** if one exists, Helios works in its own top-level folder (`Helios/`) and never rewrites notes outside it without approval. Otherwise a new vault is created.
- **When the §10 questions are needed:** email and calendar before phase 3; financial data source before phase 3 (holdings in the briefing); health export before phase 6 and the briefing's wellness goals.

## 9. Left to the builder

- Language and framework for the brain service, and the Electron front-end stack.
- How the job runner drives the Claude Code and Codex CLIs headless.
- Vault folder and frontmatter conventions.
- The choice of market and news data sources.
- How Agent city is rendered.

## 7d. Agent permissions (decided Oct 23)

Every agent has a **realm**: the job, workspace and tools it was created for. For example, Builder's realm is the print shop repo and Claude Code; Scout's is web research for the clothing line.
- **Inside its realm, an agent works freely.** It can read and write files in its own workspace, run shell commands and install packages there, use its assigned tools, and do research.
- **Outside its realm, Daniel briefs it first.** This covers anything touching another domain or personal data: opening bank or brokerage documents, reading or writing email (including drafts), messaging anyone, reading another agent's workspace or local-only vault folders, deleting files outside its workspace, and changing system settings. The agent stops, appears in "Needs you" with what it wants and why, and proceeds only after Daniel approves or gives instructions.
- **Always forbidden:** payments, transfers, purchases and trades, whoever asks and even with Daniel's approval. Finances are read-only (§7a).
- Realms are edited in Agent city. A one-time brief can be turned into a standing permission for that agent.

## 7e. Hermes Agent (decided Oct 23)

Hermes Agent (Nous Research) runs as a **dedicated agent in Agent city**, in its own building with its own realm. It is sandboxed:
- It has no access to local-only vault folders.
- It has no community skill marketplace; it uses only its self-written skills and skills from the Tool hub.
- It follows the same "Needs you" approvals as every other agent.

**As built:** Hermes is treated like a cloud agent for vault access, even on a local model. Its `terminal` toolset is removed and the skills hub is off by configuration, so it can research and write through the Helios tools but can't run shell commands. Its messaging gateway and its own cron are not part of this setup.

OpenClaw is not used.

## 7f. Agent stack notes (Nov 9; context and harness decision)

Daniel pasted an AI-generated answer on building "Jarvis-style" agent setups: research, video, Etsy shops and Roblox games on DeepSeek-V4.1-Flash. It is recorded here as input. Claims were spot-checked on Nov 9, mostly against secondary sources. Where it conflicts with the rules above, those rules win. Suggestions remain context except for Daniel's explicit DeepSeek Harness decision below. Helios keeps its own name for all of this.

| Layer | The suggestion | Helios today | Take |
|---|---|---|---|
| **Model** | DeepSeek-V4.1-Flash on llama.cpp or MLX, on the 256 GB Studio | `ModelManager` runs `llama-server`; `POST /api/models` adds a GGUF from Hugging Face | **Conditional hardware fit; integration still needed.** Supported runtimes can keep Engram tables on SSD, with two-bit configurations estimated at 176–205 GB memory. The current loader checks 1.1 × the entire GGUF size and does not configure offloading. See the updated candidates below. |
| **Router** | LiteLLM to assign models per agent | The brain's router enforces §7b; agents and team members already pick models | Don't add it. A second router is a path around the sensitivity rules. |
| **Orchestrator** | Hermes or OpenClaw as the central daemon | The brain owns jobs, the scheduler, teams and the log; Hermes is one sandboxed agent (§7e) | Keep the brain as orchestrator. OpenClaw stays out. Hermes's own cron would bypass the Activity log. |
| **Coding harness** | DeepSeek Harness (`dsh`) replaces OpenCode (Daniel, Nov 9) | The existing OpenCode adapter remains as built: `bash` and web denied; no DeepSeek Harness adapter is implemented yet | Integrate `dsh` as a sandboxed coding tool under the brain, using a selected local model. Preserve agent realms, sensitivity checks, scoped approvals and the Activity log. Hermes gains no shell or new delegation path. |
| **Phone** | Telegram, Discord, Slack or WhatsApp gateways | Tailscale web app and web push | Don't add them. They would carry Helios's data through third parties (§7b). |
| **Research** | Search, scraping and browser MCP servers saving reports | Tool hub, agent realms, Scout and Hermes | Good first workflow. It needs only a hub entry and a schedule. |
| **Video** | Scripts chaining local TTS, image or video models and ffmpeg | Kokoro and ffmpeg are already part of voice setup | Workable for Faceless Reels as a tool in an agent's realm. Posting stays an approval. |
| **Etsy** | Etsy API v3 to draft and publish listings | `connectors/etsy.ts` is read-only (`shops_r transactions_r`) | Drafts could be a new write action with approval. **Publishing costs money:** Etsy charges [$0.20 per listing](https://www.etsy.com/legal/fees), reportedly on publish, and `purchase` is always denied (§7a). Agents stop at a draft and Daniel publishes. |
| **Roblox** | Rojo plus Studio MCP servers | Roblox Games is a starter project; the hub can hold MCP servers | Roblox has an [official Studio MCP server](https://create.roblox.com/docs/studio/mcp) with `execute_luau`; Rojo is a separate community tool. **Open question:** Studio runs in Daniel's login and agents run as other macOS users, so the connection across users needs a design. |
| **Dashboard** | A Next.js or React "mission control" | Command center, Jobs, Agent city, Activity log, Usage | Already built. Don't start a second UI. |

### DeepSeek Harness replacement (decided Nov 9; implementation pending)

Daniel chose [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness) instead of OpenCode for the additional coding harness. Upstream describes it as a plugin-based agent harness in developer preview; pin and validate the chosen version rather than assume stable interfaces.

- **Placement:** the brain remains the service, router, scheduler and approval authority. DeepSeek Harness is a job tool, not a replacement for the brain, the Helios UI or the `helios` CLI. Helios teams own delegation and all activity is recorded in Helios's log.
- **Models:** target the Studio's chosen local text/image-input model, subject to verifying the endpoint, chat template, tool protocol and image support. Qwen and GLM remain candidates alongside DeepSeek (§7f below); selecting the harness does not select a model. Claude and OpenAI remain accessible only through their subscription CLIs, never through `dsh` HTTP providers.
- **Boundary:** retain OpenCode's third-party-agent isolation: no access to local-only vault notes, sessions, credentials or unrestricted host paths. File access and commands stay inside the assigned workspace and agent realm. The current OpenCode restrictions remain the implementation baseline; this documentation change does not enable shell or web tools. Any later tool integration must enforce §7b/§7d and Helios approvals before actions execute; harness-local prompts cannot mint approvals.
- **Plugins and tools:** configure through the Tool hub and explicitly integrate allowed tools; upstream plugins do not acquire new privileges merely by being installed. Secrets remain in Keychain. Hermes stays sandboxed as in §7e, with no terminal access.
- **Migration:** replace the OpenCode adapter, tool-hub target and related app/CLI labels in a later implementation task. Verify temporary-workspace runs, streaming, cancellation, tool permissions, denied private-data access and Activity log coverage before switching the configured tool. No runtime migration or installation is performed by this design update.

### Local text and image-input model candidates (updated Nov 9)

**Preference and scope:** Daniel is leaning toward Qwen3.8-Flash-Next for responsiveness, with GLM-5.3-Flash and DeepSeek-V4.1-Flash-1017 as alternatives. Plan candidate evaluations around **one large model loaded at a time** on the 256 GB RAM / 4 TB Studio. A single general model may handle chat, coding, tool loops and answers grounded in retrieved sources; a separate coder is optional. This is a shortlist, not a final selection or an implemented runtime change. The Phase 2 defaults in §10 remain the as-built configuration.

| Candidate | Hardware fit | Reported speed and capability | Position for Helios |
|---|---|---|---|
| **Qwen3.8-Flash-Next** | [Unsloth UD-Q4_K_XL](https://huggingface.co/unsloth/Qwen3.8-Flash-Next-GGUF) is about 111 GB of weights; an [oQ6e Mac recipe](https://github.com/sethforprivacy/Qwen3.8-Flash-Next-M5-Ultra-oMLX) downloads about 147 GB. Both leave room for context and services. | The oQ6e recipe reports 118 output tokens/s on prose and 155 on new code, with MTP on an 80-core M5 Ultra / 256 GB; roughly 3,400–4,800 prompt tokens/s. [Qwen reports](https://huggingface.co/Qwen/Qwen3.8-Flash-Next) 58.7% DeepSWE 1.1, 62.5% SWE-bench Pro and 73.5% Toolathlon Verified. | **First speed-focused candidate.** Supports text and image input. Test it as the general model and coder before adding another specialist. |
| **GLM-5.3-Flash** | [GGUF options](https://huggingface.co/unsloth/GLM-5.3-Flash-GGUF) include UD-IQ4_XS at about 157 GB and UD-Q4_K_XL at about 200 GB of weights. Fits individually; the larger format leaves less context/runtime headroom. | An [optimized oQ4e Mac recipe](https://github.com/sethforprivacy/GLM-5.3-Flash-M5-Ultra-oMLX) reports 79–81 output tokens/s on fresh prompts and about 2,000–2,200 prompt tokens/s on an 80-core M5 Ultra / 256 GB, with MTP. [Z.ai reports](https://z.ai/blog/glm-5.3-flash) 63.4% DeepSWE 1.1, 56.3 NL2Repo and 78.4% Toolathlon Verified. | **Quality-focused challenger, not rejected for size.** Supports text and image input. Its published engineering/tool scores exceed Qwen's on these shared metrics; the cited Mac setup generates more slowly. |
| **DeepSeek-V4.1-Flash-1017** | [Unsloth's guide](https://unsloth.ai/docs/models/deepseek-v4.1-flash) estimates 176–205 GB memory for two-bit configurations with Engram on SSD; the IQ2_XXS download is about 300.5 GB. Near-lossless four-bit still needs about 305 GB memory with Engram offloaded, beyond this Studio without further offloading. | One [256 GB M5 Ultra report](https://github.com/antirez/ds4/issues/1239) measured 28–30 output tokens/s and about 1,380 prompt tokens/s on a 16.5K prompt with a resident two-bit build. This is one configuration, not a speed ceiling. [DeepSeek reports](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017) 77.0% DeepSWE 1.1, 42.3% Terminal-Bench 4.0 and 60.5% AutomationBench 1.0.6 for the original model. | **Heavy agentic alternative.** Supports text/image input with the appropriate vision components and runtime. Verify retained quality and latency of the exact quant; offloading Engram lookup rows differs from streaming ordinary expert weights. |

**Evidence limits:** speeds above are community measurements from specific optimized runtimes, checkpoints, contexts and speculative-decoding settings, not Helios measurements or a controlled head-to-head test. Edit/copy workloads may report much higher throughput than new output. Prompt processing, cache reuse, reasoning-token volume, tool execution and retries all affect completed-job time. Capability scores are publisher-reported original-model evaluations, not scores established for the cited Mac quantizations or abliterated derivatives. Harnesses and benchmark revisions differ; never compare Terminal-Bench 2.1 directly with 4.0. Compare task success and elapsed time on the Studio before selecting a default.

**Mathematics and proofs:** similar coding or GPQA results do not establish frontier-level research mathematics. Epoch reports [GLM-5.3-Flash at 17%](https://epoch.ai/models/glm-5-3-flash), [GPT-5.6 Sol at 83%](https://epoch.ai/models/gpt-5-6-sol) and [Opus 5.5 at 95%](https://epoch.ai/models/claude-opus-5-5) on FrontierMath Tier 4 v2 in its evaluated configurations. No comparable Qwen Flash-Next result was verified in this review. These are not proof-correctness guarantees or local-quant scores. Difficult derivations and proof work need independent checking; formal proofs need a proof checker. Eligible cloud work still uses the subscription CLIs, subject to §7b.

**Abliterated options:** community derivatives exist for both [Qwen Flash-Next (GGUF)](https://huggingface.co/apetersson/Qwen3.8-Flash-Next-Abliterated) and [GLM Flash (MLX)](https://huggingface.co/grant-ai/GLM-5.3-Flash-Abliterated-MLX-4bit). Reduced refusals do not establish better intelligence or retained tool, vision, math or grounding quality. Evaluate the exact derivative against stock weights before adopting it; stock throughput is not guaranteed for a different package. The general-model preference in §3 remains, and Helios's permissions and sensitivity rules remain independent of model refusals.

**RAG compatibility:** either Qwen or GLM can serve as the local answer generator over retrieved passages, and DeepSeek is also a candidate. Model choice does not replace document extraction, chunking, retrieval, optional reranking or source citations. As built, vault search uses SQLite FTS5 (`brain/src/index-db.ts`), and public-reference grounding uses query-word overlap with up to three passages (`brain/src/ground.ts`); semantic retrieval and learned reranking are potential additions, not already delivered by a model swap. Image-heavy documents need searchable extracted text/descriptions or multimodal retrieval, plus the relevant original images supplied to the vision model. Evaluate retrieval recall, faithful citations, unsupported-question handling and conflicting sources separately from general coding performance. All private-document processing follows §7b.

**Runtime work before adoption:** `ModelManager` currently launches GGUFs through `llama-server`, checks 1.1 × total file size, and does not configure MLX, Engram offload or vision projectors. The reported oMLX speeds need a separate integration; a GGUF download alone will not reproduce them. Validate model loading, peak memory, text/image requests, tool parsing, thinking history, prefix caching, cancellation and long multi-turn jobs using temporary data. This research update does not change the loader, routing, defaults or security invariants.

**Sensible order, once the Studio and agent users are set up:** a scheduled research job that files a report in the vault, then Roblox, then video. Etsy comes last because of the money rule.

## 10. Open questions for Daniel

- **Local models (resolved in Phase 2, general model changed Nov 19):** Daniel's call Dec 16: the app calls the local model by its own name, Qwen3.8 Flash Next, not Helios General. It is Qwen3.8-Flash-Next (Unsloth UD-Q4_K_XL, about 111 GB; Daniel's pick from §7f, replacing Huihui Qwen3.5-122B-A10B abliterated) and it is the only local model by default (Daniel's call Dec 4: Helios Coder, Qwen3-Coder-Next Q4_K_M, was dropped after trailing Flash-Next on every shared benchmark; with no coder model registered, code requests run on the same model). Models are swappable, and new ones can be added from Hugging Face. Also considered on Oct 22: Huihui-DeepSeek-V4-Flash-abliterated and Qwen3.6 27B. Kimi K3 and full DeepSeek V4 were too big to run locally.

### Desktop companion addition (October 30, 2026)

Daniel requested and confirmed a persistent Helios orb across all Mac apps and Spaces. Control + Shift + Space opens a compact chat with dictation. It continues the selected ordinary Helios chat and project-note context, or explicitly attaches visible foreground-window text through local OCR. Audio and screen-derived context stay local; sending remains explicit. This brings the dictation entry point forward from Phase 7 without adding wake-word listening, TTS, new model APIs, tool permissions or approvals. See `docs/desktop-companion.md` and `docs/superpowers/plans/2026-10-30-desktop-companion.md`.
