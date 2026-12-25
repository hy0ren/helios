# Three main assistants and a crew (design)

Dec 24, 2026. Daniel asked for it and chose the four points under "What Daniel decided". Lines marked **(call)** are the designer's choices; Daniel can overrule them.

## Why

Daniel wants three assistants he talks to first: Hermes, his Muse (Meta) and his Dot (OpenAI). When he gives Hermes something big, Hermes passes it to an orchestrator, which briefs a lead, which runs many agents, each with subagents of its own.

## What Daniel decided (Dec 24)

- **Muse** is his real muse.ai agent, through useapi.net. Meta has no API for it. useapi.net is a third party that signs in as him and sees the messages.
- **Dot** is his real Dot, through Slack. OpenAI has no API for messaging one that we found.
- **Hermes** keeps its large local model and waits for the Mac Studio.
- **Size:** up to 30 agents and 4 subagents each, 12 jobs at once, 160 jobs per request.

## Non-goals

- Muse or Dot giving work to the crew, or the crew messaging them.
- Muse's files, browser and settings inside Helios. Those stay in its own app **(call)**.

## Muse and Dot (`brain/src/outside.ts`)

They are contacts in Comms, not agents: no job, token, workspace, realm or vault access.

- **Out:** only Daniel's own message, when he writes in their direct message or mentions them by name. Never the conversation around it, never an agent's words, never through `@channel`, never from a thread holding a `local` message.
- **In:** an answer is posted for Daniel. It never wakes an agent, whatever it says. In a shared channel, agents that Daniel brings in later can read it, as they read any `cloud` message.
- Muse's permission requests are shown, never answered: Daniel answers in the Muse app.
- A message is never sent twice. If the connection drops while sending, Helios says so and stops.
- Helios connects out and polls; nothing new listens. Hosts are fixed: `api.useapi.net` and `slack.com`, over HTTPS, no redirects.
- Each Helios conversation keeps one Muse chat, or one Slack thread when `DOT_SLACK_CHANNEL` is set (`System/Comms/outside.json`, ids only).
- The daily log records that a message was sent, not what it said. Off when connectors are off.

**Not yet proven:** no one has run either against a real account. Whether a Dot answers a message sent through a Slack app is unconfirmed; a user token, which posts as Daniel, is the likelier way.

## The crew (`brain/src/crew.ts`, run by `comms.ts`)

One tool, `comms_crew { tasks: [{ role, task, tool? }] }`, hands work exactly one level down and returns the answers:

| Who | Hands to | Limit |
|---|---|---|
| Hermes | orchestrator | one task a call |
| Orchestrator | lead | one task a call |
| Lead | agents, on Claude or Codex | 30 per request |
| Agent | subagents | 4 per agent |

- Daniel can also message the orchestrator or the lead directly and start there. That works before Hermes does.
- 12 crew jobs run at once across Helios; the rest queue. A job waiting for its own crew gives its place back, so the tree can't lock itself up.
- Orchestrator and lead are ordinary agent notes on Claude that Daniel can edit. Crew agents and subagents are temporary, with the lead's workspace, folders and permissions, never wider **(call)**. Each is told to keep to its own folder; nothing enforces that between them.
- They don't post in Comms. The chat shows each hand-off and the orchestrator's and lead's answers; Jobs lists every job **(call)**.
- Hermes is walled off, so an orchestrator or lead on a local model is refused: its answer could carry local-only words.
- Stopping any job stops everything under it and drops what was queued.
- Approvals, money and vault rules are unchanged for every one of them.
- A brain restart ends a request; it isn't resumed.

## Also fixed

`helios-mcp` used `fetch`, which gives up after five minutes without an answer. Approvals, `delegate` and `comms_spawn` that took longer came back as errors. It uses `node:http` now, with no such limit.

## Tests

`brain/test/crew.test.ts`, `brain/test/outside.test.ts` (fake services), `app/tests/comms.mjs`.
