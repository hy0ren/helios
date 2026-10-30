---
{
 "id": "herald",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:herald"
 },
 "n": "Herald",
 "b": "b-hq",
 "fl": 0,
 "role": "Briefing",
 "tool": "local-general",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/herald",
  "folders": [
   "Briefings/Daily",
   "Calendar",
   "Knowledge"
  ],
  "tools": [
   "vault_read",
   "vault_write",
   "notify"
  ]
 },
 "cadence": "daily 05:30",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Write the morning briefing every day, and the weekly review on Sundays.
