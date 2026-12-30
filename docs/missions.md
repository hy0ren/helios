# Mission control

Open Command → Mission control. On a phone, open Command and choose Mission control from the page list. A mission’s URL opens the same record on any device signed into the brain.

## Plan and track work

1. Choose **New mission** and describe the goal. For example, enter “Help me launch this project over the next three weeks.”
2. Keep **Draft milestones and tasks from my goal** selected to build a starter plan. Helios interprets relative durations such as three weeks and dates written as `by YYYY-MM-DD` on the brain’s calendar. The starter plan uses a local rules-based planner. Review the scope, dates and success criteria before starting.
3. Choose prerequisite missions when creating or editing a mission that depends on other work. Use **Add work** to add a task or milestone. Choose its parent milestone to nest it, and choose task prerequisites to hold the work until they finish. A milestone with children follows its children. An empty milestone can be completed with its own evidence.
4. Use **Update status** to start work, explain a blocker or record completion evidence. The mission can be completed after its work is complete and a separate mission-level evidence note is recorded.
5. Use **Change status** to pause, resume, cancel or archive a mission. Finish or cancel queued and running assignments in Overnight before taking an active mission out of service. Archived missions are available under **Show archive**.

List shows the nested work, Kanban groups actionable items by status, Timeline orders work by its current due date, and Dependencies shows which tasks unlock others. The mission’s next step favors work in progress and then ready work by due date. Work is flagged when a deadline passes, when nothing is ready, or when an unfinished mission has gone seven days without recorded progress.

When tasks are overdue, Helios prepares suggested dates using the earliest overdue date. **Review new dates** shows each change and highlights a proposal that passes the mission deadline. Applying the proposal updates unfinished work dates after review. Use **Edit details** to change the mission deadline separately.

Mission review shows work completed, decisions and recorded changes for today and the last seven calendar days. Activity history preserves the recent changes. **Record decision** captures a decision and its reasoning. **Revise** records a new decision that supersedes the old one, with both versions retained. Context references can point to a project, agent, saved conversation, vault note or file. File paths are recorded as references.

## Agent work

Select **Assign** on ready work. Choose an available Overnight agent, pick a start time and write a brief suitable for that agent. **Confirm and schedule** sends only the new brief through the existing Overnight queue. The mission’s objective, task title, linked records and context stay in the vault. Existing agent availability, queue capacity, runner and permission rules still apply.

Open the assignment on the task to review its status and result. Its report is evidence you can assess before manually completing the task. Review or cancel the job in Overnight. If the brain was interrupted during a launch, check its Jobs and Overnight records before scheduling the task again.

## Storage and recovery

The authoritative records are Markdown files under `System/Missions/` in the vault. They carry local-only sensitivity and survive brain restarts. Each successful write advances a revision. When a second device edits an older revision, the brain rejects that write. Return to the mission and refresh before reapplying the intended change.

The brain counts unreadable records separately from working missions. Use your regular vault recovery workflow to restore a damaged record. A mission stores references and does not copy linked data. An invisible chat cannot be linked.

The browser tests use a temporary authenticated brain and an Overnight fixture. The mission suite also exercises new service instances against the same temporary notes to check recovery. Run both from the repository root with Node 24:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test brain/test/missions.test.ts
PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/missions.mjs
```
