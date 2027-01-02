# Reviewing Helios 1.1.0

This checkout is a development build after release #1. Promotion and installation
are separate, deliberate operations. See [release management](releases.md),
[update recovery](updater-safety.md), [change notes](../../releases/next.md)
and the [implementation checklist](checklist.md).

## Verification record

On January 1, Node 24.22.1 reported success for both `npm run check:fast`
and `npm run check`. The reviewed build fingerprint starts with
`08338fa66154` on local revision `6498492` with uncommitted changes.

| Check | Result |
|---|---|
| Brain | 1,518 passed |
| CLI | 78 passed |
| Desktop | 54 passed, including signed package activation and rollback |
| Rust | 8 passed across the three helpers |
| Python voice checks | 9 passed |
| App | All 60 top-level test-directory modules exited successfully, including support modules |
| Build | Type checking, lint on 97 browser scripts, assembly and smoke check passed |
| Native and offline | Electron end-to-end and offline operations passed |
| Additional visual sweep | 904 route captures plus 24 palette captures, no axe or overflow findings |

The counted test suites total 1,667 tests. Browser scripts, Electron
end-to-end checks and offline operations are separate. During the full run,
the floating button and empty recording fixes landed before their respective
suites ran. The early browser suites and fast checks were repeated against
the resulting sources. The extended visual sweep used the desktop sidebar
label as a readiness check before testing its keyboard shortcut.

A second complete run on the staged runtime passed with exit code zero.
It covered all of the above checks together, including the browser cases
affected by the earlier fixes. There were no failed or skipped Node tests.

## Review the UI

The browser audit uses a temporary vault and a virtual passkey. Save a baseline
and a new capture in two different directories. Set the shell variables `before`, `after`, `examples` and `gallery` to distinct absolute paths. Use a new destination directory for the gallery. The resulting index.html opens offline and has page search,
viewport selection, previous and next buttons, comparison and full-size images.

```sh
export PATH=/opt/homebrew/opt/node@24/bin:$PATH
export TMPDIR=/private/tmp HELIOS_TEST_NO_EXTERNAL=1
HELIOS_SHOTS="$after" node app/tests/visual-audit.mjs --all-sizes
mkdir -p "$examples"
HELIOS_MISSION_SCREENSHOTS="$examples" node app/tests/missions.mjs
INTELLIGENCE_SHOTS="$examples" node app/tests/intelligence.mjs
HELIOS_SHOTS="$examples" node app/tests/time-machine.mjs
HELIOS_SHOTS="$examples" node app/tests/continuity.mjs
node tools/gallery/build.mjs "$before" "$after" "$gallery" "$examples"
```

The January sweep covered 113 live pages at each of 320, 390, 430, 768, 844
landscape, 1024, 1440 and 1920 pixels. It also captured interaction and theme
states. The earlier sweep covered 105 pages. The first pass exposed missing
names on three Time Machine controls. The repeat passed after naming them in
the original markup, before the web components initialize. New routes have
only a current screenshot. The gallery uses test records and local machine
resource counters. Keep it local.

The offline review contains 138 selectable views and 1,838 images. The
54 populated captures include an active mission, conflicting events,
a meeting agenda, a selected decision, memory review, handoff and checkpoint
recovery. Search for **example** in the gallery. The browser check decoded
every image with networking disabled. It exercised page search, comparison,
next and previous controls and viewport selection at narrow and wide widths.

## Feature tests

- **Updates** — release-build, release-counter, releases, update, installed and
  package tests exercise identification, promotion in fixtures, concurrency,
  recovery and isolated signed macOS bundles.
- **Missions and agents** — missions, agent-control, overnight and job runner
  tests exercise durable work, linked decisions, scheduling, conflicts, evidence
  and retry. The owner selects any recommended reassignment.
- **Personal intelligence** — intelligence, memory, attention, planning, map,
  map-records and search-records exercise source links, calendar patterns,
  thresholds, consent, exclusions, local retrieval and model-independent plans.
- **Meetings** — meeting-audio uses a synthetic oscillator and an intercepted
  transcription response. Server and speech tests independently verify session,
  consent, media handling and loopback transport. No microphone is accessed.
- **History and handoff** — [Time Machine](time-machine.md) and continuity tests
  cover passkey restoration in disposable repositories, revisions, concurrent
  sessions, stale writes and invisible chats. Handoff requires an explicit save.
  Its offline queue survives while that page remains open.
- **Rendering and accessibility** — visual-audit, responsiveness, button-motion,
  layout, ui-sdk and individual feature suites cover device widths, keyboard
  navigation, reduced motion, focus, zoom and contrast. [Measurements](performance.md)
  include both improvements and regressions.

## Operator checks

1. Review the staged changes, finish outstanding work, and use the
   [activation instructions](releases.md). The existing data layout needs no
   manual conversion. Check the desktop, brain and UI identities in About Helios.
2. In Settings → Studio, choose **Check services**. This checks local service
   reachability and converter availability. Verify actual speech quality, wake
   detection, local model loading, screen-reader behavior and phone connectivity
   on the intended equipment. Test recording only with participant consent.
3. Follow the [operations guide](../../ops/README.md) for a real backup and
   isolated restore drill. Record the snapshot and comparison counts. Check the
   live market feeds and review the old iCloud copy described in the backlog.
4. To enable the existing pre-commit hook, use `git config core.hooksPath .githooks`
   after review. Run `npm audit` and `npm outdated` monthly in the root and desktop.
   Keep authentication, browser component and Electron upgrades paired with their
   dedicated regression tests. Review breaking changes to Ink, diff and web-push
   separately. Leave the Node types aligned with Node 24.
