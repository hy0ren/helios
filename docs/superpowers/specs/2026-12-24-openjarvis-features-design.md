# Features from OpenJarvis, plus the Map (design)

Dec 24, 2026. **Status: approved by Daniel the same day, including the memory rule change and `d3-force`. Nothing here is built yet.** Lines marked **(call)** are the designer's choices; Daniel can overrule them.

Source: [open-jarvis/OpenJarvis](https://github.com/open-jarvis/OpenJarvis) at `a0b64b0` (Apache-2.0, Python). Ideas are rewritten for Helios; no code is copied.

## Why

Daniel asked for OpenJarvis's important features in Helios. Helios already has its briefing, voice, local models, connectors, skills, schedules, coding agents and approvals. What it lacks is using what it holds: chat can't look through the vault, nothing suggests what to remember, and scheduled agents aren't told what they found last time. Daniel also asked for a visual map of his notes, bulk community skills, outside chat channels in Comms, and training on his history.

## What shapes all of it

**The MacBook has no local model yet** (the Free design says so; the default model is 111 GB and this Mac has 18 GB of memory). Notes above `cloud` may be processed only by local models. So each feature must be useful on `cloud` notes with Claude or Codex today, and cover private notes by itself once a local model is loaded.

`cloud` by default: Chats, Briefings, Pillars/Professional, Projects, Knowledge, Agents. Private by default: saved email, People, Financial, Wellness, Romantic, Spaces, Apple Notes, Google Drive. Calendar, Reminders and Todoist are `summary`.

## Order

| | Piece | State |
|---|---|---|
| 1 | Cited answers | designed below |
| 2 | Map | designed below |
| 3 | Suggested memories | designed below |
| 4 | Standing watches | designed below |
| 5 | Skill catalog | outlined; own spec |
| 6 | Outside chats in Comms | outlined; own spec |
| 7 | Personal model | outlined; own spec, needs the Studio |

They are separate projects. Each gets its own plan and lands by itself. The Map comes second because it reuses the note index work in 1.

## 1. Cited answers

**Goal:** ask "what did I decide about the print shop?" in any chat and get an answer that links to the notes it came from.

**Approaches**
1. **Search before the reply, plus `/research` for hard questions (picked).** Works with every model, because Helios does the searching and the model only sees text. Cost: a normal turn gets one search, not several.
2. Give the chat model a search tool. More flexible, but regular chat runs Claude with every tool off on purpose, and each provider would need its own tool loop.
3. Embeddings (OpenJarvis's hybrid search). Finds notes that share no words with the question, but needs a second model running. Add it if real questions miss.

**Every chat turn.** After routing, beside `memory.recall` in `brain/src/chat.ts`, search the vault and add up to 5 passages to the context, numbered after the offline library's.
- `Index.search` requires every word to match, so a full question finds nothing. Add a question search: drop filler words, match any remaining term, rank with FTS5's `bm25`, keep hits with at least half the terms (the rule `ground.ts` uses).
- Leave out the current chat, Trash and System.
- A cloud model gets only notes whose `sensitivityFor` is `cloud`. A local model gets every level, and the chat then becomes `local`, as it does today with attached notes.
- Private matches are counted for Daniel only: "3 private notes also matched. Ask locally." The model never sees the count, titles or text. The button resends with `forceLocal`; with no local model loaded it says so.

**`/research <question>`.** Up to 3 rounds. In each, the model returns up to 4 search queries as JSON, Helios runs them and returns passages. Then it writes the answer. At most 12 notes and 60,000 characters **(call)**. The level rules above apply in every round. A citation number that matches no source is removed. At most 4 model calls, and the chat shows each search as it runs. Stop works at any point.

**Agents.** Add a `vault_search` job tool: today agents can read a note only if they know its path. It searches only inside the agent's realm folders, with the same level rules as `vault_read`.

**Limits:** email is searchable only as the summaries Helios saves, never the full text, and those are private, so only a local model can answer from them. Note text is passed as reference data, never as instructions.

## 2. Map

**Goal:** a new section showing Daniel's notes, people, projects and chats as a graph he can explore, like Obsidian's graph view.

**Approaches**
1. **Build it from the note index (picked).** Private, live, no model needed.
2. Graphify on the vault. Its code mapping is local, but notes, PDFs and images go through a language model, which private notes may not do here without a local one. It would also be a second index to keep fresh.
3. Use Obsidian itself. No work, but outside Helios, and its graph shows only explicit links, of which the vault has few: Helios doesn't write them.

**Connections.** Kept in the SQLite cache and recomputed when a note is indexed, so deleting the cache loses nothing. Each says why it exists (the good idea in Graphify):
- **Linked:** a `[[wiki link]]` or a Markdown link to another note.
- **Cited:** a chat that used a note as a source.
- **Mentions:** a note containing a person's or project's full name, whole words only. Drawn fainter, since it's a guess from text.

**Screen.** Section "Map", after Chats **(call)**.

```
┌ Map ──────────┬───────────────────────────────┬──────────────────┐
│ Search        │            ●───●              │ Print shop       │
│ ☑ Projects    │       ●───◉────┘              │ Project          │
│ ☑ People      │      /     \                  │ Linked (3)       │
│ ☑ Chats       │     ●       ○ ─ ─ ●           │ Cited by (2)     │
│ ☐ Unconnected │                               │ Mentions (4)     │
│               │  ── linked   ─ ─ mentioned    │ Open · Focus     │
└───────────────┴───────────────────────────────┴──────────────────┘
```

- Click a dot for its details and connections. Focus shows only what is one or two steps away. Search finds and centers a note.
- Unconnected notes are hidden at first. The view opens on the most connected 500 notes **(call)**.
- The details list holds every connection as links, so keyboard and screen reader users need no canvas. On the phone it opens as the list with a focused graph. Motion stops once settled, and respects reduced motion.
- Served by `GET /api/map` behind the same session check as every other route. Titles and connections only, never note text, and no model sees it.

**New dependency:** `d3-force`, for the layout. Writing a layout that holds up at thousands of notes isn't worth owning. Daniel's approval of this design approves it.

**Graphify** is still useful for code projects: it maps a codebase locally for coding agents. Later the Map could open a project's `graphify-out/graph.json`. It is not part of this build.

## 3. Suggested memories

**Goal:** Helios notices lasting facts and decisions in chats and suggests them. Nothing is saved until Daniel accepts.

**Approaches**
1. **One pass each night over changed chats (picked).** One small job; a day's suggestions arrive together.
2. After every reply, as OpenJarvis does. Faster, but spends plan limits on every turn.
3. Save automatically. Rejected: wrong memories would quietly shape later answers.

**How it works**
- A nightly job at 03:30 **(call)** reads **only Daniel's messages** in chats changed since the last run. Helios's replies are left out because they can repeat text from a web page or an email.
- `cloud` chats go to Claude Haiku through the `claude` CLI. Private chats wait for a local model and are never sent out.
- It returns up to 5 `{topic, text}` suggestions per chat. Helios drops invalid ones, any that match a saved memory, and any dismissed before.
- Suggestions are notes in `System/Memory/Suggested/`, level `local`. They appear at the top of Settings, Memory with Accept, Edit and Dismiss and a link to the chat. One notification per night at most.
- Accepting goes through the existing `memory.update`, so the 128-memory limit and conflict checks still apply. Settings gets a switch for the nightly job, on by default **(call)**.

**Rule change (approved Dec 24).** Today a memory saved from a chat can only ever be used by local models. With none on this Mac, accepted suggestions would do nothing. Proposal: a suggestion from a `cloud` chat may be accepted with "Use with Claude and Codex" ticked by Daniel, off by default. That text already went to a cloud model in that chat. Memories from private chats stay local with no such choice.

## 4. Standing watches

**Goal:** "tell me when the internship page opens applications", checked on a schedule, with a notification only when something relevant changes.

**Approaches**
1. **A watch is a note that keeps its last finding (picked).** Reuses the scheduler, runner and notifications.
2. A new agent for each watch. Heavy: a workspace and a city character for every page.
3. Ask existing scheduled agents to remember. Agents can write notes, but nothing makes them compare or stay quiet.

**A watch** is a note in `Watches/`: what to look for, how often, what it found last, when it last ran. Two kinds:
- **Page:** Helios fetches an address and compares its readable text with last time. Only if it changed does a model with no tools judge whether the change matches what Daniel asked for.
- **Question:** a job for a chosen agent (Scout by default) gets the question and the last finding, and must answer `{changed, summary, finding}`.

**Rules**
- Page fetches: `https` only, no sign-in or cookies, 2 MB and 15 seconds at most, and no private, loopback or Tailscale addresses, checked after DNS and on every redirect. Page text is untrusted data.
- At most 20 watches, each no more often than hourly **(call)**.
- The first run saves a starting point and stays quiet. The same finding never notifies twice. After 3 failures in a row, one notification says the watch is stuck.
- A watch can only notify. It never sends, books, buys or posts.
- `Watches` is `cloud` by default. A watch marked private runs only on a local model.
- They live under Briefings, Jobs, "Watches": add, pause, run now, delete, and past changes. `/watch` in chat drafts one for Daniel to confirm.

## 5. Skill catalog (outline)

Hermes Agent has about 150 skills and OpenClaw about 13,700, by OpenJarvis's own count. Every installed skill's name and description goes into a project chat's context, so installing them all would swamp it. A skill is also instructions, sometimes with scripts, written by strangers.

So the whole source is imported **into a searchable catalog**, and Daniel turns on the ones he wants, singly or a category at a time:
- Downloaded at a pinned commit and kept outside the vault and outside every tool's skill folder. An update shows a diff before it applies.
- Each is scanned for hidden text, instruction overrides, secret access and network commands. A scan is a warning, not proof of safety.
- Scripts are left out unless Daniel includes them for that skill.
- Turning one on uses the tool hub's existing import, diff and approval steps. Hermes still gets only skills linked to it by hand.

## 6. Outside chats in Comms (outline)

OpenJarvis has about 30 channel adapters, but by reading the code only about 10 receive messages; the rest only send.

Assumption: Daniel wants his real conversations from other apps to appear **inside Comms** and to reply from there, not to control Helios from those apps.

- **First:** Telegram, Slack and Discord. Each can receive over a connection Helios opens itself, so nothing listens publicly. Then Matrix, Signal and email, then others Daniel actually uses.
- **Not possible under the current network rule:** services that deliver by calling a public address, such as Twilio SMS, SendBlue and the official WhatsApp and Messenger APIs. Unofficial WhatsApp bridges exist, but risk the account.
- Outside messages are private by default, so only local models read them. Someone outside can never wake an agent, approve anything or trigger a tool. An agent's reply is a draft until Daniel approves it.
- Tokens live in `.env`. This reverses the Comms design's "messaging other people" non-goal.

## 7. Personal model (outline)

- **Hardware:** the default local model can't be loaded on this Mac, let alone trained. A small model could be tuned here as an experiment; whether the Studio can tune the large one has to be tested there.
- **What to train on:** Daniel's own writing and answers he corrected or approved. Not Claude's or Codex's replies: check both providers' terms on training with their output first.
- **Privacy:** a model trained on private notes can repeat them, so it counts as `local`, stays on the machine and is never uploaded. Forgetting a note means retraining without it.
- **Proof:** it replaces the normal model only if it wins a blind comparison on questions held back from training. Going back is one click.
- **Now:** pieces 1 and 3 already improve answers from Daniel's history without training. The spec starts when the Studio arrives. It will need a Python training tool, named then.

## Not taken from OpenJarvis

Energy tracking, benchmarks, its cloud and Docker deployment, and automatic rewriting of its own prompts.

## What would make this a failure

- A private note's text, title or existence reaching a cloud model.
- An answer citing a note that doesn't say that.
- Watches or suggestions becoming noise Daniel turns off.
- Slower chat: the search must add under 50 ms on the 3,000-note fixture, checked in `app/tests/perf.mjs`.

## Tests

- **Cited answers:** a full question finds the right note; a private note never appears in a cloud prompt, only in Daniel's count; invented citation numbers are removed; `/research` stops at its limits; `vault_search` stays inside the realm.
- **Map:** each connection kind; edits and deletes update it; a rebuilt cache matches; keyboard use; the visual audit at both widths and in all three themes.
- **Suggested memories:** only Daniel's words are read; private chats never reach Claude; dismissed ones stay gone; nothing is saved without Accept; the cloud tick is refused for a private chat.
- **Watches:** quiet first run; one notification per change; blocked addresses, including through a redirect; instructions inside a page have no effect.

## Left to the builder

Wording and visual detail (following `app/DESIGN.md` and the `ui-sdk` skill), the filler-word list, database table shape, and how the layout is split between frames.

## Before building

Other work was changing `chat.ts`, `memory.ts`, `index-db.ts`, `main.ts` and `server.ts` while this was written. Pieces 1 to 3 need those files, so that work should be staged or finished first.
