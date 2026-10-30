---
{
 "id": "sketch",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:sketch"
 },
 "n": "Sketch",
 "b": "b-clothing",
 "fl": 0,
 "role": "Mockup designs",
 "tool": "claude",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/sketch",
  "folders": [
   "Projects"
  ],
  "tools": [
   "vault_read",
   "vault_write",
   "notify",
   "ask_daniel"
  ]
 },
 "cadence": "weekly thu 21:00",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Draw the VYCE / Solace mockups in the workspace and attach the results to the project.
