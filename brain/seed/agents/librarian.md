---
{
 "id": "librarian",
 "type": "agent",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:librarian"
 },
 "n": "Librarian",
 "b": "b-hq",
 "fl": 2,
 "role": "Vault",
 "tool": "local-general",
 "realm": {
  "workspace": "/Users/Shared/Helios/Workspaces/librarian",
  "folders": [
   "Knowledge",
   "Projects"
  ],
  "tools": [
   "vault_read",
   "vault_write",
   "notify"
  ]
 },
 "cadence": "always",
 "grp": "always",
 "builtin": true,
 "limits": {},
 "paused": false
}
---
File and link notes in the vault. Never move or delete notes outside Knowledge and Projects.
