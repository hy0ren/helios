# Offline knowledge tools

Operator-run only; the brain never downloads at startup. Requires Node 24, Python 3,
`curl`, XML-compatible `kiwix-manage`/`kiwix-serve`, and `osmium` for places. Install
these yourself; helpers never install software or load launchd jobs.

```sh
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
export HELIOS_KNOWLEDGE_DIR="/your/library/root"
bash tools/knowledge/fetch.sh wikipedia
bash tools/knowledge/fetch.sh osm
```

Supported ids: `wikipedia`, `stackoverflow`, `wikimed`, `gutenberg`, `devdocs`,
`papers`, `osm`, plus every id in `catalog.json` (the suggested libraries). Default root is `~/Helios/Knowledge`, outside the vault. Each ZIM
uses a stable `<id>.zim`; papers and places use `papers.db` and `places.db`.
ZIM discovery reads official directory listings at runtime and chooses the newest
complete exact family. DevDocs installs one available English documentation book,
not the whole DevDocs collection. If upstream changes listing/family conventions,
the helper fails and explains which catalog needs checking.

The helper prints each selected URL and final HEAD byte count (or unknown), plus
total known transfer, before requiring interactive `yes`. Redirect response lengths
are ignored. Piped input cannot consent; explicit `--yes` is for operator commands
or authenticated update actions. Downloads go to unique siblings; HTTP errors,
size mismatches, invalid ZIM magic or rejected `kiwix-manage` XML preserve the old
copy. SHA-256, source URL/name, bytes and acquisition time go into `<id>.manifest.json`.
The local checksum records acquired bytes; it is not an upstream authenticity claim.
Allow space for sources, intermediates, new and existing databases/archives.

`--output /absolute/staged-file --yes` produces only the complete, validated file
at that path. It does not publish library XML or manifests. The backend owns the
vault registry and refreshes XML after its own swap. Standalone ZIM installs build
XML with `kiwix-manage`, validate book id/name/path, then publish `library.xml` for
`kiwix-serve --monitorLibrary`. Publication failures roll back the archive/XML.
Per-target locks and a standalone XML lock refuse simultaneous publications; after
an interrupted process, inspect/remove only the corresponding stale `.lock` files.
No helper writes the vault registry. The brain discovers installed stable filenames.

Check your installed Kiwix version/help supports the XML library interface; libkiwix
15 may remove it. The plist is a template: replace `__KNOWLEDGE_DIR__` with the
absolute library root and check the executable path. It binds only `127.0.0.1:4110`.
No service is installed or enabled by this task.

## Papers: explicit local source inputs

Obtain the Cornell arXiv metadata JSONL snapshot through the operator's
[Kaggle access](https://www.kaggle.com/datasets/Cornell-University/arxiv), following
[arXiv bulk guidance](https://info.arxiv.org/help/bulk_data.html). It is not an
anonymous download implemented here. Obtain PubMed baseline `.xml.gz` files and
verify their adjacent `.md5` files from the
[current NLM baseline](https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/); observe the
[NLM download notices](https://pubmed.ncbi.nlm.nih.gov/download/). The helper does
not silently substitute a partial corpus or download baselines automatically.

Place `arxiv*.json`, `arxiv*.jsonl` (optionally `.gz`) and all baseline `.xml.gz`
files in `$HELIOS_KNOWLEDGE_DIR/sources/`, then run `fetch.sh papers`. Both inputs
are required by acquisition. If several arXiv snapshots exist, the last sorted
filename is chosen; retain one intended snapshot. The builder accepts explicit
inputs for subsets and test fixtures:

```sh
node tools/knowledge/build-papers.mjs --arxiv /inputs/arxiv.json.gz \
  --pubmed /inputs/baseline-directory --out /output/papers.db
```

Repeat `--arxiv`/`--pubmed` as needed. arXiv streams JSONL/gzip; PubMed streams XML
with Python's standard-library iterparse without fetching external DTDs. Mixed
markup and labelled abstracts retain their text; records without abstracts are
intentionally indexed by title and counted. Invalid/truncated inputs or zero
records preserve the old DB. This is a full rebuild, not a daily update/deletion
processor. Keep downloaded datasets/notices as the source of truth; SQLite is
rebuildable. Licenses/access conditions vary for underlying arXiv papers and NLM
records; metadata access does not grant blanket rights to article full text.

## Places and database contract

OSM downloads the rolling [Geofabrik North America PBF](https://download.geofabrik.de/north-america.html)
after HEAD and consent. `build-places.sh input.pbf output.db` invokes
`osmium tags-filter input.pbf n/place -R`, then exports GeoJSONSeq. Only named
place **nodes** are indexed, preferring `name:en`. Places represented solely by
polygons/relations are omitted. Coordinates are longitude, latitude. Attribution:
© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
Retain attribution and comply with ODbL when distributing derived databases.

Both importers create `entries USING fts5(id UNINDEXED, title, body, ref UNINDEXED)`;
ids are `arxiv:<id>`, `pubmed:<PMID>`, `osm:node/<id>`. Fresh sibling databases use
batched transactions, row-count/SQLite/FTS integrity checks and a smoke query before
atomic rename. Tests use tiny fixtures and executable seams `CURL`, `KIWIX_MANAGE`,
`OSMIUM`, `PYTHON`; no corpora or models are downloaded.
