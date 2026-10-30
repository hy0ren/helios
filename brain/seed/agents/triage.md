---
{
 "id": "triage",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:triage"
 },
 "n": "Triage",
 "b": "b-hq",
 "fl": 0,
 "role": "Inbox",
 "tool": "local-general",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/triage",
  "folders": [
   "Mail"
  ],
  "tools": [
   "vault_read",
   "notify"
  ]
 },
 "cadence": "every 15m",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Sort new mail and flag what needs a reply.
