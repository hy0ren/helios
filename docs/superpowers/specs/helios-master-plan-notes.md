# Helios master plan: running notes

Decisions collected during brainstorming. These feed the master design document, which is still to be written and approved.

## Identity
- The assistant and the app are both called **Helios**, never "Jarvis".
- Feel: Iron Man's JARVIS crossed with Spider-Man's suit AI (Karen / EDITH). Futuristic, holographic, cyberpunk-leaning, but usable all day.
- Rounded controls and Cursor-like usability. **No brutalist look** (rejected in v1) and **no generic AI-startup look** (rejected in v2).
- The orb is locked: a holographic fragment sphere (white-hot orange core, mixed orange and blue shell), with voice bars underneath. Prototype: `.superpowers/brainstorm/*/content/orb-v5.html`.

## Sections (top-left switcher, Cursor-style, "+" adds more)
1. Command center: chat and jobs, tool hub, local models, offline knowledge.
2. Briefings: daily, weekly and yearly (email action items, calendar, markets and gold, politics, fitness goals, people to reach out to).
3. Pillars: Professional, Social, Romantic (Alex), Financial, Wellness, plus user-created pillars.
4. Projects and hustles: current and past, plus user-created projects.
5. **Agent city** (added Oct 20): a live view of what every sub-agent is doing, some running round the clock. Agents live in "digital buildings" per domain (e.g. a Clothing line building where one agent does market research and another drafts mockup designs).

## Features to include
- **Right-click AI assist (added Oct 20):** right-click any item (email, person, event, account, job, agent, note, project) to get Helios actions (ask about this, summarize, draft, explain, add to project) or open a small floating mini chat with that item's context.
- Users can create their own sections, pillars and projects.
- Voice back-and-forth with Helios (later phase).

## Platform and infrastructure
- Runs on an M5 Mac Studio Ultra (256 GB RAM, 4 TB storage). The "brain" is a background service there.
- Electron desktop app. The phone connects over Tailscale (home-screen web app first, native Expo app later). Jobs keep running after a command is sent from the phone, with notifications on finish or approval.
- Obsidian vault (plain markdown) is the single store for personal data. It stays local on the Studio and is never on GitHub. Backups go to Time Machine.
- GitHub holds code only.
- Agents: Claude Code and Codex via subscriptions (no API), plus local Hugging Face models (an abliterated general model and a coder model, both swappable via MLX / llama.cpp). Falls back to local when offline.
- Offline knowledge: Kiwix (Wikipedia, Stack Overflow, WikiMed, Gutenberg), DevDocs, OpenStreetMap, arXiv / PubMed.
- Tool hub: one master set of skills, MCP servers and AGENTS.md, synced to Claude Code, Codex, Cursor, Antigravity and OpenCode, with an inventory view. Secrets live in the Keychain.

## Open decisions
- Financial data: Plaid (automatic) or manual updates.
- Health data export from iPhone (Shortcut or Health Auto Export).

## Visual direction (Oct 21)
- v2 "soft rounded AI-startup" look rejected as "AI slop". Daniel wants an Avengers/Stark feeling that still reads as a professional tool, not cartoonish.
- Chosen: **Flight deck** (SpaceX Dragon / modern glass cockpit: futuristic through restraint, flat and very dark, high contrast, confident type, clear nominal / attention / action status hierarchy, rounded touch-size controls) **with a mild touch of Precision instrument** (fine technical line work, arc gauges, tick marks, telemetry readouts).
- **The orb sits in the center of the Command center page** as the main voice / dictation surface (talk to Helios by voice later).

## Local model candidates (checked Oct 22, 2026; re-check at build time)
- Chat (abliterated): huihui-ai's Huihui-DeepSeek-V4-Flash-abliterated (GGUF, llama.cpp; the most-downloaded uncensored model of 2026 per one source) or huihui-ai Qwen3.5-122B-A10B abliterated (GGUF / Ollama, about 81 GB, 256K context). No official MLX build was found for either.
- Coding: Qwen3-Coder-Next (Apache 2.0, about 70.6% SWE-bench Verified reported, about 46 GB) or Qwen3.6 27B (77.2% reported). The strongest open coders (Kimi K3, DeepSeek V4 full) are too big to run locally.
