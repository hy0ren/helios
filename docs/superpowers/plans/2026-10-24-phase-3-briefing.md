# Phase 3: Morning Briefing Implementation Plan

## As built (checked Nov 9, 2026)

**Status: built.** Setup is in [phase-3-setup.md](../../phase-3-setup.md).

Changed from this plan:
- Google OAuth starts from a guarded route and returns to a one-shot PKCE callback at `/oauth/google/callback`, outside `/api`, because provider redirects can't send the session header.
- Connector records, sync state and summaries live in the vault or log; SQLite is only a cache.
- Full Gmail drafts live in local Mail notes, while the UI shows summaries.
- Markets use FRED and EIA since Nov 9, 2026 (Stooq's free CSV endpoint stopped working); news uses three RSS feeds.
- An independent check after completion found real blockers. The Nov 2 audit fixed the calendar, proposal, Plaid cache, briefing and CLI scope items, and its record lists only Phase 5 and 6 minors as still open (see the end of the Phase 6 log).

**Not verified:** real Google and Plaid accounts, Plaid Link, and a real 5:30 AM run.

This note is the status record; the step checkboxes below were never ticked. Full log, local and not in git: `.superpowers/sdd/2026-10-24-phase-3-briefing/progress.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Herald writes a real briefing into the vault at 5:30 AM every day from Gmail, Google Calendar, Plaid holdings, markets, gold and news, plus weekly and yearly reviews; the Calendar page syncs both ways; the Connectors section shows real accounts and their health.

**Architecture:** A scheduler in the brain runs named jobs on cron-style times. Connectors are read-only modules that fetch data and write notes (or cache rows for bulky data) through the vault; each reports health. Google and Plaid tokens live in the Keychain. The briefing is written entirely by the local general model, so no email or financial data leaves the Studio.

**Tech Stack:** Google OAuth 2.0 loopback + PKCE (no SDK, `fetch`), Gmail API, Google Calendar API, Plaid API (`/link/token/create`, Transactions, Investments, Liabilities, Balance) and Plaid Link JS, Stooq CSV quotes, RSS via `fast-xml-parser`.

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md` (§5.3 Briefings, §5.7 Connectors, §7a, §7b, §7c). Shared decisions: `2026-10-24-phases-overview.md`. Builds on Phases 1–2.

## Global Constraints

All of the overview's Global constraints, plus:
- Plaid: read-only products only (Balance, Transactions, Investments, Liabilities). No payment or transfer product, ever (§7a).
- Google Calendar is read + write; Daniel's own edits sync automatically; an agent's event goes through "Needs you" (§7c).
- Gmail is read-only except Daniel's explicit Send on a drafted reply, which needs a passkey step-up.
- Briefing schedule: daily 5:30 AM; weekly review Sunday night; "2026 so far" refreshed with it (§5.3).
- Markets: Stooq. News: BBC World, NPR News and PBS NewsHour RSS, summarized neutrally with "why it matters" (§5.3, §9).
- Currency: USD only; other currencies are rejected before aggregation (`build/DATA-CONTRACTS.md`).

## Review Focus

- An expired or revoked Google token must mark the connector "Needs sign-in", raise a notification, and still produce a briefing with "Email unavailable". (Task 4)
- An event changed in Helios and in Google Calendar within the same sync window must end as one event, the newer change winning, with the other logged. (Task 6)
- If the brain was down at 5:30, the daily briefing must run as soon as it starts that day, once. (Task 1)
- A dead or malformed RSS feed must not stop the briefing; the other feeds are used. (Task 8)
- No briefing request may route to Claude or Codex (assert the target). (Task 9)

---

### Task 1: Scheduler

**Files:**
- Create: `brain/src/scheduler.ts`, `brain/test/scheduler.test.ts`

**Interfaces:**
- Produces: `class Scheduler { add(job: { id: string; when: string /* 'daily 05:30' | 'weekly sun 21:00' | 'every 15m' */; run: () => Promise<void> }): void; start(): void; nextRun(id: string): string | null }`. Each run appends a `run` event (start and outcome). Missed daily/weekly runs since the last logged run execute once at start.

- [ ] **Step 1:** Tests with a fake clock: `daily 05:30` fires at 05:30 local and not twice; started at 07:00 with no run logged today → runs once immediately; `every 15m` fires 4 times in an hour; a throwing job logs `outcome: 'fail'` and the next run still happens; DST change day still fires once.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement with one `setTimeout` to the nearest next run.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** both files.

### Task 2: Keychain secrets and connector framework

**Files:**
- Create: `brain/src/secrets.ts`, `brain/src/connectors/base.ts`, `brain/test/connectors.test.ts`
- Modify: `brain/src/collections.ts` (`connectors` mapper), `brain/src/server.ts`

**Interfaces:**
- Produces:
  - `secrets.get(key): Promise<string|null>`, `secrets.set(key, value)`, `secrets.del(key)` via `security find/add/delete-generic-password -s helios -a <key>`.
  - `interface ConnectorDef { id; name; logo; what; pillars: string[]; tier: 'local'|'summary'|'cloud'; access: string; every: string; sync(ctx: { vault; index; log; secrets }): Promise<void> }`
  - `registerConnector(def)`: schedules `sync`, tracks `{ last, next, expiry, err: number[] /* 7-day error counts */, need?: string }` in `Helios/System/Connectors.md` frontmatter, and exposes the `Connector` wire shape.
  - `class NeedsSignIn extends Error`: a sync throwing it sets `need` and appends a `notify` event (tone `need`, link `['connectors','health']`).
  - `GET /api/connectors`, `POST /api/connectors/:id/sync` (session).

- [ ] **Step 1:** Tests: a fake connector that succeeds updates `last`; one throwing `NeedsSignIn` sets `need` and notifies once (not on every retry); `secrets` round-trips under a test service name.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 3: Google OAuth

**Files:**
- Create: `brain/src/google/oauth.ts`, `brain/test/google-oauth.test.ts`

**Interfaces:**
- Produces: `googleToken(): Promise<string>` (refreshes as needed, throws `NeedsSignIn`), `GET /api/google/connect` (session) → redirects to Google with PKCE, `GET /api/google/callback` stores the refresh token in Keychain `google-refresh`. Client id/secret in Keychain `google-client`. Scopes: `gmail.readonly`, `gmail.send`, `calendar.events`.

- [ ] **Step 1:** Tests against a fake token endpoint: callback with a wrong `state` → 400; refresh failure `invalid_grant` → `NeedsSignIn`; an access token is reused until 60 s before expiry.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. Manually connect Daniel's account once.
- [ ] **Step 5: Stage** both files.

### Task 4: Gmail connector

**Files:**
- Create: `brain/src/connectors/gmail.ts`, `brain/test/gmail.test.ts`
- Modify: `brain/src/collections.ts` (`mail` mapper)

**Interfaces:**
- Consumes: `googleToken`, `local-general` via `streamLocal`.
- Produces:
  - Every 15 minutes: threads in INBOX from the last 48 h. Raw messages go to the cache table `mail_raw` (index DB, rebuildable from Gmail). For each new thread the local model returns JSON `{ sum, due, urgent, needsReply, draft? }`.
  - `mail` records: `{ id, from, when, subj, sum, due, urgent, draft, hand }`.
  - `POST /api/mail/:id/send` (session + step-up) → `policy.execute('triage','send', {approval})` → Gmail `users.messages.send` as a reply in-thread.

- [ ] **Step 1:** Tests with fake Gmail responses: two threads → two `mail` records with summaries from a fake local model; a thread already summarized isn't re-summarized; send without step-up → 403; send with step-up → one Gmail call and an `action` event; `invalid_grant` → connector `need` set.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 5: Calendar notes

**Files:**
- Create: `brain/src/calendar.ts`, `brain/test/calendar.test.ts`
- Modify: `brain/src/collections.ts` (`events`, `proposals` mappers)

**Interfaces:**
- Produces:
  - Event note `Calendar/<YYYY>/<MM>/<googleId>.md` with frontmatter matching `CalendarEvent` (`date`, `s`, `e` as local minutes, `allDay`, `title`, `cal`, `loc`, `notes`, `repeat`) plus `etag`, `googleUpdated`.
  - `cal` is mapped from the Google calendar name via `Helios/System/Calendars.md` (`personal|training|school|social`).
  - Proposal note `Calendar/Proposals/<id>.md` (`agent`, `why`, `ev`).

- [ ] **Step 1:** Tests: Google event JSON ↔ note round-trip (timed, all-day, weekly recurring master); a cancelled event deletes its note.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement the mappers.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 6: Calendar two-way sync

**Files:**
- Create: `brain/src/connectors/gcal.ts`, `brain/test/gcal.test.ts`
- Modify: `brain/src/server.ts`, `app/sections/calendar.js` (writes call the API instead of mutating fixtures)

**Interfaces:**
- Produces:
  - Pull every 5 min with `syncToken` per calendar (full resync on 410).
  - `POST /api/events`, `PATCH /api/events/:id`, `DELETE /api/events/:id` (session): Daniel's edits go straight to Google, then the note is rewritten from Google's response.
  - `POST /api/proposals` (agents, phase 5) and `POST /api/proposals/:id/approve` (session + step-up) → `policy.execute(agent, 'calendar.write', {approval})` → create in Google.
  - Conflict: a local edit sent with the note's `etag`; Google 412 → refetch; the newer `updated` wins and a `warn` event records the losing version.

- [ ] **Step 1:** Tests with a fake Calendar API: incremental pull applies adds/edits/deletes; a local edit with a stale etag resolves to the newer version and logs `warn`; approving a proposal without step-up → 403; with it → one insert.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `node app/tests/calendar.mjs` (live mode) → PASS.
- [ ] **Step 5: Stage** the files.

### Task 7: Plaid, read-only

**Files:**
- Create: `brain/src/connectors/plaid.ts`, `brain/test/plaid.test.ts`, `app/shell/14-plaid-link.js`
- Modify: `brain/src/collections.ts` (`accounts`, `holdings`, `cards`, `transactions` mappers), `brain/src/server.ts` (CSP allows `https://cdn.plaid.com` for Link only)

**Interfaces:**
- Produces:
  - `POST /api/plaid/link-token` (session) with `products: ['transactions','investments','liabilities']`; `POST /api/plaid/exchange` stores each item's access token in Keychain `plaid-<itemId>`. Plaid client id/secret in Keychain `plaid-client`.
  - Daily 5:00 AM sync. Account summaries → `Pillars/Financial/Accounts/<id>.md` (`sensitivity: local`). Holdings with Plaid cost basis → `Pillars/Financial/Holdings/<ticker>.md`, keeping any `basisOverride` Daniel entered ("entered by you" wins, §7a). Transactions → cache table `transactions` (24 months, rebuildable from Plaid). Liabilities → `cards`.
  - A request body or code path naming any Plaid payment/transfer endpoint is a test failure (grep test).

- [ ] **Step 1:** Tests with fake Plaid responses: holdings map to the `Holding` wire shape with `plaid` lots; an existing `basisOverride` survives a sync; a non-USD account is skipped with a `warn` event; a source-grep test fails if `transfer` or `payment_initiation` appears in `brain/src/connectors/plaid.ts`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. Link one real institution manually.
- [ ] **Step 5: Stage** the files.

### Task 8: Markets, gold and news

**Files:**
- Create: `brain/src/connectors/markets.ts`, `brain/src/connectors/news.ts`, `brain/test/markets-news.test.ts`

**Interfaces:**
- Produces:
  - `quotes(symbols: string[]): Promise<{ sym, close, prevClose, pct, date }[]>` from `https://stooq.com/q/l/?s=<a,b>&f=sd2t2ohlcp&h&e=csv`. Always fetches `^spx`, `^ndq`, `^dji`, `xauusd`, plus every holding's ticker (`<ticker>.us`).
  - `headlines(): Promise<{ source, title, link, published }[]>` from the three feeds, deduplicated by normalized title, last 24 h.

- [ ] **Step 1:** Tests: CSV with an `N/D` row skips that symbol; one feed returning HTML instead of XML is skipped and the other two still return items; duplicate stories across feeds collapse to one.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 9: Herald: the daily briefing

**Files:**
- Create: `brain/src/briefing/daily.ts`, `brain/src/briefing/prompts.ts`, `brain/test/briefing.test.ts`
- Modify: `brain/src/main.ts` (schedule `herald-daily` at `daily 05:30`)

**Interfaces:**
- Consumes: `mail`, `events`, `holdings`/`accounts`, `quotes`, `headlines`, router (kind `summarize` → always `local-general`).
- Produces:
  - `writeDaily(date: string): Promise<Note>` → `Briefings/Daily/<date>.md`, `sensitivity: local`. Frontmatter carries the structured parts the UI renders: `mail: [{id, from, subj, due, draft}]`, `today: [eventIds]`, `markets: [{sym, pct}]`, `gold`, `holdings: {total, dayPct}`, `news: [{title, why, link}]`, `wellness: []` and `people: []` (filled by phases 6 and 4), `headline` (the one-line summary). Body is the prose briefing.
  - A missing source becomes one line ("Email unavailable: Gmail needs you to sign in again") instead of failing.
  - After writing: `notify` event "This morning's briefing is ready", link `['briefing','today']`.

- [ ] **Step 1:** Tests with fake sources: the note has every frontmatter key; Gmail throwing → the body contains `Email unavailable`; the router is called only with kind `summarize` and the model call target is `local-general`; running twice for one date overwrites, not duplicates.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. News prompt: "Neutral wording. One sentence on why it matters to Daniel."
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 10: Weekly and yearly reviews

**Files:**
- Create: `brain/src/briefing/review.ts`, `brain/test/review.test.ts`
- Modify: `brain/src/main.ts` (schedule `herald-weekly` at `weekly sun 21:00`)

**Interfaces:**
- Produces:
  - Goals note `Helios/System/Goals.md` that Daniel edits: `goals: [{ id, label, target, unit, source: 'training'|'transactions'|'manual' }]`.
  - `writeWeekly(weekStart)` → `Briefings/Weekly/<YYYY>-W<ww>.md`: totals vs plan from the week's data (spending by category vs budget in Goals, events attended, and training once phase 6 lands).
  - `writeYearly(year)` → `Briefings/Yearly/<YYYY>.md`: "Day N of 365", each goal on/behind pace (`actual / (target × dayOfYear/365)`).

- [ ] **Step 1:** Tests: pace math (goal 1,200 miles, day 293, 960 done → on pace; 900 → behind); a goal with no data shows "No data yet"; week boundaries are Monday–Sunday local.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 11: Briefings and Connectors on real data

**Files:**
- Modify: `app/sections/briefing.js` (Today / This week / 2026 so far / past days read the briefing notes via a new `briefings` field on `/api/notes?folder=Briefings/...`), `app/sections/connectors.js` (Linked accounts, Connection health, Recommended and By pillar from `/api/connectors`; "Connect" buttons start Google OAuth or Plaid Link), `brain/src/server.ts` (`GET /api/notes?folder=` returning that folder's records)
- Create: `app/tests/briefing-live.mjs`

- [ ] **Step 1:** Write the test against a brain with fixture briefing notes: Today shows the headline and mail items; Send on a drafted reply asks for the passkey (stubbed) then calls the send API; Connection health lists a connector with `need` and its "Sign in again" button.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. The tree's "Past briefings" group lists the last 7 daily notes.
- [ ] **Step 4:** Run → PASS. Next morning: the 5:30 briefing exists in the vault and on the Today page.
- [ ] **Step 5: Stage** the files.
