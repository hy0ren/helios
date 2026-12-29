---
name: code-graph
description: Queries a local graph of this repository's code (symbols, callers, callees, impact, affected tests) through CodeGraph. Use at the start of every coding task here, before grep, find or reading whole files, whenever you need to locate code, understand how it works, trace a flow, or check what a change will break. Also use before editing a shared function and when choosing which tests to run.
---

# Code graph

Run from the repo root. Each call updates the index first, so results include uncommitted edits.

```
tools/code-graph/graph.sh explore "Vault.resolve"        # source, callers and call paths; start here
tools/code-graph/graph.sh explore "how approvals are minted"
tools/code-graph/graph.sh node brain/src/vault.ts        # a file with line numbers and what depends on it
tools/code-graph/graph.sh query <name>                   # find a symbol
tools/code-graph/graph.sh callers <symbol>               # also: callees
tools/code-graph/graph.sh impact <symbol>                # run before changing a shared function
tools/code-graph/graph.sh affected <file>...             # test files a change reaches
```

1. **Before reading:** `explore` the symbol or question. Open files only for what it leaves out.
2. **Before editing a shared symbol:** `impact` or `callers`, and account for every caller.
3. **Before testing:** `affected` on the changed files, as a starting point. `AGENTS.md` still decides which tests to run.

Use grep for what the graph doesn't hold: CSS, HTML, Markdown, shell scripts, config, plain strings, API route paths and event names. A missing edge isn't proof that code is unused, so grep before deleting anything.

If it says CodeGraph isn't installed, tell Daniel the command it prints and carry on with grep. In a read-only sandbox it can't run, so use grep. If it warns that the index wasn't refreshed, check recent edits in the files themselves. Don't run `codegraph install`, `upgrade` or `telemetry on`: the first edits agents' own config files, and the version is pinned in `tools/code-graph/package.json`.
