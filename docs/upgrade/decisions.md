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

## Integrated checkout at 6498492

- Preserved the existing Mission Control, release ledger, Map, oMLX runtime and standing watches. New decision records live under System/Decisions with local sensitivity. The owner Map resolves saved references against its visible records. It never follows arbitrary filesystem paths.
- Memory confidence describes the age of the user's confirmation. It falls from 100 to zero over 180 days. Reply metadata carries the selected topics only for the active conversation. Invisible turns skip retrieval.
- Meeting audio requires fresh participant consent per clip. Stop and transcribe calls the brain's loopback speech service directly. The clip and unaccepted text stay transient. The owner decides what enters the notes.
- One handoff per brain makes the destination explicit. A stale writer has to choose how to resolve a conflict. Permission checks read the current note and folder, even if the cached chat still says cloud.
- A project restoration requires a Git checkpoint. Recovery saves the current state first. Agent selection suggests eligible agents with reviewed, relevant work and leaves the final choice with the user.
- Overnight and recurring jobs defer while the native updater reserves a restart. The brain rejects new edits during the exchange and checks running work again before restarting. Release identity includes promotion metadata. Different signed artifacts can be prepared from the same source without advancing the counter.
- The linter uses the existing TypeScript compiler. No new npm or Cargo dependency was introduced. The transitive ws patch stays in its existing major. Both root and desktop dependency audits reported zero known vulnerabilities after the update.
- Existing Rust helpers retain their fallbacks. The [measured workloads](performance.md) did not justify another binary. Phone motion and timing measurements come from Chrome fixture runs, not hardware battery measurements.
- The update flow saves ordinary panel drafts once, blocks temporary contexts and refuses to restart with invisible conversations. Browser reload recovery stays in the requesting tab. Desktop recovery spans a process restart.
- The CLI adds three read-only views through the existing owner socket. No command starts a job or applies a release.
- The reduced-motion navigation soak found that the idle wrapper retained detached canvases. Cleanup runs before the idle return. The locked orb drawing functions are unchanged.
- The local branch is based on 6498492. The locally recorded origin/master has a5773b2 with overlapping search, agent, briefing and test work. This checkout was neither rebased nor merged. Reconcile that commit during manual Git review and repeat the full check after integration.
