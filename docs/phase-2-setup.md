# Phase 2 operator handoff

No software, service, model or library was installed during implementation. Tests
use temporary fixtures. Hardware setup and the physical offline demonstration
remain Daniel's steps.

Use Node 24 for every Node/npm command:

```sh
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
```

The brain requires existing `llama-server` on PATH, and subscription-authenticated
`claude` / `codex` CLIs for cloud choices. Model access uses these CLIs, never vendor
API keys. The current general/coder defaults use context 32768 on loopback ports
4111/4112. Registries are `<vault>/Helios/System/Models.md` and
`<vault>/Helios/System/Knowledge.md`; library/model payloads stay outside the vault.

If Claude replies "Not logged in", check `claude auth status` in Terminal on the
Mac and run `claude auth login` yourself to restore the subscription sign-in.
Then retry the chat; no API key is needed. Chat and CLI harness sessions use
Daniel's sign-in. Agent city jobs use the separate `helios-agent` sign-in described
in [Operations setup](../ops/README.md).

`hf` must already be available for this operator-run weight download. Qwen3.8 Flash Next
is the default llama.cpp model and can serve both local roles:

```sh
bash tools/models/download.sh unsloth/Qwen3.8-Flash-Next-GGUF UD-Q4_K_XL/Qwen3.8-Flash-Next-UD-Q4_K_XL-00001-of-00004.gguf
```

The helper expands all four shards. The revision is pinned to
`f5d175de2cf7f720d45d6064019a81fcf056e986`. Weights are about 111.33 GB in
decimal units; loading reserves a 1.1× estimate against available RAM,
not measured RSS. The helper uses `HELIOS_MODELS_DIR` or `~/Helios/Models`;
the current brain manager reads `~/Helios/Models` by default, so keep those aligned.
Missing weights/load failures leave the brain available. Local models provides
protected Load/Unload and reports actual refusal errors. You can also connect an
existing oMLX server for shareable chat and project context from the same screen.
Private notes, raw Gmail and calendar data and the daily briefing require llama.cpp.
See [local model setup](../ops/README.md#models-from-chat).

Knowledge prerequisites: Python 3, `curl`, XML-library-compatible `kiwix-manage`
and `kiwix-serve`; places also require `osmium`. Check your Kiwix version's XML
support (libkiwix 15 may remove it). The loopback serving template is
`ops/com.helios.kiwix.plist`; it is not installed or enabled here.

```sh
export HELIOS_KNOWLEDGE_DIR="/absolute/library/root"
bash tools/knowledge/fetch.sh wikipedia
bash tools/knowledge/fetch.sh stackoverflow
bash tools/knowledge/fetch.sh wikimed
bash tools/knowledge/fetch.sh gutenberg
bash tools/knowledge/fetch.sh devdocs
bash tools/knowledge/fetch.sh papers
bash tools/knowledge/fetch.sh osm
```

Helpers discover archives, show HEAD sizes (possibly unknown), and require
interactive `yes`; `--yes` is explicit operator consent. Keep disk space for inputs,
intermediates, existing and replacement files. Five ZIMs use stable `<id>.zim`,
papers uses `papers.db`, places uses `places.db`, plus `library.xml`. The helper
never edits the vault registry. Authenticated UI Update invokes the same helper
with a staged output and explicit `--yes`; the backend validates and publishes it.
Existing search stays available during replacement. Updates can transfer large
archives. Missing libraries remain visible with unknown size/date.

Papers acquisition requires an operator-acquired arXiv JSONL(.gz) snapshot plus
PubMed baseline `.xml.gz` under `$HELIOS_KNOWLEDGE_DIR/sources/`; Kaggle access,
NLM verification/notices and source rights remain operator responsibilities. A
subset can be imported explicitly:

```sh
node tools/knowledge/build-papers.mjs --arxiv /inputs/arxiv.json.gz --pubmed /inputs/baselines --out /output/papers.db
bash tools/knowledge/build-places.sh /inputs/region.osm.pbf /output/places.db
```

Papers is a full rebuild, not an incremental daily updater. DevDocs chooses one
available English book. Places indexes named nodes only, omitting polygons and
relations; preserve OpenStreetMap attribution/ODbL requirements. Search is lexical
FTS/Kiwix retrieval. See [Knowledge tools](../tools/knowledge/README.md) for source
links, input conventions, transaction/recovery behavior and limits.

Studio health reports system memory, disk and uptime. Temperature is unavailable
(`—`); there is no process RSS, fan, GPU or health-score telemetry. After installing
and checking the local model, Daniel can disable Wi-Fi and ask Helios a question:
the connection chip should say Offline and the reply should identify Local
general. Automated coverage substitutes an offline probe and local adapter; it
does not establish model quality or physical hardware readiness.
