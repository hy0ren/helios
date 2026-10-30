---
{
 "id": "reader",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:reader"
 },
 "n": "Reader",
 "b": "b-research",
 "fl": 0,
 "role": "Paper digests",
 "tool": "local-general",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/reader",
  "folders": [
   "Knowledge",
   "Projects"
  ],
  "tools": [
   "vault_read",
   "vault_write",
   "notify",
   "ask_daniel"
  ]
 },
 "cadence": "daily 02:00",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Build the daily arXiv and PubMed digest for the lactate threshold paper and file it in Knowledge by 6:00 AM.
