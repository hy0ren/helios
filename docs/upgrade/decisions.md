# Upgrade decisions

- Retain the existing checkout. Baseline measurements and screenshots use isolated fixtures. The parent integrates shared startup, server routes, lazy bundles and navigation, reviews changes, runs the complete checks and stages only authorized files.
- Release 1 is the historical baseline at 43a6515. The incoming version is 1.1.0 in development. Only deliberate promotion by the owner can append the next release. Rolling the installed app back never rewinds the ledger.
- New owner-facing routes inherit the existing authenticated brain boundary. Mission records live in local vault notes. Invisible conversations are excluded from persistent and cross-device workflows.
- The Mac owner authorizes a local build through the build tool. Prepared packages use private receipts and checked code signatures. There is no remote feed or renderer-controlled executable path. A native dialog precedes a bundle exchange. The source checkout supplies dependencies and helper paths. Updating a bundle does not change Git or increment the release counter.
- The project entry point remains brain/src/main.ts. Service composition moved to brain/src/service.ts so the bootstrap can select the installed build before loading any service modules. Automated fixtures use temporary homes.
- Distinct agents own design, mission records and workflows, and agent orchestration. Baseline and audit artifacts are under /tmp/helios-next pending durable gallery generation.
- Alerts, search over records and scenarios are worked out from saved records without a model. Meeting notes only ever reach a model on this Mac, and a summary is saved only after it is kept.
- Map corrections live in the vault at System/Intelligence/map-corrections.md, so deleting the index loses none. Only connections found by name can be hidden; written links are changed in the note.
- What if does arithmetic on numbers typed into the page. It cannot reach an account.
