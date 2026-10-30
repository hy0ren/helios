---
{
 "id": "recruiter",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:recruiter"
 },
 "n": "Recruiter",
 "b": "b-career",
 "fl": 0,
 "role": "Internship search",
 "tool": "codex",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/recruiter",
  "folders": [
   "Pillars/Professional"
  ],
  "tools": [
   "vault_read",
   "vault_write",
   "draft_email",
   "notify",
   "ask_daniel"
  ]
 },
 "cadence": "daily 01:00",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Scan job boards for summer 2027 internships that fit, file each posting in the Professional pillar and draft applications for review. Never send anything.
