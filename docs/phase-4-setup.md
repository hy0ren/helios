# Phase 4 operator setup

Automated verification uses temporary vaults, synthetic contacts and a `chat.db` built at test time. Building the Contacts helper for real, granting Contacts and Full Disk Access, the first real sync and marking Alex are operator steps. None of them was performed during implementation.

Use Node 24 for Node commands:

```sh
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
```

## 1. Contacts helper

```sh
bash tools/contacts/build.sh             # builds ~/Helios/bin/helios-contacts
~/Helios/bin/helios-contacts > /dev/null # first run: allow Contacts access
```

If macOS doesn't ask, open System Settings › Privacy & Security › Contacts and allow `helios-contacts`. Until it is allowed, the Contacts connector shows "Needs Contacts access". See also `ops/README.md` › Contacts.

## 2. Full Disk Access for Messages dates

The brain reads `~/Library/Messages/chat.db` read-only, for one-to-one chat dates and handles only (never message text). macOS guards that file with Full Disk Access:

System Settings › Privacy & Security › Full Disk Access › add the `node` binary the brain runs under (`/opt/homebrew/opt/node@24/bin/node`), then restart the brain.

Without it the iMessage connector shows "Needs Full Disk Access" with the same path, and People still import from Contacts, just without last-contacted dates from Messages.

## 3. First sync

Restart the brain, then press "Test all connections" in Connectors › Health (it runs a real sync of every connector listed there; Contacts and iMessage appear once the brain has started with them registered), or wait for the schedule:

- Contacts: daily at 04:30. Creates or refreshes `People/<Name>.md` (`sensitivity: local`).
- iMessage: every hour. Refreshes last-contacted dates.
- Google Calendar: every 5 minutes. After each pull, past events with a person (attendee email, full name or unique first name in the title) count as a hangout.

Check: Social shows "N people across M groups", and no connector shows a "Needs" line.

## 4. Your fields

Contacts refresh preserves `circle`, `cadence`, `bring`, `log`, `romantic`, `since`, `line` and `updates`. Set circles and cadences in the app (or in Obsidian). The app saves cadence, bring-up checkboxes and logged hangouts through `PATCH /api/people/:id`, which accepts only `circle`, `cadence` (7, 14, 21, 30, 60), `bring`, `log` and `romantic`. Calendar imports append matched hangouts once per event and preserve your existing log entries.

Groups are Contacts lists. Use **Manage groups** for instructions, edit membership in Apple Contacts, then let Contacts sync. The Social group dialog shows every member across circles and opens their actual dossier. Helios does not create temporary groups or write back to Contacts.

Completed calendar events count by attendee email, full name or a unique first name. Common-word names need clear social context, such as “Coffee with Will,” to avoid treating “Will call bank” as contact. Overnight events count only after their true end. Older timed notes clipped to midnight without a canonical `endAt` are ambiguous and stay out of hangout history until reimported with that timestamp. Existing historical log entries are not rewritten automatically.

## 5. Alex

In Alex's People note add:

```yaml
romantic: true
since: "2024-06"
```

Dates, ideas, gifts and things to remember are notes in `Pillars/Romantic/` with `kind: date | idea | gift | remember | milestone`, a `title` and an optional `date: "YYYY-MM-DD"`. The Romantic page reads them from `GET /api/romantic`.

## 6. Briefing

The 05:30 briefing's `people` list holds up to five people to reach out to: birthdays in the next week first, then the most overdue. It is written by Local general only.

Open briefing and Romantic pages refresh after vault changes and reconnects. Failed loads show a Retry action. Today requires a note for the current local date; the latest older note remains in Past briefings.

## 7. Verification

Automated checks cover contact collision preservation, timezone-aware completed hangouts, a real People → reach-out → local Herald → vault → live UI flow, browser edits and actual Electron cadence/bring-up persistence. The Swift source is type-checked without executing the helper or requesting Contacts access. Run the normal brain, app, Electron and ops checks from `AGENTS.md`, plus:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/social-live.mjs
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/briefing-live.mjs
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test --workspace @helios/cli
```

These use synthetic notes, temporary sockets and disabled connectors. Real Contacts permission, Messages Full Disk Access, partner setup and native imports remain the operator steps above. This Phase 4 completion does not resolve the separately recorded CLI, Plaid and Calendar write/recovery audit findings.
