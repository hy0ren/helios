`claude-stream.jsonl` is an actual sanitized Claude CLI capture from Phase 2 research: a harmless `HELIOS_FIXTURE_OK` response with session identifiers sanitized. It preserves partial events followed by the duplicate complete assistant message.

`codex-exec.jsonl` is an actual sanitized Codex CLI capture from the independent Phase 2 isolation probe (version `0.164.0-alpha.11.1`, executable SHA256 `a04752e4d46a4d89e53e6f61c59c5349a638c8ce172ffbf391fd482b4d902a4e`). The probe ran in a temporary isolated workspace against a synthetic sentinel file. Tool enumeration and attempted patch operations all returned `code-mode host is disabled`; the sentinel remained untouched. The thread identifier is sanitized. The intentionally disabled tool host emits a specific startup diagnostic that the adapter tolerates before streaming the normal response.

Usage-limit events constructed inside `cli.test.ts` remain representative, not captured quota responses.
