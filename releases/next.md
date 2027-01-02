# Helios 1.2.0

## Improvements

- Plan a mission from a selected message, review the brief and follow assignment progress in the same conversation.
- Message Helios locally, choose a project memory scope and schedule one-time or recurring reminders.
- Review, merge and export memories. See which topics were supplied to Helios and why.
- Link a project session to a mission and follow its independent check results.
- Set mission deadlines and assignment limits. Agent control shows routing and reported token counts and cost.
- Inspect the build identity and revision in Settings and the CLI.

- Track the source build separately from the release counter across the desktop, brain, interface and CLI.
- Inspect the local release catalog and review version differences before updating.
- Plan goals in Mission control, with nested work, dependencies, decisions, reviews and new dates when a plan slips.
- Follow agents in Agent control, with execution limits, outcome reviews and warnings about overlapping files.
- See what needs attention: overlapping events, deadlines, stuck missions, quiet projects, failed jobs, connections and backups. Snooze, dismiss or turn off each kind. Notifications are off until you turn them on.
- Prepare for meetings, then turn notes into decisions and tasks in a mission. Everything stays on this Mac.
- Try a different workload or savings plan in What if. It never changes your real records.
- Search missions, tasks, decisions, meetings, memories and agent work, filter by kind, date, person, project and privacy level, and see what matched.
- Send a message with no connection and it waits in its box, then goes out when your Mac is back. One lost on the way comes back to the box instead of disappearing, and a phone that slept reconnects at once.
- Save something that changed on another device while you had it open, and Helios shows you both texts instead of overwriting the newer one. A note stays open until it is really saved, and an event that fails to save can be opened again with what you typed.
- Open History on a page note, meeting, memory or your custom instructions to see earlier versions and put one back. Kept for 30 days, only on your Mac.
- Correct the Map: hide a connection found by name, or connect two notes yourself.
- Give a memory an end date, stop using it without deleting it, confirm it is still right, and spot duplicates.
- Compare a period in Timeline with the one before it, and filter it by mission. Today, Past 7 days and Past 30 days add a summary of the decisions, failed jobs, files and agents behind it.
- Arrange the dashboard, keep favorite pages, and choose a spacing and an AMOLED theme.
- Hand off a draft, mission or reading position to another signed-in device and resolve conflicting changes before saving.
- Compare activity and revise decisions in Time Machine. Preview checkpoint changes and preserve a recovery copy before restoring.
- Review a locally transcribed meeting clip before adding it to notes. Recording requires participant consent.
- See which memory topics informed a response and how recently they were confirmed.
- Position or hide the companion from the menu bar, and choose a size that fits your workspace.
- Filter search by source, sensitivity, person or project. Ask about overdue work or failed jobs in everyday language.

- Read your briefing, inspect missions and check builds from the CLI.
- See appointments, flagged email summaries, commitments, a mission, project activity and overnight results together in Today.

## Fixes

- Keep the active panel tab and ordinary text drafts through an update. Attached context and temporary threads require review before restarting.
- Browse a long activity timeline without keeping every row on screen. Keyboard focus and unfinished feedback survive scrolling.
- Release detached Overview canvases while reduced motion is enabled.
- Keep primary buttons readable on hover and remove duplicate actions from empty social circles.

- The CLI now uses ws 8.23.4. Crash reports discard arbitrary log text.
- Page-specific styles load with their views, reducing the initial phone download.
- Rebuilding identical sources no longer implies a new release.
- The dashboard editor stays open when new data arrives, and a Markets panel you removed no longer comes back.
- Rain and snow show in the Weather scene again.
- The Check for updates button on About Helios stays readable while it checks.
- Previews of console output and data files use the monospaced font.
- Mark as seen in the briefing no longer hides something that arrived while the page was open, and a burst of system events no longer hides real work.
- Snoozing or dismissing an alert keeps its confirmation on screen when new data arrives at the same moment.
- An agent making many different calls to one tool is no longer stopped for repeating itself.

## Known issues

- Claude Duet is an empty preview. Grok bots have no live adapter yet.
- Dot and Muse require configured accounts. External replies cannot start local jobs.
- The scheduler checks deadlines every 15 seconds while awake. Providers without a hard cost cap cannot start cost-limited assignments.

- The first installation with update support requires a manual desktop rebuild.
- Meeting clips are limited to five minutes each. Check local speech on the Mac before recording.
- An offline handoff waits in the open tab. Keep the tab open until it reconnects.
- Time Machine needs an existing checkpoint to restore files.
- With no connection, only messages wait. Notes, settings and other changes have to be saved again once your Mac is back.
