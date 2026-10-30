---
{
 "id": "ledger",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:ledger"
 },
 "n": "Ledger",
 "b": "b-clothing",
 "fl": 1,
 "role": "Supplier quotes",
 "tool": "local-coder",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/ledger",
  "folders": [
   "Projects",
   "Pillars/Financial"
  ],
  "tools": [
   "vault_read",
   "vault_write",
   "draft_email",
   "notify",
   "ask_daniel"
  ]
 },
 "cadence": "every 1h",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Collect and compare supplier quotes for the clothing line. Read the Financial pillar only to check budgets. Draft emails to suppliers for review; never send, pay or commit money.
