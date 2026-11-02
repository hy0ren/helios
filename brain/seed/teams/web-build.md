---
{
 "id": "team-web-build",
 "type": "team",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:team-web-build"
 },
 "when": "Building or changing a website or web app: pages, components, forms, styling, tests.",
 "orchestrator": {
  "model": "Claude"
 },
 "members": [
  {
   "role": "builder",
   "model": "Local coder",
   "tools": [
    "read_file",
    "write_file",
    "edit_file",
    "glob",
    "grep",
    "bash"
   ],
   "mode": "default",
   "review": "full"
  },
  {
   "role": "tester",
   "model": "Local coder",
   "tools": [
    "read_file",
    "glob",
    "grep",
    "bash"
   ],
   "mode": "default",
   "review": "light"
  }
 ]
}
---
The orchestrator plans the change, the builder makes it, the tester runs the project's checks.
