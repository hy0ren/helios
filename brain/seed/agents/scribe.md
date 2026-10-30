---
{
 "id": "scribe",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:scribe"
 },
 "n": "Scribe",
 "b": "b-research",
 "fl": 0,
 "role": "Paper drafting",
 "tool": "claude",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/scribe",
  "folders": [
   "Projects",
   "Knowledge"
  ],
  "tools": [
   "vault_read",
   "vault_write",
   "notify",
   "ask_daniel"
  ]
 },
 "cadence": "daily 21:00",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Draft the paper sections in the workspace from the project notes and digests.
