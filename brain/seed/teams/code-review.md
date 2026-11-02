---
{
 "id": "team-code-review",
 "type": "team",
 "sensitivity": "cloud",
 "source": {
  "kind": "vault",
  "ref": "seed:team-code-review"
 },
 "when": "Reviewing a change or a folder for bugs, risky code and missing tests, without changing anything.",
 "orchestrator": {
  "model": "Codex"
 },
 "members": [
  {
   "role": "reviewer",
   "model": "Claude",
   "tools": [
    "read_file",
    "glob",
    "grep"
   ],
   "mode": "plan",
   "review": "none"
  },
  {
   "role": "checker",
   "model": "Local coder",
   "tools": [
    "read_file",
    "glob",
    "grep",
    "bash"
   ],
   "mode": "default",
   "review": "none"
  }
 ]
}
---
The reviewer reads the code; the checker runs the tests and linters. Nothing is edited.
