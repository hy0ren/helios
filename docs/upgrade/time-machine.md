# Time Machine and decision history

In **Command center → Time Machine**, use the date, project, mission and agent filters to narrow activity. Enter a start date to compare event counts with the preceding period of equal length. File rows link back to the project conversation or job that reported the change. The timeline summarizes recorded events and does not infer missing file changes.

Use **Record decision** to save a decision and its reasoning. Choose **Inferred preference** for a hypothesis and **Confirmed decision** when the choice has been verified. Add a mission, project, saved conversation or evidence reference under **Link sources**. A revision has its own date and links to its predecessor. Older choices remain searchable. Try a query such as “Why did I choose SQLite?” in Universal Search to find the original rationale. Mission decisions remain editable from Mission Control.

## Checkpoint recovery

Expand **Project checkpoints**, select a project conversation, and open a saved checkpoint to see what would change. The preview lists the snapshot and current commit, affected paths and which paths would remain staged after restoration. Use the source link to review the project conversation.

**Confirm restore** requires native desktop confirmation or a fresh passkey verification. Helios checks that the checkout still matches the preview and saves the current work to a recovery checkpoint before applying the selected checkpoint. If the checkout has changed, open a fresh preview. If no checkpoint is available, inspect Git history or a separate backup for earlier file contents. Activity records by themselves cannot supply previous file contents.

## Storage and API

Standalone decisions are normal local-only notes under `System/Decisions`, backed by vault data. No migration is required. Mission decisions are read from existing mission files. Time Machine accesses snapshots through the existing project checkpoint service, so changing this view does not change the checkpoint retention policy. Invisible chats do not create timeline entries or become eligible conversation sources.

The authenticated owner routes are `GET /api/decisions` for decision history, `POST /api/decisions` to create an entry or revision, and `POST /api/activity` for timeline queries. Decision writes accept `text`, `reason`, `status`, optional `supersedes`, and `links` with a `type` and `ref`. Activity supports `q`, `after`, `before`, `mission`, `project`, `agent`, `kind` and `offset`. Checkpoint listing and restore continue to use the authenticated project routes.

## Search by question

Universal Search understands record questions such as “Show overdue tasks for Store launch,” “Which jobs failed?” and “Show decisions about databases.” Overdue refers to incomplete, actionable tasks in active missions with a due date earlier than today. The result explains the match and links back to the saved record.

The owner search gives literal matches priority, then checks a small local vocabulary for database, accessibility, testing, authentication and performance concepts. A result can say “Related concept in decision” when a query about databases finds a decision mentioning SQLite. These matches use the same authenticated search route and run on this Mac.
