---
{
 "id": "team-paper-draft",
 "type": "team",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:team-paper-draft"
 },
 "when": "Drafting a paper, report or long write-up from notes and sources.",
 "orchestrator": {
  "model": "Claude"
 },
 "members": [
  {
   "role": "researcher",
   "model": "Local general",
   "tools": [
    "knowledge_search",
    "vault_search",
    "read_file",
    "glob",
    "grep"
   ],
   "mode": "plan",
   "review": "light"
  },
  {
   "role": "drafter",
   "model": "Claude",
   "tools": [
    "read_file",
    "write_file",
    "edit_file"
   ],
   "mode": "default",
   "review": "full"
  }
 ]
}
---
The researcher collects what the draft needs; the drafter writes it section by section.
