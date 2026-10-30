---
{
 "id": "lister",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:lister"
 },
 "n": "Lister",
 "b": "b-print",
 "fl": 0,
 "role": "Gallery SEO",
 "tool": "local-coder",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/lister",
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
 "cadence": "weekly fri 07:00",
 "grp": "sched",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
Refresh gallery titles and alt text, and retry failed photo exports.
