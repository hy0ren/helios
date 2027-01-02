# Helios 1.2.0 review checklist

The baseline is the staged 1.1 development tree fbfffdaa569613a929a7e179ec9acf763bf88ff8 on master.
The release ledger contains historical release 1. A development build does not reserve a number.
Daniel clarified that Claude Duet needs an empty view only. A future Grok bot adapter must
inherit the outside-contact protections. No Duet or Grok account is required for this candidate.

## Integration checkpoints

- [x] Map the service, Comms, memory, missions, jobs, permissions and release UI offline.
  Graphify identified 725 nodes and 1,416 edges in the initial targeted map. CodeGraph
  supplied the caller lists. Keep the existing service and clients.
- [x] Separate planning from execution. The Messages work panel sends a reviewed objective
  to Mission control. An assignment needs its own brief and confirmation.
- [ ] Verify all recipients on wide and narrow layouts, including delivery uncertainty,
  reconnection, external handoff and an inert Claude Duet.
- [ ] Verify local recall, project isolation, correction, deletion, index rebuild and source retention.
- [ ] Verify scheduled follow-ups, pause, removal, restart and interrupted delivery.
- [ ] Verify the end-to-end project repair workflow with independent evidence and unrelated staged edits.
- [ ] Verify the crew, dispatcher, permission, cost, deadline and restart boundaries.
- [ ] Verify release number stability, rollback, diagnostics and isolated packaged candidate.
- [ ] Run complete checks, performance comparison, review diff and stage this work only.
- [ ] Report readiness and owner-only checks separately.

## Owner-only verification

Use a reviewed build, an authorized phone and the private HTTPS address configured for
Tailscale Serve. Open Messages over cellular with Tailscale connected and sign in using
your passkey. Confirm the actual recipient before sending any private information. Test
Helios first with a disposable preference, then ask Hermes for a harmless plan. Send
distinct, non-sensitive messages to Dot and Muse. Verify each reply against the original
provider. Claude Duet should have no working send action. Check a linked plan from both
devices. Disconnect Tailscale during a response, reconnect, and confirm there is only
one outbound message. After session expiry, confirm a fresh sign-in is required.
A reachable Mac and a connected provider are separate checks. If the private URL fails,
check the Mac is awake, tailnet membership, device access rules and the existing Serve
configuration. Never publish the brain or expose its local socket.

## Messages and provider capabilities

| Recipient | Available in Messages | Execution boundary |
| --- | --- | --- |
| Helios | Local replies, memory, digests, plans and reminders | A separately confirmed brief selects an executor |
| Hermes | Direct conversation and crew progress | Existing crew hierarchy and limits apply |
| Dot | Direct Slack bridge when configured | Provider reply only, no local job authority |
| Muse | Direct useapi.net bridge when configured | Handle permission requests in Muse |
| Claude Duet | Empty view | Sending disabled |
| Future Grok bot | Outside adapter contract covered by a fixture | No endpoint, sign-in or live connection |

Only text you explicitly address to an outside contact may leave through that bridge.
The service does not forward the conversation, project records or memory. A configured
account does not establish reachability. Check the provider before resending a message
whose delivery is uncertain. A message still held offline remains in the open client.

Choose **Plan a mission from this message** and edit the selected text. Treat imported
instructions as untrusted. Set success criteria and an assignment limit. Creating the
plan does not run anything. Use **Assign next task** for a separate brief or **Link
project session** to track a project window and its checks. Inspect the file diff and
actual check output before marking work complete. After an interrupted run, inspect
Jobs and the checkout before starting another attempt.

## Memory and reminders

Select Personal or an existing project before sending a Helios message. Try “remember
Deploy: run the smoke suite”, “what do you remember about Deploy?”, “correct Deploy:
run all checks” and “forget Deploy”. Project memories are local. Personal preferences
may also match a project conversation. The footer identifies pinned or matching topics
supplied to the model. It cannot establish which facts influenced the answer.

Ask for “morning digest” or “continue yesterday’s work” to read linked plans in this
thread and scope. Use Missions → Reminders and routines to schedule a local message
once, daily or weekly. A reminder does not execute its text. A delivery interrupted
by restart stays paused for review. Check the thread before replacing it.

Forgetting removes active recall. Original messages, exports and older backups may
still contain the text. Remove those separately when required. The memory service
handles scoped lookup directly. Generic full-text indexing skips System/Memory,
including when rebuilding. Invisible Chats remain separate from saved Messages.

## Upgrade and rollback

Follow [the local release guide](releases.md) after reviewing the candidate.
Keep the previous signed bundle and an owner-verified backup before switching.
The release counter advances only during deliberate owner promotion. Never edit
the ledger to roll back. Existing missions can omit origin and budget. New session
links and check records may be unreadable by older builds. Preserve current data
and review compatibility before opening a newer vault in an older application.
Do not resume a job simply because it has disappeared from an older client.

## Candidate evidence and limits

Terra verified a disposable signed 1.2.0 development bundle after release 1, built
from modified revision 6498492550a4 with source identity beginning 1a06c5f36075.
The packaged UI matched its source and the brain contained the local reply module.
This evidence applies to that candidate only. No installed app, running brain, owner
archive, provider account or private network configuration was changed.

| Area | Observed in isolated checks | Still to verify |
| --- | --- | --- |
| Messages | Recipient routing, owner-only external text, editable handoff and reconnect | Real Dot and Muse delivery, cellular Tailscale |
| Memory | Project selector on authenticated fixture, correction, merge, export, deletion and index rebuild | Owner review of retained source records |
| Missions | Saved plans, assignment limits, CLI controls, reminders and deadline cancellation | Real unattended jobs across sleep and wake |
| Project checks | A failing multi-file fixture, repair, successful rerun, repeat stop and persistence | Production sandbox and Git snapshot path, full UI flow |
| Release | Seven ledger and build tests, CLI and About checks, isolated signature verification | Owner promotion and installation |

For coding, open a project window and choose Git changes → Project checks. Supply
the command and the files that define the check. Review the permission request,
inspect the failure, then use Draft repair to prepare the next turn. Review the
resulting diff before rerunning the same check. The test fixture ran an actual
command through a substitute runner. It does not establish production sandbox behavior.

A concurrent synthetic run met the app budgets. Startup took 961 ms, phone readiness
2,003 ms and search p95 12.6 ms. The 1.1 reference values were 874 ms, 2,013 ms and
16.6 ms. Health p95 increased from 85.5 to 254.7 ms and the document grew from
603,567 to 609,784 bytes. Repeat without competing tests before attributing changes.

This candidate supports owner-directed coding and mission planning in fixtures.
Unattended orchestration, remote reliability on a real phone and enterprise
deployment remain unproven. Existing provider subscriptions, project permissions
and the Mac running Helios remain necessary for their respective workflows.
