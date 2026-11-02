---
{
 "id": "team-research",
 "type": "team",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:team-research"
 },
 "when": "Finding out about a topic from the offline libraries, the vault and the project, then writing it up.",
 "orchestrator": {
  "model": "Claude"
 },
 "members": [
  {
   "role": "researcher",
   "model": "Auto",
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
   "role": "writer",
   "model": "Local general",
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
The researcher gathers sources; the writer turns them into a note with the sources listed.
