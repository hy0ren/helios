> **SUPERSEDED. Do not use.** This file describes the rejected v2 style. The approved direction is `style/FLIGHTDECK.md` and `style/flightdeck.html`; the implemented system is `DESIGN.md`.

## Scores

| Proposal | (a) Taste fidelity | (b) All-day usability | (c) Distinctiveness | (d) Buildability | Total | Verdict |
|---|---|---|---|---|---|---|
| 1. Holotable (stark-lab) | 9 | 8 | 7 | 9 | 33 | Winner. It has the clearest Stark-workshop idea that still feels calm. Orange and blue each carry a fixed meaning. The lit bottom edge is a real signature. Agent city as blueprint line work is easy to build in SVG. Weak spot: Sora with a second geometric sans is a common "futuristic" pairing. |
| 2. The lens (karen-hud) | 9 | 7 | 8 | 6 | 30 | The best Karen idea: spoken captions with clickable entity tokens. Also good are the reticle staying on the item while its chat is open, and the "+ desk". Costs: the centered hero, a wide display face that tires over a long day, and too much motion (vignette shifts, word-by-word reveal, motes everywhere). |
| 3. Lit from within (pro-tool) | 7 | 9 | 8 | 8 | 32 | The most disciplined usability system. The best context menu (an inline ask field). Archivo's width axis is a good, uncommon choice. Overall too quiet for "Iron Man", and the soft-volume city is harder to make look good. Grafts: Archivo for the UI, the ask field, the money and number rules, a separate caution color, the hidden-panel orb button, the collapsing orb zone, and suggested questions in the mini chat. |

# Helios design direction

## 1. Concept

**Helios is a holotable in a dark workshop.** Light rises from under the work, passes through soft rounded glass, and gathers wherever Helios is paying attention.

Two colors have fixed meanings, and they never decorate:
- **Ember orange** means Helios or you: attention, speech, your next action, focus.
- **Arc blue** means the machine: agents running, live data, links, structure.

The base is calm, the way Claude and Cursor are calm. Everything is rounded, nothing is boxed for the sake of it, and docked surfaces are separated by tone rather than lines. The cinema shows up only in three places:
- the orb
- the right-click lock-on
- Agent city

**The five sections.** Daniel asked to *add* a fifth section, so the four existing sections stay and Agent city becomes the fifth:
1. Command center
2. Briefings
3. Pillars (life areas, including money)
4. Projects
5. Agent city

"+" adds his own sections.

**Voice.** Short, warm, a little dry. Helios speaks in one or two sentences and names real things. Example: "Marcus's birthday is Friday and it's been five weeks. Want a draft that beats 'hbd'?"

**Sample data.** The prototype's clock is Tuesday, October 20, 2026, 9:52 AM. "Sample data" appears exactly once, in the title bar.

## 2. Color tokens

Paste this block into the shell unchanged. Builders reference tokens only and never write raw hex.

```css
:root{
  /* surfaces */
  --workshop:#05080D;   /* app base: title bar, sidebar, gutters between sheets */
  --sheet:#0B1119;      /* elevation 1: main canvas sheet, Helios panel */
  --slab:#121A25;       /* elevation 2: raised groups you act on, composer, selected tree row, user bubble */
  --lift:#1A2331;       /* elevation 3 solid: tooltips, menus inside glass, glass fallback */
  --float:rgba(26,35,49,.80);          /* glass: menus, mini chat, dialogs, toasts */
  --float-blur:blur(20px) saturate(140%);
  --line:rgba(237,242,247,.07);        /* the only border color */
  --line-strong:rgba(237,242,247,.12); /* hover/focus-within borders, input borders */
  --hover:rgba(237,242,247,.04);
  --press:rgba(237,242,247,.07);
  --inset:rgba(237,242,247,.03);       /* chart wells, code, quoted context */
  /* text */
  --text:#ECEEF1;       /* primary */
  --text-2:#A3B1C2;     /* secondary, icons */
  --text-3:#7B8899;     /* meta, placeholders; 12px+ only, >=4.8:1 on --sheet */
  /* accents (from the orb) */
  --ember:#FF8A1F;  --ember-hi:#FFA647;  --hotcore:#FFD27A;  --ember-ink:#1A0D02;
  --arc:#3FA9FF;    --arc-pale:#BFE6FF;
  --ember-tint:rgba(255,138,31,.13);   --arc-tint:rgba(63,169,255,.13);
  /* status */
  --mint:#59D3A2;  --mint-tint:rgba(89,211,162,.12);
  --coral:#FF6F7D; --coral-tint:rgba(255,111,125,.12);
  --caution:#E8C547; --caution-tint:rgba(232,197,71,.12); /* always with an icon */
}
```

**Meanings, enforced:**
- **Ember:** the primary button (at most one per view), Helios identity, the lock-on, focus rings, "Needs you".
- **Arc:** running or working, live dots, links, charts, progress, system actions.
- **Hotcore:** highlights only (primary button sheen, the lock-on flash, ember text on ember tints). It is never used for warnings.
- **Status colors:** mint, coral and caution are for status only. Mint and coral sit on the number or the pill, never on a large fill.

**Translucency.** Only floating layers (context menu, mini chat, dialog, toast) use `background:var(--float); backdrop-filter:var(--float-blur)`.
- Never stack glass on glass. A menu opened inside a mini chat uses solid `--lift`.
- Under `@media (prefers-reduced-transparency: reduce)`, or when `backdrop-filter` is unsupported, use solid `--lift`.
- Docked surfaces (sidebar, main sheet, Helios panel) are opaque.

**Glow** is a box-shadow halo of 16px at most. It appears in exactly six places:
1. the orb
2. the lock-on ring
3. live agent dots (`0 0 6px var(--arc)`)
4. the composer while listening or thinking
5. lit windows in Agent city
6. the "Needs you" ember edge

Text never glows.

**Gradients are allowed only in:**
- the orb
- the primary button (`linear-gradient(180deg,var(--ember-hi),var(--ember))`)
- the projection pool: `radial-gradient(closest-side, rgba(255,138,31,.07), rgba(63,169,255,.035) 55%, transparent)`, under the overview orb, the panel orb and the Agent city disc
- the lit bottom edge of slabs
- progress fills (`--arc` to `--arc-pale`)
- sparkline area fills (`--arc` at 14% fading to 0)

Orange and blue never blend outside the orb.

## 3. Type

Google Fonts, one request:
`https://fonts.googleapis.com/css2?family=Sora:wght@300;400;500&family=Archivo:wdth,wght@62..125,100..900&family=JetBrains+Mono:wght@400&display=swap`

**Faces:**
- **Sora (display).** Geometric with round bowls. At light weights and large sizes it reads as projected light. Used for the greeting, page titles, big figures, the panel's "Helios" title, dialog titles and building names.
- **Archivo (all UI and body).** A crisp grotesque, clearly distinct from Sora. It uses `font-variation-settings:"wdth" 100`, and `"wdth" 92` for dense tables and agent logs. This is the work face.
- **JetBrains Mono 400.** Only in code blocks and agent log tails, never for labels or numbers.

| Role | Family | Size/line | Weight | Tracking | Notes |
|---|---|---|---|---|---|
| Greeting | Sora | 48/52 | 300 | -0.02em | Overview only |
| Page title | Sora | 26/32 | 400 | -0.01em | One per page |
| Building / dialog title | Sora | 20/26 | 400 | -0.005em | |
| Big figure | Sora | 34/38 | 300 | -0.01em | tnum |
| Helios caption | Archivo | 17/27 | 450 | 0 | Overview briefing, max 60ch |
| Section heading | Archivo | 15/22 | 600 | 0 | Group titles on sheets |
| Body / chat | Archivo | 14/22 | 400 | 0 | Max 68ch |
| UI (rows, buttons, tree) | Archivo | 13/18 | 500 | 0 | |
| Dense (tables, logs) | Archivo wdth 92 | 13/18 | 450 | 0.005em | |
| Small / meta / pill | Archivo | 12/16 | 500 | 0.01em | Minimum size anywhere |
| Code / log | JetBrains Mono | 12/18 | 400 | 0 | |

**Numbers:**
- Every updating or aligned number uses `font-variant-numeric:tabular-nums lining-nums` and is right-aligned in columns. If Archivo's tnum fails the visual check, set table figures in Sora 400 13px.
- Money keeps its cents, and the cents are set in `--text-2` (`$1,284.17`).
- Deltas are signed, with a true minus U+2212 for negatives (`+0.42%`, `−0.35%`). They are colored mint or coral and paired with a 10px chevron up or down, so color is never the only cue.

**Case.** Everything is sentence case, including tree group headers and the title-bar wordmark ("Helios" in Sora 500 15px).

## 4. Shape and depth

**Radius follows hierarchy.** Nested shapes step down: inner radius = outer radius minus padding, never below 6.

| Token | px | Used for |
|---|---|---|
| `--r-float` | 20 | Mini chat, dialog |
| `--r-sheet` | 18 | Main sheet, Helios panel |
| `--r-composer` | 16 | Composer, toast, user chat bubble (6 at bottom-right) |
| `--r-slab` | 14 | Slabs, context menu, agent desks, Agent city interior floor |
| `--r-ctl` | 10 | Buttons, inputs, list-row hover, inset wells, switcher icons, segmented track |
| `--r-item` | 8 | Tree rows, menu items, tooltips, segmented thumb |
| `--r-xs` | 6 | Keycaps, thumbnails, progress tracks |
| `--r-pill` | 999 | Pills, chips, avatars, entity tokens, mic and send buttons |

**Borders.** 1px `--line` on sheets, slabs and floating layers.
- There are no borders on tree rows or list rows, and no divider between shell regions; the 8px `--workshop` gutter separates them.
- Tables use 1px `rgba(237,242,247,.045)` row separators and no vertical rules.

**Lit bottom edge (signature).** Every `.slab` gets:
```css
.slab{position:relative;background:var(--slab);border:1px solid var(--line);border-radius:14px;box-shadow:inset 0 1px 0 rgba(255,255,255,.035)}
.slab::after{content:"";position:absolute;left:14px;right:14px;bottom:-1px;height:1px;background:linear-gradient(90deg,transparent,rgba(63,169,255,.30),transparent);pointer-events:none}
.slab.needs-you::after{background:linear-gradient(90deg,transparent,rgba(255,138,31,.55),transparent)}
.slab.needs-you{box-shadow:inset 0 1px 0 rgba(255,255,255,.035),0 8px 28px -12px rgba(255,138,31,.22)}
```
At most one `.needs-you` slab per view.

**Shadows:**
- Docked surfaces have no drop shadow. Sheets get only `inset 0 1px 0 rgba(255,255,255,.03)`.
- Floating layers: `0 24px 64px -16px rgba(0,0,0,.72), 0 2px 6px rgba(0,0,0,.40), inset 0 1px 0 rgba(255,255,255,.05)`.
- Nothing else casts a shadow, and nothing lifts on hover.

**Focus** (every interactive element):
```css
:focus-visible{outline:2px solid rgba(255,138,31,.9);outline-offset:2px}
```
Inputs and the composer use a ring instead of the outline: `border-color:rgba(255,138,31,.6); box-shadow:0 0 0 3px rgba(255,138,31,.18)`.

**Scrollbars.** 8px wide, transparent track, thumb `rgba(237,242,247,.12)` at r999, `.2` on hover.

## 5. Motion

**Tokens:**
```css
--ease-out:cubic-bezier(.2,.8,.2,1);
--ease-lens:cubic-bezier(.16,1,.3,1);
--ease-io:cubic-bezier(.4,0,.2,1);
--t-fast:120ms; --t-base:180ms; --t-emph:260ms;
```

| Motion | Spec |
|---|---|
| Hover and press | Background color only, 120ms. Nothing moves. |
| Section switch | Tree and canvas crossfade, 140ms. Nothing slides. |
| Segmented thumb, tab | Thumb slides, 180ms `--ease-out`. |
| Lock-on (right-click) | A ring element is placed at the target rect + 3px, with radius = target radius + 3. Border 1.5px `--ember`, glow `0 0 12px rgba(255,138,31,.35)`. Its animation starts at scale 1.08, opacity 0, border `--hotcore`, and ends at scale 1, opacity 1, border `--ember`, over 220ms `--ease-out`. |
| Context menu open | Opens at the cursor, transform-origin at the cursor corner. Scale .96 to 1 and opacity 0 to 1, 160ms `--ease-out`, starting together with the ring. Closing is an 80ms fade. |
| Mini chat spawn | Grows from the source item's rect to its own rect (FLIP transform), 260ms `--ease-lens`. A single 1px light sweep (`--hotcore` at 50%) crosses the top edge once over 600ms. Closing shrinks toward the source item, 180ms. |
| Panel hide/show (⌘\\) | The Helios sheet fades and moves 24px, 200ms `--ease-out`. The main sheet's width animates at the same duration. |
| Live heartbeat | Running dots breathe from opacity .6 to 1 over 2.4s `--ease-io`, infinite. |
| Composer thinking | The border breathes ember from 30% to 60% over 2.4s, only while a reply is pending. |
| Toast | Rises 8px and fades in over 180ms. Stays 5s; hovering pauses it. |
| Agent city | Lit windows pulse from opacity .78 to 1 over 4–6s, staggered by agent index. A state change crossfades over 600ms. Handoff motes travel the HQ paths: at most 2 at a time, 2.8s each, `animateMotion`. Clicking a building runs a 320ms `--ease-lens` camera move (SVG viewBox tween), then a 140ms crossfade to its interior. |
| Overview first load | One orchestrated moment: the orb starts with `talking` for about 4s while the caption fades in at 400ms, then the lower groups fade in together at 700ms. There is no per-item stagger, and it runs only once per day (sessionStorage flag in try/catch). |
| Parallax | None. |

**Reduced motion** (`prefers-reduced-motion: reduce`):
- The orb draws one frame at `t=12.4` and stops its loop. The voice bars draw one static low frame.
- The heartbeat and window pulses become solid. Motes are hidden.
- The lock-on ring appears at its final state. The menu, mini chat, dialogs and panel appear with an 80ms opacity change, or instantly.
- The camera move becomes a crossfade, and the first-load sequence is skipped.

## 6. Layout

### Shell (1440×900)

```
┌ --workshop ─────────────────────────────────────────────────────────────────────────────┐
│ ● ● ●  ◧  ‹ ›                        Helios                  Sample data  ● Mac Studio ◨│ 40
│                                                                                         │
│ [◎][☼][▥][⚑][▦]      [+]  ╭ main sheet r18 ─────────────────────╮ ╭ Helios r18 368 ─────╮│
│                           │ Page title                [Actions] │ │ Helios  Ready  + ⟲ ✕││
│ Command center         ⌄  │ One line saying what this page is   │ │   ░ (orb 132) ░     ││
│   Overview             ●  │                                     │ │   ▁▂▃▅▇▅▃▂▁         ││
│   Jobs                 2  │          canvas content             │ │                     ││
│   Tool hub             3  │   padding 32 (24 at <=1280)         │ │  conversation       ││
│   Local models            │   content max-width 1120, left      │ │                     ││
│   Offline library         │                                     │ │ ╭ composer r16 ────╮││
│ Recent chats           ⌄  │                                     │ │ │ Ask Helios, or … │││
│   Print shop landing page │                                     │ │ │ Auto  235B  📎 🎙 ●│││
│ Memory 171 of 256 GB ━━━  ╰─────────────────────────────────────╯ │ ╰──────────────────╯││
│   sidebar 256 on base, no box     8px gutters everywhere          ╰─────────────────────╯│
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

**Title bar (40px, `--workshop`):**
- Left: traffic lights (12px circles: #FF5F57, #FEBC2E, #28C840, gap 8), a sidebar toggle, and back/forward icon buttons.
- Center: "Helios" in Sora 500 15px.
- Right: a "Sample data" pill (`--text-3`, `--hover` fill), the "Mac Studio" status with a mint 6px dot, and a panel toggle.

**Sidebar (256px, directly on `--workshop`):**
- Switcher row: 44px tall, 12px inset. Five 32×32 icon buttons with a 4px gap; "+" is pushed right.
- The tree starts 8px below the switcher.
- A footer meter is pinned to the bottom: "Memory 171 of 256 GB", 4px track at r999 with an arc fill.

**Main sheet.** Inset 8px from the window edges and the panel. Minimum width 560. Everything is left-aligned. The page title, the first content edge and the tree text share one left inset per region.

**Helios panel:**
- Width 368, resizable 320–480 by a 6px invisible handle on its left edge.
- ⌘\ or the title-bar toggle hides it. While hidden, a 44px round orb button (static Helios glyph, see §7) sits 16px from the bottom-right of the main sheet, and clicking it reopens the panel.

**Spacing.** 4px base; steps 4, 8, 12, 16, 24, 32, 48. Section gaps are 32 and in-group gaps 12.

**Breakpoints:**
- 1100–1279: sidebar 232, panel 320, canvas padding 24.
- Under 1100: the panel becomes an overlay drawer (glass, r18, float shadow, scrim `rgba(2,4,8,.5)`).
- Under 820: the sidebar collapses to a 56px rail of switcher icons stacked vertically, and the tree opens as a popover.
- Under 640: single column, 16px gutters, and the overview orb stacks above the caption.

### Sections and trees

Shortcuts are ⌘1–⌘5.

| # | Icon | Section | Tree |
|---|---|---|---|
| 1 | Orb glyph (circle, inner dot, partial outer arc) | Command center | Overview; Jobs (2); Tool hub (3, caution count); Local models; Offline library. "Recent chats" group: Print shop landing page, Internship research, Triathlon base plan |
| 2 | Sunrise | Briefings | Today; This week; 2026 so far. "Past briefings" group: Mon, Oct 19; Sun, Oct 18; Sat, Oct 17 |
| 3 | Columns | Pillars | Professional (Career, Academic, Research, Clubs, Personal projects); Social (Friendship, Family, Professional network, Mentorship); Romantic (Alex); Financial (Credit cards, HYSA, Checking, Brokerage, Retirement); Wellness (Health, Fitness, Appearance, Mental); "New pillar" row |
| 4 | Flag | Projects | "Active" group: Helios, Print shop, Clothing line, Running channel. "Past" group: Sneaker resale, Calc tutoring. "New project" row |
| 5 | Two buildings | Agent city | City view; Helios HQ (4); Clothing line (3); Print shop (2); Career office (2); Research lab (2); Activity log; Schedules; "Add building" row |

**Agent cast.** All builders use these exact states. Totals: 13 agents, 10 working, 2 need you, 1 scheduled.

| Agent | Building | State | Current task |
|---|---|---|---|
| Scout | Clothing line | Working | Comparing 14 running-apparel brands on price and fabric |
| Sketch | Clothing line | Working | Drafting Pace Club singlet mockups, variant 3 of 5 |
| Ledger | Clothing line | Working | Waiting on 2 of 5 supplier quotes for recycled poly |
| Lister | Print shop | Working | Rewriting titles for 8 trail-map listings |
| Builder | Print shop | Working | Building the landing page in Claude Code, step 4 of 7 |
| Recruiter | Career office | Working | Found 6 new fintech and quant internships with Codex |
| Tailor | Career office | Needs you | Finished a resume for Jane Street, ready for review |
| Reader | Research lab | Working | Reading today's arXiv and PubMed papers, 31 of 48 |
| Scribe | Research lab | Working | Drafting the methods section for Dr. Reyes, due Nov 15 |
| Herald | Helios HQ | Scheduled | Wrote today's briefing at 5:30 AM; next run tomorrow at 5:30 AM |
| Librarian | Helios HQ | Working (round the clock) | Filing 42 new notes in the Obsidian vault |
| Sync | Helios HQ | Needs you | Cursor's MCP config drifted from Claude Code; approve the fix |
| Triage | Helios HQ | Working (every 15 min) | Sorted 14 emails at 9:45; next pass at 10:00 |

### Command center overview

This is the one cinematic composition: asymmetric, with the greeting block vertically centered on the orb.

```
╭ main sheet ───────────────────────────────────────────────────────────────────╮
│      ░░ projection pool ░░                                                    │
│     ◜ faint ring ◝            Good morning, Daniel          Sora 48/300       │
│    (   ORB 320×320  )         Tuesday, October 20           Archivo 13 text-2 │
│     ◟           ◞                                                             │
│    ▁▂▃▅▇▅▃▂▁ bars 280×36      Research sync with [Dr. Ana Reyes] at 10:00 in  │
│                               Lab 214. [Marcus Lee] turns a year older Friday │
│                               and it's been five weeks. Two agents need you.  │
│                               [Play briefing]  [Plan Marcus's birthday]       │
│                                                                               │
│ Today                       Waiting on you        2   Agents now   10 working │
│ 10:00 Research sync         ╭ slab.needs-you ─────╮   ● Builder   step 4 of 7 │
│       Lab 214               │ Tailor  Resume for   │   ● Recruiter  6 found    │
│ 13:30 Career fair prep      │ Jane Street [Review] │   ● Librarian  42 notes   │
│       Zoom                  │ Sync  Cursor MCP     │   ○ Herald  5:30 AM       │
│ 18:00 Easy run, 6 mi        │ drifted [Approve fix]│   [Open Agent city]       │
│       River loop            ╰──────────────────────╯                           │
│                                                                               │
│ Money                        Training                    Markets, Oct 19 close│
│ Net worth  $42,180           Marathon in 47 days         S&P 500  6,812.40 +0.42%│
│ ╱╲╱‾ sparkline (arc)         Long run 18 mi, goal 3:45   Nasdaq  22,915.06 +0.71%│
│ Chase due Nov 3  $1,284.17   Easy run tonight, 6 mi      Gold  $4,212.30 −0.35%│
╰───────────────────────────────────────────────────────────────────────────────╯
```

**Hero (380px tall):**
- The orb canvas is 320×320 with the bars canvas 280×36 directly under it. Both sit in a 360px column over the projection pool, with one static SVG ring (1px, `rgba(63,169,255,.10)`, diameter 300).
- The caption column starts 48px right of the orb column, with a max width of 60ch.
- Entity tokens in brackets are inline tokens (§7).

**Lower area:**
- Three columns, gap 32. Only "Waiting on you" is a slab; Today and Agents now sit bare on the sheet.
- The bottom row is three bare groups, each with an Archivo 15/600 heading.
- Below 1100px of main width, everything stacks in 2 columns, then 1.

## 7. Components

**Shared contract.**
- The shell owns the tokens, fonts, icons, the orb, the context menu, the mini chat, toasts, dialogs and tooltips.
- Sections are fragments rooted at `<section class="page" data-page="…">` and use only the shared classes below.
- Section-specific CSS is prefixed by section: `cc-`, `br-`, `pl-`, `pj-`, `ac-`. No section restyles a shared class.

**Shared classes:**
- `.btn` variants: `.btn-primary`, `.btn-secondary`, `.btn-arc`, `.btn-ghost`, `.btn-danger`, `.btn-icon`; sizes `.sm` and `.lg`
- `.pill` variants: `.run`, `.need`, `.done`, `.block`, `.sched`, `.warn`
- surfaces and rows: `.slab`, `.slab.needs-you`, `.inset`, `.row`, `.avatar`, `.token`, `.table`
- controls: `.seg`, `.chip`, `.kbd`, `.dot`, `.dot.live`, `.meter`, `.progress`

**Switcher icons:**
- 32×32 at `--r-ctl`, with a 20px icon: inline SVG, viewBox 24, stroke 1.5, round caps and joins, `currentColor`.
- Rest: `--text-3`. Hover: `--hover` fill and `--text-2`.
- Selected: `--ember-tint` fill, `--ember` icon, and a 4px ember dot centered 4px below the button.
- The tooltip shows the name plus a keycap (⌘1).
- "+" opens the "Add section" dialog. New sections are inserted before "+".

**Tree:**
- Group header: 28px, Archivo 12/600 `--text-2`, with a chevron that rotates 90° in 140ms.
- Rows: 28px, padding 0 10, `--r-item`, 16px icon in `--text-3`, label 13/500 `--text-2`.
- Count: right-aligned, 12px tnum. `--text-3` by default, `--arc` when running, `--ember` when it needs you, `--caution` when something is out of sync.
- Selected row: `--slab` fill, `--text` label, `--ember` icon, no accent bar.
- A running item shows a live dot.
- "New …" rows are `--text-3` with a 16px plus icon.

**Page header:**
- Sora 26/400 title, with one line of `--text-2` 14px description under it, for example "Every agent, what it's doing, and what it needs from you."
- Actions on the right: at most one primary.
- No eyebrow and no breadcrumb, except inside an Agent city building ("Agent city" as a ghost back button).
- 24px of space below, and no rule.

**Buttons:**
- Heights 28/32/40, `--r-ctl`, Archivo 13/600, padding 0 12. Icon gap 6, icons 16px.
- **Primary:** gradient (§2), `--ember-ink` text, `box-shadow:inset 0 1px 0 rgba(255,255,255,.35)`. Hover uses `filter:brightness(1.06)`; pressed uses `--ember` flat.
- **Secondary:** `rgba(237,242,247,.06)` fill, 1px `--line-strong`, `--text`.
- **Arc** (system and agent actions): `--arc-tint` fill, `--arc-pale` text.
- **Ghost:** `--text-2`; `--hover` fill on hover.
- **Danger:** `--coral-tint` fill, `--coral` text.
- **Icon:** 32×32 `--r-ctl`. Mic and send are 32px circles.
- **Ask Helios entry points:** ghost buttons with a 14px Helios glyph before the label.
- Labels state the result: "Reply to Chris", "Approve fix", "Review resume", "Open Agent city". Never "Submit" or "Go".

**Helios glyph (static, CSS only):** used in menus, tokens, the mini chat, toasts and the hidden-panel button.
```css
.glyph{width:14px;height:14px;border-radius:50%;background:radial-gradient(circle,#FFFCF0 0 18%,#FFBE50 32%,rgba(255,120,20,0) 62%);box-shadow:inset 0 0 0 1px rgba(255,138,31,.55),0 0 0 2px rgba(63,169,255,.22)}
```
The live orb renderer appears in only three places:
- the overview hero
- the Helios panel
- a 96px beacon above Helios HQ in Agent city (count 600)

**Pill:**
- 22px, `--r-pill`, Archivo 12/500, padding 0 8, 6px leading dot.
- Variants:
  - `.run`: arc tint, arc-pale text, live dot
  - `.need`: ember tint, hotcore text
  - `.done`: mint tint, mint text
  - `.block`: coral tint, coral text
  - `.sched`: transparent, 1px `--line-strong`, `--text-3` text
  - `.warn`: caution tint, caution text, plus an icon
- Words: "Working", "Needs you", "Done", "Blocked", "Scheduled", "Out of sync".

**Entity token** (inline, in captions and chat):
- 24px, `--r-pill`, `--lift` fill, 18px avatar or icon, name in 500 weight.
- Hover adds a 1px `rgba(255,210,122,.5)` ring.
- Click opens the item; right-click triggers the lock-on.

**Avatar:**
- 28px circle (40 on person pages) with initials in Archivo 600 11px.
- Fill `rgba(237,242,247,.08)`, text `--text-2`. Alex uses `--ember-tint` with hotcore text, the only exception.

**List row:**
- 44px minimum (56 with a meta line), padding 8 12, `--r-ctl` hover fill, 2px gap between rows and no rules.
- Contents: leading avatar or icon, title 14/500 `--text`, meta 13 `--text-2` written as a natural phrase ("Last seen 5 weeks ago"), and a trailing value or pill.
- Secondary actions appear on hover or focus-within. An attention action is always visible.

**Table:**
- Sticky header, 32px, 12/600 `--text-2`, sentence case, on `--sheet`.
- Rows 40px in Archivo dense, with the separators from §4 and an `--r-item` hover fill.
- Figures are right-aligned tnum. Masks are written as `Chase Sapphire Preferred` plus `••4412` in `--text-3`.
- Sort is shown by a chevron on the active column only.

**Segmented control:** track `--inset` at r12 with 3px padding; thumb `--slab` at `--r-item` with the lit bottom edge; options 28px.

**Filter chip:** 28px, `--r-pill`. At rest: 1px `--line-strong` and `--text-2`. Selected: `--ember-tint` fill and hotcore text.

**Input:**
- 36px, `--r-ctl`, `--inset` fill, 1px `--line-strong`, 14px text, `--text-3` placeholder.
- Focus uses the ring from §4.

**Composer:**
- `--slab`, `--r-composer`, 1px `--line-strong`, padding 12. The textarea is 2 lines minimum and grows to 8, 14/22.
- Placeholder: "Ask Helios, or type / for skills and @ for context".
- Footer, left: mode chip "Auto" with a chevron, and model chip "Helios General 235B" (both 26px pills, `--hover` fill). Context chips appear here when attached ("About Marcus Lee", removable).
- Footer, right: attach (icon), mic (32 circle; listening fills `--ember-tint` with an ember icon, the glow and the composer breath), send (32 circle with the primary gradient).
- Listening also drives the orb (`listening=true`).

**Dialog:**
- 480 wide, `--r-float`, glass, padding 24. Scrim `rgba(2,4,8,.6)` with `backdrop-filter:blur(4px)`.
- Sora 20 title, body under 60ch, buttons right-aligned with the primary last. The verb repeats the title: "Add section" / [Cancel] [Add section].
- Focus is trapped and returned on close; Esc closes it.
- "Add section" fields: name; an icon picker (12 icons in a 6×2 grid of 36px `--r-ctl` tiles); "Start from" as a segmented control (Blank, People, Money, Projects).

**Toast:**
- Glass, `--r-composer`, max 480, centered 24px above the bottom of the main sheet.
- Contents: glyph or icon, one sentence at 14px, one ghost action.
- The wording mirrors the action: "Draft reply" leads to "Reply drafted" [Undo]; "Add to a project" leads to "Added to Clothing line" [Open].

**Tooltip:** solid `--lift`, `--r-item`, Archivo 12/500, padding 6 10, 400ms delay (0ms when moving between tooltips), with keycaps (`.kbd`: 18px tall, `--r-xs`, `rgba(237,242,247,.08)` fill, 11px 600).

**Right-click AI assist: the Helios menu.**

Targets declare themselves. The shell listens for `contextmenu`, plus Shift+F10 and the context-menu key on the focused element:
```html
<div class="row" tabindex="0" data-ai="person" data-ai-id="marcus-lee"
     data-ai-label="Marcus Lee" data-ai-context="College and Gym crew. Birthday Friday. Last seen 5 weeks ago.">
```
`data-ai` types: email, person, event, account, job, agent, note, project, product, metric, building.

Menu layout:
- 288 wide, glass, `--r-slab`, padding 6, float shadow. Opens at the cursor and flips to stay 8px inside the viewport.
- **Header** (padding 8 10): 16px glyph, the item label at 14/600 `--text`, and `data-ai-context` at 12 `--text-3` on one line, truncated.
- **Ask field** (focused on open): 34px input at `--r-ctl`, placeholder "Ask about Marcus Lee", with a ⏎ keycap on the right. Enter opens the mini chat with that question already sent.
- **Helios group** (32px items, `--r-item`, 16px ember icons, keycaps right-aligned in `--text-3`):
  - Ask Helios about this (⌘⏎, opens the mini chat)
  - Summarize
  - Draft…
  - Explain
  - Add to a project (a submenu listing Helios, Print shop, Clothing line and Running channel)
- **Item-specific group** (2 items, `--text-2` icons):

  | Type | Item-specific actions |
  |---|---|
  | Person | Draft a birthday message; Find a time to catch up |
  | Email | Draft a reply; Turn into a task |
  | Event | Prep me for this; Move it |
  | Account | Explain this balance; Set a payment reminder |
  | Job | Show progress; Stop job |
  | Agent | Show today's work; Pause agent |
  | Note | Link related notes; Turn into a project |
  | Project | What's blocking this?; Plan this week |
  | Product | Check pricing; Draft a listing |
  | Metric | Why did this change?; Track this |
  | Building | Add an agent; Pause all agents |

- **Standard group:** Open; Copy link.
- Groups are separated by 6px of space plus a 1px `--line` inset 10px.
- Keyboard: arrow keys move through the items, Enter activates, Esc closes and removes the ring, and typing goes into the ask field.

**Mini chat window:**
- 360×460, glass, `--r-float`, float shadow. Opens beside the source item without covering it, and is draggable by its header.
- **Header** (44px, padding 0 8 0 14): glyph, title = item label in Archivo 14/600, then icon buttons Pin, "Move to panel" and Close.
- **Context chip** (below the header, 8px margin): an entity token plus a summary at 12 `--text-3` ("3 notes, 2 events").
- **Body:** Helios message styles. It opens with a pre-loaded Helios message about the item, then 3 suggested-question chips, for example "What should I get Marcus for his birthday?"
- **Composer:** compact, `--r-slab`, 1 line growing to 4, with mic and send.
- Up to 3 windows at once, cascading 24px. The focused window has a 1px `rgba(255,138,31,.35)` border. Esc closes the focused window. "Move to panel" moves the thread into the Helios panel.
- **Tether:** an SVG overlay draws a 1px `rgba(255,138,31,.35)` quadratic curve from the window's nearest edge midpoint to the source rect. It only shows while both are on screen. The lock-on ring stays on the source at 40% opacity while its window is open.

**Helios panel:**
- **Header** (48px, padding 0 8 0 16): "Helios" in Sora 16/500 and a state pill (Ready = `.sched` style; Listening and Speaking = `.need`; Thinking = `.run`, with the text "Working on 2 things"). Right side: New chat, History, Hide.
- **Orb zone:** 176px tall, holding the projection pool, the orb canvas (132×132) and the bars canvas (200×28) under it. Once the conversation scrolls past 24px, the zone collapses to 56px over 180ms, with the orb at 44px and the bars hidden.
- **Messages:**
  - Helios: no bubble; a 12px Helios glyph and an "Helios" label (12/600 `--ember`) above full-width 14/22 text.
  - Daniel: a right-aligned `--slab` bubble at `--r-composer` with 6px at the bottom-right, padding 10 14, max 85%.
  - Task cards: inline slabs at r12 with a 4px `--r-xs` arc progress bar ("Landing page build, step 4 of 7") and a ghost "Open job" button.
- **Composer:** docked 12px from the edges.

**Charts** (sparklines, net worth, training volume):
- Line 1.5px `--arc` with round joins; area fill per §2; the last point gets a 4px arc dot.
- Comparison series in `--text-3`. No gridlines, except a single 1px `--line` baseline.
- Axis labels 12 `--text-3` tnum. Tooltips use the tooltip style.

**Empty states** always name the next step, with one button. For example: "No agents in this building yet. Add one to start on Pace Club." [Add an agent]

## 8. Signature moments

1. **Lock-on.** Right-clicking any meaningful item works like a targeting lock:
   - A hotcore glint snaps into an ember ring around the item's own rounded shape.
   - The glass menu opens at the cursor, already naming the item and its context, with the ask field ready for typing.
   - "Ask Helios about this" grows the mini chat out of the item. The ring stays faintly on the item and an ember tether links it to the window, so Daniel can always see what Helios is thinking about.
   - Every row, token, card, agent, building and chart in the app is a target.
2. **Helios speaks in captions.** The overview briefing is one or two warm sentences under the greeting, in Archivo 17/27.
   - People, events, accounts and agents in the caption are entity tokens, so the briefing doubles as navigation.
   - "Play briefing" sets `talking` so the orb and bars move, and warms the projection pool from 7% to 10% ember.
   - Proactive moments use the same voice as a Helios toast ("Tailor finished the Jane Street resume." [Review resume]).
3. **Agent city on the holotable** (section 5, agentic UI). It is an inline SVG, viewBox `0 0 1200 680`, filling the main sheet width at height 560.
   - **Ground:** a round table disc (ellipse at 600,420 with rx 500, ry 220) filled with the projection pool, plus three concentric ellipses (1px, `rgba(63,169,255,.08)`) at 60%, 80% and 100%. There is no square grid.
   - **Buildings:** 2:1 isometric boxes (x step 1, y step .5), each drawn as three faces. Fills: left `rgba(63,169,255,.06)`, right `rgba(63,169,255,.10)`, roof `rgba(191,230,255,.08)`. Edges are 1.25px `rgba(63,169,255,.45)`, with `--arc-pale` at 70% on the light-facing roof edges and `stroke-linejoin:round`. The result is luminous blueprint glass, softened and never sharp.
   - **Placement:**
     - Helios HQ: the tallest building at the center, with the 96px live orb beacon hovering 24px above its roof.
     - Clothing line: front-left.
     - Print shop: front-right.
     - Career office: back-left.
     - Research lab: back-right.
     - Building names are set beside each building in Sora 15/400 `--text`, with "3 agents, 3 working" at 12 `--text-3` under the name.
   - **Windows = agents:** each agent is a 14×10 rounded rect (rx 3) on a floor of its building.
     - Working: `--arc` fill with a 6px glow and a slow pulse.
     - Needs you: `--ember` with the ember glow.
     - Scheduled: `rgba(237,242,247,.10)` plus a 10px clock icon.
     - Librarian's window never dims. Triage flashes brighter for 600ms on each 15-minute pass.
   - **Paths:** 1px `rgba(63,169,255,.14)` curves from each building to HQ. Handoff motes (3px dots, arc, or ember when the handoff is to Daniel) travel them.
   - **Hover:** a tooltip with the building's agents and their one-line tasks.
   - **Click:** the 320ms camera move into the building, then the interior view.
     - The interior is a `--inset` floor at `--r-slab` holding a 3-column grid of agent desks (`.slab`, `--r-slab`, padding 16).
     - Each desk shows:
       - the agent name (Sora 18/400) and role (13 `--text-2`)
       - a state pill
       - the current task as a sentence
       - the tool in use ("Claude Code", "Codex", "Helios General 235B")
       - a 3-line JetBrains Mono log tail in an `.inset`
       - a 24-hour activity ring: a 40px SVG with 24 segments, arc for active hours and `--line` for idle, the current hour brightest
       - actions [Show today's work] [Pause agent]
     - A final dashed-free "+" desk (`--inset`, 1px `--line-strong`) reads "Add an agent to this building".
   - **Header controls:** City / List (segmented) and [Add building]. List view is an accessible table of all 13 agents with building, state, task, tool and last update.
   - **Below the stage:** a "Happening now" feed of the last 6 events as list rows ("Sketch saved singlet variant 3", 9:48 AM).
   - Every building, window, desk and feed row is a lock-on target.

## 9. Anti-patterns (never)

- **Brutalist leftovers:** chamfered, notched or `clip-path` corners; square-cornered panels or buttons; corner brackets; 1px boxes around every group; hairline grids behind content; bordered stat-tile strips ("2 / 1 / 14"); outline-only boxy buttons; left accent bars on chat messages; dashed lines; letterspaced caps wordmarks.
- **Squared sci-fi fonts:** Orbitron, Rajdhani, Saira, Exo, Chakra Petch, Michroma, Barlow. No monospace outside code and agent logs.
- **HUD costume:** scanlines, glitch or flicker, hex grids, crosshair rulers, fake telemetry, rotating decorative rings outside the orb stage.
- **Too much light:**
  - glow on text, cards, headings or resting buttons
  - glow beyond the six places in §2
  - two `.needs-you` slabs or two primary buttons in one view
  - orange-to-blue gradients outside the orb
  - glass on docked surfaces, or glass on glass
- **The SaaS card kit:** identical card grids, one radius for everything, a uniform grey shadow under every box, gradient washes, hover lifts, fade-and-rise entrances on each section.
- **Orb violations:** never edit, recolor, frame or replace the locked `makeOrb` / `drawOrb` / `loop` renderer. The live orb appears only in the hero, the panel and the HQ beacon; everywhere else uses the static glyph.
- **Naming:** the previous assistant name never appears anywhere (copy, ids, classes, comments, alt text, file names). It is always Helios.
- **Copy:**
  - no ALL-CAPS labels or eyebrows
  - no middle-dot meta strings
  - no "→" on buttons or links
  - no numbered markers on content that is not a sequence
  - no lorem ipsum
  - no "Submit" or "Go"
  - no apologetic errors
  - no empty state without a next step
  - "Sample data" only once, in the title bar
- **Palette drift:** no Claude cream or terracotta (Daniel wants Claude's shapes, not its colors), no pure `#000`, no ember for warnings (use `--caution` with an icon), no new accent hues.