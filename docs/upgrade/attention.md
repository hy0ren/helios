# Attention and preparation

Needs attention checks the available local records for conflicts, deadlines,
stalled missions, neglected projects, failed jobs and watch checks, connectors,
and backup status. Each finding links to the relevant place and gives a reason
and suggested next action. A failed source is named; an incomplete check does
not resolve earlier findings. Snooze, dismiss and restore work from the alert
page. Optional urgent notifications respect quiet hours and a four-hour
cooldown; their text contains only a count, not private details.

Under **Choose what to watch**, recurring calendar preparation is off by
default. When enabled, Helios suggests preparation for a weekly event today or
tomorrow only if the calendar has at least three scheduled occurrences in the
past six weeks. The finding says how many scheduled occurrences it used and
explicitly does not infer attendance. It links to the calendar, where the event
can be reviewed. Dismiss or snooze a suggestion, or turn the rule off at any
time. This is a calendar-based rule, not general routine learning; it makes no
changes to a calendar or external service.

The briefing places urgent alerts and overdue tasks before undated work. Its
heading and task horizon adjust in the morning, afternoon, and evening; the
evening view includes tasks due tomorrow. The backup rule can be tightened to
1–30 hours since the last successful recorded run. An unreadable or missing
backup status is not treated as a failure. Scheduled-service failure monitoring
is opt-in and uses the scheduler's latest completed outcome; it does not probe
services or automatically restart them.

Each finding type has a notification rule: off, urgent only, or all findings,
with a 4–168 hour cooldown. Notifications remain disabled until enabled, respect
quiet hours, and keep the overall four-hour cap and count-only lock-screen text.
The default remains urgent-only with a four-hour cooldown. Conflict lookahead and
the age window for failed jobs and watches can also be adjusted. Project
inactivity alerts can watch all active projects or a selected subset; watching
all automatically includes new projects. Excluding a project stops its alert
without recording it as resolved.

## Today

Priorities combines upcoming calendar events, recent flagged email summaries,
unfinished tasks, an active mission, recent project activity and overnight
reports. Email candidates come from the last three days. The recent project
slot shows one project updated in the last day. Select a message to read its
local source. These suggestions use existing signed-in data and do not
initiate model calls, reply to mail or change the calendar.
