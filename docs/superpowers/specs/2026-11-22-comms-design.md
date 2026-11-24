# Comms, Settings page, Markets in Briefings (design)

Nov 22, 2026. Daniel approved this design the same day. Lines marked **(call)** are the designer's choices; Daniel can overrule them.

## Why

- Markets reads as part of the morning picture, not a place of its own. Later a scheduled job (a cron region) will refresh it before the briefing.
- Settings should behave like settings in other tools: opened from the avatar menu or ⌘,, taking over the main area, closed back to where Daniel was. It is not a page of Command center.
- Daniel wants to talk to his agents the way a team talks in Slack: channels, DMs, threads. Agents can message each other and spin up subagents, and Daniel watches it all.

## Goals, non-goals, anti-goals

- **Goals:** Markets lives under Briefings with old links still working. Settings is its own page with categories. Comms has channels, DMs, threads, @mentions, unread counts, a member list with live state, and agent posts and subagents that show up live.
- **Non-goals:** the markets cron job (later; the page keeps reading `/api/markets`, so a scheduled refresh can feed it without UI changes). Messaging other people. Reactions, file uploads, search inside Comms **(call)**.
- **Anti-goals:** agents setting each other off in a loop; local-only words reaching a walled agent (Hermes, Cursor, OpenCode) or a cloud model; Comms becoming a way around approvals.

## Approaches

1. **Comms on the job runner (picked).** A message to an agent starts a job (`runner.startDef`) whose task is the message plus the recent thread; the job's final answer is posted back. It reuses agents, realms, limits, caps and the activity log.
2. Comms on harness windows (project sessions): those are tied to folders and Daniel's chat workspace, not to the named agents, and their rules (dispatchers) are built for code work.
3. A separate chat loop per agent calling models directly: duplicates the runner and its policy. Rejected.

## Markets

The Briefings tree gets a `Markets` group: Overview (page id `markets`, the old `briefing/markets` id), Heat map, Real estate, Domestic, International, Oil and energy, Materials, Precious metals, Crypto. The views register under `briefing`; old `markets/<page>` hashes are redirected (`markets/overview` goes to `briefing/markets`).

## Settings

Its own page, `#/settings/<category>`. It is a section left out of the switcher, with its own left list: General, Appearance, Models, Voice, Privacy, Studio. Opened from the avatar menu's Settings item and ⌘,; Esc or Close returns to the last page. `command/settings` redirects. The controls and their API calls are the ones Settings has today, regrouped.

## Comms

**Store** (`brain/src/comms.ts`): channels in the vault under `System/Comms/`: `channels.json` (id, name, topic, kind `channel|dm`, agent for DMs, created) and one `<channel>.jsonl` per channel. A message is `{ id, ts, channel, from: 'daniel' | agentId, text, thread?, job?, sub?, hop, level }`. Every path goes through `Vault.resolve`; messages are appended one JSON line at a time through one serial chain, like the daily log; `channels.json` is written atomically (tmp file with `wx`, then rename). Each message stores its author's name, so a subagent's name survives a restart. Seeds `#general` and one DM per agent, made on first read.

**Daniel posts** (`POST /api/comms/<channel>/messages`): a DM, or an `@agent` mention in a channel, starts a job for that agent. The task is the message plus the last 20 messages of the thread (or channel). A job row in the thread shows "<agent> is working"; its final answer posts back as a reply from that agent.

**Agents post** through two job tools (agent API plus MCP):
- `comms_post { channel, text, thread? }`: posts as the job's agent. An `@mention` of another agent wakes it, one hop further.
- `comms_read { channel }`: the last 30 messages the agent may read.
- `comms_spawn { role, task }`: starts a subagent: a child job (`parent` = this job) with the parent agent's tool and realm, named `<agent> › <role>`. Its answer posts in the thread.

**Rules:**
- At most 3 hops of agent-to-agent mentions from Daniel's message; deeper mentions are posted but wake nobody **(call)**.
- At most 4 subagents per job **(call)**, and a subagent can't spawn its own.
- Each message carries a level: `local` when its author is a local-tool agent, `cloud` otherwise **(call)**. A walled agent's task drops every `local` message, and Hermes's window token can't reach Comms at all.
- Posting is internal (`local.write`), never `send` or `publish`. Money stays `deny`.
- Every wake and spawn is a job, so the runner records it in the daily log; the messages themselves are the Comms files.

**Managing (added the same day):** `PATCH /api/comms/channels/<id>` renames a channel (the id never changes) or edits its topic; `DELETE` archives it (never #general or a DM), and its messages stay. `DELETE /api/comms/<ch>/messages/<id>` removes one of Daniel's own messages, leaving a `deleted` marker so a thread under it still reads; agents never read it. `GET /api/comms/search?q=` scans every open channel, newest first, 50 hits.

**Live:** a `comms` event on `/api/stream` for each new message and job state; the app keeps a `comms` collection.

**UI** (`app/sections/comms.{js,css}`): a three-pane layout. Left: channels, DMs with state dots (arc = working, ember = needs Daniel), unread counts. Middle: the message list grouped by author and day, job rows, a composer with @-autocomplete. Right: a thread pane, or members when no thread is open. Follows `app/DESIGN.md`.
