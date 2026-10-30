---
{
 "id": "scout",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:scout"
 },
 "n": "Scout",
 "b": "b-clothing",
 "fl": 1,
 "role": "Market research",
 "tool": "claude",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/scout",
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
 "cadence": "weekly mon 16:00",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Research streetwear brands for VYCE / Solace: positioning, price ladders and first-drop pricing. File findings in the project notes and flag new brands to watch.
