# Phase 4: Social Pillar Implementation Plan

## As built (checked Nov 9, 2026)

**Status: built,** after a cleanup pass that repaired gaps in the first version. Setup is in [phase-4-setup.md](../../phase-4-setup.md).

Changed from this plan:
- Imported group membership belongs to Apple Contacts, so it is managed there and not in Helios.
- A unique first name counts as a hangout only in a clear social title ("Coffee with Will", not "Will call bank").
- A timed event's real end is stored separately from the clipped UI minutes.
- Desktop writes need request provenance owned by Electron's main process.
- The Oct 28 rule on text messages is stricter than this plan: anything derived from Messages is local-only (spec §7b).

**Not verified:** real Contacts, Messages and calendar data.

This note is the status record; the step checkboxes below were never ticked. Full log, local and not in git: `.superpowers/sdd/2026-10-24-phase-4-social/progress.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People, groups and hangouts come from Apple Contacts, iMessage dates and the calendar, so "drifting friends" and birthdays surface automatically in the Social pillar, Alex's Romantic page and the morning briefing.

**Architecture:** A small Swift helper exports Contacts as JSON. The brain reads `~/Library/Messages/chat.db` read-only for last-contacted dates only, never message text. Each person is a vault note whose imported fields are refreshed while Daniel's own fields are never overwritten. Cadence and drifting are pure functions over the notes.

**Tech Stack:** Swift (`Contacts` framework) compiled with `swiftc`, `node:sqlite` read-only, the Phase 3 scheduler and calendar notes.

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md` (§5.4 Social and Romantic, §7b, §7c Social). Shared decisions: `2026-10-24-phases-overview.md`. Builds on Phases 1–3.

## Global Constraints

All of the overview's Global constraints, plus:
- People notes and everything in Social and Romantic are `sensitivity: local` (§7b).
- iMessage access is read-only and reads dates and handles only; message text is never read (§7c says content is local-only; this phase doesn't need it).
- Cadence values are 7, 14, 21, 30 or 60 days (`build/DATA-CONTRACTS.md`).
- Only one-to-one conversations count as contact; group chats don't reset anyone's cadence.

## Review Focus

- One person with two phone numbers and an email must be one person, last contacted = the latest across all handles. (Task 3)
- Renaming a contact in Contacts must update the name but keep the same note, its cadence, "bring up" items and log. (Task 3)
- Without Full Disk Access, the iMessage connector must show "Needs Full Disk Access" with how to grant it, and People still import from Contacts. (Task 2)
- A February 29 birthday must show on February 28 in non-leap years. (Task 4)
- A hangout on the calendar with a person (by attendee email or name in the title) must count as contact. (Task 5)

---

### Task 1: Contacts export

**Files:**
- Create: `tools/contacts/export.swift`, `tools/contacts/build.sh`, `brain/src/connectors/contacts.ts`, `brain/test/contacts.test.ts`, `brain/test/fixtures/contacts.json`

**Interfaces:**
- Produces:
  - `helios-contacts` binary (built by `build.sh` into `~/Helios/bin/`) printing `[{ contactId, name, birthday: 'MM-DD' | 'YYYY-MM-DD' | null, groups: string[], phones: string[], emails: string[] }]`.
  - `readContacts(): Promise<Contact[]>` running it; phones normalized to E.164 with a default US region.
  - Connector `contacts` (tier `local`, pillars `['social']`, every `daily 04:30`).

- [ ] **Step 1:** Tests on the fixture: `(512) 555-0100` and `+1 512-555-0100` normalize to the same `+15125550100`; a contact with no name is skipped; birthday without year keeps `MM-DD`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. The first run prompts for Contacts permission on the Studio; `ops/README.md` gets the step.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 2: iMessage last-contacted dates

**Files:**
- Create: `brain/src/connectors/imessage.ts`, `brain/test/imessage.test.ts`, `brain/test/fixtures/chat.db` (built by a script from synthetic rows)

**Interfaces:**
- Produces:
  - `lastContacts(dbPath = ~/Library/Messages/chat.db): Map<handle, { at: string; fromMe: boolean; count90: number }>` over one-to-one chats only (chats with exactly one handle). Apple timestamps are nanoseconds since 2001-01-01 UTC.
  - Opened with `new DatabaseSync(path, { readOnly: true })`; the query selects only `handle.id`, `message.date`, `message.is_from_me`.
  - Connector `imessage` (tier `local`, every `every 1h`). `SQLITE_CANTOPEN` / permission error → `NeedsSignIn('Needs Full Disk Access: System Settings › Privacy & Security › Full Disk Access › add node')`.

- [ ] **Step 1:** Tests: the fixture's latest one-to-one message per handle wins; a group-chat message is ignored; the timestamp converts to the right local date; a source-grep test fails if the query mentions the `text` or `attributedBody` columns.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 3: People notes and merge

**Files:**
- Create: `brain/src/people.ts`, `brain/test/people.test.ts`
- Modify: `brain/src/collections.ts` (`people` mapper)

**Interfaces:**
- Consumes: `readContacts`, `lastContacts`, `Vault`.
- Produces:
  - Note `People/<Name>.md`, frontmatter: imported fields `contactId, name, bday, groups, handles, lastContact: { at, via: 'imessage'|'calendar'|'manual' }`; Daniel's fields `circle, cadence, bring: [text, done][], log: [date, what, note][], romantic?: boolean`. Defaults on first import: `circle: 'Friendship'`, `cadence: 30`.
  - `syncPeople(): Promise<{ created; updated }>`: matches by `contactId`, never writes Daniel's fields, keeps the file path on rename (title updates in frontmatter only).
  - `people` record: the `Person` wire shape (`ini` = initials; `last`/`lastWhat` from `lastContact`).

- [ ] **Step 1:** Tests: first sync creates notes with defaults; a second sync after Daniel set `cadence: 14` keeps 14; a renamed contact updates `name` and keeps the path; three handles of one contact give one note with the latest `lastContact`; a person deleted from Contacts keeps their note and gets `inContacts: false`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 4: Cadence, drifting and birthdays

**Files:**
- Create: `brain/src/social.ts`, `brain/test/social.test.ts`

**Interfaces:**
- Produces:
  - `rhythm(p: Person, today: string): { status: 'ok'|'due'|'drifting'; days: number }`: `due` at `days ≥ cadence`, `drifting` at `days ≥ 2 × cadence`; never contacted → `drifting`.
  - `upcomingBirthdays(people, today, within = 7): { id, name, date, turns?: number }[]`.
  - `reachOut(people, today): { id, name, why }[]`: birthdays in the next 7 days first, then drifting by days over, max 5.

- [ ] **Step 1:** Tests: cadence 30 at 29/30/60 days → ok/due/drifting; Feb 29 birthday in 2027 → Feb 28; `turns` only when the year is known; `reachOut` caps at 5 and puts a birthday first.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement as pure functions.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** both files.

### Task 5: Hangouts from the calendar

**Files:**
- Modify: `brain/src/people.ts` (`hangoutsFromCalendar(events, people)`), `brain/test/people.test.ts`

**Interfaces:**
- Consumes: `events` collection (Phase 3).
- Produces: past events whose attendee emails match a person's handles, or whose title contains the person's full name or a unique first name, set `lastContact` (`via: 'calendar'`) and append a `log` line `[date, 'hangout', title]` once per event.

- [ ] **Step 1:** Tests: attendee email match updates `lastContact`; a first name shared by two people doesn't match by name; the same event processed twice adds one log line; a future event changes nothing.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; run it after each calendar pull.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 6: Romantic: Alex

**Files:**
- Create: `brain/src/romantic.ts`, `brain/test/romantic.test.ts`
- Modify: `brain/src/collections.ts`

**Interfaces:**
- Produces: Alex's person note has `romantic: true`, `since: 'YYYY-MM'`. Notes under `Pillars/Romantic/` with `kind: 'date'|'idea'|'gift'|'remember'|'milestone'` and `date?`. `romanticView(): { person, since, together: '<n> years and <m> months', upcoming: [...], ideas, gifts, remember }`, served at `GET /api/romantic`.

- [ ] **Step 1:** Tests: since 2024-06 on 2026-10-24 → "two years and four months"; upcoming lists dated items in the next 30 days in order; items without a date go to their lists.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 7: Briefing and UI

**Files:**
- Modify: `brain/src/briefing/daily.ts` (fill `people` from `reachOut`), `app/sections/people.js` (Social, its four circles and Alex on the API; cadence picker and "bring up" checkboxes write via `PATCH /api/people/:id` with only Daniel's fields allowed), `brain/src/server.ts`
- Create: `app/tests/social-live.mjs`

**Interfaces:**
- Produces: `PATCH /api/people/:id` (session) accepting only `circle, cadence, bring, log, romantic`; any other field → 400.

- [ ] **Step 1:** Write the test: Social shows real counts ("N people across M groups, K drifting"); changing a cadence rewrites the note's `cadence` only; Alex's page shows the time together; the briefing fixture lists people to reach out to.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `bash app/check.sh` on `#/pillars/social:Friendship` and `#/pillars/romantic:Alex` → OK.
- [ ] **Step 5: Stage** the files.
