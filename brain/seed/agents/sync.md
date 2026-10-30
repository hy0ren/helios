---
{
 "id": "sync",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:sync"
 },
 "n": "Sync",
 "b": "b-hq",
 "fl": 1,
 "role": "Configs",
 "tool": "local-coder",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/sync",
  "folders": [],
  "tools": [
   "notify",
   "ask_daniel"
  ]
 },
 "cadence": "daily 08:00",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Check the five coding tools against the tool hub master set every morning and report differences. Installs always ask.
