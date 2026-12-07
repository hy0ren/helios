# Phase 2 implementation decisions

Phase 2 was implemented on the current branch without commits or system installation. Tests use temporary vaults, model processes, library fixtures and genuine software passkey sessions. The local SDD ledger is retained because Daniel commits separately.

- Ruling: Work in master, stage only, no worktree/commit, and retain this local ledger — explicit user/AGENTS instructions override skill workflow — cost: reviews use snapshot diffs instead of commit ranges.
- Ruling: Tests and implementation run in temporary data; large model/library downloads, launchd installation, sign-in and Wi-Fi changes remain operator steps — AGENTS forbids real-data/system mutation — cost: actual hardware model quality and downloads need Daniel's verification.
- Ruling: Apply strictest sensitivity across previous turns, current notes and folder levels; inline assist context carries a source section and is independently classified on server — spec privacy requires this beyond the minimal plan signature — cost: conservative local routing for a continued private chat.
- Ruling: Chat adapters explicitly disable tools and inherited MCP integrations where possible instead of trusting an empty cwd — Phase 2 has no action approval flow — cost: extra CLI configuration flags need compatibility tests.
- Ruling: Knowledge search responds with an object carrying results and offline library ids; unqueried registry responds with array — resolves plan array/status mismatch while preserving collection contract — cost: query clients use results property.
- Ruling: Kiwix source navigation uses cookie-only session validation like SSE, with active content removed/restricted by CSP — normal links cannot send X-Helios-Session — cost: cookie-only access limited to read-only public library content.
- Ruling: Ship verified Huihui Qwen3.5-122B-A10B Q4_K (all 8 shards, 74.208240960 GB) and Unsloth Qwen3-Coder-Next Q4_K_M (48.528320544 GB), initial context 32768; details/revisions and primary links in preflight-research.md — available named candidates with usable memory headroom — cost: runtime speed/quality still needs hardware validation. Superseded: Helios General is now Qwen3.8-Flash-Next and the only local model; the coder was dropped Dec 4 (spec §10, "Local models").
- Ruling: Preserve an explicit Local general/Local coder choice while offline; offline fallback by task kind applies to Auto/cloud choices — spec says Daniel can force the model and the chosen local model needs no connectivity — cost: interprets Task3 broad Any offline test wording more narrowly.
- Ruling: Uninstalled offline libraries use unknown size/update values until file or catalog metadata exists, and are shown as not installed/offline — avoids inventing telemetry for sources not downloaded — cost: registry sizeGB/updated allow null until acquisition.
- Ruling: Task7 backend and corpus tools run in parallel in disjoint files against knowledge-schema.md, as proactive parallel delegation requires — fixed FTS/CLI contracts avoid shared-file conflicts — cost: final Task7 integration must verify both halves together.

## Runtime limits

Model weights and public library corpora were not downloaded. Real model speed, memory at the selected context size, installed Kiwix compatibility and a physical internet-off demonstration remain operator checks. The model manager enforces the specified 1.1 × weight-size memory floor; its per-model memory field is an estimate, not measured RSS.

Grounding uses at least 50% overlap among normalized meaningful question terms, not semantic retrieval. Library source pages intentionally run without scripts or forms. Search shows plain matching passages and never invokes a model. Selecting a note for a chat sends its path to the brain, which reads it and applies folder and note sensitivity. A conversation that has retained local context stays local on subsequent turns.

The CLI profiles were checked against the installed binaries with harmless text and synthetic sentinel probes. Claude has no tools or MCP integrations; Codex execution sources and its Code Mode host are disabled while text inference remains available. Unsupported CLI flags or changed output fail as errors; the code does not re-enable tools as a fallback. Both providers use subscription authentication, without API-key environment variables or direct provider API calls.

Public acquisition helpers require compatible operator-installed executables. DevDocs starts with one selected English archive; arXiv snapshots and PubMed baseline files are supplied by the operator. The OSM importer indexes named place nodes, excluding polygon-only and relation-only places. Helpers stage and verify data before replacing installed files; ordinary publication failures restore backups. A process or machine crash between multiple filesystem publications can still need operator recovery.

See [the setup guide](phase-2-setup.md) for commands and prerequisites.

## Nonblocking follow-ups

- Ruling: Defer the five final-review UI usability minors (recovered polling alert, overlapping poll presentation lag, search keyboard reset, duplicate metadata-only note reader, unreachable subtitle wording) — final review confirms no data/auth/privacy failure and principal Phase 2 flows pass — cost: those display/navigation annoyances remain follow-up work.
