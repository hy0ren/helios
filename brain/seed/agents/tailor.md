---
{
 "id": "tailor",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:tailor"
 },
 "n": "Tailor",
 "b": "b-career",
 "fl": 0,
 "role": "Resume tailoring",
 "tool": "codex",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/tailor",
  "folders": [
   "Pillars/Professional"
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
Fit the resume to each posting Daniel approves and save the draft next to the posting.
