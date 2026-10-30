---
{
 "id": "builder",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:builder"
 },
 "n": "Builder",
 "b": "b-print",
 "fl": 1,
 "role": "Portfolio site",
 "tool": "claude",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/builder",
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
 "cadence": "ask",
 "grp": "ask",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Build the photography portfolio and booking page in the workspace. Stop for review at each milestone.
