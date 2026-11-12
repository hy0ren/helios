# Phase 6: Agent City, Remaining Pillars and Projects Implementation Plan

## As built (checked Nov 9, 2026)

**Status: built.** Hermes and agent-user steps wait on the Studio.

Changed from this plan:
- Seeds are now 14 agents and 6 buildings, counting Hermes.
- **Hermes is treated like a cloud agent:** local-only notes are refused and logged by top folder only. Its `terminal` toolset was removed so it can't install skills from a shell, and the skills hub is off by configuration.
- Workspaces must be one folder inside `/Users/Shared/Helios/Workspaces`.
- `projects` is a derived collection with 12 starter projects, seeded once. Live Projects is one generic workspace.
- Live Professional, Financial and Wellness pages are compact renderers. Prototype extras (performance and sleep charts, resume panels) exist only under `?mock=1`.
- Workouts are stored in the day's note. Day notes share one write queue so concurrent updates aren't lost.
- Fixture code still ships in the single assembled file but is unused in live mode (`live-source.mjs` checks this; the separate `no-fixtures.mjs` sweep was consolidated during the November 10 test audit).

**Not verified:** a Hermes job end to end, the Garmin exporter, a real Health Auto Export payload and real Etsy and YouTube data.
**Deferred:** Agent city floor moves and restyles revert on the next pull, IRA contributions aren't computed, the S&P comparison fetches one holding at a time, activities deleted on Strava keep counting, and GitHub sync rewrites every repo note daily.

This note is the status record; the step checkboxes below were never ticked. Full log, local and not in git: `.superpowers/sdd/2026-10-24-phase-6-pillars-projects-city/progress.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every rail section runs on real data: Agent city on the real agents (plus Hermes Agent in its own building), the Professional, Financial and Wellness pillars, and Projects.

**Architecture:** Same pattern as earlier phases: connectors write vault notes (bulky streams go to the cache), pure functions compute what the pages show, and the existing section views switch from fixtures to the brain's collections. Health data arrives by push from the phone's Health Auto Export app to an ingest-only endpoint. Hermes Agent runs as one more `helios-agent` process with the Helios MCP as its only door.

**Tech Stack:** Health Auto Export (iOS), Strava API (OAuth, `activity:read_all`), `garminconnect` (Python, in `tools/garmin`), GitHub REST API (read-only token), LinkedIn data export (CSV), Etsy Open API v3 and YouTube Analytics API (OAuth, read-only), Stooq history for benchmarks, Hermes Agent (Nous Research).

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md` (§5.4, §5.5, §5.6, §7a, §7b, §7c, §7e, §8 Apple Health). Shared decisions: `2026-10-24-phases-overview.md`. Builds on Phases 1–5.

## Global Constraints

All of the overview's Global constraints, plus:
- Garmin is the source of truth for training metrics, Strava for activities; duplicates are merged by time. All wellness data is local-only (§7c).
- Financial pages are read-only views; Daniel's cost-basis entries win and show "entered by you" (§7a).
- Hermes Agent: own building and realm, no local-only vault folders, no community skill marketplace (only its own skills and Tool hub skills), same "Needs you" approvals; OpenClaw is not used (§7e).
- Shopify is added when the clothing line launches; not in this plan (§7c).

## Review Focus

- Health Auto Export posting the same day twice must not double-count anything. (Task 6)
- One run recorded by both Strava and Garmin must show as one activity with Garmin's metrics. (Task 7)
- The phone's health ingest token must only be able to write health data: every other endpoint returns 401 with it. (Task 6)
- Hermes requesting a marketplace skill or a local-only folder must be refused, and the refusal logged. (Task 2)
- A new agent whose workspace path is inside another agent's workspace must be refused at creation. (Task 1)

---

### Task 1: Agent city on real agents

**Files:**
- Create: `brain/src/city.ts`, `brain/test/city.test.ts`
- Modify: `app/sections/agents.js` (city, buildings, Live activity, Schedules and permissions pages read `agents`, `runs`, `jobs` and `/api/city`; New agent dialog posts), `brain/src/server.ts`

**Interfaces:**
- Produces:
  - `Helios/System/Buildings.md`: `buildings: [{ id, name, style: 'clothing'|'print'|'career'|'research'|'hq', floors: [{ fl, task }] }]`, seeded with the five prototype buildings. New buildings reuse one of the five rendered styles (the Blender art in `app/sections/agents-art*.js` is not regenerated at runtime).
  - `GET /api/city` → buildings with each agent's live state (`run|need|sched|off`, paused, current task, pct).
  - `POST /api/agents` (session) creates `Agents/<id>.md` and its workspace through `ops/agent-user.sh workspace <id>`; refuses a workspace inside another agent's, an id that exists, or an unknown building.
  - Realm and permission edits use Phase 5's `PATCH /api/agents/:id`; the permissions page reads `policy.decision` from the brain.

- [ ] **Step 1:** Tests: `/api/city` groups agents by building and floor; a `need` approval for an agent shows it as `need`; overlapping workspace → 400 `Workspace overlaps <agent>`; Schedules lists next runs from the scheduler.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. On the phone the city art stays hidden (Phase 1 phone layout already does this).
- [ ] **Step 4:** Run → PASS; `node app/tests/agent-city.mjs` (live mode) → PASS.
- [ ] **Step 5: Stage** the files.

### Task 2: Hermes Agent

**Files:**
- Create: `ops/hermes.sh`, `brain/seed/agents/hermes.md`, `brain/test/hermes.test.ts`
- Modify: `brain/src/jobs/launch.ts` (`tool: 'hermes'`), `brain/src/hub/sync.ts` (Hermes skill dir gets only hub skills linked to it)

**Interfaces:**
- Produces:
  - `ops/hermes.sh` installs Hermes Agent for `helios-agent` from Nous Research's official repository at a pinned release, configures its model endpoint as the local general `llama-server` (OpenAI-compatible), its MCP list as only `helios`, and disables its skills hub/marketplace. The non-interactive invocation used by `launch.ts` is taken from `hermes --help` at that release and recorded in the script's header.
  - Building `hermes` (style `research`), agent `hermes` with `realm.folders` limited to `cloud` folders, `tool: 'hermes'`, `builtin: false` (so it asks even for read/draft until Daniel sets limits).

- [ ] **Step 1:** Tests: `realm.folders` for Hermes can't be saved with a `local` folder (PATCH → 400); a `vault_read` of `People/x.md` from a Hermes job → `deny` (not even `ask`); the generated Hermes config has exactly one MCP server, `helios`, and the marketplace setting off.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. Run one small Hermes research job end to end.
- [ ] **Step 5: Stage** the files.

### Task 3: Professional pillar

**Files:**
- Create: `brain/src/connectors/github.ts`, `brain/src/connectors/linkedin.ts`, `brain/src/professional.ts`, `brain/test/professional.test.ts`
- Modify: `app/sections/workmoney.js` (Professional pages on the API), `brain/src/collections.ts`

**Interfaces:**
- Produces:
  - Notes Daniel keeps (templates created once): `Pillars/Professional/Career/Roles/<Company - Role>.md` (`stage: 'applied'|'interview'|'offer'|'rejected'|'accepted'`, `deadline?`, `contact?`), `Academic/Classes/<Course>.md` (`credits`, `grades: [{ item, weight, score }]`), `Clubs/<Club>.md` (`role`, `hoursPerWeek`), `Research/<Paper>.md` (`due`, `targetWords`, `draftPath`).
  - `gpa(classes): { projected: number; lowest: string }` (4.0 scale, letter cutoffs A ≥ 93, A- ≥ 90, B+ ≥ 87, B ≥ 83, B- ≥ 80, C+ ≥ 77, C ≥ 73).
  - GitHub (read-only fine-grained token in Keychain `github`): repos with last push and open PRs → `Pillars/Professional/Projects/<repo>.md`.
  - LinkedIn: `POST /api/import/linkedin` with the export zip → `Connections.csv` rows matched to People by name/email, setting `circle: 'Professional network'` for new ones only.

- [ ] **Step 1:** Tests: GPA on a fixture (two A courses, one at 88% → B+) → projected 3.81 with the B+ course as `lowest`; LinkedIn import doesn't change an existing person's circle; a role with a deadline in 13 days appears in "answer by"; GitHub 401 → connector `need`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; check `#/pillars/professional:Career` → OK.
- [ ] **Step 5: Stage** the files.

### Task 4: Financial pillar

**Files:**
- Create: `brain/src/finance.ts`, `brain/test/finance.test.ts`
- Modify: `app/sections/workmoney.js` (Financial pages on `accounts`, `cards`, `holdings`, `transactions`), `brain/src/server.ts`

**Interfaces:**
- Consumes: Phase 3 Plaid data, Stooq history.
- Produces:
  - `flags(transactions): { dup: id[]; up: { merchant, from, to }[] }`: `dup` = same merchant and amount within 3 days; `up` = a recurring merchant (≥ 3 monthly charges) whose latest amount is higher.
  - `cushion(hysa, monthlySpend) → months` and `apyEarnedYTD(account)`.
  - `vsBenchmark(holdings, days = 365) → { portfolioPct, spxPct }` from Stooq daily closes.
  - `PATCH /api/holdings/:id/basis` (session) writes `basisOverride` to the holding note; every figure carries `basisSource: 'plaid'|'you'`.
  - IRA contribution limit and other yearly limits come from `Helios/System/Goals.md`, not code.

- [ ] **Step 1:** Tests: two $42.10 charges from one merchant two days apart → `dup`; Strava $11.99 → $14.99 after three months at $11.99 → `up`; a basis override survives the next Plaid sync and shows `you`; no endpoint in `finance.ts` accepts a payment or transfer (source-grep test as in Phase 3).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; check each Financial page → OK.
- [ ] **Step 5: Stage** the files.

### Task 5: Ingest tokens

**Files:**
- Create: `brain/src/ingest-auth.ts`, `brain/test/ingest-auth.test.ts`

**Interfaces:**
- Produces: `POST /api/ingest-tokens` (session + step-up) `{ scope: 'health' }` → a token shown once; stored hashed in `<dataDir>/ingest.json`. `requireIngest(req, scope)` accepts `Authorization: Bearer <token>` only on `/api/ingest/<scope>`.

- [ ] **Step 1:** Tests: the token works on `/api/ingest/health`; the same token on `/api/people`, `/api/approvals/x` or `/api/stream` → 401; a revoked token → 401.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** both files.

### Task 6: Apple Health ingest

**Files:**
- Create: `brain/src/connectors/health.ts`, `brain/test/health.test.ts`, `brain/test/fixtures/health-auto-export.json`

**Interfaces:**
- Produces:
  - `POST /api/ingest/health` (ingest token) accepting Health Auto Export's JSON (metrics + workouts). Daily summaries → `Pillars/Wellness/Daily/<date>.md` (`sleepMin`, `rhr`, `hrv`, `steps`, `weightKg?`); workouts → cache `workouts` keyed by start time + type.
  - Setup in `ops/README.md`: Health Auto Export REST automation to `https://<HELIOS_TS_HOST>/api/ingest/health`, daily, with the ingest token header.

- [ ] **Step 1:** Tests on the fixture: posting it twice yields the same notes and the same cache rows (idempotent upserts); a metric with an unknown name is ignored; sleep sessions spanning midnight count toward the wake-up date.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 7: Strava and Garmin, merged

**Files:**
- Create: `brain/src/connectors/strava.ts`, `tools/garmin/export.py`, `tools/garmin/requirements.txt`, `brain/src/connectors/garmin.ts`, `brain/src/training.ts`, `brain/test/training.test.ts`
- Modify: `brain/src/collections.ts` (`training` mapper)

**Interfaces:**
- Produces:
  - Strava OAuth (`activity:read_all`, tokens in Keychain) → activities; Garmin via `tools/garmin/export.py` (credentials in Keychain `garmin`, passed on stdin) → activities plus training load, HRV, sleep, body battery.
  - `mergeActivities(strava, garmin)`: same sport and start within 10 minutes → one activity, Garmin metrics, Strava id and kudos kept.
  - Training plan note `Pillars/Wellness/Training/Plan.md` (Daniel's): `race`, `weeks: [{ wk, miles, long }]`, `start`. `training` records: weekly miles vs plan, `now`, `next`, `race`.
  - Daily briefing `wellness` list filled from the plan and today's recovery.

- [ ] **Step 1:** Tests: a Strava run at 06:02 and a Garmin run at 06:05 → one; a ride and a run at the same time → two; week 12 of 18 computed from `start`; Garmin script failure → connector `need` with the script's error, Strava data still shown.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 8: Wellness pages

**Files:**
- Create: `brain/src/routines.ts`, `brain/test/routines.test.ts`
- Modify: `app/sections/wellness.js` (Health, Fitness, Appearance, Mental on the API), `brain/src/server.ts`

**Interfaces:**
- Produces:
  - Appearance: `Pillars/Wellness/Appearance/Routines.md` (`morning`, `night` step lists), `Products/<name>.md` (`sizeMl`, `perUseMl`, `usesPerDay`, `openedOn`). `runsOutOn(product) → date`; reorder reminder `notify` 5 days before.
  - Routine checks: `POST /api/routines/check` → today's daily note.
  - Mental: `POST /api/mood` `{ score: 1–5, note? }` → today's daily note `mood`.

- [ ] **Step 1:** Tests: 50 ml sunscreen, 2 ml per use, once a day, opened Sep 29 → runs out Oct 24, reminder on Oct 19; checking a routine step twice doesn't duplicate; mood outside 1–5 → 400.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; check each Wellness page → OK.
- [ ] **Step 5: Stage** the files.

### Task 9: Projects

**Files:**
- Create: `brain/src/projects.ts`, `brain/src/connectors/etsy.ts`, `brain/src/connectors/youtube.ts`, `brain/test/projects.test.ts`
- Modify: `brain/src/collections.ts` (`projects` mapper), `app/sections/projects.js`, `app/shell/10-core.js` (the Projects tree is built from the `projects` collection instead of the hard-coded list)

**Interfaces:**
- Produces:
  - `Projects/<Name>/Project.md`: `name, icon, stage, status: 'active'|'past', line, next, steps: [text, done][], building?, metrics?: { source: 'etsy'|'youtube', ... }`; other notes in the folder are the project's notes, other files its files.
  - `POST /api/projects` (session) creates the folder from the New project dialog; `PATCH /api/projects/:id` for steps and stage.
  - Etsy (orders, revenue; read-only OAuth) and YouTube Analytics (views, subscribers; read-only Google scope added to Phase 3's OAuth) write `metrics` daily.
  - The ten active projects and two past ones from the prototype, including Posting, are created as starter notes on first run if their folders don't exist.

- [ ] **Step 1:** Tests: a folder with `Project.md` and two notes → one project with 2 notes; a past project sorts under Past; creating a project with an existing name → 409; Etsy 401 → connector `need`, the project page still renders.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; check `#/projects/p-overview` and `#/projects/p-posting` → OK.
- [ ] **Step 5: Stage** the files.

### Task 10: Mock data retired

**Files:**
- Modify: `app/shell/11-fixtures.js` (loaded only in `?mock=1`), `app/tests/*.mjs` (run in both modes)
- Create: `app/tests/no-fixtures.mjs`

- [ ] **Step 1:** Write the test: in live mode against an empty vault, no page shows a fixture name (grep the rendered text for "Marcus Lee", "Fathom", "VYCE" etc. from the fixtures file) and every page shows its empty state.
- [ ] **Step 2:** Run → FAIL wherever a page still reads fixtures directly.
- [ ] **Step 3:** Fix each page found.
- [ ] **Step 4:** Run → PASS. Remove the "Sample data" chip in live mode.
- [ ] **Step 5: Stage** the files.
